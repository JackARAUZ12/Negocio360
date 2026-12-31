'use strict';
const SUPABASE_URL = 'https://zvlincmqmmoclqhykejv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const WA_VENTAS = '50581294177';

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ---------- tema / menú / avisos (igual que los demás módulos) ---------- */
function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem('n360_theme', t);
  const sun = document.getElementById('icon-sun'), moon = document.getElementById('icon-moon');
  if (sun) sun.style.display = t === 'dark' ? 'block' : 'none';
  if (moon) moon.style.display = t === 'light' ? 'block' : 'none';
}
function toggleTheme() { applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); }
let sidebarCollapsed = false;
const isMobileView = () => window.innerWidth <= 768;
function toggleSidebar() {
  const sidebar = document.getElementById('sidebar'), overlay = document.getElementById('sidebar-overlay');
  if (!sidebar) return;
  if (isMobileView()) { const o = sidebar.classList.toggle('mobile-open'); if (overlay) overlay.classList.toggle('active', o); }
  else { sidebarCollapsed = !sidebarCollapsed; sidebar.classList.toggle('collapsed', sidebarCollapsed); document.getElementById('main').classList.toggle('sidebar-collapsed', sidebarCollapsed); }
}
function closeMobileSidebar() {
  const s = document.getElementById('sidebar'), o = document.getElementById('sidebar-overlay');
  if (s) s.classList.remove('mobile-open'); if (o) o.classList.remove('active');
}
window.addEventListener('resize', () => { if (!isMobileView()) closeMobileSidebar(); });
function navigate(url) { closeMobileSidebar(); window.location.href = url; }
let _toastTimer = null;
function showToast(msg, type = 'success') {
  const el = document.getElementById('toast'); if (!el) return;
  el.textContent = msg; el.className = `toast toast-${type} show`;
  clearTimeout(_toastTimer); _toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}


/* ============================================================
   APROBACIONES-PANEL.JS — bandeja, historial y reglas del administrador
   Aprobar o rechazar siempre pide el código del administrador (lo verifica el servidor).
   Las reglas vienen apagadas: nada cambia hasta que el administrador las enciende.
   ============================================================ */
const A = { tab: 'pendientes', datos: null, cfg: null, timer: null, vistos: null, abierto: null, editando: null };
const TIPO = { descuento: ['🏷️', 'Descuento'], anular: ['🗑️', 'Anular venta'], fiado: ['📒', 'Venta al fiado'], salida_caja: ['💸', 'Salida de caja'] };
const EST = { pendiente: ['🕐', 'Por aprobar', 'nuevo'], aprobada: ['✅', 'Aprobada', 'listo'], usada: ['✅', 'Aprobada y usada', 'listo'], rechazada: ['❌', 'Rechazada', 'malo'],
  cancelada: ['↩️', 'Cancelada por quien pidió', 'fin'], vencida: ['⌛', 'Venció sin respuesta', 'fin'] };
