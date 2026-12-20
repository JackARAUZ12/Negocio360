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
    ver: '', mostrar: POR_PAGINA, resultados: [], sel: -1, pedido: 0, buscarPedido: 0, vista: 'producto',
    modo: (() => { try { return localStorage.getItem('n360_kx_modo') === 'v' ? 'v' : 'u'; } catch (_) { return 'u'; } })(),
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
      $('kx-cuenta').innerHTML = ST.cuentas.map(c => `<option value="${esc(c.propia ? '' : c.cuenta)}">${esc(nombreCuenta(c))}</option>`).join('') +
        `<option value="__todas" id="kx-op-todas" hidden>Todas las sucursales y bodegas (consolidado)</option>`;
      $('kx-cuenta-wrap').hidden = false;
    }
  }
  const nombreCuenta = c => c.propia ? (c.nombre || 'Mi negocio') + ' (este negocio)' : (c.nombre || 'Sucursal') + (c.tipo === 'bodega' ? ' · bodega' : '');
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
    cargarLotes(pedido);
  }

  /* ---------- lotes ---------- */
  async function cargarLotes(pedido) {
    const box = $('kx-lotes'); box.hidden = true; box.innerHTML = '';
    let d;
    try { d = await rpc('kardex_lotes', { p_producto: ST.producto, p_cuenta: pCuenta() }); } catch (e) { console.warn('kardex lotes:', e); return; }
    if (pedido !== ST.pedido || !d || !(d.lotes || []).length) return;
    ST.lotes = d; pintarLotes(); box.hidden = false;
  }
  const ESTADO_LOTE = { vencido: ['rojo', 'Vencido'], por_vencer: ['ambar', 'Vence pronto'], vigente: ['verde', 'Vigente'], sin_fecha: ['', 'Sin fecha'] };
  function pintarLotes() {
    const d = ST.lotes, M = n => esc(TX.fmtMoneda(n)), u = unidad();
    const chip = l => { const e = ESTADO_LOTE[l.estado] || ESTADO_LOTE.sin_fecha; return `<span class="kx-chip ${e[0]}">${e[1]}${l.vence ? ' · ' + esc(fCorta(l.vence)) : ''}</span>${l.activo ? '' : ' <span class="kx-chip">Inactivo</span>'}`; };
    const otras = n => n > 0.0005 ? `<span class="kx-s">−${esc(fmtCant(n))}</span>` : n < -0.0005 ? `<span class="kx-e">+${esc(fmtCant(-n))}</span>` : '<span class="kx-cero">—</span>';
    const movs = l => `<div class="kx-lote-movs">${(l.movs || []).map(m => {
        const t = m.t === 'entrada_lote' ? '📥 Entró al lote' + (m.doc ? '' : ' (ingreso manual)') : m.t === 'venta' ? '🛒 Venta' : m.t === 'venta_anulada' ? '↩️ Venta anulada (el sistema no repuso el lote)' : '📤 Devolución al proveedor';
        const doc = m.dt && m.di && UUID_RE.test(m.di) ? `<button type="button" class="kx-doc" data-kx-doc="${esc(m.dt)}" data-kx-docid="${esc(m.di)}">${esc(m.doc || 'Ver')}</button>` : (m.doc ? `<span class="kx-doc sin">${esc(m.doc)}</span>` : '');
        return `<div><span class="f">${esc(fFecha(m.f))}</span>${doc}<span>${esc(t)}${m.det ? ' · ' + esc(m.det) : ''}</span><span class="c ${m.e ? 'kx-e' : 'kx-s'}">${m.e ? '+' + esc(fmtCant(m.e)) : '−' + esc(fmtCant(m.s))}</span></div>`; }).join('')}
        ${Math.abs(num(l.otras)) > 0.0005 ? `<div><span class="f"></span><span>${num(l.otras) > 0 ? '📦 Salidas por vencimiento (el sistema no anotó de qué lote salieron)' : '✏️ Ajuste a favor (sin documento por lote)'}</span><span class="c ${num(l.otras) > 0 ? 'kx-s' : 'kx-e'}">${num(l.otras) > 0 ? '−' : '+'}${esc(fmtCant(Math.abs(num(l.otras))))}</span></div>` : ''}
        <div><span class="f"></span><b>Existencia del lote</b><span class="c">${esc(fmtCant(l.actual))}</span></div></div>`;
    const filas = d.lotes.map((l, i) => `<tr class="kx-lote-fila" data-kx-lote="${i}"><td><b>${esc(l.lote || 'Sin número')}</b><small style="display:block;color:var(--text-muted);font-size:11.5px">${l.compra ? 'Compra ' + esc(l.compra) : 'Entró el ' + esc(fFecha(l.creado))}</small></td>
      <td>${chip(l)}</td><td class="n">${esc(fmtCant(l.inicial))}</td><td class="n">${num(l.vendido) ? `<span class="kx-s">−${esc(fmtCant(l.vendido))}</span>` : '<span class="kx-cero">—</span>'}</td>
      <td class="n">${num(l.devuelto) ? `<span class="kx-s">−${esc(fmtCant(l.devuelto))}</span>` : '<span class="kx-cero">—</span>'}</td><td class="n">${otras(num(l.otras))}</td>
      <td class="n kx-saldo">${esc(fmtCant(l.actual))}</td><td class="n">${M(l.valor)}</td></tr>
      <tr class="kx-lote-det" data-kx-lote-det="${i}" hidden><td colspan="8">${movs(l)}</td></tr>`).join('');
    const cards = d.lotes.map((l, i) => `<div class="kx-card"><div class="kx-card-top"><div class="kx-tipo-t"><b>Lote ${esc(l.lote || 'sin número')}</b><small>${chip(l)}</small></div><div class="kx-card-fecha"><b style="color:var(--text-primary);font-size:15px">${esc(fmtCant(l.actual))}</b><br>${M(l.valor)}</div></div>
      <div class="kx-card-val"><span>Entró <b>${esc(fmtCant(l.inicial))}</b></span><span>Vendido <b>${esc(fmtCant(l.vendido))}</b></span>${num(l.devuelto) ? `<span>Devuelto <b>${esc(fmtCant(l.devuelto))}</b></span>` : ''}${Math.abs(num(l.otras)) > 0.0005 ? `<span>Por vencimiento <b>${esc(fmtCant(l.otras))}</b></span>` : ''}</div>
      <details><summary style="font-size:12.5px;color:var(--accent);cursor:pointer">Ver movimientos del lote</summary>${movs(l)}</details></div>`).join('');
    const sinLote = num(d.sin_lote);
    $('kx-lotes').innerHTML = `<div class="kx-lotes-cab"><div><b>💊 Lotes (${d.lotes.length})</b><br><small>En lotes: ${esc(fmtCant(d.suma_lotes))}${esc(u)} · ${Math.abs(sinLote) < 0.0005 ? 'cuadra con la existencia del producto' : sinLote > 0 ? `${esc(fmtCant(sinLote))}${esc(u)} sin lote asignado` : `los lotes tienen ${esc(fmtCant(-sinLote))}${esc(u)} más que la existencia`}</small></div><small>Toca un lote para ver sus movimientos</small></div>
      <div class="kx-tabla-wrap"><table class="kx-tabla"><thead><tr><th>Lote</th><th>Vencimiento</th><th class="n">Entró</th><th class="n">Vendido</th><th class="n">Devuelto</th><th class="n">Por vencimiento</th><th class="n">Existencia</th><th class="n">Valor</th></tr></thead><tbody>${filas}</tbody></table><div class="kx-cards">${cards}</div></div>`;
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
        <div class="kx-kpi"><span>Costo promedio${ST.hasta && !hastaHoy() ? ' al ' + esc(fCorta(ST.hasta)) : ''}</span><b>${ST.datos.costo_final != null ? esc(TX.fmtMoneda(ST.datos.costo_final)) : '—'}</b><small>${costoNota(p)}</small></div>
        <div class="kx-kpi"><span>Valor en inventario${ST.hasta && !hastaHoy() ? ' al ' + esc(fCorta(ST.hasta)) : ''}</span><b>${esc(TX.fmtMoneda(ST.datos.valor_final))}</b><small>Existencia × costo promedio</small></div>
      </div>`;
  }

  const hastaHoy = () => !ST.hasta || ST.hasta >= ymd(new Date());
  function costoNota(p) {
    const cp = ST.datos.costo_final, cs = num(p.costo);
    if (cp == null) return 'Sin compras con costo';
    if (cs > 0 && Math.abs(num(cp) - cs) > Math.max(0.01, cs * 0.005)) return 'En Productos: ' + esc(TX.fmtMoneda(cs));
    return 'Promedio ponderado (NIC 2)';
  }
  function pintarResumen() {
    const d = ST.datos;
    $('kx-resumen').innerHTML = `
      <div class="kx-res-card ini"><span>Saldo inicial</span><b>${esc(fmtCant(d.saldo_inicial))}</b><span class="kx-val">${esc(TX.fmtMoneda(d.valor_inicial))}</span><small>${ST.desde ? 'Al empezar el ' + esc(fCorta(ST.desde)) : 'Antes de todo'}</small></div>
      <div class="kx-res-card ent"><span>Entradas</span><b>+${esc(fmtCant(d.entradas))}</b><span class="kx-val">${esc(TX.fmtMoneda(d.valor_entradas))}</span><small>${esc(textoPeriodo())}</small></div>
      <div class="kx-res-card sal"><span>Salidas</span><b>−${esc(fmtCant(d.salidas))}</b><span class="kx-val">${esc(TX.fmtMoneda(d.valor_salidas))}</span><small>${esc(textoPeriodo())}</small></div>
      <div class="kx-res-card fin"><span>Saldo final</span><b>${esc(fmtCant(d.saldo_final))}</b><span class="kx-val">${esc(TX.fmtMoneda(d.valor_final))}</span><small>${ST.hasta ? 'Al cerrar el ' + esc(fCorta(ST.hasta)) : 'Hoy'}</small></div>`;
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
    const u = unidad(), V = ST.modo === 'v', M = n => esc(TX.fmtMoneda(n));
    if (!todas.length && !(d.filas || []).length) {
      $('kx-tabla-wrap').innerHTML = `<div class="kx-sinmov">No hubo movimientos en este período.<br>La existencia se mantuvo en <b>${esc(fmtCant(d.saldo_inicial))}${esc(u)}</b>${V ? ` (${M(d.valor_inicial)})` : ''}.</div>`;
      $('kx-mas').hidden = true; return;
    }
    const finCompleto = filas.length === todas.length;
    const cel = (n, cls) => n > 0 ? `<span class="${cls}">${cls === 'kx-e' ? '+' : '−'}${esc(fmtCant(n))}</span>` : '<span class="kx-cero">—</span>';
    const tipoCel = (ico, icoCls, titulo, sub) => `<div class="kx-tipo"><span class="kx-ico ${icoCls}">${ico}</span><div class="kx-tipo-t"><b>${esc(titulo)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div></div>`;
    let thead, ini, fin, trs;
    if (!V) {
      thead = `<tr><th>Fecha</th><th>Documento</th><th>Movimiento y detalle</th><th class="n">Entrada</th><th class="n">Salida</th><th class="n">Saldo${esc(u)}</th></tr>`;
      ini = `<tr class="kx-fila-ini"><td class="kx-fecha">${ST.desde ? esc(fCorta(ST.desde)) : '—'}</td><td></td><td>${tipoCel('🏁', '', 'Saldo inicial del período')}</td><td class="n"></td><td class="n"></td><td class="n kx-saldo">${esc(fmtCant(d.saldo_inicial))}</td></tr>`;
      fin = `<tr class="kx-fila-fin"><td class="kx-fecha">${ST.hasta ? esc(fCorta(ST.hasta)) : 'Hoy'}</td><td></td><td>${tipoCel('🏁', '', 'Saldo final', `Entradas +${fmtCant(d.entradas)} · Salidas −${fmtCant(d.salidas)}`)}</td><td class="n kx-e">+${esc(fmtCant(d.entradas))}</td><td class="n kx-s">−${esc(fmtCant(d.salidas))}</td><td class="n kx-saldo">${esc(fmtCant(d.saldo_final))}</td></tr>`;
      trs = filas.map(f => {
        const ti = tipoInfo(f), sal = num(f.sal);
        return `<tr class="${f.t === 'diferencia' ? 'kx-fila-dif' : ''}">
          <td class="kx-fecha">${esc(fFecha(f.f))}<small>${esc(fHora(f.f))}</small></td><td>${celdaDoc(f)}</td>
          <td>${tipoCel(ti.ico, ti.cls, ti.t, detalleTexto(f))}</td>
          <td class="n">${cel(num(f.e), 'kx-e')}</td><td class="n">${cel(num(f.s), 'kx-s')}</td>
          <td class="n kx-saldo${sal < 0 ? ' neg' : ''}">${esc(fmtCant(sal))}</td></tr>`;
      }).join('');
    } else {
      thead = `<tr class="kx-grupo"><th colspan="3"></th><th colspan="3" class="ent kx-sep">Entrada</th><th colspan="3" class="sal kx-sep">Salida</th><th colspan="3" class="kx-sep">Saldo</th></tr>
        <tr><th>Fecha</th><th>Documento</th><th>Movimiento y detalle</th><th class="n kx-sep">Cant.</th><th class="n">Costo</th><th class="n">Total</th><th class="n kx-sep">Cant.</th><th class="n">Costo</th><th class="n">Total</th><th class="n kx-sep">Cant.${esc(u)}</th><th class="n">Costo prom.</th><th class="n">Valor</th></tr>`;
      ini = `<tr class="kx-fila-ini"><td class="kx-fecha">${ST.desde ? esc(fCorta(ST.desde)) : '—'}</td><td></td><td>${tipoCel('🏁', '', 'Saldo inicial del período')}</td><td class="kx-sep" colspan="3"></td><td class="kx-sep" colspan="3"></td><td class="n kx-saldo kx-sep">${esc(fmtCant(d.saldo_inicial))}</td><td class="n">${d.costo_inicial != null ? M(d.costo_inicial) : '—'}</td><td class="n kx-saldo">${M(d.valor_inicial)}</td></tr>`;
      fin = `<tr class="kx-fila-fin"><td class="kx-fecha">${ST.hasta ? esc(fCorta(ST.hasta)) : 'Hoy'}</td><td></td><td>${tipoCel('🏁', '', 'Saldo final')}</td><td class="n kx-e kx-sep">+${esc(fmtCant(d.entradas))}</td><td></td><td class="n">${M(d.valor_entradas)}</td><td class="n kx-s kx-sep">−${esc(fmtCant(d.salidas))}</td><td></td><td class="n">${M(d.valor_salidas)}</td><td class="n kx-saldo kx-sep">${esc(fmtCant(d.saldo_final))}</td><td class="n">${d.costo_final != null ? M(d.costo_final) : '—'}</td><td class="n kx-saldo">${M(d.valor_final)}</td></tr>`;
      trs = filas.map(f => {
        const ti = tipoInfo(f), e = num(f.e), s = num(f.s), sal = num(f.sal);
        return `<tr class="${f.t === 'diferencia' ? 'kx-fila-dif' : ''}">
          <td class="kx-fecha">${esc(fFecha(f.f))}<small>${esc(fHora(f.f))}</small></td><td>${celdaDoc(f)}</td>
          <td>${tipoCel(ti.ico, ti.cls, ti.t, detalleTexto(f))}</td>
          <td class="n kx-sep">${cel(e, 'kx-e')}</td><td class="n kx-mini">${e > 0 ? M(f.cu) : ''}</td><td class="n">${e > 0 ? M(f.ve) : ''}</td>
          <td class="n kx-sep">${cel(s, 'kx-s')}</td><td class="n kx-mini">${s > 0 ? M(f.cu) : ''}</td><td class="n">${s > 0 ? M(f.vs) : ''}</td>
          <td class="n kx-saldo kx-sep${sal < 0 ? ' neg' : ''}">${esc(fmtCant(sal))}</td><td class="n kx-mini">${f.cp != null ? M(f.cp) : '—'}</td><td class="n kx-saldo">${M(f.val)}</td></tr>`;
      }).join('');
    }
    const tarjeta = (cls, ico, icoCls, titulo, sub, cant, saldo, fecha, doc, valTxt) => `
      <div class="kx-card ${cls}">
        <div class="kx-card-top"><span class="kx-ico ${icoCls}">${ico}</span><div class="kx-tipo-t"><b>${esc(titulo)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div><div class="kx-card-fecha">${fecha}</div></div>
        <div class="kx-card-pie"><span>${doc || ''}</span><span class="kx-card-cant">${cant}</span><span class="kx-card-saldo">Saldo <b>${esc(fmtCant(saldo))}</b></span></div>
        ${V && valTxt ? `<div class="kx-card-val">${valTxt}</div>` : ''}
      </div>`;
    const cards = tarjeta('ini', '🏁', '', 'Saldo inicial del período', '', '', d.saldo_inicial, ST.desde ? esc(fCorta(ST.desde)) : '', '', `<span>Valor <b>${M(d.valor_inicial)}</b></span>${d.costo_inicial != null ? `<span>Costo prom. <b>${M(d.costo_inicial)}</b></span>` : ''}`) +
      filas.map(f => {
        const ti = tipoInfo(f), e = num(f.e), s = num(f.s);
        const cant = e > 0 ? `<span class="kx-e">+${esc(fmtCant(e))}</span>` : (s > 0 ? `<span class="kx-s">−${esc(fmtCant(s))}</span>` : '');
        const vt = `${e > 0 || s > 0 ? `<span>${e > 0 ? 'Entra' : 'Sale'} <b>${M(e > 0 ? f.ve : f.vs)}</b> a ${M(f.cu)}</span>` : ''}<span>Valor <b>${M(f.val)}</b></span>`;
        return tarjeta(f.t === 'diferencia' ? 'dif' : '', ti.ico, ti.cls, ti.t, detalleTexto(f), cant, f.sal, `${esc(fFecha(f.f))}<br>${esc(fHora(f.f))}`, textoDoc(f) ? celdaDoc(f) : '', vt);
      }).join('') +
      (finCompleto ? tarjeta('fin', '🏁', '', 'Saldo final', `Entradas +${fmtCant(d.entradas)} · Salidas −${fmtCant(d.salidas)}`, '', d.saldo_final, ST.hasta ? esc(fCorta(ST.hasta)) : 'Hoy', '', `<span>Valor <b>${M(d.valor_final)}</b></span>${d.costo_final != null ? `<span>Costo prom. <b>${M(d.costo_final)}</b></span>` : ''}`) : '');
    const vacioFiltro = !todas.length ? `<div class="kx-sinmov">No hay movimientos de ese tipo en este período.</div>` : '';
    $('kx-tabla-wrap').innerHTML = `
      <table class="kx-tabla${V ? ' kx-val-t' : ''}"><thead>${thead}</thead><tbody>${ini}${trs}${finCompleto ? fin : ''}</tbody></table>
      ${vacioFiltro}
      <div class="kx-cards">${cards}</div>`;
    const resta = todas.length - filas.length;
    $('kx-mas').hidden = resta <= 0;
    if (resta > 0) $('kx-mas-btn').textContent = `Ver ${Math.min(resta, POR_PAGINA)} movimientos más (quedan ${resta})`;
  }

  /* ---------- análisis: gráfica de existencia y resumen por tipo ---------- */
  function serieExistencia() {
    const d = ST.datos, filas = d.filas || [];
    const t0 = ST.desde ? new Date(ST.desde + 'T00:00:00').getTime() : (filas.length ? new Date(filas[0].f).getTime() : Date.now());
    const pts = [{ t: t0, y: num(d.saldo_inicial) }];
    filas.forEach(f => { const t = new Date(f.f).getTime(); if (isFinite(t)) pts.push({ t: Math.max(t, t0), y: num(f.sal), f }); });
    const tFin = ST.hasta ? Math.min(new Date(ST.hasta + 'T23:59:59').getTime(), Date.now()) : Date.now();
    pts.push({ t: Math.max(tFin, pts[pts.length - 1].t), y: num(d.saldo_final) });
    return pts;
  }
  function pintarGrafica() {
    const box = $('kx-grafica'), pts = serieExistencia();
    const W = Math.max(280, box.clientWidth || 600), H = 200, ml = 46, mr = 10, mt = 10, mb = 24;
    const tMin = pts[0].t, tMax = Math.max(pts[pts.length - 1].t, tMin + 1);
    let yMin = Math.min(0, ...pts.map(p => p.y)), yMax = Math.max(...pts.map(p => p.y), 1);
    const pad = (yMax - yMin) * 0.08; yMax += pad;
    const X = t => ml + (t - tMin) / (tMax - tMin) * (W - ml - mr), Y = y => mt + (yMax - y) / (yMax - yMin) * (H - mt - mb);
    let dLinea = `M${X(pts[0].t).toFixed(1)},${Y(pts[0].y).toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) dLinea += `H${X(pts[i].t).toFixed(1)}V${Y(pts[i].y).toFixed(1)}`;
    const dArea = dLinea + `V${Y(Math.max(yMin, 0)).toFixed(1)}H${X(pts[0].t).toFixed(1)}Z`;
    const ticks = 4, rej = [];
    for (let i = 0; i <= ticks; i++) { const v = yMin + (yMax - yMin) * i / ticks; rej.push(`<line class="rej" x1="${ml}" x2="${W - mr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="eje" x="${ml - 6}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${esc(fmtCant(Math.round(v * 10) / 10))}</text>`); }
    const fx = t => { const dd = new Date(t); return `${pad2(dd.getDate())}/${pad2(dd.getMonth() + 1)}`; };
    const etqX = [0, 0.5, 1].map(k => { const t = tMin + (tMax - tMin) * k; return `<text class="eje" x="${X(t).toFixed(1)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === 1 ? 'end' : 'middle'}">${esc(fx(t))}</text>`; }).join('');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Existencia del producto durante el período">
      ${rej.join('')}${yMin < 0 ? `<line class="cero" x1="${ml}" x2="${W - mr}" y1="${Y(0)}" y2="${Y(0)}"/>` : ''}
      <path class="area" d="${dArea}"/><path class="linea" d="${dLinea}"/>${etqX}
      <line class="cruz" id="kx-cruz" y1="${mt}" y2="${H - mb}" x1="-10" x2="-10" style="display:none"/><circle class="pto" id="kx-pto" r="4" cx="-10" cy="-10" style="display:none"/>
      <rect x="${ml}" y="0" width="${W - ml - mr}" height="${H}" fill="transparent" id="kx-hit"/></svg><div class="kx-tip" id="kx-tip" hidden></div>`;
    const hit = box.querySelector('#kx-hit'), tip = box.querySelector('#kx-tip'), cruz = box.querySelector('#kx-cruz'), pto = box.querySelector('#kx-pto');
    const mover = ev => {
      const r = box.querySelector('svg').getBoundingClientRect(); const cx = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) * (W / r.width);
      const t = tMin + (cx - ml) / (W - ml - mr) * (tMax - tMin);
      let p = pts[0]; for (const q of pts) { if (q.t <= t) p = q; else break; }
      const x = X(Math.min(Math.max(t, tMin), tMax)), y = Y(p.y);
      cruz.setAttribute('x1', x); cruz.setAttribute('x2', x); cruz.style.display = ''; pto.setAttribute('cx', x); pto.setAttribute('cy', y); pto.style.display = '';
      tip.innerHTML = `<b>${esc(fmtCant(p.y))}${esc(unidad())}</b><span>${esc(fFecha(new Date(Math.min(Math.max(t, tMin), tMax)).toISOString()))}${p.f ? ' · ' + esc(tipoInfo(p.f).t) : ''}</span>`;
      tip.hidden = false; tip.style.left = (x / W * r.width) + 'px'; tip.style.top = (y / H * r.height) + 'px';
    };
    hit.addEventListener('mousemove', mover); hit.addEventListener('touchstart', mover, { passive: true }); hit.addEventListener('touchmove', mover, { passive: true });
    hit.addEventListener('mouseleave', () => { tip.hidden = true; cruz.style.display = 'none'; pto.style.display = 'none'; });
  }
  const pad2 = n => String(n).padStart(2, '0');
  function pintarPorTipo() {
    const pt = ST.datos.por_tipo || {}, V = ST.modo === 'v';
    const grupos = {};
    Object.entries(pt).forEach(([t, o]) => {
      const c = num(o && o.c), v = num(o && o.v); if (!c) return;
      const ti = tipoInfo({ t, e: c > 0 ? 1 : 0, s: c < 0 ? 1 : 0 });
      const clave = ti.t + (c > 0 ? '+' : '-');
      const g = grupos[clave] || (grupos[clave] = { t: ti.t, ico: ti.ico, cls: t === 'diferencia' || t.startsWith('sin_existencia') ? 'd' : (c > 0 ? 'e' : 's'), c: 0, v: 0 });
      g.c += c; g.v += v;
    });
    const lista = Object.values(grupos).sort((a, b) => Math.abs(b.c) - Math.abs(a.c));
    const max = Math.max(1, ...lista.map(g => Math.abs(g.c)));
    $('kx-portipo').innerHTML = lista.length ? lista.map(g => `
      <div class="kx-pt"><span class="kx-pt-n">${g.ico} ${esc(g.t)}</span>
        <span class="kx-pt-c">${g.c > 0 ? '+' : '−'}${esc(fmtCant(Math.abs(g.c)))}${V ? `<small>${esc(TX.fmtMoneda(Math.abs(g.v)))}</small>` : ''}</span>
        <span class="kx-pt-b"><i class="${g.cls}" style="width:${(Math.abs(g.c) / max * 100).toFixed(1)}%"></i></span></div>`).join('')
      : '<div class="kx-sinmov" style="padding:12px">Sin movimientos en este período.</div>';
  }

  function pintarTodo() {
    if (!ST.datos) return;
    pintarProducto(); pintarResumen(); pintarMovimientos(); pintarPorTipo();
    requestAnimationFrame(pintarGrafica);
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
      return { fecha: `${fFecha(f.f)} ${fHora(f.f)}`, doc: f.doc || '', tipo: ti.t, det: detalleTexto(f), e: num(f.e), s: num(f.s), sal: num(f.sal), dif: f.t === 'diferencia',
        cu: num(f.cu), ve: num(f.ve), vs: num(f.vs), cp: f.cp == null ? null : num(f.cp), val: num(f.val) };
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
      doc.setFont(undefined, 'normal'); doc.setFontSize(10.5); doc.text(ST.modo === 'v' ? 'Kardex de inventario valorizado (costo promedio ponderado)' : 'Kardex de inventario (unidades)', tx, 19.5);
      doc.setFontSize(8.5); const ah = new Date();
      doc.text(san(`Generado: ${fFecha(ah)} ${fHora(ah)}`), W - M, 11, { align: 'right' });
      doc.text(san(`Período: ${textoPeriodo()}`), W - M, 17, { align: 'right' });
      let y = 34;
      doc.setTextColor(20, 20, 30); doc.setFont(undefined, 'bold'); doc.setFontSize(13);
      doc.text(san(doc.splitTextToSize(p.nombre || '', W - 2 * M)[0]), M, y); y += 5.5;
      doc.setFont(undefined, 'normal'); doc.setFontSize(9); doc.setTextColor(90, 90, 110);
      const cuentaNom = pCuenta() ? (ST.cuentas.find(c => c.cuenta === pCuenta()) || {}).nombre : '';
      doc.text(san([p.sku && 'SKU: ' + p.sku, p.codigo_barras && 'Código: ' + p.codigo_barras, p.categoria && 'Categoría: ' + p.categoria, p.unidad && 'Unidad: ' + p.unidad, cuentaNom && 'Sucursal: ' + cuentaNom].filter(Boolean).join('   ·   ') || ' '), M, y); y += 5;
      const V = ST.modo === 'v', din = n => (TX.fmtMoneda(n) || '').replace(/[^\x00-\xFF]/g, '');
      const tarjetas = [['Saldo inicial', fmtCant(d.saldo_inicial), din(d.valor_inicial)], ['Entradas', '+' + fmtCant(d.entradas), din(d.valor_entradas)], ['Salidas', '-' + fmtCant(d.salidas), din(d.valor_salidas)], ['Saldo final', fmtCant(d.saldo_final), din(d.valor_final)], ['Costo promedio', d.costo_final != null ? din(d.costo_final) : '-', 'por unidad']];
      const aw = (W - 2 * M - 4 * 3) / 5;
      tarjetas.forEach((c, i) => {
        const x = M + i * (aw + 3);
        doc.setDrawColor(222, 222, 232); doc.setFillColor(247, 247, 251); doc.roundedRect(x, y, aw, 17, 2, 2, 'FD');
        doc.setTextColor(110, 110, 130); doc.setFontSize(7.5); doc.text(c[0], x + 3, y + 5);
        doc.setTextColor(20, 20, 30); doc.setFontSize(11); doc.setFont(undefined, 'bold'); doc.text(san(c[1]), x + 3, y + 11); doc.setFont(undefined, 'normal');
        doc.setTextColor(90, 90, 110); doc.setFontSize(8); doc.text(san(c[2]), x + 3, y + 15);
      });
      y += 22;
      const filas = filasExport();
      const mov = f => san(f.tipo + (f.det ? ' - ' + f.det : ''));
      let head, body, foot, colStyles, colE, colS;
      if (!V) {
        head = [['Fecha', 'Documento', 'Movimiento', 'Detalle', 'Entrada', 'Salida', 'Saldo']];
        body = [[{ content: 'Saldo inicial del período', colSpan: 6, styles: { fontStyle: 'bold' } }, { content: fmtCant(d.saldo_inicial), styles: { fontStyle: 'bold', halign: 'right' } }]]
          .concat(filas.map(f => [san(f.fecha), san(f.doc), san(f.tipo), san(f.det), f.e ? '+' + fmtCant(f.e) : '', f.s ? '-' + fmtCant(f.s) : '', fmtCant(f.sal)]));
        foot = [[{ content: 'Saldo final', colSpan: 4 }, '+' + fmtCant(d.entradas), '-' + fmtCant(d.salidas), fmtCant(d.saldo_final)]];
        colStyles = { 0: { cellWidth: 26 }, 1: { cellWidth: 24 }, 2: { cellWidth: 42 }, 4: { halign: 'right', cellWidth: 20 }, 5: { halign: 'right', cellWidth: 20 }, 6: { halign: 'right', cellWidth: 22, fontStyle: 'bold' } };
        colE = 4; colS = 5;
      } else {
        head = [['Fecha', 'Doc.', 'Movimiento y detalle', 'Entra', 'Costo', 'Total entrada', 'Sale', 'Total salida', 'Saldo', 'Costo prom.', 'Valor']];
        body = [[{ content: 'Saldo inicial del período', colSpan: 8, styles: { fontStyle: 'bold' } }, { content: fmtCant(d.saldo_inicial), styles: { fontStyle: 'bold', halign: 'right' } }, { content: d.costo_inicial != null ? din(d.costo_inicial) : '', styles: { halign: 'right' } }, { content: din(d.valor_inicial), styles: { fontStyle: 'bold', halign: 'right' } }]]
          .concat(filas.map(f => [san(f.fecha), san(f.doc), mov(f), f.e ? '+' + fmtCant(f.e) : '', f.e || f.s ? din(f.cu) : '', f.e ? din(f.ve) : '', f.s ? '-' + fmtCant(f.s) : '', f.s ? din(f.vs) : '', fmtCant(f.sal), f.cp != null ? din(f.cp) : '', din(f.val)]));
        foot = [[{ content: 'Saldo final', colSpan: 3 }, '+' + fmtCant(d.entradas), '', din(d.valor_entradas), '-' + fmtCant(d.salidas), din(d.valor_salidas), fmtCant(d.saldo_final), d.costo_final != null ? din(d.costo_final) : '', din(d.valor_final)]];
        colStyles = { 0: { cellWidth: 22 }, 1: { cellWidth: 18 } };
        for (let k = 3; k <= 10; k++) colStyles[k] = { halign: 'right', cellWidth: k === 3 || k === 6 || k === 8 ? 15 : 21 };
        colStyles[10].fontStyle = 'bold';
        colE = 3; colS = 6;
      }
      const marcasDif = [false].concat(filas.map(f => f.dif));
      doc.autoTable({
        startY: y, margin: { left: M, right: M, bottom: 14 },
        head, body, foot: ST.ver ? undefined : foot,
        showHead: 'everyPage', showFoot: 'lastPage', theme: 'striped',
        headStyles: { fillColor: rgb, textColor: txt, fontSize: V ? 7.3 : 8 },
        footStyles: { fillColor: [237, 238, 245], textColor: [20, 20, 30], fontStyle: 'bold', fontSize: V ? 7.6 : 8.5, halign: 'right' },
        styles: { fontSize: V ? 7 : 7.8, cellPadding: 1.4, valign: 'middle', overflow: 'linebreak' },
        columnStyles: colStyles,
        didParseCell: h => {
          if (h.section === 'head' && h.column.index >= colE) h.cell.styles.halign = 'right';
          if (h.section === 'body') {
            if (marcasDif[h.row.index]) h.cell.styles.fillColor = [255, 244, 214];
            if (h.column.index === colE && h.row.index > 0) h.cell.styles.textColor = [22, 128, 61];
            if (h.column.index === colS && h.row.index > 0) h.cell.styles.textColor = [192, 38, 38];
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
      ws.columns = [{ width: 18 }, { width: 14 }, { width: 30 }, { width: 46 }, { width: 12 }, { width: 12 }, { width: 13 }, { width: 14 }, { width: 16 }, { width: 16 }, { width: 15 }, { width: 17 }];
      const color = (await colorMarca()).replace('#', '').toUpperCase();
      ws.mergeCells('A1:L1'); ws.getCell('A1').value = nombreNegocio(); ws.getCell('A1').font = { bold: true, size: 15 };
      ws.mergeCells('A2:L2'); ws.getCell('A2').value = 'Kardex de inventario valorizado (costo promedio ponderado) — solo consulta'; ws.getCell('A2').font = { size: 11, color: { argb: 'FF555570' } };
      ws.mergeCells('A3:L3'); ws.getCell('A3').value = `Producto: ${p.nombre || ''}${p.sku ? '  ·  SKU: ' + p.sku : ''}${p.codigo_barras ? '  ·  Código: ' + p.codigo_barras : ''}${p.unidad ? '  ·  Unidad: ' + p.unidad : ''}`; ws.getCell('A3').font = { bold: true };
      ws.mergeCells('A4:L4'); ws.getCell('A4').value = `Período: ${textoPeriodo()}    ·    Generado: ${fFecha(new Date())} ${fHora(new Date())}`;
      ws.getRow(5).values = ['Saldo inicial', d.saldo_inicial, 'Entradas', d.entradas, 'Salidas', d.salidas, '', 'Valor inicial', d.valor_inicial, 'Valor entradas', d.valor_entradas];
      ws.getRow(6).values = ['Saldo final', d.saldo_final, 'Existencia actual', p.stock_actual, '', '', '', 'Valor final', d.valor_final, 'Valor salidas', d.valor_salidas];
      ws.getRow(7).values = ['', '', '', '', '', '', '', 'Costo promedio', d.costo_final];
      [5, 6].forEach(r => { ws.getRow(r).font = { bold: true }; ['B', 'D', 'F'].forEach(c => { ws.getCell(c + r).numFmt = '#,##0.###'; ws.getCell(c + r).alignment = { horizontal: 'left' }; }); });
      [5, 6, 7].forEach(r => ['I', 'K'].forEach(c => { ws.getCell(c + r).numFmt = '#,##0.00'; ws.getCell(c + r).font = { bold: true }; }));
      const H = 8;
      ws.getRow(H).values = ['Fecha', 'Documento', 'Movimiento', 'Detalle', 'Entrada', 'Salida', 'Saldo', 'Costo unitario', 'Total entrada', 'Total salida', 'Costo promedio', 'Valor del saldo'];
      ws.getRow(H).eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + color } }; c.alignment = { vertical: 'middle' }; });
      let r = H + 1;
      ws.getRow(r).values = ['', '', 'Saldo inicial del período', '', null, null, d.saldo_inicial, null, null, null, d.costo_inicial, d.valor_inicial]; ws.getRow(r).font = { bold: true }; r++;
      filasExport().forEach(f => {
        const row = ws.getRow(r++);
        row.values = [f.fecha, f.doc, f.tipo, f.det, f.e || null, f.s || null, f.sal, f.e || f.s ? f.cu : null, f.e ? f.ve : null, f.s ? f.vs : null, f.cp, f.val];
        row.getCell(4).alignment = { wrapText: true, vertical: 'top' };
        if (f.e) row.getCell(5).font = { color: { argb: 'FF16803D' } };
        if (f.s) row.getCell(6).font = { color: { argb: 'FFC02626' } };
        if (f.dif) row.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF4D6' } }; });
      });
      const last = r - 1;
      if (!ST.ver) { ws.getRow(r).values = ['', '', 'Saldo final', '', d.entradas, d.salidas, d.saldo_final, null, d.valor_entradas, d.valor_salidas, d.costo_final, d.valor_final]; ws.getRow(r).font = { bold: true }; r++; }
      for (let i = H + 1; i < r; i++) { ['E', 'F', 'G'].forEach(c => { ws.getCell(c + i).numFmt = '#,##0.###'; }); ['H', 'I', 'J', 'K', 'L'].forEach(c => { ws.getCell(c + i).numFmt = '#,##0.00'; }); }
      ws.autoFilter = { from: { row: H, column: 1 }, to: { row: Math.max(last, H), column: 12 } };
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombreArchivo('xlsx');
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      TX.toast('Excel descargado.');
    } catch (e) {
      console.error('kardex excel:', e); TX.toast('No se pudo crear el Excel. Revisa tu internet.', 'error');
    } finally { btn.disabled = false; }
  }

  /* ---------- Kardex general valorizado (todos los productos) ---------- */
  const G = { per: 'mes', desde: null, hasta: null, filas: [], total: 0, pedido: 0, mostrar: 200, listo: false };
  const LOTE_G = 50;
  function periodoG() {
    const hoy = new Date(), y = hoy.getFullYear(), m = hoy.getMonth();
    if (G.per === 'mes') { G.desde = ymd(new Date(y, m, 1)); G.hasta = ymd(hoy); }
    else if (G.per === 'mesant') { G.desde = ymd(new Date(y, m - 1, 1)); G.hasta = ymd(new Date(y, m, 0)); }
    else if (G.per === 'anio') { G.desde = ymd(new Date(y, 0, 1)); G.hasta = ymd(hoy); }
    else if (G.per === 'todo') { G.desde = null; G.hasta = null; }
    else {
      let d = $('kx-gdesde').value, h = $('kx-ghasta').value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) d = ymd(new Date(y, m, 1));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(h)) h = ymd(hoy);
      if (d > h) [d, h] = [h, d];
      G.desde = d; G.hasta = h; $('kx-gdesde').value = d; $('kx-ghasta').value = h;
    }
  }
  const textoPeriodoG = () => (!G.desde && !G.hasta) ? 'Todo el historial' : `${fCorta(G.desde)} al ${fCorta(G.hasta)}`;
  const consolidado = () => ST.cuenta === '__todas';
  async function cargarGeneral() {
    if (consolidado()) return cargarConsolidado();
    $('kx-gcuentas').hidden = true;
    periodoG();
    const pedido = ++G.pedido; G.filas = []; G.listo = false; G.mostrar = 200;
    $('kx-gprogreso').hidden = false; $('kx-gbarra').style.width = '0%'; $('kx-gprogreso-t').textContent = 'Calculando el Kardex de tus productos…';
    $('kx-gtabla').innerHTML = ''; $('kx-gresumen').innerHTML = ''; $('kx-gmas').hidden = true;
    let desde = 0, total = null;
    try {
      while (total === null || desde < total) {
        let data, intentos = 0;
        for (;;) {
          try { data = await rpc('kardex_general', { p_desde: G.desde, p_hasta: G.hasta, p_cuenta: pCuenta(), p_desde_fila: desde, p_cantidad: LOTE_G }); break; }
          catch (e) { if (++intentos >= 3 || /autorizado|sesi/i.test(String(e && e.message))) throw e; await new Promise(r => setTimeout(r, 1200 * intentos)); }
        }
        if (pedido !== G.pedido) return;
        total = num(data && data.total);
        const lote = (data && data.filas) || [];
        G.filas = G.filas.concat(lote);
        desde += LOTE_G;
        if (!lote.length) break;
        const pct = total ? Math.min(100, Math.round(G.filas.length / total * 100)) : 100;
        $('kx-gbarra').style.width = pct + '%';
        $('kx-gprogreso-t').textContent = `Calculando… ${G.filas.length} de ${total} productos`;
        pintarGeneral(true);
      }
      G.total = total || 0; G.listo = true;
      $('kx-gprogreso').hidden = true;
      pintarGeneral(false);
    } catch (e) {
      if (pedido !== G.pedido) return;
      $('kx-gprogreso').hidden = true;
      $('kx-gtabla').innerHTML = `<div class="kx-sinmov">${esc(msgError(e))}<br><br><button type="button" class="tx-btn" id="kx-greintentar">Reintentar</button></div>`;
      $('kx-greintentar').onclick = cargarGeneral;
    }
  }
  function filasG() {
    const q = quitarTildes($('kx-gbuscar').value.trim()), ocultar = $('kx-gocultar').checked;
    return G.filas.filter(f => {
      if (ocultar && !num(f.ini) && !num(f.ent) && !num(f.sal) && !num(f.fin)) return false;
      if (q && !quitarTildes(`${f.nombre} ${f.sku || ''} ${f.categoria || ''}`).includes(q)) return false;
      return true;
    });
  }
  const quitarTildes = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function totalesG(l) {
    return l.reduce((a, f) => ({ vini: a.vini + num(f.vini), vent: a.vent + num(f.vent), vsal: a.vsal + num(f.vsal), vfin: a.vfin + num(f.vfin), dif: a.dif + (num(f.dif) > 0 ? 1 : 0), mov: a.mov + (num(f.ent) || num(f.sal) ? 1 : 0) }),
      { vini: 0, vent: 0, vsal: 0, vfin: 0, dif: 0, mov: 0 });
  }
  async function paginasCuenta(cuenta, pedido, alLote) {
    let desde = 0, total = null, filas = [];
    while (total === null || desde < total) {
      let data, intentos = 0;
      for (;;) {
        try { data = await rpc('kardex_general', { p_desde: G.desde, p_hasta: G.hasta, p_cuenta: cuenta, p_desde_fila: desde, p_cantidad: LOTE_G }); break; }
        catch (e) { if (++intentos >= 3 || /autorizado|sesi/i.test(String(e && e.message))) throw e; await new Promise(r => setTimeout(r, 1200 * intentos)); }
      }
      if (pedido !== G.pedido) return null;
      total = num(data && data.total); const lote = (data && data.filas) || [];
      filas = filas.concat(lote); desde += LOTE_G; alLote(filas.length, total);
      if (!lote.length) break;
    }
    return filas;
  }
  async function cargarConsolidado() {
    periodoG();
    const pedido = ++G.pedido; G.filas = []; G.listo = false; G.mostrar = 200; G.porCuenta = [];
    $('kx-gprogreso').hidden = false; $('kx-gbarra').style.width = '0%';
    $('kx-gtabla').innerHTML = ''; $('kx-gresumen').innerHTML = ''; $('kx-gmas').hidden = true; $('kx-gcuentas').hidden = true;
    const mapa = new Map();
    try {
      for (let i = 0; i < ST.cuentas.length; i++) {
        const c = ST.cuentas[i], nom = nombreCuenta(c);
        const filas = await paginasCuenta(c.propia ? null : c.cuenta, pedido, (n, t) => {
          $('kx-gprogreso-t').textContent = `Calculando ${nom} (${i + 1} de ${ST.cuentas.length})… ${n} de ${t} productos`;
          $('kx-gbarra').style.width = Math.round((i + (t ? n / t : 1)) / ST.cuentas.length * 100) + '%';
        });
        if (filas === null) return;
        const tot = totalesG(filas);
        G.porCuenta.push({ cuenta: c.propia ? '' : c.cuenta, nombre: nom, productos: filas.filter(f => num(f.fin) || num(f.ent) || num(f.sal)).length, ...tot });
        filas.forEach(f => {
          const k = quitarTildes(f.nombre).replace(/\s+/g, ' ').trim();
          const a = mapa.get(k) || { id: 'n:' + k, nombre: f.nombre, sku: f.sku, categoria: f.categoria, unidad: f.unidad, ini: 0, ent: 0, sal: 0, fin: 0, vini: 0, vent: 0, vsal: 0, vfin: 0, dif: 0, partes: [] };
          ['ini', 'ent', 'sal', 'fin', 'vini', 'vent', 'vsal', 'vfin', 'dif'].forEach(x => { a[x] += num(f[x]); });
          a.partes.push({ cuenta: c.propia ? '' : c.cuenta, nombreCuenta: nom, id: f.id, fin: num(f.fin), vfin: num(f.vfin) });
          mapa.set(k, a);
        });
      }
      G.filas = [...mapa.values()].map(a => ({ ...a, cp: a.fin > 0.0005 ? a.vfin / a.fin : null })).sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
      G.listo = true; $('kx-gprogreso').hidden = true;
      pintarPorCuenta(); pintarGeneral(false);
    } catch (e) {
      if (pedido !== G.pedido) return;
      $('kx-gprogreso').hidden = true;
      $('kx-gtabla').innerHTML = `<div class="kx-sinmov">${esc(msgError(e))}<br><br><button type="button" class="tx-btn" id="kx-greintentar">Reintentar</button></div>`;
      $('kx-greintentar').onclick = cargarGeneral;
    }
  }
  function pintarPorCuenta() {
    const M = n => esc(TX.fmtMoneda(n)), l = G.porCuenta || [];
    const t = l.reduce((a, c) => ({ vini: a.vini + c.vini, vent: a.vent + c.vent, vsal: a.vsal + c.vsal, vfin: a.vfin + c.vfin }), { vini: 0, vent: 0, vsal: 0, vfin: 0 });
    $('kx-gcuentas').innerHTML = `<div class="kx-panel-t">Por sucursal o bodega</div><div class="kx-tabla-wrap"><table class="kx-tabla" style="display:table"><thead><tr><th>Sucursal / bodega</th><th class="n">Valor inicial</th><th class="n">Entradas</th><th class="n">Salidas</th><th class="n">Valor final</th></tr></thead><tbody>
      ${l.map(c => `<tr><td><b>${esc(c.nombre)}</b><small style="display:block;color:var(--text-muted);font-size:11.5px">${c.productos} producto(s) con existencia o movimiento</small></td><td class="n">${M(c.vini)}</td><td class="n kx-e">${M(c.vent)}</td><td class="n kx-s">${M(c.vsal)}</td><td class="n kx-saldo">${M(c.vfin)}</td></tr>`).join('')}
      <tr class="kx-fila-tot"><td>Total del grupo</td><td class="n">${M(t.vini)}</td><td class="n kx-e">${M(t.vent)}</td><td class="n kx-s">${M(t.vsal)}</td><td class="n">${M(t.vfin)}</td></tr></tbody></table></div>`;
    $('kx-gcuentas').hidden = false;
  }
  function abrirPartes(f) {
    const M = n => esc(TX.fmtMoneda(n));
    $('kx-doc-cuerpo').innerHTML = `<div class="kx-doc-cab"><h3>📊 ${esc(f.nombre)}</h3></div><p style="font-size:13px;color:var(--text-secondary)">Existencia y valor en cada sucursal o bodega (${esc(textoPeriodoG())}).</p>
      <div class="tx-scroll"><table class="kx-doc-lineas"><thead><tr><th>Sucursal / bodega</th><th class="n">Existencia</th><th class="n">Valor</th><th></th></tr></thead><tbody>
      ${f.partes.map(p => `<tr><td>${esc(p.nombreCuenta)}</td><td class="n">${esc(fmtCant(p.fin))}</td><td class="n">${M(p.vfin)}</td><td class="n"><button type="button" class="tx-btn tx-btn-sm" data-kx-abrir="${esc(p.id)}" data-kx-cta="${esc(p.cuenta)}">Ver Kardex</button></td></tr>`).join('')}
      </tbody></table></div>`;
    TX.abrir('kx-modal-doc');
  }
  function pintarGeneral(parcial) {
    const l = filasG(), t = totalesG(l), M = n => esc(TX.fmtMoneda(n));
    $('kx-gresumen').innerHTML = `
      <div class="kx-res-card ini"><span>Valor inicial</span><b>${M(t.vini)}</b><small>${esc(textoPeriodoG())}</small></div>
      <div class="kx-res-card ent"><span>Entradas</span><b>${M(t.vent)}</b><small>${t.mov} producto(s) con movimiento</small></div>
      <div class="kx-res-card sal"><span>Salidas (costo)</span><b>${M(t.vsal)}</b><small>Al costo promedio</small></div>
      <div class="kx-res-card fin"><span>Valor final del inventario</span><b>${M(t.vfin)}</b><small>${l.length} producto(s)${t.dif ? ` · ⚠️ ${t.dif} con diferencias` : ''}</small></div>`;
    const vis = l.slice(0, G.mostrar);
    if (!l.length) {
      $('kx-gtabla').innerHTML = `<div class="kx-sinmov">${parcial ? 'Calculando…' : (G.filas.length ? 'Ningún producto coincide con el filtro.' : 'No tienes productos con inventario.')}</div>`;
      $('kx-gmas').hidden = true; return;
    }
    const nom = f => `<button type="button" class="kx-gnom" data-kx-gid="${esc(f.id)}">${esc(f.nombre)}</button>${num(f.dif) > 0 ? ' <span title="Tiene diferencias sin documento">⚠️</span>' : ''}<small style="display:block;color:var(--text-muted);font-size:11.5px">${esc([f.sku && 'SKU ' + f.sku, f.categoria].filter(Boolean).join(' · '))}</small>`;
    const c2 = (cant, val, cls, signo) => `<td class="n">${num(cant) ? `<span class="${cls || ''}">${signo || ''}${esc(fmtCant(cant))}</span>` : '<span class="kx-cero">—</span>'}<small style="display:block" class="kx-mini">${num(val) ? M(val) : ''}</small></td>`;
    const trs = vis.map(f => `<tr><td>${nom(f)}</td>${c2(f.ini, f.vini)}${c2(f.ent, f.vent, 'kx-e', '+')}${c2(f.sal, f.vsal, 'kx-s', '−')}${c2(f.fin, null)}<td class="n kx-mini">${f.cp != null ? M(f.cp) : '—'}</td><td class="n kx-saldo">${M(f.vfin)}</td></tr>`).join('');
    const tot = vis.length === l.length ? `<tr class="kx-fila-tot"><td>Total (${l.length} productos)</td><td class="n">${M(t.vini)}</td><td class="n kx-e">${M(t.vent)}</td><td class="n kx-s">${M(t.vsal)}</td><td class="n"></td><td></td><td class="n">${M(t.vfin)}</td></tr>` : '';
    const cards = vis.map(f => `<div class="kx-card${num(f.dif) > 0 ? ' dif' : ''}"><div class="kx-card-top"><div class="kx-tipo-t">${nom(f)}</div><div class="kx-card-fecha"><b style="color:var(--text-primary);font-size:14px">${M(f.vfin)}</b><br>${esc(fmtCant(f.fin))}${f.unidad ? ' ' + esc(f.unidad) : ''}</div></div>
      <div class="kx-card-val"><span>Inicial <b>${esc(fmtCant(f.ini))}</b></span><span class="kx-e">+${esc(fmtCant(f.ent))}</span><span class="kx-s">−${esc(fmtCant(f.sal))}</span><span>Costo prom. <b>${f.cp != null ? M(f.cp) : '—'}</b></span></div></div>`).join('');
    $('kx-gtabla').innerHTML = `<table class="kx-tabla"><thead><tr><th>Producto</th><th class="n">Inicial</th><th class="n">Entradas</th><th class="n">Salidas</th><th class="n">Final</th><th class="n">Costo prom.</th><th class="n">Valor final</th></tr></thead><tbody>${trs}${tot}</tbody></table><div class="kx-cards">${cards}</div>`;
    const resta = l.length - vis.length;
    $('kx-gmas').hidden = parcial || resta <= 0;
    if (resta > 0) $('kx-gmas-btn').textContent = `Ver ${Math.min(resta, 200)} productos más (quedan ${resta})`;
  }
  async function exportarGeneralPDF() {
    if (!G.listo) { TX.toast('Espera a que termine de calcular.', 'error'); return; }
    const btn = $('kx-gpdf'); btn.disabled = true;
    try {
      if (!window.jspdf || !window.jspdf.jsPDF) await cargarScript('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js');
      const { jsPDF } = window.jspdf;
      if (typeof new jsPDF().autoTable !== 'function') await cargarScript('https://cdn.jsdelivr.net/npm/jspdf-autotable@3.7.1/dist/jspdf.plugin.autotable.min.js');
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter', compress: true });
      const san = t => String(t == null ? '' : t).replace(/\u2212/g, '-').replace(/[^\x00-\xFF]/g, '');
      const din = n => san(TX.fmtMoneda(n));
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 12;
      const rgb = hexRgb(await colorMarca()), luz = (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000, txt = luz > 150 ? [20, 20, 30] : [255, 255, 255];
      doc.setFillColor(rgb[0], rgb[1], rgb[2]); doc.rect(0, 0, W, 26, 'F');
      let tx = M; const logo = await cargarLogo();
      if (logo) { try { const k = Math.min(30 / logo.w, 18 / logo.h, 1); doc.addImage(logo.dataUrl, logo.formato, M, (26 - logo.h * k) / 2, logo.w * k, logo.h * k); tx = M + logo.w * k + 5; } catch (_) {} }
      doc.setTextColor(txt[0], txt[1], txt[2]); doc.setFont(undefined, 'bold'); doc.setFontSize(15); doc.text(san(doc.splitTextToSize(nombreNegocio(), W - tx - 80)[0]), tx, 12);
      doc.setFont(undefined, 'normal'); doc.setFontSize(10.5); doc.text('Kardex general valorizado (costo promedio ponderado)', tx, 19.5);
      doc.setFontSize(8.5); const ah = new Date(); doc.text(san(`Generado: ${fFecha(ah)} ${fHora(ah)}`), W - M, 11, { align: 'right' }); doc.text(san(`Período: ${textoPeriodoG()}`), W - M, 17, { align: 'right' });
      const l = filasG(), t = totalesG(l);
      const cuentaNom = consolidado() ? 'Todas (consolidado)' : pCuenta() ? (ST.cuentas.find(c => c.cuenta === pCuenta()) || {}).nombre : '';
      let y = 33; doc.setTextColor(90, 90, 110); doc.setFontSize(9);
      doc.text(san(`${l.length} productos${cuentaNom ? '   ·   Sucursal: ' + cuentaNom : ''}${$('kx-gbuscar').value.trim() ? '   ·   Filtro: ' + $('kx-gbuscar').value.trim() : ''}`), M, y); y += 4;
      const tarj = [['Valor inicial', din(t.vini)], ['Entradas', din(t.vent)], ['Salidas (costo)', din(t.vsal)], ['Valor final', din(t.vfin)]], aw = (W - 2 * M - 9) / 4;
      tarj.forEach((c, i) => { const x = M + i * (aw + 3); doc.setDrawColor(222, 222, 232); doc.setFillColor(247, 247, 251); doc.roundedRect(x, y, aw, 14, 2, 2, 'FD');
        doc.setTextColor(110, 110, 130); doc.setFontSize(7.5); doc.text(c[0], x + 3, y + 5); doc.setTextColor(20, 20, 30); doc.setFontSize(11); doc.setFont(undefined, 'bold'); doc.text(c[1], x + 3, y + 11.5); doc.setFont(undefined, 'normal'); });
      y += 19;
      doc.autoTable({
        startY: y, margin: { left: M, right: M, bottom: 14 },
        head: [['Producto', 'Categoría', 'Inicial', 'Valor inicial', 'Entradas', 'Valor entradas', 'Salidas', 'Valor salidas', 'Final', 'Costo prom.', 'Valor final']],
        body: l.map(f => [san(f.nombre) + (num(f.dif) > 0 ? ' (*)' : ''), san(f.categoria || ''), fmtCant(f.ini), din(f.vini), fmtCant(f.ent), din(f.vent), fmtCant(f.sal), din(f.vsal), fmtCant(f.fin), f.cp != null ? din(f.cp) : '', din(f.vfin)]),
        foot: [[{ content: `Total (${l.length} productos)`, colSpan: 2 }, '', din(t.vini), '', din(t.vent), '', din(t.vsal), '', '', din(t.vfin)]],
        showHead: 'everyPage', showFoot: 'lastPage', theme: 'striped',
        headStyles: { fillColor: rgb, textColor: txt, fontSize: 7.5 }, footStyles: { fillColor: [237, 238, 245], textColor: [20, 20, 30], fontStyle: 'bold', fontSize: 8, halign: 'right' },
        styles: { fontSize: 7.3, cellPadding: 1.4, overflow: 'linebreak' },
        columnStyles: Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9, 10].map(k => [k, { halign: 'right', cellWidth: [2, 4, 6, 8].includes(k) ? 15 : 22 }]).concat([[0, { cellWidth: 'auto' }], [1, { cellWidth: 26 }]])),
        didParseCell: h => { if (h.section === 'head' && h.column.index >= 2) h.cell.styles.halign = 'right'; if (h.column.index === 10 && h.section === 'body') h.cell.styles.fontStyle = 'bold'; },
      });
      const n = doc.internal.getNumberOfPages();
      for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(140, 140, 160);
        doc.text('Kardex: solo consulta. (*) El producto tiene diferencias sin documento en el período.', M, H - 6); doc.text(`Página ${i} de ${n}`, W - M, H - 6, { align: 'right' }); }
      doc.save(`Kardex_general_${G.desde || 'inicio'}_${G.hasta || ymd(new Date())}.pdf`);
      TX.toast('PDF descargado.');
    } catch (e) { console.error('kardex general pdf:', e); TX.toast('No se pudo crear el PDF. Revisa tu internet.', 'error'); }
    finally { btn.disabled = false; }
  }
  async function exportarGeneralExcel() {
    if (!G.listo) { TX.toast('Espera a que termine de calcular.', 'error'); return; }
    const btn = $('kx-gxls'); btn.disabled = true;
    try {
      if (!window.ExcelJS) await cargarScript('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js');
      const wb = new ExcelJS.Workbook(); wb.creator = 'Negocio360';
      const ws = wb.addWorksheet('Kardex general', { views: [{ state: 'frozen', ySplit: 5 }], pageSetup: { orientation: 'landscape', paperSize: 1, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
      ws.columns = [{ width: 40 }, { width: 14 }, { width: 18 }, { width: 8 }, { width: 12 }, { width: 15 }, { width: 12 }, { width: 15 }, { width: 12 }, { width: 15 }, { width: 12 }, { width: 14 }, { width: 16 }, { width: 12 }];
      const color = (await colorMarca()).replace('#', '').toUpperCase();
      ws.mergeCells('A1:N1'); ws.getCell('A1').value = nombreNegocio(); ws.getCell('A1').font = { bold: true, size: 15 };
      ws.mergeCells('A2:N2'); ws.getCell('A2').value = 'Kardex general valorizado (costo promedio ponderado) — solo consulta';
      ws.mergeCells('A3:N3'); ws.getCell('A3').value = `${consolidado() ? 'Consolidado de todas las sucursales y bodegas    ·    ' : ''}Período: ${textoPeriodoG()}    ·    Generado: ${fFecha(new Date())} ${fHora(new Date())}`;
      const H = 5;
      ws.getRow(H).values = ['Producto', 'SKU', 'Categoría', 'Unidad', 'Inicial', 'Valor inicial', 'Entradas', 'Valor entradas', 'Salidas', 'Valor salidas', 'Final', 'Costo promedio', 'Valor final', 'Diferencias'];
      ws.getRow(H).eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + color } }; });
      const l = filasG(); let r = H + 1;
      l.forEach(f => { ws.getRow(r++).values = [f.nombre, f.sku || '', f.categoria || '', f.unidad || '', num(f.ini), num(f.vini), num(f.ent), num(f.vent), num(f.sal), num(f.vsal), num(f.fin), f.cp == null ? null : num(f.cp), num(f.vfin), num(f.dif) || null]; });
      const last = r - 1;
      ws.getRow(r).values = ['Total', '', '', '', null, { formula: `SUBTOTAL(109,F${H + 1}:F${last})` }, null, { formula: `SUBTOTAL(109,H${H + 1}:H${last})` }, null, { formula: `SUBTOTAL(109,J${H + 1}:J${last})` }, null, null, { formula: `SUBTOTAL(109,M${H + 1}:M${last})` }, null];
      ws.getRow(r).font = { bold: true };
      for (let i = H + 1; i <= r; i++) { ['E', 'G', 'I', 'K'].forEach(c => { ws.getCell(c + i).numFmt = '#,##0.###'; }); ['F', 'H', 'J', 'L', 'M'].forEach(c => { ws.getCell(c + i).numFmt = '#,##0.00'; }); }
      ws.autoFilter = { from: { row: H, column: 1 }, to: { row: Math.max(last, H), column: 14 } };
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = `Kardex_general_${G.desde || 'inicio'}_${G.hasta || ymd(new Date())}.xlsx`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      TX.toast('Excel descargado.');
    } catch (e) { console.error('kardex general excel:', e); TX.toast('No se pudo crear el Excel. Revisa tu internet.', 'error'); }
    finally { btn.disabled = false; }
  }
  function cambiarVista(v, cargar) {
    ST.vista = v === 'general' ? 'general' : 'producto';
    document.querySelectorAll('.kx-vista').forEach(b => b.classList.toggle('on', b.getAttribute('data-vista') === ST.vista));
    const gen = ST.vista === 'general';
    $('kx-general').hidden = !gen;
    const opT = $('kx-op-todas'); if (opT) opT.hidden = !gen;
    if (!gen && ST.cuenta === '__todas') { ST.cuenta = null; $('kx-cuenta').value = ''; G.listo = false; G.pedido++; }
    document.querySelector('.kx-buscar-wrap').hidden = gen;
    document.querySelector('.kx-buscador').hidden = gen && $('kx-cuenta-wrap').hidden;
    if (gen) { $('kx-vacio').hidden = true; $('kx-tarjeta').hidden = true; }
    else { $('kx-tarjeta').hidden = !ST.datos; $('kx-vacio').hidden = !!ST.datos; }
    try { const u = new URL(location.href); if (gen) u.searchParams.set('vista', 'general'); else u.searchParams.delete('vista'); history.replaceState(null, '', u); } catch (_) {}
    if (gen && cargar !== false && !G.listo && !G.pedido) cargarGeneral();
  }

  /* ---------- tutorial ---------- */
  const PASOS_TUTORIAL = [
    { icono: '📒', titulo: 'Bienvenido al Kardex', texto: 'Aquí ves la historia completa de cada producto: todo lo que entró, todo lo que salió y la existencia que quedó después de cada movimiento. Es solo de consulta: no cambia nada.' },
    { icono: '🔎', titulo: 'Busca el producto', texto: 'Escribe el nombre, el SKU o el código de barras. También puedes pasar el producto por el lector y se abre solo.' },
    { icono: '📅', titulo: 'Elige el período', texto: 'Este mes, el mes anterior, el año, todo el historial o un rango de fechas. Verás el saldo con el que empezó el período y con el que terminó.' },
    { icono: '🧾', titulo: 'Toca un documento', texto: 'Cada venta, compra, producción o ajuste tiene su número. Tócalo para ver el detalle sin salir del Kardex.' },
    { icono: '⚠️', titulo: 'Diferencias sin documento', texto: 'Si la existencia cambió alguna vez sin dejar registro, el Kardex lo muestra en una línea amarilla. Así el saldo siempre coincide con tu existencia real.' },
    { icono: '💰', titulo: 'Valorizado y todos los productos', texto: 'Toca "Valorizado" para ver costo y valor de cada movimiento al costo promedio ponderado. En "Todos los productos" tienes el inventario inicial, entradas, salidas y final valorizado del período, con totales para tu contador.' },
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
      ST.producto = null; ST.datos = null; ST.resultados = []; G.filas = []; G.listo = false; G.pedido++;
      if (ST.vista === 'general') { cargarGeneral(); return; }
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
    document.querySelectorAll('.kx-modo-b').forEach(b => { b.classList.toggle('on', b.getAttribute('data-modo') === ST.modo); b.addEventListener('click', () => {
      ST.modo = b.getAttribute('data-modo') === 'v' ? 'v' : 'u'; try { localStorage.setItem('n360_kx_modo', ST.modo); } catch (_) {}
      document.querySelectorAll('.kx-modo-b').forEach(x => x.classList.toggle('on', x === b));
      if (ST.datos) { pintarMovimientos(); pintarPorTipo(); }
    }); });
    document.querySelectorAll('.kx-vista').forEach(b => b.addEventListener('click', () => cambiarVista(b.getAttribute('data-vista'))));
    document.querySelectorAll('.kx-gper').forEach(b => b.addEventListener('click', () => {
      document.querySelectorAll('.kx-gper').forEach(x => x.classList.toggle('on', x === b));
      G.per = b.getAttribute('data-gper'); $('kx-grango').hidden = G.per !== 'rango';
      if (G.per === 'rango') { if (!$('kx-gdesde').value) $('kx-gdesde').value = G.desde || ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1)); if (!$('kx-ghasta').value) $('kx-ghasta').value = G.hasta || ymd(new Date()); return; }
      cargarGeneral();
    }));
    $('kx-grango-ver').addEventListener('click', cargarGeneral);
    let tG = null;
    $('kx-gbuscar').addEventListener('input', () => { clearTimeout(tG); tG = setTimeout(() => { G.mostrar = 200; pintarGeneral(!G.listo); }, 200); });
    $('kx-gocultar').addEventListener('change', () => { G.mostrar = 200; pintarGeneral(!G.listo); });
    $('kx-gmas-btn').addEventListener('click', () => { G.mostrar += 200; pintarGeneral(false); });
    $('kx-gtabla').addEventListener('click', e => { const b = e.target.closest('[data-kx-gid]'); if (!b) return;
      const id = b.getAttribute('data-kx-gid');
      if (consolidado()) { const f = G.filas.find(x => x.id === id); if (f) abrirPartes(f); return; }
      cambiarVista('producto', false); abrirProducto(id); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    $('kx-doc-cuerpo').addEventListener('click', e => { const b = e.target.closest('[data-kx-abrir]'); if (!b) return;
      TX.cerrar('kx-modal-doc'); const c = b.getAttribute('data-kx-cta') || null;
      ST.cuenta = c; $('kx-cuenta').value = c || ''; ST.datos = null;
      cambiarVista('producto', false); abrirProducto(b.getAttribute('data-kx-abrir')); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    $('kx-lotes').addEventListener('click', e => {
      const d = e.target.closest('[data-kx-doc]'); if (d) { abrirDocumento(d.getAttribute('data-kx-doc'), d.getAttribute('data-kx-docid')); return; }
      const f = e.target.closest('[data-kx-lote]'); if (!f) return;
      const det = $('kx-lotes').querySelector(`[data-kx-lote-det="${f.getAttribute('data-kx-lote')}"]`); if (det) det.hidden = !det.hidden; });
    $('kx-gpdf').addEventListener('click', exportarGeneralPDF);
    $('kx-gxls').addEventListener('click', exportarGeneralExcel);
    let tR = null; window.addEventListener('resize', () => { clearTimeout(tR); tR = setTimeout(() => { if (ST.datos && ST.vista === 'producto') pintarGrafica(); }, 200); });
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
    if (q.get('vista') === 'general') cambiarVista('general');
    const pid = q.get('producto');
    if (pid && UUID_RE.test(pid)) abrirProducto(pid);
    else $('kx-buscar').focus();
    tutorial(false);
  });
})();
