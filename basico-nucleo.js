/* ============================================================
   BASICO-NUCLEO.JS — Negocio360 Básico (plan US$5)
   Sesión, perfiles (dueño + empleados con código), conexión a
   internet, candados contra doble clic y reintentos seguros,
   modales, avisos, navegación y tutorial de inicio.
   Usa los MISMOS datos del sistema completo.
   ============================================================ */
(function () {
  'use strict';
  const URL_SB = 'https://zvlincmqmmoclqhykejv.supabase.co';
  const CLAVE_SB = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
  const sb = window.__n360bSb || window.supabase.createClient(URL_SB, CLAVE_SB);
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

  /* ---------- estado ---------- */
  const B = {
    sb, uid: null, email: '', cfg: {}, plan: 'basico', demo: false,
    perfiles: [], actor: null,            // { id, nombre, tipo: 'admin' | 'restringido' }
    productos: [], metodos: [], vista: 'inicio', online: navigator.onLine !== false,
  };
  const esDueno = () => !B.actor || B.actor.tipo === 'admin';
  /* ---------- permisos por módulo y por acción (los edita el dueño) ---------- */
  const PERMISOS = [
    { g: 'Vender', ico: '🛒', items: [['vender', 'Puede vender (punto de venta)'], ['vender.descuento', 'Hacer descuentos y cambiar precios al vender']] },
    { g: 'Fiado', ico: '📒', items: [['fiado', 'Ver clientes y vender fiado'], ['fiado.abonar', 'Recibir abonos de fiado'], ['fiado.clientes', 'Agregar y editar clientes y su límite de crédito']] },
    { g: 'Inventario', ico: '📦', items: [['inventario', 'Ver el inventario'], ['inv.editar', 'Agregar y editar productos'], ['inv.ajustar', 'Registrar mercadería que entra y corregir existencias']] },
    { g: 'Caja', ico: '💵', items: [['caja', 'Ver la caja'], ['caja.abrir', 'Abrir y cerrar la caja'], ['caja.mov', 'Registrar entradas y salidas de dinero']] },
    { g: 'Reportes', ico: '📊', items: [['reportes', 'Ver reportes de ventas'], ['rep.anular', 'Anular ventas'], ['rep.exportar', 'Descargar Excel e imprimir reportes']] },
    { g: 'Otros', ico: '⚙️', items: [['ver.costos', 'Ver costos y ganancias'], ['configuracion', 'Configurar la impresora de su equipo']] },
  ];
  const PRESETS = {
    solo_vender: { t: 'Solo vender', d: 'Vende y ve el inventario.', p: ['vender', 'inventario'] },
    vendedor: { t: 'Vendedor con caja', d: 'Vende, fía, recibe abonos, abre y cierra la caja.', p: ['vender', 'inventario', 'caja', 'caja.abrir', 'caja.mov', 'fiado', 'fiado.abonar', 'configuracion'] },
    encargado: { t: 'Encargado', d: 'Casi todo, menos ver costos y ganancias.', p: ['vender', 'vender.descuento', 'inventario', 'inv.editar', 'inv.ajustar', 'caja', 'caja.abrir', 'caja.mov', 'fiado', 'fiado.abonar', 'fiado.clientes', 'reportes', 'rep.exportar', 'configuracion'] },
  };
  // Empleados creados antes de los permisos (sin marca 'b2'): conservan lo que ya tenían.
  const PERM_ANTERIOR = ['vender', 'inventario', 'caja', 'caja.abrir', 'caja.mov', 'configuracion'];
  function permisosDe(perfil) {
    if (!perfil || perfil.tipo === 'admin') return null;     // null = todo
    let m = perfil.modulos; if (typeof m === 'string') { try { m = JSON.parse(m); } catch (_) { m = []; } }
    m = Array.isArray(m) ? m : [];
    return new Set(m.includes('b2') ? m : PERM_ANTERIOR);
  }
  function puede(x) {
    if (esDueno()) return true;
    const s = B.actor && B.actor.permisos ? new Set(B.actor.permisos) : new Set(PERM_ANTERIOR);
    return s.has(x);
  }

  /* ---------- formato ---------- */
  function simbolo() { return (B.cfg.moneda === 'USD') ? '$' : 'C$'; }
  function dinero(n) {
    const v = Number(n) || 0;
    return simbolo() + ' ' + v.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function cant(n) { const v = Number(n) || 0; return Number.isInteger(v) ? String(v) : v.toLocaleString('es-NI', { maximumFractionDigits: 3 }); }

  /* ---------- unidades de medida (mismo catálogo y formato que el sistema Clásico) ----------
     Sin unidad (o "unidad") = el producto se vende por unidad, como siempre. */
  const UNIDAD_BASE = { codigo: 'unidad', nombre: 'Unidad', plural: 'Unidades', abreviatura: 'u', tipo: 'conteo', fraccionable: false };
  function unidadDe(p) {
    const cat = window.N360Unidades;
    const cod = p && (p.unidad_codigo || (p.unidad_medida && cat && (cat.porTexto(p.unidad_medida) || {}).codigo));
    const u = cod && cat ? cat.porCodigo(cod) : null;
    return u || UNIDAD_BASE;
  }
  function esPorUnidad(p) { return unidadDe(p).codigo === 'unidad'; }
  // ¿Se vende en partes (1.5 lb, 0.75 m)? Por peso, volumen o medida siempre; si el producto lo marcó, también.
  function seFracciona(p) { const u = unidadDe(p); return u.codigo !== 'unidad' && (u.fraccionable || (p && p.permite_fraccion === true)); }
  // "1.5 lb" · "3" (por unidad, como siempre) · "2 doc"
  function cantU(n, p) { const u = unidadDe(p); return u.codigo === 'unidad' ? cant(n) : `${cant(n)} ${u.abreviatura}`; }
  // "/lb" para precios: C$ 80.00 /lb (vacío si es por unidad)
  function porU(p) { const u = unidadDe(p); return u.codigo === 'unidad' ? '' : `/${u.abreviatura}`; }
  // "libra"/"libras" en minúscula, para los textos ("¿Cuántas libras entraron?")
  function nombreU(p, plural) { const u = unidadDe(p); return String(plural ? u.plural : u.nombre).toLowerCase(); }
  // Cantidades: 3 decimales (0.625 lb), igual que el servidor y el sistema Clásico; por unidad, 2 como antes.
  function rq(n, p) { const v = Number(n) || 0; return seFracciona(p) ? Math.round(v * 1000) / 1000 : r2(v); }
  // Lee "1.5", "1,5", "1/2", "1 1/2", "¾"… Devuelve NaN si no se entiende.
  function leerCant(t) {
    let s = String(t == null ? '' : t).trim().toLowerCase().replace(/¼/g, ' 1/4').replace(/½/g, ' 1/2').replace(/¾/g, ' 3/4').replace(',', '.').replace(/\s+/g, ' ').trim();
    if (s === '') return NaN;
    let m = s.match(/^(\d+(?:\.\d+)?) (\d+)\/(\d+)$/); if (m) return Number(m[3]) > 0 ? Number(m[1]) + Number(m[2]) / Number(m[3]) : NaN;
    m = s.match(/^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/); if (m) return Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : NaN;
    return /^\d*\.?\d+$|^\d+\.$/.test(s) ? Number(s) : NaN;
  }
  function hoyISO() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function fechaCorta(s) { try { return new Date(s).toLocaleDateString('es-NI', { day: 'numeric', month: 'short' }); } catch (_) { return s; } }
  function horaCorta(s) { try { return new Date(s).toLocaleTimeString('es-NI', { hour: 'numeric', minute: '2-digit' }); } catch (_) { return ''; } }
  function iniciales(t) { return String(t || '?').trim().split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase() || '?'; }
  const COLORES = ['#2563eb', '#7c3aed', '#db2777', '#ea580c', '#059669', '#0891b2', '#4f46e5', '#ca8a04', '#dc2626', '#0d9488'];
  function colorDe(t) { let h = 0; for (const c of String(t || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORES[h % COLORES.length]; }
  function fotoHtml(p, cls, estilo) {
    const url = p && p.imagen_url && /^https?:\/\//.test(p.imagen_url) ? p.imagen_url : '';
    return `<div class="${cls || 'foto'}" style="background:${url ? 'var(--sup2)' : colorDe(p && p.nombre)};${estilo || ''}">${url ? `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()">` : esc(iniciales(p && p.nombre))}</div>`;
  }
  function uuid() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
  }

  /* ---------- íconos ---------- */
  const I = {
    inicio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/></svg>',
    vender: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3h2.6l2.4 12.2h11.4l2.2-8.7H6.2"/></svg>',
    inventario: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/></svg>',
    caja: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="13" rx="2.5"/><path d="M2.5 10h19"/><path d="M7 15h3"/></svg>',
    reportes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/></svg>',
    mas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    usuarios: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.7-3.6 3.4-5.5 6.5-5.5s5.8 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.7.8 2.8 2.5 3.2 5.2"/></svg>',
    negocio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5 4.5 4h15L21 9.5"/><path d="M3 9.5c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3"/><path d="M5 12v8h14v-8"/></svg>',
    tutorial: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 19.5V5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2"/><path d="M8 7h6"/></svg>',
    tema: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    salir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17-5-5 5-5"/><path d="M5 12h12"/></svg>',
    cambiar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3l4 4-4 4"/><path d="M3 11V9a2 2 0 0 1 2-2h16"/><path d="M7 21l-4-4 4-4"/><path d="M21 13v2a2 2 0 0 1-2 2H3"/></svg>',
    wa: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 14.4c-.3-.2-1.8-.9-2-1-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.4.2-.6.1-.3-.2-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.5-.5c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.8-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3M12 21.8a9.9 9.9 0 0 1-5-1.4l-.4-.2-3.7 1 1-3.7-.2-.4A9.9 9.9 0 1 1 12 21.8m8.4-18.3A11.8 11.8 0 0 0 .2 11.9c0 2.1.5 4.1 1.6 5.9L.1 24l6.3-1.7a11.9 11.9 0 0 0 5.7 1.5c6.5 0 11.9-5.3 11.9-11.9 0-3.2-1.2-6.2-3.5-8.4z"/></svg>',
    impr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/></svg>',
    camara: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>',
    fiado: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h11l3 3v15H5z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
    escaner: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2"/><path d="M8 8v8M11 8v8M14 8v8M17 8v8"/></svg>',
    sol: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    config: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    excel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="m9 13 4 5M13 13l-4 5"/></svg>',
    buscar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  };

  /* ---------- avisos ---------- */
  function toast(msg, tipo, ms) {
    const el = document.createElement('div');
    el.className = 'toast ' + (tipo || '');
    el.setAttribute('role', tipo === 'mal' ? 'alert' : 'status');
    el.textContent = msg;
    $('b-toasts').appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 320); }, ms || (tipo === 'mal' ? 5200 : 3200));
  }
  function msgError(e) {
    const m = String((e && (e.message || e.msg || e.error_description)) || e || '');
    if (esErrorRed(e)) return 'No hay conexión a internet. No se guardó nada; intenta de nuevo cuando vuelva.';
    if (/limite_perfiles/.test(m)) return 'Llegaste al límite de usuarios de tu plan.';
    if (/JWT|token|401|Sin sesión/i.test(m)) return 'Tu sesión venció. Vuelve a iniciar sesión.';
    return m.replace(/^.*?ERROR:\s*/, '').slice(0, 220) || 'Ocurrió un error. Intenta de nuevo.';
  }
  function esErrorRed(e) {
    const m = String((e && (e.message || e)) || '').toLowerCase();
    return !navigator.onLine || /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|aborted|err_internet|err_network|503|502|504/.test(m) || (e && (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504));
  }

  /* ---------- modales ---------- */
  let pilaModales = [];
  function modal(opts) {
    const f = document.createElement('div');
    f.className = 'modal-fondo';
    f.innerHTML = `<div class="modal ${opts.ancho ? 'ancho' : ''} ${opts.clase || ''}" role="dialog" aria-modal="true" aria-label="${esc(opts.titulo || '')}">
      ${opts.titulo ? `<div class="modal-cab"><h3>${esc(opts.titulo)}</h3>${opts.sinCerrar ? '' : `<button class="b-icono" type="button" data-cerrar aria-label="Cerrar">${I.x}</button>`}</div>` : ''}
      <div class="modal-cuerpo">${opts.html || ''}</div>
      ${opts.pie ? `<div class="modal-pie">${opts.pie}</div>` : ''}</div>`;
    document.body.appendChild(f);
    const cerrar = () => { if (f.__cerrado) return; f.__cerrado = true; f.remove(); pilaModales = pilaModales.filter(x => x !== f); if (opts.alCerrar) opts.alCerrar(); };
    f.__cerrar = cerrar;
    if (!opts.sinCerrar) {
      f.addEventListener('click', e => { if (e.target === f || e.target.closest('[data-cerrar]')) cerrar(); });
    }
    pilaModales.push(f);
    setTimeout(() => { const a = f.querySelector('[autofocus]'); if (a) try { a.focus(); } catch (_) {} }, 60);
    return { el: f, q: s => f.querySelector(s), qa: s => f.querySelectorAll(s), cerrar };
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && pilaModales.length) { const f = pilaModales[pilaModales.length - 1]; if (f.querySelector('[data-cerrar]')) f.__cerrar(); } });
  function confirmar(titulo, texto, si, peligro) {
    return new Promise(res => {
      const m = modal({ titulo, html: `<p style="color:var(--tx2);font-size:15px">${texto}</p>`, pie: `<button class="btn btn-sec" data-no type="button">Cancelar</button><button class="btn ${peligro ? 'btn-mal' : 'btn-pri'}" data-si type="button">${esc(si || 'Sí')}</button>`, alCerrar: () => res(false) });
      m.q('[data-no]').onclick = () => m.cerrar();
      m.q('[data-si]').onclick = () => { m.el.__cerrado = true; m.el.remove(); pilaModales = pilaModales.filter(x => x !== m.el); res(true); };
    });
  }

  /* ---------- candado de botones (doble clic) ---------- */
  async function conBoton(btn, fn, textoOcupado) {
    if (!btn || btn.dataset.ocupado === '1') return;
    btn.dataset.ocupado = '1';
    const html = btn.innerHTML, dis = btn.disabled;
    btn.disabled = true;
    btn.innerHTML = `<span class="giro"></span>${textoOcupado ? esc(textoOcupado) : ''}`;
    try { return await fn(); }
    finally { if (btn.isConnected) { btn.innerHTML = html; btn.disabled = dis; } btn.dataset.ocupado = ''; }
  }

  /* ---------- llamadas seguras ---------- */
  // Operación con clave única: se puede reintentar sin miedo, el servidor la hace una sola vez.
  async function rpcSegura(nombre, args, intentos) {
    let ultimo = null;
    const n = intentos || 4;
    for (let i = 0; i < n; i++) {
      if (i) { await esperarRed(8000); await new Promise(r => setTimeout(r, [0, 900, 2000, 4000, 6000][i] || 6000)); }
      try {
        const { data, error } = await sb.rpc(nombre, args);
        if (!error) { marcarRed(true); return data; }
        ultimo = error;
        if (!esErrorRed(error)) throw error;   // error de datos: no se reintenta
        marcarRed(false);
      } catch (e) {
        ultimo = e;
        if (!esErrorRed(e)) throw e;
        marcarRed(false);
      }
    }
    throw ultimo || new Error('Sin conexión');
  }
  async function leer(q) {
    const { data, error } = await q;
    if (error) { if (esErrorRed(error)) marcarRed(false); throw error; }
    marcarRed(true);
    return data;
  }
  async function leerTodo(construir) {
    const t = []; const P = 1000;
    for (let d = 0; d < 200000; d += P) {
      const f = await leer(construir().range(d, d + P - 1));
      t.push(...(f || []));
      if (!f || f.length < P) break;
    }
    return t;
  }

  /* ---------- conexión a internet ---------- */
  function marcarRed(on) {
    if (on === B.online) return;
    B.online = on;
    pintarRed();
    if (on) { window.dispatchEvent(new CustomEvent('n360b-online')); }
  }
  function pintarRed() {
    const r = $('b-red'), bd = $('b-red-banda');
    if (!r) return;
    r.classList.toggle('off', !B.online);
    r.querySelector('span').textContent = B.online ? 'En línea' : 'Sin internet';
    bd.classList.toggle('oculto', B.online);
    bd.innerHTML = B.online ? '' : '📡 <span><b>Sin internet.</b> No se puede cobrar ni guardar cambios hasta que vuelva. Lo que ya está guardado está a salvo.</span>';
    document.documentElement.classList.toggle('sin-red', !B.online);
    window.dispatchEvent(new CustomEvent('n360b-red'));
  }
  function esperarRed(maxMs) {
    if (B.online && navigator.onLine !== false) return Promise.resolve();
    return new Promise(res => {
      const fin = () => { window.removeEventListener('online', fin); clearTimeout(t); res(); };
      const t = setTimeout(fin, maxMs || 8000);
      window.addEventListener('online', fin);
    });
  }
  window.addEventListener('online', () => { comprobarRed(); });
  window.addEventListener('offline', () => marcarRed(false));
  async function comprobarRed() {
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 6000);
      const r = await fetch(URL_SB + '/rest/v1/', { method: 'HEAD', headers: { apikey: CLAVE_SB }, signal: ctrl.signal, cache: 'no-store' });
      clearTimeout(t);
      marcarRed(r.status < 500);
    } catch (_) { marcarRed(false); }
  }
  setInterval(() => { if (!B.online) comprobarRed(); }, 7000);

  /* ---------- sesión y datos base ---------- */
  async function iniciar() {
    let ses = null;
    try { const { data } = await sb.auth.getSession(); ses = data && data.session; } catch (_) {}
    if (!ses || !ses.user) { location.replace('login.html'); return; }
    B.uid = ses.user.id; B.email = ses.user.email || '';
    try {
      const [usu, cfg, met] = await Promise.all([
        leer(sb.from('usuarios').select('plan, onboarding_completado, nombre, limite_perfiles, estado_cuenta').eq('auth_user_id', B.uid).maybeSingle()),
        leer(sb.from('configuracion_empresa').select('*').eq('auth_user_id', B.uid).maybeSingle()),
        leer(sb.from('metodos_pago').select('id, nombre, activo, es_default, orden').eq('auth_user_id', B.uid).eq('activo', true).order('orden')),
      ]);
      B.usuario = usu || {};
      B.plan = (usu && usu.plan) || 'basico';
      B.cfg = cfg || {};
      B.metodos = (met || []).filter(m => m.activo !== false);
      try { const { data } = await sb.rpc('soy_cuenta_demo'); B.demo = !!data; } catch (_) {}
    } catch (e) {
      $('b-carga').innerHTML = `<div style="padding:24px;text-align:center"><b style="font-size:18px">No se pudo cargar tu negocio</b><p style="color:var(--tx2);margin:8px 0 16px">${esc(msgError(e))}</p><button class="btn btn-pri" onclick="location.reload()">Intentar de nuevo</button></div>`;
      return;
    }
    if (B.usuario && (B.usuario.estado_cuenta === 'suspendida' || B.usuario.estado_cuenta === 'cancelada')) {
      $('b-carga').innerHTML = `<div style="padding:24px;text-align:center;max-width:420px"><div style="font-size:44px">🔒</div><b style="font-size:19px">Tu cuenta está ${B.usuario.estado_cuenta === 'cancelada' ? 'cancelada' : 'suspendida'}</b><p style="color:var(--tx2);margin:8px 0 16px">Tus datos están guardados. Escríbenos para reactivarla.</p><a class="btn btn-ok" href="https://wa.me/50581294177" target="_blank" rel="noopener">Escribir por WhatsApp</a><br><br><button class="btn btn-ghost" id="b-salir-bloq">Salir</button></div>`;
      $('b-salir-bloq').onclick = async () => { try { await sb.auth.signOut({ scope: 'local' }); } catch (_) {} location.replace('login.html'); };
      return;
    }
    // Una cuenta que ya NO es del plan Base usa el sistema completo.
    if (B.plan && B.plan !== 'basico' && !/[?&]probar=1/.test(location.search)) { location.replace('dashboard.html'); return; }
    await cargarPerfiles();
    pintarMarco();
    $('b-carga').remove();
    $('b-app').classList.remove('oculto');
    pintarRed();
    const ok = await elegirActor();
    if (!ok) return;
    pintarQuien();
    window.addEventListener('hashchange', irSegunHash);
    irSegunHash();
    if (!B.cfg.nombre_comercial || !B.cfg.onboarding_completado) setTimeout(() => window.BTutorial.bienvenida(), 300);
    window.dispatchEvent(new CustomEvent('n360b-listo'));
  }

  async function cargarPerfiles() {
    try { await sb.rpc('admin_asegurar_principal'); } catch (_) {}
    try {
      const { data, error } = await sb.rpc('listar_perfiles_del_grupo_v2');
      if (error) throw error;
      B.perfiles = (data || []).filter(p => p.activo !== false);
    } catch (_) { B.perfiles = []; }
  }
  const dueno = () => B.perfiles.find(p => p.tipo === 'admin' && p.es_principal) || B.perfiles.find(p => p.tipo === 'admin');
  const empleados = () => B.perfiles.filter(p => p.tipo !== 'admin');

  /* ---------- ¿quién está usando el sistema? ---------- */
  const SES_ACTOR = () => 'n360b_actor_' + B.uid;
  async function elegirActor() {
    const d = dueno();
    if (!empleados().length) { B.actor = { id: d ? d.id : null, nombre: d ? (d.nombre === 'Admin' ? 'Dueño' : d.nombre) : 'Dueño', tipo: 'admin' }; return true; }
    try {
      const g = JSON.parse(sessionStorage.getItem(SES_ACTOR()) || 'null');
      const pf = g && B.perfiles.find(p => p.id === g.id);
      if (pf) { B.actor = actorDe(pf); return true; }
    } catch (_) {}
    return new Promise(res => mostrarSelectorActor(res));
  }
  function mostrarSelectorActor(listo) {
    const lista = B.perfiles.slice().sort((a, b) => (b.tipo === 'admin') - (a.tipo === 'admin'));
    const m = modal({
      titulo: '¿Quién va a usar el sistema?', sinCerrar: true,
      html: `<p style="color:var(--tx2);font-size:14px;margin-bottom:14px">Elige tu nombre y escribe tu código.</p><div class="quien-lista">${lista.map(p => `
        <button class="quien" type="button" data-p="${esc(p.id)}"><span class="b-av" style="background:${colorDe(p.nombre)}">${esc(iniciales(p.tipo === 'admin' && p.nombre === 'Admin' ? 'Dueño' : p.nombre))}</span><span>${esc(p.tipo === 'admin' && p.nombre === 'Admin' ? 'Dueño' : p.nombre)}<small>${p.tipo === 'admin' ? 'Dueño · acceso completo' : 'Empleado'}</small></span></button>`).join('')}</div>
        <button class="btn btn-ghost btn-blq" type="button" data-salir style="margin-top:12px">Cerrar sesión</button>`,
    });
    m.q('[data-salir]').onclick = () => salir();
    m.qa('[data-p]').forEach(b => b.onclick = () => {
      const p = lista.find(x => x.id === b.dataset.p);
      pedirPin(p, ok => {
        if (!ok) return;
        B.actor = actorDe(p);
        try { sessionStorage.setItem(SES_ACTOR(), JSON.stringify({ id: p.id })); } catch (_) {}
        m.cerrar(); listo(true);
      });
    });
  }
  function actorDe(p) {
    const pm = permisosDe(p);
    return { id: p.id, nombre: p.tipo === 'admin' && p.nombre === 'Admin' ? 'Dueño' : p.nombre, tipo: p.tipo === 'admin' ? 'admin' : 'restringido', permisos: pm ? [...pm] : null };
  }
  async function sha256(t) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join(''); }
  function pedirPin(p, cb) {
    if (p.tipo === 'admin' && !p.codigo_configurado) { cb(true); return; }   // el dueño aún no tiene código
    let pin = '';
    const m = modal({
      titulo: 'Código de ' + (p.tipo === 'admin' && p.nombre === 'Admin' ? 'Dueño' : p.nombre),
      html: `<div class="pin-puntos">${'<i></i>'.repeat(4)}</div><div class="err" style="text-align:center" data-err></div>
        <div class="pin-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-n="${n}">${n}</button>`).join('')}<button type="button" data-borrar aria-label="Borrar">⌫</button><button type="button" data-n="0">0</button><button type="button" data-ok aria-label="Entrar">✓</button></div>`,
    });
    const puntos = () => m.qa('.pin-puntos i').forEach((i, k) => i.classList.toggle('lleno', k < pin.length));
    let ocupado = false;
    const probar = async () => {
      if (ocupado || pin.length < 4) return;
      ocupado = true;
      try {
        let ok = false;
        if (p.tipo === 'admin') {
          const { data, error } = await sb.rpc('admin_verificar_codigo', { p_pin: pin, p_perfil_id: p.id, p_motivo: 'acceso' });
          if (error) throw error;
          ok = !!(data && data.ok);
          if (!ok && data && data.motivo === 'bloqueado') { m.q('[data-err]').textContent = 'Demasiados intentos. Espera unos minutos.'; pin = ''; puntos(); return; }
        } else {
          ok = (await sha256('n360:' + p.id + ':' + pin)) === p.codigo_hash;
        }
        if (ok) { m.cerrar(); cb(true); } else { m.q('[data-err]').textContent = 'Código incorrecto'; pin = ''; puntos(); if (navigator.vibrate) navigator.vibrate(120); }
      } catch (e) { m.q('[data-err]').textContent = msgError(e); pin = ''; puntos(); }
      finally { ocupado = false; }
    };
    m.qa('[data-n]').forEach(b => b.onclick = () => { if (pin.length < 8) { pin += b.dataset.n; puntos(); if (pin.length === 4 && p.tipo !== 'admin') probar(); } });
    m.q('[data-borrar]').onclick = () => { pin = pin.slice(0, -1); puntos(); };
    m.q('[data-ok]').onclick = probar;
    const tecla = e => { if (!m.el.isConnected) { document.removeEventListener('keydown', tecla); return; } if (/^\d$/.test(e.key)) { pin += e.key; puntos(); if (pin.length === 4 && p.tipo !== 'admin') probar(); } else if (e.key === 'Backspace') { pin = pin.slice(0, -1); puntos(); } else if (e.key === 'Enter') probar(); };
    document.addEventListener('keydown', tecla);
  }
  function cambiarUsuario() { try { sessionStorage.removeItem(SES_ACTOR()); } catch (_) {} location.reload(); }
  async function salir() {
    if (!(await confirmar('Cerrar sesión', '¿Salir de Negocio360 en este equipo?', 'Salir'))) return;
    try { sessionStorage.removeItem(SES_ACTOR()); } catch (_) {}
    try { await sb.auth.signOut({ scope: 'local' }); } catch (_) {}
    location.replace('login.html');
  }

  /* ---------- marco: menú, cabecera ---------- */
  const VISTAS = [
    { k: 'inicio', t: 'Inicio', ico: 'inicio' },
    { k: 'vender', t: 'Vender', ico: 'vender', central: true },
    { k: 'inventario', t: 'Inventario', ico: 'inventario' },
    { k: 'caja', t: 'Caja', ico: 'caja' },
    { k: 'fiado', t: 'Fiado', ico: 'fiado' },
    { k: 'reportes', t: 'Reportes', ico: 'reportes' },
    { k: 'config', t: 'Configuración', ico: 'config', abajo: true },
  ];
  function vistaPermitida(k) { return k === 'inicio' || (k === 'config' ? (esDueno() || puede('configuracion')) : puede(k)); }
  function vistasPermitidas() { return VISTAS.filter(v => vistaPermitida(v.k)); }
  function pintarMarco() {
    $('b-nombre-negocio').textContent = B.cfg.nombre_comercial || 'Mi negocio';
    const lg = $('b-logo');
    const logo = logoNegocio();
    if (logo) lg.innerHTML = `<img src="${esc(logo)}" alt="" onerror="this.remove()">`; else lg.textContent = iniciales(B.cfg.nombre_comercial || 'N');
    lg.classList.toggle('con-img', !!logo);
    pintarTemaBtn();
    $('b-demo').classList.toggle('oculto', !B.demo);
    $('b-btn-perfil').onclick = abrirMenuPerfil;
    $('b-btn-ayuda').onclick = () => window.BTutorial.ayuda(B.vista);
    const bt = $('b-btn-tema'); if (bt) bt.onclick = () => aplicarTema(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  }
  function logoNegocio() { const u = B.cfg && B.cfg.logo_principal_url; return u && /^https:\/\//.test(u) ? u : ''; }

  /* ---------- tema: claro, oscuro o automático (como el teléfono) ---------- */
  function temaGuardado() { try { const t = localStorage.getItem('n360b_tema'); return t === 'dark' || t === 'light' ? t : 'auto'; } catch (_) { return 'auto'; } }
  function temaEfectivo(t) { return t === 'auto' ? (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t; }
  function aplicarTema(t) {
    t = t || temaGuardado();
    try { if (t === 'auto') localStorage.removeItem('n360b_tema'); else localStorage.setItem('n360b_tema', t); } catch (_) {}
    const ef = temaEfectivo(t);
    document.documentElement.setAttribute('data-theme', ef);
    const mc = document.querySelector('meta[name="theme-color"]'); if (mc) mc.content = ef === 'dark' ? '#0b1120' : '#ffffff';
    pintarTemaBtn();
  }
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (temaGuardado() === 'auto') aplicarTema('auto'); }); } catch (_) {}
  function pintarTemaBtn() {
    const b = $('b-btn-tema'); if (!b) return;
    const osc = document.documentElement.getAttribute('data-theme') === 'dark';
    b.innerHTML = osc ? I.sol : I.tema;
    b.title = b.ariaLabel = osc ? 'Cambiar a modo claro' : 'Cambiar a modo noche';
  }

  function pintarMenus() {
    const vs = vistasPermitidas();
    const enlace = v => `<a href="#${v.k}" data-v="${v.k}">${I[v.ico]}<span>${v.t}</span></a>`;
    $('b-side').innerHTML = `<div class="b-side-tit">Menú</div>` + vs.filter(v => !v.abajo).map(enlace).join('') +
      `<div class="b-side-abajo">${vs.filter(v => v.abajo).map(enlace).join('')}
        <div class="b-side-pie"><span class="b-av" style="background:${colorDe(B.actor ? B.actor.nombre : 'D')}">${esc(iniciales(B.actor ? B.actor.nombre : 'D'))}</span><div><b>${esc(B.actor ? B.actor.nombre : 'Dueño')}</b><small>${esDueno() ? 'Dueño · acceso completo' : 'Empleado'}</small></div></div>
        <div class="b-side-plan">Negocio360 Base</div></div>`;
    $('b-nav').innerHTML = vs.filter(v => !v.abajo).map(v => v.central
      ? `<a href="#${v.k}" data-v="${v.k}" class="vender"><span class="ic">${I[v.ico]}</span><em>${v.t}</em></a>`
      : `<a href="#${v.k}" data-v="${v.k}">${I[v.ico]}<span>${v.t}</span></a>`).join('');
    marcarMenu();
  }
  function marcarMenu() { document.querySelectorAll('#b-side a, #b-nav a').forEach(a => a.classList.toggle('act', a.dataset.v === B.vista)); }
  function pintarQuien() {
    $('b-quien-nombre').textContent = B.actor ? B.actor.nombre : 'Dueño';
    $('b-av').textContent = iniciales(B.actor ? B.actor.nombre : 'D');
    $('b-av').style.background = colorDe(B.actor ? B.actor.nombre : 'D');
    pintarMenus();
  }
  function abrirMenuPerfil() {
    const prev = document.querySelector('.menu-pop'); if (prev) { prev.remove(); return; }
    const m = document.createElement('div');
    m.className = 'menu-pop'; m.setAttribute('role', 'menu');
    m.innerHTML = `
      ${esDueno() ? `<button type="button" data-a="negocio">${I.negocio}Mi negocio</button><button type="button" data-a="usuarios">${I.usuarios}Usuarios</button>` : ''}
      <button type="button" data-a="tutorial">${I.tutorial}Tutorial de inicio</button>
      ${vistaPermitida('config') ? `<button type="button" data-a="config">${I.config}Configuración</button>` : ''}
      <button type="button" data-a="tema">${document.documentElement.getAttribute('data-theme') === 'dark' ? I.sol + 'Modo claro' : I.tema + 'Modo noche'}</button>
      ${empleados().length ? `<button type="button" data-a="cambiar">${I.cambiar}Cambiar de usuario</button>` : ''}
      <hr><button type="button" data-a="salir">${I.salir}Cerrar sesión</button>`;
    document.body.appendChild(m);
    const fuera = e => { if (!m.contains(e.target) && !e.target.closest('#b-btn-perfil')) { m.remove(); document.removeEventListener('click', fuera, true); } };
    setTimeout(() => document.addEventListener('click', fuera, true), 0);
    m.onclick = e => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      m.remove(); document.removeEventListener('click', fuera, true);
      const a = b.dataset.a;
      if (a === 'negocio') window.BVistas.miNegocio();
      else if (a === 'usuarios') window.BVistas.usuarios();
      else if (a === 'tutorial') window.BTutorial.bienvenida(true);
      else if (a === 'tema') aplicarTema(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
      else if (a === 'config') ir('config');
      else if (a === 'cambiar') cambiarUsuario();
      else if (a === 'salir') salir();
    };
  }

  /* ---------- navegación ---------- */
  function irSegunHash() {
    let k = (location.hash || '#inicio').slice(1).split('?')[0];
    if (!VISTAS.some(v => v.k === k) || !vistaPermitida(k)) k = 'inicio';
    if (B.vista === k && $('b-main').dataset.v === k) return;
    B.vista = k;
    marcarMenu();
    const main = $('b-main');
    main.dataset.v = k;
    main.className = 'b-main';
    main.innerHTML = '<div class="vacio"><div class="giro" style="margin:30px auto"></div></div>';
    window.scrollTo(0, 0);
    try { window.BVistas[k](main); } catch (e) { console.error(e); main.innerHTML = `<div class="b-banda mal">${esc(msgError(e))}</div>`; }
  }
  function ir(k) { if (location.hash === '#' + k) irSegunHash(); else location.hash = k; }

  /* ---------- productos (caché compartida entre pantallas) ---------- */
  async function cargarProductos() {
    B.productos = await leerTodo(() => sb.from('productos')
      .select('id, nombre, precio, costo, stock_actual, stock_minimo, imagen_url, categoria, codigo_barras, sku, tipo, activo, created_at, unidad_codigo, unidad_medida, permite_fraccion')
      .eq('auth_user_id', B.uid).eq('activo', true).in('tipo', ['producto', 'servicio']).order('nombre').order('id'));
    return B.productos;
  }

  const _scripts = {};
  function cargarScript(url) {
    if (!_scripts[url]) _scripts[url] = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = url; s.async = true; s.crossOrigin = 'anonymous';
      s.onload = () => res(); s.onerror = () => { delete _scripts[url]; rej(new Error('No se pudo cargar una herramienta. Revisa tu internet e intenta de nuevo.')); };
      document.head.appendChild(s);
    });
    return _scripts[url];
  }

  window.B = B;
  window.BN = { sb, $, esc, r2, dinero, cant, unidadDe, esPorUnidad, seFracciona, cantU, porU, rq, nombreU, leerCant, simbolo, hoyISO, fechaCorta, horaCorta, iniciales, colorDe, fotoHtml, uuid, I, toast, msgError, esErrorRed,
    modal, confirmar, conBoton, rpcSegura, leer, leerTodo, esDueno, ir, cargarProductos, cargarPerfiles, dueno, empleados, pintarMarco, pintarQuien, sha256, comprobarRed, marcarRed,
    puede, PERMISOS, PRESETS, permisosDe, actorDe, aplicarTema, temaGuardado, logoNegocio, cargarScript, vistaPermitida, pintarMenus };
  if (!window.__n360bSinArranque) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  }
})();
