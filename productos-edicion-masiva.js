/* =====================================================================
   PRODUCTOS · Editar varios a la vez (costos, precios y existencias)
   ---------------------------------------------------------------------
   Pedido de ALL PLASTIC COMERCIAL: actualizar costos (fijos y por escala),
   precios (fijos y por escala) y existencias sin editar producto por
   producto.
   - Se escribe directo en las casillas (como en Excel). Lo cambiado se
     pinta de amarillo y muestra cuánto era antes.
   - "Cambiar todos los de la lista": una frase (Subir el Costo un 10 %).
   - Excel de ida y vuelta: se baja, se cambia en Excel y se sube.
   - Nada se guarda hasta "Guardar". Se guarda en el servidor TODO O NADA
     (productos_edicion_masiva) y se puede deshacer la última edición.
   - La existencia usa la misma regla que la ficha del producto (respeta
     ventas hechas mientras se editaba) y pide el motivo.
   - Quien no puede ver costos no ve ni cambia costos.
   Archivo nuevo: no cambia cómo funciona productos.js.
   ===================================================================== */
(function () {
  'use strict';

  const EM = { filas: [], pend: new Map(), q: '', cat: '', cols: { costo: true, precio: true, stock: true }, limite: 200, ultima: null, ocupado: false, aviso: '' };
  const $e = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r2 = n => Math.round(Number(n) * 100) / 100;
  const r3 = n => Math.round(Number(n) * 1000) / 1000;
  const sim = () => (typeof MONEDA_SIMBOLO !== 'undefined' ? MONEDA_SIMBOLO : 'C$');
  const dinero = n => sim() + ' ' + Number(n || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const cant = n => Number(n || 0).toLocaleString('es-NI', { maximumFractionDigits: 3 });
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const puedeCostos = () => (typeof window.N360PuedeVerCostos === 'function' ? window.N360PuedeVerCostos() : true);
  const toast = (t, a, b) => { try { showToast(t, a, b); } catch (_) { alert(a + (b ? '\n' + b : '')); } };
  function perfil() { try { return JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); } catch (_) { return null; } }

  // Lee un número escrito a mano o desde Excel: "1,234.50", "1234,5", "C$ 45", " 12 ".
  function leerNumero(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    let s = String(v).replace(/[^\d.,-]/g, '');
    if (s === '' || s === '-') return null;
    if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (s.includes(',')) { const d = s.split(','); s = d.length === 2 && d[1].length <= 2 ? d[0] + '.' + d[1] : s.replace(/,/g, ''); }
    const n = Number(s);
    return isFinite(n) ? n : NaN;
  }

  /* ---------- Datos ---------- */
  function armarFilas() {
    const ep = (typeof STATE !== 'undefined' && STATE.escalasPorProducto) || {}, ec = (typeof STATE !== 'undefined' && STATE.escalasCostoPorProducto) || {};
    EM.filas = (STATE.productos || []).filter(p => p.activo !== false && p.tipo !== 'combo').map(p => ({
      id: p.id, nombre: p.nombre || '', sku: p.sku || '', cat: p.categoria || '', tipo: p.tipo,
      costo: Number(p.costo || 0), precio: Number(p.precio || 0), stock: Number(p.stock_actual || 0),
      escPrecio: p.tipo_precio === 'escala', escCosto: p.tipo_costo === 'escala',
      ep: p.tipo_precio === 'escala' ? (ep[p.id] || []).map(x => ({ id: x.id, nombre: x.nombre || 'Precio', v: Number(x.precio || 0) })) : [],
      ec: p.tipo_costo === 'escala' ? (ec[p.id] || []).map(x => ({ id: x.id, nombre: x.nombre || 'Costo', v: Number(x.costo || 0) })) : [],
    })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    EM.porId = new Map(EM.filas.map(f => [f.id, f]));
  }
  // Valor actual (lo escrito, o el original).
  function val(f, k, eid) {
    const p = EM.pend.get(f.id);
    if (k === 'ep' || k === 'ec') { const lista = k === 'ep' ? f.ep : f.ec, o = lista.find(x => x.id === eid); return p && p[k] && eid in p[k] ? p[k][eid] : (o ? o.v : 0); }
    return p && k in p ? p[k] : f[k];
  }
  function original(f, k, eid) { if (k === 'ep' || k === 'ec') { const o = (k === 'ep' ? f.ep : f.ec).find(x => x.id === eid); return o ? o.v : 0; } return f[k]; }
  function poner(f, k, eid, v) {
    const orig = original(f, k, eid), igual = v !== null && !isNaN(v) && Math.abs(v - orig) < 0.00001;
    let p = EM.pend.get(f.id) || {};
    if (k === 'ep' || k === 'ec') { p[k] = p[k] || {}; if (igual) delete p[k][eid]; else p[k][eid] = v; if (!Object.keys(p[k]).length) delete p[k]; }
    else if (igual) delete p[k]; else p[k] = v;
    if (Object.keys(p).length) EM.pend.set(f.id, p); else EM.pend.delete(f.id);
  }
  const costoRef = f => f.escCosto ? (f.ec[0] ? val(f, 'ec', f.ec[0].id) : 0) : val(f, 'costo');
  const precioRef = f => f.escPrecio ? (f.ep[0] ? val(f, 'ep', f.ep[0].id) : 0) : val(f, 'precio');
  function visibles() {
    const q = norm(EM.q);
    return EM.filas.filter(f => (!EM.cat || f.cat === EM.cat) && (!q || q.split(' ').every(t => norm(f.nombre + ' ' + f.sku + ' ' + f.cat).includes(t))));
  }
  function nivelesPrecio() { const s = new Map(); EM.filas.forEach(f => f.ep.forEach(x => { const k = norm(x.nombre); if (!s.has(k)) s.set(k, x.nombre); })); return [...s.values()]; }
  function nivelesCosto() { const s = new Map(); EM.filas.forEach(f => f.ec.forEach(x => { const k = norm(x.nombre); if (!s.has(k)) s.set(k, x.nombre); })); return [...s.values()]; }

  /* ---------- Ventana ---------- */
  function estilos() {
    if ($e('pem-css')) return;
    const st = document.createElement('style'); st.id = 'pem-css';
    st.textContent = `
#pem{position:fixed;inset:0;z-index:400;background:var(--bg-overlay,rgba(0,0,0,.45));display:none;align-items:stretch;justify-content:center;padding:12px}
#pem.abierto{display:flex}
.pem-caja{background:var(--bg-modal,var(--bg-surface,#fff));color:var(--text-primary,#111);border-radius:16px;width:100%;max-width:1200px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3)}
.pem-cab{display:flex;align-items:flex-start;gap:10px;padding:14px 16px;border-bottom:1px solid var(--border,#e5e7eb)}
.pem-cab h2{margin:0;font-size:18px}.pem-cab p{margin:3px 0 0;font-size:13px;color:var(--text-secondary,#666)}
.pem-x{margin-left:auto;flex:none;border:0;background:var(--bg-hover,#f2f2f2);color:inherit;border-radius:10px;width:38px;height:38px;font-size:18px;cursor:pointer}
.pem-barra{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--border,#e5e7eb)}
.pem-barra input[type=search],.pem-barra select{padding:9px 10px;border:1px solid var(--border,#ddd);border-radius:10px;background:var(--bg-surface,#fff);color:inherit;font:inherit;font-size:14px;min-height:40px}
.pem-barra input[type=search]{flex:1 1 220px;min-width:0}
.pem-chips{display:flex;gap:6px;flex-wrap:wrap}
.pem-chip{border:2px solid var(--border,#ddd);background:var(--bg-surface,#fff);color:inherit;border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;min-height:36px}
.pem-chip.on{border-color:var(--accent,#6C63FF);background:var(--accent-soft,#eef);color:var(--accent,#6C63FF)}
.pem-todos{margin:10px 16px 0;border:1px solid var(--border,#e5e7eb);border-radius:12px;background:var(--bg-surface-2,#fafafa)}
.pem-todos>summary{cursor:pointer;padding:10px 12px;font-weight:800;font-size:14px;list-style:none}
.pem-todos>summary::-webkit-details-marker{display:none}
.pem-frase{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:0 12px 12px;font-size:14px}
.pem-frase select,.pem-frase input{padding:8px 10px;border:1px solid var(--border,#ddd);border-radius:10px;background:var(--bg-surface,#fff);color:inherit;font:inherit;font-size:14px;min-height:40px}
.pem-frase input{width:96px}
.pem-ayuda{padding:0 12px 10px;font-size:12.5px;color:var(--text-secondary,#666)}
.pem-aviso{margin:10px 16px 0;padding:10px 12px;border-radius:10px;font-size:13.5px;background:var(--accent-soft,#eef);color:var(--text-primary,#111)}
.pem-aviso.mal{background:#fdecea;color:#8a1c12}.pem-aviso.bien{background:#e6f6ec;color:#14532d}
.pem-lista{flex:1;overflow:auto;padding:8px 16px 16px;min-height:0}
.pem-t{width:100%;border-collapse:separate;border-spacing:0;font-size:13.5px}
.pem-t th{position:sticky;top:0;z-index:1;background:var(--bg-modal,var(--bg-surface,#fff));text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:.03em;color:var(--text-secondary,#666);padding:8px;border-bottom:2px solid var(--border,#e5e7eb)}
.pem-t td{padding:8px;border-bottom:1px solid var(--border,#eee);vertical-align:top}
.pem-t tr.cambio td{background:rgba(245,158,11,.06)}
.pem-nom b{display:block;font-size:14px;overflow-wrap:anywhere}.pem-nom span{font-size:12px;color:var(--text-secondary,#666);overflow-wrap:anywhere}
.pem-c{display:flex;flex-direction:column;gap:4px;min-width:120px}
.pem-niv{display:grid;grid-template-columns:minmax(60px,auto) 1fr;gap:4px 6px;align-items:center}
.pem-niv label{font-size:11.5px;font-weight:700;color:var(--text-secondary,#666);overflow-wrap:anywhere}
.pem-in{width:100%;min-width:0;box-sizing:border-box;padding:8px 9px;border:1.5px solid var(--border,#ddd);border-radius:9px;background:var(--bg-surface,#fff);color:inherit;font:inherit;font-size:14.5px;font-variant-numeric:tabular-nums;text-align:right;min-height:38px}
.pem-in:focus{outline:none;border-color:var(--accent,#6C63FF);box-shadow:0 0 0 3px var(--accent-soft,#eef)}
.pem-in.cambio{background:#fff4c2;border-color:#f59e0b;color:#111}
.pem-in.malo{background:#fdecea;border-color:#dc2626;color:#111}
.pem-antes{font-size:11.5px;color:#b45309;font-weight:700;text-align:right}
.pem-gan{font-size:11.5px;color:var(--text-secondary,#666);text-align:right}.pem-gan.mal{color:#dc2626;font-weight:800}
.pem-na{color:var(--text-secondary,#999);font-size:12.5px}
.pem-mas{display:block;margin:12px auto 0}
.pem-pie{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 16px;border-top:1px solid var(--border,#e5e7eb);background:var(--bg-modal,var(--bg-surface,#fff))}
.pem-pie .pem-n{font-weight:800;font-size:14.5px;margin-right:auto}
.pem-vacio{text-align:center;color:var(--text-secondary,#666);padding:30px 10px}
#pem-conf{position:fixed;inset:0;z-index:410;background:rgba(0,0,0,.5);display:none;align-items:center;justify-content:center;padding:14px}
#pem-conf.abierto{display:flex}
.pem-conf-caja{background:var(--bg-modal,var(--bg-surface,#fff));color:var(--text-primary,#111);border-radius:16px;width:100%;max-width:560px;max-height:92vh;display:flex;flex-direction:column;overflow:hidden}
.pem-conf-cuerpo{overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px;font-size:14px}
.pem-res{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.pem-res div{border:1px solid var(--border,#e5e7eb);border-radius:10px;padding:8px;text-align:center}.pem-res b{display:block;font-size:20px}
.pem-cambios{border:1px solid var(--border,#e5e7eb);border-radius:10px;max-height:220px;overflow:auto}
.pem-cambios div{padding:7px 10px;border-bottom:1px solid var(--border,#eee);font-size:13px;overflow-wrap:anywhere}
.pem-mot{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.pem-mot button{text-align:left;border:1.5px solid var(--border,#ddd);background:var(--bg-surface,#fff);color:inherit;border-radius:10px;padding:8px 10px;font:inherit;font-size:13px;cursor:pointer}
.pem-mot button.on{border-color:var(--accent,#6C63FF);background:var(--accent-soft,#eef)}
@media (max-width:760px){
  #pem{padding:0}.pem-caja{border-radius:0;overflow:auto}
  .pem-lista{flex:none;overflow:visible}.pem-pie{position:sticky;bottom:0;z-index:2;box-shadow:0 -6px 16px rgba(0,0,0,.08)}
  .pem-pie .pem-n{flex:1 1 100%}.pem-pie .btn{flex:1 1 auto}
  .pem-t thead{display:none}.pem-t,.pem-t tbody,.pem-t tr,.pem-t td{display:block;width:100%}
  .pem-t tr{border:1px solid var(--border,#e5e7eb);border-radius:12px;margin-bottom:10px;padding:4px 0;background:var(--bg-surface,#fff)}
  .pem-t td{border:0;padding:6px 10px;display:grid;grid-template-columns:92px 1fr;gap:8px;align-items:start;box-sizing:border-box}
  .pem-t td::before{content:attr(data-t);font-size:12px;font-weight:800;color:var(--text-secondary,#666);padding-top:9px}
  .pem-t td.pem-nom{display:block}.pem-t td.pem-nom::before{content:none}
  .pem-res{grid-template-columns:1fr 1fr 1fr}.pem-mot{grid-template-columns:1fr}
}`;
    document.head.appendChild(st);
  }
  function crearVentana() {
    if ($e('pem')) return;
    estilos();
    const d = document.createElement('div'); d.id = 'pem'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'pem-titulo');
    d.innerHTML = `<div class="pem-caja">
      <div class="pem-cab"><div><h2 id="pem-titulo">✏️ Editar varios productos a la vez</h2>
        <p>Escribe en las casillas los costos, precios o existencias nuevos. Lo que cambies se pinta de <b style="background:#fff4c2;color:#111;padding:0 4px;border-radius:4px">amarillo</b>. <b>Nada se guarda</b> hasta que toques “Guardar”.</p></div>
        <button type="button" class="pem-x" onclick="cerrarEdicionMasiva()" aria-label="Cerrar">✕</button></div>
      <div class="pem-barra">
        <input type="search" id="pem-q" placeholder="🔎 Buscar por nombre o código…" aria-label="Buscar producto">
        <select id="pem-cat" aria-label="Categoría"></select>
        <div class="pem-chips" role="group" aria-label="Qué columnas ver">
          <button type="button" class="pem-chip on" data-col="costo">💲 Costo</button><button type="button" class="pem-chip on" data-col="precio">🏷️ Precio</button><button type="button" class="pem-chip on" data-col="stock">📦 Existencia</button></div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="pemBajarExcel()">⬇️ Bajar Excel</button>
        <label class="btn btn-secondary btn-sm" style="cursor:pointer;margin:0">⬆️ Subir Excel<input type="file" id="pem-arch" accept=".xlsx,.xls,.csv" hidden></label>
      </div>
      <details class="pem-todos" id="pem-todos"><summary>⚡ Cambiar todos los de la lista de una vez</summary>
        <div class="pem-frase">
          <select id="pem-modo" aria-label="Qué hacer"><option value="subir">Subir</option><option value="bajar">Bajar</option><option value="poner">Poner</option><option value="margen">Precio = costo +</option></select>
          <span id="pem-el">el</span>
          <select id="pem-que" aria-label="Qué cambiar"></select>
          <span id="pem-un-txt">un</span>
          <input type="text" inputmode="decimal" id="pem-num" placeholder="10" aria-label="Cantidad">
          <select id="pem-unidad" aria-label="En porcentaje o monto"><option value="pct">%</option><option value="monto">monto (C$)</option></select>
          <select id="pem-red" aria-label="Redondear"><option value="0">sin redondear</option><option value="1">redondear a enteros</option><option value="0.5">redondear a 0.50</option><option value="5">redondear a 5</option><option value="10">redondear a 10</option></select>
          <button type="button" class="btn btn-primary btn-sm" id="pem-aplicar" onclick="pemAplicarTodos()">Aplicar a la lista</button>
        </div>
        <div class="pem-ayuda" id="pem-ej">Ejemplo: “Subir el Costo un 8 %” a todos los productos que ves en la lista. Primero busca o elige la categoría para cambiar solo esos. Se cambia en la tabla; revisas y luego guardas.</div>
      </details>
      <div id="pem-aviso"></div>
      <div class="pem-lista" id="pem-lista"></div>
      <div class="pem-pie"><span class="pem-n" id="pem-n">Sin cambios todavía</span>
        <button type="button" class="btn btn-secondary btn-sm" id="pem-deshacer-ult" style="display:none" onclick="pemDeshacerUltima()">↩️ Deshacer la última edición guardada</button>
        <button type="button" class="btn btn-secondary" id="pem-limpiar" onclick="pemLimpiar()" disabled>Borrar mis cambios</button>
        <button type="button" class="btn btn-primary" id="pem-guardar" onclick="pemRevisar()" disabled>Revisar y guardar</button></div>
    </div>`;
    document.body.appendChild(d);
    const c = document.createElement('div'); c.id = 'pem-conf'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-modal', 'true');
    document.body.appendChild(c);
    $e('pem-q').addEventListener('input', () => { EM.q = $e('pem-q').value; EM.limite = 200; pintar(); });
    $e('pem-cat').addEventListener('change', () => { EM.cat = $e('pem-cat').value; EM.limite = 200; pintar(); });
    d.querySelectorAll('[data-col]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.col; EM.cols[k] = !EM.cols[k]; if (!EM.cols.costo && !EM.cols.precio && !EM.cols.stock) EM.cols[k] = true; pintarChips(); pintar(); }));
    $e('pem-modo').addEventListener('change', pintarFrase); $e('pem-que').addEventListener('change', pintarFrase);
    $e('pem-arch').addEventListener('change', ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) subirExcel(f); });
    const lista = $e('pem-lista');
    lista.addEventListener('input', alEscribir);
    lista.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' || !ev.target.classList.contains('pem-in')) return;
      ev.preventDefault();
      const todos = [...lista.querySelectorAll(`.pem-in[data-col="${ev.target.dataset.col}"]`)], i = todos.indexOf(ev.target);
      const sig = todos[i + (ev.shiftKey ? -1 : 1)]; if (sig) { sig.focus(); sig.select(); }
    });
    lista.addEventListener('focusin', ev => { if (ev.target.classList.contains('pem-in')) ev.target.select(); });
    document.addEventListener('keydown', ev => {
      if (ev.key !== 'Escape') return;
      if ($e('pem-conf').classList.contains('abierto')) { $e('pem-conf').classList.remove('abierto'); return; }
      if ($e('pem').classList.contains('abierto')) cerrarEdicionMasiva();
    });
  }
  function pintarChips() {
    document.querySelectorAll('#pem [data-col]').forEach(b => { b.classList.toggle('on', !!EM.cols[b.dataset.col]); b.setAttribute('aria-pressed', EM.cols[b.dataset.col] ? 'true' : 'false'); b.style.display = b.dataset.col === 'costo' && !puedeCostos() ? 'none' : ''; });
  }
  function pintarFrase() {
    const modo = $e('pem-modo').value, que = $e('pem-que');
    const ops = [];
    if (modo === 'margen') {
      ops.push(['precio', 'precio de venta (fijo)']); nivelesPrecio().forEach(n => ops.push(['ep:' + n, 'precio “' + n + '”']));
    } else {
      if (puedeCostos()) { ops.push(['costo', 'Costo']); nivelesCosto().forEach(n => ops.push(['ec:' + n, 'Costo “' + n + '”'])); }
      ops.push(['precio', 'Precio (todos los precios)']); nivelesPrecio().forEach(n => ops.push(['ep:' + n, 'Precio “' + n + '”']));
      ops.push(['stock', 'Existencia']);
    }
    const antes = que.value;
    que.innerHTML = ops.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
    if (ops.some(o => o[0] === antes)) que.value = antes;
    $e('pem-el').textContent = modo === 'margen' ? 'para el' : modo === 'poner' ? 'el' : 'el';
    $e('pem-un-txt').textContent = modo === 'margen' ? 'una ganancia de' : modo === 'poner' ? 'en' : 'un';
    const u = $e('pem-unidad'); u.style.display = modo === 'subir' || modo === 'bajar' ? '' : 'none';
    if (modo === 'margen') u.value = 'pct';
    u.options[1].textContent = que.value === 'stock' ? 'unidades' : 'monto (' + sim() + ')';
    $e('pem-red').style.display = que.value === 'stock' ? 'none' : '';
    $e('pem-ej').textContent = modo === 'margen'
      ? 'Ejemplo: “Precio = costo + una ganancia de 30 %”: si el costo es 100, el precio queda en 130. Se aplica a los productos que ves en la lista.'
      : modo === 'poner' ? 'Ejemplo: “Poner la Existencia en 0” o “Poner el Precio en 50” a todos los productos que ves en la lista.'
      : 'Ejemplo: “Subir el Costo un 8 %” a todos los productos que ves en la lista. Primero busca o elige la categoría para cambiar solo esos.';
  }

  /* ---------- Tabla ---------- */
  function celda(f, k, eid, col) {
    const v = val(f, k, eid), o = original(f, k, eid), cambio = Math.abs(v - o) > 0.00001;
    const dec = k === 'stock' ? 3 : 2;
    return `<input class="pem-in${cambio ? ' cambio' : ''}" type="text" inputmode="decimal" data-id="${f.id}" data-k="${k}" data-e="${eid || ''}" data-col="${col}${eid ? ':' + esc(norm((k === 'ep' ? f.ep : f.ec).find(x => x.id === eid)?.nombre)) : ''}" value="${Number(v.toFixed(dec))}" aria-label="${esc(f.nombre)} ${k === 'stock' ? 'existencia' : k === 'costo' || k === 'ec' ? 'costo' : 'precio'}">`
      + (cambio ? `<div class="pem-antes">antes ${k === 'stock' ? cant(o) : dinero(o)}</div>` : '');
  }
  function ganancia(f) {
    if (!puedeCostos()) return '';
    const c = costoRef(f), p = precioRef(f);
    if (!(p > 0)) return '';
    const g = (p - c) / p * 100;
    return `<div class="pem-gan${p < c ? ' mal' : ''}">${p < c ? '⚠️ precio menor al costo' : 'ganas ' + g.toFixed(0) + ' %'}</div>`;
  }
  function filaHTML(f) {
    const td = [];
    td.push(`<td class="pem-nom"><b>${esc(f.nombre)}</b><span>${[f.sku && 'Código ' + f.sku, f.cat, f.tipo === 'servicio' ? 'Servicio' : ''].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</span></td>`);
    if (EM.cols.costo && puedeCostos()) td.push(`<td data-t="Costo"><div class="pem-c">${f.escCosto
      ? (f.ec.length ? `<div class="pem-niv">${f.ec.map(x => `<label>${esc(x.nombre)}</label><div>${celda(f, 'ec', x.id, 'costo')}</div>`).join('')}</div>` : '<span class="pem-na">Escala sin costos</span>')
      : celda(f, 'costo', '', 'costo')}</div></td>`);
    if (EM.cols.precio) td.push(`<td data-t="Precio"><div class="pem-c">${f.escPrecio
      ? (f.ep.length ? `<div class="pem-niv">${f.ep.map(x => `<label>${esc(x.nombre)}</label><div>${celda(f, 'ep', x.id, 'precio')}</div>`).join('')}</div>` : '<span class="pem-na">Escala sin precios</span>')
      : celda(f, 'precio', '', 'precio')}${ganancia(f)}</div></td>`);
    if (EM.cols.stock) td.push(`<td data-t="Existencia"><div class="pem-c">${f.tipo === 'producto' ? celda(f, 'stock', '', 'stock') : '<span class="pem-na">No lleva existencia</span>'}</div></td>`);
    return `<tr data-fila="${f.id}" class="${EM.pend.has(f.id) ? 'cambio' : ''}">${td.join('')}</tr>`;
  }
  function pintar() {
    const lista = visibles(), muestra = lista.slice(0, EM.limite);
    const th = ['<th>Producto</th>'];
    if (EM.cols.costo && puedeCostos()) th.push('<th>Costo</th>');
    if (EM.cols.precio) th.push('<th>Precio de venta</th>');
    if (EM.cols.stock) th.push('<th>Existencia</th>');
    $e('pem-lista').innerHTML = lista.length
      ? `<div class="pem-ayuda" style="padding:4px 0 8px">${lista.length} producto${lista.length === 1 ? '' : 's'} en la lista. Toca una casilla, escribe el número nuevo y pulsa <b>Enter</b> para bajar al siguiente.</div>
         <table class="pem-t"><thead><tr>${th.join('')}</tr></thead><tbody>${muestra.map(filaHTML).join('')}</tbody></table>
         ${lista.length > muestra.length ? `<button type="button" class="btn btn-secondary pem-mas" onclick="pemVerMas()">Ver ${Math.min(200, lista.length - muestra.length)} más (faltan ${lista.length - muestra.length})</button>` : ''}`
      : '<div class="pem-vacio">No hay productos con esa búsqueda.</div>';
    pintarPie();
  }
  function pintarPie() {
    const n = EM.pend.size;
    $e('pem-n').textContent = n ? `✏️ ${n} producto${n === 1 ? '' : 's'} con cambios sin guardar` : 'Sin cambios todavía';
    $e('pem-guardar').disabled = !n; $e('pem-limpiar').disabled = !n;
    $e('pem-guardar').textContent = n ? `Revisar y guardar (${n})` : 'Revisar y guardar';
  }
  function pintarAviso(txt, tipo) { EM.aviso = txt; $e('pem-aviso').innerHTML = txt ? `<div class="pem-aviso ${tipo || ''}">${txt}</div>` : ''; }
  function alEscribir(ev) {
    const inp = ev.target; if (!inp.classList.contains('pem-in')) return;
    const f = EM.porId.get(inp.dataset.id); if (!f) return;
    const n = leerNumero(inp.value);
    const malo = n === null || isNaN(n) || n < 0 || n > 1e9;
    inp.classList.toggle('malo', malo);
    if (malo) { inp.title = 'Escribe un número (0 o más)'; return; }
    inp.title = '';
    poner(f, inp.dataset.k, inp.dataset.e || null, inp.dataset.k === 'stock' ? r3(n) : r2(n));
    // Repinta solo esa fila (sin perder el lugar donde se escribe)
    const tr = inp.closest('tr'), col = inp.dataset.col, pos = inp.selectionStart;
    const tmp = document.createElement('tbody'); tmp.innerHTML = filaHTML(f);
    const nuevo = tmp.firstElementChild; tr.replaceWith(nuevo);
    const otro = nuevo.querySelector(`.pem-in[data-col="${CSS.escape(col)}"]`);
    if (otro) { otro.value = inp.value; otro.focus(); try { otro.setSelectionRange(pos, pos); } catch (_) {} }
    pintarPie();
  }

  /* ---------- Cambiar todos los de la lista ---------- */
  function redondear(v, r) { r = Number(r); return r > 0 ? Math.round(v / r) * r : v; }
  window.pemAplicarTodos = function () {
    const modo = $e('pem-modo').value, que = $e('pem-que').value, unidad = $e('pem-unidad').value, red = $e('pem-red').value;
    const x = leerNumero($e('pem-num').value);
    if (x === null || isNaN(x) || x < 0) { toast('warning', 'Falta el número', 'Escribe cuánto (por ejemplo 10).'); $e('pem-num').focus(); return; }
    const lista = visibles(); let n = 0, saltados = 0;
    const calc = (v, base) => {
      let r = modo === 'subir' ? (unidad === 'pct' ? v * (1 + x / 100) : v + x)
        : modo === 'bajar' ? (unidad === 'pct' ? v * (1 - x / 100) : v - x)
        : modo === 'poner' ? x : base * (1 + x / 100);
      r = Math.max(0, r);
      return que === 'stock' ? r3(r) : r2(redondear(r, red));
    };
    lista.forEach(f => {
      let toco = false;
      if (que === 'costo') {
        if (f.escCosto) f.ec.forEach(e => { poner(f, 'ec', e.id, calc(val(f, 'ec', e.id))); toco = true; });
        else { poner(f, 'costo', null, calc(val(f, 'costo'))); toco = true; }
      } else if (que.startsWith('ec:')) {
        const nv = norm(que.slice(3)); f.ec.filter(e => norm(e.nombre) === nv).forEach(e => { poner(f, 'ec', e.id, calc(val(f, 'ec', e.id))); toco = true; });
      } else if (que === 'precio') {
        if (modo === 'margen') { if (f.escPrecio) saltados++; else { poner(f, 'precio', null, calc(0, costoRef(f))); toco = true; } }
        else if (f.escPrecio) f.ep.forEach(e => { poner(f, 'ep', e.id, calc(val(f, 'ep', e.id))); toco = true; });
        else { poner(f, 'precio', null, calc(val(f, 'precio'))); toco = true; }
      } else if (que.startsWith('ep:')) {
        const nv = norm(que.slice(3)); f.ep.filter(e => norm(e.nombre) === nv).forEach(e => { poner(f, 'ep', e.id, calc(val(f, 'ep', e.id), costoRef(f))); toco = true; });
      } else if (que === 'stock') {
        if (f.tipo === 'producto') { poner(f, 'stock', null, calc(val(f, 'stock'))); toco = true; }
      }
      if (toco) n++;
    });
    pintar();
    pintarAviso(n ? `✅ Listo: se cambiaron ${n} producto${n === 1 ? '' : 's'} en la tabla (en amarillo). <b>Revísalos y toca “Revisar y guardar”.</b>${saltados ? ` ${saltados} con escala de precios no se tocaron: elige su precio (por ejemplo “precio MAYORISTA”).` : ''}`
      : 'Ningún producto de la lista tiene ese precio o costo.', n ? 'bien' : 'mal');
  };

  /* ---------- Excel ---------- */
  window.pemBajarExcel = function () {
    if (typeof XLSX === 'undefined') { toast('error', 'No se pudo', 'La herramienta de Excel no cargó. Recarga la página.'); return; }
    const ver = puedeCostos(), nc = ver ? nivelesCosto() : [], np = nivelesPrecio();
    // Orden claro: Código, Producto, Categoría, costos, precios, existencia; el ID va al final y oculto (solo lo usa el sistema).
    const cab = ['Código', 'Producto', 'Categoría'];
    if (ver) cab.push('Costo'); nc.forEach(n => cab.push('Costo: ' + n));
    cab.push('Precio'); np.forEach(n => cab.push('Precio: ' + n)); cab.push('Existencia', 'ID (no cambiar)');
    const num = x => (x === '' || x === null || x === undefined ? '' : Number(x));
    const filas = visibles().slice().sort((a, b) => (a.cat || 'zzz').localeCompare(b.cat || 'zzz', 'es') || a.nombre.localeCompare(b.nombre, 'es')).map(f => {
      const r = [f.sku, f.nombre, f.cat];
      if (ver) r.push(f.escCosto ? '' : num(val(f, 'costo')));
      nc.forEach(n => { const e = f.ec.find(x => norm(x.nombre) === norm(n)); r.push(e ? num(val(f, 'ec', e.id)) : ''); });
      r.push(f.escPrecio ? '' : num(val(f, 'precio')));
      np.forEach(n => { const e = f.ep.find(x => norm(x.nombre) === norm(n)); r.push(e ? num(val(f, 'ep', e.id)) : ''); });
      r.push(f.tipo === 'producto' ? num(val(f, 'stock')) : '', f.id);
      return r;
    });
    const ws = XLSX.utils.aoa_to_sheet([cab, ...filas]);
    const ultCol = cab.length - 1, idCol = ultCol, exCol = ultCol - 1;
    // Formato de números: dinero con 2 decimales y separador de miles; existencia sin decimales de sobra.
    for (let r = 1; r <= filas.length; r++) for (let c = 3; c < idCol; c++) {
      const cel = ws[XLSX.utils.encode_cell({ r, c })]; if (cel && cel.t === 'n') cel.z = c === exCol ? '#,##0.###' : '#,##0.00';
    }
    ws['!cols'] = cab.map((c, i) => i === idCol ? { wch: 38, hidden: true } : i === 0 ? { wch: 14 } : i === 1 ? { wch: 42 } : i === 2 ? { wch: 18 } : { wch: Math.max(13, c.length + 3) });
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: filas.length, c: ultCol - 1 } }) };
    const ins = XLSX.utils.aoa_to_sheet([['Cómo usar este archivo'], [''],
      ['1. Cambia solo los números de las columnas Costo, Precio y Existencia (y las de escala, si tienes).'],
      ['2. No borres la última columna "ID (no cambiar)" (está oculta): así el sistema sabe qué producto es.'],
      ['3. Puedes borrar las filas de productos que no vas a cambiar.'],
      ['4. Guarda el archivo y en Negocio360 toca "Subir Excel" en "Editar varios".'],
      ['5. Revisa lo que cambió (en amarillo) y toca "Revisar y guardar". Nada se guarda antes.'],
      ['Las casillas vacías no cambian nada. Los productos con escala de precios usan las columnas "Precio: ...".']]);
    ins['!cols'] = [{ wch: 100 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Productos'); XLSX.utils.book_append_sheet(wb, ins, 'Instrucciones');
    XLSX.writeFile(wb, `costos_precios_existencias_${new Date().toISOString().slice(0, 10)}.xlsx`);
    pintarAviso('⬇️ Se bajó el Excel con los productos de la lista. Cámbialo y súbelo con “⬆️ Subir Excel”.', '');
  };
  async function subirExcel(archivo) {
    if (typeof XLSX === 'undefined') { toast('error', 'No se pudo', 'La herramienta de Excel no cargó. Recarga la página.'); return; }
    let filas;
    try {
      const wb = XLSX.read(await archivo.arrayBuffer(), { type: 'array' });
      const hoja = wb.Sheets['Productos'] || wb.Sheets[wb.SheetNames[0]];
      filas = XLSX.utils.sheet_to_json(hoja, { header: 1, defval: '', raw: true });
    } catch (e) { pintarAviso('❌ No se pudo leer el archivo. Usa el Excel que bajaste con “⬇️ Bajar Excel”.', 'mal'); return; }
    if (!filas.length) { pintarAviso('❌ El archivo está vacío.', 'mal'); return; }
    const cab = filas[0].map(c => norm(c));
    const col = nombre => cab.findIndex(c => c === norm(nombre));
    const iId = cab.findIndex(c => c.startsWith('id')), iCod = col('Código'), iNom = col('Producto');
    const iCosto = puedeCostos() ? col('Costo') : -1, iPrecio = col('Precio'), iStock = col('Existencia');
    const niv = (pref) => cab.map((c, i) => c.startsWith(pref) ? { i, n: c.slice(pref.length).trim() } : null).filter(Boolean);
    const colsEc = puedeCostos() ? niv('costo:') : [], colsEp = niv('precio:');
    if (iId < 0 && iCod < 0 && iNom < 0) { pintarAviso('❌ No encontré las columnas ID, Código o Producto. Usa el Excel que bajaste con “⬇️ Bajar Excel”.', 'mal'); return; }
    const porSku = new Map(), porNom = new Map(), repSku = new Set(), repNom = new Set();
    EM.filas.forEach(f => { const s = norm(f.sku), n = norm(f.nombre);
      if (s) { if (porSku.has(s)) repSku.add(s); porSku.set(s, f); } if (porNom.has(n)) repNom.add(n); porNom.set(n, f); });
    let leidas = 0; const noEnc = [], malos = [], tocados = new Set();
    for (let r = 1; r < filas.length; r++) {
      const fila = filas[r]; if (!fila || fila.every(c => String(c).trim() === '')) continue;
      leidas++;
      let f = iId >= 0 ? EM.porId.get(String(fila[iId]).trim()) : null;
      if (!f && iCod >= 0) { const s = norm(fila[iCod]); if (s && !repSku.has(s)) f = porSku.get(s); }
      if (!f && iNom >= 0) { const n = norm(fila[iNom]); if (n && !repNom.has(n)) f = porNom.get(n); }
      if (!f) { noEnc.push((iNom >= 0 && fila[iNom]) || (iCod >= 0 && fila[iCod]) || ('fila ' + (r + 1))); continue; }
      const leer = (i, nombreCol, fn) => { if (i < 0) return; const raw = fila[i]; if (String(raw).trim() === '') return; const n = leerNumero(raw);
        if (n === null || isNaN(n) || n < 0 || n > 1e9) { malos.push(`fila ${r + 1}, ${nombreCol}: “${raw}”`); return; } fn(n); tocados.add(f.id); };
      if (!f.escCosto) leer(iCosto, 'Costo', n => poner(f, 'costo', null, r2(n)));
      if (!f.escPrecio) leer(iPrecio, 'Precio', n => poner(f, 'precio', null, r2(n)));
      if (f.tipo === 'producto') leer(iStock, 'Existencia', n => poner(f, 'stock', null, r3(n)));
      colsEc.forEach(c => { const e = f.ec.find(x => norm(x.nombre) === c.n); if (e) leer(c.i, 'Costo: ' + c.n, n => poner(f, 'ec', e.id, r2(n))); });
      colsEp.forEach(c => { const e = f.ep.find(x => norm(x.nombre) === c.n); if (e) leer(c.i, 'Precio: ' + c.n, n => poner(f, 'ep', e.id, r2(n))); });
    }
    const conCambio = [...tocados].filter(id => EM.pend.has(id)).length;
    EM.q = ''; EM.cat = ''; $e('pem-q').value = ''; $e('pem-cat').value = ''; EM.limite = 200;
    pintar();
    pintarAviso(`📄 Leí ${leidas} fila${leidas === 1 ? '' : 's'} del Excel: <b>${conCambio} producto${conCambio === 1 ? '' : 's'} con cambios</b> (en amarillo). Revisa y toca “Revisar y guardar”.`
      + (noEnc.length ? `<br>⚠️ ${noEnc.length} no se encontraron y no se cambian: ${noEnc.slice(0, 8).map(esc).join(', ')}${noEnc.length > 8 ? '…' : ''}` : '')
      + (malos.length ? `<br>⚠️ ${malos.length} casilla${malos.length === 1 ? '' : 's'} con algo que no es un número (no se tomaron): ${malos.slice(0, 6).map(esc).join('; ')}${malos.length > 6 ? '…' : ''}` : ''),
      noEnc.length || malos.length ? '' : 'bien');
  }

  /* ---------- Revisar y guardar ---------- */
  const MOTIVOS = [['conteo_fisico', '🔢 Conteo físico', 'Contaste y había otra cantidad'], ['inventario_inicial', '📦 Inventario inicial', 'Mercadería que ya tenías'],
    ['error_anterior', '✏️ Corregir un error', 'Estaba mal registrado'], ['otro', '📝 Otro motivo', 'Escribe cuál en la nota']];
  function armarCambios() {
    const cambios = [];
    EM.pend.forEach((p, id) => {
      const f = EM.porId.get(id); if (!f) return;
      const c = { id };
      if ('costo' in p && puedeCostos()) c.costo = p.costo;
      if ('precio' in p) c.precio = p.precio;
      if ('stock' in p) { c.stock = p.stock; c.stock_esperado = f.stock; }
      if (p.ep) c.escalas_precio = Object.entries(p.ep).map(([eid, v]) => ({ id: eid, precio: v }));
      if (p.ec && puedeCostos()) c.escalas_costo = Object.entries(p.ec).map(([eid, v]) => ({ id: eid, costo: v }));
      if (Object.keys(c).length > 1) cambios.push(c);
    });
    return cambios;
  }
  function lineaCambio(f, p) {
    const partes = [];
    if ('costo' in p) partes.push(`costo ${dinero(f.costo)} → <b>${dinero(p.costo)}</b>`);
    if (p.ec) Object.entries(p.ec).forEach(([eid, v]) => { const e = f.ec.find(x => x.id === eid); partes.push(`costo ${esc(e ? e.nombre : '')} ${dinero(e ? e.v : 0)} → <b>${dinero(v)}</b>`); });
    if ('precio' in p) partes.push(`precio ${dinero(f.precio)} → <b>${dinero(p.precio)}</b>`);
    if (p.ep) Object.entries(p.ep).forEach(([eid, v]) => { const e = f.ep.find(x => x.id === eid); partes.push(`precio ${esc(e ? e.nombre : '')} ${dinero(e ? e.v : 0)} → <b>${dinero(v)}</b>`); });
    if ('stock' in p) partes.push(`existencia ${cant(f.stock)} → <b>${cant(p.stock)}</b>`);
    return `<div><b>${esc(f.nombre)}</b>: ${partes.join(' · ')}</div>`;
  }
  window.pemRevisar = function () {
    if (document.querySelector('#pem-lista .pem-in.malo')) { toast('warning', 'Revisa los números', 'Hay casillas en rojo: escribe un número de 0 o más.'); document.querySelector('#pem-lista .pem-in.malo').focus(); return; }
    let nC = 0, nP = 0, nS = 0, bajo = 0;
    EM.pend.forEach((p, id) => { const f = EM.porId.get(id); if (!f) return;
      if ('costo' in p || p.ec) nC++; if ('precio' in p || p.ep) nP++; if ('stock' in p) nS++;
      if (puedeCostos() && precioRef(f) > 0 && precioRef(f) < costoRef(f)) bajo++; });
    const lista = [...EM.pend.entries()].slice(0, 60).map(([id, p]) => { const f = EM.porId.get(id); return f ? lineaCambio(f, p) : ''; }).join('');
    EM.motivo = null;
    const c = $e('pem-conf');
    c.innerHTML = `<div class="pem-conf-caja"><div class="pem-cab"><div><h2>Revisa antes de guardar</h2><p>Se guarda todo junto. Si algo falla, no se guarda nada.</p></div>
        <button type="button" class="pem-x" onclick="document.getElementById('pem-conf').classList.remove('abierto')" aria-label="Cerrar">✕</button></div>
      <div class="pem-conf-cuerpo">
        <div class="pem-res"><div><b>${nC}</b>costos</div><div><b>${nP}</b>precios</div><div><b>${nS}</b>existencias</div></div>
        ${bajo ? `<div class="pem-aviso mal" style="margin:0">⚠️ ${bajo} producto${bajo === 1 ? '' : 's'} quedarían con el precio <b>menor al costo</b> (venderías perdiendo). Puedes volver y corregirlos.</div>` : ''}
        <div class="pem-cambios">${lista}${EM.pend.size > 60 ? `<div>… y ${EM.pend.size - 60} más.</div>` : ''}</div>
        ${nS ? `<div><b>¿Por qué cambia la existencia?</b> <span style="color:var(--text-secondary,#666);font-size:12.5px">(queda anotado en el historial del producto)</span></div>
          <div class="pem-mot">${MOTIVOS.map(([k, t, a]) => `<button type="button" data-mot="${k}"><b>${t}</b><br><small>${a}</small></button>`).join('')}</div>
          <input type="text" id="pem-nota" maxlength="200" placeholder="Nota (opcional): ej. conteo del 1 de diciembre" style="padding:9px 10px;border:1px solid var(--border,#ddd);border-radius:10px;background:var(--bg-surface,#fff);color:inherit;font:inherit">
          <div style="font-size:12.5px;color:var(--text-secondary,#666)">💡 Si es mercadería que <b>compraste</b>, regístrala en <b>Compras</b> (así queda el pago y el proveedor).</div>` : ''}
        <div id="pem-conf-err"></div>
      </div>
      <div class="pem-pie"><button type="button" class="btn btn-secondary" onclick="document.getElementById('pem-conf').classList.remove('abierto')">Volver</button>
        <button type="button" class="btn btn-primary" id="pem-ok" onclick="pemGuardar()">✅ Sí, guardar ${EM.pend.size} producto${EM.pend.size === 1 ? '' : 's'}</button></div></div>`;
    c.querySelectorAll('[data-mot]').forEach(b => b.addEventListener('click', () => { EM.motivo = b.dataset.mot; c.querySelectorAll('[data-mot]').forEach(x => x.classList.toggle('on', x === b)); }));
    c.classList.add('abierto');
    $e('pem-ok').focus();
  };
  const MSJ = {
    producto: 'Uno de los productos ya no existe. Cierra y vuelve a abrir “Editar varios”.', valor: 'Hay un número que no es válido', repetido: 'Un producto viene dos veces',
    costo_es_escala: 'ahora usa escala de costos: cierra y vuelve a abrir “Editar varios”', precio_es_escala: 'ahora usa escala de precios: cierra y vuelve a abrir “Editar varios”',
    no_es_escala: 'ya no usa escala: cierra y vuelve a abrir “Editar varios”', escala: 'cambió su escala: cierra y vuelve a abrir “Editar varios”',
    no_es_producto: 'es un servicio: no lleva existencia', motivo: 'Elige por qué cambia la existencia.', motivo_nota: 'Escribe la nota del motivo “Otro”.',
    muchos: 'Son demasiados cambios a la vez (máximo 3,000). Guarda por partes.', sin_cambios: 'No hay cambios para guardar.', sesion: 'Tu sesión se cerró. Vuelve a entrar.',
    no_es_la_ultima: 'Solo se puede deshacer la última edición guardada.', ya_deshecha: 'Esa edición ya se deshizo.', no_existe: 'No se encontró esa edición.',
  };
  function mensaje(r) {
    const m = MSJ[r && r.motivo] || 'No se pudo guardar. Revisa tu conexión e intenta de nuevo.';
    return r && r.producto ? `«${esc(r.producto)}»: ${m}` : m;
  }
  window.pemGuardar = async function () {
    if (EM.ocupado) return;
    const cambios = armarCambios(), hayStock = cambios.some(c => 'stock' in c);
    const err = $e('pem-conf-err');
    if (!cambios.length) { $e('pem-conf').classList.remove('abierto'); return; }
    if (hayStock && !EM.motivo) { err.innerHTML = '<div class="pem-aviso mal" style="margin:0">Elige por qué cambia la existencia.</div>'; return; }
    const nota = ($e('pem-nota') || {}).value || '';
    if (hayStock && EM.motivo === 'otro' && !nota.trim()) { err.innerHTML = '<div class="pem-aviso mal" style="margin:0">Escribe la nota del motivo “Otro”.</div>'; $e('pem-nota').focus(); return; }
    const pf = perfil();
    EM.ocupado = true; const b = $e('pem-ok'); b.disabled = true; b.textContent = 'Guardando…';
    let r = null;
    try {
      const res = await supabaseClient.rpc('productos_edicion_masiva', { p_cambios: cambios, p_motivo: hayStock ? { razon: EM.motivo, nota: nota.trim() } : null,
        p_por: (pf && pf.nombre) || 'Admin', p_por_tipo: pf && pf.tipo && pf.tipo !== 'admin' ? 'restringido' : 'admin' });
      if (res.error) throw res.error; r = res.data;
    } catch (e) { console.warn('productos_edicion_masiva:', e); r = null; }
    EM.ocupado = false; b.disabled = false; b.textContent = 'Guardar';
    if (!r || !r.ok) { err.innerHTML = `<div class="pem-aviso mal" style="margin:0">❌ ${mensaje(r)} No se guardó ningún cambio.</div>`; return; }
    $e('pem-conf').classList.remove('abierto');
    EM.pend.clear(); EM.ultima = r.id || null;
    await recargarDatos();
    pintar();
    pintarAviso(`✅ <b>Guardado:</b> ${r.productos} producto${r.productos === 1 ? '' : 's'} (costos ${r.costos}, precios ${r.precios}, existencias ${r.stock}). ¿Te equivocaste? Toca “↩️ Deshacer la última edición guardada”.`, 'bien');
    toast('success', 'Guardado', `${r.productos} productos actualizados`);
    await buscarUltima();
  };
  window.pemDeshacerUltima = async function () {
    if (!EM.ultima || EM.ocupado) return;
    if (EM.pend.size && !confirm('Tienes cambios sin guardar en la tabla. Si deshaces, se borran. ¿Seguir?')) return;
    if (!confirm('¿Deshacer la última edición guardada? Los costos, precios y existencias vuelven a como estaban (las ventas hechas después se respetan).')) return;
    const pf = perfil();
    EM.ocupado = true;
    let r = null;
    try { const res = await supabaseClient.rpc('productos_edicion_masiva_deshacer', { p_id: EM.ultima, p_por: (pf && pf.nombre) || 'Admin', p_por_tipo: pf && pf.tipo && pf.tipo !== 'admin' ? 'restringido' : 'admin' }); if (res.error) throw res.error; r = res.data; }
    catch (e) { console.warn('deshacer:', e); }
    EM.ocupado = false;
    if (!r || !r.ok) { pintarAviso('❌ ' + mensaje(r), 'mal'); return; }
    EM.pend.clear(); await recargarDatos(); pintar();
    pintarAviso(`↩️ Listo: ${r.productos} producto${r.productos === 1 ? '' : 's'} volvieron a como estaban.`, 'bien');
    await buscarUltima();
  };
  async function buscarUltima() {
    try {
      const { data } = await supabaseClient.from('productos_edicion_masiva_log').select('id,created_at,por,resumen').eq('auth_user_id', STATE.user.id).is('deshecha_at', null).order('created_at', { ascending: false }).limit(1);
      const u = (data || [])[0]; EM.ultima = u ? u.id : null;
      const b = $e('pem-deshacer-ult');
      if (b) { b.style.display = u ? '' : 'none'; if (u) b.title = `Guardada el ${new Date(u.created_at).toLocaleString('es-NI')} por ${u.por || ''}`; }
    } catch (_) {}
  }
  async function recargarDatos() {
    try { if (typeof cargarProductos === 'function') await cargarProductos(); } catch (_) {}
    try { if (typeof cargarEscalas === 'function') await cargarEscalas(); } catch (_) {}
    try { if (typeof cargarEscalasCosto === 'function') await cargarEscalasCosto(); } catch (_) {}
    try { if (typeof renderTabla === 'function') renderTabla(); } catch (_) {}
    armarFilas();
  }

  /* ---------- Abrir / cerrar ---------- */
  window.abrirEdicionMasiva = async function () {
    if (typeof STATE === 'undefined' || !STATE.user) return;
    crearVentana();
    EM.pend.clear(); EM.q = ''; EM.cat = ''; EM.limite = 200; pintarAviso('');
    if (!puedeCostos()) EM.cols.costo = false;
    $e('pem').classList.add('abierto'); document.body.style.overflow = 'hidden';
    $e('pem-lista').innerHTML = '<div class="pem-vacio">Cargando productos…</div>';
    await recargarDatos();
    const cats = [...new Set(EM.filas.map(f => f.cat).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    $e('pem-cat').innerHTML = '<option value="">Todas las categorías</option>' + cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    $e('pem-q').value = '';
    pintarChips(); pintarFrase(); pintar(); buscarUltima();
    setTimeout(() => $e('pem-q').focus(), 50);
  };
  window.cerrarEdicionMasiva = function () {
    if (EM.pend.size && !confirm(`Tienes ${EM.pend.size} producto${EM.pend.size === 1 ? '' : 's'} con cambios SIN guardar. ¿Cerrar y perderlos?`)) return;
    EM.pend.clear();
    $e('pem').classList.remove('abierto'); $e('pem-conf').classList.remove('abierto'); document.body.style.overflow = '';
  };
  window.pemLimpiar = function () { if (!EM.pend.size || !confirm('¿Borrar todos los cambios que escribiste (sin guardar)?')) return; EM.pend.clear(); pintar(); pintarAviso('Se borraron tus cambios. Nada se guardó.', ''); };
  window.pemVerMas = function () { EM.limite += 200; pintar(); };
  window.addEventListener('beforeunload', ev => { if (EM.pend.size && $e('pem') && $e('pem').classList.contains('abierto')) { ev.preventDefault(); ev.returnValue = ''; } });
  window.__pemEstado = EM;   // para las pruebas
})();
