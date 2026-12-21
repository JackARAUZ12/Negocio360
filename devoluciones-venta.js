/* ============================================================
   DEVOLUCIONES DE VENTA — datos compartidos (solo lectura)
   ------------------------------------------------------------
   Una devolución (DEV-000001) es un documento propio, con su propia
   fecha, que resta de las ventas del período en que ocurrió.
   La venta original NO cambia (sigue "completada" en su fecha).

   Para que Ventas, Dashboard, Estadísticas y Reportes muestren las
   ventas NETAS sin tocar cada cálculo, cada devolución se entrega como
   una "fila de venta en negativo" con los mismos campos que una venta:
     total    = −valor devuelto (con IVA)
     impuesto = −IVA de lo devuelto
     costo_total = −costo de lo que volvió al inventario (lo dañado sigue siendo costo)
   Así, cualquier suma de total / impuesto / costo ya da el neto.
   Las filas traen es_devolucion:true para no contarlas como "transacciones".

   Uso:
     const filas = await N360DevolucionesVenta.filasNegativas(sb, userId, '2026-10-01', '2026-10-31', { creadoPor })
     const mapa  = await N360DevolucionesVenta.porVentas(sb, userId, ventaIds)   // { venta_id: { total, n, numeros } }
   Si la tabla todavía no existe o falla la lectura, devuelve vacío
   (nunca rompe la pantalla que lo usa).
   ============================================================ */
