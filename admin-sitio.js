/* ============================================================
   ADMIN-SITIO.JS — Negocio360 · Panel de administración
   Sección "Página pública": editar TODO lo que se ve en index.html
   (textos, planes, precios, funciones, preguntas, pie de página...),
   con vista previa en vivo, sin tocar código.
   - Lo publicado vive en la tabla sitio_publico (lectura pública).
   - Publicar: RPC sitio_publico_guardar (solo administrador activo),
     con candado de versión y copia de la versión anterior.
   - Los cambios sin publicar se guardan solos en este navegador
     (no se pierden si se cierra la pestaña).
   ============================================================ */
(function () {
  'use strict';
  const PAGINA = 'index';
  const LS_BORRADOR = 'n360_sitio_borrador_admin';   // { base, contenido }
  const LS_PREVIA = 'n360_sitio_borrador';            // lo que lee index.html?vista=borrador
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clon = o => JSON.parse(JSON.stringify(o));
  const DEF = () => clon(window.N360_SITIO_DEFAULT || {});
  const toast = (m, t) => { try { if (typeof window.toast === 'function') window.toast(m, '', t || 'success'); else alert(m); } catch (_) { alert(m); } };

  /* ---------- esquema del editor ---------- */
  const F = {
    t: (k, l, extra) => Object.assign({ k, l, tipo: 'texto' }, extra || {}),
    a: (k, l, extra) => Object.assign({ k, l, tipo: 'area' }, extra || {}),
    u: (k, l, extra) => Object.assign({ k, l, tipo: 'enlace' }, extra || {}),
    s: (k, l, extra) => Object.assign({ k, l, tipo: 'si' }, extra || {}),
    lista: (k, l, campos, extra) => Object.assign({ k, l, tipo: 'lista', campos }, extra || {}),
  };
  const AY_RES = 'Escribe *palabras* entre asteriscos para resaltarlas con el color de la marca.';
  const AY_URL = 'Página del sistema (register.html), sección (#planes), enlace web (https://…) o "whatsapp".';
  const CAB = [F.s('visible', 'Mostrar esta sección'), F.t('menu', 'Nombre en el menú de arriba', { ayuda: 'Déjalo vacío para que no aparezca en el menú.' }), F.t('etiqueta', 'Etiqueta pequeña (arriba del título)'), F.a('titulo', 'Título', { ayuda: AY_RES, filas: 2 }), F.a('subtitulo', 'Subtítulo', { filas: 2 })];

  const SECCIONES = {
    hero: { nombre: 'Portada (inicio)', ico: '🏠', campos: [
      F.s('visible', 'Mostrar esta sección'), F.t('insignia', 'Insignia (texto pequeño arriba)'),
      F.a('titulo', 'Título grande', { ayuda: AY_RES + ' Un salto de línea aquí = salto de línea en la página.', filas: 3 }),
      F.a('subtitulo', 'Subtítulo', { filas: 3 }),
      F.t('boton1_texto', 'Botón principal — texto'), F.u('boton1_enlace', 'Botón principal — enlace'),
      F.t('boton2_texto', 'Botón secundario — texto'), F.u('boton2_enlace', 'Botón secundario — enlace'),
      F.lista('puntos', 'Puntos con ✓ debajo de los botones', [F.t('texto', 'Texto')], { nuevo: { texto: '' }, resumen: 'texto' }),
      F.u('imagen', 'Imagen de la derecha (opcional)', { ayuda: 'Enlace a una imagen (https://… o img/archivo.png). Vacío = se muestra la vista animada del sistema.' }),
    ] },
    cifras: { nombre: 'Cifras', ico: '🔢', campos: [
      F.s('visible', 'Mostrar esta sección'),
      F.lista('items', 'Cifras', [F.t('valor', 'Valor (grande)'), F.t('texto', 'Texto')], { nuevo: { valor: '', texto: '' }, resumen: 'valor' }),
    ] },
    funciones: { nombre: 'Funciones', ico: '⚡', campos: CAB.concat([
      F.lista('items', 'Tarjetas de funciones', [F.t('icono', 'Ícono (emoji)', { corto: true }), F.t('titulo', 'Título'), F.a('texto', 'Descripción', { filas: 3 })], { nuevo: { icono: '✨', titulo: '', texto: '' }, resumen: 'titulo' }),
    ]) },
    negocios: { nombre: 'Tipos de negocio', ico: '🏪', campos: CAB.concat([
      F.lista('items', 'Tipos de negocio', [F.t('icono', 'Ícono (emoji)', { corto: true }), F.t('nombre', 'Nombre'), F.t('texto', 'Descripción corta')], { nuevo: { icono: '🏪', nombre: '', texto: '' }, resumen: 'nombre' }),
    ]) },
    pasos: { nombre: 'Primeros pasos', ico: '🪜', campos: CAB.concat([
      F.lista('items', 'Pasos (se numeran solos)', [F.t('titulo', 'Título'), F.a('texto', 'Descripción', { filas: 2 })], { nuevo: { titulo: '', texto: '' }, resumen: 'titulo' }),
    ]) },
    planes: { nombre: 'Planes y precios', ico: '💳', campos: CAB.concat([
      F.t('moneda', 'Moneda que se muestra antes del precio', { ayuda: 'Ejemplo: US$, C$ o $' }),
      F.a('nota', 'Nota debajo de los planes', { filas: 2 }),
      F.lista('items', 'Planes', [
        F.t('nombre', 'Nombre del plan'), F.t('precio', 'Precio', { ayuda: 'Solo el número (5, 10, 20). También puedes escribir un texto como "A consultar".', corto: true }),
        F.t('periodo', 'Período', { ayuda: 'Ejemplo: /mes, /año', corto: true }), F.a('descripcion', 'Descripción corta', { filas: 2 }),
        F.s('destacado', 'Plan destacado (borde de color y más grande)'), F.t('insignia', 'Insignia', { ayuda: 'Ejemplo: Más elegido. Vacío = sin insignia.' }),
        F.t('boton_texto', 'Botón — texto'), F.u('boton_enlace', 'Botón — enlace'),
        F.t('incluye_titulo', 'Título de la lista', { ayuda: 'Ejemplo: Incluye: / Todo lo del Básico, más:' }),
        F.lista('caracteristicas', 'Qué incluye', [F.t('texto', 'Característica'), F.s('incluido', 'Incluido')], { nuevo: { texto: '', incluido: true }, resumen: 'texto', compacta: true }),
      ], { nuevo: { nombre: 'Nuevo plan', precio: '0', periodo: '/mes', descripcion: '', destacado: false, insignia: '', incluye_titulo: 'Incluye:', caracteristicas: [], boton_texto: 'Comenzar', boton_enlace: 'register.html' }, resumen: p => `${p.nombre || 'Plan'} · ${p.precio || ''}${p.periodo || ''}${p.destacado ? ' ★' : ''}` }),
    ]) },
    demo: { nombre: 'Video demo', ico: '🎬', campos: CAB.concat([
      F.t('youtube', 'Video de YouTube', { ayuda: 'Pega el enlace del video. Si está vacío, la sección no se muestra.' }),
    ]) },
    apps: { nombre: 'Apps', ico: '📱', campos: CAB.concat([
      F.lista('items', 'Apps', [F.t('icono', 'Ícono (emoji)', { corto: true }), F.t('titulo', 'Título'), F.a('texto', 'Descripción', { filas: 2 }), F.t('boton_texto', 'Botón — texto'), F.u('enlace', 'Enlace de descarga'), F.t('nota', 'Nota pequeña')], { nuevo: { icono: '📱', titulo: '', texto: '', boton_texto: 'Descargar', enlace: '', nota: '' }, resumen: 'titulo' }),
    ]) },
    testimonios: { nombre: 'Testimonios', ico: '💬', aviso: 'Agrega solo opiniones reales de tus clientes, con su permiso.', campos: CAB.concat([
      F.lista('items', 'Testimonios', [F.t('nombre', 'Nombre del cliente'), F.t('negocio', 'Negocio'), F.a('texto', 'Lo que dijo', { filas: 3 })], { nuevo: { nombre: '', negocio: '', texto: '' }, resumen: 'nombre' }),
    ]) },
    faq: { nombre: 'Preguntas frecuentes', ico: '❓', campos: CAB.concat([
      F.lista('items', 'Preguntas', [F.t('pregunta', 'Pregunta'), F.a('respuesta', 'Respuesta', { filas: 3 })], { nuevo: { pregunta: '', respuesta: '' }, resumen: 'pregunta' }),
    ]) },
    cta: { nombre: 'Llamado final', ico: '📣', campos: [
      F.s('visible', 'Mostrar esta sección'), F.a('titulo', 'Título', { ayuda: AY_RES, filas: 2 }), F.a('subtitulo', 'Subtítulo', { filas: 2 }),
      F.t('boton1_texto', 'Botón — texto'), F.u('boton1_enlace', 'Botón — enlace'),
      F.s('mostrar_whatsapp', 'Mostrar botón de WhatsApp'), F.t('whatsapp_texto', 'Texto del botón de WhatsApp'),
    ] },
  };
  const LIBRE = { nombre: 'Sección personalizada', ico: '🧩', campos: CAB.concat([
    F.s('fondo_alterno', 'Fondo gris (para separar de la sección anterior)'),
    F.a('texto', 'Texto (opcional)', { filas: 4 }),
    F.lista('items', 'Tarjetas (opcional)', [F.t('icono', 'Ícono (emoji)', { corto: true }), F.t('titulo', 'Título'), F.a('texto', 'Descripción', { filas: 3 })], { nuevo: { icono: '✨', titulo: '', texto: '' }, resumen: 'titulo' }),
    F.t('boton_texto', 'Botón — texto (opcional)'), F.u('boton_enlace', 'Botón — enlace'),
  ]) };
  const GENERAL = { nombre: 'Datos generales', ico: '⚙️', campos: [
    F.t('marca', 'Nombre de la marca'),
    F.t('whatsapp', 'WhatsApp (con código de país, solo números)', { ayuda: 'Ejemplo: 50581294177. Se usa en todos los botones de WhatsApp.' }),
    F.t('whatsapp_mensaje', 'Mensaje que se escribe solo al abrir WhatsApp'),
    F.s('boton_whatsapp_flotante', 'Botón flotante de WhatsApp (esquina inferior)'),
    F.t('correo', 'Correo de contacto'), F.t('ubicacion', 'Ubicación'),
    F.s('anuncio_activo', 'Mostrar barra de anuncio arriba de todo'), F.t('anuncio_texto', 'Texto del anuncio'), F.u('anuncio_enlace', 'Enlace del anuncio (opcional)'),
    F.t('seo_titulo', 'Título en Google y en la pestaña del navegador'), F.a('seo_descripcion', 'Descripción en Google', { filas: 3, ayuda: 'Ideal entre 120 y 160 caracteres.' }),
  ] };
  const REDES = ['Facebook', 'Instagram', 'TikTok', 'YouTube', 'LinkedIn', 'X'];
  const PIE = { nombre: 'Pie de página', ico: '🔻', campos: [
    F.a('descripcion', 'Descripción debajo del logo', { filas: 2 }),
    F.lista('columnas', 'Columnas de enlaces', [F.t('titulo', 'Título de la columna'), F.lista('enlaces', 'Enlaces', [F.t('texto', 'Texto'), F.u('enlace', 'Enlace')], { nuevo: { texto: '', enlace: '' }, resumen: 'texto', compacta: true })], { nuevo: { titulo: 'Nueva columna', enlaces: [] }, resumen: 'titulo' }),
    F.lista('redes', 'Redes sociales', [{ k: 'red', l: 'Red', tipo: 'opcion', opciones: REDES }, F.u('enlace', 'Enlace al perfil', { ayuda: 'Vacío = no se muestra.' })], { nuevo: { red: 'Facebook', enlace: '' }, resumen: 'red', compacta: true }),
    F.lista('legal', 'Enlaces legales (abajo)', [F.t('texto', 'Texto'), F.u('enlace', 'Enlace')], { nuevo: { texto: '', enlace: '' }, resumen: 'texto', compacta: true }),
    F.t('copyright', 'Texto de derechos', { ayuda: '{año} se cambia solo por el año actual.' }),
  ] };

  /* ---------- estado ---------- */
  const E = { cargado: false, borrador: null, publicado: null, version: 0, actualizado: null, por: null, tab: 'general', abiertos: {}, vista: 'escritorio', previaLista: false, tPrevia: null, guardando: false };

  const ruta = (o, p) => p.reduce((a, k) => (a == null ? undefined : a[k]), o);
  function poner(o, p, v) { let a = o; for (let i = 0; i < p.length - 1; i++) { if (a[p[i]] == null) a[p[i]] = typeof p[i + 1] === 'number' ? [] : {}; a = a[p[i]]; } a[p[p.length - 1]] = v; }
  function mezclar(base, dato) {
    if (Array.isArray(base) || Array.isArray(dato)) return Array.isArray(dato) ? dato : base;
    if (base && typeof base === 'object') { const r = {}, d = dato && typeof dato === 'object' ? dato : {}; Object.keys(base).forEach(k => { r[k] = mezclar(base[k], d[k]); }); Object.keys(d).forEach(k => { if (!(k in r)) r[k] = d[k]; }); return r; }
    return dato === undefined ? base : dato;
  }
  const hayCambios = () => JSON.stringify(E.borrador) !== JSON.stringify(E.publicado || null);
  const nombreSec = k => (SECCIONES[k] || (/^libre_/.test(k) ? LIBRE : null) || { nombre: k }).nombre;
  const defSec = k => SECCIONES[k] || (/^libre_/.test(k) ? LIBRE : null);

  /* ---------- carga ---------- */
  async function cargar() {
    const raiz = $('sp-app'); if (!raiz) return;
    if (!E.cargado) raiz.innerHTML = '<div class="sp-cargando"><i></i> Cargando la página pública…</div>';
    let fila = null;
    try {
      const { data, error } = await sb.from('sitio_publico').select('contenido, version, actualizado_en, actualizado_por').eq('id', PAGINA).maybeSingle();
      if (error) throw error; fila = data;
    } catch (e) {
      raiz.innerHTML = `<div class="sp-error">No se pudo leer la página pública: ${esc(e.message || e)}. <button class="btn-icon btn-primary btn-sm" onclick="AdminSitio.cargar()">Reintentar</button></div>`;
      return;
    }
    E.publicado = fila && fila.contenido ? mezclar(DEF(), fila.contenido) : null;
    E.version = fila ? fila.version : 0;
    E.actualizado = fila ? fila.actualizado_en : null;
    E.por = fila ? fila.actualizado_por : null;
    if (!E.cargado || !hayCambios()) E.borrador = clon(E.publicado || DEF());
    // ¿Cambios sin publicar guardados en este navegador?
    let local = null; try { local = JSON.parse(localStorage.getItem(LS_BORRADOR) || 'null'); } catch (_) {}
    E.recuperable = null;
    if (local && local.contenido && JSON.stringify(local.contenido) !== JSON.stringify(E.borrador)) E.recuperable = local;
    E.cargado = true;
    dibujar();
  }

  /* ---------- dibujar ---------- */
  function estadoHtml() {
    const cambios = hayCambios();
    const fecha = E.actualizado ? new Date(E.actualizado).toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    if (!E.version) return JSON.stringify(E.borrador) !== JSON.stringify(DEF()) ? `<span class="sp-estado sp-pend">● Cambios sin publicar · la página aún muestra el contenido de fábrica</span>` : `<span class="sp-estado sp-nuevo">● Nunca publicada — la página muestra el contenido de fábrica</span>`;
    return cambios ? `<span class="sp-estado sp-pend">● Cambios sin publicar</span>` : `<span class="sp-estado sp-ok">● Publicada · versión ${E.version}${fecha ? ' · ' + esc(fecha) : ''}${E.por ? ' · ' + esc(E.por) : ''}</span>`;
  }
  function pestañas() {
    const fijas = [['general', GENERAL.ico, GENERAL.nombre], ['orden', '🧭', 'Orden y secciones']];
    const secs = (E.borrador.orden || []).map(k => [k, (defSec(k) || {}).ico || '📄', (E.borrador.secciones[k] && /^libre_/.test(k) ? (E.borrador.secciones[k].menu || E.borrador.secciones[k].titulo || '').replace(/\*/g, '') : '') || nombreSec(k), E.borrador.secciones[k] && !E.borrador.secciones[k].visible]);
    const fin = [['pie', PIE.ico, PIE.nombre]];
    const b = ([k, i, n, oculto]) => `<button type="button" class="sp-tab${E.tab === k ? ' act' : ''}" data-sp-tab="${esc(k)}"><span>${esc(i)}</span><b>${esc(n)}</b>${oculto ? '<em title="Oculta">oculta</em>' : ''}</button>`;
    return `<div class="sp-tabs-g">${fijas.map(b).join('')}</div><div class="sp-tabs-t">Secciones de la página</div><div class="sp-tabs-g">${secs.map(b).join('')}</div><div class="sp-tabs-g">${fin.map(b).join('')}</div>`;
  }
  function dibujar() {
    const raiz = $('sp-app'); if (!raiz) return;
    raiz.innerHTML = `
      <div class="sp-barra">
        <div class="sp-barra-izq"><div class="page-header" style="margin:0"><h1>Página pública</h1><p>Edita todo lo que ve la gente en negocio360oficial.com: textos, planes, precios, preguntas y más.</p></div><div id="sp-estado">${estadoHtml()}</div></div>
        <div class="sp-barra-der">
          <a class="sp-btn" href="index.html" target="_blank" rel="noopener" title="Abrir la página publicada">↗ Ver página</a>
          <button type="button" class="sp-btn" data-sp="historial">🕘 Historial</button>
          <button type="button" class="sp-btn" data-sp="descartar" ${hayCambios() ? '' : 'disabled'}>Descartar cambios</button>
          <button type="button" class="sp-btn sp-pri" data-sp="publicar" ${hayCambios() ? '' : 'disabled'}>🚀 Publicar</button>
        </div>
      </div>
      ${E.recuperable ? `<div class="sp-recuperar">Tienes cambios sin publicar guardados en este navegador${E.recuperable.guardado ? ' (' + esc(new Date(E.recuperable.guardado).toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' })) + ')' : ''}. <button type="button" class="sp-btn sp-pri" data-sp="recuperar">Recuperarlos</button> <button type="button" class="sp-btn" data-sp="olvidar">Descartarlos</button></div>` : ''}
      <div class="sp-cuerpo sp-v-${E.vista}">
        <nav class="sp-tabs" aria-label="Partes de la página">${pestañas()}</nav>
        <div class="sp-form" id="sp-form">${formulario()}</div>
        <div class="sp-previa">
          <div class="sp-previa-cab"><b>Vista previa en vivo</b><div class="sp-seg"><button type="button" data-sp-vista="escritorio" class="${E.vista === 'escritorio' ? 'act' : ''}">🖥 Escritorio</button><button type="button" data-sp-vista="movil" class="${E.vista === 'movil' ? 'act' : ''}">📱 Celular</button></div></div>
          <div class="sp-marco"><iframe id="sp-iframe" title="Vista previa de la página pública" src="index.html?vista=borrador"></iframe></div>
        </div>
      </div>
      <button type="button" class="sp-ver-previa" data-sp="previa-movil">👁 Vista previa</button>`;
    E.previaLista = false;
    guardarLocalPrevia();
    ajustarMarco();
  }
  // La vista previa se dibuja al tamaño real (1280 px escritorio / 390 px celular) y se escala para caber.
  function ajustarMarco() {
    const m = document.querySelector('.sp-marco'), fr = $('sp-iframe'); if (!m || !fr) return;
    const W = E.vista === 'movil' ? 390 : 1280, w = m.clientWidth, h = m.clientHeight;
    if (!w || !h) return;
    const k = Math.min(1, w / W);
    fr.style.width = W + 'px'; fr.style.height = Math.round(h / k) + 'px';
    fr.style.transform = 'scale(' + k + ')';
    fr.style.left = Math.max(0, Math.round((w - W * k) / 2)) + 'px';
  }
  if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver(() => ajustarMarco()); const vigilar = () => { const m = document.querySelector('.sp-marco'); if (m && !m.__ro) { m.__ro = 1; ro.observe(m); } }; setInterval(vigilar, 1000); }
  window.addEventListener('resize', () => ajustarMarco());

  function formulario() {
    const B = E.borrador;
    if (E.tab === 'general') return cabForm(GENERAL.nombre, 'Datos que se usan en toda la página.') + campos(GENERAL.campos, ['general']);
    if (E.tab === 'pie') return cabForm(PIE.nombre, 'Lo que aparece al final de la página.') + campos(PIE.campos, ['pie']);
    if (E.tab === 'orden') return formOrden();
    const d = defSec(E.tab), s = B.secciones[E.tab];
    if (!d || !s) { E.tab = 'general'; return formulario(); }
    return cabForm(d.nombre, d.aviso || '', /^libre_/.test(E.tab)) + campos(d.campos, ['secciones', E.tab]);
  }
  const cabForm = (t, sub, borrable) => `<div class="sp-form-cab"><div><h2>${esc(t)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${borrable ? '<button type="button" class="sp-btn sp-peligro" data-sp="borrar-seccion">🗑 Eliminar sección</button>' : ''}</div>`;

  function formOrden() {
    const B = E.borrador;
    const filas = (B.orden || []).map((k, i, a) => {
      const s = B.secciones[k] || {};
      return `<div class="sp-orden-fila${s.visible ? '' : ' oculta'}">
        <span class="sp-orden-n">${i + 1}</span><span class="sp-orden-ico">${esc((defSec(k) || {}).ico || '📄')}</span>
        <b>${esc(/^libre_/.test(k) ? ((s.menu || s.titulo || '').replace(/\*/g, '') || 'Sección personalizada') : nombreSec(k))}</b>
        <label class="sp-sw" title="Mostrar u ocultar"><input type="checkbox" data-sp-vis="${esc(k)}" ${s.visible ? 'checked' : ''}><span></span></label>
        <button type="button" class="sp-mini" data-sp-mover="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Subir">▲</button>
        <button type="button" class="sp-mini" data-sp-mover="${i}" data-dir="1" ${i === a.length - 1 ? 'disabled' : ''} aria-label="Bajar">▼</button>
        <button type="button" class="sp-mini sp-mini-txt" data-sp-tab="${esc(k)}">Editar</button>
      </div>`;
    }).join('');
    return cabForm('Orden y secciones', 'Cambia el orden de las secciones, ocúltalas o agrega secciones nuevas.') +
      `<div class="sp-orden">${filas}</div>
       <button type="button" class="sp-btn sp-agregar" data-sp="nueva-seccion">＋ Agregar sección personalizada</button>
       <div class="sp-zona">
         <h3>Restablecer</h3><p>Vuelve a poner todo el contenido de fábrica en el editor. No se publica hasta que presiones Publicar.</p>
         <button type="button" class="sp-btn sp-peligro" data-sp="fabrica">Restablecer contenido de fábrica</button>
       </div>`;
  }

  function campos(lista, base) { return lista.map(c => campo(c, base.concat(c.k))).join(''); }
  function campo(c, p) {
    const v = ruta(E.borrador, p);
    const dp = esc(JSON.stringify(p));
    const ay = c.ayuda ? `<small class="sp-ayuda">${esc(c.ayuda)}</small>` : (c.tipo === 'enlace' ? `<small class="sp-ayuda">${esc(AY_URL)}</small>` : '');
    if (c.tipo === 'si') return `<label class="sp-campo sp-campo-si"><span class="sp-sw"><input type="checkbox" data-sp-p="${dp}" ${v ? 'checked' : ''}><span></span></span><span>${esc(c.l)}</span></label>`;
    if (c.tipo === 'area') return `<label class="sp-campo"><span class="sp-lbl">${esc(c.l)}</span><textarea data-sp-p="${dp}" rows="${c.filas || 3}">${esc(v)}</textarea>${ay}</label>`;
    if (c.tipo === 'opcion') return `<label class="sp-campo"><span class="sp-lbl">${esc(c.l)}</span><select data-sp-p="${dp}">${c.opciones.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    if (c.tipo === 'lista') return listaHtml(c, p, Array.isArray(v) ? v : []);
    return `<label class="sp-campo${c.corto ? ' sp-corto' : ''}"><span class="sp-lbl">${esc(c.l)}</span><input type="text" data-sp-p="${dp}" value="${esc(v)}"${c.tipo === 'enlace' ? ' spellcheck="false" inputmode="url" data-sp-url="1"' : ''}>${ay}</label>`;
  }
  function resumen(c, it, i) {
    const r = typeof c.resumen === 'function' ? c.resumen(it) : (it && it[c.resumen]);
    return String(r || '').replace(/\*/g, '').trim() || `Elemento ${i + 1}`;
  }
  function listaHtml(c, p, arr) {
    const clave = JSON.stringify(p);
    const items = arr.map((it, i) => {
      const pi = p.concat(i), k = JSON.stringify(pi), ab = E.abiertos[k] || (c.compacta && arr.length <= 0);
      const dpi = esc(JSON.stringify(pi));
      return `<div class="sp-item${ab ? ' ab' : ''}${c.compacta ? ' compacta' : ''}">
        <div class="sp-item-cab">
          <button type="button" class="sp-item-tit" data-sp-abrir="${dpi}"><span class="sp-car">▸</span>${c.compacta && c.campos.length <= 2 ? '' : `<span class="sp-item-n">${i + 1}</span>`}${c.compacta && c.campos.length <= 2 ? '' : esc(resumen(c, it, i))}</button>
          ${c.compacta && c.campos.length <= 2 ? `<div class="sp-item-inline">${c.campos.map(sc => campo(sc, pi.concat(sc.k))).join('')}</div>` : ''}
          <div class="sp-item-acc">
            <button type="button" class="sp-mini" data-sp-li="subir" data-sp-lp="${dpi}" ${i === 0 ? 'disabled' : ''} aria-label="Subir">▲</button>
            <button type="button" class="sp-mini" data-sp-li="bajar" data-sp-lp="${dpi}" ${i === arr.length - 1 ? 'disabled' : ''} aria-label="Bajar">▼</button>
            <button type="button" class="sp-mini" data-sp-li="duplicar" data-sp-lp="${dpi}" title="Duplicar" aria-label="Duplicar">⧉</button>
            <button type="button" class="sp-mini sp-mini-x" data-sp-li="quitar" data-sp-lp="${dpi}" title="Quitar" aria-label="Quitar">✕</button>
          </div>
        </div>
        ${c.compacta && c.campos.length <= 2 ? '' : `<div class="sp-item-cuerpo">${c.campos.map(sc => campo(sc, pi.concat(sc.k))).join('')}</div>`}
      </div>`;
    }).join('');
    return `<div class="sp-lista" data-sp-lista="${esc(clave)}"><div class="sp-lista-cab"><span class="sp-lbl">${esc(c.l)}</span><span class="sp-cuenta">${arr.length}</span></div>
      ${items || '<div class="sp-vacia">Todavía no hay elementos.</div>'}
      <button type="button" class="sp-btn sp-agregar" data-sp-agregar="${esc(clave)}">＋ Agregar</button></div>`;
  }
  // Busca la definición de una lista por su ruta (para saber qué elemento nuevo crear)
  function defLista(p) {
    let defs;
    if (p[0] === 'general') defs = GENERAL.campos; else if (p[0] === 'pie') defs = PIE.campos; else defs = (defSec(p[1]) || {}).campos;
    let i = p[0] === 'secciones' ? 2 : 1, c = null;
    while (i < p.length) {
      c = (defs || []).find(x => x.k === p[i]); if (!c) return null;
      i++;
      if (i < p.length && typeof p[i] === 'number') { defs = c.campos; i++; }
    }
    return c;
  }

  /* ---------- cambios ---------- */
  function cambiado(redibujarForm) {
    if (redibujarForm) { const f = $('sp-form'); if (f) { const y = f.scrollTop; f.innerHTML = formulario(); f.scrollTop = y; } }
    const st = $('sp-estado'); if (st) st.innerHTML = estadoHtml();
    document.querySelectorAll('[data-sp="publicar"],[data-sp="descartar"]').forEach(b => { b.disabled = !hayCambios(); });
    try { if (hayCambios()) localStorage.setItem(LS_BORRADOR, JSON.stringify({ base: E.version, guardado: Date.now(), contenido: E.borrador })); else localStorage.removeItem(LS_BORRADOR); } catch (_) {}
    clearTimeout(E.tPrevia); E.tPrevia = setTimeout(enviarPrevia, 250);
  }
  function guardarLocalPrevia() { try { localStorage.setItem(LS_PREVIA, JSON.stringify(E.borrador)); } catch (_) {} }
  function enviarPrevia() {
    guardarLocalPrevia();
    const fr = $('sp-iframe'); if (!fr || !fr.contentWindow) return;
    try { fr.contentWindow.postMessage({ tipo: 'n360-sitio', contenido: E.borrador }, location.origin); } catch (_) {}
  }
  function irPrevia(tab) {
    const id = { hero: 'inicio', cta: 'contacto', general: 'inicio', orden: null, pie: 'pie' }[tab] !== undefined ? { hero: 'inicio', cta: 'contacto', general: 'inicio', orden: null, pie: 'pie' }[tab] : tab;
    const fr = $('sp-iframe'); if (!id || !fr || !fr.contentWindow) return;
    try { fr.contentWindow.postMessage({ tipo: 'n360-sitio-ir', id }, location.origin); } catch (_) {}
  }

  function moverEn(arr, i, dir) { const j = i + dir; if (j < 0 || j >= arr.length) return; const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }

  function alClic(e) {
    const t = e.target.closest('button, a'); if (!t || !$('sp-app').contains(t)) return;
    if (t.dataset.spTab) { E.tab = t.dataset.spTab; dibujarSinPrevia(); irPrevia(E.tab); return; }
    if (t.dataset.spVista) { E.vista = t.dataset.spVista; const c = document.querySelector('.sp-cuerpo'); if (c) c.className = 'sp-cuerpo sp-v-' + E.vista; document.querySelectorAll('[data-sp-vista]').forEach(b => b.classList.toggle('act', b.dataset.spVista === E.vista)); ajustarMarco(); return; }
    if (t.dataset.spAbrir) { const k = JSON.stringify(JSON.parse(t.dataset.spAbrir)); E.abiertos[k] = !E.abiertos[k]; t.closest('.sp-item').classList.toggle('ab', !!E.abiertos[k]); return; }
    if (t.dataset.spAgregar) {
      const p = JSON.parse(t.dataset.spAgregar), c = defLista(p); let arr = ruta(E.borrador, p);
      if (!Array.isArray(arr)) { arr = []; poner(E.borrador, p, arr); }
      arr.push(clon(c && c.nuevo ? c.nuevo : {}));
      E.abiertos[JSON.stringify(p.concat(arr.length - 1))] = true;
      cambiado(true); return;
    }
    if (t.dataset.spLi) {
      const pi = JSON.parse(t.dataset.spLp), i = pi[pi.length - 1], arr = ruta(E.borrador, pi.slice(0, -1));
      if (!Array.isArray(arr)) return;
      if (t.dataset.spLi === 'subir') moverEn(arr, i, -1);
      else if (t.dataset.spLi === 'bajar') moverEn(arr, i, 1);
      else if (t.dataset.spLi === 'duplicar') { arr.splice(i + 1, 0, clon(arr[i])); }
      else if (t.dataset.spLi === 'quitar') { if (!confirm('¿Quitar este elemento?')) return; arr.splice(i, 1); }
      E.abiertos = {}; cambiado(true); return;
    }
    if (t.dataset.spMover !== undefined) { moverEn(E.borrador.orden, Number(t.dataset.spMover), Number(t.dataset.dir)); cambiado(true); actualizarTabs(); return; }
    const a = t.dataset.sp; if (!a) return;
    if (a === 'publicar') return publicar();
    if (a === 'descartar') { if (!confirm('¿Descartar todos los cambios sin publicar y volver a lo que está publicado?')) return; E.borrador = clon(E.publicado || DEF()); E.abiertos = {}; try { localStorage.removeItem(LS_BORRADOR); } catch (_) {} dibujar(); return; }
    if (a === 'recuperar') { E.borrador = mezclar(DEF(), E.recuperable.contenido); const v = E.recuperable.base; E.recuperable = null; dibujar(); cambiado(false); if (v !== E.version) toast('Ojo: esos cambios se hicieron sobre otra versión publicada. Revísalos antes de publicar.', 'warning'); return; }
    if (a === 'olvidar') { E.recuperable = null; try { localStorage.removeItem(LS_BORRADOR); } catch (_) {} dibujar(); return; }
    if (a === 'historial') return historial();
    if (a === 'fabrica') { if (!confirm('¿Poner el contenido de fábrica en el editor? Podrás revisarlo antes de publicar.')) return; E.borrador = DEF(); E.abiertos = {}; dibujar(); cambiado(false); return; }
    if (a === 'nueva-seccion') {
      const k = 'libre_' + Date.now().toString(36);
      E.borrador.secciones[k] = { visible: true, menu: '', etiqueta: '', titulo: 'Nueva sección', subtitulo: '', fondo_alterno: false, texto: '', items: [], boton_texto: '', boton_enlace: '' };
      const o = E.borrador.orden, iCta = o.indexOf('cta'); o.splice(iCta >= 0 ? iCta : o.length, 0, k);
      E.tab = k; dibujarSinPrevia(); cambiado(false); return;
    }
    if (a === 'borrar-seccion') {
      if (!confirm('¿Eliminar esta sección personalizada?')) return;
      delete E.borrador.secciones[E.tab]; E.borrador.orden = E.borrador.orden.filter(x => x !== E.tab); E.tab = 'orden'; dibujarSinPrevia(); cambiado(false); return;
    }
    if (a === 'previa-movil') { document.querySelector('.sp-cuerpo').classList.toggle('previa-abierta'); setTimeout(ajustarMarco, 30); return; }
  }
  function actualizarTabs() { const n = document.querySelector('.sp-tabs'); if (n) n.innerHTML = pestañas(); }
  function dibujarSinPrevia() { actualizarTabs(); const f = $('sp-form'); if (f) { f.innerHTML = formulario(); f.scrollTop = 0; } }

  function alEscribir(e) {
    const el = e.target;
    if (el.dataset.spVis) { E.borrador.secciones[el.dataset.spVis].visible = el.checked; cambiado(false); actualizarTabs(); const f = el.closest('.sp-orden-fila'); if (f) f.classList.toggle('oculta', !el.checked); return; }
    if (!el.dataset.spP) return;
    const p = JSON.parse(el.dataset.spP);
    poner(E.borrador, p, el.type === 'checkbox' ? el.checked : el.value);
    if (el.dataset.spUrl) el.classList.toggle('sp-malo', !!el.value.trim() && !urlValida(el.value));
    // el resumen de la tarjeta (nombre del plan, pregunta...) se actualiza al vuelo
    const it = el.closest('.sp-item'); if (it) { const tit = it.querySelector(':scope > .sp-item-cab > .sp-item-tit'); const lis = el.closest('[data-sp-lista]'); if (tit && lis && tit.childNodes.length > 2) { const pl = JSON.parse(lis.dataset.spLista), c = defLista(pl), idx = p[pl.length]; const obj = ruta(E.borrador, pl.concat(idx)); tit.lastChild.textContent = resumen(c, obj, idx); } }
    if (p[0] === 'secciones' && /^libre_/.test(p[1]) && (p[2] === 'menu' || p[2] === 'titulo')) actualizarTabs();
    cambiado(false);
  }
  function urlValida(u) {
    u = String(u).trim(); if (!u || u === 'whatsapp') return true;
    if (/^(https?:|mailto:|tel:)/i.test(u)) return true;
    if (/^#[\w-]*$/.test(u)) return true;
    return /^[\w./-]+(\.html?)?(\?[\w=&%.-]*)?(#[\w-]*)?$/i.test(u) && !/:/.test(u) && !/^\/\//.test(u);
  }

  /* ---------- revisar antes de publicar ---------- */
  function revisar(C) {
    const avisos = [];
    const enl = [];
    (function rec(o, p) {
      if (Array.isArray(o)) o.forEach((x, i) => rec(x, p.concat(i)));
      else if (o && typeof o === 'object') Object.keys(o).forEach(k => rec(o[k], p.concat(k)));
      else if (typeof o === 'string' && /(enlace|imagen)$/.test(String(p[p.length - 1])) && o.trim() && !urlValida(o)) enl.push(o);
    })(C, []);
    if (enl.length) avisos.push(`${enl.length} enlace(s) no válidos no se mostrarán: ${enl.slice(0, 3).map(x => '"' + x + '"').join(', ')}`);
    const pl = (C.secciones.planes || {}).items || [];
    pl.forEach((p, i) => { if (!String(p.nombre || '').trim()) avisos.push(`El plan ${i + 1} no tiene nombre.`); if (!String(p.precio || '').trim()) avisos.push(`El plan "${p.nombre || i + 1}" no tiene precio.`); });
    if (C.secciones.planes && C.secciones.planes.visible && !pl.length) avisos.push('La sección de planes está visible pero no tiene planes.');
    if (!String(C.general.whatsapp || '').replace(/\D/g, '')) avisos.push('No hay número de WhatsApp: los botones de WhatsApp no se mostrarán.');
    if (!(C.orden || []).some(k => C.secciones[k] && C.secciones[k].visible)) avisos.push('Todas las secciones están ocultas.');
    return avisos;
  }

  async function publicar() {
    if (E.guardando || !hayCambios()) return;
    const avisos = revisar(E.borrador);
    const msg = (avisos.length ? 'Revisa antes de publicar:\n• ' + avisos.join('\n• ') + '\n\n' : '') + '¿Publicar los cambios? Se verán de inmediato en la página pública.';
    if (!confirm(msg)) return;
    E.guardando = true;
    const btn = document.querySelector('[data-sp="publicar"]'); if (btn) { btn.disabled = true; btn.textContent = 'Publicando…'; }
    try {
      const { data, error } = await sb.rpc('sitio_publico_guardar', { p_id: PAGINA, p_contenido: E.borrador, p_version_base: E.version });
      if (error) throw error;
      E.version = data.version; E.actualizado = data.actualizado_en; E.publicado = clon(E.borrador);
      try { localStorage.removeItem(LS_BORRADOR); } catch (_) {}
      toast('✅ Página publicada (versión ' + E.version + ').');
      await cargar();
    } catch (e) {
      const m = String(e.message || e);
      if (/CONFLICTO/.test(m)) alert('No se publicó: alguien más publicó cambios mientras editabas.\n\nTus cambios siguen guardados en este navegador. Recarga la sección, revisa y vuelve a publicar.');
      else toast('No se pudo publicar: ' + m, 'error');
    } finally {
      E.guardando = false;
      const b2 = document.querySelector('[data-sp="publicar"]'); if (b2) { b2.textContent = '🚀 Publicar'; b2.disabled = !hayCambios(); }
    }
  }

  /* ---------- historial ---------- */
  async function historial() {
    let filas = [];
    try { const { data, error } = await sb.rpc('sitio_publico_historial_listar', { p_id: PAGINA }); if (error) throw error; filas = data || []; }
    catch (e) { toast('No se pudo leer el historial: ' + (e.message || e), 'error'); return; }
    const fondo = document.createElement('div');
    fondo.className = 'sp-modal-fondo';
    fondo.innerHTML = `<div class="sp-modal" role="dialog" aria-label="Historial de versiones">
      <div class="sp-modal-cab"><h3>Historial de versiones</h3><button type="button" class="sp-mini" data-cerrar aria-label="Cerrar">✕</button></div>
      <p class="sp-modal-sub">Versión publicada ahora: <b>${E.version || '—'}</b>. Al cargar una versión anterior, se pone en el editor para que la revises; no se publica hasta que presiones Publicar.</p>
      <div class="sp-hist">${filas.length ? filas.map(f => `<div class="sp-hist-fila"><div><b>Versión ${f.version}</b><small>${esc(new Date(f.guardado_en).toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' }))}${f.guardado_por ? ' · ' + esc(f.guardado_por) : ''}</small></div><button type="button" class="sp-btn" data-hist="${f.id}">Cargar en el editor</button></div>`).join('') : '<div class="sp-vacia">Aún no hay versiones anteriores. Cada vez que publiques, la versión anterior se guarda aquí.</div>'}</div>
    </div>`;
    document.body.appendChild(fondo);
    fondo.addEventListener('click', async ev => {
      if (ev.target === fondo || ev.target.closest('[data-cerrar]')) { fondo.remove(); return; }
      const b = ev.target.closest('[data-hist]'); if (!b) return;
      if (hayCambios() && !confirm('Tienes cambios sin publicar. ¿Reemplazarlos por esta versión?')) return;
      b.disabled = true; b.textContent = 'Cargando…';
      try {
        const { data, error } = await sb.rpc('sitio_publico_historial_obtener', { p_hist_id: Number(b.dataset.hist) });
        if (error) throw error; if (!data) throw new Error('Versión no encontrada');
        E.borrador = mezclar(DEF(), data); E.abiertos = {}; fondo.remove(); dibujar(); cambiado(false);
        toast('Versión cargada en el editor. Revisa la vista previa y presiona Publicar para ponerla en línea.', 'info');
      } catch (e) { toast('No se pudo cargar: ' + (e.message || e), 'error'); b.disabled = false; b.textContent = 'Cargar en el editor'; }
    });
  }

  /* ---------- eventos ---------- */
  document.addEventListener('click', e => { if ($('sp-app') && $('sp-app').contains(e.target)) alClic(e); });
  document.addEventListener('input', e => { if ($('sp-app') && $('sp-app').contains(e.target)) alEscribir(e); });
  document.addEventListener('change', e => { if ($('sp-app') && $('sp-app').contains(e.target) && (e.target.type === 'checkbox' || e.target.tagName === 'SELECT')) alEscribir(e); });
  window.addEventListener('message', ev => { if (ev.origin === location.origin && ev.data && ev.data.tipo === 'n360-sitio-lista') { E.previaLista = true; enviarPrevia(); irPrevia(E.tab); } });
  window.addEventListener('beforeunload', ev => { if (E.cargado && hayCambios()) { ev.preventDefault(); ev.returnValue = ''; } });

  window.AdminSitio = { cargar, _estado: E, _revisar: revisar };
})();
