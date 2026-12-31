/* ============================================================
   WEB360-PUBLICO.JS — la página web de cada negocio (Negocio360)
   Dirección: negocio360oficial.com/web/<negocio>   (o /web/?n=<negocio>)
   Ver/cancelar una cita: .../web/<negocio>?cita=<token>
   Ver un pedido:          .../web/<negocio>?pedido=<token>
   Ver una reserva de hotel: .../web/<negocio>?estadia=<token>
   Vista previa del editor: /web/?preview=1 (recibe los datos por postMessage)
   Solo usa funciones públicas del servidor (web360_publico, web360_disponibilidad,
   web360_reservar, web360_mi_cita, web360_cancelar, web360_pedir, web360_mi_pedido,
   web360_cancelar_pedido, web360_estadia_disponible, web360_reservar_estadia,
   web360_mi_estadia, web360_cancelar_estadia, web360_consultar_agua,
   web360_rastrear_envio). Nada de datos internos.
   ============================================================ */
(function () {
  'use strict';
  const URL_SB = 'https://zvlincmqmmoclqhykejv.supabase.co';
  const KEY_SB = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
  const T = window.Web360Plantillas;
  const app = document.getElementById('w-app');
  const qs = new URLSearchParams(location.search);
  const PREVIEW = qs.get('preview') === '1';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const urlOk = u => /^https:\/\/[^\s"<>]{3,400}$/.test(String(u || ''));
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const din = n => 'C$ ' + (Number(n) || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const telWa = t => { let d = String(t || '').replace(/\D/g, ''); if (d.length === 8) d = '505' + d; return d.length >= 8 ? d : ''; };
  const fechaLarga = f => new Date(f + 'T12:00:00').toLocaleDateString('es-NI', { weekday: 'long', day: 'numeric', month: 'long' });
  const isoDe = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const msgErr = e => { const m = (e && (e.message || e.details)) || ''; return /fetch|network/i.test(m) ? 'Sin conexión. Revisa tu internet e intenta de nuevo.' : (m || 'Algo salió mal. Intenta de nuevo.'); };
  let sb = null, D = null, toastT = null;

  function slugActual() {
    const m = location.pathname.match(/\/web\/([a-z0-9-]{3,50})\/?$/i);
    return (m ? m[1] : (qs.get('n') || '')).toLowerCase();
  }
  function cliente() { if (!sb) sb = window.supabase.createClient(URL_SB, KEY_SB, { auth: { persistSession: false, autoRefreshToken: false } }); return sb; }
  function toast(t) {
    let el = document.querySelector('.w-toast'); if (!el) { el = document.createElement('div'); el.className = 'w-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3200);
  }

  // ---------- diseño ----------
  function contraste(hex) {
    const h = String(hex || '#000').replace('#', ''); if (h.length < 6) return '#fff';
    const [r, g, b] = [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.45 ? '#111111' : '#ffffff';
  }
  function aplicarDiseno(clave) {
    const t = T.obtener(clave), c = t.c, r = document.documentElement.style;
    const v = { '--fondo': c.fondo, '--sup': c.sup, '--texto': c.texto, '--suave': c.suave, '--acento': c.acento, '--acento2': c.acento2, '--borde': c.borde,
      '--hero-a': c.heroA, '--hero-b': c.heroB, '--hero-texto': c.heroTexto, '--sobre-acento': contraste(c.acento), '--radio': t.radio + 'px',
      '--f-titulo': `'${t.titulo}'`, '--f-cuerpo': `'${t.cuerpo}'` };
    Object.keys(v).forEach(k => r.setProperty(k, v[k]));
    document.body.classList.toggle('w-may', !!t.tituloMayus);
    let lk = document.getElementById('w-fuentes');
    if (!lk) { lk = document.createElement('link'); lk.id = 'w-fuentes'; lk.rel = 'stylesheet'; document.head.appendChild(lk); }
    lk.href = 'https://fonts.googleapis.com/css2?' + t.fuentes.map(f => 'family=' + f).join('&') + '&display=swap';
    let mt = document.querySelector('meta[name=theme-color]'); if (!mt) { mt = document.createElement('meta'); mt.name = 'theme-color'; document.head.appendChild(mt); }
    mt.content = c.fondo;
    adornos(t.deco);
    return t;
  }
  const DECO = { nieve: ['❄', '❅', '•'], corazones: ['💗', '💕', '❤'], confeti: ['✦', '▪', '●', '✧'], estrellas: ['✦', '✧', '⭐'], flores: ['🌸', '🌷', '🌺'],
    lapices: ['✏️', '📚', '⭐'], burbujas: ['○', '◯', '°'], murcielagos: ['🦇', '🎃', '✦'], banderas: ['🇳🇮', '✦', '★'] };
  function adornos(tipo) {
    document.querySelectorAll('.w-deco').forEach(x => x.remove());
    if (!tipo || !DECO[tipo]) return;
    const d = document.createElement('div'); d.className = 'w-deco d-' + tipo; d.setAttribute('aria-hidden', 'true');
    const n = window.innerWidth < 600 ? 12 : 20, colores = ['var(--acento)', 'var(--acento2)', '#facc15', '#ffffff'];
    for (let i = 0; i < n; i++) {
      const e = document.createElement('i');
      e.textContent = DECO[tipo][i % DECO[tipo].length];
      e.style.cssText = `left:${Math.random() * 100}%;font-size:${10 + Math.random() * 16}px;animation-duration:${9 + Math.random() * 12}s;animation-delay:${-Math.random() * 18}s;color:${colores[i % colores.length]}`;
      d.appendChild(e);
    }
    document.body.appendChild(d);
  }

  // ---------- página ----------
  function pintar(datos) {
    D = datos;
    const t = aplicarDiseno(datos.plantilla), c = datos.contenido || {}, n = datos.negocio || {};
    const titulo = c.titulo || n.nombre || 'Mi negocio', wa = telWa(n.whatsapp);
    document.title = titulo + (c.eslogan ? ' · ' + c.eslogan : '');
    let md = document.querySelector('meta[name=description]'); if (!md) { md = document.createElement('meta'); md.name = 'description'; document.head.appendChild(md); }
    md.content = (c.eslogan || c.sobre || titulo).slice(0, 160);
    // si la página también reserva citas y no hay productos visibles, no se muestra la sección de catálogo vacía
    const est = datos.estadia && (datos.estadia.opciones || []).length ? datos.estadia : null;
    const con = datos.consulta || null;
    const cita = datos.cita, ped = datos.pedido, cat = datos.catalogo && (datos.catalogo.length || !cita || ped) ? datos.catalogo : null;
    const cerradoHoy = ped && (ped.dias_cerrados || []).map(Number).includes(new Date((ped.hoy || isoDe(new Date())) + 'T12:00:00').getDay());
    const logo = urlOk(n.logo) ? n.logo : '';
    const portada = urlOk(c.portada) ? c.portada : '';
    const heroClase = portada ? 'h-foto' : 'h-' + (t.hero || 'degradado');
    const links = [con && ['#consulta', con.agua ? 'Mi recibo' : con.envios ? 'Rastrear' : 'Cotizar'], est && ['#hospedaje', 'Reservar'], cita && ['#reservar', 'Reservar'], cat && ['#catalogo', ped ? 'Menú' : cita ? 'Productos' : 'Catálogo'], (c.sobre || c.horario) && ['#nosotros', 'Nosotros'], (n.direccion || c.mapa) && ['#ubicacion', 'Ubicación']].filter(Boolean);
    app.innerHTML = `
      ${t.cinta ? `<div class="w-cinta">${esc(t.cinta)}</div>` : ''}
      <header class="w-top"><div class="w-cont">
        <a class="w-marca" href="#inicio">${logo ? `<img src="${esc(logo)}" alt="" referrerpolicy="no-referrer">` : ''}<b>${esc(n.nombre || titulo)}</b></a>
        <nav class="w-nav" aria-label="Secciones">${links.map(([h, x]) => `<a href="${h}">${x}</a>`).join('')}</nav>
        ${wa ? `<a class="w-btn w-btn-wa" href="https://wa.me/${wa}" target="_blank" rel="noopener" aria-label="Escríbenos por WhatsApp">WhatsApp</a>` : ''}
      </div></header>
      <main id="inicio">
        <section class="w-hero ${heroClase}" ${portada ? `style="--portada:url('${esc(portada)}')"` : ''}><div class="w-cont">
          ${logo ? `<img class="w-hero-logo" src="${esc(logo)}" alt="Logo de ${esc(n.nombre)}" referrerpolicy="no-referrer">` : ''}
          <h1 class="w-tit">${esc(titulo)}</h1>
          ${c.eslogan ? `<p class="w-eslogan">${esc(c.eslogan)}</p>` : ''}
          <div class="w-hero-ctas">
            ${con && con.agua ? `<a class="w-btn w-btn-pri" href="#consulta">💧 Consultar mi recibo</a>` : ''}
            ${con && con.envios ? `<a class="w-btn ${con.agua ? 'w-btn-sec' : 'w-btn-pri'}" href="#consulta">📦 Rastrear mi envío</a>` : ''}
            ${con && con.flete ? `<a class="w-btn ${con.agua || con.envios ? 'w-btn-sec' : 'w-btn-pri'}" href="#consulta">🚚 Cotizar flete</a>` : ''}
            ${est ? `<a class="w-btn w-btn-pri" href="#hospedaje">🛏️ Reservar habitación</a>` : ''}
            ${ped ? `<a class="w-btn w-btn-pri" href="#catalogo">🛍️ Hacer mi pedido</a>` : ''}
            ${cita ? `<a class="w-btn ${ped ? 'w-btn-sec' : 'w-btn-pri'}" href="#reservar">📅 Reservar mi cita</a>` : ''}
            ${cat && !ped ? `<a class="w-btn ${cita ? 'w-btn-sec' : 'w-btn-pri'}" href="#catalogo">🛍️ Ver ${cita ? 'productos' : 'catálogo'}</a>` : ''}
            ${wa && !(cita && cat) && !(est && (cita || cat)) && !(con && [con.agua, con.envios, con.flete].filter(Boolean).length > 1) ? `<a class="w-btn w-btn-sec" href="https://wa.me/${wa}" target="_blank" rel="noopener">💬 Escríbenos</a>` : ''}
          </div>
          ${(c.horario || n.direccion) ? `<div class="w-chips-info">${c.horario ? `<span>🕐 ${esc(c.horario.split('\n')[0])}</span>` : ''}${n.direccion ? `<span>📍 ${esc(n.direccion.split('\n')[0])}</span>` : ''}</div>` : ''}
        </div></section>
        ${c.aviso ? `<div class="w-cont"><div class="w-aviso">📣 ${esc(c.aviso)}</div></div>` : ''}
        ${con ? `<section class="w-sec" id="consulta"><div class="w-cont">
            <div class="w-sec-cab"><div><h2 class="w-tit">${con.agua ? 'Consulta tu recibo' : con.envios ? 'Rastrea tu envío' : 'Cotiza tu flete'}</h2><p class="w-suave">${con.agua || con.envios ? 'Tus datos están protegidos: solo tú puedes verlos con tus números.' : 'Cuéntanos qué necesitas mover y te respondemos por WhatsApp.'}</p></div></div>
            ${con.aviso ? `<div class="w-aviso" style="margin:0 0 16px">💬 ${esc(con.aviso)}</div>` : ''}
            <div class="w-consultas">${con.agua ? '<div class="w-card w-res" id="wc-agua"></div>' : ''}${con.envios ? '<div class="w-card w-res" id="wc-envio"></div>' : ''}${con.flete ? '<div class="w-card w-res" id="wc-flete"></div>' : ''}</div></div></section>` : ''}
        ${est ? `<section class="w-sec" id="hospedaje"><div class="w-cont">
            <div class="w-sec-cab"><div><h2 class="w-tit">Reserva tu habitación</h2><p class="w-suave">Elige tus fechas y te mostramos lo disponible.${est.hora_entrada || est.hora_salida
              ? ' ' + esc([est.hora_entrada && 'Entrada: ' + est.hora_entrada, est.hora_salida && 'salida: ' + est.hora_salida].filter(Boolean).join(' · ')).replace(/\.?$/, '.') : ''}</p></div></div>
            ${est.aviso ? `<div class="w-aviso" style="margin:0 0 16px">💬 ${esc(est.aviso)}</div>` : ''}
            <div class="w-card w-res" id="w-est"></div></div></section>` : ''}
        ${cita ? `<section class="w-sec" id="reservar"><div class="w-cont">
            <div class="w-sec-cab"><div><h2 class="w-tit">Reserva tu cita</h2><p class="w-suave">Elige tu servicio, quién te atiende y la hora que te queda mejor.</p></div></div>
            <div class="w-card w-res" id="w-res"></div></div></section>` : ''}
        ${cat ? `<section class="w-sec" id="catalogo"><div class="w-cont">
            <div class="w-sec-cab"><div><h2 class="w-tit">${ped ? 'Haz tu pedido' : cita ? 'Nuestros productos' : 'Catálogo'}</h2><p class="w-suave">${ped
              ? esc([ped.llevar && 'Para llevar', ped.domicilio && 'a domicilio' + (Number(ped.envio) > 0 ? ' (envío ' + din(ped.envio) + ')' : '')].filter(Boolean).join(' o ').replace(/^a d/, 'A d') + '.' + (Number(ped.minimo) > 0 ? ' Pedido mínimo ' + din(ped.minimo) + '.' : ''))
              : 'Arma tu lista y cotiza por WhatsApp.'}</p></div></div>
            ${ped && cerradoHoy ? '<div class="w-aviso" style="margin:0 0 16px">🕐 Hoy no estamos recibiendo pedidos en línea. Puedes ver el menú.</div>' : ''}
            ${ped && ped.aviso ? `<div class="w-aviso" style="margin:0 0 16px">💬 ${esc(ped.aviso)}</div>` : ''}
            <div id="w-cat"></div></div></section>` : ''}
        ${(c.sobre || c.horario || n.direccion || c.mapa) ? `<section class="w-sec" id="nosotros"><div class="w-cont w-dos">
            ${c.sobre ? `<div class="w-card w-bloque"><h3>Sobre nosotros</h3><p>${esc(c.sobre)}</p></div>` : ''}
            <div class="w-card w-bloque" id="ubicacion"><h3>Visítanos</h3>
              ${c.horario ? `<p><b>Horario</b><br>${esc(c.horario)}</p>` : ''}
              ${n.direccion ? `<p style="margin-top:12px"><b>Dirección</b><br>${esc(n.direccion)}</p>` : ''}
              <div class="w-redes">
                ${urlOk(c.mapa) ? `<a class="w-btn w-btn-sec" href="${esc(c.mapa)}" target="_blank" rel="noopener">🗺️ Cómo llegar</a>` : ''}
                ${wa ? `<a class="w-btn w-btn-wa" href="https://wa.me/${wa}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ''}
                ${urlOk(c.facebook) ? `<a class="w-btn w-btn-sec" href="${esc(c.facebook)}" target="_blank" rel="noopener">Facebook</a>` : ''}
                ${urlOk(c.instagram) ? `<a class="w-btn w-btn-sec" href="${esc(c.instagram)}" target="_blank" rel="noopener">Instagram</a>` : ''}
                ${urlOk(c.tiktok) ? `<a class="w-btn w-btn-sec" href="${esc(c.tiktok)}" target="_blank" rel="noopener">TikTok</a>` : ''}
              </div></div></div></section>` : ''}
      </main>
      <footer class="w-pie"><div class="w-cont"><span>© ${new Date().getFullYear()} ${esc(n.nombre || titulo)}</span><span>Página hecha con <a href="https://negocio360oficial.com" target="_blank" rel="noopener">Negocio360</a></span></div></footer>
      <div class="w-flot" id="w-flot"></div>
      ${PREVIEW ? '<div class="w-preview-aviso">Vista previa · así verán tu página</div>' : ''}`;
    if (cita) reservar();
    if (est) estadia();
    if (con) { if (con.agua) consultaAgua(); if (con.envios) consultaEnvio(); if (con.flete) cotizarFlete(); }
    if (cat) catalogo();
  }

  // ---------- reservar ----------
  const R = { paso: 1, servicios: [], prof: null, fecha: null, hora: null, clave: null, cargando: false };
  function serviciosElegidos() { return D.cita.servicios.filter(s => R.servicios.includes(s.id)); }
  function profsQueHacen() {
    const ids = R.servicios;
    return D.cita.profesionales.filter(p => !(p.servicios || []).length || ids.every(i => (p.servicios || []).includes(i)));
  }
  function iniciales(n) { return String(n || '?').trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase(); }
  function avatar(p) {
    return urlOk(p.foto) ? `<img class="w-avatar" src="${esc(p.foto)}" alt="" referrerpolicy="no-referrer">` : `<span class="w-avatar" style="background:${esc(p.color || 'var(--acento)')}">${esc(iniciales(p.nombre))}</span>`;
  }
  function reservar() {
    const el = document.getElementById('w-res'); if (!el) return;
    const C = D.cita, pasos = ['Servicio', 'Quién te atiende', 'Día y hora', 'Tus datos'];
    // al cambiar de paso, que el inicio de la tarjeta quede a la vista (en teléfono sobre todo)
    if (reservar._paso !== undefined && reservar._paso !== R.paso) { const top = el.getBoundingClientRect().top; if (top < 60 || top > window.innerHeight * .5) setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 10); }
    reservar._paso = R.paso;
    const cab = `<div class="w-pasos" aria-label="Paso ${R.paso} de 4">${pasos.map((p, i) => `<span class="${i + 1 < R.paso ? 'hecho' : i + 1 === R.paso ? 'act' : ''}">${i + 1}. ${p}</span>`).join('')}</div>`;
    const S = serviciosElegidos(), dur = S.reduce((a, s) => a + (Number(s.duracion) || 30), 0), tot = S.reduce((a, s) => a + (Number(s.precio) || 0), 0);
    if (!C.servicios.length) { el.innerHTML = '<div class="w-vacio">Muy pronto podrás reservar en línea. Mientras tanto, escríbenos por WhatsApp.</div>'; return; }
    if (R.paso === 1) {
      el.innerHTML = cab + `<h3>¿Qué te vas a hacer?</h3><div class="w-lista">${C.servicios.map(s => `
          <button type="button" class="w-op" data-s="${esc(s.id)}" aria-pressed="${R.servicios.includes(s.id)}"><span class="w-check">✓</span>
            <span class="w-op-txt"><b>${esc(s.nombre)}</b><small>${Number(s.duracion) || 30} min</small></span><span class="w-precio">${din(s.precio)}</span></button>`).join('')}</div>
        <div class="w-pie-paso"><span class="w-total">${S.length ? `${din(tot)} · ${dur} min` : 'Elige al menos un servicio'}</span>
          <button type="button" class="w-btn w-btn-pri" id="w-sig" ${S.length ? '' : 'disabled'}>Continuar →</button></div>`;
      el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
        const id = b.dataset.s, i = R.servicios.indexOf(id);
        if (i >= 0) R.servicios.splice(i, 1); else if (R.servicios.length < 5) R.servicios.push(id); else return toast('Puedes elegir hasta 5 servicios.');
        R.hora = null; reservar();
      });
      el.querySelector('#w-sig').onclick = () => { R.paso = 2; if (R.prof && !profsQueHacen().some(p => p.id === R.prof)) R.prof = null; reservar(); };
    } else if (R.paso === 2) {
      const P = profsQueHacen();
      el.innerHTML = cab + `<h3>¿Quién te atiende?</h3>${P.length ? `<div class="w-profs">
          <button type="button" class="w-op" data-p="" aria-pressed="${!R.prof}"><span class="w-avatar" style="background:var(--acento2)">★</span><span class="w-op-txt"><b>El que esté libre</b><small>Más horas disponibles</small></span></button>
          ${P.map(p => `<button type="button" class="w-op" data-p="${esc(p.id)}" aria-pressed="${R.prof === p.id}">${avatar(p)}<span class="w-op-txt"><b>${esc(p.nombre)}</b></span></button>`).join('')}</div>`
        : '<div class="w-vacio">Nadie hace todos esos servicios juntos. Vuelve y elige menos servicios.</div>'}
        <div class="w-pie-paso"><button type="button" class="w-btn w-btn-sec" id="w-ant">← Atrás</button><button type="button" class="w-btn w-btn-pri" id="w-sig" ${P.length ? '' : 'disabled'}>Continuar →</button></div>`;
      el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { R.prof = b.dataset.p || null; R.hora = null; R.paso = 3; reservar(); });
      el.querySelector('#w-ant').onclick = () => { R.paso = 1; reservar(); };
      el.querySelector('#w-sig').onclick = () => { R.paso = 3; reservar(); };
    } else if (R.paso === 3) {
      const hoy = new Date((C.hoy || isoDe(new Date())) + 'T12:00:00'), dias = [], cerr = (C.dias_cerrados || []).map(Number);
      for (let i = 0; i <= Math.min(Number(C.dias_max) || 30, 60); i++) { const d = new Date(hoy); d.setDate(hoy.getDate() + i); if (!cerr.includes(d.getDay())) dias.push(d); }
      if (!R.fecha || !dias.some(d => isoDe(d) === R.fecha)) R.fecha = dias.length ? isoDe(dias[0]) : null;
      el.innerHTML = cab + `<h3>¿Qué día y a qué hora?</h3>
        <div class="w-dias" role="listbox" aria-label="Días">${dias.map((d, i) => `<button type="button" class="w-dia" data-f="${isoDe(d)}" aria-pressed="${R.fecha === isoDe(d)}">
          <small>${i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : d.toLocaleDateString('es-NI', { weekday: 'short' })}</small><b>${d.getDate()}</b><small>${d.toLocaleDateString('es-NI', { month: 'short' })}</small></button>`).join('')}</div>
        <div id="w-horas"><div class="w-cargando">Buscando horas libres…</div></div>
        <div class="w-pie-paso"><button type="button" class="w-btn w-btn-sec" id="w-ant">← Atrás</button><button type="button" class="w-btn w-btn-pri" id="w-sig" ${R.hora ? '' : 'disabled'}>Continuar →</button></div>`;
      el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { R.fecha = b.dataset.f; R.hora = null; reservar(); });
      el.querySelector('#w-ant').onclick = () => { R.paso = 2; reservar(); };
      el.querySelector('#w-sig').onclick = () => { R.paso = 4; reservar(); };
      const sel = el.querySelector('.w-dia[aria-pressed="true"]'); if (sel) sel.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      horas(dur);
    } else if (R.paso === 4) {
      if (!R.clave) R.clave = uuid();
      const pr = D.cita.profesionales.find(p => p.id === (R.profAsignado || R.prof));
      el.innerHTML = cab + `<h3>Tus datos</h3>
        <div class="w-resumen"><b>${esc(S.map(s => s.nombre).join(' + '))}</b><span>📅 ${esc(fechaLarga(R.fecha))} · ${esc(R.hora)}</span>
          <span>👤 ${pr ? esc(pr.nombre) : 'El que esté libre'}</span><span>💵 ${din(tot)} · ${dur} min</span></div>
        <form id="w-form" novalidate>
          <div class="w-campo"><label for="w-nom">Tu nombre</label><input id="w-nom" autocomplete="name" maxlength="80" required></div>
          <div class="w-campo"><label for="w-tel">Tu WhatsApp</label><input id="w-tel" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="8888 8888" required></div>
          <div class="w-campo"><label for="w-nota">¿Algo que debamos saber? <span class="w-suave">(opcional)</span></label><textarea id="w-nota" rows="2" maxlength="300"></textarea></div>
          <div class="w-oculto" aria-hidden="true"><label>No llenar<input id="w-trampa" tabindex="-1" autocomplete="off"></label></div>
          <div class="w-error" id="w-err" role="alert"></div>
          <div class="w-pie-paso"><button type="button" class="w-btn w-btn-sec" id="w-ant">← Atrás</button><button type="submit" class="w-btn w-btn-pri" id="w-conf">Confirmar reserva</button></div>
        </form>`;
      try { const g = JSON.parse(localStorage.getItem('w360_datos') || '{}'); if (g.n) el.querySelector('#w-nom').value = g.n; if (g.t) el.querySelector('#w-tel').value = g.t; } catch (_) {}
      el.querySelector('#w-ant').onclick = () => { R.paso = 3; reservar(); };
      el.querySelector('#w-form').onsubmit = ev => { ev.preventDefault(); confirmar(); };
    }
  }
  async function horas(dur) {
    const box = document.getElementById('w-horas'); if (!box || !R.fecha) { if (box) box.innerHTML = '<div class="w-vacio">No hay días disponibles por ahora.</div>'; return; }
    const pedido = R.fecha + '|' + dur + '|' + R.prof; horas._ult = pedido;
    let lista = [];
    if (PREVIEW) {
      for (let h = 8; h < 18; h++) ['00', '30'].forEach(m => { if (Math.random() > .3) lista.push({ hora: String(h).padStart(2, '0') + ':' + m, profesionales: D.cita.profesionales.map(p => p.id) }); });
    } else {
      try {
        const { data, error } = await cliente().rpc('web360_disponibilidad', { p_slug: D.slug, p_fecha: R.fecha, p_duracion: dur, p_profesional: R.prof || null });
        if (error) throw error; lista = data || [];
      } catch (e) { if (horas._ult === pedido) box.innerHTML = `<div class="w-vacio">${esc(msgErr(e))}</div>`; return; }
    }
    if (horas._ult !== pedido) return;
    if (!lista.length) { box.innerHTML = '<div class="w-vacio">No quedan horas libres este día. Prueba con otro día 👆</div>'; return; }
    const grupos = [['Mañana', x => x.hora < '12:00'], ['Tarde', x => x.hora >= '12:00' && x.hora < '18:00'], ['Noche', x => x.hora >= '18:00']];
    box.innerHTML = grupos.map(([n, f]) => { const g = lista.filter(f); return g.length ? `<div class="w-horas-grupo"><h4>${n}</h4><div class="w-horas">${g.map(x => `<button type="button" class="w-hora" data-h="${esc(x.hora)}" aria-pressed="${R.hora === x.hora}">${esc(x.hora)}</button>`).join('')}</div></div>` : ''; }).join('');
    box.querySelectorAll('[data-h]').forEach(b => b.onclick = () => {
      R.hora = b.dataset.h; R.profAsignado = null;
      box.querySelectorAll('[data-h]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      const sig = document.getElementById('w-sig'); if (sig) sig.disabled = false;
    });
  }
  async function confirmar() {
    const g = id => document.getElementById(id), err = g('w-err'), btn = g('w-conf');
    if (btn.disabled) return;
    const nombre = g('w-nom').value.trim(), tel = g('w-tel').value.trim(), nota = g('w-nota').value.trim();
    err.textContent = '';
    if (nombre.length < 2) { err.textContent = 'Escribe tu nombre.'; g('w-nom').focus(); return; }
    if (tel.replace(/\D/g, '').length < 8) { err.textContent = 'Escribe tu número de WhatsApp (8 dígitos).'; g('w-tel').focus(); return; }
    if (PREVIEW) { toast('Vista previa: aquí tu cliente confirmaría la reserva.'); return; }
    btn.disabled = true; btn.textContent = 'Reservando…';
    try {
      const { data, error } = await cliente().rpc('web360_reservar', { p_slug: D.slug, p: { clave: R.clave, nombre, telefono: tel, nota, fecha: R.fecha, hora: R.hora, servicios: R.servicios, profesional_id: R.prof, sitio_web: g('w-trampa').value } });
      if (error) throw error;
      try { localStorage.setItem('w360_datos', JSON.stringify({ n: nombre, t: tel })); } catch (_) {}
      try { const l = JSON.parse(localStorage.getItem('w360_citas_' + D.slug) || '[]'); l.unshift(data.token); localStorage.setItem('w360_citas_' + D.slug, JSON.stringify(l.slice(0, 5))); } catch (_) {}
      exito(data, nombre);
    } catch (e) {
      const m = msgErr(e);
      if (/ocup|ya pasó|muy cerca/i.test(m)) { R.hora = null; R.paso = 3; R.clave = null; reservar(); setTimeout(() => toast(m), 50); return; }
      err.textContent = m; btn.disabled = false; btn.textContent = 'Confirmar reserva';
    }
  }
  function exito(r, nombre) {
    const el = document.getElementById('w-res'), S = serviciosElegidos(), wa = telWa(D.negocio.whatsapp);
    const link = `${location.origin}/web/${D.slug}?cita=${r.token}`;
    const msg = `Hola 👋, soy ${nombre}. Reservé desde su página: ${S.map(s => s.nombre).join(' + ')} el ${fechaLarga(r.fecha || R.fecha)} a las ${r.hora || R.hora}${r.profesional ? ' con ' + r.profesional : ''}.`;
    el.innerHTML = `<div class="w-exito"><div class="w-ok">✓</div><h3>${r.estado === 'confirmada' ? '¡Tu cita está confirmada!' : '¡Reserva recibida!'}</h3>
      <p class="w-suave" style="margin:0">${r.estado === 'confirmada' ? 'Te esperamos.' : 'El negocio la confirmará pronto.'}</p>
      <div class="w-resumen" style="text-align:left;width:min(420px,100%)"><b>${esc(S.map(s => s.nombre).join(' + '))}</b><span>📅 ${esc(fechaLarga(r.fecha || R.fecha))} · ${esc(r.hora || R.hora)}</span>${r.profesional ? `<span>👤 ${esc(r.profesional)}</span>` : ''}</div>
      ${wa ? `<a class="w-btn w-btn-wa" href="https://wa.me/${wa}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">💬 Avisar por WhatsApp</a>` : ''}
      <a class="w-btn w-btn-sec" href="${esc(link)}">Ver o cancelar mi cita</a>
      <button type="button" class="w-btn w-btn-sec" id="w-otra">Reservar otra cita</button></div>`;
    el.querySelector('#w-otra').onclick = () => { Object.assign(R, { paso: 1, servicios: [], prof: null, hora: null, clave: null }); reservar(); };
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---------- catálogo ----------
  const K = { q: '', cat: '', lista: {} };
  function claveLista() { return 'w360_lista_' + D.slug; }
  function cargarLista() { try { K.lista = JSON.parse(localStorage.getItem(claveLista()) || '{}') || {}; } catch (_) { K.lista = {}; } }
  function guardarLista() { try { localStorage.setItem(claveLista(), JSON.stringify(K.lista)); } catch (_) {} pintarFlot(); }
  function catalogo() {
    cargarLista();
    const el = document.getElementById('w-cat'), P = D.catalogo;
    const cats = [...new Set(P.map(p => p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    el.innerHTML = `<div class="w-filtros"><input class="w-buscar" type="search" placeholder="🔎 Buscar…" aria-label="Buscar en el catálogo" value="${esc(K.q)}">
      ${cats.length > 1 ? `<div class="w-cats"><button type="button" data-c="" aria-pressed="${!K.cat}">Todo</button>${cats.map(c => `<button type="button" data-c="${esc(c)}" aria-pressed="${K.cat === c}">${esc(c)}</button>`).join('')}</div>` : ''}</div>
      <div class="w-grid" id="w-grid"></div>`;
    el.querySelector('.w-buscar').oninput = e => { K.q = e.target.value; grid(); };
    el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { K.cat = b.dataset.c; el.querySelectorAll('[data-c]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); grid(); });
    grid(); pintarFlot();
  }
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  function grid() {
    const g = document.getElementById('w-grid'), q = norm(K.q);
    const P = D.catalogo.filter(p => (!K.cat || p.categoria === K.cat) && (!q || norm(p.nombre + ' ' + (p.categoria || '') + ' ' + (p.descripcion || '')).includes(q)));
    if (!D.catalogo.length) { g.innerHTML = '<div class="w-vacio" style="grid-column:1/-1">Muy pronto verás nuestros productos aquí.</div>'; return; }
    if (!P.length) { g.innerHTML = '<div class="w-vacio" style="grid-column:1/-1">No encontramos nada con esa búsqueda.</div>'; return; }
    g.innerHTML = P.slice(0, 240).map(p => `<article class="w-card w-prod">
      <div class="w-prod-img">${urlOk(p.imagen) ? `<img src="${esc(p.imagen)}" alt="${esc(p.nombre)}" loading="lazy" referrerpolicy="no-referrer">` : `<span class="w-ini" aria-hidden="true">${esc(iniciales(p.nombre))}</span>`}${p.agotado ? '<span class="w-agot">Agotado</span>' : ''}</div>
      <div class="w-prod-cuerpo">${p.categoria ? `<small class="w-suave">${esc(p.categoria)}</small>` : ''}<b>${esc(p.nombre)}</b>${p.descripcion ? `<small class="w-suave">${esc(p.descripcion)}</small>` : ''}
        ${p.precio != null ? `<span class="w-precio">${din(p.precio)}</span>` : ''}</div>
      <button type="button" class="w-btn ${K.lista[p.id] ? 'w-btn-pri' : 'w-btn-sec'}" data-add="${esc(p.id)}" ${p.agotado ? 'disabled' : ''}>${p.agotado ? 'Agotado' : K.lista[p.id] ? `✓ ${D.pedido ? 'En tu pedido' : 'En tu lista'} (${K.lista[p.id]})` : D.pedido ? '+ Agregar' : '+ Agregar a mi lista'}</button></article>`).join('');
    g.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const id = b.dataset.add; K.lista[id] = Math.min(999, (K.lista[id] || 0) + 1); guardarLista(); grid(); toast(D.pedido ? 'Agregado a tu pedido' : 'Agregado a tu lista'); });
  }
  function itemsLista() { return Object.keys(K.lista).map(id => ({ p: D.catalogo.find(x => x.id === id), n: K.lista[id] })).filter(x => x.p && x.n > 0); }
  function pintarFlot() {
    const f = document.getElementById('w-flot'); if (!f) return;
    const it = itemsLista(), n = it.reduce((a, x) => a + x.n, 0);
    const tot = it.reduce((a, x) => a + (Number(x.p.precio) || 0) * x.n, 0);
    f.innerHTML = n ? (D.pedido ? `<button type="button" class="w-btn w-btn-pri" id="w-ver-lista">🛍️ Mi pedido · ${din(tot)} <span class="w-burbuja">${n}</span></button>`
                                : `<button type="button" class="w-btn w-btn-pri" id="w-ver-lista">🧾 Mi lista <span class="w-burbuja">${n}</span></button>`) : '';
    const b = f.querySelector('#w-ver-lista'); if (b) b.onclick = abrirLista;
  }
  function abrirLista() {
    if (D.pedido) return abrirPedido();
    const wa = telWa(D.negocio.whatsapp);
    const pintarP = () => {
      const it = itemsLista(), conPrecio = it.every(x => x.p.precio != null), tot = it.reduce((a, x) => a + (Number(x.p.precio) || 0) * x.n, 0);
      fondo.innerHTML = `<div class="w-panel" role="dialog" aria-modal="true" aria-label="Mi lista"><div class="w-panel-cab"><b style="font-size:18px">🧾 Mi lista</b><button type="button" class="w-btn w-btn-sec" style="min-height:38px;padding:0 12px" data-cerrar aria-label="Cerrar">✕</button></div>
        <div class="w-panel-cuerpo">${it.length ? it.map(x => `<div class="w-item"><div class="w-op-txt"><b>${esc(x.p.nombre)}</b>${x.p.precio != null ? `<small class="w-suave">${din(x.p.precio)} c/u</small>` : ''}</div>
          <div class="w-cant"><button type="button" data-m="${esc(x.p.id)}" data-d="-1" aria-label="Quitar uno">−</button><span>${x.n}</span><button type="button" data-m="${esc(x.p.id)}" data-d="1" aria-label="Agregar uno">+</button></div></div>`).join('') : '<p class="w-suave">Tu lista está vacía.</p>'}</div>
        <div class="w-panel-pie">${it.length && conPrecio ? `<div style="display:flex;justify-content:space-between;font-size:17px"><span>Total aproximado</span><b>${din(tot)}</b></div>` : ''}
          ${wa ? `<a class="w-btn w-btn-wa" id="w-cotizar" target="_blank" rel="noopener" ${it.length ? '' : 'aria-disabled="true" style="pointer-events:none;opacity:.5"'}>💬 Cotizar por WhatsApp</a>` : '<p class="w-suave">Este negocio no tiene WhatsApp registrado.</p>'}
          ${it.length ? '<button type="button" class="w-btn w-btn-sec" id="w-vaciar">Vaciar lista</button>' : ''}</div></div>`;
      fondo.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { const id = b.dataset.m; K.lista[id] = (K.lista[id] || 0) + Number(b.dataset.d); if (K.lista[id] <= 0) delete K.lista[id]; guardarLista(); grid(); pintarP(); });
      const vac = fondo.querySelector('#w-vaciar'); if (vac) vac.onclick = () => { K.lista = {}; guardarLista(); grid(); pintarP(); };
      const cot = fondo.querySelector('#w-cotizar');
      if (cot && it.length) {
        const msg = `Hola 👋, quiero cotizar:\n${it.map(x => `• ${x.n} × ${x.p.nombre}${x.p.precio != null ? ' (' + din(x.p.precio) + ')' : ''}`).join('\n')}${conPrecio ? `\nTotal aproximado: ${din(tot)}` : ''}\n\n(Desde su página web)`;
        cot.href = `https://wa.me/${wa}?text=${encodeURIComponent(msg)}`;
      }
      fondo.querySelector('[data-cerrar]').onclick = cerrar;
    };
    const fondo = document.createElement('div'); fondo.className = 'w-panel-fondo';
    const cerrar = () => { fondo.remove(); document.removeEventListener('keydown', esc_); };
    const esc_ = e => { if (e.key === 'Escape') cerrar(); };
    fondo.onclick = e => { if (e.target === fondo) cerrar(); };
    document.addEventListener('keydown', esc_);
    document.body.appendChild(fondo); pintarP();
    const x = fondo.querySelector('[data-cerrar]'); if (x) x.focus();
  }

  // ---------- pedido (restaurante, panadería, heladería…) ----------
  const PD = { paso: 1, tipo: null, clave: null, enviando: false };
  function abrirPedido() {
    const P = D.pedido, wa = telWa(D.negocio.whatsapp);
    const hoyCerrado = (P.dias_cerrados || []).map(Number).includes(new Date((P.hoy || isoDe(new Date())) + 'T12:00:00').getDay());
    if (!PD.tipo) PD.tipo = P.llevar ? 'llevar' : 'domicilio';
    let datos = {}; try { const g = JSON.parse(localStorage.getItem('w360_datos') || '{}'); datos = { n: g.n || '', t: g.t || '', d: g.d || '', r: g.r || '' }; } catch (_) {}
    const fondo = document.createElement('div'); fondo.className = 'w-panel-fondo';
    const cerrar = () => { fondo.remove(); document.removeEventListener('keydown', esc_); };
    const esc_ = e => { if (e.key === 'Escape') cerrar(); };
    fondo.onclick = e => { if (e.target === fondo) cerrar(); };
    document.addEventListener('keydown', esc_);
    const cuentas = () => { const it = itemsLista(), sub = it.reduce((a, x) => a + (Number(x.p.precio) || 0) * x.n, 0), env = PD.tipo === 'domicilio' ? Number(P.envio) || 0 : 0; return { it, sub, env, tot: sub + env }; };
    const leer = () => { const g = id => fondo.querySelector('#' + id); if (g('wp-nom')) { datos.n = g('wp-nom').value; datos.t = g('wp-tel').value; datos.h = g('wp-hora').value; datos.o = g('wp-nota').value; if (g('wp-dir')) { datos.d = g('wp-dir').value; datos.r = g('wp-ref').value; } } };
    const pintarP = () => {
      const { it, sub, env, tot } = cuentas(), falta = Math.max(0, (Number(P.minimo) || 0) - sub);
      const cab = `<div class="w-panel-cab"><b style="font-size:18px">${PD.paso === 1 ? '🛍️ Tu pedido' : PD.paso === 2 ? '📝 Tus datos' : '🎉 ¡Pedido enviado!'}</b><button type="button" class="w-btn w-btn-sec" style="min-height:38px;padding:0 12px" data-cerrar aria-label="Cerrar">✕</button></div>`;
      if (PD.paso === 3) {
        const r = PD.resultado, link = `${location.origin}/web/${D.slug}?pedido=${r.token}`;
        const msg = `Hola 👋, acabo de hacer el pedido #${r.numero} desde su página:\n${r.lineas.map(x => `• ${x.n} × ${x.nombre}`).join('\n')}\nTotal: ${din(r.total)} (${r.tipo === 'domicilio' ? 'a domicilio' : 'para llevar'})\n\nSeguimiento: ${link}`;
        fondo.innerHTML = `<div class="w-panel" role="dialog" aria-modal="true" aria-label="Pedido enviado">${cab}<div class="w-panel-cuerpo">
          <div class="w-exito" style="text-align:center"><div style="font-size:46px">✅</div><h3 style="margin:6px 0">Pedido #${r.numero} recibido</h3>
          <p class="w-suave" style="margin:0 0 12px">El negocio lo va a confirmar. Te avisarán por WhatsApp${r.tipo === 'domicilio' ? ' cuando vaya en camino' : ' cuando esté listo'}.</p>
          <div class="w-resumen" style="text-align:left"><b>Total: ${din(r.total)}</b><span>${r.tipo === 'domicilio' ? '🛵 A domicilio' : '🥡 Para llevar'} · ${esc(r.hora)}</span></div></div></div>
          <div class="w-panel-pie"><a class="w-btn w-btn-pri" href="${esc(link)}">Ver cómo va mi pedido</a>
          ${wa ? `<a class="w-btn w-btn-wa" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent(msg)}">💬 Avisar al negocio por WhatsApp</a>` : ''}</div></div>`;
      } else if (PD.paso === 1) {
        fondo.innerHTML = `<div class="w-panel" role="dialog" aria-modal="true" aria-label="Tu pedido">${cab}
          <div class="w-panel-cuerpo">${it.length ? it.map(x => `<div class="w-item"><div class="w-op-txt"><b>${esc(x.p.nombre)}</b><small class="w-suave">${din(x.p.precio)} c/u · ${din((Number(x.p.precio) || 0) * x.n)}</small></div>
            <div class="w-cant"><button type="button" data-m="${esc(x.p.id)}" data-d="-1" aria-label="Quitar uno">−</button><span>${x.n}</span><button type="button" data-m="${esc(x.p.id)}" data-d="1" aria-label="Agregar uno">+</button></div></div>`).join('') : '<p class="w-suave">Tu pedido está vacío. Agrega algo del menú.</p>'}</div>
          <div class="w-panel-pie">${it.length ? `<div style="display:flex;justify-content:space-between;font-size:17px"><span>Subtotal</span><b>${din(sub)}</b></div>` : ''}
            ${falta > 0 && it.length ? `<div class="w-suave" style="font-size:13.5px">Te faltan ${din(falta)} para el pedido mínimo de ${din(P.minimo)}.</div>` : ''}
            ${hoyCerrado ? '<div class="w-aviso" style="margin:0">Hoy no estamos recibiendo pedidos en línea.</div>' : ''}
            <button type="button" class="w-btn w-btn-pri" id="wp-sig" ${!it.length || falta > 0 || hoyCerrado ? 'disabled' : ''}>Continuar →</button>
            ${it.length ? '<button type="button" class="w-btn w-btn-sec" id="w-vaciar">Vaciar</button>' : ''}</div></div>`;
        fondo.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { const id = b.dataset.m; K.lista[id] = Math.min(999, (K.lista[id] || 0) + Number(b.dataset.d)); if (K.lista[id] <= 0) delete K.lista[id]; PD.clave = null; guardarLista(); grid(); pintarP(); });
        const vac = fondo.querySelector('#w-vaciar'); if (vac) vac.onclick = () => { K.lista = {}; PD.clave = null; guardarLista(); grid(); pintarP(); };
        const sig = fondo.querySelector('#wp-sig'); if (sig) sig.onclick = () => { PD.paso = 2; pintarP(); };
      } else {
        const tipos = [P.llevar && ['llevar', '🥡 Para llevar', 'Lo recoges en el local'], P.domicilio && ['domicilio', '🛵 A domicilio', Number(P.envio) > 0 ? 'Envío ' + din(P.envio) : 'Te lo llevamos']].filter(Boolean);
        fondo.innerHTML = `<div class="w-panel" role="dialog" aria-modal="true" aria-label="Tus datos">${cab}
          <form class="w-panel-cuerpo" id="wp-form" novalidate>
            ${tipos.length > 1 ? `<div class="w-tipos" role="radiogroup" aria-label="Cómo lo quieres">${tipos.map(([k, t, d]) => `<button type="button" role="radio" class="w-tipo" data-tipo="${k}" aria-checked="${PD.tipo === k}"><b>${t}</b><small>${esc(d)}</small></button>`).join('')}</div>`
              : `<div class="w-resumen"><b>${tipos[0][1]}</b><span>${esc(tipos[0][2])}</span></div>`}
            <div class="w-campo"><label for="wp-nom">Tu nombre</label><input id="wp-nom" autocomplete="name" maxlength="80" value="${esc(datos.n)}"></div>
            <div class="w-campo"><label for="wp-tel">Tu WhatsApp</label><input id="wp-tel" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="8888 8888" value="${esc(datos.t)}"></div>
            ${PD.tipo === 'domicilio' ? `<div class="w-campo"><label for="wp-dir">Dirección de entrega</label><textarea id="wp-dir" rows="2" maxlength="300" autocomplete="street-address" placeholder="Barrio, calle, número de casa">${esc(datos.d)}</textarea></div>
              <div class="w-campo"><label for="wp-ref">Punto de referencia <span class="w-suave">(opcional)</span></label><input id="wp-ref" maxlength="200" placeholder="Ej.: portón verde, frente a la pulpería" value="${esc(datos.r)}"></div>` : ''}
            <div class="w-campo"><label for="wp-hora">¿Para cuándo?</label><input id="wp-hora" maxlength="40" placeholder="Lo antes posible" value="${esc(datos.h || '')}"></div>
            <div class="w-campo"><label for="wp-nota">Indicaciones <span class="w-suave">(opcional)</span></label><textarea id="wp-nota" rows="2" maxlength="300" placeholder="Ej.: sin cebolla, cambio de C$ 500">${esc(datos.o || '')}</textarea></div>
            <div class="w-oculto" aria-hidden="true"><label>No llenar<input id="wp-trampa" tabindex="-1" autocomplete="off"></label></div>
            <div class="w-error" id="wp-err" role="alert"></div>
          </form>
          <div class="w-panel-pie">
            <div class="w-totales"><span>Subtotal</span><span>${din(sub)}</span>${env ? `<span>Envío</span><span>${din(env)}</span>` : ''}<b>Total</b><b>${din(tot)}</b></div>
            ${P.aviso ? `<div class="w-suave" style="font-size:13px">💬 ${esc(P.aviso)}</div>` : ''}
            <button type="button" class="w-btn w-btn-pri" id="wp-enviar">Enviar pedido</button>
            <button type="button" class="w-btn w-btn-sec" id="wp-ant">← Volver a mi pedido</button></div></div>`;
        fondo.querySelectorAll('[data-tipo]').forEach(b => b.onclick = () => { leer(); PD.tipo = b.dataset.tipo; PD.clave = null; pintarP(); });
        fondo.querySelector('#wp-ant').onclick = () => { leer(); PD.paso = 1; pintarP(); };
        fondo.querySelector('#wp-form').onsubmit = ev => { ev.preventDefault(); enviar(); };
        fondo.querySelector('#wp-enviar').onclick = enviar;
      }
      fondo.querySelector('[data-cerrar]').onclick = cerrar;
    };
    async function enviar() {
      if (PD.enviando) return;
      leer();
      const err = fondo.querySelector('#wp-err'), b = fondo.querySelector('#wp-enviar'); err.textContent = '';
      const nombre = (datos.n || '').trim(), tel = (datos.t || '').replace(/\D/g, '');
      if (nombre.length < 2) { err.textContent = 'Escribe tu nombre.'; fondo.querySelector('#wp-nom').focus(); return; }
      if (tel.length < 8) { err.textContent = 'Escribe tu número de WhatsApp.'; fondo.querySelector('#wp-tel').focus(); return; }
      if (PD.tipo === 'domicilio' && (datos.d || '').trim().length < 5) { err.textContent = 'Escribe la dirección de entrega.'; fondo.querySelector('#wp-dir').focus(); return; }
      if (PREVIEW) { toast('Vista previa: aquí tu cliente enviaría su pedido.'); return; }
      const { it, tot } = cuentas();
      if (!PD.clave) PD.clave = uuid();
      PD.enviando = true; b.disabled = true; b.textContent = 'Enviando…';
      try {
        const { data, error } = await cliente().rpc('web360_pedir', { p_slug: D.slug, p: { clave: PD.clave, tipo: PD.tipo, nombre, telefono: datos.t, direccion: datos.d || '', referencia: datos.r || '',
          hora: (datos.h || '').trim(), nota: (datos.o || '').trim(), items: it.map(x => ({ id: x.p.id, cantidad: x.n })), sitio_web: fondo.querySelector('#wp-trampa').value } });
        if (error) throw error;
        try { localStorage.setItem('w360_datos', JSON.stringify({ n: nombre, t: datos.t, d: datos.d || '', r: datos.r || '' })); localStorage.setItem('w360_ultpedido_' + D.slug, data.token); } catch (_) {}
        PD.resultado = { token: data.token, numero: data.numero, total: data.total != null ? data.total : tot, tipo: PD.tipo, hora: (datos.h || '').trim() || 'Lo antes posible', lineas: it.map(x => ({ n: x.n, nombre: x.p.nombre })) };
        K.lista = {}; PD.clave = null; PD.paso = 3; guardarLista(); grid(); pintarP();
      } catch (e) {
        const m = msgErr(e); err.textContent = m;
        if (/agot|disponible|repetid|vac[ií]o|cantidad/i.test(m)) PD.clave = null;
      } finally { PD.enviando = false; const bb = fondo.querySelector('#wp-enviar'); if (bb) { bb.disabled = false; bb.textContent = 'Enviar pedido'; } }
    }
    if (PD.paso === 3) PD.paso = 1;
    document.body.appendChild(fondo); pintarP();
    const x = fondo.querySelector('[data-cerrar]'); if (x) x.focus();
  }

  const EST_PED = { por_confirmar: ['🕐', 'Recibido, por confirmar'], aceptado: ['👨‍🍳', 'Aceptado, en preparación'], listo: ['✅', 'Listo'], en_camino: ['🛵', 'En camino'],
    entregado: ['🎉', 'Entregado'], rechazado: ['❌', 'No pudo atenderse'], cancelado: ['❌', 'Cancelado'] };
  let _pedT = null;
  async function miPedido(token, silencioso) {
    if (!silencioso) { aplicarDiseno('moderna'); app.innerHTML = '<div class="w-mensaje"><div class="w-cargando">Buscando tu pedido…</div></div>'; }
    clearTimeout(_pedT);
    try {
      const { data, error } = await cliente().rpc('web360_mi_pedido', { p_token: token });
      if (error) throw error;
      if (!data) { mensaje('No encontramos ese pedido', 'Revisa el enlace o escríbele al negocio.'); return; }
      if (!silencioso) { try { const pub = await cliente().rpc('web360_publico', { p_slug: data.slug }); if (pub.data) aplicarDiseno(pub.data.plantilla); } catch (_) {} }
      const est = EST_PED[data.estado] || ['•', data.estado], wa = telWa(data.whatsapp);
      const pasos = data.tipo === 'domicilio' ? ['por_confirmar', 'aceptado', 'en_camino', 'entregado'] : ['por_confirmar', 'aceptado', 'listo', 'entregado'];
      const idx = data.estado === 'listo' && data.tipo === 'domicilio' ? 1 : pasos.indexOf(data.estado), fin = ['rechazado', 'cancelado'].includes(data.estado);
      document.title = `Pedido #${data.numero} · ${data.negocio}`;
      app.innerHTML = `<div class="w-mensaje"><div class="w-card" style="text-align:left;justify-items:stretch">
        <div style="font-size:14px;color:var(--suave)">Tu pedido en</div><h1 class="w-tit" style="font-size:30px">${esc(data.negocio)}</h1>
        <div class="w-estado-ped ${fin ? 'fin' : ''}" role="status"><span style="font-size:26px">${est[0]}</span><div><b>Pedido #${data.numero}: ${esc(est[1])}</b>${data.motivo && fin ? `<small>${esc(data.motivo)}</small>` : ''}</div></div>
        ${fin ? '' : `<ol class="w-linea">${pasos.map((k, i) => `<li class="${i <= idx ? 'hecho' : ''}">${esc((EST_PED[k] || ['', k])[1].split(',')[0])}</li>`).join('')}</ol>`}
        <div class="w-resumen">${(data.items || []).map(x => `<span>${x.cantidad} × ${esc(x.nombre)} · ${din(x.total)}</span>`).join('')}
          ${Number(data.envio) > 0 ? `<span>Envío · ${din(data.envio)}</span>` : ''}<b>Total ${din(data.total)}</b>
          <span>${data.tipo === 'domicilio' ? '🛵 A domicilio' + (data.direccion ? ': ' + esc(data.direccion) : '') : '🥡 Para llevar'}</span><span>🕐 ${esc(data.hora || 'Lo antes posible')}</span></div>
        ${data.puede_cancelar ? '<button type="button" class="w-btn w-btn-sec" id="w-cancelar" style="color:#dc2626">Cancelar mi pedido</button>' : ''}
        ${wa ? `<a class="w-btn w-btn-wa" href="https://wa.me/${wa}?text=${encodeURIComponent('Hola, consulto por mi pedido #' + data.numero)}" target="_blank" rel="noopener">💬 Escribir al negocio</a>` : ''}
        <a class="w-btn w-btn-pri" href="/web/${esc(data.slug)}">Ir a la página</a>
        ${fin || data.estado === 'entregado' ? '' : '<small class="w-suave" style="text-align:center">Esta pantalla se actualiza sola.</small>'}<div class="w-error" id="w-err" role="alert"></div></div></div>`;
      const c = document.getElementById('w-cancelar');
      if (c) c.onclick = async () => {
        if (!confirm('¿Seguro que quieres cancelar tu pedido?')) return;
        c.disabled = true; c.textContent = 'Cancelando…';
        try { const r = await cliente().rpc('web360_cancelar_pedido', { p_token: token }); if (r.error) throw r.error; toast('Tu pedido fue cancelado'); miPedido(token, true); }
        catch (e) { document.getElementById('w-err').textContent = msgErr(e); c.disabled = false; c.textContent = 'Cancelar mi pedido'; }
      };
      if (!fin && data.estado !== 'entregado') _pedT = setTimeout(() => { if (!document.hidden) miPedido(token, true); else _pedT = setTimeout(() => miPedido(token, true), 30000); }, 30000);
    } catch (e) { if (!silencioso) mensaje('No pudimos abrir tu pedido', msgErr(e)); }
  }

  // ---------- estadía (hotel) ----------
  const ES = { paso: 1, entrada: null, salida: null, personas: 2, libres: null, opcion: null, clave: null, buscando: false, enviando: false };
  const masDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDe(d); };
  const nochesDe = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
  const fCorta = iso => new Date(iso + 'T12:00:00').toLocaleDateString('es-NI', { weekday: 'short', day: 'numeric', month: 'short' });
  function estadia() {
    const el = document.getElementById('w-est'); if (!el) return;
    const E = D.estadia, hoy = E.hoy || isoDe(new Date()), wa = telWa(D.negocio.whatsapp);
    if (!ES.entrada) { ES.entrada = masDias(hoy, 0); ES.salida = masDias(hoy, 1); }
    const n = ES.entrada && ES.salida ? nochesDe(ES.entrada, ES.salida) : 0;
    const pasos = `<div class="w-pasos w-pasos-2" aria-label="Paso ${ES.paso} de 2">${['Fechas y habitación', 'Tus datos'].map((t, i) => `<span class="${ES.paso === i + 1 ? 'act' : ES.paso > i + 1 ? 'hecho' : ''}">${i + 1}. ${t}</span>`).join('')}</div>`;
    if (ES.paso === 3) {
      const r = ES.resultado, link = `${location.origin}/web/${D.slug}?estadia=${r.token}`;
      const msg = `Hola 👋, acabo de pedir una reserva desde su página:\n🛏️ ${r.opcion}\n📅 ${fCorta(r.entrada)} → ${fCorta(r.salida)} (${r.noches} noche${r.noches === 1 ? '' : 's'})\n👥 ${ES.personas} persona${ES.personas === 1 ? '' : 's'}\nTotal aprox.: ${din(r.total)}\n\nSeguimiento: ${link}`;
      el.innerHTML = `<div class="w-exito"><div class="w-ok">✓</div><h3 style="margin:0">${r.estado === 'confirmada' ? '¡Reserva confirmada!' : '¡Reserva recibida!'}</h3>
        <p class="w-suave" style="margin:0">${r.estado === 'confirmada' ? 'Te esperamos.' : 'El hotel la va a confirmar y te avisará por WhatsApp.'}</p>
        <div class="w-resumen" style="text-align:left;width:min(420px,100%)"><b>🛏️ ${esc(r.opcion)}</b><span>📅 ${esc(fCorta(r.entrada))} → ${esc(fCorta(r.salida))} · ${r.noches} noche${r.noches === 1 ? '' : 's'}</span><span>💵 ${din(r.total)} (${din(r.tarifa)} por noche)</span></div>
        <a class="w-btn w-btn-pri" href="${esc(link)}">Ver o cancelar mi reserva</a>
        ${wa ? `<a class="w-btn w-btn-wa" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent(msg)}">💬 Avisar al hotel por WhatsApp</a>` : ''}
        <button type="button" class="w-btn w-btn-sec" id="we-otra">Hacer otra reserva</button></div>`;
      el.querySelector('#we-otra').onclick = () => { Object.assign(ES, { paso: 1, libres: null, opcion: null, clave: null }); estadia(); };
      return;
    }
    if (ES.paso === 2) {
      const o = E.opciones.find(x => x.clave === ES.opcion);
      if (!ES.clave) ES.clave = uuid();
      let g = {}; try { g = JSON.parse(localStorage.getItem('w360_datos') || '{}'); } catch (_) {}
      el.innerHTML = pasos + `<h3>Tus datos</h3>
        <div class="w-resumen"><b>🛏️ ${esc(o.nombre)}</b><span>📅 ${esc(fCorta(ES.entrada))} → ${esc(fCorta(ES.salida))} · ${n} noche${n === 1 ? '' : 's'}</span>
          <span>👥 ${ES.personas} persona${ES.personas === 1 ? '' : 's'}</span><span>💵 ${din(o.tarifa * n)} (${din(o.tarifa)} por noche)</span></div>
        <form id="we-form" novalidate>
          <div class="w-campo"><label for="we-nom">Tu nombre</label><input id="we-nom" autocomplete="name" maxlength="80" value="${esc(g.n || '')}"></div>
          <div class="w-campo"><label for="we-tel">Tu WhatsApp</label><input id="we-tel" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="8888 8888" value="${esc(g.t || '')}"></div>
          <div class="w-campo"><label for="we-nota">¿Algo que debamos saber? <span class="w-suave">(opcional)</span></label><textarea id="we-nota" rows="2" maxlength="300" placeholder="Ej.: llegamos de noche, cama extra"></textarea></div>
          <div class="w-oculto" aria-hidden="true"><label>No llenar<input id="we-trampa" tabindex="-1" autocomplete="off"></label></div>
          <div class="w-error" id="we-err" role="alert"></div>
          <p class="w-suave" style="font-size:13px;margin:0 0 12px">No se cobra nada ahora. El pago se acuerda con el hotel.</p>
          <div class="w-pie-paso"><button type="button" class="w-btn w-btn-sec" id="we-ant">← Atrás</button><button type="submit" class="w-btn w-btn-pri" id="we-conf">Pedir reserva</button></div>
        </form>`;
      el.querySelector('#we-ant').onclick = () => { ES.paso = 1; estadia(); };
      el.querySelector('#we-form').onsubmit = ev => { ev.preventDefault(); confirmarEstadia(); };
      el.querySelectorAll('#we-form input, #we-form textarea').forEach(i => i.addEventListener('input', () => { const e = el.querySelector('#we-err'); if (e) e.textContent = ''; }));
      return;
    }
    const maxE = masDias(hoy, Number(E.dias_max) || 180);
    el.innerHTML = pasos + `<h3>¿Cuándo nos visitas?</h3>
      <div class="w-fechas-est">
        <label class="w-campo"><span>Llegada</span><input type="date" id="we-ent" min="${hoy}" max="${maxE}" value="${ES.entrada}"></label>
        <label class="w-campo"><span>Salida</span><input type="date" id="we-sal" min="${masDias(ES.entrada || hoy, 1)}" value="${ES.salida}"></label>
        <label class="w-campo"><span>Personas</span><select id="we-per">${Array.from({ length: Math.max(...E.opciones.map(o => o.capacidad), 1) }, (_, i) => i + 1).map(i => `<option ${i === ES.personas ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
      </div>
      <div class="w-suave" id="we-noches" style="margin:-4px 0 12px">${n > 0 ? `${n} noche${n === 1 ? '' : 's'}` : ''}</div>
      <div class="w-error" id="we-err1" role="alert"></div>
      <div class="w-habs" id="we-habs"></div>`;
    const leerF = () => { ES.entrada = el.querySelector('#we-ent').value; ES.salida = el.querySelector('#we-sal').value; ES.personas = Number(el.querySelector('#we-per').value) || 1; };
    el.querySelector('#we-ent').onchange = () => { leerF(); if (!ES.salida || ES.salida <= ES.entrada) ES.salida = masDias(ES.entrada, 1); ES.libres = null; estadia(); };
    el.querySelector('#we-sal').onchange = () => { leerF(); ES.libres = null; estadia(); };
    el.querySelector('#we-per').onchange = () => { leerF(); ES.libres = null; estadia(); };
    habitaciones(n);
  }
  async function habitaciones(n) {
    const box = document.getElementById('we-habs'), err = document.getElementById('we-err1'); if (!box) return;
    const E = D.estadia, cons = ES.entrada + '|' + ES.salida + '|' + ES.personas;
    let msg = '';
    if (!ES.entrada || !ES.salida || n < 1) msg = 'La salida debe ser después de la llegada.';
    else if (n > (Number(E.noches_max) || 30)) msg = `Desde la página se pueden reservar hasta ${E.noches_max} noches. Para más, escríbenos por WhatsApp.`;
    err.textContent = msg;
    const pintarH = () => {
      const ops = E.opciones.filter(o => o.capacidad >= ES.personas);
      box.innerHTML = ops.length ? ops.map(o => {
        const lib = ES.libres && ES.libres[o.clave], sin = ES.libres && !lib;
        return `<article class="w-hab ${sin ? 'sin' : ''}"><div class="w-hab-txt"><b>${esc(o.nombre)}</b><small>👥 Hasta ${o.capacidad} persona${o.capacidad === 1 ? '' : 's'}${o.comodidades ? ' · ' + esc(o.comodidades) : ''}</small>
          <span class="w-hab-precio">${din(o.tarifa)} <small>/ noche</small>${n > 0 && !msg ? ` · <b>${din(o.tarifa * n)}</b> <small>por ${n} noche${n === 1 ? '' : 's'}</small>` : ''}</span></div>
          ${msg ? '' : ES.libres == null ? '<span class="w-suave" style="font-size:13px">Buscando…</span>' : sin ? '<span class="w-agot">Sin disponibilidad</span>'
            : `<button type="button" class="w-btn w-btn-pri" data-op="${esc(o.clave)}">Elegir${lib === 1 ? ' · ¡queda 1!' : ''}</button>`}</article>`;
      }).join('') : `<div class="w-vacio">No tenemos habitaciones para ${ES.personas} personas. Escríbenos y te ayudamos.</div>`;
      box.querySelectorAll('[data-op]').forEach(b => b.onclick = () => { ES.opcion = b.dataset.op; ES.paso = 2; ES.clave = null; estadia(); document.getElementById('w-est').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    };
    if (msg) { ES.libres = null; pintarH(); return; }
    if (ES.libres && habitaciones._ult === cons) { pintarH(); return; }
    habitaciones._ult = cons; ES.libres = null; pintarH();
    if (PREVIEW) { ES.libres = Object.fromEntries(E.opciones.map(o => [o.clave, o.total])); pintarH(); return; }
    try {
      const { data, error } = await cliente().rpc('web360_estadia_disponible', { p_slug: D.slug, p_entrada: ES.entrada, p_salida: ES.salida, p_personas: ES.personas });
      if (habitaciones._ult !== cons) return; if (error) throw error;
      ES.libres = Object.fromEntries((data || []).map(x => [x.clave, Number(x.libres) || 0])); pintarH();
    } catch (e) { if (habitaciones._ult === cons) { err.textContent = msgErr(e); ES.libres = {}; pintarH(); } }
  }
  async function confirmarEstadia() {
    if (ES.enviando) return;
    const el = document.getElementById('w-est'), g = id => el.querySelector('#' + id), err = g('we-err'), b = g('we-conf');
    const nombre = g('we-nom').value.trim(), tel = g('we-tel').value, nota = g('we-nota').value.trim();
    err.textContent = '';
    if (nombre.length < 2) { err.textContent = 'Escribe tu nombre.'; g('we-nom').focus(); return; }
    if (tel.replace(/\D/g, '').length < 8) { err.textContent = 'Escribe tu número de WhatsApp.'; g('we-tel').focus(); return; }
    if (PREVIEW) { toast('Vista previa: aquí tu cliente pediría la reserva.'); return; }
    ES.enviando = true; b.disabled = true; b.textContent = 'Enviando…';
    try {
      const { data, error } = await cliente().rpc('web360_reservar_estadia', { p_slug: D.slug, p: { clave: ES.clave, opcion: ES.opcion, entrada: ES.entrada, salida: ES.salida,
        personas: ES.personas, nombre, telefono: tel, nota, sitio_web: g('we-trampa').value } });
      if (error) throw error;
      try { const v = JSON.parse(localStorage.getItem('w360_datos') || '{}'); localStorage.setItem('w360_datos', JSON.stringify(Object.assign(v, { n: nombre, t: tel }))); } catch (_) {}
      const o = D.estadia.opciones.find(x => x.clave === ES.opcion) || {};
      ES.resultado = { token: data.token, estado: data.estado, opcion: data.opcion || o.nombre, entrada: data.entrada || ES.entrada, salida: data.salida || ES.salida,
        noches: data.noches || nochesDe(ES.entrada, ES.salida), tarifa: data.tarifa != null ? data.tarifa : o.tarifa, total: data.total != null ? data.total : o.tarifa * nochesDe(ES.entrada, ES.salida) };
      ES.paso = 3; ES.clave = null; estadia();
    } catch (e) {
      const m = msgErr(e);
      if (/no quedan|ya no está|capacidad|máximo/i.test(m)) { ES.paso = 1; ES.libres = null; ES.clave = null; habitaciones._ult = null; estadia(); setTimeout(() => toast(m), 50); return; }
      err.textContent = m;
    } finally { ES.enviando = false; const bb = document.getElementById('we-conf'); if (bb) { bb.disabled = false; bb.textContent = 'Pedir reserva'; } }
  }
  const EST_HAB = { pendiente: ['🕐', 'Por confirmar'], confirmada: ['✅', 'Confirmada'], cancelada: ['❌', 'Cancelada'], completada: ['🎉', 'Completada'] };
  async function miEstadia(token) {
    aplicarDiseno('moderna'); app.innerHTML = '<div class="w-mensaje"><div class="w-cargando">Buscando tu reserva…</div></div>';
    try {
      const { data, error } = await cliente().rpc('web360_mi_estadia', { p_token: token });
      if (error) throw error;
      if (!data) { mensaje('No encontramos esa reserva', 'Revisa el enlace o escríbele al hotel.'); return; }
      try { const pub = await cliente().rpc('web360_publico', { p_slug: data.slug }); if (pub.data) aplicarDiseno(pub.data.plantilla); } catch (_) {}
      const e = EST_HAB[data.estado] || ['•', data.estado], wa = telWa(data.whatsapp);
      document.title = `Tu reserva · ${data.negocio}`;
      app.innerHTML = `<div class="w-mensaje"><div class="w-card" style="text-align:left;justify-items:stretch">
        <div style="font-size:14px;color:var(--suave)">Tu reserva en</div><h1 class="w-tit" style="font-size:30px">${esc(data.negocio)}</h1>
        <div class="w-estado-ped ${['cancelada'].includes(data.estado) ? 'fin' : ''}" role="status"><span style="font-size:26px">${e[0]}</span><div><b>${esc(e[1])}</b>${data.estado === 'pendiente' ? '<small>El hotel te confirmará por WhatsApp.</small>' : ''}</div></div>
        <div class="w-resumen"><b>🛏️ ${esc(data.opcion)}</b><span>📅 Llegada: ${esc(fechaLarga(data.entrada))}${data.hora_entrada ? ' · desde ' + esc(data.hora_entrada) : ''}</span>
          <span>📅 Salida: ${esc(fechaLarga(data.salida))}${data.hora_salida ? ' · hasta ' + esc(data.hora_salida) : ''}</span>
          <span>🌙 ${data.noches} noche${data.noches === 1 ? '' : 's'} · 👥 ${data.personas} persona${data.personas === 1 ? '' : 's'}</span><b>Total aprox. ${din(data.total)}</b></div>
        ${data.puede_cancelar ? '<button type="button" class="w-btn w-btn-sec" id="w-cancelar" style="color:#dc2626">Cancelar mi reserva</button>' : ''}
        ${wa ? `<a class="w-btn w-btn-wa" href="https://wa.me/${wa}?text=${encodeURIComponent('Hola, consulto por mi reserva del ' + fechaLarga(data.entrada))}" target="_blank" rel="noopener">💬 Escribir al hotel</a>` : ''}
        <a class="w-btn w-btn-pri" href="/web/${esc(data.slug)}">Ir a la página</a><div class="w-error" id="w-err" role="alert"></div></div></div>`;
      const c = document.getElementById('w-cancelar');
      if (c) c.onclick = async () => {
        if (!confirm('¿Seguro que quieres cancelar tu reserva?')) return;
        c.disabled = true; c.textContent = 'Cancelando…';
        try { const r = await cliente().rpc('web360_cancelar_estadia', { p_token: token }); if (r.error) throw r.error; toast('Tu reserva fue cancelada'); miEstadia(token); }
        catch (er) { document.getElementById('w-err').textContent = msgErr(er); c.disabled = false; c.textContent = 'Cancelar mi reserva'; }
      };
    } catch (e) { mensaje('No pudimos abrir tu reserva', msgErr(e)); }
  }

  // ---------- consultas (agua potable, mensajería, transporte) ----------
  const ESTADO_AB = { activo: ['🟢', 'Servicio activo'], cortado: ['🔴', 'Servicio cortado'], pausado: ['⏸️', 'Servicio en pausa'] };
  const mesDe = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('es-NI', { month: 'long', year: 'numeric' }) : '';
  function consultaAgua(res) {
    const el = document.getElementById('wc-agua'); if (!el) return;
    const wa = telWa(D.negocio.whatsapp);
    if (res) {
      const e = ESTADO_AB[res.estado] || ['•', res.estado || ''];
      const msg = `Hola 👋, quiero pagar mi recibo de agua.\nCódigo: ${res.codigo}\nTotal pendiente: ${din(res.total)}`;
      el.innerHTML = `<h3>💧 Hola, ${esc(res.nombre || 'abonado')}</h3>
        <div class="w-resumen"><span>Código <b>${esc(res.codigo)}</b>${res.sector ? ' · ' + esc(res.sector) : ''}</span><span>${e[0]} ${esc(e[1])}</span>${Number(res.cuota) > 0 ? `<span>Cuota mensual: ${din(res.cuota)}</span>` : ''}</div>
        ${(res.pendientes || []).length ? `<div class="w-tabla-ped">${res.pendientes.map(p => `<div><span>${esc(p.concepto)}${p.periodo ? ` <small>${esc(mesDe(p.periodo))}</small>` : ''}${p.vence ? `<small>Vence ${esc(fechaLarga(p.vence))}</small>` : ''}</span><b>${din(p.pendiente)}</b></div>`).join('')}</div>`
          : '<div class="w-estado-ped"><span style="font-size:24px">✅</span><div><b>¡Estás al día!</b><small>No tienes pagos pendientes.</small></div></div>'}
        <div class="w-totales" style="margin:12px 0"><b>Total pendiente</b><b>${din(res.total)}</b>${Number(res.saldo_favor) > 0 ? `<span>Saldo a tu favor</span><span>${din(res.saldo_favor)}</span>` : ''}</div>
        ${res.ultimo_pago ? `<p class="w-suave" style="margin:0 0 12px;font-size:14px">Último pago: ${din(res.ultimo_pago.monto)} el ${esc(fechaLarga(res.ultimo_pago.fecha))}.</p>` : ''}
        <div class="w-pie-paso">${wa && Number(res.total) > 0 ? `<a class="w-btn w-btn-wa" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent(msg)}">💬 Quiero pagar</a>` : ''}<button type="button" class="w-btn w-btn-sec" id="wc-agua-otra">Consultar otro</button></div>`;
      el.querySelector('#wc-agua-otra').onclick = () => consultaAgua();
      return;
    }
    el.innerHTML = `<h3>💧 Mi recibo de agua</h3>
      <form id="wc-agua-f" novalidate>
        <div class="w-campo"><label for="wc-cod">Código de abonado</label><input id="wc-cod" maxlength="30" autocapitalize="characters" autocomplete="off" placeholder="Está en tu recibo"></div>
        <div class="w-campo"><label for="wc-dig">Últimos 4 números de tu teléfono</label><input id="wc-dig" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="0000"></div>
        <div class="w-error" id="wc-agua-err" role="alert"></div>
        <button type="submit" class="w-btn w-btn-pri" id="wc-agua-b" style="width:100%">Consultar</button>
        <p class="w-suave" style="font-size:12.5px;margin:10px 0 0">¿No te funciona? Puede que no tengamos tu teléfono registrado: escríbenos y lo agregamos.</p>
      </form>`;
    const f = el.querySelector('#wc-agua-f'), dig = el.querySelector('#wc-dig');
    dig.oninput = () => { dig.value = dig.value.replace(/\D/g, '').slice(0, 4); };
    f.onsubmit = async ev => {
      ev.preventDefault();
      const err = el.querySelector('#wc-agua-err'), b = el.querySelector('#wc-agua-b'), cod = el.querySelector('#wc-cod').value.trim();
      err.textContent = '';
      if (!cod) { err.textContent = 'Escribe tu código de abonado.'; return; }
      if (!/^\d{4}$/.test(dig.value)) { err.textContent = 'Escribe los últimos 4 números de tu teléfono.'; return; }
      if (PREVIEW) { toast('Vista previa: aquí tu abonado vería su saldo.'); return; }
      b.disabled = true; b.textContent = 'Consultando…';
      try {
        const { data, error } = await cliente().rpc('web360_consultar_agua', { p_slug: D.slug, p_codigo: cod, p_digitos: dig.value });
        if (error) throw error;
        if (!data || !data.ok) { err.textContent = (data && data.mensaje) || 'No encontramos un recibo con esos datos.'; return; }
        consultaAgua(data);
      } catch (e) { err.textContent = msgErr(e); }
      finally { const bb = el.querySelector('#wc-agua-b'); if (bb) { bb.disabled = false; bb.textContent = 'Consultar'; } }
    };
  }
  function consultaEnvio() {
    const el = document.getElementById('wc-envio'); if (!el) return;
    el.innerHTML = `<h3>📦 Rastrear mi envío</h3>
      <form id="wc-env-f" novalidate>
        <div class="w-campo"><label for="wc-num">Número de envío</label><input id="wc-num" maxlength="30" autocapitalize="characters" autocomplete="off" placeholder="Ej.: ENV-000123 o 123"></div>
        <div class="w-campo"><label for="wc-dig2">Últimos 4 números del teléfono <span class="w-suave">(de quien envía o recibe)</span></label><input id="wc-dig2" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="0000"></div>
        <div class="w-error" id="wc-env-err" role="alert"></div>
        <button type="submit" class="w-btn w-btn-pri" id="wc-env-b" style="width:100%">Rastrear</button>
      </form>`;
    const dig = el.querySelector('#wc-dig2');
    dig.oninput = () => { dig.value = dig.value.replace(/\D/g, '').slice(0, 4); };
    el.querySelector('#wc-env-f').onsubmit = async ev => {
      ev.preventDefault();
      const err = el.querySelector('#wc-env-err'), b = el.querySelector('#wc-env-b'), num = el.querySelector('#wc-num').value.trim();
      err.textContent = '';
      if (!num) { err.textContent = 'Escribe el número de tu envío.'; return; }
      if (!/^\d{4}$/.test(dig.value)) { err.textContent = 'Escribe los últimos 4 números del teléfono.'; return; }
      if (PREVIEW) { toast('Vista previa: aquí se abriría el rastreo del envío.'); return; }
      b.disabled = true; b.textContent = 'Buscando…';
      try {
        const { data, error } = await cliente().rpc('web360_rastrear_envio', { p_slug: D.slug, p_numero: num, p_digitos: dig.value });
        if (error) throw error;
        if (!data || !data.ok || !/^[0-9a-f]{40}$/.test(data.token || '')) { err.textContent = (data && data.mensaje) || 'No encontramos un envío con esos datos.'; return; }
        location.href = '/rastreo.html#t=' + data.token;
      } catch (e) { err.textContent = msgErr(e); }
      finally { const bb = el.querySelector('#wc-env-b'); if (bb) { bb.disabled = false; bb.textContent = 'Rastrear'; } }
    };
  }
  function cotizarFlete() {
    const el = document.getElementById('wc-flete'); if (!el) return;
    const wa = telWa(D.negocio.whatsapp);
    el.innerHTML = `<h3>🚚 Cotizar flete</h3>
      <form id="wc-fl-f" novalidate>
        <div class="w-dos"><div class="w-campo"><label for="wf-o">Desde</label><input id="wf-o" maxlength="80" placeholder="Ciudad o lugar"></div><div class="w-campo"><label for="wf-d">Hasta</label><input id="wf-d" maxlength="80" placeholder="Ciudad o lugar"></div></div>
        <div class="w-campo"><label for="wf-c">¿Qué vas a mover?</label><textarea id="wf-c" rows="2" maxlength="300" placeholder="Ej.: 20 sacos de café, unas 2 toneladas"></textarea></div>
        <div class="w-dos"><div class="w-campo"><label for="wf-f">¿Para cuándo?</label><input id="wf-f" type="date" min="${isoDe(new Date())}"></div><div class="w-campo"><label for="wf-n">Tu nombre</label><input id="wf-n" maxlength="80" autocomplete="name"></div></div>
        <div class="w-error" id="wf-err" role="alert"></div>
        <button type="submit" class="w-btn w-btn-wa" style="width:100%">💬 Pedir cotización por WhatsApp</button>
      </form>`;
    el.querySelector('#wc-fl-f').onsubmit = ev => {
      ev.preventDefault();
      const g = id => el.querySelector('#' + id).value.trim(), err = el.querySelector('#wf-err');
      err.textContent = '';
      if (!g('wf-o') || !g('wf-d')) { err.textContent = 'Escribe desde dónde y hasta dónde.'; return; }
      if (!g('wf-c')) { err.textContent = 'Cuéntanos qué vas a mover.'; return; }
      if (!wa) { err.textContent = 'Este negocio no tiene WhatsApp registrado.'; return; }
      const msg = `Hola 👋, quiero cotizar un flete:\n📍 Desde: ${g('wf-o')}\n📍 Hasta: ${g('wf-d')}\n📦 Carga: ${g('wf-c')}${g('wf-f') ? '\n📅 Fecha: ' + fechaLarga(g('wf-f')) : ''}${g('wf-n') ? '\n👤 ' + g('wf-n') : ''}`;
      if (PREVIEW) { toast('Vista previa: aquí se abriría WhatsApp con la cotización.'); return; }
      window.open(`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
    };
  }

  // ---------- mi cita ----------
  async function miCita(token) {
    aplicarDiseno('moderna');
    app.innerHTML = '<div class="w-mensaje"><div class="w-cargando">Buscando tu cita…</div></div>';
    try {
      const { data, error } = await cliente().rpc('web360_mi_cita', { p_token: token });
      if (error) throw error;
      if (!data) { mensaje('No encontramos esa cita', 'Revisa el enlace o escríbele al negocio.'); return; }
      try { const pub = await cliente().rpc('web360_publico', { p_slug: data.slug }); if (pub.data) aplicarDiseno(pub.data.plantilla); } catch (_) {}
      const est = { reservada: ['🕐', 'Por confirmar'], confirmada: ['✅', 'Confirmada'], en_atencion: ['💈', 'En atención'], completada: ['🎉', 'Atendida'], no_asistio: ['⚠️', 'No asististe'], cancelada: ['❌', 'Cancelada'] }[data.estado] || ['•', data.estado];
      const wa = telWa(data.whatsapp);
      app.innerHTML = `<div class="w-mensaje"><div class="w-card" style="text-align:left;justify-items:stretch">
        <div style="font-size:14px;color:var(--suave)">Tu cita en</div><h1 class="w-tit" style="font-size:30px">${esc(data.negocio)}</h1>
        <div class="w-resumen"><b>${esc((data.servicios || []).join(' + '))}</b><span>📅 ${esc(fechaLarga(data.fecha))}${data.hora ? ' · ' + esc(data.hora) : ''}</span>${data.profesional ? `<span>👤 ${esc(data.profesional)}</span>` : ''}<span>${est[0]} ${esc(est[1])}</span></div>
        ${data.puede_cancelar ? '<button type="button" class="w-btn w-btn-sec" id="w-cancelar" style="color:#dc2626">Cancelar mi cita</button>' : ''}
        ${wa ? `<a class="w-btn w-btn-wa" href="https://wa.me/${wa}" target="_blank" rel="noopener">💬 Escribir al negocio</a>` : ''}
        <a class="w-btn w-btn-pri" href="/web/${esc(data.slug)}">Ir a la página</a><div class="w-error" id="w-err" role="alert"></div></div></div>`;
      const c = document.getElementById('w-cancelar');
      if (c) c.onclick = async () => {
        if (!confirm('¿Seguro que quieres cancelar tu cita?')) return;
        c.disabled = true; c.textContent = 'Cancelando…';
        try { const r = await cliente().rpc('web360_cancelar', { p_token: token }); if (r.error) throw r.error; toast('Tu cita fue cancelada'); miCita(token); }
        catch (e) { document.getElementById('w-err').textContent = msgErr(e); c.disabled = false; c.textContent = 'Cancelar mi cita'; }
      };
    } catch (e) { mensaje('No pudimos abrir tu cita', msgErr(e)); }
  }
  function mensaje(t, m) {
    if (!document.documentElement.style.getPropertyValue('--fondo')) aplicarDiseno('moderna');
    document.title = t;
    app.innerHTML = `<div class="w-mensaje"><div class="w-card"><div style="font-size:44px">🌐</div><h1 class="w-tit" style="font-size:26px">${esc(t)}</h1><p class="w-suave" style="margin:0">${esc(m)}</p>
      <a class="w-btn w-btn-pri" href="https://negocio360oficial.com">Ir a Negocio360</a></div></div>`;
  }

  // ---------- arranque ----------
  async function iniciar() {
    if (PREVIEW) {
      aplicarDiseno('moderna');
      app.innerHTML = '<div class="w-mensaje"><div class="w-cargando">Preparando vista previa…</div></div>';
      window.addEventListener('message', ev => {
        if (ev.origin !== location.origin || !ev.data || ev.data.tipo !== 'web360-preview') return;
        const y = window.scrollY; Object.assign(R, { paso: R.paso || 1 }); pintar(ev.data.datos); window.scrollTo(0, y);
      });
      try { window.parent.postMessage({ tipo: 'web360-listo' }, location.origin); } catch (_) {}
      return;
    }
    const token = qs.get('cita');
    if (token && /^[0-9a-f-]{36}$/i.test(token)) return miCita(token);
    const te = qs.get('estadia');
    if (te && /^[0-9a-f-]{36}$/i.test(te)) return miEstadia(te);
    const tp = qs.get('pedido');
    if (tp && /^[0-9a-f-]{36}$/i.test(tp)) return miPedido(tp);
    const slug = slugActual();
    if (!slug) return mensaje('Página no encontrada', 'La dirección no existe.');
    aplicarDiseno('moderna');
    app.innerHTML = '<div class="w-mensaje"><div class="w-cargando">Cargando…</div></div>';
    try {
      const { data, error } = await cliente().rpc('web360_publico', { p_slug: slug });
      if (error) throw error;
      if (!data) return mensaje('Esta página no está disponible', 'Puede que aún no esté publicada o que la dirección haya cambiado.');
      pintar(data);
      if (location.hash) { const t = document.querySelector(location.hash); if (t) setTimeout(() => t.scrollIntoView(), 60); }
    } catch (e) { mensaje('No pudimos cargar la página', msgErr(e)); }
  }
  window.Web360 = { pintar, aplicarDiseno };
  iniciar();
})();
