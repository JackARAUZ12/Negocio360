/* =====================================================
   RESTAURANTE-VIVO.JS — NEGOCIO360
   Añade a Mesas, Comandas y Cocina:
   1) "En vivo": cuando cambia algo (mesa, comanda, platillo, pedido QR) la pantalla se actualiza sola,
      sin esperar ni recargar. Si la señal en vivo falla, sigue actualizando cada 30 s (red de seguridad).
   2) En Mesas y Comandas: aviso con los pedidos por QR "por confirmar" para que el mesero los confirme o rechace.
   No cambia nada de lo que ya hacen esas pantallas; solo vuelve a llamar a sus funciones de carga.
===================================================== */
(function () {
  'use strict';
  const PAG = (location.pathname.split('/').pop() || '').toLowerCase();
  const ES_COCINA = PAG.indexOf('cocina') >= 0;
  const ES_MESAS = PAG.indexOf('mesas') >= 0;
  const V = { activo: false, canal: null, t: null, poll: null, pend: [], prevN: -1, panel: null, abierto: false, qrOn: false };

  function recargarPagina() {
    try {
      if (V.pausa) return;
      if (ES_COCINA && typeof cargarCocina === 'function') cargarCocina();
      else if (ES_MESAS && typeof cargarMesas === 'function') cargarMesas();
      else if (typeof cargarComandas === 'function') cargarComandas();
    } catch (e) { console.warn('vivo: recarga', e); }
  }
  function programar() { clearTimeout(V.t); V.t = setTimeout(() => { recargarPagina(); if (!ES_COCINA) cargarPendientes(); }, 450); }

  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function dinero(n) { try { return (typeof fmt === 'function') ? fmt(n) : 'C$ ' + Number(n || 0).toFixed(2); } catch (_) { return Number(n || 0).toFixed(2); } }
  function aviso(m, tipo) { try { if (typeof showToast === 'function') showToast(m, tipo || 'success'); } catch (_) {} }
  function quien() { try { return JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null')?.nombre || STATE.currentUser?.nombre || ''; } catch (_) { return ''; } }

  // ---------- Señal en vivo ----------
  function suscribir() {
    try {
      const f = 'auth_user_id=eq.' + STATE.userId;
      let c = sb.channel('rest-vivo-' + PAG + '-' + Date.now());
      ['restaurante_mesas', 'restaurante_comandas', 'restaurante_comanda_items', 'restaurante_qr_pedidos'].forEach(t => {
        c = c.on('postgres_changes', { event: '*', schema: 'public', table: t, filter: f }, programar);
      });
      c.subscribe(st => { if (st === 'SUBSCRIBED') { V.activo = true; marca(); } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') { V.activo = false; marca(); } });
      V.canal = c;
    } catch (e) { console.warn('vivo: canal', e); }
  }
  function marca() {
    let el = document.getElementById('rv-marca');
    if (!el) { el = document.createElement('div'); el.id = 'rv-marca'; el.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:900;font:600 11px system-ui,sans-serif;padding:4px 9px;border-radius:99px;background:#fff;border:1px solid #e5e7eb;color:#475569;box-shadow:0 1px 4px rgba(0,0,0,.08)'; document.body.appendChild(el); }
    el.innerHTML = '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:' + (V.activo ? '#16a34a' : '#f59e0b') + '"></span>' + (V.activo ? 'En vivo' : 'Actualiza cada 30 s');
  }

  // ---------- Pedidos por QR (Mesas y Comandas) ----------
  function sonido() { try { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; const x = new A(), o = x.createOscillator(), g = x.createGain(); o.connect(g); g.connect(x.destination); o.frequency.value = 880; g.gain.value = .08; o.start(); setTimeout(() => { o.stop(); x.close(); }, 220); } catch (_) {} }

  async function cargarPendientes() {
    if (ES_COCINA || !V.qrOn) return;
    try {
      const { data, error } = await sb.rpc('restaurante_qr_pendientes');
      if (error) throw error;
      V.pend = data || [];
      if (V.prevN >= 0 && V.pend.length > V.prevN) { sonido(); aviso('📱 Nuevo pedido por QR por confirmar', 'info'); }
      V.prevN = V.pend.length;
      pintarPanel();
    } catch (e) { console.warn('vivo: pendientes', e); }
  }

  function pintarPanel() {
    if (!V.panel) {
      const p = document.createElement('div'); p.id = 'rv-qr';
      p.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:950;font-family:inherit;max-width:min(380px,calc(100vw - 24px))';
      document.body.appendChild(p); V.panel = p;
      p.addEventListener('click', onClick);
    }
    const n = V.pend.length;
    if (!n && !V.abierto) { V.panel.innerHTML = ''; return; }
    const boton = `<button data-rv="abrir" style="display:block;margin-left:auto;border:0;border-radius:99px;padding:11px 16px;font:700 14px inherit;background:${n ? '#e11d48' : '#64748b'};color:#fff;box-shadow:0 6px 18px rgba(0,0,0,.25);cursor:pointer">📱 Pedidos por QR${n ? ' · ' + n + ' por confirmar' : ''}</button>`;
    if (!V.abierto) { V.panel.innerHTML = boton; return; }
    V.panel.innerHTML = `<div style="background:#fff;border:1px solid #e5e7eb;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.25);max-height:70vh;overflow:auto;margin-bottom:8px">
      <div style="padding:12px 14px;border-bottom:1px solid #eee;font-weight:800;display:flex;justify-content:space-between">Pedidos por confirmar <button data-rv="cerrar" style="border:0;background:none;font-size:18px;cursor:pointer">×</button></div>` +
      (n ? V.pend.map(p => `<div style="padding:12px 14px;border-bottom:1px solid #f1f5f9">
        <div style="font-weight:800">Mesa ${esc(p.mesa)} <span style="font-weight:500;color:#64748b;font-size:12px">${esc(p.cliente || '')}</span></div>
        ${(p.items || []).map(i => `<div style="font-size:13.5px">${esc(i.cantidad)} × ${esc(i.nombre)}${i.nota ? ' <i style="color:#64748b">(' + esc(i.nota) + ')</i>' : ''}</div>`).join('')}
        ${p.nota ? `<div style="font-size:12.5px;color:#92400e;background:#fffbeb;border-radius:8px;padding:5px 8px;margin-top:4px">${esc(p.nota)}</div>` : ''}
        <div style="font-weight:700;margin:6px 0">${dinero(p.total)}</div>
        <div style="display:flex;gap:8px"><button data-rv="ok" data-id="${p.id}" style="flex:1;border:0;border-radius:9px;padding:9px;background:#16a34a;color:#fff;font-weight:700;cursor:pointer">Confirmar y enviar a cocina</button>
        <button data-rv="no" data-id="${p.id}" style="border:1px solid #fecaca;border-radius:9px;padding:9px 12px;background:#fff;color:#b91c1c;font-weight:700;cursor:pointer">Rechazar</button></div></div>`).join('')
        : '<div style="padding:16px;color:#64748b;font-size:14px;text-align:center">No hay pedidos esperando.</div>') + '</div>' + boton.replace('Pedidos por QR', 'Pedidos por QR');
  }

  const MOT = { vencido: 'Ese pedido ya venció (pasó mucho tiempo sin atender).', producto: 'Un platillo ya no está disponible.', mesa: 'La mesa ya no está disponible.', confirmado: 'Ese pedido ya estaba confirmado.', rechazado: 'Ese pedido ya estaba rechazado.', desactivado: 'El módulo no está activo.', no_existe: 'No se encontró el pedido.' };
  async function onClick(e) {
    const b = e.target.closest('button[data-rv]'); if (!b) return;
    const a = b.dataset.rv;
    if (a === 'abrir') { V.abierto = !V.abierto; await cargarPendientes(); pintarPanel(); return; }
    if (a === 'cerrar') { V.abierto = false; pintarPanel(); return; }
    b.disabled = true;
    try {
      if (a === 'ok') {
        const { data, error } = await sb.rpc('restaurante_qr_confirmar', { p_pedido_id: b.dataset.id, p_quien: quien() });
        if (error) throw error;
        if (!data.ok) aviso(MOT[data.motivo] || 'No se pudo confirmar', 'error'); else { aviso(data.ya ? 'Ya estaba confirmado' : '✅ Pedido enviado a cocina (Mesa ' + (data.mesa || '') + ')'); }
      } else if (a === 'no') {
        const motivo = prompt('Motivo para el cliente (opcional):', '') ; if (motivo === null) { b.disabled = false; return; }
        const { data, error } = await sb.rpc('restaurante_qr_rechazar', { p_pedido_id: b.dataset.id, p_motivo: motivo, p_quien: quien() });
        if (error) throw error;
        if (!data.ok) aviso(MOT[data.motivo] || 'No se pudo rechazar', 'error'); else aviso('Pedido rechazado');
      }
    } catch (err) { console.error(err); aviso('No se pudo completar. Revisa tu conexión.', 'error'); }
    await cargarPendientes(); recargarPagina();
  }

  // ---------- Arranque: espera a que la pantalla termine de iniciar ----------
  async function arrancar() {
    for (let i = 0; i < 80; i++) { try { if (typeof STATE !== 'undefined' && STATE.userId && typeof sb !== 'undefined') break; } catch (_) {} await new Promise(r => setTimeout(r, 250)); }
    try { if (typeof STATE === 'undefined' || !STATE.userId) return; } catch (_) { return; }
    if (!ES_COCINA) {
      try { const { data } = await sb.from('restaurante_qr_config').select('activo').eq('auth_user_id', STATE.userId).maybeSingle(); V.qrOn = !!(data && data.activo); } catch (_) {}
      // Si estuvo encendido y quedan pedidos, igual se muestran aunque ahora esté apagado.
      if (!V.qrOn) { try { const { count } = await sb.from('restaurante_qr_pedidos').select('id', { count: 'exact', head: true }).eq('auth_user_id', STATE.userId).eq('estado', 'por_confirmar'); V.qrOn = (count || 0) > 0; } catch (_) {} }
      await cargarPendientes();
    }
    suscribir(); marca();
    V.poll = setInterval(() => { if (document.hidden) return; if (!V.activo || !ES_COCINA) { if (!V.activo) recargarPagina(); } cargarPendientes(); }, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { recargarPagina(); cargarPendientes(); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar); else arrancar();
})();
