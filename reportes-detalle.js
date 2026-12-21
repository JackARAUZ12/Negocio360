/* ============================================================
   DETALLE DE REPORTES (21-dic-2026) — SOLO LECTURA
   Lo usan reportes.html (reporte de cada cuenta) y general.html
   (Reporte General y Reporte Unificado).

   Antes los reportes de Clientes solo mostraban el consolidado (total
   gastado de toda la vida del cliente). Ahora, con las MISMAS ventas
   del período que ya cargan las páginas (R.cache.ventas, incluidas las
   devoluciones en negativo) y su detalle (R.cache.ventasDetalles):

   EXCEL (hojas nuevas; las hojas de siempre no cambian):
     · "Detalle por cliente": una fila por producto vendido — cliente,
       fecha real, año, mes, N° de venta, forma de pago, producto,
       cantidad, precio, subtotal y total de la venta. Con autofiltro:
       se filtra por cliente, mes, producto… y las sumas de abajo
       (SUBTOTAL) suman solo lo visible.
     · "Clientes por mes", "Productos por mes", "Ventas por mes" y
       "Clientes (período)".
   PANTALLA (pestaña Clientes): "Compras de cada cliente" del período,
     con filtro de mes y semana, buscador y el detalle de cada compra.

   No lee ni escribe nada nuevo en la base: solo reorganiza lo que la
   página ya tiene. El "Total venta" va solo en la primera línea de cada
   venta, así sumar la columna nunca cuenta dos veces la misma venta.
   ============================================================ */