(function () {
  'use strict';
  if (window.N360DevolucionesVenta) return;

  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function soloFecha(x) { return x ? String(x).slice(0, 10) : null; }

  async function delPeriodo(sb, userId, desde, hasta, opts) {
    opts = opts || {};
    try {
      var filas = [], ini = 0, TAM = 1000;
      while (true) {
        var q = sb.from('devoluciones_venta')
          .select('id, auth_user_id, numero, venta_id, fecha, motivo, tipo_venta, total, impuesto, neto, costo_reingresado, costo_no_reingresado, monto_credito, monto_dinero, monto_caja, metodo_pago_nombre, usuario_nombre, created_at')
          .eq('auth_user_id', userId);
        if (desde) q = q.gte('fecha', soloFecha(desde));
        if (hasta) q = q.lte('fecha', soloFecha(hasta));
        if (opts.creadoPor) q = q.eq('usuario_nombre', opts.creadoPor);
        q = q.order('fecha', { ascending: false });
        var r = typeof q.range === 'function' ? await q.range(ini, ini + TAM - 1) : await q;   // el cliente del Reporte General no pagina: trae todo de una vez
        if (r.error) return [];
        filas = filas.concat(r.data || []);
        if (!r.data || r.data.length < TAM || typeof q.range !== 'function') break;
        ini += TAM;
      }
      if (!filas.length) return [];
      // Datos de la venta original (cliente, forma de pago) para agrupar igual que las ventas
      var ids = Array.from(new Set(filas.map(function (d) { return d.venta_id; })));
      var ventas = {};
      for (var i = 0; i < ids.length; i += 200) {
        var rv = await sb.from('ventas').select('id, numero_venta, cliente_id, cliente_nombre, metodo_pago, estado_pago, metodo_pago_nombre')
          .in('id', ids.slice(i, i + 200));
        (rv.data || []).forEach(function (v) { ventas[v.id] = v; });
      }
      filas.forEach(function (d) { d._venta = ventas[d.venta_id] || {}; });
      return filas;
    } catch (e) { console.warn('N360DevolucionesVenta.delPeriodo:', e); return []; }
  }

  async function filasNegativas(sb, userId, desde, hasta, opts) {
    var devs = await delPeriodo(sb, userId, desde, hasta, opts);
    return devs.map(function (d) {
      var v = d._venta || {};
      var total = r2(d.total), imp = r2(d.impuesto), costo = r2(d.costo_reingresado);
      return {
        id: 'dev:' + d.id, devolucion_id: d.id, es_devolucion: true,
        numero_venta: d.numero + (v.numero_venta ? ' (de ' + v.numero_venta + ')' : ''),
        fecha: d.fecha, created_at: d.created_at,
        subtotal: -r2(total - imp), descuento: 0, impuesto: -imp, total: -total,
        costo_total: -costo, ganancia: -r2(total - costo),
        cliente_id: v.cliente_id || null, cliente_nombre: v.cliente_nombre || null,
        metodo_pago: v.metodo_pago || null, estado_pago: v.estado_pago || null,
        metodo_pago_nombre: 'Devolución' + (d.metodo_pago_nombre ? ' · ' + d.metodo_pago_nombre : ''),
        estado: 'completada', creado_por_nombre: d.usuario_nombre || null,
        venta_original_id: d.venta_id, motivo: d.motivo, auth_user_id: d.auth_user_id || null,
      };
    });
  }


  // Las LÍNEAS devueltas, en negativo y con la misma forma que venta_detalles.
  // Se pegan a las líneas de venta del período para que "productos vendidos",
  // unidades, categorías y rankings queden NETOS de devoluciones.
  // filasDev = lo que devolvió filasNegativas (cada una con devolucion_id).
  async function lineasNegativas(sb, userId, filasDev) {
    var ids = (filasDev || []).map(function (f) { return f.devolucion_id; }).filter(Boolean);
    if (!ids.length) return [];
    var out = [];
    try {
      for (var i = 0; i < ids.length; i += 150) {
        var ini = 0;
        while (true) {
          var r = sb.from('devolucion_venta_detalles')
            .select('id, auth_user_id, devolucion_id, producto_id, combo_id, promocion_id, producto_nombre, tipo_item, cantidad, monto, costo_unitario, costo_total, reingresa')
            .eq('auth_user_id', userId).in('devolucion_id', ids.slice(i, i + 150))
            .order('id');
          var pag = typeof r.range === 'function';
          r = pag ? await r.range(ini, ini + 999) : await r;
          if (r.error) return [];
          (r.data || []).forEach(function (d) {
            var cant = Number(d.cantidad) || 0, monto = r2(d.monto);
            var costoTot = d.reingresa === false ? 0 : r2(d.costo_total);
            out.push({
              venta_id: 'dev:' + d.devolucion_id, es_devolucion: true, auth_user_id: d.auth_user_id || null,
              producto_id: d.producto_id || null, combo_id: d.combo_id || null, promocion_id: d.promocion_id || null,
              producto_nombre: d.producto_nombre, tipo_item: d.tipo_item || 'producto',
              cantidad: -cant, precio: cant ? r2(monto / cant) : monto,
              costo: cant ? costoTot / cant : 0,
              subtotal: -monto, ganancia: -r2(monto - costoTot), es_regalia: false,
            });
          });
          if (!pag || !r.data || r.data.length < 1000) break;
          ini += 1000;
        }
      }
    } catch (e) { console.warn('N360DevolucionesVenta.lineasNegativas:', e); return []; }
    return out;
  }


  // { venta_id: { total, n, numeros } } de TODAS las devoluciones de la cuenta (tabla pequeña:
  // una sola lectura, en vez de una consulta por cada 200 ventas). Para mostrar "Devuelto"
  // junto a la venta original, aunque la devolución haya sido en otro mes.
  async function mapaPorVenta(sb, userId) {
    var mapa = {};
    try {
      var ini = 0;
      while (true) {
        var q = sb.from('devoluciones_venta').select('id, venta_id, numero, total').eq('auth_user_id', userId).order('id');
        var pag = typeof q.range === 'function';
        var r = pag ? await q.range(ini, ini + 999) : await q;
        if (r.error) return mapa;
        (r.data || []).forEach(function (d) {
          var m = mapa[d.venta_id] || (mapa[d.venta_id] = { total: 0, n: 0, numeros: [] });
          m.total = r2(m.total + Number(d.total || 0)); m.n++; m.numeros.push(d.numero);
        });
        if (!pag || !r.data || r.data.length < 1000) break;
        ini += 1000;
      }
    } catch (e) { console.warn('N360DevolucionesVenta.mapaPorVenta:', e); }
    return mapa;
  }

  async function porVentas(sb, userId, ventaIds) {
    var mapa = {};
    var ids = (ventaIds || []).filter(function (x) { return x && String(x).indexOf('dev:') !== 0; });
    if (!ids.length) return mapa;
    try {
      for (var i = 0; i < ids.length; i += 200) {
        var r = await sb.from('devoluciones_venta').select('id, numero, venta_id, total, fecha')
          .eq('auth_user_id', userId).in('venta_id', ids.slice(i, i + 200));
        if (r.error) return mapa;
        (r.data || []).forEach(function (d) {
          var m = mapa[d.venta_id] || (mapa[d.venta_id] = { total: 0, n: 0, numeros: [] });
          m.total = r2(m.total + Number(d.total || 0)); m.n++; m.numeros.push(d.numero);
        });
      }
    } catch (e) { console.warn('N360DevolucionesVenta.porVentas:', e); }
    return mapa;
  }

  // ¿Esta venta tiene devoluciones? (para bloquear anular/corregir ANTES de tocar nada)
  // Devuelve un MENSAJE si no se puede seguir (tiene devoluciones, o no se pudo comprobar), o null si se puede.
  async function bloqueoPorDevoluciones(sb, ventaId) {
    if (!ventaId) return null;
    try {
      var r = await sb.from('devoluciones_venta').select('id', { count: 'exact', head: true }).eq('venta_id', ventaId);
      if (r.error) return 'No se pudo comprobar si esta venta tiene devoluciones. Revisa tu conexión e intenta de nuevo.';
      return (r.count || 0) > 0 ? 'Esta venta tiene devoluciones registradas: ya no se puede anular ni cambiar. Si hace falta, usa "Devolución" para lo que falte.' : null;
    } catch (_) { return 'No se pudo comprobar si esta venta tiene devoluciones. Revisa tu conexión e intenta de nuevo.'; }
  }

  window.N360DevolucionesVenta = { delPeriodo: delPeriodo, filasNegativas: filasNegativas, lineasNegativas: lineasNegativas, mapaPorVenta: mapaPorVenta, porVentas: porVentas, bloqueoPorDevoluciones: bloqueoPorDevoluciones };
})();
