/* ============================================================
   WEB360.JS — Negocio360 · editor de "Mi página web" (plan Empresa)
   El dueño elige dirección, diseño (todo el año o de temporada),
   textos y qué se muestra. A la derecha ve su página en vivo con los
   cambios SIN guardar (web360_vista_previa). Solo escribe en su propia
   página con web360_guardar: no toca ventas, caja ni inventario.
   ============================================================ */
'use strict';

const SUPABASE_URL = 'https://zvlincmqmmoclqhykejv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const DOMINIO = 'negocio360oficial.com';
const WA_VENTAS = '50581294177';
const T = window.Web360Plantillas;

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
function navigate(url) {
  if (E.sucio && !confirm('Tienes cambios sin guardar en tu página. ¿Salir sin guardar?')) return;
  E.sucio = false; closeMobileSidebar(); window.location.href = url;
}
let _toastTimer = null;
function showToast(msg, type = 'success') {
  const el = document.getElementById('toast'); if (!el) return;
  el.textContent = msg; el.className = `toast toast-${type} show`;
  clearTimeout(_toastTimer); _toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

/* ---------- estado ---------- */
const E = {
  uid: null, negocio: {}, modos: ['catalogo'], rubros: [], productos: [],
  s: null,            // borrador del sitio
  guardado: '',       // copia (texto) de lo último guardado, para saber si hay cambios
  sucio: false, nuevo: true, filtro: 'rubro', verDiseno: null, dispositivo: 'cel',
  slugOk: true, iframeListo: false, ultimaVista: null, tab: 'diseno', buscarProd: '',
};
const TEXTOS = [
  ['titulo', 'Nombre que se ve en la página', 'input', 160, 'Ej.: Barbería Don José'],
  ['eslogan', 'Frase corta debajo del nombre', 'input', 160, 'Ej.: Cortes con estilo desde 1998'],
  ['aviso', 'Aviso destacado (opcional)', 'input', 160, 'Ej.: Este 31 cerramos a las 3 p.m.'],
  ['sobre', 'Sobre nosotros', 'textarea', 1200, 'Cuéntale a tus clientes quiénes son y qué los hace especiales.'],
  ['horario', 'Horario', 'input', 300, 'Ej.: Lunes a sábado 8:00 a.m. – 6:00 p.m.'],
  ['direccion', 'Dirección', 'input', 160, 'Si lo dejas vacío se usa la de Personalización'],
  ['whatsapp', 'WhatsApp para pedidos y avisos', 'input', 160, 'Si lo dejas vacío se usa el de Personalización'],
];
const ENLACES = [
  ['mapa', '📍 Enlace de Google Maps'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'],
  ['portada', '🖼️ Foto de portada (enlace de imagen)'], ['logo', 'Logo (enlace; vacío = el de Personalización)'],
];
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const urlOk = t => !t || /^https:\/\/[^\s"<>]{3,400}$/.test(t);
const montoOk = t => /^[0-9]{1,6}([.,][0-9]{1,2})?$/.test(String(t).trim());
const din = n => 'C$ ' + (Number(n) || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fCorta = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('es-NI', { day: 'numeric', month: 'short' }); };
function slugDe(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-').slice(0, 50).replace(/-+$/, '');
}
const rubroPrincipal = () => E.rubros[0] || 'general';
const paraMiRubro = t => t.rubros.includes(rubroPrincipal());
function disenoActivo() {
  const s = E.s, h = hoyISO();
  if (s.temporada && s.temporada_desde && s.temporada_hasta && h >= s.temporada_desde && h <= s.temporada_hasta) return s.temporada;
  return s.plantilla;
}
function copiaParaGuardar() {
  const s = E.s;
  return { slug: s.slug, publicado: !!s.publicado, plantilla: s.plantilla, temporada: s.temporada || '', temporada_desde: s.temporada ? s.temporada_desde : '', temporada_hasta: s.temporada ? s.temporada_hasta : '', confirmar_auto: !!s.confirmar_auto, contenido: s.contenido };
}
function marcarCambio() {
  E.sucio = JSON.stringify(copiaParaGuardar()) !== E.guardado;
  const b = document.getElementById('w3-barra');
  if (b) { b.classList.toggle('sucio', E.sucio); document.getElementById('w3-barra-txt').textContent = E.nuevo ? 'Tu página todavía no está guardada' : (E.sucio ? 'Tienes cambios sin guardar' : '✓ Todo guardado'); }
  pedirVista();
}
window.addEventListener('beforeunload', e => { if (E.sucio) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- arranque ---------- */
async function iniciar() {
  applyTheme(localStorage.getItem('n360_theme') || 'light');
  const fechaEl = document.getElementById('header-fecha');
  if (fechaEl) fechaEl.textContent = new Date().toLocaleDateString('es-NI', { day: 'numeric', month: 'long', year: 'numeric' });
  const raiz = document.getElementById('w3');
  try {
    const { data: { user }, error } = await sb.auth.getUser();
    if (error || !user) { window.location.href = 'login.html'; return; }
    E.uid = user.id;
    cabecera(user);
    const { data, error: e2 } = await sb.rpc('web360_mi_sitio');
    if (e2) throw e2;
    mostrarApp();
    if (!data.permitido) { raiz.innerHTML = bloqueado(); return; }
    E.negocio = data.negocio || {}; E.modos = data.modos || ['catalogo']; E.rubros = data.rubros || [];
    E.pendientes = data.reservas_por_confirmar || 0;
    E.estPend = data.estadias_por_confirmar || 0;
    E.pedPend = data.pedidos_por_confirmar || 0; E.pedCurso = data.pedidos_en_curso || 0;
    E.vista = E.modos.includes('pedido') && (location.hash === '#pedidos' || E.pedPend || E.pedCurso) ? 'pedidos' : 'pagina';
    if (data.sitio) {
      const x = data.sitio; E.nuevo = false;
      E.s = { slug: x.slug, publicado: !!x.publicado, plantilla: x.plantilla, temporada: x.temporada || '', temporada_desde: x.temporada_desde || '', temporada_hasta: x.temporada_hasta || '', confirmar_auto: !!x.confirmar_auto, contenido: x.contenido || {} };
      E.guardado = JSON.stringify(copiaParaGuardar());
    } else {
      const rec = Object.values(T.lista).find(t => t.grupo === 'base' && paraMiRubro(t));
      E.s = { slug: slugDe(E.negocio.nombre) || '', publicado: false, plantilla: rec ? rec.clave : 'moderna', temporada: '', temporada_desde: '', temporada_hasta: '', confirmar_auto: false, contenido: {} };
      if (E.s.slug.length < 3) E.s.slug = '';
      E.guardado = '';
    }
    const { data: prods } = await sb.from('productos').select('id, nombre, tipo, precio, categoria, activo').eq('auth_user_id', E.uid).neq('activo', false).order('nombre').limit(1500);
    E.productos = prods || [];
    pintar();
    revisarSlug();
  } catch (err) {
    console.error('web360:', err);
    mostrarApp();
    raiz.innerHTML = `<div class="w3-tarjeta w3-centro"><div style="font-size:40px">⚠️</div><h2>No se pudo abrir tu página web</h2><p class="w3-suave">${esc(err && err.message || 'Revisa tu conexión e intenta de nuevo.')}</p><button class="w3-btn w3-pri" onclick="location.reload()">Intentar de nuevo</button></div>`;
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
  const msg = encodeURIComponent('Hola, quiero mi página web Web360 (plan Empresa de Negocio360).');
  return `<div class="w3-tarjeta w3-centro" style="max-width:520px;margin:30px auto">
    <div style="font-size:46px">🌐</div><h2>Tu propia página web</h2>
    <p class="w3-suave">Con el <b>plan Empresa</b> tu negocio tiene su página web con tu dirección propia: catálogo para cotizar por WhatsApp, reservas de citas que llegan a tu agenda y diseños que cambias según la temporada.</p>
    <p class="w3-suave" style="font-size:13px">Si usas una sucursal, la página se administra desde la cuenta principal.</p>
    <a class="w3-btn w3-wa" target="_blank" rel="noopener" href="https://wa.me/${WA_VENTAS}?text=${msg}">Quiero el plan Empresa (WhatsApp)</a></div>`;
}

/* ---------- pantalla ---------- */
function vistasHtml() {
  if (!E.modos.includes('pedido')) return '';
  return `<div class="w3-vistas" role="tablist" aria-label="Secciones">${[['pedidos', `📦 Pedidos${E.pedPend ? ` <span class="w3-burb">${E.pedPend}</span>` : ''}`], ['pagina', '🎨 Mi página']]
    .map(([k, t]) => `<button role="tab" data-vista="${k}" aria-selected="${E.vista === k}">${t}</button>`).join('')}</div>`;
}
function enlazarVistas(raiz) {
  raiz.querySelectorAll('[data-vista]').forEach(b => b.onclick = () => {
    if (E.vista === b.dataset.vista) return;
    E.vista = b.dataset.vista; try { history.replaceState(null, '', E.vista === 'pedidos' ? '#pedidos' : '#'); } catch (_) {}
    E.iframeListo = false; pintar();
  });
}
function pintar() {
  const raiz = document.getElementById('w3');
  if (E.vista === 'pedidos' && E.modos.includes('pedido')) {
    raiz.innerHTML = `<div class="w3-cabeza"><div><h1>🌐 Mi página web</h1><p class="w3-suave">Los pedidos que tus clientes hacen desde tu página. Acéptalos, prepáralos y cóbralos en Ventas como siempre.</p></div></div>
      ${vistasHtml()}<div id="w3-ped"></div>`;
    enlazarVistas(raiz); pedidosVista(); return;
  }
  pararPedidos();
  raiz.innerHTML = `
    <div class="w3-cabeza">
      <div><h1>🌐 Mi página web</h1><p class="w3-suave">Tu página propia en internet. Elige el diseño, escribe tus datos y publícala. A la derecha ves cómo queda.</p></div>
    </div>
    ${vistasHtml()}
    ${E.estPend ? `<a class="w3-alerta" href="hotel-reservaciones.html" onclick="event.preventDefault();navigate('hotel-reservaciones.html')">🛏️ Tienes <b>${E.estPend}</b> reserva${E.estPend === 1 ? '' : 's'} de habitación desde tu página por confirmar. <u>Ir a Reservaciones</u></a>` : ''}
    ${E.pendientes ? `<a class="w3-alerta" href="agenda.html" onclick="event.preventDefault();navigate('agenda.html')">📅 Tienes <b>${E.pendientes}</b> reserva${E.pendientes === 1 ? '' : 's'} de tu página por confirmar. <u>Ir a la agenda</u></a>` : ''}
    <div class="w3-grid">
      <div class="w3-editor">
        <section class="w3-tarjeta" id="w3-dir"></section>
        <div class="w3-tabs" role="tablist">
          ${[['diseno', '🎨 Diseño'], ['textos', '✏️ Textos'], ['mostrar', '👁️ Qué mostrar']].map(([k, t]) => `<button role="tab" class="w3-tab" data-tab="${k}" aria-selected="${E.tab === k}">${t}</button>`).join('')}
        </div>
        <section class="w3-tarjeta" id="w3-panel"></section>
      </div>
      <aside class="w3-vista" id="w3-vista">
        <div class="w3-vista-barra">
          <b>Vista previa</b><span class="w3-suave" id="w3-vista-diseno"></span>
          <div class="w3-seg">${[['cel', '📱'], ['pc', '🖥️']].map(([k, t]) => `<button data-disp="${k}" aria-pressed="${E.dispositivo === k}" title="${k === 'cel' ? 'Teléfono' : 'Computadora'}">${t}</button>`).join('')}</div>
          <button class="w3-cerrar-vista" onclick="verVista(false)" aria-label="Cerrar vista previa">✕</button>
        </div>
        <div class="w3-marco ${E.dispositivo}" id="w3-marco"><iframe id="w3-iframe" title="Vista previa de tu página" src="/web/?preview=1"></iframe></div>
      </aside>
    </div>
    <div class="w3-barra" id="w3-barra">
      <span id="w3-barra-txt"></span>
      <button class="w3-btn w3-sec w3-solo-cel" onclick="verVista(true)">👁️ Ver cómo queda</button>
      <button class="w3-btn w3-pri" id="w3-guardar" onclick="guardar()">Guardar</button>
    </div>`;
  raiz.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { E.tab = b.dataset.tab; raiz.querySelectorAll('[data-tab]').forEach(x => x.setAttribute('aria-selected', String(x === b))); panel(); });
  raiz.querySelectorAll('[data-disp]').forEach(b => b.onclick = () => {
    E.dispositivo = b.dataset.disp; raiz.querySelectorAll('[data-disp]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    const m = document.getElementById('w3-marco'); m.className = 'w3-marco ' + E.dispositivo; escalar();
  });
  enlazarVistas(raiz);
  direccion(); panel(); marcarCambio(); escalar();
}
function verVista(si) { document.getElementById('w3-vista').classList.toggle('abierta', si); document.body.classList.toggle('w3-sin-scroll', si); if (si) escalar(); }
function escalar() {
  const m = document.getElementById('w3-marco'), f = document.getElementById('w3-iframe'); if (!m || !f) return;
  if (E.dispositivo === 'pc') {
    const w = m.clientWidth || 600, k = Math.min(1, w / 1280);
    f.style.width = '1280px'; f.style.height = Math.round((m.clientHeight || 640) / k) + 'px'; f.style.transform = `scale(${k})`;
  } else { f.style.width = ''; f.style.height = ''; f.style.transform = ''; }
}
window.addEventListener('resize', () => escalar());

/* ---------- dirección y publicación ---------- */
function direccion() {
  const s = E.s, el = document.getElementById('w3-dir'), url = `https://${DOMINIO}/web/${s.slug}`;
  el.innerHTML = `
    <div class="w3-fila-entre">
      <h3>🔗 Dirección de tu página</h3>
      <span class="w3-chip ${s.publicado && !E.nuevo && E.guardado ? 'ok' : ''}" id="w3-estado">${estadoTxt()}</span>
    </div>
    <label class="w3-lbl" for="w3-slug">Así te encuentran tus clientes:</label>
    <div class="w3-url"><span>${DOMINIO}/web/</span><input id="w3-slug" value="${esc(s.slug)}" maxlength="50" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="nombre-de-tu-negocio" aria-describedby="w3-slug-msg"></div>
    <div class="w3-ayuda" id="w3-slug-msg" aria-live="polite"></div>
    <label class="w3-switch"><input type="checkbox" id="w3-pub" ${s.publicado ? 'checked' : ''}><span></span><div><b>Página publicada</b><div class="w3-suave">Si la apagas, nadie la ve (tus datos no se borran).</div></div></label>
    <div class="w3-acciones" id="w3-acc-url">
      <button class="w3-btn w3-sec" onclick="copiarEnlace()">📋 Copiar enlace</button>
      <a class="w3-btn w3-sec" id="w3-abrir" href="${esc(url)}" target="_blank" rel="noopener">↗ Abrir</a>
      <a class="w3-btn w3-wa" id="w3-compartir" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent('Visita nuestra página: ' + url)}">Compartir por WhatsApp</a>
    </div>`;
  const inp = el.querySelector('#w3-slug');
  inp.oninput = () => { const v = slugDe(inp.value.replace(/\s+/g, '-')); if (v !== inp.value && !/-$/.test(inp.value)) inp.value = v; s.slug = slugDe(inp.value); actualizarUrl(); revisarSlug(); marcarCambio(); };
  inp.onblur = () => { inp.value = s.slug; };
  el.querySelector('#w3-pub').onchange = ev => { s.publicado = ev.target.checked; marcarCambio(); document.getElementById('w3-estado').textContent = estadoTxt(); };
  actualizarUrl();
}
function estadoTxt() {
  if (E.nuevo) return 'Sin guardar';
  const g = E.guardado ? JSON.parse(E.guardado) : {};
  return g.publicado ? '🟢 Publicada' : '⚪ No publicada';
}
function actualizarUrl() {
  const url = `https://${DOMINIO}/web/${E.s.slug}`, ok = E.s.slug.length >= 3 && E.slugOk;
  const a = document.getElementById('w3-abrir'), w = document.getElementById('w3-compartir'), g = E.guardado ? JSON.parse(E.guardado) : null;
  const vivo = ok && g && g.publicado && g.slug === E.s.slug;
  if (a) { a.href = url; a.classList.toggle('w3-off', !vivo); a.title = vivo ? '' : 'Guarda y publica tu página para abrirla'; }
  if (w) { w.href = 'https://wa.me/?text=' + encodeURIComponent('Visita nuestra página: ' + url); w.classList.toggle('w3-off', !vivo); }
}
let _slugT = null, _slugN = 0;
function revisarSlug() {
  const msg = document.getElementById('w3-slug-msg'), v = E.s.slug; clearTimeout(_slugT);
  if (!msg) return;
  if (v.length < 3) { E.slugOk = false; msg.className = 'w3-ayuda mal'; msg.textContent = 'Escribe al menos 3 letras o números (sin espacios; usa guiones).'; actualizarUrl(); return; }
  msg.className = 'w3-ayuda'; msg.textContent = 'Revisando…';
  const n = ++_slugN;
  _slugT = setTimeout(async () => {
    try {
      const { data, error } = await sb.rpc('web360_slug_libre', { p_slug: v });
      if (n !== _slugN) return; if (error) throw error;
      E.slugOk = !!data;
      msg.className = 'w3-ayuda ' + (data ? 'bien' : 'mal');
      msg.textContent = data ? '✓ Disponible' : 'Esa dirección no está disponible. Prueba con otra (por ejemplo, agrega tu ciudad).';
    } catch (_) { if (n === _slugN) { E.slugOk = true; msg.className = 'w3-ayuda'; msg.textContent = ''; } }
    actualizarUrl();
  }, 400);
}
async function copiarEnlace() {
  const url = `https://${DOMINIO}/web/${E.s.slug}`;
  try { await navigator.clipboard.writeText(url); showToast('Enlace copiado'); }
  catch (_) { prompt('Copia tu enlace:', url); }
}

/* ---------- paneles ---------- */
function panel() {
  const el = document.getElementById('w3-panel');
  if (E.tab === 'diseno') return panelDiseno(el);
  if (E.tab === 'textos') return panelTextos(el);
  return panelMostrar(el);
}

// ---- Diseño ----
let _fuentesGaleria = false;
function fuentesGaleria() {
  if (_fuentesGaleria) return; _fuentesGaleria = true;
  const fam = [...new Set(Object.values(T.lista).flatMap(t => t.fuentes))];
  const lk = document.createElement('link'); lk.rel = 'stylesheet';
  lk.href = 'https://fonts.googleapis.com/css2?' + fam.map(f => 'family=' + f).join('&') + '&display=swap';
  document.head.appendChild(lk);
}
function panelDiseno(el) {
  fuentesGaleria();
  const s = E.s, hoy = new Date(), todos = Object.values(T.lista);
  const ahora = todos.find(t => t.grupo === 'temporada' && T.enFecha(t, hoy));
  const filtros = [['rubro', '⭐ Para tu negocio'], ['base', 'Todo el año'], ['temporada', '🎉 Temporadas'], ['todos', 'Todos']];
  const lista = todos.filter(t => E.filtro === 'todos' || (E.filtro === 'rubro' ? (t.grupo === 'base' && paraMiRubro(t)) || (t.grupo === 'temporada' && T.enFecha(t, hoy)) : t.grupo === E.filtro));
  const activo = disenoActivo(), tp = s.temporada ? T.obtener(s.temporada) : null;
  el.innerHTML = `
    <div class="w3-actual">
      <div><span class="w3-suave">Diseño de todo el año</span><b>${esc(T.obtener(s.plantilla).nombre)}</b></div>
      ${tp ? `<div><span class="w3-suave">Temporada programada</span><b>${esc(tp.nombre)}</b><small>${fCorta(s.temporada_desde)} – ${fCorta(s.temporada_hasta)}${activo === s.temporada ? ' · <b class="w3-verde">activa hoy</b>' : ''}</small>
        <button class="w3-link" onclick="quitarTemporada()">Quitar temporada</button></div>` : '<div><span class="w3-suave">Temporada</span><b>Ninguna</b><small>Programa un diseño especial para una fecha: vuelve solo al de todo el año.</small></div>'}
    </div>
    ${ahora && s.temporada !== ahora.clave ? `<button class="w3-sugerido" data-d="${ahora.clave}">💡 <span><b>Recomendado ahora: ${esc(ahora.nombre)}</b> — ponle ambiente de temporada a tu página. Toca para verlo.</span></button>` : ''}
    <div class="w3-filtros" role="group" aria-label="Filtrar diseños">${filtros.map(([k, t]) => `<button data-f="${k}" aria-pressed="${E.filtro === k}">${t}</button>`).join('')}</div>
    <div class="w3-galeria">${lista.map(t => tarjetaDiseno(t, s)).join('') || '<div class="w3-suave">No hay diseños en este filtro.</div>'}</div>
    <div id="w3-elegir"></div>`;
  el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { E.filtro = b.dataset.f; panelDiseno(el); });
  el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => elegirDiseno(b.dataset.d));
  if (E.verDiseno) elegirDiseno(E.verDiseno, true);
}
function tarjetaDiseno(t, s) {
  const c = t.c, marcas = [];
  if (t.clave === s.plantilla) marcas.push('<span class="w3-marca">Tu diseño</span>');
  if (t.clave === s.temporada) marcas.push('<span class="w3-marca tmp">Programado</span>');
  const fechas = t.fechas ? `${fCorta(`2000-${String(t.fechas[0]).padStart(2, '0')}-${String(t.fechas[1]).padStart(2, '0')}`)} – ${fCorta(`2000-${String(t.fechas[2]).padStart(2, '0')}-${String(t.fechas[3]).padStart(2, '0')}`)}` : (paraMiRubro(t) && rubroPrincipal() !== 'general' ? 'Ideal para tu rubro' : 'Todo el año');
  return `<button class="w3-dis ${E.verDiseno === t.clave ? 'viendo' : ''}" data-d="${t.clave}" aria-label="Diseño ${esc(t.nombre)}">
    <div class="w3-dis-mini" style="background:${c.fondo}">
      <div class="w3-dis-hero" style="background:linear-gradient(135deg,${c.heroA},${c.heroB});color:${c.heroTexto};font-family:'${t.titulo}',serif;${t.tituloMayus ? 'text-transform:uppercase;letter-spacing:.5px' : ''}">${t.cinta ? `<i style="background:${c.acento}">${esc([...t.cinta][0])}</i>` : ''}Aa</div>
      <div class="w3-dis-pie"><span style="background:${c.acento}"></span><span style="background:${c.sup};border:1px solid ${c.borde}"></span><span style="background:${c.texto}"></span></div>
    </div>
    <div class="w3-dis-txt"><b>${esc(t.nombre)}</b><small>${fechas}</small></div>${marcas.join('')}</button>`;
}
function elegirDiseno(clave, soloPintar) {
  const t = T.obtener(clave), s = E.s, box = document.getElementById('w3-elegir'); if (!box) return;
  E.verDiseno = clave;
  document.querySelectorAll('.w3-dis').forEach(b => b.classList.toggle('viendo', b.dataset.d === clave));
  const rg = t.grupo === 'temporada' ? (s.temporada === clave ? [s.temporada_desde, s.temporada_hasta] : T.rangoSugerido(t, new Date())) : null;
  box.innerHTML = `<div class="w3-elegir">
    <div class="w3-fila-entre"><b>${esc(t.nombre)}</b><button class="w3-link" onclick="cerrarEleccion()">Cerrar</button></div>
    <p class="w3-suave" style="margin:4px 0 12px">${t.grupo === 'temporada' ? 'Es un diseño de temporada. Puedes programarlo: se pone solo en esas fechas y después vuelve tu diseño de siempre.' : 'Diseño para todo el año. Lo estás viendo en la vista previa.'}</p>
    ${t.grupo === 'temporada' ? `
      <div class="w3-fechas"><label>Desde<input type="date" id="w3-desde" value="${esc(rg[0])}" min="${hoyISO()}"></label><label>Hasta<input type="date" id="w3-hasta" value="${esc(rg[1])}" min="${hoyISO()}"></label></div>
      <div class="w3-ayuda" id="w3-fechas-msg"></div>
      <div class="w3-acciones"><button class="w3-btn w3-pri" onclick="programarTemporada('${clave}')">📅 Programar ${esc(t.nombre)}</button>
      <button class="w3-btn w3-sec" onclick="usarDiseno('${clave}')">Usarlo todo el año</button></div>`
    : (s.plantilla === clave ? '<div class="w3-verde"><b>✓ Es tu diseño actual</b></div>' : `<div class="w3-acciones"><button class="w3-btn w3-pri" onclick="usarDiseno('${clave}')">✓ Usar este diseño</button></div>`)}
  </div>`;
  if (!soloPintar && window.innerWidth <= 980) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  pedirVista(true);
}
function cerrarEleccion() { E.verDiseno = null; const b = document.getElementById('w3-elegir'); if (b) b.innerHTML = ''; document.querySelectorAll('.w3-dis').forEach(b => b.classList.remove('viendo')); pedirVista(true); }
function usarDiseno(clave) { E.s.plantilla = clave; E.verDiseno = null; marcarCambio(); panel(); showToast('Diseño elegido. Recuerda guardar.'); }
function programarTemporada(clave) {
  const d = document.getElementById('w3-desde').value, h = document.getElementById('w3-hasta').value, m = document.getElementById('w3-fechas-msg');
  const dias = d && h ? (new Date(h) - new Date(d)) / 864e5 : -1;
  if (!d || !h || dias < 0) { m.className = 'w3-ayuda mal'; m.textContent = 'Revisa las fechas: "Hasta" debe ser igual o después de "Desde".'; return; }
  if (dias > 120) { m.className = 'w3-ayuda mal'; m.textContent = 'Una temporada puede durar como máximo 120 días.'; return; }
  if (h < hoyISO()) { m.className = 'w3-ayuda mal'; m.textContent = 'Esas fechas ya pasaron.'; return; }
  Object.assign(E.s, { temporada: clave, temporada_desde: d, temporada_hasta: h }); E.verDiseno = null;
  marcarCambio(); panel(); showToast('Temporada programada. Recuerda guardar.');
}
function quitarTemporada() { Object.assign(E.s, { temporada: '', temporada_desde: '', temporada_hasta: '' }); marcarCambio(); panel(); }

// ---- Textos ----
function panelTextos(el) {
  const c = E.s.contenido, n = E.negocio;
  el.innerHTML = `
    <p class="w3-suave" style="margin-top:0">Lo que dejes vacío se toma de <b>Personalización</b> (nombre, logo, dirección y WhatsApp de tu negocio).</p>
    ${TEXTOS.map(([k, lbl, tipo, max, ph]) => {
      const ph2 = k === 'titulo' && n.nombre ? n.nombre : (k === 'direccion' && n.direccion ? n.direccion : (k === 'whatsapp' && (n.whatsapp || n.telefono) ? (n.whatsapp || n.telefono) : ph));
      return `<label class="w3-campo"><span>${lbl} <small class="w3-cuenta" data-c="${k}">${(c[k] || '').length}/${max}</small></span>
        ${tipo === 'textarea' ? `<textarea data-k="${k}" maxlength="${max}" rows="4" placeholder="${esc(ph2)}">${esc(c[k] || '')}</textarea>` : `<input data-k="${k}" maxlength="${max}" value="${esc(c[k] || '')}" placeholder="${esc(ph2)}" ${k === 'whatsapp' ? 'inputmode="tel"' : ''}>`}</label>`;
    }).join('')}
    <h4 class="w3-sub">Enlaces e imágenes <small class="w3-suave">(deben empezar con https://)</small></h4>
    ${ENLACES.map(([k, lbl]) => `<label class="w3-campo"><span>${lbl}</span><input data-k="${k}" data-url="1" inputmode="url" autocapitalize="none" value="${esc(c[k] || '')}" placeholder="https://…"><small class="w3-ayuda mal" data-e="${k}"></small></label>`).join('')}`;
  el.querySelectorAll('[data-k]').forEach(i => i.oninput = () => {
    const k = i.dataset.k, v = i.value;
    if (v.trim()) c[k] = v; else delete c[k];
    const ct = el.querySelector(`[data-c="${k}"]`); if (ct) ct.textContent = `${v.length}/${i.maxLength}`;
    if (i.dataset.url) { const e = el.querySelector(`[data-e="${k}"]`); e.textContent = urlOk(v.trim()) ? '' : 'Debe empezar con https://'; }
    marcarCambio();
  });
}

// ---- Qué mostrar ----
function panelMostrar(el) {
  const s = E.s, c = s.contenido, cat = E.modos.includes('catalogo'), cita = E.modos.includes('cita'), ped = E.modos.includes('pedido'), est = E.modos.includes('estadia'), con = E.modos.includes('consulta');
  const rubs = E.rubros || [], conAgua = con && (rubs.includes('agua_potable') || rubs.includes('mensajeria')), conFlete = con && rubs.includes('transporte');
  const sw = (k, t, d) => `<label class="w3-switch"><input type="checkbox" data-b="${k}" ${c[k] !== false ? 'checked' : ''}><span></span><div><b>${t}</b>${d ? `<div class="w3-suave">${d}</div>` : ''}</div></label>`;
  const cerrados = (c.dias_cerrados || []).map(Number);
  const swF = (k, t, d) => `<label class="w3-switch"><input type="checkbox" data-b="${k}" ${c[k] === true ? 'checked' : ''}><span></span><div><b>${t}</b>${d ? `<div class="w3-suave">${d}</div>` : ''}</div></label>`;
  const diasHtml = `<div class="w3-campo"><span>Días que NO atiendes</span><div class="w3-dias">${DIAS.map((d, i) => `<button type="button" data-dia="${i}" aria-pressed="${cerrados.includes(i)}">${d}</button>`).join('')}</div></div>`;
  el.innerHTML = `
    ${con ? `<h4 class="w3-sub">🔎 Consultas desde tu página</h4>
      ${conAgua ? sw('mostrar_consulta', rubs.includes('agua_potable') ? 'Consulta de recibo de agua' + (rubs.includes('mensajeria') ? ' y rastreo de envíos' : '') : 'Rastreo de envíos',
          rubs.includes('agua_potable') ? 'El abonado escribe su código y los últimos 4 números de su teléfono, y ve su saldo. Solo se muestra su primer nombre; nadie puede ver datos de otros.'
                                        : 'Con el número de envío y los últimos 4 números del teléfono, abre el rastreo (sin direcciones ni teléfonos).') : ''}
      ${conFlete ? sw('mostrar_flete', 'Formulario para cotizar flete', 'El cliente escribe origen, destino y carga, y te llega por WhatsApp.') : ''}
      <label class="w3-campo"><span>Aviso <small class="w3-cuenta">(opcional)</small></span><input data-t="consulta_aviso" maxlength="160" placeholder="Ej.: Paga en la oficina o por transferencia al BAC 123456" value="${esc(c.consulta_aviso || '')}"></label>
      ${rubs.includes('agua_potable') ? '<p class="w3-suave" style="font-size:13px">Para que un abonado pueda consultar, debe tener su teléfono registrado en <b>Agua potable → Abonados</b>.</p>' : ''}` : ''}
    ${est ? `<h4 class="w3-sub">🛏️ Reservas de habitación</h4>
      ${sw('mostrar_estadias', 'Recibir reservas desde la página', 'Llegan a <b>Hotel → Reservaciones</b> como "Pendiente", marcadas con 🌐. No se cobra nada: el pago lo acuerdas tú.')}
      <label class="w3-switch"><input type="checkbox" id="w3-auto-est" ${s.confirmar_auto ? 'checked' : ''}><span></span><div><b>Confirmar las reservas automáticamente</b><div class="w3-suave">${s.confirmar_auto ? 'Cada reserva queda confirmada al instante.' : 'Tú confirmas cada reserva en Reservaciones (recomendado).'}</div></div></label>
      <div class="w3-dos-campos">
        <label class="w3-campo"><span>Hora de entrada (check-in)</span><input data-t="hora_entrada" maxlength="40" placeholder="Ej.: 2:00 p.m." value="${esc(c.hora_entrada || '')}"></label>
        <label class="w3-campo"><span>Hora de salida (check-out)</span><input data-t="hora_salida" maxlength="40" placeholder="Ej.: 12:00 m." value="${esc(c.hora_salida || '')}"></label>
      </div>
      <div class="w3-dos-campos">
        <label class="w3-campo"><span>Máximo de noches por reserva</span><select data-sel="estadia_noches_max">${[3, 5, 7, 10, 14, 21, 30, 45, 60].map(n => `<option value="${n}" ${Number(c.estadia_noches_max || 30) === n ? 'selected' : ''}>${n} noches</option>`).join('')}</select></label>
        <label class="w3-campo"><span>¿Con cuánta anticipación?</span><select data-sel="estadia_dias_max">${[30, 60, 90, 180, 270, 365].map(n => `<option value="${n}" ${Number(c.estadia_dias_max || 180) === n ? 'selected' : ''}>Hasta ${n < 365 ? n + ' días' : '1 año'} antes</option>`).join('')}</select></label>
      </div>
      <label class="w3-campo"><span>Aviso para el huésped <small class="w3-cuenta">(opcional)</small></span><input data-t="estadia_aviso" maxlength="160" placeholder="Ej.: Desayuno incluido. Se paga al llegar." value="${esc(c.estadia_aviso || '')}"></label>
      <p class="w3-suave" style="font-size:13px">Las habitaciones, sus tarifas y comodidades se toman de <a href="hotel-habitaciones.html" onclick="event.preventDefault();navigate('hotel-habitaciones.html')">Hotel → Habitaciones</a>. Las bloqueadas o en mantenimiento no se ofrecen.</p>` : ''}
    ${ped ? `<h4 class="w3-sub">🛍️ Pedidos desde tu página</h4>
      ${sw('mostrar_pedidos', 'Recibir pedidos desde la página', 'Te llegan a la pestaña <b>📦 Pedidos</b>. No tocan tu caja ni tu inventario hasta que los cobras en Ventas.')}
      ${sw('pedido_llevar', 'Para llevar', 'El cliente lo recoge en tu local.')}
      ${swF('pedido_domicilio', 'A domicilio', 'Tú lo llevas a la dirección del cliente.')}
      <div class="w3-dos-campos">
        <label class="w3-campo"><span>Costo de envío (C$)</span><input data-n="envio_costo" inputmode="decimal" placeholder="0" value="${esc(c.envio_costo ?? '')}"></label>
        <label class="w3-campo"><span>Pedido mínimo (C$)</span><input data-n="pedido_minimo" inputmode="decimal" placeholder="0" value="${esc(c.pedido_minimo ?? '')}"></label>
      </div><small class="w3-ayuda mal" id="w3-num-err"></small>
      <label class="w3-campo"><span>Aviso para el cliente <small class="w3-cuenta">(opcional)</small></span><input data-t="pedido_aviso" maxlength="160" placeholder="Ej.: Pago en efectivo o transferencia al recibir" value="${esc(c.pedido_aviso || '')}"></label>
      ${cita ? '' : diasHtml}` : ''}
    ${cat ? `<h4 class="w3-sub">🛍️ Catálogo</h4>
      ${sw('mostrar_catalogo', 'Mostrar mi catálogo', 'Tus clientes arman una lista y te la mandan por WhatsApp para cotizar.')}
      ${sw('mostrar_precios', 'Mostrar precios', '')}
      ${sw('mostrar_agotados', 'Mostrar productos agotados', 'Aparecen como "Agotado" y no se pueden agregar.')}` : ''}
    ${cita ? `<h4 class="w3-sub">📅 Reservas de citas</h4>
      ${sw('mostrar_reservas', 'Recibir reservas desde la página', 'Las citas caen directo en tu Agenda, marcadas con 🌐.')}
      <label class="w3-switch"><input type="checkbox" id="w3-auto" ${s.confirmar_auto ? 'checked' : ''}><span></span><div><b>Confirmar las reservas automáticamente</b><div class="w3-suave">${s.confirmar_auto ? 'Cada reserva queda confirmada al instante.' : 'Tú confirmas cada reserva desde la Agenda (recomendado al empezar).'}</div></div></label>
      ${diasHtml}
      <label class="w3-campo"><span>¿Con cuánta anticipación pueden reservar?</span>
        <select id="w3-max">${[7, 14, 21, 30, 45, 60].map(n => `<option value="${n}" ${Number(c.dias_max || 30) === n ? 'selected' : ''}>Hasta ${n} días antes</option>`).join('')}</select></label>
      <p class="w3-suave" style="font-size:13px">Las horas de atención y tus ${esc(rubroPrincipal() === 'barberia' ? 'barberos' : 'profesionales')} se toman de la <a href="agenda.html" onclick="event.preventDefault();navigate('agenda.html')">Agenda</a>.</p>` : ''}
    ${(est || con) && !cat && !cita && !ped ? '' : `<h4 class="w3-sub">Qué ${ped ? 'productos aparecen en tu menú' : cita && !cat ? 'servicios aparecen' : 'productos y servicios aparecen'}</h4>
    <p class="w3-suave" style="margin-top:0">Quita la marca a lo que no quieras mostrar.${cita ? ' En los servicios, indica cuánto dura cada uno.' : ''}</p>
    <input class="w3-buscar" id="w3-buscar" placeholder="🔎 Buscar…" value="${esc(E.buscarProd)}">
    <div class="w3-prods" id="w3-prods"></div>`}`;
  el.querySelectorAll('[data-b]').forEach(i => i.onchange = () => {
    c[i.dataset.b] = i.checked;
    if (ped && (i.dataset.b === 'pedido_llevar' || i.dataset.b === 'pedido_domicilio') && c.pedido_llevar === false && c.pedido_domicilio !== true) showToast('Si apagas "Para llevar" y "A domicilio", tu página no recibe pedidos.', 'error');
    marcarCambio();
  });
  el.querySelectorAll('[data-n]').forEach(i => i.oninput = () => {
    const v = i.value.trim().replace(',', '.'), e = el.querySelector('#w3-num-err');
    if (!v) delete c[i.dataset.n]; else c[i.dataset.n] = v;
    e.textContent = el.querySelectorAll('[data-n]').length && [...el.querySelectorAll('[data-n]')].some(x => x.value.trim() && !montoOk(x.value)) ? 'Escribe solo números (hasta 2 decimales).' : '';
    marcarCambio();
  });
  el.querySelectorAll('[data-t]').forEach(i => i.oninput = () => { if (i.value.trim()) c[i.dataset.t] = i.value; else delete c[i.dataset.t]; marcarCambio(); });
  const ae = el.querySelector('#w3-auto-est'); if (ae) ae.onchange = () => { s.confirmar_auto = ae.checked; marcarCambio(); panelMostrar(el); };
  el.querySelectorAll('[data-sel]').forEach(i => i.onchange = () => { c[i.dataset.sel] = Number(i.value); marcarCambio(); });
  const au = el.querySelector('#w3-auto'); if (au) au.onchange = () => { s.confirmar_auto = au.checked; marcarCambio(); panelMostrar(el); };
  el.querySelectorAll('[data-dia]').forEach(b => b.onclick = () => {
    const i = Number(b.dataset.dia), l = new Set((c.dias_cerrados || []).map(Number));
    l.has(i) ? l.delete(i) : l.add(i);
    if (l.size === 7) { showToast('Debes atender al menos un día.', 'error'); return; }
    c.dias_cerrados = [...l].sort(); b.setAttribute('aria-pressed', String(l.has(i))); marcarCambio();
  });
  const mx = el.querySelector('#w3-max'); if (mx) mx.onchange = () => { c.dias_max = Number(mx.value); marcarCambio(); };
  const bs = el.querySelector('#w3-buscar'); if (bs) bs.oninput = () => { E.buscarProd = bs.value; listaProductos(); };
  listaProductos();
}
function listaProductos() {
  const box = document.getElementById('w3-prods'); if (!box) return;
  const c = E.s.contenido, ocultos = new Set(c.ocultos || []), dur = c.duraciones || {}, cita = E.modos.includes('cita'), cat = E.modos.includes('catalogo');
  const q = slugDe(E.buscarProd).replace(/-/g, ' ');
  let lista = E.productos.filter(p => (cat || p.tipo === 'servicio'));
  if (q) lista = lista.filter(p => slugDe(p.nombre).replace(/-/g, ' ').includes(q) || slugDe(p.categoria).replace(/-/g, ' ').includes(q));
  const total = lista.length; lista = lista.slice(0, 200);
  if (!E.productos.length) { box.innerHTML = '<div class="w3-vacio">Todavía no tienes productos ni servicios. Agrégalos en <a href="productos.html">Productos</a> y aparecerán aquí.</div>'; return; }
  box.innerHTML = (lista.map(p => `<div class="w3-prod">
      <label><input type="checkbox" data-v="${p.id}" ${ocultos.has(p.id) ? '' : 'checked'}><span><b>${esc(p.nombre)}</b><small>${p.tipo === 'servicio' ? 'Servicio' : 'Producto'}${p.categoria ? ' · ' + esc(p.categoria) : ''}${p.precio != null ? ' · C$ ' + Number(p.precio).toFixed(2) : ''}</small></span></label>
      ${cita && p.tipo === 'servicio' ? `<select data-dur="${p.id}" aria-label="Duración de ${esc(p.nombre)}">${[10, 15, 20, 30, 40, 45, 60, 75, 90, 120, 150, 180, 240].map(m => `<option value="${m}" ${Number(dur[p.id] || 30) === m ? 'selected' : ''}>${m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '')}</option>`).join('')}</select>` : ''}
    </div>`).join('') || '<div class="w3-vacio">Nada coincide con tu búsqueda.</div>') + (total > 200 ? `<div class="w3-suave" style="padding:8px">Mostrando 200 de ${total}. Usa el buscador.</div>` : '');
  box.querySelectorAll('[data-v]').forEach(i => i.onchange = () => {
    const l = new Set(c.ocultos || []); i.checked ? l.delete(i.dataset.v) : l.add(i.dataset.v);
    c.ocultos = [...l]; marcarCambio();
  });
  box.querySelectorAll('[data-dur]').forEach(sel => sel.onchange = () => { c.duraciones = Object.assign({}, c.duraciones || {}, { [sel.dataset.dur]: Number(sel.value) }); marcarCambio(); });
}

/* ---------- vista previa en vivo ---------- */
let _vistaT = null, _vistaN = 0;
window.addEventListener('message', ev => {
  if (ev.origin !== location.origin || !ev.data || ev.data.tipo !== 'web360-listo') return;
  E.iframeListo = true; if (E.ultimaVista) enviarVista(E.ultimaVista); else pedirVista(true);
});
function pedirVista(rapido) {
  clearTimeout(_vistaT);
  _vistaT = setTimeout(async () => {
    if (!E.s) return;
    const n = ++_vistaN, clave = E.verDiseno || disenoActivo();
    const lbl = document.getElementById('w3-vista-diseno'); if (lbl) lbl.textContent = '· ' + T.obtener(clave).nombre;
    const c = Object.assign({}, E.s.contenido);
    ENLACES.forEach(([k]) => { if (c[k] && !urlOk(String(c[k]).trim())) delete c[k]; });
    ['envio_costo', 'pedido_minimo'].forEach(k => { if (c[k] != null && c[k] !== '') { if (montoOk(c[k])) c[k] = String(c[k]).trim().replace(',', '.'); else delete c[k]; } });
    try {
      const { data, error } = await sb.rpc('web360_vista_previa', { p: { slug: E.s.slug, plantilla: clave, contenido: c } });
      if (n !== _vistaN || error || !data) return;
      E.ultimaVista = data; enviarVista(data);
    } catch (_) {}
  }, rapido ? 60 : 550);
}
function enviarVista(datos) {
  const f = document.getElementById('w3-iframe');
  if (f && f.contentWindow && E.iframeListo) f.contentWindow.postMessage({ tipo: 'web360-preview', datos }, location.origin);
}

/* ---------- bandeja de pedidos ---------- */
const PED = { filtro: 'abiertos', lista: [], timer: null, vistos: null, rechazando: null, avisar: null, cargando: false };
const EST = { por_confirmar: ['🕐', 'Por confirmar', 'nuevo'], aceptado: ['👨‍🍳', 'En preparación', 'prep'], listo: ['✅', 'Listo', 'listo'], en_camino: ['🛵', 'En camino', 'camino'],
  entregado: ['🎉', 'Entregado', 'fin'], rechazado: ['❌', 'Rechazado', 'malo'], cancelado: ['❌', 'Cancelado', 'malo'] };
const ABIERTOS = ['por_confirmar', 'aceptado', 'listo', 'en_camino'];
function pararPedidos() { clearTimeout(PED.timer); PED.timer = null; }
function quienSoy() { try { const p = JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); return (p && p.nombre) || ''; } catch (_) { return ''; } }
function hace(iso) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'ahora'; if (m < 60) return `hace ${m} min`;
  const d = new Date(iso), hoy = new Date();
  const h = d.toLocaleTimeString('es-NI', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === hoy.toDateString() ? `hoy ${h}` : d.toLocaleDateString('es-NI', { day: 'numeric', month: 'short' }) + ' ' + h;
}
const telWa = t => { let d = String(t || '').replace(/\D/g, ''); if (d.length === 8) d = '505' + d; return d; };
function msgCliente(p) {
  const neg = E.negocio.nombre || 'nuestro negocio', n = (p.cliente || '').split(' ')[0];
  return {
    por_confirmar: `Hola ${n} 👋, recibimos tu pedido #${p.numero} en ${neg}. En un momento te lo confirmamos.`,
    aceptado: `Hola ${n} 👋, confirmamos tu pedido #${p.numero} en ${neg}. ¡Ya lo estamos preparando! Total: ${din(p.total)}.`,
    listo: `Hola ${n} 👋, tu pedido #${p.numero} ya está listo para recoger en ${neg}. Total: ${din(p.total)}.`,
    en_camino: `Hola ${n} 👋, tu pedido #${p.numero} de ${neg} ya va en camino 🛵. Total a pagar: ${din(p.total)}.`,
    entregado: `¡Gracias por tu pedido, ${n}! Te esperamos pronto en ${neg}. 🙌`,
    rechazado: `Hola ${n}, lo sentimos: no podemos atender tu pedido #${p.numero}${p.motivo ? ' (' + p.motivo + ')' : ''}. Disculpa las molestias.`,
    cancelado: `Hola ${n}, tu pedido #${p.numero} quedó cancelado${p.motivo ? ' (' + p.motivo + ')' : ''}.`,
  }[p.estado] || `Hola ${n}, te escribimos por tu pedido #${p.numero}.`;
}
function pedidosVista() {
  const box = document.getElementById('w3-ped'); if (!box) return;
  box.innerHTML = `<div class="w3-ped-barra">
      <div class="w3-filtros" role="group" aria-label="Filtrar pedidos">${[['abiertos', 'Por atender'], ['terminados', 'Terminados (3 días)']].map(([k, t]) => `<button data-pf="${k}" aria-pressed="${PED.filtro === k}">${t}</button>`).join('')}</div>
      <button class="w3-btn w3-sec" id="w3-ped-rec">↻ Actualizar</button></div>
    <div id="w3-ped-lista" aria-live="polite"><div class="w3-vacio">Cargando pedidos…</div></div>`;
  box.querySelectorAll('[data-pf]').forEach(b => b.onclick = () => { PED.filtro = b.dataset.pf; box.querySelectorAll('[data-pf]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); cargarPedidos(); });
  box.querySelector('#w3-ped-rec').onclick = () => cargarPedidos();
  cargarPedidos();
}
async function cargarPedidos(silencioso) {
  pararPedidos();
  if (PED.cargando) return; PED.cargando = true;
  try {
    let q = sb.from('web360_pedidos').select('*').eq('auth_user_id', E.uid);
    if (PED.filtro === 'abiertos') q = q.in('estado', ABIERTOS).order('creado_en', { ascending: true });
    else q = q.not('estado', 'in', `(${ABIERTOS.join(',')})`).gte('creado_en', new Date(Date.now() - 3 * 864e5).toISOString()).order('creado_en', { ascending: false });
    const { data, error } = await q.limit(200);
    if (error) throw error;
    PED.lista = data || [];
    // aviso de pedidos nuevos
    const { data: cuenta } = await sb.from('web360_pedidos').select('id, numero').eq('auth_user_id', E.uid).eq('estado', 'por_confirmar');
    const ids = (cuenta || []).map(x => x.id);
    if (PED.vistos) { const nuevos = (cuenta || []).filter(x => !PED.vistos.has(x.id)); if (nuevos.length) { showToast(`🔔 ${nuevos.length === 1 ? 'Nuevo pedido #' + nuevos[0].numero : nuevos.length + ' pedidos nuevos'}`); timbre(); } }
    PED.vistos = new Set(ids);
    E.pedPend = ids.length;
    document.title = (E.pedPend ? `(${E.pedPend}) ` : '') + 'Mi página web — Negocio360';
    const tab = document.querySelector('[data-vista="pedidos"]'); if (tab) tab.innerHTML = `📦 Pedidos${E.pedPend ? ` <span class="w3-burb">${E.pedPend}</span>` : ''}`;
    pintarPedidos();
  } catch (e) {
    if (!silencioso) { const l = document.getElementById('w3-ped-lista'); if (l) l.innerHTML = `<div class="w3-vacio">No se pudieron cargar los pedidos. ${esc(e && e.message || '')}</div>`; }
  } finally {
    PED.cargando = false;
    if (E.vista === 'pedidos' && document.getElementById('w3-ped')) PED.timer = setTimeout(() => cargarPedidos(true), document.hidden ? 60000 : 25000);
  }
}
function timbre() {
  try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.connect(g); g.connect(a.destination);
    o.frequency.value = 880; g.gain.setValueAtTime(.12, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + .6); o.start(); o.stop(a.currentTime + .6); } catch (_) {}
}
function pintarPedidos() {
  const l = document.getElementById('w3-ped-lista'); if (!l) return;
  if (!PED.lista.length) {
    l.innerHTML = PED.filtro === 'abiertos'
      ? `<div class="w3-tarjeta w3-centro"><div style="font-size:40px">📭</div><h3>No hay pedidos por atender</h3><p class="w3-suave">Cuando un cliente haga un pedido desde tu página, aparece aquí y suena un aviso.${E.s && E.s.publicado ? '' : ' <b>Recuerda publicar tu página</b> en la pestaña 🎨 Mi página.'}</p></div>`
      : '<div class="w3-tarjeta w3-centro"><p class="w3-suave">No hay pedidos terminados en los últimos 3 días.</p></div>';
    return;
  }
  l.innerHTML = `<div class="w3-peds">${PED.lista.map(tarjetaPedido).join('')}</div>`;
  l.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => accionPedido(b.dataset.id, b.dataset.acc));
}
function tarjetaPedido(p) {
  const e = EST[p.estado] || ['•', p.estado, ''], dom = p.tipo === 'domicilio', wa = telWa(p.telefono);
  const tel = String(p.telefono || '').replace(/^505(\d{8})$/, '$1').replace(/^(\d{4})(\d{4})$/, '$1 $2');
  const B = (acc, t, cls) => `<button class="w3-btn ${cls || 'w3-sec'}" data-id="${p.id}" data-acc="${acc}">${t}</button>`;
  let acciones = '';
  if (p.estado === 'por_confirmar') acciones = B('aceptado', '✓ Aceptar', 'w3-pri') + B('rechazar', 'Rechazar');
  else if (p.estado === 'aceptado') acciones = (dom ? B('en_camino', '🛵 Va en camino', 'w3-pri') : B('listo', '✅ Está listo', 'w3-pri')) + B('entregado', '🎉 Entregado');
  else if (p.estado === 'listo') acciones = B('entregado', '🎉 Entregado', 'w3-pri') + (dom ? B('en_camino', '🛵 Va en camino') : '');
  else if (p.estado === 'en_camino') acciones = B('entregado', '🎉 Entregado', 'w3-pri');
  if (['aceptado', 'listo', 'en_camino', 'entregado'].includes(p.estado)) acciones += B('cobrar', '💵 Cobrar en Ventas');
  if (['aceptado', 'listo', 'en_camino'].includes(p.estado)) acciones += B('rechazar', 'Cancelar', 'w3-link w3-rojo');
  const rech = PED.rechazando === p.id ? `<div class="w3-rech">
      <label class="w3-campo"><span>${p.estado === 'por_confirmar' ? '¿Por qué lo rechazas?' : '¿Por qué lo cancelas?'} <small class="w3-cuenta">(el cliente lo verá)</small></span>
        <select id="w3-mot-${p.id}">${['Se nos acabó un producto', 'No llegamos a esa zona', 'Ya vamos a cerrar', 'No pudimos contactarte', 'Otro motivo'].map(m => `<option>${m}</option>`).join('')}</select></label>
      <div class="w3-acciones">${B('rechazar_ok', p.estado === 'por_confirmar' ? 'Rechazar pedido' : 'Cancelar pedido', 'w3-pri w3-fondo-rojo')}${B('rechazar_no', 'Volver')}</div></div>` : '';
  return `<article class="w3-ped e-${e[2]} ${PED.avisar === p.id ? 'avisar' : ''}">
    <header><b class="w3-ped-num">#${p.numero}</b><span class="w3-chip">${dom ? '🛵 A domicilio' : '🥡 Para llevar'}</span><span class="w3-est">${e[0]} ${e[1]}</span><small class="w3-suave">${hace(p.creado_en)}</small></header>
    <div class="w3-ped-cli"><b>${esc(p.cliente)}</b> · <a href="https://wa.me/${wa}" target="_blank" rel="noopener">📱 ${esc(tel)}</a></div>
    ${dom ? `<div class="w3-ped-lin">📍 ${esc(p.direccion || '')}${p.referencia ? ` <span class="w3-suave">(${esc(p.referencia)})</span>` : ''}</div>` : ''}
    <div class="w3-ped-lin">🕐 ${esc(p.hora || 'Lo antes posible')}</div>
    <ul class="w3-ped-items">${(p.items || []).map(i => `<li><span><b>${Number(i.cantidad)}</b> × ${esc(i.nombre)}</span><span>${din(i.total)}</span></li>`).join('')}</ul>
    ${p.nota ? `<div class="w3-ped-nota">📝 ${esc(p.nota)}</div>` : ''}
    <div class="w3-ped-tot">${Number(p.envio) > 0 ? `<span>Envío ${din(p.envio)}</span>` : ''}<b>Total ${din(p.total)}</b></div>
    ${p.motivo && ['rechazado', 'cancelado'].includes(p.estado) ? `<div class="w3-ped-lin w3-suave">Motivo: ${esc(p.motivo)}</div>` : ''}
    ${p.atendido_por ? `<div class="w3-ped-lin w3-suave" style="font-size:12px">Atendió: ${esc(p.atendido_por)}</div>` : ''}
    <div class="w3-acciones">${acciones}<a class="w3-btn ${PED.avisar === p.id ? 'w3-wa' : 'w3-sec'}" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent(msgCliente(p))}">💬 ${PED.avisar === p.id ? 'Avisar al cliente' : 'WhatsApp'}</a></div>
    ${rech}</article>`;
}
async function accionPedido(id, acc) {
  const p = PED.lista.find(x => x.id === id); if (!p) return;
  if (acc === 'rechazar') { PED.rechazando = id; pintarPedidos(); return; }
  if (acc === 'rechazar_no') { PED.rechazando = null; pintarPedidos(); return; }
  if (acc === 'cobrar') {
    try {
      sessionStorage.setItem('n360_agenda_cobro', JSON.stringify({ origen: 'web360', numero: p.numero, citaId: null, clienteId: null, cliente: p.cliente,
        items: (p.items || []).map(i => ({ producto_id: i.producto_id, cantidad: Number(i.cantidad), total: Number(i.total) })),
        sinCatalogo: Number(p.envio) > 0 ? [`Envío a domicilio (${din(p.envio)})`] : [] }));
    } catch (_) { showToast('No se pudo preparar el cobro.', 'error'); return; }
    navigate('ventas.html'); return;
  }
  let estado = acc, motivo = null;
  if (acc === 'rechazar_ok') { estado = p.estado === 'por_confirmar' ? 'rechazado' : 'cancelado'; const sel = document.getElementById('w3-mot-' + id); motivo = sel ? sel.value : null; }
  document.querySelectorAll(`[data-id="${id}"]`).forEach(b => b.disabled = true);
  try {
    const { error } = await sb.rpc('web360_pedido_estado', { p_id: id, p_estado: estado, p_motivo: motivo, p_quien: quienSoy() || null });
    if (error) throw error;
    PED.rechazando = null; PED.avisar = ['aceptado', 'listo', 'en_camino', 'rechazado', 'cancelado'].includes(estado) ? id : null;
    showToast({ aceptado: 'Pedido aceptado. Avísale al cliente por WhatsApp.', listo: 'Marcado como listo. Avísale al cliente.', en_camino: 'Marcado en camino. Avísale al cliente.',
      entregado: 'Pedido entregado. Si aún no lo cobraste, usa "Cobrar en Ventas".', rechazado: 'Pedido rechazado. Avísale al cliente.', cancelado: 'Pedido cancelado. Avísale al cliente.' }[estado] || 'Listo');
    await cargarPedidos();
  } catch (e) {
    showToast((e && e.message) || 'No se pudo cambiar el pedido.', 'error');
    await cargarPedidos();
  }
}

/* ---------- guardar ---------- */
async function guardar() {
  const b = document.getElementById('w3-guardar'); if (b.disabled) return;
  const s = E.s, c = s.contenido;
  if (s.slug.length < 3 || !E.slugOk) { showToast('Revisa la dirección de tu página.', 'error'); document.getElementById('w3-slug').focus(); return; }
  if (['envio_costo', 'pedido_minimo'].some(k => c[k] != null && c[k] !== '' && !montoOk(c[k]))) { E.tab = 'mostrar'; pintar(); showToast('Revisa el costo de envío o el pedido mínimo: solo números.', 'error'); return; }
  const malo = ENLACES.find(([k]) => c[k] && !urlOk(String(c[k]).trim()));
  if (malo) { E.tab = 'textos'; pintar(); showToast(`El enlace "${malo[1]}" debe empezar con https://`, 'error'); return; }
  b.disabled = true; b.textContent = 'Guardando…';
  try {
    const p = copiaParaGuardar();
    ENLACES.forEach(([k]) => { if (p.contenido[k]) p.contenido[k] = String(p.contenido[k]).trim(); });
    ['envio_costo', 'pedido_minimo'].forEach(k => { if (p.contenido[k] != null && p.contenido[k] !== '') p.contenido[k] = String(p.contenido[k]).trim().replace(',', '.'); });
    const { error } = await sb.rpc('web360_guardar', { p });
    if (error) throw error;
    const era = E.guardado ? JSON.parse(E.guardado).publicado : false;
    E.guardado = JSON.stringify(copiaParaGuardar()); E.nuevo = false;
    marcarCambio(); direccion();
    showToast(s.publicado && !era ? '🎉 ¡Tu página ya está publicada!' : 'Cambios guardados');
  } catch (e) {
    showToast((e && e.message) || 'No se pudo guardar. Intenta de nuevo.', 'error');
  } finally { b.disabled = false; b.textContent = 'Guardar'; }
}

sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') window.location.href = 'login.html'; });
document.addEventListener('DOMContentLoaded', () => { iniciar(); if (window.lucide) lucide.createIcons(); });