(function () {
  'use strict';
  if (window.N360ReportesDetalle) return;

  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const pad = n => String(n).padStart(2, '0');
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const r3 = n => Math.round((Number(n) || 0) * 1000) / 1000;
  const CF = 'Consumidor Final';
  const textoMes = m => `${pad(m)} - ${MESES[m - 1]}`;

  // Fecha "solo día" (AAAA-MM-DD) sin correrse por zona horaria
  function diaDe(x, parse) {
    if (!x) return '';
    const s = String(x);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = parse ? parse(s) : new Date(s);
    if (!d || isNaN(d)) return s.slice(0, 10);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function serial(dia) {
    if (!dia) return null;
    const [y, m, d] = dia.split('-').map(Number);
    if (!y || !m || !d) return null;
    return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
  }
  const tipoTxt = t => ({ producto: 'Producto', servicio: 'Servicio', combo: 'Combo', promocion: 'Promoción' }[String(t || '').toLowerCase()] || (t ? String(t) : 'Producto'));

  /* ---------- Modelo: ventas del período agrupadas con su detalle ----------
     ctx = { ventas, detalles, clientes, negocio(fila)->'' , parse(iso)->Date } */
  function modelo(ctx) {
    const clientes = {};
    (ctx.clientes || []).forEach(c => { clientes[c.id] = c; });
    const det = {};
    (ctx.detalles || []).forEach(d => { (det[d.venta_id] = det[d.venta_id] || []).push(d); });
    const porId = {};
    (ctx.ventas || []).forEach(v => { if (!v.es_devolucion) porId[v.id] = v; });
    const negocio = typeof ctx.negocio === 'function' ? ctx.negocio : () => '';

    return (ctx.ventas || []).map(v => {
      const dia = diaDe(v.fecha, ctx.parse);
      const c = v.cliente_id ? clientes[v.cliente_id] : null;
      const nombre = String((c && c.nombre) || v.cliente_nombre || CF).trim() || CF;
      const clave = v.cliente_id ? 'id:' + v.cliente_id : 'n:' + nombre.toLowerCase();
      // La devolución dice de qué negocio es por su venta original
      const neg = negocio(v) || (v.es_devolucion && porId[v.venta_original_id] ? negocio(porId[v.venta_original_id]) : '') || '';
      let lineas;
      if (v.es_devolucion && (det[v.id] || []).length) {
        // Lo que se devolvió, producto por producto (en negativo)
        lineas = det[v.id].map(d => ({
          producto: (d.producto_nombre || '(sin nombre)') + ' — DEVOLUCIÓN' + (v.motivo ? ': ' + v.motivo : ''), tipo: 'Devolución',
          cantidad: r3(d.cantidad), precio: r2(d.precio), subtotal: r2(d.subtotal),
          esProducto: String(d.tipo_item || 'producto').toLowerCase() !== 'servicio',
          base: d.producto_nombre || '(sin nombre)', tipoBase: tipoTxt(d.tipo_item),
        }));
      } else if (v.es_devolucion) {
        lineas = [{ producto: 'DEVOLUCIÓN' + (v.motivo ? ' — ' + v.motivo : ''), tipo: 'Devolución', cantidad: null, precio: null, subtotal: r2(v.total) }];
      } else {
        lineas = (det[v.id] || []).map(d => ({
          producto: d.producto_nombre || '(sin nombre)', tipo: d.es_regalia ? 'Regalía' : tipoTxt(d.tipo_item),
          cantidad: r3(d.cantidad), precio: r2(d.precio), subtotal: r2(d.subtotal != null ? d.subtotal : Number(d.cantidad || 0) * Number(d.precio || 0)),
          esProducto: String(d.tipo_item || 'producto').toLowerCase() !== 'servicio',
        }));
        if (!lineas.length) lineas = [{ producto: '(venta sin detalle de productos)', tipo: '', cantidad: null, precio: null, subtotal: r2(v.total) }];
      }
      const unidades = r3(lineas.reduce((s, l) => s + (l.esProducto && l.cantidad ? l.cantidad : 0), 0));
      return {
        v, dia, anio: dia ? Number(dia.slice(0, 4)) : null, mes: dia ? Number(dia.slice(5, 7)) : null,
        clave: (neg ? neg + '|' : '') + clave, cliente: nombre, telefono: (c && c.telefono) || '', negocio: neg,
        numero: v.numero_venta || '', metodo: v.metodo_pago_nombre || '—', total: r2(v.total),
        neto: r2(Number(v.total || 0) - Number(v.impuesto || 0)), costo: r2(v.costo_total),
        esDev: !!v.es_devolucion, lineas, unidades,
        devuelto: (!v.es_devolucion && ctx.devPorVenta && ctx.devPorVenta[v.id]) || null,   // lo devuelto de esta venta (cualquier fecha)
      };
    }).sort((a, b) => a.cliente.localeCompare(b.cliente, 'es') || a.dia.localeCompare(b.dia) || String(a.numero).localeCompare(String(b.numero)));
  }

  // Resumen por cliente
  function porCliente(ventas) {
    const g = {};
    ventas.forEach(x => {
      const c = g[x.clave] || (g[x.clave] = { clave: x.clave, cliente: x.cliente, telefono: x.telefono, negocio: x.negocio, compras: 0, devoluciones: 0, unidades: 0, total: 0, primera: '', ultima: '', ventas: [] });
      c.ventas.push(x);
      if (x.esDev) c.devoluciones++; else c.compras++;
      c.unidades = r3(c.unidades + x.unidades);
      c.total = r2(c.total + x.total);
      if (!x.esDev && x.dia) { if (!c.primera || x.dia < c.primera) c.primera = x.dia; if (!c.ultima || x.dia > c.ultima) c.ultima = x.dia; }
      if (!c.telefono && x.telefono) c.telefono = x.telefono;
    });
    return Object.values(g).sort((a, b) => b.total - a.total || a.cliente.localeCompare(b.cliente, 'es'));
  }

  /* ---------- EXCEL ----------
     ctx además: append(wb, nombre, headers, rows, formatos, opts) de la página,
     moneda(n) (convierte a la moneda que se está viendo), sym, conNegocio,
     NUM = { MONEDA, ENTERO, CANT, FECHA } */
  function hojasExcel(wb, ctx, tipo) {
    const ventas = modelo(ctx);
    const N = ctx.NUM, m = n => (n === null || n === undefined || n === '') ? '' : ctx.moneda(Number(n) || 0);
    const s = ctx.sym ? ` (${ctx.sym})` : '';
    const neg = !!ctx.conNegocio;
    const H = arr => (neg ? ['Negocio'] : []).concat(arr);
    const F = arr => (neg ? [null] : []).concat(arr);
    const R0 = (x, arr) => (neg ? [x.negocio || ''] : []).concat(arr);
    const off = neg ? 1 : 0;
    const vacio = (headers, txt) => [[txt, ...Array(headers.length - 1).fill('')]];
    const sumas = (headers, cols) => ({ sumas: headers.map((_, i) => cols.includes(i) ? true : null), colEtiqueta: 0, etiqueta: 'TOTALES (lo visible)' });

    // 1) Detalle por cliente: una fila por producto vendido
    if (tipo === 'clientes' || tipo === 'general' || (tipo === 'ventas' && !ctx.ventasYaPorLinea)) {
      const headers = H(['Cliente', 'Teléfono', 'Fecha', 'Año', 'Mes', 'N° venta', 'Forma de pago', 'Producto / servicio', 'Tipo', 'Cantidad', 'Precio unit.' + s, 'Subtotal línea' + s, 'Total venta' + s + ' (en su 1ra línea)', 'Devuelto de esta venta' + s, 'N° devolución']);
      const formatos = F([null, null, N.FECHA, '0', null, null, null, null, null, N.CANT, N.MONEDA, N.MONEDA, N.MONEDA, N.MONEDA, null]);
      const rows = [];
      ventas.forEach(x => x.lineas.forEach((l, i) => rows.push(R0(x, [
        x.cliente, x.telefono, serial(x.dia) ?? '', x.anio ?? '', x.mes ? textoMes(x.mes) : '', x.numero, x.metodo,
        l.producto, l.tipo, l.cantidad ?? '', m(l.precio), m(l.subtotal), i === 0 ? m(x.total) : '',
        i === 0 && x.devuelto ? m(x.devuelto.total) : '', i === 0 && x.devuelto ? x.devuelto.numeros.join(', ') : '',
      ]))));
      ctx.append(wb, tipo === 'ventas' ? 'Detalle de ventas' : 'Detalle por cliente', headers,
        rows.length ? rows : vacio(headers, 'Sin ventas en este período'), formatos,
        rows.length ? sumas(headers, [off + 9, off + 11, off + 12]) : null);
    }

    // 2) Clientes (período): una fila por cliente
    if (tipo === 'clientes' || tipo === 'general') {
      const headers = H(['Cliente', 'Teléfono', 'N° compras', 'Devoluciones', 'Unidades', 'Total del período' + s, 'Ticket promedio' + s, 'Primera compra', 'Última compra']);
      const formatos = F([null, null, N.ENTERO, N.ENTERO, N.CANT, N.MONEDA, N.MONEDA, N.FECHA, N.FECHA]);
      const rows = porCliente(ventas).map(c => R0(c, [c.cliente, c.telefono, c.compras, c.devoluciones, c.unidades, m(c.total),
        c.compras ? m(c.total / c.compras) : '', serial(c.primera) ?? '', serial(c.ultima) ?? '']));
      ctx.append(wb, 'Clientes (período)', headers, rows.length ? rows : vacio(headers, 'Sin compras en este período'), formatos,
        rows.length ? sumas(headers, [off + 2, off + 3, off + 4, off + 5]) : null);
    }

    // 3) Clientes por mes
    if (tipo === 'clientes' || tipo === 'general') {
      const g = {};
      ventas.forEach(x => {
        const k = x.clave + '|' + (x.dia || '').slice(0, 7);
        const c = g[k] || (g[k] = { negocio: x.negocio, cliente: x.cliente, telefono: x.telefono, anio: x.anio, mes: x.mes, compras: 0, unidades: 0, total: 0 });
        if (!x.esDev) c.compras++;
        c.unidades = r3(c.unidades + x.unidades); c.total = r2(c.total + x.total);
      });
      const lista = Object.values(g).sort((a, b) => a.cliente.localeCompare(b.cliente, 'es') || (a.anio - b.anio) || (a.mes - b.mes));
      const headers = H(['Cliente', 'Teléfono', 'Año', 'Mes', 'N° compras', 'Unidades', 'Total' + s]);
      const formatos = F([null, null, '0', null, N.ENTERO, N.CANT, N.MONEDA]);
      const rows = lista.map(c => R0(c, [c.cliente, c.telefono, c.anio ?? '', c.mes ? textoMes(c.mes) : '', c.compras, c.unidades, m(c.total)]));
      ctx.append(wb, 'Clientes por mes', headers, rows.length ? rows : vacio(headers, 'Sin compras en este período'), formatos,
        rows.length ? sumas(headers, [off + 4, off + 5, off + 6]) : null);
    }

    // 4) Productos por mes
    if (tipo === 'clientes' || tipo === 'general' || tipo === 'ventas') {
      const g = {};
      // Neto de devoluciones: lo devuelto en el mes resta cantidad y monto del producto.
      ventas.forEach(x => { x.lineas.forEach(l => {
        if (l.cantidad === null) return;
        if (x.esDev && !l.base) return;
        const nom = x.esDev ? l.base : l.producto, tip = x.esDev ? l.tipoBase : l.tipo;
        const k = (x.negocio || '') + '|' + nom.toLowerCase() + '|' + tip + '|' + (x.dia || '').slice(0, 7);
        const p = g[k] || (g[k] = { negocio: x.negocio, producto: nom, tipo: tip, anio: x.anio, mes: x.mes, cantidad: 0, devuelto: 0, total: 0, ventas: new Set(), clientes: new Set() });
        p.cantidad = r3(p.cantidad + (l.cantidad || 0)); p.total = r2(p.total + (l.subtotal || 0));
        if (x.esDev) p.devuelto = r3(p.devuelto - (l.cantidad || 0)); else { p.ventas.add(x.v.id); p.clientes.add(x.clave); }
      }); });
      const lista = Object.values(g).sort((a, b) => a.producto.localeCompare(b.producto, 'es') || (a.anio - b.anio) || (a.mes - b.mes));
      const headers = H(['Producto / servicio', 'Tipo', 'Año', 'Mes', 'Cantidad neta', 'Cant. devuelta', 'Total vendido neto' + s, 'N° ventas', 'N° clientes']);
      const formatos = F([null, null, '0', null, N.CANT, N.CANT, N.MONEDA, N.ENTERO, N.ENTERO]);
      const rows = lista.map(p => R0(p, [p.producto, p.tipo, p.anio ?? '', p.mes ? textoMes(p.mes) : '', p.cantidad, p.devuelto || '', m(p.total), p.ventas.size, p.clientes.size]));
      ctx.append(wb, 'Productos por mes', headers, rows.length ? rows : vacio(headers, 'Sin productos vendidos en este período'), formatos,
        rows.length ? sumas(headers, [off + 4, off + 5, off + 6]) : null);
    }

    // 5) Ventas por mes (neto de devoluciones; mismo cálculo que el resumen de Ventas)
    if (tipo === 'clientes' || tipo === 'general' || tipo === 'ventas') {
      const g = {};
      ventas.forEach(x => {
        const k = (x.negocio || '') + '|' + (x.dia || '').slice(0, 7);
        const p = g[k] || (g[k] = { negocio: x.negocio, anio: x.anio, mes: x.mes, ventas: 0, devs: 0, montoDev: 0, total: 0, neto: 0, costo: 0, clientes: new Set() });
        if (x.esDev) { p.devs++; p.montoDev = r2(p.montoDev + x.total); } else { p.ventas++; p.clientes.add(x.clave); }
        p.total = r2(p.total + x.total); p.neto = r2(p.neto + x.neto); p.costo = r2(p.costo + x.costo);
      });
      const lista = Object.values(g).sort((a, b) => (a.anio - b.anio) || (a.mes - b.mes) || String(a.negocio).localeCompare(String(b.negocio), 'es'));
      const headers = H(['Año', 'Mes', 'N° ventas', 'N° clientes', 'Devoluciones', 'Monto devuelto' + s, 'Total neto' + s, 'Ingreso sin IVA' + s, 'Ganancia bruta' + s]);
      const formatos = F(['0', null, N.ENTERO, N.ENTERO, N.ENTERO, N.MONEDA, N.MONEDA, N.MONEDA, N.MONEDA]);
      const rows = lista.map(p => R0(p, [p.anio ?? '', p.mes ? textoMes(p.mes) : '', p.ventas, p.clientes.size, p.devs, m(p.montoDev), m(p.total), m(p.neto), m(p.neto - p.costo)]));
      ctx.append(wb, 'Ventas por mes', headers, rows.length ? rows : vacio(headers, 'Sin ventas en este período'), formatos,
        rows.length ? sumas(headers, [off + 2, off + 4, off + 5, off + 6, off + 7, off + 8]) : null);
    }
  }

  /* ---------- COMPRAS: detalle por producto y resumen por proveedor y mes ----------
     ctx además: compras, comprasDetalles. Solo lo usa el Reporte General /
     Unificado (el reporte individual ya trae las compras por línea). */
  function hojasCompras(wb, ctx) {
    const N = ctx.NUM, m = n => (n === null || n === undefined || n === '') ? '' : ctx.moneda(Number(n) || 0);
    const s = ctx.sym ? ` (${ctx.sym})` : '';
    const neg = !!ctx.conNegocio, off = neg ? 1 : 0;
    const negocio = typeof ctx.negocio === 'function' ? ctx.negocio : () => '';
    const H = arr => (neg ? ['Negocio'] : []).concat(arr);
    const F = arr => (neg ? [null] : []).concat(arr);
    const vacio = (headers, txt) => [[txt, ...Array(headers.length - 1).fill('')]];
    const sumas = (headers, cols) => ({ sumas: headers.map((_, i) => cols.includes(i) ? true : null), colEtiqueta: 0, etiqueta: 'TOTALES (lo visible)' });
    const det = {};
    (ctx.comprasDetalles || []).forEach(d => { (det[d.compra_id] = det[d.compra_id] || []).push(d); });
    const compras = (ctx.compras || []).map(c => {
      const dia = diaDe(c.fecha, ctx.parse);
      return { c, dia, anio: dia ? Number(dia.slice(0, 4)) : null, mes: dia ? Number(dia.slice(5, 7)) : null,
        negocio: negocio(c) || '', proveedor: String(c.proveedor_nombre || '').trim() || 'Sin proveedor', total: r2(c.total), lineas: det[c.id] || [] };
    }).sort((a, b) => a.dia.localeCompare(b.dia) || String(a.c.numero || '').localeCompare(String(b.c.numero || '')));

    {
      const headers = H(['Proveedor', 'Fecha', 'Año', 'Mes', 'N° compra', 'Estado', 'Forma de pago', 'Producto', 'Cantidad', 'Costo unit.' + s, 'Subtotal línea' + s, 'Total compra' + s + ' (en su 1ra línea)']);
      const formatos = F([null, N.FECHA, '0', null, null, null, null, null, N.CANT, N.MONEDA, N.MONEDA, N.MONEDA]);
      const rows = [];
      compras.forEach(x => {
        const lin = x.lineas.length ? x.lineas : [{ producto_nombre: '(compra sin detalle de productos)', cantidad: null, costo_unitario: null, subtotal: x.total }];
        lin.forEach((l, i) => rows.push((neg ? [x.negocio] : []).concat([x.proveedor, serial(x.dia) ?? '', x.anio ?? '', x.mes ? textoMes(x.mes) : '',
          x.c.numero || '', x.c.estado || '', x.c.metodo_pago_nombre || '', l.producto_nombre || '(sin nombre)',
          l.cantidad === null ? '' : r3(l.cantidad), l.costo_unitario === null ? '' : m(l.costo_unitario), m(l.subtotal != null ? l.subtotal : Number(l.cantidad || 0) * Number(l.costo_unitario || 0)), i === 0 ? m(x.total) : ''])));
      });
      ctx.append(wb, 'Detalle de compras', headers, rows.length ? rows : vacio(headers, 'Sin compras en este período'), formatos,
        rows.length ? sumas(headers, [off + 8, off + 10, off + 11]) : null);
    }
    {
      const g = {};
      compras.forEach(x => {
        const k = (x.negocio || '') + '|' + x.proveedor.toLowerCase() + '|' + (x.dia || '').slice(0, 7);
        const p = g[k] || (g[k] = { negocio: x.negocio, proveedor: x.proveedor, anio: x.anio, mes: x.mes, n: 0, total: 0 });
        p.n++; p.total = r2(p.total + x.total);
      });
      const lista = Object.values(g).sort((a, b) => a.proveedor.localeCompare(b.proveedor, 'es') || (a.anio - b.anio) || (a.mes - b.mes));
      const headers = H(['Proveedor', 'Año', 'Mes', 'N° compras', 'Total' + s]);
      const formatos = F([null, '0', null, N.ENTERO, N.MONEDA]);
      const rows = lista.map(p => (neg ? [p.negocio] : []).concat([p.proveedor, p.anio ?? '', p.mes ? textoMes(p.mes) : '', p.n, m(p.total)]));
      ctx.append(wb, 'Compras por mes', headers, rows.length ? rows : vacio(headers, 'Sin compras en este período'), formatos,
        rows.length ? sumas(headers, [off + 3, off + 4]) : null);
    }
  }

  /* ---------- Columnas Año y Mes automáticas ----------
     Para cualquier hoja con una columna de fecha real ("Fecha…"): agrega
     al FINAL las columnas Año y Mes, así en Excel se filtra por mes sin
     mover ninguna columna, total ni fórmula que ya existía. */
  function conAnioMes(headers, rows, formatos, NUM_FECHA) {
    try {
      if (!Array.isArray(headers) || headers.some(h => /^(Año|Mes)$/i.test(String(h).trim()))) return null;
      const ci = headers.findIndex((h, i) => /^fecha/i.test(String(h).trim()) && formatos && formatos[i] === NUM_FECHA);
      if (ci < 0 || !rows.some(r => typeof r[ci] === 'number')) return null;
      const nRows = rows.map(r => {
        const a = r.slice();
        if (r._z) a._z = r._z;
        while (a.length < headers.length) a.push('');
        const n = r[ci];
        if (typeof n === 'number' && n > 0) {
          const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
          a.push(d.getUTCFullYear(), textoMes(d.getUTCMonth() + 1));
        } else a.push('', '');
        return a;
      });
      return { headers: headers.concat(['Año', 'Mes']), rows: nRows, formatos: formatos.concat(['0', null]) };
    } catch (e) { console.warn('conAnioMes:', e); return null; }
  }

  /* ---------- PANTALLA: "Compras de cada cliente" ----------
     ctx además: fmt(n), esc(s), fmtFecha(iso), desde, hasta, exportar() */
  const P = { ctx: null, ventas: [], mes: '', semana: '', buscar: '', abiertos: new Set(), limite: 60 };
  const $ = id => document.getElementById(id);

  function asegurarPanel() {
    let el = $('cxc-panel');
    if (el) return el;
    const host = $('panel-clientes');
    if (!host) return null;
    if (!document.getElementById('cxc-estilos')) {
      const st = document.createElement('style');
      st.id = 'cxc-estilos';
      st.textContent = `
#cxc-panel{margin-top:18px}
#cxc-panel .cxc-barra{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:12px 16px 4px}
#cxc-panel .cxc-barra select,#cxc-panel .cxc-barra input{width:auto;height:36px;border:1px solid var(--border,#d5dae3);border-radius:8px;padding:0 10px;background:var(--bg-card,#fff);color:var(--text,#1f2937);font-size:13px;min-width:150px;flex:0 1 auto;max-width:100%}
#cxc-panel .cxc-barra input{flex:1 1 200px}
#cxc-panel .cxc-barra button{height:36px;border-radius:8px;border:1px solid var(--accent,#2563eb);background:var(--accent,#2563eb);color:#fff;font-weight:600;font-size:13px;padding:0 14px;cursor:pointer;white-space:nowrap}
#cxc-panel .cxc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;padding:8px 16px}
#cxc-panel .cxc-kpi{border:1px solid var(--border,#e5e7eb);border-radius:10px;padding:8px 12px}
#cxc-panel .cxc-kpi b{display:block;font-size:17px;color:var(--text,#111)}
#cxc-panel .cxc-kpi span{font-size:11.5px;color:var(--text-muted,#6b7280)}
#cxc-panel .cxc-nota{font-size:12px;color:var(--text-muted,#6b7280);padding:0 16px 8px;line-height:1.45}
#cxc-panel table{width:100%;border-collapse:collapse}
#cxc-panel .table-wrap table{min-width:0}
#cxc-panel .cxc-barra select{padding-right:28px}
#cxc-panel .cxc-fila{cursor:pointer}
#cxc-panel .cxc-fila:hover{background:var(--bg-hover,rgba(37,99,235,.06))}
#cxc-panel .cxc-flecha{display:inline-block;width:14px;transition:transform .15s}
#cxc-panel .cxc-fila.abierta .cxc-flecha{transform:rotate(90deg)}
#cxc-panel .cxc-det td{background:var(--bg-soft,rgba(0,0,0,.025));padding:6px 10px 12px}
#cxc-panel .cxc-venta{border:1px solid var(--border,#e5e7eb);border-radius:8px;margin:6px 0;overflow:hidden;background:var(--bg-card,#fff)}
#cxc-panel .cxc-vcab{display:flex;flex-wrap:wrap;gap:4px 14px;justify-content:space-between;padding:7px 10px;font-size:12.5px;background:var(--bg-soft,rgba(0,0,0,.03))}
#cxc-panel .cxc-vcab.dev{color:var(--danger,#dc2626)}
#cxc-panel .cxc-devuelto{padding:4px 10px;font-size:12px;color:var(--danger,#dc2626);background:var(--danger-soft,rgba(220,38,38,.07))}
#cxc-panel .cxc-lin{display:grid;grid-template-columns:1fr auto auto auto;gap:4px 12px;padding:5px 10px;font-size:12.5px;border-top:1px solid var(--border,#eef0f3)}
#cxc-panel .cxc-lin span:not(:first-child){text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
#cxc-panel .cxc-mas{display:block;margin:10px auto 14px;height:34px;padding:0 16px;border-radius:8px;border:1px solid var(--border,#d5dae3);background:var(--bg-card,#fff);color:var(--text,#1f2937);cursor:pointer}
@media (max-width:640px){
  #cxc-panel .cxc-barra select,#cxc-panel .cxc-barra input,#cxc-panel .cxc-barra button{flex:1 1 100%;min-width:0;width:100%}
  #cxc-panel .cxc-ocultar-m{display:none}
  #cxc-panel th,#cxc-panel td{padding-left:8px;padding-right:8px}
  #cxc-panel .cxc-det td{padding:4px 6px 10px}
  #cxc-panel .cxc-lin{grid-template-columns:1fr auto auto;font-size:12px}
  #cxc-panel .cxc-lin .cxc-pu{display:none}
}`;
      document.head.appendChild(st);
    }
    el = document.createElement('div');
    el.id = 'cxc-panel';
    el.className = 'panel-card fade-in';
    el.innerHTML = `
      <div class="panel-header"><div class="panel-title"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>Compras de cada cliente en el período</div></div>
      <div class="cxc-barra">
        <select id="cxc-mes" aria-label="Mes"></select>
        <select id="cxc-semana" aria-label="Semana"></select>
        <input id="cxc-buscar" type="search" placeholder="Buscar cliente, teléfono, N° de venta o producto…" autocomplete="off">
        <button type="button" id="cxc-excel" title="Excel con el detalle de cada compra (cliente, fecha, mes, producto)">⬇ Excel detallado</button>
      </div>
      <div class="cxc-kpis" id="cxc-kpis"></div>
      <div class="cxc-nota">Toca un cliente para ver qué compró, cuándo y cuánto. Usa el período de arriba (por ejemplo "Este año") y aquí elige el mes o la semana. El Excel trae una fila por producto con <b>Año</b> y <b>Mes</b> para filtrar por cliente, mes o producto.</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Cliente</th><th class="th-right">Compras</th><th class="th-right cxc-ocultar-m">Unidades</th><th class="th-right">Total</th><th class="cxc-ocultar-m">Última compra</th></tr></thead>
        <tbody id="cxc-cuerpo"></tbody>
      </table></div>
      <div id="cxc-pie"></div>`;
    host.appendChild(el);
    $('cxc-mes').addEventListener('change', e => { P.mes = e.target.value; P.semana = ''; P.limite = 60; pintar(); });
    $('cxc-semana').addEventListener('change', e => { P.semana = e.target.value; P.limite = 60; pintar(); });
    let t;
    $('cxc-buscar').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { P.buscar = e.target.value; P.limite = 60; pintar(); }, 200); });
    $('cxc-excel').addEventListener('click', () => { if (P.ctx && typeof P.ctx.exportar === 'function') P.ctx.exportar(); });
    $('cxc-cuerpo').addEventListener('click', e => {
      const tr = e.target.closest('tr.cxc-fila'); if (!tr) return;
      const k = tr.dataset.k;
      if (P.abiertos.has(k)) P.abiertos.delete(k); else P.abiertos.add(k);
      pintar();
    });
    $('cxc-pie').addEventListener('click', e => { if (e.target.id === 'cxc-mas') { P.limite += 100; pintar(); } });
    return el;
  }

  function panelClientes(ctx) {
    try {
      if (!asegurarPanel()) return;
      P.ctx = ctx;
      P.ventas = modelo(ctx);
      pintar();
    } catch (e) { console.error('N360ReportesDetalle.panelClientes:', e); }
  }

  function pintar() {
    const ctx = P.ctx; if (!ctx) return;
    const FMS = window.N360FiltroMesSemana;
    if (FMS) { const r = FMS.pintarSelects($('cxc-mes'), $('cxc-semana'), ctx.desde, ctx.hasta, P.mes, P.semana); P.mes = r.mes; P.semana = r.semana; }
    else { $('cxc-mes').style.display = 'none'; $('cxc-semana').style.display = 'none'; }
    const q = String(P.buscar || '').trim().toLowerCase();
    const enRango = P.ventas.filter(x => !FMS || FMS.dentro(x.dia, P.mes, P.semana));
    const clientes = porCliente(enRango).filter(c => !q ||
      [c.cliente, c.telefono, c.negocio].join(' ').toLowerCase().includes(q) ||
      c.ventas.some(x => String(x.numero).toLowerCase().includes(q) || x.lineas.some(l => l.producto.toLowerCase().includes(q))));
    const esc = ctx.esc, fmt = ctx.fmt, ff = d => d ? ctx.fmtFecha(d) : '—';
    const tot = r2(clientes.reduce((s, c) => s + c.total, 0));
    const nCompras = clientes.reduce((s, c) => s + c.compras, 0);
    $('cxc-kpis').innerHTML = `
      <div class="cxc-kpi"><b>${clientes.length}</b><span>clientes con compras</span></div>
      <div class="cxc-kpi"><b>${nCompras}</b><span>compras</span></div>
      <div class="cxc-kpi"><b>${fmt(tot)}</b><span>total vendido (neto de devoluciones)</span></div>
      <div class="cxc-kpi"><b>${fmt(nCompras ? tot / nCompras : 0)}</b><span>compra promedio</span></div>`;
    const cuerpo = $('cxc-cuerpo');
    if (!clientes.length) {
      cuerpo.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:22px;color:var(--text-muted)">${q ? 'Ningún cliente coincide con la búsqueda' : 'Sin compras de clientes en este período'}</td></tr>`;
      $('cxc-pie').innerHTML = '';
      return;
    }
    const vis = clientes.slice(0, P.limite);
    cuerpo.innerHTML = vis.map(c => {
      const abierto = P.abiertos.has(c.clave);
      const cab = `<tr class="cxc-fila${abierto ? ' abierta' : ''}" data-k="${esc(c.clave)}">
        <td><span class="cxc-flecha">▸</span> <strong>${esc(c.cliente)}</strong>${c.negocio ? `<div style="font-size:11.5px;color:var(--text-muted)">${esc(c.negocio)}</div>` : ''}${c.telefono ? `<div style="font-size:11.5px;color:var(--text-muted)">${esc(c.telefono)}</div>` : ''}</td>
        <td class="td-right td-mono">${c.compras}${c.devoluciones ? `<div style="font-size:11px;color:var(--danger)">${c.devoluciones} dev.</div>` : ''}</td>
        <td class="td-right td-mono cxc-ocultar-m">${Number(c.unidades).toLocaleString('es-NI', { maximumFractionDigits: 3 })}</td>
        <td class="td-right td-mono" style="color:var(--accent)">${fmt(c.total)}</td>
        <td class="td-muted cxc-ocultar-m">${ff(c.ultima)}</td></tr>`;
      if (!abierto) return cab;
      const det = c.ventas.slice().sort((a, b) => b.dia.localeCompare(a.dia)).map(x => `
        <div class="cxc-venta">
          <div class="cxc-vcab${x.esDev ? ' dev' : ''}"><span><strong>${esc(x.numero || '—')}</strong> · ${ff(x.dia)}</span><span>${esc(x.metodo)}</span><span><strong>${fmt(x.total)}</strong></span></div>
          ${x.devuelto ? `<div class="cxc-devuelto">↩️ Devuelto ${fmt(x.devuelto.total)} (${esc(x.devuelto.numeros.join(', '))}) · se resta en la fecha de la devolución</div>` : ''}
          ${x.lineas.map(l => `<div class="cxc-lin"><span>${esc(l.producto)}${l.tipo && l.tipo !== 'Producto' ? ` <small style="color:var(--text-muted)">(${esc(l.tipo)})</small>` : ''}</span>
            <span>${l.cantidad !== null ? '× ' + Number(l.cantidad).toLocaleString('es-NI', { maximumFractionDigits: 3 }) : ''}</span>
            <span class="cxc-pu">${l.precio !== null ? fmt(l.precio) : ''}</span>
            <span>${fmt(l.subtotal)}</span></div>`).join('')}
        </div>`).join('');
      return cab + `<tr class="cxc-det"><td colspan="5">${det}</td></tr>`;
    }).join('');
    $('cxc-pie').innerHTML = clientes.length > vis.length
      ? `<button type="button" class="cxc-mas" id="cxc-mas">Mostrar más clientes (${clientes.length - vis.length} restantes)</button>` : '';
  }

  window.N360ReportesDetalle = { modelo, porCliente, hojasExcel, hojasCompras, conAnioMes, panelClientes, _estado: P };
})();
