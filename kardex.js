/* ============================================================
   KARDEX.JS — NEGOCIO360 (Kardex de inventario)
   - SOLO CONSULTA: no escribe en ninguna tabla. Todo se calcula en
     el servidor con funciones de solo lectura (kardex_buscar,
     kardex_producto, kardex_documento, kardex_cuentas).
   - Une ventas, compras, devoluciones, producción, traslados, lotes,
     ajustes y stock compartido sin contar dos veces (reglas en
     kardex/PLAN.md). Lo que no cuadra se muestra como
     "Diferencia sin documento", nunca se esconde.
   - Computadora: tabla. Celular: tarjetas con el saldo visible.
   - Exporta a PDF (carta, con logo) y Excel.
   ============================================================ */
'use strict';

(function () {
  const sb = TX.sb;
  const $ = id => document.getElementById(id);
  const esc = s => (s == null ? '' : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'));
  const POR_PAGINA = 150;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const ST = {
    cuenta: null, cuentas: [], producto: null, datos: null, per: 'mes', desde: null, hasta: null,
    ver: '', mostrar: POR_PAGINA, resultados: [], sel: -1, pedido: 0, buscarPedido: 0,
  };

  /* ---------- formato ---------- */
  const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
  function fmtCant(n) {
    const v = Math.round(num(n) * 1000) / 1000;
    return v.toLocaleString('es-NI', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
  }
  const unidad = () => (ST.datos && ST.datos.producto && ST.datos.producto.unidad) ? ' ' + ST.datos.producto.unidad : '';
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function fFecha(iso) { const d = new Date(iso); return isNaN(d) ? '' : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; }
  function fHora(iso) { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit' }); }
  const fCorta = s => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
  function textoPeriodo() {
    if (!ST.desde && !ST.hasta) return 'Todo el historial';
    return `${fCorta(ST.desde)} al ${fCorta(ST.hasta)}`;
  }

  /* ---------- tipos de movimiento ---------- */
  const RAZONES = {
    transferencia_sucursal: ['🔁', 'Traslado', 'Traslado recibido', 'Traslado enviado'],
    venta_stock_compartido: ['🤝', 'Vendido desde otra sucursal (stock compartido)'],
    edicion_producto: ['✏️', 'Ajuste al editar el producto'],
    conteo_fisico: ['📋', 'Conteo físico'],
    otro: ['✏️', 'Ajuste (otro motivo)'],
    error_anterior: ['🛠️', 'Corrección de un error'],
    inventario_inicial: ['🏁', 'Inventario inicial'],
    anulacion_venta: ['↩️', 'Venta anulada'],
    anulacion_compra: ['✖️', 'Compra anulada'],
    nuevo_lote: ['💊', 'Ingreso de lote'],
    ingreso_lote: ['💊', 'Ingreso de lote'],
    traslado_recibido: ['📥', 'Traído de otra bodega'],
    dano: ['💥', 'Producto dañado'],
    devolucion: ['↩️', 'Devolución de cliente'],
    devolucion_cliente: ['↩️', 'Devolución de cliente'],
    uso_interno: ['🏠', 'Uso interno'],
    vencimiento: ['⏰', 'Producto vencido'],
    robo: ['🚨', 'Robo o pérdida'],
    merma_cancelada: ['↩️', 'Merma cancelada'],
    merma_danado: ['🗑️', 'Merma (dañado)'],
    merma_no_vendido: ['🗑️', 'Merma (no vendido)'],
    merma_otro: ['🗑️', 'Merma (otro)'],
    correccion_traslado: ['🛠️', 'Corrección de traslado'],
    anulacion_traslado: ['↩️', 'Traslado anulado'],
    abrir_insumo: ['🧪', 'Insumo abierto para producción'],
  };
  function tipoInfo(f) {
    const entra = num(f.e) > 0, sale = num(f.s) > 0;
    const cls = f.t === 'diferencia' ? 'd' : (entra ? 'e' : (sale ? 's' : ''));
    switch (f.t) {
      case 'venta': return { ico: '🛒', t: 'Venta', cls };
      case 'sin_existencia': case 'sin_existencia_auto': return { ico: '🧾', t: 'Vendido sin existencia', cls: 'd' };
      case 'anulacion_venta': return { ico: '↩️', t: 'Venta anulada', cls };
      case 'compra': return { ico: '📦', t: 'Compra', cls };
      case 'anulacion_compra': return { ico: '✖️', t: 'Compra anulada', cls };
      case 'produccion': return { ico: '🏭', t: 'Producción', cls };
      case 'produccion_consumo': return { ico: '🏭', t: 'Usado en producción', cls };
      case 'inicial': return { ico: '🏁', t: 'Existencia inicial', cls: '' };
      case 'diferencia': return { ico: '⚠️', t: 'Diferencia sin documento', cls: 'd' };
    }
    if (String(f.t || '').startsWith('mov:')) {
      const r = f.t.slice(4); const m = RAZONES[r];
      if (m) return { ico: m[0], t: (entra && m[2]) || (sale && m[3]) || m[1], cls };
      return { ico: entra ? '➕' : '➖', t: entra ? 'Entrada de inventario' : 'Salida de inventario', cls };
    }
    return { ico: '📄', t: 'Movimiento', cls };
  }
  const textoDoc = f => f.doc || (f.dt === 'movimiento' ? 'Ver' : '');

  /* ---------- servidor ---------- */
  function msgError(e) {
    const m = String((e && (e.message || e.error_description)) || e || '');
    if (/servicio/i.test(m)) return 'Es un servicio: no lleva inventario, por eso no tiene Kardex.';
    if (/no autorizado/i.test(m)) return 'No tienes permiso para ver esa cuenta.';
    if (/no encontrado/i.test(m)) return 'No se encontró. Puede que se haya eliminado.';
    if (/sesi[oó]n/i.test(m)) return 'Tu sesión terminó. Vuelve a entrar.';
    if (/fetch|network|failed|conex/i.test(m)) return 'Sin conexión. Revisa tu internet e intenta de nuevo.';
    return 'No se pudo cargar. Intenta de nuevo.';
  }
  async function rpc(nombre, args) {
    const { data, error } = await sb.rpc(nombre, args);
    if (error) throw error;
    return data;
  }

  /* ---------- cuentas (central → sucursales/bodegas) ---------- */
  async function cargarCuentas() {
    try {
      const data = await rpc('kardex_cuentas', {});
      ST.cuentas = Array.isArray(data) ? data : [];
    } catch (e) { ST.cuentas = []; }
    // Un usuario restringido solo ve otras sucursales/bodegas si también tiene permiso de "Sucursales".
    try {
      const pf = JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null');
      if (pf && pf.tipo !== 'admin' && !(pf.modulos || []).includes('sucursales')) ST.cuentas = ST.cuentas.filter(c => c.propia);
    } catch (_) {}
    if (ST.cuentas.length > 1) {
      $('kx-cuenta').innerHTML = ST.cuentas.map(c => `<option value="${esc(c.propia ? '' : c.cuenta)}">${esc(c.propia ? (c.nombre || 'Mi negocio') + ' (este negocio)' : (c.nombre || 'Sucursal') + (c.tipo === 'bodega' ? ' · bodega' : ''))}</option>`).join('');
      $('kx-cuenta-wrap').hidden = false;
    }
  }
  const pCuenta = () => (ST.cuenta && UUID_RE.test(ST.cuenta) ? ST.cuenta : null);

  /* ---------- buscador ---------- */
  let tBuscar = null;
  function pintarResultados() {
    const box = $('kx-resultados');
    if (!ST.resultados.length) { box.innerHTML = `<div class="kx-res-vacio">Ningún producto coincide.</div>`; box.hidden = false; return; }
    box.innerHTML = ST.resultados.map((p, i) => `
      <button type="button" class="kx-res${i === ST.sel ? ' sel' : ''}" role="option" data-kx-id="${esc(p.id)}">
        <span class="kx-res-n"><b>${esc(p.nombre)}</b><small>${esc([p.sku && ('SKU ' + p.sku), p.codigo_barras, p.categoria].filter(Boolean).join(' · ') || 'Producto')}${p.activo ? '' : ' · inactivo'}</small></span>
        <span class="kx-res-s"><b>${esc(fmtCant(p.stock_actual))}</b>${esc(p.unidad || 'existencia')}</span>
      </button>`).join('');
    box.hidden = false;
  }
  async function buscar(texto, abrirSiUno) {
    const pedido = ++ST.buscarPedido;
    try {
      const data = await rpc('kardex_buscar', { p_texto: texto, p_cuenta: pCuenta(), p_limite: 30 });
      if (pedido !== ST.buscarPedido) return;
      ST.resultados = Array.isArray(data) ? data : [];
      ST.sel = ST.resultados.length ? 0 : -1;
      const q = texto.trim().toLowerCase();
      const exacto = ST.resultados.find(p => q && ((p.codigo_barras || '').toLowerCase() === q || (p.sku || '').toLowerCase() === q));
      if (abrirSiUno && (exacto || ST.resultados.length === 1)) { cerrarResultados(); abrirProducto((exacto || ST.resultados[0]).id); return; }
      pintarResultados();
    } catch (e) {
      if (pedido !== ST.buscarPedido) return;
      $('kx-resultados').innerHTML = `<div class="kx-res-vacio">${esc(msgError(e))}</div>`; $('kx-resultados').hidden = false;
    }
  }
  function cerrarResultados() { $('kx-resultados').hidden = true; }

  /* ---------- período ---------- */
  function calcularPeriodo() {
    const hoy = new Date(), y = hoy.getFullYear(), m = hoy.getMonth();
    if (ST.per === 'mes') { ST.desde = ymd(new Date(y, m, 1)); ST.hasta = ymd(hoy); }
    else if (ST.per === 'mesant') { ST.desde = ymd(new Date(y, m - 1, 1)); ST.hasta = ymd(new Date(y, m, 0)); }
    else if (ST.per === 'anio') { ST.desde = ymd(new Date(y, 0, 1)); ST.hasta = ymd(hoy); }
    else if (ST.per === 'todo') { ST.desde = null; ST.hasta = null; }
    else {
      let d = $('kx-desde').value, h = $('kx-hasta').value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) d = ymd(new Date(y, m, 1));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(h)) h = ymd(hoy);
      if (d > h) [d, h] = [h, d];
      ST.desde = d; ST.hasta = h; $('kx-desde').value = d; $('kx-hasta').value = h;
    }
  }

  /* ---------- cargar Kardex ---------- */
  async function abrirProducto(id) {
    if (!UUID_RE.test(String(id || ''))) return;
    ST.producto = id;
    $('kx-buscar').value = '';
    try { const u = new URL(location.href); u.searchParams.set('producto', id); if (pCuenta()) u.searchParams.set('cuenta', pCuenta()); else u.searchParams.delete('cuenta'); history.replaceState(null, '', u); } catch (_) {}
    await cargarKardex();
  }
  async function cargarKardex() {
    if (!ST.producto) return;
    calcularPeriodo();
    const pedido = ++ST.pedido;
    $('kx-vacio').hidden = true; $('kx-tarjeta').hidden = false;
    $('kx-tabla-wrap').innerHTML = `<div class="kx-cargando"><i></i><br>Armando el Kardex…</div>`;
    $('kx-mas').hidden = true;
    let data;
    try {
      data = await rpc('kardex_producto', { p_producto: ST.producto, p_desde: ST.desde, p_hasta: ST.hasta, p_cuenta: pCuenta() });
      if (!data || !data.producto) throw new Error('Producto no encontrado');
    } catch (e) {
      if (pedido !== ST.pedido) return;
      console.warn('kardex:', e);
      ST.datos = null;
      $('kx-tabla-wrap').innerHTML = `<div class="kx-sinmov">${esc(msgError(e))}<br><br><button type="button" class="tx-btn" id="kx-reintentar">Reintentar</button></div>`;
      const b = $('kx-reintentar'); if (b) b.onclick = cargarKardex;
      return;
    }
    if (pedido !== ST.pedido) return;
    ST.datos = data; ST.mostrar = POR_PAGINA;
    pintarTodo();
  }

  function filasVisibles() {
    const filas = (ST.datos && ST.datos.filas) || [];
    if (!ST.ver) return filas;
    return filas.filter(f => ST.ver === 'e' ? num(f.e) > 0 : ST.ver === 's' ? num(f.s) > 0 : (f.t === 'diferencia' || f.t === 'sin_existencia' || f.t === 'sin_existencia_auto'));
  }

  function pintarProducto() {
    const p = ST.datos.producto, st = num(p.stock_actual);
    const min = p.stock_minimo != null ? num(p.stock_minimo) : null, max = p.stock_maximo != null && num(p.stock_maximo) > 0 ? num(p.stock_maximo) : null;
    let estado = '';
    if (st <= 0) estado = '<span class="kx-chip rojo">Sin existencia</span>';
    else if (min != null && min > 0 && st <= min) estado = '<span class="kx-chip ambar">Bajo el mínimo</span>';
    else if (max != null && st > max) estado = '<span class="kx-chip ambar">Sobre el máximo</span>';
    else estado = '<span class="kx-chip verde">Existencia normal</span>';
    const cuentaNom = pCuenta() ? (ST.cuentas.find(c => c.cuenta === pCuenta()) || {}).nombre : '';
    $('kx-prod').innerHTML = `
      <div class="kx-prod-top">
        <div class="kx-prod-nom">
          <h2>${esc(p.nombre)}</h2>
          <div class="kx-prod-meta">
            ${p.sku ? `<span class="kx-chip mono">SKU ${esc(p.sku)}</span>` : ''}
            ${p.codigo_barras ? `<span class="kx-chip mono">${esc(p.codigo_barras)}</span>` : ''}
            ${p.categoria ? `<span class="kx-chip">${esc(p.categoria)}</span>` : ''}
            ${p.unidad ? `<span class="kx-chip">Unidad: ${esc(p.unidad)}</span>` : ''}
            ${p.activo === false ? '<span class="kx-chip">Inactivo</span>' : ''}
            ${cuentaNom ? `<span class="kx-chip">🏬 ${esc(cuentaNom)}</span>` : ''}
            ${estado}
          </div>
        </div>
      </div>
      <div class="kx-kpis">
        <div class="kx-kpi"><span>Existencia actual</span><b>${esc(fmtCant(st))}${esc(unidad())}</b><small>Hoy, en el sistema</small></div>
        <div class="kx-kpi"><span>Mínimo / Máximo</span><b>${min != null ? esc(fmtCant(min)) : '—'} / ${max != null ? esc(fmtCant(max)) : '—'}</b><small>Definidos en Productos</small></div>
        <div class="kx-kpi"><span>Costo promedio</span><b>${esc(TX.fmtMoneda(p.costo))}</b><small>Costo actual por unidad</small></div>
        <div class="kx-kpi"><span>Valor en inventario</span><b>${esc(TX.fmtMoneda(Math.max(st, 0) * num(p.costo)))}</b><small>Existencia × costo</small></div>
      </div>`;
  }

  function pintarResumen() {
    const d = ST.datos;
    $('kx-resumen').innerHTML = `
      <div class="kx-res-card ini"><span>Saldo inicial</span><b>${esc(fmtCant(d.saldo_inicial))}</b><small>${ST.desde ? 'Al empezar el ' + esc(fCorta(ST.desde)) : 'Antes de todo'}</small></div>
      <div class="kx-res-card ent"><span>Entradas</span><b>+${esc(fmtCant(d.entradas))}</b><small>${esc(textoPeriodo())}</small></div>
      <div class="kx-res-card sal"><span>Salidas</span><b>−${esc(fmtCant(d.salidas))}</b><small>${esc(textoPeriodo())}</small></div>
      <div class="kx-res-card fin"><span>Saldo final</span><b>${esc(fmtCant(d.saldo_final))}</b><small>${ST.hasta ? 'Al cerrar el ' + esc(fCorta(ST.hasta)) : 'Hoy'}</small></div>`;
    const difs = (d.filas || []).filter(f => f.t === 'diferencia');
    const av = $('kx-aviso');
    if (difs.length) {
      const tot = difs.reduce((a, f) => a + num(f.e) - num(f.s), 0);
      av.innerHTML = `<span>⚠️</span><span><b>${difs.length === 1 ? 'Hay 1 diferencia sin documento' : `Hay ${difs.length} diferencias sin documento`}</b> en este período (${tot >= 0 ? '+' : '−'}${esc(fmtCant(Math.abs(tot)))}). Son cambios de existencia que no dejaron registro; el Kardex los muestra para que el saldo sea siempre el real.</span><button type="button" class="tx-btn tx-btn-sm" id="kx-aviso-ver">¿Qué es?</button>`;
      av.hidden = false;
      $('kx-aviso-ver').onclick = () => TX.abrir('kx-modal-ayuda');
    } else av.hidden = true;
    if (d.truncado) {
      av.hidden = false;
      av.insertAdjacentHTML('beforeend', '<span style="display:block;width:100%">Este período tiene demasiados movimientos; elige un período más corto para verlos todos.</span>');
    }
  }

  function celdaDoc(f) {
    const t = textoDoc(f);
    if (!t) return '<span class="kx-doc sin">—</span>';
    if (f.dt && f.di && UUID_RE.test(f.di)) return `<button type="button" class="kx-doc" data-kx-doc="${esc(f.dt)}" data-kx-docid="${esc(f.di)}">${esc(t)}</button>`;
    return `<span class="kx-doc sin">${esc(t)}</span>`;
  }
  function detalleTexto(f) {
    const partes = [];
    if (f.det) partes.push(f.det);
    if (f.u) partes.push('Por: ' + f.u);
    return partes.join(' · ');
  }

  function pintarMovimientos() {
    const d = ST.datos, todas = filasVisibles(), filas = todas.slice(0, ST.mostrar);
    const u = unidad();
    if (!todas.length && !(d.filas || []).length) {
      $('kx-tabla-wrap').innerHTML = `<div class="kx-sinmov">No hubo movimientos en este período.<br>La existencia se mantuvo en <b>${esc(fmtCant(d.saldo_inicial))}${esc(u)}</b>.</div>`;
      $('kx-mas').hidden = true; return;
    }
    const ini = `<tr class="kx-fila-ini"><td class="kx-fecha">${ST.desde ? esc(fCorta(ST.desde)) : '—'}</td><td></td><td><div class="kx-tipo"><span class="kx-ico">🏁</span><div class="kx-tipo-t"><b>Saldo inicial del período</b></div></div></td><td class="n"></td><td class="n"></td><td class="n kx-saldo">${esc(fmtCant(d.saldo_inicial))}</td></tr>`;
    const finCompleto = filas.length === todas.length;
    const fin = finCompleto ? `<tr class="kx-fila-fin"><td class="kx-fecha">${ST.hasta ? esc(fCorta(ST.hasta)) : 'Hoy'}</td><td></td><td><div class="kx-tipo"><span class="kx-ico">🏁</span><div class="kx-tipo-t"><b>Saldo final</b><small>Entradas +${esc(fmtCant(d.entradas))} · Salidas −${esc(fmtCant(d.salidas))}</small></div></div></td><td class="n kx-e">+${esc(fmtCant(d.entradas))}</td><td class="n kx-s">−${esc(fmtCant(d.salidas))}</td><td class="n kx-saldo">${esc(fmtCant(d.saldo_final))}</td></tr>` : '';
    const trs = filas.map(f => {
      const ti = tipoInfo(f), e = num(f.e), s = num(f.s), sal = num(f.sal);
      return `<tr class="${f.t === 'diferencia' ? 'kx-fila-dif' : ''}">
        <td class="kx-fecha">${esc(fFecha(f.f))}<small>${esc(fHora(f.f))}</small></td>
        <td>${celdaDoc(f)}</td>
        <td><div class="kx-tipo"><span class="kx-ico ${ti.cls}">${ti.ico}</span><div class="kx-tipo-t"><b>${esc(ti.t)}</b>${detalleTexto(f) ? `<small>${esc(detalleTexto(f))}</small>` : ''}</div></div></td>
        <td class="n">${e > 0 ? `<span class="kx-e">+${esc(fmtCant(e))}</span>` : '<span class="kx-cero">—</span>'}</td>
        <td class="n">${s > 0 ? `<span class="kx-s">−${esc(fmtCant(s))}</span>` : '<span class="kx-cero">—</span>'}</td>
        <td class="n kx-saldo${sal < 0 ? ' neg' : ''}">${esc(fmtCant(sal))}</td>
      </tr>`;
    }).join('');
    const tarjeta = (cls, ico, icoCls, titulo, sub, cant, saldo, fecha, doc) => `
      <div class="kx-card ${cls}">
        <div class="kx-card-top"><span class="kx-ico ${icoCls}">${ico}</span><div class="kx-tipo-t"><b>${esc(titulo)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div><div class="kx-card-fecha">${fecha}</div></div>
        <div class="kx-card-pie"><span>${doc || ''}</span><span class="kx-card-cant">${cant}</span><span class="kx-card-saldo">Saldo <b>${esc(fmtCant(saldo))}</b></span></div>
      </div>`;
    const cards = tarjeta('ini', '🏁', '', 'Saldo inicial del período', '', '', d.saldo_inicial, ST.desde ? esc(fCorta(ST.desde)) : '', '') +
      filas.map(f => {
        const ti = tipoInfo(f), e = num(f.e), s = num(f.s);
        const cant = e > 0 ? `<span class="kx-e">+${esc(fmtCant(e))}</span>` : (s > 0 ? `<span class="kx-s">−${esc(fmtCant(s))}</span>` : '');
        return tarjeta(f.t === 'diferencia' ? 'dif' : '', ti.ico, ti.cls, ti.t, detalleTexto(f), cant, f.sal, `${esc(fFecha(f.f))}<br>${esc(fHora(f.f))}`, textoDoc(f) ? celdaDoc(f) : '');
      }).join('') +
      (finCompleto ? tarjeta('fin', '🏁', '', 'Saldo final', `Entradas +${fmtCant(d.entradas)} · Salidas −${fmtCant(d.salidas)}`, '', d.saldo_final, ST.hasta ? esc(fCorta(ST.hasta)) : 'Hoy', '') : '');
    const vacioFiltro = !todas.length ? `<div class="kx-sinmov">No hay movimientos de ese tipo en este período.</div>` : '';
    $('kx-tabla-wrap').innerHTML = `
      <table class="kx-tabla">
        <thead><tr><th>Fecha</th><th>Documento</th><th>Movimiento y detalle</th><th class="n">Entrada</th><th class="n">Salida</th><th class="n">Saldo${esc(u)}</th></tr></thead>
        <tbody>${ini}${trs}${fin}</tbody>
      </table>
      ${vacioFiltro}
      <div class="kx-cards">${cards}</div>`;
    const resta = todas.length - filas.length;
    $('kx-mas').hidden = resta <= 0;
    if (resta > 0) $('kx-mas-btn').textContent = `Ver ${Math.min(resta, POR_PAGINA)} movimientos más (quedan ${resta})`;
  }

  function pintarTodo() {
    if (!ST.datos) return;
    pintarProducto(); pintarResumen(); pintarMovimientos();
  }

  /* ---------- documento ---------- */
  async function abrirDocumento(tipo, id) {
    if (!['venta', 'compra', 'produccion', 'movimiento'].includes(tipo) || !UUID_RE.test(id)) return;
    $('kx-doc-cuerpo').innerHTML = '<div class="kx-cargando"><i></i><br>Cargando documento…</div>';
    TX.abrir('kx-modal-doc');
    try {
      const d = await rpc('kardex_documento', { p_tipo: tipo, p_id: id, p_cuenta: pCuenta() });
      $('kx-doc-cuerpo').innerHTML = htmlDocumento(d);
    } catch (e) {
      $('kx-doc-cuerpo').innerHTML = `<div class="kx-sinmov">${esc(msgError(e))}</div>`;
    }
  }
  function datoDoc(t, v) { return v == null || v === '' ? '' : `<div><span>${esc(t)}</span><b>${esc(v)}</b></div>`; }
  function htmlDocumento(d) {
    const nomProd = ST.datos && ST.datos.producto ? String(ST.datos.producto.nombre || '').trim().toLowerCase() : '';
    const estado = d.estado === 'anulada' ? '<span class="kx-chip rojo">Anulada</span>' : (d.estado ? `<span class="kx-chip">${esc(d.estado)}</span>` : '');
    const fechaTxt = d.fecha ? `${fFecha(d.fecha)} ${fHora(d.fecha)}` : '';
    const lineas = (d.lineas || []);
    const tablaLineas = (cols, filaFn) => lineas.length ? `<div class="tx-scroll"><table class="kx-doc-lineas"><thead><tr>${cols}</tr></thead><tbody>${lineas.map(filaFn).join('')}</tbody></table></div>` : '';
    const yo = l => String(l.nombre || '').trim().toLowerCase() === nomProd ? ' class="yo"' : '';
    if (d.tipo === 'venta') {
      return `<div class="kx-doc-cab"><h3>🛒 Venta ${esc(d.numero || '')}</h3>${estado}</div>
        <div class="kx-doc-datos">${datoDoc('Fecha', fechaTxt)}${datoDoc('Cliente', d.cliente || 'Cliente general')}${datoDoc('Vendió', d.usuario)}${datoDoc('Forma de pago', d.metodo)}${datoDoc('Total', TX.fmtMoneda(d.total))}${d.anulada_en ? datoDoc('Anulada el', fFecha(d.anulada_en) + ' ' + fHora(d.anulada_en)) : ''}${datoDoc('Motivo de anulación', d.motivo)}</div>
        ${tablaLineas('<th>Producto</th><th class="n">Cantidad</th><th class="n">Precio</th><th class="n">Subtotal</th>', l => `<tr${yo(l)}><td>${esc(l.nombre)}${l.unidad ? ` <small>(${esc(l.unidad)})</small>` : ''}</td><td class="n">${esc(fmtCant(l.cantidad))}</td><td class="n">${esc(TX.fmtMoneda(l.precio))}</td><td class="n">${esc(TX.fmtMoneda(l.subtotal))}</td></tr>`)}`;
    }
    if (d.tipo === 'compra') {
      return `<div class="kx-doc-cab"><h3>📦 Compra ${esc(d.numero || '')}</h3>${estado}</div>
        <div class="kx-doc-datos">${datoDoc('Fecha', d.fecha_doc ? fCorta(d.fecha_doc) : fechaTxt)}${datoDoc('Proveedor', d.proveedor || 'Sin proveedor')}${datoDoc('Registró', d.usuario)}${datoDoc('Forma de pago', d.metodo)}${datoDoc('Total', TX.fmtMoneda(d.total))}${d.anulada_en ? datoDoc('Anulada el', fFecha(d.anulada_en)) : ''}${datoDoc('Motivo de anulación', d.motivo)}</div>
        ${tablaLineas('<th>Producto</th><th class="n">Cantidad</th><th class="n">Costo</th><th class="n">Subtotal</th>', l => `<tr${yo(l)}><td>${esc(l.nombre)}</td><td class="n">${esc(fmtCant(l.cantidad))}</td><td class="n">${esc(TX.fmtMoneda(l.precio))}</td><td class="n">${esc(TX.fmtMoneda(l.subtotal))}</td></tr>`)}`;
    }
    if (d.tipo === 'produccion') {
      return `<div class="kx-doc-cab"><h3>🏭 Orden de producción ${esc(d.numero || '')}</h3>${estado}</div>
        <div class="kx-doc-datos">${datoDoc('Fecha', fechaTxt)}${datoDoc('Producto terminado', d.terminado)}${datoDoc('Cantidad producida', d.producido != null ? fmtCant(d.producido) : '')}${datoDoc('Responsable', d.usuario)}</div>
        ${tablaLineas('<th>Materia prima usada</th><th class="n">Cantidad</th>', l => `<tr${yo(l)}><td>${esc(l.nombre)}</td><td class="n">${esc(fmtCant(l.cantidad))}</td></tr>`)}`;
    }
    const ti = tipoInfo({ t: 'mov:' + (d.razon || ''), e: num(d.despues) >= num(d.antes) ? 1 : 0, s: num(d.despues) < num(d.antes) ? 1 : 0 });
    return `<div class="kx-doc-cab"><h3>${ti.ico} ${esc(ti.t)}</h3></div>
      <div class="kx-doc-datos">${datoDoc('Fecha', fechaTxt)}${datoDoc('Producto', d.producto)}${datoDoc('Existencia antes', d.antes != null ? fmtCant(d.antes) : '')}${datoDoc('Existencia después', d.despues != null ? fmtCant(d.despues) : '')}${datoDoc('Cantidad', d.cantidad != null ? fmtCant(Math.abs(num(d.cantidad))) : '')}</div>
      ${d.nota ? `<p style="font-size:13.5px;color:var(--text-secondary);overflow-wrap:anywhere"><b style="color:var(--text-primary)">Nota:</b> ${esc(d.nota)}</p>` : ''}`;
  }

  /* ---------- exportar ---------- */
  function nombreArchivo(ext) {
    const p = ST.datos.producto;
    const base = String(p.nombre || 'producto').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').slice(0, 40) || 'producto';
    return `Kardex_${base}_${ST.desde || 'inicio'}_${ST.hasta || ymd(new Date())}.${ext}`;
  }
  function filasExport() {
    return filasVisibles().map(f => {
      const ti = tipoInfo(f);
      return { fecha: `${fFecha(f.f)} ${fHora(f.f)}`, doc: f.doc || '', tipo: ti.t, det: detalleTexto(f), e: num(f.e), s: num(f.s), sal: num(f.sal), dif: f.t === 'diferencia' };
    });
  }
  const nombreNegocio = () => (TX.empresaConfig && TX.empresaConfig.nombre_comercial) || 'Mi negocio';
  function cargarScript(src) {
    return new Promise((ok, mal) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => mal(new Error('No se pudo cargar ' + src)); document.head.appendChild(s); });
  }
  async function colorMarca() {
    try {
      const { data } = await sb.from('configuracion_proforma').select('color_principal').eq('auth_user_id', TX.userId).maybeSingle();
      if (data && /^#?[0-9a-f]{6}$/i.test(data.color_principal || '')) return data.color_principal.replace(/^#?/, '#');
    } catch (_) {}
    return '#1b3a8a';
  }
  const hexRgb = h => { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  async function cargarLogo() {
    try {
      const url = TX.empresaConfig && TX.empresaConfig.logo_principal_url;
      if (!url) return null;
      const blob = await (await fetch(url)).blob();
      const dataUrl = await new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(blob); });
      const img = new Image(); await new Promise(ok => { img.onload = ok; img.onerror = ok; img.src = dataUrl; });
      if (!img.naturalWidth) return null;
      return { dataUrl, formato: /png/i.test(blob.type) ? 'PNG' : 'JPEG', w: img.naturalWidth, h: img.naturalHeight };
    } catch (_) { return null; }
  }

  async function exportarPDF() {
    if (!ST.datos) return;
    const btn = $('kx-pdf'); btn.disabled = true;
    try {
      if (!window.jspdf || !window.jspdf.jsPDF) await cargarScript('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js');
      const { jsPDF } = window.jspdf;
      const doc0 = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
      if (typeof doc0.autoTable !== 'function') await cargarScript('https://cdn.jsdelivr.net/npm/jspdf-autotable@3.7.1/dist/jspdf.plugin.autotable.min.js');
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter', compress: true });
      const san = t => String(t == null ? '' : t).replace(/\u2212/g, '-').replace(/[^\x00-\xFF]/g, '');
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 12;
      const rgb = hexRgb(await colorMarca());
      const luz = (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000, txt = luz > 150 ? [20, 20, 30] : [255, 255, 255];
      const p = ST.datos.producto, d = ST.datos;
      doc.setFillColor(rgb[0], rgb[1], rgb[2]); doc.rect(0, 0, W, 26, 'F');
      let tx = M;
      const logo = await cargarLogo();
      if (logo) { try { const k = Math.min(30 / logo.w, 18 / logo.h, 1), lw = logo.w * k, lh = logo.h * k; doc.addImage(logo.dataUrl, logo.formato, M, (26 - lh) / 2, lw, lh); tx = M + lw + 5; } catch (_) {} }
      doc.setTextColor(txt[0], txt[1], txt[2]);
      doc.setFont(undefined, 'bold'); doc.setFontSize(15); doc.text(san(doc.splitTextToSize(nombreNegocio(), W - tx - 80)[0]), tx, 12);
      doc.setFont(undefined, 'normal'); doc.setFontSize(10.5); doc.text('Kardex de inventario (unidades)', tx, 19.5);
      doc.setFontSize(8.5); const ah = new Date();
      doc.text(san(`Generado: ${fFecha(ah)} ${fHora(ah)}`), W - M, 11, { align: 'right' });
      doc.text(san(`Período: ${textoPeriodo()}`), W - M, 17, { align: 'right' });
      let y = 34;
      doc.setTextColor(20, 20, 30); doc.setFont(undefined, 'bold'); doc.setFontSize(13);
      doc.text(san(doc.splitTextToSize(p.nombre || '', W - 2 * M)[0]), M, y); y += 5.5;
      doc.setFont(undefined, 'normal'); doc.setFontSize(9); doc.setTextColor(90, 90, 110);
      const cuentaNom = pCuenta() ? (ST.cuentas.find(c => c.cuenta === pCuenta()) || {}).nombre : '';
      doc.text(san([p.sku && 'SKU: ' + p.sku, p.codigo_barras && 'Código: ' + p.codigo_barras, p.categoria && 'Categoría: ' + p.categoria, p.unidad && 'Unidad: ' + p.unidad, cuentaNom && 'Sucursal: ' + cuentaNom].filter(Boolean).join('   ·   ') || ' '), M, y); y += 5;
      const tarjetas = [['Saldo inicial', fmtCant(d.saldo_inicial)], ['Entradas', '+' + fmtCant(d.entradas)], ['Salidas', '-' + fmtCant(d.salidas)], ['Saldo final', fmtCant(d.saldo_final)], ['Existencia actual', fmtCant(p.stock_actual)]];
      const aw = (W - 2 * M - 4 * 3) / 5;
      tarjetas.forEach((c, i) => {
        const x = M + i * (aw + 3);
        doc.setDrawColor(222, 222, 232); doc.setFillColor(247, 247, 251); doc.roundedRect(x, y, aw, 14, 2, 2, 'FD');
        doc.setTextColor(110, 110, 130); doc.setFontSize(7.5); doc.text(c[0], x + 3, y + 5);
        doc.setTextColor(20, 20, 30); doc.setFontSize(11); doc.setFont(undefined, 'bold'); doc.text(san(c[1]), x + 3, y + 11.5); doc.setFont(undefined, 'normal');
      });
      y += 19;
      const filas = filasExport();
      const body = [[{ content: 'Saldo inicial del período', colSpan: 6, styles: { fontStyle: 'bold' } }, { content: fmtCant(d.saldo_inicial), styles: { fontStyle: 'bold', halign: 'right' } }]]
        .concat(filas.map(f => [san(f.fecha), san(f.doc), san(f.tipo), san(f.det), f.e ? '+' + fmtCant(f.e) : '', f.s ? '-' + fmtCant(f.s) : '', fmtCant(f.sal)]));
      const marcasDif = [false].concat(filas.map(f => f.dif));
      doc.autoTable({
        startY: y, margin: { left: M, right: M, bottom: 14 },
        head: [['Fecha', 'Documento', 'Movimiento', 'Detalle', 'Entrada', 'Salida', 'Saldo']],
        body,
        foot: ST.ver ? undefined : [[{ content: 'Saldo final', colSpan: 4 }, '+' + fmtCant(d.entradas), '-' + fmtCant(d.salidas), fmtCant(d.saldo_final)]],
        showHead: 'everyPage', showFoot: 'lastPage', theme: 'striped',
        headStyles: { fillColor: rgb, textColor: txt, fontSize: 8 },
        footStyles: { fillColor: [237, 238, 245], textColor: [20, 20, 30], fontStyle: 'bold', fontSize: 8.5, halign: 'right' },
        styles: { fontSize: 7.8, cellPadding: 1.6, valign: 'middle', overflow: 'linebreak' },
        columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 24 }, 2: { cellWidth: 42 }, 4: { halign: 'right', cellWidth: 20 }, 5: { halign: 'right', cellWidth: 20 }, 6: { halign: 'right', cellWidth: 22, fontStyle: 'bold' } },
        didParseCell: h => {
          if (h.section === 'head' && h.column.index >= 4) h.cell.styles.halign = 'right';
          if (h.section === 'body') {
            if (marcasDif[h.row.index]) h.cell.styles.fillColor = [255, 244, 214];
            if (h.column.index === 4 && h.row.index > 0) h.cell.styles.textColor = [22, 128, 61];
            if (h.column.index === 5 && h.row.index > 0) h.cell.styles.textColor = [192, 38, 38];
          }
        },
      });
      const n = doc.internal.getNumberOfPages();
      for (let i = 1; i <= n; i++) {
        doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(140, 140, 160);
        doc.text('Kardex: solo consulta. Las "Diferencias sin documento" son cambios de existencia que no dejaron registro.', M, H - 6);
        doc.text(`Página ${i} de ${n}`, W - M, H - 6, { align: 'right' });
      }
      doc.save(nombreArchivo('pdf'));
      TX.toast('PDF descargado.');
    } catch (e) {
      console.error('kardex pdf:', e); TX.toast('No se pudo crear el PDF. Revisa tu internet.', 'error');
    } finally { btn.disabled = false; }
  }

  async function exportarExcel() {
    if (!ST.datos) return;
    const btn = $('kx-xls'); btn.disabled = true;
    try {
      if (!window.ExcelJS) await cargarScript('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js');
      const p = ST.datos.producto, d = ST.datos;
      const wb = new ExcelJS.Workbook(); wb.creator = 'Negocio360';
      const ws = wb.addWorksheet('Kardex', { views: [{ state: 'frozen', ySplit: 8 }], pageSetup: { orientation: 'landscape', paperSize: 1, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
      ws.columns = [{ width: 18 }, { width: 14 }, { width: 30 }, { width: 52 }, { width: 12 }, { width: 12 }, { width: 13 }];
      const color = (await colorMarca()).replace('#', '').toUpperCase();
      ws.mergeCells('A1:G1'); ws.getCell('A1').value = nombreNegocio(); ws.getCell('A1').font = { bold: true, size: 15 };
      ws.mergeCells('A2:G2'); ws.getCell('A2').value = 'Kardex de inventario (unidades) — solo consulta'; ws.getCell('A2').font = { size: 11, color: { argb: 'FF555570' } };
      ws.mergeCells('A3:G3'); ws.getCell('A3').value = `Producto: ${p.nombre || ''}${p.sku ? '  ·  SKU: ' + p.sku : ''}${p.codigo_barras ? '  ·  Código: ' + p.codigo_barras : ''}${p.unidad ? '  ·  Unidad: ' + p.unidad : ''}`; ws.getCell('A3').font = { bold: true };
      ws.mergeCells('A4:G4'); ws.getCell('A4').value = `Período: ${textoPeriodo()}    ·    Generado: ${fFecha(new Date())} ${fHora(new Date())}`;
      ws.getRow(5).values = ['Saldo inicial', d.saldo_inicial, 'Entradas', d.entradas, 'Salidas', d.salidas, ''];
      ws.getRow(6).values = ['Saldo final', d.saldo_final, 'Existencia actual', p.stock_actual, '', '', ''];
      [5, 6].forEach(r => { ws.getRow(r).font = { bold: true }; ['B', 'D', 'F'].forEach(c => { ws.getCell(c + r).numFmt = '#,##0.###'; ws.getCell(c + r).alignment = { horizontal: 'left' }; }); });
      const H = 8;
      ws.getRow(H).values = ['Fecha', 'Documento', 'Movimiento', 'Detalle', 'Entrada', 'Salida', 'Saldo'];
      ws.getRow(H).eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + color } }; c.alignment = { vertical: 'middle' }; });
      let r = H + 1;
      ws.getRow(r).values = ['', '', 'Saldo inicial del período', '', null, null, d.saldo_inicial]; ws.getRow(r).font = { bold: true }; r++;
      filasExport().forEach(f => {
        const row = ws.getRow(r++);
        row.values = [f.fecha, f.doc, f.tipo, f.det, f.e || null, f.s || null, f.sal];
        row.getCell(4).alignment = { wrapText: true, vertical: 'top' };
        if (f.e) row.getCell(5).font = { color: { argb: 'FF16803D' } };
        if (f.s) row.getCell(6).font = { color: { argb: 'FFC02626' } };
        if (f.dif) row.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF4D6' } }; });
      });
      const last = r - 1;
      if (!ST.ver) { ws.getRow(r).values = ['', '', 'Saldo final', '', d.entradas, d.salidas, d.saldo_final]; ws.getRow(r).font = { bold: true }; r++; }
      for (let i = H + 1; i < r; i++) ['E', 'F', 'G'].forEach(c => { ws.getCell(c + i).numFmt = '#,##0.###'; });
      ws.autoFilter = { from: { row: H, column: 1 }, to: { row: Math.max(last, H), column: 7 } };
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombreArchivo('xlsx');
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      TX.toast('Excel descargado.');
    } catch (e) {
      console.error('kardex excel:', e); TX.toast('No se pudo crear el Excel. Revisa tu internet.', 'error');
    } finally { btn.disabled = false; }
  }

  /* ---------- tutorial ---------- */
  const PASOS_TUTORIAL = [
    { icono: '📒', titulo: 'Bienvenido al Kardex', texto: 'Aquí ves la historia completa de cada producto: todo lo que entró, todo lo que salió y la existencia que quedó después de cada movimiento. Es solo de consulta: no cambia nada.' },
    { icono: '🔎', titulo: 'Busca el producto', texto: 'Escribe el nombre, el SKU o el código de barras. También puedes pasar el producto por el lector y se abre solo.' },
    { icono: '📅', titulo: 'Elige el período', texto: 'Este mes, el mes anterior, el año, todo el historial o un rango de fechas. Verás el saldo con el que empezó el período y con el que terminó.' },
    { icono: '🧾', titulo: 'Toca un documento', texto: 'Cada venta, compra, producción o ajuste tiene su número. Tócalo para ver el detalle sin salir del Kardex.' },
    { icono: '⚠️', titulo: 'Diferencias sin documento', texto: 'Si la existencia cambió alguna vez sin dejar registro, el Kardex lo muestra en una línea amarilla. Así el saldo siempre coincide con tu existencia real.' },
    { icono: '⬇️', titulo: 'Descarga o imprime', texto: 'Con los botones PDF y Excel te llevas el Kardex del período, con el logo de tu negocio, para tu contador o tus archivos.' },
  ];
  function tutorial(forzar) {
    try {
      if (!window.Negocio360Tutorial) return;
      if (forzar) window.Negocio360Tutorial.mostrar('kardex', PASOS_TUTORIAL);
      else window.Negocio360Tutorial.verificarYMostrar('kardex', PASOS_TUTORIAL);
    } catch (_) {}
  }

  /* ---------- eventos ---------- */
  function eventos() {
    const inp = $('kx-buscar');
    inp.addEventListener('input', () => {
      clearTimeout(tBuscar);
      const v = inp.value;
      if (!v.trim()) { ST.buscarPedido++; cerrarResultados(); return; }
      tBuscar = setTimeout(() => buscar(v, false), 250);
    });
    inp.addEventListener('focus', () => { if (inp.value.trim() && ST.resultados.length) pintarResultados(); });
    inp.addEventListener('keydown', e => {
      const box = $('kx-resultados');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (box.hidden || !ST.resultados.length) return;
        e.preventDefault();
        ST.sel = (ST.sel + (e.key === 'ArrowDown' ? 1 : -1) + ST.resultados.length) % ST.resultados.length;
        pintarResultados();
        const s = box.querySelector('.kx-res.sel'); if (s) s.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault(); clearTimeout(tBuscar);
        const v = inp.value.trim(); if (!v) return;
        if (!box.hidden && ST.sel >= 0 && ST.resultados[ST.sel]) { cerrarResultados(); abrirProducto(ST.resultados[ST.sel].id); }
        else buscar(v, true);
      } else if (e.key === 'Escape') cerrarResultados();
    });
    $('kx-resultados').addEventListener('click', e => {
      const b = e.target.closest('[data-kx-id]'); if (!b) return;
      cerrarResultados(); abrirProducto(b.getAttribute('data-kx-id'));
    });
    document.addEventListener('click', e => { if (!e.target.closest('.kx-buscar-wrap')) cerrarResultados(); });
    $('kx-cuenta').addEventListener('change', () => {
      ST.cuenta = $('kx-cuenta').value || null;
      ST.producto = null; ST.datos = null; ST.resultados = [];
      $('kx-tarjeta').hidden = true; $('kx-vacio').hidden = false;
      try { const u = new URL(location.href); u.searchParams.delete('producto'); if (pCuenta()) u.searchParams.set('cuenta', pCuenta()); else u.searchParams.delete('cuenta'); history.replaceState(null, '', u); } catch (_) {}
      inp.value = ''; inp.focus();
    });
    document.querySelectorAll('.kx-per').forEach(b => b.addEventListener('click', () => {
      document.querySelectorAll('.kx-per').forEach(x => x.classList.toggle('on', x === b));
      ST.per = b.getAttribute('data-per');
      $('kx-rango').hidden = ST.per !== 'rango';
      if (ST.per === 'rango') {
        if (!$('kx-desde').value) $('kx-desde').value = ST.desde || ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
        if (!$('kx-hasta').value) $('kx-hasta').value = ST.hasta || ymd(new Date());
        return;
      }
      cargarKardex();
    }));
    $('kx-rango-ver').addEventListener('click', cargarKardex);
    $('kx-ver').addEventListener('change', () => { ST.ver = $('kx-ver').value; ST.mostrar = POR_PAGINA; if (ST.datos) pintarMovimientos(); });
    $('kx-mas-btn').addEventListener('click', () => { ST.mostrar += POR_PAGINA; pintarMovimientos(); });
    $('kx-tabla-wrap').addEventListener('click', e => {
      const b = e.target.closest('[data-kx-doc]'); if (!b) return;
      abrirDocumento(b.getAttribute('data-kx-doc'), b.getAttribute('data-kx-docid'));
    });
    $('kx-pdf').addEventListener('click', exportarPDF);
    $('kx-xls').addEventListener('click', exportarExcel);
    $('kx-ayuda').addEventListener('click', () => TX.abrir('kx-modal-ayuda'));
    $('kx-ver-tutorial').addEventListener('click', () => { TX.cerrar('kx-modal-ayuda'); tutorial(true); });
    ['kx-modal-doc', 'kx-modal-ayuda'].forEach(id => $(id).addEventListener('mousedown', e => { if (e.target.id === id) TX.cerrar(id); }));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') ['kx-modal-doc', 'kx-modal-ayuda'].forEach(id => TX.cerrar(id)); });
  }

  TX.init(async () => {
    eventos();
    await cargarCuentas();
    const q = new URLSearchParams(location.search);
    const c = q.get('cuenta');
    if (c && UUID_RE.test(c) && ST.cuentas.some(x => x.cuenta === c && !x.propia)) { ST.cuenta = c; $('kx-cuenta').value = c; }
    const pid = q.get('producto');
    if (pid && UUID_RE.test(pid)) abrirProducto(pid);
    else $('kx-buscar').focus();
    tutorial(false);
  });
})();
