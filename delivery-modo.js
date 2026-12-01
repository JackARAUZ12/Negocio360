/* =====================================================
   DELIVERY-MODO.JS — NEGOCIO360 · Delivery: "Modo de uso"
   - Completo (como siempre): venta, anticipo, costo y cobro del envío
     con sus movimientos de Caja.
   - Solo seguimiento: el pedido lleva cliente, dirección, repartidor y
     estado (y puede vincular una venta ya hecha en Ventas). No toca Caja;
     lo que haya que cobrar al entregar es solo una nota.
   El servidor tiene sus propios candados (delivery_modo_cambiar y los
   disparadores de la migración 20261202b): esto solo arregla la pantalla.
===================================================== */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const e = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DV = { modo: 'completo', elegido: true };
  function perfil() { try { return JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); } catch (_) { return null; } }
  const esAdmin = () => { const p = perfil(); return !(p && p.tipo && p.tipo !== 'admin'); };

  const st = document.createElement('style');
  st.textContent = `.dv-solo-seg{display:none}
body.dv-seg .dv-solo-seg{display:block}
body.dv-seg .modo-venta-btn[data-modo="nueva"],body.dv-seg #np-venta-nueva-wrap,body.dv-seg .form-row:has(#np-costo-envio),
body.dv-seg #np-costo-metodo-wrap,body.dv-seg #np-cobro-metodo-wrap,body.dv-seg #np-costo-banco-elegir-wrap,body.dv-seg #np-cobro-banco-elegir-wrap{display:none!important}
.dv-op{display:flex;flex-direction:column;gap:3px;text-align:left;width:100%;border:2px solid var(--border);background:var(--bg-surface);color:var(--text-primary);border-radius:12px;padding:12px 14px;font:inherit;cursor:pointer;margin-bottom:8px}
.dv-op span{font-size:12.5px;color:var(--text-secondary)}.dv-op em{font-style:normal;font-size:12px;font-weight:800;color:var(--accent)}
.dv-op.on,.dv-op.sug{border-color:var(--accent);background:var(--accent-soft,rgba(99,102,241,.08))}.dv-op:disabled{cursor:default;opacity:.85}
.dv-av{margin-top:8px;padding:10px 12px;border-radius:10px;background:#fdecea;color:#8a1c12;font-size:13px}`;
  document.head.appendChild(st);

  function aplicar() {
    document.body.classList.toggle('dv-seg', DV.modo === 'seguimiento');
    const b = $('dv-btn-modo'); if (b) b.textContent = DV.modo === 'seguimiento' ? '📍 Modo: Solo seguimiento' : '⚙️ Modo de uso';
  }
  // Lo que el repartidor debe cobrar (solo nota, en "Solo seguimiento").
  window.dvNotaCobro = function () {
    if (DV.modo !== 'seguimiento') return null;
    const v = parseFloat(($('np-monto-nota') || {}).value); return v > 0 ? Math.round(v * 100) / 100 : null;
  };
  // Al abrir un pedido nuevo en seguimiento: sin "Crear venta aquí" y la nota vacía.
  function envolverNuevo() {
    const orig = window.abrirNuevoPedido; if (typeof orig !== 'function' || orig.__dv) return;
    const w = function () { const r = orig.apply(this, arguments); try { if ($('np-monto-nota')) $('np-monto-nota').value = '';
      if (DV.modo === 'seguimiento' && typeof cambiarModoVentaPedido === 'function' && STATE.modoVentaPedido === 'nueva') cambiarModoVentaPedido('ninguna'); } catch (_) {} return r; };
    w.__dv = true; window.abrirNuevoPedido = w;
  }

  function ventana(sugerido) {
    let m = $('modal-dv-modo');
    if (!m) { m = document.createElement('div'); m.className = 'modal-overlay'; m.id = 'modal-dv-modo'; m.onclick = ev => { if (ev.target === m) closeModal('modal-dv-modo'); }; document.body.appendChild(m); }
    const admin = esAdmin();
    const op = (k, t, d) => `<button type="button" class="dv-op${DV.modo === k && DV.elegido ? ' on' : ''}${sugerido === k ? ' sug' : ''}" data-dvmodo="${k}" ${admin ? '' : 'disabled'}><b>${t}${DV.modo === k && DV.elegido ? ' ✓' : ''}</b><span>${d}</span>${sugerido === k ? '<em>Recomendado para ti</em>' : ''}</button>`;
    m.innerHTML = `<div class="modal-box modal-sm"><div class="modal-header"><span class="modal-title">🛵 ¿Cómo vas a usar Delivery?</span>
        <button class="modal-close" onclick="closeModal('modal-dv-modo')" aria-label="Cerrar">✕</button></div>
      <div class="modal-body" style="padding:16px">
        ${op('seguimiento', '📍 Solo seguimiento', 'Registras el pedido y ves dónde va: asignado, en camino, entregado. <b>No toca Caja</b>. Puedes vincular la venta que ya hiciste en Ventas; lo que haya que cobrar al entregar va como nota.')}
        ${op('completo', '🧾 Completo, con dinero', 'Como siempre: crear la venta aquí, anticipo, costo y cobro del envío con su movimiento en Caja, y confirmar el saldo al entregar.')}
        ${admin ? '' : '<div style="font-size:12.5px;color:var(--text-muted)">Solo el administrador puede cambiar el modo.</div>'}
        <div id="dv-modo-av"></div></div></div>`;
    m.querySelectorAll('[data-dvmodo]').forEach(b => b.addEventListener('click', () => cambiar(b.dataset.dvmodo)));
    openModal('modal-dv-modo');
  }
  async function cambiar(modo) {
    if (DV.elegido && DV.modo === modo) { closeModal('modal-dv-modo'); return; }
    const p = perfil();
    let r = null;
    try { const res = await sb.rpc('delivery_modo_cambiar', { p_modo: modo, p_por: (p && p.nombre) || 'Admin' }); if (res.error) throw res.error; r = res.data; } catch (err) { console.warn('delivery_modo_cambiar:', err); }
    if (!r || !r.ok) {
      $('dv-modo-av').innerHTML = `<div class="dv-av">${r && r.motivo === 'pendiente'
        ? `Para pasar a “Solo seguimiento” primero cobra el saldo pendiente de ${r.saldos} pedido${r.saldos === 1 ? '' : 's'}: <b>${e(r.pedidos)}</b> (botón “💰 Confirmar pago del saldo”).`
        : 'No se pudo cambiar el modo. Revisa tu conexión e intenta de nuevo.'}</div>`;
      return;
    }
    DV.modo = modo; DV.elegido = true; if (STATE.empresaConfig) STATE.empresaConfig.delivery_modo = modo;
    aplicar(); closeModal('modal-dv-modo');
    showToast(modo === 'seguimiento' ? '📍 Listo: Delivery en Solo seguimiento' : '🧾 Listo: Delivery en modo Completo');
    try { await cargarPedidos(); } catch (_) {}
  }
  window.dvAbrirModo = () => ventana(null);

  async function iniciar() {
    for (let i = 0; i < 120 && !(typeof STATE !== 'undefined' && STATE.userId && STATE.empresaConfig && Object.keys(STATE.empresaConfig).length); i++) await new Promise(r => setTimeout(r, 100));
    if (typeof STATE === 'undefined' || !STATE.userId) return;
    const c = STATE.empresaConfig || {};
    DV.elegido = !!c.delivery_modo; DV.modo = c.delivery_modo || 'completo';
    envolverNuevo(); aplicar();
    if (!DV.elegido && esAdmin()) {
      let hay = false; try { const r = await sb.from('delivery_pedidos').select('id', { count: 'exact', head: true }).eq('auth_user_id', STATE.userId); hay = (r.count || 0) > 0; } catch (_) {}
      ventana(hay ? 'completo' : 'seguimiento');
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
