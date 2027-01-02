/* =====================================================================
   PRODUCTOS · Activar / inactivar VARIOS a la vez
   ---------------------------------------------------------------------
   Pedido de ALL PLASTIC: pasar a inactivo (o volver a activar) muchos
   productos juntos.
   - Se marcan con casillas (o "Marcar todos los de la lista", que respeta
     la búsqueda, la categoría y el filtro Activos / Inactivos).
   - Se confirma viendo cuántos y cuáles. Se guarda TODO O NADA en el
     servidor (productos_estado_masivo) y se puede DESHACER enseguida.
   - Solo cambia el estado. No borra nada: ventas, existencia, costos,
     precios e historial quedan igual.
   - Mismo permiso que "Editar" (productos-permisos.js).
   Archivo nuevo: no cambia productos.js ni "Editar varios".
   ===================================================================== */
(function () {
  'use strict';

  const ES = { filas: [], porId: new Map(), marcados: new Set(), q: '', cat: '', ver: 'activos', limite: 300, ocupado: false, ultimo: null };
  const $s = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const cant = n => Number(n || 0).toLocaleString('es-NI', { maximumFractionDigits: 3 });
  const pl = (n, s, p) => n + ' ' + (n === 1 ? s : (p || s + 's'));
  const toast = (t, a, b) => { try { showToast(t, a, b); } catch (_) { /* sin aviso flotante */ } };
  function perfil() { try { return JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); } catch (_) { return null; } }

  /* ---------- Datos ---------- */
  function armarFilas() {
    ES.filas = (STATE.productos || []).filter(p => p.tipo !== 'combo').map(p => ({
      id: p.id, nombre: p.nombre || '', sku: p.sku || '', cat: p.categoria || '', tipo: p.tipo,
      activo: p.activo !== false, stock: Number(p.stock_actual || 0),
    })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    ES.porId = new Map(ES.filas.map(f => [f.id, f]));
    [...ES.marcados].forEach(id => { if (!ES.porId.has(id)) ES.marcados.delete(id); });
  }
  function visibles() {
    const q = norm(ES.q);
    return ES.filas.filter(f => (ES.ver === 'todos' || (ES.ver === 'activos' ? f.activo : !f.activo))
      && (!ES.cat || f.cat === ES.cat)
      && (!q || q.split(' ').every(t => norm(f.nombre + ' ' + f.sku + ' ' + f.cat).includes(t))));
  }
  const marcadas = () => [...ES.marcados].map(id => ES.porId.get(id)).filter(Boolean);

  /* ---------- Ventana ---------- */
  function estilos() {
    if ($s('pes-css')) return;
    const st = document.createElement('style'); st.id = 'pes-css';
    st.textContent = `
#pes{position:fixed;inset:0;z-index:400;background:var(--bg-overlay,rgba(0,0,0,.45));display:none;align-items:stretch;justify-content:center;padding:12px}
#pes.abierto{display:flex}
.pes-caja{background:var(--bg-modal,var(--bg-surface,#fff));color:var(--text-primary,#111);border-radius:16px;width:100%;max-width:980px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3)}
.pes-cab{display:flex;align-items:flex-start;gap:10px;padding:14px 16px;border-bottom:1px solid var(--border,#e5e7eb)}
.pes-cab h2{margin:0;font-size:18px}.pes-cab p{margin:3px 0 0;font-size:13px;color:var(--text-secondary,#666)}
.pes-x{margin-left:auto;flex:none;border:0;background:var(--bg-hover,#f2f2f2);color:inherit;border-radius:10px;width:38px;height:38px;font-size:18px;cursor:pointer}
.pes-barra{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--border,#e5e7eb)}
.pes-barra input[type=search],.pes-barra select{padding:9px 10px;border:1px solid var(--border,#ddd);border-radius:10px;background:var(--bg-surface,#fff);color:inherit;font:inherit;font-size:14px;min-height:40px}
.pes-barra input[type=search]{flex:1 1 220px;min-width:0}
.pes-seg{display:inline-flex;border:1px solid var(--border,#ddd);border-radius:10px;overflow:hidden}
.pes-seg button{border:0;background:var(--bg-surface,#fff);color:inherit;font:inherit;font-size:13px;font-weight:700;padding:9px 12px;min-height:40px;cursor:pointer}
.pes-seg button+button{border-left:1px solid var(--border,#ddd)}
.pes-seg button.on{background:var(--accent,#6C63FF);color:#fff}
.pes-aviso{margin:10px 16px 0;padding:10px 12px;border-radius:10px;font-size:13.5px;background:var(--accent-soft,#eef);color:var(--text-primary,#111);display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.pes-aviso>span{flex:1 1 220px}
.pes-aviso.mal{background:#fdecea;color:#8a1c12}.pes-aviso.bien{background:#e6f6ec;color:#14532d}
.pes-aviso .btn{margin-left:auto}
.pes-sel{display:flex;align-items:center;gap:8px;padding:8px 16px 0;font-size:13.5px;flex-wrap:wrap}
.pes-sel label{display:inline-flex;align-items:center;gap:8px;font-weight:700;cursor:pointer;min-height:36px}
.pes-sel span{color:var(--text-secondary,#666)}
.pes-lista{flex:1;overflow:auto;padding:6px 16px 16px;min-height:0}
.pes-fila{display:grid;grid-template-columns:28px 1fr auto auto;gap:10px;align-items:center;padding:9px 10px;border:1px solid var(--border,#eee);border-radius:12px;margin-top:6px;cursor:pointer;background:var(--bg-surface,#fff)}
.pes-fila:hover{border-color:var(--accent,#6C63FF)}
.pes-fila.on{border-color:var(--accent,#6C63FF);background:var(--accent-soft,#eef)}
.pes-fila input{width:20px;height:20px;margin:0;cursor:pointer;accent-color:var(--accent,#6C63FF)}
.pes-nom b{display:block;font-size:14px;overflow-wrap:anywhere}.pes-nom span{font-size:12px;color:var(--text-secondary,#666);overflow-wrap:anywhere}
.pes-ex{font-size:12.5px;color:var(--text-secondary,#666);text-align:right;white-space:nowrap}
.pes-est{font-size:12px;font-weight:800;padding:4px 9px;border-radius:999px;white-space:nowrap}
.pes-est.a{background:#e6f6ec;color:#166534}.pes-est.i{background:#f1f1f4;color:#6b7280}
.pes-vacio{text-align:center;color:var(--text-secondary,#666);padding:30px 10px}
.pes-mas{display:block;margin:12px auto 0}
.pes-pie{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 16px;border-top:1px solid var(--border,#e5e7eb);background:var(--bg-modal,var(--bg-surface,#fff))}
.pes-pie .pes-n{font-weight:800;font-size:14.5px;margin-right:auto}
.pes-pie .btn-inact{background:#dc2626;border-color:#dc2626;color:#fff}
.pes-pie .btn:disabled{opacity:.45;cursor:not-allowed;filter:grayscale(.3)}
#pes-conf{position:fixed;inset:0;z-index:410;background:rgba(0,0,0,.5);display:none;align-items:center;justify-content:center;padding:14px}
#pes-conf.abierto{display:flex}
.pes-conf-caja{background:var(--bg-modal,var(--bg-surface,#fff));color:var(--text-primary,#111);border-radius:16px;width:100%;max-width:520px;max-height:92vh;display:flex;flex-direction:column;overflow:hidden}
.pes-conf-cuerpo{overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px;font-size:14px}
.pes-nombres{border:1px solid var(--border,#e5e7eb);border-radius:10px;max-height:220px;overflow:auto}
.pes-nombres div{padding:7px 10px;border-bottom:1px solid var(--border,#eee);font-size:13px;overflow-wrap:anywhere}
.pes-nota{font-size:13px;color:var(--text-secondary,#555);background:var(--bg-surface-2,#f7f7f9);border-radius:10px;padding:9px 11px}
@media (max-width:760px){
  #pes{padding:0}.pes-caja{border-radius:0}
  .pes-pie{box-shadow:0 -6px 16px rgba(0,0,0,.08)}.pes-pie .pes-n{flex:1 1 100%}.pes-pie .btn{flex:1 1 auto}
  .pes-fila{grid-template-columns:26px 1fr auto}.pes-ex{grid-column:2;text-align:left}
  .pes-barra .pes-seg{flex:1 1 100%}.pes-seg button{flex:1}
}`;
    document.head.appendChild(st);
  }
  function crearVentana() {
    if ($s('pes')) return;
    estilos();
    const d = document.createElement('div'); d.id = 'pes'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'pes-titulo');
    d.innerHTML = `<div class="pes-caja">
      <div class="pes-cab"><div><h2 id="pes-titulo">🚫 Activar o inactivar varios productos</h2>
        <p>Marca los productos y toca <b>“Pasar a inactivo”</b>. Un producto inactivo <b>no aparece para vender</b>, pero <b>no se borra</b>: su existencia, ventas e historial quedan igual, y lo puedes volver a activar cuando quieras.</p></div>
        <button type="button" class="pes-x" onclick="cerrarEstadoMasivo()" aria-label="Cerrar">✕</button></div>
      <div class="pes-barra">
        <input type="search" id="pes-q" placeholder="🔎 Buscar por nombre o código…" aria-label="Buscar producto">
        <select id="pes-cat" aria-label="Categoría"></select>
        <div class="pes-seg" role="group" aria-label="Qué productos ver">
          <button type="button" data-ver="activos">Activos</button><button type="button" data-ver="inactivos">Inactivos</button><button type="button" data-ver="todos">Todos</button></div>
      </div>
      <div id="pes-aviso"></div>
      <div class="pes-sel"><label><input type="checkbox" id="pes-todos"> <span id="pes-todos-txt">Marcar todos los de la lista</span></label></div>
      <div class="pes-lista" id="pes-lista"></div>
      <div class="pes-pie"><span class="pes-n" id="pes-n">Ningún producto marcado</span>
        <button type="button" class="btn btn-secondary" id="pes-limpiar" onclick="pesQuitarMarcas()" disabled>Quitar marcas</button>
        <button type="button" class="btn btn-primary" id="pes-activar" onclick="pesConfirmar(true)" disabled>✅ Volver a activar</button>
        <button type="button" class="btn btn-inact" id="pes-inactivar" onclick="pesConfirmar(false)" disabled>🚫 Pasar a inactivo</button></div>
    </div>`;
    document.body.appendChild(d);
    const c = document.createElement('div'); c.id = 'pes-conf'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-modal', 'true');
    document.body.appendChild(c);
    $s('pes-q').addEventListener('input', () => { ES.q = $s('pes-q').value; ES.limite = 300; pintar(); });
    $s('pes-cat').addEventListener('change', () => { ES.cat = $s('pes-cat').value; ES.limite = 300; pintar(); });
    d.querySelectorAll('[data-ver]').forEach(b => b.addEventListener('click', () => { ES.ver = b.dataset.ver; ES.limite = 300; pintar(); }));
    $s('pes-todos').addEventListener('change', ev => {
      const lista = visibles();
      if (ev.target.checked) lista.forEach(f => ES.marcados.add(f.id)); else lista.forEach(f => ES.marcados.delete(f.id));
      pintar();
    });
    $s('pes-lista').addEventListener('click', ev => {
      const fila = ev.target.closest('.pes-fila'); if (!fila) return;
      const id = fila.dataset.id, chk = fila.querySelector('input');
      if (ev.target !== chk) chk.checked = !chk.checked;
      if (chk.checked) ES.marcados.add(id); else ES.marcados.delete(id);
      fila.classList.toggle('on', chk.checked);
      pintarSeleccion(); pintarPie();
    });
    document.addEventListener('keydown', ev => {
      if (ev.key !== 'Escape') return;
      if ($s('pes-conf') && $s('pes-conf').classList.contains('abierto')) { $s('pes-conf').classList.remove('abierto'); return; }
      if ($s('pes') && $s('pes').classList.contains('abierto')) cerrarEstadoMasivo();
    });
  }

  /* ---------- Pintar ---------- */
  function filaHTML(f) {
    const on = ES.marcados.has(f.id);
    const sub = [f.sku && 'Código ' + f.sku, f.cat, f.tipo === 'servicio' ? 'Servicio' : ''].filter(Boolean).map(esc).join(' · ') || '&nbsp;';
    return `<div class="pes-fila${on ? ' on' : ''}" data-id="${f.id}">
      <input type="checkbox" ${on ? 'checked' : ''} aria-label="Marcar ${esc(f.nombre)}">
      <div class="pes-nom"><b>${esc(f.nombre)}</b><span>${sub}</span></div>
      <div class="pes-ex">${f.tipo === 'producto' ? 'Existencia ' + cant(f.stock) : ''}</div>
      <span class="pes-est ${f.activo ? 'a' : 'i'}">${f.activo ? 'Activo' : 'Inactivo'}</span></div>`;
  }
  function pintarSeg() {
    const nA = ES.filas.filter(f => f.activo).length, nI = ES.filas.length - nA;
    document.querySelectorAll('#pes [data-ver]').forEach(b => {
      b.classList.toggle('on', b.dataset.ver === ES.ver); b.setAttribute('aria-pressed', b.dataset.ver === ES.ver ? 'true' : 'false');
      b.textContent = b.dataset.ver === 'activos' ? `Activos (${nA})` : b.dataset.ver === 'inactivos' ? `Inactivos (${nI})` : `Todos (${ES.filas.length})`;
    });
  }
  function pintarSeleccion() {
    const lista = visibles(), n = lista.filter(f => ES.marcados.has(f.id)).length, t = $s('pes-todos');
    t.checked = lista.length > 0 && n === lista.length; t.indeterminate = n > 0 && n < lista.length; t.disabled = !lista.length;
    $s('pes-todos-txt').textContent = lista.length ? (lista.length === 1 ? 'Marcar el 1 de la lista' : `Marcar los ${lista.length} de la lista`) : 'Marcar todos los de la lista';
  }
  function pintar() {
    pintarSeg();
    const lista = visibles(), muestra = lista.slice(0, ES.limite);
    $s('pes-lista').innerHTML = lista.length
      ? muestra.map(filaHTML).join('') + (lista.length > muestra.length ? `<button type="button" class="btn btn-secondary pes-mas" onclick="pesVerMas()">Ver ${Math.min(300, lista.length - muestra.length)} más (faltan ${lista.length - muestra.length})</button>` : '')
      : `<div class="pes-vacio">${ES.filas.length ? 'No hay productos con esa búsqueda.' : 'No tienes productos todavía.'}</div>`;
    pintarSeleccion(); pintarPie();
  }
  function pintarPie() {
    const m = marcadas(), nA = m.filter(f => f.activo).length, nI = m.length - nA;
    $s('pes-n').textContent = m.length ? `☑️ ${pl(m.length, 'producto marcado', 'productos marcados')}` : 'Ningún producto marcado';
    $s('pes-limpiar').disabled = !m.length;
    const bI = $s('pes-inactivar'), bA = $s('pes-activar');
    bI.disabled = !nA || ES.ocupado; bI.textContent = nA ? `🚫 Pasar a inactivo (${nA})` : '🚫 Pasar a inactivo';
    bA.disabled = !nI || ES.ocupado; bA.textContent = nI ? `✅ Volver a activar (${nI})` : '✅ Volver a activar';
  }
  function pintarAviso(html, tipo, boton) { $s('pes-aviso').innerHTML = html ? `<div class="pes-aviso ${tipo || ''}"><span>${html}</span>${boton || ''}</div>` : ''; }

  /* ---------- Confirmar y guardar ---------- */
  window.pesConfirmar = function (activar) {
    const lista = marcadas().filter(f => f.activo !== activar);
    if (!lista.length || ES.ocupado) return;
    const conEx = lista.filter(f => f.tipo === 'producto' && f.stock > 0), unid = conEx.reduce((s, f) => s + f.stock, 0);
    const c = $s('pes-conf');
    c.innerHTML = `<div class="pes-conf-caja"><div class="pes-cab"><div><h2>${activar ? '¿Volver a activar' : '¿Pasar a inactivo'} ${pl(lista.length, 'producto')}?</h2>
        <p>${activar ? 'Volverán a aparecer para vender.' : 'Dejarán de aparecer para vender. No se borra nada.'}</p></div>
        <button type="button" class="pes-x" onclick="document.getElementById('pes-conf').classList.remove('abierto')" aria-label="Cerrar">✕</button></div>
      <div class="pes-conf-cuerpo">
        <div class="pes-nombres">${lista.slice(0, 80).map(f => `<div>${esc(f.nombre)}${f.sku ? ` <small style="color:var(--text-secondary,#666)">· ${esc(f.sku)}</small>` : ''}</div>`).join('')}${lista.length > 80 ? `<div>… y ${lista.length - 80} más.</div>` : ''}</div>
        ${!activar && conEx.length ? `<div class="pes-nota">📦 ${pl(conEx.length, 'tiene', 'tienen')} existencia (${cant(unid)} unidades en total). La existencia <b>se queda guardada</b>; si los vuelves a activar, siguen con la misma cantidad.</div>` : ''}
        <div class="pes-nota">↩️ Si te equivocas, toca <b>“Deshacer”</b> justo después.</div>
        <div id="pes-conf-err"></div>
      </div>
      <div class="pes-pie"><button type="button" class="btn btn-secondary" onclick="document.getElementById('pes-conf').classList.remove('abierto')">Volver</button>
        <button type="button" class="btn ${activar ? 'btn-primary' : 'btn-inact'}" id="pes-ok">${activar ? '✅ Sí, activar' : '🚫 Sí, pasar a inactivo'} ${lista.length}</button></div></div>`;
    $s('pes-ok').addEventListener('click', () => guardar(lista.map(f => f.id), activar, false));
    c.classList.add('abierto'); $s('pes-ok').focus();
  };
  const MSJ = { sesion: 'Tu sesión se cerró. Vuelve a entrar.', producto: 'Uno de los productos ya no existe. Cierra y vuelve a abrir esta ventana.',
    muchos: 'Son demasiados a la vez (máximo 3,000). Hazlo por partes.', sin_cambios: 'No hay productos marcados.', valor: 'Algo salió mal. Intenta de nuevo.' };
  async function guardar(ids, activar, esDeshacer) {
    if (ES.ocupado) return;
    ES.ocupado = true; pintarPie();
    const b = $s('pes-ok'); if (b && !esDeshacer) { b.disabled = true; b.textContent = 'Guardando…'; }
    const pf = perfil(); let r = null;
    try {
      const res = await supabaseClient.rpc('productos_estado_masivo', { p_ids: ids, p_activo: activar,
        p_por: (pf && pf.nombre) || 'Admin', p_por_tipo: pf && pf.tipo && pf.tipo !== 'admin' ? 'restringido' : 'admin' });
      if (res.error) throw res.error; r = res.data;
    } catch (e) { console.warn('productos_estado_masivo:', e); r = null; }
    ES.ocupado = false;
    if (!r || !r.ok) {
      const m = (MSJ[r && r.motivo] || 'No se pudo guardar. Revisa tu conexión e intenta de nuevo.') + ' No se cambió ningún producto.';
      if (!esDeshacer && $s('pes-conf-err')) { $s('pes-conf-err').innerHTML = `<div class="pes-aviso mal" style="margin:0">❌ ${m}</div>`; if (b) { b.disabled = false; b.textContent = 'Intentar de nuevo'; } }
      else pintarAviso('❌ ' + m, 'mal');
      pintarPie(); return;
    }
    $s('pes-conf').classList.remove('abierto');
    const cambiados = (r.ids || []).map(String);
    ES.ultimo = esDeshacer ? null : { ids: cambiados, activo: activar };
    cambiados.forEach(id => ES.marcados.delete(id));
    await recargar();
    if (esDeshacer) pintarAviso(`↩️ Listo: ${pl(r.cambiados, 'producto volvió', 'productos volvieron')} a como estaba${r.cambiados === 1 ? '' : 'n'}.`, 'bien');
    else pintarAviso(`✅ ${activar ? 'Se activaron' : 'Pasaron a inactivo'} <b>${pl(r.cambiados, 'producto')}</b>.${r.ya_estaban ? ` (${r.ya_estaban} ya estaba${r.ya_estaban === 1 ? '' : 'n'} así.)` : ''}`, 'bien',
      cambiados.length ? `<button type="button" class="btn btn-secondary btn-sm" onclick="pesDeshacer()">↩️ Deshacer</button>` : '');
    toast('success', esDeshacer ? 'Deshecho' : 'Guardado', esDeshacer ? 'Los productos volvieron a como estaban' : `${r.cambiados} productos ${activar ? 'activados' : 'inactivos'}`);
  }
  window.pesDeshacer = function () {
    const u = ES.ultimo; if (!u || !u.ids.length || ES.ocupado) return;
    if (!confirm(`¿Deshacer? ${pl(u.ids.length, 'producto vuelve', 'productos vuelven')} a estar ${u.activo ? 'inactivo' + (u.ids.length === 1 ? '' : 's') : 'activo' + (u.ids.length === 1 ? '' : 's')}.`)) return;
    guardar(u.ids, !u.activo, true);
  };
  async function recargar() {
    try { if (typeof cargarProductos === 'function') await cargarProductos(); } catch (_) {}
    try { if (typeof renderTabla === 'function') renderTabla(); } catch (_) {}
    armarFilas(); pintar();
  }

  /* ---------- Abrir / cerrar ---------- */
  window.abrirEstadoMasivo = async function () {
    if (typeof STATE === 'undefined' || !STATE.user) return;
    crearVentana();
    ES.marcados.clear(); ES.q = ''; ES.cat = ''; ES.ver = 'activos'; ES.limite = 300; ES.ultimo = null; pintarAviso('');
    $s('pes').classList.add('abierto'); document.body.style.overflow = 'hidden';
    $s('pes-lista').innerHTML = '<div class="pes-vacio">Cargando productos…</div>';
    try { if (typeof cargarProductos === 'function') await cargarProductos(); } catch (_) {}
    armarFilas();
    const cats = [...new Set(ES.filas.map(f => f.cat).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    $s('pes-cat').innerHTML = '<option value="">Todas las categorías</option>' + cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    $s('pes-q').value = '';
    pintar();
    setTimeout(() => $s('pes-q').focus(), 50);
  };
  window.cerrarEstadoMasivo = function () {
    $s('pes').classList.remove('abierto'); if ($s('pes-conf')) $s('pes-conf').classList.remove('abierto');
    document.body.style.overflow = '';
  };
  window.pesQuitarMarcas = function () { ES.marcados.clear(); pintar(); };
  window.pesVerMas = function () { ES.limite += 300; pintar(); };
  window.__pesEstado = ES;   // para las pruebas
})();