const din = n => 'C$ ' + (Number(n) || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function hace(iso) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'ahora'; if (m < 60) return `hace ${m} min`;
  const d = new Date(iso); return d.toLocaleDateString('es-NI', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('es-NI', { hour: 'numeric', minute: '2-digit' });
}
const msgPin = r => r.motivo === 'bloqueado' ? `Demasiados intentos. Espera ${Math.ceil((r.bloqueado_seg || 300) / 60)} minutos.`
  : r.motivo === 'incorrecto' ? `Código incorrecto.${r.restantes != null ? ' Te quedan ' + r.restantes + ' intentos.' : ''}`
  : r.motivo === 'formato' ? 'Escribe el código completo.' : r.motivo === 'ya_resuelta' ? 'Esta solicitud ya fue resuelta o venció.' : 'No se pudo verificar el código.';

async function iniciar() {
  applyTheme(localStorage.getItem('n360_theme') || 'light');
  const fechaEl = document.getElementById('header-fecha');
  if (fechaEl) fechaEl.textContent = new Date().toLocaleDateString('es-NI', { day: 'numeric', month: 'long', year: 'numeric' });
  const raiz = document.getElementById('ap');
  try {
    const { data: { user }, error } = await sb.auth.getUser();
    if (error || !user) { window.location.href = 'login.html'; return; }
    cabecera(user);
    const { data, error: e2 } = await sb.rpc('aprob_config_ver');
    if (e2) throw e2;
    mostrarApp();
    A.cfg = data;
    if (!data.permitido) { raiz.innerHTML = bloqueado(); return; }
    if (location.hash === '#reglas') A.tab = 'reglas';
    pintar();
  } catch (err) {
    console.error('aprobaciones:', err); mostrarApp();
    raiz.innerHTML = `<div class="w3-tarjeta w3-centro"><div style="font-size:40px">⚠️</div><h2>No se pudo abrir Aprobaciones</h2><p class="w3-suave">${esc(err && err.message || 'Revisa tu conexión.')}</p><button class="w3-btn w3-pri" onclick="location.reload()">Intentar de nuevo</button></div>`;
  }
}
function mostrarApp() { document.getElementById('loader').classList.add('hidden'); document.getElementById('app').style.display = 'flex'; }
async function cabecera(user) {
  try {
    const [{ data: cfg }, { data: u }] = await Promise.all([
      sb.from('configuracion_empresa').select('nombre_comercial, color_principal').eq('auth_user_id', user.id).maybeSingle(),
      sb.from('usuarios').select('nombre, apellido, plan').eq('auth_user_id', user.id).maybeSingle()]);
    const biz = (cfg && cfg.nombre_comercial) || 'Mi negocio';
    const lt = document.getElementById('sidebar-logo-text'); if (lt) lt.textContent = biz;
    if (cfg && cfg.color_principal) { const r = document.documentElement.style; r.setProperty('--accent', cfg.color_principal); r.setProperty('--accent-soft', cfg.color_principal + '22'); }
    const nombre = (u && u.nombre) || (user.email || 'U').split('@')[0], ap = (u && u.apellido) || '';
    document.getElementById('header-name').textContent = (nombre + ' ' + ap).trim();
    document.getElementById('header-biz').textContent = biz;
    document.getElementById('header-avatar').textContent = ((nombre[0] || '') + (ap[0] || '')).toUpperCase() || 'U';
    const plan = (u && u.plan) || ''; document.getElementById('plan-text').textContent = plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : 'Plan';
    const { data: adm } = await sb.from('administradores').select('email').eq('email', user.email).eq('activo', true).maybeSingle();
    if (adm) { const el = document.getElementById('nav-admin'); if (el) el.style.display = 'flex'; }
  } catch (_) {}
}

function bloqueado() {
  return `<div class="w3-tarjeta w3-centro" style="max-width:520px;margin:30px auto"><div style="font-size:46px">✅</div><h2>Aprobaciones del dueño</h2>
    <p class="w3-suave">Con el <b>plan Empresa</b> decides qué necesita tu visto bueno: descuentos grandes, anular ventas, fiados grandes y salidas de caja. Lo apruebas con tu código, en la caja o desde tu teléfono.</p>
    <a class="w3-btn w3-wa" target="_blank" rel="noopener" href="https://wa.me/50581294177?text=${encodeURIComponent('Hola, quiero el plan Empresa de Negocio360.')}">Quiero el plan Empresa (WhatsApp)</a></div>`;
}
function pintar() {
  const raiz = document.getElementById('ap');
  const n = A.datos && A.tab === 'pendientes' ? A.datos.pendientes : (A.pend || 0);
  raiz.innerHTML = `<div class="w3-cabeza"><div><h1>✅ Aprobaciones</h1><p class="w3-suave">Lo que tus empleados necesitan que autorices. Apruebas o rechazas con tu código de administrador.</p></div></div>
    <div class="w3-vistas" role="tablist">${[['pendientes', `🕐 Por aprobar${A.pend ? ` <span class="w3-burb">${A.pend}</span>` : ''}`], ['historial', '📜 Historial'], ['reglas', '⚙️ Qué necesita aprobación']]
      .map(([k, t]) => `<button role="tab" data-t="${k}" aria-selected="${A.tab === k}">${t}</button>`).join('')}</div>
    <div id="ap-cuerpo"></div>`;
  raiz.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { A.tab = b.dataset.t; A.abierto = null; try { history.replaceState(null, '', A.tab === 'reglas' ? '#reglas' : '#'); } catch (_) {} pintar(); });
  if (A.tab === 'reglas') { clearTimeout(A.timer); reglas(); } else cargar();
}
async function cargar(silencioso) {
  clearTimeout(A.timer);
  const box = document.getElementById('ap-cuerpo'); if (!box) return;
  if (!silencioso) box.innerHTML = '<div class="w3-vacio">Cargando…</div>';
  try {
    const { data, error } = await sb.rpc('aprob_bandeja', { p_vista: A.tab === 'pendientes' ? 'pendientes' : 'historial' });
    if (error) throw error;
    A.datos = data;
    const ids = A.tab === 'pendientes' ? (data.lista || []).map(x => x.id) : null;
    if (ids && A.vistos) { const nuevos = ids.filter(i => !A.vistos.has(i)); if (nuevos.length) { showToast(`🔔 ${nuevos.length === 1 ? 'Nueva solicitud' : nuevos.length + ' solicitudes nuevas'} por aprobar`); timbre(); } }
    if (ids) A.vistos = new Set(ids);
    const antes = A.pend; A.pend = data.pendientes || 0;
    document.title = (A.pend ? `(${A.pend}) ` : '') + 'Aprobaciones — Negocio360';
    if (antes !== A.pend) { const t = document.querySelector('[data-t="pendientes"]'); if (t) t.innerHTML = `🕐 Por aprobar${A.pend ? ` <span class="w3-burb">${A.pend}</span>` : ''}`; }
    // si el administrador tiene abierto Aprobar/Rechazar (escribiendo código o motivo), no se le borra el formulario
    if (!A.abierto || !(A.datos.lista || []).some(x => A.abierto.startsWith(x.id + ':'))) { if (A.abierto && !(A.datos.lista || []).some(x => A.abierto.startsWith(x.id + ':'))) A.abierto = null; lista(); }
  } catch (e) { if (!silencioso) box.innerHTML = `<div class="w3-vacio">No se pudo cargar. ${esc(e.message || '')}</div>`; }
  finally { if (A.tab !== 'reglas' && document.getElementById('ap-cuerpo')) A.timer = setTimeout(() => cargar(true), document.hidden ? 30000 : 10000); }
}
function timbre() {
  try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.connect(g); g.connect(a.destination);
    o.frequency.value = 760; g.gain.setValueAtTime(.12, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + .6); o.start(); o.stop(a.currentTime + .6); } catch (_) {}
}
function lista() {
  const box = document.getElementById('ap-cuerpo'); if (!box) return;
  const L = (A.datos && A.datos.lista) || [];
  if (!L.length) {
    const r = (A.cfg && A.cfg.reglas) || {}, alguna = Object.values(r).some(x => x && x.activo);
    box.innerHTML = A.tab === 'pendientes'
      ? `<div class="w3-tarjeta w3-centro"><div style="font-size:40px">👍</div><h3>No hay nada por aprobar</h3><p class="w3-suave">${alguna ? 'Cuando un empleado pida tu autorización, aparece aquí y suena un aviso.' : 'Todavía no has elegido qué necesita tu aprobación.'}</p>
         ${alguna ? '' : '<button class="w3-btn w3-pri" onclick="A.tab=\'reglas\';pintar()">Elegir qué necesita aprobación</button>'}</div>`
      : '<div class="w3-tarjeta w3-centro"><p class="w3-suave">No hay solicitudes en los últimos 7 días.</p></div>';
    return;
  }
  box.innerHTML = `<div class="w3-peds">${L.map(tarjeta).join('')}</div>`;
  box.querySelectorAll('[data-ac]').forEach(b => b.onclick = () => accion(b.dataset.id, b.dataset.ac));
  box.querySelectorAll('[data-pin]').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') accion(i.dataset.pin, A.abierto && A.abierto.endsWith(':no') ? 'no_ok' : 'si_ok'); });
}
function tarjeta(s) {
  const t = TIPO[s.tipo] || ['•', s.tipo], e = EST[s.estado] || ['•', s.estado, ''];
  const abierto = A.abierto === s.id + ':si' || A.abierto === s.id + ':no', rechazo = A.abierto === s.id + ':no';
  const B = (ac, txt, cls) => `<button class="w3-btn ${cls || 'w3-sec'}" data-id="${s.id}" data-ac="${ac}">${txt}</button>`;
  return `<article class="w3-ped e-${e[2]}">
    <header><b style="font-size:16px">${t[0]} ${esc(t[1])}</b><span class="w3-est">${e[0]} ${esc(e[1])}</span><small class="w3-suave">${hace(s.creado_en)}</small></header>
    <div style="font-size:15px;line-height:1.45">${esc(s.resumen)}</div>
    <div class="w3-ped-lin w3-suave">👤 Pide: <b style="color:var(--text-primary)">${esc(s.pedido_por || 'Empleado')}</b>${s.sucursal ? ` · 🏪 ${esc(s.sucursal)}` : ''}${s.metodo === 'codigo' ? ' · 🔑 con código en la caja' : ''}</div>
    ${s.resuelto_por ? `<div class="w3-ped-lin w3-suave">${s.estado === 'rechazada' ? 'Rechazó' : 'Autorizó'}: <b style="color:var(--text-primary)">${esc(s.resuelto_por)}</b>${s.motivo ? ' · ' + esc(s.motivo) : ''}</div>` : ''}
    ${s.estado === 'pendiente' ? (abierto ? `<div class="w3-rech" style="${rechazo ? '' : 'background:rgba(22,163,74,.08);border-color:rgba(22,163,74,.3)'}">
        ${rechazo ? `<label class="w3-campo"><span>Motivo <small class="w3-cuenta">(lo verá quien pidió)</small></span><input id="ap-mot-${s.id}" maxlength="200" placeholder="Ej.: el descuento máximo es 10%"></label>` : ''}
        <label class="w3-campo"><span>Tu código de administrador</span><input id="ap-pin-${s.id}" data-pin="${s.id}" type="password" inputmode="numeric" autocomplete="off" maxlength="32" placeholder="••••"></label>
        <div class="w3-ayuda mal" id="ap-err-${s.id}" role="alert"></div>
        <div class="w3-acciones">${rechazo ? B('no_ok', 'Rechazar', 'w3-pri w3-fondo-rojo') : B('si_ok', '✓ Aprobar', 'w3-pri')}${B('cerrar', 'Volver')}</div></div>`
      : `<div class="w3-acciones">${B('si', '✓ Aprobar', 'w3-pri')}${B('no', 'Rechazar')}</div>`) : ''}
  </article>`;
}
async function accion(id, ac) {
  if (ac === 'si' || ac === 'no') { A.abierto = id + ':' + ac; lista(); setTimeout(() => { const i = document.getElementById(ac === 'no' ? 'ap-mot-' + id : 'ap-pin-' + id); if (i) i.focus(); }, 30); return; }
  if (ac === 'cerrar') { A.abierto = null; lista(); return; }
  const pin = (document.getElementById('ap-pin-' + id) || {}).value || '', err = document.getElementById('ap-err-' + id);
  if (pin.trim().length < 4) { err.textContent = 'Escribe tu código completo.'; return; }
  const motivo = ac === 'no_ok' ? ((document.getElementById('ap-mot-' + id) || {}).value || '').trim() : null;
  document.querySelectorAll(`[data-id="${id}"]`).forEach(b => b.disabled = true);
  try {
    const { data, error } = await sb.rpc('aprob_resolver', { p_id: id, p_aprobar: ac === 'si_ok', p_pin: pin.trim(), p_motivo: motivo });
    if (error) throw error;
    if (!data || !data.ok) { err.textContent = msgPin(data || {}); document.getElementById('ap-pin-' + id).value = ''; document.querySelectorAll(`[data-id="${id}"]`).forEach(b => b.disabled = false); if (data && data.motivo === 'ya_resuelta') { A.abierto = null; cargar(); } return; }
    A.abierto = null;
    showToast(ac === 'si_ok' ? `✅ Aprobado por ${data.por}. El empleado ya puede seguir.` : 'Solicitud rechazada.');
    cargar();
  } catch (e) { err.textContent = (e && e.message) || 'Sin conexión.'; document.querySelectorAll(`[data-id="${id}"]`).forEach(b => b.disabled = false); }
}

