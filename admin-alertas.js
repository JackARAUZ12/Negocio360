/* ============================================================
   ADMIN-ALERTAS.JS — Negocio360 · Panel de administración
   Sección "Alertas al celular": activar notificaciones en este
   dispositivo (iPhone con el panel en la pantalla de inicio, o la
   computadora), elegir qué avisos quieres, ver los dispositivos
   activados y el historial. Campanita con avisos sin leer.
   CANDADOS
     - Solo toca tablas del panel (admin_alertas*, admin_push_suscripciones),
       protegidas para el administrador. Nada de los negocios.
     - El service worker (admin-sw.js) solo muestra notificaciones; no
       guarda caché ni cambia cómo carga el sistema.
   ============================================================ */
(function () {
  'use strict';
  const VAPID_PUBLICA = 'BNCgvm9CVuJRjstUUgZx6dedugpZOIYSLFJCTjXC-zx0hhVKWZe5mhd-ItnKtzEely-y2cokLOUEPzrqB-Gwi_0';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  const aviso = (t, m, tipo) => { try { (window.toast || console.log)(t, m, tipo); } catch (_) {} };
  const S = { cargando: false, cfg: [], subs: [], alertas: [], miEndpoint: null };

  const ua = navigator.userAgent || '';
  const esIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const instalada = () => window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  const soporta = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  function nombreDispositivo() {
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/iPad/.test(ua) || (esIOS && /Macintosh/.test(ua))) return 'iPad';
    if (/Android/.test(ua)) return 'Android';
    const nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
    const so = /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
    return `${nav}${so ? ' en ' + so : ''}`;
  }
  function claveBytes(b64) {
    const p = '='.repeat((4 - b64.length % 4) % 4);
    const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }
  const hace = iso => {
    if (!iso) return '—';
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return 'ahora'; if (m < 60) return `hace ${m} min`;
    const h = Math.round(m / 60); if (h < 24) return `hace ${h} h`;
    return new Date(iso).toLocaleDateString('es-NI', { day: 'numeric', month: 'short' }) + ', ' + new Date(iso).toLocaleTimeString('es-NI', { hour: 'numeric', minute: '2-digit' });
  };

  /* ---------------- Service worker (solo /admin) ---------------- */
  async function registro() {
    if (!soporta()) return null;
    try {
      return (await navigator.serviceWorker.getRegistration('./admin')) || await navigator.serviceWorker.register('admin-sw.js', { scope: './admin' });
    } catch (e) { console.warn('[alertas] sw', e); return null; }
  }
  async function miSuscripcion() {
    const reg = await registro(); if (!reg) return null;
    try { return await reg.pushManager.getSubscription(); } catch (_) { return null; }
  }

  /* ---------------- Datos ---------------- */
  async function cargar() {
    const cont = $('al-contenido'); if (!cont || S.cargando) return;
    S.cargando = true;
    try {
      const [c, s, a, mia] = await Promise.all([
        sb.from('admin_alertas_config').select('*').order('orden'),
        sb.from('admin_push_suscripciones').select('id, endpoint, dispositivo, activo, ultimo_envio, created_at, fallos').order('created_at', { ascending: false }),
        sb.from('admin_alertas').select('id, tipo, titulo, cuerpo, url, creado_en, enviada, resultado, leida').order('creado_en', { ascending: false }).limit(60),
        miSuscripcion(),
      ]);
      if (c.error) throw c.error;
      S.cfg = c.data || []; S.subs = s.data || []; S.alertas = a.data || [];
      S.miEndpoint = mia ? mia.endpoint : null;
      pintar();
      // Al ver la sección, todo queda como leído
      if (S.alertas.some(x => !x.leida)) {
        await sb.from('admin_alertas').update({ leida: true }).eq('leida', false);
        contarSinLeer();
      }
    } catch (e) {
      console.error('[alertas]', e);
      cont.innerHTML = `<div class="al-vacio">No se pudo cargar. ${esc(e && e.message || '')}</div>`;
    } finally { S.cargando = false; }
  }

  /* ---------------- Pintar ---------------- */
  function estadoDispositivo() {
    const activa = S.miEndpoint && S.subs.some(x => x.endpoint === S.miEndpoint && x.activo);
    if (activa) {
      return `<div class="al-estado ok"><div class="al-ico">✅</div><div><b>Alertas activadas en este dispositivo</b><p>${esc(nombreDispositivo())}. Te van a llegar aunque cierres el panel.</p></div></div>
        <div class="al-botones"><button type="button" class="btn-icon btn-primary" id="al-prueba">Enviar alerta de prueba</button>
        <button type="button" class="btn-icon btn-ghost" id="al-desactivar">Desactivar en este dispositivo</button></div>`;
    }
    if (esIOS && !instalada()) {
      return `<div class="al-estado info"><div class="al-ico">📱</div><div><b>En iPhone, primero agrega el panel a tu pantalla de inicio</b>
        <p>Apple solo permite notificaciones de páginas web que están en la pantalla de inicio (iOS 16.4 o más nuevo).</p></div></div>
        <ol class="al-pasos">
          <li>Abre esta página en <b>Safari</b>.</li>
          <li>Toca el botón <b>Compartir</b> <span class="al-k">⬆︎</span> (abajo en el centro).</li>
          <li>Elige <b>“Agregar a pantalla de inicio”</b> y luego <b>Agregar</b>.</li>
          <li>Abre el ícono <b>N360 Admin</b> que apareció en tu pantalla de inicio e inicia sesión.</li>
          <li>Entra a <b>Alertas al celular</b> y toca <b>Activar alertas</b>.</li>
        </ol>`;
    }
    if (!soporta()) {
      return `<div class="al-estado mal"><div class="al-ico">🚫</div><div><b>Este navegador no permite notificaciones</b><p>Usa Google Chrome, Microsoft Edge o Safari actualizado.${esIOS ? ' En iPhone necesitas iOS 16.4 o más nuevo.' : ''}</p></div></div>`;
    }
    if (Notification.permission === 'denied') {
      return `<div class="al-estado mal"><div class="al-ico">🔕</div><div><b>Las notificaciones están bloqueadas para este sitio</b>
        <p>${esIOS ? 'En el iPhone: Configuración → Notificaciones → N360 Admin → Permitir notificaciones.' : 'Toca el candado 🔒 junto a la dirección de la página → Notificaciones → Permitir, y recarga.'}</p></div></div>`;
    }
    return `<div class="al-estado"><div class="al-ico">🔔</div><div><b>Alertas apagadas en este dispositivo</b><p>${esc(nombreDispositivo())}. Actívalas para recibir avisos aunque no tengas el panel abierto.</p></div></div>
      <div class="al-botones"><button type="button" class="btn-icon btn-primary" id="al-activar">Activar alertas en este dispositivo</button></div>`;
  }

  function pintar() {
    const cont = $('al-contenido'); if (!cont) return;
    const tipos = S.cfg.filter(c => c.tipo !== 'no_molestar');
    const nm = S.cfg.find(c => c.tipo === 'no_molestar');
    const activos = S.subs.filter(x => x.activo);
    cont.innerHTML = `
      <div class="al-grid">
        <div class="al-card">
          <div class="al-card-t">Este dispositivo</div>
          ${estadoDispositivo()}
        </div>
        <div class="al-card">
          <div class="al-card-t">¿Qué quieres que te avise?</div>
          <div class="al-tipos">${tipos.map(c => `<label class="al-tipo"><span><b>${esc(c.nombre)}</b><small>${esc(c.descripcion || '')}</small></span>
            <input type="checkbox" class="al-sw" data-al-tipo="${esc(c.tipo)}" ${c.activo ? 'checked' : ''}/></label>`).join('')}
            ${nm ? `<label class="al-tipo al-nm"><span><b>${esc(nm.nombre)}</b><small>${esc(nm.descripcion || '')}</small></span>
            <input type="checkbox" class="al-sw" data-al-tipo="no_molestar" ${nm.activo ? 'checked' : ''}/></label>` : ''}
          </div>
        </div>
      </div>
      <div class="al-card">
        <div class="al-card-t">Dispositivos que reciben alertas <span class="al-cuenta">${activos.length}</span></div>
        ${activos.length ? `<div class="al-devs">${activos.map(d => `<div class="al-dev">
            <div class="al-dev-ico">${/iPhone|iPad|Android/.test(d.dispositivo || '') ? '📱' : '💻'}</div>
            <div class="al-dev-info"><b>${esc(d.dispositivo || 'Dispositivo')}${d.endpoint === S.miEndpoint ? ' <span class="al-este">este</span>' : ''}</b><small>Activado ${esc(hace(d.created_at))} · último aviso ${esc(d.ultimo_envio ? hace(d.ultimo_envio) : 'todavía ninguno')}</small></div>
            <button type="button" class="btn-icon btn-ghost btn-sm" data-al-quitar="${esc(d.id)}">Quitar</button></div>`).join('')}</div>`
          : '<div class="al-vacio">Todavía no hay dispositivos. Activa las alertas en tu iPhone y en tu computadora.</div>'}
      </div>
      <div class="al-card">
        <div class="al-card-t">Últimas alertas</div>
        ${S.alertas.length ? `<div class="al-lista">${S.alertas.map(a => `<button type="button" class="al-item ${a.leida ? '' : 'nueva'}" data-al-ir="${esc((a.url || '').split('#')[1] || '')}">
            <div class="al-item-t">${esc(a.titulo)}</div>
            ${a.cuerpo ? `<div class="al-item-c">${esc(a.cuerpo)}</div>` : ''}
            <div class="al-item-p">${esc(hace(a.creado_en))} · ${esc(a.enviada ? (a.resultado || 'enviada') : 'por enviar')}</div>
          </button>`).join('')}</div>` : '<div class="al-vacio">Aún no hay alertas.</div>'}
      </div>
      <p class="al-pie">Se revisa cada 5 minutos. Si llegan más de 3 avisos del mismo tipo juntos, te llega uno solo que los resume. El historial guarda 60 días.</p>`;

    const b = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
    b('al-activar', activar); b('al-desactivar', desactivar); b('al-prueba', prueba);
    cont.querySelectorAll('[data-al-tipo]').forEach(el => el.addEventListener('change', async () => {
      el.disabled = true;
      const { error } = await sb.from('admin_alertas_config').update({ activo: el.checked }).eq('tipo', el.dataset.alTipo);
      el.disabled = false;
      if (error) { el.checked = !el.checked; aviso('No se pudo guardar', error.message, 'error'); }
      else aviso('Guardado', el.checked ? 'Este aviso quedó activado' : 'Este aviso quedó apagado', 'success');
    }));
    cont.querySelectorAll('[data-al-quitar]').forEach(el => el.addEventListener('click', async () => {
      el.disabled = true;
      const d = S.subs.find(x => x.id === el.dataset.alQuitar);
      const { error } = await sb.from('admin_push_suscripciones').update({ activo: false }).eq('id', el.dataset.alQuitar);
      if (error) { el.disabled = false; aviso('No se pudo quitar', error.message, 'error'); return; }
      if (d && d.endpoint === S.miEndpoint) { const s = await miSuscripcion(); try { await s?.unsubscribe(); } catch (_) {} }
      cargar();
    }));
    cont.querySelectorAll('[data-al-ir]').forEach(el => el.addEventListener('click', () => {
      const sec = el.dataset.alIr; if (sec && document.getElementById('page-' + sec) && typeof navigate === 'function') navigate(sec);
    }));
  }

  /* ---------------- Acciones ---------------- */
  async function activar() {
    const btn = $('al-activar'); if (btn) btn.disabled = true;
    try {
      // En iPhone el permiso se debe pedir directo al tocar el botón
      const permiso = await Notification.requestPermission();
      if (permiso !== 'granted') { aviso('Sin permiso', 'No se dio permiso para notificaciones en este dispositivo.', 'warning'); pintar(); return; }
      const reg = await registro();
      if (!reg) throw new Error('No se pudo preparar el dispositivo');
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveBytes(VAPID_PUBLICA) });
      const j = sub.toJSON();
      const { data: { user } } = await sb.auth.getUser();
      const { error } = await sb.from('admin_push_suscripciones').upsert({
        admin_email: (user && user.email) || 'admin', endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
        dispositivo: nombreDispositivo(), activo: true, fallos: 0,
      }, { onConflict: 'endpoint' });
      if (error) throw error;
      aviso('¡Alertas activadas!', 'Te mandamos una prueba para que veas cómo llegan.', 'success');
      await sb.rpc('admin_alerta_prueba');
      await cargar();
    } catch (e) {
      console.error('[alertas] activar', e);
      aviso('No se pudieron activar', (e && e.message) || String(e), 'error');
      if (btn) btn.disabled = false;
    }
  }

  async function desactivar() {
    const btn = $('al-desactivar'); if (btn) btn.disabled = true;
    try {
      const sub = await miSuscripcion();
      if (sub) {
        await sb.from('admin_push_suscripciones').update({ activo: false }).eq('endpoint', sub.endpoint);
        try { await sub.unsubscribe(); } catch (_) {}
      }
      aviso('Alertas desactivadas', 'Este dispositivo ya no recibirá avisos.', 'success');
      await cargar();
    } catch (e) { aviso('Error', (e && e.message) || String(e), 'error'); if (btn) btn.disabled = false; }
  }

  async function prueba() {
    const btn = $('al-prueba'); if (btn) btn.disabled = true;
    try {
      const { data, error } = await sb.rpc('admin_alerta_prueba');
      if (error) throw error;
      aviso('Prueba enviada', `Debe llegar en unos segundos a ${data && data.dispositivos || 0} dispositivo(s).`, 'success');
      setTimeout(cargar, 6000);
    } catch (e) { aviso('No se pudo enviar', (e && e.message) || String(e), 'error'); }
    finally { if (btn) setTimeout(() => { btn.disabled = false; }, 4000); }
  }

  /* ---------------- Campanita ---------------- */
  async function contarSinLeer() {
    const badge = $('al-badge'); if (!badge || typeof sb === 'undefined') return;
    try {
      const { count, error } = await sb.from('admin_alertas').select('id', { count: 'exact', head: true }).eq('leida', false).neq('tipo', 'prueba');
      if (error) return;
      badge.textContent = count > 99 ? '99+' : String(count || 0);
      badge.hidden = !count;
    } catch (_) {}
  }

  function iniciar() {
    const camp = $('btn-alertas');
    if (camp) camp.addEventListener('click', () => { if (typeof navigate === 'function') navigate('alertas'); });
    // Al tocar una notificación con el panel abierto: ir a la sección indicada
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', ev => {
        const d = ev.data || {};
        if (d.tipo !== 'n360-ir' || !d.url) return;
        const sec = String(d.url).split('#')[1];
        if (sec && document.getElementById('page-' + sec) && typeof navigate === 'function') navigate(sec);
      });
    }
    setTimeout(contarSinLeer, 3000);
    setInterval(contarSinLeer, 120000);
    // Mantener registrado el service worker si ya hay alertas activadas (no pide permisos)
    if (soporta() && Notification.permission === 'granted') registro();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();

  window.AdminAlertas = { cargar, contarSinLeer };
})();
