/* ============================================================
   EMPRESA.JS — Centro de Empresa (plan Empresa US$20)
   - Solo para la cuenta central del plan Empresa y su perfil
     administrador. Cajeros y sucursales siguen en sus pantallas.
   - Solo LEE datos (empresa_centro). Lo único que escribe es la
     elección de módulos de la propia cuenta, igual que Configuración.
   - Los módulos son los mismos de siempre: aquí solo se eligen y se
     abren. Nada de este archivo toca ventas, caja ni inventario.
   ============================================================ */
(function () {
  'use strict';
  const SB_URL = 'https://zvlincmqmmoclqhykejv.supabase.co';
  const SB_KEY = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
  const WA = '50581294177';
  const sb = window.__SB_FAKE || window.supabase.createClient(SB_URL, SB_KEY);
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------- Catálogo de módulos (mismos módulos de siempre) ---------------- */
  const ESENCIALES = [
    { key: 'ventas', icon: '💰', label: 'Vender', desc: 'Cobra, factura e imprime tickets.', archivo: 'ventas.html' },
    { key: 'caja', icon: '🏦', label: 'Caja y pagos', desc: 'Entradas, salidas, cierres y bancos.', archivo: 'caja.html' },
    { key: 'productos', icon: '📦', label: 'Productos e inventario', desc: 'Precios, existencias y servicios.', archivo: 'productos.html' },
    { key: 'clientes', icon: '👥', label: 'Clientes', desc: 'Datos, historial y saldos.', archivo: 'clientes.html' },
    { key: 'compras', icon: '🛒', label: 'Compras', desc: 'Lo que compras a proveedores.', archivo: 'compras.html' },
    { key: 'gastos', icon: '💸', label: 'Gastos', desc: 'Luz, alquiler, sueldos y más.', archivo: 'gastos.html' },
    { key: 'reportes', icon: '📊', label: 'Reportes', desc: 'Ventas, ganancias y resultados.', archivo: 'reportes.html' },
    { key: 'sucursales', icon: '🏬', label: 'Sucursales y bodegas', desc: 'Crea y administra tus locales.', archivo: 'sucursales.html' },
    { key: 'chat', icon: '💬', label: 'Soporte por chat', desc: 'Habla con el equipo de Negocio360.', archivo: 'chat.html' },
    { key: 'configuracion', icon: '⚙️', label: 'Configuración', desc: 'Datos del negocio, usuarios e impresora.', archivo: 'configuracion.html' },
  ];
  // flag: interruptor propio en configuracion_empresa. Sin flag: metadata.modulosOpcionales (igual que Configuración).
  const OPCIONALES = [
    { cat: 'Dinero y crédito', key: 'creditos', icon: '🧾', label: 'Créditos', desc: 'Ventas a cuotas, intereses y cobros.', archivo: 'creditos.html', reco: 1 },
    { cat: 'Dinero y crédito', key: 'cuentas_por_pagar', icon: '📇', label: 'Cuentas por pagar', desc: 'Lo que debes a proveedores y sus pagos.', archivo: 'cuentas-por-pagar.html', reco: 1 },
    { cat: 'Dinero y crédito', key: 'impuestos', icon: '🧮', label: 'Impuestos', desc: 'IVA y retenciones de tus ventas.', archivo: 'impuestos.html', reco: 1 },
    { cat: 'Dinero y crédito', key: 'contabilidad', icon: '📒', label: 'Contabilidad', desc: 'Libros contables listos para tu contador.', archivo: 'contabilidad.html', reco: 1 },
    { cat: 'Dinero y crédito', key: 'fiados', flag: 'usa_modulo_fiados', icon: '📒', label: 'Fiados', desc: 'Cuentas de clientes que pagan después.', archivo: 'fiados.html' },
    { cat: 'Dinero y crédito', key: 'certificados', flag: 'usa_modulo_certificados', icon: '🎁', label: 'Certificados de regalo', desc: 'Vende y cobra tarjetas de regalo.', archivo: 'certificados.html' },
    { cat: 'Dinero y crédito', key: 'activos', icon: '🏭', label: 'Activos fijos', desc: 'Equipos, vehículos y su depreciación.', archivo: 'activos.html' },
    { cat: 'Personal', key: 'salarios', icon: '🧑‍💼', label: 'Salarios y planilla', desc: 'Empleados, pagos y prestaciones.', archivo: 'salarios.html', reco: 1 },
    { cat: 'Personal', key: 'vendedores', flag: 'usa_vendedores', icon: '🧑‍💼', label: 'Vendedores', desc: 'Quién vendió qué, por vendedor.', archivo: 'vendedores.html' },
    { cat: 'Personal', key: 'comisiones', flag: 'usa_modulo_comisiones', icon: '💵', label: 'Comisiones', desc: 'Calcula y paga comisiones por venta.', archivo: 'comisiones.html' },
    { cat: 'Personal', key: 'auditoria', icon: '🕵️', label: 'Auditoría', desc: 'Quién hizo cada cambio y cuándo.', archivo: 'auditoria.html', reco: 1 },
    { cat: 'Ventas y clientes', key: 'proformas', icon: '📄', label: 'Proformas', desc: 'Cotiza y conviértelo en venta.', archivo: 'proformas.html', reco: 1 },
    { cat: 'Ventas y clientes', key: 'cotizaciones', flag: 'usa_modulo_cotizaciones', icon: '🗒️', label: 'Cotizaciones', desc: 'Presupuestos con seguimiento.', archivo: 'cotizaciones.html' },
    { cat: 'Ventas y clientes', key: 'delivery', icon: '🛵', label: 'Delivery', desc: 'Pedidos a domicilio y repartidores.', archivo: 'delivery.html' },
    { cat: 'Ventas y clientes', key: 'servicio', icon: '🛠️', label: 'Servicio postventa', desc: 'Garantías, reparaciones e IMEI.', archivo: 'servicio.html' },
    { cat: 'Ventas y clientes', key: 'puntos', flag: 'usa_puntos', icon: '🎁', label: 'Puntos de lealtad', desc: 'Premia a tus clientes frecuentes.', archivo: 'puntos.html' },
    { cat: 'Ventas y clientes', key: 'catalogo360', icon: '📇', label: 'Catálogo360', desc: 'Tu catálogo en línea para WhatsApp.', archivo: 'catalogo360.html' },
    { cat: 'Ventas y clientes', key: 'agenda', icon: '📅', label: 'Agenda', desc: 'Citas y recordatorios.', archivo: 'agenda.html' },
    { cat: 'Ventas y clientes', key: 'recepcion', flag: 'usa_modulo_recepcion', icon: '🛎️', label: 'Recepción con turnos', desc: 'Fila de clientes con pantalla de turnos.', archivo: 'recepcion.html' },
    { cat: 'Ventas y clientes', key: 'rutas', icon: '🗺️', label: 'Rutas', desc: 'Visitas y entregas en el mapa.', archivo: 'rutas.html' },
    { cat: 'Inventario', key: 'kardex', icon: '📒', label: 'Kardex', desc: 'Cada entrada y salida de cada producto.', archivo: 'kardex.html', reco: 1 },
    { cat: 'Inventario', key: 'consulta_inventario', icon: '🔎', label: 'Inventario entre sucursales', desc: 'Busca un producto en todos tus locales.', archivo: 'consulta-inventario.html', reco: 1 },
    { cat: 'Inventario', key: 'codigos_barras', icon: '📊', label: 'Códigos de barras', desc: 'Crea e imprime códigos.', archivo: 'codigos-barras.html', reco: 1 },
    { cat: 'Inventario', key: 'etiquetas_precio', icon: '🏷️', label: 'Etiquetas de precio', desc: 'Imprime etiquetas para tus estantes.', archivo: 'etiquetas-precio.html' },
    { cat: 'Inventario', key: 'calculadora_precio', icon: '🧮', label: 'Calculadora costo-precio', desc: 'Calcula tu precio con el margen que quieres.', archivo: 'calculadora-precio.html' },
    { cat: 'Inventario', key: 'produccion', icon: '🏭', label: 'Producción y recetas', desc: 'Fabrica productos con materia prima.', archivo: 'produccion.html' },
    { cat: 'Control', key: 'estadisticas', icon: '📈', label: 'Estadísticas', desc: 'Gráficas y tendencias del negocio.', archivo: 'estadisticas.html', reco: 1 },
    { cat: 'Control', key: 'notificaciones', icon: '🔔', label: 'Notificaciones', desc: 'Avisos y alertas del sistema.', archivo: 'notificaciones.html', reco: 1 },
  ];
  const LOTES = { maneja_lotes_vencimiento: true };
  const RUBROS = [
    { key: 'r_restaurante', flag: 'usa_modulo_restaurante', icon: '🍽️', label: 'Restaurante', desc: 'Mesas, comandas y cocina.', archivo: 'restaurante-mesas.html' },
    { key: 'r_farmacia', flag: 'usa_modulo_farmacia', icon: '💊', label: 'Farmacia', desc: 'Lotes, vencimientos y recetas.', archivo: 'lotes.html', extras: { usa_farmacia_fase2: true, maneja_lotes_vencimiento: true } },
    { key: 'r_hotel', flag: 'usa_modulo_hotel', icon: '🛏️', label: 'Hotel', desc: 'Habitaciones, reservas y huéspedes.', archivo: 'hotel-mapa.html' },
    { key: 'r_taller', flag: 'usa_modulo_taller', icon: '🔧', label: 'Taller mecánico', desc: 'Órdenes, vehículos y presupuestos.', archivo: 'taller.html' },
    { key: 'r_veterinaria', flag: 'usa_modulo_veterinaria', icon: '🐾', label: 'Veterinaria', desc: 'Mascotas, vacunas y agenda.', archivo: 'vet-agenda.html', extras: LOTES },
    { key: 'r_clinica', flag: 'usa_modulo_clinica', icon: '🏥', label: 'Clínica', desc: 'Pacientes, expedientes y sala.', archivo: 'clinica-panel.html', extras: LOTES },
    { key: 'r_panaderia', flag: 'usa_modulo_panaderia', icon: '🥖', label: 'Panadería', desc: 'Producción diaria y pedidos.', archivo: 'panaderia.html' },
    { key: 'r_agro', flag: 'usa_modulo_agro', icon: '🌾', label: 'Agroservicio', desc: 'Lotes, presentaciones y fiado.', archivo: 'agroservicio.html', extras: { maneja_lotes_vencimiento: true, usa_modulo_fiados: true, maneja_presentaciones: true } },
    { key: 'r_insumos', flag: 'usa_modulo_insumos', icon: '🩺', label: 'Insumos médicos', desc: 'Lotes y vencimientos de insumos.', archivo: 'productos.html', extras: LOTES },
    { key: 'r_transporte', flag: 'usa_modulo_transporte', icon: '🚛', label: 'Transporte de carga', desc: 'Flota, conductores, órdenes y fronteras.', archivo: 'transporte.html' },
    { key: 'r_mensajeria', flag: 'usa_modulo_mensajeria', icon: '📦', label: 'Mensajería', desc: 'Envíos, repartidores y liquidaciones.', archivo: 'mensajeria.html' },
    { key: 'r_microfinanciera', flag: 'usa_modulo_microfinanciera', icon: '💼', label: 'Microfinanciera', desc: 'Préstamos, cobradores y cartera.', archivo: 'microfinanciera.html' },
    { key: 'r_agua', flag: 'usa_modulo_agua', icon: '💧', label: 'Agua potable', desc: 'Abonados, lecturas y cobros.', archivo: 'agua.html' },
  ];
  const CATS = ['Dinero y crédito', 'Personal', 'Ventas y clientes', 'Inventario', 'Control'];

  /* ---------------- Estado ---------------- */
  const E = { uid: null, usuario: null, cfg: null, plan: null, centro: null, periodo: 'hoy', cuenta: 'todas', vista: 'inicio', ocupado: new Set(), filtroMods: '' };
  try { E.periodo = sessionStorage.getItem('n360e_periodo') || 'hoy'; E.cuenta = sessionStorage.getItem('n360e_cuenta') || 'todas'; } catch (_) {}

  /* ---------------- Utilidades ---------------- */
  function fechaLocal(d) { const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return x.toISOString().slice(0, 10); }
  function hoy() { return fechaLocal(new Date()); }
  function rango(p) {
    const d = new Date();
    if (p === '7d') { const a = new Date(d); a.setDate(a.getDate() - 6); return [fechaLocal(a), hoy()]; }
    if (p === 'mes') { return [fechaLocal(new Date(d.getFullYear(), d.getMonth(), 1)), hoy()]; }
    if (p === 'mesant') { return [fechaLocal(new Date(d.getFullYear(), d.getMonth() - 1, 1)), fechaLocal(new Date(d.getFullYear(), d.getMonth(), 0))]; }
    return [hoy(), hoy()];
  }
  const PERIODOS = { hoy: 'Hoy', '7d': '7 días', mes: 'Este mes', mesant: 'Mes pasado' };
  function monedaCfg() { return (E.cfg && E.cfg.moneda) || 'NIO'; }
  function simbolo() {
    const m = typeof monedaParaMostrar === 'function' ? monedaParaMostrar(monedaCfg()) : monedaCfg();
    return ({ NIO: 'C$', USD: 'US$', CRC: '₡', HNL: 'L', GTQ: 'Q', MXN: 'MX$', EUR: '€', PAB: 'B/.', DOP: 'RD$', COP: 'COL$', SVC: '$' })[m] || m;
  }
  function conv(n) { n = Number(n) || 0; return typeof convertirParaMostrar === 'function' ? convertirParaMostrar(n, monedaCfg()) : n; }
  function dinero(n, dec) { const v = conv(n); return v.toLocaleString('es-NI', { minimumFractionDigits: dec === 0 ? 0 : 2, maximumFractionDigits: dec === 0 ? 0 : 2 }); }
  function corto(n) { const v = Math.abs(conv(n)); const s = conv(n) < 0 ? '-' : ''; if (v >= 1e6) return s + (v / 1e6).toFixed(1).replace('.0', '') + 'M'; if (v >= 1e3) return s + (v / 1e3).toFixed(v >= 1e4 ? 0 : 1).replace('.0', '') + 'k'; return s + Math.round(v); }
  function hace(iso) {
    if (!iso) return 'nunca'; const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return 'ahora mismo'; if (m < 60) return 'hace ' + m + ' min'; const h = Math.round(m / 60); if (h < 24) return 'hace ' + h + ' h';
    const d = Math.round(h / 24); return d === 1 ? 'ayer' : 'hace ' + d + ' días';
  }
  function esHoy(iso) { return !!iso && fechaLocal(new Date(iso)) === hoy(); }
  let tToast = null;
  function toast(msg, error) { const t = $('#e-toast'); t.textContent = msg; t.className = 'e-toast ver' + (error ? ' error' : ''); clearTimeout(tToast); tToast = setTimeout(() => { t.className = 'e-toast' + (error ? ' error' : ''); }, error ? 5200 : 3200); }
  function waLink(txt) { return 'https://wa.me/' + WA + '?text=' + encodeURIComponent(txt); }
  function saludo() { const h = new Date().getHours(); return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'; }
  function metadata() { return (E.cfg && E.cfg.metadata && typeof E.cfg.metadata === 'object') ? E.cfg.metadata : {}; }
  function activo(m) {
    if (m.flag) return !!(E.cfg && E.cfg[m.flag] === true);
    const mo = metadata().modulosOpcionales || {};
    return mo[m.key] !== false;
  }
  function rubrosActivos() { return RUBROS.filter(r => activo(r)); }
  function limiteRubros() { return Number(E.plan && E.plan.limites && E.plan.limites.rubros) || 2; }

  /* ---------------- Arranque y candados de acceso ---------------- */
  async function iniciar() {
    let session = null;
    try { ({ data: { session } } = await sb.auth.getSession()); } catch (_) {}
    if (!session) { location.replace('login.html'); return; }
    E.uid = session.user.id;
    const { data: u, error: eu } = await sb.from('usuarios').select('nombre, plan, estado_cuenta, multiusuario_activo').eq('auth_user_id', E.uid).maybeSingle();
    if (eu) return errorCarga('No se pudo verificar tu cuenta. Revisa tu conexión.');
    E.usuario = u || {};
    // Solo cuentas activas del plan Empresa. Todo lo demás sigue con su pantalla de siempre.
    if (!u || (u.estado_cuenta && u.estado_cuenta !== 'activa') || u.plan !== 'empresa') { location.replace('dashboard.html?detalle=1'); return; }
    try { localStorage.setItem('n360_tema_empresa', E.uid); } catch (_) {}   // los módulos se abren ya con la apariencia Empresa
    // Con usuarios (PIN) activos, solo el perfil administrador ve el Centro.
    if (u.multiusuario_activo !== false && !(window.N360VerComo && window.N360VerComo.activo)) {
      let p = null; try { p = JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); } catch (_) {}
      if (!p || p.authUserId !== E.uid) { location.replace('dashboard.html'); return; }       // elige usuario primero
      if (p.tipo !== 'admin') { location.replace('dashboard.html?detalle=1'); return; }        // cajeros: sus pantallas de siempre
    }
    const [rc, rp] = await Promise.all([
      sb.from('configuracion_empresa').select('*').eq('auth_user_id', E.uid).maybeSingle(),
      sb.rpc('plan_efectivo'),
    ]);
    if (rc.error) return errorCarga('No se pudo cargar tu configuración.');
    E.cfg = rc.data || null;
    E.plan = rp.data || null;
    if (!E.cfg || !E.cfg.onboarding_completado) { location.replace('personalizacion.html'); return; }
    pintarMarco();
    if (!(metadata().empresa && metadata().empresa.modulos_elegidos)) { asistente(); return; }
    window.addEventListener('hashchange', enrutar);
    enrutar();
    setInterval(() => { if (document.visibilityState === 'visible' && E.vista === 'inicio' && !document.querySelector('.e-asis')) cargarCentro(true); }, 90000);
  }
  function errorCarga(msg) {
    $('#e-vista').innerHTML = `<div class="e-cargando"><div style="font-size:40px">📡</div><div><b>${esc(msg)}</b></div><button class="e-btn prim" type="button" onclick="location.reload()">Reintentar</button></div>`;
  }

  /* ---------------- Marco: menú lateral, barra superior y barra inferior ---------------- */
  function marcaHTML() {
    const nombre = (E.cfg && E.cfg.nombre_comercial) || 'Mi empresa';
    const logo = E.cfg && E.cfg.logo_principal_url;
    return `<div class="e-logo">${logo ? `<img src="${esc(logo)}" alt="">` : esc(nombre.trim().charAt(0).toUpperCase() || 'E')}</div>
      <div class="e-marca-txt"><div class="e-marca-nombre">${esc(nombre)}</div><div class="e-sello">◆ EMPRESA</div></div>`;
  }
  function navItems() {
    const tus = OPCIONALES.filter(activo).concat(rubrosActivos());
    return [
      { g: 'Centro', items: [{ v: 'inicio', icon: '🏠', label: 'Inicio' }] },
      { g: 'Operación', items: [ESENCIALES[0], ESENCIALES[1], ESENCIALES[2], ESENCIALES[3]] },
      { g: 'Dinero', items: [ESENCIALES[4], ESENCIALES[5], ESENCIALES[6]] },
      { g: 'Empresa', items: [{ v: 'sucursales', icon: '🏬', label: 'Sucursales' }, { v: 'traslados', icon: '🚚', label: 'Traslados' }, { v: 'modulos', icon: '🧩', label: 'Mis módulos' }] },
      { g: 'Tus módulos', items: tus },
    ];
  }
  function itemHTML(it) {
    if (it.v) return `<a class="e-nav${E.vista === it.v ? ' activo' : ''}" href="#${it.v}" data-vista="${it.v}"><span class="ico">${it.icon}</span><span>${esc(it.label)}</span></a>`;
    return `<a class="e-nav" href="${it.archivo}"><span class="ico">${it.icon}</span><span>${esc(it.label)}</span><span class="flecha">↗</span></a>`;
  }
  function pintarMarco() {
    const grupos = navItems();
    $('#e-side').innerHTML = `<div class="e-marca">${marcaHTML()}</div>`
      + grupos.map(g => g.items.length ? `<div class="e-grupo">${g.g}</div>` + g.items.map(itemHTML).join('') : '').join('')
      + `<div class="e-side-pie">
          <a class="e-nav" href="configuracion.html"><span class="ico">⚙️</span><span>Configuración</span></a>
          <a class="e-nav solo-pc" href="dashboard.html?detalle=1"><span class="ico">🖥️</span><span>Panel clásico</span></a>
          <button class="e-nav" type="button" data-salir><span class="ico">🚪</span><span>Salir</span></button>
        </div>`;
    $('#e-top-marca').innerHTML = marcaHTML();
    $('#e-bnav').innerHTML = `
      <a href="#inicio" data-vista="inicio"><span class="ico">🏠</span>Inicio</a>
      <a href="#sucursales" data-vista="sucursales"><span class="ico">🏬</span>Sucursales</a>
      <a href="ventas.html" class="vender"><span class="ico">💰</span>Vender</a>
      <a href="#modulos" data-vista="modulos"><span class="ico">🧩</span>Módulos</a>
      <button type="button" data-mas><span class="ico">☰</span>Más</button>`;
    marcarActivo();
    temaIcono();
  }
  function marcarActivo() {
    document.querySelectorAll('[data-vista]').forEach(a => a.classList.toggle('activo', a.dataset.vista === E.vista));
  }
  function cajonMas() {
    cerrarCajon();
    const grupos = navItems();
    const f = document.createElement('div'); f.className = 'e-cajon-fondo'; f.dataset.cajon = '1';
    const c = document.createElement('div'); c.className = 'e-cajon'; c.dataset.cajon = '1'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'Más opciones');
    c.innerHTML = `<div class="asa"></div>` + grupos.map(g => g.items.length ? `<div class="e-grupo">${g.g}</div>` + g.items.map(itemHTML).join('') : '').join('')
      + `<div class="e-grupo">Cuenta</div><a class="e-nav" href="configuracion.html"><span class="ico">⚙️</span><span>Configuración</span></a>
         <a class="e-nav" href="dashboard.html?detalle=1"><span class="ico">🖥️</span><span>Panel clásico</span></a>
         <button class="e-nav" type="button" data-salir><span class="ico">🚪</span><span>Salir</span></button>`;
    f.onclick = cerrarCajon; c.addEventListener('click', e => { if (e.target.closest('a')) cerrarCajon(); });
    document.body.append(f, c);
  }
  function cerrarCajon() { document.querySelectorAll('[data-cajon]').forEach(x => x.remove()); }

  /* ---------------- Tema ---------------- */
  function temaIcono() { const b = $('#e-btn-tema'); if (b) b.textContent = document.documentElement.getAttribute('data-theme') === 'light' ? '🌙' : '☀️'; }
  function cambiarTema() {
    const t = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('n360e_tema', t); localStorage.setItem('n360_theme', t); } catch (_) {}  // mismo modo en el Centro y en los módulos
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = t === 'light' ? '#f3f5f8' : '#0a0e13';
    temaIcono();
  }

  /* ---------------- Rutas ---------------- */
  function enrutar() {
    const v = (location.hash || '#inicio').slice(1).split('?')[0];
    E.vista = ['inicio', 'modulos', 'sucursales', 'traslados'].includes(v) ? v : 'inicio';
    marcarActivo(); cerrarCajon();
    if (E.vista === 'inicio') vistaInicio();
    else if (E.vista === 'modulos') vistaModulos();
    else if (E.vista === 'traslados') vistaTraslados();
    else vistaSucursales();
    try { $('#e-vista').focus({ preventScroll: true }); } catch (_) {}
    window.scrollTo(0, 0);
  }

  /* ---------------- Datos del Centro ---------------- */
  let pidiendo = 0;
  async function cargarCentro(silencioso) {
    const yo = ++pidiendo;
    const [d, h] = rango(E.periodo);
    if (!silencioso) pintarInicio(null);
    const { data, error } = await sb.rpc('empresa_centro', { p_desde: d, p_hasta: h });
    if (yo !== pidiendo) return;              // llegó una respuesta más nueva
    if (error || !data) { if (!silencioso) errorCentro(); return; }
    if (data.ok === false) { location.replace('dashboard.html?detalle=1'); return; }
    E.centro = data;
    await cargarPendientesTraslados();
    if (yo !== pidiendo) return;
    if (E.cuenta !== 'todas' && !(data.cuentas || []).some(c => c.id === E.cuenta)) E.cuenta = 'todas';
    if (E.vista === 'inicio') pintarInicio(data);
    else if (E.vista === 'sucursales') vistaSucursales();
  }
  function errorCentro() {
    const z = $('#e-zona'); if (!z) return;
    z.innerHTML = `<div class="e-card"><div class="e-vacio"><div class="big">📡</div><b>No se pudieron cargar los datos.</b><div style="margin:6px 0 14px">Revisa tu conexión a internet.</div><button class="e-btn prim" type="button" data-recargar>Reintentar</button></div></div>`;
  }
  function seleccion(c) { return (c.cuentas || []).filter(x => E.cuenta === 'todas' || x.id === E.cuenta); }
  function totales(cs) {
    const t = { ventas: 0, n: 0, costo: 0, gastos: 0, saldo: 0, bajo: 0 };
    cs.forEach(c => {
      t.ventas += (Number(c.ventas) || 0) - (Number(c.devoluciones) || 0);
      t.n += Number(c.ventas_n) || 0;
      t.costo += (Number(c.costo) || 0) - (Number(c.costo_devuelto) || 0);
      t.gastos += Number(c.gastos) || 0;
      t.saldo += Number(c.saldo) || 0;
      t.bajo += Number(c.stock_bajo) || 0;
    });
    t.ganancia = t.ventas - t.costo; t.resultado = t.ganancia - t.gastos;
    return t;
  }
  function nombreCuenta(id) { const c = E.centro && (E.centro.cuentas || []).find(x => x.id === id); return c ? c.nombre : ''; }
  function icoTipo(t) { return t === 'central' ? '🏢' : t === 'bodega' ? '📦' : '🏬'; }
  function etqTipo(t) { return t === 'central' ? 'Central' : t === 'bodega' ? 'Bodega' : 'Sucursal'; }

  /* ---------------- Vista: Inicio ---------------- */
  function vistaInicio() {
    const nombre = ((E.usuario && E.usuario.nombre) || '').trim().split(' ')[0];
    const fecha = new Date().toLocaleDateString('es-NI', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#e-vista').innerHTML = `
      <div class="e-hola">
        <div><h1 class="h">${saludo()}${nombre ? ', ' + esc(nombre) : ''} 👋</h1><p>${esc(fecha.charAt(0).toUpperCase() + fecha.slice(1))} · Así va tu empresa</p></div>
        <div class="e-filtros">
          <select class="e-select" id="e-sel-cuenta" aria-label="Ver empresa completa o una sucursal"><option value="todas">🏢 Toda la empresa</option></select>
          <div class="e-chips" role="group" aria-label="Periodo">${Object.entries(PERIODOS).map(([k, v]) => `<button class="e-chip${E.periodo === k ? ' activo' : ''}" type="button" data-periodo="${k}" aria-pressed="${E.periodo === k}">${v}</button>`).join('')}</div>
        </div>
      </div>
      <div id="e-zona"></div>`;
    if (E.centro && E.centro.desde === rango(E.periodo)[0] && E.centro.hasta === rango(E.periodo)[1]) { pintarInicio(E.centro); cargarCentro(true); }
    else cargarCentro(false);
  }
  function pintarSelector(c) {
    const s = $('#e-sel-cuenta'); if (!s) return;
    s.innerHTML = `<option value="todas">🏢 Toda la empresa</option>` + (c ? (c.cuentas || []).map(x => `<option value="${esc(x.id)}">${icoTipo(x.tipo)} ${esc(x.nombre)}</option>`).join('') : '');
    s.value = E.cuenta;
  }
  function kpi(cls, ico, etq, val, det) {
    return `<div class="e-card e-kpi ${cls}"><div class="etq"><span class="pto">${ico}</span>${etq}</div><div class="val num">${val}</div><div class="det">${det}</div></div>`;
  }
  function pintarInicio(c) {
    const z = $('#e-zona'); if (!z) return;
    pintarSelector(c);
    const sym = `<small>${esc(simbolo())}</small>`;
    if (!c) {
      const esq = '<span class="e-esq">C$ 00,000.00</span>';
      z.innerHTML = `<div class="e-kpis">${['Ventas', 'Ganancia bruta', 'Gastos', 'Saldo en caja'].map(t => kpi('', '·', t, esq, '<span class="e-esq">cargando datos</span>')).join('')}</div>
        <div class="e-card"><div class="e-cargando" style="min-height:220px"><div class="e-spin"></div></div></div>`;
      return;
    }
    const cs = seleccion(c), t = totales(cs);
    const titPer = PERIODOS[E.periodo].toLowerCase();
    const pasos = pasosHTML(c);
    z.innerHTML = pasos + `
      <div class="e-kpis">
        ${kpi('', '💰', 'Ventas · ' + titPer, sym + dinero(t.ventas), `<b>${t.n}</b> venta${t.n === 1 ? '' : 's'} · sin IVA`)}
        ${kpi('k-azul', '📈', 'Ganancia bruta', `<span class="${t.ganancia < 0 ? 'neg' : ''}">${sym}${dinero(t.ganancia)}</span>`, `Resultado después de gastos: <b class="${t.resultado < 0 ? 'neg' : 'pos'}">${esc(simbolo())} ${dinero(t.resultado)}</b>`)}
        ${kpi('k-rojo', '💸', 'Gastos · ' + titPer, sym + dinero(t.gastos), 'Gastos registrados en el periodo')}
        ${kpi('k-oro', '🏦', 'Saldo en caja', `<span class="${t.saldo < 0 ? 'neg' : ''}">${sym}${dinero(t.saldo)}</span>`, E.cuenta === 'todas' ? `Suma de ${cs.filter(x => x.tipo !== 'bodega').length} caja${cs.filter(x => x.tipo !== 'bodega').length === 1 ? '' : 's'} · ahora` : 'Saldo actual de esta caja')}
      </div>
      <div class="e-grid2">
        <div class="e-card">
          <div class="e-card-cab"><div><h2 class="h">${E.periodo === 'hoy' ? 'Ventas de hoy por local' : 'Ventas por día'}</h2><p class="sub" style="margin:2px 0 0">${E.cuenta === 'todas' ? 'Toda la empresa' : esc(nombreCuenta(E.cuenta))} · sin IVA</p></div>
            <a class="e-link" href="reportes.html">Ver reportes →</a></div>
          <div id="e-graf-zona">${E.periodo === 'hoy' ? rankingHTML(c) : graficaHTML(c)}</div>
        </div>
        <div class="e-card">
          <div class="e-card-cab"><h2 class="h">Alertas</h2><span class="e-tag">${alertas(c).filter(a => a.tipo !== 'ok').length || '✓'}</span></div>
          <div class="e-lista">${alertas(c).slice(0, 6).map(a => `<div class="e-item ${a.tipo}"><div class="ico">${a.ico}</div><div class="txt"><b>${esc(a.tit)}</b><span>${esc(a.det)}</span></div>${a.link ? `<a class="e-link" href="${a.link}">${a.acc || 'Ver'}</a>` : ''}</div>`).join('')}</div>
        </div>
      </div>
      <div class="e-card" style="margin-bottom:16px">
        <div class="e-card-cab"><div><h2 class="h">Tus locales</h2><p class="sub" style="margin:2px 0 0">Ventas de ${titPer} y estado en este momento</p></div><a class="e-link" href="#sucursales">Administrar →</a></div>
        <div class="e-sucs">${(c.cuentas || []).map(sucHTML).join('')}${tarjetaAgregar()}</div>
      </div>
      <div class="e-grid2">
        <div class="e-card">
          <div class="e-card-cab"><h2 class="h">Últimas ventas</h2><a class="e-link" href="ventas.html">Vender →</a></div>
          ${recientesHTML(c)}
        </div>
        <div class="e-card">
          <div class="e-card-cab"><h2 class="h">Accesos rápidos</h2><a class="e-link" href="#modulos">Mis módulos →</a></div>
          <div class="e-lista">${[ESENCIALES[0], ESENCIALES[1], ESENCIALES[2], ESENCIALES[6]].concat(OPCIONALES.filter(activo).slice(0, 2)).map(m => `<a class="e-item" href="${m.archivo}"><div class="ico">${m.icon}</div><div class="txt"><b>${esc(m.label)}</b><span>${esc(m.desc)}</span></div><span class="e-abrir">Abrir</span></a>`).join('')}</div>
        </div>
      </div>`;
    activarGrafica();
  }
  function tarjetaAgregar() {
    const l = (E.plan && E.plan.limites) || {}, u = (E.plan && E.plan.uso) || {};
    const lleno = (u.sucursales || 0) >= (l.sucursales || 0);
    return `<a class="e-suc" href="${lleno ? waLink('Hola, quiero agregar una sucursal a mi plan Empresa de Negocio360.') : 'sucursales.html'}" ${lleno ? 'target="_blank" rel="noopener"' : ''} style="border-style:dashed;place-content:center;text-align:center;min-height:150px">
      <div style="font-size:30px">＋</div><b>${lleno ? 'Agregar otra sucursal' : 'Crear sucursal'}</b>
      <span style="color:var(--txt3);font-size:13px">${lleno ? `US$${esc((E.plan.precios_adicionales || {}).sucursal || 5)} al mes · escríbenos` : `Tienes ${(l.sucursales || 0) - (u.sucursales || 0)} disponible${(l.sucursales || 0) - (u.sucursales || 0) === 1 ? '' : 's'} en tu plan`}</span></a>`;
  }
  function sucHTML(x) {
    let est = ['gris', 'Inactiva'];
    if (x.activa !== false) est = x.tipo === 'bodega' ? ['gris', 'Bodega'] : esHoy(x.ultima_venta) ? ['verde', 'Vendiendo hoy'] : ['ambar', 'Sin ventas hoy'];
    const neto = (Number(x.ventas) || 0) - (Number(x.devoluciones) || 0);
    const datos = x.tipo === 'bodega'
      ? `<div><span>Productos</span><b class="num">${x.productos || 0}</b></div><div><span>Por agotarse</span><b class="num${x.stock_bajo ? ' neg' : ''}">${x.stock_bajo || 0}</b></div>`
      : `<div><span>Ventas (${esc(PERIODOS[E.periodo].toLowerCase())})</span><b class="num">${esc(simbolo())} ${dinero(neto)}</b></div><div><span>Saldo en caja</span><b class="num${Number(x.saldo) < 0 ? ' neg' : ''}">${esc(simbolo())} ${dinero(x.saldo || 0)}</b></div>`;
    return `<div class="e-suc">
      <div class="e-suc-cab"><div class="e-suc-ico">${icoTipo(x.tipo)}</div><div style="min-width:0"><div class="e-suc-nom">${esc(x.nombre)}</div><div class="e-suc-tipo">${etqTipo(x.tipo)}${x.tipo !== 'bodega' ? ' · última venta ' + esc(hace(x.ultima_venta)) : ''}</div></div><span class="e-estado ${est[0]}">${est[1]}</span></div>
      <div class="e-suc-datos">${datos}</div>
      ${x.stock_bajo && x.tipo !== 'bodega' ? `<div class="e-suc-alerta">⚠️ ${x.stock_bajo} producto${x.stock_bajo === 1 ? '' : 's'} por agotarse</div>` : ''}
    </div>`;
  }
  function rankingHTML(c) {
    const cs = seleccion(c).filter(x => x.tipo !== 'bodega').map(x => ({ n: x.nombre, v: (Number(x.ventas) || 0) - (Number(x.devoluciones) || 0), k: x.ventas_n || 0 })).sort((a, b) => b.v - a.v);
    const max = Math.max(1, ...cs.map(x => x.v));
    if (!cs.some(x => x.v)) return `<div class="e-vacio"><div class="big">🌅</div>Todavía no hay ventas hoy.<br>Aquí verás cómo va cada local en tiempo real.</div>`;
    return `<div class="e-rank">${cs.map(x => `<div class="e-rank-fila"><div class="arr"><b>${esc(x.n)}</b><span class="num">${esc(simbolo())} ${dinero(x.v)} · ${x.k} venta${x.k === 1 ? '' : 's'}</span></div><div class="e-pista"><span style="width:${Math.max(2, x.v / max * 100)}%"></span></div></div>`).join('')}</div>`;
  }
  function serieDias(c) {
    const [d, h] = rango(E.periodo), out = [];
    const mapa = {}; (c.serie || []).forEach(s => { mapa[String(s.fecha).slice(0, 10)] = s.cuentas || {}; });
    const ini = new Date(d + 'T12:00:00'), fin = new Date(h + 'T12:00:00');
    for (let x = new Date(ini); x <= fin; x.setDate(x.getDate() + 1)) {
      const k = fechaLocal(x), cu = mapa[k] || {};
      const v = Object.entries(cu).filter(([id]) => E.cuenta === 'todas' || id === E.cuenta).reduce((a, [, m]) => a + (Number(m) || 0), 0);
      out.push({ k, v });
    }
    return out;
  }
  function graficaHTML(c) {
    const s = serieDias(c);
    if (!s.some(x => x.v)) return `<div class="e-vacio"><div class="big">📊</div>Sin ventas en este periodo.</div>`;
    const W = 640, H = 220, pl = 44, pb = 24, pt = 8, max = Math.max(...s.map(x => x.v)) * 1.1 || 1;
    const bw = (W - pl) / s.length, gap = Math.min(8, bw * 0.28);
    const y = v => pt + (H - pt - pb) * (1 - v / max);
    const lineas = [0, 0.5, 1].map(f => `<line class="rejilla" x1="${pl}" x2="${W}" y1="${y(max * f)}" y2="${y(max * f)}"/><text class="eje" x="${pl - 8}" y="${y(max * f) + 4}" text-anchor="end">${corto(max * f)}</text>`).join('');
    const paso = Math.ceil(s.length / 8);
    const barras = s.map((x, i) => {
      const bx = pl + i * bw + gap / 2, by = y(x.v), bh = Math.max(x.v ? 2 : 0, H - pb - by);
      const lbl = new Date(x.k + 'T12:00:00').toLocaleDateString('es-NI', { day: 'numeric', month: 'short' });
      return `<rect class="barra" x="${bx}" y="${H - pb - bh}" width="${Math.max(2, bw - gap)}" height="${bh}" rx="${Math.min(5, (bw - gap) / 2)}" data-tip="${esc(lbl)}: ${esc(simbolo())} ${esc(dinero(x.v))}"/>`
        + (i % paso === 0 ? `<text class="eje" x="${bx + (bw - gap) / 2}" y="${H - 6}" text-anchor="middle">${esc(lbl)}</text>` : '');
    }).join('');
    return `<div class="e-graf" id="e-graf"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Ventas por día">${lineas}${barras}</svg></div>`;
  }
  function activarGrafica() {
    const g = $('#e-graf'); if (!g) return;
    let tip = null;
    const mostrar = (r, e) => {
      if (!tip) { tip = document.createElement('div'); tip.className = 'e-tip'; g.appendChild(tip); }
      const gb = g.getBoundingClientRect(), rb = r.getBoundingClientRect();
      tip.textContent = r.dataset.tip; tip.style.left = (rb.left + rb.width / 2 - gb.left) + 'px'; tip.style.top = (rb.top - gb.top) + 'px';
    };
    g.addEventListener('pointerover', e => { const r = e.target.closest('.barra'); if (r) mostrar(r, e); });
    g.addEventListener('pointerleave', () => { if (tip) { tip.remove(); tip = null; } });
  }
  function alertas(c) {
    const out = [], h = new Date().getHours();
    (c.cuentas || []).forEach(x => {
      if (x.activa === false) return;
      if (Number(x.saldo) < 0) out.push({ tipo: 'peligro', ico: '🚨', tit: 'Caja con saldo negativo', det: `${x.nombre}: ${simbolo()} ${dinero(x.saldo)}`, link: x.tipo === 'central' ? 'caja.html' : null });
      if (x.stock_bajo > 0) out.push({ tipo: 'alerta', ico: '📦', tit: `${x.stock_bajo} producto${x.stock_bajo === 1 ? '' : 's'} por agotarse`, det: 'En ' + x.nombre, link: x.tipo === 'central' ? 'productos.html' : 'consulta-inventario.html', acc: 'Revisar' });
      if (x.tipo !== 'bodega' && (x.productos || 0) > 0 && h >= 11 && !esHoy(x.ultima_venta)) out.push({ tipo: 'alerta', ico: '⏰', tit: `${x.nombre} no ha vendido hoy`, det: 'Última venta ' + hace(x.ultima_venta) });
    });
    const pend = (E.trasPendientes || []).filter(t => Date.now() - new Date(t.fecha).getTime() > 24 * 3600 * 1000);
    if (pend.length) out.push({ tipo: 'alerta', ico: '🚚', tit: `${pend.length} traslado${pend.length === 1 ? '' : 's'} sin confirmar`, det: 'Enviados hace más de 24 horas', link: '#traslados', acc: 'Ver' });
    (E.trasDiferencias || []).slice(0, 2).forEach(t => out.push({ tipo: 'peligro', ico: '⚠️', tit: `${t.numero}: llegó con diferencia`, det: `${t.destino} · ${t.recibido_nota || ''}`, link: '#traslados', acc: 'Ver' }));
    if (!out.length) out.push({ tipo: 'ok', ico: '✅', tit: 'Todo en orden', det: 'No hay nada que requiera tu atención ahora.' });
    return out;
  }
  function recientesHTML(c) {
    const r = (c.recientes || []).filter(x => E.cuenta === 'todas' || x.id === E.cuenta);
    if (!r.length) return `<div class="e-vacio"><div class="big">🧾</div>Aquí aparecerán las ventas de todos tus locales.</div>`;
    return `<div class="e-lista">${r.map(x => `<div class="e-item"><div class="ico">🧾</div><div class="txt"><b>${esc(x.cliente || 'Cliente general')}</b><span>${esc(nombreCuenta(x.id))}${x.por ? ' · ' + esc(x.por) : ''} · ${esc(x.numero || '')}</span></div><div class="der num">${esc(simbolo())} ${dinero(x.total)}<span>${esc(hace(x.created_at))}</span></div></div>`).join('')}</div>`;
  }
  function pasosHTML(c) {
    if (metadata().empresa && metadata().empresa.pasos_ocultos) return '';
    const cs = c.cuentas || [];
    const pasos = [
      { ok: cs.some(x => (x.productos || 0) > 0), t: 'Agrega tus productos', d: 'Con precio y existencia.', l: 'productos.html' },
      { ok: cs.some(x => x.tipo !== 'central'), t: 'Crea tu sucursal', d: 'Tu plan ya incluye una.', l: 'sucursales.html' },
      { ok: ((E.plan && E.plan.uso && E.plan.uso.usuarios) || 0) > 1, t: 'Crea tus usuarios', d: 'Cajeros con su PIN y permisos.', l: 'configuracion.html' },
      { ok: cs.some(x => x.ultima_venta), t: 'Haz tu primera venta', d: 'Y mírala aparecer aquí.', l: 'ventas.html' },
    ];
    const n = pasos.filter(p => p.ok).length;
    if (n === pasos.length) return '';
    return `<div class="e-card" style="margin-bottom:16px">
      <div class="e-card-cab"><div><h2 class="h">Primeros pasos · ${n} de ${pasos.length}</h2><p class="sub" style="margin:2px 0 0">Deja tu empresa lista en minutos</p></div><button class="e-link" type="button" data-ocultar-pasos>Ocultar</button></div>
      <div class="e-barra-prog"><span style="width:${n / pasos.length * 100}%"></span></div>
      <div class="e-pasos">${pasos.map((p, i) => `<a class="e-paso${p.ok ? ' hecho' : ''}" href="${p.l}"><span class="n">${p.ok ? '✓' : i + 1}</span><div><b>${p.t}</b><span>${p.d}</span></div></a>`).join('')}</div>
    </div>`;
  }

  /* ---------------- Traslados entre sucursales ---------------- */
  // Solo lectura de la empresa + confirmar recibido. Nunca mueve stock:
  // el traslado ya movió el inventario al enviarse (como siempre).
  async function cargarPendientesTraslados() {
    try {
      const hasta = hoy(), d = new Date(); d.setDate(d.getDate() - 30);
      const { data } = await sb.rpc('empresa_traslados', { p_desde: fechaLocal(d), p_hasta: hasta });
      const ts = (data && data.ok && data.traslados) || [];
      E.trasPendientes = ts.filter(t => t.estado === 'completado' && !t.recibido_en);
      E.trasDiferencias = ts.filter(t => t.estado === 'completado' && t.recibido_en && t.recibido_ok === false && Date.now() - new Date(t.recibido_en).getTime() < 7 * 86400000);
    } catch (_) { E.trasPendientes = []; E.trasDiferencias = []; }
  }
  const TPER = { '7d': '7 días', mes: 'Este mes', mesant: 'Mes pasado', '90d': '90 días' };
  function rangoTras(p) {
    if (p === '90d') { const a = new Date(); a.setDate(a.getDate() - 89); return [fechaLocal(a), hoy()]; }
    return rango(p);
  }
  function estadoTras(t) {
    if (t.estado === 'anulado') return { k: 'anulado', txt: 'Anulado', cls: 'gris', paso: -1 };
    if (!t.recibido_en) return { k: 'pendiente', txt: 'Esperando confirmación', cls: 'ambar', paso: 1 };
    if (t.recibido_ok === false) return { k: 'diferencia', txt: 'Llegó con diferencia', cls: 'rojo', paso: 2 };
    return { k: 'recibido', txt: 'Recibido', cls: 'verde', paso: 2 };
  }
  function vistaTraslados() {
    E.trasPer = E.trasPer || 'mes'; E.trasFiltro = E.trasFiltro || 'todos';
    $('#e-vista').innerHTML = `
      <div class="e-hola"><div><h1 class="h">Traslados</h1><p>Lo que se envía entre tu central, sucursales y bodegas, y si ya llegó.</p></div>
        <div class="e-filtros"><div class="e-chips" role="group" aria-label="Periodo">${Object.entries(TPER).map(([k, v]) => `<button class="e-chip${E.trasPer === k ? ' activo' : ''}" type="button" data-tras-per="${k}" aria-pressed="${E.trasPer === k}">${v}</button>`).join('')}</div>
          <a class="e-btn prim" href="productos.html">🚚 Nuevo traslado</a></div></div>
      <div id="e-tras"><div class="e-card"><div class="e-cargando" style="min-height:200px"><div class="e-spin"></div></div></div></div>`;
    cargarTraslados();
  }
  let pidTras = 0;
  async function cargarTraslados() {
    const yo = ++pidTras, [d, h] = rangoTras(E.trasPer);
    const { data, error } = await sb.rpc('empresa_traslados', { p_desde: d, p_hasta: h });
    if (yo !== pidTras || E.vista !== 'traslados') return;
    const z = $('#e-tras'); if (!z) return;
    if (error || !data || data.ok === false) { z.innerHTML = `<div class="e-card"><div class="e-vacio"><div class="big">📡</div><b>No se pudieron cargar los traslados.</b><div style="margin:6px 0 14px">Revisa tu conexión.</div><button class="e-btn prim" type="button" data-tras-recargar>Reintentar</button></div></div>`; return; }
    E.traslados = data.traslados || [];
    pintarTraslados();
  }
  function pintarTraslados() {
    const z = $('#e-tras'); if (!z) return;
    const ts = E.traslados || [];
    const cuenta = k => ts.filter(t => estadoTras(t).k === k).length;
    const vivos = ts.filter(t => t.estado !== 'anulado');
    const filtros = [['todos', 'Todos', ts.length], ['pendiente', 'Esperando', cuenta('pendiente')], ['recibido', 'Recibidos', cuenta('recibido')], ['diferencia', 'Con diferencia', cuenta('diferencia')], ['anulado', 'Anulados', cuenta('anulado')]];
    const lista = ts.filter(t => E.trasFiltro === 'todos' || estadoTras(t).k === E.trasFiltro);
    z.innerHTML = `
      <div class="e-kpis">
        ${kpi('', '🚚', 'Traslados', String(vivos.length), `${esc(TPER[E.trasPer].toLowerCase())} · sin contar anulados`)}
        ${kpi('k-azul', '📦', 'Unidades enviadas', vivos.reduce((a, t) => a + (Number(t.unidades) || 0), 0).toLocaleString('es-NI', { maximumFractionDigits: 2 }), `${vivos.reduce((a, t) => a + (Number(t.productos) || 0), 0)} productos en total`)}
        ${kpi('k-oro', '💰', 'Costo trasladado', `<small>${esc(simbolo())}</small>${dinero(vivos.reduce((a, t) => a + (Number(t.costo) || 0), 0))}`, 'A precio de costo')}
        ${kpi('k-rojo', '⏳', 'Por confirmar', String(cuenta('pendiente')), cuenta('diferencia') ? `<b class="neg">${cuenta('diferencia')} con diferencia</b>` : 'Todo lo recibido llegó bien')}
      </div>
      <div class="e-chips" role="group" aria-label="Estado" style="margin-bottom:14px;max-width:100%;overflow-x:auto">${filtros.map(([k, t, n]) => `<button class="e-chip${E.trasFiltro === k ? ' activo' : ''}" type="button" data-tras-filtro="${k}" aria-pressed="${E.trasFiltro === k}">${t} · ${n}</button>`).join('')}</div>
      ${lista.length ? `<div class="e-tras-lista">${lista.map(trasHTML).join('')}</div>`
        : `<div class="e-card"><div class="e-vacio"><div class="big">🚚</div>${ts.length ? 'No hay traslados con ese estado.' : 'No hubo traslados en este periodo.<br>Se hacen desde Productos → 🚚 Trasladar varios.'}</div></div>`}`;
  }
  function trasHTML(t) {
    const e = estadoTras(t);
    const paso = (n, txt, sub) => `<div class="e-paso-t${e.paso >= n ? ' si' : ''}${n === 2 && e.k === 'diferencia' ? ' mal' : ''}"><span class="pt"></span><b>${txt}</b><small>${sub || ''}</small></div>`;
    const fecha = new Date(t.fecha).toLocaleString('es-NI', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const rec = t.recibido_en ? new Date(t.recibido_en).toLocaleString('es-NI', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    return `<div class="e-card e-tras" data-tras-id="${esc(t.id)}">
      <div class="e-tras-cab">
        <div class="e-tras-ruta"><span class="lugar">${esc(t.origen)}</span><span class="flecha">→</span><span class="lugar">${esc(t.destino)}</span></div>
        <span class="e-estado ${e.cls === 'rojo' ? 'ambar' : e.cls}" ${e.cls === 'rojo' ? 'style="color:var(--rojo);background:var(--rojo-suave)"' : ''}>${e.txt}</span>
      </div>
      <div class="e-tras-meta">${esc(t.numero || '')} · ${esc(fecha)} · <b>${t.productos || 0}</b> producto${t.productos === 1 ? '' : 's'} · <b>${(Number(t.unidades) || 0).toLocaleString('es-NI', { maximumFractionDigits: 2 })}</b> u. · ${esc(simbolo())} ${dinero(t.costo)}${t.nota ? ' · “' + esc(t.nota) + '”' : ''}</div>
      ${e.k === 'anulado' ? `<div class="e-tras-anulado">✕ Anulado${t.anulado_at ? ' el ' + esc(new Date(t.anulado_at).toLocaleDateString('es-NI')) : ''}: el inventario volvió al origen.</div>`
        : `<div class="e-tras-pasos">${paso(1, 'Enviado', esc(fecha))}<div class="e-tras-linea${e.paso >= 2 ? ' si' : ''}"></div>${paso(2, e.k === 'diferencia' ? 'Con diferencia' : 'Recibido', rec ? esc(rec) + (t.recibido_por ? ' · ' + esc(t.recibido_por) : '') : 'Falta que lo confirmen')}</div>`}
      ${e.k === 'diferencia' && t.recibido_nota ? `<div class="e-suc-alerta" style="color:var(--rojo);background:var(--rojo-suave)">⚠️ ${esc(t.recibido_nota)}</div>` : ''}
      <div class="e-tras-acc">
        <button class="e-btn" type="button" data-tras-ver="${esc(t.id)}">📋 Ver productos</button>
        ${e.k === 'pendiente' ? `<button class="e-btn" type="button" data-tras-ok="${esc(t.id)}">✔ Marcar recibido</button><button class="e-btn" type="button" data-tras-dif="${esc(t.id)}">⚠ Llegó con diferencia</button>` : ''}
      </div>
      <div class="e-tras-items" id="e-ti-${esc(t.id)}" hidden></div>
    </div>`;
  }
  async function verItemsTraslado(id) {
    const box = document.getElementById('e-ti-' + id); if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false; box.innerHTML = '<div class="e-cargando" style="min-height:60px"><div class="e-spin"></div></div>';
    const { data, error } = await sb.rpc('empresa_traslado_items', { p_id: id });
    if (error) { box.innerHTML = '<div class="e-vacio">No se pudieron cargar los productos.</div>'; return; }
    box.innerHTML = `<div class="e-lista">${(data || []).map(i => `<div class="e-item"><div class="ico">${i.tipo === 'servicio' ? '🔧' : '📦'}</div><div class="txt"><b>${esc(i.nombre)}</b><span>${i.creado_destino ? 'Se creó en el destino' : 'Ya existía en el destino'}</span></div><div class="der num">${i.tipo === 'servicio' ? 'catálogo' : (Number(i.cantidad) || 0).toLocaleString('es-NI', { maximumFractionDigits: 2 }) + ' u.'}</div></div>`).join('') || '<div class="e-vacio">Sin productos.</div>'}</div>`;
  }
  const confirmando = new Set();
  async function confirmarTraslado(id, ok) {
    if (confirmando.has(id)) return;
    const t = (E.traslados || []).find(x => x.id === id); if (!t) return;
    let nota = null;
    if (!ok) { nota = prompt(`¿Qué faltó o qué llegó diferente en ${t.numero}?\n(Ej.: faltaron 2 cajas de cloro)`); if (nota === null) return; nota = nota.trim(); if (!nota) { toast('Escribe qué faltó o qué llegó diferente.', true); return; } }
    else if (!confirm(`¿Confirmas que ${t.destino} recibió todo el traslado ${t.numero}?\n\nEsto solo deja constancia: el inventario ya se movió al enviarlo.`)) return;
    confirmando.add(id);
    document.querySelectorAll(`[data-tras-ok="${id}"],[data-tras-dif="${id}"]`).forEach(b => { b.disabled = true; });
    try {
      const { data, error } = await sb.rpc('confirmar_recepcion_traslado', { p_id: id, p_ok: ok, p_nota: nota, p_por: 'Dueño (Centro de Empresa)' });
      if (error) throw error;
      if (data && data.ok === false) { toast(data.mensaje || 'No se pudo confirmar.', true); confirmando.delete(id); }
      else toast(ok ? `${t.numero}: recibido ✓` : `${t.numero}: anotado con diferencia`);   // queda bloqueado: ya se confirmó
      await cargarTraslados(); cargarPendientesTraslados();
    } catch (e) { toast('No se pudo guardar. Revisa tu conexión e intenta de nuevo.', true); document.querySelectorAll(`[data-tras-ok="${id}"],[data-tras-dif="${id}"]`).forEach(b => { b.disabled = false; }); confirmando.delete(id); }
  }

  /* ---------------- Vista: Sucursales ---------------- */
  function vistaSucursales() {
    const l = (E.plan && E.plan.limites) || {}, u = (E.plan && E.plan.uso) || {}, pr = (E.plan && E.plan.precios_adicionales) || {};
    const fila = (ico, t, usa, lim, precio, txt) => `<div class="e-item"><div class="ico">${ico}</div><div class="txt"><b>${t}</b><span>Usas ${usa || 0} de ${lim || 0}${precio ? ` · ${txt} US$${precio}/mes` : ''}</span></div>
      <div class="der" style="min-width:110px"><div class="e-pista"><span style="width:${lim ? Math.min(100, (usa || 0) / lim * 100) : 0}%"></span></div></div></div>`;
    $('#e-vista').innerHTML = `
      <div class="e-hola"><div><h1 class="h">Sucursales y equipo</h1><p>Tus locales, bodegas y lo que incluye tu plan.</p></div>
        <div class="e-filtros"><a class="e-btn prim" href="sucursales.html">🏬 Crear o administrar sucursales</a></div></div>
      <div class="e-grid2">
        <div class="e-card"><div class="e-card-cab"><h2 class="h">Tus locales</h2></div>
          <div class="e-sucs" id="e-sucs-lista">${E.centro ? (E.centro.cuentas || []).map(sucHTML).join('') + tarjetaAgregar() : '<div class="e-cargando" style="min-height:160px"><div class="e-spin"></div></div>'}</div></div>
        <div class="e-card"><div class="e-card-cab"><div><h2 class="h">Tu plan Empresa</h2><p class="sub" style="margin:2px 0 0">US$${esc((E.plan && E.plan.total_mensual) || 20)} al mes</p></div></div>
          <div class="e-lista">
            ${fila('👤', 'Usuarios', u.usuarios, l.usuarios, pr.usuario, 'adicional')}
            ${fila('🏬', 'Sucursales', u.sucursales, l.sucursales, pr.sucursal, 'adicional')}
            ${fila('📦', 'Bodegas', u.bodegas, l.bodegas, pr.bodega, 'adicional')}
            ${fila('🧩', 'Paquetes de rubro', u.rubros, l.rubros, pr.rubro, 'adicional')}
            ${fila('🏢', 'Negocios distintos (Mis Negocios)', u.negocios, l.negocios, pr.negocio, 'cada uno')}
          </div>
          <div style="display:grid;gap:10px;margin-top:16px">
            <a class="e-btn" href="configuracion.html">👤 Usuarios y permisos</a>
            ${(l.negocios || 0) > 0 ? '<a class="e-btn" href="negocios-vinculados.html">🏢 Mis Negocios</a>' : ''}
            <a class="e-btn wa" href="${waLink('Hola, quiero ampliar mi plan Empresa de Negocio360.')}" target="_blank" rel="noopener">Ampliar mi plan por WhatsApp</a>
          </div>
        </div>
      </div>`;
    if (!E.centro) cargarCentro(true);
  }

  /* ---------------- Vista: Mis módulos ---------------- */
  function modCard(m, tipo) {
    const on = tipo === 'esencial' ? true : activo(m);
    const sw = tipo === 'esencial' ? '<span class="e-tag ac">Incluido siempre</span>'
      : `<button class="e-sw${E.ocupado.has(m.key) ? ' cargando' : ''}" type="button" role="switch" aria-checked="${on}" aria-label="${on ? 'Quitar' : 'Activar'} ${esc(m.label)}" data-mod="${m.key}" data-tipo="${tipo}" ${E.ocupado.has(m.key) ? 'disabled' : ''}></button><span class="e-tag${on ? ' ac' : ''}">${on ? 'Activado' : 'Apagado'}</span>`;
    return `<div class="e-mod${on ? ' on' : ''}" data-buscar="${esc((m.label + ' ' + m.desc + ' ' + (m.cat || '')).toLowerCase())}">
      <div class="ico">${m.icon}</div>
      <div class="cuerpo"><div class="nom">${esc(m.label)}</div><div class="desc">${esc(m.desc)}</div>
        <div class="pie">${sw}${on ? `<a class="e-abrir" href="${m.archivo}">Abrir →</a>` : ''}</div></div></div>`;
  }
  function vistaModulos() {
    const ra = rubrosActivos().length, lim = limiteRubros();
    $('#e-vista').innerHTML = `
      <div class="e-hola"><div><h1 class="h">Mis módulos</h1><p>Lo esencial ya viene incluido. Enciende solo lo que tu empresa usa: el menú queda limpio y fácil.</p></div></div>
      <input class="e-mod-buscar" id="e-mod-buscar" type="search" placeholder="🔎  Buscar un módulo… (ej. planilla, delivery, farmacia)" value="${esc(E.filtroMods)}" aria-label="Buscar módulo">
      <div class="e-sec"><h2 class="h">✅ Incluidos siempre</h2><span>Lo que toda empresa necesita</span></div>
      <div class="e-mods">${ESENCIALES.map(m => modCard(m, 'esencial')).join('')}</div>
      <div class="e-sec"><h2 class="h">🧩 Paquetes de tu rubro</h2><span>Herramientas especiales para tu tipo de negocio</span><span class="e-contador">${ra} de ${lim} en uso</span></div>
      <div class="e-mods">${RUBROS.map(m => modCard(m, 'rubro')).join('')}</div>
      ${CATS.map(cat => `<div class="e-sec"><h2 class="h">${esc(cat)}</h2></div><div class="e-mods">${OPCIONALES.filter(m => m.cat === cat).map(m => modCard(m, 'opcional')).join('')}</div>`).join('')}
      <div class="e-card" style="margin-top:26px;display:flex;gap:14px;align-items:center;flex-wrap:wrap"><div style="font-size:26px">💡</div><div style="flex:1;min-width:220px"><b>¿No sabes cuál necesitas?</b><div style="color:var(--txt2);font-size:14px">Escríbenos y te ayudamos a dejar tu sistema a la medida.</div></div><a class="e-btn wa" href="${waLink('Hola, quiero ayuda para elegir los módulos de mi plan Empresa.')}" target="_blank" rel="noopener">Pedir ayuda</a></div>`;
    filtrarMods();
  }
  function filtrarMods() {
    const q = (E.filtroMods || '').trim().toLowerCase();
    document.querySelectorAll('.e-mod').forEach(el => { el.hidden = !!q && !el.dataset.buscar.includes(q); });
    document.querySelectorAll('.e-sec').forEach(sec => { const g = sec.nextElementSibling; if (g && g.classList.contains('e-mods')) { const vis = [...g.children].some(c => !c.hidden); sec.hidden = !vis; g.hidden = !vis; } });
  }
  async function leerCfg() {
    const { data, error } = await sb.from('configuracion_empresa').select('*').eq('auth_user_id', E.uid).maybeSingle();
    if (error || !data) throw error || new Error('sin configuración');
    E.cfg = data; return data;
  }
  async function cambiarModulo(key, tipo) {
    if (E.ocupado.has(key)) return;
    const m = (tipo === 'rubro' ? RUBROS : OPCIONALES).find(x => x.key === key); if (!m) return;
    const encender = !activo(m);
    if (tipo === 'rubro' && encender && rubrosActivos().length >= limiteRubros()) {
      const precio = (E.plan && E.plan.precios_adicionales && E.plan.precios_adicionales.rubro) || 5;
      if (confirm(`Tu plan incluye ${limiteRubros()} paquetes de rubro y ya los usas.\n\nPuedes apagar uno para cambiarlo por "${m.label}", o agregar otro paquete por US$${precio} al mes.\n\n¿Quieres escribirnos por WhatsApp para agregarlo?`)) window.open(waLink(`Hola, quiero agregar el paquete ${m.label} a mi plan Empresa.`), '_blank', 'noopener');
      return;
    }
    if (!encender && !confirm(`¿Quitar "${m.label}" del menú?\n\nTus datos NO se borran: si lo vuelves a encender, todo sigue ahí.`)) return;
    E.ocupado.add(key); vistaModulos();
    try {
      if (m.flag) {
        const cambios = { [m.flag]: encender, ...(encender && m.extras ? m.extras : {}) };
        const { error } = await sb.from('configuracion_empresa').update(cambios).eq('auth_user_id', E.uid);
        if (error) throw error;
        await leerCfg();
        if (encender && E.cfg[m.flag] !== true) throw Object.assign(new Error('limite'), { limite: true });
      } else {
        const cfg = await leerCfg();
        const meta = (cfg.metadata && typeof cfg.metadata === 'object') ? cfg.metadata : {};
        const nueva = { ...meta, modulosOpcionales: { ...(meta.modulosOpcionales || {}), [key]: encender } };
        const { error } = await sb.from('configuracion_empresa').update({ metadata: nueva, updated_at: new Date().toISOString() }).eq('auth_user_id', E.uid);
        if (error) throw error;
        await leerCfg();
      }
      toast(`${m.label} ${encender ? 'activado ✓' : 'quitado del menú'}`);
    } catch (e) {
      if (e && e.limite) toast('Llegaste al límite de paquetes de rubro de tu plan.', true);
      else toast('No se pudo guardar. Revisa tu conexión e intenta de nuevo.', true);
      try { await leerCfg(); } catch (_) {}
    } finally {
      E.ocupado.delete(key);
      pintarMarco();
      if (E.vista === 'modulos') vistaModulos();
    }
  }

  /* ---------------- Bienvenida: armar el sistema (primera vez) ---------------- */
  function asistente() {
    const A = { paso: 0, rubros: new Set(rubrosActivos().map(r => r.key)), mods: new Set(OPCIONALES.filter(m => m.reco || (m.flag && activo(m))).map(m => m.key)), guardando: false };
    const cont = document.createElement('div'); cont.className = 'e-asis'; cont.setAttribute('role', 'dialog'); cont.setAttribute('aria-label', 'Arma tu sistema');
    const pie = document.createElement('div'); pie.className = 'e-asis-pie';
    document.body.append(cont, pie);
    const lim = limiteRubros();
    function op(m, sel, reco) { return `<button class="e-op" type="button" data-op="${m.key}" aria-pressed="${sel}"><span class="ico">${m.icon}</span><span><b>${esc(m.label)}</b><span>${esc(m.desc)}</span>${reco ? '<span class="reco">RECOMENDADO</span>' : ''}</span><span class="marca">✓</span></button>`; }
    function pintar() {
      const prog = `<div class="e-asis-prog">${[0, 1, 2].map(i => `<span class="${i <= A.paso ? 'si' : ''}"></span>`).join('')}</div>`;
      if (A.paso === 0) {
        cont.innerHTML = `<div class="e-asis-in">${prog}<div class="e-sello" style="margin-bottom:14px">◆ NEGOCIO360 EMPRESA</div>
          <h1 class="h">Bienvenido a tu Centro de Empresa</h1><p class="lead">En 1 minuto armamos tu sistema a la medida: solo verás lo que tu empresa usa. Puedes cambiarlo cuando quieras.</p>
          <div class="e-beneficios">
            <div class="e-beneficio"><div class="ico">🏢</div><b>Toda tu empresa en una pantalla</b><span>Ventas, ganancias y cajas de cada sucursal, en vivo.</span></div>
            <div class="e-beneficio"><div class="ico">🧩</div><b>Solo lo que usas</b><span>Lo esencial ya viene incluido; tú eliges el resto.</span></div>
            <div class="e-beneficio"><div class="ico">📱</div><b>Desde cualquier lugar</b><span>Celular, tablet o computadora, siempre igual de fácil.</span></div>
          </div></div>`;
        pie.innerHTML = `<div><span class="info">Paso 1 de 3</span><button class="e-btn prim grande" type="button" data-sig>Empezar →</button></div>`;
      } else if (A.paso === 1) {
        cont.innerHTML = `<div class="e-asis-in">${prog}<h1 class="h">¿A qué se dedica tu empresa?</h1>
          <p class="lead">Elige hasta ${lim} paquetes con herramientas especiales para tu rubro. Si no aplica ninguno, continúa: el sistema general sirve para cualquier negocio.</p>
          <div class="e-elegir">${RUBROS.map(r => op(r, A.rubros.has(r.key))).join('')}</div></div>`;
        pie.innerHTML = `<div><button class="e-btn" type="button" data-ant>← Atrás</button><span class="info"><b>${A.rubros.size} de ${lim}</b> paquetes elegidos</span><button class="e-btn prim grande" type="button" data-sig>Continuar →</button></div>`;
      } else {
        cont.innerHTML = `<div class="e-asis-in">${prog}<h1 class="h">Elige tus herramientas</h1>
          <p class="lead">Ya marcamos lo que más usan las empresas. Toca para quitar o agregar. Ventas, caja, inventario, clientes, compras, gastos, reportes y sucursales ya vienen incluidos.</p>
          ${CATS.map(cat => `<div class="e-sec"><h2 class="h">${esc(cat)}</h2></div><div class="e-elegir">${OPCIONALES.filter(m => m.cat === cat).map(m => op(m, A.mods.has(m.key), m.reco)).join('')}</div>`).join('')}</div>`;
        pie.innerHTML = `<div><button class="e-btn" type="button" data-ant>← Atrás</button><span class="info"><b>${A.mods.size}</b> herramientas elegidas</span><button class="e-btn prim grande" type="button" data-fin ${A.guardando ? 'disabled' : ''}>${A.guardando ? 'Guardando…' : 'Listo, entrar →'}</button></div>`;
      }
      cont.scrollTo(0, 0);
    }
    cont.addEventListener('click', e => {
      const b = e.target.closest('[data-op]'); if (!b) return;
      const k = b.dataset.op;
      if (A.paso === 1) {
        if (A.rubros.has(k)) A.rubros.delete(k);
        else { if (A.rubros.size >= lim) { toast(`Tu plan incluye ${lim} paquetes de rubro. Quita uno para elegir otro (o pide más después).`, true); return; } A.rubros.add(k); }
      } else { if (A.mods.has(k)) A.mods.delete(k); else A.mods.add(k); }
      b.setAttribute('aria-pressed', String(A.paso === 1 ? A.rubros.has(k) : A.mods.has(k)));
      const info = pie.querySelector('.info'); if (info) info.innerHTML = A.paso === 1 ? `<b>${A.rubros.size} de ${lim}</b> paquetes elegidos` : `<b>${A.mods.size}</b> herramientas elegidas`;
    });
    pie.addEventListener('click', async e => {
      if (e.target.closest('[data-sig]')) { A.paso++; pintar(); }
      else if (e.target.closest('[data-ant]')) { A.paso--; pintar(); }
      else if (e.target.closest('[data-fin]') && !A.guardando) {
        A.guardando = true; pintar();
        try {
          const cfg = await leerCfg();
          const meta = (cfg.metadata && typeof cfg.metadata === 'object') ? cfg.metadata : {};
          const mo = { ...(meta.modulosOpcionales || {}), sucursales: true };
          const cambios = {};
          OPCIONALES.forEach(m => { const on = A.mods.has(m.key); if (m.flag) cambios[m.flag] = on; else mo[m.key] = on; });
          RUBROS.forEach(r => { const on = A.rubros.has(r.key); cambios[r.flag] = on; if (on && r.extras) Object.assign(cambios, r.extras); });
          if (A.rubros.has('r_microfinanciera')) mo.creditos = true;
          mo.asistente = false;   // el asistente no forma parte del plan Empresa
          cambios.metadata = { ...meta, modulosOpcionales: mo, empresa: { ...(meta.empresa || {}), modulos_elegidos: true, elegido_en: new Date().toISOString() } };
          cambios.updated_at = new Date().toISOString();
          const { error } = await sb.from('configuracion_empresa').update(cambios).eq('auth_user_id', E.uid);
          if (error) throw error;
          await leerCfg();
          if (!(metadata().empresa && metadata().empresa.modulos_elegidos)) throw new Error('no guardó');
          cont.remove(); pie.remove();
          pintarMarco();
          window.addEventListener('hashchange', enrutar);
          location.hash = '#inicio'; enrutar();
          toast('¡Listo! Tu sistema quedó a tu medida 🎉');
          setInterval(() => { if (document.visibilityState === 'visible' && E.vista === 'inicio') cargarCentro(true); }, 90000);
        } catch (err) {
          A.guardando = false; pintar();
          toast('No se pudo guardar. Revisa tu conexión e intenta de nuevo.', true);
        }
      }
    });
    pintar();
  }

  /* ---------------- Buscador (Ctrl + K) ---------------- */
  function paleta() {
    if (document.querySelector('.e-pal-fondo')) return;
    const items = [
      { icon: '🏠', label: 'Inicio · Centro de Empresa', href: '#inicio', tag: 'Centro' },
      { icon: '🏬', label: 'Sucursales y equipo', href: '#sucursales', tag: 'Centro' },
      { icon: '🚚', label: 'Traslados entre sucursales', href: '#traslados', tag: 'Centro' },
      { icon: '🧩', label: 'Mis módulos', href: '#modulos', tag: 'Centro' },
    ].concat(ESENCIALES.map(m => ({ icon: m.icon, label: m.label, href: m.archivo, tag: 'Incluido' })))
      .concat(OPCIONALES.concat(RUBROS).map(m => activo(m) ? { icon: m.icon, label: m.label, href: m.archivo, tag: 'Activo' } : { icon: m.icon, label: m.label + ' (activar)', href: '#modulos', tag: 'Apagado', q: m.label }));
    const f = document.createElement('div'); f.className = 'e-pal-fondo';
    f.innerHTML = `<div class="e-pal" role="dialog" aria-label="Buscar"><input type="search" placeholder="¿A dónde quieres ir?" aria-label="Buscar"><div class="e-pal-res"></div></div>`;
    document.body.appendChild(f);
    const inp = f.querySelector('input'), res = f.querySelector('.e-pal-res'); let sel = 0, vis = [];
    const pintarR = () => {
      const q = inp.value.trim().toLowerCase();
      vis = items.filter(i => !q || i.label.toLowerCase().includes(q)).slice(0, 12); sel = Math.min(sel, Math.max(0, vis.length - 1));
      res.innerHTML = vis.map((i, n) => `<a href="${i.href}" class="${n === sel ? 'sel' : ''}" data-n="${n}"><span class="ico">${i.icon}</span>${esc(i.label)}<small>${i.tag}</small></a>`).join('') || '<div class="e-vacio">Sin resultados</div>';
    };
    const ir = i => { const it = vis[i]; if (!it) return; cerrar(); if (it.q) E.filtroMods = it.q; if (it.href.startsWith('#')) { if (location.hash === it.href) enrutar(); else location.hash = it.href; } else location.href = it.href; };
    const cerrar = () => f.remove();
    inp.addEventListener('input', () => { sel = 0; pintarR(); });
    inp.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { sel = Math.min(vis.length - 1, sel + 1); pintarR(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); pintarR(); e.preventDefault(); }
      else if (e.key === 'Enter') { ir(sel); e.preventDefault(); }
      else if (e.key === 'Escape') cerrar();
    });
    res.addEventListener('click', e => { const a = e.target.closest('a'); if (a) { e.preventDefault(); ir(Number(a.dataset.n)); } });
    f.addEventListener('click', e => { if (e.target === f) cerrar(); });
    pintarR(); inp.focus();
  }

  /* ---------------- Eventos ---------------- */
  document.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('[data-periodo]')) { E.periodo = t.closest('[data-periodo]').dataset.periodo; try { sessionStorage.setItem('n360e_periodo', E.periodo); } catch (_) {} vistaInicio(); return; }
    if (t.closest('[data-mod]')) { const b = t.closest('[data-mod]'); cambiarModulo(b.dataset.mod, b.dataset.tipo); return; }
    if (t.closest('[data-tras-per]')) { E.trasPer = t.closest('[data-tras-per]').dataset.trasPer; vistaTraslados(); return; }
    if (t.closest('[data-tras-filtro]')) { E.trasFiltro = t.closest('[data-tras-filtro]').dataset.trasFiltro; pintarTraslados(); return; }
    if (t.closest('[data-tras-recargar]')) { cargarTraslados(); return; }
    if (t.closest('[data-tras-ver]')) { verItemsTraslado(t.closest('[data-tras-ver]').dataset.trasVer); return; }
    if (t.closest('[data-tras-ok]')) { confirmarTraslado(t.closest('[data-tras-ok]').dataset.trasOk, true); return; }
    if (t.closest('[data-tras-dif]')) { confirmarTraslado(t.closest('[data-tras-dif]').dataset.trasDif, false); return; }
    if (t.closest('[data-recargar]') || t.closest('#e-btn-recargar')) { if (E.vista === 'inicio') cargarCentro(false); else { E.centro = null; enrutar(); } return; }
    if (t.closest('#e-btn-tema')) { cambiarTema(); return; }
    if (t.closest('#e-btn-buscar')) { paleta(); return; }
    if (t.closest('[data-mas]')) { cajonMas(); return; }
    if (t.closest('[data-salir]')) {
      if (!confirm('¿Cerrar sesión?')) return;
      try { sessionStorage.removeItem('n360_perfil_activo'); } catch (_) {}
      try { await sb.auth.signOut(); } catch (_) {}
      location.replace('login.html'); return;
    }
    if (t.closest('[data-ocultar-pasos]')) {
      try {
        const cfg = await leerCfg(); const meta = (cfg.metadata && typeof cfg.metadata === 'object') ? cfg.metadata : {};
        await sb.from('configuracion_empresa').update({ metadata: { ...meta, empresa: { ...(meta.empresa || {}), pasos_ocultos: true } } }).eq('auth_user_id', E.uid);
        await leerCfg();
      } catch (_) {}
      if (E.centro) pintarInicio(E.centro);
    }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'e-sel-cuenta') { E.cuenta = e.target.value; try { sessionStorage.setItem('n360e_cuenta', E.cuenta); } catch (_) {} if (E.centro) pintarInicio(E.centro); }
  });
  document.addEventListener('input', e => { if (e.target.id === 'e-mod-buscar') { E.filtroMods = e.target.value; filtrarMods(); } });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); paleta(); }
    if (e.key === 'Escape') cerrarCajon();
  });

  window.N360Empresa = { estado: E, catalogo: { ESENCIALES, OPCIONALES, RUBROS } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