/* ---------- reglas ---------- */
function reglas() {
  const box = document.getElementById('ap-cuerpo'); if (!box) return;
  const r = JSON.parse(JSON.stringify((A.cfg && A.cfg.reglas) || {}));
  const central = A.cfg && A.cfg.es_central;
  A.editando = r;
  const sw = (k, t, d, extra) => `<div class="w3-tarjeta" style="padding:14px 16px">
    <label class="w3-switch" style="margin-top:0"><input type="checkbox" data-r="${k}" ${r[k] && r[k].activo ? 'checked' : ''} ${central ? '' : 'disabled'}><span></span><div><b>${t}</b><div class="w3-suave">${d}</div></div></label>
    ${extra || ''}</div>`;
  const num = (k, campo, pre, suf, ph) => `<label class="w3-campo" style="margin:12px 0 0 56px;max-width:260px"><span>${pre}</span>
    <input data-n="${k}.${campo}" inputmode="decimal" value="${esc(r[k] && r[k][campo] != null ? r[k][campo] : '')}" placeholder="${ph}" ${central ? '' : 'disabled'}><small class="w3-suave">${suf}</small></label>`;
  box.innerHTML = `<div style="max-width:720px;display:flex;flex-direction:column;gap:10px">
    <p class="w3-suave" style="margin:0">Elige qué acciones de tus empleados necesitan tu visto bueno. <b>El administrador nunca necesita autorización.</b> Si apagas todo, el sistema funciona igual que siempre.</p>
    ${central ? '' : '<div class="w3-alerta">Estas reglas se cambian desde la cuenta principal. Aquí puedes verlas.</div>'}
    ${sw('descuento', '🏷️ Descuentos grandes', 'Un descuento general mayor al porcentaje que pongas necesita tu aprobación.', num('descuento', 'pct', 'Pedir aprobación arriba de (%)', 'Ej.: 10 = un descuento de 11% o más pide aprobación.', '10'))}
    ${sw('anular', '🗑️ Anular ventas', 'Toda anulación de una venta necesita tu aprobación.')}
    ${sw('fiado', '📒 Ventas al fiado o crédito grandes', 'Una venta al fiado o crédito mayor al monto que pongas necesita tu aprobación.', num('fiado', 'monto', 'Pedir aprobación arriba de (C$)', 'Pon 0 para que todo fiado pida aprobación.', '0'))}
    ${sw('salida_caja', '💸 Salidas de caja grandes', 'Gastos pagados en el momento y salidas de Caja mayores al monto que pongas necesitan tu aprobación.', num('salida_caja', 'monto', 'Pedir aprobación arriba de (C$)', 'Pon 0 para que toda salida pida aprobación.', '0'))}
    ${central ? `<div class="w3-tarjeta" style="padding:14px 16px">
      <label class="w3-campo" style="max-width:280px"><span>Tu código de administrador para guardar</span><input id="ap-pin-reglas" type="password" inputmode="numeric" autocomplete="off" maxlength="32" placeholder="••••"></label>
      <div class="w3-ayuda mal" id="ap-err-reglas" role="alert"></div>
      <button class="w3-btn w3-pri" id="ap-guardar">Guardar reglas</button></div>` : ''}
  </div>`;
  box.querySelectorAll('[data-r]').forEach(i => i.onchange = () => { r[i.dataset.r] = Object.assign({}, r[i.dataset.r] || {}, { activo: i.checked }); });
  box.querySelectorAll('[data-n]').forEach(i => i.oninput = () => { const [k, c] = i.dataset.n.split('.'); r[k] = Object.assign({}, r[k] || {}, { [c]: i.value.trim().replace(',', '.') }); });
  const g = box.querySelector('#ap-guardar'); if (g) g.onclick = guardarReglas;
  const p = box.querySelector('#ap-pin-reglas'); if (p) p.onkeydown = e => { if (e.key === 'Enter') guardarReglas(); };
}
async function guardarReglas() {
  const r = A.editando, err = document.getElementById('ap-err-reglas'), b = document.getElementById('ap-guardar'), pin = (document.getElementById('ap-pin-reglas').value || '').trim();
  err.textContent = '';
  for (const [k, c] of [['descuento', 'pct'], ['fiado', 'monto'], ['salida_caja', 'monto']]) {
    const v = r[k] && r[k][c];
    if (v != null && String(v) !== '' && !/^\d{1,9}(\.\d{1,2})?$/.test(String(v))) { err.textContent = 'Revisa los montos: solo números.'; return; }
    if (k === 'descuento' && Number(v) > 100) { err.textContent = 'El porcentaje no puede pasar de 100.'; return; }
  }
  if (pin.length < 4) { err.textContent = 'Escribe tu código de administrador.'; return; }
  b.disabled = true; b.textContent = 'Guardando…';
  try {
    const { data, error } = await sb.rpc('aprob_config_guardar', { p_reglas: r, p_pin: pin });
    if (error) throw error;
    if (!data || !data.ok) { err.textContent = msgPin(data || {}); document.getElementById('ap-pin-reglas').value = ''; return; }
    A.cfg.reglas = data.reglas;
    showToast(`Reglas guardadas por ${data.por}`); reglas();
  } catch (e) { err.textContent = (e && e.message) || 'Sin conexión.'; }
  finally { const bb = document.getElementById('ap-guardar'); if (bb) { bb.disabled = false; bb.textContent = 'Guardar reglas'; } }
}

sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') window.location.href = 'login.html'; });
document.addEventListener('DOMContentLoaded', () => { iniciar(); if (window.lucide) lucide.createIcons(); });
