/* ============================================================
   VENTAS.JS — NEGOCIO360
   Módulo central de ventas. Integra: Productos, Caja,
   Dashboard, Clientes, Impuestos. RLS + Supabase Auth.
   ============================================================ */

'use strict';

/* ============================================================
   SUPABASE
   ============================================================ */
const SUPABASE_URL = 'https://zvlincmqmmoclqhykejv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

/* ============================================================
   ESTADO GLOBAL
   ============================================================ */
const S = {
  userId:        null,
  userEmail:     null,
  empresaConfig: {},
  currentUser:   {},
  moneda:        'C$',

  // Stock Compartido — grupo (Sucursales/Bodegas)
  stockCompartidoActivo: false,
  stockCompartidoSucursalIds: [], // alcance "especifica": una o VARIAS sucursales/bodegas elegidas
  cuentasGrupo:          {},      // auth_user_id -> { sucursalId, nombre, tipo } (para etiquetar resultados)
  miSucursalId:          null, // id en la tabla "sucursales" que representa a ESTA cuenta
  stockOrigenPendiente:  null,
  origenStockElegido:    null, // se consume una sola vez al agregar al carrito

  // Vender sin stock — apagado por defecto, no cambia nada del
  // comportamiento actual a menos que el usuario lo active explícitamente.
  venderSinStockActivo: false,
  productosCacheGrupo:   [],   // productos de TODO el grupo (solo se llena si Stock Compartido está activo)

  // Lista de ventas
  ventas:        [],
  ventasTotal:   0,
  page:          1,
  perPage:       15,
  filtro:        'mes',
  filtroPago:    'todas',   // todas | contado | credito | pendiente (solo cambia qué se LISTA)
  creditoPorVenta: {},      // venta_id -> { numero, saldo, estado, tipo:'credito'|'fiado', id }
  busqueda:      '',
  dateFrom:      '',
  dateTo:        '',

  // Estado wizard nueva venta
  paso:          1,
  totalPasos:    6,
  clienteOpcion: 'final',    // final | existente | nuevo
  clienteId:     null,
  clienteNombre: 'Consumidor Final',
  clienteObjeto: null,
  carrito:       [],          // { id, nombre, sku, tipo, cantidad, precio, costo, descuento }
  metodosPago:   [],
  metodoPagoId:  null,
  metodoPagoNombre: 'Efectivo',
  observaciones: '',
  numeroVenta:   '',

  // IVA / Impuestos
  ivaActivo:      false,
  retIr: { activo: false, porcentaje: 2 },   // el CLIENTE me retiene IR (no se suma: baja lo que cobro)
  otrosImpuestos: [],   // [{id,nombre,porcentaje}] del catálogo de Impuestos (IR, etc.), se suman al total
  impuestosCat:   [],
  ivaPorcentaje:  15,

  // Venta activa en detalle/anular
  ventaDetalleId: null,

  // Productos/Clientes cargados
  productosCache: [],
  clientesCache:  [],
  escalasPorProducto: {}, // { producto_id: [{id,nombre,precio}, ...] } — solo productos tipo_precio='escala'
  escalaPendiente: null,  // { productoId, tipo, modo } mientras el selector de escala está abierto — modo: 'normal' (Nueva Venta) o 'vr' (Venta rápida)

  // Clientes con pago recurrente
  clientesRecurrentes: [],
  pagoRecurrenteActivo: null, // cliente completo (objeto) que se está cobrando
  pagoRecurrenteMontoDebido: 0,
};

/* ============================================================
   HELPERS FECHA
   FIX CRÍTICO DE ZONA HORARIA: antes se usaba
   `new Date().toISOString().split('T')[0]`, que da la fecha en
   UTC. Nicaragua es UTC-6, así que a partir de las 6:00 PM hora
   local, la fecha en UTC YA ES EL DÍA SIGUIENTE. Resultado: toda
   venta registrada después de las 6 PM se guardaba con la fecha
   de mañana, y por eso no aparecía en "Ventas del día" ni en
   reportes al revisar el mismo día. Ahora se usa la fecha
   calendario LOCAL del dispositivo, sin pasar por UTC.
   ============================================================ */
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
// BUG REAL CORREGIDO: "fecha" es timestamptz, algunas ventas se
// guardan con la hora exacta (no medianoche). Filtrar con
// .lte('fecha', hoy) equivale a "hasta las 00:00:00 de HOY", lo que
// excluye cualquier venta hecha despues de medianoche ese mismo dia
// -- justo el caso de una venta recien hecha. La forma correcta es
// pedir estrictamente MENOS que el dia siguiente (limite exclusivo).
function siguienteDiaISO(fechaISO) {
  const [anio, mes, dia] = fechaISO.split('-').map(Number);
  return ymd(new Date(anio, mes - 1, dia + 1));
}
function todayISO()        { return ymd(new Date()); }
function startOfMonthISO() {
  const _pm = window.N360PeriodoMes && N360PeriodoMes.inicioISO(); if (_pm) return _pm;   // día de cierre del negocio (opcional)
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;
}
function startOfWeekISO() {
  const d = new Date(), day = d.getDay();
  d.setDate(d.getDate() - day + (day===0 ? -6 : 1));
  return ymd(d);
}
function startOfYearISO() { return `${new Date().getFullYear()}-01-01`; }

function getFilterDates() {
  const today = todayISO();
  switch (S.filtro) {
    case 'hoy':    return { from: today, to: today };
    case 'semana': return { from: startOfWeekISO(), to: today };
    case 'mes':    return { from: startOfMonthISO(), to: today };
    case 'año':    return { from: startOfYearISO(), to: today };
    case 'custom': return { from: S.dateFrom||today, to: S.dateTo||today };
    default:       return { from: startOfMonthISO(), to: today };
  }
}

function fmtFecha(iso) {
  if (!iso) return '—';
   const dateOnly = iso.split('T')[0];
  const d = new Date(dateOnly+'T12:00:00');
  return d.toLocaleDateString('es-NI', { day:'2-digit', month:'short', year:'numeric' });
}

/* ============================================================
   HELPERS MONEDA
   ============================================================ */
function sym() { return monedaParaMostrar(S.moneda); }

// Aritmética de punto flotante en JS puede producir basura de decimales
// (ej. 3.5 * 28.60 = 100.10000000000001) — TODO cálculo de dinero pasa
// por aquí antes de guardarse o mostrarse, para que el monto sea
// siempre exacto a los centavos, ni más ni menos.
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

// Montos que el usuario ESCRIBE en el carrito (precio, costo, descuento):
// si tiene activa la moneda de visualización (ej. cuenta en USD vista en C$),
// el campo muestra y recibe esa moneda, y aquí se pasa a la moneda oficial
// antes de guardarse. Sin vista activa, todo queda exactamente igual que antes.
function _monVisActiva() {
  try {
    const vis = monedaVisualizacionActiva(), tasa = tasaVisualizacionActiva(), of = S.moneda || 'NIO';
    if (!vis || !tasa || vis === of) return null;
    if (!((of === 'USD' && vis === 'NIO') || (of === 'NIO' && vis === 'USD'))) return null;
    return { vis, of, tasa };
  } catch (_) { return null; }
}
function montoAVista(n) {                 // oficial -> lo que se muestra en el campo
  const m = _monVisActiva(); if (!m) return n;
  return round2(convertirParaMostrar(Number(n) || 0, S.moneda));
}
function montoDesdeVista(n) {             // lo que escribió el usuario -> oficial
  const m = _monVisActiva(); const v = Number(n) || 0; if (!m) return v;
  return round2(m.of === 'USD' ? v / m.tasa : v * m.tasa);
}
function avisoMontoOficial(n) {           // pista pequeña: cuánto se guarda en la moneda oficial
  const m = _monVisActiva(); if (!m) return '';
  const s = m.of === 'USD' ? '$' : 'C$';
  return `<div style="font-size:10.5px;color:var(--text-muted);margin-top:2px" title="Tu moneda oficial es ${m.of}; escribes en ${m.vis} y se convierte con tu tasa ${m.tasa}">Se guarda: ${s}${(Number(n)||0).toLocaleString('es-NI',{minimumFractionDigits:2,maximumFractionDigits:2})}</div>`;
}

function fmt(n) {
  const v = convertirParaMostrar(parseFloat(n || 0), S.moneda);
  return `${sym()} ${v.toLocaleString('es-NI', { minimumFractionDigits:2, maximumFractionDigits:2 })}`;
}

function fmtShort(n) {
  const v = convertirParaMostrar(parseFloat(n || 0), S.moneda), s = sym();
  if (v >= 1_000_000) return `${s}${(v/1_000_000).toFixed(1)}M`;
  if (v >= 1_000)     return `${s}${(v/1_000).toFixed(1)}k`;
  return `${s}${v.toLocaleString('es-NI', { minimumFractionDigits:0 })}`;
}

/* ============================================================
   ESCAPE HTML
   ============================================================ */
// Mismo dato que ya usa auditoria-guard.js (sessionStorage), pero
// guardado directo en la venta -- para saber cuanto vendio cada
// usuario sin depender de la bitacora, que solo dura 24 horas.
// Quién atendió (Configuración → Comprobantes). Vacío si el negocio no lo activó o la venta no lo tiene:
// en ese caso los comprobantes salen exactamente igual que siempre.
function atendidoComprobante(venta) {
  const n = venta && venta.atendido_por ? String(venta.atendido_por).trim().slice(0, 80) : '';
  return (n && S.empresaConfig && S.empresaConfig.comprobante_atendido === true) ? n : '';
}

function obtenerNombrePerfilActivo() {
  try {
    const raw = sessionStorage.getItem('n360_perfil_activo');
    const perfil = raw ? JSON.parse(raw) : null;
    return perfil?.nombre || 'Admin';
  } catch (_) { return 'Admin'; }
}

// El dueño (perfil "admin", o sin ningún perfil elegido) siempre ve
// TODO el historial normal. Un perfil "restringido" (personal) solo
// ve sus propias ventas -- nunca las del dueño ni las de otro
// compañero. Es una restricción de lo que se MUESTRA en pantalla,
// igual que el resto del sistema de perfiles (no es un límite de
// seguridad a nivel de base de datos).
function obtenerRestriccionHistorialVentas() {
  try {
    const raw = sessionStorage.getItem('n360_perfil_activo');
    if (!raw) return null; // sin perfil elegido = dueño viendo directo, sin restricción
    const perfil = JSON.parse(raw);
    // El administrador puede darle a este usuario permiso de ver las ventas de todo el
    // negocio (botón "Configuración del módulo"). Sin configurar, sigue como siempre.
    if (perfil?.tipo === 'restringido' && window.N360VentasConfig && N360VentasConfig.verTodas()) return null;
    if (perfil?.tipo === 'restringido' && perfil?.nombre) return perfil.nombre;
    return null;
  } catch (_) { return null; }
}

function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ============================================================
   TEMA
   ============================================================ */
function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  localStorage.setItem('n360_theme', t);
  const sun  = document.getElementById('icon-sun');
  const moon = document.getElementById('icon-moon');
  if (sun)  sun.style.display  = t==='dark'  ? 'block' : 'none';
  if (moon) moon.style.display = t==='light' ? 'block' : 'none';
}
function toggleTheme() {
  const c = document.documentElement.getAttribute('data-theme');
  applyTheme(c==='dark' ? 'light' : 'dark');
}

/* ============================================================
   SIDEBAR — Escritorio (colapsar) y Móvil (overlay deslizante)
   ============================================================ */
let sidebarCollapsed = false;

function isMobileViewport() {
  return window.innerWidth <= 768;
}

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('mobile-overlay');
  if (!sidebar) return;

  if (isMobileViewport()) {
    // En móvil: el sidebar se desliza encima del contenido con overlay
    const abrir = !sidebar.classList.contains('mobile-open');
    sidebar.classList.toggle('mobile-open', abrir);
    if (overlay) overlay.classList.toggle('show', abrir);
    document.body.style.overflow = abrir ? 'hidden' : '';
  } else {
    // En escritorio: colapsar/expandir sidebar
    sidebarCollapsed = !sidebarCollapsed;
    sidebar.classList.toggle('collapsed', sidebarCollapsed);
    document.getElementById('main')?.classList.toggle('sidebar-collapsed', sidebarCollapsed);
  }
}

function closeMobileSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('mobile-overlay');
  if (sidebar) sidebar.classList.remove('mobile-open');
  if (overlay) overlay.classList.remove('show');
  document.body.style.overflow = '';
}

// Cierra el sidebar móvil automáticamente al redimensionar a escritorio
window.addEventListener('resize', () => {
  if (!isMobileViewport()) closeMobileSidebar();
});

function navigate(url) {
  closeMobileSidebar();
  window.location.href = url;
}

/* ============================================================
   MODALES (genéricos)
   ============================================================ */
function openModal(id) {
  const el = document.getElementById(id);
  if (el) { el.classList.add('modal-open'); document.body.style.overflow = 'hidden'; }
}
function closeModal(id) {
  const el = document.getElementById(id);
  if (el) { el.classList.remove('modal-open'); document.body.style.overflow = ''; }
}

/* ============================================================
   TOAST
   ============================================================ */
let toastTimer = null;
function showToast(msg, type='success') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast toast-${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3800);
}

/* ============================================================
   ADMIN ACCESS
   ============================================================ */
async function checkAdminAccess(email) {
  try {
    const { data } = await sb.from('administradores').select('email,activo')
      .eq('email', email).eq('activo', true).maybeSingle();
    if (data) {
      const el = document.getElementById('nav-admin');
      if (el) el.style.display = 'flex';
    }
  } catch { /* silencioso */ }
}

/* ============================================================
   EMPRESA CONFIG
   ============================================================ */
async function loadEmpresaConfig(userId) {
  try {
    const { data } = await sb.from('configuracion_empresa').select('*')
      .eq('auth_user_id', userId).maybeSingle();
    if (data) {
      S.empresaConfig = data;
      S.moneda = data.moneda || 'C$';

      // Vender sin stock: se lee tal cual está guardado — apagado
      // salvo que el negocio lo haya activado explícitamente.
      S.venderSinStockActivo = !!data.vender_sin_stock;
      const chkVSS = document.getElementById('chk-vender-sin-stock');
      if (chkVSS) chkVSS.checked = S.venderSinStockActivo;
      candadoVenderSinStock();

      const bizName = data.nombre_comercial || data.nombre_negocio || data.nombre || 'Negocio360';
      const lt = document.getElementById('sidebar-logo-text');
      if (lt) lt.textContent = bizName;
      if (data.color_principal || data.color_primario) {
        const col = data.color_principal || data.color_primario;
        document.documentElement.style.setProperty('--accent', col);
        document.documentElement.style.setProperty('--accent-soft', col+'22');
        document.documentElement.style.setProperty('--border-focus', col);
      }
      if (data.logo_principal_url || data.logo_url) {
        const li = document.querySelector('.logo-icon');
        if (li) li.innerHTML = `<img src="${data.logo_principal_url || data.logo_url}" style="width:28px;height:28px;object-fit:contain;border-radius:6px" alt="logo">`;
      }
      // Actualizar símbolos de moneda en KPIs
      document.querySelectorAll('[id^="sym-"]').forEach(el => el.textContent = monedaParaMostrar(S.moneda));
    }
  } catch(e) { console.warn('loadEmpresaConfig:', e); }
}

async function loadUserProfile(userId) {
  try {
    const { data } = await sb.from('usuarios').select('*').eq('auth_user_id', userId).maybeSingle();
    return data;
  } catch { return null; }
}

function renderUserInfo(user, email) {
  if (!user) return;
  S.currentUser = user;
  const nombre   = user.nombre   || email?.split('@')[0] || 'Usuario';
  const apellido = user.apellido || '';
  const biz      = S.empresaConfig?.nombre_negocio || user.nombre_negocio || 'Mi negocio';
  const plan     = user.plan || 'Gratuito';
  const initials = ((nombre[0]||'')+(apellido[0]||'')).toUpperCase();

  document.getElementById('header-name').textContent   = `${nombre} ${apellido}`.trim();
  document.getElementById('header-biz').textContent    = biz;
  document.getElementById('header-avatar').textContent = initials || nombre[0]?.toUpperCase() || 'U';
  document.getElementById('plan-text').textContent     = plan.charAt(0).toUpperCase()+plan.slice(1);

  const h = new Date().getHours();
  const g = h<12 ? 'Buenos días' : h<19 ? 'Buenas tardes' : 'Buenas noches';
  document.getElementById('greeting-text').textContent = `${g}, ${nombre}`;
}

/* ============================================================
   KPIs
   ============================================================ */
async function loadKPIs() {
  const today     = todayISO();
  const mesStart  = startOfMonthISO();

  // BUG REAL CORREGIDO: estas tarjetas (incluyendo "Ganancia") se
  // calculaban siempre con TODAS las ventas del negocio, sin importar
  // quien estuviera viendo -- un perfil restringido (ej. un vendedor)
  // veia la ganancia y las ventas de TODO el negocio, no solo las
  // suyas. Mismo filtro ya usado en el historial de ventas
  // (obtenerRestriccionHistorialVentas): el dueño/admin sigue viendo
  // todo como siempre, un perfil restringido ahora solo ve lo suyo.
  const restriccionKpi = obtenerRestriccionHistorialVentas();

  try {
    // Ventas del día
    // FIX: se pide también "impuesto" para poder mostrar el ingreso NETO
    // (sin IVA). El IVA no es ingreso del negocio, es dinero recaudado
    // para el fisco y ya se contabiliza aparte en el módulo de Impuestos.
    const { data: diaVentas } = await N360Leer.todo(() => {
      let qDia = sb.from('ventas').select('total,ganancia,impuesto,estado_pago,metodo_pago')
        .eq('auth_user_id', S.userId).eq('estado','completada')
        .gte('fecha', today).lt('fecha', siguienteDiaISO(today));
      if (restriccionKpi) qDia = qDia.eq('creado_por_nombre', restriccionKpi);
      return qDia;
    }, 'ventas del día');
    // Devoluciones del día: restan (ventas netas). No cuentan como "ventas".
    const devDia = window.N360DevolucionesVenta ? await N360DevolucionesVenta.filasNegativas(sb, S.userId, today, today, { creadoPor: restriccionKpi || null }) : [];
    const dia = (diaVentas || []).concat(devDia);

    const totalDia = (dia||[]).reduce((s,r) => s + (Number(r.total) - Number(r.impuesto||0)), 0);
    setKPI('kpi-dia', fmt(totalDia), diaVentas?.length > 0 ? 'positive' : 'neutral',
      diaVentas?.length > 0 ? `${diaVentas.length} venta${diaVentas.length!==1?'s':''} hoy` : 'Sin ventas hoy', 'sym-dia');
    mostrarDesgloseCobro('kpi-dia-d', dia);
    mostrarDevolucionesKpi('kpi-dia-d', devDia);

    // Ventas del mes
    // FIX: mismo criterio — ingreso NETO de IVA
    // Liviano: el servidor devuelve el mes ya sumado por forma de pago (mismo resultado, sin bajar cada venta).
    // Si falla, se leen las ventas una por una como antes.
    let mesVentas = null, cnt = 0;
    try {
      const { data: rsm, error: ersm } = await sb.rpc('ventas_resumen_periodo', { p_user: S.userId, p_desde: mesStart, p_hasta_excl: siguienteDiaISO(today), p_creado_por: restriccionKpi || null });
      if (!ersm && Array.isArray(rsm)) { mesVentas = rsm; cnt = rsm.reduce((s, r) => s + Number(r.n || 0), 0); }
    } catch (_) { mesVentas = null; }
    if (!mesVentas) {
      ({ data: mesVentas } = await N360Leer.todo(() => {
        let qMes = sb.from('ventas').select('total,ganancia,fecha,impuesto,estado_pago,metodo_pago')
          .eq('auth_user_id', S.userId).eq('estado','completada')
          .gte('fecha', mesStart).lt('fecha', siguienteDiaISO(today));
        if (restriccionKpi) qMes = qMes.eq('creado_por_nombre', restriccionKpi);
        return qMes;
      }, 'ventas del mes'));
      cnt = mesVentas?.length || 0;
    }
    const devMes = window.N360DevolucionesVenta ? await N360DevolucionesVenta.filasNegativas(sb, S.userId, mesStart, today, { creadoPor: restriccionKpi || null }) : [];
    const mes = (mesVentas || []).concat(devMes);

    const totalMes = (mes||[]).reduce((s,r) => s + (Number(r.total) - Number(r.impuesto||0)), 0);
    const ganMes   = (mes||[]).reduce((s,r) => s+Number(r.ganancia),0);
    const ticket   = cnt > 0 ? totalMes/cnt : 0;

    setKPI('kpi-mes',     fmt(totalMes), totalMes>0?'positive':'neutral',
      cnt>0?`${cnt} venta${cnt!==1?'s':''} este mes`:'Sin ventas este mes', 'sym-mes');
    mostrarDesgloseCobro('kpi-mes-d', mes);
    mostrarDevolucionesKpi('kpi-mes-d', devMes);
    setKPI('kpi-count',   cnt.toString(), cnt>0?'positive':'neutral', 'este mes');
    setKPI('kpi-ticket',  fmt(ticket), ticket>0?'positive':'neutral', 'promedio por venta', 'sym-ticket');
    setKPI('kpi-ganancia',fmt(ganMes), ganMes>0?'positive':'neutral', 'este mes', 'sym-gan');

  } catch(e) { console.warn('loadKPIs:', e); }
}

// Debajo del total: cuánto se COBRÓ (entró a Caja) y cuánto quedó A CRÉDITO.
// Mismo criterio que el total de la tarjeta (neto de impuestos); no cambia ningún cálculo.
// Caja de desglose debajo de la tarjeta (una sola por tarjeta; se rehace en cada carga)
function cajaDesglose(deltaEl, reiniciar) {
  if (!deltaEl) return null;
  let box = deltaEl.nextElementSibling;
  if (box && box.classList.contains('kpi-desglose')) { if (reiniciar) box.remove(); else return box; }
  if (reiniciar) return null;
  box = document.createElement('div');
  box.className = 'kpi-desglose';
  deltaEl.insertAdjacentElement('afterend', box);
  return box;
}
function filaDesglose(deltaEl, clase, etiqueta, monto, titulo) {
  const box = cajaDesglose(deltaEl);
  if (!box) return;
  box.insertAdjacentHTML('beforeend', `<div class="kd-row ${clase}" title="${titulo}"><span>${etiqueta}</span><b>${monto}</b></div>`);
}
function mostrarDesgloseCobro(idDelta, filas) {
  const dd = document.getElementById(idDelta);
  cajaDesglose(dd, true);   // se rehace en cada carga
  if (!dd || !filas || !filas.length) return;
  let contado = 0, credito = 0;
  filas.forEach(r => {
    const neto = Number(r.total) - Number(r.impuesto || 0);
    if (esVentaACredito(r)) credito += neto; else contado += neto;
  });
  if (credito <= 0.004) return; // sin ventas a crédito: se deja el texto de siempre
  filaDesglose(dd, 'kd-ok', '💵 Cobrado', fmt(contado), 'Ventas de contado: el dinero entró a Caja');
  filaDesglose(dd, 'kd-cred', '🧾 A crédito', fmt(credito), 'Ventas a crédito: el dinero entra a Caja cuando el cliente abona');
}

// Debajo del total: cuánto se devolvió en el período (ya está restado del total).
function mostrarDevolucionesKpi(idDelta, devs) {
  const dd = document.getElementById(idDelta);
  if (!dd || !devs || !devs.length) return;
  const tot = devs.reduce((s, r) => s - (Number(r.total) - Number(r.impuesto || 0)), 0);
  if (tot <= 0.004) return;
  filaDesglose(dd, 'kd-dev', '↩️ Devoluciones', '−' + fmt(tot), 'Devoluciones del período (ya restadas del total)');
}

function setKPI(id, value, cls, delta, symId) {
  const el = document.getElementById(id);
  if (el) {
    if (symId) {
      el.innerHTML = `<span class="currency-symbol" id="${symId}">${monedaParaMostrar(S.moneda)}</span>${value.replace(/^[^0-9]*/,'')}`;
    } else {
      el.textContent = value;
    }
  }
  const dd = document.getElementById(id+'-d');
  if (dd) { dd.textContent = delta; dd.className = `kpi-delta ${cls}`; }
}

/* ============================================================
   CARGAR VENTAS (tabla principal)
   ============================================================ */
async function loadVentas() {
  const tbody = document.getElementById('ventas-tbody');
  if (tbody) tbody.innerHTML = '<tr class="loading-row"><td colspan="9">Cargando…</td></tr>';

  const { from, to } = getFilterDates();

  try {
    let q = sb.from('ventas').select('*', { count:'exact' })
      .eq('auth_user_id', S.userId)
      .gte('fecha', from).lt('fecha', siguienteDiaISO(to));

    // Si quien está viendo es un perfil de personal (no el dueño),
    // solo se le muestran SUS propias ventas -- nunca las del dueño
    // ni las de otro compañero.
    const restriccion = obtenerRestriccionHistorialVentas();
    if (restriccion) q = q.eq('creado_por_nombre', restriccion);

    q = q.order('fecha', { ascending:false })
      .order('created_at', { ascending:false });

    if (S.busqueda.trim()) {
      q = q.or(`numero_venta.ilike.%${S.busqueda}%,cliente_nombre.ilike.%${S.busqueda}%`);
    }

    // Filtro por forma de pago (solo cambia qué se lista; ningún dato cambia)
    if (S.filtroPago === 'contado') q = q.neq('estado_pago', 'credito');
    else if (S.filtroPago === 'credito') q = q.eq('estado_pago', 'credito');
    else if (S.filtroPago === 'pendiente') {
      const idsPend = await idsVentasConSaldoPendiente();
      if (!idsPend.length) {
        S.ventas = []; S.ventasTotal = 0;
        renderTablaVentas(); renderPaginacion(); updateVentasCountLabel();
        return;
      }
      q = q.in('id', idsPend).eq('estado', 'completada');
    }

    const fromR = (S.page-1)*S.perPage;
    q = q.range(fromR, fromR+S.perPage-1);

    const { data, count } = await q;
    S.ventas = data || [];
    S.ventasTotal = count || 0;
    await cargarCreditoDeVentas(S.ventas);
    // Devoluciones de cada venta (para la etiqueta "Devuelta")
    S.devolucionesPorVenta = window.N360DevolucionesVenta ? await N360DevolucionesVenta.porVentas(sb, S.userId, S.ventas.map(v => v.id)) : {};

    renderTablaVentas();
    renderPaginacion();
    updateVentasCountLabel();
  } catch(e) {
    console.error('loadVentas:', e);
    if (tbody) tbody.innerHTML = `<tr><td colspan="10" class="empty-cell">Error al cargar ventas.</td></tr>`;
  }
}

/* ============================================================
   VENTAS A CRÉDITO: QUE SE VEA CLARO QUE NO ENTRÓ DINERO
   ------------------------------------------------------------
   Una venta a crédito sigue siendo una venta (sale del inventario y
   cuenta en contabilidad, impuestos y estadísticas): NO se cambia ningún
   dato. Solo se MUESTRA distinto: "Pagada" (contado) vs "A crédito ·
   debe C$X" vs "Crédito pagado", y el método dice "Crédito CR-…".
   ============================================================ */
async function cargarCreditoDeVentas(ventas) {
  const ids = (ventas || []).filter(v => v.estado_pago === 'credito' || v.metodo_pago === 'credito' || v.metodo_pago === 'fiado').map(v => v.id);
  if (!ids.length) return;
  try {
    const [{ data: creds }, { data: fiads }] = await Promise.all([
      sb.from('creditos').select('id, venta_id, numero_credito, saldo_pendiente, estado').eq('auth_user_id', S.userId).in('venta_id', ids),
      sb.from('fiados').select('id, venta_id, saldo, estado').eq('auth_user_id', S.userId).in('venta_id', ids),
    ]);
    // Número de la proforma de origen (PR-…), solo para mostrar
    const prMap = window.N360ProformaCredito ? await N360ProformaCredito.mapa(sb, S.userId, creds || []) : new Map();
    (creds || []).forEach(k => { S.creditoPorVenta[k.venta_id] = { tipo: 'credito', id: k.id, numero: k.numero_credito, proforma: prMap.get(k.id) || null, saldo: Number(k.saldo_pendiente) || 0, estado: k.estado }; });
    (fiads || []).forEach(f => { if (!S.creditoPorVenta[f.venta_id]) S.creditoPorVenta[f.venta_id] = { tipo: 'fiado', id: f.id, numero: 'Fiado', saldo: Number(f.saldo) || 0, estado: f.estado }; });
  } catch (e) { console.warn('cargarCreditoDeVentas:', e); }
}

// Ventas con algo por cobrar (créditos y fiados con saldo), para el filtro "Con saldo pendiente".
async function idsVentasConSaldoPendiente() {
  try {
    const [{ data: creds }, { data: fiads }] = await Promise.all([
      sb.from('creditos').select('venta_id').eq('auth_user_id', S.userId).gt('saldo_pendiente', 0).neq('estado', 'cancelado').not('venta_id', 'is', null).limit(2000),
      sb.from('fiados').select('venta_id').eq('auth_user_id', S.userId).gt('saldo', 0).neq('estado', 'eliminado').not('venta_id', 'is', null).limit(2000),
    ]);
    return [...new Set([...(creds || []), ...(fiads || [])].map(x => x.venta_id).filter(Boolean))];
  } catch (e) { console.warn('idsVentasConSaldoPendiente:', e); return []; }
}

function esVentaACredito(v) { return v && (v.estado_pago === 'credito' || v.metodo_pago === 'credito' || v.metodo_pago === 'fiado'); }

// Etiqueta de la columna Estado: dice si de verdad se cobró.
function etiquetaPagoVenta(v) {
  const base = etiquetaPagoVentaBase(v);
  const dv = v && v.estado === 'completada' ? (S.devolucionesPorVenta || {})[v.id] : null;
  if (!dv || !(dv.total > 0)) return base;
  const todo = dv.total >= Number(v.total || 0) - 0.005;
  return base + ` <span class="estado-badge" style="background:var(--danger-soft);color:var(--danger);white-space:nowrap" title="${esc(dv.numeros.join(', '))}">↩️ ${todo ? 'Devuelta' : 'Devuelta ' + fmt(dv.total)}</span>`;
}
function etiquetaPagoVentaBase(v) {
  if (v.estado === 'anulada') return `<span class="estado-badge estado-anulada">Anulada</span>`;
  if (v.estado === 'devuelta') return `<span class="estado-badge estado-devuelta">Devuelta</span>`;
  if (!esVentaACredito(v)) return `<span class="estado-badge estado-completada" title="Venta de contado: el dinero entró a Caja">Pagada</span>`;
  const c = S.creditoPorVenta[v.id];
  const nombre = c && c.tipo === 'fiado' ? 'Fiado' : 'A crédito';
  if (c && c.saldo > 0.004) {
    return `<span class="estado-badge" style="background:var(--warning-soft);color:var(--warning);white-space:nowrap" title="Venta a crédito: el dinero entra a Caja cuando el cliente abona">${nombre} · debe ${fmt(c.saldo)}</span>`;
  }
  if (c) return `<span class="estado-badge estado-completada" style="white-space:nowrap" title="Venta a crédito ya pagada por completo">${c.tipo === 'fiado' ? 'Fiado pagado' : 'Crédito pagado'}</span>`;
  return `<span class="estado-badge" style="background:var(--warning-soft);color:var(--warning)" title="Venta a crédito">${nombre}</span>`;
}

// Columna Método: en las de crédito dice "Crédito CR-…" en vez de "—".
function metodoPagoVenta(v) {
  if (!esVentaACredito(v)) return esc(v.metodo_pago_nombre || '—');
  const c = S.creditoPorVenta[v.id];
  if (c && c.tipo === 'fiado') return 'Fiado';
  if (c && c.proforma) return `Crédito ${esc(c.proforma)}<div style="font-size:10.5px;color:var(--text-muted);font-family:var(--font-mono)">${esc(c.numero || '')}</div>`;
  return c && c.numero ? `Crédito ${esc(c.numero)}` : 'Crédito';
}

// Detalle de una venta a crédito: cuánto se ha abonado, cuánto debe y sus cuotas (solo lectura).
async function pintarCreditoDeVenta(venta) {
  const box = document.getElementById('det-credito-box');
  if (!box) return;
  const valor = box.querySelector('.detalle-value');
  try {
    const { data: cred } = await sb.from('creditos')
      .select('id, venta_id, numero_credito, total_financiado, monto_original, saldo_pendiente, estado, num_cuotas, frecuencia')
      .eq('auth_user_id', S.userId).eq('venta_id', venta.id).maybeSingle();
    if (!cred) {
      const { data: fiado } = await sb.from('fiados').select('monto_total, monto_pagado, saldo, estado')
        .eq('auth_user_id', S.userId).eq('venta_id', venta.id).maybeSingle();
      valor.innerHTML = fiado
        ? `Fiado · total ${fmt(fiado.monto_total)} · abonado <b style="color:var(--success)">${fmt(fiado.monto_pagado)}</b> · debe <b style="color:${Number(fiado.saldo) > 0 ? 'var(--warning)' : 'var(--success)'}">${fmt(fiado.saldo)}</b>
           <a class="btn-secondary btn-sm" style="margin-left:8px" href="fiados.html">Ver en Fiados</a>`
        : 'No se encontró el crédito de esta venta.';
      return;
    }
    const [{ data: pagos }, { data: cuotas }] = await Promise.all([
      sb.from('creditos_pagos').select('monto, estado').eq('credito_id', cred.id).eq('auth_user_id', S.userId),
      sb.from('creditos_cuotas').select('estado').eq('credito_id', cred.id).eq('auth_user_id', S.userId),
    ]);
    const abonado = (pagos || []).filter(p => p.estado !== 'anulado').reduce((s, p) => s + Number(p.monto || 0), 0);
    const nAbonos = (pagos || []).filter(p => p.estado !== 'anulado').length;
    const totalCuotas = (cuotas || []).filter(c => c.estado !== 'anulada').length;
    const cuotasPagadas = (cuotas || []).filter(c => c.estado === 'pagada').length;
    const saldo = Number(cred.saldo_pendiente || 0);
    const total = Number(cred.total_financiado || cred.monto_original || 0);
    const prCred = window.N360ProformaCredito ? (await N360ProformaCredito.mapa(sb, S.userId, [cred])).get(cred.id) : null;
    valor.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;font-size:13px">
        <span style="font-family:var(--font-mono);font-weight:700">${prCred ? `${esc(prCred)} <span style="font-weight:400;color:var(--text-muted);font-size:11.5px">crédito ${esc(cred.numero_credito || '')}</span>` : esc(cred.numero_credito || '')}</span>
        <span>Total <b>${fmt(total)}</b></span>
        <span>Abonado <b style="color:var(--success)">${fmt(abonado)}</b>${nAbonos ? ` (${nAbonos} abono${nAbonos !== 1 ? 's' : ''})` : ''}</span>
        <span>Debe <b style="color:${saldo > 0.004 ? 'var(--warning)' : 'var(--success)'}">${fmt(saldo)}</b></span>
        ${totalCuotas ? `<span>Cuotas ${cuotasPagadas}/${totalCuotas}</span>` : ''}
      </div>
      <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px">El dinero de esta venta entra a Caja con cada abono, no al venderla.</div>
      <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn-secondary btn-sm" href="creditos.html?ver=${encodeURIComponent(cred.id)}">Ver crédito</a>
        ${saldo > 0.004 && venta.estado === 'completada' ? `<a class="btn-primary btn-sm" href="creditos.html?abrir_pago=${encodeURIComponent(cred.id)}">Registrar abono</a>` : ''}
      </div>`;
  } catch (e) {
    console.warn('pintarCreditoDeVenta:', e);
    valor.textContent = 'No se pudo cargar el crédito.';
  }
}

function setFiltroPago(f) {
  S.filtroPago = f; S.page = 1;
  document.querySelectorAll('.filter-pago-btn').forEach(b => b.classList.toggle('active', b.dataset.fp === f));
  loadVentas();
}

function renderTablaVentas() {
  const tbody = document.getElementById('ventas-tbody');
  if (!tbody) return;

  if (!S.ventas.length) {
    tbody.innerHTML = `
      <tr><td colspan="10" class="empty-cell">
        <div class="empty-icon">🛒</div>
        <p>Sin ventas en este período</p>
        <button class="btn-primary" style="margin-top:12px" onclick="abrirNuevaVenta()">+ Nueva venta</button>
      </td></tr>`;
    return;
  }

  tbody.innerHTML = S.ventas.map(v => {
    const estadoCls = {completada:'estado-completada',anulada:'estado-anulada',devuelta:'estado-devuelta'}[v.estado]||'estado-completada';
    return `
    <tr class="${v.estado==='anulada'?'venta-anulada':''}">
      <td><span class="td-num">${esc(v.numero_venta)}</span></td>
      <td class="td-fecha">${fmtFecha(v.fecha)}</td>
      <td>
        <div class="td-cliente">${esc(v.cliente_nombre||'Consumidor Final')}</div>
      </td>
      <td class="td-metodo">${metodoPagoVenta(v)}</td>
      <td class="td-productos" id="prod-preview-${v.id}">
        <span style="color:var(--text-muted);font-size:12px">Cargando…</span>
      </td>
      <td class="td-proveedor" id="prov-preview-${v.id}">
        <span style="color:var(--text-muted);font-size:12px">Cargando…</span>
      </td>
      <td class="td-total">${fmt(v.total)}</td>
      <td class="td-ganancia n360-costo">${fmt(v.ganancia)}</td>
      <td>${etiquetaPagoVenta(v)}</td>
      <td class="td-actions">
        <button class="btn-icon-sm" title="Ver detalle" onclick="abrirDetalle('${v.id}')">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        </button>
      </td>
    </tr>`;
  }).join('');

  // Cargar preview de productos (en paralelo, sin bloquear render)
  loadProductosPreviewLote(S.ventas.map(v => v.id));

  // Cargar proveedor(es) de cada venta en LOTE (una sola consulta para
  // toda la página, en vez de una por fila) para no sobrecargar la BD.
  cargarProveedoresPreview(S.ventas.map(v => v.id));
}

// NUEVO: muestra en la columna "Proveedor" del historial el/los
// proveedor(es) de los productos vendidos en cada venta. Una venta
// puede tener productos de distintos proveedores (o ninguno):
//  - Sin productos con proveedor asignado -> "—"
//  - Un solo proveedor entre todos los productos -> su nombre
//  - Más de un proveedor distinto -> "Varios" (con el detalle en el title)
async function cargarProveedoresPreview(ventaIds) {
  if (!ventaIds || !ventaIds.length) return;

  const marcarVacio = () => ventaIds.forEach(id => {
    const el = document.getElementById(`prov-preview-${id}`);
    if (el) el.innerHTML = '<span style="color:var(--text-muted)">—</span>';
  });

  try {
    const { data: detalles } = await sb.from('venta_detalles')
      .select('venta_id,producto_id')
      .eq('auth_user_id', S.userId)
      .eq('tipo_item', 'producto')
      .in('venta_id', ventaIds);

    const productoIds = [...new Set((detalles||[]).map(d => d.producto_id).filter(Boolean))];
    if (!productoIds.length) { marcarVacio(); return; }

    const { data: productos } = await sb.from('productos')
      .select('id,proveedor_nombre')
      .eq('auth_user_id', S.userId)
      .in('id', productoIds);

    const proveedorPorProducto = {};
    (productos||[]).forEach(p => { if (p.proveedor_nombre) proveedorPorProducto[p.id] = p.proveedor_nombre; });

    const proveedoresPorVenta = {};
    (detalles||[]).forEach(d => {
      const nombre = proveedorPorProducto[d.producto_id];
      if (!nombre) return;
      if (!proveedoresPorVenta[d.venta_id]) proveedoresPorVenta[d.venta_id] = new Set();
      proveedoresPorVenta[d.venta_id].add(nombre);
    });

    ventaIds.forEach(id => {
      const el = document.getElementById(`prov-preview-${id}`);
      if (!el) return;
      const set = proveedoresPorVenta[id];
      if (!set || !set.size) {
        el.innerHTML = '<span style="color:var(--text-muted)">—</span>';
      } else if (set.size === 1) {
        const nombre = [...set][0];
        el.textContent = nombre;
        el.title = nombre;
      } else {
        el.textContent = 'Varios';
        el.title = [...set].join(', ');
      }
    });
  } catch(e) {
    console.warn('cargarProveedoresPreview:', e);
    marcarVacio();
  }
}

// Una sola consulta para todas las ventas de la página (antes: una consulta por venta).
// Si alguna venta no llega en el lote (muchos productos en la página), se pide sola como antes.
async function loadProductosPreviewLote(ids) {
  ids = (ids || []).filter(Boolean);
  if (!ids.length) return;
  let filas = null;
  try {
    const { data, error } = await sb.from('venta_detalles').select('venta_id,producto_nombre,cantidad,tipo_item')
      .eq('auth_user_id', S.userId).in('venta_id', ids).limit(1000);
    if (!error) filas = data || [];
  } catch (_) { filas = null; }
  if (!filas) { ids.forEach(id => loadProductosPreview(id)); return; }
  const porVenta = {};
  filas.forEach(d => { (porVenta[d.venta_id] = porVenta[d.venta_id] || []).push(d); });
  const lleno = filas.length >= 1000;
  ids.forEach(id => {
    const lista = porVenta[id];
    if (!lista && lleno) { loadProductosPreview(id); return; }
    pintarProductosPreview(id, (lista || []).slice(0, 3));
  });
}
function pintarProductosPreview(ventaId, data) {
  const el = document.getElementById(`prod-preview-${ventaId}`);
  if (!el) return;
  if (!data || !data.length) { el.innerHTML = '<span style="color:var(--text-muted)">—</span>'; return; }
  const txt = data.map(d => `${d.producto_nombre} ×${Number(d.cantidad).toLocaleString('es-NI', { maximumFractionDigits: 3, useGrouping: false })}`).join(', ');
  el.textContent = txt;
  el.title = txt;
}
async function loadProductosPreview(ventaId) {
  try {
    const { data } = await sb.from('venta_detalles').select('producto_nombre,cantidad,tipo_item')
      .eq('venta_id', ventaId).eq('auth_user_id', S.userId).limit(3);
    const el = document.getElementById(`prod-preview-${ventaId}`);
    if (!el) return;
    if (!data || !data.length) { el.innerHTML = '<span style="color:var(--text-muted)">—</span>'; return; }
    const txt = data.map(d => `${d.producto_nombre} ×${Number(d.cantidad).toLocaleString('es-NI', { maximumFractionDigits: 3, useGrouping: false })}`).join(', ');
    el.textContent = txt;
    el.title = txt;
  } catch { /* silencioso */ }
}

function renderPaginacion() {
  const total = Math.ceil(S.ventasTotal/S.perPage);
  const info  = document.getElementById('pag-info');
  const prev  = document.getElementById('btn-prev');
  const next  = document.getElementById('btn-next');

  if (info) {
    const f = Math.min((S.page-1)*S.perPage+1, S.ventasTotal);
    const t = Math.min(S.page*S.perPage, S.ventasTotal);
    info.textContent = S.ventasTotal>0 ? `Mostrando ${f}–${t} de ${S.ventasTotal}` : 'Sin resultados';
  }
  if (prev) prev.disabled = S.page<=1;
  if (next) next.disabled = S.page>=total;
}

function updateVentasCountLabel() {
  const el = document.getElementById('ventas-count-label');
  if (el) el.textContent = `${S.ventasTotal} venta${S.ventasTotal!==1?'s':''}`;
}

function paginaAnterior() { if(S.page>1) { S.page--; loadVentas(); } }
function paginaSiguiente() {
  if (S.page < Math.ceil(S.ventasTotal/S.perPage)) { S.page++; loadVentas(); }
}

function setFiltro(f) {
  S.filtro = f; S.page = 1;
  document.querySelectorAll('.filter-btn[data-f]').forEach(b => b.classList.toggle('active', b.dataset.f===f));
  const cd = document.getElementById('custom-dates');
  if (cd) cd.style.display = f==='custom' ? 'flex' : 'none';
  loadVentas();
}

function buscarVentas() {
  S.busqueda = document.getElementById('ventas-search')?.value || '';
  S.page = 1;
  loadVentas();
}

/* ============================================================
   DETALLE DE VENTA
   ============================================================ */
async function cambiarEstadoEntrega(ventaId, nuevoEstado) {
  try {
    const { error } = await sb.from('ventas').update({ estado_entrega: nuevoEstado }).eq('id', ventaId).eq('auth_user_id', S.userId);
    if (error) throw error;
    const v = S.ventas.find(x => x.id === ventaId);
    if (v) v.estado_entrega = nuevoEstado;
    showToast(nuevoEstado === 'pendiente' ? 'Marcada como pendiente de entrega — aparecerá en Rutas de Reparto' : 'Marcada como entregada');
    abrirDetalle(ventaId);
  } catch (e) {
    showToast('No se pudo actualizar el estado de entrega', 'error');
  }
}

// Deja editar la fecha en que se hizo una venta ya guardada -- util
// cuando se registra algo con retraso y quedó con la fecha de hoy
// por error. Si esta venta ya generó un movimiento en Caja, ese
// movimiento se corrige a la misma fecha, para que Caja y Reportes
// nunca queden desincronizados de la factura real.
function editarFechaVenta(ventaId) {
  const venta = S.ventas.find(v => v.id === ventaId);
  if (!venta) return;
  const cont = document.getElementById('det-fecha-display');
  if (!cont) return;
  cont.innerHTML = `
    <input type="date" id="det-fecha-input" value="${(venta.fecha||'').slice(0,10)}" style="width:150px;display:inline-block"/>
    <button class="btn-icon" style="width:22px;height:22px;display:inline-flex" title="Guardar" onclick="guardarFechaVenta('${ventaId}')">✅</button>
    <button class="btn-icon" style="width:22px;height:22px;display:inline-flex" title="Cancelar" onclick="abrirDetalle('${ventaId}')">✕</button>
  `;
}

async function guardarFechaVenta(ventaId) {
  const input = document.getElementById('det-fecha-input');
  const nuevaFecha = input?.value;
  if (!nuevaFecha) { showToast('Elige una fecha', 'error'); return; }

  try {
    const venta = S.ventas.find(v => v.id === ventaId);
    await sb.from('ventas').update({ fecha: nuevaFecha }).eq('id', ventaId).eq('auth_user_id', S.userId);

    // Mantener sincronizado el movimiento de Caja que generó esta venta
    if (venta?.referencia_caja) {
      await sb.from('movimientos_financieros').update({ fecha: nuevaFecha })
        .eq('id', venta.referencia_caja).eq('auth_user_id', S.userId);
    }

    if (venta) venta.fecha = nuevaFecha;
    showToast('Fecha actualizada');
    await loadVentas();
    abrirDetalle(ventaId);
  } catch (e) {
    console.error('guardarFechaVenta:', e);
    showToast('No se pudo actualizar la fecha', 'error');
  }
}


async function abrirDetalle(ventaId) {
  S.ventaDetalleId = ventaId;
  const venta = S.ventas.find(v => v.id === ventaId);
  if (!venta) return;

  openModal('modal-detalle');
  document.getElementById('det-title').textContent    = `Venta ${venta.numero_venta}`;
  document.getElementById('det-subtitle').textContent = fmtFecha(venta.fecha);

  const body = document.getElementById('det-body');
  body.innerHTML = '<p style="text-align:center;padding:24px;color:var(--text-muted)">Cargando detalle…</p>';

  // Mostrar/ocultar botón anular
  const btnAnular = document.getElementById('btn-anular-venta');
  if (btnAnular) btnAnular.style.display = venta.estado==='completada' ? '' : 'none';
  // 💳 Corregir forma de pago: solo ventas completadas de contado (crédito y fiado se cobran en su módulo).
  const btnCorregirPago = document.getElementById('btn-corregir-pago');
  if (btnCorregirPago) btnCorregirPago.style.display = (venta.estado === 'completada' && !esVentaACredito(venta) && window.N360CorregirPago) ? '' : 'none';

  try {
    const { data: items } = await sb.from('venta_detalles').select('*')
      .eq('venta_id', ventaId).eq('auth_user_id', S.userId);

    const estadoCls = {completada:'estado-completada',anulada:'estado-anulada',devuelta:'estado-devuelta'}[venta.estado]||'estado-completada';

    body.innerHTML = `
      <div class="detalle-grid">
        <div class="detalle-item">
          <div class="detalle-label">Número</div>
          <div class="detalle-value" style="font-family:var(--font-mono);font-weight:700;color:var(--accent)">${esc(venta.numero_venta)}</div>
        </div>
        <div class="detalle-item">
          <div class="detalle-label">Estado</div>
          <div class="detalle-value">${etiquetaPagoVenta(venta)}</div>
        </div>
        <div class="detalle-item">
          <div class="detalle-label">Fecha</div>
          <div class="detalle-value" id="det-fecha-display">
            ${fmtFecha(venta.fecha)}
            <button class="btn-icon" style="width:20px;height:20px;display:inline-flex;vertical-align:middle" title="Editar fecha" onclick="editarFechaVenta('${venta.id}')">✏️</button>
          </div>
        </div>
        <div class="detalle-item">
          <div class="detalle-label">Método de pago</div>
          <div class="detalle-value">${metodoPagoVenta(venta)}</div>
        </div>
        ${esVentaACredito(venta) ? `
        <div class="detalle-item full" id="det-credito-box">
          <div class="detalle-label">Crédito de esta venta</div>
          <div class="detalle-value" style="color:var(--text-muted);font-size:12.5px">Cargando…</div>
        </div>` : ''}
        ${Number(venta.comision_monto) > 0 ? `
        <div class="detalle-item">
          <div class="detalle-label">Comisión del banco (${venta.comision_porcentaje}%)</div>
          <div class="detalle-value" style="color:var(--warning);font-weight:600" title="Solo visible aquí, en el sistema — nunca aparece en la factura del cliente">
            −${fmt(venta.comision_monto)}
          </div>
        </div>` : ''}
        <div class="detalle-item full">
          <div class="detalle-label">Cliente</div>
          <div class="detalle-value" style="font-weight:600">${esc(venta.cliente_nombre||'Consumidor Final')}</div>
        </div>
        ${venta.cliente_id && venta.estado === 'completada' ? `
        <div class="detalle-item full">
          <div class="detalle-label">Entrega</div>
          <div class="detalle-value">
            ${venta.estado_entrega === 'pendiente'
              ? `<span class="estado-badge" style="background:var(--warning-soft);color:var(--warning)">📦 Pendiente de entrega</span>
                 <button class="btn-secondary btn-sm" style="margin-left:8px" onclick="cambiarEstadoEntrega('${venta.id}','entregado')">Marcar entregado</button>`
              : venta.estado_entrega === 'entregado'
                ? `<span class="estado-badge" style="background:var(--success-soft);color:var(--success)">✅ Entregado</span>`
                : `<button class="btn-secondary btn-sm" onclick="cambiarEstadoEntrega('${venta.id}','pendiente')">📦 Marcar pendiente de entrega</button>`}
          </div>
        </div>` : ''}
        ${venta.observaciones ? `
        <div class="detalle-item full">
          <div class="detalle-label">Observaciones</div>
          <div class="detalle-value">${esc(venta.observaciones)}</div>
        </div>` : ''}
        <div class="detalle-divider"></div>
        <div class="detalle-item full">
          <div class="detalle-label">Productos y servicios</div>
          <table class="detalle-items-table">
            <thead>
              <tr>
                <th>Ítem</th><th>Tipo</th><th>Qty</th><th>Precio</th><th>Desc.</th><th>Subtotal</th><th class="n360-costo">Ganancia</th>
              </tr>
            </thead>
            <tbody>
              ${(items||[]).map(it => `
              <tr>
                <td style="font-weight:500">${esc(it.producto_nombre)}${it.producto_sku && String(it.producto_sku).trim() && String(it.producto_sku).trim() !== '-' ? `<div style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted);font-weight:400">Código: ${esc(it.producto_sku)}</div>` : ''}${it.cabys && window.N360CR && window.N360CR.activo && window.N360CR.activo() ? `<div style="font-size:11px;color:var(--text-muted);font-weight:400">CAByS: ${esc(it.cabys)}</div>` : ''}${it.escala_nombre ? `<div style="font-size:11px;color:var(--accent);font-weight:600">📊 ${esc(it.escala_nombre)}</div>` : ''}</td>
                <td><span class="tipo-item-badge ${it.tipo_item==='producto'?'badge-prod':'badge-serv'}">${it.tipo_item}</span></td>
                <td>${Number(it.cantidad).toLocaleString('es-NI',{maximumFractionDigits:3})}</td>
                <td>${fmt(it.precio)}</td>
                <td>${Number(it.descuento)>0 ? fmt(it.descuento) : '—'}</td>
                <td style="font-weight:600">${fmt(it.subtotal)}</td>
                <td class="n360-costo" style="color:var(--success);font-weight:600">${fmt(it.ganancia)}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div class="detalle-divider"></div>
        <div class="detalle-item">
          <div class="detalle-label">Subtotal</div>
          <div class="detalle-value">${fmt(venta.subtotal)}</div>
        </div>
        <div class="detalle-item">
          <div class="detalle-label">Descuento</div>
          <div class="detalle-value">${fmt(venta.descuento)}</div>
        </div>
        ${window.N360Vendedor ? N360Vendedor.htmlDetalle(venta) : ''}
        ${Number(venta.descuento_general) > 0 ? `<div class="detalle-item">
          <div class="detalle-label">Incluye descuento general</div>
          <div class="detalle-value">${fmt(venta.descuento_general)} <span style="font-size:12px;color:var(--text-muted)">(${venta.descuento_general_modo === 'porcentaje' ? Number(venta.descuento_general_valor) + '%' : 'monto fijo'}${venta.descuento_general_motivo ? ' · ' + esc(venta.descuento_general_motivo) : ''})</span></div>
        </div>` : ''}
        <div class="detalle-item">
          <div class="detalle-label">Impuestos${venta.iva_porcentaje ? ` (${Number(venta.iva_porcentaje)}%)` : ''}</div>
          <div class="detalle-value">${fmt(venta.impuesto)}</div>
        </div>
        <div class="detalle-item">
          <div class="detalle-label">TOTAL</div>
          <div class="detalle-value" style="font-size:20px;font-weight:800;color:var(--accent)">${fmt(venta.total)}</div>
        </div>
        <div class="detalle-item n360-costo">
          <div class="detalle-label">Ganancia</div>
          <div class="detalle-value" style="color:var(--success);font-weight:700">${fmt(venta.ganancia)}</div>
        </div>
        <div class="detalle-item">
          <div class="detalle-label">Costo total</div>
          <div class="detalle-value" style="color:var(--text-secondary)">${fmt(venta.costo_total)}</div>
        </div>
      </div>
    `;
    // Botones de "Corregir venta" y edicion segura (nota / cliente)
    try { window.N360Correccion?.decorarDetalle(venta); } catch (eCorr) { console.warn('decorarDetalle:', eCorr); }
    if (esVentaACredito(venta)) pintarCreditoDeVenta(venta);
    // Devoluciones: botón "↩️ Devolución", las ya hechas y sus candados
    try { window.N360Devolucion?.decorarDetalle(venta); } catch (eDev) { console.warn('devoluciones:', eDev); }
    // Números de serie vendidos en esta venta (solo si el negocio los usa)
    try { if (S.empresaConfig?.usa_numero_serie === true && window.N360Series) window.N360Series.pintarSeriesVenta({ sb, userId: S.userId, empresaConfig: S.empresaConfig }, ventaId, items, body); } catch (eSer) { console.warn('series de la venta:', eSer); }
  } catch(e) {
    body.innerHTML = `<p style="color:var(--danger);padding:20px">Error al cargar detalle: ${e.message}</p>`;
  }
}

/* ============================================================
   ANULAR VENTA
   ============================================================ */
function abrirConfirmarAnular() {
  const m = document.getElementById('anular-motivo'); if (m) m.value = '';
  const w = document.getElementById('anular-comision-wrap'), chk = document.getElementById('chk-anular-comision-devuelta');
  if (w) w.style.display = 'none'; if (chk) chk.checked = false;
  S._anularComision = 0;
  openModal('modal-anular');
  // ¿Esta venta tiene comisión del banco vigente? (gasto activo ligado a la venta)
  const id = S.ventaDetalleId;
  if (id && w) comisionVigenteDeVenta(id).then(monto => {
    if (S.ventaDetalleId !== id || !(monto > 0)) return;
    S._anularComision = monto;
    document.getElementById('anular-comision-monto').textContent = fmt(monto);
    w.style.display = '';
  }).catch(e => console.warn('comisión de la venta:', e));
}
// Suma de la comisión del banco que sigue vigente para la venta (gastos activos ligados a ella)
async function comisionVigenteDeVenta(ventaId) {
  const { data, error } = await sb.from('gastos').select('monto')
    .eq('auth_user_id', S.userId).eq('venta_id', ventaId).eq('estado', 'activo');
  if (error) throw error;
  return round2((data || []).reduce((s, g) => s + (Number(g.monto) || 0), 0));
}
// La comisión se queda como gasto (no reembolsable): solo se deja la nota. No cambia montos.
async function anotarComisionNoReembolsable(ventaId, numeroVenta) {
  const { data } = await sb.from('gastos').select('id, observaciones')
    .eq('auth_user_id', S.userId).eq('venta_id', ventaId).eq('estado', 'activo');
  for (const g of (data || [])) {
    const nota = `Venta ${numeroVenta || ''} anulada: comisión no reembolsable`.replace(/\s+/g, ' ');
    if (String(g.observaciones || '').includes('comisión no reembolsable')) continue;
    await sb.from('gastos').update({ observaciones: ((g.observaciones ? g.observaciones + ' · ' : '') + nota).slice(0, 500) })
      .eq('id', g.id).eq('auth_user_id', S.userId);
  }
}

async function anularVenta() {
  const id = S.ventaDetalleId;
  if (!id) return;

  let motivoAnular = (document.getElementById('anular-motivo')?.value || '').trim();
  if (motivoAnular.length < 3) { showToast('Escribe por qué se anula la venta (queda en el reporte).', 'error'); document.getElementById('anular-motivo')?.focus(); return; }
  // Plan Empresa: si el dueño lo configuró, anular una venta necesita el visto bueno de un administrador.
  if (window.N360Aprob) {
    const vAp = (S.ventas || []).find(v => v.id === id);
    const ap = await N360Aprob.revisar(sb, 'anular', { monto: vAp ? Number(vAp.total) || 0 : 0, ref: id,
      resumen: `Anular la venta ${vAp && vAp.numero_venta ? vAp.numero_venta : ''}${vAp ? ' de ' + fmt(vAp.total) : ''} · Motivo: ${motivoAnular}`.replace(/\s+/g, ' '), detalle: { venta_id: id } });
    if (!ap.ok) return;
    if (ap.por) motivoAnular = `${motivoAnular} · ${N360Aprob.nota(ap)}`;
  }

  // Candado: anular SIN descontar de Caja deja ese dinero sumando en Caja aunque la
  // venta ya no exista. Solo es correcto si el dinero de verdad se quedó en el negocio.
  if (document.getElementById('chk-anular-descontar-caja')?.checked === false) {
    const vAn = (S.ventas || []).find(v => v.id === id);
    const montoTxt = vAn ? fmt(vAn.total) : 'el dinero de esta venta';
    if (!confirm(`Vas a anular la venta SIN descontarla de Caja.\n\n${montoTxt} seguirá sumando en Caja aunque la venta ya no aparezca en Ventas.\n\nHazlo solo si ese dinero de verdad se quedó en el negocio (no se devolvió). Si la venta fue un error y el dinero nunca entró, cancela y deja marcada la casilla.\n\n¿Anular sin descontar de Caja?`)) return;
  }

  const btn = document.getElementById('btn-confirmar-anular');
  if (btn) btn.disabled = true;

  try {
    // Protección: si por cualquier motivo ya estaba anulada, no se
    // vuelve a devolver el stock (evitaría duplicar la devolución).
    const { data: ventaActual, error: errVentaActual } = await sb.from('ventas')
      .select('estado, cliente_id, total, metodo_pago').eq('id', id).eq('auth_user_id', S.userId).maybeSingle();
    if (errVentaActual) throw errVentaActual;
    if (!ventaActual) throw new Error('Venta no encontrada');
    if (ventaActual.estado === 'anulada') {
      showToast('Esta venta ya estaba anulada', 'warning');
      closeModal('modal-anular'); closeModal('modal-detalle');
      return;
    }

    // Devoluciones: una venta con devoluciones no se anula (se revisa ANTES de tocar inventario o Caja;
    // la base de datos además lo rechaza).
    if (window.N360DevolucionesVenta) {
      const bloqDev = await N360DevolucionesVenta.bloqueoPorDevoluciones(sb, id);
      if (bloqDev) { showToast(bloqDev, 'error'); if (btn) btn.disabled = false; return; }
    }

    // Crédito con abonos: no se anula desde aquí. Antes, la deuda salía de los
    // libros pero los abonos (y su dinero en Caja) se quedaban (caso real:
    // V-000830 y V-001066). Se revisa ANTES de devolver inventario o tocar
    // nada; la base de datos además lo rechaza (trg_ventas_no_anular_credito_con_abonos).
    {
      const { data: credsVenta } = await sb.from('creditos').select('id, numero_credito')
        .eq('venta_id', id).eq('auth_user_id', S.userId);
      for (const cv of (credsVenta || [])) {
        const { count: nAbonos } = await sb.from('creditos_pagos').select('id', { count: 'exact', head: true })
          .eq('credito_id', cv.id).or('estado.is.null,estado.neq.anulado');
        if ((nAbonos || 0) > 0) {
          showToast(`Esta venta a crédito ya tiene ${nAbonos} abono(s) en el crédito ${cv.numero_credito || ''}. Primero anula esos abonos en Créditos (así el dinero sale de Caja) y después anula la venta.`, 'error');
          if (btn) btn.disabled = false;
          return;
        }
      }
    }

    // Fiados: si esta venta se dejó fiada y el cliente ya hizo abonos o pagos,
    // no se anula desde aquí (el dinero ya entró a Caja). La base lo revisa también.
    if (ventaActual.metodo_pago === 'fiado') {
      const { data: fiadoVinc } = await sb.from('fiados').select('id, estado').eq('venta_id', id).eq('auth_user_id', S.userId).maybeSingle();
      if (fiadoVinc && fiadoVinc.estado !== 'eliminado') {
        const { count: nPagos } = await sb.from('fiado_pagos').select('id', { count: 'exact', head: true }).eq('fiado_id', fiadoVinc.id);
        if ((nPagos || 0) > 0) {
          showToast('Este fiado ya tiene abonos o pagos registrados, no se puede anular la venta.', 'error');
          if (btn) btn.disabled = false;
          return;
        }
      }
    }

    // Todo en UNA sola operación del servidor (o se hace todo, o nada):
    // inventario (presentaciones y combos incluidos), estado de la venta,
    // fiado, cliente, IVA, retención de IR, proforma, crédito y el reverso
    // en Caja. Si ya estaba anulada, el servidor no repite nada.
    const descontarCaja = document.getElementById('chk-anular-descontar-caja')?.checked !== false;
    const { data: res, error: errAn } = await sb.rpc('venta_anular_atomica', {
      p_venta_id: id, p_descontar_caja: descontarCaja, p_fecha: todayISO(),
    });
    if (errAn) throw errAn;
    if (res?.ya_anulada) {
      showToast('Esta venta ya estaba anulada', 'warning');
      closeModal('modal-anular'); closeModal('modal-detalle');
      await Promise.allSettled([loadVentas(), loadKPIs(), loadProductosCache()]);
      return;
    }
    const proformaRevertida = !!res?.proforma_revertida;
    const creditoCancelado  = !!res?.credito_cancelado;
    // Motivo y quién anuló (para el Reporte de anulaciones y devoluciones). Si falla, la anulación ya quedó hecha.
    try {
      await sb.from('ventas').update({ anulado_motivo: motivoAnular.slice(0, 300), anulada_por: (typeof obtenerNombrePerfilActivo === 'function' ? obtenerNombrePerfilActivo() : null) || null })
        .eq('id', id).eq('auth_user_id', S.userId);
    } catch (eMot) { console.warn('No se guardó el motivo de la anulación:', eMot); }

    // La comisión del banco de esa venta (si se pagó con tarjeta) también se
    // anula cuando el dinero se devuelve en Caja: su gasto y su egreso.
    // La comisión del banco NO se devuelve al anular (el banco no la regresa):
    // queda como gasto y solo se anota. Solo se anula si el usuario marca que
    // el banco sí la devolvió (o que el cobro con tarjeta nunca se hizo).
    let comisionPendiente = false, comisionQueda = 0;
    const comisionDevuelta = document.getElementById('chk-anular-comision-devuelta')?.checked === true;
    if (comisionDevuelta) {
      try { await anularComisionDeVenta(id); }
      catch (eCom) { console.warn('No se pudo anular la comisión bancaria:', eCom); comisionPendiente = true; }
    } else {
      try {
        comisionQueda = await comisionVigenteDeVenta(id);
        if (comisionQueda > 0) await anotarComisionNoReembolsable(id, (S.ventas || []).find(v => v.id === id)?.numero_venta);
      } catch (eCom) { console.warn('Nota de la comisión no reembolsable:', eCom); }
    }

    closeModal('modal-anular');
    closeModal('modal-detalle');
    const mensajeBase = descontarCaja ? 'Venta anulada, stock devuelto y descontado de Caja' : 'Venta anulada y stock devuelto (sin tocar Caja)';
    const avisoCredito = creditoCancelado ? ' — el crédito asociado se canceló automáticamente' : '';
    showToast(mensajeBase + (proformaRevertida ? ' — la proforma volvió a su estado anterior' : '') + avisoCredito
      + (comisionPendiente ? ' — revisa la comisión del banco en Gastos (no se pudo anular sola)' : '')
      + (comisionQueda > 0 ? ` — la comisión del banco (${fmt(comisionQueda)}) quedó como gasto` : ''), 'warning');
    await Promise.allSettled([loadVentas(), loadKPIs(), loadProductosCache()]);
  } catch(e) {
    showToast('Error al anular: '+e.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ============================================================
   MÉTODOS DE PAGO (para el modal de venta)
   ============================================================ */
async function loadMetodosPago() {
  try {
    const { data, error } = await sb.from('metodos_pago').select('*')
      .eq('auth_user_id', S.userId).eq('activo', true).order('orden');
    if (error) throw error;
    S.metodosPago = data || [];
  } catch(e) {
    // Antes esto fallaba en silencio -- ahora queda en consola para
    // poder diagnosticar si vuelve a pasar (ej. problema de red
    // puntual, RLS, etc.) en vez de simplemente mostrar 3 métodos
    // sin ninguna pista de por qué.
    console.error('loadMetodosPago: usando fallback de emergencia, motivo real:', e);
    // Fallback con métodos comunes si la tabla no existe aún
    S.metodosPago = [
      { id:'efectivo',     nombre:'Efectivo',      es_default:true },
      { id:'transferencia',nombre:'Transferencia', es_default:false },
      { id:'tarjeta',      nombre:'Tarjeta',       es_default:false },
    ];
  }
}

/* ============================================================
   CARGAR PRODUCTOS Y CLIENTES (caché)
   ============================================================ */
async function loadProductosCache() {
  try {
    // Un producto marcado "es_sustancia_controlada" (Farmacia) NUNCA
    // se vende desde aqui -- solo desde Farmacia > Control de
    // Sustancias, que crea la venta real por su cuenta y ya aparece
    // en el historial de Ventas igual que cualquier otra.
    // Lectura con copia en la pestaña: solo se piden los productos que cambiaron desde la última vez
    // (ante cualquier duda se lee el catálogo completo, igual que antes; ver cache-productos.js).
    const baseVR = () => sb.from('productos').select('id,nombre,sku,descripcion,tipo,precio,costo,tipo_precio,stock_actual,activo,garantia_meses,es_materia_prima,unidad_medida,es_sustancia_controlada,principio_activo,ubicacion_fisica,unidad_codigo,permite_fraccion,contenido_cantidad,contenido_unidad_codigo,proveedor_nombre,updated_at')
      .eq('auth_user_id', S.userId);
    const completoVR = () => N360Leer.todo(() => baseVR().eq('activo', true).order('nombre'), 'productos');
    const { data } = window.N360Cache
      ? await N360Cache.lista({
          clave: 'ventas_productos_v2', userId: S.userId, completo: completoVR,
          delta: (desde) => N360Leer.todo(() => baseVR().gte('updated_at', desde), 'productos'),
          contar: () => sb.from('productos').select('id', { count: 'exact', head: true }).eq('auth_user_id', S.userId).eq('activo', true),
          filtro: (f) => f.activo === true, camposOrden: ['nombre'],
        })
      : await completoVR();
    const productos = (data || []).filter(p => p.es_sustancia_controlada !== true);

    // Combos: se agregan al MISMO catálogo de búsqueda/carrito que los
    // productos — con tipo:'producto' para que las validaciones de stock
    // ya existentes se apliquen igual (sin duplicar esa lógica), marcados
    // aparte con esCombo:true para tratarlos distinto solo al confirmar
    // la venta (ahí se descuenta el stock de sus componentes, no el del
    // combo, que no existe como fila en la tabla productos).
    let combosCache = [];
    try {
      const { data: combos } = await sb.from('combos')
        .select('id,nombre,sku,codigo_barras,precio,costo,tipo_precio,activo,garantia_meses')
        .eq('auth_user_id', S.userId).eq('activo', true).order('nombre');
      if (combos && combos.length) {
        const comboIds = combos.map(c => c.id);
        const { data: items } = await sb.from('combo_items')
          .select('combo_id, cantidad, productos(stock_actual, costo)').in('combo_id', comboIds);
        const itemsPorCombo = {};
        (items || []).forEach(it => {
          if (!itemsPorCombo[it.combo_id]) itemsPorCombo[it.combo_id] = [];
          itemsPorCombo[it.combo_id].push(it);
        });
        combosCache = combos.map(c => {
          const suyos = itemsPorCombo[c.id] || [];
          // Cuántos combos completos se pueden armar con el stock actual
          // de sus componentes (el más escaso manda).
          const stockDisponible = suyos.length
            ? Math.min(...suyos.map(it => Math.floor(Number(it.productos?.stock_actual || 0) / (Number(it.cantidad) || 1))))
            : 0;
          // Costo recalculado EN VIVO a partir del costo actual de cada
          // componente (no se usa el costo guardado en "combos", que
          // podría quedar desactualizado si el costo de un producto
          // cambió después de crear el combo).
          const costoActual = suyos.reduce((s, it) => s + Number(it.cantidad || 0) * Number(it.productos?.costo || 0), 0);
          return {
            id: c.id, nombre: c.nombre, sku: c.sku || c.codigo_barras || '',
            tipo: 'producto', precio: c.precio, costo: costoActual, tipo_precio: c.tipo_precio,
            stock_actual: stockDisponible, activo: c.activo, garantia_meses: c.garantia_meses,
            esCombo: true,
          };
        });
      }
    } catch (eCombo) { console.warn('No se pudieron cargar los combos para Ventas:', eCombo); }

    S.productosCache = [...productos, ...combosCache];
    try { await window.N360Unidades?.cargarPersonalizadas(sb, S.userId); } catch (_) {}
    await marcarPreparadosAlVender(productos);
  } catch(e) { S.productosCache = []; }
  // Con Stock Compartido activo, el stock del grupo tambien se refresca
  // (ej. despues de una venta), para que la busqueda no muestre
  // existencias viejas.
  if (S.stockCompartidoActivo) await cargarProductosGrupo();
}

async function loadClientesCache() {
  try {
    const baseC = () => sb.from('clientes').select('id,nombre,apellido,telefono,correo,activo,updated_at').eq('auth_user_id', S.userId);
    const completoC = () => N360Leer.todo(() => baseC().eq('activo', true).order('nombre'), 'clientes');
    const { data } = window.N360Cache
      ? await N360Cache.lista({ clave: 'ventas_clientes', userId: S.userId, completo: completoC,
          delta: (desde) => N360Leer.todo(() => baseC().gte('updated_at', desde), 'clientes'),
          contar: () => sb.from('clientes').select('id', { count: 'exact', head: true }).eq('auth_user_id', S.userId).eq('activo', true),
          filtro: (f) => f.activo === true, camposOrden: ['nombre'] })
      : await completoC();
    S.clientesCache = data || [];
  } catch(e) { S.clientesCache = []; }
}

/* Platos que se preparan al vender (Producción: receta "se prepara al vender").
   No llevan inventario propio: no se frenan por existencia, no se manda el plato a
   descontar (el servidor descuenta sus ingredientes en la misma operación de la venta)
   y su costo es el de sus ingredientes ahora mismo (como el costo en vivo de los combos).
   Los ingredientes "que se van gastando" (aceite, gas…) no entran por plato.
   Sin recetas así, nada cambia. */
const UNIDAD_BASE_RECETA = { gramo:['peso',1], kilogramo:['peso',1000], libra:['peso',453.59237], onza:['peso',28.349523125], quintal:['peso',45359.237], tonelada:['peso',1000000],
  mililitro:['volumen',1], litro:['volumen',1000], galon:['volumen',3785.411784], centimetro:['longitud',1], metro:['longitud',100], pulgada:['longitud',2.54],
  pie:['longitud',30.48], yarda:['longitud',91.44], vara:['longitud',83.59], unidad:['conteo',1], docena:['conteo',12], par:['conteo',2] };
function factorUnidadReceta(desde, prod) {                    // misma regla que el servidor (_unidad_factor)
  const u = prod?.unidad_codigo || '';
  if (!desde || desde === u) return 1;
  if (desde === prod?.unidad_compra_codigo && Number(prod?.factor_compra) > 0) return Number(prod.factor_compra);
  const a = UNIDAD_BASE_RECETA[desde], b = UNIDAD_BASE_RECETA[u];
  return a && b && a[0] === b[0] ? a[1] / b[1] : null;
}
async function marcarPreparadosAlVender(productos) {
  try {
    const { data: recs, error } = await sb.from('recetas_produccion')
      .select('producto_terminado_id, cantidad_producida, receta_componentes(producto_id, cantidad, unidad_codigo, uso_continuo)')
      .eq('auth_user_id', S.userId).eq('al_vender', true).eq('activa', true);
    if (error || !recs || !recs.length) return;
    const ids = [...new Set(recs.flatMap(r => (r.receta_componentes || []).map(c => c.producto_id)))];
    const { data: ings } = ids.length ? await sb.from('productos').select('id,costo,unidad_codigo,unidad_compra_codigo,factor_compra').in('id', ids) : { data: [] };
    const porId = new Map((ings || []).map(p => [p.id, p]));
    recs.forEach(r => {
      const p = productos.find(x => x.id === r.producto_terminado_id);
      if (!p) return;
      const costo = (r.receta_componentes || []).filter(c => !c.uso_continuo).reduce((t, c) => {
        const ing = porId.get(c.producto_id), f = factorUnidadReceta(c.unidad_codigo, ing);
        return t + (f == null ? 0 : Number(c.cantidad || 0) * f * Number(ing?.costo || 0));
      }, 0) / (Number(r.cantidad_producida) || 1);
      p.preparadoAlVender = true;
      p.costo = Math.round(costo * 100) / 100;
    });
  } catch (e) { console.warn('Platos que se preparan al vender (se sigue normal):', e); }
}
function esPreparadoAlVender(id) { return !!S.productosCache?.find(p => p.id === id && p.preparadoAlVender); }

async function loadEscalasCache() {
  try {
    const { data } = await N360Leer.todo(() => sb.from('precios_escala').select('id,producto_id,nombre,precio,orden,cantidad_minima')
      .eq('auth_user_id', S.userId).order('orden'), 'escalas de precio');
    const map = {};
    (data || []).forEach(e => {
      if (!map[e.producto_id]) map[e.producto_id] = [];
      map[e.producto_id].push(e);
    });
    // Escalas de precio de COMBOS: mismo mapa (las llaves son ids de
    // combos, que nunca chocan con ids de productos).
    try {
      const { data: comboEscalas } = await sb.from('combo_precios_escala')
        .select('id,combo_id,nombre,precio,orden').eq('auth_user_id', S.userId).order('orden');
      (comboEscalas || []).forEach(e => {
        if (!map[e.combo_id]) map[e.combo_id] = [];
        map[e.combo_id].push(e);
      });
    } catch (eCombo) { /* si falla, los combos con escala solo no muestran precios — no rompe nada más */ }
    S.escalasPorProducto = map;
  } catch(e) { S.escalasPorProducto = {}; }
}

/* ============================================================
   PRESENTACIONES DE VENTA — solo se cargan si el negocio activó
   la función en Configuración. Si está apagada, este mapa queda
   vacío y el carrito nunca muestra ningún selector: todo
   funciona exactamente igual que siempre.
   ============================================================ */
async function cargarPresentaciones() {
  S.presentacionesPorProducto = {};
  if (S.empresaConfig?.maneja_presentaciones !== true) return;
  try {
    const { data } = await sb.from('producto_presentaciones')
      .select('id,producto_id,nombre,factor,precio,orden')
      .eq('auth_user_id', S.userId).eq('activo', true).order('orden');
    const map = {};
    (data || []).forEach(p => {
      if (!map[p.producto_id]) map[p.producto_id] = [];
      map[p.producto_id].push(p);
    });
    S.presentacionesPorProducto = map;
  } catch (e) {
    console.warn('cargarPresentaciones:', e);
    S.presentacionesPorProducto = {};
  }
}

/* ============================================================
   PROMOCIONES — cargadas aparte, de forma defensiva (si algo
   falla aquí, Ventas sigue funcionando exactamente igual que
   siempre, simplemente sin aplicar ninguna promoción).
   ============================================================ */
async function loadPromocionesCache() {
  try {
    const { data } = await sb.from('promociones')
      .select('*, promocion_productos(producto_id)')
      .eq('auth_user_id', S.userId).eq('activo', true);
    S.promociones = data || [];
  } catch (e) { S.promociones = []; }

  const hayVigentes = S.promociones.some(promocionEstaVigente);
  const btn1 = document.getElementById('btn-ver-promociones');
  const btn2 = document.getElementById('btn-ver-promociones-vr');
  if (btn1) btn1.style.display = hayVigentes ? '' : 'none';
  if (btn2) btn2.style.display = hayVigentes ? '' : 'none';
}

/* ============================================================
   CLIENTES CON PAGO RECURRENTE
   (mensualidad / semanal / quincenal / anual)
   ============================================================ */
const FRECUENCIA_LABEL = { mensual:'Mensual', semanal:'Semanal', quincenal:'Quincenal', anual:'Anual' };
const DIAS_SEMANA_LABEL = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];

// Etiqueta legible de la frecuencia de un cliente recurrente, incluyendo
// "personalizado" (cada N semanas en un día fijo, o cada N meses).
function frecuenciaLabel(c) {
  if (c.frecuencia_pago !== 'personalizado') return FRECUENCIA_LABEL[c.frecuencia_pago] || '—';
  const intervalo = c.frecuencia_personalizada_intervalo || 1;
  if (c.frecuencia_personalizada_unidad === 'mes') {
    return intervalo === 1 ? 'Cada mes' : `Cada ${intervalo} meses`;
  }
  const dia = DIAS_SEMANA_LABEL[c.dia_pago ?? 1];
  return `Cada ${intervalo} ${dia}`;
}

function clampDia(anio, mes /*0-based*/, dia) {
  const ultimoDiaMes = new Date(anio, mes + 1, 0).getDate();
  return Math.min(Math.max(1, dia || 1), ultimoDiaMes);
}

/**
 * Calcula la SIGUIENTE fecha de pago a partir de la fecha ancla actual
 * (la fecha que ya vencía), NO desde la fecha en que se pagó.
 * Así, si el ciclo es "siempre el día 20", la próxima fecha sigue
 * siendo el 20 del mes siguiente, sin importar si el cliente completó
 * su pago el 20, el 25 o el 28.
 */
function calcularSiguienteFecha(fechaAnclaISO, frecuencia, diaPago, personalizado) {
  const [y, m, d] = fechaAnclaISO.split('-').map(Number);
  const ancla = new Date(y, m - 1, d);

  if (frecuencia === 'semanal') {
    const next = new Date(ancla);
    next.setDate(next.getDate() + 7);
    return ymd(next);
  }
  if (frecuencia === 'quincenal') {
    const next = new Date(ancla);
    next.setDate(next.getDate() + 15);
    return ymd(next);
  }
  if (frecuencia === 'anual') {
    const anio = ancla.getFullYear() + 1;
    const dia  = clampDia(anio, ancla.getMonth(), diaPago ?? ancla.getDate());
    return ymd(new Date(anio, ancla.getMonth(), dia));
  }
  if (frecuencia === 'personalizado' && personalizado) {
    const intervalo = Math.max(1, parseInt(personalizado.intervalo) || 1);
    if (personalizado.unidad === 'semana') {
      const next = new Date(ancla);
      next.setDate(next.getDate() + 7 * intervalo);
      return ymd(next);
    }
    // unidad === 'mes' — avanza N meses desde la fecha ancla (no solo 1),
    // para mantener el ciclo de cada N meses (trimestral, semestral, etc.)
    const anio = ancla.getFullYear();
    const mesSig = ancla.getMonth() + intervalo;
    const anioSig = anio + Math.floor(mesSig / 12);
    const mesSigNorm = ((mesSig % 12) + 12) % 12;
    const dia = clampDia(anioSig, mesSigNorm, diaPago ?? ancla.getDate());
    return ymd(new Date(anioSig, mesSigNorm, dia));
  }
  // mensual (default)
  const anio = ancla.getFullYear();
  const mesSig = ancla.getMonth() + 1;
  const anioSig = anio + Math.floor(mesSig / 12);
  const mesSigNorm = mesSig % 12;
  const dia = clampDia(anioSig, mesSigNorm, diaPago ?? ancla.getDate());
  return ymd(new Date(anioSig, mesSigNorm, dia));
}

/** Devuelve { montoDebido, atrasado, diasAtraso, alDia, esParcial } para un cliente recurrente */
function calcularEstadoPagoCliente(c) {
  const montoRecurrente = Number(c.monto_recurrente || 0);
  const saldoPendiente  = Number(c.saldo_pendiente  || 0);
  const montoDebido     = saldoPendiente > 0 ? saldoPendiente : montoRecurrente;
  const esParcial       = saldoPendiente > 0 && saldoPendiente < montoRecurrente;

  let atrasado = false, diasAtraso = 0;
  if (c.fecha_proxima_pago) {
    const hoy = new Date(todayISO() + 'T00:00:00');
    const prox = new Date(c.fecha_proxima_pago + 'T00:00:00');
    if (prox < hoy) {
      atrasado = true;
      diasAtraso = Math.floor((hoy - prox) / 86400000);
    }
  }
  return { montoDebido, atrasado, diasAtraso, esParcial };
}

async function loadClientesRecurrentes() {
  const tbody = document.getElementById('recurrentes-tbody');
  if (tbody) tbody.innerHTML = '<tr class="loading-row"><td colspan="7">Cargando clientes recurrentes…</td></tr>';
  try {
    const { data, error } = await N360Leer.todo(() => sb.from('clientes')
      .select('id,nombre,telefono,correo,tipo_cliente,frecuencia_pago,monto_recurrente,dia_pago,fecha_ultimo_pago,fecha_proxima_pago,saldo_pendiente,frecuencia_personalizada_unidad,frecuencia_personalizada_intervalo')
      .eq('auth_user_id', S.userId)
      .eq('tipo_cliente', 'recurrente')
      .eq('activo', true)
      .order('fecha_proxima_pago', { ascending: true, nullsFirst: false }), 'clientes');
    if (error) throw error;
    S.clientesRecurrentes = data || [];
    renderClientesRecurrentes();
  } catch(e) {
    console.warn('loadClientesRecurrentes:', e);
    S.clientesRecurrentes = [];
    if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">No se pudo cargar la lista de clientes recurrentes.</td></tr>`;
  }
}

// Buscador de la lista (solo filtra lo que se ve; no cambia ningún dato).
// Sin tildes ni mayúsculas: "jose" encuentra "José".
function _normBuscarRec(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
let _tBuscarRec = 0;
function filtrarClientesRecurrentes(texto) {
  S.recurrentesBusqueda = String(texto || '');
  clearTimeout(_tBuscarRec);
  _tBuscarRec = setTimeout(renderClientesRecurrentes, 120);
}

function renderClientesRecurrentes() {
  const tbody = document.getElementById('recurrentes-tbody');
  const label = document.getElementById('recurrentes-count-label');
  const todos = S.clientesRecurrentes || [];
  const q = _normBuscarRec(S.recurrentesBusqueda);
  const qTel = q.replace(/[^0-9]/g, '');
  const lista = !q ? todos : todos.filter(c => {
    const txt = _normBuscarRec([c.nombre, c.telefono, c.correo].join(' '));
    if (q.split(/\s+/).every(p => txt.includes(p))) return true;          // todas las palabras, en cualquier orden
    return qTel.length >= 3 && String(c.telefono || '').replace(/[^0-9]/g, '').includes(qTel);   // teléfono con o sin guiones
  });
  if (label) label.textContent = q
    ? `${lista.length} de ${todos.length} cliente${todos.length===1?'':'s'}`
    : `${todos.length} cliente${todos.length===1?'':'s'}`;
  if (!tbody) return;

  if (todos.length && !lista.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">
      <div class="empty-icon">🔎</div>
      <p>Ningún cliente recurrente coincide con "${esc(S.recurrentesBusqueda.trim())}".</p>
    </td></tr>`;
    return;
  }

  if (!S.clientesRecurrentes.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">
      <div class="empty-icon">🔁</div>
      <p>Aún no tienes clientes marcados como "Recurrente". Configúralos desde el módulo de Clientes.</p>
    </td></tr>`;
    return;
  }

  tbody.innerHTML = lista.map(c => {
    const est = calcularEstadoPagoCliente(c);
    const freqLabel = frecuenciaLabel(c);
    let estadoHtml;
    if (est.atrasado) {
      estadoHtml = `<span class="estado-badge estado-atrasado">Atrasado (${est.diasAtraso}d)</span>`;
    } else if (est.esParcial) {
      estadoHtml = `<span class="estado-badge estado-parcial">Pago parcial</span>`;
    } else {
      estadoHtml = `<span class="estado-badge estado-aldia">Al día</span>`;
    }
    return `
    <tr>
      <td>
        <div style="font-weight:600;color:var(--text-primary)">${esc(c.nombre)}</div>
        <div class="td-cliente-sub">${esc(c.telefono || c.correo || '')}</div>
      </td>
      <td style="color:var(--text-secondary);font-size:13px">${freqLabel}</td>
      <td style="color:var(--text-secondary);font-size:12.5px">${fmtFecha(c.fecha_ultimo_pago)}</td>
      <td style="color:var(--text-secondary);font-size:12.5px">${fmtFecha(c.fecha_proxima_pago)}</td>
      <td class="td-total">${fmt(est.montoDebido)}</td>
      <td>${estadoHtml}</td>
      <td class="td-actions">
        <button class="btn-primary" style="padding:6px 12px;font-size:12.5px" onclick="abrirModalPagoRecurrente('${c.id}')">
          Crear pago
        </button>
        ${window.N360RecEditar ? `<button class="btn-secondary" style="padding:6px 10px;font-size:12.5px;margin-left:4px" title="Cambiar fecha, monto o frecuencia" onclick="N360RecEditar.abrir('${c.id}')">✏️ Editar</button>` : ''}
      </td>
    </tr>`;
  }).join('');
}

/* ------------------------------------------------------------
   MODAL: REGISTRAR PAGO
------------------------------------------------------------ */
function abrirModalPagoRecurrente(clienteId) {
  const c = S.clientesRecurrentes.find(x => x.id === clienteId);
  if (!c) return;
  S.pagoRecurrenteActivo = c;

  const est = calcularEstadoPagoCliente(c);
  S.pagoRecurrenteMontoDebido = est.montoDebido;

  document.getElementById('pr-cliente-nombre').textContent = c.nombre;
  document.getElementById('pr-frecuencia').textContent = frecuenciaLabel(c);
  document.getElementById('pr-fecha-proxima').textContent = fmtFecha(c.fecha_proxima_pago);
  document.getElementById('pr-ultimo-pago').textContent = fmtFecha(c.fecha_ultimo_pago);
  document.getElementById('pr-estado-badge').innerHTML = est.atrasado
    ? `<span class="estado-badge estado-atrasado">Atrasado (${est.diasAtraso}d)</span>`
    : (est.esParcial ? `<span class="estado-badge estado-parcial">Pago parcial</span>` : `<span class="estado-badge estado-aldia">Al día</span>`);
  document.getElementById('pr-monto-debido').textContent = fmt(est.montoDebido);

  // Reset formulario
  document.querySelector('input[name="pr-tipo"][value="completo"]').checked = true;
  document.getElementById('pr-wrap-monto-parcial').style.display = 'none';
  document.getElementById('pr-monto-parcial').value = '';
  document.getElementById('pr-observaciones').value = '';
  document.getElementById('pr-iva-activo').checked = true;
  document.getElementById('pr-iva-porcentaje').value = S.empresaConfig?.porcentaje_iva ? Number(S.empresaConfig.porcentaje_iva) : 15;

  // Métodos de pago
  const sel = document.getElementById('pr-metodo-pago');
  if (sel) {
    sel.innerHTML = S.metodosPago.map(m => `<option value="${m.id}" data-nombre="${esc(m.nombre)}">${esc(m.nombre)}</option>`).join('');
  }
  const wrapBancoPR = document.getElementById('pr-wrap-banco');
  if (wrapBancoPR) wrapBancoPR.style.display = 'none';
  const bancoSelPR = document.getElementById('pr-banco');
  if (bancoSelPR) bancoSelPR.value = '';

  actualizarResumenPagoRecurrente();
  openModal('modal-pago-recurrente');
}

function cerrarModalPagoRecurrente() {
  closeModal('modal-pago-recurrente');
  S.pagoRecurrenteActivo = null;
}

function onCambioTipoPagoRecurrente() {
  const tipo = document.querySelector('input[name="pr-tipo"]:checked')?.value;
  const wrap = document.getElementById('pr-wrap-monto-parcial');
  wrap.style.display = (tipo === 'parcial') ? '' : 'none';
  actualizarResumenPagoRecurrente();
}

/**
 * Calcula lo que va a suceder con este pago SIN tocar el estado global:
 * cuánto se abona ahora, si con eso el periodo queda liquidado, y — solo
 * si queda liquidado — cuánto IVA se suma (sobre la cuota completa del
 * periodo, no solo sobre el remanente que se esté cobrando ahora mismo).
 *
 * REGLA DE NEGOCIO: el IVA nunca se cobra en un pago parcial. Solo se
 * habilita cuando el pago que se está registrando deja el periodo en
 * C$0 pendiente — ya sea porque el cliente pagó todo de una vez, o
 * porque este pago es el que completa un saldo que venía de un abono
 * parcial anterior. En ese caso se detecta automáticamente y se suma.
 */
function calcularPagoRecurrente() {
  const c = S.pagoRecurrenteActivo;
  const tipo = document.querySelector('input[name="pr-tipo"]:checked')?.value || 'completo';
  const montoDebido = S.pagoRecurrenteMontoDebido || 0;

  let montoBase; // lo que se abona ahora a la deuda, SIN impuesto
  if (tipo === 'completo') {
    montoBase = montoDebido;
  } else {
    montoBase = parseFloat(document.getElementById('pr-monto-parcial')?.value || 0) || 0;
    if (montoBase > montoDebido) montoBase = montoDebido;
  }

  const restante  = Math.max(0, montoDebido - montoBase);
  const esCompleto = restante <= 0.01; // este pago deja el periodo en cero

  const ivaActivo = esCompleto && (document.getElementById('pr-iva-activo')?.checked || false);
  const ivaPct    = parseFloat(document.getElementById('pr-iva-porcentaje')?.value || 0) || 0;

  // El IVA se calcula sobre la CUOTA COMPLETA del periodo (monto_recurrente),
  // no solo sobre el remanente — así, si hubo un abono parcial sin IVA antes,
  // el IVA de todo el periodo se suma completo en el pago que lo liquida.
  const baseIva = Number(c?.monto_recurrente || montoDebido);
  const montoIva = ivaActivo && ivaPct > 0 ? baseIva * (ivaPct / 100) : 0;

  const totalACobrar = montoBase + montoIva; // el IVA SE SUMA al total, no se resta
  const montoCaja    = montoBase;            // a Caja entra el neto (sin IVA)

  return { tipo, montoBase, restante, esCompleto, ivaActivo, ivaPct, montoIva, totalACobrar, montoCaja };
}

function actualizarResumenPagoRecurrente() {
  const r = calcularPagoRecurrente();

  const wrapIva  = document.getElementById('pr-wrap-iva');
  const hintSin  = document.getElementById('pr-hint-sin-iva');
  const filaIva  = document.getElementById('pr-r-iva-row');

  if (r.esCompleto) {
    // El pago liquida el periodo: se habilita la opción de IVA.
    if (wrapIva)  wrapIva.style.display  = '';
    if (hintSin)  hintSin.style.display  = 'none';
  } else {
    // Pago parcial que NO liquida el periodo: sin opción de IVA.
    if (wrapIva)  wrapIva.style.display  = 'none';
    if (hintSin)  hintSin.style.display  = '';
  }

  document.getElementById('pr-r-base').textContent  = fmt(r.montoBase);
  filaIva.style.display = r.ivaActivo ? 'flex' : 'none';
  document.getElementById('pr-r-iva').textContent   = fmt(r.montoIva);
  document.getElementById('pr-r-total').textContent = fmt(r.totalACobrar);
  document.getElementById('pr-r-caja').textContent  = fmt(r.montoCaja);
  document.getElementById('pr-r-restante').textContent = fmt(r.restante);
}

/* ------------------------------------------------------------
   CONFIRMAR PAGO — crea la venta (viaja a Caja, Reportes,
   Dashboard e Impuestos, igual que confirmarVenta())
------------------------------------------------------------ */
// Si una venta se crea pero sus productos no se pudieron guardar, la venta
// queda vacía y activa (suma en reportes sin productos). En ese punto aún
// no se ha tocado caja ni inventario, así que se ANULA (nunca se borra)
// con una nota, y el usuario puede volver a intentarlo.
async function anularVentaIncompleta(cliente, userId, ventaId) {
  if (!ventaId) return;
  try {
    await cliente.from('ventas').update({
      estado: 'anulada',
      observaciones: 'Anulada automáticamente: no se pudieron guardar sus productos (falla de conexión). Se puede volver a registrar.',
    }).eq('id', ventaId).eq('auth_user_id', userId);
  } catch (e) { console.warn('anularVentaIncompleta:', e); }
}

async function confirmarPagoRecurrente() {
  const c = S.pagoRecurrenteActivo;
  if (!c) return;

  const r = calcularPagoRecurrente();
  const { montoBase, restante, esCompleto, ivaActivo, ivaPct, montoIva, totalACobrar, montoCaja } = r;
  const montoDebido = S.pagoRecurrenteMontoDebido || 0;

  if (!montoBase || montoBase <= 0) { showToast('Ingresa un monto válido', 'error'); return; }
  if (montoBase > montoDebido + 0.01) { showToast('El monto no puede ser mayor a lo que debe', 'error'); return; }

  const observaciones = document.getElementById('pr-observaciones')?.value.trim() || null;
  const metodoSel = document.getElementById('pr-metodo-pago');
  const metodoPagoId = metodoSel?.value || null;
  const metodoPagoNombre = metodoSel?.selectedOptions?.[0]?.dataset?.nombre || 'Efectivo';
  let bancoPagoId = null;
  if (document.getElementById('pr-wrap-banco')?.style.display !== 'none') {
    bancoPagoId = document.getElementById('pr-banco')?.value || null;
    if (!bancoPagoId) { showToast('Elige de qué banco entra este pago', 'error'); return; }
  }

  const btn = document.getElementById('btn-confirmar-pago-recurrente');
  const btnHtmlOriginal = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }

  try {
    /* ----------------------------------------------------------
       PASO A: Número de venta
    ---------------------------------------------------------- */
    // Numeración sin saltos: el número lo pone la base al guardar la venta (abajo se lee el real).
    let numeroVenta = null;

    /* ----------------------------------------------------------
       PASO B: Insertar la venta (el pago SIEMPRE se registra
       como venta para que viaje a Caja, Reportes, Dashboard e
       Impuestos automáticamente)
    ---------------------------------------------------------- */
    const concepto = esCompleto
      ? `Pago recurrente completo — ${c.nombre}`
      : `Pago recurrente parcial — ${c.nombre}`;

    const ventaPayload = {
      auth_user_id:       S.userId,
      numero_venta:       numeroVenta,
      cliente_id:         c.id,
      cliente_nombre:     c.nombre,
      fecha:              todayISO(),
      subtotal:           montoBase,
      descuento:          0,
      impuesto:           montoIva,
      total:              totalACobrar,
      costo_total:        0,
      metodo_pago_id:      metodoPagoId,
      metodo_pago_nombre:  metodoPagoNombre,
      categoria:          'Pago recurrente',
      estado:             'completada',
      observaciones:      observaciones,
      creado_por_nombre:  obtenerNombrePerfilActivo(),
    };
    const ventaPayloadConIva = { ...ventaPayload, iva_activo: ivaActivo, iva_porcentaje: ivaActivo ? ivaPct : 0 };

    let ventaNueva, errVenta;
    ({ data: ventaNueva, error: errVenta } = await sb.from('ventas').insert(ventaPayloadConIva).select('id, numero_venta').single());
    if (errVenta) {
      ({ data: ventaNueva, error: errVenta } = await sb.from('ventas').insert(ventaPayload).select('id, numero_venta').single());
    }
    if (errVenta) throw errVenta;
    const ventaId = ventaNueva.id;
    numeroVenta = ventaNueva.numero_venta;

    /* ----------------------------------------------------------
       PASO C: Detalle de venta (un ítem tipo servicio)
    ---------------------------------------------------------- */
    const { error: errDetRec } = await sb.from('venta_detalles').insert({
      auth_user_id:    S.userId,
      venta_id:        ventaId,
      producto_nombre: concepto,
      tipo_item:       'servicio',
      cantidad:        1,
      precio:          montoBase,
      costo:           0,
      descuento:       0,
      subtotal:        montoBase,
      ganancia:        montoBase,
    });
    // Antes no se revisaba: si fallaba, quedaba una venta vacía y
    // aun así se registraba el cobro en Caja.
    if (errDetRec) { await anularVentaIncompleta(sb, S.userId, ventaId); throw errDetRec; }

    /* ----------------------------------------------------------
       PASO D: Caja — igual que una venta normal: entra el monto
       neto de IVA (el IVA se registra aparte en Impuestos)
    ---------------------------------------------------------- */
    try {
      const { data: ultMov } = await sb.from('movimientos_financieros')
        .select('saldo_resultante')
        .eq('auth_user_id', S.userId).eq('estado', 'completado')
        .order('created_at', { ascending: false }).limit(1).maybeSingle();

      const saldoAnt = ultMov ? Number(ultMov.saldo_resultante) : 0;
      const saldoRes = saldoAnt + montoCaja;

      const { data: movNuevo } = await N360CajaSegura.insertarMovimiento(sb, {
        auth_user_id:       S.userId,
        tipo_flujo:         'INGRESO',
        tipo_movimiento:    'COBRO',
        concepto:           `${concepto} (${numeroVenta})`,
        monto:              montoCaja,
        saldo_anterior:     saldoAnt,
        saldo_resultante:   saldoRes,
        metodo_pago_id:     metodoPagoId,
        metodo_pago_nombre: metodoPagoNombre,
        banco_id:           bancoPagoId,
        referencia_tipo:    'venta',
        referencia_id:      ventaId,
        observaciones:      observaciones,
        fecha:              todayISO(),
      }, { etiqueta: 'La venta ' + numeroVenta });

      if (movNuevo?.id) {
        await sb.from('ventas').update({ referencia_caja: movNuevo.id }).eq('id', ventaId);
      }
    } catch(eCaja) {
      console.warn('No se pudo registrar en caja:', eCaja);
    }

    /* ----------------------------------------------------------
       PASO E: IVA — aparte, a Impuestos, NO se suma a Caja
    ---------------------------------------------------------- */
    if (montoIva > 0) {
      await registrarMovimientoImpuesto(S.userId, montoIva, ventaId, numeroVenta);
    }

    /* ----------------------------------------------------------
       PASO F: Actualizar cliente — saldo, fechas y contador
    ---------------------------------------------------------- */
    const updateCliente = {
      fecha_ultimo_pago: todayISO(),
      total_compras:     Number(c.total_compras || 0) + totalACobrar,
      num_compras:       Number(c.num_compras   || 0) + (esCompleto ? 1 : 0),
    };

    if (esCompleto) {
      // Se cerró el periodo: el saldo vuelve a 0 y la próxima fecha
      // avanza SIEMPRE desde la fecha ancla (nunca desde hoy), para
      // que el día de pago (ej. el 20) nunca se mueva.
      updateCliente.saldo_pendiente = 0;
      updateCliente.fecha_proxima_pago = calcularSiguienteFecha(
        c.fecha_proxima_pago || todayISO(), c.frecuencia_pago, c.dia_pago,
        { unidad: c.frecuencia_personalizada_unidad, intervalo: c.frecuencia_personalizada_intervalo }
      );
    } else {
      // Pago parcial: la fecha de pago NO se mueve, solo baja el saldo.
      updateCliente.saldo_pendiente = restante;
    }

    await sb.from('clientes').update(updateCliente).eq('id', c.id).eq('auth_user_id', S.userId);

    /* ----------------------------------------------------------
       PASO G: Historial de auditoría del pago
    ---------------------------------------------------------- */
    await sb.from('pagos_clientes_recurrentes').insert({
      auth_user_id:       S.userId,
      cliente_id:         c.id,
      venta_id:           ventaId,
      periodo_fecha:       c.fecha_proxima_pago || todayISO(),
      monto_periodo:       montoDebido,
      monto_pagado:        montoBase,
      saldo_restante:      restante,
      tipo_pago:           esCompleto ? 'completo' : 'parcial',
      iva_activo:          ivaActivo,
      iva_porcentaje:      ivaActivo ? ivaPct : 0,
      iva_monto:           montoIva,
      metodo_pago_nombre:  metodoPagoNombre,
      fecha_pago:          todayISO(),
    });

    /* ----------------------------------------------------------
       ÉXITO
    ---------------------------------------------------------- */
    cerrarModalPagoRecurrente();
    showToast(`✅ Pago registrado — ${fmt(totalACobrar)}`, 'success');

    await Promise.allSettled([
      loadClientesRecurrentes(),
      loadVentas(),
      loadKPIs(),
    ]);

    try {
      localStorage.setItem('n360_caja_updated', new Date().toISOString());
    } catch(_) {}

  } catch(e) {
    console.error('confirmarPagoRecurrente:', e);
    showToast('Error al registrar el pago: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = btnHtmlOriginal; }
  }
}

/* ============================================================
   WIZARD — ABRIR / CERRAR
   ============================================================ */
async function abrirNuevaVenta() {
  // Si venia de "Corregir venta", ese modo se apaga al abrir una venta normal
  S.correccion = null;
  try { window.N360Correccion?.limpiarBanner(); } catch (_) {}
  // Reset wizard
  S.paso          = 1;
  S.clienteOpcion = 'final';
  S._cqCrearIgual = null; // "crear otro con el mismo nombre" confirmado (ver cliente-repetido.js)
  S.clienteId     = null;
  S.clienteNombre = 'Consumidor Final';
  S.clienteObjeto = null;
  S.carrito       = [];
  S.canje         = null;
  S._totalRevisado = null;
  S.descGeneral   = null;        // descuento general de la factura { modo:'porcentaje'|'monto', valor, motivo }
  S._vetConsultaId = null;
  S._txOrdenId = null;
  S._vetEstanciaId = null;
  S._agendaCitaId = null;
  S._clinicaCobro = null;
  S._restCobro = null;
  S._aguaCobro = null;
  S.certificado = null;          // certificado de regalo aplicado a esta venta (certificados-venta.js)
  S._certEmisionId = null;       // esta venta COBRA un certificado (modo "venta")
  S._recompensas  = undefined;
  S._saldoPuntos  = undefined;
  S.metodoPagoId  = null;
  S.metodoPagoNombre = 'Efectivo';
  cargarPreferenciaCostoVenta();
  S.bancoElegidoId = null; S.bancoElegidoNombre = null;
  const bew = document.getElementById('banco-elegir-wrap'); if (bew) bew.style.display = 'none';
  const bdw = document.getElementById('banco-elegido-wrap'); if (bdw) bdw.style.display = 'none';
  const mg = document.getElementById('metodos-grid'); if (mg) mg.style.display = '';
  S.observaciones = '';
  S.numeroVenta   = '';
  S.claveGuardado = null;
  if (window.N360Vuelto) N360Vuelto.reset('nv');
  S.ivaActivo     = false;
  S.ivaModo       = 'unica';
  S.otrosImpuestos = [];
  S.retIr = { activo: false, porcentaje: S.retIr?.porcentaje || 2 };
  S.retIr.activo = false;
  S.ivaPorcentaje = S.empresaConfig?.iva_porcentaje_default ? Number(S.empresaConfig.iva_porcentaje_default) : 15;
  const fechaInput = document.getElementById('nv-fecha-venta'); if (fechaInput) fechaInput.value = todayISO();

  // Limpiar campos
  const qi = document.getElementById('cliente-search-input');  if(qi) qi.value='';
  const ci = document.getElementById('cq-nombre');             if(ci) ci.value='';
  const ca = document.getElementById('cq-apellidos');          if(ca) ca.value='';
  const cr = document.getElementById('cq-ruc');                if(cr) cr.value='';
  const ct = document.getElementById('cq-telefono');           if(ct) ct.value='';
  const cc = document.getElementById('cq-correo');             if(cc) cc.value='';
  const ob = document.getElementById('venta-observaciones');   if(ob) ob.value='';
  const ps = document.getElementById('prod-search-input');     if(ps) ps.value='';
  const ss = document.getElementById('serv-search-input');     if(ss) ss.value='';

  // Limpiar resultados de búsqueda abiertos de la venta anterior
  const prodResults = document.getElementById('prod-results');
  if (prodResults) { prodResults.innerHTML=''; prodResults.classList.remove('open'); }
  const servResults = document.getElementById('serv-results');
  if (servResults) { servResults.innerHTML=''; servResults.classList.remove('open'); }
  const clientesResults = document.getElementById('clientes-results');
  if (clientesResults) { clientesResults.innerHTML=''; clientesResults.classList.remove('open'); }
  const clienteInfo = document.getElementById('cliente-seleccionado-info');
  if (clienteInfo) { clienteInfo.style.display='none'; clienteInfo.innerHTML=''; }

  // IMPORTANTE: refrescar el carrito visual (tablas de productos/servicios)
  // para que no se siga mostrando el contenido de la venta anterior. Sin
  // esto, S.carrito quedaba vacío pero el HTML aún mostraba las filas
  // viejas, y al validar el paso 3 aparecía "Agrega al menos un producto"
  // aunque en pantalla pareciera que sí había uno.
  renderCarritoAmbos();

  // Reset UI de IVA
  const ivaSwitch = document.getElementById('iva-switch');
  const ivaInput  = document.getElementById('iva-porcentaje');
  if (ivaSwitch) ivaSwitch.classList.remove('on');
  if (ivaInput)  { ivaInput.value = S.ivaPorcentaje; ivaInput.disabled = true; }

  // Selección inicial cliente
  selectClienteOpcion('final');

  // Número provisional
  document.getElementById('mv-num').textContent = 'Generando número…';

  openModal('modal-venta');
  goToPaso(1);

  // Generar número en paralelo
  generarNumeroVenta();
}

function cerrarModalVenta() {
  // En modo "Corregir venta" pide confirmacion si la original ya fue anulada
  if (window.N360Correccion && !window.N360Correccion.permitirCierre()) return;
  liberarNumeroVentaNormal();
  closeModal('modal-venta');
}

/* El número de venta se reserva al abrir la pantalla. Si se cierra sin guardar, se
   devuelve para que la próxima venta lo use (así no quedan huecos en la numeración).
   El servidor nunca libera un número que ya tiene una venta, aunque se llame de más. */
async function _liberarNumeroVenta(num) {
  if (!num || !/^V-\d{1,9}$/.test(num)) return;
  try { await sb.rpc('liberar_numero_venta', { p_user_id: S.userId, p_numero: num }); } catch (_) {}
}
function liberarNumeroVentaNormal() {
  try {
    if (S._guardandoVenta) return;                                   // se está guardando: no tocar
    if (!document.getElementById('modal-venta')?.classList.contains('modal-open')) return;
    const num = S.numeroVenta;
    if (!num || S._numeroLiberado === num) return;
    S._numeroLiberado = num;
    _liberarNumeroVenta(num);
  } catch (_) {}
}

// Numeración en orden (10-dic-2026): el número de factura YA NO se aparta al abrir la venta.
// Se pide al servidor en el momento de guardar (confirmarVenta → "PASO B"), así las facturas
// quedan consecutivas y en el mismo orden en que se hicieron (antes, una venta abierta y no
// terminada apartaba un número que luego salía en otra venta, desordenando el historial).
// Numeración SIN SALTOS (20-dic-2026): el número de factura lo pone la BASE en el momento de guardar,
// dentro de la misma operación (si guardar falla, no se gasta ningún número). La página manda un marcador
// "V-PEND-<clave>" y una clave del intento: si se corta el internet y se reintenta, la base reconoce la
// misma venta y no la duplica. Al terminar, la página usa el número real que devuelve la base.
function nuevaClaveGuardado() {
  try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (_) {}
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); });
}
const esNumeroPendiente = n => !n || /^V-(TMP|PEND-)/.test(String(n));

async function generarNumeroVenta() {
  S.numeroVenta = '';
  S.claveGuardado = null;
  S._numeroLiberado = '';
  const el = document.getElementById('mv-num');
  if (el) el.textContent = 'N.º de factura: se asigna al guardar';
}

/* ============================================================
   WIZARD — NAVEGACIÓN ENTRE PASOS
   ============================================================ */
function goToPaso(n) {
  // Ocultar todos los paneles
  for (let i=1; i<=S.totalPasos; i++) {
    const el = document.getElementById(`step-${i}`);
    if (el) el.style.display = 'none';
  }
  // Mostrar el paso activo
  const active = document.getElementById(`step-${n}`);
  if (active) active.style.display = '';

  S.paso = n;
  actualizarStepsNav();
  actualizarBotones();

  // Acciones específicas por paso
  if (n===4) { calcularResumen(); cargarRecetasPendientesParaVincular(); }
  if (n===5) renderMetodosPagoModal();
  if (n===6) renderResumenFinal();
}

function actualizarStepsNav() {
  document.querySelectorAll('.step-btn').forEach(btn => {
    const s = parseInt(btn.dataset.step);
    btn.classList.remove('active','done');
    if (s === S.paso)      btn.classList.add('active');
    else if (s < S.paso)   btn.classList.add('done');
  });
}

function actualizarBotones() {
  const btnAnt    = document.getElementById('btn-anterior');
  const btnSig    = document.getElementById('btn-siguiente');
  const btnCon    = document.getElementById('btn-confirmar-venta');
  const btnConImp = document.getElementById('btn-confirmar-venta-imprimir');

  if (btnAnt)    btnAnt.style.display    = S.paso > 1 ? '' : 'none';
  if (btnSig)    btnSig.style.display    = S.paso < S.totalPasos ? '' : 'none';
  if (btnCon)    btnCon.style.display    = S.paso === S.totalPasos ? '' : 'none';
  if (btnConImp) btnConImp.style.display = S.paso === S.totalPasos ? '' : 'none';
}

function pasoSiguiente() {
  if (!validarPasoActual()) return;
  if (S.paso < S.totalPasos) goToPaso(S.paso+1);
}

function pasoAnterior() {
  if (S.paso > 1) goToPaso(S.paso-1);
}

// Cliente rápido: "Nombres" y "Apellidos" van en celdas separadas, pero se
// guardan juntos en clientes.nombre ("María José López Pérez"), igual que
// siempre: así Clientes, Créditos, Reportes, recibos, etc. siguen mostrando
// el nombre completo sin cambiar nada.
function nombreClienteRapido() {
  const n = document.getElementById('cq-nombre')?.value || '';
  const a = document.getElementById('cq-apellidos')?.value || '';
  return (n + ' ' + a).replace(/\s+/g, ' ').trim();
}

function validarPasoActual() {
  if (S.paso===1) {
    if (S.clienteOpcion==='existente' && !S.clienteId) {
      showToast('Selecciona un cliente de la lista', 'error'); return false;
    }
    if (S.clienteOpcion==='nuevo') {
      if (!document.getElementById('cq-nombre')?.value.trim()) { showToast('El nombre del cliente es requerido', 'error'); return false; }
      const nombre = nombreClienteRapido();
      // Si ya existe un cliente con ese mismo nombre, se pregunta antes de crear otro.
      const CR = window.N360ClienteRepetido;
      if (CR && S._cqCrearIgual !== CR.norm(nombre)) {
        const ex = CR.buscar(S.clientesCache, nombre).exactos;
        if (ex.length) {
          if (CR.preguntar(ex[0]) === 'usar') { usarClienteExistenteDesdeRapido(ex[0]); return true; }
          S._cqCrearIgual = CR.norm(nombre);
        }
      }
    }
    // Guardar datos del cliente rápido
    if (S.clienteOpcion==='nuevo') {
      S.clienteNombre = nombreClienteRapido();
    }
  }
  if (S.paso===2) {
    // Productos son opcionales si hay servicios
  }
  if (S.paso===3) {
    // Validar que haya al menos un ítem
    if (S.carrito.length===0) {
      showToast('Agrega al menos un producto o servicio', 'error'); return false;
    }
  }
  if (S.paso===5) {
    if (!S.metodoPagoId && S.metodosPago.length>0) {
      showToast('Selecciona un método de pago', 'error');
      const err = document.getElementById('metodo-error');
      if (err) err.style.display = '';
      return false;
    }
    if (!validarPagoSeparado()) return false;
    if (window.N360Vendedor && !N360Vendedor.validar('normal')) return false;
    if (S.metodoPagoId === 'fiado' && S.clienteOpcion === 'final') {
      showToast('Para fiar necesitas un cliente: vuelve al primer paso y elige o crea uno', 'error');
      return false;
    }
  }
  return true;
}

/* ============================================================
   PASO 1 — CLIENTE
   ============================================================ */
function selectClienteOpcion(opcion) {
  S.clienteOpcion = opcion;

  ['existente','final','nuevo'].forEach(o => {
    document.getElementById(`co-${o}`)?.classList.remove('selected');
  });
  document.getElementById(`co-${opcion}`)?.classList.add('selected');

  const bBuscar = document.getElementById('bloque-buscar-cliente');
  const bRapido = document.getElementById('bloque-cliente-rapido');

  if (bBuscar) bBuscar.style.display = opcion==='existente' ? '' : 'none';
  if (bRapido) bRapido.style.display = opcion==='nuevo'     ? '' : 'none';
  // Cliente rápido: mientras se escribe, se muestran los clientes que ya existen con ese nombre.
  if (opcion==='nuevo' && window.N360ClienteRepetido) {
    const inp = document.getElementById('cq-nombre');
    if (!S._crHint) S._crHint = window.N360ClienteRepetido.conectar(inp, { lista: () => S.clientesCache || [], alUsar: usarClienteExistenteDesdeRapido,
      valor: nombreClienteRapido, escuchar: [document.getElementById('cq-apellidos')] });
    if (S._crHint) S._crHint.refrescar();
  }

  if (opcion==='final') {
    S.clienteId     = null;
    S.clienteNombre = 'Consumidor Final';
    S.clienteObjeto = null;
  }
}

function buscarClientes(q) {
  const results = document.getElementById('clientes-results');
  if (!results) return;
  if (!q.trim()) { results.classList.remove('open'); return; }

  const lista = S.clientesCache.filter(c =>
    c.nombre.toLowerCase().includes(q.toLowerCase()) ||
    (c.telefono||'').includes(q) ||
    (c.correo||'').toLowerCase().includes(q.toLowerCase())
  ).slice(0, 8);

  if (!lista.length) {
    results.innerHTML = `<div class="prod-result-item" style="cursor:default;color:var(--text-muted)">Sin resultados</div>`;
    results.classList.add('open');
    return;
  }

  results.innerHTML = lista.map(c => `
    <div class="prod-result-item" onclick="seleccionarCliente('${c.id}')">
      <div style="flex:1">
        <div class="pri-name">${esc(c.nombre)}</div>
        <div class="pri-sku">${esc(c.telefono||'')} ${esc(c.correo||'')}</div>
      </div>
    </div>`).join('');
  results.classList.add('open');
}

// "Usar este" (o Aceptar en la pregunta): en vez de crear una ficha nueva, se elige el cliente que ya existe.
function usarClienteExistenteDesdeRapido(c) {
  if (!c) return;
  if (!S.clientesCache.find(x => x.id === c.id)) S.clientesCache.push(c);
  selectClienteOpcion('existente');
  seleccionarCliente(c.id);
  showToast(`Se usará el cliente existente "${c.nombre}"`, 'success');
}

function seleccionarCliente(id) {
  const c = S.clientesCache.find(x => x.id===id);
  if (!c) return;
  S.clienteId     = c.id;
  S.clienteNombre = c.nombre;
  S.clienteObjeto = c;

  const input = document.getElementById('cliente-search-input');
  if (input) input.value = c.nombre;

  const results = document.getElementById('clientes-results');
  if (results) results.classList.remove('open');

  const info = document.getElementById('cliente-seleccionado-info');
  if (info) {
    info.style.display = '';
    info.innerHTML = `
      <strong>${esc(c.nombre)}</strong><br>
      <span style="color:var(--text-secondary);font-size:12px">
        ${c.telefono ? `📞 ${esc(c.telefono)}` : ''}
        ${c.correo   ? ` ✉️ ${esc(c.correo)}`  : ''}
      </span>`;
  }
}

/* ============================================================
   PASO 2 / 3 — BÚSQUEDA DE PRODUCTOS / SERVICIOS
   ============================================================ */
function buscarProductosParaVenta(q, tipo) {
  const resultsId = tipo==='producto' ? 'prod-results' : 'serv-results';
  const results   = document.getElementById(resultsId);
  if (!results) return;

  if (!q.trim()) { results.classList.remove('open'); return; }
  const qLower = q.toLowerCase();

  // Con un alcance restringido (bodegas/sucursales/especifica), NO se
  // muestra automaticamente el inventario LOCAL de la cuenta donde se
  // esta vendiendo -- ese inventario ya viene incluido en
  // productosCacheGrupo cuando corresponde (si esta cuenta SI cae
  // dentro del alcance elegido). Con alcance "todas" (o Stock
  // Compartido apagado), el comportamiento sigue igual que siempre.
  const alcanceRestringido = S.stockCompartidoActivo && S.stockCompartidoAlcance && S.stockCompartidoAlcance !== 'todas';
  // Buscar tambien por principio activo (ej. "paracetamol" encuentra
  // la marca que sea) -- solo Farmacia fase 2, sin afectar a nadie mas.
  const buscaPorGenerico = S.empresaConfig?.usa_farmacia_fase2 === true;
  // Marca / proveedor: se puede escribir el nombre y la marca juntos, en
  // cualquier orden (ej. "loratadina bengeochea") y solo quedan los que
  // cumplen TODAS las palabras. Lo que antes aparecía sigue apareciendo.
  const palabrasQ = qLower.split(/\s+/).filter(Boolean);
  const coincideTexto = (p) => {
    const texto = [p.nombre, p.sku, p.codigo_barras, p.descripcion, p.proveedor_nombre,
      buscaPorGenerico ? p.principio_activo : ''].map(x => String(x || '').toLowerCase()).join(' \u0001 ');
    return palabrasQ.every(w => texto.includes(w));
  };
  const lista = alcanceRestringido ? [] : S.productosCache.filter(p =>
    p.tipo === tipo && !p.es_materia_prima &&
    (p.nombre.toLowerCase().includes(qLower) || (p.sku||'').toLowerCase().includes(qLower) || (p.descripcion||'').toLowerCase().includes(qLower)
      || (buscaPorGenerico && (p.principio_activo||'').toLowerCase().includes(qLower))
      || coincideTexto(p))
  ).slice(0, 10);

  // Con Stock Compartido activo, también se muestran productos que
  // solo existen físicamente en OTRA cuenta del grupo (Central,
  // sucursal o bodega) — sin esto, nunca aparecerían aquí aunque el
  // selector de "de dónde sacar stock" sí sepa encontrarlos.
  let listaGrupo = [];
  if (S.stockCompartidoActivo && tipo === 'producto') {
    const nombresLocales = alcanceRestringido ? new Set() : new Set(S.productosCache.map(p => p.nombre.trim().toLowerCase()));
    if (alcanceRestringido) {
      // Alcance restringido (una o varias especificas, solo bodegas o
      // solo sucursales): se muestran UNICAMENTE los productos que tienen
      // existencias en las cuentas permitidas, sumando lo de cada una y
      // diciendo de donde sale -- asi se ven como disponibles, no como
      // "en otra cuenta".
      const porNombre = new Map();
      S.productosCacheGrupo.forEach(p => {
        const clave = (p.nombre||'').trim().toLowerCase();
        if (p.tipo !== 'producto' || !clave || p.es_materia_prima || p.activo === false) return;
        const stock = Number(p.stock_actual || 0);
        if (!(stock > 0)) return;
        if (!(clave.includes(qLower) || (p.sku||'').toLowerCase().includes(qLower) || (p.codigo_barras||'').toLowerCase().includes(qLower) || (p.descripcion||'').toLowerCase().includes(qLower) || coincideTexto(p))) return;
        const cuenta = S.cuentasGrupo[p.auth_user_id]?.nombre || '';
        const g = porNombre.get(clave);
        if (g) { g.stockTotal += stock; if (cuenta && !g.cuentas.includes(cuenta)) g.cuentas.push(cuenta); }
        else porNombre.set(clave, { ...p, stockTotal: stock, cuentas: cuenta ? [cuenta] : [] });
      });
      listaGrupo = [...porNombre.values()].slice(0, 10);
    } else {
      const vistos = new Set();
      listaGrupo = S.productosCacheGrupo.filter(p => {
        const clave = (p.nombre||'').trim().toLowerCase();
        if (p.tipo !== 'producto' || !clave || p.es_materia_prima) return false;
        if (nombresLocales.has(clave)) return false; // ya está en la lista local, no se duplica
        if (vistos.has(clave)) return false;
        const coincide = clave.includes(qLower) || (p.sku||'').toLowerCase().includes(qLower) || coincideTexto(p);
        if (coincide) vistos.add(clave);
        return coincide;
      }).slice(0, 10 - lista.length);
    }
  }

  if (!lista.length && !listaGrupo.length) {
    results.innerHTML = `<div class="prod-result-item" style="cursor:default;color:var(--text-muted)">Sin resultados</div>`;
    results.classList.add('open');
    return;
  }

  const htmlLocal = lista.map(p => {
    const stockNum  = parseFloat(p.stock_actual||0);
    let stockLabel, stockCls;
    if (tipo==='servicio') {
      stockLabel = 'Sin límite'; stockCls = 'stock-ok';
    } else if (p.preparadoAlVender) {
      stockLabel = '🍳 Se prepara al vender'; stockCls = 'stock-ok';
    } else if (stockNum <= 0) {
      // Con "Vender sin stock" activo, se avisa igual pero se aclara
      // que sí se puede continuar — nunca se oculta el estado real.
      stockLabel = S.venderSinStockActivo ? 'Sin stock (se puede vender)' : 'Sin stock'; stockCls = 'stock-out';
    } else if (stockNum <= 5) {
      stockLabel = `Stock: ${fmtCant(stockNum)}${abrevUnidad(p.unidad_codigo) ? ' ' + abrevUnidad(p.unidad_codigo) : ''}`; stockCls = 'stock-low';
    } else {
      stockLabel = `Stock: ${fmtCant(stockNum)}${abrevUnidad(p.unidad_codigo) ? ' ' + abrevUnidad(p.unidad_codigo) : ''}`; stockCls = 'stock-ok';
    }
    // Con Stock Compartido O Vender-sin-stock activos, nunca se
    // deshabilita por falta de stock local.
    const disabled = tipo==='producto' && stockNum<=0 && !p.preparadoAlVender && !S.stockCompartidoActivo && !S.venderSinStockActivo;
    const esEscala = p.tipo_precio === 'escala';
    const precioLabel = esEscala
      ? (() => {
          const escalas = S.escalasPorProducto[p.id] || [];
          if (!escalas.length) return 'Sin precios';
          // Precio base primero (como lo configuró el negocio); luego el otro extremo.
          const base = Number(escalas[0].precio)||0;
          const otros = escalas.slice(1).map(e => Number(e.precio)||0);
          const otro = otros.length ? (Math.min(...otros) < base ? Math.min(...otros) : Math.max(...otros)) : base;
          return otro === base ? fmt(base) : `${fmt(base)} – ${fmt(otro)}`;
        })()
      : fmt(p.precio) + (abrevUnidad(p.unidad_codigo) ? ` / ${abrevUnidad(p.unidad_codigo)}` : '');
    return `
    <div class="prod-result-item" onclick="${disabled ? '' : `agregarAlCarrito('${p.id}','${tipo}')`}"
      style="${disabled ? 'opacity:.45;cursor:not-allowed;' : ''}">
      <div style="flex:1">
        <div class="pri-name">${esc(p.nombre)} ${p.esCombo ? '<span style="font-size:10px;color:var(--accent-4,var(--accent));font-weight:700">📦 COMBO</span>' : ''}${esEscala ? '<span style="font-size:10px;color:var(--accent);font-weight:700">📊 ESCALA</span>' : ''}</div>
        <div class="pri-sku">${p.sku ? esc(p.sku) : ''}</div>
        ${p.proveedor_nombre ? `<div style="font-size:11.5px;color:var(--text-secondary,var(--text-muted));font-weight:600">🏷️ ${esc(p.proveedor_nombre)}</div>` : ''}
        ${p.ubicacion_fisica ? `<div style="font-size:11.5px;color:var(--accent);font-weight:600">📍 ${esc(p.ubicacion_fisica)}</div>` : ''}
        ${p.descripcion ? `<div style="font-family:inherit;font-size:11px;color:var(--text-muted);font-style:italic;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:280px">${esc(p.descripcion)}</div>` : ''}
        ${(() => {
          // Equivalente/sustituto -- solo cuando el producto buscado
          // no tiene stock, y solo Farmacia fase 2. Mismo principio
          // activo, otra marca, que SI tenga stock disponible.
          if (stockNum > 0 || tipo !== 'producto' || S.empresaConfig?.usa_farmacia_fase2 !== true || !p.principio_activo) return '';
          const equivalente = S.productosCache.find(o => o.id !== p.id && o.activo !== false
            && (o.principio_activo||'').trim().toLowerCase() === p.principio_activo.trim().toLowerCase()
            && Number(o.stock_actual||0) > 0);
          return equivalente ? `<div style="font-size:11px;color:var(--success,#16a34a);margin-top:2px">💊 Equivalente disponible: ${esc(equivalente.nombre)}</div>` : '';
        })()}
      </div>
      <span class="pri-stock ${stockCls}">${stockLabel}</span>
      <span class="pri-precio">${precioLabel}</span>
    </div>`;
  }).join('');

  const htmlGrupo = listaGrupo.map(p => {
    const onclick = `agregarProductoSoloEnGrupo('${esc(p.nombre).replace(/'/g,"\\'")}','${tipo}')`;
    if (alcanceRestringido) {
      const stockNum = p.stockTotal;
      const donde = p.cuentas.length ? p.cuentas.map(esc).join(' · ') : '';
      return `
    <div class="prod-result-item" onclick="${onclick}">
      <div style="flex:1;min-width:0">
        <div class="pri-name">${esc(p.nombre)}${p.tipo_precio === 'escala' ? ' <span style="font-size:10px;color:var(--accent);font-weight:700">📊 ESCALA</span>' : ''}</div>
        <div class="pri-sku">${p.sku ? esc(p.sku) : ''}</div>
        ${donde ? `<div style="font-family:inherit;font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:280px">📦 ${donde}</div>` : ''}
      </div>
      <span class="pri-stock ${stockNum <= 5 ? 'stock-low' : 'stock-ok'}">Disponible: ${fmt2(stockNum)}</span>
      <span class="pri-precio">${p.tipo_precio === 'escala' ? 'Escala' : fmt(p.precio)}</span>
    </div>`;
    }
    return `
    <div class="prod-result-item" onclick="${onclick}">
      <div style="flex:1">
        <div class="pri-name">${esc(p.nombre)} <span style="font-size:10px;color:var(--accent-3,#e08e0b);font-weight:700">📦 EN OTRA CUENTA</span></div>
        <div class="pri-sku">${p.sku ? esc(p.sku) : ''}</div>
        ${p.proveedor_nombre ? `<div style="font-size:11.5px;color:var(--text-muted);font-weight:600">🏷️ ${esc(p.proveedor_nombre)}</div>` : ''}
      </div>
      <span class="pri-stock stock-low">Solo en otra sucursal/bodega</span>
      <span class="pri-precio">${fmt(p.precio)}</span>
    </div>`;
  }).join('');

  results.innerHTML = htmlLocal + htmlGrupo;
  results.classList.add('open');
}

// Cuando un resultado de búsqueda (o un código escaneado) solo existe
// en OTRA cuenta del grupo (nunca en la mía), se salta directo al
// selector de origen — no hay ninguna fila local que buscar primero.
async function agregarProductoSoloEnGrupo(nombreProducto, tipo, modo = 'normal') {
  abrirSelectorStockOrigen(nombreProducto, modo, async (origen) => {
    if (!origen) {
      if (modo === 'vr') enfocarScannerVR();
      return;
    }
    const claveNombre = nombreProducto.trim().toLowerCase();
    if (origen.esLocal) {
      // El stock sale de ESTA misma cuenta (puede pasar cuando la cuenta
      // donde se vende es una de las elegidas en Stock Compartido): se
      // usa el producto local, con su stock y precio de siempre.
      const local = S.productosCache.find(p => !p.esCombo && p.tipo === 'producto' && (p.nombre||'').trim().toLowerCase() === claveNombre);
      if (!local) {
        showToast('No se pudo encontrar ese producto', 'error');
        if (modo === 'vr') enfocarScannerVR();
        return;
      }
      S.origenStockElegido = origen;
      if (local.tipo_precio === 'escala') { abrirSelectorEscala(local.id, 'producto', modo); return; }
      if (modo === 'vr') {
        agregarAlCarritoVR(local);
        const status = document.getElementById('vr-scan-status');
        if (status) status.textContent = `✅ ${local.nombre} agregado`;
        enfocarScannerVR();
      } else {
        agregarAlCarritoConPrecio(local.id, 'producto', null);
        document.getElementById('prod-results')?.classList.remove('open');
      }
      return;
    }
    // Se prefiere la ficha del producto en la cuenta de donde sale el
    // stock (su precio/costo); si no se encuentra, cualquiera del grupo.
    const uidOrigen = Object.keys(S.cuentasGrupo).find(uid => S.cuentasGrupo[uid].sucursalId === origen.sucursalId);
    const mismoNombre = p => (p.nombre||'').trim().toLowerCase() === claveNombre && p.tipo === 'producto';
    const refGrupo = S.productosCacheGrupo.find(p => mismoNombre(p) && uidOrigen && p.auth_user_id === uidOrigen)
      || S.productosCacheGrupo.find(mismoNombre)
      || S.productosCacheGrupo.find(p => (p.nombre||'').trim().toLowerCase() === claveNombre);
    if (!refGrupo) { showToast('No se pudo encontrar ese producto', 'error'); return; }

    S.origenStockElegido = origen;
    const prodTemporal = {
      id: refGrupo.id, nombre: refGrupo.nombre, sku: refGrupo.sku,
      codigo_barras: refGrupo.codigo_barras, tipo: 'producto',
      tipo_precio: refGrupo.tipo_precio || 'fijo',
      precio: refGrupo.precio, costo: refGrupo.costo, stock_actual: origen.stockDisponible,
    };
    const yaEstaEnCache = S.productosCache.some(p => p.id === prodTemporal.id);
    if (!yaEstaEnCache) S.productosCache.push(prodTemporal);

    if (prodTemporal.tipo_precio === 'escala') {
      // Traer las escalas del producto remoto — antes se quedaban
      // vacías porque solo se cacheaban las escalas de productos de
      // esta misma cuenta, nunca las de otra sucursal/bodega. Por eso
      // decía "no tiene precios de escala configurados" aunque sí los
      // tuviera del otro lado.
      if (!S.escalasPorProducto[refGrupo.id]) {
        try {
          const sbGrupo = crearClienteGrupo(sb);
          const { data } = await sbGrupo.from('precios_escala').select('*');
          S.escalasPorProducto[refGrupo.id] = (data || []).filter(e => e.producto_id === refGrupo.id);
        } catch (e) {
          console.warn('No se pudieron cargar las escalas remotas:', e);
          S.escalasPorProducto[refGrupo.id] = [];
        }
      }
      abrirSelectorEscala(prodTemporal.id, 'producto', modo);
      return;
    }

    if (modo === 'vr') {
      agregarAlCarritoVR(prodTemporal);
      const status = document.getElementById('vr-scan-status');
      if (status) status.textContent = `✅ ${refGrupo.nombre} agregado (desde ${origen.nombreCuenta})`;
      enfocarScannerVR();
    } else {
      agregarAlCarritoConPrecio(prodTemporal.id, 'producto', null);
      document.getElementById('prod-results')?.classList.remove('open');
    }
  });
}

/* ============================================================
   STOCK COMPARTIDO
   Se guarda a nivel de GRUPO (siempre en la fila de la Central) — si
   se activa desde cualquier sucursal o bodega, queda activo para
   todas. Si está desactivado, el sistema funciona exactamente como
   antes (esta función y sus modales nunca se disparan).
   ============================================================ */
async function cargarEstadoStockCompartido() {
  try {
    // Se usa el RPC nuevo (trae activo + alcance + sucursal especifica
    // en una sola llamada) -- si por algun motivo no responde bien,
    // se cae al RPC viejo (solo el booleano), para no dejar el
    // interruptor sin saber su estado real.
    let activo = false;
    try {
      const { data: cfg, error: errCfg } = await sb.rpc('obtener_stock_compartido_config');
      if (errCfg) throw errCfg;
      const fila = Array.isArray(cfg) ? cfg[0] : cfg;
      activo = !!fila?.activo;
      S.stockCompartidoAlcance = fila?.alcance || 'todas';
      S.stockCompartidoSucursalId = fila?.sucursal_id || null;
      S.stockCompartidoSucursalIds = Array.isArray(fila?.sucursal_ids) && fila.sucursal_ids.length
        ? fila.sucursal_ids.filter(Boolean)
        : (S.stockCompartidoSucursalId ? [S.stockCompartidoSucursalId] : []);
    } catch (eCfg) {
      console.warn('cargarEstadoStockCompartido, RPC nuevo falló, usando el viejo:', eCfg);
      const { data: activoViejo } = await sb.rpc('obtener_stock_compartido');
      activo = !!activoViejo;
      S.stockCompartidoAlcance = 'todas';
      S.stockCompartidoSucursalId = null;
      S.stockCompartidoSucursalIds = [];
    }

    // Configuración PROPIA de este usuario (cuenta + perfil): si ya
    // configuró la suya, manda sobre la de grupo. Si nunca configuró
    // nada, se queda con la de grupo, exactamente como antes.
    try {
      const yo = perfilStockCompartido();
      const { data: propia, error: errPropia } = await sb.from('stock_compartido_usuario')
        .select('activo, alcance, sucursal_ids')
        .eq('auth_user_id', S.userId).eq('perfil_key', yo.key).maybeSingle();
      if (errPropia) throw errPropia;
      if (propia) {
        activo = !!propia.activo;
        S.stockCompartidoAlcance = propia.alcance || 'todas';
        S.stockCompartidoSucursalIds = (propia.sucursal_ids || []).filter(Boolean);
        S.stockCompartidoSucursalId = S.stockCompartidoSucursalIds[0] || null;
      }
    } catch (ePropia) {
      console.warn('cargarEstadoStockCompartido, configuración propia:', ePropia);
    }
    S.stockCompartidoActivo = activo;

    // ¿Cuál fila de "sucursales" soy yo? — para saber cuándo la opción
    // elegida en el selector es "aquí mismo" (no hace falta descuento remoto).
    const { data: miFila } = await sb.from('sucursales')
      .select('id').eq('auth_user_id_sucursal', S.userId).maybeSingle();
    S.miSucursalId = miFila?.id || null;

    // ¿Puede este usuario tocar el interruptor? Solo si es el admin
    // (dueño de la cuenta, o un perfil marcado 'admin'), o si el
    // dueño dejo el permiso abierto para todos (por defecto, si).
    let puedeConfigurar = true;
    try {
      const { data: cfgAdmin } = await sb.from('configuracion_empresa')
        .select('permitir_usuarios_config_stock_compartido').eq('auth_user_id', S.userId).maybeSingle();
      const esAdmin = perfilStockCompartido().key === 'admin';
      puedeConfigurar = esAdmin || cfgAdmin?.permitir_usuarios_config_stock_compartido !== false;
    } catch (ePerm) {
      console.warn('cargarEstadoStockCompartido, permiso de configuración:', ePerm);
    }
    S.puedeConfigurarStockCompartido = puedeConfigurar;

    const wrap = document.getElementById('stock-compartido-wrap');
    const chk  = document.getElementById('chk-stock-compartido');
    // El interruptor solo se muestra si esta cuenta pertenece a un
    // grupo real (tiene al menos una sucursal/bodega) — si no, no
    // aplica y no se le muestra nada nuevo al usuario.
    if (wrap && S.miSucursalId) { wrap.style.display = 'flex'; }
    if (chk) {
      chk.checked = S.stockCompartidoActivo;
      chk.disabled = !puedeConfigurar;
      if (wrap) wrap.title = puedeConfigurar
        ? 'Al vender, elige de cuál sucursal o bodega de tu grupo se descuenta el stock'
        : 'Solo el administrador puede configurar Stock Compartido';
      if (wrap) wrap.style.opacity = puedeConfigurar ? '1' : '.55';
    }
    actualizarBotonEditarStockCompartido();

    if (S.stockCompartidoActivo) await cargarProductosGrupo();
  } catch (e) {
    console.warn('cargarEstadoStockCompartido:', e);
    S.stockCompartidoActivo = false;
  }
}

// Trae TODOS los productos del grupo (Central + sucursales + bodegas)
// — es lo que permite que en Ventas aparezca un producto que solo
// existe físicamente en otra cuenta, cuando Stock Compartido está
// activo. Reutiliza el mismo adaptador ya probado en Reporte General.
async function cargarProductosGrupo() {
  try {
    const sbGrupo = crearClienteGrupo(sb);
    const { data, error } = await sbGrupo.from('productos').select('*');
    if (error) throw error;

    // El RPC de grupo (compartido con el Reporte General) siempre
    // trae TODO el grupo -- el alcance elegido para Stock Compartido
    // (todas/bodegas/sucursales/especifica) se aplica ACA, filtrando
    // el resultado, sin tocar ese RPC (Reportes SIEMPRE necesita el
    // grupo completo, es un concepto distinto).
    let productosFiltrados = data || [];
    const alcance = S.stockCompartidoAlcance || 'todas';
    let sucs = null;
    try {
      const r = await sb.from('sucursales').select('id, nombre, auth_user_id_sucursal, auth_user_id_central, tipo, es_central');
      sucs = r.data || [];
      // Nombre de cada cuenta del grupo, para mostrar en la busqueda
      // de cual sucursal/bodega viene el stock.
      S.cuentasGrupo = {};
      sucs.forEach(x => {
        const uid = x.auth_user_id_sucursal || x.auth_user_id_central;
        if (uid) S.cuentasGrupo[uid] = { sucursalId: x.id, nombre: x.nombre, tipo: x.tipo, esCentral: !!x.es_central };
      });
    } catch (eSucs) { console.warn('cargarProductosGrupo, sucursales:', eSucs); }

    if (alcance !== 'todas' && sucs) {
      try {
        const central = sucs[0]?.auth_user_id_central;
        let idsPermitidos;
        if (alcance === 'especifica') {
          // SOLO las cuentas elegidas (una o varias) -- ni la Central ni
          // ninguna otra se cuela si no fue elegida.
          const elegidas = new Set(S.stockCompartidoSucursalIds.length ? S.stockCompartidoSucursalIds : [S.stockCompartidoSucursalId].filter(Boolean));
          idsPermitidos = new Set(sucs.filter(x => elegidas.has(x.id)).map(x => x.auth_user_id_sucursal || x.auth_user_id_central).filter(Boolean));
        } else {
          idsPermitidos = new Set([central, ...sucs.filter(x => x.tipo === (alcance === 'bodegas' ? 'bodega' : 'sucursal')).map(x => x.auth_user_id_sucursal)].filter(Boolean));
        }
        productosFiltrados = productosFiltrados.filter(p => idsPermitidos.has(p.auth_user_id));
      } catch (eFiltro) {
        console.warn('cargarProductosGrupo, aplicar alcance:', eFiltro);
        // Si algo falla calculando el alcance, se prefiere mostrar TODO
        // el grupo (como siempre funcionaba) antes que dejar la venta
        // sin poder ver ningun producto por un error de filtrado.
      }
    }
    S.productosCacheGrupo = productosFiltrados;
  } catch (e) {
    console.warn('cargarProductosGrupo:', e);
    S.productosCacheGrupo = [];
  }
}

async function toggleStockCompartido(activo) {
  // Verificación explícita, por si el checkbox se manipula igual --
  // el bloqueo visual (disabled) ya deberia prevenir esto en la
  // practica, esto es solo una segunda capa.
  if (S.puedeConfigurarStockCompartido === false) {
    const chk = document.getElementById('chk-stock-compartido');
    if (chk) chk.checked = S.stockCompartidoActivo;
    showToast('Solo el administrador puede configurar Stock Compartido', 'error');
    return;
  }
  // Al DESACTIVAR, comportamiento identico al de siempre -- sin modal.
  if (!activo) {
    try {
      await guardarStockCompartidoUsuario(false, S.stockCompartidoAlcance || 'todas', S.stockCompartidoSucursalIds || []);
      S.stockCompartidoActivo = false;
      actualizarBotonEditarStockCompartido();
      showToast(`Stock Compartido desactivado para ${perfilStockCompartido().nombre}`, 'success');
    } catch (e) {
      console.error('toggleStockCompartido:', e);
      showToast('No se pudo cambiar Stock Compartido', 'error');
      const chk = document.getElementById('chk-stock-compartido');
      if (chk) chk.checked = true; // revertir el interruptor visualmente
    }
    return;
  }
  // Al ACTIVAR, se pregunta primero el alcance -- el checkbox se deja
  // marcado visualmente mientras se decide, y se revierte si cancela.
  await abrirModalStockCompartido();
}

async function abrirModalStockCompartido() {
  document.getElementById('sc-error').textContent = '';
  const paraQuien = document.getElementById('sc-para-quien');
  if (paraQuien) paraQuien.textContent = `Solo para ${perfilStockCompartido().nombre} — cada usuario configura la suya.`;

  // Sección solo-admin: quien puede tocar el interruptor global de
  // "permitir a los demas configurar esto" es unicamente el dueño de
  // la cuenta o un perfil marcado admin -- nunca un perfil restringido.
  const adminWrap = document.getElementById('sc-admin-wrap');
  const esAdmin = perfilStockCompartido().key === 'admin';
  if (adminWrap) {
    adminWrap.style.display = esAdmin ? '' : 'none';
    if (esAdmin) {
      try {
        const { data: cfgAdmin } = await sb.from('configuracion_empresa')
          .select('permitir_usuarios_config_stock_compartido').eq('auth_user_id', S.userId).maybeSingle();
        document.getElementById('sc-chk-permitir-usuarios').checked = cfgAdmin?.permitir_usuarios_config_stock_compartido !== false;
      } catch (eAdmin) { console.warn('abrirModalStockCompartido, cargar permiso admin:', eAdmin); }
    }
  }

  // Se abre con lo que ya estaba configurado (si hay), para poder
  // agregar o quitar cuentas sin empezar de cero.
  const alcanceActual = S.stockCompartidoActivo ? (S.stockCompartidoAlcance || 'todas') : 'todas';
  const radioActual = document.querySelector(`input[name="sc-alcance"][value="${alcanceActual}"]`) || document.querySelector('input[name="sc-alcance"][value="todas"]');
  radioActual.checked = true;
  document.getElementById('sc-wrap-especifica').style.display = radioActual.value === 'especifica' ? '' : 'none';

  const cont = document.getElementById('sc-lista-especifica');
  cont.innerHTML = '<div style="font-size:12.5px;color:var(--text-muted)">Cargando...</div>';
  try {
    const { data } = await sb.from('sucursales').select('id, nombre, tipo, es_central').eq('activa', true).order('nombre');
    const lista = (data || []).filter(s => s.id !== undefined);
    const marcadas = new Set(S.stockCompartidoSucursalIds.length ? S.stockCompartidoSucursalIds : [S.stockCompartidoSucursalId].filter(Boolean));
    cont.innerHTML = lista.length
      ? lista.map(s => `
        <label class="sc-alcance-opcion">
          <input type="checkbox" value="${s.id}" ${marcadas.has(s.id) ? 'checked' : ''} onchange="onCambiarEspecificasStockCompartido()"/>
          <span>${s.tipo === 'bodega' ? '📦' : (s.es_central ? '🏠' : '🏬')} <strong>${esc(s.nombre)}</strong> <span style="color:var(--text-muted);font-size:11.5px">${s.tipo === 'bodega' ? 'Bodega' : (s.es_central ? 'Central' : 'Sucursal')}</span></span>
        </label>`).join('')
      : '<div style="font-size:12.5px;color:var(--text-muted)">No hay sucursales/bodegas creadas</div>';
  } catch (e) {
    console.warn('abrirModalStockCompartido, cargar sucursales:', e);
    cont.innerHTML = '<div style="font-size:12.5px;color:var(--danger,#dc2626)">No se pudo cargar la lista</div>';
  }
  onCambiarEspecificasStockCompartido();

  document.getElementById('modal-stock-compartido').style.display = 'flex';
}

// ¿Quién está vendiendo? -- el perfil elegido con PIN (o el dueño si
// no hay perfil / es el perfil Admin). Cada uno guarda su propia
// configuración de Stock Compartido, dentro de su misma cuenta.
function perfilStockCompartido() {
  try {
    const raw = sessionStorage.getItem('n360_perfil_activo');
    const perfil = raw ? JSON.parse(raw) : null;
    if (!perfil || perfil.tipo === 'admin' || !perfil.id) return { key: 'admin', nombre: perfil?.nombre || 'Admin' };
    return { key: String(perfil.id), nombre: perfil.nombre || 'este usuario' };
  } catch (_) { return { key: 'admin', nombre: 'Admin' }; }
}

async function guardarStockCompartidoUsuario(activo, alcance, sucursalIds) {
  const yo = perfilStockCompartido();
  const { error } = await sb.from('stock_compartido_usuario').upsert({
    auth_user_id: S.userId, perfil_key: yo.key, perfil_nombre: yo.nombre,
    activo, alcance, sucursal_ids: alcance === 'especifica' ? sucursalIds : null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'auth_user_id,perfil_key' });
  if (error) throw error;
}

function actualizarBotonEditarStockCompartido() {
  const btn = document.getElementById('sc-btn-editar');
  if (btn) btn.style.display = (S.stockCompartidoActivo && S.miSucursalId && S.puedeConfigurarStockCompartido !== false) ? 'inline-flex' : 'none';
}

async function toggleSCPermitirUsuarios(permitir) {
  try {
    const { error } = await sb.from('configuracion_empresa')
      .update({ permitir_usuarios_config_stock_compartido: permitir })
      .eq('auth_user_id', S.userId);
    if (error) throw error;
    showToast(permitir ? 'Los usuarios ya pueden configurar Stock Compartido' : 'Bloqueado — solo tú puedes configurarlo ahora', 'success');
  } catch (e) {
    console.error('toggleSCPermitirUsuarios:', e);
    showToast('No se pudo guardar el cambio', 'error');
    const chk = document.getElementById('sc-chk-permitir-usuarios');
    if (chk) chk.checked = !permitir;
  }
}

// Panel admin: en vez de que cada usuario configure la suya, el
// admin la asigna directo por perfil -- reutiliza la MISMA tabla
// stock_compartido_usuario que ya usa el "auto-servicio" (mismo
// perfil_key que perfilStockCompartido() calcularia para ese
// usuario al entrar), asi que ambos caminos conviven sin chocar.
async function abrirModalConfigPorUsuario() {
  const cont = document.getElementById('cpu-lista');
  cont.innerHTML = '<div style="font-size:12.5px;color:var(--text-muted)">Cargando usuarios...</div>';
  document.getElementById('modal-config-por-usuario').style.display = 'flex';
  try {
    const { data: perfiles, error: errP } = await sb.from('perfiles_acceso')
      .select('id, nombre').eq('auth_user_id', S.userId).eq('tipo', 'restringido').eq('activo', true).order('nombre');
    if (errP) throw errP;
    if (!perfiles || !perfiles.length) {
      cont.innerHTML = '<div style="font-size:12.5px;color:var(--text-muted)">Aún no tienes usuarios con perfil restringido creados.</div>';
      return;
    }

    const { data: configs } = await sb.from('stock_compartido_usuario')
      .select('perfil_key, activo, alcance, sucursal_ids').eq('auth_user_id', S.userId);
    const mapaConfig = {};
    (configs || []).forEach(c => { mapaConfig[c.perfil_key] = c; });

    const { data: sucursales } = await sb.from('sucursales').select('id, nombre, tipo').eq('activa', true).order('nombre');
    const listaSucursales = sucursales || [];

    cont.innerHTML = perfiles.map(p => {
      const cfg = mapaConfig[String(p.id)];
      const alcanceActual = cfg?.activo ? (cfg.alcance || 'todas') : 'todas';
      const sucursalActual = cfg?.sucursal_ids?.[0] || '';
      const opcionesSuc = listaSucursales.map(s => `<option value="${s.id}" ${s.id===sucursalActual?'selected':''}>${esc(s.nombre)} (${s.tipo==='bodega'?'Bodega':'Sucursal'})</option>`).join('');
      return `
        <div style="display:flex;flex-direction:column;gap:6px;padding:8px 0;border-bottom:1px solid var(--border,#e5e7eb)">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <span style="font-size:12.5px;font-weight:600">${esc(p.nombre)}</span>
            <select class="form-select" id="cpu-alcance-${p.id}" style="max-width:180px;font-size:12px" onchange="onCambiarAlcanceUsuario('${p.id}', '${esc(p.nombre).replace(/'/g,"\\'")}')">
              <option value="todas" ${alcanceActual==='todas'?'selected':''}>Todas (sucursales y bodegas)</option>
              <option value="bodegas" ${alcanceActual==='bodegas'?'selected':''}>Solo bodegas</option>
              <option value="sucursales" ${alcanceActual==='sucursales'?'selected':''}>Solo sucursales</option>
              <option value="especifica" ${alcanceActual==='especifica'?'selected':''}>Una específica</option>
            </select>
          </div>
          <select class="form-select" id="cpu-sucursal-${p.id}" style="width:100%;font-size:12px;display:${alcanceActual==='especifica'?'':'none'}" onchange="guardarAlcanceDeUsuario('${p.id}', '${esc(p.nombre).replace(/'/g,"\\'")}', 'especifica', this.value)">
            <option value="">Elige una sucursal o bodega...</option>
            ${opcionesSuc}
          </select>
        </div>`;
    }).join('');
  } catch (e) {
    console.error('abrirModalConfigPorUsuario:', e);
    cont.innerHTML = '<div style="font-size:12.5px;color:var(--danger,#dc2626)">No se pudo cargar la lista de usuarios.</div>';
  }
}

function cerrarModalConfigPorUsuario() {
  document.getElementById('modal-config-por-usuario').style.display = 'none';
}

function onCambiarAlcanceUsuario(perfilId, perfilNombre) {
  const select = document.getElementById(`cpu-alcance-${perfilId}`);
  const selectSuc = document.getElementById(`cpu-sucursal-${perfilId}`);
  const valor = select.value;
  if (selectSuc) selectSuc.style.display = valor === 'especifica' ? '' : 'none';
  // "especifica" espera a que se elija la sucursal en el segundo
  // selector -- las demas opciones se guardan de una vez.
  if (valor !== 'especifica') guardarAlcanceDeUsuario(perfilId, perfilNombre, valor);
}

async function guardarAlcanceDeUsuario(perfilId, perfilNombre, alcance, sucursalId) {
  if (alcance === 'especifica' && !sucursalId) return; // aun no eligio cual
  try {
    const { error } = await sb.from('stock_compartido_usuario').upsert({
      auth_user_id: S.userId, perfil_key: String(perfilId), perfil_nombre: perfilNombre,
      activo: true, alcance, sucursal_ids: alcance === 'especifica' ? [sucursalId] : null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'auth_user_id,perfil_key' });
    if (error) throw error;
    const etiquetas = { todas: 'todas las sucursales y bodegas', bodegas: 'solo bodegas', sucursales: 'solo sucursales', especifica: 'una sucursal específica' };
    showToast(`${perfilNombre}: ahora ve stock de "${etiquetas[alcance]}"`, 'success');
  } catch (e) {
    console.error('guardarAlcanceDeUsuario:', e);
    showToast('No se pudo guardar la configuración de ese usuario', 'error');
  }
}

function onCambiarEspecificasStockCompartido() {
  const n = document.querySelectorAll('#sc-lista-especifica input[type="checkbox"]:checked').length;
  const el = document.getElementById('sc-conteo-especifica');
  if (el) el.textContent = n ? `${n} seleccionada${n === 1 ? '' : 's'}` : 'Ninguna seleccionada';
}

function cancelarStockCompartido() {
  document.getElementById('modal-stock-compartido').style.display = 'none';
  const chk = document.getElementById('chk-stock-compartido');
  if (chk) chk.checked = S.stockCompartidoActivo; // vuelve a lo que ya estaba, no a "activado"
}

function onCambiarAlcanceStockCompartido() {
  const valor = document.querySelector('input[name="sc-alcance"]:checked')?.value;
  document.getElementById('sc-wrap-especifica').style.display = valor === 'especifica' ? '' : 'none';
}

async function confirmarStockCompartido() {
  const errEl = document.getElementById('sc-error');
  errEl.textContent = '';
  const alcance = document.querySelector('input[name="sc-alcance"]:checked')?.value || 'todas';
  let sucursalId = null, sucursalIds = [];
  if (alcance === 'especifica') {
    sucursalIds = [...document.querySelectorAll('#sc-lista-especifica input[type="checkbox"]:checked')].map(c => c.value);
    if (!sucursalIds.length) { errEl.textContent = 'Elige al menos una sucursal o bodega.'; return; }
    sucursalId = sucursalIds[0];
  }

  const btn = document.getElementById('sc-btn-confirmar');
  btn.disabled = true;
  try {
    await guardarStockCompartidoUsuario(true, alcance, alcance === 'especifica' ? sucursalIds : []);
    S.stockCompartidoActivo = true;
    S.stockCompartidoAlcance = alcance;
    S.stockCompartidoSucursalId = sucursalId;
    S.stockCompartidoSucursalIds = sucursalIds;
    const chkSc = document.getElementById('chk-stock-compartido');
    if (chkSc) chkSc.checked = true;
    actualizarBotonEditarStockCompartido();
    await cargarProductosGrupo();
    document.getElementById('modal-stock-compartido').style.display = 'none';
    const etiquetas = { todas: 'todas las sucursales y bodegas', bodegas: 'solo bodegas', sucursales: 'solo sucursales', especifica: sucursalIds.length > 1 ? `${sucursalIds.length} cuentas específicas` : 'una sucursal específica' };
    showToast(`Stock Compartido de ${perfilStockCompartido().nombre} — ${etiquetas[alcance]}`, 'success');
  } catch (e) {
    console.error('confirmarStockCompartido:', e);
    errEl.textContent = 'No se pudo activar Stock Compartido. Intenta de nuevo.';
  } finally {
    btn.disabled = false;
  }
}

/* ============================================================
   VENDER SIN STOCK
   Interruptor por cuenta, apagado por defecto. Al activarlo, deja de
   bloquear la venta de productos sin existencias disponibles — pero
   el descuento final de stock sigue exactamente igual que siempre
   (topa en 0, nunca queda negativo), así que el inventario y la
   contabilidad no se ven afectados. Cada línea vendida por encima de
   lo disponible queda marcada (vendido_sin_stock) para poder
   reportarla después.
   ============================================================ */
// Solo el ADMINISTRADOR cambia "Vender sin stock" (aplica a toda la cuenta). Un usuario con acceso
// restringido lo ve con candado; el administrador confirma con su código (si el multiusuario está activo).
function perfilRestringidoVSS() {
  try { const p = JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); return !!(p && p.tipo && p.tipo !== 'admin'); } catch (_) { return false; }
}
function candadoVenderSinStock() {
  const chk = document.getElementById('chk-vender-sin-stock'), wrap = document.getElementById('vender-sin-stock-wrap');
  if (!chk || !wrap || !perfilRestringidoVSS()) return;
  chk.disabled = true;
  wrap.style.cursor = 'not-allowed'; wrap.style.opacity = '.65';
  wrap.title = 'Solo el administrador puede activar o desactivar esta opción';
  const t = wrap.querySelector('span'); if (t && !/🔒/.test(t.textContent)) t.textContent = '🔒 ' + t.textContent.replace('🧾 ', '');
}
async function toggleVenderSinStock(activo) {
  const chk = document.getElementById('chk-vender-sin-stock');
  if (perfilRestringidoVSS()) {
    if (chk) chk.checked = !activo;
    showToast('Solo el administrador puede cambiar "Vender sin stock".', 'warning');
    return;
  }
  if (window.PerfilesGuardConfig && typeof window.PerfilesGuardConfig.requerirCodigoAdminSiempre === 'function') {
    if (chk) chk.checked = !activo;                 // queda como estaba hasta que el administrador confirme
    window.PerfilesGuardConfig.requerirCodigoAdminSiempre(() => { if (chk) chk.checked = activo; guardarVenderSinStock(activo); });
    return;
  }
  return guardarVenderSinStock(activo);
}
async function guardarVenderSinStock(activo) {
  try {
    const { error } = await sb.from('configuracion_empresa')
      .update({ vender_sin_stock: activo }).eq('auth_user_id', S.userId);
    if (error) throw error;
    S.venderSinStockActivo = activo;
    if (S.empresaConfig) S.empresaConfig.vender_sin_stock = activo;
    showToast(activo ? 'Ahora puedes facturar sin stock disponible' : 'Vender sin stock desactivado', 'success');
  } catch (e) {
    console.error('toggleVenderSinStock:', e);
    showToast('No se pudo cambiar esta opción', 'error');
    const chk = document.getElementById('chk-vender-sin-stock');
    if (chk) chk.checked = !activo; // revertir el interruptor visualmente
  }
}

// Muestra el selector "¿de dónde sacas el stock?" — busca por nombre
// en todo el grupo. callbackContinuar(origen) se llama al confirmar,
// con origen=null si se canceló.
async function abrirSelectorStockOrigen(nombreProducto, modo, callbackContinuar) {
  try {
    const { data, error } = await sb.rpc('stock_grupo_por_nombre', { p_nombre: nombreProducto });
    if (error) throw error;
    let opciones = data || [];
    if (!opciones.length) { callbackContinuar(null); return; }

    // Si ya se eligio UNA sucursal/bodega especifica para Stock
    // Compartido, no tiene sentido volver a preguntar de donde sacar
    // el stock -- ya se sabe. Se usa esa cuenta directo, sin abrir
    // el modal, siempre que tenga stock disponible de este producto.
    if (S.stockCompartidoAlcance === 'especifica' && (S.stockCompartidoSucursalIds.length || S.stockCompartidoSucursalId)) {
      const elegidas = new Set(S.stockCompartidoSucursalIds.length ? S.stockCompartidoSucursalIds : [S.stockCompartidoSucursalId]);
      const conStock = opciones.filter(o => elegidas.has(o.sucursal_id) && Number(o.stock_actual) > 0);
      // Una sola de las cuentas elegidas tiene stock: se usa directo,
      // sin volver a preguntar.
      if (conStock.length === 1) {
        const unica = conStock[0];
        callbackContinuar({
          sucursalId: unica.sucursal_id, stockDisponible: Number(unica.stock_actual),
          nombreCuenta: unica.nombre_cuenta, esLocal: unica.sucursal_id === S.miSucursalId,
        });
        return;
      }
      // Ninguna de las elegidas tiene stock: se avisa, sin ofrecer las
      // demas cuentas (el alcance elegido las excluye a proposito).
      if (!conStock.length) {
        showToast(`Sin stock de "${nombreProducto}" en ${elegidas.size > 1 ? 'las cuentas elegidas' : 'la cuenta elegida'} para Stock Compartido`, 'error');
        callbackContinuar(null);
        return;
      }
      // Varias de las elegidas tienen stock: se pregunta de cual, pero
      // solo entre ellas.
      opciones = conStock;
    }

    // Con alcance "bodegas" o "sucursales" (varias cuentas posibles,
    // pero no todas), el modal solo debe ofrecer las que corresponden
    // -- con "todas" (o si no aplica ningun alcance), se muestran
    // todas las opciones, como siempre.
    if (S.stockCompartidoAlcance === 'bodegas' || S.stockCompartidoAlcance === 'sucursales') {
      const tipoPermitido = S.stockCompartidoAlcance === 'bodegas' ? 'bodega' : 'sucursal';
      opciones = opciones.filter(o => o.es_central || o.tipo_cuenta === tipoPermitido);
      if (!opciones.length) { callbackContinuar(null); return; }
    }

    S.stockOrigenPendiente = { modo, callback: callbackContinuar };
    document.getElementById('stock-origen-title').textContent = nombreProducto;
    document.getElementById('stock-origen-lista').innerHTML = opciones.map((o, i) => `
      <label class="esc-precio-opcion" style="${o.stock_actual<=0 ? 'opacity:.5' : ''}">
        <input type="radio" name="stock-origen-radio" value="${o.sucursal_id}"
               data-stock="${o.stock_actual}" data-nombre="${esc(o.nombre_cuenta)}"
               ${i===0 ? 'checked' : ''} ${o.stock_actual<=0 ? 'disabled' : ''}/>
        <span class="esc-precio-nombre">${o.tipo_cuenta==='bodega'?'📦':(o.es_central?'🏠':'🏬')} ${esc(o.nombre_cuenta)}</span>
        <span class="esc-precio-valor">${fmt2(o.stock_actual)} disp.</span>
      </label>
    `).join('');
    openModal('modal-stock-origen');
  } catch (e) {
    console.error('abrirSelectorStockOrigen:', e);
    showToast('No se pudo consultar el stock del grupo', 'error');
    callbackContinuar(null);
  }
}
function fmt2(n) { return Number(n||0).toLocaleString('es-NI', { maximumFractionDigits: 2 }); }

function confirmarSeleccionStockOrigen() {
  const pend = S.stockOrigenPendiente;
  if (!pend) return;
  const radio = document.querySelector('input[name="stock-origen-radio"]:checked');
  if (!radio) { showToast('Elige de dónde sacar el stock', 'error'); return; }
  const stockDisp = parseFloat(radio.dataset.stock || 0);
  if (stockDisp <= 0) { showToast('Esa cuenta no tiene stock disponible de este producto', 'error'); return; }

  const origen = {
    sucursalId: radio.value,
    stockDisponible: stockDisp,
    nombreCuenta: radio.dataset.nombre,
    esLocal: radio.value === S.miSucursalId,
  };
  closeModal('modal-stock-origen');
  S.stockOrigenPendiente = null;
  pend.callback(origen);
}
function cerrarSelectorStockOrigen() {
  const pend = S.stockOrigenPendiente;
  closeModal('modal-stock-origen');
  S.stockOrigenPendiente = null;
  if (pend?.modo === 'vr') enfocarScannerVR();
  if (pend) pend.callback(null); // cancelar = no agregar nada
}


function agregarAlCarrito(productoId, tipo) {
  const prod = S.productosCache.find(p => p.id===productoId);
  if (!prod) return;

  const continuarNormal = () => {
    // Si es escala de precios, SIEMPRE se pregunta qué precio usar — nunca
    // se asume el que se eligió la primera vez. Así, si el cliente quiere
    // el mismo producto pero a otro precio de la escala (ej. mayoreo en
    // vez de detalle), se agrega como una línea aparte, sin bloquear nada.
    if (prod.tipo_precio === 'escala') {
      abrirSelectorEscala(productoId, tipo);
      return;
    }
    agregarAlCarritoConPrecio(productoId, tipo, null);
  };

  // Stock Compartido activo: para productos físicos, se pregunta
  // primero de cuál sucursal/bodega del grupo se va a descontar — si
  // está desactivado, este bloque nunca se ejecuta y todo sigue
  // funcionando exactamente igual que siempre.
  if (S.stockCompartidoActivo && tipo === 'producto') {
    abrirSelectorStockOrigen(prod.nombre, 'normal', (origen) => {
      if (!origen) return; // canceló
      S.origenStockElegido = origen;
      continuarNormal();
    });
    return;
  }

  S.origenStockElegido = null;
  continuarNormal();
}

/* ============================================================
   SELECTOR DE ESCALA DE PRECIOS
   Se muestra únicamente cuando el producto tiene tipo_precio='escala'.
   Los productos de precio fijo NUNCA pasan por aquí — su flujo actual
   no cambia en absoluto.
   ============================================================ */
function abrirSelectorEscala(productoId, tipo, modo='normal') {
  const prod = S.productosCache.find(p => p.id===productoId);
  const escalas = S.escalasPorProducto[productoId] || [];
  if (!prod || !escalas.length) {
    showToast('Este producto no tiene precios de escala configurados', 'error');
    if (modo === 'vr') enfocarScannerVR(); // no dejar el escáner "muerto" si falla
    return;
  }

  S.escalaPendiente = { productoId, tipo, modo };

  document.getElementById('esc-precio-title').textContent = prod.nombre;
  document.getElementById('esc-precio-lista').innerHTML = escalas.map((e, i) => `
    <label class="esc-precio-opcion">
      <input type="radio" name="esc-precio-radio" value="${e.id}" ${i===0 ? 'checked' : ''} />
      <span class="esc-precio-nombre">${esc(e.nombre)}${Number(e.cantidad_minima) > 0 ? ` <small style="color:var(--text-muted);font-weight:500">(${Number(e.cantidad_minima)} u.)</small>` : ''}</span>
      <span class="esc-precio-valor">${fmt(e.precio)}</span>
    </label>
  `).join('');

  openModal('modal-escala-precio');
}

function confirmarSeleccionEscala() {
  const pend = S.escalaPendiente;
  if (!pend) return;
  const radio = document.querySelector('input[name="esc-precio-radio"]:checked');
  if (!radio) { showToast('Selecciona un precio', 'error'); return; }

  const escalas = S.escalasPorProducto[pend.productoId] || [];
  const escalaElegida = escalas.find(e => e.id === radio.value);
  if (!escalaElegida) return;

  if (pend.modo === 'vr') {
    agregarAlCarritoVRConEscala(pend.productoId, escalaElegida);
  } else {
    agregarAlCarritoConPrecio(pend.productoId, pend.tipo, escalaElegida);
  }

  closeModal('modal-escala-precio');
  S.escalaPendiente = null;
  if (pend.modo === 'vr') enfocarScannerVR(); // el lector sigue funcionando tras elegir precio
}

// Cancelar/cerrar el selector de escala: si veníamos de Venta rápida,
// devolvemos el foco al input del escáner para no dejarlo "muerto".
function cerrarSelectorEscala() {
  const modo = S.escalaPendiente?.modo;
  closeModal('modal-escala-precio');
  S.escalaPendiente = null;
  if (modo === 'vr') enfocarScannerVR();
}
window.confirmarSeleccionEscala = confirmarSeleccionEscala;
window.abrirSelectorEscala      = abrirSelectorEscala;
window.cerrarSelectorEscala     = cerrarSelectorEscala;

// Venta iniciada desde el boton "Vender" de Recetas (Farmacia fase
// 2) -- arma el carrito con los medicamentos de esa receta y la deja
// lista para vincular, sin tener que volver a buscar cada producto.
let _recetaPendienteVincularId = null;

async function aplicarRecetaPendienteDeVender() {
  if (S.empresaConfig?.usa_farmacia_fase2 !== true) return;
  const raw = sessionStorage.getItem('n360_receta_a_vender');
  if (!raw) return;
  sessionStorage.removeItem('n360_receta_a_vender'); // una sola vez, no se repite al recargar

  let datos;
  try { datos = JSON.parse(raw); }
  catch (e) { console.error('aplicarRecetaPendienteDeVender, dato corrupto:', e); return; }

  // Fuera del try/catch a proposito: si algo real fallara aqui
  // (abrir el modal o agregar un producto), que se vea el error en
  // la consola en vez de fallar en silencio sin ningun rastro.
  await abrirNuevaVenta();
  for (const item of (datos.items || [])) {
    await agregarAlCarritoConPrecio(item.producto_id, 'producto', null);
    if (Number(item.cantidad) > 0 && Number(item.cantidad) !== 1) cambiarCantidad(item.producto_id, Number(item.cantidad));
  }
  _recetaPendienteVincularId = datos.recetaId || null;
  showToast('Medicamentos de la receta agregados al carrito.');
}

// Agroservicio: "Llevar a Ventas" desde la recomendación técnica del panel. Arma el carrito
// con los productos y cantidades calculadas (y la presentación cuando cuadra exacta).
async function aplicarRecomendacionAgro() {
  if (S.empresaConfig?.usa_modulo_agro !== true) return;
  const raw = sessionStorage.getItem('n360_agro_recomendacion');
  if (!raw) return;
  sessionStorage.removeItem('n360_agro_recomendacion');   // una sola vez
  let d;
  try { d = JSON.parse(raw); } catch (e) { console.error('aplicarRecomendacionAgro, dato corrupto:', e); return; }
  await abrirNuevaVenta();
  if (d.clienteId && (S.clientesCache || []).some(c => c.id === d.clienteId)) { selectClienteOpcion('existente'); seleccionarCliente(d.clienteId); }
  let noAgregados = 0;
  for (const it of (d.items || [])) {
    const prod = (S.productosCache || []).find(p => p.id === it.producto_id);
    if (!prod) { noAgregados++; continue; }
    await agregarAlCarritoConPrecio(it.producto_id, prod.tipo || 'producto', null);
    const linea = S.carrito.find(x => x.id === it.producto_id);
    if (!linea) { noAgregados++; continue; }
    if (it.presentacion_id && (linea.presentaciones || []).some(p => p.id === it.presentacion_id)) cambiarPresentacion(it.producto_id, it.presentacion_id);
    if (Number(it.cantidad) > 0 && Number(it.cantidad) !== 1) cambiarCantidad(it.producto_id, Number(it.cantidad));
  }
  showToast('Recomendación cargada en la venta. Revisa cantidades y presentaciones antes de cobrar.');
  if (noAgregados) showToast(`${noAgregados} producto(s) no se agregaron (sin stock, vencidos, inactivos o restringidos: esos se venden en el panel Agroservicio).`, 'warning');
}

// Cobro desde la consulta veterinaria (solo si el modulo esta activo): abre la venta con
// el dueno y los articulos de la "cuenta de la visita" ya cargados. Al confirmar, la venta
// queda ligada a la consulta (ver mas abajo) y esta se muestra como cobrada.
async function aplicarCobroVeterinaria() {
  if (S.empresaConfig?.usa_modulo_veterinaria !== true) return;
  const raw = sessionStorage.getItem('n360_vet_cobro');
  if (!raw) return;
  sessionStorage.removeItem('n360_vet_cobro');          // una sola vez: no se repite al recargar
  let d;
  try { d = JSON.parse(raw); }
  catch (e) { console.error('aplicarCobroVeterinaria, dato corrupto:', e); return; }

  await abrirNuevaVenta();                              // reinicia el estado: lo demas se arma DESPUES
  if (d.clienteId && (S.clientesCache || []).some(c => c.id === d.clienteId)) { selectClienteOpcion('existente'); seleccionarCliente(d.clienteId); }
  else showToast('No se pudo seleccionar al dueño: elígelo manualmente.', 'warning');

  let noAgregados = 0;
  for (const it of (d.items || [])) {
    const prod = (S.productosCache || []).find(p => p.id === it.producto_id);
    if (!prod) { noAgregados++; continue; }             // ya no existe, esta inactivo o es sustancia controlada
    await agregarAlCarritoConPrecio(it.producto_id, prod.tipo || 'producto', null);
    if (Number(it.cantidad) > 0 && Number(it.cantidad) !== 1) cambiarCantidad(it.producto_id, Number(it.cantidad));
    if (!S.carrito.some(x => x.id === it.producto_id)) noAgregados++;
  }
  S._vetConsultaId = d.consultaId || null;
  S._vetEstanciaId = d.estanciaId || null;       // hospital / pension / bano
  showToast(`Cuenta de ${d.mascota || 'la mascota'} cargada en la venta.`);
  if (noAgregados) showToast(`${noAgregados} artículo(s) no se pudieron agregar (sin stock, vencidos o ya no disponibles). Revísalos.`, 'warning');
}

// Cobro de un viaje de Transporte (solo si el modulo esta activo): abre la venta con el
// cliente y el flete de la orden ya cargados. Al confirmar, la orden queda ligada a la venta.
async function aplicarCobroTransporte() {
  if (S.empresaConfig?.usa_modulo_transporte !== true) return;
  const raw = sessionStorage.getItem('n360_tx_cobro');
  if (!raw) return;
  sessionStorage.removeItem('n360_tx_cobro');           // una sola vez
  let d;
  try { d = JSON.parse(raw); }
  catch (e) { console.error('aplicarCobroTransporte, dato corrupto:', e); return; }
  await abrirNuevaVenta();
  if (d.clienteId && (S.clientesCache || []).some(c => c.id === d.clienteId)) { selectClienteOpcion('existente'); seleccionarCliente(d.clienteId); }
  else showToast('Elige al cliente del viaje manualmente.', 'warning');
  const prod = (S.productosCache || []).find(p => p.id === d.productoId);
  if (!prod) { showToast('No se encontró el servicio "Flete de transporte". Agrégalo manualmente.', 'warning'); return; }
  await agregarAlCarritoConPrecio(prod.id, 'servicio', null);
  const it = S.carrito.find(x => x.id === prod.id);
  if (it) {
    it.precio = Number(d.monto) || 0; it.cantidad = 1; if (d.concepto) it.nombre = d.concepto;
    recalcItem(it); renderCarrito('servicio'); calcularResumen();
  }
  S._txOrdenId = d.ordenId || null;
  // Desde Transporte › Facturación: datos del viaje en Observaciones y el
  // asistente avanza solo hasta "Método de pago" (cada paso se valida igual
  // que si el usuario tocara "Siguiente"; si alguno falta, se detiene ahí).
  if (d.auto) {
    const ob = document.getElementById('venta-observaciones');
    if (ob && !ob.value.trim() && d.observaciones) ob.value = String(d.observaciones).slice(0, 1000);
    // Sin cliente del viaje se queda en el paso 1 para elegirlo (no avanza como Consumidor Final)
    for (let i = 0; S.clienteId && i < 6 && S.paso < 5; i++) {
      const antes = S.paso;
      pasoSiguiente();
      if (S.paso === antes) break;
    }
  }
  showToast(`Flete de la orden ${d.numero || ''} cargado en la venta.`);
}

// Cobro de una mensualidad del Panel Agua (29-nov-2026; solo si el módulo está activo): la venta se arma con el
// cliente del abonado y el servicio "Servicio de agua" por lo que se cobra (sin IVA; el IVA, si lo lleva, lo suma
// Ventas como siempre). Al confirmar, el servidor aplica el pago a los meses del abonado (agua_confirmar_cobro).
async function aplicarCobroAgua() {
  if (S.empresaConfig?.usa_modulo_agua !== true) return;
  const raw = sessionStorage.getItem('n360_agua_cobro');
  if (!raw) return;
  sessionStorage.removeItem('n360_agua_cobro');         // una sola vez
  let d;
  try { d = JSON.parse(raw); }
  catch (e) { console.error('aplicarCobroAgua, dato corrupto:', e); return; }
  S._aguaCobro = null;
  await abrirNuevaVenta();
  if (d.clienteId && (S.clientesCache || []).some(c => c.id === d.clienteId)) { selectClienteOpcion('existente'); seleccionarCliente(d.clienteId); }
  else { showToast('No se encontró el cliente del abonado. Cierra y vuelve a abrir el cobro.', 'error'); return; }
  const prod = (S.productosCache || []).find(p => p.id === d.productoId);
  if (!prod) { showToast('No se encontró el servicio "Servicio de agua".', 'error'); return; }
  await agregarAlCarritoConPrecio(prod.id, 'servicio', null);
  const it = S.carrito.find(x => x.id === prod.id);
  if (!it) { showToast('No se pudo cargar la mensualidad en la venta.', 'error'); return; }
  it.precio = Math.round((Number(d.base) || 0) * 100) / 100; it.cantidad = 1; if (d.concepto) it.nombre = String(d.concepto).slice(0, 240);
  // Una línea por mes en la factura ("Pago de marzo 2026", "Pago de abril 2026"…). Solo si las bases de las líneas
  // suman EXACTAMENTE la base del cobro (así total, IVA y Caja quedan iguales); si no, queda la línea única de siempre.
  const lin = Array.isArray(d.lineas) ? d.lineas.filter(l => l && l.concepto && Number(l.base) > 0) : [];
  const sumaLin = Math.round(lin.reduce((t, l) => t + Math.round(Number(l.base) * 100), 0)) / 100;
  if (lin.length > 1 && lin.length <= 60 && lin.length === (d.lineas || []).length && Math.abs(sumaLin - it.precio) < 0.005) {
    lin.forEach((l, i) => {
      const x = i === 0 ? it : { ...it };
      x.precio = Math.round(Number(l.base) * 100) / 100; x.cantidad = 1; x.descuento = 0; x.nombre = String(l.concepto).slice(0, 240); x.aguaLinea = i + 1;
      if (i > 0) S.carrito.push(x);
      recalcItem(x);
    });
  } else if (lin.length === 1) it.nombre = String(lin[0].concepto).slice(0, 240);
  recalcItem(it); renderCarrito('servicio');
  // IVA: solo si los meses que se cobran lo llevan (abonado con IVA)
  S.ivaActivo = Number(d.ivaPct) > 0; S.ivaModo = 'unica';
  if (S.ivaActivo) S.ivaPorcentaje = Number(d.ivaPct);
  { const sw = document.getElementById('iva-switch'), inp = document.getElementById('iva-porcentaje');
    if (sw) sw.classList.toggle('on', S.ivaActivo); if (inp) { inp.disabled = !S.ivaActivo; if (S.ivaActivo) inp.value = S.ivaPorcentaje; } }
  calcularResumen();
  S._aguaCobro = { id: d.cobroId, monto: Number(d.monto) || 0 };
  if (d.auto) {
    const ob = document.getElementById('venta-observaciones');
    if (ob && !ob.value.trim() && d.observaciones) ob.value = String(d.observaciones).slice(0, 1000);
    for (let i = 0; S.clienteId && i < 6 && S.paso < 5; i++) { const antes = S.paso; pasoSiguiente(); if (S.paso === antes) break; }
  }
}

// Cobro de una cita de la Agenda (23-oct-2026): abre la venta con el cliente y los
// servicios de la cita ya cargados, con el precio que se acordó en la cita. El cobro
// sigue el camino NORMAL de Ventas (Caja, IVA, reportes); al confirmar, la cita queda
// marcada como cobrada (ver más abajo). Si algo no se puede cargar, se avisa.
async function aplicarCobroAgenda() {
  const raw = sessionStorage.getItem('n360_agenda_cobro');
  if (!raw) return;
  sessionStorage.removeItem('n360_agenda_cobro');       // una sola vez: no se repite al recargar
  let d;
  try { d = JSON.parse(raw); }
  catch (e) { console.error('aplicarCobroAgenda, dato corrupto:', e); return; }

  await abrirNuevaVenta();                              // reinicia el estado: lo demás se arma DESPUÉS
  if (d.clienteId && (S.clientesCache || []).some(c => c.id === d.clienteId)) { selectClienteOpcion('existente'); seleccionarCliente(d.clienteId); }
  else if (d.cliente) showToast(`${d.origen === 'web360' ? 'Cliente del pedido' : 'Cliente de la cita'}: ${d.cliente}. Elígelo o créalo si hace falta.`, 'warning');

  let noAgregados = 0;
  for (const it of (d.items || [])) {
    const prod = (S.productosCache || []).find(p => p.id === it.producto_id);
    if (!prod) { noAgregados++; continue; }
    await agregarAlCarritoConPrecio(it.producto_id, prod.tipo || 'servicio', null);
    const linea = S.carrito.find(x => x.id === it.producto_id);
    if (!linea) { noAgregados++; continue; }
    const cant = Math.max(1, Number(it.cantidad) || 1);
    linea.cantidad = cant;
    const totalCita = Math.round((Number(it.total) || 0) * 100) / 100;
    // Mismo servicio varias veces con precios distintos: una línea con el total acordado.
    if (cant > 1 && Math.round(totalCita / cant * 100) * cant !== Math.round(totalCita * 100)) { linea.cantidad = 1; linea.precio = totalCita; }
    else linea.precio = Math.round(totalCita / cant * 100) / 100;
    recalcItem(linea);
  }
  renderCarrito('servicio'); renderCarrito('producto'); calcularResumen();
  S._agendaCitaId = d.citaId || null;
  showToast(d.origen === 'web360' ? `Pedido web #${Number(d.numero) || ''} de ${d.cliente || 'el cliente'} cargado en la venta.` : `Cita de ${d.cliente || 'el cliente'} cargada en la venta.`);
  if (noAgregados) showToast(`${noAgregados} servicio(s) no se pudieron agregar (ya no existen o están inactivos). Revísalos.`, 'warning');
  if ((d.sinCatalogo || []).length) showToast(`Agrega a mano: ${d.sinCatalogo.join(', ')} (no están en tu catálogo).`, 'warning');
}

// Cobro desde la Clínica (solo si el módulo está activo): una estancia de observación/hospitalización o
// la factura a una aseguradora (convenio). Abre la venta con el cliente y las líneas con el monto ya
// acordado; el cobro sigue el camino NORMAL de Ventas (Caja, crédito, IVA, reportes) y al confirmar
// queda ligado (ver arriba). Si ya se cobró, no se vuelve a cargar.
async function aplicarCobroClinica() {
  if (S.empresaConfig?.usa_modulo_clinica !== true) return;
  const raw = sessionStorage.getItem('n360_clinica_cobro');
  if (!raw) return;
  sessionStorage.removeItem('n360_clinica_cobro');      // una sola vez: no se repite al recargar
  let d;
  try { d = JSON.parse(raw); } catch (e) { console.error('aplicarCobroClinica, dato corrupto:', e); return; }
  if (!d || !['estancia', 'reclamo'].includes(d.tipo) || !d.id) return;
  try {
    const tabla = d.tipo === 'estancia' ? 'clinica_estancias' : 'clinica_reclamos';
    const { data: x } = await sb.from(tabla).select('id, venta_id, ventas(estado, numero_venta)').eq('id', d.id).eq('auth_user_id', S.userId).maybeSingle();
    if (!x) { showToast('No se encontró lo que se iba a cobrar.', 'warning'); return; }
    if (x.ventas && x.ventas.estado !== 'anulada') { showToast(`Esto ya se cobró (${x.ventas.numero_venta || 'venta'}).`, 'warning'); return; }
  } catch (e) { console.warn('aplicarCobroClinica, revisar:', e); return; }

  await abrirNuevaVenta();                              // reinicia el estado: lo demás se arma DESPUÉS
  if (d.clienteId && (S.clientesCache || []).some(c => c.id === d.clienteId)) { selectClienteOpcion('existente'); seleccionarCliente(d.clienteId); }
  else showToast('Elige al cliente manualmente.', 'warning');
  let noAgregados = 0;
  for (const it of (Array.isArray(d.items) ? d.items : [])) {
    const prod = (S.productosCache || []).find(p => p.id === it.producto_id);
    if (!prod) { noAgregados++; continue; }
    await agregarAlCarritoConPrecio(it.producto_id, prod.tipo || 'servicio', null);
    const linea = S.carrito.find(x => x.id === it.producto_id);
    if (!linea) { noAgregados++; continue; }
    const cant = Math.max(0.01, Number(it.cantidad) || 1), tot = Math.round((Number(it.total) || 0) * 100) / 100;
    linea.cantidad = cant;
    if (Math.round(tot / cant * 100) * cant !== Math.round(tot * 100)) { linea.cantidad = 1; linea.precio = tot; }
    else linea.precio = Math.round(tot / cant * 100) / 100;
    if (d.concepto && d.tipo === 'reclamo') linea.nombre = String(d.concepto).slice(0, 120);
    recalcItem(linea);
  }
  renderCarrito('servicio'); renderCarrito('producto'); calcularResumen();
  S._clinicaCobro = { tipo: d.tipo, id: d.id };
  showToast(d.tipo === 'reclamo' ? 'Factura a la aseguradora cargada: si te pagará después, elige "Fiado" como forma de pago.' : 'Cuenta de la estancia cargada en la venta.');
  if (noAgregados) showToast(`${noAgregados} artículo(s) no se pudieron agregar (sin stock o ya no disponibles). Revísalos.`, 'warning');
}

// Cobro de una mesa del Restaurante (solo cuentas con el módulo): la pantalla de cobro del restaurante
// ya apartó en el servidor los platillos que se cobran (restaurante_cobro_reservar). Aquí se arma la venta
// con esos platillos a su precio; el cobro sigue el camino NORMAL de Ventas (Caja, inventario, IVA,
// reportes) y al confirmar queda ligado (restaurante_cobro_confirmar). Si ya se cobró, no se carga.
async function aplicarCobroRestaurante() {
  if (S.empresaConfig?.usa_modulo_restaurante !== true) return;
  const raw = sessionStorage.getItem('n360_rest_cobro');
  if (!raw) return;
  sessionStorage.removeItem('n360_rest_cobro');         // una sola vez: no se repite al recargar
  let d;
  try { d = JSON.parse(raw); } catch (e) { console.error('aplicarCobroRestaurante, dato corrupto:', e); return; }
  if (!d || !d.cobroId || !Array.isArray(d.lineas) || !d.lineas.length) return;
  try {
    const { data: k } = await sb.from('restaurante_cobros').select('id, estado').eq('id', d.cobroId).eq('auth_user_id', S.userId).maybeSingle();
    if (!k || k.estado !== 'reservado') { showToast('Ese cobro de la mesa ya no está pendiente.', 'warning'); return; }
  } catch (e) { console.warn('aplicarCobroRestaurante, revisar:', e); return; }

  await abrirNuevaVenta();                              // reinicia el estado: lo demás se arma DESPUÉS
  if (d.clienteId && (S.clientesCache || []).some(c => c.id === d.clienteId)) { selectClienteOpcion('existente'); seleccionarCliente(d.clienteId); }
  else selectClienteOpcion('final');
  let noAgregados = 0;
  for (const it of d.lineas) {
    const prod = (S.productosCache || []).find(p => p.id === it.producto_id);
    if (!prod) { noAgregados++; continue; }
    const yaEstaba = S.carrito.some(x => x.id === it.producto_id);
    await agregarAlCarritoConPrecio(it.producto_id, prod.tipo || 'producto', null);
    const linea = S.carrito.find(x => x.id === it.producto_id);
    if (!linea) { noAgregados++; continue; }
    const cant = Math.max(0.01, Number(it.cantidad) || 1);
    const precio = Math.round((Number(it.precio) || 0) * 100) / 100;
    if (yaEstaba && Math.round(linea.precio * 100) === Math.round(precio * 100)) linea.cantidad = Math.round((linea.cantidad - 1 + cant) * 1000) / 1000;
    else { linea.cantidad = cant; linea.precio = precio; }
    recalcItem(linea);
  }
  // Envío a domicilio (delivery) escrito en el cobro del restaurante: va dentro de la venta como servicio.
  let envioFalla = false;
  const envMonto = Math.round((Number(d.envio?.monto) || 0) * 100) / 100;
  if (envMonto > 0) {
    const prodEnv = (S.productosCache || []).find(p => p.id === d.envio.productoId);
    if (!prodEnv) envioFalla = true;
    else {
      await agregarAlCarritoConPrecio(prodEnv.id, 'servicio', null);
      const le = S.carrito.find(x => x.id === prodEnv.id);
      if (!le) envioFalla = true;
      else { le.cantidad = 1; le.precio = envMonto; le.nombre = 'Envío a domicilio'; recalcItem(le); }
    }
  }
  renderCarrito('servicio'); renderCarrito('producto'); calcularResumen();
  if (noAgregados) { S._restCobro = null; showToast(`${noAgregados} platillo(s) ya no están en tu catálogo o no tienen existencia. Revísalos antes de cobrar.`, 'error'); return; }
  if (envioFalla) { S._restCobro = null; showToast('No se pudo agregar el envío a domicilio a la venta. Cierra y vuelve a abrir el cobro.', 'error'); return; }
  S._restCobro = { id: d.cobroId };
}

// Cobro de un certificado de regalo "como venta" (certificados.html): abre la venta con el
// servicio "Certificado de regalo" al monto del certificado. Al confirmar, la base activa el
// certificado en la MISMA operación que guarda la venta (certificado_emision_id).
async function aplicarCobroCertificado() {
  const raw = sessionStorage.getItem('n360_certificado_cobro');
  if (!raw) return;
  sessionStorage.removeItem('n360_certificado_cobro');
  let d;
  try { d = JSON.parse(raw); } catch (e) { console.error('aplicarCobroCertificado, dato corrupto:', e); return; }
  await abrirNuevaVenta();
  if (d.clienteId && (S.clientesCache || []).some(c => c.id === d.clienteId)) { selectClienteOpcion('existente'); seleccionarCliente(d.clienteId); }
  const prod = (S.productosCache || []).find(p => p.id === d.productoId);
  if (!prod) { showToast('No se encontró el servicio "Certificado de regalo". Recarga la página e intenta de nuevo.', 'error'); return; }
  await agregarAlCarritoConPrecio(prod.id, 'servicio', null);
  const it = S.carrito.find(x => x.id === prod.id);
  if (it) { it.cantidad = 1; it.precio = round2(Number(d.monto) || 0); it.nombre = `Certificado de regalo ${d.codigo || ''}`.trim(); recalcItem(it); renderCarrito('servicio'); calcularResumen(); }
  S._certEmisionId = d.certId || null;
  showToast(`Certificado ${d.codigo || ''} cargado en la venta: cóbralo para activarlo.`);
}

// Vincular receta con la venta (Farmacia fase 2) -- gateado igual
// que el resto de esta fase, sin afectar a ninguna otra cuenta.
async function cargarRecetasPendientesParaVincular() {
  const wrap = document.getElementById('wrap-vincular-receta');
  if (!wrap) return;
  if (S.empresaConfig?.usa_farmacia_fase2 !== true) { wrap.style.display = 'none'; return; }
  try {
    const { data } = await sb.from('farmacia_recetas')
      .select('id, paciente_nombre, numero_receta, fecha').eq('auth_user_id', S.userId).is('venta_id', null)
      .order('fecha', { ascending: false }).limit(30);
    const sel = document.getElementById('sel-receta-vincular');
    const opciones = (data || []).map(r => `<option value="${r.id}">${esc(r.paciente_nombre)}${r.numero_receta ? ' — #' + esc(r.numero_receta) : ''} (${r.fecha})</option>`).join('');
    sel.innerHTML = '<option value="">Ninguna</option>' + opciones;
    wrap.style.display = (data && data.length) ? '' : 'none';
    if (_recetaPendienteVincularId) { sel.value = _recetaPendienteVincularId; wrap.style.display = ''; }
  } catch (e) { console.warn('cargarRecetasPendientesParaVincular:', e); }
}

async function agregarAlCarritoConPrecio(productoId, tipo, escalaElegida) {
  const prod = S.productosCache.find(p => p.id===productoId);
  if (!prod) return;

  // Origen de stock elegido en el selector de Stock Compartido (si
  // aplica) — se consume una sola vez. Si es null, es el flujo normal
  // de siempre (stock de esta misma cuenta).
  const origen = S.origenStockElegido; S.origenStockElegido = null;
  const esRemoto = !!(origen && !origen.esLocal);
  const stockReal = esRemoto ? origen.stockDisponible : (prod.preparadoAlVender ? Infinity : parseFloat(prod.stock_actual||0));

  // Precio a usar: el de la escala elegida, o el precio fijo del producto
  const precioUsar = escalaElegida ? parseFloat(escalaElegida.precio||0) : parseFloat(prod.precio||0);

  // FEFO + bloqueo de vencidos (Farmacia fase 2, Veterinaria o Clinica -- SOLO cuentas con
  // el flag activo). Con el flag apagado, loteFEFO queda null y todo
  // el resto del carrito se comporta exactamente igual que siempre.
  let loteFEFO = null;
  if (tipo === 'producto' && (S?.empresaConfig?.usa_farmacia_fase2 === true || S?.empresaConfig?.usa_modulo_veterinaria === true || S?.empresaConfig?.usa_modulo_insumos === true || S?.empresaConfig?.usa_modulo_clinica === true || S?.empresaConfig?.usa_modulo_agro === true)) {
    const { data: lotes } = await sb.from('producto_lotes')
      .select('id, numero_lote, fecha_vencimiento, cantidad_actual')
      .eq('producto_id', productoId).eq('activo', true).gt('cantidad_actual', 0)
      .order('fecha_vencimiento', { ascending: true }).limit(1);
    const candidato = lotes?.[0];
    if (candidato) {
      const hoy = new Date(); hoy.setHours(0,0,0,0);
      const vencimiento = new Date(candidato.fecha_vencimiento + 'T00:00:00');
      if (vencimiento < hoy) {
        showToast(`No se puede vender -- el único lote disponible (${candidato.numero_lote || 'sin número'}) venció el ${candidato.fecha_vencimiento}.`, 'error');
        return;
      }
      // La auto-asignacion del lote (FEFO en si) es opcional -- el
      // bloqueo de arriba (no vender algo vencido) siempre se queda
      // activo, sea cual sea esta preferencia.
      if (S.empresaConfig?.fefo_activo !== false) loteFEFO = candidato;
    }
  }

  // Se busca una línea EXISTENTE del mismo producto Y la misma escala Y
  // el mismo origen de stock — así, el mismo producto con distinto
  // origen o precio se agrega como línea aparte.
  const existente = S.carrito.find(c => c.id===productoId && (c.escalaId || null) === (escalaElegida?.id || null) && (c.origenStockId || null) === (esRemoto ? origen.sucursalId : null));
  if (existente) {
    // Aumentar cantidad (validando stock si es producto)
    // Si la escala trae cantidad (ej. Mayorista = 12), se suma esa cantidad; si no, 1 (como siempre).
    const incEsc = Number(escalaElegida?.cantidad_minima) > 0 ? Number(escalaElegida.cantidad_minima) : 1;
    if (tipo==='producto' && (incEsc > 1 ? existente.cantidad + incEsc > stockReal : existente.cantidad >= stockReal)) {
      if (!S.venderSinStockActivo) {
        showToast(`Stock insuficiente. Máximo: ${stockReal}`, 'error'); return;
      }
      existente.sinStock = true; // se vendió por encima de lo disponible — queda marcado
    }
    existente.cantidad += incEsc;
    recalcItem(existente);
  } else {
    // Cantidad inicial: si la escala elegida trae cantidad (ej. Blíster = 10), se pone sola
    // (editable). Sin cantidad en la escala: 1, igual que siempre. Con el stock limitado, no pasa del disponible.
    let cantIni = Number(escalaElegida?.cantidad_minima) > 0 ? Number(escalaElegida.cantidad_minima) : 1;
    if (cantIni > 1 && tipo==='producto' && !S.venderSinStockActivo && isFinite(stockReal) && cantIni > stockReal) {
      cantIni = Math.max(1, Math.floor(stockReal));
      showToast(`Solo hay ${stockReal} en stock; se agregó ${cantIni}.`, 'warning');
    }
    const item = {
      id:       prod.id,
      nombre:   prod.nombre,
      sku:      prod.sku || '',
      tipo:     prod.tipo,
      cantidad: cantIni,
      precio:   precioUsar,
      costo:    parseFloat(prod.costo||0),
      descuento:0,
      subtotal: precioUsar * cantIni,
      ganancia: (precioUsar - parseFloat(prod.costo||0)) * cantIni,
      // Con el interruptor apagado, se comporta exactamente igual que
      // siempre (tope real en el stock disponible). Con el interruptor
      // activo, no se topa la cantidad, pero se guarda cuál era el
      // disponible real para poder marcar la línea si lo supera.
      stockMax: tipo==='producto' ? (S.venderSinStockActivo ? Infinity : stockReal) : Infinity,
      stockDisponibleReal: tipo==='producto' ? stockReal : null,
      sinStock: tipo==='producto' && stockReal <= 0,
      esCombo:  !!prod.esCombo,
      // Trazabilidad de la escala usada (null si es precio fijo) — se guarda
      // en venta_detalles para poder reportar por escala en el futuro.
      escalaId:     escalaElegida ? escalaElegida.id     : null,
      escalaNombre: escalaElegida ? escalaElegida.nombre : null,
      // Trazabilidad de Stock Compartido: de cuál sucursal/bodega se
      // descuenta esta línea (null = esta misma cuenta, como siempre).
      origenStockId:     esRemoto ? origen.sucursalId    : null,
      origenStockNombre: esRemoto ? origen.nombreCuenta  : null,
      // Presentaciones de venta disponibles para este producto. Si el
      // negocio no activo la funcion, este arreglo siempre queda vacio
      // y el carrito no muestra ningun selector -- todo igual que hoy.
      presentaciones: (tipo === 'producto' && !prod.esCombo)
        ? (S.presentacionesPorProducto?.[prod.id] || []) : [],
      unidadMedida: prod.unidad_medida || null,
      unidadCodigo: prod.unidad_codigo || null,
      permiteFraccion: (prod.permite_fraccion === true || prod.permite_fraccion === false) ? prod.permite_fraccion : null,
      contenidoCantidad: Number(prod.contenido_cantidad) > 0 ? Number(prod.contenido_cantidad) : null,
      contenidoUnidadCodigo: prod.contenido_unidad_codigo || null,
      presentacionId: null,
      presentacionNombre: null,
      presentacionFactor: null,
      precioBase: null,
      // FEFO (Farmacia, fase 2) -- null si el flag esta apagado o el
      // producto no maneja lotes, igual que siempre.
      loteId: loteFEFO?.id || null,
      loteNumero: loteFEFO?.numero_lote || null,
      loteVencimiento: loteFEFO?.fecha_vencimiento || null,
    };
    S.carrito.push(item);
    if (cantIni > 1) { try { recalcItem(item); } catch (_) {} }
  }

  // Cerrar resultados
  const rId = tipo==='producto' ? 'prod-results' : 'serv-results';
  const iId = tipo==='producto' ? 'prod-search-input' : 'serv-search-input';
  const r = document.getElementById(rId);
  const i = document.getElementById(iId);
  if (r) r.classList.remove('open');
  if (i) { i.value=''; }

  renderCarrito(tipo);
  showToast(`${prod.nombre}${escalaElegida ? ' · '+escalaElegida.nombre : ''} agregado`, 'success');
}

// Equivalente a agregarAlCarritoConPrecio, pero para el carrito de Venta
// rápida (VR.carrito), que tiene su propia forma de ítem. No comparte
// estado con S.carrito, así que no puede afectar el flujo de Nueva Venta.
function agregarAlCarritoVRConEscala(productoId, escalaElegida) {
  const prod = S.productosCache.find(p => p.id === productoId);
  if (!prod) return;

  const origen = S.origenStockElegido; S.origenStockElegido = null;
  const esRemoto = !!(origen && !origen.esLocal);
  const stockReal = esRemoto ? origen.stockDisponible : (prod.preparadoAlVender ? Infinity : (Number(prod.stock_actual) || 0));

  const precioUsar = parseFloat(escalaElegida.precio || 0);
  const existente   = VR.carrito.find(i => i.id === productoId && (i.escalaId || null) === escalaElegida.id && (i.origenStockId || null) === (esRemoto ? origen.sucursalId : null));

  // Cantidad de la escala (ej. Mayorista = 12): se pone sola, editable. Sin cantidad en la escala: 1, como siempre.
  let cantEsc = Number(escalaElegida.cantidad_minima) > 0 ? Number(escalaElegida.cantidad_minima) : 1;
  if (existente) {
    if (prod.tipo === 'producto' && existente.cantidad + cantEsc > stockReal) {
      showToast(`⚠️ No hay más stock de "${prod.nombre}"`, 'error');
      return;
    }
    existente.cantidad += cantEsc; existente.cantidadPedida = null; existente.unidadPedida = null;
  } else {
    if (cantEsc > 1 && prod.tipo === 'producto' && isFinite(stockReal) && cantEsc > stockReal) {
      cantEsc = Math.max(1, Math.floor(stockReal));
      showToast(`Solo hay ${stockReal} en stock; se agregó ${cantEsc}.`, 'warning');
    }
    VR.carrito.push({
      id:              prod.id,
      nombre:          prod.nombre,
      sku:             prod.sku || null,
      codigo_barras:   prod.codigo_barras || null,
      tipo:            prod.tipo,
      cantidad:        cantEsc,
      precio:          precioUsar,
      costo:           Number(prod.costo) || 0,
      stockDisponible: stockReal,
      escalaId:        escalaElegida.id,
      escalaNombre:    escalaElegida.nombre,
      esCombo:         !!prod.esCombo,
      origenStockId:     esRemoto ? origen.sucursalId   : null,
      origenStockNombre: esRemoto ? origen.nombreCuenta : null,
    });
  }

  renderCarritoVentaRapida();
  showToast(`${prod.nombre} · ${escalaElegida.nombre}${esRemoto ? ' · desde '+origen.nombreCuenta : ''} agregado`, 'success');
}

// Cuantas unidades del INVENTARIO descuenta realmente una linea del
// carrito. Sin presentaciones (el caso de todos los negocios que no
// activaron la funcion) devuelve la cantidad tal cual -- exactamente
// el comportamiento de siempre. Con una presentacion elegida, se
// multiplica por su factor: vender 1 blister de 10 descuenta 10.
// ============================================================
// COMISION BANCARIA (POS de tarjeta)
// Solo para pagos con TARJETA (en transferencias el banco no cobra
// comisión de POS). Si el banco elegido tiene comisión, se registra
// igual que cualquier gasto del módulo Gastos:
//   1. una fila en "gastos" (tipo inmediato, categoría "Comisiones
//      bancarias", ligada a la venta con venta_id) -> la ven Gastos,
//      Reportes, Estadísticas y Contabilidad (Estado de resultados);
//   2. su EGRESO en Caja, ligado al gasto (referencia_tipo 'gasto'),
//      del banco donde entró el pago -> Caja y el saldo del banco
//      reflejan lo que de verdad deposita el banco.
// Los dos van juntos: si el gasto no se pudo guardar, tampoco se toca
// Caja (así Caja y Contabilidad nunca quedan distintos). Si el método
// no es tarjeta o el banco no cobra comisión, no hace nada.
// ============================================================
function esPagoConTarjeta(nombre) {
  return String(nombre || '').toLowerCase().includes('tarjeta');
}

// Monto de la comisión al CERRAR la venta: el % del banco sobre el
// total final (por si el carrito cambió después de elegir el banco),
// salvo que el vendedor lo haya ajustado a mano.
function comisionAlCerrar(estado, totalVenta) {
  const pct = estado._comisionBancoPct;
  if (pct == null || !(Number(pct) > 0)) return { pct, monto: 0 };
  const monto = estado._comisionBancoMontoEditadoManual
    ? round2(Number(estado._comisionBancoMonto) || 0)
    : round2((Number(totalVenta) || 0) * Number(pct) / 100);
  return { pct, monto };
}

// Conversión córdobas <-> dólares con ENTEROS (centavos y tasa en diezmilésimas):
// el mismo resultado que a mano, sin errores de punto flotante de 1 centavo.
function convertirMonedaExacta(monto, monedaBase, tasa) {
  if (window.N360MonedaAlterna && N360MonedaAlterna.convertir) {
    const v = N360MonedaAlterna.convertir(monto, monedaBase === 'USD' ? 'NIO' : 'USD', tasa);
    if (v != null) return v;
  }
  return round2(monedaBase === 'NIO' ? monto / tasa : monto * tasa);
}

// Comisión en la moneda del banco (bancos en dólares): misma conversión
// que usa Caja para el resto de movimientos de ese banco.
function comisionEnMonedaBanco(bancoId, monto) {
  const banco = (_bancosCache || []).find(b => b.id === bancoId);
  const base = S.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  const mb = banco?.moneda || 'NIO';
  const tasa = Number(S.empresaConfig?.tasa_cambio_usd || 0);
  if (!banco || mb === base || !tasa) return null;
  return convertirMonedaExacta(monto, base, tasa);
}

async function registrarComisionBancaria({ metodoPagoId, metodoNombre, totalVenta, numeroVenta, ventaId, fecha, bancoId, bancoNombre, comisionMonto, comisionPct }) {
  try {
    if (!(Number(totalVenta) > 0)) return null;
    if (!esPagoConTarjeta(metodoNombre)) return null;      // transferencias: sin comisión

    // La comision vive POR BANCO (cada banco cobra distinto). Sin banco
    // elegido o con monto 0, no hay nada que registrar.
    const monto = round2(Number(comisionMonto) || 0);
    if (!bancoId || !(monto > 0)) return null;
    const pct = comisionPct;

    const concepto = `Comisión bancaria ${pct}% — ${bancoNombre} (Venta ${numeroVenta})`;

    // 1. Gasto (módulo Gastos, reportes y Contabilidad)
    const { data: gasto, error: errGasto } = await sb.from('gastos').insert({
      auth_user_id:       S.userId,
      tipo:               'inmediato',
      concepto,
      categoria:          'Comisiones bancarias',
      monto,
      fecha,
      metodo_pago_id:     metodoPagoId || null,
      metodo_pago_nombre: metodoNombre || null,
      estado:             'activo',
      venta_id:           ventaId,
      observaciones:      `Generado automáticamente por la venta ${numeroVenta}`,
    }).select('id').single();
    if (errGasto || !gasto) throw errGasto || new Error('No se guardó el gasto de la comisión');

    // 2. Egreso en Caja, ligado al gasto (como cualquier gasto): así, si el
    //    gasto se cancela desde Gastos, su egreso también se anula.
    const { data: mov } = await N360CajaSegura.insertarMovimiento(sb, {
      auth_user_id:       S.userId,
      tipo_flujo:         'EGRESO',
      tipo_movimiento:    'GASTO',
      concepto,
      monto,
      metodo_pago_id:     metodoPagoId || null,
      metodo_pago_nombre: metodoNombre || null,
      banco_id:           bancoId,
      monto_moneda_banco: comisionEnMonedaBanco(bancoId, monto),
      referencia_tipo:    'gasto',
      referencia_id:      gasto.id,
      fecha,
    }, { etiqueta: 'La comisión bancaria de la venta ' + numeroVenta });
    if (mov?.id) await sb.from('gastos').update({ movimiento_financiero_id: mov.id }).eq('id', gasto.id).eq('auth_user_id', S.userId);

    // 3. Dejar constancia en la venta
    await sb.from('ventas')
      .update({ comision_porcentaje: pct, comision_monto: monto })
      .eq('id', ventaId).eq('auth_user_id', S.userId);

    return { pct, monto };
  } catch (e) {
    // Nunca debe tumbar la venta: la venta ya quedó guardada. Se avisa
    // para que la comisión se registre a mano en Gastos.
    console.error('registrarComisionBancaria:', e);
    try { showToast('La venta se guardó, pero no se pudo registrar la comisión del banco. Regístrala en Gastos.', 'warning'); } catch (_) {}
    return null;
  }
}

// Al anular una venta (con su dinero devuelto en Caja), la comisión del
// banco también se anula: el gasto queda cancelado y su egreso de Caja
// anulado — igual que cancelar un gasto desde el módulo Gastos. También
// cubre comisiones antiguas (antes ligadas directo a la venta).
async function anularComisionDeVenta(ventaId) {
  const ahora = new Date().toISOString();
  const { data: gastosCom, error } = await sb.from('gastos').select('id')
    .eq('auth_user_id', S.userId).eq('venta_id', ventaId).eq('estado', 'activo');
  if (error) throw error;
  for (const g of (gastosCom || [])) {
    const { error: e1 } = await sb.from('movimientos_financieros')
      .update({ estado: 'anulado', anulado_en: ahora, anulado_motivo: 'Venta anulada' })
      .eq('referencia_tipo', 'gasto').eq('referencia_id', g.id).eq('auth_user_id', S.userId).eq('estado', 'completado');
    if (e1) throw e1;
    const { error: e2 } = await sb.from('gastos')
      .update({ estado: 'cancelado', cancelado_en: ahora, cancelado_motivo: 'Venta anulada' })
      .eq('id', g.id).eq('auth_user_id', S.userId);
    if (e2) throw e2;
  }
  const { error: e3 } = await sb.from('movimientos_financieros')
    .update({ estado: 'anulado', anulado_en: ahora, anulado_motivo: 'Venta anulada' })
    .eq('referencia_tipo', 'venta').eq('referencia_id', ventaId).eq('auth_user_id', S.userId)
    .eq('tipo_flujo', 'EGRESO').eq('tipo_movimiento', 'GASTO').like('concepto', 'Comisión bancaria%').eq('estado', 'completado');
  if (e3) throw e3;
  return (gastosCom || []).length;
}

/* ============================================================
   NUMEROS DE SERIE -- solo si el negocio activo la funcion en
   Configuracion (S.empresaConfig.usa_numero_serie). Si esta
   apagada, o ningun producto del carrito la requiere, ESTE
   SISTEMA NO INTERVIENE EN NADA -- la venta se confirma exacto
   igual que siempre, sin ningun paso extra.
   ============================================================ */

// Dado el carrito, calcula que "espacios" de numero de serie hacen
// falta -- expandiendo combos en sus productos reales. Un producto
// normal con cantidad 3 pide 3 espacios; un combo se abre en sus
// componentes, y solo los que YA estan marcados "requiere serie"
// piden espacio (multiplicado por cuantas veces se vendio el combo).
async function calcularSlotsSerieRequeridos(carrito) {
  if (S.empresaConfig?.usa_numero_serie !== true) return [];
  const slots = [];

  const productosDirectos = carrito.filter(it => it.tipo === 'producto' && !it.esCombo);
  const combos = carrito.filter(it => it.esCombo);

  if (productosDirectos.length) {
    const ids = [...new Set(productosDirectos.map(it => it.id))];
    const { data: prods } = await sb.from('productos').select('id,nombre,requiere_numero_serie').eq('auth_user_id', S.userId).in('id', ids);
    const req = {}; (prods||[]).forEach(p => { req[p.id] = p; });
    productosDirectos.forEach(it => {
      const p = req[it.id];
      if (p?.requiere_numero_serie) {
        for (let i = 0; i < Number(it.cantidad); i++) {
          slots.push({ producto_id: p.id, producto_nombre: p.nombre, combo_id: null, combo_nombre: null });
        }
      }
    });
  }

  if (combos.length) {
    const comboIds = [...new Set(combos.map(it => it.id))];
    const { data: cis } = await sb.from('combo_items').select('combo_id,producto_id,cantidad').eq('auth_user_id', S.userId).in('combo_id', comboIds);
    const prodIds = [...new Set((cis||[]).map(ci => ci.producto_id))];
    const { data: prods } = await sb.from('productos').select('id,nombre,requiere_numero_serie').eq('auth_user_id', S.userId).in('id', prodIds);
    const req = {}; (prods||[]).forEach(p => { req[p.id] = p; });
    combos.forEach(it => {
      const itemsCombo = (cis||[]).filter(ci => ci.combo_id === it.id);
      for (let vez = 0; vez < Number(it.cantidad); vez++) {
        itemsCombo.forEach(ci => {
          const p = req[ci.producto_id];
          if (p?.requiere_numero_serie) {
            for (let i = 0; i < Number(ci.cantidad); i++) {
              slots.push({ producto_id: p.id, producto_nombre: p.nombre, combo_id: it.id, combo_nombre: it.nombre });
            }
          }
        });
      }
    });
  }

  return slots;
}

function renderModalNumerosSerie(slots) {
  const cont = document.getElementById('ns-lista-campos');
  cont.innerHTML = slots.map((s, i) => `
    <div class="form-group" style="margin-bottom:10px">
      <label class="form-label">
        ${esc(s.producto_nombre)}
        ${s.combo_nombre ? `<span style="color:var(--text-muted);font-weight:400"> — parte del combo "${esc(s.combo_nombre)}"</span>` : ''}
      </label>
      <input type="text" class="form-input ns-input" data-idx="${i}" placeholder="Número de serie"/>
    </div>`).join('');
  document.getElementById('ns-venta-error').textContent = '';
  try { if (window.N360Series && S.empresaConfig?.usa_numero_serie === true) window.N360Series.decorarModalVenta(sb, S.userId, slots); } catch (e) {}
}

function cerrarModalNumerosSerie() {
  closeModal('modal-numeros-serie');
  S._seriesSlotsPendientes = null;
  S._accionVentaPendiente = null;
}

// Se dispara al presionar "Continuar con la venta": valida que todos
// los campos esten llenos, guarda las series recolectadas, y recien
// ahi ejecuta la confirmacion real de la venta (que nunca se habia
// llamado todavia, para no descontar inventario dos veces si el
// usuario cancela aqui).
function continuarVentaConSeries() {
  const slots = S._seriesSlotsPendientes || [];
  const inputs = document.querySelectorAll('#ns-lista-campos .ns-input');
  const valores = Array.from(inputs).map(inp => inp.value.trim());
  if (valores.some(v => !v)) {
    document.getElementById('ns-venta-error').textContent = 'Completa el número de serie de cada unidad.';
    return;
  }
  const items = slots.map((s, i) => ({ ...s, numero_serie: valores[i] }));
  const seguir = () => {
    S._seriesRecolectadas = items;
    closeModal('modal-numeros-serie');
    const accion = S._accionVentaPendiente;
    S._seriesSlotsPendientes = null;
    S._accionVentaPendiente = null;
    if (accion) accion();
  };
  // Con series de compra: avisa si la serie ya fue vendida / está en reclamo (si algo falla, la venta sigue normal).
  if (window.N360Series && S.empresaConfig?.usa_numero_serie === true) {
    window.N360Series.validarVenta(sb, S.userId, items).then(msg => {
      if (msg) { document.getElementById('ns-venta-error').textContent = msg; return; }
      seguir();
    }).catch(() => seguir());
    return;
  }
  seguir();
}

// CANDADO DOBLE CLIC (16-oct-2026): un doble clic en "Confirmar venta"
// llegaba a guardar la venta DOS veces con el mismo número. Ahora, mientras
// una venta se está revisando o guardando, los clics de más no hacen nada.
// (La base de datos además rechaza una segunda venta completada con el
// mismo número: ver supabase/migraciones/20261016_ventas_numero_unico.sql)
// ── Registro atómico de la venta (servidor) ──────────────────────────
// Qué inventario descuenta una venta. El servidor lo resta sobre la
// existencia REAL del momento (nunca con lo que la página cargó al abrirse).
function construirStockDeVenta(carrito) {
  const out = [];
  for (const item of (carrito || [])) {
    if (item.esCombo) { out.push({ tipo: 'combo', combo_id: item.id, cantidad: Number(item.cantidad) }); continue; }
    if (item.esPromocion) {
      for (const comp of (item.componentesPromo || [])) out.push({ tipo: 'componente', producto_id: comp.producto_id, cantidad: Number(comp.cantidad) });
      continue;
    }
    if (item.tipo !== 'producto') continue;
    if (!item.origenStockId && esPreparadoAlVender(item.id)) continue;   // el servidor descuenta sus ingredientes
    if (item.origenStockId) { out.push({ tipo: 'remoto', sucursal_id: item.origenStockId, nombre: item.nombre, cantidad: unidadesInventario(item) }); continue; }
    out.push({ tipo: 'producto', producto_id: item.id, cantidad: unidadesInventario(item) });
  }
  return out;
}
// Guarda venta + productos + inventario + Caja (+ cliente y fiado) en UNA
// operación del servidor (todo o nada). Si se corta la conexión reintenta:
// el servidor reconoce la misma venta y no la duplica.
async function registrarVentaAtomica(venta, detalles, stock, caja, clienteTotal, fiado) {
  const args = { p_venta: venta, p_detalles: detalles, p_stock: stock, p_caja: caja, p_cliente_total: clienteTotal, p_fiado: fiado };
  let ultimo = null;
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise(res => setTimeout(res, i === 1 ? 800 : 1800));
    try {
      const { data, error } = await sb.rpc('venta_registrar_atomica', args);
      if (!error && data && data.venta_id) return { data, error: null };
      ultimo = error || new Error('Sin respuesta del servidor');
      // Errores de datos (no de conexión): no tiene sentido reintentar.
      if (error && error.code && !/^(08|57|53|40)/.test(error.code)) break;
    } catch (e) { ultimo = e; }
  }
  if (ultimo && !ultimo.code && /fetch|network|conex/i.test(String(ultimo.message || ultimo))) {
    ultimo = new Error('Sin conexión: no se pudo confirmar la venta. Revisa la lista de Ventas antes de repetirla (si aparece, ya quedó guardada completa).');
  }
  return { data: null, error: ultimo };
}

function _ventaRepetidaMsg(e) {
  // La base responde 23505 cuando esa venta ya quedó guardada
  return (e && e.code === '23505') ? (e.message || 'Esta venta ya está guardada. Revisa la lista de Ventas.') : null;
}

async function iniciarConfirmarVenta(conImpresion) {
  if (S._guardandoVenta || S._iniciandoVenta) return;
  S._iniciandoVenta = true;
  let slots;
  try { slots = await calcularSlotsSerieRequeridos(S.carrito || []); }
  finally { S._iniciandoVenta = false; }
  if (!slots.length) { confirmarVenta(conImpresion); return; }
  S._seriesSlotsPendientes = slots;
  S._accionVentaPendiente = () => confirmarVenta(conImpresion);
  renderModalNumerosSerie(slots);
  openModal('modal-numeros-serie');
}

async function iniciarConfirmarVentaRapida() {
  if (VR.procesando || VR._enCurso || VR._iniciando) return;
  VR._iniciando = true;
  let slots;
  try { slots = await calcularSlotsSerieRequeridos(VR.carrito || []); }
  finally { VR._iniciando = false; }
  if (!slots.length) { confirmarVentaRapida(); return; }
  S._seriesSlotsPendientes = slots;
  S._accionVentaPendiente = () => confirmarVentaRapida();
  renderModalNumerosSerie(slots);
  openModal('modal-numeros-serie');
}

// Despues de que la venta ya quedo guardada de verdad (con su id
// real), registra las series recolectadas -- nunca antes, para no
// dejar numeros de serie huerfanos si la venta llegara a fallar.
async function registrarNumerosDeSerie(ventaId, clienteId, fecha) {
  const series = S._seriesRecolectadas;
  if (!series || !series.length) return;
  try {
    // Series que vinieron de una compra (en stock): pasan a "vendida"; el resto se inserta como siempre.
    let porInsertar = series;
    if (window.N360Series && S.empresaConfig?.usa_numero_serie === true) {
      try { porInsertar = await window.N360Series.marcarVendidas(sb, S.userId, ventaId, clienteId, fecha, series); }
      catch (eMv) { console.warn('marcarVendidas:', eMv); porInsertar = series; }
    }
    if (porInsertar.length) await sb.from('numeros_serie').insert(porInsertar.map(s => ({
      auth_user_id: S.userId, producto_id: s.producto_id, numero_serie: s.numero_serie,
      venta_id: ventaId, combo_id: s.combo_id, combo_nombre: s.combo_nombre,
      cliente_id: clienteId || null, fecha_venta: fecha,
    })));
  } catch (e) {
    console.error('registrarNumerosDeSerie:', e);
    showToast('La venta se guardó, pero hubo un problema al registrar los números de serie', 'warning');
  } finally {
    S._seriesRecolectadas = null;
  }
}

function unidadesInventario(item) {
  const factor = Number(item?.presentacionFactor);
  const cantidad = Number(item?.cantidad) || 0;
  if (!factor || factor <= 0) return cantidad;
  return cantidad * factor;
}

// Cambia la presentacion elegida de una linea del carrito. Ajusta el
// precio al de esa presentacion, pero NUNCA pisa un precio que el
// vendedor haya escrito a mano ni una regalia ya marcada.
function cambiarPresentacion(productoId, presentacionId) {
  const item = S.carrito.find(c => c.id === productoId);
  if (!item) return;

  if (!presentacionId) {
    // Volver a "por unidad": se restaura el precio base del producto
    item.presentacionId = null;
    item.presentacionNombre = null;
    item.presentacionFactor = null;
    if (!item.esRegalia && !item.precioEditado) item.precio = Number(item.precioBase ?? item.precio) || 0;
    if (item.costoBase != null) item.costo = Number(item.costoBase) || 0;
  } else {
    const p = (item.presentaciones || []).find(x => x.id === presentacionId);
    if (!p) return;
    if (item.precioBase == null) item.precioBase = item.precio;
    item.presentacionId = p.id;
    item.presentacionNombre = p.nombre;
    item.presentacionFactor = Number(p.factor) || 1;
    if (!item.esRegalia && !item.precioEditado) item.precio = Number(p.precio) || 0;
    // BUG CORREGIDO: el costo es por unidad base (libra, litro…). Si se vende por saco o galón,
    // el costo de la línea debe ser el de ESA presentación; si no, la ganancia salía inflada.
    if (item.costoBase == null) item.costoBase = Number(item.costo) || 0;
    item.costo = round2(Number(item.costoBase) * item.presentacionFactor);
  }
  recalcItem(item);
  renderCarrito(item.tipo);
}

function recalcItem(item) {
  // Si esta línea usa descuento por porcentaje, el monto real (item.descuento)
  // se recalcula aquí mismo cada vez que cambia cantidad o precio -- así el
  // descuento por % siempre queda correcto, y todo lo demás del sistema
  // (subtotal, ganancia, resumen, comprobante, guardado en base de datos)
  // sigue leyendo item.descuento exactamente igual que siempre, sin saber
  // ni necesitar saber que fue calculado a partir de un %.
  if (item.descuentoModo === 'porcentaje') {
    const pct = Math.min(100, Math.max(0, Number(item.descuentoPorcentaje) || 0));
    item.descuento = round2(item.cantidad * item.precio * pct / 100);
  }
  item.subtotal = round2(item.cantidad * item.precio - item.descuento);
  item.ganancia = round2(item.cantidad * (item.precio - item.costo) - item.descuento);
}

/* ============================================================
   PROMOCIONES — cálculo puro, sin efectos secundarios: recibe el
   carrito y la lista de promociones vigentes, y solo DEVUELVE cuánto
   descontar y por qué. Nunca modifica el carrito, nunca toca
   item.descuento (el campo que el usuario edita a mano) — así que
   aunque algo saliera mal aquí, nunca puede corromper una venta.
   ============================================================ */
function promocionEstaVigente(promo) {
  if (!promo.activo) return false;
  const hoy = todayISO();
  if (promo.fecha_inicio && hoy < promo.fecha_inicio) return false;
  if (promo.fecha_fin && hoy > promo.fecha_fin) return false;
  return true;
}

// DESACTIVADO A PROPÓSITO -- decisión explícita del negocio: las
// promociones NUNCA deben aplicarse solas, en silencio, detectando
// coincidencias en el carrito. Deben funcionar exactamente como un
// Combo -- una sola línea que el cajero elige y agrega a propósito
// (ver agregarPromocionComoLineaUnica más abajo, que es la forma
// correcta y la única que debe seguir funcionando).
//
// Bug real que causó esta decisión: un cliente compró un producto
// (Taladro) que resultó estar vinculado como parte de 3 promociones
// distintas y sin relación real con esa compra -- el sistema aplicó
// los 3 descuentos a la vez, dejando el total en negativo.
function calcularDescuentosPromociones(carrito, promociones) {
  return { total: 0, detalle: [] };
}

/* ============================================================
   VENDER UNA PROMOCIÓN DIRECTAMENTE — como un Combo: el cajero la
   elige de una vitrina, y el sistema agrega los productos correctos
   al carrito él solo. La detección automática (arriba) sigue
   funcionando igual, esto es solo un atajo cómodo para ofrecerla.
   ============================================================ */
const TIPO_PROMO_LABEL_VENTA = {
  nxm_mismo: '🎁 2x1',
  nxm_grupo: '🎁 2x1 — varios productos',
  regalo: '🎁 Compra 1, lleva otro gratis',
  descuento_cantidad: '💰 Descuento por cantidad',
};

// Estado del mini-selector para promociones tipo "grupo" — el cajero
// va marcando cuáles productos del grupo lleva el cliente, hasta
// completar la cantidad que pide la promoción.
S.grupoPromoSeleccion = S.grupoPromoSeleccion || null; // { promoId, elegidos: [productoId,...] }

function descripcionAmigablePromo(p) {
  const prod = (id) => S.productosCache?.find(x => x.id === id)?.nombre || '—';
  switch (p.tipo) {
    case 'nxm_mismo':
      return `Compra ${p.n_compra} de "${prod(p.producto_id)}" y paga ${p.m_paga}`;
    case 'nxm_grupo':
      return `Elige ${p.n_compra} productos de este grupo y paga ${p.m_paga}`;
    case 'regalo':
      return `Compra ${p.cantidad_disparador} de "${prod(p.producto_disparador_id)}" y llévate "${prod(p.producto_regalo_id)}" ${Number(p.precio_regalo)>0 ? `a ${fmt(p.precio_regalo)}` : 'gratis'}`;
    case 'descuento_cantidad':
      return `Comprando ${p.cantidad_minima} o más de "${prod(p.producto_id)}", ${p.descuento_porcentaje}% de descuento`;
    default: return p.nombre;
  }
}

// El precio que se ve en la vitrina, ya calculado — para nxm_grupo no
// hay un precio único (depende de qué elija el cliente), así que ahí
// se muestra "según lo que elijas" en vez de un número fijo.
function precioVitrinaPromo(p) {
  if (p.tipo === 'nxm_mismo') {
    const prod = S.productosCache.find(x => x.id === p.producto_id);
    if (!prod) return null;
    const { precio } = obtenerPrecioCostoProducto(prod);
    return fmt(precio * p.m_paga);
  }
  if (p.tipo === 'descuento_cantidad') {
    const prod = S.productosCache.find(x => x.id === p.producto_id);
    if (!prod) return null;
    const { precio } = obtenerPrecioCostoProducto(prod);
    return fmt(round2(precio * p.cantidad_minima * (1 - Number(p.descuento_porcentaje||0)/100)));
  }
  if (p.tipo === 'regalo') {
    const disparador = S.productosCache.find(x => x.id === p.producto_disparador_id);
    if (!disparador) return null;
    const { precio } = obtenerPrecioCostoProducto(disparador);
    return fmt(precio * p.cantidad_disparador + Number(p.precio_regalo || 0));
  }
  return null; // nxm_grupo: depende de lo que el cajero elija
}

function abrirPromocionesDisponibles(contexto) {
  S.promoContextoActivo = contexto; // 'normal' | 'vr'
  S.grupoPromoSeleccion = null;
  renderPromocionesDisponibles();
  openModal('modal-promociones-disponibles');
}

function cerrarPromocionesDisponibles() {
  closeModal('modal-promociones-disponibles');
  S.grupoPromoSeleccion = null;
}

function renderPromocionesDisponibles() {
  const cont = document.getElementById('promo-disponibles-lista');
  if (!cont) return;
  const vigentes = (S.promociones || []).filter(promocionEstaVigente);

  if (!vigentes.length) {
    cont.innerHTML = `<p style="text-align:center;color:var(--text-muted);font-size:13px;padding:16px 0">No hay promociones activas en este momento.</p>`;
    return;
  }

  cont.innerHTML = vigentes.map(p => {
    if (p.tipo === 'nxm_grupo' && S.grupoPromoSeleccion?.promoId === p.id) {
      return renderMiniSelectorGrupoPromo(p);
    }
    const precio = precioVitrinaPromo(p);
    return `
      <div class="panel-card" style="margin:0 0 10px;padding:12px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:2px">
          <div style="font-weight:700;font-size:13.5px">${esc(TIPO_PROMO_LABEL_VENTA[p.tipo] || p.nombre)} — ${esc(p.nombre)}</div>
          ${precio ? `<div style="font-weight:800;font-size:15px;color:var(--accent);white-space:nowrap">${precio}</div>` : ''}
        </div>
        <div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:10px">${esc(descripcionAmigablePromo(p))}${!precio ? ' — el precio se calcula según lo que elijas' : ''}</div>
        <button type="button" class="btn-primary btn-sm" onclick="iniciarVentaPromocion('${p.id}')" style="width:100%">
          Agregar al carrito
        </button>
      </div>`;
  }).join('');
}

function renderMiniSelectorGrupoPromo(promo) {
  const idsGrupo = (promo.promocion_productos || []).map(pp => pp.producto_id);
  const sel = S.grupoPromoSeleccion;
  const productos = idsGrupo.map(id => S.productosCache.find(p => p.id === id)).filter(Boolean);

  return `
    <div class="panel-card" style="margin:0 0 10px;padding:12px">
      <div style="font-weight:700;font-size:13.5px;margin-bottom:2px">🎁 ${esc(promo.nombre)}</div>
      <div style="font-size:12px;color:var(--text-secondary);margin-bottom:8px">Elige ${promo.n_compra} — llevas ${sel.elegidos.length} de ${promo.n_compra}</div>
      ${productos.map(prod => {
        const vecesElegido = sel.elegidos.filter(id => id === prod.id).length;
        return `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;background:var(--bg-app);border-radius:8px;margin-bottom:4px">
          <span style="font-size:12.5px">${esc(prod.nombre)}${vecesElegido ? ` <b style="color:var(--accent)">×${vecesElegido}</b>` : ''}</span>
          <div style="display:flex;gap:4px">
            ${vecesElegido ? `<button type="button" class="btn-icon" onclick="quitarDeGrupoPromoVenta('${prod.id}')">−</button>` : ''}
            <button type="button" class="btn-icon" onclick="agregarAGrupoPromoVenta('${prod.id}', ${promo.n_compra})">+</button>
          </div>
        </div>`;
      }).join('')}
      <div style="display:flex;gap:8px;margin-top:10px">
        <button type="button" class="btn-ghost btn-sm" onclick="S.grupoPromoSeleccion=null;renderPromocionesDisponibles()" style="flex:1">Cancelar</button>
        <button type="button" class="btn-primary btn-sm" ${sel.elegidos.length < promo.n_compra ? 'disabled' : ''} onclick="confirmarGrupoPromoVenta()" style="flex:1">
          Agregar (${sel.elegidos.length}/${promo.n_compra})
        </button>
      </div>
    </div>`;
}

function agregarAGrupoPromoVenta(productoId, maxElegir) {
  if (S.grupoPromoSeleccion.elegidos.length >= maxElegir) return;
  S.grupoPromoSeleccion.elegidos.push(productoId);
  renderPromocionesDisponibles();
}
function quitarDeGrupoPromoVenta(productoId) {
  const idx = S.grupoPromoSeleccion.elegidos.lastIndexOf(productoId);
  if (idx >= 0) S.grupoPromoSeleccion.elegidos.splice(idx, 1);
  renderPromocionesDisponibles();
}

// Convierte un producto del catálogo en una línea de carrito lista
// para insertar — mismas propiedades que ya usa el resto de Ventas,
// para que fluya igual por todo el sistema (stock, descuentos, etc).
function construirItemCarritoDesdeProducto(prod, cantidad) {
  let precio = Number(prod.precio || 0);
  let escalaId = null, escalaNombre = null;
  if (prod.tipo_precio === 'escala') {
    // Se usa la primera escala configurada (normalmente el precio de
    // venta normal/al detalle) como precio por defecto al vender
    // desde una promoción — el cajero puede ajustar esa línea
    // después si de verdad necesita otra escala.
    const escalas = S.escalasPorProducto?.[prod.id] || [];
    if (escalas.length) { precio = Number(escalas[0].precio || 0); escalaId = escalas[0].id; escalaNombre = escalas[0].nombre; }
  }
  const costo = Number(prod.costo || 0);
  return {
    id: prod.id, nombre: prod.nombre, sku: prod.sku || '', tipo: prod.tipo,
    cantidad, precio, costo, descuento: 0,
    subtotal: round2(cantidad * precio), ganancia: round2(cantidad * (precio - costo)),
    stockMax: prod.tipo === 'producto' && !prod.preparadoAlVender ? Number(prod.stock_actual || 0) : Infinity,
    esCombo: !!prod.esCombo, escalaId, escalaNombre, origenStockId: null, origenStockNombre: null,
  };
}

function agregarProductoOIncrementar(carrito, prod, cantidadAAgregar) {
  const existente = carrito.find(c => c.id === prod.id && !c.escalaId);
  if (existente) { existente.cantidad += cantidadAAgregar; existente.cantidadPedida = null; existente.unidadPedida = null; recalcItem(existente); }
  else carrito.push(construirItemCarritoDesdeProducto(prod, cantidadAAgregar));
}

function refrescarCarritoTrasPromo(contexto) {
  if (contexto === 'vr') {
    renderCarritoVentaRapida();
  } else {
    renderCarrito('producto'); renderCarrito('servicio'); calcularResumen();
  }
}

// Precio/costo real de un producto, respetando escala (misma lógica
// que construirItemCarritoDesdeProducto, reutilizable aquí también).
function obtenerPrecioCostoProducto(prod) {
  let precio = Number(prod.precio || 0);
  if (prod.tipo_precio === 'escala') {
    const escalas = S.escalasPorProducto?.[prod.id] || [];
    if (escalas.length) precio = Number(escalas[0].precio || 0);
  }
  return { precio, costo: Number(prod.costo || 0) };
}

// Agrega la promoción al carrito como UNA sola línea (igual espíritu
// que un Combo), con su propio precio ya calculado — no como varios
// productos sueltos. componentesPromo guarda qué se descuenta de
// stock de verdad al finalizar la venta.
function agregarPromocionComoLineaUnica(carrito, promo, componentesPromo, precioTotal, costoTotal) {
  carrito.push({
    id: promo.id, nombre: `🎁 ${promo.nombre}`, sku: '', tipo: 'producto',
    cantidad: 1, precio: round2(precioTotal), costo: round2(costoTotal), descuento: 0,
    subtotal: round2(precioTotal), ganancia: round2(precioTotal - costoTotal),
    esPromocion: true, componentesPromo,
    stockMax: Infinity, escalaId: null, escalaNombre: null, origenStockId: null, origenStockNombre: null,
  });
}

function iniciarVentaPromocion(promoId) {
  const promo = S.promociones.find(p => p.id === promoId);
  if (!promo) return;

  if (promo.tipo === 'nxm_grupo') {
    S.grupoPromoSeleccion = { promoId, elegidos: [] };
    renderPromocionesDisponibles();
    return;
  }

  const carrito = S.promoContextoActivo === 'vr' ? VR.carrito : S.carrito;

  if (promo.tipo === 'nxm_mismo') {
    const prod = S.productosCache.find(p => p.id === promo.producto_id);
    if (!prod) { showToast('El producto de esta promoción ya no está disponible', 'error'); return; }
    const { precio, costo } = obtenerPrecioCostoProducto(prod);
    const precioFijo = promo.precio_promocion;
    const precioTotal = (precioFijo !== null && precioFijo !== undefined) ? Number(precioFijo) : precio * promo.m_paga;
    agregarPromocionComoLineaUnica(carrito, promo,
      [{ producto_id: prod.id, cantidad: promo.n_compra }],
      precioTotal, costo * promo.n_compra);
    showToast(`🎉 ${promo.nombre} agregada — ${fmt(precioTotal)}`, 'success');

  } else if (promo.tipo === 'regalo') {
    const disparador = S.productosCache.find(p => p.id === promo.producto_disparador_id);
    const regalo = S.productosCache.find(p => p.id === promo.producto_regalo_id);
    if (!disparador || !regalo) { showToast('Alguno de los productos de esta promoción ya no está disponible', 'error'); return; }
    const pd = obtenerPrecioCostoProducto(disparador);
    const pr = obtenerPrecioCostoProducto(regalo);
    const precioRegalo = Number(promo.precio_regalo || 0);
    const precioFijo = promo.precio_promocion;
    const precioTotal = (precioFijo !== null && precioFijo !== undefined) ? Number(precioFijo) : (pd.precio * promo.cantidad_disparador + precioRegalo);
    const costoTotal = pd.costo * promo.cantidad_disparador + pr.costo;
    agregarPromocionComoLineaUnica(carrito, promo,
      [{ producto_id: disparador.id, cantidad: promo.cantidad_disparador }, { producto_id: regalo.id, cantidad: 1 }],
      precioTotal, costoTotal);
    showToast(`🎉 ${promo.nombre} agregada — ${fmt(precioTotal)}`, 'success');

  } else if (promo.tipo === 'descuento_cantidad') {
    const prod = S.productosCache.find(p => p.id === promo.producto_id);
    if (!prod) { showToast('El producto de esta promoción ya no está disponible', 'error'); return; }
    const { precio, costo } = obtenerPrecioCostoProducto(prod);
    const precioFijo = promo.precio_promocion;
    const precioTotal = (precioFijo !== null && precioFijo !== undefined) ? Number(precioFijo) : round2(precio * promo.cantidad_minima * (1 - Number(promo.descuento_porcentaje||0)/100));
    agregarPromocionComoLineaUnica(carrito, promo,
      [{ producto_id: prod.id, cantidad: promo.cantidad_minima }],
      precioTotal, costo * promo.cantidad_minima);
    showToast(`🎉 ${promo.nombre} agregada — ${fmt(precioTotal)}`, 'success');
  }

  cerrarPromocionesDisponibles();
  refrescarCarritoTrasPromo(S.promoContextoActivo);
}

function confirmarGrupoPromoVenta() {
  const sel = S.grupoPromoSeleccion;
  const promo = S.promociones.find(p => p.id === sel.promoId);
  if (!promo || sel.elegidos.length < promo.n_compra) return;

  const carrito = S.promoContextoActivo === 'vr' ? VR.carrito : S.carrito;

  // Cuenta cuántas veces se eligió cada producto.
  const conteos = {};
  sel.elegidos.forEach(id => { conteos[id] = (conteos[id] || 0) + 1; });

  // Arma la lista de precios individuales elegidos (uno por unidad),
  // para poder descontar los MÁS BARATOS — mismo criterio justo ya
  // usado en la detección automática.
  const unidades = []; // [{producto_id, precio, costo}]
  Object.entries(conteos).forEach(([productoId, cantidad]) => {
    const prod = S.productosCache.find(p => p.id === productoId);
    if (!prod) return;
    const { precio, costo } = obtenerPrecioCostoProducto(prod);
    for (let i = 0; i < cantidad; i++) unidades.push({ producto_id: productoId, precio, costo });
  });

  const costoTotal = unidades.reduce((s, u) => s + u.costo, 0);
  const subtotalBruto = unidades.reduce((s, u) => s + u.precio, 0);
  const ordenadas = [...unidades].sort((a, b) => a.precio - b.precio);
  const unidadesGratis = promo.n_compra - promo.m_paga;
  const descuento = ordenadas.slice(0, unidadesGratis).reduce((s, u) => s + u.precio, 0);
  const precioFijo = promo.precio_promocion;
  const precioTotal = (precioFijo !== null && precioFijo !== undefined) ? Number(precioFijo) : round2(subtotalBruto - descuento);

  const componentesPromo = Object.entries(conteos).map(([producto_id, cantidad]) => ({ producto_id, cantidad }));
  agregarPromocionComoLineaUnica(carrito, promo, componentesPromo, precioTotal, costoTotal);

  showToast(`🎉 ${promo.nombre} agregada — ${fmt(precioTotal)}`, 'success');
  S.grupoPromoSeleccion = null;
  cerrarPromocionesDisponibles();
  refrescarCarritoTrasPromo(S.promoContextoActivo);
}

/* ---- UNIDADES DE MEDIDA (cantidades por libra, kilo, metro...) ---- */
// Abreviatura a mostrar junto a la cantidad. Nada para "unidad" ni para
// productos sin unidad definida -- se ven exactamente como siempre.
function abrevUnidad(codigo) {
  if (!codigo || codigo === 'unidad') return '';
  return window.N360Unidades?.porCodigo(codigo)?.abreviatura || '';
}
// Línea vendida "por pedido" (ej. 100 m de un rollo de 300 m): lo que pidió el cliente y en qué unidad.
function pedidaDe(i) {
  const p = Number(i.cantidadPedida != null ? i.cantidadPedida : i.cantidad_pedida);
  const u = i.unidadPedida != null ? i.unidadPedida : i.unidad_pedida;
  return (p > 0 && u) ? { p, u } : null;
}
// "1.5 lb" para tickets: sin unidad queda igual que siempre.
// Si la línea se pidió en otra unidad ("100 m"), se muestra eso, no la fracción.
function cantTicket(i) {
  const ped = pedidaDe(i);
  if (ped) {
    const abp = abrevUnidad(ped.u);
    return ped.p.toLocaleString('es-NI', { maximumFractionDigits: 3, useGrouping: false }) + (abp ? ' ' + abp : '');
  }
  const ab = abrevUnidad(i.unidadCodigo);
  const n = Number(i.cantidad);
  return Number.isFinite(n) ? n.toLocaleString('es-NI', { maximumFractionDigits: 3, useGrouping: false }) + (ab ? ' ' + ab : '') : String(i.cantidad);
}
// Precio por la unidad que se muestra (por metro, en el ejemplo del rollo).
function precioTicket(i) {
  const ped = pedidaDe(i);
  if (ped) return round2((Number(i.precio) || 0) * (Number(i.cantidad) || 0) / ped.p);
  return i.precio;
}
function fmtCant(n) {
  return Number(n || 0).toLocaleString('es-NI', { maximumFractionDigits: 3, useGrouping: false });
}
function cantidadFraccionable(item) { return item.permiteFraccion === true; }
function cantidadSoloEntera(item)   { return item.permiteFraccion === false; }

// Escribir un monto ("C$30 de queso") y calcular la cantidad.
function cambiarPorMonto(productoId, val) {
  const item = S.carrito.find(c => c.id === productoId);
  const monto = parseFloat(val);
  if (!item || !(monto > 0) || !(item.precio > 0)) return;
  cambiarCantidad(productoId, Math.round((monto / item.precio) * 1000) / 1000);
}

// Escribir la cantidad como fracción u operación: 1/4, 3/4, 1 1/2, 1/2/2, "media"…
// Controles extra de cantidad para productos fraccionables: botones rápidos, fracción escrita,
// "por monto" y, si el producto trae su contenido, "pedir en otra unidad" (ej. 100 m de un rollo de 300 m).
function controlesCantidadHTML(item) {
  const rapidos = [0.25, 0.5, 0.75, 1, 1.5, 2];
  const bonito = v => (window.N360Cant ? window.N360Cant.bonito(v) : String(v));
  const estiloIn = 'font-size:11px;padding:2px 5px;border:1px solid var(--border);border-radius:5px;background:var(--bg-surface,#fff);color:var(--text-primary,#111)';
  const abPed = abrevUnidad(item.contenidoUnidadCodigo);
  const ped = pedidaDe(item);
  return `
    <div style="display:flex;gap:3px;margin-top:4px;flex-wrap:wrap">
      ${rapidos.map(v => `<button type="button" onclick="cambiarCantidad('${item.id}',${v})"
        style="padding:1px 6px;font-size:11px;border:1px solid var(--border);border-radius:5px;background:${Number(item.cantidad)===v ? 'var(--accent)' : 'var(--bg-hover,#f0f0f5)'};color:${Number(item.cantidad)===v ? '#fff' : 'var(--text-secondary)'};cursor:pointer">${bonito(v)}</button>`).join('')}
    </div>
    <div style="display:flex;gap:4px;margin-top:4px;flex-wrap:wrap">
      <input type="text" inputmode="text" placeholder="Fracción: 1/4" title="Escribe una fracción u operación: 1/4, 3/4, 1 1/2, 1/2/2 (la mitad de la mitad)…"
        onchange="cambiarPorFraccion('${item.id}',this.value); this.value=''" style="width:84px;${estiloIn}"/>
      <input type="number" min="0" step="any" placeholder="Por monto" title="Escribe cuánto dinero quiere el cliente y se calcula la cantidad"
        onchange="cambiarPorMonto('${item.id}',this.value); this.value=''" style="width:76px;${estiloIn}"/>
      ${item.contenidoCantidad > 0 ? `<input type="number" min="0" step="any" placeholder="Pedir en ${esc(abPed || 'unidad menor')}" title="Cuánto pide el cliente en ${esc(abPed || 'la unidad menor')} (1 unidad = ${fmtCant(item.contenidoCantidad)} ${esc(abPed)})"
        onchange="cambiarPorPedido('${item.id}',this.value); this.value=''" style="width:96px;${estiloIn}"/>` : ''}
    </div>
    ${ped ? `<div style="font-size:10.5px;color:var(--accent);margin-top:3px">✔ ${fmtCant(ped.p)} ${esc(abrevUnidad(ped.u))} = ${bonito(item.cantidad)} ${esc(abrevUnidad(item.unidadCodigo) || 'u')}</div>`
          : (Number(item.cantidad) % 1 !== 0 ? `<div style="font-size:10.5px;color:var(--text-muted);margin-top:3px">= ${bonito(item.cantidad)}</div>` : '')}`;
}

function cambiarPorFraccion(productoId, texto) {
  const item = S.carrito.find(c => c.id === productoId);
  if (!item || !String(texto || '').trim()) return;
  const n = window.N360Cant ? window.N360Cant.parse(texto) : null;
  if (n == null) { showToast('No entendí esa cantidad. Prueba con 1/4, 3/4, 1 1/2 o un decimal.', 'error'); return; }
  cambiarCantidad(productoId, n);
}
// "Pedir en otra unidad": el cliente quiere 100 m de un rollo de 300 m -> 100/300 de rollo.
function cambiarPorPedido(productoId, val) {
  const item = S.carrito.find(c => c.id === productoId);
  const pedido = parseFloat(String(val).replace(',', '.'));
  if (!item || !(pedido > 0) || !(item.contenidoCantidad > 0)) return;
  const n = window.N360Cant ? window.N360Cant.desdePedido(pedido, item.contenidoCantidad) : null;
  if (n == null) return;
  cambiarCantidad(productoId, n, { pedida: pedido });
}

function cambiarCantidad(productoId, val, opciones) {
  const item = S.carrito.find(c => c.id===productoId);
  if (!item) return;
  let n = parseFloat(val) || 0;
  if (n <= 0) { removeFromCarrito(productoId); return; }
  n = Math.round(n * 1000000) / 1000000;   // hasta 6 decimales (el cobro se redondea a centavos)
  if (cantidadSoloEntera(item) && !Number.isInteger(n)) {
    const ab = abrevUnidad(item.unidadCodigo);
    showToast(`"${item.nombre}" se vende en unidades enteras${ab ? ' (' + ab + ')' : ''}. Escribe un número entero.`, 'error');
    renderCarrito(item.tipo);
    return;
  }
  if (item.tipo==='producto' && n > item.stockMax) {
    showToast(`Stock máximo disponible: ${item.stockMax}`, 'error');
    return;
  }
  // stockMax ya es Infinity si "Vender sin stock" está activo (no
  // bloquea arriba) — aquí solo se marca la línea para trazabilidad.
  if (item.tipo==='producto' && item.stockDisponibleReal != null && n > item.stockDisponibleReal) {
    item.sinStock = true;
  }
  item.cantidad = n;
  // Lo que pidió el cliente en otra unidad (ej. 100 m de un rollo de 300 m): solo si esta llamada lo trae.
  if (opciones && opciones.pedida > 0 && item.contenidoUnidadCodigo) { item.cantidadPedida = opciones.pedida; item.unidadPedida = item.contenidoUnidadCodigo; }
  else { item.cantidadPedida = null; item.unidadPedida = null; }
  recalcItem(item);
  renderCarrito(item.tipo);
}

function cambiarDescuento(productoId, val) {
  const item = S.carrito.find(c => c.id===productoId);
  if (!item) return;
  item.descuentoModo = 'monto'; // escribir el monto directo siempre vuelve a modo monto
  item.descuento = montoDesdeVista(parseFloat(val) || 0);
  recalcItem(item);
  renderCarrito(item.tipo);
}

// Descuento por porcentaje -- el usuario escribe un % (ej. 10 = 10%) y
// recalcItem() ya se encarga de convertirlo al monto real cada vez que
// haga falta. item.descuento sigue siendo, para el resto del sistema,
// exactamente el mismo campo de siempre.
function cambiarDescuentoPorcentaje(productoId, val) {
  const item = S.carrito.find(c => c.id===productoId);
  if (!item) return;
  let pct = parseFloat(val) || 0;
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  item.descuentoModo = 'porcentaje';
  item.descuentoPorcentaje = pct;
  recalcItem(item);
  renderCarrito(item.tipo);
}

// Alterna la línea entre "Monto (C$)" y "Porcentaje (%)" -- al cambiar
// de modo, el descuento anterior se limpia para no dejar una mezcla
// confusa (ej. un 10% que "recuerda" un monto viejo que ya no aplica).
function alternarModoDescuento(productoId) {
  const item = S.carrito.find(c => c.id===productoId);
  if (!item) return;
  item.descuentoModo = item.descuentoModo === 'porcentaje' ? 'monto' : 'porcentaje';
  item.descuento = 0;
  item.descuentoPorcentaje = 0;
  recalcItem(item);
  renderCarrito(item.tipo);
}

// Permite ajustar el precio de una línea SOLO para esta venta — nunca
// modifica el precio (ni la escala) real guardado en Productos/
// Servicios, que sigue intacto para la próxima venta.
function cambiarPrecioManual(productoId, val) {
  const item = S.carrito.find(c => c.id===productoId);
  if (!item) return;
  const n = parseFloat(val);
  if (isNaN(n) || n < 0) { renderCarrito(item.tipo); return; }
  item.precio = round2(montoDesdeVista(n));
  item.precioEditado = true; // se usa solo para mostrar el aviso visual en el carrito
  recalcItem(item);
  renderCarrito(item.tipo);
}

function cambiarCostoManual(productoId, val) {
  const item = S.carrito.find(c => c.id===productoId);
  if (!item) return;
  const n = parseFloat(val);
  if (isNaN(n) || n < 0) { renderCarrito(item.tipo); return; }
  item.costo = round2(montoDesdeVista(n));
  recalcItem(item);
  renderCarrito(item.tipo);
}

// Marca/desmarca un artículo del carrito como REGALÍA -- se sigue
// descontando del inventario exactamente igual que cualquier venta
// (nunca se duplica esa lógica), pero el precio se pone en C$0, así
// que no genera ingreso ni movimiento en Caja. Al desmarcarlo, se
// restaura el precio que tenía antes -- nunca se pierde ese dato.
function alternarRegalia(productoId) {
  const item = S.carrito.find(c => c.id===productoId);
  if (!item) return;
  if (item.esRegalia) {
    item.esRegalia = false;
    item.precio = item.precioAntesRegalia != null ? item.precioAntesRegalia : item.precio;
    item.precioAntesRegalia = undefined;
  } else {
    item.precioAntesRegalia = item.precio;
    item.esRegalia = true;
    item.precio = 0;
    // Un descuento sobre un precio ya en C$0 daría un subtotal
    // negativo sin sentido -- se limpia al marcar como regalía.
    item.descuento = 0;
    item.descuentoPorcentaje = 0;
  }
  recalcItem(item);
  renderCarrito(item.tipo);
}

// Muestra u oculta la columna de Costo en el carrito de Nueva Venta,
// segun la preferencia guardada en Configurar Venta rapida --
// desactivada por defecto, ya que el costo suele ser informacion
// sensible que no todo el personal debe ver al vender.
function aplicarVisibilidadCostoVenta() {
  const mostrar = !!S.mostrarCostoVenta;
  document.querySelectorAll('.col-costo-venta').forEach(el => { el.style.display = mostrar ? '' : 'none'; });
}
async function cargarPreferenciaCostoVenta() {
  try {
    const { data } = await sb.from('configuracion_venta_rapida')
      .select('mostrar_costo_venta').eq('auth_user_id', S.userId).maybeSingle();
    S.mostrarCostoVenta = !!data?.mostrar_costo_venta;
  } catch (e) { S.mostrarCostoVenta = false; }
  aplicarVisibilidadCostoVenta();
}

function removeFromCarrito(productoId) {
  const idx = S.carrito.findIndex(c => c.id===productoId);
  if (idx!==-1) S.carrito.splice(idx,1);
  const tipo = S.carrito.find(c => c.id===productoId)?.tipo || 'producto';
  renderCarritoAmbos();
}

function renderCarritoAmbos() {
  renderCarrito('producto');
  renderCarrito('servicio');
}

function renderCarrito(tipo) {
  const tbodyId = tipo==='producto' ? 'carrito-productos-tbody' : 'carrito-servicios-tbody';
  const tbody   = document.getElementById(tbodyId);
  if (!tbody) return;

  const items = S.carrito.filter(c => c.tipo===tipo);

  if (!items.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:20px;color:var(--text-muted);font-size:13px">
      Sin ${tipo==='producto' ? 'productos' : 'servicios'} agregados
    </td></tr>`;
    return;
  }

  tbody.innerHTML = items.map(item => `
    <tr>
      <td>
        <div style="font-weight:600;font-size:13px">${esc(item.nombre)}</div>
        ${item.sku ? `<div style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted)">${esc(item.sku)}</div>` : ''}
        ${(() => { const _u = (S.productosCache || []).find(x => x.id === item.id)?.ubicacion_fisica; return _u ? `<div style="font-size:11.5px;color:var(--accent);font-weight:600">📍 ${esc(_u)}</div>` : ''; })()}
        ${item.esCombo ? `<div style="font-size:11px;color:var(--accent-4,var(--accent));font-weight:600">📦 Combo</div>` : ''}
        ${item.esPromocion ? `<div style="font-size:11px;color:var(--success);font-weight:600">🎁 Promoción</div>` : ''}
        ${item.esRegalia ? `<div style="font-size:11px;color:#d6336c;font-weight:600">🎀 Regalía (sin costo para el cliente)</div>` : ''}
        ${(item.presentaciones && item.presentaciones.length) ? `
          <select onchange="cambiarPresentacion('${item.id}', this.value)"
                  title="Presentación de venta — cambia el precio y cuánto se descuenta del inventario"
                  style="margin-top:4px;font-size:11.5px;padding:2px 6px;border:1px solid var(--border);border-radius:6px;background:var(--bg-surface,#fff);color:var(--text-primary,#111);max-width:190px">
            <option value="">Por unidad (${item.unidadMedida || 'unidad'})</option>
            ${item.presentaciones.map(p => `
              <option value="${p.id}" ${item.presentacionId === p.id ? 'selected' : ''}>${esc(p.nombre)} (×${p.factor})</option>
            `).join('')}
          </select>` : ''}
        ${item.escalaNombre ? `<div style="font-size:11px;color:var(--accent);font-weight:600">📊 ${esc(item.escalaNombre)}</div>` : ''}
        ${item.origenStockNombre ? `<div style="font-size:11px;color:var(--accent-3,#e08e0b);font-weight:600">📦 Stock de: ${esc(item.origenStockNombre)}</div>` : ''}
        ${item.precioEditado ? `<div style="font-size:10.5px;color:var(--text-muted)">✏️ Precio ajustado solo para esta venta</div>` : ''}
      </td>
      <td>
        <input type="number" class="cart-qty-input" value="${item.cantidad}"
          min="${cantidadSoloEntera(item) ? 1 : 0.001}" step="${cantidadSoloEntera(item) ? 1 : 'any'}" max="${item.stockMax!==Infinity ? item.stockMax : ''}"
          onchange="cambiarCantidad('${item.id}',this.value)"/>
        ${abrevUnidad(item.unidadCodigo) ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px">${esc(abrevUnidad(item.unidadCodigo))}</div>` : ''}
        ${cantidadFraccionable(item) ? controlesCantidadHTML(item) : ''}
      </td>
      <td>
        <div style="display:flex;align-items:center;gap:4px">
          <input type="number" class="cart-desc-input" value="${montoAVista(item.precio)}"
            min="0" step="0.01" title="Ajustar el precio solo para esta venta (en ${sym()}) — no cambia el precio guardado en Productos/Servicios"
            onchange="cambiarPrecioManual('${item.id}',this.value)"
            style="font-family:var(--font-mono);font-weight:600;width:${_monVisActiva() ? 104 : 90}px"/>
          <button type="button" onclick="alternarRegalia('${item.id}')"
            title="${item.esRegalia ? 'Quitar regalía (restaura el precio anterior)' : 'Marcar como regalía (precio C$0, se sigue descontando del inventario)'}"
            style="flex-shrink:0;width:26px;height:26px;border-radius:6px;border:1px solid ${item.esRegalia ? '#d6336c' : 'var(--border)'};background:${item.esRegalia ? '#d6336c22' : 'var(--bg-hover,#f0f0f5)'};cursor:pointer;font-size:13px">🎀</button>
        </div>
        ${avisoMontoOficial(item.precio)}
      </td>
      <td class="col-costo-venta" style="display:none">
        <input type="number" class="cart-desc-input" value="${montoAVista(item.costo||0)}"
          min="0" step="0.01" title="Ajustar el costo solo para esta venta — no cambia el costo guardado en Productos/Servicios"
          onchange="cambiarCostoManual('${item.id}',this.value)"
          style="font-family:var(--font-mono);font-weight:600;width:90px"/>
      </td>
      <td>
        <div style="display:flex;align-items:center;gap:4px">
          <button type="button" onclick="alternarModoDescuento('${item.id}')"
            title="${item.descuentoModo === 'porcentaje' ? 'Cambiar a monto (C$)' : 'Cambiar a porcentaje (%)'}"
            style="flex-shrink:0;width:26px;height:26px;border-radius:6px;border:1px solid var(--border);background:var(--bg-hover,#f0f0f5);cursor:pointer;font-size:11px;font-weight:700;color:var(--text-secondary)">${item.descuentoModo === 'porcentaje' ? '%' : 'C$'}</button>
          ${item.descuentoModo === 'porcentaje' ? `
            <input type="number" class="cart-desc-input" value="${item.descuentoPorcentaje||0}"
              min="0" max="100" step="0.1" placeholder="0%" title="Porcentaje de descuento sobre esta línea"
              onchange="cambiarDescuentoPorcentaje('${item.id}',this.value)" style="width:70px"/>
          ` : `
            <input type="number" class="cart-desc-input" value="${montoAVista(item.descuento)}"
              min="0" step="0.01" placeholder="0.00" title="Monto de descuento sobre esta línea"
              onchange="cambiarDescuento('${item.id}',this.value)" style="width:70px"/>
          `}
        </div>
      </td>
      <td style="font-family:var(--font-mono);font-weight:700;color:var(--accent)">${fmt(item.subtotal)}</td>
      <td>
        <button class="cart-remove" onclick="removeFromCarrito('${item.id}')">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </td>
    </tr>`).join('');
  aplicarVisibilidadCostoVenta();
}

/* ============================================================
   PASO 4 — RESUMEN + IVA
   ============================================================ */
function toggleIva() {
  S.ivaActivo = !S.ivaActivo;
  const sw    = document.getElementById('iva-switch');
  const input = document.getElementById('iva-porcentaje');
  if (sw)    sw.classList.toggle('on', S.ivaActivo);
  if (input) input.disabled = !S.ivaActivo;
  calcularResumen();
}

/* ---------- IVA de Costa Rica: panel para elegir la tarifa (solo cuentas CR con colones) ----------
   Una tarifa para toda la venta (13, 4, 2, 1 o 0) o una por producto. Con una sola tarifa se usa el mismo cálculo de siempre;
   solo cuando hay tarifas distintas se suma línea por línea (ver iva-lineas.js). En Nicaragua esto nunca se abre. */
const TARIFAS_IVA_CR = [{ v: 13, l: '13% (tarifa general)' }, { v: 4, l: '4%' }, { v: 2, l: '2%' }, { v: 1, l: '1%' }, { v: 0, l: '0% (exento)' }];
function crIva() { return !!(window.N360CR && window.N360CR.activo && window.N360CR.activo() && window.N360IvaLineas); }
function toggleIvaUI() {            // lo que pulsa la persona en el interruptor; las llamadas internas siguen usando toggleIva()
  toggleIva();
  if (S.ivaActivo && crIva()) abrirPanelIvaCR();
}
function actualizarBotonIvaCR() {
  const b = document.getElementById('iva-cr-btn');
  if (b) b.style.display = (crIva() && S.ivaActivo) ? '' : 'none';
}
function tarifaLineaIva(it) {
  if (it.ivaTarifa != null) return it.ivaTarifa;
  if (it.esCombo || it.esPromocion) return null;
  return window.N360IvaLineas ? window.N360IvaLineas.tarifaDe(it.id) : null;
}
async function abrirPanelIvaCR() {
  if (!crIva()) return;
  try { await window.N360IvaLineas.cargarTarifas(sb); } catch (_) {}
  const lista = document.getElementById('iva-cr-lista');
  if (!lista) return;
  const gen = TARIFAS_IVA_CR.some(t => t.v === Number(S.ivaPorcentaje)) ? Number(S.ivaPorcentaje) : 13;
  const porProd = S.ivaModo === 'lineas';
  const opc = (sel) => TARIFAS_IVA_CR.map(t => `<option value="${t.v}" ${Number(sel) === t.v ? 'selected' : ''}>${t.l}</option>`).join('');
  lista.innerHTML = `
    <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:8px">Una tarifa para toda la venta:</div>
    ${TARIFAS_IVA_CR.map(t => `
      <label class="esc-precio-opcion">
        <input type="radio" name="iva-cr-radio" value="${t.v}" ${!porProd && gen === t.v ? 'checked' : ''} onchange="iva_cr_modo('unica')"/>
        <span class="esc-precio-nombre">${t.l}</span>
      </label>`).join('')}
    <div style="font-size:12.5px;color:var(--text-muted);margin:12px 0 8px">O una tarifa distinta por producto:</div>
    <label class="esc-precio-opcion">
      <input type="radio" name="iva-cr-radio" value="lineas" ${porProd ? 'checked' : ''} onchange="iva_cr_modo('lineas')"/>
      <span class="esc-precio-nombre">Elegir por producto</span>
    </label>
    <div id="iva-cr-lineas" style="display:${porProd ? 'block' : 'none'};margin-top:8px">
      ${S.carrito.length ? S.carrito.map((it, i) => {
        const t = tarifaLineaIva(it); const sel = t != null ? t : gen;
        return `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 0;border-top:1px solid var(--border,#e5e7eb)">
          <span style="font-size:13px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(it.nombre)}${t != null && it.ivaTarifa == null ? ' <span style="font-size:11px;color:var(--text-muted)">(del producto)</span>' : ''}</span>
          <select data-iva-i="${i}" style="padding:5px 8px;border-radius:7px;border:1px solid var(--border,#e5e7eb);background:var(--bg-app);color:var(--text-primary)">${opc(sel)}</select></div>`;
      }).join('') : '<div style="font-size:13px;color:var(--text-muted)">Agrega productos a la venta para elegir su tarifa.</div>'}
    </div>`;
  openModal('modal-iva-cr');
}
function iva_cr_modo(m) { const w = document.getElementById('iva-cr-lineas'); if (w) w.style.display = m === 'lineas' ? 'block' : 'none'; }
function confirmarPanelIvaCR() {
  const radio = document.querySelector('input[name="iva-cr-radio"]:checked');
  if (!radio) { showToast('Elige una tarifa', 'error'); return; }
  if (radio.value === 'lineas') {
    document.querySelectorAll('#iva-cr-lineas select[data-iva-i]').forEach(s => {
      const it = S.carrito[Number(s.dataset.ivaI)]; if (it) it.ivaTarifa = Number(s.value);
    });
    S.ivaModo = 'lineas';
    calcularResumen();
  } else {
    S.ivaModo = 'unica';
    S.carrito.forEach(it => { delete it.ivaTarifa; });
    cambiarIvaPorcentaje(Number(radio.value));
  }
  closeModal('modal-iva-cr');
}
function cerrarPanelIvaCR() { closeModal('modal-iva-cr'); }
window.toggleIvaUI = toggleIvaUI; window.abrirPanelIvaCR = abrirPanelIvaCR; window.confirmarPanelIvaCR = confirmarPanelIvaCR;
window.cerrarPanelIvaCR = cerrarPanelIvaCR; window.iva_cr_modo = iva_cr_modo;

/* ---------- Otros impuestos en la venta (IR 2%, etc.) ---------- */
async function cargarImpuestosCatalogo() {
  try { await sb.rpc('asegurar_impuestos_base'); } catch (e) { /* ya existe o sin acceso */ }
  try {
    const { data } = await sb.from('impuestos').select('id,nombre,categoria,tipo_valor,valor')
      .eq('auth_user_id', S.userId).eq('estado', true).order('nombre');
    // Solo porcentuales y que no sean el IVA (el IVA tiene su propio interruptor)
    S.impuestosCat = (data || []).filter(i => i.categoria !== 'iva' && String(i.nombre||'').trim().toUpperCase() !== 'IVA' && (i.tipo_valor || 'porcentaje') === 'porcentaje');
  } catch (e) { S.impuestosCat = []; }
  renderOtrosImpuestos();
}

function renderOtrosImpuestos() {
  // Sección opcional "El cliente me retiene IR" (retención a favor). Oculta por defecto.
  const box = document.getElementById('otros-imp-block');
  if (!box) return;
  if (!box.dataset.listo) {
    box.dataset.listo = '1';
    box.innerHTML = `<details id="ret-ir-details"><summary style="cursor:pointer;font-size:13px;color:var(--text-muted)">¿El cliente te retiene IR? (opcional)</summary>
      <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:10px;align-items:center">
        <label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" id="ret-ir-chk" onchange="toggleRetIr(this.checked)"/> Aplicar retención IR</label>
        <input type="number" id="ret-ir-pct" value="${Number(S.retIr.porcentaje)}" min="0" max="100" step="0.01" style="width:80px" onchange="cambiarRetIrPct(this.value)" disabled/> <span>% sobre el valor sin IVA</span>
      </div>
      <div class="iva-sub" style="margin-top:6px">No cambia el total de la factura: baja lo que cobras, y queda como retención a favor (crédito de IR) en Impuestos.</div></details>`;
  }
  const chk = document.getElementById('ret-ir-chk'); if (chk) chk.checked = !!S.retIr.activo;
  const pct = document.getElementById('ret-ir-pct'); if (pct) pct.disabled = !S.retIr.activo;
}

function toggleRetIr(on) { S.retIr.activo = !!on; calcularResumen(); }
function cambiarRetIrPct(v) {
  let n = parseFloat(v); if (isNaN(n) || n < 0) n = 0; if (n > 100) n = 100;
  S.retIr.porcentaje = n; calcularResumen();
}
window.toggleRetIr = toggleRetIr; window.cambiarRetIrPct = cambiarRetIrPct;

async function agregarOtroImpuesto(id) {
  if (!id) return;
  try {
    if (id === '__nuevo_ir2') {
      // Reutiliza un IR 2% ya existente en el catálogo; si no hay, lo crea (una sola vez).
      let imp = (S.impuestosCat || []).find(i => /^ir(\s|$)/i.test(String(i.nombre||'').trim()) && Number(i.valor) === 2);
      if (!imp) {
        const { data, error } = await sb.from('impuestos').insert({
          auth_user_id: S.userId, nombre: 'IR 2%', categoria: 'otro', tipo_valor: 'porcentaje', valor: 2, estado: true,
          descripcion: 'Impuesto sobre la Renta 2%',
        }).select('id,nombre,categoria,tipo_valor,valor').single();
        if (error) throw error;
        imp = data; S.impuestosCat.push(imp);
      }
      id = imp.id;
    }
    const imp = (S.impuestosCat || []).find(i => i.id === id);
    if (!imp) return;
    if (!(S.otrosImpuestos || []).some(o => o.id === id)) S.otrosImpuestos.push({ id: imp.id, nombre: imp.nombre, porcentaje: Number(imp.valor) });
    calcularResumen();
  } catch (e) {
    console.error('agregarOtroImpuesto:', e);
    showToast('No se pudo agregar el impuesto: ' + (e.message || ''), 'error');
  }
}

function quitarOtroImpuesto(id) {
  S.otrosImpuestos = (S.otrosImpuestos || []).filter(o => o.id !== id);
  calcularResumen();
}

function cambiarIvaPorcentaje(val) {
  let n = parseFloat(val);
  if (isNaN(n) || n < 0) n = 0;
  if (n > 100) n = 100;
  S.ivaPorcentaje = n;
  const input = document.getElementById('iva-porcentaje');
  if (input) input.value = n;
  calcularResumen();
}

/* ============================================================
   PROGRAMA DE PUNTOS (solo si el negocio lo activo)
   La acumulacion REAL la hace la base de datos al crear la venta
   (disparador). Aqui solo se muestra una vista previa en el Resumen
   y se avisa cuantos puntos se ganaron al confirmar. Con el programa
   apagado nada de esto consulta ni muestra nada.
   ============================================================ */
async function _puntosCfgVentas() {
  if (S.empresaConfig?.usa_puntos !== true) return null;
  if (S._puntosCfg === undefined) {
    try {
      const { data } = await sb.from('puntos_configuracion').select('*').eq('auth_user_id', S.userId).maybeSingle();
      S._puntosCfg = data || null;
    } catch (e) { S._puntosCfg = null; }
  }
  return S._puntosCfg;
}

// MISMA formula que el disparador de la base de datos.
function calcularPuntosVenta(cfg, total, impuestos) {
  const base = Number(total || 0) - (cfg.incluir_iva ? 0 : Number(impuestos || 0));
  if (!(base > 0)) return 0;
  let pts = Math.floor(base / Number(cfg.monto_base)) * Number(cfg.puntos_ganados);
  if (cfg.maximo_por_venta) pts = Math.min(pts, Number(cfg.maximo_por_venta));
  return Math.max(0, pts);
}

async function _saldoPuntosCliente(clienteId) {
  S._saldoPuntos = S._saldoPuntos || {};
  if (S._saldoPuntos[clienteId] === undefined) {
    try {
      const { data } = await sb.from('puntos_saldos').select('saldo').eq('auth_user_id', S.userId).eq('cliente_id', clienteId).maybeSingle();
      S._saldoPuntos[clienteId] = Number(data?.saldo || 0);
    } catch (e) { return null; }
  }
  return S._saldoPuntos[clienteId];
}

async function actualizarPuntosEstimados() {
  const box = document.getElementById('res-puntos');
  if (!box) return;
  const tok = S._ptsTok = (S._ptsTok || 0) + 1;   // si llegan varias llamadas seguidas, gana la ultima
  try {
    const cfg = await _puntosCfgVentas();
    if (!cfg) { box.style.display = 'none'; return; }
    const r = S._resumen;
    if (!r) return;
    let html;
    if (!S.clienteId) {
      html = '🎁 Cliente final: esta venta no acumula puntos.';
    } else {
      const pts = calcularPuntosVenta(cfg, r.total, r.impuestos);
      const saldo = await _saldoPuntosCliente(S.clienteId);
      if (tok !== S._ptsTok) return;
      const canjeTxt = S.canje ? ` · canje −${_nPts(S.canje.costo)}` : '';
      const sal = saldo === null ? '' : ` <span style="color:var(--text-muted)">(saldo actual: ${Number(saldo).toLocaleString('es-NI')}${canjeTxt})</span>`;
      html = pts > 0
        ? `🎁 Esta venta le dará <strong>+${pts.toLocaleString('es-NI')} puntos</strong> a ${esc(S.clienteNombre || 'el cliente')}${sal}`
        : `🎁 Esta venta no alcanza para sumar puntos (se gana 1 bloque por cada ${esc(fmt(cfg.monto_base))}).${sal}`;
    }
    if (tok !== S._ptsTok) return;
    box.innerHTML = html;
    box.style.display = '';
  } catch (e) { console.warn('actualizarPuntosEstimados:', e); box.style.display = 'none'; }
  finally { renderCanjeUI(); }
}

// Aviso con los puntos REALES que quedaron registrados (los lee de la base de datos).
async function mostrarPuntosGanados(ventaId, clienteId, clienteNombre) {
  if (S.empresaConfig?.usa_puntos !== true || !clienteId || !ventaId) return;
  try {
    if (S._saldoPuntos) delete S._saldoPuntos[clienteId];
    const { data } = await sb.from('puntos_movimientos').select('tipo, puntos')
      .eq('venta_id', ventaId).in('tipo', ['acumulacion', 'canje']);
    const ganados = (data || []).filter(m => m.tipo === 'acumulacion').reduce((t, m) => t + m.puntos, 0);
    const gastados = (data || []).filter(m => m.tipo === 'canje').reduce((t, m) => t - m.puntos, 0);
    const partes = [];
    if (gastados > 0) partes.push(`🎉 −${_nPts(gastados)} canjeados`);
    if (ganados > 0) partes.push(`🎁 +${_nPts(ganados)} ganados`);
    if (partes.length) showToast(`${partes.join(' · ')} — ${clienteNombre || 'el cliente'}`, 'success');
  } catch (e) { console.warn('mostrarPuntosGanados:', e); }
}

/* ============================================================
   CANJE DE PUNTOS (fase 3)
   El descuento se suma al MISMO "descuento" de siempre (igual que
   las promociones). La resta de puntos NO la hace el navegador: la
   hace la base de datos en el instante de crear la venta, y valida
   puntos, stock y vigencia -- si algo no cuadra, la venta se rechaza.
   ============================================================ */
const _nPts = v => Number(v || 0).toLocaleString('es-NI');

// Descuento que da una recompensa sobre lo que falta por pagar. Funcion pura.
function calcularDescuentoCanje(canje, restante) {
  if (!canje || !(restante > 0)) return 0;
  if (canje.tipo === 'descuento_monto') return round2(Math.min(Number(canje.valor), restante));
  if (canje.tipo === 'descuento_porcentaje') return round2(Math.min(restante * Number(canje.valor) / 100, restante));
  if (canje.tipo === 'producto_gratis') {
    const linea = S.carrito.find(i => i.id === canje.producto_id && !i.esCombo && !i.esPromocion);
    return linea ? round2(Math.min(Number(linea.precio), restante)) : 0;
  }
  return 0;
}

function describirRecompensaVenta(r) {
  if (r.tipo === 'descuento_monto') return `${fmt(r.valor)} de descuento en esta compra`;
  if (r.tipo === 'descuento_porcentaje') return `${Number(r.valor)}% de descuento en esta compra`;
  return `Producto gratis: ${r.producto_nombre || 'producto'}`;
}

// Recompensas que se pueden ofrecer ahora mismo (activas, vigentes, con stock).
async function _recompensasDisponibles() {
  if (S._recompensas !== undefined) return S._recompensas;
  try {
    const { data } = await sb.from('puntos_recompensas').select('*').eq('auth_user_id', S.userId).eq('activa', true).order('costo_puntos');
    const hoy = todayISO();
    let lista = (data || []).filter(r => (!r.vigente_hasta || r.vigente_hasta >= hoy) && (r.stock_disponible === null || r.stock_disponible > 0));
    const regalos = lista.filter(r => r.tipo === 'producto_gratis');
    // Un regalo solo se ofrece si el producto existe y se puede vender desde aqui.
    regalos.forEach(r => { const p = (S.productosCache || []).find(x => x.id === r.producto_id); r.producto_nombre = p ? p.nombre : null; });
    S._recompensas = lista.filter(r => r.tipo !== 'producto_gratis' || r.producto_nombre);
  } catch (e) { console.warn('_recompensasDisponibles:', e); S._recompensas = []; }
  return S._recompensas;
}

// Zona del Resumen: boton "Canjear puntos" o el canje ya aplicado.
async function renderCanjeUI() {
  const box = document.getElementById('res-canje');
  if (!box) return;
  try {
    const cfg = await _puntosCfgVentas();
    if (!cfg || !S.clienteId) { box.style.display = 'none'; box.innerHTML = ''; return; }
    if (S.canje) {
      const d = S._resumen?.descuentoPuntos || 0;
      box.innerHTML = `<div class="cj-aplicado"><span>🎉 Canje aplicado: <strong>${esc(S.canje.nombre)}</strong> (−${_nPts(S.canje.costo)} puntos) · descuento ${esc(fmt(d))}</span><button type="button" class="cj-quitar" onclick="quitarCanje()">Quitar</button></div>`;
      box.style.display = ''; return;
    }
    const recs = await _recompensasDisponibles();
    if (!recs.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.innerHTML = '<button type="button" class="cj-btn" onclick="abrirCanje()">🎉 Canjear puntos</button>';
    box.style.display = '';
  } catch (e) { console.warn('renderCanjeUI:', e); box.style.display = 'none'; }
}

async function abrirCanje() {
  if (!S.clienteId) return;
  const lista = document.getElementById('canje-lista');
  const sub = document.getElementById('canje-subtitulo');
  lista.innerHTML = '<p style="color:var(--text-muted)">Cargando…</p>';
  sub.textContent = S.clienteNombre || '';
  openModal('modal-canje');
  S._recompensas = undefined;                       // datos frescos al abrir
  if (S._saldoPuntos) delete S._saldoPuntos[S.clienteId];
  const [recs, saldo, cfg] = await Promise.all([_recompensasDisponibles(), _saldoPuntosCliente(S.clienteId), _puntosCfgVentas()]);
  if (saldo === null) { lista.innerHTML = '<p style="color:var(--danger,#dc2626)">No se pudo consultar el saldo de puntos.</p>'; return; }
  const minimo = Number(cfg?.minimo_canje || 0);
  sub.textContent = `${S.clienteNombre || 'Cliente'} — saldo: ${_nPts(saldo)} puntos`;
  if (!recs.length) { lista.innerHTML = '<p style="color:var(--text-muted)">No hay recompensas disponibles por ahora.</p>'; return; }
  lista.innerHTML = recs.map(r => {
    let nota = '', puede = true;
    if (saldo < minimo) { puede = false; nota = `Se necesitan al menos ${_nPts(minimo)} puntos para canjear`; }
    else if (saldo < r.costo_puntos) { puede = false; nota = `Faltan ${_nPts(r.costo_puntos - saldo)} puntos`; }
    return `<div class="cj-item ${puede ? '' : 'cj-off'}">
      <div>
        <div class="cj-nombre">${esc(r.nombre)}</div>
        <div class="cj-desc">${esc(describirRecompensaVenta(r))}</div>
        <div class="cj-costo">${_nPts(r.costo_puntos)} puntos</div>
        ${nota ? `<div class="cj-faltan">${esc(nota)}</div>` : ''}
      </div>
      ${puede ? `<button type="button" class="cj-btn-ok" onclick="aplicarCanje('${r.id}')">Canjear</button>` : ''}
    </div>`;
  }).join('');
}

async function aplicarCanje(recId) {
  const rec = (S._recompensas || []).find(r => r.id === recId);
  if (!rec || !S.clienteId) return;
  const saldo = await _saldoPuntosCliente(S.clienteId);
  if (saldo === null || saldo < rec.costo_puntos) { showToast('El cliente no tiene puntos suficientes.', 'error'); return; }
  if (rec.tipo === 'producto_gratis') {
    // El regalo entra al carrito como cualquier producto (con su stock y precio).
    await agregarAlCarritoConPrecio(rec.producto_id, 'producto', null);
    if (!S.carrito.some(i => i.id === rec.producto_id)) { showToast('No se pudo agregar el producto regalado (¿sin stock?).', 'error'); return; }
  }
  S.canje = { id: rec.id, nombre: rec.nombre, tipo: rec.tipo, valor: rec.valor, producto_id: rec.producto_id, costo: rec.costo_puntos, clienteId: S.clienteId };
  closeModal('modal-canje');
  calcularResumen();
}

function quitarCanje() {
  const eraRegalo = S.canje && S.canje.tipo === 'producto_gratis';
  S.canje = null;
  calcularResumen();
  if (eraRegalo) showToast('Canje quitado. Si se agregó un producto regalado, quítalo del carrito.', 'warning');
}

function calcularResumen() {
  const subtotal  = round2(S.carrito.reduce((s,i) => s+i.cantidad*i.precio, 0));
  const descuentoManual = round2(S.carrito.reduce((s,i) => s+i.descuento, 0));
  // Promociones: se calculan aparte (nunca tocan item.descuento, el
  // campo que el usuario edita a mano) y se suman al mismo total de
  // descuento que ya existía — mismo lugar de siempre, sin inventar
  // una columna ni un concepto nuevo en la venta.
  const resultadoPromos = calcularDescuentosPromociones(S.carrito, S.promociones);
  const descuentoPromociones = resultadoPromos.total;
  // Descuento general de la factura: se calcula sobre lo que queda después de los
  // descuentos por producto y las promociones. Nunca puede pasar de esa base (ni del tope
  // configurado), así el total jamás queda negativo ni se descuenta dos veces lo mismo.
  const baseGeneral = Math.max(round2(subtotal - round2(descuentoManual + descuentoPromociones)), 0);
  let descuentoGeneral = 0, descuentoGeneralTopado = false;
  if (S.descGeneral) {
    const dgCfg = descuentoGeneralConfig();
    const maxPct = dgCfg.permitido ? dgCfg.maxPct : 0;
    const v = Math.max(Number(S.descGeneral.valor) || 0, 0);
    const bruto = S.descGeneral.modo === 'porcentaje' ? round2(baseGeneral * Math.min(v, 100) / 100) : round2(v);
    const tope = round2(baseGeneral * maxPct / 100);
    if (!dgCfg.permitido || !(bruto > 0)) {
      S.descGeneral = null;                      // sin permiso o sin valor: no se aplica nada
    } else if (S.descGeneral.modo === 'monto' && bruto > baseGeneral + 0.004) {
      // Un monto fijo que ya no cabe en la factura (se quitaron productos): NO se recorta hasta
      // dejarla en cero en silencio; se quita y se avisa para que la persona lo vuelva a poner.
      S.descGeneral = null;
      showToast('El descuento general se quitó porque ya no cabe en la factura. Vuelve a aplicarlo si lo necesitas.', 'warning');
    } else {
      if (S.descGeneral.modo === 'porcentaje') S.descGeneral.valor = Math.min(v, 100, maxPct);   // lo guardado = lo realmente aplicado
      descuentoGeneral = Math.min(bruto, baseGeneral, tope);
      descuentoGeneralTopado = bruto > descuentoGeneral + 0.004;
      if (!(descuentoGeneral > 0)) { descuentoGeneral = 0; S.descGeneral = null; }
    }
  }
  const descuentoBase = round2(descuentoManual + descuentoPromociones + descuentoGeneral);
  // Canje de puntos: se suma al mismo descuento. Si ya no aplica (cambio de
  // cliente, se quito el producto regalado, o el descuento es 0), se quita solo.
  let descuentoPuntos = 0;
  if (S.canje) {
    if (S.canje.clienteId !== S.clienteId) { S.canje = null; }
    else {
      descuentoPuntos = calcularDescuentoCanje(S.canje, Math.max(subtotal - descuentoBase, 0));
      if (!(descuentoPuntos > 0)) { const nom = S.canje.nombre; S.canje = null; descuentoPuntos = 0; showToast(`El canje "${nom}" ya no aplica a esta venta y se quitó.`, 'warning'); }
    }
  }
  // Certificado de regalo cobrado como venta o de cortesía: se usa como DESCUENTO
  // (la venta ya se contó al emitirlo, o es un regalo). Ver certificados-venta.js.
  let descuentoCert = 0;
  if (S.certificado && S.certificado.modo !== 'anticipo') {
    descuentoCert = round2(Math.min(Number(S.certificado.saldo) || 0, Math.max(subtotal - descuentoBase - descuentoPuntos, 0)));
  }
  const descuento = round2(descuentoBase + descuentoPuntos + descuentoCert);
  const baseImponible = Math.max(subtotal - descuento, 0);
  let ivaMonto = S.ivaActivo ? round2(baseImponible * (S.ivaPorcentaje/100)) : 0;
  // Costa Rica: si la persona eligió tarifas distintas por producto, el IVA se suma línea por línea. Si no hay tarifas distintas,
  // se queda EXACTAMENTE el cálculo de arriba (el de siempre).
  let ivaLineas = null, ivaEfectivo = null;
  if (S.ivaActivo && S.ivaModo === 'lineas' && crIva()) {
    const rl = window.N360IvaLineas.calcular(S.carrito.map(i => ({ bruto: round2(i.cantidad*i.precio), descLinea: i.descuento || 0, tarifa: tarifaLineaIva(i) })), baseImponible, S.ivaPorcentaje);
    if (rl.mixto) { ivaMonto = rl.iva; ivaLineas = rl.lineas; ivaEfectivo = rl.efectivo; }
  }
  const otros = (S.otrosImpuestos || []).map(o => ({ id: o.id, nombre: o.nombre, porcentaje: Number(o.porcentaje)||0, monto: round2(baseImponible * ((Number(o.porcentaje)||0)/100)) })).filter(o => o.monto > 0);
  const otrosMonto = round2(otros.reduce((a,o) => a + o.monto, 0));
  const impuestos = round2(ivaMonto + otrosMonto);   // IVA + otros: es lo que se separa de Caja y va a Impuestos
  const total     = round2(subtotal - descuento + impuestos);
  // Retención de IR que me hace el cliente: NO cambia el total, solo lo que cobro.
  const retencionIr = S.retIr.activo ? round2(baseImponible * ((Number(S.retIr.porcentaje)||0)/100)) : 0;
  const retencionPct = retencionIr > 0 ? Number(S.retIr.porcentaje) : 0;
  // Certificado de regalo cobrado por adelantado: paga parte (o todo) de lo que se cobra;
  // ese dinero ya entró a Caja cuando se vendió el certificado.
  const cobrarSinCert = round2(total - retencionIr);
  const certPago = (S.certificado && S.certificado.modo === 'anticipo')
    ? round2(Math.min(Number(S.certificado.saldo) || 0, Math.max(cobrarSinCert, 0))) : 0;
  const cobrar = round2(cobrarSinCert - certPago);
  const ganancia  = round2(S.carrito.reduce((s,i) => s+i.ganancia, 0)) - descuentoPromociones - descuentoGeneral - descuentoPuntos - descuentoCert;
  const costoTotal= round2(S.carrito.reduce((s,i) => s+i.cantidad*i.costo, 0));

  // Guardar en estado para confirmar
  S._resumen = { subtotal, descuento, impuestos, ivaMonto, ivaLineas, ivaEfectivo, otros, total, retencionIr, retencionPct, cobrar, ganancia, costoTotal, descuentoPromociones, descuentoPuntos, descuentoGeneral, descuentoGeneralTopado, baseGeneral, promocionesAplicadas: resultadoPromos.detalle,
                 descuentoCert, certPago, certAplicado: round2(descuentoCert + certPago) };
  if (window.N360CertVenta) { try { N360CertVenta.pintar(); } catch (_) {} }
  if (window.N360Vuelto) N360Vuelto.refrescar('nv');

  // Aviso visual de promociones aplicadas — se inserta junto al
  // resumen si el contenedor existe; si no existe en el HTML, esto
  // simplemente no hace nada (no rompe nada si el elemento falta).
  const avisoPromo = document.getElementById('res-promociones-aviso');
  if (avisoPromo) {
    avisoPromo.innerHTML = resultadoPromos.detalle.length
      ? resultadoPromos.detalle.map(d => `<div style="font-size:12px;color:var(--success);font-weight:600">🎉 ${esc(d.nombre)}: -${fmt(d.monto)}</div>`).join('')
      : '';
  }

  // Preview de items
  const preview = document.getElementById('resumen-items-preview');
  if (preview && S.carrito.length) {
    preview.innerHTML = `
      <table class="carrito-tabla" style="font-size:12.5px">
        <thead><tr><th>Ítem</th><th>Tipo</th><th>Qty</th><th>Precio</th><th>Subtotal</th></tr></thead>
        <tbody>${S.carrito.map(i => `
          <tr>
            <td style="font-weight:500">${esc(i.nombre)}${i.sku && String(i.sku).trim() && String(i.sku).trim() !== '-' ? `<div style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted);font-weight:400">Código: ${esc(i.sku)}</div>` : ''}</td>
            <td><span class="tipo-item-badge ${i.tipo==='producto'?'badge-prod':'badge-serv'}">${i.tipo}</span></td>
            <td>${cantTicket(i)}</td>
            <td>${fmt(precioTicket(i))}</td>
            <td style="font-weight:700">${fmt(i.subtotal)}</td>
          </tr>`).join('')}
        </tbody>
      </table>`;
  }

  const lbl = document.getElementById('res-impuestos-label');
  if (lbl) {
    const partesLbl = [];
    if (S.ivaActivo) partesLbl.push(ivaEfectivo != null ? `IVA por producto ${ivaEfectivo}%` : `IVA ${S.ivaPorcentaje}%`);
    otros.forEach(o => partesLbl.push(`${o.nombre} ${o.porcentaje}%`));
    lbl.textContent = partesLbl.length ? `Impuestos (${partesLbl.join(' + ')})` : 'Impuestos';
  }
  renderOtrosImpuestos();

  actualizarBotonIvaCR();
  { const inpIva = document.getElementById('iva-porcentaje'); if (inpIva) { const porProd = S.ivaActivo && S.ivaModo === 'lineas' && crIva(); inpIva.disabled = !S.ivaActivo || porProd; if (porProd && ivaEfectivo != null) inpIva.value = ivaEfectivo; } }
  setEl2('res-subtotal',  fmt(subtotal));
  setEl2('res-descuento', descuento>0 ? `-${fmt(descuento)}` : fmt(0));
  pintarDescuentoGeneral();
  setEl2('res-impuestos', fmt(impuestos));
  setEl2('res-total',     fmt(total));
  const rowRet = document.getElementById('res-ret-row');
  if (rowRet) rowRet.style.display = retencionIr > 0 ? '' : 'none';
  const rowRet2 = document.getElementById('res-ret-row2'); if (rowRet2) rowRet2.style.display = retencionIr > 0 ? '' : 'none';
  setEl2('res-ret', '-' + fmt(retencionIr));
  setEl2('res-cobrar', fmt(cobrar));
  setEl2('res-ganancia',  fmt(ganancia));
  actualizarPuntosEstimados();
}

/* ============================================================
   DESCUENTO GENERAL DE LA FACTURA
   ------------------------------------------------------------
   Un descuento al total (en % o en monto) además de los descuentos
   por producto. Se suma al MISMO "descuento" de la venta (junto con
   promociones, puntos y certificados), así Caja, impuestos,
   devoluciones, anulaciones y contabilidad leen lo mismo de siempre.
   Candados: nunca más que la base ni que el tope configurado, se
   recalcula con cada cambio del carrito, se vuelve a calcular justo
   antes de guardar, y la base de datos valida que los montos cuadren.
   ============================================================ */
function descuentoGeneralConfig() {
  try { if (window.N360VentasConfig && N360VentasConfig.descuentoGeneral) return N360VentasConfig.descuentoGeneral(); } catch (_) {}
  return { permitido: true, maxPct: 100 };
}

function pintarDescuentoGeneral() {
  const box = document.getElementById('res-dg');
  if (!box) return;
  const cfg = descuentoGeneralConfig();
  const r = S._resumen || {};
  const hay = (r.descuentoGeneral || 0) > 0;
  if (!cfg.permitido && !hay) { box.innerHTML = ''; return; }
  if (!S.carrito.length) { box.innerHTML = ''; return; }
  if (hay) {
    const g = S.descGeneral || {};
    const detalle = g.modo === 'porcentaje' ? `${Number(g.valor) || 0}%` : 'monto fijo';
    box.innerHTML = `<div class="resumen-row" style="align-items:center">
        <span class="label">Descuento general <span style="color:var(--text-muted);font-weight:400">(${esc(detalle)}${g.motivo ? ' · ' + esc(g.motivo) : ''})</span></span>
        <span class="value" style="color:var(--warning)">-${fmt(r.descuentoGeneral)}</span>
      </div>
      ${r.descuentoGeneralTopado ? `<div style="font-size:12px;color:var(--danger);margin:-4px 0 6px">Se limitó al máximo permitido.</div>` : ''}
      <div style="display:flex;gap:8px;margin:-2px 0 8px">
        <button type="button" class="btn-ghost btn-sm" onclick="abrirDescuentoGeneral()">Cambiar</button>
        <button type="button" class="btn-ghost btn-sm" onclick="quitarDescuentoGeneral()">Quitar</button>
      </div>`;
  } else {
    box.innerHTML = `<div style="margin:2px 0 10px"><button type="button" class="btn-ghost btn-sm" onclick="abrirDescuentoGeneral()">🏷️ Descuento general</button></div>`;
  }
}

function quitarDescuentoGeneral() {
  S.descGeneral = null;
  calcularResumen();
}

function abrirDescuentoGeneral() {
  const cfg = descuentoGeneralConfig();
  if (!cfg.permitido) { showToast('No tienes permiso para aplicar descuento general', 'error'); return; }
  if (!S.carrito.length) { showToast('Agrega productos antes de aplicar un descuento', 'warning'); return; }
  const prev = S.descGeneral || { modo: 'porcentaje', valor: '', motivo: '' };
  document.getElementById('dg-overlay')?.remove();
  const o = document.createElement('div');
  o.id = 'dg-overlay';
  o.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(15,18,30,.55);display:flex;align-items:center;justify-content:center;padding:16px';
  o.innerHTML = `<div style="background:var(--bg-surface,#fff);color:var(--text-primary,#111);width:100%;max-width:400px;border-radius:16px;box-shadow:0 24px 60px rgba(0,0,0,.35);padding:18px" role="dialog" aria-modal="true">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <strong style="font-size:16px">🏷️ Descuento general</strong>
      <button type="button" id="dg-x" style="border:none;background:none;font-size:20px;cursor:pointer;color:inherit" aria-label="Cerrar">✕</button>
    </div>
    <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px">Se aplica al total de la factura, después de los descuentos por producto.</div>
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px">
      <button type="button" id="dg-modo" style="flex:none;width:44px;height:44px;border-radius:10px;border:1px solid var(--border);background:var(--bg-hover,#f0f0f5);cursor:pointer;font-weight:700;color:inherit"></button>
      <input type="number" id="dg-valor" min="0" step="0.01" inputmode="decimal" style="flex:1;min-height:44px;padding:8px 12px;border:1px solid var(--border);border-radius:10px;font-size:16px;background:var(--bg-surface,#fff);color:inherit">
    </div>
    <input type="text" id="dg-motivo" maxlength="80" placeholder="Motivo (opcional): cliente frecuente, pago de contado…" style="width:100%;min-height:40px;padding:8px 12px;border:1px solid var(--border);border-radius:10px;font-size:14px;margin-bottom:12px;background:var(--bg-surface,#fff);color:inherit">
    <div id="dg-vista" style="padding:10px 12px;background:var(--bg-app,#f5f5fa);border-radius:10px;font-size:13px;line-height:1.7;margin-bottom:8px"></div>
    <div id="dg-error" style="color:var(--danger);font-size:12.5px;min-height:18px;margin-bottom:6px"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button" class="btn-secondary" id="dg-cancelar">Cancelar</button>
      <button type="button" class="btn-primary" id="dg-aplicar">Aplicar</button>
    </div>
  </div>`;
  document.body.appendChild(o);
  let modo = prev.modo === 'monto' ? 'monto' : 'porcentaje';
  const $v = o.querySelector('#dg-valor'), $m = o.querySelector('#dg-modo');
  $v.value = prev.valor === '' ? '' : String(prev.valor);
  o.querySelector('#dg-motivo').value = prev.motivo || '';
  const r0 = S._resumen || {};
  // Base sobre la que se calcula (sin contar el descuento general que ya tenía puesto)
  const sub = Number(r0.subtotal) || 0;
  const conOtros = Math.max(sub - (Number(r0.descuento) || 0) + (Number(r0.descuentoGeneral) || 0) - (Number(r0.descuentoPuntos) || 0) - (Number(r0.descuentoCert) || 0), 0);
  const base = Number(r0.baseGeneral) > 0 ? Number(r0.baseGeneral) : round2(conOtros);
  const calcular = () => {
    const v = Math.max(parseFloat($v.value) || 0, 0);
    const bruto = modo === 'porcentaje' ? round2(base * Math.min(v, 100) / 100) : round2(v);
    const tope = round2(base * cfg.maxPct / 100);
    let err = '';
    if (modo === 'porcentaje' && v > cfg.maxPct) err = `El máximo permitido es ${cfg.maxPct}%.`;
    else if (modo === 'monto' && bruto > tope + 0.004) err = `El máximo permitido es ${fmt(tope)}.`;
    else if (bruto > base + 0.004) err = `No puede pasar de ${fmt(base)}.`;
    return { v, desc: Math.min(bruto, base, tope), err };
  };
  const pintar = () => {
    $m.textContent = modo === 'porcentaje' ? '%' : 'C$';
    $m.title = modo === 'porcentaje' ? 'Cambiar a monto' : 'Cambiar a porcentaje';
    $v.placeholder = modo === 'porcentaje' ? '0 %' : '0.00';
    const c = calcular();
    const nuevoDesc = round2((Number(r0.descuento) || 0) - (Number(r0.descuentoGeneral) || 0) + c.desc);
    o.querySelector('#dg-vista').innerHTML = `<div style="display:flex;justify-content:space-between"><span>Base</span><span>${fmt(base)}</span></div>
      <div style="display:flex;justify-content:space-between"><span>Descuento general</span><b style="color:var(--warning)">-${fmt(c.desc)}</b></div>
      <div style="display:flex;justify-content:space-between"><span>Descuento total de la factura</span><span>-${fmt(nuevoDesc)}</span></div>`;
    o.querySelector('#dg-error').textContent = c.err;
  };
  $m.onclick = () => { modo = modo === 'porcentaje' ? 'monto' : 'porcentaje'; $v.value = ''; pintar(); };
  $v.oninput = pintar;
  const cerrar = () => { o.remove(); document.removeEventListener('keydown', esc2); };
  const esc2 = (e) => { if (e.key === 'Escape') cerrar(); };
  document.addEventListener('keydown', esc2);
  o.addEventListener('mousedown', (e) => { if (e.target === o) cerrar(); });
  o.querySelector('#dg-x').onclick = cerrar; o.querySelector('#dg-cancelar').onclick = cerrar;
  o.querySelector('#dg-aplicar').onclick = async () => {
    const c = calcular();
    if (c.err) { o.querySelector('#dg-error').textContent = c.err; return; }
    if (!(c.v > 0) || !(c.desc > 0)) { o.querySelector('#dg-error').textContent = 'Escribe un descuento mayor que cero (o usa "Quitar").'; return; }
    // Descuentos grandes (la mitad o más de la factura): se pide confirmar para evitar un error de dedo.
    if (base > 0 && c.desc >= base * 0.5 && !confirm(`El descuento es de ${fmt(c.desc)} (${Math.round(c.desc / base * 100)}% de la factura). ¿Confirmas?`)) return;
    let motivoDg = (o.querySelector('#dg-motivo').value || '').trim().slice(0, 80);
    // Plan Empresa: si el dueño lo configuró, un descuento grande necesita el visto bueno de un administrador.
    if (window.N360Aprob) {
      const pct = base > 0 ? Math.round(c.desc / base * 10000) / 100 : 0;
      const ap = await N360Aprob.revisar(sb, 'descuento', { pct, monto: c.desc, resumen: `Descuento de ${pct}% (${fmt(c.desc)}) en una venta de ${fmt(base)}${motivoDg ? ' · ' + motivoDg : ''}`, detalle: { pct, monto: c.desc, base } });
      if (!ap.ok) return;
      if (ap.por) motivoDg = ((motivoDg ? motivoDg + ' · ' : '') + N360Aprob.nota(ap)).slice(0, 120);
    }
    S.descGeneral = { modo, valor: c.v, motivo: motivoDg };
    cerrar();
    calcularResumen();
  };
  pintar();
  setTimeout(() => $v.focus(), 50);
}

function setEl2(id, val) {
  const el = document.getElementById(id); if (el) el.textContent = val;
}

/* ============================================================
   PASO 5 — MÉTODO DE PAGO
   ============================================================ */
function renderMetodosPagoModal() {
  const grid = document.getElementById('metodos-grid');
  if (!grid) return;
  if (window.N360CertVenta) { try { N360CertVenta.pintar(); } catch (_) {} }

  const iconos = {
    'Efectivo':'💵', 'Transferencia':'🏦', 'Tarjeta':'💳',
    'PayPal':'🅿️', 'Cheque':'📄', 'Débito':'💳'
  };

  if (!S.metodosPago.length) {
    grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:20px;color:var(--text-muted)">
      Sin métodos de pago configurados. Configúralos en Caja.
    </div>`;
    return;
  }

  grid.innerHTML = S.metodosPago.map(m => {
    const icon = iconos[m.nombre] || '💰';
    return `
    <div class="metodo-card ${S.metodoPagoId===m.id ? 'selected' : ''}"
      onclick="seleccionarMetodoPago('${m.id}','${esc(m.nombre)}')">
      <span class="mc-icon">${icon}</span>
      <span class="mc-name">${esc(m.nombre)}</span>
    </div>`;
  }).join('') + `
    <div class="metodo-card ${S.metodoPagoId==='separado' ? 'selected' : ''}" onclick="seleccionarPagoSeparado()">
      <span class="mc-icon">🔀</span>
      <span class="mc-name">Pago separado</span>
    </div>` + (S.empresaConfig?.usa_modulo_fiados === true ? `
    <div class="metodo-card ${S.metodoPagoId==='fiado' ? 'selected' : ''}" onclick="seleccionarFiado()" title="El cliente se lleva lo comprado y paga después">
      <span class="mc-icon">📒</span>
      <span class="mc-name">Fiado</span>
    </div>` : '') + ((window.N360CreditoVentas && N360CreditoVentas.disponible() && !S._motorClinica) ? `
    <div class="metodo-card" onclick="N360CreditoVentas.desdeCarrito()" title="El cliente paga en cuotas o en una fecha: se abre el formulario de Créditos con estos productos">
      <span class="mc-icon">💳</span>
      <span class="mc-name">A crédito</span>
    </div>` : '');
  if (window.N360Vuelto) N360Vuelto.refrescar('nv');   // "¿Con cuánto paga?" (solo Efectivo)
}

/* Fiados: la venta se registra, pero el dinero NO entra a Caja hasta que el cliente pague
   (eso se cobra desde el módulo Fiados). Solo existe si el módulo de Fiados está activo. */
function seleccionarFiado() {
  if (S.certificado) { showToast('Una venta pagada con certificado de regalo no puede ir fiada. Quita el certificado primero.', 'warning'); return; }
  S.metodoPagoId = 'fiado';
  S.metodoPagoNombre = 'Fiado';
  S.bancoElegidoId = null; S.bancoElegidoNombre = null;
  document.getElementById('metodo-pago-id-selected').value = 'fiado';
  document.getElementById('metodo-pago-nombre-selected').value = 'Fiado';
  const w1 = document.getElementById('banco-elegir-wrap'); if (w1) w1.style.display = 'none';
  const w2 = document.getElementById('banco-elegido-wrap'); if (w2) w2.style.display = 'none';
  const err = document.getElementById('metodo-error'); if (err) err.style.display = 'none';
  renderMetodosPagoModal();
  if (S.clienteOpcion === 'final') showToast('Para fiar, vuelve al primer paso y elige o crea un cliente', 'warning');
}

function seleccionarMetodoPago(id, nombre) {
  S.metodoPagoId   = id;
  S.metodoPagoNombre = nombre;
  document.getElementById('metodo-pago-id-selected').value   = id;
  document.getElementById('metodo-pago-nombre-selected').value = nombre;
  const err = document.getElementById('metodo-error');
  if (err) err.style.display = 'none';
  renderMetodosPagoModal();
  mostrarSelectorBanco(nombre);
}

/* ============================================================
   PAGO SEPARADO — dividir el cobro entre varios métodos a la vez
   (ej. mitad efectivo, mitad tarjeta). Reutiliza la MISMA
   infraestructura de bancos ya existente, una por cada línea.
   ============================================================ */
async function seleccionarPagoSeparado() {
  S.metodoPagoId = 'separado';
  S.metodoPagoNombre = 'Pago separado';
  document.getElementById('metodo-pago-id-selected').value = 'separado';
  document.getElementById('metodo-pago-nombre-selected').value = 'Pago separado';
  document.getElementById('banco-elegir-wrap').style.display = 'none';
  document.getElementById('banco-elegido-wrap').style.display = 'none';
  const err = document.getElementById('metodo-error');
  if (err) err.style.display = 'none';

  // Una línea por cada método configurado, empezando en 0.
  S.pagoSeparadoLineas = S.metodosPago.map(m => ({
    metodoId: m.id, metodoNombre: m.nombre, monto: 0, bancoId: null, bancoNombre: null, montoBancoConvertido: null,
  }));

  renderMetodosPagoModal();
  document.getElementById('metodos-grid').style.display = 'none';
  document.getElementById('pago-separado-wrap').style.display = '';
  await renderLineasPagoSeparado();
}

function cancelarPagoSeparado() {
  S.metodoPagoId = null; S.metodoPagoNombre = null;
  S.pagoSeparadoLineas = [];
  document.getElementById('metodo-pago-id-selected').value = '';
  document.getElementById('metodo-pago-nombre-selected').value = '';
  document.getElementById('pago-separado-wrap').style.display = 'none';
  document.getElementById('metodos-grid').style.display = '';
  renderMetodosPagoModal();
}

/* 💱 Pago dividido: cada línea puede escribirse en la otra moneda
   (córdobas si la cuenta es en dólares, y al revés). Solo ayuda a escribir:
   la línea guarda su monto en la moneda de la cuenta, igual que siempre. */
function _psConfigMoneda() { return { moneda: S.empresaConfig?.moneda, tasa: S.empresaConfig?.tasa_cambio_usd }; }
// Monto en la moneda del banco de la línea, siempre con el monto ACTUAL de la
// línea (antes se quedaba el calculado al elegir el banco). Si la línea se
// escribió con 💱 en la moneda de ese banco, el banco recibe el monto exacto.
function _psMontoBanco(linea) {
  if (!linea.bancoId) return null;
  const base = S.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  const mb = linea.bancoMoneda || 'NIO';
  if (mb === base) return null;
  if (linea.otra && linea.otra.moneda === mb && Math.abs(linea.otra.base - linea.monto) < 0.005) return linea.otra.monto;
  const tasa = Number(S.empresaConfig?.tasa_cambio_usd || 0);
  return tasa ? convertirMonedaExacta(linea.monto, base, tasa) : null;
}
function _psNota(linea) {
  const o = linea.otra; if (!o || !(Math.abs(o.base - linea.monto) < 0.005)) return '';
  const f = n => Number(n).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fT = n => Number(n).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 4 });   // la tasa completa (36.6243), no redondeada
  return `${linea.metodoNombre}: pagó ${o.moneda === 'USD' ? 'USD' : 'C$'} ${f(o.monto)} (tasa C$ ${fT(o.tasa)})`;
}
function _psAdjuntarMoneda(prefijo, lineas, alCambiar) {
  if (!window.N360MonedaAlterna) return;
  lineas.forEach((linea, i) => {
    const input = document.getElementById(`${prefijo}ps-monto-${i}`);
    const cont = document.getElementById(`${prefijo}ps-ma-${i}`);
    if (!input || !cont) return;
    N360MonedaAlterna.adjuntar(input, _psConfigMoneda, { compacto: true, contenedor: cont });
    if (linea.otra && linea.otra.monto > 0) N360MonedaAlterna.restaurar(input, linea.otra.monto);
  });
}

// Otra línea con un método que ya está (p. ej. dos transferencias a bancos distintos, o una parte
// en dólares y otra en córdobas). Cada línea sigue siendo un movimiento de Caja con su banco, como siempre.
function _psControlAgregar(cont, prefijo) {
  const lineas = prefijo === 'vr-' ? VR.pagoSeparadoLineas : S.pagoSeparadoLineas;
  const div = document.createElement('div');
  div.style.cssText = 'padding:10px 0 2px';
  div.innerHTML = `<select id="${prefijo}ps-agregar" aria-label="Agregar otra línea de pago" style="width:100%">
    <option value="">＋ Agregar otra línea (otro banco)…</option>
    ${(S.metodosPago || []).map(m => `<option value="${esc(m.id)}">${esc(m.nombre)}</option>`).join('')}</select>`;
  cont.appendChild(div);
  div.querySelector('select').addEventListener('change', e => {
    const m = (S.metodosPago || []).find(x => x.id === e.target.value); if (!m) return;
    lineas.push({ metodoId: m.id, metodoNombre: m.nombre, monto: 0, bancoId: null, bancoNombre: null, montoBancoConvertido: null, extra: true });
    (prefijo === 'vr-' ? renderLineasPagoSeparadoVR : renderLineasPagoSeparado)();
  });
}
function quitarLineaPagoSeparado(prefijo, idx) {
  const lineas = prefijo === 'vr-' ? VR.pagoSeparadoLineas : S.pagoSeparadoLineas;
  if (!lineas[idx] || !lineas[idx].extra) return;
  lineas.splice(idx, 1);
  (prefijo === 'vr-' ? renderLineasPagoSeparadoVR : renderLineasPagoSeparado)();
}
window.quitarLineaPagoSeparado = quitarLineaPagoSeparado;

async function renderLineasPagoSeparado() {
  const cont = document.getElementById('pago-separado-lineas');
  if (!cont || !S.pagoSeparadoLineas) return;
  const bancos = await cargarBancosDisponibles();
  const iconos = { 'Efectivo':'💵', 'Transferencia':'🏦', 'Tarjeta':'💳', 'PayPal':'🅿️', 'Cheque':'📄', 'Débito':'💳' };

  // El wrapper del selector de banco SIEMPRE se dibuja (solo se
  // muestra u oculta con CSS después) -- así el input de monto nunca
  // se destruye ni pierde el foco mientras el usuario escribe, sin
  // importar qué tan rápido teclee.
  cont.innerHTML = S.pagoSeparadoLineas.map((linea, i) => {
    const necesitaBanco = /tarjeta|transferencia/.test(linea.metodoNombre.toLowerCase());
    const icon = iconos[linea.metodoNombre] || '💰';
    const mostrarAhora = necesitaBanco && linea.monto > 0 && bancos.length > 0;
    return `
      <div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--border)">
        <span style="font-size:18px">${icon}</span>
        <span style="flex:1;font-size:13px;font-weight:600">${esc(linea.metodoNombre)}</span>
        <input type="number" id="ps-monto-${i}" min="0" step="0.01" value="${linea.monto || ''}" placeholder="0.00"
          style="width:110px;text-align:right" oninput="actualizarMontoPagoSeparado(${i}, this.value)"/>
        ${linea.extra ? `<button type="button" class="btn-icon" title="Quitar esta línea" aria-label="Quitar esta línea" style="width:24px;height:24px;display:inline-flex" onclick="quitarLineaPagoSeparado('', ${i})">✕</button>` : ''}
      </div>
      <div id="ps-ma-${i}" style="padding:0 0 4px 28px"></div>
      <div id="pago-separado-banco-wrap-${i}" style="padding:6px 0 10px 28px;display:${mostrarAhora ? '' : 'none'}">
        ${linea.bancoId
          ? `<span style="font-size:12px;color:var(--success);font-weight:600">🏦 Entra a: ${esc(linea.bancoNombre)}</span> <button type="button" class="btn-icon" style="width:20px;height:20px;display:inline-flex" onclick="quitarBancoLineaSeparada(${i})">✕</button>`
          : `<div style="display:flex;gap:6px;flex-wrap:wrap">${bancos.map(b => `<button type="button" class="metodo-card" style="padding:6px 10px;font-size:11.5px" onclick="elegirBancoLineaSeparada(${i},'${b.id}','${esc(b.nombre)}','${b.moneda||'NIO'}')">🏦 ${esc(b.nombre)}</button>`).join('')}</div>`}
      </div>
    `;
  }).join('');

  _psAdjuntarMoneda('', S.pagoSeparadoLineas);
  _psControlAgregar(cont, '');
  renderResumenPagoSeparado();
}

function actualizarMontoPagoSeparado(idx, valor) {
  const linea = S.pagoSeparadoLineas[idx];
  const n = parseFloat(valor);
  linea.monto = isNaN(n) ? 0 : Math.max(0, n);
  linea.otra = window.N360MonedaAlterna ? N360MonedaAlterna.estado('ps-monto-' + idx) : null;
  if (linea.bancoId) linea.montoBancoConvertido = _psMontoBanco(linea);

  // Nunca se reconstruye nada mientras se escribe -- solo se
  // muestra/oculta el bloque de banco con CSS directo (instantáneo,
  // sin esperar nada, sin tocar el input en absoluto).
  const necesitaBanco = /tarjeta|transferencia/.test(linea.metodoNombre.toLowerCase());
  const wrap = document.getElementById(`pago-separado-banco-wrap-${idx}`);
  if (wrap) {
    const debeVerse = necesitaBanco && linea.monto > 0 && (_bancosCache?.length > 0);
    wrap.style.display = debeVerse ? '' : 'none';
  }
  renderResumenPagoSeparado();
}

function elegirBancoLineaSeparada(idx, bancoId, bancoNombre, monedaBanco) {
  const linea = S.pagoSeparadoLineas[idx];
  linea.bancoId = bancoId; linea.bancoNombre = bancoNombre; linea.bancoMoneda = monedaBanco || 'NIO';
  linea.montoBancoConvertido = _psMontoBanco(linea);
  renderLineasPagoSeparado();
}
function quitarBancoLineaSeparada(idx) {
  S.pagoSeparadoLineas[idx].bancoId = null;
  S.pagoSeparadoLineas[idx].bancoNombre = null;
  S.pagoSeparadoLineas[idx].montoBancoConvertido = null;
  S.pagoSeparadoLineas[idx].bancoMoneda = null;
  renderLineasPagoSeparado();
}

function renderResumenPagoSeparado() {
  const el = document.getElementById('pago-separado-resumen');
  if (!el) return;
  const total = S._resumen?.cobrar ?? S._resumen?.total ?? 0;
  const suma = round2((S.pagoSeparadoLineas||[]).reduce((s,l) => s + (Number(l.monto)||0), 0));
  const diferencia = round2(total - suma);

  if (Math.abs(diferencia) < 0.01) {
    el.style.background = 'var(--success-soft)'; el.style.color = 'var(--success)';
    el.innerHTML = `✅ Cuadra exacto — ${fmt(suma)} de ${fmt(total)}`;
  } else if (diferencia > 0) {
    el.style.background = '#fef3cd'; el.style.color = '#b45309';
    el.innerHTML = `Falta ${fmt(diferencia)} por asignar (llevas ${fmt(suma)} de ${fmt(total)})`;
  } else {
    el.style.background = 'var(--danger-soft)'; el.style.color = 'var(--danger)';
    el.innerHTML = `⚠️ Te pasaste por ${fmt(Math.abs(diferencia))} (llevas ${fmt(suma)} de ${fmt(total)})`;
  }
}

// Validación completa antes de dejar confirmar la venta -- si no es
// pago separado, no aplica (siempre pasa).
function validarPagoSeparado() {
  if (S.metodoPagoId !== 'separado') return true;
  if (S.certificado && (S._resumen?.cobrar ?? 1) <= 0) return true;   // el certificado cubre todo: no hay nada que repartir
  const total = S._resumen?.cobrar ?? S._resumen?.total ?? 0;
  const suma = round2((S.pagoSeparadoLineas||[]).reduce((s,l) => s + (Number(l.monto)||0), 0));
  if (Math.abs(total - suma) >= 0.01) {
    showToast(`El pago separado no cuadra con el total (${suma < total ? 'faltan' : 'sobran'} ${fmt(Math.abs(total-suma))})`, 'error');
    return false;
  }
  const lineasConMonto = (S.pagoSeparadoLineas||[]).filter(l => l.monto > 0);
  if (!lineasConMonto.length) {
    showToast('Asigna al menos un monto en el pago separado', 'error');
    return false;
  }
  for (const l of lineasConMonto) {
    const necesitaBanco = /tarjeta|transferencia/.test(l.metodoNombre.toLowerCase());
    if (necesitaBanco && _bancosCache?.length && !l.bancoId) {
      showToast(`Elige a qué banco entra el pago de ${l.metodoNombre}`, 'error');
      return false;
    }
  }
  return true;
}

/* ============================================================
   PASO 6 — RESUMEN FINAL
   ============================================================ */
function renderResumenFinal() {
  S.observaciones = document.getElementById('venta-observaciones')?.value || '';
  const r = S._resumen || {};
  S._totalRevisado = Number(r.total) || 0;   // el total que la persona ve antes de confirmar
  const el = document.getElementById('resumen-final-contenido');
  if (!el) return;
  el.innerHTML = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <div><strong>Cliente:</strong> ${esc(S.clienteNombre)}</div>
      <div><strong>Método:</strong> ${esc(S.metodoPagoNombre)}</div>
      <div><strong>Ítems:</strong> ${S.carrito.length}</div>
      <div><strong>Número:</strong> ${esc(!esNumeroPendiente(S.numeroVenta) ? S.numeroVenta : 'Se asigna al guardar')}</div>
    </div>
    <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)">
      <div style="display:flex;justify-content:space-between;margin-bottom:4px">
        <span>Subtotal</span><strong>${fmt(r.subtotal||0)}</strong>
      </div>
      ${(r.descuento||0)>0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px">
        <span>Descuento${(r.descuentoGeneral||0)>0 ? ` <span style="color:var(--text-muted);font-weight:400">(incluye descuento general ${fmt(r.descuentoGeneral)})</span>` : ''}</span><strong style="color:var(--warning)">-${fmt(r.descuento)}</strong>
      </div>` : ''}
      ${S.ivaActivo ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px">
        <span>IVA (${S.ivaPorcentaje}%)</span><strong>${fmt(r.ivaMonto != null ? r.ivaMonto : (r.impuestos||0))}</strong>
      </div>` : ''}
      ${(r.otros||[]).map(o => `<div style="display:flex;justify-content:space-between;margin-bottom:4px">
        <span>${esc(o.nombre)} (${o.porcentaje}%)</span><strong>${fmt(o.monto)}</strong>
      </div>`).join('')}
      <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;margin-top:8px">
        <span>TOTAL</span><strong style="color:var(--accent)">${fmt(r.total||0)}</strong>
      </div>
      ${(r.retencionIr||0)>0 && S.metodoPagoId!=='fiado' ? `<div style="display:flex;justify-content:space-between;margin-top:4px"><span>Retención IR (${r.retencionPct}%)</span><strong style="color:var(--warning)">-${fmt(r.retencionIr)}</strong></div>
      <div style="display:flex;justify-content:space-between;font-weight:700"><span>Cobrarás</span><strong>${fmt(r.cobrar)}</strong></div>` : ''}
      <div class="n360-costo" style="display:flex;justify-content:space-between;margin-top:6px">
        <span style="color:var(--success)">Ganancia estimada</span>
        <strong style="color:var(--success)">${fmt(r.ganancia||0)}</strong>
      </div>
    </div>`;
  if (window.N360CertVenta) { try { N360CertVenta.resumenFinal(); } catch (_) {} }
}

/* ============================================================
   REGISTRAR MOVIMIENTO DE IMPUESTOS (IVA acumulado)
   ============================================================ */
async function registrarMovimientoImpuesto(userId, montoIva, ventaId, numeroVenta, impuestoId, impuestoNombre) {
  if (!montoIva || montoIva <= 0) return;
  try {
    const { data: ultMov } = await sb.from('movimientos_impuestos')
      .select('saldo_resultante')
      .eq('auth_user_id', userId)
      .order('created_at', { ascending:false }).limit(1).maybeSingle();

    const saldoAnt = ultMov ? Number(ultMov.saldo_resultante) : 0;
    const saldoRes = saldoAnt + montoIva;

    await sb.from('movimientos_impuestos').insert({
      auth_user_id:     userId,
      tipo_movimiento:  'IVA_VENTA',
      concepto:         impuestoNombre ? `${impuestoNombre} de venta ${numeroVenta}` : `IVA de venta ${numeroVenta}`,
      monto:            montoIva,
      saldo_anterior:   saldoAnt,
      saldo_resultante: saldoRes,
      referencia_venta_id: ventaId,
      ...(impuestoId ? { impuesto_id: impuestoId, impuesto_nombre: impuestoNombre } : {}),
      fecha:            todayISO(),
    });
  } catch(e) {
    console.warn('No se pudo registrar el movimiento de impuestos:', e);
  }
}

/* ============================================================
   RECIBO PDF — se genera automáticamente por cada venta
   Formato tipo "ticket" (80mm), profesional y ligero.
   No participa en el guardado de la venta: si falla, la venta
   ya quedó registrada igual (solo se avisa por toast).
   ============================================================ */
function dibujarRecibo(doc, venta, items) {
  const W = 80;               // ancho del ticket (mm)
  const M = 5;                 // margen lateral (mm)
  const CX = W / 2;
  let y = 8;

  const linea = (h = 4.6) => { y += h; };
  const centrado = (txt, size = 9, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.text(String(txt), CX, y, { align: 'center' });
  };
  const filaTexto = (izq, der, size = 8, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.text(String(izq), M, y);
    if (der !== undefined && der !== null && der !== '') {
      doc.text(String(der), W - M, y, { align: 'right' });
    }
  };
  const divisor = () => {
    doc.setLineDashPattern([0.8, 0.8], 0);
    doc.line(M, y, W - M, y);
    doc.setLineDashPattern([], 0);
    linea(4.5);
  };

  const biz = venta._negocio;

  // ---- Encabezado ----
  centrado(biz.nombre || 'Mi Negocio', 11.5, true);
  linea(5.2);
  if (biz.direccion) { centrado(biz.direccion, 8); linea(4); }
  if (biz.telefono)  { centrado(`Tel: ${biz.telefono}`, 8); linea(4); }
  if (biz.ruc)       { centrado(`RUC: ${biz.ruc}`, 8); linea(4); }
  linea(1.5);
  divisor();

  centrado('RECIBO DE VENTA', 9.5, true);
  linea(5.5);
  filaTexto('No. Venta:', venta.numero_venta || '—', 8, true);
  linea();
  filaTexto('Fecha:', fmtFecha(venta.fecha) + '  ' + (venta._hora || ''), 8);
  linea();
  filaTexto('Método de pago:', venta.metodo_pago_nombre || '—', 8);
  if (atendidoComprobante(venta)) filaTexto('Atendido por:', atendidoComprobante(venta), 8);
  linea(5);
  divisor();

  // ---- Cliente ----
  // Si no hay cliente específico seleccionado en la venta, se usa el
  // texto genérico "Cliente" y se identifica con el número de venta.
  const tieneClienteEspecifico = !!venta.cliente_id;
  filaTexto('Cliente:', tieneClienteEspecifico ? (venta.cliente_nombre || 'Cliente') : 'Cliente', 8, true);
  linea();
  if (tieneClienteEspecifico && venta._clienteTelefono) {
    filaTexto('Teléfono:', venta._clienteTelefono, 8);
    linea();
  }
  filaTexto('N° Cliente:', tieneClienteEspecifico ? (venta._clienteNumero || '—') : (venta.numero_venta || '—'), 8);
  linea(5);
  divisor();

  // ---- Items ----
  filaTexto('Descripción', 'Subtotal', 8, true);
  linea(4.2);
  doc.setLineDashPattern([0.8, 0.8], 0);
  doc.line(M, y, W - M, y);
  doc.setLineDashPattern([], 0);
  linea(4.5);

  // FIX 10-nov-2026: con nombres largos el subtotal (a la derecha del nombre)
  // se montaba encima del texto. Ahora el nombre usa todo el ancho y el
  // subtotal va en el renglón de "cantidad x precio", igual que el ticket impreso.
  const mostrarSkuPdf = (typeof VR !== 'undefined') && !!VR.config?.mostrar_sku_ticket;
  (items || []).forEach(it => {
    const nombreLineas = doc.splitTextToSize(
      (it.producto_nombre || 'Ítem') + (it.escala_nombre ? ` (${it.escala_nombre})` : ''),
      W - M*2
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    nombreLineas.forEach(ln => { doc.text(ln, M, y); linea(3.9); });
    const skuIt = it.producto_sku || it.sku;
    if (mostrarSkuPdf && skuIt) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5);
      doc.text(`SKU: ${skuIt}`, M, y); linea(3.6);
      doc.setFont('helvetica', 'normal');
    }
    const cant = pedidaDe(it) ? cantTicket(it) : Number(it.cantidad).toLocaleString('es-NI', { maximumFractionDigits: 3 }) + (it.unidadAbrev ? ' ' + it.unidadAbrev : '');
    doc.setFontSize(7.8);
    const subTxt = fmt(it.subtotal);
    const anchoSub = doc.getTextWidth(subTxt);
    const izqLineas = doc.splitTextToSize(`${cant} x ${fmt(precioTicket(it))}${Number(it.descuento) > 0 ? `  (desc. ${fmt(it.descuento)})` : ''}`, W - M*2 - anchoSub - 3);
    izqLineas.forEach((ln, i) => {
      doc.text(ln, M, y);
      if (i === 0) { doc.setFont('helvetica', 'bold'); doc.text(subTxt, W - M, y, { align: 'right' }); doc.setFont('helvetica', 'normal'); }
      if (i < izqLineas.length - 1) linea(3.6);
    });
    linea(4.6);
  });

  linea(1);
  divisor();

  // ---- Totales ----
  filaTexto('Subtotal:', fmt(venta.subtotal), 8); linea();
  if (Number(venta.descuento) > 0) { filaTexto('Descuento:', '-' + fmt(venta.descuento), 8); linea(); }
  if (Number(venta.impuesto) > 0) {
    filaTexto(`Impuesto${venta.iva_porcentaje ? ` (${Number(venta.iva_porcentaje)}%)` : ''}:`, fmt(venta.impuesto), 8);
    linea();
  }
  linea(1.2);
  filaTexto('TOTAL:', fmt(venta.total), 12, true);
  linea(7);
  divisor();

  const notaCliente = (typeof observacionesParaCliente === 'function') ? observacionesParaCliente(venta.observaciones) : (venta.observaciones || '');
  if (notaCliente) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.3);
    const obsLineas = doc.splitTextToSize(`Nota: ${notaCliente}`, W - M*2);
    obsLineas.forEach(ln => { doc.text(ln, M, y); linea(3.8); });
    linea(1.5);
  }

  linea(2);
  // FIX 23-oct-2026: el recibo PDF usaba siempre "¡Gracias por su compra!"
  // fijo; ahora lleva el "Mensaje al pie del ticket" configurado (igual que
  // el ticket impreso). Si no hay mensaje, queda el de siempre.
  {
    const msgPie = String(venta._mensajePie || '').trim() || '¡Gracias por su compra!';
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
    doc.splitTextToSize(msgPie, W - M*2).forEach((ln, i) => { if (i) linea(4); centrado(ln, 8.5, true); });
  }
  linea(4.5);
  centrado((((S.empresaConfig)?.pie_pdf || '').trim() || S.empresaConfig?.nombre_comercial || S.empresaConfig?.nombre_negocio || 'Negocio360'), 6.5);
  linea(5);

  return y; // alto total usado (mm)
}

function generarPDFRecibo(venta, items) {
  if (!window.jspdf) throw new Error('jsPDF no está disponible');
  const { jsPDF } = window.jspdf;

  // Datos del negocio, tomados de la config ya cargada en el módulo
  venta._negocio = {
    nombre:    S.empresaConfig?.nombre_comercial || S.currentUser?.nombre_negocio || 'Mi Negocio',
    direccion: S.empresaConfig?.direccion || '',
    telefono:  S.empresaConfig?.telefono || S.empresaConfig?.whatsapp || '',
    ruc:       S.empresaConfig?.ruc || '',
  };
  venta._hora = new Date().toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit' });
  venta._mensajePie = (typeof VR !== 'undefined' && VR.config?.mensaje_pie_ticket) || '';

  // Unidad de medida junto a la cantidad (lb, kg...): viene del item o, si es un
  // detalle guardado, se busca por producto_id en los productos ya cargados.
  items = (items || []).map(i => {
    if (i.unidadAbrev !== undefined) return i;
    const cod = i.unidadCodigo || (S.productosCache || []).find(p => p.id === (i.producto_id || i.id))?.unidad_codigo;
    return { ...i, unidadAbrev: abrevUnidad(cod) };
  });

  // 1ª pasada (documento "borrador") solo para medir el alto necesario
  const draft = new jsPDF({ unit: 'mm', format: [80, 1000] });
  const altoUsado = dibujarRecibo(draft, venta, items);

  // 2ª pasada: documento final con el alto exacto (ticket compacto, sin espacio sobrante)
  const doc = new jsPDF({ unit: 'mm', format: [80, altoUsado + 6] });
  dibujarRecibo(doc, venta, items);
  return doc;
}

/* Descarga el recibo justo después de registrar la venta. Nunca
   interrumpe el flujo de guardado: cualquier error aquí solo se
   registra en consola y se avisa con un toast, la venta ya está guardada.
   Antes generaba SIEMPRE un ticket térmico de 80mm fijo, sin importar
   la configuración real del negocio — ahora respeta 58/76/80mm o,
   si el negocio eligió "Carta", genera el comprobante profesional real. */
// Si el negocio desactivo la descarga automatica (configuracion_venta_rapida.descargar_pdf_automatico
// = false), en vez de guardar un archivo PDF cada vez, se abre el dialogo
// de impresion del navegador directo desde el PDF generado en memoria --
// nunca se crea ningun archivo en la computadora.
function entregarPDFRecibo(doc, nombreArchivo, descargarAutomatico) {
  if (descargarAutomatico === false) {
    doc.autoPrint();
    const url = doc.output('bloburl');
    window.open(url, '_blank');
    return;
  }
  doc.save(nombreArchivo);
}

// Para el comprobante: si un item es un COMBO, agrega debajo de su
// nombre la lista de productos que incluye (solo texto, no toca
// precios ni cálculos). comprobante-carta.js no necesita ningún
// cambio porque simplemente imprime el nombre tal cual llega.
async function enriquecerItemsConCombo(items) { const r = await _enriquecerItemsConComboBase(items); return (window.N360CR && window.N360CR.conCabys) ? window.N360CR.conCabys(r) : r; }
async function _enriquecerItemsConComboBase(items) {
  const combosIds = [...new Set((items||[]).filter(it => !!it.combo_id).map(it => it.combo_id))];
  if (!combosIds.length) return items;
  try {
    const { data: cis } = await sb.from('combo_items')
      .select('combo_id, producto_id, cantidad').eq('auth_user_id', S.userId).in('combo_id', combosIds);
    const prodIds = [...new Set((cis||[]).map(ci => ci.producto_id))];
    const { data: prods } = await sb.from('productos').select('id,nombre').eq('auth_user_id', S.userId).in('id', prodIds);
    const nombreProd = {}; (prods||[]).forEach(p => { nombreProd[p.id] = p.nombre; });
    const porCombo = {};
    (cis||[]).forEach(ci => {
      if (!porCombo[ci.combo_id]) porCombo[ci.combo_id] = [];
      porCombo[ci.combo_id].push(`${nombreProd[ci.producto_id]||'Producto'} x${Number(ci.cantidad)}`);
    });
    return (items||[]).map(it => {
      if (it.combo_id && porCombo[it.combo_id]?.length && !(it.nombre||'').includes('\n  •')) {
        const detalle = '\n' + porCombo[it.combo_id].map(x => `  • ${x}`).join('\n');
        return { ...it, nombre: `${it.nombre}${detalle}`, producto_nombre: `${it.producto_nombre||it.nombre}${detalle}` };
      }
      return it;
    });
  } catch (e) {
    console.warn('enriquecerItemsConCombo:', e);
    return items;
  }
}

// FIX 23-oct-2026: si el negocio DESACTIVÓ "Descargar el recibo en PDF al
// cerrar cada venta", al cerrar la venta ya no se genera ni se abre ninguna
// pestaña con el PDF (antes se abría igual para imprimir). El ticket impreso
// sigue saliendo por su propia vía, como siempre. El botón "Descargar recibo"
// del detalle (opciones.manual) siempre descarga, porque lo pide la persona.
/* APP DE ANDROID (12-nov-2026): dentro de la app no existe la ventana de impresión del
   navegador (se quedaba en blanco en "Generando tu ticket…"). Ahí el ticket se entrega
   como PDF (mismo ancho y datos), que descargas-app.js abre en Chrome para imprimir o
   compartir. Fuera de la app no cambia nada. */
function enAppAndroid() { return !!(window.N360DescargasApp && window.N360DescargasApp.activo); }
function ticketComoPDFenApp(venta, items) {
  const ult = S._reciboAppEntregado;
  // Si el recibo de esta misma venta ya se entregó hace un momento (descarga automática), no se repite.
  if (ult && ult.numero === venta.numero_venta && Date.now() - ult.t < 20000) return;
  const its = (items || []).map(i => ({ ...i, combo_id: i.combo_id || (i.esCombo ? i.id : null) }));
  descargarReciboDeVenta(venta, its, { manual: true });
}
async function descargarReciboDeVenta(venta, items, opciones = {}) {
  // En el cobro de la Clínica el recibo no se descarga solo: la Clínica ofrece ticket, PDF y WhatsApp.
  if (opciones.manual !== true && S._motorClinica === true) return;
  try {
    await cargarConfigVentaRapida();
    const cfg = VR.config || {};
    if (opciones.manual !== true && cfg.descargar_pdf_automatico === false) return;
    if (enAppAndroid()) S._reciboAppEntregado = { numero: venta.numero_venta, t: Date.now() };
    items = await enriquecerItemsConCombo(items);
    const descargarAutomatico = true;
    if (cfg.ancho_ticket === 'carta') {
      const doc = await generarComprobanteCartaPDF('venta', {
        userId: S.userId, numero: venta.numero_venta, fecha: fmtFecha(venta.fecha || todayISO()),
        cliente_nombre: venta.cliente_nombre, cliente_id: venta.cliente_id || null, subtotal: venta.subtotal, descuento: venta.descuento,
        impuesto: venta.impuesto, iva_porcentaje: venta.iva_porcentaje, total: venta.total,
        metodo_pago: venta.metodo_pago_nombre, observaciones: venta.observaciones, atendido_por: atendidoComprobante(venta),
        empresaNombre: cfg.nombre_ticket || S.empresaConfig?.nombre_comercial || 'Mi Negocio',
        empresaDireccion: S.empresaConfig?.direccion || '', empresaTelefono: S.empresaConfig?.telefono || S.empresaConfig?.whatsapp || '',
        empresaRuc: S.empresaConfig?.ruc || '', moneda_simbolo: monedaParaMostrar(S.empresaConfig?.moneda),
      }, (items||[]).map(i => ({
        nombre: i.nombre || i.producto_nombre || "Ítem", cantidad: i.cantidad, precio: i.precio,
        descuento: i.descuento||0, subtotal: i.subtotal!=null ? i.subtotal : round2(i.cantidad*i.precio),
        sku: i.sku || i.producto_sku || null, producto_id: i.producto_id || i.id || null,
      })));
      entregarPDFRecibo(doc, `Comprobante_${venta.numero_venta}.pdf`, descargarAutomatico);
      return;
    }
    const doc = generarPDFRecibo(venta, items);
    entregarPDFRecibo(doc, `Recibo_${(venta.numero_venta || 'venta').replace(/[^\w\-]/g, '')}.pdf`, descargarAutomatico);
  } catch (e) {
    console.error('generar recibo PDF:', e);
    showToast('Venta guardada, pero no se pudo generar el recibo PDF', 'warning');
  }
}

/* Botón "🧾 Descargar recibo" del modal de detalle — reimprime el
   recibo de cualquier venta pasada, no solo la recién creada. */
async function descargarReciboActual() {
  const venta = S.ventas.find(v => v.id === S.ventaDetalleId);
  if (!venta) return;
  try {
    const { data: items } = await sb.from('venta_detalles').select('*')
      .eq('venta_id', S.ventaDetalleId).eq('auth_user_id', S.userId);
    descargarReciboDeVenta(venta, items || [], { manual: true });
  } catch (e) {
    console.error('descargarReciboActual:', e);
    showToast('No se pudo generar el recibo', 'error');
  }
}
window.descargarReciboActual = descargarReciboActual;

/* Botón "🖨️ Imprimir ticket" del detalle — vuelve a imprimir el ticket de
   CUALQUIER venta pasada por la misma ruta que al vender: Bluetooth (si está
   activo y conectado) → app de escritorio → USB → impresión normal. */
async function reimprimirTicketVenta() {
  const venta = S.ventas.find(v => v.id === S.ventaDetalleId);
  if (!venta) return;
  try {
    // BUG REAL CORREGIDO (reapareció): la ventana se abría DESPUÉS de "await cargarConfigVentaRapida()"
    // (una consulta al servidor), y el navegador ya no lo reconocía como un clic -> "permite pop-ups".
    // Ahora se abre YA, sin esperar nada, con la configuración que ya está cargada en la pantalla.
    // Si al recargar la configuración resulta que se imprime por otra vía (carta / RawBT), se cierra sola.
    const viaDirectaLista = (c) => {
      const btListo = typeof btActivoLocal === 'function' && btActivoLocal() && !!ESCPOS_BT_DEVICE;
      const usbListo = !!document.getElementById('vrc-usar-usb')?.checked && escposConectado();
      const nativaLista = !!(window.negocio360Print?.disponible && localStorage.getItem('n360_impresora_nativa'));
      return btListo || usbListo || nativaLista || (c || {}).ancho_ticket === 'carta' || !!(window.rawbtActivo && window.rawbtActivo(c || {}));
    };
    S._ventanaTicketPreabierta = null;
    if (!enAppAndroid() && !viaDirectaLista(VR.config)) {
      try {
        S._ventanaTicketPreabierta = window.open('', '_blank', 'width=380,height=600');
        if (S._ventanaTicketPreabierta) S._ventanaTicketPreabierta.document.write('<p style="font-family:sans-serif;color:#888;padding:20px">Generando tu ticket…</p>');
      } catch (_) { S._ventanaTicketPreabierta = null; }
    }
    await cargarConfigVentaRapida();
    if (S._ventanaTicketPreabierta && viaDirectaLista(VR.config)) {
      try { S._ventanaTicketPreabierta.close(); } catch (_) {}
      S._ventanaTicketPreabierta = null;
    }
    const { data: det } = await sb.from('venta_detalles').select('*')
      .eq('venta_id', venta.id).eq('auth_user_id', S.userId);
    const items = (det || []).map(d => ({ ...d, nombre: d.producto_nombre || d.nombre || 'Ítem', id: d.producto_id || d.id }));
    // Impuestos de esa venta (IVA + otros como IR) tal como se cobraron
    let otros = [];
    try {
      const { data: vi } = await sb.from('venta_impuestos').select('impuesto_id,nombre,porcentaje,monto')
        .eq('venta_id', venta.id).eq('auth_user_id', S.userId);
      otros = (vi || []).map(o => ({ id: o.impuesto_id, nombre: o.nombre, porcentaje: Number(o.porcentaje) || 0, monto: Number(o.monto) || 0 }));
    } catch (e) { /* sin detalle: solo IVA */ }
    const sumaOtros = round2(otros.reduce((a, o) => a + o.monto, 0));
    const impuestoTotal = Number(venta.impuesto) || 0;
    const resumen = {
      subtotal: Number(venta.subtotal) || 0, descuento: Number(venta.descuento) || 0,
      impuestos: impuestoTotal, ivaMonto: Math.max(0, round2(impuestoTotal - sumaOtros)),
      ivaPct: Number(venta.iva_porcentaje) || 0, otros, total: Number(venta.total) || 0,
      retencionIr: Number(venta.retencion_ir_monto) || 0, retencionPct: Number(venta.retencion_ir_porcentaje) || 0,
    };
    imprimirTicketNuevaVenta(venta, items, resumen);
  } catch (e) {
    console.error('reimprimirTicketVenta:', e);
    try { if (S._ventanaTicketPreabierta && !S._ventanaTicketPreabierta.closed) S._ventanaTicketPreabierta.close(); } catch (_) {}
    S._ventanaTicketPreabierta = null;
    showToast('No se pudo imprimir el ticket', 'error');
  }
}
window.reimprimirTicketVenta = reimprimirTicketVenta;

// Arma el comprobante tamaño carta de una venta (el mismo de siempre). Lo usan "Comprobante" y "Enviar".
async function pdfComprobanteCartaVentaDoc(venta) {
    const { data: items } = await sb.from('venta_detalles').select('*')
      .eq('venta_id', venta.id).eq('auth_user_id', S.userId);

    const doc = await generarComprobanteCartaPDF('venta', {
      userId: S.userId,
      numero: venta.numero_venta,
      fecha: fmtFecha(venta.fecha),
      cliente_nombre: venta.cliente_nombre,
      cliente_id: venta.cliente_id || null,       // el comprobante busca su direccion y telefono
      cliente_telefono: '',
      subtotal: venta.subtotal,
      descuento: venta.descuento,
      impuesto: venta.impuesto,
      iva_porcentaje: venta.iva_porcentaje,
      total: venta.total,
      metodo_pago: venta.metodo_pago_nombre,
      observaciones: venta.observaciones,
      atendido_por: atendidoComprobante(venta),
      empresaNombre: S.empresaConfig?.nombre_comercial || S.currentUser?.nombre_negocio || 'Mi Negocio',
      empresaDireccion: S.empresaConfig?.direccion || '',
      empresaTelefono: S.empresaConfig?.telefono || S.empresaConfig?.whatsapp || '',
      empresaRuc: S.empresaConfig?.ruc || '',
      moneda_simbolo: monedaParaMostrar(S.empresaConfig?.moneda),
    }, (items||[]).map(it => ({
      nombre: it.producto_nombre, cantidad: it.cantidad, precio: it.precio,
      descuento: it.descuento, subtotal: it.subtotal,
      sku: it.producto_sku || null, producto_id: it.producto_id || null,
    })));

    return doc;
}
async function descargarComprobanteCartaVenta() {
  const venta = S.ventas.find(v => v.id === S.ventaDetalleId);
  if (!venta) return;
  try {
    const doc = await pdfComprobanteCartaVentaDoc(venta);
    doc.save(`Comprobante_${venta.numero_venta}.pdf`);
  } catch (e) {
    console.error('descargarComprobanteCartaVenta:', e);
    showToast('No se pudo generar el comprobante', 'error');
  }
}
window.descargarComprobanteCartaVenta = descargarComprobanteCartaVenta;

/* 📤 Enviar al cliente (Fase 3): comprobante tamaño carta por WhatsApp o correo.
   Solo genera el PDF de siempre: no toca la venta, Caja ni inventario. */
async function enviarVentaActual() {
  const venta = S.ventas.find(v => v.id === S.ventaDetalleId);
  if (!venta) return;
  if (!window.N360Enviar) { descargarComprobanteCartaVenta(); return; }
  const negocio = S.empresaConfig?.nombre_comercial || '';
  const primer = String(venta.cliente_nombre || '').trim().split(' ')[0];
  const generico = /^(cliente|consumidor)/i.test(primer);
  N360Enviar.abrir({
    titulo: `factura ${venta.numero_venta || ''}`.trim(),
    archivo: `Factura_${String(venta.numero_venta || 'venta').replace(/[^\w\-]/g, '')}.pdf`,
    asunto: `Factura ${venta.numero_venta || ''}${negocio ? ' — ' + negocio : ''}`,
    texto: `Hola${primer && !generico ? ' ' + primer : ''} 👋 Te compartimos tu factura ${venta.numero_venta || ''} por ${fmt(venta.total)}. ¡Gracias por tu compra!${negocio ? '\n— ' + negocio : ''}`,
    cliente: { nombre: venta.cliente_nombre || '' },
    generar: () => pdfComprobanteCartaVentaDoc(venta),
  });
  if (venta.cliente_id) {
    try {
      const { data } = await sb.from('clientes').select('telefono,whatsapp,correo').eq('id', venta.cliente_id).eq('auth_user_id', S.userId).maybeSingle();
      const w = document.getElementById('n360env-wa'), c = document.getElementById('n360env-correo');
      if (data && w && !w.value) w.value = data.whatsapp || data.telefono || '';
      if (data && c && !c.value) c.value = data.correo || '';
    } catch (e) { /* sin datos del cliente: se escriben a mano */ }
  }
}
window.enviarVentaActual = enviarVentaActual;

/* ============================================================
   CONFIRMAR VENTA — TRANSACCIÓN COMPLETA
   ============================================================ */
/* =====================================================
   ¿A QUÉ BANCO ENTRA? — aparece EN EL MOMENTO de elegir Tarjeta o
   Transferencia (no al final, al confirmar) — con tarjetas para
   tocar, igual que los métodos de pago, y una "✕" para regresar y
   elegir otro método si el usuario se equivocó. Si el negocio no
   tiene ningún banco creado, esto nunca aparece.
===================================================== */
let _bancosCache = null;
async function cargarBancosDisponibles() {
  if (_bancosCache) return _bancosCache;
  try {
    const { data } = await sb.from('bancos').select('*').eq('auth_user_id', S.userId).eq('activo', true).order('created_at');
    _bancosCache = data || [];
  } catch (e) { _bancosCache = []; }
  return _bancosCache;
}

// Version simple (un <select> normal, sin tarjetas ni conversion de
// moneda) del mismo mecanismo de arriba -- usada en Pago Recurrente,
// que es un formulario mas chico y no maneja multi-moneda por banco.
async function onCambiarMetodoPagoRecurrente() {
  const sel = document.getElementById('pr-metodo-pago');
  const nombreMetodo = (sel?.selectedOptions[0]?.dataset.nombre || '').toLowerCase();
  const wrap = document.getElementById('pr-wrap-banco');
  const bancoSel = document.getElementById('pr-banco');
  if (!wrap || !bancoSel) return;
  const necesitaBanco = nombreMetodo.includes('tarjeta') || nombreMetodo.includes('transferencia');

  if (!necesitaBanco) { wrap.style.display = 'none'; bancoSel.value = ''; return; }

  const bancos = await cargarBancosDisponibles();
  if (!bancos.length) { wrap.style.display = 'none'; bancoSel.value = ''; return; }

  bancoSel.innerHTML = '<option value="">Selecciona un banco…</option>' +
    bancos.map(b => `<option value="${b.id}">${esc(b.nombre)}</option>`).join('');
  wrap.style.display = '';
}

async function mostrarSelectorBanco(metodoPagoNombre) {
  const metodo = (metodoPagoNombre || '').toLowerCase();
  document.getElementById('banco-elegir-wrap').style.display = 'none';
  document.getElementById('banco-elegido-wrap').style.display = 'none';
  S.bancoElegidoId = null; S.bancoElegidoNombre = null;
  if (!metodo.includes('tarjeta') && !metodo.includes('transferencia')) return;

  const bancos = await cargarBancosDisponibles();
  if (!bancos.length) return; // sin bancos creados, sigue todo normal

  const monedaBase = S.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  document.getElementById('metodos-grid').style.display = 'none';
  document.getElementById('banco-elegir-metodo').textContent = metodoPagoNombre;
  document.getElementById('banco-elegir-grid').innerHTML = bancos.map(b => `
    <div class="metodo-card" onclick="elegirBancoVenta('${b.id}','${esc(b.nombre)}','${b.moneda||'NIO'}')">
      <span class="mc-icon">🏦</span>
      <span class="mc-name">${esc(b.nombre)}${(b.moneda||'NIO')!==monedaBase ? ` <b style="color:var(--accent)">(${b.moneda})</b>` : ''}</span>
    </div>`).join('');
  document.getElementById('banco-elegir-wrap').style.display = '';
}
function elegirBancoVenta(bancoId, bancoNombre, monedaBanco) {
  S.bancoElegidoId = bancoId; S.bancoElegidoNombre = bancoNombre;
  document.getElementById('banco-elegir-wrap').style.display = 'none';

  const monedaBase = S.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  const esOtraMoneda = (monedaBanco||'NIO') !== monedaBase;
  const totalVenta = ((S._resumen?.certPago || 0) > 0 ? S._resumen.cobrar : S._resumen?.total) || 0;

  if (esOtraMoneda) {
    const tasa = Number(S.empresaConfig?.tasa_cambio_usd || 0);
    if (!tasa) {
      // Sin tasa configurada no se puede convertir — se avisa
      // claramente en vez de adivinar un número.
      document.getElementById('banco-elegido-nombre').innerHTML =
        `${esc(bancoNombre)} <span style="color:var(--danger)">— falta configurar tu tasa de cambio en Caja › Bancos</span>`;
    } else {
      const montoConvertido = convertirMonedaExacta(totalVenta, monedaBase, tasa);
      S._montoBancoConvertido = montoConvertido;
      document.getElementById('banco-elegido-nombre').innerHTML =
        `${esc(bancoNombre)} — se registrará como ${simboloMonedaVenta(monedaBanco)} ${montoConvertido.toLocaleString('es-NI',{minimumFractionDigits:2})}`;
    }
  } else {
    S._montoBancoConvertido = null;
    document.getElementById('banco-elegido-nombre').textContent = bancoNombre;
  }

  document.getElementById('banco-elegido-wrap').style.display = 'flex';

  // Comisión bancaria: cada banco tiene su propio porcentaje, nunca
  // uno general. Si nunca se configuró para este banco (null), se
  // pide una sola vez aquí mismo; si ya tiene un valor (incluso 0,
  // configurado a propósito como "no cobra"), se calcula directo.
  const banco = (_bancosCache || []).find(b => b.id === bancoId);
  document.getElementById('banco-comision-configurar-wrap').style.display = 'none';
  document.getElementById('banco-comision-resultado-wrap').style.display = 'none';
  S._comisionBancoPct = null;
  S._comisionBancoMonto = 0;
  S._comisionBancoMontoEditadoManual = false;

  // La comisión es del POS de TARJETA: en transferencias no se cobra.
  if (!esPagoConTarjeta(S.metodoPagoNombre)) {
    /* transferencia u otro método: sin comisión */
  } else if (banco && banco.comision_porcentaje === null) {
    document.getElementById('bcc-nombre-banco').textContent = bancoNombre;
    document.getElementById('bcc-porcentaje').value = '';
    document.getElementById('banco-comision-configurar-wrap').style.display = '';
  } else if (banco) {
    aplicarComisionBancoVenta(Number(banco.comision_porcentaje) || 0);
  }
}

// Calcula y muestra la comision sobre el TOTAL de la venta (lo que
// realmente pasa por el POS del banco, con impuestos incluidos --
// distinto al caso de comision de freelancers, que se calcula sin
// IVA porque ahi es sobre el valor del producto, no sobre lo que
// procesa un banco). El monto queda SIEMPRE editable antes de
// cerrar la venta, igual que el precio de un producto.
function aplicarComisionBancoVenta(pct) {
  S._comisionBancoPct = pct;
  const totalVenta = ((S._resumen?.certPago || 0) > 0 ? S._resumen.cobrar : S._resumen?.total) || 0;
  const monto = round2(totalVenta * pct / 100);
  S._comisionBancoMonto = monto;
  document.getElementById('bcr-porcentaje-texto').textContent = `${pct}%`;
  document.getElementById('bcr-monto').value = monto.toFixed(2);
  document.getElementById('banco-comision-resultado-wrap').style.display = pct > 0 ? 'flex' : 'none';
}

async function guardarComisionBancoVenta() {
  const pct = Math.min(100, Math.max(0, parseFloat(document.getElementById('bcc-porcentaje').value) || 0));
  const bancoId = S.bancoElegidoId;
  if (!bancoId) return;
  try {
    await sb.from('bancos').update({ comision_porcentaje: pct }).eq('id', bancoId).eq('auth_user_id', S.userId);
    // Actualizar tambien el cache en memoria, para no tener que
    // recargar todo si se elige el mismo banco de nuevo en esta sesion.
    const banco = (_bancosCache || []).find(b => b.id === bancoId);
    if (banco) banco.comision_porcentaje = pct;
  } catch (e) {
    console.warn('guardarComisionBancoVenta:', e);
  }
  document.getElementById('banco-comision-configurar-wrap').style.display = 'none';
  aplicarComisionBancoVenta(pct);
}

function omitirComisionBancoVenta() {
  // "No cobra comisión" -- se guarda 0 explicito (distinto de null,
  // que significa "todavia no se sabe"). Asi la proxima vez que se
  // use este banco, ya no se vuelve a preguntar.
  document.getElementById('bcc-porcentaje').value = '0';
  guardarComisionBancoVenta();
}

function onEditarMontoComisionVenta() {
  // El vendedor puede ajustar el monto sugerido si el banco cobro
  // distinto esa vez en particular -- sin cambiar el porcentaje
  // guardado del banco para el futuro.
  const val = Math.max(0, parseFloat(document.getElementById('bcr-monto').value) || 0);
  S._comisionBancoMonto = val;
  S._comisionBancoMontoEditadoManual = true;
}

function simboloMonedaVenta(m) { return m === 'USD' ? '$' : 'C$'; }
function cancelarSeleccionBanco() {
  // Regresa a elegir el método de pago desde cero — por si el
  // usuario tocó Tarjeta/Transferencia sin querer, o quiere cambiar
  // el banco elegido.
  S.metodoPagoId = null; S.metodoPagoNombre = null; S.bancoElegidoId = null; S.bancoElegidoNombre = null;
  S._comisionBancoPct = null; S._comisionBancoMonto = 0; S._comisionBancoMontoEditadoManual = false;
  document.getElementById('metodo-pago-id-selected').value = '';
  document.getElementById('metodo-pago-nombre-selected').value = '';
  document.getElementById('banco-elegir-wrap').style.display = 'none';
  document.getElementById('banco-elegido-wrap').style.display = 'none';
  document.getElementById('banco-comision-configurar-wrap').style.display = 'none';
  document.getElementById('banco-comision-resultado-wrap').style.display = 'none';
  document.getElementById('metodos-grid').style.display = '';
  renderMetodosPagoModal();
}

/* ---- Lo mismo, para Venta Rápida ---- */
async function mostrarSelectorBancoVR(metodoPagoNombre) {
  const metodo = (metodoPagoNombre || '').toLowerCase();
  document.getElementById('vr-banco-elegir-wrap').style.display = 'none';
  document.getElementById('vr-banco-elegido-wrap').style.display = 'none';
  VR.bancoElegidoId = null; VR.bancoElegidoNombre = null;
  if (!metodo.includes('tarjeta') && !metodo.includes('transferencia')) return;

  const bancos = await cargarBancosDisponibles();
  if (!bancos.length) return;

  const monedaBase = S.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  document.getElementById('vr-metodos-grid').style.display = 'none';
  document.getElementById('vr-banco-elegir-metodo').textContent = metodoPagoNombre;
  document.getElementById('vr-banco-elegir-grid').innerHTML = bancos.map(b => `
    <div class="metodo-card" onclick="elegirBancoVentaVR('${b.id}','${esc(b.nombre)}','${b.moneda||'NIO'}')">
      <span class="mc-icon">🏦</span>
      <span class="mc-name">${esc(b.nombre)}${(b.moneda||'NIO')!==monedaBase ? ` <b style="color:var(--accent)">(${b.moneda})</b>` : ''}</span>
    </div>`).join('');
  document.getElementById('vr-banco-elegir-wrap').style.display = '';
}
function elegirBancoVentaVR(bancoId, bancoNombre, monedaBanco) {
  VR.bancoElegidoId = bancoId; VR.bancoElegidoNombre = bancoNombre;
  document.getElementById('vr-banco-elegir-wrap').style.display = 'none';

  const monedaBase = S.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  const esOtraMoneda = (monedaBanco||'NIO') !== monedaBase;
  const totalVenta = calcularResumenVR().total;

  if (esOtraMoneda) {
    const tasa = Number(S.empresaConfig?.tasa_cambio_usd || 0);
    if (!tasa) {
      document.getElementById('vr-banco-elegido-nombre').innerHTML =
        `${esc(bancoNombre)} <span style="color:var(--danger)">— falta configurar tu tasa de cambio en Caja › Bancos</span>`;
    } else {
      const montoConvertido = convertirMonedaExacta(totalVenta, monedaBase, tasa);
      VR._montoBancoConvertido = montoConvertido;
      document.getElementById('vr-banco-elegido-nombre').innerHTML =
        `${esc(bancoNombre)} — se registrará como ${simboloMonedaVenta(monedaBanco)} ${montoConvertido.toLocaleString('es-NI',{minimumFractionDigits:2})}`;
    }
  } else {
    VR._montoBancoConvertido = null;
    document.getElementById('vr-banco-elegido-nombre').textContent = bancoNombre;
  }

  document.getElementById('vr-banco-elegido-wrap').style.display = 'flex';

  const banco = (_bancosCache || []).find(b => b.id === bancoId);
  document.getElementById('vr-banco-comision-configurar-wrap').style.display = 'none';
  document.getElementById('vr-banco-comision-resultado-wrap').style.display = 'none';
  VR._comisionBancoPct = null;
  VR._comisionBancoMonto = 0;
  VR._comisionBancoMontoEditadoManual = false;

  if (!esPagoConTarjeta(VR.metodoPagoNombre)) {
    /* transferencia u otro método: sin comisión (solo aplica a tarjeta) */
  } else if (banco && banco.comision_porcentaje === null) {
    document.getElementById('vr-bcc-nombre-banco').textContent = bancoNombre;
    document.getElementById('vr-bcc-porcentaje').value = '';
    document.getElementById('vr-banco-comision-configurar-wrap').style.display = '';
  } else if (banco) {
    aplicarComisionBancoVentaVR(Number(banco.comision_porcentaje) || 0);
  }
}

function aplicarComisionBancoVentaVR(pct) {
  VR._comisionBancoPct = pct;
  const totalVenta = calcularResumenVR().total;
  const monto = round2(totalVenta * pct / 100);
  VR._comisionBancoMonto = monto;
  document.getElementById('vr-bcr-porcentaje-texto').textContent = `${pct}%`;
  document.getElementById('vr-bcr-monto').value = monto.toFixed(2);
  document.getElementById('vr-banco-comision-resultado-wrap').style.display = pct > 0 ? 'flex' : 'none';
}

async function guardarComisionBancoVentaVR() {
  const pct = Math.min(100, Math.max(0, parseFloat(document.getElementById('vr-bcc-porcentaje').value) || 0));
  const bancoId = VR.bancoElegidoId;
  if (!bancoId) return;
  try {
    await sb.from('bancos').update({ comision_porcentaje: pct }).eq('id', bancoId).eq('auth_user_id', S.userId);
    const banco = (_bancosCache || []).find(b => b.id === bancoId);
    if (banco) banco.comision_porcentaje = pct;
  } catch (e) {
    console.warn('guardarComisionBancoVentaVR:', e);
  }
  document.getElementById('vr-banco-comision-configurar-wrap').style.display = 'none';
  aplicarComisionBancoVentaVR(pct);
}

function omitirComisionBancoVentaVR() {
  document.getElementById('vr-bcc-porcentaje').value = '0';
  guardarComisionBancoVentaVR();
}

function onEditarMontoComisionVentaVR() {
  const val = Math.max(0, parseFloat(document.getElementById('vr-bcr-monto').value) || 0);
  VR._comisionBancoMonto = val;
  VR._comisionBancoMontoEditadoManual = true;
}
function cancelarSeleccionBancoVR() {
  VR.metodoPagoId = null; VR.metodoPagoNombre = null; VR.bancoElegidoId = null; VR.bancoElegidoNombre = null;
  VR._comisionBancoPct = null; VR._comisionBancoMonto = 0; VR._comisionBancoMontoEditadoManual = false;
  document.getElementById('vr-banco-elegir-wrap').style.display = 'none';
  document.getElementById('vr-banco-elegido-wrap').style.display = 'none';
  document.getElementById('vr-banco-comision-configurar-wrap').style.display = 'none';
  document.getElementById('vr-banco-comision-resultado-wrap').style.display = 'none';
  document.getElementById('vr-metodos-grid').style.display = '';
  renderMetodosPagoVR();
}

// Registra en Servicio Postventa la garantía de cada producto vendido
// que tenga meses de garantía configurados -- SIEMPRE aislado en su
// propio try/catch, nunca puede afectar la venta ya guardada. Si
// algo falla aquí, la venta queda perfecta de todas formas.
async function registrarGarantiasAutomaticas(ventaId, carrito, clienteId, clienteNombre) {
  try {
    const hoy = todayISO();
    const filas = [];

    // Si esta venta tuvo numeros de serie capturados (Configuracion >
    // Numero de serie), se consultan aqui -- directo de la base de
    // datos, no de una variable en memoria, para que funcione sin
    // importar el orden real en que se ejecutan las funciones despues
    // de guardar la venta.
    let seriesDeEstaVenta = [];
    try {
      const { data } = await sb.from('numeros_serie').select('producto_id,combo_id,numero_serie').eq('venta_id', ventaId);
      seriesDeEstaVenta = data || [];
    } catch (eSeries) { /* si falla, simplemente no se agrega numero de serie -- no bloquea la garantia */ }

    for (const item of carrito) {
      let nombreParaGarantia, productoIdParaGarantia, meses;

      if (item.esPromocion) {
        // Promoción vendida como una sola línea (igual que un Combo) --
        // su garantía vive en S.promociones, no en productosCache.
        const promo = S.promociones.find(p => p.id === item.id);
        meses = Number(promo?.garantia_meses);
        nombreParaGarantia = promo?.nombre;
        productoIdParaGarantia = null; // la promoción no es un producto real del catálogo
      } else {
        const prod = S.productosCache.find(p => p.id === item.id);
        meses = Number(prod?.garantia_meses);
        nombreParaGarantia = prod?.nombre;
        productoIdParaGarantia = prod?.id || null;
      }

      if (!meses || meses <= 0) continue;

      // Si esta linea tuvo EXACTAMENTE un numero de serie asociado, se
      // incluye en la garantia. Si se vendieron varias unidades con
      // series distintas, no se puede saber cual corresponde a esta
      // unica fila de garantia (hoy se crea 1 garantia por linea de
      // venta, no una por unidad) -- en ese caso se deja vacio, igual
      // que ya estaba, en vez de adivinar.
      const seriesCoincidentes = item.esCombo
        ? seriesDeEstaVenta.filter(s => s.combo_id === item.id)
        : seriesDeEstaVenta.filter(s => s.producto_id === productoIdParaGarantia);
      const numeroSerieGarantia = seriesCoincidentes.length === 1 ? seriesCoincidentes[0].numero_serie : null;

      const vencimiento = new Date(hoy + 'T00:00:00');
      vencimiento.setMonth(vencimiento.getMonth() + meses);
      // Con números de serie activados y varias unidades vendidas: una garantía por cada serie
      // (así cada unidad queda con su propia garantía). Sin eso, queda 1 por línea como siempre.
      const unaPorSerie = S.empresaConfig?.usa_numero_serie === true && !item.esCombo && !item.esPromocion && seriesCoincidentes.length > 1;
      const listaSeries = unaPorSerie ? seriesCoincidentes.map(x => x.numero_serie) : [numeroSerieGarantia];
      for (const serieGar of listaSeries) {
        const { data: numero } = await sb.rpc('generar_numero_garantia', { p_user_id: S.userId });
        filas.push({
          auth_user_id: S.userId, numero: numero || `GT-${Date.now()}-${filas.length}`,
          cliente_id: clienteId || null, cliente_nombre: clienteId ? clienteNombre : null,
          producto_id: productoIdParaGarantia, producto_nombre: nombreParaGarantia,
          venta_id: ventaId, fecha_compra: hoy, garantia_meses: meses,
          fecha_vencimiento: ymd(vencimiento), origen: 'automatica',
          numero_serie: serieGar,
        });
      }
    }
    if (filas.length) await sb.from('garantias_clientes').insert(filas);
  } catch (e) {
    console.warn('registrarGarantiasAutomaticas (no afecta la venta ya guardada):', e);
  }
}

async function confirmarVenta(conImpresion) {
  if (S._guardandoVenta) return;          // ya se está guardando esta venta
  S._guardandoVenta = true;
  try { return await _confirmarVentaInterno(conImpresion); }
  finally { S._guardandoVenta = false; }
}

async function _confirmarVentaInterno(conImpresion) {
  conImpresion = !!conImpresion;
  if (!validarPasoActual()) return;
  if (!S.carrito.length) { showToast('El carrito está vacío', 'error'); return; }
  // "¿Con cuánto paga?": si se escribió un monto menor a lo que se cobra, no se confirma.
  if (window.N360Vuelto) { const eVu = N360Vuelto.error('nv'); if (eVu) { showToast(eVu, 'error'); return; } }

  // Plan Empresa: si el dueño lo configuró, una venta al fiado grande necesita el visto bueno de un administrador.
  if (window.N360Aprob && (S.metodoPagoId === 'fiado' || S.metodoPagoId === 'credito')) {
    const totAp = Number(S._resumen?.total) || 0;
    const cliAp = (S.clienteId && S.clienteNombre) || '';
    const ap = await N360Aprob.revisar(sb, 'fiado', { monto: totAp, resumen: `Venta al ${S.metodoPagoId === 'credito' ? 'crédito' : 'fiado'} de ${fmt(totAp)}${cliAp ? ' a ' + cliAp : ''}`, detalle: { total: totAp, cliente: cliAp } });
    if (!ap.ok) return;
    // quién autorizó queda en Aprobaciones (historial)
  }

  // Agroservicio: candado de precio mínimo (el servidor también lo revisa). Aviso antes de gastar un número de venta.
  if (S.empresaConfig?.usa_modulo_agro === true && S.empresaConfig?.agro_permitir_bajo_costo !== true) {
    const bajo = S.carrito.find(i => !i.esRegalia && !i.esCombo && !i.esPromocion && Number(i.costo) > 0 && Number(i.cantidad) > 0
      && round2(Number(i.cantidad) * Number(i.precio) - Number(i.descuento || 0)) < round2(Number(i.cantidad) * Number(i.costo)) - 0.01);
    if (bajo) {
      showToast(`"${bajo.nombre}" se está vendiendo por debajo del costo (${fmt(bajo.costo)} por ${bajo.presentacionNombre || 'unidad'}). Sube el precio o quita el descuento.`, 'error');
      return;
    }
  }

  // Panel Agua: el cobro preparado debe seguir pendiente (no cobrado en otra pestaña) y el total debe cuadrar.
  if (S._aguaCobro?.id) {
    try {
      const { data: ac } = await sb.from('agua_cobros').select('estado, monto').eq('id', S._aguaCobro.id).eq('auth_user_id', S.userId).maybeSingle();
      if (!ac || ac.estado !== 'pendiente') { showToast('Este cobro de agua ya no está pendiente (se cobró o se reemplazó). Ciérralo y vuelve a cobrar desde el Panel Agua.', 'error'); return; }
      calcularResumen();
      const totAgua = Number(S._resumen?.total) || 0;
      if (Math.abs(totAgua - Number(ac.monto)) > 0.05) { showToast(`El total de la venta (${fmt(totAgua)}) no cuadra con lo que se cobra al abonado (${fmt(ac.monto)}). No cambies el precio ni el IVA en este cobro.`, 'error'); return; }
    } catch (eAg) { console.warn('Revisar cobro de agua:', eAg); showToast('No se pudo revisar el cobro de agua. Revisa tu conexión.', 'error'); return; }
  }

  // Viaje de Transporte: candado para no facturar dos veces la misma orden
  // (otra pestaña o la misma orden abierta dos veces). Si no hay orden, no hace nada.
  if (S._txOrdenId) {
    try {
      const { data: ord } = await sb.from('transporte_ordenes').select('venta_id').eq('id', S._txOrdenId).eq('auth_user_id', S.userId).maybeSingle();
      if (ord?.venta_id) {
        const { data: vPrev } = await sb.from('ventas').select('numero_venta, estado').eq('id', ord.venta_id).eq('auth_user_id', S.userId).maybeSingle();
        if (vPrev && vPrev.estado !== 'anulada') {
          showToast(`Este viaje ya se facturó en la venta ${vPrev.numero_venta || ''}. No se registró otra venta.`, 'error');
          return;
        }
      }
    } catch (eTxChk) { console.warn('Revisar orden de transporte:', eTxChk); }
  }

  // Clínica (solo cuentas con el módulo): candado para no cobrar dos veces la misma visita, estancia o
  // factura a la aseguradora (otra pestaña, otro equipo o la misma ventana abierta dos veces).
  if (S.empresaConfig?.usa_modulo_clinica === true && (S._agendaCitaId || S._clinicaCobro?.id)) {
    try {
      const cc = S._clinicaCobro;
      const tabla = cc?.id ? (cc.tipo === 'estancia' ? 'clinica_estancias' : 'clinica_reclamos') : 'agenda_citas';
      const id = cc?.id || S._agendaCitaId;
      const { data: x, error: eX } = await sb.from(tabla).select('venta_id' + (tabla === 'clinica_reclamos' ? ', estado' : '')).eq('id', id).eq('auth_user_id', S.userId).maybeSingle();
      if (eX) throw eX;
      if (!x) { showToast('Ya no existe lo que se iba a cobrar. No se registró la venta.', 'error'); return; }
      if (tabla === 'clinica_reclamos' && x.estado !== 'enviado') { showToast('Esa factura a la aseguradora ya no está pendiente. No se registró otra venta.', 'error'); return; }
      if (x.venta_id) {
        const { data: vPrev } = await sb.from('ventas').select('numero_venta, estado').eq('id', x.venta_id).eq('auth_user_id', S.userId).maybeSingle();
        if (vPrev && vPrev.estado !== 'anulada') { showToast(`Esto ya se cobró en la venta ${vPrev.numero_venta || ''}. No se registró otra venta.`, 'error'); return; }
      }
    } catch (eClChk) { console.warn('Revisar cobro de la clínica:', eClChk); showToast('No se pudo comprobar si ya estaba cobrado. Revisa tu conexión e intenta de nuevo.', 'error'); return; }
  }

  // Restaurante (solo cuentas con el módulo): candado para no cobrar dos veces los mismos platillos de una
  // mesa (otro equipo, otra pestaña o la misma ventana abierta dos veces). El servidor aparta los platillos
  // al empezar el cobro; si esa reserva ya no está vigente, no se registra la venta.
  if (S.empresaConfig?.usa_modulo_restaurante === true && S._restCobro?.id) {
    try {
      const { data: k, error: eK } = await sb.from('restaurante_cobros').select('estado, venta_id').eq('id', S._restCobro.id).eq('auth_user_id', S.userId).maybeSingle();
      if (eK) throw eK;
      if (!k || k.estado !== 'reservado' || k.venta_id) { showToast('Esa cuenta de la mesa ya se cobró o se soltó. No se registró otra venta.', 'error'); return; }
    } catch (eRc) { console.warn('Revisar cobro del restaurante:', eRc); showToast('No se pudo comprobar si la mesa ya estaba cobrada. Revisa tu conexión e intenta de nuevo.', 'error'); return; }
  }

  // Aviso (no bloquea): productos con costo 0 o vendidos por debajo del costo
  // hacen que la ganancia de los reportes salga mal.
  try {
    const sospechosos = S.carrito.filter(it => it && !it.esRegalia && !it.esCombo && !it.esPromocion && it.tipo === 'producto'
      && (!(Number(it.costo) > 0) || (Number(it.precio) < Number(it.costo))));
    if (sospechosos.length) {
      const sinCosto = sospechosos.filter(it => !(Number(it.costo) > 0)).length;
      const bajoCosto = sospechosos.length - sinCosto;
      if (!window.N360PuedeVerCostos || N360PuedeVerCostos()) showToast('⚠ ' + [sinCosto ? sinCosto + ' producto(s) sin costo' : '', bajoCosto ? bajoCosto + ' vendido(s) por debajo del costo' : ''].filter(Boolean).join(' y ') + '. La venta se guarda, pero la ganancia saldrá incorrecta: corrige el costo en Inventario.', 'warning');
    }
  } catch (eAv) { /* solo aviso */ }

  // Mismo bug real corregido que en Venta Rápida: si se va a imprimir,
  // la ventana se abre AHORA MISMO (sincrono, en el instante del
  // clic) -- antes de guardar la venta -- para que el navegador nunca
  // la bloquee. Se le escribe el contenido real despues.
  // Mismo bug real corregido que en Venta Rápida: nunca abrir esto si
  // la impresion nativa de la app de escritorio ya esta disponible.
  const usaraImpresionNativaNV = window.negocio360Print?.disponible && localStorage.getItem('n360_impresora_nativa');
  S._ventanaTicketPreabierta = null;
  if (!enAppAndroid() && !usaraImpresionNativaNV && conImpresion && (VR.config?.ancho_ticket || '80mm') !== 'carta' && !(window.rawbtActivo && window.rawbtActivo(VR.config))) {
    try {
      S._ventanaTicketPreabierta = window.open('', '_blank', 'width=380,height=600');
      if (S._ventanaTicketPreabierta) {
        S._ventanaTicketPreabierta.document.write('<p style="font-family:sans-serif;color:#888;padding:20px">Generando tu ticket…</p>');
      }
    } catch (e) { S._ventanaTicketPreabierta = null; }
  }

  // El banco ya se eligió al momento de tocar Tarjeta/Transferencia
  // (no aquí al final) — esto es solo un candado de seguridad, por si
  // alguien llegó hasta aquí sin completar ese paso. El pago separado
  // ya valida sus propios bancos por línea (validarPagoSeparado), así
  // que no aplica aquí.
  const esPagoSeparado = S.metodoPagoId === 'separado';
  const esFiado = S.metodoPagoId === 'fiado';
  const metodoActual = (S.metodoPagoNombre||'').toLowerCase();
  if (!esPagoSeparado && (metodoActual.includes('tarjeta') || metodoActual.includes('transferencia')) && (await cargarBancosDisponibles()).length && !S.bancoElegidoId) {
    showToast('Elige a qué banco entra este pago', 'error');
    return;
  }
  const bancoElegidoVenta = (esPagoSeparado || esFiado) ? null : (S.bancoElegidoId || null);

  if (bancoElegidoVenta) {
    const bancoInfo = (await cargarBancosDisponibles()).find(b => b.id === bancoElegidoVenta);
    const monedaBase = S.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
    if (bancoInfo && (bancoInfo.moneda||'NIO') !== monedaBase && !S.empresaConfig?.tasa_cambio_usd) {
      showToast('Falta configurar tu tasa de cambio en Caja › Bancos antes de continuar', 'error');
      return;
    }
  }

  const btnDigital  = document.getElementById('btn-confirmar-venta');
  const btnImprimir = document.getElementById('btn-confirmar-venta-imprimir');
  const btn = conImpresion ? btnImprimir : btnDigital; // botón que disparó la acción
  const btnTextoOriginal = btn ? btn.innerHTML : '';
  if (btnDigital)  btnDigital.disabled  = true;
  if (btnImprimir) btnImprimir.disabled = true;
  if (btn) btn.textContent = 'Guardando…';

  try {
    S.observaciones = document.getElementById('venta-observaciones')?.value.trim() || '';
    // Con descuento general: se recalcula todo justo antes de guardar y se compara con el total
    // que la persona revisó en pantalla. Si algo cambió (carrito, tope, etc.), no se guarda nada.
    if (S.descGeneral) {
      calcularResumen();
      const rr = S._resumen;
      if (!rr || (S._totalRevisado != null && Math.abs((Number(rr.total) || 0) - S._totalRevisado) > 0.005)) {
        throw new Error('El total cambió mientras se preparaba la venta. Revisa el resumen y confirma de nuevo.');
      }
    }
    // IVA por producto (Costa Rica): si las tarifas de los productos no estaban cargadas, NO se guarda con tarifas supuestas.
    if (S.ivaActivo && S.ivaModo === 'lineas' && crIva() && !window.N360IvaLineas.listo()) {
      await window.N360IvaLineas.cargarTarifas(sb);
      if (!window.N360IvaLineas.listo()) throw new Error('No se pudieron cargar las tarifas de IVA de tus productos. Revisa tu conexión e intenta de nuevo.');
      calcularResumen();
      throw new Error('Se cargaron las tarifas de IVA de tus productos y el total pudo cambiar. Revisa el resumen y confirma de nuevo.');
    }
    const r = S._resumen;
    if (window.N360Vuelto) { const eVu2 = N360Vuelto.error('nv'); if (eVu2) throw new Error(eVu2); }   // con el total final

    // "Corregir venta": primero se anula la original (misma rutina de
    // siempre) y recien despues se registra esta. Con S.correccion
    // vacio -- el caso normal -- esto no hace nada.
    if (S.correccion) {
      if (!r) throw new Error('Revisa el resumen de la venta antes de confirmar.');
      await window.N360Correccion.anularOriginal();
    }

    /* ----------------------------------------------------------
       PASO A: Crear cliente rápido si aplica
    ---------------------------------------------------------- */
    if (S.clienteOpcion==='nuevo') {
      const nombre   = nombreClienteRapido();
      const telefono = document.getElementById('cq-telefono')?.value.trim();
      const correo   = document.getElementById('cq-correo')?.value.trim();
      const ruc      = document.getElementById('cq-ruc')?.value.trim();
      if (nombre) {
        // Última revisión directa en la base: si ya existe un cliente con ese
        // mismo nombre (y no se confirmó crear otro), se usa el existente.
        const CR = window.N360ClienteRepetido;
        let existente = null;
        if (CR && S._cqCrearIgual !== CR.norm(nombre)) {
          const ex = await CR.exactosEnBase(sb, S.userId, nombre);
          if (ex.length) existente = ex[0];
        }
        if (existente) {
          S.clienteId = existente.id; S.clienteNombre = existente.nombre;
        } else {
          const { data: nc, error: ce } = await sb.from('clientes').insert({
            auth_user_id: S.userId,
            nombre, telefono:telefono||null, correo:correo||null, ruc:ruc||null,
          }).select('id,nombre').single();
          if (!ce && nc) { S.clienteId = nc.id; S.clienteNombre = nc.nombre; }
        }
      }
    }

    /* ----------------------------------------------------------
       PASO B: Asegurar número de venta definitivo
    ---------------------------------------------------------- */
    // Numeración sin saltos: el número real lo pone la base al guardar (ver nuevaClaveGuardado).
    if (esNumeroPendiente(S.numeroVenta)) {
      if (!S.claveGuardado) S.claveGuardado = nuevaClaveGuardado();
      S.numeroVenta = 'V-PEND-' + S.claveGuardado;
    }

    /* ----------------------------------------------------------
       PASO C: Insertar venta principal
    ---------------------------------------------------------- */
    // "separado" no es un UUID real -- en la venta se guarda null
    // ahí, y un nombre legible con el detalle de los métodos usados
    // (el desglose exacto por monto vive en los movimientos de Caja).
    const certAplicado = S.certificado ? round2(Number(r.certAplicado) || 0) : 0;
    const certCubreTodo = S.certificado && S.certificado.modo === 'anticipo' && (Number(r.cobrar) || 0) <= 0;
    const nombreMetodoParaGuardar = certCubreTodo ? 'Certificado de regalo'
      : (esPagoSeparado
        ? `Pago separado (${S.pagoSeparadoLineas.filter(l=>l.monto>0).map(l=>l.metodoNombre).join(' + ')})`
        : S.metodoPagoNombre) + ((S.certificado && S.certificado.modo === 'anticipo' && certAplicado > 0) ? ' + Certificado de regalo' : '');
    const notaCert = (S.certificado && certAplicado > 0)
      ? `Certificado de regalo ${S.certificado.codigo}: ${fmt(certAplicado)}${S.certificado.modo === 'anticipo' ? ' (pagado)' : ' (descuento)'}` : '';
    const fechaVentaElegida = document.getElementById('nv-fecha-venta')?.value || todayISO();
    if (window.N360Vuelto) N360Vuelto.recordar('nv', S.numeroVenta);   // Recibido / Vuelto para el ticket

    const ventaPayload = {
      auth_user_id:       S.userId,
      numero_venta:       S.numeroVenta,
      cliente_id:         S.clienteId || null,
      cliente_nombre:     S.clienteNombre,
      fecha:              fechaVentaElegida,
      subtotal:           r.subtotal,
      descuento:          r.descuento,
      impuesto:           r.impuestos,
      total:              r.total,
      costo_total:        r.costoTotal,
      metodo_pago_id:     (esPagoSeparado || esFiado) ? null : (S.metodoPagoId || null),
      metodo_pago_nombre: nombreMetodoParaGuardar,
      ...(esFiado ? { metodo_pago: 'fiado', estado_pago: 'credito', categoria: 'fiado' } : {}),
      creado_por_nombre:  obtenerNombrePerfilActivo(),
      estado:             'completada',
      observaciones:      ((S.correccion ? `[Corrige a ${S.correccion.numero} — motivo: ${S.correccion.motivo}] ` : '') + [S.observaciones, notaCert, (window.N360Vuelto ? N360Vuelto.nota('nv') : '')].filter(Boolean).join(' · ')).trim() || null,
      // Certificado de regalo: la base valida el saldo y lo descuenta EN LA MISMA operación que guarda la venta.
      ...((S.certificado && certAplicado > 0) ? { certificados_aplicados: [{ certificado_id: S.certificado.id, monto: certAplicado }] } : {}),
      ...(S._certEmisionId ? { certificado_emision_id: S._certEmisionId } : {}),
      // Descuento general: queda constancia de cuánto fue y cómo se puso (el total ya lo incluye en "descuento").
      ...((Number(r.descuentoGeneral) || 0) > 0 && S.descGeneral
        ? { descuento_general: r.descuentoGeneral, descuento_general_modo: S.descGeneral.modo,
            descuento_general_valor: Number(S.descGeneral.valor) || 0, descuento_general_motivo: S.descGeneral.motivo || null } : {}),
      // Canje de puntos: va en el payload BASE para que el reintento sin
      // columnas de IVA tambien lo lleve (nunca debe haber descuento sin canje).
      ...((S.canje && S.canje.clienteId === S.clienteId && (r.descuentoPuntos || 0) > 0)
        ? { canje_recompensa_id: S.canje.id, canje_descuento: r.descuentoPuntos } : {}),
      // Vendedor (solo si el negocio activó Vendedores y se eligió uno): es solo un dato, no cambia montos.
      ...(window.N360Vendedor ? N360Vendedor.payload('normal') : {}),
    };

    // Campos opcionales de IVA (si la columna no existe en la tabla, Supabase
    // devolverá error de columna desconocida; en ese caso reintentamos sin ellos)
    const ventaPayloadConIva = {
      ...ventaPayload,
      ...(S.numeroVenta.startsWith('V-PEND-') ? { clave_guardado: S.claveGuardado } : {}),
      iva_activo:      S.ivaActivo,
      iva_porcentaje:  S.ivaActivo ? (r.ivaEfectivo != null ? r.ivaEfectivo : S.ivaPorcentaje) : 0,
      ...((!esFiado && Number(r.retencionIr) > 0) ? { retencion_ir_monto: r.retencionIr, retencion_ir_porcentaje: r.retencionPct } : {}),
    };

    let ventaId = null;

    /* ----------------------------------------------------------
       PASO D: Productos de la venta (se guardan JUNTO con la venta,
       en una sola operación del servidor — ver PASO C+D+E+F abajo)
    ---------------------------------------------------------- */
    const detallesPayload = S.carrito.map((item, idxIva) => ({
      ...(r.ivaLineas && r.ivaLineas[idxIva] ? { iva_tarifa: r.ivaLineas[idxIva].tarifa, iva_monto: r.ivaLineas[idxIva].iva } : {}),
      auth_user_id:   S.userId,
      venta_id:       null,
      // Un combo o una promoción vendida como línea propia no existen
      // como fila en "productos" — se guarda su id en combo_id o
      // promocion_id en vez de producto_id. tipo_item solo acepta
      // 'producto'/'servicio' en la base de datos (nunca 'combo'), así
      // que ambos casos usan 'producto' aquí — se distinguen por cuál
      // de las 3 columnas de id tiene valor.
      producto_id:    (item.esCombo || item.esPromocion) ? null : item.id,
      combo_id:       item.esCombo ? item.id : null,
      promocion_id:   item.esPromocion ? item.id : null,
      ...(item.esPromocion && item.componentesPromo?.length ? { componentes_promo: item.componentesPromo } : {}),
      producto_nombre:item.nombre,
      producto_sku:   item.sku || null,
      tipo_item:      (item.esCombo || item.esPromocion) ? 'producto' : item.tipo,
      cantidad:       item.cantidad,
      precio:         item.precio,
      costo:          item.costo,
      descuento:      item.descuento,
      subtotal:       item.subtotal,
      ganancia:       item.ganancia,
      escala_id:      (item.esCombo || item.esPromocion) ? null : (item.escalaId || null),   // la escala de un combo es de combo_precios_escala (no cabe aquí); su nombre sí queda
      escala_nombre:  item.escalaNombre || null,
      vendido_sin_stock: !!item.sinStock,
      es_regalia:     !!item.esRegalia,
      presentacion_id:     item.presentacionId || null,
      presentacion_nombre: item.presentacionNombre || null,
      presentacion_factor: item.presentacionFactor || null,
      lote_id: item.loteId || null,
      cantidad_pedida: item.cantidadPedida || null,
      unidad_pedida:   item.cantidadPedida ? (item.unidadPedida || null) : null,
    }));

    /* ----------------------------------------------------------
       PASO E (preparación): qué inventario se descuenta. El servidor
       lo resta sobre la existencia REAL del momento (antes se usaba la
       que la página cargó al abrirse y una venta podía pisar a otra).
    ---------------------------------------------------------- */
    const stockPayload = construirStockDeVenta(S.carrito);

    /* ----------------------------------------------------------
       PASO F (preparación): movimiento(s) de Caja
       (El monto que entra a caja es el TOTAL menos el IVA — el IVA
       se acumula aparte en el módulo de Impuestos, no en caja)
    ---------------------------------------------------------- */
    const montoIva  = Number(r.impuestos) || 0;
    // Retención de IR del cliente: no entra a Caja (la retiene el cliente). En fiado se ignora.
    const retIrMonto = esFiado ? 0 : (Number(r.retencionIr) || 0);
    // Lo pagado con certificado de regalo cobrado por adelantado no entra otra vez a Caja.
    const montoCaja = Math.max(0, round2(Number(r.total) - montoIva - retIrMonto - (Number(r.certPago) || 0)));
    const cajaPayload = [];
    // Fiado: el dinero todavía no entró, así que no se registra nada en Caja ahora.
    if (!esFiado) {
      if (esPagoSeparado) {
        // Un movimiento de caja POR CADA método usado. La última línea se
        // lleva lo que sobre del reparto proporcional, para que la suma
        // cuadre exacto con montoCaja sin arrastre de redondeo.
        const baseSepCaja = Number(r.cobrar != null ? r.cobrar : r.total);
        const ratioCaja = baseSepCaja > 0 ? montoCaja / baseSepCaja : 0;
        const lineasConMonto = S.pagoSeparadoLineas.filter(l => l.monto > 0);
        let montoCajaAsignado = 0;
        for (let i = 0; i < lineasConMonto.length; i++) {
          const linea = lineasConMonto[i];
          const esUltima = i === lineasConMonto.length - 1;
          const montoCajaLinea = esUltima ? round2(montoCaja - montoCajaAsignado) : round2(linea.monto * ratioCaja);
          montoCajaAsignado = round2(montoCajaAsignado + montoCajaLinea);
          cajaPayload.push({
            concepto:           `Venta ${S.numeroVenta} — ${linea.metodoNombre} (pago separado)`,
            monto:              montoCajaLinea,
            metodo_pago_id:     linea.metodoId,
            metodo_pago_nombre: linea.metodoNombre,
            banco_id:           linea.bancoId || null,
            monto_moneda_banco: linea.bancoId ? _psMontoBanco(linea) : null,
            observaciones:      [S.observaciones, _psNota(linea)].filter(Boolean).join(' · ') || null,
            fecha:              fechaVentaElegida,
          });
        }
      } else if (montoCaja > 0) {
        cajaPayload.push({
          concepto:           (montoIva>0 || retIrMonto>0) ? `Venta ${S.numeroVenta} (neto de ${[montoIva>0?'IVA':'', retIrMonto>0?'retención IR':''].filter(Boolean).join(' y ')})` : `Venta ${S.numeroVenta}`,
          monto:              montoCaja,
          metodo_pago_id:     S.metodoPagoId || null,
          metodo_pago_nombre: S.metodoPagoNombre,
          banco_id:           bancoElegidoVenta,
          monto_moneda_banco: bancoElegidoVenta ? (S._montoBancoConvertido ?? null) : null,
          observaciones:      S.observaciones || null,
          fecha:              fechaVentaElegida,
        });
      }
    }

    // FIADO: la deuda se anota en el módulo de Fiados, enlazada a esta venta.
    const fiadoPayload = esFiado ? {
      cliente_id: S.clienteId || null, cliente_nombre: S.clienteNombre || 'Cliente',
      tipo: 'productos', descripcion: S.carrito.map(i => `${i.cantidad} ${i.nombre}`).join(', ').slice(0, 200),
      monto_total: r.total, monto_pagado: 0, saldo: r.total,
      estado: 'pendiente', fecha: fechaVentaElegida, creado_por_nombre: obtenerNombrePerfilActivo(),
    } : null;

    /* ----------------------------------------------------------
       PASO C+D+E+F+G: venta, productos, inventario, Caja, historial del
       cliente y fiado en UNA sola operación del servidor: o se guarda
       todo o no se guarda nada (antes, si la página se cerraba o se caía
       el internet a la mitad, la venta quedaba a medias).
    ---------------------------------------------------------- */
    const reg = await registrarVentaAtomica(ventaPayloadConIva, detallesPayload, stockPayload, cajaPayload, S.clienteId ? r.total : null, fiadoPayload);
    if (reg.error) throw reg.error;
    ventaId = reg.data.venta_id;
    if (reg.data.numero_venta) S.numeroVenta = reg.data.numero_venta;   // el número real que puso la base
    // El ticket, el PDF y todo lo que sigue se arman con estos objetos: llevan el número REAL, nunca el marcador.
    ventaPayload.numero_venta = S.numeroVenta; ventaPayloadConIva.numero_venta = S.numeroVenta;
    S.claveGuardado = null;
    if (window.N360Vuelto) N360Vuelto.recordar('nv', S.numeroVenta);
    detallesPayload.forEach(d => { d.venta_id = ventaId; });
    const ultimoMovId = (reg.data.caja_ids || []).slice(-1)[0] || null;
    (reg.data.avisos || []).forEach(a => console.warn('Venta:', a));

    // Descontar el lote especifico usado (FEFO, Farmacia fase 2) -- UNA
    // sola vez por línea: del lote elegido, y si no alcanza, el resto
    // del siguiente que vence (todo en el servidor, de forma atómica).
    // Cuenta las unidades reales del inventario (una caja de 12 = 12).
    // Las líneas con lote ya NO pasan además por descontar_lote_fefo
    // (antes se descontaban dos veces). Aislado: si algo fallara aquí,
    // la venta YA se confirmó, no se revierte nada por esto.
    try {
      for (const item of S.carrito) {
        if (!item.loteId || item.tipo !== 'producto' || item.esCombo || item.origenStockId) continue;
        const { error: eLoteRpc } = await sb.rpc('descontar_lote_venta', {
          p_lote_id: item.loteId, p_producto_id: item.id, p_cantidad: unidadesInventario(item),
        });
        if (eLoteRpc) console.warn('descontar_lote_venta:', item.nombre, eLoteRpc);
      }
    } catch (eLote) { console.warn('Descuento de lote FEFO:', eLote); }

    // Si el negocio maneja lotes y vencimientos, se descuenta
    // automáticamente del lote que vence primero (FEFO) — capa aparte,
    // nunca afecta el stock_actual (que ya descontó el servidor). Las
    // líneas con un lote ya elegido se descontaron arriba (una sola vez).
    if (S.empresaConfig?.maneja_lotes_vencimiento === true) {
      for (const item of S.carrito.filter(i => i.tipo === 'producto' && !i.esCombo && !i.esPromocion && !i.origenStockId && !i.loteId)) {
        sb.rpc('descontar_lote_fefo', { p_producto_id: item.id, p_cantidad: unidadesInventario(item) })
          .then(({ error }) => { if (error) console.warn('descontar_lote_fefo:', item.nombre, error); });
      }
    }

    // Vincular la receta elegida (Farmacia fase 2) -- aislado: si
    // algo fallara aqui, la venta YA se confirmo, no se revierte nada.
    try {
      const recetaId = document.getElementById('sel-receta-vincular')?.value;
      if (recetaId) {
        await sb.from('farmacia_recetas').update({ venta_id: ventaId }).eq('id', recetaId).eq('auth_user_id', S.userId);
      }
    } catch (eReceta) { console.warn('Vincular receta:', eReceta); }

    // Cobro de una consulta veterinaria: la venta queda ligada a la consulta. Aislado:
    // la venta YA se confirmo, nada de esto la revierte.
    try {
      if (S._vetConsultaId) {
        await sb.from('vet_consultas').update({ venta_id: ventaId }).eq('id', S._vetConsultaId).eq('auth_user_id', S.userId);
        S._vetConsultaId = null;
      }
      if (S._vetEstanciaId) {
        await sb.from('vet_estancias').update({ venta_id: ventaId }).eq('id', S._vetEstanciaId).eq('auth_user_id', S.userId);
        S._vetEstanciaId = null;
      }
    } catch (eVet) { console.warn('Vincular consulta veterinaria:', eVet); }

    // Cobro de una cita de la Agenda: la cita queda ligada a la venta y completada. Aislado:
    // la venta YA se confirmó, nada de esto la revierte.
    try {
      if (S._agendaCitaId) {
        const { error: eCita } = await sb.from('agenda_citas').update({ venta_id: ventaId, estado: 'completada', updated_at: new Date().toISOString() })
          .eq('id', S._agendaCitaId).eq('auth_user_id', S.userId);
        if (eCita) console.warn('Vincular cita de agenda:', eCita);
        S._agendaCitaId = null;
      }
    } catch (eCita) { console.warn('Vincular cita de agenda:', eCita); }

    // Clínica (solo cuentas con el módulo): la estancia (observación/hospitalización) o la factura a la
    // aseguradora queda ligada a su venta. Aislado: la venta YA se confirmó, nada de esto la revierte.
    try {
      const cc = S._clinicaCobro;
      if (cc && cc.id && (cc.tipo === 'estancia' || cc.tipo === 'reclamo')) {
        const q = cc.tipo === 'estancia'
          ? sb.from('clinica_estancias').update({ venta_id: ventaId }).eq('id', cc.id).eq('auth_user_id', S.userId)
          : sb.from('clinica_reclamos').update({ venta_id: ventaId, estado: 'facturado' }).eq('id', cc.id).eq('auth_user_id', S.userId).eq('estado', 'enviado');
        const { error: eCc } = await q;
        if (eCc) console.warn('Vincular cobro de la clínica:', eCc);
      }
      S._clinicaCobro = null;
    } catch (eCc) { console.warn('Vincular cobro de la clínica:', eCc); }

    // Restaurante (solo cuentas con el módulo): los platillos cobrados quedan ligados a su venta y, si ya
    // no queda nada por pagar, la mesa se cierra. Aislado: la venta YA se confirmó, nada de esto la revierte.
    try {
      if (S._restCobro?.id) {
        const { data: rc, error: eRc } = await sb.rpc('restaurante_cobro_confirmar', { p_cobro_id: S._restCobro.id, p_venta_id: ventaId });
        if (eRc || !rc?.ok) console.warn('Vincular cobro del restaurante:', eRc || rc);
        S._restCobroHecho = { cobroId: S._restCobro.id, ventaId, cerrada: !!rc?.cerrada };
      }
      S._restCobro = null;
    } catch (eRc) { console.warn('Vincular cobro del restaurante:', eRc); }

    // Panel Agua: el pago se aplica a los meses del abonado (en el servidor, se puede repetir sin duplicar). Aislado.
    try {
      if (S._aguaCobro?.id) {
        const { data: ra, error: eAg } = await sb.rpc('agua_confirmar_cobro', { p_cobro_id: S._aguaCobro.id, p_venta_id: ventaId });
        if (eAg || !ra?.ok) console.warn('Aplicar cobro de agua:', eAg || ra);
        S._aguaCobroHecho = { cobroId: S._aguaCobro.id, ventaId, ok: !eAg && !!ra?.ok };
      }
      S._aguaCobro = null;
    } catch (eAg2) { console.warn('Aplicar cobro de agua:', eAg2); }

    // Facturacion de un viaje de Transporte: la orden queda ligada a la venta. Aislado.
    try {
      if (S._txOrdenId) {
        S._txVinculo = { ordenId: S._txOrdenId, ok: false };
        const { error: eLink } = await sb.from('transporte_ordenes').update({ venta_id: ventaId, facturada_en: new Date().toISOString() }).eq('id', S._txOrdenId).eq('auth_user_id', S.userId);
        if (eLink) console.warn('Vincular orden de transporte:', eLink);
        else S._txVinculo.ok = true;
        S._txOrdenId = null;
      }
    } catch (eTx) { console.warn('Vincular orden de transporte:', eTx); }

    // Números de serie recolectados (si la función está activa y el
    // carrito los necesitaba) -- si nadie los pidió, esto no hace nada.
    await registrarNumerosDeSerie(ventaId, S.clienteId || null, fechaVentaElegida);

    // Comisión bancaria (si el método de pago tiene una configurada) -- aislado.
    if (ultimoMovId && !reg.data.ya_existia) {
      try {
        await registrarComisionBancaria({
          metodoPagoId: S.metodoPagoId, metodoNombre: S.metodoPagoNombre,
          totalVenta: Number(r.total) || 0, numeroVenta: S.numeroVenta,
          ventaId: ventaId, fecha: fechaVentaElegida,
          bancoId: S.bancoElegidoId || null, bancoNombre: S.bancoElegidoNombre || null,
          comisionMonto: comisionAlCerrar(S, r.total).monto, comisionPct: S._comisionBancoPct,
        });
      } catch (eCom) { console.warn('Comisión bancaria:', eCom); }
    }

    /* ----------------------------------------------------------
       PASO F-2: Registrar el IVA en el módulo de Impuestos
    ---------------------------------------------------------- */
    if (montoIva > 0 && !reg.data.ya_existia) {
      const ivaSolo = round2(Number(r.ivaMonto != null ? r.ivaMonto : montoIva));
      if (ivaSolo > 0) await registrarMovimientoImpuesto(S.userId, ivaSolo, ventaId, S.numeroVenta);
      // Otros impuestos (IR, etc.): cada uno en su propia línea, y detalle por venta para Contabilidad
      const otrosV = r.otros || [];
      for (const o of otrosV) {
        await registrarMovimientoImpuesto(S.userId, o.monto, ventaId, S.numeroVenta, o.id, o.nombre);
      }
      if (otrosV.length) {
        const { error: eVi } = await sb.from('venta_impuestos').insert(otrosV.map(o => ({
          auth_user_id: S.userId, venta_id: ventaId, impuesto_id: o.id, nombre: o.nombre, porcentaje: o.porcentaje, monto: o.monto,
        })));
        if (eVi) console.warn('No se pudo guardar el detalle de impuestos de la venta:', eVi);
      }
    }

    // Retención de IR que me hizo el cliente (a favor). Aparte del IVA; no toca Caja ni el total.
    if (retIrMonto > 0 && !reg.data.ya_existia) {
      try {
        const { error: eRet } = await sb.from('retenciones_ir').insert({
          auth_user_id: S.userId, lado: 'a_favor', origen: 'venta', venta_id: ventaId, estado: 'pendiente',
          contraparte_nombre: S.clienteNombre || 'Cliente', fecha: fechaVentaElegida,
          base: round2(Math.max(Number(r.subtotal) - Number(r.descuento), 0)), porcentaje: r.retencionPct, monto: retIrMonto,
        });
        if (eRet) throw eRet;
      } catch (eR) { console.warn('No se pudo registrar la retención de IR:', eR); showToast('La venta se guardó, pero no se pudo registrar la retención de IR. Revísala en Impuestos.', 'warning'); }
    }
    /* ----------------------------------------------------------
       ÉXITO
    ---------------------------------------------------------- */
    if (S.correccion) {
      const _corr = S.correccion; S.correccion = null;           // ya no hay nada pendiente
      window.N360Correccion?.limpiarBanner();
      window.N360Correccion?.marcarReemplazo(_corr, S.numeroVenta);
    }
    cerrarModalVenta();
    showToast(`✅ Venta ${S.numeroVenta} registrada — ${fmt(r.total)}`, 'success');
    registrarGarantiasAutomaticas(ventaId, S.carrito, S.clienteId, S.clienteNombre);
    mostrarPuntosGanados(ventaId, S.clienteId, S.clienteNombre);

    // Si esta pantalla se abrió incrustada desde Rutas (iframe), se le
    // avisa al padre que la venta sí se registró — igual que con los
    // pagos de Créditos, Rutas nunca calcula nada, solo reacciona.
    if (window.self !== window.top) {
      S._ultimaVenta = { ventaId, numero: S.numeroVenta, total: r.total };
      try { window.parent.postMessage({ tipo: 'n360_operacion_completada', monto: r.total, nota: `Venta ${S.numeroVenta}`, ventaId, txOrdenId: S._txVinculo?.ordenId || null, txVinculada: !!S._txVinculo?.ok }, '*'); } catch(e) {}
      S._txVinculo = null;
    }


    // Recibo PDF automático de esta venta (no bloquea ni afecta lo ya guardado)
    descargarReciboDeVenta(
      { ...ventaPayloadConIva, cliente_telefono: null, _clienteTelefono: S.clienteObjeto?.telefono || null },
      detallesPayload
    );

    // Si el usuario eligió "Cerrar venta e imprimir", abrir el ticket
    // térmico con el mismo formato configurable de Venta rápida
    // (no bloquea ni afecta lo ya guardado si algo sale mal aquí)
    if (conImpresion) {
      try {
        await cargarConfigVentaRapida();
        imprimirTicketNuevaVenta(ventaPayloadConIva, S.carrito, r);
      } catch (eTicket) {
        console.warn('No se pudo abrir el ticket de impresión:', eTicket);
        showToast('La venta se guardó, pero no se pudo abrir el ticket de impresión', 'error');
      }
    }

    // Refrescar todo
    await Promise.allSettled([
      loadVentas(),
      loadKPIs(),
      loadProductosCache(),
    ]);

    // Notificar al localStorage para que el dashboard se entere
    localStorage.setItem('n360_venta_nueva', JSON.stringify({
      ventaId, numero: S.numeroVenta, total: r.total, ganancia: r.ganancia, iva: montoIva, ts: Date.now()
    }));

  } catch(e) {
    console.error('confirmarVenta:', e);
    const _rep = _ventaRepetidaMsg(e);
    showToast(_rep || ('Error al registrar la venta: ' + (e.message||'intenta de nuevo')), 'error');
    if (_rep) { try { loadVentas(); } catch (_) {} }
    // La venta no se completó -- nunca se llega a imprimir, así que la
    // ventana que se abrió de antemano se cierra sola.
    if (S._ventanaTicketPreabierta && !S._ventanaTicketPreabierta.closed) S._ventanaTicketPreabierta.close();
    S._ventanaTicketPreabierta = null;
  } finally {
    if (btnDigital)  btnDigital.disabled  = false;
    if (btnImprimir) btnImprimir.disabled = false;
    if (btn) btn.innerHTML = btnTextoOriginal;
  }
}

/* ============================================================
   VENTA RÁPIDA — modo "caja de supermercado" con lector de
   código de barras (USB/Bluetooth, funciona como teclado: el
   lector escribe el código y envía Enter automáticamente).

   Módulo AISLADO: usa su propio estado VR y su propia tabla de
   configuración (configuracion_venta_rapida). No toca el estado
   S ni el wizard "Nueva Venta" — ambos flujos coexisten sin
   interferirse. Reutiliza exactamente el mismo patrón de guardado
   (ventas, venta_detalles, stock, caja, impuestos) que ya usa
   confirmarVenta(), para que ambos flujos generen datos 100%
   consistentes en reportes, caja e impuestos.
   ============================================================ */
const VR = {
  config:           null,   // fila de configuracion_venta_rapida
  carrito:          [],     // { id, nombre, sku, codigo_barras, cantidad, precio, costo }
  metodoPagoId:     null,
  metodoPagoNombre: 'Efectivo',
  numeroVenta:      '',
  procesando:       false,
  scannerListo:     false,  // evita adjuntar el listener del input más de una vez
  _editandoDesdePos:false,
};

/* ---------- Configuración (primer uso / ajustes) ---------- */

async function cargarConfigVentaRapida() {
  try {
    const { data, error } = await sb.from('configuracion_venta_rapida')
      .select('*').eq('auth_user_id', S.userId).maybeSingle();
    if (error) throw error;
    VR.config = data || null;
    try { if (window.rawbtActivo && window.rawbtActivo(VR.config)) window.rawbtPrecargarLogo(S.empresaConfig?.logo_principal_url || S.empresaConfig?.logo_url || ''); } catch (_) {}
  } catch(e) {
    console.warn('cargarConfigVentaRapida:', e);
    VR.config = null;
  }
}

// modo 'pos' = nueva "Venta rápida" (pantalla de caja con productos e imágenes, pos-venta.js).
// Sin modo = "Venta con lector" (la de siempre). Las dos usan el MISMO carrito y el MISMO cobro.
async function abrirVentaRapida(modo) {
  if (!S.userId) { showToast('Espera a que cargue tu sesión…', 'error'); return; }
  VR.modoPOS = (modo === 'pos') && !!window.N360POS;
  await cargarConfigVentaRapida();
  if (!VR.config || !VR.config.configurado) {
    abrirConfigVentaRapida(false);
  } else {
    abrirPantallaVentaRapida();
  }
}

function abrirConfigVentaRapida(esAjusteManual, origen) {
  // Si el POS estaba abierto (el usuario dio clic en el ícono de ajustes), lo
  // ocultamos temporalmente y lo reabrimos al cerrar/guardar esta configuración.
  VR._editandoDesdePos = !!esAjusteManual;
  // origen: 'vr' (Venta rápida, comportamiento por defecto/original) o
  // 'nv' (se abrió desde el engranaje de Nueva Venta). Determina a qué
  // pantalla se debe volver al cerrar/guardar esta configuración.
  VR._origen = origen === 'nv' ? 'nv' : 'vr';

  if (VR._origen === 'nv') {
    closeModal('modal-venta');
  } else if (esAjusteManual) {
    closeModal('modal-vr-pos');
  }

  // Título y secciones visibles: desde Nueva Venta solo tiene sentido
  // configurar el formato del ticket (papel, datos del negocio, mensaje),
  // no el IVA automático ni el auto-imprimir de Venta rápida.
  const tituloEl    = document.getElementById('vrc-modal-title');
  const subtituloEl = document.getElementById('vrc-modal-subtitle');
  const seccionIva   = document.getElementById('vrc-seccion-iva');
  const filaAutoImp  = document.getElementById('vrc-fila-autoimprimir');
  if (VR._origen === 'nv') {
    if (tituloEl)    tituloEl.textContent    = 'Configurar ticket de impresión';
    if (subtituloEl) subtituloEl.textContent = 'Formato del ticket para tu impresora térmica (se usa en Venta rápida y en Nueva venta)';
    if (seccionIva)  seccionIva.style.display  = 'none';
    if (filaAutoImp) filaAutoImp.style.display = 'none';
  } else {
    if (tituloEl)    tituloEl.textContent    = 'Configurar ventas rápidas (impresora y ticket)';
    if (subtituloEl) subtituloEl.textContent = 'Impuestos y formato de ticket para tu impresora térmica';
    if (seccionIva)  seccionIva.style.display  = '';
    if (filaAutoImp) filaAutoImp.style.display = '';
  }

  const c = VR.config || {};
  const ivaActivo = c.iva_activo != null ? !!c.iva_activo : !!(S.empresaConfig?.maneja_iva);
  const ivaPct    = c.iva_porcentaje ?? ((window.N360CR && window.N360CR.activo && window.N360CR.activo()) ? (S.empresaConfig?.iva_porcentaje_default ?? 13) : (S.empresaConfig?.porcentaje_iva ?? 15));

  const sw  = document.getElementById('vrc-iva-switch');
  const inp = document.getElementById('vrc-iva-porcentaje');
  if (sw)  sw.classList.toggle('on', ivaActivo);
  if (inp) { inp.value = ivaPct; inp.disabled = !ivaActivo; }
  { // Costa Rica: en vez de escribir el porcentaje, se elige la tarifa (13, 4, 2, 1 o 0) y, si se quiere, usar la de cada producto
    const crBox = document.getElementById('vrc-iva-cr'), crSel = document.getElementById('vrc-iva-cr-tarifa'), crProd = document.getElementById('vrc-iva-cr-prod');
    const esCR = !!(window.N360CR && window.N360CR.activo && window.N360CR.activo());
    if (crBox) crBox.style.display = esCR ? '' : 'none';
    const derecha = inp && inp.closest ? inp.closest('.iva-right') : null; if (derecha) derecha.style.display = esCR ? 'none' : '';
    if (esCR && crSel) {
      const lista = [13, 4, 2, 1, 0]; if (!lista.includes(Number(ivaPct))) lista.push(Number(ivaPct));
      crSel.innerHTML = lista.map(t => `<option value="${t}" ${Number(ivaPct) === t ? 'selected' : ''}>${t}%${t === 13 ? ' (tarifa general)' : (t === 0 ? ' (exento)' : '')}</option>`).join('');
      crSel.disabled = !ivaActivo;
      if (crProd) { crProd.checked = S.empresaConfig?.iva_por_producto === true; crProd.disabled = !ivaActivo; }
    }
  }

  document.querySelectorAll('input[name="vrc-ancho"]').forEach(r => {
    r.checked = r.value === (c.ancho_ticket || '80mm');
  });
  { const rbx = document.getElementById('vrc-rawbt'); if (rbx) rbx.checked = !!c.imprimir_rawbt; }
  onCambiarAnchoTicketVR();

  setEl2Value('vrc-nombre',    c.nombre_ticket    || S.empresaConfig?.nombre_comercial || '');
  setEl2Value('vrc-ruc',       c.ruc_ticket       || S.empresaConfig?.ruc              || '');
  setEl2Value('vrc-telefono',  c.telefono_ticket  || S.empresaConfig?.telefono         || '');
  setEl2Value('vrc-direccion', c.direccion_ticket || S.empresaConfig?.direccion        || '');
  setEl2Value('vrc-mensaje',   c.mensaje_pie_ticket || 'Gracias por su compra');
  const auto = document.getElementById('vrc-autoimprimir');
  if (auto) auto.checked = c.imprimir_automatico !== false;
  const descargarPdf = document.getElementById('vrc-descargar-pdf');
  if (descargarPdf) descargarPdf.checked = c.descargar_pdf_automatico !== false;
  const mostrarCosto = document.getElementById('vrc-mostrar-costo');
  if (mostrarCosto) mostrarCosto.checked = !!c.mostrar_costo_venta;
  const mostrarSku = document.getElementById('vrc-mostrar-sku');
  if (mostrarSku) mostrarSku.checked = !!c.mostrar_sku_ticket;
  const vueltoModo = document.getElementById('vrc-vuelto-modo');
  if (vueltoModo) vueltoModo.value = ['abierto', 'cerrado', 'apagado'].includes(c.vuelto_modo) ? c.vuelto_modo : 'cerrado';

  openModal('modal-vr-config');
}

function setEl2Value(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val;
}

function avisarPanelTicketCfg(guardado) {
  try { window.parent.postMessage({ tipo: 'n360_ticket_cfg', guardado: !!guardado }, location.origin); } catch (_) {}
}
function cerrarConfigVentaRapida() {
  closeModal('modal-vr-config');
  if (S._soloTicketCfg) { avisarPanelTicketCfg(false); return; }
  if (VR._origen === 'nv') {
    // Veníamos del engranaje de Nueva Venta: volver al wizard tal como estaba.
    openModal('modal-venta');
    return;
  }
  // Si veníamos del ícono de ajustes dentro del POS y se cancela, regresamos al POS.
  // Si era la primera vez (aún no configurado) y se cancela, simplemente no se abre nada.
  if (VR._editandoDesdePos && VR.config?.configurado) openModal('modal-vr-pos');
}

function vrToggleIvaConfig() {
  const sw  = document.getElementById('vrc-iva-switch');
  const inp = document.getElementById('vrc-iva-porcentaje');
  if (!sw || !inp) return;
  const activo = !sw.classList.contains('on');
  sw.classList.toggle('on', activo);
  inp.disabled = !activo;
  { const s1 = document.getElementById('vrc-iva-cr-tarifa'), s2 = document.getElementById('vrc-iva-cr-prod'); if (s1) s1.disabled = !activo; if (s2) s2.disabled = !activo; }
}

/* =====================================================
   IMPRESIÓN ESC/POS DIRECTA POR USB — opcional, adicional a la
   simulación CSS que ya existe. Nunca reemplaza nada; si algo falla
   o no está disponible, el sistema sigue imprimiendo como siempre.
===================================================== */
/* ---------- Impresión directa por Bluetooth (Web Bluetooth) ---------- */
function btActivoLocal() { try { return localStorage.getItem('n360_bt_activo') === '1'; } catch (e) { return false; } }
function toggleUsarBTVR() {
  const usar = !!document.getElementById('vrc-usar-bt')?.checked;
  try { localStorage.setItem('n360_bt_activo', usar ? '1' : '0'); } catch (e) {}
  refrescarEstadoBT();
  iniciarPildoraBT();
}
function btPreguntarLocal() { try { return localStorage.getItem('n360_bt_preguntar') === '1'; } catch (e) { return false; } }
function toggleBTPreguntar() {
  const v = !!document.getElementById('vrc-bt-preguntar')?.checked;
  try { localStorage.setItem('n360_bt_preguntar', v ? '1' : '0'); } catch (e) {}
}

/* Indicador pequeño del estado de la impresora Bluetooth (solo si el Bluetooth está activo en este equipo).
   Toque: reintenta conectar; si hace falta, abre la lista de impresoras. */
function iniciarPildoraBT() {
  let el = document.getElementById('n360-bt-pildora');
  if (!btActivoLocal() || typeof escposBTEstado !== 'function') { if (el) el.style.display = 'none'; return; }
  if (!el) {
    el = document.createElement('button');
    el.id = 'n360-bt-pildora'; el.type = 'button';
    el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:900;border:1px solid var(--border,#ddd);background:var(--bg-card,#fff);color:var(--text,#111);border-radius:999px;padding:6px 12px;font-size:12px;box-shadow:0 2px 8px rgba(0,0,0,.15);cursor:pointer';
    el.onclick = async () => {
      if (escposBTEstado() === 'conectada') { showToast('🖨️ Impresora conectada'); return; }
      el.textContent = '🟡 Conectando…';
      let r = null; try { r = await reconectarBluetoothAutomatico(); } catch (e) {}
      if (!r || !r.ok) r = await conectarImpresoraBluetooth();
      showToast(r.ok ? '📱 Impresora conectada: ' + (r.nombre || '') : r.motivo, r.ok ? 'success' : 'error');
      refrescarEstadoBT(); pintarPildoraBT();
    };
    document.body.appendChild(el);
    window.addEventListener('n360-bt-estado', () => { pintarPildoraBT(); try { refrescarEstadoBT(); } catch (e) {} });
  }
  el.style.display = '';
  pintarPildoraBT();
}
function pintarPildoraBT() {
  const el = document.getElementById('n360-bt-pildora');
  if (!el || typeof escposBTEstado !== 'function') return;
  const e = escposBTEstado();
  el.textContent = e === 'conectada' ? '🟢 Impresora lista' : e === 'reconectando' ? '🟡 Reconectando…' : '🔴 Impresora desconectada — toca';
}

/* Aviso rápido al imprimir cuando la impresora Bluetooth no está conectada.
   Devuelve 'listo' (quedó conectada) o 'normal' (imprimir como siempre).
   Los botones son un toque real del usuario, así que el navegador permite elegir impresora aquí. */
function preguntarImpresoraBT(motivo) {
  return new Promise(resolve => {
    const fondo = document.createElement('div');
    fondo.id = 'n360-bt-pregunta';
    fondo.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:16px';
    fondo.innerHTML = `
      <div style="background:var(--bg-card,#fff);color:var(--text,#111);border-radius:14px;padding:20px;max-width:380px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.3)">
        <div style="font-size:30px;text-align:center">🖨️</div>
        <p style="font-weight:700;font-size:15px;text-align:center;margin:6px 0">${motivo === 'fallo' ? 'No se pudo imprimir' : 'Impresora Bluetooth sin conexión'}</p>
        <p style="font-size:12.5px;color:var(--text-muted,#666);text-align:center;margin-bottom:14px">Enciende la impresora y conéctala para imprimir el ticket. La venta ya quedó guardada.</p>
        <p id="n360-bt-pregunta-msg" style="font-size:12.5px;color:var(--danger,#dc2626);text-align:center;min-height:16px;margin-bottom:8px"></p>
        <div style="display:flex;flex-direction:column;gap:8px">
          <button type="button" class="btn-primary" id="n360-bt-p-conectar">🔌 Conectar impresora</button>
          <button type="button" class="btn-secondary" id="n360-bt-p-reintentar">🔄 Reintentar</button>
          <button type="button" class="btn-ghost" id="n360-bt-p-normal">Imprimir normal</button>
        </div>
      </div>`;
    document.body.appendChild(fondo);
    const msg = t => { const m = fondo.querySelector('#n360-bt-pregunta-msg'); if (m) m.textContent = t || ''; };
    const cerrar = v => { fondo.remove(); try { refrescarEstadoBT(); pintarPildoraBT(); } catch (e) {} resolve(v); };
    fondo.querySelector('#n360-bt-p-normal').onclick = () => cerrar('normal');
    fondo.querySelector('#n360-bt-p-conectar').onclick = async () => {
      msg('Elige tu impresora en la lista…');
      const r = await conectarImpresoraBluetooth();
      if (r.ok) cerrar('listo'); else msg(r.motivo);
    };
    fondo.querySelector('#n360-bt-p-reintentar').onclick = async () => {
      msg('Reconectando…');
      let r = null; try { r = await reconectarBluetoothAutomatico(); } catch (e) {}
      if (r && r.ok) cerrar('listo'); else msg('No se pudo reconectar. Revisa que esté encendida y cerca, o usa "Conectar impresora".');
    };
  });
}
function refrescarEstadoBT() {
  const usar = !!document.getElementById('vrc-usar-bt')?.checked;
  const estado = document.getElementById('vrc-bt-estado');
  const bc = document.getElementById('vrc-btn-conectar-bt'), bp = document.getElementById('vrc-btn-probar-bt');
  const wp = document.getElementById('vrc-wrap-bt-preguntar');
  if (wp) wp.style.display = usar ? 'flex' : 'none';
  if (bc) bc.style.display = usar ? '' : 'none';
  if (bp) bp.style.display = usar && escposBTConectado() ? '' : 'none';
  if (bc) bc.textContent = escposBTConectado() ? 'Cambiar impresora' : 'Conectar impresora Bluetooth';
  const bd = document.getElementById('vrc-btn-desconectar-bt');
  if (bd) bd.style.display = usar && escposBTConectado() ? '' : 'none';
  if (!estado || !usar) return;
  if (!escposBTSoportado()) {
    estado.innerHTML = '⚠️ Este navegador no soporta Bluetooth directo — usa Chrome en Android o computadora. Mientras tanto se usará la impresión normal.';
    estado.style.color = 'var(--danger)';
  } else if (escposBTConectado()) {
    estado.innerHTML = `✅ Conectada: <b>${esc(ESCPOS_BT_DEVICE?.name || 'Impresora Bluetooth')}</b>`;
    estado.style.color = 'var(--success)';
  } else {
    estado.innerHTML = 'Toca "Conectar" y elige tu impresora (hay que hacerlo cada vez que abres la página).';
    estado.style.color = 'var(--text-muted)';
  }
}
function iniciarBloqueBT() {
  const cb = document.getElementById('vrc-usar-bt');
  if (cb) cb.checked = btActivoLocal();
  const cp = document.getElementById('vrc-bt-preguntar');
  if (cp) cp.checked = btPreguntarLocal();
  refrescarEstadoBT();
}
async function conectarImpresoraBTDesdeUI() {
  const r = await conectarImpresoraBluetooth();
  if (r.ok) showToast('📱 Impresora conectada: ' + r.nombre); else showToast(r.motivo, 'error');
  refrescarEstadoBT();
}
function desconectarBTDesdeUI() {
  desconectarImpresoraBluetooth();
  showToast('Impresora Bluetooth desconectada');
  refrescarEstadoBT();
}
function columnasTicketBT() {
  const ancho = (VR.config?.ancho_ticket) || document.querySelector('input[name="vrc-ancho"]:checked')?.value || '58mm';
  return ancho === '58mm' ? 32 : 48;
}
async function probarImpresoraBT() {
  const r = await imprimirReciboBluetooth({
    nombreNegocio: S.empresaConfig?.nombre_comercial || 'Negocio360',
    encabezadoLineas: ['PRUEBA DE IMPRESION', 'Si lees esto, funciona'],
    items: ['1x Producto de prueba 10.00'], totalTexto: 'TOTAL: 10.00', piePagina: 'Negocio360',
    columnas: columnasTicketBT(),
  });
  showToast(r.ok ? '🖨️ Prueba enviada' : r.motivo, r.ok ? 'success' : 'error');
}

function onCambiarAnchoTicketVR() {
  const esEpson = document.querySelector('input[name="vrc-ancho"]:checked')?.value === 'epson_tmu220';
  const wrap = document.getElementById('vrc-wrap-usb');
  if (wrap) wrap.style.display = esEpson ? '' : 'none';
  if (esEpson) inicializarImpresionAppEscritorio();
  const wbt = document.getElementById('vrc-wrap-bt');
  if (wbt) wbt.style.display = document.querySelector('input[name="vrc-ancho"]:checked')?.value === 'carta' ? 'none' : '';
  iniciarBloqueBT();
}

// Si esta página corre dentro de la app de escritorio de Negocio360
// (no en un navegador normal), window.negocio360Print existe -- se
// ofrece entonces la impresora tal como está instalada en Windows,
// la forma más confiable de las 3 disponibles.
async function inicializarImpresionAppEscritorio() {
  const wrapApp = document.getElementById('vrc-wrap-app-escritorio');
  if (!wrapApp) return;
  if (!window.negocio360Print?.disponible) { wrapApp.style.display = 'none'; return; }

  wrapApp.style.display = '';
  const sel = document.getElementById('vrc-impresora-nativa');
  if (!sel || sel.dataset.cargado === 'true') return; // no recargar cada vez que se abre el modal

  try {
    const resultado = await window.negocio360Print.listarImpresoras();
    if (resultado.ok && resultado.impresoras.length) {
      const guardada = localStorage.getItem('n360_impresora_nativa') || '';
      sel.innerHTML = '<option value="">— Ninguna (usar impresión normal) —</option>' +
        resultado.impresoras.map(nombre => `<option value="${nombre.replace(/"/g,'&quot;')}" ${nombre===guardada?'selected':''}>${nombre}</option>`).join('');
    }
    sel.dataset.cargado = 'true';
  } catch (e) { console.warn('No se pudieron listar las impresoras de Windows:', e); }
}

function guardarImpresoraNativaElegida() {
  const sel = document.getElementById('vrc-impresora-nativa');
  if (sel) localStorage.setItem('n360_impresora_nativa', sel.value || '');
}

function toggleUsarUSBVR() {
  const usar = document.getElementById('vrc-usar-usb')?.checked;
  const btn = document.getElementById('vrc-btn-conectar-usb');
  const estado = document.getElementById('vrc-usb-estado');
  if (btn) btn.style.display = usar ? '' : 'none';
  if (!usar || !estado) return;

  if (!escposSoportado()) {
    estado.innerHTML = '⚠️ Tu navegador no soporta esto — usa Chrome o Edge. Mientras tanto, se usará la impresión normal.';
    estado.style.color = 'var(--danger)';
  } else if (escposConectado()) {
    estado.innerHTML = '✅ Impresora ya conectada';
    estado.style.color = 'var(--success)';
  } else {
    estado.innerHTML = 'Toca el botón para conectar la impresora (te pedirá permiso una sola vez).';
    estado.style.color = 'var(--text-muted)';
  }
}

async function conectarImpresoraUSBDesdeUI(contexto) {
  const estado = document.getElementById('vrc-usb-estado');
  const resultado = await conectarImpresoraUSB();
  if (!estado) return;
  if (resultado.ok) {
    estado.innerHTML = '✅ Impresora conectada correctamente';
    estado.style.color = 'var(--success)';
    showToast('🔌 Impresora USB conectada');
  } else {
    estado.innerHTML = `⚠️ ${resultado.motivo}`;
    estado.style.color = 'var(--danger)';
    showToast(resultado.motivo, 'error');
  }
}


async function guardarConfigVentaRapida() {
  const ivaActivo = document.getElementById('vrc-iva-switch')?.classList.contains('on') || false;
  let ivaPct = parseFloat(document.getElementById('vrc-iva-porcentaje')?.value);
  const esCRcfg = !!(window.N360CR && window.N360CR.activo && window.N360CR.activo());
  if (esCRcfg) { const t = parseFloat(document.getElementById('vrc-iva-cr-tarifa')?.value); if (!isNaN(t)) ivaPct = t; }
  if (isNaN(ivaPct) || ivaPct < 0) ivaPct = 0;
  if (ivaPct > 100) ivaPct = 100;
  const ancho = document.querySelector('input[name="vrc-ancho"]:checked')?.value || '80mm';

  const payload = {
    auth_user_id:        S.userId,
    configurado:         true,
    iva_activo:          ivaActivo,
    iva_porcentaje:      ivaPct,
    ancho_ticket:        ancho,
    imprimir_rawbt:      !!document.getElementById('vrc-rawbt')?.checked,
    nombre_ticket:       document.getElementById('vrc-nombre')?.value.trim()   || null,
    ruc_ticket:          document.getElementById('vrc-ruc')?.value.trim()      || null,
    telefono_ticket:     document.getElementById('vrc-telefono')?.value.trim() || null,
    direccion_ticket:    document.getElementById('vrc-direccion')?.value.trim()|| null,
    mensaje_pie_ticket:  document.getElementById('vrc-mensaje')?.value.trim()  || 'Gracias por su compra',
    imprimir_automatico: document.getElementById('vrc-autoimprimir')?.checked ?? true,
    descargar_pdf_automatico: document.getElementById('vrc-descargar-pdf')?.checked ?? true,
    mostrar_costo_venta: document.getElementById('vrc-mostrar-costo')?.checked ?? false,
    mostrar_sku_ticket:  document.getElementById('vrc-mostrar-sku')?.checked ?? false,
    ...(document.getElementById('vrc-vuelto-modo') ? { vuelto_modo: document.getElementById('vrc-vuelto-modo').value || 'cerrado' } : {}),
    updated_at:          new Date().toISOString(),
  };

  try {
    const { data, error } = await sb.from('configuracion_venta_rapida')
      .upsert(payload, { onConflict: 'auth_user_id' })
      .select('*').single();
    if (error) throw error;
    if (esCRcfg) {   // Costa Rica: "usar la tarifa de cada producto" se guarda en la configuración de la empresa
      const flag = !!ivaActivo && !!document.getElementById('vrc-iva-cr-prod')?.checked;
      const { error: eFlag } = await sb.from('configuracion_empresa').update({ iva_por_producto: flag }).eq('auth_user_id', S.userId);
      if (eFlag) throw eFlag;
      if (S.empresaConfig) S.empresaConfig.iva_por_producto = flag;
      if (flag) { try { await window.N360IvaLineas.cargarTarifas(sb, true); } catch (_) {} }
    }
    VR.config = data;
    // BUG REAL CORREGIDO: al guardar, se actualizaba VR.config pero
    // nunca S.mostrarCostoVenta (la bandera que realmente controla si
    // se ve la columna) -- el modal de Nueva Venta se reabria con el
    // valor VIEJO todavia en memoria, dando la impresion de que el
    // interruptor "no funcionaba" aunque si se habia guardado bien.
    S.mostrarCostoVenta = !!data?.mostrar_costo_venta;
    aplicarVisibilidadCostoVenta();
    closeModal('modal-vr-config');
    if (S._soloTicketCfg) { avisarPanelTicketCfg(true); return; }
    if (VR._origen === 'nv') {
      showToast('✅ Configuración del ticket guardada', 'success');
      openModal('modal-venta');
    } else {
      showToast('✅ Configuración de Venta rápida guardada', 'success');
      abrirPantallaVentaRapida();
    }
  } catch(e) {
    console.error('guardarConfigVentaRapida:', e);
    showToast('Error al guardar configuración: ' + (e.message||'intenta de nuevo'), 'error');
  }
}

/* ---------- Pantalla de escaneo (POS) ---------- */

function abrirPantallaVentaRapida() {
  VR.carrito          = [];
  const fechaVR = document.getElementById('vr-fecha-venta'); if (fechaVR) fechaVR.value = todayISO();
  const metodoDefault  = S.metodosPago.find(m => m.es_default) || S.metodosPago[0];
  VR.metodoPagoId      = metodoDefault?.id     || null;
  VR.metodoPagoNombre  = metodoDefault?.nombre || 'Efectivo';
  VR.bancoElegidoId    = null; VR.bancoElegidoNombre = null;
  VR.pagoSeparadoLineas = [];
  VR.numeroVenta       = '';
  if (window.N360VRCliente) N360VRCliente.quitar();   // cada venta empieza como Consumidor final
  const vbew = document.getElementById('vr-banco-elegir-wrap'); if (vbew) vbew.style.display = 'none';
  const vbdw = document.getElementById('vr-banco-elegido-wrap'); if (vbdw) vbdw.style.display = 'none';
  const vpsw = document.getElementById('vr-pago-separado-wrap'); if (vpsw) vpsw.style.display = 'none';
  const vmg = document.getElementById('vr-metodos-grid'); if (vmg) vmg.style.display = '';
  const metodoDefaultLower = (VR.metodoPagoNombre||'').toLowerCase();
  if (metodoDefaultLower.includes('tarjeta') || metodoDefaultLower.includes('transferencia')) {
    mostrarSelectorBancoVR(VR.metodoPagoNombre);
  }

  renderCarritoVentaRapida();
  renderMetodosPagoVR();

  const numEl = document.getElementById('vr-num');
  if (numEl) numEl.textContent = 'Generando número…';
  const status = document.getElementById('vr-scan-status');
  if (status) status.textContent = '📡 Listo para escanear';
  const input = document.getElementById('vr-scan-input');
  if (input) input.value = '';

  initScannerVR();
  if (window.N360POS) { try { N360POS.modo(!!VR.modoPOS); } catch (ePos) { console.warn('POS:', ePos); VR.modoPOS = false; } }
  if (VR.config?.iva_activo && vrIvaPorProducto()) { window.N360IvaLineas.cargarTarifas(sb, true).then(() => { try { renderCarritoVentaRapida(); } catch (_) {} }); }
  openModal('modal-vr-pos');
  generarNumeroVentaRapida();
  setTimeout(enfocarScannerVR, 150);
}

// Igual que en Nueva Venta: el número se asigna al guardar (confirmarVentaRapida), no al abrir.
async function generarNumeroVentaRapida() {
  VR.numeroVenta = '';
  VR.claveGuardado = null;
  const el = document.getElementById('vr-num');
  if (el) el.textContent = 'N.º de factura: se asigna al guardar';
}

function enfocarScannerVR() {
  if (VR.modoPOS && window.N360POS && N360POS.activo()) { N360POS.enfocar(); return; }   // caja POS: su propio buscador
  const modal = document.getElementById('modal-vr-pos');
  const input = document.getElementById('vr-scan-input');
  if (input && modal?.classList.contains('modal-open')) input.focus();
}

// El listener se adjunta UNA sola vez (scannerListo evita duplicados si el
// usuario abre/cierra Venta rápida varias veces en la misma sesión).
function initScannerVR() {
  if (VR.scannerListo) return;
  const input = document.getElementById('vr-scan-input');
  if (!input) return;

  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const codigo = input.value.trim();
    input.value = '';
    if (!codigo) return;
    procesarCodigoEscaneado(codigo);
  });

  // Si el cajero hace clic en cualquier parte del POS (fuera de un botón),
  // devolvemos el foco al input para que el lector siga funcionando.
  document.getElementById('modal-vr-pos')?.addEventListener('click', (e) => {
    if (e.target.closest('button, input, .metodo-card')) return;
    enfocarScannerVR();
  });

  VR.scannerListo = true;
}

// Se guarda aquí el código escaneado mientras el cajero decide cuál de
// los productos duplicados es el correcto.
let _duplicadoPendiente = null; // { productos: [...] }

function abrirSelectorProductoDuplicado(productos, codigo) {
  _duplicadoPendiente = { productos };
  document.getElementById('dup-producto-codigo').textContent = `Código escaneado: ${codigo}`;
  document.getElementById('dup-producto-lista').innerHTML = productos.map((p, i) => `
    <label class="esc-precio-opcion">
      <input type="radio" name="dup-producto-radio" value="${i}" ${i===0?'checked':''}/>
      <span style="flex:1">
        <div style="font-weight:600;font-size:13.5px">${esc(p.nombre)}${p.esCombo?' <span style="font-size:10px;color:var(--accent-4,var(--accent))">📦 combo</span>':''}</div>
        <div style="font-size:11.5px;color:var(--text-muted)">${p.sku?'SKU: '+esc(p.sku)+' · ':''}${p.tipo==='producto'?'Stock: '+Number(p.stock_actual||0).toLocaleString('es-NI',{maximumFractionDigits:2}):'Servicio'}</div>
      </span>
      <span style="font-family:var(--font-mono);font-weight:700;color:var(--accent)">${fmt(p.precio)}</span>
    </label>`).join('');
  openModal('modal-producto-duplicado');
}
function cerrarSelectorProductoDuplicado() {
  closeModal('modal-producto-duplicado');
  _duplicadoPendiente = null;
  enfocarScannerVR();
}
function confirmarSeleccionProductoDuplicado() {
  const pend = _duplicadoPendiente;
  if (!pend) return;
  const radio = document.querySelector('input[name="dup-producto-radio"]:checked');
  if (!radio) { showToast('Selecciona un producto', 'error'); return; }
  const prod = pend.productos[Number(radio.value)];
  if (!prod) return;
  closeModal('modal-producto-duplicado');
  _duplicadoPendiente = null;
  continuarEscaneoConProducto(prod);
}

// Mismo flujo que ya existía después de encontrar el producto (stock,
// escala de precios, agregar al carrito) — se separó en su propia
// función para poder reutilizarlo tanto cuando hay una sola coincidencia
// como cuando el cajero elige entre varias.
function continuarEscaneoConProducto(prod) {
  const status = document.getElementById('vr-scan-status');

  const continuarNormal = () => {
    const tieneEscalas  = prod.tipo_precio === 'escala' && (S.escalasPorProducto[prod.id]||[]).length > 0;
    if (tieneEscalas) {
      if (status) status.textContent = `📊 "${prod.nombre}" — elige un precio`;
      abrirSelectorEscala(prod.id, prod.tipo, 'vr');
      return;
    }
    agregarAlCarritoVR(prod);
    if (status) status.textContent = `✅ ${prod.nombre} agregado`;
    enfocarScannerVR();
  };

  // Stock Compartido activo: se pregunta de cuál sucursal/bodega del
  // grupo sacar el stock — esto también permite vender un producto
  // que aquí está en 0, si otra cuenta del grupo sí tiene.
  if (S.stockCompartidoActivo && prod.tipo === 'producto') {
    if (status) status.textContent = `📦 "${prod.nombre}" — elige de dónde sacar el stock`;
    abrirSelectorStockOrigen(prod.nombre, 'vr', (origen) => {
      if (!origen) { if (status) status.textContent = '📡 Listo para escanear'; return; }
      S.origenStockElegido = origen;
      continuarNormal();
    });
    return;
  }

  if (prod.tipo === 'producto' && Number(prod.stock_actual) <= 0 && !prod.preparadoAlVender && !S.venderSinStockActivo) {
    showToast(`⚠️ "${prod.nombre}" no tiene stock disponible`, 'error');
    if (status) status.textContent = '📡 Listo para escanear';
    enfocarScannerVR();
    return;
  }

  S.origenStockElegido = null;
  continuarNormal();
}

async function procesarCodigoEscaneado(codigo) {
  const status = document.getElementById('vr-scan-status');
  if (status) status.textContent = `🔎 Buscando "${codigo}"…`;
  let abrioSelector = false; // si abrimos algún selector, no reenfocamos el input aquí

  try {
    // Búsqueda por código de barras exacto (solo productos activos del usuario).
    // OJO: se traen TODAS las coincidencias (no .maybeSingle()) porque un mismo
    // código de barras puede estar repetido en varios productos (ej. "Unidad",
    // "Docena", "Caja" del mismo artículo) — con .maybeSingle() eso provoca un
    // error de "más de una fila" que antes se interpretaba como "no encontrado".
    let { data: coincidencias } = await sb.from('productos')
      .select('id,nombre,sku,codigo_barras,tipo,precio,costo,stock_actual,activo,tipo_precio,es_materia_prima')
      .eq('auth_user_id', S.userId).eq('codigo_barras', codigo).eq('activo', true).eq('es_materia_prima', false);
    coincidencias = coincidencias || [];

    // Respaldo: si no hay coincidencia por código de barras, probar por SKU
    // (útil si el negocio todavía no ha cargado códigos de barra a todo su catálogo)
    if (!coincidencias.length) {
      const { data: bySku } = await sb.from('productos')
        .select('id,nombre,sku,codigo_barras,tipo,precio,costo,stock_actual,activo,tipo_precio,es_materia_prima')
        .eq('auth_user_id', S.userId).eq('sku', codigo).eq('activo', true).eq('es_materia_prima', false);
      coincidencias = bySku || [];
    }

    // Respaldo final: buscar en COMBOS por código de barras o SKU. Se
    // reutiliza la ficha ya calculada en S.productosCache (stock y costo
    // en vivo a partir de sus componentes), en vez de recalcular aquí.
    if (!coincidencias.length) {
      let { data: combosMatch } = await sb.from('combos')
        .select('id').eq('auth_user_id', S.userId).eq('codigo_barras', codigo).eq('activo', true);
      if (!combosMatch || !combosMatch.length) {
        const { data: combosBySku } = await sb.from('combos')
          .select('id').eq('auth_user_id', S.userId).eq('sku', codigo).eq('activo', true);
        combosMatch = combosBySku || [];
      }
      coincidencias = (combosMatch || [])
        .map(cb => S.productosCache.find(p => p.id === cb.id && p.esCombo))
        .filter(Boolean);
    }

    if (!coincidencias.length) {
      // Respaldo Stock Compartido: si aquí no existe, se busca en TODO
      // el grupo por código de barras o SKU antes de rendirse.
      if (S.stockCompartidoActivo) {
        const enGrupo = S.productosCacheGrupo.find(p =>
          p.tipo === 'producto' && !p.es_materia_prima && (p.codigo_barras === codigo || p.sku === codigo)
        );
        if (enGrupo) {
          if (status) status.textContent = `📦 "${enGrupo.nombre}" — elige de dónde sacar el stock`;
          abrioSelector = true;
          agregarProductoSoloEnGrupo(enGrupo.nombre, 'producto', 'vr');
          return;
        }
      }

      // Antes de decir "no existe", se revisa si el código SÍ está
      // registrado pero en un producto inactivo — es un mensaje muy
      // distinto y evita la confusión de "el código no está cargado".
      const { data: inactivo } = await sb.from('productos')
        .select('nombre').eq('auth_user_id', S.userId).eq('codigo_barras', codigo).eq('activo', false).maybeSingle();
      if (inactivo) {
        showToast(`⚠️ "${inactivo.nombre}" está INACTIVO — actívalo en Productos/Servicios para poder venderlo`, 'error');
      } else {
        showToast(`❌ No se encontró ningún producto con el código "${codigo}"`, 'error');
      }
      if (status) status.textContent = '📡 Listo para escanear';
      return;
    }

    // Este mismo código pertenece a VARIOS productos (o combos): no hay
    // forma de adivinar cuál — se le muestra al cajero un selector rápido
    // en vez de agregar uno al azar o fallar.
    if (coincidencias.length > 1) {
      if (status) status.textContent = `🔀 "${codigo}" coincide con ${coincidencias.length} productos — elige uno`;
      abrirSelectorProductoDuplicado(coincidencias, codigo);
      abrioSelector = true;
      return;
    }

    const prod = coincidencias[0];
    abrioSelector = true; // el foco de aquí en adelante lo maneja continuarEscaneoConProducto()
    continuarEscaneoConProducto(prod);
    return;
  } catch(e) {
    console.error('procesarCodigoEscaneado:', e);
    showToast('Error buscando el producto: ' + (e.message||''), 'error');
    if (status) status.textContent = '📡 Listo para escanear';
  } finally {
    // Si se abrió el selector de escala, el foco se devuelve al cerrarlo
    // (confirmarSeleccionEscala / cerrarSelectorEscala), no aquí — así el
    // lector físico no dispara otro escaneo mientras el cajero elige precio.
    if (!abrioSelector) enfocarScannerVR();
  }
}

function agregarAlCarritoVR(prod) {
  const origen = S.origenStockElegido; S.origenStockElegido = null;
  const esRemoto = !!(origen && !origen.esLocal);
  const stockReal = esRemoto ? origen.stockDisponible : (prod.preparadoAlVender ? Infinity : (Number(prod.stock_actual) || 0));

  const existente = VR.carrito.find(i => i.id === prod.id && (i.origenStockId || null) === (esRemoto ? origen.sucursalId : null));
  if (existente) {
    // No exceder el stock disponible
    if (prod.tipo === 'producto' && existente.cantidad + 1 > stockReal) {
      if (!S.venderSinStockActivo) {
        showToast(`⚠️ No hay más stock de "${prod.nombre}"`, 'error');
        return;
      }
      existente.sinStock = true; // se vendió por encima de lo disponible — queda marcado
    }
    existente.cantidad += 1; existente.cantidadPedida = null; existente.unidadPedida = null;
  } else {
    VR.carrito.push({
      id:            prod.id,
      nombre:        prod.nombre,
      sku:           prod.sku || null,
      codigo_barras: prod.codigo_barras || null,
      tipo:          prod.tipo,
      cantidad:      1,
      unidadCodigo:  prod.unidad_codigo || null,
      permiteFraccion: (prod.permite_fraccion === true || prod.permite_fraccion === false) ? prod.permite_fraccion : null,
      contenidoCantidad: Number(prod.contenido_cantidad) > 0 ? Number(prod.contenido_cantidad) : null,
      contenidoUnidadCodigo: prod.contenido_unidad_codigo || null,
      precio:        Number(prod.precio)  || 0,
      costo:         Number(prod.costo)   || 0,
      stockDisponible: stockReal, // valor REAL -- se usa también para el descuento final de stock, nunca debe ser Infinity
      stockTope: prod.tipo==='producto' && S.venderSinStockActivo ? Infinity : stockReal, // tope para bloquear cantidad en pantalla
      sinStock: prod.tipo === 'producto' && stockReal <= 0,
      esCombo:       !!prod.esCombo,
      origenStockId:     esRemoto ? origen.sucursalId   : null,
      origenStockNombre: esRemoto ? origen.nombreCuenta : null,
    });
  }
  renderCarritoVentaRapida();
}

function cambiarCantidadVR(id, val, opciones) {
  const item = VR.carrito.find(i => i.id === id);
  if (!item) return;
  let n = parseFloat(val);
  if (isNaN(n) || n <= 0) n = 1;
  n = Math.round(n * 1000000) / 1000000;
  if (item.permiteFraccion === false && !Number.isInteger(n)) {
    showToast(`"${item.nombre}" se vende en unidades enteras. Escribe un número entero.`, 'error');
    renderCarritoVentaRapida();
    return;
  }
  if (item.tipo === 'producto' && n > item.stockTope) {
    showToast(`⚠️ Stock máximo disponible: ${item.stockDisponible}`, 'error');
    n = item.stockTope;
  }
  // stockTope ya es Infinity si "Vender sin stock" está activo (no
  // bloquea arriba) — aquí solo se marca la línea para trazabilidad.
  // stockDisponible NUNCA cambia — es el valor real que se usa para
  // descontar el stock al confirmar la venta.
  if (item.tipo === 'producto' && n > item.stockDisponible) {
    item.sinStock = true;
  }
  item.cantidad = n;
  if (opciones && opciones.pedida > 0 && item.contenidoUnidadCodigo) { item.cantidadPedida = opciones.pedida; item.unidadPedida = item.contenidoUnidadCodigo; }
  else { item.cantidadPedida = null; item.unidadPedida = null; }
  renderCarritoVentaRapida();
}

// Fracción escrita ("1/4", "3/4", "1 1/2"…) en la venta rápida.
function cambiarPorFraccionVR(id, texto) {
  if (!String(texto || '').trim()) return;
  const n = window.N360Cant ? window.N360Cant.parse(texto) : null;
  if (n == null) { showToast('No entendí esa cantidad. Prueba con 1/4, 3/4, 1 1/2 o un decimal.', 'error'); return; }
  cambiarCantidadVR(id, n);
}
// "Pedir en otra unidad" en la venta rápida (100 m de un rollo de 300 m).
function cambiarPorPedidoVR(id, val) {
  const item = VR.carrito.find(i => i.id === id);
  const pedido = parseFloat(String(val).replace(',', '.'));
  if (!item || !(pedido > 0) || !(item.contenidoCantidad > 0)) return;
  const n = window.N360Cant ? window.N360Cant.desdePedido(pedido, item.contenidoCantidad) : null;
  if (n == null) return;
  cambiarCantidadVR(id, n, { pedida: pedido });
}

function removeFromCarritoVR(id) {
  VR.carrito = VR.carrito.filter(i => i.id !== id);
  renderCarritoVentaRapida();
}

// Ajustar el precio de una línea SOLO para esta venta — el precio o
// escala real del producto en Productos/Servicios nunca se toca.
function cambiarPrecioVR(id, val) {
  const item = VR.carrito.find(i => i.id === id);
  if (!item) return;
  const n = parseFloat(val);
  if (isNaN(n) || n < 0) { renderCarritoVentaRapida(); return; }
  item.precio = round2(montoDesdeVista(n));
  item.precioEditado = true;
  renderCarritoVentaRapida();
}

function vrIvaPorProducto() {       // Costa Rica + el negocio eligió usar la tarifa guardada en cada producto
  return !!(window.N360CR && window.N360CR.activo && window.N360CR.activo() && window.N360IvaLineas && S.empresaConfig && S.empresaConfig.iva_por_producto === true);
}
function calcularResumenVR() {
  const subtotal = round2(VR.carrito.reduce((s,i) => s + i.cantidad*i.precio, 0));
  const resultadoPromos = calcularDescuentosPromociones(VR.carrito, S.promociones);
  const descuentoPromociones = resultadoPromos.total;
  const ivaActivo = !!VR.config?.iva_activo;
  const ivaPct    = Number(VR.config?.iva_porcentaje) || 0;
  const baseImponible = Math.max(subtotal - descuentoPromociones, 0);
  let impuesto  = ivaActivo ? round2(baseImponible * (ivaPct/100)) : 0;
  // Costa Rica + "usar la tarifa de cada producto": el IVA se suma línea por línea SOLO si hay tarifas distintas; si no, queda el cálculo de siempre.
  let ivaLineas = null, ivaPctMostrar = ivaPct, tarifasPendientes = false;
  if (ivaActivo && vrIvaPorProducto()) {
    if (!window.N360IvaLineas.listo()) tarifasPendientes = true;
    else {
      const rl = window.N360IvaLineas.calcular(VR.carrito.map(i => ({ bruto: round2(i.cantidad*i.precio), descLinea: 0, tarifa: (i.esCombo || i.esPromocion) ? null : window.N360IvaLineas.tarifaDe(i.id) })), baseImponible, ivaPct);
      if (rl.mixto) { impuesto = rl.iva; ivaLineas = rl.lineas; ivaPctMostrar = rl.efectivo; }
    }
  }
  const total     = round2(subtotal - descuentoPromociones + impuesto);
  const costoTotal= round2(VR.carrito.reduce((s,i) => s + i.cantidad*i.costo, 0));
  return { subtotal, impuesto, total, costoTotal, ivaActivo, ivaPct: ivaPctMostrar, ivaLineas, tarifasPendientes, descuentoPromociones, promocionesAplicadas: resultadoPromos.detalle };
}

function renderCarritoVentaRapida() {
  if (window.N360Vuelto) setTimeout(() => { try { N360Vuelto.refrescar('vr'); } catch (_) {} }, 0);   // el total pudo cambiar
  const tbody = document.getElementById('vr-carrito-tbody');
  if (!tbody) return;

  if (!VR.carrito.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:20px;color:var(--text-muted);font-size:13px">
      Escanea el primer producto para comenzar
    </td></tr>`;
  } else {
    tbody.innerHTML = VR.carrito.map(item => `
      <tr>
        <td style="font-weight:500">${esc(item.nombre)}${item.esCombo ? `<div style="font-size:11px;color:var(--accent-4,var(--accent));font-weight:600">📦 Combo</div>` : ''}${item.esPromocion ? `<div style="font-size:11px;color:var(--success);font-weight:600">🎁 Promoción</div>` : ''}${item.escalaNombre ? `<div style="font-size:11px;color:var(--accent);font-weight:600">📊 ${esc(item.escalaNombre)}</div>` : ''}${item.origenStockNombre ? `<div style="font-size:11px;color:var(--accent-3,#e08e0b);font-weight:600">📦 Stock de: ${esc(item.origenStockNombre)}</div>` : ''}${item.precioEditado ? `<div style="font-size:10px;color:var(--text-muted)">✏️ Precio ajustado</div>` : ''}</td>
        <td style="font-family:var(--font-mono);font-size:12px;color:var(--text-muted)">${esc(item.codigo_barras||item.sku||'—')}</td>
        <td>
          <input type="number" min="${item.permiteFraccion === false || item.permiteFraccion == null ? 1 : 0.001}" step="${item.permiteFraccion === true ? 'any' : 1}" value="${item.cantidad}"
            style="width:${item.permiteFraccion === true ? 72 : 56}px;padding:4px 6px;border:1px solid var(--border);border-radius:6px;background:var(--bg-app);color:var(--text-primary)"
            onchange="cambiarCantidadVR('${item.id}', this.value)"/>
          ${item.permiteFraccion === true ? `
            <div style="display:flex;gap:3px;margin-top:4px;flex-wrap:wrap">
              ${[0.25, 0.5, 0.75].map(v => `<button type="button" onclick="cambiarCantidadVR('${item.id}',${v})" style="padding:1px 6px;font-size:11px;border:1px solid var(--border);border-radius:5px;background:var(--bg-hover,#f0f0f5);color:var(--text-secondary);cursor:pointer">${window.N360Cant ? window.N360Cant.bonito(v) : v}</button>`).join('')}
            </div>
            <input type="text" placeholder="Fracción: 1/4" title="1/4, 3/4, 1 1/2, 1/2/2…" onchange="cambiarPorFraccionVR('${item.id}', this.value); this.value=''"
              style="margin-top:4px;width:84px;font-size:11px;padding:2px 5px;border:1px solid var(--border);border-radius:5px;background:var(--bg-app);color:var(--text-primary)"/>
            ${item.contenidoCantidad > 0 ? `<input type="number" min="0" step="any" placeholder="Pedir en ${esc(abrevUnidad(item.contenidoUnidadCodigo) || 'unidad menor')}" onchange="cambiarPorPedidoVR('${item.id}', this.value); this.value=''"
              style="margin-top:4px;width:96px;font-size:11px;padding:2px 5px;border:1px solid var(--border);border-radius:5px;background:var(--bg-app);color:var(--text-primary)"/>` : ''}
            ${pedidaDe(item) ? `<div style="font-size:10.5px;color:var(--accent);margin-top:3px">✔ ${fmtCant(pedidaDe(item).p)} ${esc(abrevUnidad(pedidaDe(item).u))} = ${window.N360Cant ? window.N360Cant.bonito(item.cantidad) : item.cantidad}</div>` : ''}` : ''}
        </td>
        <td>
          <input type="number" min="0" step="0.01" value="${montoAVista(item.precio)}"
            title="Ajustar el precio solo para esta venta (en ${sym()})"
            style="width:78px;padding:4px 6px;border:1px solid var(--border);border-radius:6px;background:var(--bg-app);color:var(--text-primary);font-family:var(--font-mono)"
            onchange="cambiarPrecioVR('${item.id}', this.value)"/>
          ${avisoMontoOficial(item.precio)}
        </td>
        <td style="font-weight:700">${fmt(round2(item.cantidad*item.precio))}</td>
        <td>
          <button type="button" class="btn-ghost" style="padding:4px 8px" onclick="removeFromCarritoVR('${item.id}')">✕</button>
        </td>
      </tr>`).join('');
  }

  const r = calcularResumenVR();
  setEl2('vr-res-subtotal', fmt(r.subtotal));
  setEl2('vr-res-total',    fmt(r.total));
  const ivaRow = document.getElementById('vr-res-iva-row');
  if (ivaRow) ivaRow.style.display = r.ivaActivo ? 'flex' : 'none';
  if (r.ivaActivo) setEl2('vr-res-iva', `${fmt(r.impuesto)} (${r.ivaPct}%${r.ivaLineas ? ' · por producto' : ''})`);

  if (VR.modoPOS && window.N360POS) N360POS.refrescar();   // ticket, total y cantidades de la caja POS
  const avisoPromoVR = document.getElementById('vr-res-promociones-aviso');
  if (avisoPromoVR) {
    avisoPromoVR.innerHTML = (r.promocionesAplicadas || []).length
      ? r.promocionesAplicadas.map(d => `<div style="font-size:12px;color:var(--success);font-weight:600">🎉 ${esc(d.nombre)}: -${fmt(d.monto)}</div>`).join('')
      : '';
  }
}

function renderMetodosPagoVR() {
  const grid = document.getElementById('vr-metodos-grid');
  if (!grid) return;
  const iconos = { 'Efectivo':'💵','Transferencia':'🏦','Tarjeta':'💳','PayPal':'🅿️','Cheque':'📄','Débito':'💳' };

  if (!S.metodosPago.length) {
    grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:10px;color:var(--text-muted)">
      Sin métodos de pago configurados. Configúralos en Caja.
    </div>`;
    return;
  }

  grid.innerHTML = S.metodosPago.map(m => `
    <div class="metodo-card ${VR.metodoPagoId===m.id ? 'selected' : ''}"
      onclick="seleccionarMetodoPagoVR('${m.id}','${esc(m.nombre)}')">
      <span class="mc-icon">${iconos[m.nombre] || '💰'}</span>
      <span class="mc-name">${esc(m.nombre)}</span>
    </div>`).join('') + `
    <div class="metodo-card ${VR.metodoPagoId==='separado' ? 'selected' : ''}" onclick="seleccionarPagoSeparadoVR()">
      <span class="mc-icon">🔀</span>
      <span class="mc-name">Pago separado</span>
    </div>`;
  if (window.N360Vuelto) N360Vuelto.refrescar('vr');   // "¿Con cuánto paga?" (solo Efectivo)
}

function seleccionarMetodoPagoVR(id, nombre) {
  VR.metodoPagoId     = id;
  VR.metodoPagoNombre = nombre;
  renderMetodosPagoVR();
  const metodo = (nombre||'').toLowerCase();
  if (metodo.includes('tarjeta') || metodo.includes('transferencia')) {
    mostrarSelectorBancoVR(nombre); // si hay que elegir banco, no se enfoca el scanner todavía
  } else {
    enfocarScannerVR();
  }
}

/* ============================================================
   PAGO SEPARADO — Venta Rápida (mismo criterio que Nueva Venta)
   ============================================================ */
async function seleccionarPagoSeparadoVR() {
  VR.metodoPagoId = 'separado';
  VR.metodoPagoNombre = 'Pago separado';
  document.getElementById('vr-banco-elegir-wrap').style.display = 'none';
  document.getElementById('vr-banco-elegido-wrap').style.display = 'none';

  VR.pagoSeparadoLineas = S.metodosPago.map(m => ({
    metodoId: m.id, metodoNombre: m.nombre, monto: 0, bancoId: null, bancoNombre: null, montoBancoConvertido: null,
  }));

  renderMetodosPagoVR();
  document.getElementById('vr-metodos-grid').style.display = 'none';
  document.getElementById('vr-pago-separado-wrap').style.display = '';
  await renderLineasPagoSeparadoVR();
}

function cancelarPagoSeparadoVR() {
  VR.metodoPagoId = null; VR.metodoPagoNombre = null;
  VR.pagoSeparadoLineas = [];
  document.getElementById('vr-pago-separado-wrap').style.display = 'none';
  document.getElementById('vr-metodos-grid').style.display = '';
  renderMetodosPagoVR();
}

async function renderLineasPagoSeparadoVR() {
  const cont = document.getElementById('vr-pago-separado-lineas');
  if (!cont || !VR.pagoSeparadoLineas) return;
  const bancos = await cargarBancosDisponibles();
  const iconos = { 'Efectivo':'💵', 'Transferencia':'🏦', 'Tarjeta':'💳', 'PayPal':'🅿️', 'Cheque':'📄', 'Débito':'💳' };

  cont.innerHTML = VR.pagoSeparadoLineas.map((linea, i) => {
    const necesitaBanco = /tarjeta|transferencia/.test(linea.metodoNombre.toLowerCase());
    const icon = iconos[linea.metodoNombre] || '💰';
    const mostrarAhora = necesitaBanco && linea.monto > 0 && bancos.length > 0;
    return `
      <div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--border)">
        <span style="font-size:18px">${icon}</span>
        <span style="flex:1;font-size:13px;font-weight:600">${esc(linea.metodoNombre)}</span>
        <input type="number" id="vr-ps-monto-${i}" min="0" step="0.01" value="${linea.monto || ''}" placeholder="0.00"
          style="width:110px;text-align:right" oninput="actualizarMontoPagoSeparadoVR(${i}, this.value)"/>
        ${linea.extra ? `<button type="button" class="btn-icon" title="Quitar esta línea" aria-label="Quitar esta línea" style="width:24px;height:24px;display:inline-flex" onclick="quitarLineaPagoSeparado('vr-', ${i})">✕</button>` : ''}
      </div>
      <div id="vr-ps-ma-${i}" style="padding:0 0 4px 28px"></div>
      <div id="vr-pago-separado-banco-wrap-${i}" style="padding:6px 0 10px 28px;display:${mostrarAhora ? '' : 'none'}">
        ${linea.bancoId
          ? `<span style="font-size:12px;color:var(--success);font-weight:600">🏦 Entra a: ${esc(linea.bancoNombre)}</span> <button type="button" class="btn-icon" style="width:20px;height:20px;display:inline-flex" onclick="quitarBancoLineaSeparadaVR(${i})">✕</button>`
          : `<div style="display:flex;gap:6px;flex-wrap:wrap">${bancos.map(b => `<button type="button" class="metodo-card" style="padding:6px 10px;font-size:11.5px" onclick="elegirBancoLineaSeparadaVR(${i},'${b.id}','${esc(b.nombre)}','${b.moneda||'NIO'}')">🏦 ${esc(b.nombre)}</button>`).join('')}</div>`}
      </div>
    `;
  }).join('');

  _psAdjuntarMoneda('vr-', VR.pagoSeparadoLineas);
  _psControlAgregar(cont, 'vr-');
  renderResumenPagoSeparadoVR();
}

function actualizarMontoPagoSeparadoVR(idx, valor) {
  const linea = VR.pagoSeparadoLineas[idx];
  const n = parseFloat(valor);
  linea.monto = isNaN(n) ? 0 : Math.max(0, n);
  linea.otra = window.N360MonedaAlterna ? N360MonedaAlterna.estado('vr-ps-monto-' + idx) : null;
  if (linea.bancoId) linea.montoBancoConvertido = _psMontoBanco(linea);

  const necesitaBanco = /tarjeta|transferencia/.test(linea.metodoNombre.toLowerCase());
  const wrap = document.getElementById(`vr-pago-separado-banco-wrap-${idx}`);
  if (wrap) {
    const debeVerse = necesitaBanco && linea.monto > 0 && (_bancosCache?.length > 0);
    wrap.style.display = debeVerse ? '' : 'none';
  }
  renderResumenPagoSeparadoVR();
}

function elegirBancoLineaSeparadaVR(idx, bancoId, bancoNombre, monedaBanco) {
  const linea = VR.pagoSeparadoLineas[idx];
  linea.bancoId = bancoId; linea.bancoNombre = bancoNombre; linea.bancoMoneda = monedaBanco || 'NIO';
  linea.montoBancoConvertido = _psMontoBanco(linea);
  renderLineasPagoSeparadoVR();
}
function quitarBancoLineaSeparadaVR(idx) {
  VR.pagoSeparadoLineas[idx].bancoId = null;
  VR.pagoSeparadoLineas[idx].bancoNombre = null;
  VR.pagoSeparadoLineas[idx].montoBancoConvertido = null;
  VR.pagoSeparadoLineas[idx].bancoMoneda = null;
  renderLineasPagoSeparadoVR();
}

function renderResumenPagoSeparadoVR() {
  const el = document.getElementById('vr-pago-separado-resumen');
  if (!el) return;
  const total = calcularResumenVR().total;
  const suma = round2((VR.pagoSeparadoLineas||[]).reduce((s,l) => s + (Number(l.monto)||0), 0));
  const diferencia = round2(total - suma);

  if (Math.abs(diferencia) < 0.01) {
    el.style.background = 'var(--success-soft)'; el.style.color = 'var(--success)';
    el.innerHTML = `✅ Cuadra exacto — ${fmt(suma)} de ${fmt(total)}`;
  } else if (diferencia > 0) {
    el.style.background = '#fef3cd'; el.style.color = '#b45309';
    el.innerHTML = `Falta ${fmt(diferencia)} por asignar (llevas ${fmt(suma)} de ${fmt(total)})`;
  } else {
    el.style.background = 'var(--danger-soft)'; el.style.color = 'var(--danger)';
    el.innerHTML = `⚠️ Te pasaste por ${fmt(Math.abs(diferencia))} (llevas ${fmt(suma)} de ${fmt(total)})`;
  }
}

function validarPagoSeparadoVR() {
  if (VR.metodoPagoId !== 'separado') return true;
  const total = calcularResumenVR().total;
  const suma = round2((VR.pagoSeparadoLineas||[]).reduce((s,l) => s + (Number(l.monto)||0), 0));
  if (Math.abs(total - suma) >= 0.01) {
    showToast(`El pago separado no cuadra con el total (${suma < total ? 'faltan' : 'sobran'} ${fmt(Math.abs(total-suma))})`, 'error');
    return false;
  }
  const lineasConMonto = (VR.pagoSeparadoLineas||[]).filter(l => l.monto > 0);
  if (!lineasConMonto.length) {
    showToast('Asigna al menos un monto en el pago separado', 'error');
    return false;
  }
  for (const l of lineasConMonto) {
    const necesitaBanco = /tarjeta|transferencia/.test(l.metodoNombre.toLowerCase());
    if (necesitaBanco && _bancosCache?.length && !l.bancoId) {
      showToast(`Elige a qué banco entra el pago de ${l.metodoNombre}`, 'error');
      return false;
    }
  }
  return true;
}

function confirmarCerrarVentaRapida() {
  if (VR.carrito.length && !VR.procesando) {
    if (!confirm('Hay productos en el ticket sin cobrar. ¿Cerrar de todos modos?')) return;
  }
  if (!VR.procesando && VR.numeroVenta) {            // número reservado que no se usó: se devuelve
    const _numVR = VR.numeroVenta;
    VR.numeroVenta = '';
    _liberarNumeroVenta(_numVR);
  }
  closeModal('modal-vr-pos');
}

/* ---------- Guardar la venta (mismo patrón que confirmarVenta) ---------- */

async function confirmarVentaRapida() {
  if (VR.procesando || VR._enCurso) return;   // ya se está guardando esta venta
  VR._enCurso = true;
  try { return await _confirmarVentaRapidaInterno(); }
  finally { VR._enCurso = false; }
}

async function _confirmarVentaRapidaInterno() {
  if (VR.procesando) return;
  if (!VR.carrito.length) { showToast('Agrega al menos un producto', 'error'); return; }
  // Caja POS: la fecha no se muestra, así que siempre es HOY (aunque la pantalla quede abierta de un día para otro).
  if (VR.modoPOS) { const fPos = document.getElementById('vr-fecha-venta'); if (fPos) fPos.value = todayISO(); }
  if (!validarPagoSeparadoVR()) return;
  if (window.N360Vendedor && !N360Vendedor.validar('vr')) return;
  if (window.N360Vuelto) { const eVu = N360Vuelto.error('vr'); if (eVu) { showToast(eVu, 'error'); return; } }

  // Aviso (no bloquea): costo 0 o venta por debajo del costo -> ganancia incorrecta.
  try {
    const sosp = VR.carrito.filter(it => it && !it.esRegalia && !it.esCombo && !it.esPromocion && (it.tipo || 'producto') === 'producto'
      && (!(Number(it.costo) > 0) || (Number(it.precio) < Number(it.costo))));
    if (sosp.length && (!window.N360PuedeVerCostos || N360PuedeVerCostos())) showToast('⚠ ' + sosp.length + ' producto(s) sin costo o vendidos por debajo del costo. La venta se guarda, pero la ganancia saldrá incorrecta: corrige el costo en Inventario.', 'warning');
  } catch (eAv) { /* solo aviso */ }

  // BUG REAL CORREGIDO: el navegador bloqueaba la ventana de impresion
  // ("hay que activar los pop ups") porque window.open() se llamaba
  // MUY tarde -- despues de varias operaciones await (guardar la
  // venta, sus detalles, etc.), muchos pasos asincronos alejado del
  // clic original. Los navegadores solo permiten abrir una ventana
  // sin pedir permiso si ocurre de forma SINCRONA, en el mismo
  // instante del clic -- cualquier "await" de por medio hace que ya
  // no lo reconozcan como iniciado por el usuario.
  //
  // La solucion estandar: abrir la ventana en blanco AHORA MISMO
  // (sincrono, en el instante del clic), y escribirle el contenido
  // real del ticket DESPUES, una vez que la venta ya se guardo. Si
  // al final no se necesita (auto-imprimir esta apagado, o la
  // impresora nativa/USB si funciono), se cierra sola sin que el
  // usuario la note.
  // BUG REAL CORREGIDO: esto se abria SIEMPRE, incluso dentro de la
  // app de escritorio con impresion nativa real ya disponible -- ahi
  // nunca se necesita el navegador, y abrir esta ventana de mas
  // causaba el error "hay que descargar un programa". Ahora se salta
  // por completo si la impresion nativa esta lista para usarse.
  const usaraImpresionNativaVR = window.negocio360Print?.disponible && localStorage.getItem('n360_impresora_nativa');
  VR._ventanaTicketPreabierta = null;
  if (!enAppAndroid() && !usaraImpresionNativaVR && VR.config?.imprimir_automatico !== false && (VR.config?.ancho_ticket || '80mm') !== 'carta' && !(window.rawbtActivo && window.rawbtActivo(VR.config))) {
    try {
      VR._ventanaTicketPreabierta = window.open('', '_blank', 'width=380,height=600');
      if (VR._ventanaTicketPreabierta) {
        VR._ventanaTicketPreabierta.document.write('<p style="font-family:sans-serif;color:#888;padding:20px">Generando tu ticket…</p>');
      }
    } catch (e) { VR._ventanaTicketPreabierta = null; }
  }

  const esPagoSeparadoVR = VR.metodoPagoId === 'separado';
  const metodoActualVR = (VR.metodoPagoNombre||'').toLowerCase();
  if (!esPagoSeparadoVR && (metodoActualVR.includes('tarjeta') || metodoActualVR.includes('transferencia')) && (await cargarBancosDisponibles()).length && !VR.bancoElegidoId) {
    showToast('Elige a qué banco entra este pago', 'error');
    return;
  }
  const bancoElegidoVR = esPagoSeparadoVR ? null : (VR.bancoElegidoId || null);

  if (bancoElegidoVR) {
    const bancoInfo = (await cargarBancosDisponibles()).find(b => b.id === bancoElegidoVR);
    const monedaBase = S.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
    if (bancoInfo && (bancoInfo.moneda||'NIO') !== monedaBase && !S.empresaConfig?.tasa_cambio_usd) {
      showToast('Falta configurar tu tasa de cambio en Caja › Bancos antes de continuar', 'error');
      return;
    }
  }

  VR.procesando = true;
  const btn = document.getElementById('btn-vr-cobrar');
  if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }

  try {
    // Caja POS: revisa el stock real antes de guardar (otra caja pudo vender mientras la pantalla estaba abierta).
    if (VR.modoPOS && window.N360POS) { const eSt = await N360POS.verificarStock(); if (eSt) throw Object.assign(new Error(eSt), { n360Aviso: true }); }
    // Candado (Costa Rica, IVA por producto): sin las tarifas cargadas NO se cobra con tarifas supuestas.
    if (VR.config?.iva_activo && vrIvaPorProducto() && !window.N360IvaLineas.listo()) {
      await window.N360IvaLineas.cargarTarifas(sb);
      if (!window.N360IvaLineas.listo()) throw new Error('No se pudieron cargar las tarifas de IVA de tus productos. Revisa tu conexión e intenta de nuevo.');
      renderCarritoVentaRapida();
      throw new Error('Se cargaron las tarifas de IVA de tus productos y el total pudo cambiar. Revisa el total y cobra de nuevo.');
    }
    const r = calcularResumenVR();
    if (window.N360Vuelto) { const eVu2 = N360Vuelto.error('vr'); if (eVu2) throw new Error(eVu2); }   // con el total final
    // Banco en la otra moneda: el monto convertido se calcula AQUÍ con el total final
    // (en la caja POS se pueden agregar productos después de elegir el banco).
    if (bancoElegidoVR) {
      const bInfo = (_bancosCache || []).find(b => b.id === bancoElegidoVR) || (await cargarBancosDisponibles()).find(b => b.id === bancoElegidoVR);
      const mBase = S.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
      const tasaV = Number(S.empresaConfig?.tasa_cambio_usd || 0);
      VR._montoBancoConvertido = (bInfo && (bInfo.moneda || 'NIO') !== mBase && tasaV > 0) ? convertirMonedaExacta(r.total, mBase, tasaV) : null;
    }

    // Numeración sin saltos: el número real lo pone la base al guardar (ver nuevaClaveGuardado).
    if (esNumeroPendiente(VR.numeroVenta)) {
      if (!VR.claveGuardado) VR.claveGuardado = nuevaClaveGuardado();
      VR.numeroVenta = 'V-PEND-' + VR.claveGuardado;
    }

    // "separado" no es un UUID real -- se guarda null y un nombre
    // legible con el detalle de metodos usados (igual que Nueva Venta).
    const nombreMetodoParaGuardarVR = esPagoSeparadoVR
      ? `Pago separado (${VR.pagoSeparadoLineas.filter(l=>l.monto>0).map(l=>l.metodoNombre).join(' + ')})`
      : VR.metodoPagoNombre;
    const fechaVentaElegidaVR = document.getElementById('vr-fecha-venta')?.value || todayISO();
    if (window.N360Vuelto) N360Vuelto.recordar('vr', VR.numeroVenta);   // Recibido / Vuelto para el ticket

    const ventaPayload = {
      auth_user_id:       S.userId,
      numero_venta:       VR.numeroVenta,
      cliente_id:         VR.clienteId || null,
      cliente_nombre:     (VR.clienteId && VR.clienteNombre) ? VR.clienteNombre : 'Consumidor Final',
      fecha:              fechaVentaElegidaVR,
      subtotal:           r.subtotal,
      descuento:          r.descuentoPromociones || 0,
      impuesto:           r.impuesto,
      total:              r.total,
      costo_total:        r.costoTotal,
      metodo_pago_id:     esPagoSeparadoVR ? null : (VR.metodoPagoId || null),
      metodo_pago_nombre: nombreMetodoParaGuardarVR,
      creado_por_nombre:  obtenerNombrePerfilActivo(),
      estado:             'completada',
      observaciones:      [VR.modoPOS ? 'Venta rápida' : 'Venta rápida (escáner)', (window.N360Vuelto ? N360Vuelto.nota('vr') : '')].filter(Boolean).join(' · '),
      categoria:          'venta_rapida',
      ...(window.N360Vendedor ? N360Vendedor.payload('vr') : {}),
    };
    const ventaPayloadConIva = {
      ...ventaPayload,
      ...(VR.numeroVenta.startsWith('V-PEND-') ? { clave_guardado: VR.claveGuardado } : {}),
      iva_activo:     r.ivaActivo,
      iva_porcentaje: r.ivaActivo ? r.ivaPct : 0,
    };

    const detallesPayload = VR.carrito.map((item, idxIva) => ({
      ...(r.ivaLineas && r.ivaLineas[idxIva] ? { iva_tarifa: r.ivaLineas[idxIva].tarifa, iva_monto: r.ivaLineas[idxIva].iva } : {}),
      auth_user_id:    S.userId,
      venta_id:        null,
      producto_id:     (item.esCombo || item.esPromocion) ? null : item.id,
      combo_id:        item.esCombo ? item.id : null,
      promocion_id:    item.esPromocion ? item.id : null,
      ...(item.esPromocion && item.componentesPromo?.length ? { componentes_promo: item.componentesPromo } : {}),
      producto_nombre: item.nombre,
      producto_sku:    item.sku || null,
      tipo_item:       (item.esCombo || item.esPromocion) ? 'producto' : item.tipo,
      cantidad:        item.cantidad,
      precio:          item.precio,
      costo:           item.costo,
      descuento:       0,
      subtotal:        round2(item.cantidad*item.precio),
      ganancia:        round2(item.cantidad*(item.precio-item.costo)),
      escala_id:       (item.esCombo || item.esPromocion) ? null : (item.escalaId || null),
      escala_nombre:   item.escalaNombre || null,
      vendido_sin_stock: !!item.sinStock,
      es_regalia:      !!item.esRegalia,
      presentacion_id:      item.presentacionId || null,
      presentacion_nombre:  item.presentacionNombre || null,
      presentacion_factor:  item.presentacionFactor || null,
      cantidad_pedida: item.cantidadPedida || null,
      unidad_pedida:   item.cantidadPedida ? (item.unidadPedida || null) : null,
    }));

    // Inventario: el servidor lo resta sobre la existencia REAL del momento.
    const stockPayload = construirStockDeVenta(VR.carrito);

    // Movimiento de caja (igual que en Nueva Venta)
    const montoIva  = Number(r.impuesto) || 0;
    const montoCaja = Number(r.total) - montoIva;
    const cajaPayload = [];
    if (esPagoSeparadoVR) {
      const ratioCaja = Number(r.total) > 0 ? montoCaja / Number(r.total) : 0;
      const lineasConMonto = VR.pagoSeparadoLineas.filter(l => l.monto > 0);
      let montoCajaAsignado = 0;
      for (let i = 0; i < lineasConMonto.length; i++) {
        const linea = lineasConMonto[i];
        const esUltima = i === lineasConMonto.length - 1;
        const montoCajaLinea = esUltima ? round2(montoCaja - montoCajaAsignado) : round2(linea.monto * ratioCaja);
        montoCajaAsignado = round2(montoCajaAsignado + montoCajaLinea);
        cajaPayload.push({
          concepto:           `Venta rápida ${VR.numeroVenta} — ${linea.metodoNombre} (pago separado)`,
          monto:              montoCajaLinea,
          metodo_pago_id:     linea.metodoId,
          metodo_pago_nombre: linea.metodoNombre,
          banco_id:           linea.bancoId || null,
          monto_moneda_banco: linea.bancoId ? _psMontoBanco(linea) : null,
          observaciones:      _psNota(linea) || null,
          fecha:              fechaVentaElegidaVR,
        });
      }
    } else {
      cajaPayload.push({
        concepto:           montoIva>0 ? `Venta rápida ${VR.numeroVenta} (neto de IVA)` : `Venta rápida ${VR.numeroVenta}`,
        monto:              montoCaja,
        metodo_pago_id:     VR.metodoPagoId || null,
        metodo_pago_nombre: VR.metodoPagoNombre,
        banco_id:           bancoElegidoVR,
        monto_moneda_banco: bancoElegidoVR ? (VR._montoBancoConvertido ?? null) : null,
        fecha:              fechaVentaElegidaVR,
      });
    }

    // Venta, productos, inventario y Caja en UNA sola operación del servidor (todo o nada).
    // Con cliente: el servidor suma la compra a su historial (y los puntos, si el negocio los usa), igual que en Nueva Venta.
    const reg = await registrarVentaAtomica(ventaPayloadConIva, detallesPayload, stockPayload, cajaPayload, VR.clienteId ? r.total : null, null);
    if (reg.error) throw reg.error;
    const ventaId = reg.data.venta_id;
    if (reg.data.numero_venta) VR.numeroVenta = reg.data.numero_venta;   // el número real que puso la base
    // El ticket, el PDF y todo lo que sigue se arman con estos objetos: llevan el número REAL, nunca el marcador.
    ventaPayload.numero_venta = VR.numeroVenta; ventaPayloadConIva.numero_venta = VR.numeroVenta;
    VR.claveGuardado = null;
    if (window.N360Vuelto) N360Vuelto.recordar('vr', VR.numeroVenta);
    detallesPayload.forEach(d => { d.venta_id = ventaId; });
    const ultimoMovId = (reg.data.caja_ids || []).slice(-1)[0] || null;
    (reg.data.avisos || []).forEach(a => console.warn('Venta rápida:', a));

    // Números de serie recolectados (si la función está activa y el
    // carrito los necesitaba) -- si nadie los pidió, esto no hace nada.
    await registrarNumerosDeSerie(ventaId, null, fechaVentaElegidaVR);

    if (S.empresaConfig?.maneja_lotes_vencimiento === true) {
      for (const item of VR.carrito.filter(i => i.tipo === 'producto' && !i.esCombo && !i.esPromocion && !i.origenStockId)) {
        sb.rpc('descontar_lote_fefo', { p_producto_id: item.id, p_cantidad: unidadesInventario(item) })
          .then(({ error }) => { if (error) console.warn('descontar_lote_fefo:', item.nombre, error); });
      }
    }

    // Comisión bancaria (si el método de pago tiene una configurada) -- aislado.
    if (ultimoMovId && !reg.data.ya_existia) {
      try {
        await registrarComisionBancaria({
          metodoPagoId: VR.metodoPagoId, metodoNombre: VR.metodoPagoNombre,
          totalVenta: Number(r.total) || 0, numeroVenta: VR.numeroVenta,
          ventaId: ventaId, fecha: fechaVentaElegidaVR,
          bancoId: VR.bancoElegidoId || null, bancoNombre: VR.bancoElegidoNombre || null,
          comisionMonto: comisionAlCerrar(VR, r.total).monto, comisionPct: VR._comisionBancoPct,
        });
      } catch (eCom) { console.warn('Comisión bancaria:', eCom); }
    }

    if (montoIva > 0 && !reg.data.ya_existia) {
      await registrarMovimientoImpuesto(S.userId, montoIva, ventaId, VR.numeroVenta);
    }

    showToast(`✅ Venta rápida ${VR.numeroVenta} registrada — ${fmt(r.total)}`, 'success');
    registrarGarantiasAutomaticas(ventaId, VR.carrito, null, null);

    // Imprimir ticket térmico (no bloquea ni afecta lo ya guardado)
    if (VR.config?.imprimir_automatico !== false) {
      imprimirTicketVentaRapida(ventaPayloadConIva, VR.carrito, r);
    }

    localStorage.setItem('n360_venta_nueva', JSON.stringify({
      ventaId, numero: VR.numeroVenta, total: r.total, iva: montoIva, ts: Date.now()
    }));

    await Promise.allSettled([ loadVentas(), loadKPIs(), loadProductosCache() ]);

    // Preparar el POS para la siguiente venta (no cerramos el modal, tal como
    // funciona una caja registradora real: se sigue escaneando)
    VR.carrito = [];
    VR.numeroVenta = '';
    VR.claveGuardado = null;
    if (window.N360Vuelto) N360Vuelto.reset('vr');
    if (window.N360VRCliente) N360VRCliente.quitar();   // la siguiente venta vuelve a Consumidor final
    renderCarritoVentaRapida();
    const numEl = document.getElementById('vr-num');
    if (numEl) numEl.textContent = 'Generando número…';
    generarNumeroVentaRapida();
    enfocarScannerVR();

  } catch(e) {
    console.error('confirmarVentaRapida:', e);
    const _repVR = _ventaRepetidaMsg(e);
    showToast(_repVR || (e && e.n360Aviso ? e.message : ('Error al registrar la venta: ' + (e.message||'intenta de nuevo'))), 'error');
    if (_repVR) { try { loadVentas(); } catch (_) {} }
    // La venta no se completó -- nunca se llega a imprimir, así que la
    // ventana que se abrió de antemano se cierra sola, en vez de
    // quedarse en blanco para siempre confundiendo al usuario.
    if (VR._ventanaTicketPreabierta && !VR._ventanaTicketPreabierta.closed) VR._ventanaTicketPreabierta.close();
    VR._ventanaTicketPreabierta = null;
  } finally {
    VR.procesando = false;
    if (btn) { btn.disabled = false; btn.textContent = 'Cobrar y cerrar venta'; }
    if (VR.modoPOS && window.N360POS) { try { N360POS.refrescar(); } catch (_) {} }   // botón "Cobrar C$ …" de la caja POS
  }
}

/* ---------- Ticket térmico (58mm/80mm) vía diálogo de impresión ---------- */

// Arma los datos base del recibo a partir de una venta ya guardada —
// compartido entre las 3 vías de impresión posibles.
// Columnas de la impresión directa (app nativa / USB) según el ancho elegido.
// Antes siempre eran 40. 76mm y EPSON TM-U220 se quedan en 40 (como siempre).
function columnasImpresionDirecta(ancho) {
  if (ancho === '58mm') return 32;
  if (ancho === '80mm') return 48;
  return 40;
}

function construirDatosReciboDesdeVenta(cfg, venta, items) {
  const lineasItems = (items||[]).map(i => `${cantTicket(i)}x ${i.nombre}${cfg.mostrar_sku_ticket && (i.sku || i.producto_sku) ? ` [${i.sku || i.producto_sku}]` : ''} ${fmt(round2(i.cantidad*i.precio))}`);
  return {
    nombreNegocio: cfg.nombre_ticket || S.empresaConfig?.nombre_comercial || 'Negocio360',
    encabezadoLineas: [
      'RECIBO DE VENTA',
      `No. Venta: ${venta.numero_venta}`,
      `Fecha: ${fmtFecha(venta.fecha||todayISO())}`,
      `Metodo de pago: ${venta.metodo_pago_nombre||'-'}`,
      ...(atendidoComprobante(venta) ? [`Atendido por: ${atendidoComprobante(venta)}`] : []),
      `Cliente: ${venta.cliente_id ? venta.cliente_nombre : 'Cliente'}`,
      `No. Cliente: ${venta.cliente_id ? (venta._clienteNumero||'-') : venta.numero_venta}`,
    ],
    items: lineasItems,
    totalTexto: `TOTAL: ${fmt(venta.total)}` + (window.N360Vuelto ? N360Vuelto.lineas(venta.numero_venta).map(l => `\n${l.izq}: ${l.der}`).join('') : ''),
    piePagina: '¡Gracias por su compra!',
    columnas: columnasImpresionDirecta(cfg.ancho_ticket),
  };
}

// Intenta la via mas confiable primero, y va cayendo a la siguiente
// si la anterior falla o no aplica -- nunca deja al negocio sin
// poder imprimir:
//   1) App de escritorio nativa (RAW directo a Windows, la mejor)
//   2) USB directo del navegador (WebUSB, solo Chrome/Edge)
//   3) Impresion normal de siempre (CSS + dialogo de impresion)
// Ticket de venta para RawBT (Android, 80 mm): mismos datos que el ticket normal,
// armados como texto de impresora (ver rawbt-print.js).
function elementosTicketVentaRawBT(cfg, venta, items, resumen) {
  const nombreNeg = cfg.nombre_ticket || S.empresaConfig?.nombre_comercial || 'Negocio360';
  const fechaTxt = `${fmtFecha(venta.fecha || todayISO())} ${new Date().toLocaleTimeString('es-NI', {hour:'2-digit', minute:'2-digit'})}`;
  const e = [];
  const logoRB = S.empresaConfig?.logo_principal_url || S.empresaConfig?.logo_url || '';
  if (logoRB) e.push({ t: 'logo', url: logoRB });
  e.push({ t: 'centro', texto: nombreNeg, negrita: true, grande: true });
  if (cfg.ruc_ticket) e.push({ t: 'centro', texto: 'RUC: ' + cfg.ruc_ticket });
  if (cfg.direccion_ticket) e.push({ t: 'centro', texto: cfg.direccion_ticket });
  if (cfg.telefono_ticket) e.push({ t: 'centro', texto: 'Tel: ' + cfg.telefono_ticket });
  e.push({ t: 'linea' }, { t: 'centro', texto: 'RECIBO DE VENTA', negrita: true }, { t: 'linea' });
  e.push({ t: 'fila', izq: 'No. Venta:', der: String(venta.numero_venta || ''), negrita: true });
  e.push({ t: 'fila', izq: 'Fecha:', der: fechaTxt });
  e.push({ t: 'fila', izq: 'Método de pago:', der: venta.metodo_pago_nombre || '—' });
  if (atendidoComprobante(venta)) e.push({ t: 'fila', izq: 'Atendido por:', der: atendidoComprobante(venta) });
  e.push({ t: 'linea' });
  e.push({ t: 'fila', izq: 'Cliente:', der: venta.cliente_id ? (venta.cliente_nombre || 'Cliente') : 'Cliente', negrita: true });
  e.push({ t: 'fila', izq: 'N° Cliente:', der: String(venta.cliente_id ? (venta._clienteNumero || '—') : (venta.numero_venta || '')) });
  e.push({ t: 'linea' }, { t: 'fila', izq: 'Descripción', der: 'Subtotal', negrita: true }, { t: 'linea' });
  (items || []).forEach(i => {
    const [nombreReal, ...detalle] = String(i.nombre || '').split('\n');
    e.push({ t: 'texto', texto: nombreReal + (i.escalaNombre ? ` (${i.escalaNombre})` : '') });
    if (cfg.mostrar_sku_ticket && (i.sku || i.producto_sku)) e.push({ t: 'texto', texto: '  SKU: ' + (i.sku || i.producto_sku) });
    detalle.forEach(ln => e.push({ t: 'texto', texto: '  ' + ln }));
    e.push({ t: 'fila', izq: `${cantTicket(i)} x ${fmt(precioTicket(i))}`, der: fmt(i.subtotal != null ? i.subtotal : round2(i.cantidad * i.precio)) });
  });
  e.push({ t: 'linea' });
  const r = resumen || {};
  e.push({ t: 'fila', izq: 'Subtotal', der: fmt(r.subtotal) });
  if (r.descuento > 0) e.push({ t: 'fila', izq: 'Descuento', der: '-' + fmt(r.descuento) });
  if (r.ivaPct != null ? r.ivaPct > 0 : S.ivaActivo) {
    e.push({ t: 'fila', izq: `IVA (${r.ivaPct != null ? r.ivaPct : S.ivaPorcentaje}%)`, der: fmt(r.ivaMonto != null ? r.ivaMonto : r.impuestos) });
  }
  (r.otros || []).forEach(o => e.push({ t: 'fila', izq: `${o.nombre} (${o.porcentaje}%)`, der: fmt(o.monto) }));
  e.push({ t: 'fila', izq: 'TOTAL', der: fmt(r.total), negrita: true, grande: true });
  if (window.N360Vuelto) N360Vuelto.lineas(venta.numero_venta).forEach(l => e.push({ t: 'fila', izq: l.izq, der: l.der, negrita: !!l.negrita }));
  e.push({ t: 'linea' }, { t: 'centro', texto: cfg.mensaje_pie_ticket || 'Gracias por su compra' });
  return e;
}

async function imprimirConMejorViaDisponible(venta, items, cfg, funcionCSS, resumen) {
  const cerrarVentanaPreabiertaSiNoHaceFalta = () => {
    if (VR._ventanaTicketPreabierta && !VR._ventanaTicketPreabierta.closed) VR._ventanaTicketPreabierta.close();
    VR._ventanaTicketPreabierta = null;
    if (S._ventanaTicketPreabierta && !S._ventanaTicketPreabierta.closed) S._ventanaTicketPreabierta.close();
    S._ventanaTicketPreabierta = null;
  };

  // RawBT (Android, 80 mm): solo si el negocio lo activó y el equipo es Android.
  // Si algo falla al armarlo, sigue con las vías de siempre.
  if (window.rawbtActivo && window.rawbtActivo(cfg) && resumen) {
    try {
      const itemsRB = await enriquecerItemsConCombo((items||[]).map(i => ({ ...i, combo_id: i.esCombo ? i.id : null })));
      cerrarVentanaPreabiertaSiNoHaceFalta();
      const rb = await window.rawbtImprimirElementos(elementosTicketVentaRawBT(cfg, venta, itemsRB, resumen));
      if (rb && rb.ok) return;
    } catch (e) { console.warn('RawBT falló, probando la siguiente vía:', e); }
  }

  const impresoraNativa = localStorage.getItem('n360_impresora_nativa') || '';
  if (window.negocio360Print?.disponible && impresoraNativa) {
    try {
      const bytes = construirReciboESCPOS(construirDatosReciboDesdeVenta(cfg, venta, items));
      const resultado = await window.negocio360Print.imprimir(impresoraNativa, bytes);
      if (resultado.ok) { cerrarVentanaPreabiertaSiNoHaceFalta(); return; }
      console.warn('Impresión nativa (app de escritorio) falló, probando la siguiente vía:', resultado.motivo);
    } catch (e) { console.warn('Impresión nativa dio error, probando la siguiente vía:', e); }
  }

  // Bluetooth directo (preferencia guardada en este teléfono/equipo)
  if (typeof btActivoLocal === 'function' && btActivoLocal() && typeof escposBTConectado === 'function') {
    if (!escposBTConectado()) {
      // Última oportunidad silenciosa antes de preguntar o caer a la impresión normal (máx. unos segundos)
      try { await Promise.race([reconectarBluetoothAutomatico(), new Promise(r => setTimeout(r, 6000))]); } catch (e) {}
    }
    const preguntar = typeof btPreguntarLocal === 'function' && btPreguntarLocal();
    let saltarBT = false;
    // Con la opción "preguntar" activa y sin conexión: aviso rápido para conectar en un toque.
    if (preguntar && !escposBTConectado()) {
      if (await preguntarImpresoraBT('sin_conexion') === 'normal') saltarBT = true;
    }
    for (let intento = 0; !saltarBT && intento < 3 && (escposBTConectado() || ESCPOS_BT_DEVICE); intento++) {
      const resultado = await imprimirReciboBluetooth({ ...construirDatosReciboDesdeVenta(cfg, venta, items), columnas: columnasTicketBT() });
      if (resultado.ok) { cerrarVentanaPreabiertaSiNoHaceFalta(); return; }
      console.warn('Impresión Bluetooth falló, probando la siguiente vía:', resultado.motivo);
      if (!preguntar) break;
      if (await preguntarImpresoraBT('fallo') === 'normal') break;
    }
  }

  const usarUSB = document.getElementById('vrc-usar-usb')?.checked && escposConectado();
  if (usarUSB) {
    const resultado = await imprimirReciboESCPOS(construirDatosReciboDesdeVenta(cfg, venta, items));
    if (resultado.ok) { cerrarVentanaPreabiertaSiNoHaceFalta(); return; }
    console.warn('Impresión USB (navegador) falló, cayendo a impresión normal:', resultado.motivo);
  }

  funcionCSS();
}

// Envoltorio de Venta Rápida — nunca toca la función CSS original,
// solo decide cuál vía usar primero.
function imprimirTicketVentaRapida(venta, items, resumen) {
  imprimirConMejorViaDisponible(venta, items, VR.config || {}, () => imprimirTicketVentaRapidaCSS(venta, items, resumen), resumen);
}

async function imprimirTicketVentaRapidaCSS(venta, items, resumen) {
  if (enAppAndroid()) { ticketComoPDFenApp(venta, items); return; }
  const cfg   = VR.config || {};

  // El detalle del combo se calcula UNA vez aqui -- se reutiliza tanto
  // si termina generando el PDF carta (mas abajo) como el ticket
  // termico normal. Los items del carrito tienen esCombo/id en vez de
  // combo_id -- se adaptan al formato que ya espera la funcion.
  items = await enriquecerItemsConCombo((items||[]).map(i => ({ ...i, combo_id: i.esCombo ? i.id : null })));

  // Mismo desvío que en Nueva Venta — solo se activa si el negocio
  // eligió "Carta / A4" a propósito en su configuración.
  if (cfg.ancho_ticket === 'carta') {
    // Este formato genera un PDF para descargar, nunca usa la ventana
    // de ticket -- si se había abierto una de antemano (por si acaso),
    // se cierra aquí para no dejarla en blanco.
    if (VR._ventanaTicketPreabierta && !VR._ventanaTicketPreabierta.closed) VR._ventanaTicketPreabierta.close();
    VR._ventanaTicketPreabierta = null;
    (async () => {
      try {
        const doc = await generarComprobanteCartaPDF('venta', {
          userId: S.userId, numero: venta.numero_venta, fecha: fmtFecha(venta.fecha || todayISO()),
          cliente_nombre: venta.cliente_nombre, cliente_id: venta.cliente_id || null, subtotal: venta.subtotal, descuento: venta.descuento,
          impuesto: venta.impuesto, iva_porcentaje: venta.iva_porcentaje, total: venta.total,
          metodo_pago: venta.metodo_pago_nombre, observaciones: venta.observaciones, atendido_por: atendidoComprobante(venta),
          empresaNombre: cfg.nombre_ticket || S.empresaConfig?.nombre_comercial || 'Mi Negocio',
          empresaDireccion: S.empresaConfig?.direccion || '', empresaTelefono: S.empresaConfig?.telefono || S.empresaConfig?.whatsapp || '',
          empresaRuc: S.empresaConfig?.ruc || '', moneda_simbolo: monedaParaMostrar(S.empresaConfig?.moneda),
        }, (items||[]).map(i => ({
          nombre: i.nombre || i.producto_nombre || "Ítem", cantidad: i.cantidad, precio: i.precio,
          descuento: i.descuento||0, subtotal: round2(i.cantidad*i.precio),
          sku: i.sku || i.producto_sku || null, producto_id: i.producto_id || i.id || null,
        })));
        entregarPDFRecibo(doc, `Comprobante_${venta.numero_venta}.pdf`, cfg.descargar_pdf_automatico !== false);
      } catch (e) {
        console.warn('No se pudo generar el comprobante carta:', e);
        showToast('No se pudo generar el comprobante', 'error');
      }
    })();
    return;
  }

  const anchosValidos = ['58mm','76mm','80mm'];
  const esEpson = cfg.ancho_ticket === 'epson_tmu220';
  // EPSON TM-U220: impresora real de matriz de puntos, papel de 76mm,
  // con fuente monoespaciada (Courier) -- lo mas parecido a como se
  // ve un recibo real de esa impresora, en vez del texto moderno de
  // siempre.
  const ancho = esEpson ? '76mm' : (anchosValidos.includes(cfg.ancho_ticket) ? cfg.ancho_ticket : '80mm');
  const fontFamily = esEpson ? "'Courier New', Courier, monospace" : 'Arial, Helvetica, sans-serif';
  const nombreNegocio = cfg.nombre_ticket || S.empresaConfig?.nombre_comercial || 'Negocio360';
  const logoUrl = S.empresaConfig?.logo_principal_url || S.empresaConfig?.logo_url || '';
  const logoMaxW = ancho === '58mm' ? 70 : ancho === '76mm' ? 85 : 95;
  // En 58mm hay menos ancho real de impresión (los térmicos de 58mm
  // suelen ser 203dpi, ~384 puntos de ancho) — con la misma letra que
  // 80mm, el texto se ve apretado o se corta en impresoras baratas.
  const fsBase = ancho === '58mm' ? 9.5 : 11;
  const fsTotal = ancho === '58mm' ? 11.5 : 13;
  const fsNombre = ancho === '58mm' ? 12 : 13;
  // La fecha impresa debe ser la fecha REAL de la venta (la que se
  // eligió al crearla), no siempre "ahora mismo" -- la hora sí queda
  // como la hora real de impresión, ya que eso no se guarda aparte.
  const fechaTxt = `${fmtFecha(venta.fecha || todayISO())} ${new Date().toLocaleTimeString('es-NI', {hour:'2-digit', minute:'2-digit'})}`;

  // Se usan <div> en vez de <table> para cada línea -- confirmado
  // con una factura real (All Plastic Mayorista) que el patrón de
  // tabla, en esta impresora especifica, podía imprimir el nombre
  // del producto y el subtotal de la fila siguiente pegados en la
  // misma línea física ("...1X50X20NIO 275.00", sin espacio) — el
  // controlador comprime demasiado el espacio entre filas de tabla.
  // Los <div class="fila-dato"> que ya se usan arriba (Cliente,
  // Fecha, etc.) nunca tuvieron ese problema, así que se usa el
  // mismo patrón aquí también, por seguridad y consistencia.
  const filas = items.map(i => {
    // El nombre puede venir con detalle de combo agregado (varias
    // lineas separadas por salto de linea) -- un <div> normal en HTML
    // colapsa los saltos de linea en espacios, asi que cada linea se
    // separa explicitamente en su propio <div> para que se vea igual
    // que en el PDF: el nombre real arriba (junto al precio), y el
    // listado de productos del combo debajo, uno por linea -- crece
    // solo lo que necesite, sea un combo chico o uno con muchos productos.
    const [nombreReal, ...lineasDetalle] = String(i.nombre || '').split('\n');
    const detalleHtml = lineasDetalle.map(ln => `<div style="font-size:10.5px;color:#000">${esc(ln)}</div>`).join('');
    return `
    <div style="margin-top:5px">${esc(nombreReal)}${i.escalaNombre ? ` (${esc(i.escalaNombre)})` : ''}</div>
    ${cfg.mostrar_sku_ticket && (i.sku || i.producto_sku) ? `<div style="font-size:11px;color:#000;font-weight:600">SKU: ${esc(i.sku || i.producto_sku)}</div>` : ''}
    ${detalleHtml}
    <div class="fila-dato"><span>${cantTicket(i)} x ${fmt(precioTicket(i))}</span><span>${fmt(round2(i.cantidad*i.precio))}</span></div>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Ticket ${esc(venta.numero_venta)}</title>
<style>
  @page { size: ${ancho} auto; margin: 0; }
  * { box-sizing: border-box; }
  body {
    width: ${ancho}; margin: 0 auto; padding: 6px 8px;
    font-family: ${fontFamily}; font-size: ${fsBase}px; color: #000;
    ${esEpson ? 'line-height:1.3;' : ''}
    /* Nunca cortar una palabra a la mitad -- si no cabe completa en
       la línea, que baje entera a la siguiente. Esto protege lo que
       el navegador decide, aunque el problema real reportado (una
       palabra corta como "Marin" partida en "Ma"/"rim") viene del
       controlador de Windows de esa impresora al convertir la
       página a puntos, no de este CSS -- por eso también se ofrece
       la impresión directa (USB/nativa) como solución definitiva. */
    word-break: keep-all; overflow-wrap: normal; white-space: normal;
  }
  .centro { text-align: center; }
  .negrita { font-weight: 700; }
  .linea { border-top: 1px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 1px 0; font-size: ${fsBase}px; }
  .total-row td { font-weight: 700; font-size: ${fsTotal}px; padding-top: 4px; }
  .ticket-logo { max-width: ${logoMaxW}px; max-height: 60px; object-fit: contain; margin: 0 auto 4px; display: block; }
  .fila-dato { display: flex; justify-content: space-between; gap: 6px; }
  /* Nombres largos: nunca empujan ni tapan el precio (el texto baja de línea; el monto queda fijo a la derecha). */
  .fila-dato > :first-child { min-width: 0; overflow-wrap: anywhere; }
  .fila-dato > :last-child { flex-shrink: 0; white-space: nowrap; text-align: right; }
  body > div { overflow-wrap: anywhere; }
</style></head>
<body>
  ${logoUrl ? `<img class="ticket-logo" src="${esc(logoUrl)}" alt="" onerror="this.style.display='none'"/>` : ''}
  <div class="centro negrita" style="font-size:${fsNombre}px">${esc(nombreNegocio)}</div>
  ${cfg.ruc_ticket ? `<div class="centro">RUC: ${esc(cfg.ruc_ticket)}</div>` : ''}
  ${cfg.direccion_ticket ? `<div class="centro">${esc(cfg.direccion_ticket)}</div>` : ''}
  ${cfg.telefono_ticket ? `<div class="centro">Tel: ${esc(cfg.telefono_ticket)}</div>` : ''}
  <div class="linea"></div>
  <div class="centro negrita">RECIBO DE VENTA</div>
  <div class="linea"></div>
  <div class="fila-dato"><span>No. Venta:</span><b>${esc(venta.numero_venta)}</b></div>
  <div class="fila-dato"><span>Fecha:</span><span>${esc(fechaTxt)}</span></div>
  <div class="fila-dato"><span>Método de pago:</span><span>${esc(venta.metodo_pago_nombre||'—')}</span></div>
  ${atendidoComprobante(venta) ? `<div class="fila-dato"><span>Atendido por:</span><span>${esc(atendidoComprobante(venta))}</span></div>` : ''}
  <div class="linea"></div>
  <div class="fila-dato negrita"><span>Cliente:</span><span>${esc(venta.cliente_id ? venta.cliente_nombre : 'Cliente')}</span></div>
  <div class="fila-dato"><span>N° Cliente:</span><span>${esc(venta.cliente_id ? (venta._clienteNumero||'—') : venta.numero_venta)}</span></div>
  <div class="linea"></div>
  <div class="fila-dato negrita"><span>Descripción</span><span>Subtotal</span></div>
  <div class="linea"></div>
  ${filas}
  <div class="linea"></div>
  <div class="fila-dato"><span>Subtotal</span><span>${fmt(resumen.subtotal)}</span></div>
  ${resumen.ivaActivo ? `<div class="fila-dato"><span>IVA (${resumen.ivaPct}%)</span><span>${fmt(resumen.impuesto)}</span></div>` : ''}
  <div class="fila-dato negrita" style="font-size:${fsTotal}px;margin-top:4px"><span>TOTAL</span><span>${fmt(resumen.total)}</span></div>
  ${Number(resumen.retencionIr)>0 ? `<div class="fila-dato"><span>Retención IR${resumen.retencionPct?` (${resumen.retencionPct}%)`:''}</span><span>-${fmt(resumen.retencionIr)}</span></div><div class="fila-dato negrita"><span>Total a pagar</span><span>${fmt(resumen.total - resumen.retencionIr)}</span></div>` : ''}
  ${window.N360Vuelto ? N360Vuelto.ticketHTML(venta.numero_venta) : ''}
  <div class="linea"></div>
  <div class="centro">${esc(cfg.mensaje_pie_ticket || 'Gracias por su compra')}</div>
</body></html>`;

  // Plantilla de diseño elegida por el negocio (si no eligió ninguna, o es
  // "Clásico", o algo falla: se imprime exactamente el ticket de arriba).
  const htmlPlantilla = n360HtmlPlantilla(cfg, esEpson, () => n360DatosTicket(cfg, venta, items,
    [{ etq: 'Subtotal', monto: resumen.subtotal }]
      .concat(resumen.ivaActivo ? [{ etq: `IVA (${resumen.ivaPct}%)`, monto: resumen.impuesto }] : []),
    resumen.total,
    Number(resumen.retencionIr) > 0 ? [{ etq: `Retención IR${resumen.retencionPct ? ` (${resumen.retencionPct}%)` : ''}`, monto: -resumen.retencionIr },
                                       { etq: 'Total a pagar', monto: resumen.total - resumen.retencionIr, negrita: true }] : [],
    fechaTxt, ancho, i => round2(i.cantidad * i.precio)));

  // Reutiliza la ventana que ya se abrió DE INMEDIATO al hacer clic
  // en "Confirmar" (antes de guardar la venta) -- así el navegador
  // nunca la bloquea, ya que window.open() ocurrió en el instante
  // exacto del clic. Si por algún motivo no existe (ej. reimpresión
  // manual desde el historial, fuera de este flujo), se abre una
  // nueva como respaldo.
  let win = (VR._ventanaTicketPreabierta && !VR._ventanaTicketPreabierta.closed)
    ? VR._ventanaTicketPreabierta
    : window.open('', '_blank', 'width=380,height=600');
  VR._ventanaTicketPreabierta = null;
  // Si el navegador bloquea la ventana emergente, se imprime igual desde un marco oculto
  // dentro de la misma página (no necesita permiso de pop-ups).
  if (!win) win = ventanaImpresionSinPopup();
  if (!win) {
    showToast('⚠️ El navegador bloqueó la ventana de impresión (permite pop-ups para imprimir el ticket)', 'error');
    return;
  }
  win.document.open();
  win.document.write(htmlPlantilla || html);
  win.document.close();
  let yaImprimio = false;
  const imprimirUnaVez = () => {
    if (yaImprimio) return;
    yaImprimio = true;
    win.focus();
    win.print();
  };
  // BUG REAL CORREGIDO: el ticket se imprimía apenas cargaba la
  // página (o tras 400ms de respaldo), SIN esperar a que el logo
  // remoto (una imagen que viene de Supabase Storage, puede tardar
  // más que eso) terminara de descargar -- si tardaba de más, el
  // logo no aparecía en el ticket impreso, y además la altura
  // automática de la página (@page { size: Xmm auto }) se calculaba
  // ANTES de que el logo ocupara su espacio real, cortando el
  // ticket. Ahora, si hay logo, se espera a que termine de cargar
  // (bien o mal) antes de imprimir -- con un tope de seguridad más
  // generoso (1500ms) por si la imagen nunca dispara ningún evento.
  const imgLogo = logoUrl ? win.document.querySelector('.ticket-logo') : null;
  if (imgLogo && !imgLogo.complete) {
    imgLogo.addEventListener('load', imprimirUnaVez);
    imgLogo.addEventListener('error', imprimirUnaVez);
    setTimeout(() => { try { imprimirUnaVez(); } catch{} }, 1500);
  } else {
    win.onload = imprimirUnaVez;
    // Respaldo por si onload no dispara en algunos navegadores (no duplica
    // la impresión gracias a la bandera "yaImprimio")
    setTimeout(() => { try { imprimirUnaVez(); } catch{} }, 400);
  }
}

/* ============================================================
   TICKET DE IMPRESIÓN — "Nueva Venta" (wizard manual)
   Reutiliza la MISMA configuración de ticket que Venta rápida
   (tabla configuracion_venta_rapida: ancho de papel, nombre del
   negocio, RUC, teléfono, dirección y mensaje al pie), para que
   configurar el ticket desde cualquiera de los dos módulos
   aplique a ambos. Es una función aislada e independiente de
   imprimirTicketVentaRapida(): no la modifica ni depende de ella,
   para no arriesgar el funcionamiento ya probado de Venta rápida.
   ============================================================ */
// Mismo criterio que en Venta Rápida — usa la función compartida de
// prioridad (nativo → USB navegador → CSS).
/* Respaldo de impresión sin ventana emergente: un marco oculto dentro de la misma página.
   Se usa solo si el navegador bloqueó la ventana del ticket. Se quita solo después de imprimir. */
function ventanaImpresionSinPopup() {
  try {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    f.setAttribute('tabindex', '-1');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none';
    document.body.appendChild(f);
    const w = f.contentWindow;
    if (!w) { f.remove(); return null; }
    const quitar = () => setTimeout(() => { try { f.remove(); } catch (_) {} }, 1500);
    try { w.addEventListener('afterprint', quitar); } catch (_) {}
    setTimeout(() => { try { f.remove(); } catch (_) {} }, 180000);
    return w;
  } catch (e) { console.warn('ventanaImpresionSinPopup:', e); return null; }
}
/* ============================================================
   PLANTILLAS DE TICKET (ticket-plantillas.js)
   Solo para la impresión del navegador en 58/76/80 mm. Los montos y
   textos salen de aquí, ya calculados; la plantilla solo decide cómo
   se ven. Si no hay plantilla, es "Clásico" o algo falla → null, y se
   imprime el ticket clásico de siempre.
   ============================================================ */
function n360DatosTicket(cfg, venta, items, totales, total, despues, fechaTxt, ancho, subtotalDe) {
  return {
    ancho, simbolo: sym(), conv: n => convertirParaMostrar(parseFloat(n || 0), S.moneda),
    negocio: {
      nombre: cfg.nombre_ticket || S.empresaConfig?.nombre_comercial || 'Negocio360',
      ruc: cfg.ruc_ticket || '', rucEmpresa: S.empresaConfig?.ruc || '',
      direccion: cfg.direccion_ticket || '', telefono: cfg.telefono_ticket || '',
      logo: S.empresaConfig?.logo_principal_url || S.empresaConfig?.logo_url || '',
    },
    venta: {
      numero: venta.numero_venta || '', fecha: fechaTxt, metodo: venta.metodo_pago_nombre || '—',
      atendido: atendidoComprobante(venta) || '',
      cliente: venta.cliente_id ? (venta.cliente_nombre || '') : '',
      clienteNumero: venta.cliente_id ? (venta._clienteNumero || '') : '',
    },
    items: (items || []).map(i => {
      const [nombreReal, ...lineasDetalle] = String(i.nombre || '').split('\n');
      return {
        nombre: nombreReal + (i.escalaNombre ? ` (${i.escalaNombre})` : ''), detalle: lineasDetalle,
        sku: cfg.mostrar_sku_ticket ? (i.sku || i.producto_sku || '') : '',
        cant: cantTicket(i), precio: Number(precioTicket(i)) || 0, subtotal: Number(subtotalDe(i)) || 0,
      };
    }),
    totales, total: Number(total) || 0, despues: despues || [],
    vueltoHTML: window.N360Vuelto ? N360Vuelto.ticketHTML(venta.numero_venta) : '',
    pie: cfg.mensaje_pie_ticket || 'Gracias por su compra',
  };
}
function n360HtmlPlantilla(cfg, esEpson, armarDatos) {
  try {
    if (esEpson || !window.N360TicketPlantillas || !N360TicketPlantillas.usaPlantilla(cfg && cfg.diseno_ticket)) return null;
    return N360TicketPlantillas.render(cfg.diseno_ticket, armarDatos()) || null;
  } catch (e) { console.warn('Plantilla de ticket: se imprime el clásico.', e); return null; }
}
function imprimirTicketNuevaVenta(venta, items, resumen) {
  imprimirConMejorViaDisponible(venta, items, VR.config || {}, () => imprimirTicketNuevaVentaCSS(venta, items, resumen), resumen);
}

async function imprimirTicketNuevaVentaCSS(venta, items, resumen) {
  if (enAppAndroid()) { ticketComoPDFenApp(venta, items); return; }
  const cfg   = VR.config || {};

  // Mismo criterio que en Venta Rápida: se calcula una vez aquí y se
  // reutiliza tanto si termina generando el PDF carta como el ticket
  // térmico normal más abajo.
  items = await enriquecerItemsConCombo((items||[]).map(i => ({ ...i, combo_id: i.esCombo ? i.id : null })));


  // Si el negocio eligió "Carta / A4" en su configuración de ticket,
  // se genera el comprobante de hoja completa en vez del ticket
  // térmico — nunca al revés: si configuraron 58/76/80mm, esto nunca
  // se activa, y todo sigue exactamente igual que siempre.
  if (cfg.ancho_ticket === 'carta') {
    // Este formato genera un PDF para descargar, nunca usa la ventana
    // de ticket -- si se había abierto una de antemano (por si acaso),
    // se cierra aquí para no dejarla en blanco.
    if (S._ventanaTicketPreabierta && !S._ventanaTicketPreabierta.closed) S._ventanaTicketPreabierta.close();
    S._ventanaTicketPreabierta = null;
    (async () => {
      try {
        const doc = await generarComprobanteCartaPDF('venta', {
          userId: S.userId, numero: venta.numero_venta, fecha: fmtFecha(venta.fecha || todayISO()),
          cliente_nombre: venta.cliente_nombre, cliente_id: venta.cliente_id || null, subtotal: venta.subtotal, descuento: venta.descuento,
          impuesto: venta.impuesto, iva_porcentaje: venta.iva_porcentaje, total: venta.total,
          metodo_pago: venta.metodo_pago_nombre, observaciones: venta.observaciones, atendido_por: atendidoComprobante(venta),
          empresaNombre: cfg.nombre_ticket || S.empresaConfig?.nombre_comercial || 'Mi Negocio',
          empresaDireccion: S.empresaConfig?.direccion || '', empresaTelefono: S.empresaConfig?.telefono || S.empresaConfig?.whatsapp || '',
          empresaRuc: S.empresaConfig?.ruc || '', moneda_simbolo: monedaParaMostrar(S.empresaConfig?.moneda),
        }, (items||[]).map(i => ({
          nombre: i.nombre || i.producto_nombre || "Ítem", cantidad: i.cantidad, precio: i.precio,
          descuento: i.descuento||0, subtotal: i.subtotal!=null ? i.subtotal : round2(i.cantidad*i.precio),
          sku: i.sku || i.producto_sku || null, producto_id: i.producto_id || i.id || null,
        })));
        entregarPDFRecibo(doc, `Comprobante_${venta.numero_venta}.pdf`, cfg.descargar_pdf_automatico !== false);
      } catch (e) {
        console.warn('No se pudo generar el comprobante carta:', e);
        showToast('No se pudo generar el comprobante', 'error');
      }
    })();
    return;
  }

  const anchosValidos = ['58mm','76mm','80mm'];
  const esEpson = cfg.ancho_ticket === 'epson_tmu220';
  const ancho = esEpson ? '76mm' : (anchosValidos.includes(cfg.ancho_ticket) ? cfg.ancho_ticket : '80mm');
  const fontFamily = esEpson ? "'Courier New', Courier, monospace" : 'Arial, Helvetica, sans-serif';
  const nombreNegocio = cfg.nombre_ticket || S.empresaConfig?.nombre_comercial || 'Negocio360';
  const logoUrl = S.empresaConfig?.logo_principal_url || S.empresaConfig?.logo_url || '';
  const logoMaxW = ancho === '58mm' ? 70 : ancho === '76mm' ? 85 : 95;
  const fsBase = ancho === '58mm' ? 9.5 : 11;
  const fsTotal = ancho === '58mm' ? 11.5 : 13;
  const fsNombre = ancho === '58mm' ? 12 : 13;
  // Misma corrección que en Venta Rápida: fecha real de la venta, no
  // siempre "ahora mismo".
  const fechaTxt = `${fmtFecha(venta.fecha || todayISO())} ${new Date().toLocaleTimeString('es-NI', {hour:'2-digit', minute:'2-digit'})}`;

  // Mismo cambio que en Venta Rápida: divs en vez de tabla, para
  // evitar que el nombre del producto y el subtotal se impriman
  // pegados en la misma línea física en esta impresora.
  const filas = (items||[]).map(i => {
    // Mismo criterio que en Venta Rápida: el nombre puede traer el
    // detalle del combo en lineas separadas por salto de linea -- se
    // separan en sus propios <div> (un <div> normal colapsa los
    // saltos de linea), asi el nombre real queda arriba junto al
    // precio, y el listado de productos crece debajo lo que haga falta.
    const [nombreReal, ...lineasDetalle] = String(i.nombre || '').split('\n');
    const detalleHtml = lineasDetalle.map(ln => `<div style="font-size:10.5px;color:#000">${esc(ln)}</div>`).join('');
    return `
    <div style="margin-top:5px">${esc(nombreReal)}${i.escalaNombre ? ` (${esc(i.escalaNombre)})` : ''}</div>
    ${cfg.mostrar_sku_ticket && (i.sku || i.producto_sku) ? `<div style="font-size:11px;color:#000;font-weight:600">SKU: ${esc(i.sku || i.producto_sku)}</div>` : ''}
    ${detalleHtml}
    <div class="fila-dato"><span>${cantTicket(i)} x ${fmt(precioTicket(i))}</span><span>${fmt(i.subtotal!=null ? i.subtotal : round2(i.cantidad*i.precio))}</span></div>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Ticket ${esc(venta.numero_venta)}</title>
<style>
  @page { size: ${ancho} auto; margin: 0; }
  * { box-sizing: border-box; }
  body {
    width: ${ancho}; margin: 0 auto; padding: 6px 8px;
    font-family: ${fontFamily}; font-size: ${fsBase}px; color: #000;
    ${esEpson ? 'line-height:1.3;' : ''}
    /* Nunca cortar una palabra a la mitad -- el problema real
       reportado (ej. "Marin" partido en "Ma"/"rim") viene del
       controlador de Windows de esa impresora al convertir la
       página a puntos, no de este CSS -- por eso también se ofrece
       la impresión directa (USB/nativa) como solución definitiva. */
    word-break: keep-all; overflow-wrap: normal; white-space: normal;
  }
  .centro { text-align: center; }
  .negrita { font-weight: 700; }
  .linea { border-top: 1px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 1px 0; font-size: ${fsBase}px; }
  .total-row td { font-weight: 700; font-size: ${fsTotal}px; padding-top: 4px; }
  .ticket-logo { max-width: ${logoMaxW}px; max-height: 60px; object-fit: contain; margin: 0 auto 4px; display: block; }
  .fila-dato { display: flex; justify-content: space-between; gap: 6px; }
  /* Nombres largos: nunca empujan ni tapan el precio (el texto baja de línea; el monto queda fijo a la derecha). */
  .fila-dato > :first-child { min-width: 0; overflow-wrap: anywhere; }
  .fila-dato > :last-child { flex-shrink: 0; white-space: nowrap; text-align: right; }
  body > div { overflow-wrap: anywhere; }
</style></head>
<body>
  ${logoUrl ? `<img class="ticket-logo" src="${esc(logoUrl)}" alt="" onerror="this.style.display='none'"/>` : ''}
  <div class="centro negrita" style="font-size:${fsNombre}px">${esc(nombreNegocio)}</div>
  ${cfg.ruc_ticket ? `<div class="centro">RUC: ${esc(cfg.ruc_ticket)}</div>` : ''}
  ${cfg.direccion_ticket ? `<div class="centro">${esc(cfg.direccion_ticket)}</div>` : ''}
  ${cfg.telefono_ticket ? `<div class="centro">Tel: ${esc(cfg.telefono_ticket)}</div>` : ''}
  <div class="linea"></div>
  <div class="centro negrita">RECIBO DE VENTA</div>
  <div class="linea"></div>
  <div class="fila-dato"><span>No. Venta:</span><b>${esc(venta.numero_venta)}</b></div>
  <div class="fila-dato"><span>Fecha:</span><span>${esc(fechaTxt)}</span></div>
  <div class="fila-dato"><span>Método de pago:</span><span>${esc(venta.metodo_pago_nombre||'—')}</span></div>
  ${atendidoComprobante(venta) ? `<div class="fila-dato"><span>Atendido por:</span><span>${esc(atendidoComprobante(venta))}</span></div>` : ''}
  <div class="linea"></div>
  <div class="fila-dato negrita"><span>Cliente:</span><span>${esc(venta.cliente_id ? venta.cliente_nombre : 'Cliente')}</span></div>
  <div class="fila-dato"><span>N° Cliente:</span><span>${esc(venta.cliente_id ? (venta._clienteNumero||'—') : venta.numero_venta)}</span></div>
  <div class="linea"></div>
  <div class="fila-dato negrita"><span>Descripción</span><span>Subtotal</span></div>
  <div class="linea"></div>
  ${filas}
  <div class="linea"></div>
  <div class="fila-dato"><span>Subtotal</span><span>${fmt(resumen.subtotal)}</span></div>
  ${resumen.descuento>0 ? `<div class="fila-dato"><span>Descuento</span><span>-${fmt(resumen.descuento)}</span></div>` : ''}
  ${(resumen.ivaPct != null ? resumen.ivaPct > 0 : S.ivaActivo) ? `<div class="fila-dato"><span>IVA (${resumen.ivaPct != null ? resumen.ivaPct : S.ivaPorcentaje}%)</span><span>${fmt(resumen.ivaMonto != null ? resumen.ivaMonto : resumen.impuestos)}</span></div>` : ''}
  ${(resumen.otros||[]).map(o => `<div class="fila-dato"><span>${esc(o.nombre)} (${o.porcentaje}%)</span><span>${fmt(o.monto)}</span></div>`).join('')}
  <div class="fila-dato negrita" style="font-size:${fsTotal}px;margin-top:4px"><span>TOTAL</span><span>${fmt(resumen.total)}</span></div>
  ${window.N360Vuelto ? N360Vuelto.ticketHTML(venta.numero_venta) : ''}
  <div class="linea"></div>
  <div class="centro">${esc(cfg.mensaje_pie_ticket || 'Gracias por su compra')}</div>
</body></html>`;

  // Plantilla de diseño elegida por el negocio (si no eligió ninguna, o es
  // "Clásico", o algo falla: se imprime exactamente el ticket de arriba).
  const htmlPlantilla = n360HtmlPlantilla(cfg, esEpson, () => n360DatosTicket(cfg, venta, items,
    [{ etq: 'Subtotal', monto: resumen.subtotal }]
      .concat(resumen.descuento > 0 ? [{ etq: 'Descuento', monto: -resumen.descuento }] : [])
      .concat((resumen.ivaPct != null ? resumen.ivaPct > 0 : S.ivaActivo) ? [{ etq: `IVA (${resumen.ivaPct != null ? resumen.ivaPct : S.ivaPorcentaje}%)`, monto: resumen.ivaMonto != null ? resumen.ivaMonto : resumen.impuestos }] : [])
      .concat((resumen.otros || []).map(o => ({ etq: `${o.nombre} (${o.porcentaje}%)`, monto: o.monto }))),
    resumen.total, [], fechaTxt, ancho, i => (i.subtotal != null ? i.subtotal : round2(i.cantidad * i.precio))));

  // Reutiliza la ventana que ya se abrió DE INMEDIATO al hacer clic en
  // "Confirmar e imprimir" (antes de guardar la venta) -- mismo motivo
  // exacto que en Venta Rápida.
  let win = (S._ventanaTicketPreabierta && !S._ventanaTicketPreabierta.closed)
    ? S._ventanaTicketPreabierta
    : window.open('', '_blank', 'width=380,height=600');
  S._ventanaTicketPreabierta = null;
  // Si el navegador bloquea la ventana emergente, se imprime igual desde un marco oculto
  // dentro de la misma página (no necesita permiso de pop-ups).
  if (!win) win = ventanaImpresionSinPopup();
  if (!win) {
    showToast('⚠️ El navegador bloqueó la ventana de impresión (permite pop-ups para imprimir el ticket)', 'error');
    return;
  }
  win.document.open();
  win.document.write(htmlPlantilla || html);
  win.document.close();
  let yaImprimio = false;
  const imprimirUnaVez = () => {
    if (yaImprimio) return;
    yaImprimio = true;
    win.focus();
    win.print();
  };
  // Mismo bug real corregido que en Venta Rápida: esperar a que el
  // logo remoto termine de cargar (bien o mal) antes de imprimir,
  // en vez de imprimir de inmediato sin esperarlo.
  const imgLogo = logoUrl ? win.document.querySelector('.ticket-logo') : null;
  if (imgLogo && !imgLogo.complete) {
    imgLogo.addEventListener('load', imprimirUnaVez);
    imgLogo.addEventListener('error', imprimirUnaVez);
    setTimeout(() => { try { imprimirUnaVez(); } catch{} }, 1500);
  } else {
    win.onload = imprimirUnaVez;
    setTimeout(() => { try { imprimirUnaVez(); } catch{} }, 400);
  }
}

/* ---------- Abrir configuración del ticket desde "Nueva Venta" ---------- */
async function abrirConfigTicketNuevaVenta() {
  if (!S.userId) { showToast('Espera a que cargue tu sesión…', 'error'); return; }
  await cargarConfigVentaRapida();
  abrirConfigVentaRapida(true, 'nv');
}

/* ============================================================
   FILTROS Y BÚSQUEDA
   ============================================================ */
window.setFiltro      = setFiltro;
window.buscarVentas   = buscarVentas;
window.paginaAnterior = paginaAnterior;
window.paginaSiguiente= paginaSiguiente;
window.abrirDetalle   = abrirDetalle;
window.abrirNuevaVenta= abrirNuevaVenta;
window.cerrarModalVenta=cerrarModalVenta;
window.closeModal     = closeModal;
window.loadVentas     = loadVentas;
window.selectClienteOpcion = selectClienteOpcion;
window.buscarClientes = buscarClientes;
window.seleccionarCliente = seleccionarCliente;
window.buscarProductosParaVenta = buscarProductosParaVenta;
window.agregarAlCarrito = agregarAlCarrito;
window.cambiarCantidad  = cambiarCantidad;
window.cambiarDescuento = cambiarDescuento;
window.removeFromCarrito= removeFromCarrito;
window.pasoSiguiente  = pasoSiguiente;
window.pasoAnterior   = pasoAnterior;
window.seleccionarMetodoPago = seleccionarMetodoPago;
window.confirmarVenta = confirmarVenta;
window.abrirConfigTicketNuevaVenta = abrirConfigTicketNuevaVenta;
window.imprimirTicketNuevaVenta    = imprimirTicketNuevaVenta;
window.anularVenta    = anularVenta;
window.abrirConfirmarAnular = abrirConfirmarAnular;
window.toggleTheme    = toggleTheme;
window.toggleSidebar  = toggleSidebar;
window.navigate       = navigate;
window.toggleIva       = toggleIva;
window.toggleUsarBTVR = toggleUsarBTVR;
window.conectarImpresoraBTDesdeUI = conectarImpresoraBTDesdeUI;
window.probarImpresoraBT = probarImpresoraBT;
window.desconectarBTDesdeUI = desconectarBTDesdeUI;
window.agregarOtroImpuesto = agregarOtroImpuesto;
window.quitarOtroImpuesto = quitarOtroImpuesto;
window.cambiarIvaPorcentaje = cambiarIvaPorcentaje;

/* ============================================================
   VENTA RÁPIDA — exports
   ============================================================ */
window.abrirVentaRapida         = abrirVentaRapida;
window.abrirConfigVentaRapida   = abrirConfigVentaRapida;
window.cerrarConfigVentaRapida  = cerrarConfigVentaRapida;
window.vrToggleIvaConfig        = vrToggleIvaConfig;
window.guardarConfigVentaRapida = guardarConfigVentaRapida;
window.cambiarCantidadVR        = cambiarCantidadVR;
window.removeFromCarritoVR      = removeFromCarritoVR;
window.seleccionarMetodoPagoVR  = seleccionarMetodoPagoVR;
window.confirmarCerrarVentaRapida = confirmarCerrarVentaRapida;
window.confirmarVentaRapida     = confirmarVentaRapida;

/* ============================================================
   CERRAR DROPDOWNS AL HACER CLICK FUERA
   ============================================================ */
document.addEventListener('click', e => {
  const dropdowns = [
    { input:'cliente-search-input', results:'clientes-results' },
    { input:'prod-search-input',    results:'prod-results' },
    { input:'serv-search-input',    results:'serv-results' },
  ];
  dropdowns.forEach(({ input, results }) => {
    const inp = document.getElementById(input);
    const res = document.getElementById(results);
    if (res && inp && !inp.contains(e.target) && !res.contains(e.target)) {
      res.classList.remove('open');
    }
  });
});

/* ============================================================
   KEYBOARD SHORTCUT
   ============================================================ */
document.addEventListener('keydown', e => {
  if (e.key==='Escape') {
    liberarNumeroVentaNormal();
    closeModal('modal-venta');
    closeModal('modal-detalle');
    closeModal('modal-anular');
  }
});

/* ============================================================
   INIT PRINCIPAL
   ============================================================ */
async function initVentas() {
  // Tema
  applyTheme(localStorage.getItem('n360_theme') || 'light');

  // Fecha en header
  const now = new Date();
  const fechaEl = document.getElementById('header-fecha');
  if (fechaEl) fechaEl.textContent = now.toLocaleDateString('es-NI', { day:'numeric', month:'long', year:'numeric' });

  try {
    // 1. Sesión
    // BUG REAL CORREGIDO: getUser() siempre valida contra el servidor
    // (requiere red) -- si habia un corte de internet momentaneo,
    // esto fallaba con error de red, y el codigo lo trataba IGUAL que
    // "no tiene sesion", mandando a la persona al login aunque su
    // sesion siguiera siendo valida. Ahora se revisa primero la
    // sesion YA GUARDADA localmente (getSession, no necesita red) --
    // solo se manda al login si de verdad no hay ninguna sesion
    // guardada, nunca por un simple problema de conexion.
    const { data: { session } } = await sb.auth.getSession();
    if (!session?.user) { window.location.href = 'login.html'; return; }
    const user = session.user;

    S.userId    = user.id;
    S.userEmail = user.email;
    // Caja segura: reintenta, sin molestar, movimientos que quedaron pendientes por una falla anterior
    setTimeout(async () => { try { await N360CajaSegura.reintentarPendientes(sb, user.id); } catch (_) {} try { iniciarRevisionCaja(); avisarVentasSinCajaRecientes(); } catch (_) {} }, 3000);

    if (user.email) checkAdminAccess(user.email);

    await cargarEstadoStockCompartido();

    // 2. Config empresa
    await loadEmpresaConfig(user.id);
    cargarImpuestosCatalogo().catch(()=>{});
    // Bluetooth: si el negocio lo tiene activo, intenta reconectar la impresora recordada (sin avisos si no se puede)
    try { iniciarPildoraBT(); } catch (e) {}
    if (typeof btActivoLocal === 'function' && btActivoLocal() && typeof reconectarBluetoothAutomatico === 'function') {
      reconectarBluetoothAutomatico().then(r => {
        if (r && r.ok) { showToast('📱 Impresora reconectada: ' + (r.nombre || 'Bluetooth')); refrescarEstadoBT(); }
      }).catch(() => {});
    }

    // 3. Perfil usuario
    const profile = await loadUserProfile(user.id);
    if (profile) renderUserInfo(profile, user.email);
    else {
      document.getElementById('header-name').textContent   = user.email?.split('@')[0] || 'Usuario';
      document.getElementById('header-avatar').textContent = (user.email||'U')[0].toUpperCase();
    }

    // 4. Mostrar app
    document.getElementById('loader').classList.add('hidden');
    document.getElementById('app').style.display = 'flex';

    // 5. Cargar datos en paralelo
    await Promise.allSettled([
      loadMetodosPago(),
      loadProductosCache(),
      loadClientesCache(),
      loadEscalasCache(),
      loadPromocionesCache(),
      cargarPresentaciones(),
    ]);

    // 5b. Si se vino desde "Vender" en Recetas (Farmacia fase 2),
    // armar el carrito con los medicamentos de esa receta.
    await aplicarRecetaPendienteDeVender();
    await aplicarCobroVeterinaria();
    await aplicarRecomendacionAgro();
    await aplicarCobroTransporte();
    await aplicarCobroAgua();
    await aplicarCobroAgenda();
    await aplicarCobroClinica();
    await aplicarCobroRestaurante();
    await aplicarCobroCertificado();

    // 5c. Configuración del módulo (¿este usuario puede ver las ventas de todo el negocio?)
    // Se lee ANTES de los totales para que salgan bien a la primera. Si falla, todo sigue como siempre.
    if (window.N360VentasConfig) { try { await N360VentasConfig.cargar(sb, user.id); } catch (_) {} }

    // 6. Cargar KPIs y tabla
    await Promise.allSettled([
      loadKPIs(),
      loadVentas(),
      loadClientesRecurrentes(),
    ]);

    // 7. Si vienen de otro módulo con ?action=new, abrir modal
    const params = new URLSearchParams(window.location.search);
    if (params.get('action')==='new') {
      setTimeout(abrirNuevaVenta, 400);
    }
    // Cobro desde la Clínica (ventana dentro de la Clínica): la venta ya viene armada; se avanza sola hasta
    // "Método de pago" validando cada paso igual que si el usuario tocara "Siguiente".
    if (params.get('clinica_cobro') === '1' && S.empresaConfig?.usa_modulo_clinica === true && S.carrito.length) {
      for (let i = 0; S.clienteId && i < 6 && S.paso < 5; i++) { const antes = S.paso; pasoSiguiente(); if (S.paso === antes) break; }
    }
    if (params.get('clinica_cobro') === '1' && params.get('motor') === '1' && S.empresaConfig?.usa_modulo_clinica === true && window.self !== window.top) instalarMotorClinica();
    // Cobro de una mesa del Restaurante: el mismo motor (la pantalla de cobro es la del restaurante).
    if (params.get('rest_cobro') === '1' && params.get('motor') === '1' && S.empresaConfig?.usa_modulo_restaurante === true && window.self !== window.top) instalarMotorClinica();
    // Cobro de un viaje de Transporte: el mismo motor (la pantalla de cobro es la de Transporte).
    if (params.get('tx_cobro') === '1' && params.get('motor') === '1' && S.empresaConfig?.usa_modulo_transporte === true && window.self !== window.top) instalarMotorClinica();
    // Cobro de mensualidades del Panel Agua: el mismo motor (la pantalla de cobro es la del panel).
    if (params.get('agua_cobro') === '1' && params.get('motor') === '1' && S.empresaConfig?.usa_modulo_agua === true && window.self !== window.top) instalarMotorClinica();
    // Solo la configuración del ticket, abierta desde un panel (ej. Panel Agua → Ajustes). Al cerrar o guardar avisa al panel.
    if (params.get('ticket_cfg') === '1' && window.self !== window.top) { S._soloTicketCfg = true; setTimeout(() => abrirConfigTicketNuevaVenta(), 300); }
    // Deep link desde el módulo de Rutas ("Vender aquí") — abre Nueva
    // Venta con ese cliente ya elegido, mismo flujo de siempre.
    const rutaClienteId = params.get('ruta_cliente');
    if (rutaClienteId) {
      setTimeout(() => {
        abrirNuevaVenta();
        setTimeout(() => {
          selectClienteOpcion('existente');
          seleccionarCliente(rutaClienteId);
        }, 200);
      }, 400);
    }

    // Incrustada (Rutas, Transporte) no se muestra el tutorial: estorbaria la venta
    if (window.Negocio360Tutorial && window.self === window.top) {
      const pasosVentas = [
        { icono: '💰', titulo: 'Bienvenido a Ventas', texto: 'Aquí registras cada venta de tu negocio -- productos, servicios, o ambos en la misma venta.' },
        { icono: '🛒', titulo: 'Arma el carrito', texto: 'Busca el producto o servicio, dale clic para agregarlo, y ajusta la cantidad si hace falta.' },
        { icono: '💳', titulo: 'Elige el método de pago', texto: 'Puedes cobrar en efectivo, tarjeta, transferencia, o dividir el pago entre varios métodos con "Pagos separados".' },
        { icono: '🧾', titulo: 'Confirma e imprime', texto: 'Al confirmar la venta, el stock se descuenta solo y puedes imprimir o compartir el comprobante al instante.' },
      ];
      Negocio360Tutorial.verificarYMostrar('ventas', pasosVentas);
      Negocio360Tutorial.agregarBotonAyuda('ventas', pasosVentas);
    }

  } catch(err) {
    console.error('initVentas:', err);
    document.getElementById('loader').classList.add('hidden');
    document.getElementById('app').style.display = 'flex';
  }
}

/* ============================================================
   MOTOR DE COBRO PARA LA CLÍNICA
   La Clínica muestra SU propia pantalla de cobro y aquí se registra la venta por el MISMO camino de
   siempre (los pasos de la venta y confirmarVenta): mismos cálculos, candados, Caja, inventario, lotes,
   impuestos, contabilidad y reportes. Solo existe dentro de la ventana de cobro de la Clínica, en
   cuentas con el módulo (ventas.html?clinica_cobro=1&motor=1); en cualquier otro caso no se instala.
   ============================================================ */
function instalarMotorClinica() {
  S._motorClinica = true;
  const traerVenta = async ventaId => {
    const { data: v } = await sb.from('ventas').select('*').eq('id', ventaId).eq('auth_user_id', S.userId).maybeSingle();
    if (v && !(S.ventas || []).some(x => x.id === v.id)) S.ventas = [v, ...(S.ventas || [])];
    return v;
  };
  const llegarAlPago = () => { for (let i = 0; i < 6 && S.paso < 5; i++) { const antes = S.paso; pasoSiguiente(); if (S.paso === antes) break; } return S.paso >= 5; };
  window.N360MotorVenta = {
    estado() {
      if (S.carrito.length) calcularResumen();
      const r = S._resumen || {};
      return {
        listo: S.carrito.length > 0, clienteId: S.clienteId || null, cliente: S.clienteNombre || '',
        items: S.carrito.map(i => ({ nombre: i.nombre, tipo: i.tipo, cantidad: i.cantidad, precio: i.precio, subtotal: i.subtotal, texto: fmt(i.subtotal), precioTexto: fmt(i.precio) })),
        resumen: { subtotal: r.subtotal, descuento: r.descuento, impuestos: r.impuestos, total: r.total, cobrar: r.cobrar, retencionIr: r.retencionIr || 0, retencionPct: r.retencionPct || 0,
          texto: { subtotal: fmt(r.subtotal || 0), descuento: fmt(r.descuento || 0), impuestos: fmt(r.impuestos || 0), total: fmt(r.total || 0), cobrar: fmt(r.cobrar ?? r.total ?? 0), retencionIr: fmt(r.retencionIr || 0) } },
        retencion: !!S.retIr,
        impuestosTexto: document.getElementById('res-impuestos-label')?.textContent || 'Impuestos',
        metodos: (S.metodosPago || []).map(m => ({ id: m.id, nombre: m.nombre })),
        fiado: S.empresaConfig?.usa_modulo_fiados === true && !!S.clienteId,
        separado: (S.metodosPago || []).length > 0,         // pago separado (varias formas de pago, bancos o monedas)
        moneda: { base: S.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO', tasa: Number(S.empresaConfig?.tasa_cambio_usd) || 0 },
      };
    },
    fmt: n => fmt(n),
    // "El cliente me retiene IR" (lo usa el cobro de Transporte): la misma retención de la venta normal
    // (no cambia el total de la factura; baja lo que se cobra y queda como retención a favor en Impuestos).
    retencion(activo, pct) {
      if (!S.retIr) return false;
      S.retIr.activo = !!activo;
      if (pct != null) { let n = Number(pct); if (!(n >= 0)) n = 0; if (n > 100) n = 100; S.retIr.porcentaje = n; }
      try { renderOtrosImpuestos(); } catch (_) {}
      calcularResumen();
      return true;
    },
    // Ticket de la venta por la misma ruta de siempre (Bluetooth, app de escritorio, USB o impresión normal).
    // La Clínica abre la ventana de impresión en el mismo toque y la pasa aquí; si hay impresora directa, se cierra.
    async imprimirTicket(ventaId, ventana) {
      const v = await traerVenta(ventaId); if (!v) return false;
      S.ventaDetalleId = v.id;
      let usada = false; const abrir = window.open;
      if (ventana) window.open = () => { usada = true; return ventana; };
      try { await reimprimirTicketVenta(); } finally { window.open = abrir; }
      if (ventana && !usada) { try { ventana.close(); } catch (_) {} }
      return true;
    },
    async descargarRecibo(ventaId) {
      const v = await traerVenta(ventaId); if (!v) return false;
      const { data: items } = await sb.from('venta_detalles').select('*').eq('venta_id', v.id).eq('auth_user_id', S.userId);
      await descargarReciboDeVenta(v, items || [], { manual: true });
      return true;
    },
    clienteTelefono() { return S.clienteObjeto?.telefono || ''; },
    async bancos() { return (await cargarBancosDisponibles()).map(b => ({ id: b.id, nombre: b.nombre, moneda: b.moneda || 'NIO' })); },
    irAPago: llegarAlPago,
    // op: { metodoId, metodoNombre, fiado, banco: {id, nombre, moneda}, notas }
    // "¿Quién atendió?" para la pantalla del panel: apagado → { activo:false } y el panel no dibuja nada.
    async atendido() {
      const A = window.N360Atendido; if (!A) return { activo: false };
      try { await A.cargar(sb, S.userId); } catch (_) { return { activo: false }; }
      return A.activo() ? { activo: true, opciones: A.opciones() } : { activo: false };
    },
    async cobrar(op = {}) {
      const avisos = [], tOrig = window.showToast;
      window.showToast = (m, t) => { if (t === 'error' || t === 'warning') avisos.push(String(m)); return tOrig && tOrig(m, t); };
      S._ultimaVenta = null;
      try {
        if (!S.carrito.length) return { ok: false, motivo: 'La cuenta está vacía.' };
        if (!llegarAlPago()) return { ok: false, motivo: avisos.pop() || 'Falta un dato de la venta (por ejemplo, el cliente).' };
        // Quién atendió (si el negocio lo activó): lo elige la pantalla del panel y viaja hasta el comprobante.
        if (op.atendido && window.N360Atendido) { N360Atendido._recordar(op.atendido); const ea = document.getElementById('n360-atend-normal'); if (ea) ea.value = op.atendido; }
        if (op.notas) { const ob = document.getElementById('venta-observaciones'); if (ob && !ob.value.trim()) ob.value = String(op.notas).slice(0, 1000); }
        if (op.fiado) seleccionarFiado();
        else if (Array.isArray(op.separado) && op.separado.length) {
          // Pago separado: el MISMO de Ventas (un movimiento de Caja por cada forma de pago, con su banco).
          await seleccionarPagoSeparado();
          // Cada parte va a la primera línea libre de su método; si el método se repite (otro banco u
          // otra moneda), se agrega otra línea igual que con "＋ Agregar otra línea" en Ventas.
          const usadas = new Set();
          op.separado.forEach(x => {
            let i = (S.pagoSeparadoLineas || []).findIndex((l, k) => !usadas.has(k) && l.metodoId === x.metodoId);
            if (i < 0) {
              const m = (S.metodosPago || []).find(y => y.id === x.metodoId); if (!m) return;
              S.pagoSeparadoLineas.push({ metodoId: m.id, metodoNombre: m.nombre, monto: 0, bancoId: null, bancoNombre: null, montoBancoConvertido: null, extra: true });
              i = S.pagoSeparadoLineas.length - 1;
            }
            usadas.add(i);
            const l = S.pagoSeparadoLineas[i];
            l.monto = Math.max(0, round2(Number(x.monto) || 0));
            if (x.otra && x.otra.monto > 0 && Math.abs(Number(x.otra.base) - l.monto) < 0.005) l.otra = { moneda: x.otra.moneda, monto: round2(x.otra.monto), tasa: Number(x.otra.tasa), base: l.monto };
            if (x.banco && x.banco.id) { l.bancoId = x.banco.id; l.bancoNombre = x.banco.nombre; l.bancoMoneda = x.banco.moneda || 'NIO'; l.montoBancoConvertido = _psMontoBanco(l); }
          });
          renderResumenPagoSeparado();
        }
        else {
          seleccionarMetodoPago(op.metodoId, op.metodoNombre);
          await mostrarSelectorBanco(op.metodoNombre);       // (seleccionarMetodoPago lo lanza sin esperar)
          if (op.banco && op.banco.id) elegirBancoVenta(op.banco.id, op.banco.nombre, op.banco.moneda || 'NIO');
        }
        await confirmarVenta(false);
        if (S._ultimaVenta) return { ok: true, ...S._ultimaVenta };
        return { ok: false, motivo: avisos.filter(Boolean).pop() || 'No se registró la venta.' };
      } catch (e) {
        console.error('motor de cobro de la clínica:', e);
        return { ok: false, motivo: 'No se pudo registrar la venta. Revisa tu conexión e intenta de nuevo.' };
      } finally { window.showToast = tOrig; }
    },
  };
}

/* ============================================================
   AUTH LISTENER
   ============================================================ */
sb.auth.onAuthStateChange((event) => {
  if (event==='SIGNED_OUT') window.location.href = 'login.html';
});

/* ============================================================
   ARRANQUE
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  initVentas();
  if (window.lucide) lucide.createIcons();
});


/* ============================================================
   MODAL DE MONEDA DE VISUALIZACION -- agregado para que este
   modulo tambien pueda ver todo en otra moneda (nunca toca los
   datos reales, solo como se muestran).
   ============================================================ */
function abrirModalMonedaVis() {
  const oficial = S.moneda || 'NIO';
  document.getElementById('mv-moneda-oficial').textContent = oficial;
  document.getElementById('mv-select-moneda').value = monedaVisualizacionActiva() || '';
  document.getElementById('mv-tasa').value = tasaVisualizacionActiva() || '';
  document.getElementById('mv-error').textContent = '';
  onCambiarSelectMonedaVis();
  document.getElementById('modal-moneda-vis').style.display = 'flex';
}
function onCambiarSelectMonedaVis() {
  const oficial = S.moneda || 'NIO';
  const elegida = document.getElementById('mv-select-moneda').value;
  document.getElementById('mv-wrap-tasa').style.display = (elegida && elegida !== oficial) ? '' : 'none';
}
function guardarMonedaVis() {
  const oficial = S.moneda || 'NIO';
  const elegida = document.getElementById('mv-select-moneda').value;
  const errEl = document.getElementById('mv-error');
  errEl.textContent = '';
  if (!elegida || elegida === oficial) {
    desactivarMonedaVisualizacion();
  } else {
    const tasa = parseFloat(document.getElementById('mv-tasa').value);
    if (!tasa || tasa <= 0) { errEl.textContent = 'Escribe tu tasa de cambio (cordobas por 1 dolar).'; return; }
    activarMonedaVisualizacion(elegida, tasa);
  }
  location.reload();
}
window.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    const btn = document.getElementById('btn-moneda-vis-texto');
    if (btn) btn.textContent = monedaParaMostrar(S.empresaConfig?.moneda);
  }, 800);
});

/* ============================================================
   REVISIÓN DE CAJA — ventas pagadas sin movimiento en Caja
   Solo para el administrador. Detectar es de solo lectura; registrar
   en Caja es una acción manual, una venta a la vez, con confirmación.
   ============================================================ */
function _rcEsAdmin() {
  try { return perfilStockCompartido().key === 'admin'; } catch (_) { return true; }
}
function iniciarRevisionCaja() {
  const b = document.getElementById('btn-revisar-caja');
  if (b && _rcEsAdmin()) b.style.display = '';
}
async function _rcConsultar(dias) {
  const { data, error } = await sb.rpc('ventas_sin_movimiento_caja', { p_dias: dias });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}
// Aviso silencioso: solo si hay casos de los últimos 3 días (fallas recientes)
async function avisarVentasSinCajaRecientes() {
  try {
    if (!_rcEsAdmin()) return;
    const lista = await _rcConsultar(3);
    if (lista.length) showToast(`⚠ ${lista.length} venta(s) de los últimos 3 días no quedaron anotadas en Caja. Toca "Revisar Caja" en el historial.`, 'warning');
  } catch (e) { console.debug('avisarVentasSinCajaRecientes', e); }
}
async function abrirRevisionCaja() {
  openModal('modal-revision-caja');
  await cargarRevisionCaja();
}
async function cargarRevisionCaja() {
  const cont = document.getElementById('rc-lista');
  const res = document.getElementById('rc-resumen');
  const dias = Number(document.getElementById('rc-dias')?.value || 3);
  if (!cont) return;
  cont.innerHTML = '<div style="padding:18px;color:var(--text-muted)">Revisando…</div>';
  try {
    const lista = await _rcConsultar(dias);
    S._rcLista = lista;
    if (!lista.length) {
      res.textContent = '';
      cont.innerHTML = '<div style="padding:22px;text-align:center;color:var(--success);font-weight:600">✅ Todas las ventas cobradas de este período están anotadas en Caja.</div>';
      return;
    }
    const total = lista.reduce((t, v) => t + Number(v.total || 0), 0);
    res.textContent = `${lista.length} venta(s) · ${fmt(total)}`;
    cont.innerHTML = '<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="text-align:left;color:var(--text-muted)"><th style="padding:6px">Venta</th><th>Fecha</th><th>Cobró</th><th>Método</th><th style="text-align:right">Total</th><th></th></tr></thead><tbody>' +
      lista.map(v => {
        const f = String(v.fecha || v.created_at || '').slice(0, 10);
        const sep = /separado/i.test(v.metodo_pago_nombre || '');
        return `<tr style="border-top:1px solid var(--border)"><td style="padding:8px 6px;font-weight:600">${esc(v.numero_venta || '')}</td><td>${esc(f)}</td><td>${esc(v.creado_por_nombre || 'Admin')}</td><td>${esc(v.metodo_pago_nombre || '')}</td><td style="text-align:right">${fmt(v.total)}</td><td style="text-align:right">` +
          (sep ? '<span style="color:var(--text-muted);font-size:12px">Pago separado: revisar a mano</span>'
               : `<button class="btn-secondary" style="padding:5px 10px" onclick="registrarVentaEnCaja('${v.id}')">Registrar en Caja</button>`) +
          '</td></tr>';
      }).join('') + '</tbody></table>';
  } catch (e) {
    cont.innerHTML = `<div style="padding:18px;color:var(--danger)">No se pudo revisar: ${esc(e.message || e)}</div>`;
  }
}
async function registrarVentaEnCaja(ventaId) {
  const v = (S._rcLista || []).find(x => x.id === ventaId);
  if (!v) return;
  const montoCaja = round2(Number(v.total) - Number(v.impuesto || 0) - Number(v.retencion_ir_monto || 0));
  if (!(montoCaja > 0)) { showToast('El monto para Caja de esta venta no es mayor a cero', 'error'); return; }
  const f = String(v.fecha || v.created_at || '').slice(0, 10);
  if (!confirm(`Registrar en Caja el ingreso de la venta ${v.numero_venta} (${fmt(montoCaja)}, ${v.metodo_pago_nombre || 'método sin nombre'}) con fecha ${f}?\n\nEsto agrega un movimiento a Caja y no se puede deshacer desde aquí (se anula desde Caja).`)) return;
  const res = await N360CajaSegura.insertarMovimiento(sb, {
    auth_user_id: S.userId, tipo_flujo: 'INGRESO', tipo_movimiento: 'VENTA',
    concepto: `Venta ${v.numero_venta}`, monto: montoCaja,
    metodo_pago_id: v.metodo_pago_id || null, metodo_pago_nombre: v.metodo_pago_nombre || null,
    referencia_tipo: 'venta', referencia_id: v.id,
    observaciones: 'Registrado después desde "Revisar Caja" (la venta se había guardado sin su movimiento)',
    fecha: f || todayISO(), estado: 'completado',
  }, { etiqueta: 'La venta ' + v.numero_venta });
  if (res.error) return;
  try { await sb.from('ventas').update({ referencia_caja: res.data.id }).eq('id', v.id); } catch (_) {}
  showToast(`Venta ${v.numero_venta} registrada en Caja`, 'success');
  await cargarRevisionCaja();
}
