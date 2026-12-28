/* ============================================================
   REPORTES.JS — NEGOCIO360
   Motor analítico central. Dashboard y todos los módulos
   consultan este motor. NO duplica lógica ni tablas.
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
const R = {
  userId:        null,
  userEmail:     null,
  empresaConfig: {},
  exportConfig:  {}, // NUEVO: qué columnas mostrar en PDF/Excel por tipo de reporte (elegido por el cliente)
  currentUser:   {},
  moneda:        'C$',

  // Período activo
  periodo:       'mes',
  fechaDesde:    '',
  fechaHasta:    '',

  // Tab activo
  tabActivo:     'ejecutivo',

  // Cache de datos por módulo (para exportaciones y re-renders sin consultar de nuevo)
  cache: {
    ventas:         [],
    ventasDetalles: [],
    activos:        [],
    compras:        [],
    comprasDetalles: [],
    productosDescripcion: {},
    gastos:         [],
    clientes:       [],
    productos:      [],
    movimientos:    [],
    resumen:        {},
    // NUEVO: historial de pagos de créditos (una fila por cuota, con
    // datos del cliente) — se filtra siempre a UN cliente elegido por el
    // usuario, tanto en pantalla como al exportar.
    creditosPagos:  [],
    // Resumen por crédito (todos los clientes) — solo para el Reporte
    // General, como sección de resumen del negocio (no es "historial").
    creditosResumen: [],
  },

  fallaLectura: false,   // true si alguna lectura no se pudo completar (los reportes NO se exportan así)

  // Cliente actualmente elegido en la pestaña Créditos (pantalla). null =
  // ningún cliente elegido todavía → no se muestra ningún historial.
  creditoClienteSeleccionado: null,

  // Referencias a instancias de Chart.js (para destruir antes de re-crear)
  charts: {},
};

// Estado del modal "Exportar historial de crédito" (independiente de R
// para no interferir con nada del resto del sistema).
const MX = { formato: null, clienteId: null, clienteNombre: null };

/* ============================================================
   HELPERS FECHA
   FIX: parseFechaSegura() ahora acepta tanto fechas simples
   "YYYY-MM-DD" (columnas tipo date) como timestamps completos
   con hora/zona horaria (columnas tipo timestamptz). Antes se
   concatenaba siempre "T12:00:00" a lo que viniera, y si el
   valor ya traía hora/zona (ej. "2026-07-01T00:00:00+00:00")
   el resultado quedaba mal formado y Date() devolvía
   "Invalid Date" — eso es lo que se veía en la sección de
   Ventas.
   ============================================================ */
function parseFechaSegura(input) {
  if (!input) return null;
  const str = String(input);
  // Si ya trae información de hora (timestamp completo), la usamos tal cual
  // FIX 23-oct-2026: las ventas guardan el DÍA como "AAAA-MM-DDT00:00:00+00:00"
  // (medianoche universal). Leído en hora de Nicaragua (UTC-6) eso es el día
  // ANTERIOR a las 6 pm: los lunes salían como domingo y el día 1 caía en el
  // mes anterior. Si la hora es exactamente medianoche universal, es solo un
  // día calendario y se lee como tal.
  if (/^\d{4}-\d{2}-\d{2}[T ]00:00:00(\.0+)?(Z|[+-]00(:?00)?)$/.test(str)) {
    const d = new Date(str.slice(0, 10) + 'T12:00:00');
    return isNaN(d.getTime()) ? null : d;
  }
  if (str.includes('T')) {
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  }
  // Fecha simple "YYYY-MM-DD" → forzamos mediodía para evitar
  // desfaces de zona horaria al mostrarla
  const d = new Date(str + 'T12:00:00');
  return isNaN(d.getTime()) ? null : d;
}

// FIX CRÍTICO DE ZONA HORARIA: `new Date().toISOString()` da la fecha
// en UTC. Nicaragua es UTC-6, así que desde las 6:00 PM hora local la
// fecha en UTC ya es el día siguiente, lo que hacía que reportes y
// filtros de "hoy"/"esta semana" no encontraran ventas registradas por
// la noche. Ahora se usa la fecha calendario LOCAL del dispositivo.
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function todayISO() { return ymd(new Date()); }
function yesterdayISO() {
  const d = new Date(); d.setDate(d.getDate()-1);
  return ymd(d);
}
function startOfWeekISO() {
  const d = new Date(), day = d.getDay();
  d.setDate(d.getDate() - day + (day===0 ? -6 : 1));
  return ymd(d);
}
function startOfMonthISO() {
  const _pm = window.N360PeriodoMes && N360PeriodoMes.inicioISO(); if (_pm) return _pm;   // día de cierre del negocio (opcional)
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;
}
function startOfYearISO() { return `${new Date().getFullYear()}-01-01`; }


// Fecha calendario LOCAL de un timestamp (created_at viene en UTC: de noche caía en el día siguiente).
function fechaLocalDe(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return isNaN(d.getTime()) ? String(ts).slice(0, 10) : ymd(d);
}
function enPeriodo(ts, from, to) { const f = fechaLocalDe(ts); return !!f && f >= from && f <= to; }

function getDateRange() {
  const today = todayISO();
  switch (R.periodo) {
    case 'hoy':    return { from: today,             to: today };
    case 'ayer':   return { from: yesterdayISO(),    to: yesterdayISO() };
    case 'semana': return { from: startOfWeekISO(),  to: today };
    case 'mes':    return { from: startOfMonthISO(), to: today };
    case 'anio':   return { from: startOfYearISO(),  to: today };
    case 'mesant': { // mes anterior completo (si el negocio eligió un día de cierre, el período anterior COMPLETO según ese cierre)
      const rc = window.N360PeriodoMes && N360PeriodoMes.rangoActual();
      if (rc) {
        const ini = new Date(rc.desde + 'T12:00:00');
        return { from: ymd(new Date(ini.getFullYear(), ini.getMonth()-1, ini.getDate())), to: ymd(new Date(ini.getFullYear(), ini.getMonth(), ini.getDate()-1)) };
      }
      const n = new Date(), ini = new Date(n.getFullYear(), n.getMonth()-1, 1), fin = new Date(n.getFullYear(), n.getMonth(), 0);
      return { from: ymd(ini), to: ymd(fin) };
    }
    case 'trimestre': { // trimestre calendario en curso, hasta hoy
      const n = new Date();
      return { from: ymd(new Date(n.getFullYear(), Math.floor(n.getMonth()/3)*3, 1)), to: today };
    }
    case 'anioant': { // año calendario anterior completo
      const y = new Date().getFullYear() - 1;
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    }
    case 'custom': { let a = R.fechaDesde||today, b = R.fechaHasta||today; if (a > b) { const t = a; a = b; b = t; } return { from: a, to: b }; }
    default:       return { from: startOfMonthISO(), to: today };
  }
}

function fmtFecha(iso) {
  const d = parseFechaSegura(iso);
  if (!d) return '—';
  return d.toLocaleDateString('es-NI', { day:'2-digit', month:'short', year:'numeric' });
}

function fmtFechaCorta(iso) {
  const d = parseFechaSegura(iso);
  if (!d) return '—';
  return d.toLocaleDateString('es-NI', { day:'2-digit', month:'short' });
}

function periodLabel() {
  switch (R.periodo) {
    case 'hoy':    return 'Hoy';
    case 'ayer':   return 'Ayer';
    case 'semana': return 'Esta semana';
    case 'mes':    return 'Este mes';
    case 'anio':   return 'Este año';
    case 'mesant': return 'Mes anterior';
    case 'trimestre': return 'Este trimestre';
    case 'anioant': return 'Año anterior';
    case 'custom': return `${R.fechaDesde} — ${R.fechaHasta}`;
    default:       return 'Este mes';
  }
}

/* ============================================================
   HELPERS MONEDA
   ============================================================ */
function sym() { return monedaParaMostrar(R.moneda); }

function fmt(n) {
  const v = parseFloat(n||0);
  return `${sym()} ${convertirParaMostrar(v, R.moneda).toLocaleString('es-NI', { minimumFractionDigits:2, maximumFractionDigits:2 })}`;
}

function fmtShort(n) {
  const v = parseFloat(n||0), s = sym();
  if (v >= 1_000_000) return `${s}${(v/1_000_000).toFixed(1)}M`;
  if (v >= 1_000)     return `${s}${(v/1_000).toFixed(1)}k`;
  return `${s}${v.toLocaleString('es-NI', { minimumFractionDigits:0, maximumFractionDigits:0 })}`;
}

function fmtNum(n) {
  const v = parseFloat(n||0);
  return v.toLocaleString('es-NI', { minimumFractionDigits:0, maximumFractionDigits:3 });
}

// Stock con su unidad en pantalla ("12,5 lb"); sin unidad queda igual.
function fmtStockU(p) {
  const cod = p && p.unidad_codigo;
  const ab = (cod && cod !== 'unidad') ? (window.N360Unidades?.porCodigo(cod)?.abreviatura || '') : '';
  return fmtNum(p && p.stock_actual) + (ab ? ' ' + ab : '');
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
  // Actualizar colores de charts si existen
  Object.values(R.charts).forEach(ch => { if (ch) updateChartTheme(ch); });
}

function toggleTheme() {
  applyTheme(document.documentElement.getAttribute('data-theme')==='dark' ? 'light' : 'dark');
}

function updateChartTheme(chart) {
  const isDark = document.documentElement.getAttribute('data-theme')==='dark';
  const grid   = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
  const ticks  = isDark ? '#9090b0' : '#9999b3';
  if (chart.options?.scales) {
    Object.values(chart.options.scales).forEach(sc => {
      if (sc.grid) sc.grid.color = grid;
      if (sc.ticks) sc.ticks.color = ticks;
    });
    chart.update();
  }
}

/* ============================================================
   SIDEBAR / NAVEGACIÓN
   FIX: antes toggleSidebar() solo alternaba el modo "colapsado"
   (ícono-solo) de escritorio. En pantallas móviles (≤768px) el
   sidebar queda oculto por CSS (transform:translateX(-100%)) y
   nada lo mostraba nunca — el menú era inaccesible en celular.
   Ahora se detecta el viewport: en móvil abre/cierra un drawer
   con overlay; en escritorio conserva el comportamiento
   original de colapsar/expandir.
   ============================================================ */
let sidebarCollapsed = false;
const MOBILE_BREAKPOINT = 768;

function isMobileView() { return window.innerWidth <= MOBILE_BREAKPOINT; }

function toggleSidebar() {
  if (isMobileView()) {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (!sidebar) return;
    const isOpen = sidebar.classList.toggle('mobile-open');
    if (overlay) overlay.classList.toggle('active', isOpen);
  } else {
    sidebarCollapsed = !sidebarCollapsed;
    document.getElementById('sidebar').classList.toggle('collapsed', sidebarCollapsed);
    document.getElementById('main').classList.toggle('sidebar-collapsed', sidebarCollapsed);
  }
}

function closeMobileSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  if (sidebar) sidebar.classList.remove('mobile-open');
  if (overlay) overlay.classList.remove('active');
}

window.addEventListener('resize', () => {
  if (!isMobileView()) closeMobileSidebar();
});

function navigate(url) {
  closeMobileSidebar();
  window.location.href = url;
}

/* ============================================================
   TOAST
   ============================================================ */
let _toastTimer = null;
function showToast(msg, type='success') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast toast-${type} show`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

/* ============================================================
   EMPRESA CONFIG
   FIX: el nombre del negocio se guarda en personalizacion.html
   dentro de configuracion_empresa.nombre_comercial. Aquí se
   estaba buscando primero "nombre_negocio" (campo que no existe
   en esa tabla), por lo que casi siempre caía al valor por
   defecto genérico. Ahora se prioriza nombre_comercial.
   ============================================================ */
async function loadEmpresaConfig(userId) {
  try {
    const { data } = await sb.from('configuracion_empresa').select('*')
      .eq('auth_user_id', userId).maybeSingle();
    if (data) {
      R.empresaConfig = data;
      R.moneda = data.moneda || 'C$';
      aplicarVisibilidadTabHotel();
      // NUEVO: configuración de columnas de exportación guardada por el cliente.
      // Si nunca configuró nada (o metadata viene vacío/null), queda {} y
      // todas las columnas se consideran activas por defecto (ver colActiva()).
      R.exportConfig = (data.metadata && typeof data.metadata === 'object' && data.metadata.exportConfig) || {};
      const biz = data.nombre_comercial || data.nombre_negocio || data.nombre || 'Mi negocio';
      const lt  = document.getElementById('sidebar-logo-text');
      if (lt) lt.textContent = biz;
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
    }
  } catch(e) { console.warn('loadEmpresaConfig:', e); }
}

async function loadUserProfile(userId) {
  try {
    const { data } = await sb.from('usuarios').select('*')
      .eq('auth_user_id', userId).maybeSingle();
    return data;
  } catch { return null; }
}

function renderUserInfo(user, email) {
  if (!user) return;
  R.currentUser = user;
  const nombre   = user.nombre   || email?.split('@')[0] || 'Usuario';
  const apellido = user.apellido || '';
  // FIX: priorizar nombre_comercial de configuracion_empresa (el campo real
  // guardado por personalizacion.html) en vez de "Mi negocio" fijo.
  const biz      = R.empresaConfig?.nombre_comercial || R.empresaConfig?.nombre_negocio || user.nombre_negocio || 'Mi negocio';
  const plan     = user.plan || 'Gratuito';
  const initials = ((nombre[0]||'')+(apellido[0]||'')).toUpperCase();

  document.getElementById('header-name').textContent   = `${nombre} ${apellido}`.trim();
  document.getElementById('header-biz').textContent    = biz;
  document.getElementById('header-avatar').textContent = initials || nombre[0]?.toUpperCase() || 'U';
  document.getElementById('plan-text').textContent     = plan.charAt(0).toUpperCase()+plan.slice(1);
}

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
   PERÍODO
   ============================================================ */
function setPeriodo(p) {
  R.periodo = p;
  document.querySelectorAll('.periodo-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.periodo===p));
  const cr = document.getElementById('custom-range');
  if (cr) cr.classList.toggle('visible', p==='custom');
  actualizarPeriodoInfo();
  refreshAll();
}

// Mientras se escribe el año el navegador manda fechas a medias (0020-12-11): se ignoran hasta que estén completas.
function fechaCompletaValida(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  if (!m) return false;
  const y = +m[1];
  return y >= 2000 && y <= 2100 && !isNaN(new Date(v + 'T12:00:00').getTime());
}
function onCustomDate() {
  const d = document.getElementById('custom-from')?.value || '';
  const h = document.getElementById('custom-to')?.value   || '';
  R.fechaDesde = fechaCompletaValida(d) ? d : '';
  R.fechaHasta = fechaCompletaValida(h) ? h : '';
  if (R.fechaDesde && R.fechaHasta) {
    actualizarPeriodoInfo();
    refreshAll();
  }
}

function actualizarPeriodoInfo() {
  const { from, to } = getDateRange();
  const el = document.getElementById('periodo-info-label');
  if (el) el.textContent = from===to ? fmtFecha(from) : `${fmtFecha(from)} — ${fmtFecha(to)}`;
  const exEl = document.getElementById('exec-period-label');
  if (exEl) exEl.textContent = periodLabel();
}

/* ============================================================
   TABS
   ============================================================ */
function switchTab(tab) {
  R.tabActivo = tab;
  document.querySelectorAll('.main-tab').forEach(t =>
    t.classList.toggle('active', t.dataset.tab===tab));
  document.querySelectorAll('.tab-panel').forEach(p =>
    p.classList.toggle('active', p.id===`panel-${tab}`));
  loadTab(tab);
}

async function loadTab(tab) {
  switch(tab) {
    case 'ejecutivo':   await loadEjecutivo();  break;
    case 'financiero':  await loadFinanciero();  break;
    case 'ventas':      await loadVentasTab();   break;
    case 'compras':     await loadComprasTab();  break;
    case 'inventario':  await loadInventario();  break;
    case 'activos':     await loadActivosTab();  break;
    case 'clientes':    await loadClientesTab(); break;
    case 'creditos':    await loadCreditosTab(); break;
    case 'gastos':      await loadGastosTab();   break;
    case 'salarios':    await loadSalariosTab(); break;
    case 'hotel':       await loadHotelTab();    break;
    case 'regalias':    await loadRegaliasTab(); break;
    case 'anulaciones': if (window.N360Anulaciones) await N360Anulaciones.cargar(); break;
    case 'proformas':   if (window.N360ReporteProformas) await N360ReporteProformas.montar('rpf-host-reportes', {
                          sb, userId: R.userId, rango: () => { const r = getDateRange(); return { desde: r.from, hasta: r.to }; },
                          fmt, sym, conv: n => convertirParaMostrar(Number(n || 0), R.moneda),
                          negocio: () => R.empresaConfig?.nombre_comercial || R.empresaConfig?.nombre_negocio || '' }); break;
    case 'alertas':     await loadAlertas();     break;
    case 'exportar':    renderConfigExportar();  break;
  }
}

/* ============================================================
   REFRESH ALL
   ============================================================ */
async function refreshAll() {
  // BUG REAL CORREGIDO: ensureCaches() (usado al exportar) solo vuelve
  // a consultar un caché si esta VACIO -- si el usuario ya habia visto
  // datos con el periodo por defecto y luego cambiaba a un rango
  // personalizado, el export seguia usando los datos VIEJOS del
  // periodo anterior (el caché nunca se vaciaba). Se limpian aqui,
  // cada vez que cambia el periodo o las fechas, para que la proxima
  // consulta (en pantalla o al exportar) siempre traiga el rango real.
  Object.keys(R.cache).forEach(k => {
    R.cache[k] = Array.isArray(R.cache[k]) ? [] : {};
  });
  R.fallaLectura = false;
  _quitarAvisoReintentar();
  actualizarPeriodoInfo();
  await loadTab(R.tabActivo);
}

/* ============================================================
   HELPER: CHART.JS DEFAULTS
   ============================================================ */
function chartDefaults() {
  const isDark = document.documentElement.getAttribute('data-theme')==='dark';
  return {
    grid:  isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)',
    ticks: isDark ? '#9090b0' : '#9999b3',
    font:  "'Plus Jakarta Sans', sans-serif",
  };
}

const CHART_COLORS = [
  '#5a5af4','#22c55e','#f97316','#8b5cf6','#06b6d4',
  '#f59e0b','#ef4444','#ec4899','#10b981','#3b82f6',
];

function destroyChart(key) {
  if (R.charts[key]) { R.charts[key].destroy(); R.charts[key] = null; }
}

function createLineChart(canvasId, labels, datasets, key) {
  destroyChart(key);
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  const d = chartDefaults();
  R.charts[key] = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets: datasets.map(ds => ({
      ...ds,
      fill: ds.fill !== undefined ? ds.fill : false,
      tension: 0.4,
      borderWidth: 2,
      pointRadius: 3,
      pointHoverRadius: 5,
    }))},
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode:'index', intersect:false },
      plugins: {
        legend: { display: datasets.length > 1, labels: { color: d.ticks, font:{ family:d.font, size:11 } } },
        tooltip: { backgroundColor:'#1e1e30', titleColor:'#f0f0fa', bodyColor:'#9090b0',
          padding:12, cornerRadius:8,
          callbacks: { label: ctx => `${ctx.dataset.label}: ${sym()} ${ctx.parsed.y.toLocaleString('es-NI',{minimumFractionDigits:2})}` }
        },
      },
      scales: {
        x: { grid:{color:d.grid}, ticks:{color:d.ticks,font:{family:d.font,size:11}} },
        y: { grid:{color:d.grid}, ticks:{color:d.ticks,font:{family:d.font,size:11},
          callback: v => fmtShort(v) } },
      },
    },
  });
}

function createBarChart(canvasId, labels, datasets, key, stacked=false) {
  destroyChart(key);
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  const d = chartDefaults();
  R.charts[key] = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets: datasets.map(ds => ({ ...ds, borderRadius:4, borderSkipped:false })) },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: datasets.length > 1, labels:{ color:d.ticks, font:{family:d.font,size:11} } },
        tooltip: { backgroundColor:'#1e1e30', titleColor:'#f0f0fa', bodyColor:'#9090b0',
          padding:12, cornerRadius:8,
          callbacks: { label: ctx => `${ctx.dataset.label}: ${sym()} ${ctx.parsed.y.toLocaleString('es-NI',{minimumFractionDigits:2})}` }
        },
      },
      scales: {
        x: { stacked, grid:{color:'transparent'}, ticks:{color:d.ticks,font:{family:d.font,size:11}} },
        y: { stacked, grid:{color:d.grid}, ticks:{color:d.ticks,font:{family:d.font,size:11},
          callback: v => fmtShort(v) } },
      },
    },
  });
}

function createDoughnutChart(canvasId, labels, data, key) {
  destroyChart(key);
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  const d = chartDefaults();
  R.charts[key] = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{ data, backgroundColor: CHART_COLORS.slice(0,labels.length), borderWidth:0, hoverOffset:6 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout:'65%',
      plugins: {
        legend: { display:false },
        tooltip: { backgroundColor:'#1e1e30', titleColor:'#f0f0fa', bodyColor:'#9090b0',
          padding:10, cornerRadius:8,
          callbacks: { label: ctx => `${ctx.label}: ${sym()} ${ctx.parsed.toLocaleString('es-NI',{minimumFractionDigits:2})}` }
        },
      },
    },
  });
}

function renderDonutLegend(containerId, labels, values, total) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = labels.map((l,i) => `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--border)">
      <div style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--text-secondary)">
        <div style="width:10px;height:10px;border-radius:50%;background:${CHART_COLORS[i]};flex-shrink:0"></div>
        <span>${esc(l)}</span>
      </div>
      <div style="text-align:right">
        <span style="font-size:12.5px;font-weight:700;color:var(--text-primary)">${fmtShort(values[i])}</span>
        <span style="font-size:11px;color:var(--text-muted);margin-left:4px">${total>0?((values[i]/total)*100).toFixed(0):'0'}%</span>
      </div>
    </div>
  `).join('');
}

/* ============================================================
   RANK MEDAL HTML
   ============================================================ */
function rankIcon(i) {
  if (i===0) return '<span class="medal-gold">🥇</span>';
  if (i===1) return '<span class="medal-silver">🥈</span>';
  if (i===2) return '<span class="medal-bronze">🥉</span>';
  return `<span style="font-size:12px;font-weight:700;color:var(--text-muted)">${i+1}</span>`;
}

function emptyRow(cols, msg) {
  return `<tr><td colspan="${cols}" style="text-align:center;padding:28px;color:var(--text-muted);font-size:13px">${msg}</td></tr>`;
}

/* ============================================================
   ======================================================
   MOTOR ANALÍTICO — CÁLCULOS CENTRALIZADOS
   Este es el único lugar donde se calculan los KPIs.
   Dashboard DEBE consumir estas funciones.
   ======================================================
   ============================================================ */

/* ---- VENTAS ---- */

/* ============================================================
   LECTURA COMPLETA DE DATOS (sin límite de filas)
   ------------------------------------------------------------
   La base de datos entrega como máximo 1,000 filas por consulta.
   Antes, los reportes leían una sola vez y, si había más, las más
   antiguas se perdían EN SILENCIO (por ejemplo, faltaba agosto).
   Ahora toda lectura pasa por aquí: lee por páginas hasta terminar,
   reintenta si el internet falla un momento, y si no puede leer todo
   AVISA (nunca entrega un reporte incompleto como si estuviera completo).
   ============================================================ */
const PAG_FILAS = 1000;   // filas por página (tope de la base de datos)
const LOTE_IDS  = 80;     // identificadores por consulta (.in) para no pasarse del largo permitido
let _avisoLecturaMs = 0;

// Esperas entre reintentos de UNA página (en ms). Antes eran 0.7 s y 1.4 s:
// un corte breve de internet o una sesión por renovar alcanzaba a romper el
// reporte. Ahora se insiste ~30 s en esa misma página (sin empezar de cero).
const ESPERAS_REINTENTO = [0, 1000, 2000, 3000, 5000, 8000, 12000];

function _textoError(e) {
  try {
    if (!e) return 'sin detalle';
    const partes = [e.status, e.code, e.message || e.msg, e.details, e.hint].filter(Boolean);
    return partes.length ? partes.join(' | ') : JSON.stringify(e).slice(0, 400);
  } catch (_) { return String(e); }
}

function _pareceSesion(e) {
  const t = _textoError(e).toLowerCase();
  return /jwt|token|401|403|unauthor|not authenticated|permission denied|pgrst301|pgrst303/.test(t);
}

async function _esperarInternet(maxMs) {
  if (typeof navigator === 'undefined' || navigator.onLine !== false) return;
  await new Promise(res => {
    const fin = () => { window.removeEventListener('online', fin); clearTimeout(t); res(); };
    const t = setTimeout(fin, maxMs);
    window.addEventListener('online', fin);
  });
}

function avisarLecturaIncompleta(etiqueta, e) {
  R.fallaLectura = true;
  console.error('Reportes — lectura incompleta:', etiqueta, e);
  // Se guarda el motivo técnico para soporte (antes solo quedaba el mensaje).
  try {
    sb.rpc('reportar_error_cliente', {
      p_pagina: 'reportes.html', p_tipo: 'lectura',
      p_mensaje: 'Lectura incompleta (' + etiqueta + ')',
      p_detalle: (_textoError(e) + ' | enLinea=' + (navigator.onLine !== false)).slice(0, 2000),
      p_ua: (navigator.userAgent || '').slice(0, 300), p_version: '20261218b',
    }).then(() => {}, () => {});
  } catch (_) {}
  mostrarAvisoReintentar(etiqueta);
  const ahora = Date.now();
  if (ahora - _avisoLecturaMs > 4000) {
    _avisoLecturaMs = ahora;
    try { showToast(`No se pudo leer todo (${etiqueta}). Revisa tu conexión y actualiza: el reporte podría estar incompleto.`, 'error'); } catch (_) {}
  }
}

// Franja fija con botón "Reintentar": no deja pasar por completo un reporte a medias.
function mostrarAvisoReintentar(etiqueta) {
  try {
    let el = document.getElementById('aviso-lectura-incompleta');
    if (!el) {
      el = document.createElement('div');
      el.id = 'aviso-lectura-incompleta';
      el.setAttribute('role', 'alert');
      el.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:9999;max-width:min(560px,calc(100vw - 32px));' +
        'background:var(--bg-card,#fff);color:var(--text-primary,#111);border:1px solid #ef4444;border-left:5px solid #ef4444;border-radius:12px;' +
        'box-shadow:0 10px 30px rgba(0,0,0,.18);padding:12px 14px;display:flex;gap:12px;align-items:center;font-size:13px';
      el.innerHTML = '<div style="flex:1;line-height:1.4"><b>Este reporte puede estar incompleto.</b><br>' +
        '<span id="aviso-lectura-texto" style="color:var(--text-secondary,#555)"></span></div>' +
        '<button type="button" id="aviso-lectura-btn" style="flex-shrink:0;background:#ef4444;color:#fff;border:none;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer">Reintentar</button>';
      document.body.appendChild(el);
      el.querySelector('#aviso-lectura-btn').addEventListener('click', async () => {
        const btn = el.querySelector('#aviso-lectura-btn');
        btn.disabled = true; btn.textContent = 'Cargando…';
        el.remove();
        R.fallaLectura = false;
        try { await refreshAll(); } catch (err) { console.error(err); }
      });
    }
    const t = el.querySelector('#aviso-lectura-texto');
    if (t) t.textContent = 'No se pudo descargar todo (' + etiqueta + '). Toca "Reintentar" para cargarlo completo.';
  } catch (_) {}
}

function _quitarAvisoReintentar() {
  try { const el = document.getElementById('aviso-lectura-incompleta'); if (el) el.remove(); } catch (_) {}
}

// construir: función que devuelve una consulta NUEVA cada vez (debe terminar con un orden estable que incluya 'id').
async function leerTodo(construir, etiqueta) {
  const todo = [];
  for (let desde = 0; desde < 5000000; desde += PAG_FILAS) {
    let filas = null, ultimo = null;
    for (let intento = 0; intento < ESPERAS_REINTENTO.length; intento++) {
      if (intento) {
        await _esperarInternet(15000);
        await new Promise(r => setTimeout(r, ESPERAS_REINTENTO[intento]));
        // Si la sesión venció a media descarga, se renueva antes de volver a pedir.
        if (_pareceSesion(ultimo) || intento >= 2) {
          try { if (sb.auth && sb.auth.refreshSession) await sb.auth.refreshSession(); } catch (_) {}
        }
      }
      try {
        const x = await construir().range(desde, desde + PAG_FILAS - 1);
        if (!x.error) { filas = x.data || []; ultimo = null; break; }
        ultimo = x.error;
      } catch (e) { ultimo = e; }
    }
    if (filas === null) { avisarLecturaIncompleta(etiqueta, ultimo); throw (ultimo || new Error('Lectura incompleta: ' + etiqueta)); }
    for (let i = 0; i < filas.length; i++) todo.push(filas[i]);
    if (filas.length < PAG_FILAS) break;
  }
  return todo;
}

// Igual que leerTodo, pero para listas largas de identificadores: los reparte en lotes (4 a la vez).
async function leerPorIds(ids, construir, etiqueta) {
  const lotes = [];
  for (let i = 0; i < ids.length; i += LOTE_IDS) lotes.push(ids.slice(i, i + LOTE_IDS));
  const out = [];
  for (let g = 0; g < lotes.length; g += 4) {
    const grupo = await Promise.all(lotes.slice(g, g + 4).map(ch => leerTodo(() => construir(ch), etiqueta)));
    grupo.forEach(filas => { for (let i = 0; i < filas.length; i++) out.push(filas[i]); });
  }
  return out;
}

// Día siguiente (AAAA-MM-DD): para filtrar "hasta el final de ese día" en columnas con hora (igual que Ventas).
function diaSiguienteISO(iso) {
  const d = new Date(String(iso).slice(0, 10) + 'T12:00:00');
  d.setDate(d.getDate() + 1);
  return ymd(d);
}

// Lectura de ventas en curso: las líneas (fetchVentasDetalles) dependen de R.cache.ventas,
// y varias pestañas leen ambas EN PARALELO. Antes, al cambiar el período estando en Ventas,
// las líneas se leían con el caché vacío y "Top productos"/"Unidades" salían en blanco.
let _ventasEnCurso = null;
function fetchVentas() {
  const p = _fetchVentasReal();
  _ventasEnCurso = p;
  p.then(() => { if (_ventasEnCurso === p) _ventasEnCurso = null; }, () => { if (_ventasEnCurso === p) _ventasEnCurso = null; });
  return p;
}
async function _fetchVentasReal() {
  const { from, to } = getDateRange();
  const data = await leerTodo(() => sb.from('ventas')
    .select('id,numero_venta,fecha,cliente_id,cliente_nombre,total,ganancia,costo_total,subtotal,descuento,impuesto,metodo_pago_nombre,estado')
    .eq('auth_user_id', R.userId)
    .eq('estado', 'completada')
    .gte('fecha', from).lt('fecha', diaSiguienteISO(to))
    .order('fecha', { ascending:false }).order('id'), 'ventas');
  // Devoluciones (DEV-…) del período: van como filas en negativo, así todos los totales quedan NETOS.
  const devs = window.N360DevolucionesVenta ? await N360DevolucionesVenta.filasNegativas(sb, R.userId, from, to) : [];
  R.cache.ventas = (data || []).concat(devs).sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
  // Cuánto se devolvió de cada venta (aunque sea en otro mes), para mostrarlo junto a la venta.
  R.cache.devPorVenta = (window.N360DevolucionesVenta && N360DevolucionesVenta.mapaPorVenta) ? await N360DevolucionesVenta.mapaPorVenta(sb, R.userId) : {};
  return R.cache.ventas;
}

async function fetchVentasDetalles() {
  if (_ventasEnCurso) { try { await _ventasEnCurso; } catch (_) {} }
  else if (!R.cache.ventas.length) await fetchVentas();
  if (!R.cache.ventas.length) return [];
  const ventaIds = R.cache.ventas.filter(v => !v.es_devolucion).map(v => v.id);
  const lineas = ventaIds.length ? await leerPorIds(ventaIds, ch => sb.from('venta_detalles')
    .select('venta_id,producto_id,combo_id,promocion_id,producto_nombre,tipo_item,cantidad,precio,costo,subtotal,ganancia,es_regalia')
    .eq('auth_user_id', R.userId)
    .in('venta_id', ch).order('id'), 'detalle de ventas') : [];
  // Lo devuelto en el período entra como líneas en negativo: productos,
  // unidades, categorías y rankings quedan NETOS (igual que los totales).
  const devs = R.cache.ventas.filter(v => v.es_devolucion);
  const neg = (devs.length && window.N360DevolucionesVenta && N360DevolucionesVenta.lineasNegativas)
    ? await N360DevolucionesVenta.lineasNegativas(sb, R.userId, devs) : [];
  return (lineas || []).concat(neg);
}

/* FIX IVA: "total" NO debe usarse tal cual — incluye el IVA cobrado al
   cliente, que no es ingreso del negocio (se recauda para el fisco y se
   contabiliza aparte en Impuestos). Se resta "impuesto" para obtener el
   ingreso neto real, igual que en dashboard.html y caja.js.
   FIX GANANCIA: la "ganancia bruta" ahora se calcula SIEMPRE como
   ingreso neto - costo (no se suma el campo "ganancia" guardado por cada
   venta), para que cuadre exacto con Ingresos - Costos, igual que se
   corrigió en el Dashboard. */
function calcVentasResumen(ventas) {
  // Una venta MIXTA (algunos artículos normales + alguno marcado como
  // regalía) ya calcula bien su total -- la línea de regalía suma C$0
  // sola, sin que haga falta ningún ajuste aquí. El caso real que sí
  // distorsiona el ticket promedio es una venta COMPLETAMENTE regalada
  // (total=C$0): cuenta como una transacción más, pero no aporta nada
  // al total, y arrastra el promedio hacia abajo sin que sea justo.
  // Se excluye SOLO del ticket/conteo -- sigue existiendo normal en el
  // historial de ventas, y su costo real se sigue sumando abajo.
  const ventasParaTicket = ventas.filter(v => Number(v.total) > 0);

  const total    = ventas.reduce((s,v) => s + (Number(v.total) - Number(v.impuesto||0)), 0);
  const costo    = ventas.reduce((s,v) => s+Number(v.costo_total),0);
  const ganancia = total - costo;
  const count    = ventas.filter(v => !v.es_devolucion).length; // las devoluciones no son transacciones de venta // cuenta TODAS las transacciones, regalías incluidas -- así se usa en otros lugares (ej. "X transacciones")
  const ticket   = ventasParaTicket.length>0
    ? ventasParaTicket.reduce((s,v) => s + (Number(v.total) - Number(v.impuesto||0)), 0) / ventasParaTicket.length
    : 0;
  // "Venta mayor" usa el total real cobrado al cliente (con IVA incluido),
  // igual que la columna "Total" del historial de Ventas — es el monto
  // real de una transacción individual, no un agregado de ingresos.
  const mayor    = ventas.reduce((m,v) => Number(v.total)>Number(m.total) ? v : m, ventas[0]||{total:0});
  return { total, ganancia, costo, count, ticket, mayor };
}

/* FIX: no basta con saber CUÁNTOS productos se vendieron — hay que saber
   CUÁLES. Se agrupan las líneas de venta_detalles por venta_id y se
   separan en dos listas:
     - productos: nombre + cantidad (sí se cuentan como unidades, porque
       son artículos físicos: 2 camisas son 2 camisas).
     - servicios: solo el nombre, SIN sumar cantidades — un servicio no
       se "cuenta" como 20 unidades de producto; cada servicio es una
       prestación individual, así que solo se listan los nombres.
   Se usa en los reportes de Ventas (PDF y Excel) y en el Reporte
   General. */
function detalleVentaPorVenta(detalles) {
  // NUEVO: mapa producto_id -> proveedor_nombre (a partir del catálogo de
  // productos ya cacheado por ensureCaches/fetchProductos) para poder
  // indicar de qué proveedor(es) vinieron los productos de cada venta.
  const proveedorPorProducto = {};
  const codigoBarraPorProducto = {};
  (R.cache.productos || []).forEach(p => {
    if (p.proveedor_nombre) proveedorPorProducto[p.id] = p.proveedor_nombre;
    if (p.codigo_barras) codigoBarraPorProducto[p.id] = p.codigo_barras;
  });

  const map = {};
  (detalles || []).forEach(d => {
    const vid = d.venta_id;
    if (!map[vid]) map[vid] = { productos: [], servicios: new Set(), combos: [], proveedores: new Set() };
    const nombre = d.producto_nombre || (d.tipo_item==='servicio' ? 'Servicio' : 'Producto');
    // 13-nov-2026: los combos y promociones se guardan como tipo_item
    // 'producto' pero SIN producto_id: van en su propia lista (antes se
    // mezclaban con los productos y se contaban como unidades de producto).
    if (d.combo_id || d.promocion_id) {
      map[vid].combos.push({ nombre: nombre + (d.promocion_id ? ' (promo)' : ''), cantidad: Number(d.cantidad || 0) });
    } else if (d.tipo_item === 'producto') {
      map[vid].productos.push({ nombre, cantidad: Number(d.cantidad || 0), codigoBarras: codigoBarraPorProducto[d.producto_id] || null });
      const prov = proveedorPorProducto[d.producto_id];
      if (prov) map[vid].proveedores.add(prov);
    } else {
      map[vid].servicios.add(nombre);
    }
  });
  return map;
}

// Texto para la casilla "Productos" de una venta puntual.
// Si la venta NO tuvo productos (solo servicios), se indica "No producto"
// en lugar de dejar la casilla vacía o en 0.
function fmtProductosVenta(info) {
  if (!info || !info.productos.length) return 'No producto';
  return info.productos.map(p => `${p.nombre} x${fmtNum(p.cantidad)}`).join(', ');
}

// Texto para la casilla "Código(s) de barras" de una venta puntual —
// mismo patrón que fmtProductosVenta, ya que una venta puede tener
// varios productos con distinto código cada uno. Los productos sin
// código asignado simplemente no aportan nada aquí (no rompen el
// listado ni muestran "undefined").
function fmtCodigosBarraVenta(info) {
  if (!info || !info.productos.length) return '—';
  const codigos = info.productos.filter(p => p.codigoBarras).map(p => p.codigoBarras);
  return codigos.length ? codigos.join(', ') : '—';
}

// Texto para la casilla "Combos / promociones" de una venta puntual.
function fmtCombosVenta(info) {
  if (!info || !info.combos || !info.combos.length) return '—';
  return info.combos.map(c => `${c.nombre} x${fmtNum(c.cantidad)}`).join(', ');
}

// Texto para la casilla "Servicios" de una venta puntual. Solo nombres,
// sin cantidades sumadas (cada servicio es individual).
function fmtServiciosVenta(info) {
  if (!info || !info.servicios.size) return '—';
  return Array.from(info.servicios).join(', ');
}

// Texto para la casilla "Proveedor" de una venta puntual. Si los
// productos de la venta vienen de varios proveedores distintos, se
// indica "Varios"; si ninguno tiene proveedor asignado, se deja "—".
function fmtProveedorVenta(info) {
  if (!info || !info.proveedores.size) return '—';
  if (info.proveedores.size === 1) return Array.from(info.proveedores)[0];
  return 'Varios';
}

// Total de UNIDADES de producto (no de servicios) vendidas en el
// período, para la fila de totales del reporte de Ventas.
function totalUnidadesProducto(detalleMap) {
  return Object.values(detalleMap).reduce((s, info) =>
    s + info.productos.reduce((s2,p) => s2 + p.cantidad, 0), 0);
}

/* ---- COMPRAS ---- */
async function fetchCompras() {
  const { from, to } = getDateRange();
  const data = await leerTodo(() => sb.from('compras')
    .select('id,numero,fecha,proveedor_id,proveedor_nombre,total,subtotal,estado,metodo_pago_nombre,concepto')
    .eq('auth_user_id', R.userId)
    .neq('estado','anulada')
    .gte('fecha', from).lte('fecha', to)
    .order('fecha', { ascending:false }).order('id'), 'compras');
  R.cache.compras = data || [];
  return R.cache.compras;
}

async function fetchComprasDetalles() {
  if (!R.cache.compras.length) return [];
  const ids = R.cache.compras.map(c => c.id);
  return await leerPorIds(ids, ch => sb.from('detalle_compras')
    .select('compra_id,producto_id,producto_nombre,cantidad,costo_unitario,subtotal,iva_monto,created_at')
    .eq('auth_user_id', R.userId)
    .in('compra_id', ch).order('created_at').order('id'), 'detalle de compras');
}

// Detalle de compras para exportar (producto, descripcion, cantidad,
// subtotal y subtotal neto). Se guarda aparte en R.cache; no toca los
// datos que ya usan las pantallas. La descripcion sale de Productos.
async function cargarDetalleComprasExport() {
  if (!R.cache.compras.length) { R.cache.comprasDetalles = []; return; }
  const det = await fetchComprasDetalles();
  det.sort((a,b) => String(a.created_at||'').localeCompare(String(b.created_at||'')));
  R.cache.comprasDetalles = det;
  await cargarDescripcionesExport(det);
}

// Descripciones de productos (para los reportes de Compras y Ventas).
async function cargarDescripcionesExport(detalles) {
  const mapa = R.cache.productosDescripcion || {};
  const ids = [...new Set((detalles||[]).map(d => d.producto_id).filter(id => id && !(id in mapa)))];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await sb.from('productos').select('id,descripcion,unidad_codigo')
      .eq('auth_user_id', R.userId).in('id', ids.slice(i, i + 200));
    (data || []).forEach(p => { mapa[p.id] = p.descripcion || ''; (R.cache.productosUnidad = R.cache.productosUnidad || {})[p.id] = p.unidad_codigo || null; });
    ids.slice(i, i + 200).forEach(id => { if (!(id in mapa)) mapa[id] = ''; });
  }
  R.cache.productosDescripcion = mapa;
}

/* ---- GASTOS ---- */
async function fetchGastos() {
  const { from, to } = getDateRange();
  const data = await leerTodo(() => sb.from('gastos')
    .select('id,concepto,categoria,monto,fecha,tipo,estado,empleado')
    .eq('auth_user_id', R.userId)
    .eq('estado','activo')
    .gte('fecha', from).lte('fecha', to)
    .order('fecha', { ascending:false }).order('id'), 'gastos');
  R.cache.gastos = data || [];
  return R.cache.gastos;
}

/* ---- SALARIOS (pagos ya realizados) ----
   Se suman a los gastos operativos para que la ganancia neta refleje
   la nómina, igual que ya pasa con la tabla "gastos". Solo LEE de
   empleados_pagos — el módulo Salarios es quien crea esos registros
   (y su propio egreso en Caja); aquí no se duplica ni se modifica nada. */
/* Pagos del módulo Comisiones (separado de Salarios). Solo lectura; si la tabla no existe o falla, no afecta nada. */
async function fetchComisionPagos() {
  const { from, to } = getDateRange();
  try {
    const { data, error } = await sb.from('comision_pagos')
      .select('id, fecha, total, metodo_pago_nombre, beneficiario_id')
      .eq('auth_user_id', R.userId).gte('fecha', from).lte('fecha', to).order('id').limit(5000);
    if (error) return [];
    return data || [];
  } catch (e) { return []; }
}

async function fetchSalariosPagados() {
  const { from, to } = getDateRange();
  try {
    const data = await leerTodo(() => sb.from('empleados_pagos')
      .select('id, total_pagado, fecha')
      .eq('auth_user_id', R.userId).neq('estado', 'anulado')
      .gte('fecha', from).lte('fecha', to).order('id'), 'pagos de salarios');
    const comis = (await fetchComisionPagos()).reduce((s,p) => s+Number(p.total||0), 0);
    return (data || []).reduce((s,p) => s+Number(p.total_pagado||0), 0) + comis;
  } catch (e) {
    console.warn('fetchSalariosPagados:', e);   // leerTodo ya avisó en pantalla y marcó R.fallaLectura
    return 0;
  }
}

/* ---- SALARIOS (detalle completo, para el reporte y exportacion) ----
   Combina empleados_pagos (salario normal) y freelancers_pagos
   (comision) en una sola lista unificada. Solo LEE de ambas tablas --
   el modulo Salarios es quien las crea (y su propio egreso en Caja),
   aqui no se duplica ni se modifica nada. */
async function fetchSalarios() {
  const { from, to } = getDateRange();
  try {
    // empleados_pagos NO tiene una relacion FK real hacia empleados en
    // la base de datos -- un join anidado tipo "empleados(nombre)"
    // fallaria. Se traen los empleados aparte y se unen a mano por
    // empleado_id, mas robusto que depender de una FK que no existe.
    const [pagosEmp, empleados, pagosFrl, freelancersLista] = await Promise.all([
      leerTodo(() => sb.from('empleados_pagos')
        .select('id, fecha, total_pagado, metodo_pago_nombre, empleado_id')
        .eq('auth_user_id', R.userId).neq('estado', 'anulado').gte('fecha', from).lte('fecha', to).order('id'), 'pagos de salarios'),
      leerTodo(() => sb.from('empleados').select('id, nombre').eq('auth_user_id', R.userId).order('id'), 'empleados'),
      leerTodo(() => sb.from('freelancers_pagos')
        .select('id, fecha_pago, monto_pagado, metodo_pago_nombre, periodo_inicio, periodo_fin, freelancer_id')
        .eq('auth_user_id', R.userId).gte('fecha_pago', from).lte('fecha_pago', to).order('id'), 'pagos de comisiones'),
      leerTodo(() => sb.from('freelancers').select('id, nombre, tipo_comision').eq('auth_user_id', R.userId).order('id'), 'freelancers'),
    ]);

    const nombreEmpleado = {};
    (empleados || []).forEach(e => { nombreEmpleado[e.id] = e.nombre; });
    const infoFreelancer = {};
    (freelancersLista || []).forEach(f => { infoFreelancer[f.id] = f; });

    const filasEmp = (pagosEmp || []).map(p => ({
      nombre: nombreEmpleado[p.empleado_id] || 'Empleado', tipo: 'Salario', fecha: p.fecha,
      monto: Number(p.total_pagado || 0), metodo_pago: p.metodo_pago_nombre || 'Efectivo',
    }));
    const filasFrl = (pagosFrl || []).map(p => {
      const frl = infoFreelancer[p.freelancer_id];
      return {
        nombre: frl?.nombre || 'Freelancer',
        tipo: frl?.tipo_comision === 'porcentaje' ? 'Comisión (%)' : 'Comisión (fijo)',
        fecha: p.fecha_pago, monto: Number(p.monto_pagado || 0), metodo_pago: p.metodo_pago_nombre || 'Efectivo',
      };
    });

    let filasCom = [];
    try {
      const pc = await fetchComisionPagos();
      if (pc.length) {
        const { data: bn } = await sb.from('comision_beneficiarios').select('id, nombre').eq('auth_user_id', R.userId).limit(5000);
        const nom = {}; (bn || []).forEach(b => { nom[b.id] = b.nombre; });
        filasCom = pc.map(p => ({ nombre: nom[p.beneficiario_id] || 'Comisionista', tipo: 'Comisión', fecha: p.fecha,
          monto: Number(p.total || 0), metodo_pago: p.metodo_pago_nombre || 'Efectivo' }));
      }
    } catch (e) { filasCom = []; }
    R.cache.salarios = [...filasEmp, ...filasFrl, ...filasCom].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  } catch (e) {
    console.warn('fetchSalarios:', e);
    R.cache.salarios = [];
  }
  return R.cache.salarios;
}



/* ---- CLIENTES ---- */
async function fetchClientes() {
  const data = await leerTodo(() => sb.from('clientes')
    .select('id,nombre,telefono,correo,empresa,num_compras,total_compras,ultima_compra,primera_compra,estado,created_at')
    .eq('auth_user_id', R.userId)
    .eq('activo', true)
    .order('total_compras', { ascending:false }).order('id'), 'clientes');
  R.cache.clientes = data || [];
  return R.cache.clientes;
}

/* ---- PRODUCTOS ---- */
async function fetchProductos() {
  const data = await leerTodo(() => sb.from('productos')
    .select('id,nombre,sku,codigo_barras,tipo,categoria,proveedor_id,proveedor_nombre,precio,costo,stock_actual,stock_minimo,activo,unidad_codigo')
    .eq('auth_user_id', R.userId)
    .order('nombre').order('id'), 'productos');
  R.cache.productos = data || [];
  return R.cache.productos;
}

/**
 * Un producto está en "stock bajo" si:
 *  - tiene stock_minimo definido (no null/undefined) → stock_actual <= stock_minimo
 *  - NO tiene stock_minimo definido → se usa el mismo respaldo que Dashboard: stock_actual < 5
 * (antes, Reportes exigía stock_minimo > 0, así que un producto sin mínimo
 * configurado NUNCA contaba como stock bajo, aunque estuviera en 0 unidades)
 */
function esStockBajo(p) {
  const actual = Number(p.stock_actual || 0);
  return (p.stock_minimo !== null && p.stock_minimo !== undefined)
    ? actual <= Number(p.stock_minimo || 0)
    : actual < 5;
}

/* ---- CAJA (desde movimientos_financieros — misma lógica que caja.js) ---- */
async function fetchCapital() {
  const { data } = await sb.from('movimientos_financieros')
    .select('saldo_resultante')
    .eq('auth_user_id', R.userId)
    .eq('estado','completado')
    .order('created_at', { ascending:false })
    .limit(1)
    .maybeSingle();
  if (data) return Number(data.saldo_resultante);
  // fallback: capital_negocio
  const { data: cap } = await sb.from('capital_negocio')
    .select('monto').eq('auth_user_id', R.userId).eq('is_current',true).maybeSingle();
  return cap ? Number(cap.monto) : 0;
}

/* ---- OTROS INGRESOS / OTROS EGRESOS (Caja) ----
   Misma lógica que caja.js y dashboard.html: movimientos
   registrados manualmente desde Caja ("Nuevo movimiento") que
   NO están ligados a una venta, compra ni gasto (referencia_tipo
   es null). No se recalculan aparte — se leen de la misma
   fuente y con el mismo criterio para que los tres módulos
   siempre muestren el mismo número. */
async function fetchOtrosMovimientos() {
  const { from, to } = getDateRange();
  try {
    const data = await leerTodo(() => sb.from('movimientos_financieros')
      .select('id, tipo_flujo, monto, referencia_tipo, tipo_movimiento')
      .eq('auth_user_id', R.userId)
      .eq('estado', 'completado')
      .is('referencia_tipo', null)
      .gte('fecha', from).lte('fecha', to).order('id'), 'otros movimientos de caja');

    // Plata que el dueño mete a caja (CAPITAL_AGREGADO) NO es ganancia: se excluye.
    const movs = (data || []).filter(m => m.tipo_movimiento !== 'CAPITAL_AGREGADO');
    const otrosCaja     = movs.filter(m => m.tipo_flujo === 'INGRESO').reduce((s,m) => s+Number(m.monto||0), 0);
    const otrosEgresos  = movs.filter(m => m.tipo_flujo === 'EGRESO').reduce((s,m) => s+Number(m.monto||0), 0);
    // Ganancia de los préstamos: solo la parte de INTERÉS de lo cobrado en el período.
    const interesesCobrados = window.N360InteresesCobrados ? await N360InteresesCobrados.total(sb, R.userId, from, to) : 0;
    return { otrosIngresos: otrosCaja + interesesCobrados, otrosEgresos, otrosCaja, interesesCobrados };
  } catch(e) {
    console.warn('fetchOtrosMovimientos:', e);   // leerTodo ya avisó en pantalla y marcó R.fallaLectura
    return { otrosIngresos: 0, otrosEgresos: 0 };
  }
}

/* ---- IVA / IMPUESTOS (desde movimientos_impuestos — misma
   lógica que impuestos.html) ----
   Reportes solo LEE esta tabla, nunca calcula ni escribe IVA
   por su cuenta: el IVA se genera en ventas.js al confirmar una
   venta y se paga desde impuestos.html. Aquí solo se muestra. */
async function fetchImpuestos() {
  try {
    // Todos los movimientos (antes solo los últimos 300, y "total pagado" quedaba incompleto).
    return await leerTodo(() => sb.from('movimientos_impuestos')
      .select('id, tipo_movimiento, monto, fecha, saldo_resultante, created_at')
      .eq('auth_user_id', R.userId)
      .order('created_at', { ascending:false }).order('id', { ascending:false }), 'impuestos');
  } catch(e) {
    console.warn('fetchImpuestos:', e);   // leerTodo ya avisó en pantalla y marcó R.fallaLectura
    return [];
  }
}

function calcImpuestosResumen(movs) {
  const { from, to } = getDateRange();
  const saldoActual = movs.length ? Number(movs[0].saldo_resultante) || 0 : 0;
  const generadoPeriodo = movs
    .filter(m => m.tipo_movimiento==='IVA_VENTA' && (m.fecha||'')>=from && (m.fecha||'')<=to)
    .reduce((s,m) => s+Number(m.monto||0), 0);
  const pagadoTotal = movs
    .filter(m => m.tipo_movimiento==='PAGO_IMPUESTO')
    .reduce((s,m) => s+Number(m.monto||0), 0);
  const ultimoPago = movs.find(m => m.tipo_movimiento==='PAGO_IMPUESTO');
  return { saldoActual, generadoPeriodo, pagadoTotal, ultimoPago };
}

/* ---- MOVIMIENTOS (para flujo de caja) ---- */
async function fetchMovimientos() {
  const { from, to } = getDateRange();
  const data = await leerTodo(() => sb.from('movimientos_financieros')
    .select('id,tipo_flujo,monto,fecha,tipo_movimiento,metodo_pago_nombre')
    .eq('auth_user_id', R.userId)
    .eq('estado','completado')
    .gte('fecha', from).lte('fecha', to)
    .order('fecha').order('id'), 'movimientos de caja');
  // Las transferencias entre cuentas propias no son ingresos ni egresos: se excluyen del flujo.
  R.cache.movimientos = (data || []).filter(m => m.tipo_movimiento !== 'TRANSFERENCIA');
  return R.cache.movimientos;
}

/* ---- GASTOS PROGRAMADOS ---- */
async function fetchGastosProgramados() {
  return await leerTodo(() => sb.from('gastos_programados')
    .select('id,nombre,categoria,monto,frecuencia,fecha_proxima,activo')
    .eq('auth_user_id', R.userId)
    .eq('activo', true)
    .order('fecha_proxima').order('id'), 'gastos programados');
}

/* ============================================================
   GENERAR DATOS PARA 12 MESES (para gráfica "Comparación
   mensual" — SIEMPRE por mes del año en curso, sin importar
   el período seleccionado arriba. Esto es intencional.)
   ============================================================ */
async function fetchDatosMensuales() {
  const year = new Date().getFullYear();
  const start = `${year}-01-01`;
  const end   = todayISO();

  const [datV, datC, datG] = await Promise.all([
    leerTodo(() => sb.from('ventas').select('id,fecha,total,ganancia,impuesto')
      .eq('auth_user_id', R.userId).eq('estado','completada')
      .gte('fecha', start).lt('fecha', diaSiguienteISO(end)).order('id'), 'ventas del año'),
    leerTodo(() => sb.from('compras').select('id,fecha,total')
      .eq('auth_user_id', R.userId).neq('estado','anulada')
      .gte('fecha', start).lte('fecha', end).order('id'), 'compras del año'),
    leerTodo(() => sb.from('gastos').select('id,fecha,monto')
      .eq('auth_user_id', R.userId).eq('estado','activo')
      .gte('fecha', start).lte('fecha', end).order('id'), 'gastos del año'),
  ]);
  const resV = { data: datV }, resC = { data: datC }, resG = { data: datG };

  const meses = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  const ventas   = new Array(12).fill(0);
  // Devoluciones del año: restan en el mes en que ocurrieron
  const devsAnio = window.N360DevolucionesVenta ? await N360DevolucionesVenta.filasNegativas(sb, R.userId, start, end) : [];
  if (resV && resV.data) resV.data = resV.data.concat(devsAnio);
  const compras  = new Array(12).fill(0);
  const gastos   = new Array(12).fill(0);
  const ganancias= new Array(12).fill(0);

  (resV.data||[]).forEach(r => {
    const d = parseFechaSegura(r.fecha);
    if (!d) return;
    const m = d.getMonth();
    // FIX: netear IVA también en la serie mensual (ventas[] alimenta la
    // gráfica "Comparación mensual de ingresos y gastos")
    const totalNeto = Number(r.total) - Number(r.impuesto||0);
    ventas[m]    += totalNeto;
    ganancias[m] += Number(r.ganancia);
  });
  (resC.data||[]).forEach(r => {
    const d = parseFechaSegura(r.fecha);
    if (!d) return;
    const m = d.getMonth();
    compras[m] += Number(r.total);
  });
  (resG.data||[]).forEach(r => {
    const d = parseFechaSegura(r.fecha);
    if (!d) return;
    const m = d.getMonth();
    gastos[m] += Number(r.monto);
  });

  return { meses, ventas, compras, gastos, ganancias };
}

/* ============================================================
   TAB: RESUMEN EJECUTIVO
   FIX: en vez de repetir las mismas tarjetas de KPIs que ya
   aparecen en la pestaña Financiero (y en Ventas/Inventario/
   Clientes), este apartado ahora presenta un análisis narrativo
   (texto) de cómo va el negocio, calculado con los mismos datos
   y fórmulas que usa la pestaña Financiero (mismas fuentes,
   nada se recalcula distinto). Esto no afecta a los reportes
   PDF: la exportación sigue usando R.cache y sus propias
   consultas, independientemente de lo que se muestre aquí.
   ============================================================ */
async function loadEjecutivo() {
  try {
    const [ventas, compras, gastos, clientes, productos, capital, movs, detalles, otros, salariosPagados] = await Promise.all([
      fetchVentas(), fetchCompras(), fetchGastos(), fetchClientes(),
      fetchProductos(), fetchCapital(), fetchMovimientos(), fetchVentasDetalles(),
      fetchOtrosMovimientos(), fetchSalariosPagados(),
    ]);

    const vRes = calcVentasResumen(ventas);
    const totalCompras  = compras.reduce((s,c)  => s+Number(c.total),0);
    const totalGastos   = gastos.reduce((s,g)   => s+Number(g.monto),0) + salariosPagados;
    const otrosIngresos = otros.otrosIngresos;
    const otrosEgresos  = otros.otrosEgresos;
    // Ganancia neta incluye Otros ingresos/egresos de Caja, igual que
    // en la pestaña Financiero y en el Dashboard.
    const gananciaNeta  = vRes.ganancia - totalGastos + otrosIngresos - otrosEgresos;
    const margenBruto   = vRes.total>0 ? ((vRes.ganancia/vRes.total)*100).toFixed(1) : 0;
    const margenNeto    = vRes.total>0 ? ((gananciaNeta/vRes.total)*100).toFixed(1) : 0;

    const prods = (productos||[]).filter(p => p.tipo==='producto');
    const valorInventario = prods.reduce((s,p) => s+(Number(p.stock_actual||0)*Number(p.costo||0)),0);
    const stockBajo = prods.filter(esStockBajo);

    const { from, to } = getDateRange();
    const clientesNuevos = (clientes||[]).filter(c => enPeriodo(c.created_at, from, to)).length;

    // Unidades vendidas
    const unidsVendidas = detalles.filter(d=>d.tipo_item==='producto').reduce((s,d) => s+Number(d.cantidad),0);

    // Guardar en resumen global (para que dashboard/exportación puedan leer)
    R.cache.resumen = {
      ventas: vRes.total, compras: totalCompras, gastos: totalGastos,
      gananciaBruta: vRes.ganancia, gananciaNeta, capital,
      otrosIngresos, otrosEgresos,
      margenBruto, margenNeto, valorInventario, clientesNuevos,
      ticketPromedio: vRes.ticket, ventasCount: vRes.count,
      stockBajoCount: stockBajo.length, unidsVendidas,
    };

    // HERO
    setEl('eh-ventas',   fmt(vRes.total));
    setEl('eh-gastos',   fmt(totalGastos));
    setEl('eh-ganancia', fmt(gananciaNeta));
    setEl('eh-capital',  fmt(capital));
    setEl('eh-clientes', clientesNuevos.toString());

    // NUEVO: análisis narrativo del negocio (basado en los datos financieros)
    renderAnalisisNegocio({
      ventasTotal: vRes.total, ventasCount: vRes.count, ticket: vRes.ticket,
      gananciaBruta: vRes.ganancia, margenBruto,
      gananciaNeta, margenNeto,
      totalGastos, capital, otrosIngresos, otrosEgresos,
      stockBajoCount: stockBajo.length, clientesNuevos,
      valorInventario,
    });

    // Gráfica: evolución ventas por día
    await renderGraficaEvolucion(ventas);

    // Gráfica: financiero ejecutivo
    await renderGraficaFinancieroExec(movs);

    // Top productos
    await renderTopProductosExec(detalles);

    // Top clientes
    await renderTopClientesExec(clientes);

  } catch(e) { console.error('loadEjecutivo:', e); }
}

/* Genera el texto de análisis del negocio para el Resumen Ejecutivo.
   Usa exactamente los mismos números que ya se calcularon con los
   datos de Financiero (no se recalcula nada aparte). Solo afecta al
   texto mostrado en pantalla — no toca R.cache ni la exportación PDF. */
function renderAnalisisNegocio(d) {
  const el = document.getElementById('analisis-negocio-contenido');
  if (!el) return;

  const parrafos = [];
  const periodo = periodLabel().toLowerCase();

  // ---- Ventas ----
  if (d.ventasCount === 0) {
    parrafos.push(`<p>No se registraron ventas durante <strong>${periodo}</strong>. Podría ser un buen momento para revisar tu estrategia comercial, lanzar una promoción o contactar a clientes frecuentes.</p>`);
  } else {
    parrafos.push(`<p>Durante <strong>${periodo}</strong> tu negocio generó <strong>${fmt(d.ventasTotal)}</strong> en ventas, a través de <strong>${d.ventasCount}</strong> transacción${d.ventasCount!==1?'es':''}, con un ticket promedio de <strong>${fmt(d.ticket)}</strong>.</p>`);
  }

  // ---- Margen y ganancia neta ----
  const margenNum = parseFloat(d.margenNeto);
  let margenTxt, margenColor;
  if (d.ventasCount === 0) {
    margenTxt = null;
  } else if (margenNum >= 30) {
    margenTxt = 'lo cual refleja una salud financiera muy sólida';
    margenColor = 'var(--success)';
  } else if (margenNum >= 15) {
    margenTxt = 'lo cual indica una operación financieramente saludable';
    margenColor = 'var(--success)';
  } else if (margenNum >= 0) {
    margenTxt = 'un margen ajustado — conviene vigilar de cerca los gastos operativos';
    margenColor = 'var(--warning)';
  } else {
    margenTxt = 'el negocio cerró el período con pérdidas: los gastos superaron a los ingresos';
    margenColor = 'var(--danger)';
  }

  if (margenTxt) {
    parrafos.push(`<p>Tu margen neto es de <strong style="color:${margenColor}">${d.margenNeto}%</strong>, ${margenTxt}. La ganancia neta del período es de <strong style="color:${d.gananciaNeta>=0?'var(--success)':'var(--danger)'}">${fmt(d.gananciaNeta)}</strong>, luego de restar <strong>${fmt(d.totalGastos)}</strong> en gastos operativos${d.otrosEgresos>0?` y ${fmt(d.otrosEgresos)} en otros egresos de caja`:''}${d.otrosIngresos>0?`, y sumar ${fmt(d.otrosIngresos)} de otros ingresos de caja`:''}.</p>`);
  }

  // ---- Caja disponible ----
  if (d.capital <= 0) {
    parrafos.push(`<p>⚠️ Tu caja disponible es de <strong style="color:var(--danger)">${fmt(d.capital)}</strong>. Es recomendable actuar pronto para evitar problemas de liquidez.</p>`);
  } else if (d.capital < d.totalGastos) {
    parrafos.push(`<p>Tu caja disponible (<strong>${fmt(d.capital)}</strong>) es menor que tus gastos del período. Vale la pena monitorear de cerca el flujo de efectivo en los próximos días.</p>`);
  } else {
    parrafos.push(`<p>Tu caja disponible es de <strong style="color:var(--accent)">${fmt(d.capital)}</strong>, un nivel saludable frente a los gastos del período.</p>`);
  }

  // ---- Inventario ----
  if (d.stockBajoCount > 0) {
    parrafos.push(`<p>📦 Tienes <strong>${d.stockBajoCount}</strong> producto${d.stockBajoCount!==1?'s':''} con stock bajo. Revisa la pestaña de Inventario para reabastecer a tiempo y no perder ventas.</p>`);
  }

  // ---- Clientes ----
  if (d.clientesNuevos > 0) {
    parrafos.push(`<p>👥 Sumaste <strong>${d.clientesNuevos}</strong> cliente${d.clientesNuevos!==1?'s':''} nuevo${d.clientesNuevos!==1?'s':''} durante este período. Sigue cultivando esas relaciones para convertirlos en clientes frecuentes.</p>`);
  }

  el.innerHTML = parrafos.join('');
}

async function renderGraficaEvolucion(ventas) {
  // Agrupar ventas por día
  const map = {};
  ventas.forEach(v => {
    const d = v.fecha;
    map[d] = (map[d]||0) + Number(v.total);
  });
  const sorted = Object.entries(map).sort((a,b)=>a[0].localeCompare(b[0]));
  const labels = sorted.map(([d]) => fmtFechaCorta(d));
  const data   = sorted.map(([,v]) => v);

  createLineChart('chart-ventas-evolucion', labels,
    [{ label:'Ventas', data, borderColor:'#5a5af4', backgroundColor:'rgba(90,90,244,0.08)', fill:true }],
    'ventas-evolucion');
}

async function renderGraficaFinancieroExec(movs) {
  const mapIng = {}, mapEgr = {};
  movs.forEach(m => {
    const d = m.fecha;
    if (m.tipo_flujo==='INGRESO') mapIng[d] = (mapIng[d]||0)+Number(m.monto);
    else                           mapEgr[d] = (mapEgr[d]||0)+Number(m.monto);
  });
  const allDates = [...new Set([...Object.keys(mapIng),...Object.keys(mapEgr)])].sort();
  const labels   = allDates.map(d => fmtFechaCorta(d));
  const ingresos = allDates.map(d => mapIng[d]||0);
  const egresos  = allDates.map(d => mapEgr[d]||0);
  const ganancia = allDates.map((_,i) => ingresos[i]-egresos[i]);

  createBarChart('chart-financiero-exec', labels, [
    { label:'Ingresos', data:ingresos, backgroundColor:'rgba(90,90,244,0.7)' },
    { label:'Egresos',  data:egresos,  backgroundColor:'rgba(239,68,68,0.6)' },
    { label:'Ganancia', data:ganancia, backgroundColor:'rgba(34,197,94,0.7)' },
  ], 'financiero-exec');
}

async function renderTopProductosExec(detalles) {
  const tbody = document.getElementById('top-productos-exec');
  if (!tbody) return;
  const map = {};
  (detalles||[]).forEach(d => {
    if (!map[d.producto_nombre]) map[d.producto_nombre] = { qty:0, total:0 };
    map[d.producto_nombre].qty   += Number(d.cantidad);
    map[d.producto_nombre].total += Number(d.subtotal);
  });
  const sorted = Object.entries(map).sort((a,b)=>b[1].total-a[1].total).slice(0,5);
  if (!sorted.length) { tbody.innerHTML = emptyRow(4,'Sin datos en este período'); return; }
  tbody.innerHTML = sorted.map(([name,v],i) => `
    <tr>
      <td class="td-rank">${rankIcon(i)}</td>
      <td style="font-weight:500">${esc(name)}</td>
      <td class="td-right td-mono">${fmtNum(v.qty)}</td>
      <td class="td-right td-mono" style="color:var(--accent)">${fmt(v.total)}</td>
    </tr>`).join('');
}

async function renderTopClientesExec(clientes) {
  const tbody = document.getElementById('top-clientes-exec');
  if (!tbody) return;
  const top = (clientes||[]).filter(c=>Number(c.num_compras)>0)
    .sort((a,b)=>Number(b.total_compras)-Number(a.total_compras)).slice(0,5);
  if (!top.length) { tbody.innerHTML = emptyRow(4,'Sin clientes con compras'); return; }
  tbody.innerHTML = top.map((c,i) => `
    <tr>
      <td class="td-rank">${rankIcon(i)}</td>
      <td style="font-weight:500">${esc(c.nombre)}</td>
      <td class="td-right td-mono">${c.num_compras}</td>
      <td class="td-right td-mono" style="color:var(--accent)">${fmt(c.total_compras)}</td>
    </tr>`).join('');
}

/* ============================================================
   TAB: FINANCIERO
   FIX: Otros ingresos/egresos incluidos en ganancia neta y en
   la grilla financiera; nueva sección de IVA/Impuestos que solo
   LEE de movimientos_impuestos (misma tabla que impuestos.html).
   ============================================================ */
async function loadFinanciero() {
  try {
    const [ventas, compras, gastos, capital, productos, movs, mensual, otros, impMovs, salariosPagados] = await Promise.all([
      fetchVentas(), fetchCompras(), fetchGastos(), fetchCapital(),
      fetchProductos(), fetchMovimientos(), fetchDatosMensuales(),
      fetchOtrosMovimientos(), fetchImpuestos(), fetchSalariosPagados(),
    ]);

    const vRes = calcVentasResumen(ventas);
    const totalCompras = compras.reduce((s,c)=>s+Number(c.total),0);
    const totalGastos  = gastos.reduce((s,g)=>s+Number(g.monto),0) + salariosPagados;
    const otrosIngresos = otros.otrosIngresos;
    const otrosEgresos  = otros.otrosEgresos;
    const gananciaNeta = vRes.ganancia - totalGastos + otrosIngresos - otrosEgresos;
    const margenBruto  = vRes.total>0 ? ((vRes.ganancia/vRes.total)*100).toFixed(1) : 0;
    const margenNeto   = vRes.total>0 ? ((gananciaNeta/vRes.total)*100).toFixed(1) : 0;
    const valorInv     = (productos||[]).filter(p=>p.tipo==='producto')
      .reduce((s,p)=>s+(Number(p.stock_actual||0)*Number(p.costo||0)),0);

    // Tabla financiera
    setEl('fin-ingresos',       fmt(vRes.total));
    setEl('fin-costo-ventas',   fmt(vRes.costo));
    setEl('fin-ganancia-bruta', fmt(vRes.ganancia));
    setEl('fin-margen-bruto',   `${margenBruto}% margen bruto`);
    setEl('fin-compras',        fmt(totalCompras));
    setEl('fin-gastos',         fmt(totalGastos));
    setEl('fin-ganancia-neta',  fmt(gananciaNeta));
    setEl('fin-margen-neto',    `${margenNeto}% margen neto`);
    setEl('fin-capital',        fmt(capital));
    setEl('fin-inventario',     fmt(valorInv));
    // Otros ingresos / egresos en la grilla financiera
    setEl('fin-otros-ingresos', fmt(otros.otrosCaja ?? otrosIngresos));
    setEl('fin-otros-egresos',  fmt(otrosEgresos));
    setEl('fin-intereses-cobrados', fmt(otros.interesesCobrados || 0));
    { const c = document.getElementById('fin-intereses-cell'); if (c) c.style.display = (otros.interesesCobrados || 0) > 0 ? '' : 'none'; }

    const gnEl = document.getElementById('fin-ganancia-neta');
    if (gnEl) gnEl.style.color = gananciaNeta>=0 ? 'var(--success)' : 'var(--danger)';

    // ── Sección IVA / Impuestos (solo lectura) ──
    const iva = calcImpuestosResumen(impMovs);
    setEl('fin-iva-saldo',    fmt(iva.saldoActual));
    setEl('fin-iva-generado', fmt(iva.generadoPeriodo));
    setEl('fin-iva-pagado',   fmt(iva.pagadoTotal));
    setEl('fin-iva-ultimo',   iva.ultimoPago ? fmtFecha(iva.ultimoPago.created_at || iva.ultimoPago.fecha) : 'Sin pagos aún');
    // ─────────────────────────────────────────────────

    // Gráfica comparación mensual — SIEMPRE por mes del año en curso,
    // independiente del período seleccionado arriba (comportamiento
    // intencional, no cambia con día/semana/año).
    createBarChart('chart-comparacion-mensual', mensual.meses, [
      { label:'Ingresos', data:mensual.ventas,   backgroundColor:'rgba(90,90,244,0.7)' },
      { label:'Compras',  data:mensual.compras,  backgroundColor:'rgba(249,115,22,0.6)' },
      { label:'Gastos',   data:mensual.gastos,   backgroundColor:'rgba(239,68,68,0.6)' },
    ], 'comparacion-mensual');

    // FIX: Gráfica "Evolución de ganancia neta"
    // Antes usaba siempre 12 meses fijos del año en curso (no
    // respetaba el filtro de período) y el cálculo, al depender de
    // un arreglo de ganancias que en la práctica quedaba en 0,
    // terminaba mostrando visualmente la curva de gastos invertida.
    // Ahora se calcula la verdadera ganancia neta día por día
    // (ganancia bruta de ventas − gastos) usando los datos YA
    // filtrados por el período seleccionado (día/semana/mes/año/
    // personalizado), igual que el resto de gráficas de esta pestaña.
    renderGraficaGananciaNeta(ventas, gastos);

    // Gráfica métodos de pago
    const metodosMap = {};
    ventas.forEach(v => {
      const m = v.metodo_pago_nombre || 'Efectivo';
      metodosMap[m] = (metodosMap[m]||0) + Number(v.total);
    });
    const mLabels = Object.keys(metodosMap);
    const mValues = Object.values(metodosMap);
    if (mLabels.length) {
      createDoughnutChart('chart-metodos-pago', mLabels, mValues, 'metodos-pago');
      renderDonutLegend('metodos-pago-legend', mLabels, mValues, mValues.reduce((a,b)=>a+b,0));
    }

    // Gráfica flujo de caja
    const flujoDias = {};
    movs.forEach(m => {
      flujoDias[m.fecha] = flujoDias[m.fecha] || { ing:0, egr:0 };
      if (m.tipo_flujo==='INGRESO') flujoDias[m.fecha].ing += Number(m.monto);
      else                           flujoDias[m.fecha].egr += Number(m.monto);
    });
    const fKeys = Object.keys(flujoDias).sort();
    createBarChart('chart-flujo-caja', fKeys.map(d=>fmtFechaCorta(d)), [
      { label:'Ingresos', data:fKeys.map(d=>flujoDias[d].ing), backgroundColor:'rgba(34,197,94,0.7)' },
      { label:'Egresos',  data:fKeys.map(d=>flujoDias[d].egr), backgroundColor:'rgba(239,68,68,0.6)' },
    ], 'flujo-caja');

  } catch(e) { console.error('loadFinanciero:', e); }
}

/* Verdadera ganancia neta por día, dentro del período seleccionado */
function renderGraficaGananciaNeta(ventas, gastos) {
  const mapGan = {}, mapGas = {};
  (ventas||[]).forEach(v => {
    // FIX: ganancia por venta neta de IVA (total - impuesto - costo),
    // no el campo "ganancia" guardado (podía desincuadrar).
    const netoDia = (Number(v.total) - Number(v.impuesto||0)) - Number(v.costo_total||0);
    mapGan[v.fecha] = (mapGan[v.fecha]||0) + netoDia;
  });
  (gastos||[]).forEach(g => { mapGas[g.fecha] = (mapGas[g.fecha]||0) + Number(g.monto); });

  const allDates = [...new Set([...Object.keys(mapGan), ...Object.keys(mapGas)])].sort();
  const labels = allDates.map(d => fmtFechaCorta(d));
  const data   = allDates.map(d => (mapGan[d]||0) - (mapGas[d]||0));

  createLineChart('chart-ganancia-evolucion', labels,
    [{ label:'Ganancia neta', data, borderColor:'#22c55e', backgroundColor:'rgba(34,197,94,0.08)', fill:true }],
    'ganancia-evolucion');
}

/* ============================================================
   TAB: VENTAS
   ============================================================ */
async function loadVentasTab() {
  try {
    const [ventas, detalles] = await Promise.all([fetchVentas(), fetchVentasDetalles()]);
    const vRes = calcVentasResumen(ventas);

    const unidades = detalles.filter(d=>d.tipo_item==='producto' && !d.combo_id && !d.promocion_id).reduce((s,d)=>s+Number(d.cantidad),0);
    R.cache.ventasDetalles = detalles;
    try { window.N360VentasTipo && N360VentasTipo.renderPantalla(ventas, detalles); } catch (eTipo) { console.warn('Ventas por tipo:', eTipo); }

    setEl('v-monto',    fmt(vRes.total));
    setEl('v-count',    `${vRes.count} venta${vRes.count!==1?'s':''}`);
    setEl('v-ticket',   fmt(vRes.ticket));
    setEl('v-mayor',    fmt(vRes.mayor?.total||0));
    setEl('v-unidades', fmtNum(unidades));

    // Gráfica por día
    const mapDia = {};
    ventas.forEach(v => { mapDia[v.fecha] = (mapDia[v.fecha]||0)+Number(v.total); });
    const dias   = Object.entries(mapDia).sort((a,b)=>a[0].localeCompare(b[0]));
    createLineChart('chart-ventas-dia', dias.map(([d])=>fmtFechaCorta(d)),
      [{ label:'Ventas diarias', data:dias.map(([,v])=>v),
        borderColor:'#5a5af4', backgroundColor:'rgba(90,90,244,0.08)', fill:true }],
      'ventas-dia');

    // Top productos
    const prodMap = {};
    detalles.forEach(d => {
      if (!prodMap[d.producto_nombre]) prodMap[d.producto_nombre] = { qty:0, total:0 };
      prodMap[d.producto_nombre].qty   += Number(d.cantidad);
      prodMap[d.producto_nombre].total += Number(d.subtotal);
    });
    const topProds = Object.entries(prodMap).sort((a,b)=>b[1].total-a[1].total).slice(0,10);
    const tbody = document.getElementById('top-productos-ventas');
    if (tbody) {
      tbody.innerHTML = topProds.length
        ? topProds.map(([name,v],i) => `
          <tr><td class="td-rank">${rankIcon(i)}</td>
          <td style="font-weight:500;font-size:12.5px">${esc(name)}</td>
          <td class="td-right td-mono">${fmtNum(v.qty)}</td>
          <td class="td-right td-mono" style="color:var(--accent)">${fmt(v.total)}</td></tr>`).join('')
        : emptyRow(4,'Sin detalles de venta');
    }

    // Categorías
    const catEl = document.getElementById('categorias-ventas-list');
    if (catEl) {
      // Obtener categorías desde productos vendidos
      const catMap = {};
      detalles.forEach(d => {
        const prod = (R.cache.productos||[]).find(p=>p.id===d.producto_id);
        const cat  = prod?.categoria || 'Sin categoría';
        catMap[cat] = (catMap[cat]||0) + Number(d.subtotal);
      });
      const catTotal = Object.values(catMap).reduce((a,b)=>a+b,0);
      const catSorted = Object.entries(catMap).sort((a,b)=>b[1]-a[1]);
      catEl.innerHTML = catSorted.length ? catSorted.map(([cat,val],i) => `
        <div style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px">
            <span style="font-size:12.5px;font-weight:600;color:var(--text-primary)">${esc(cat)}</span>
            <span style="font-size:12.5px;font-weight:700;font-family:var(--font-mono)">${fmt(val)}</span>
          </div>
          <div class="progress-bar-wrap">
            <div class="progress-bar">
              <div class="progress-bar-fill" style="width:${catTotal>0?(val/catTotal*100).toFixed(0):0}%;background:${CHART_COLORS[i%10]}"></div>
            </div>
            <span class="progress-label">${catTotal>0?((val/catTotal)*100).toFixed(0):0}%</span>
          </div>
        </div>`).join('')
        : '<p style="color:var(--text-muted);font-size:13px">Sin datos</p>';
    }

    // Marcas / Proveedores (opcional — solo aparece si hay productos con marca asignada)
    const marcaEl = document.getElementById('marcas-ventas-list');
    if (marcaEl) {
      const marcaMap = {};
      detalles.forEach(d => {
        const prod  = (R.cache.productos||[]).find(p=>p.id===d.producto_id);
        if (!prod?.proveedor_nombre) return; // sin marca asignada: no se cuenta como grupo
        const marca = prod.proveedor_nombre;
        marcaMap[marca] = (marcaMap[marca]||0) + Number(d.subtotal);
      });
      const marcaEntries = Object.entries(marcaMap);
      const wrap = document.getElementById('marcas-ventas-wrap');
      if (!marcaEntries.length) {
        // No hay marcas configuradas todavía: ocultar el panel en vez de mostrarlo vacío
        if (wrap) wrap.style.display = 'none';
      } else {
        if (wrap) wrap.style.display = '';
        const marcaTotal  = marcaEntries.reduce((a,[,v])=>a+v,0);
        const marcaSorted = marcaEntries.sort((a,b)=>b[1]-a[1]);
        marcaEl.innerHTML = marcaSorted.map(([marca,val],i) => `
          <div style="margin-bottom:10px">
            <div style="display:flex;justify-content:space-between;margin-bottom:4px">
              <span style="font-size:12.5px;font-weight:600;color:var(--text-primary)">🏷️ ${esc(marca)}</span>
              <span style="font-size:12.5px;font-weight:700;font-family:var(--font-mono)">${fmt(val)}</span>
            </div>
            <div class="progress-bar-wrap">
              <div class="progress-bar">
                <div class="progress-bar-fill" style="width:${marcaTotal>0?(val/marcaTotal*100).toFixed(0):0}%;background:${CHART_COLORS[i%10]}"></div>
              </div>
              <span class="progress-label">${marcaTotal>0?((val/marcaTotal)*100).toFixed(0):0}%</span>
            </div>
          </div>`).join('');
      }
    }

    // Métodos de pago
    const metEl = document.getElementById('metodos-ventas-list');
    if (metEl) {
      const metMap = {};
      ventas.forEach(v => {
        const m = v.metodo_pago_nombre || 'Efectivo';
        metMap[m] = (metMap[m]||0) + Number(v.total);
      });
      const metTotal = Object.values(metMap).reduce((a,b)=>a+b,0);
      const metSorted = Object.entries(metMap).sort((a,b)=>b[1]-a[1]);
      metEl.innerHTML = metSorted.length ? metSorted.map(([met,val],i) => `
        <div style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px">
            <span style="font-size:12.5px;font-weight:600;color:var(--text-primary)">${esc(met)}</span>
            <span style="font-size:12.5px;font-weight:700;font-family:var(--font-mono)">${fmt(val)}</span>
          </div>
          <div class="progress-bar-wrap">
            <div class="progress-bar">
              <div class="progress-bar-fill" style="width:${metTotal>0?(val/metTotal*100).toFixed(0):0}%;background:${CHART_COLORS[(i+3)%10]}"></div>
            </div>
            <span class="progress-label">${metTotal>0?((val/metTotal)*100).toFixed(0):0}%</span>
          </div>
        </div>`).join('')
        : '<p style="color:var(--text-muted);font-size:13px">Sin datos</p>';
    }

  } catch(e) { console.error('loadVentasTab:', e); }
}

/* ============================================================
   TAB: COMPRAS
   ============================================================ */
async function loadComprasTab() {
  try {
    const [compras, detalles] = await Promise.all([fetchCompras(), fetchComprasDetalles()]);
    const totalInv = compras.reduce((s,c)=>s+Number(c.total),0);
    const count    = compras.length;
    const promedio = count>0 ? totalInv/count : 0;
    const unidades = detalles.reduce((s,d)=>s+Number(d.cantidad),0);

    // Proveedor principal
    const provMap = {};
    compras.forEach(c => {
      const prov = c.proveedor_nombre || 'Sin proveedor';
      provMap[prov] = (provMap[prov]||0) + Number(c.total);
    });
    const provSorted = Object.entries(provMap).sort((a,b)=>b[1]-a[1]);
    const provPrincipal = provSorted[0] || ['—', 0];

    setEl('c-monto',         fmt(totalInv));
    setEl('c-count',         `${count} compra${count!==1?'s':''}`);
    setEl('c-promedio',      fmt(promedio));
    setEl('c-proveedor',     provPrincipal[0]);
    setEl('c-proveedor-monto', fmt(provPrincipal[1]));
    setEl('c-unidades',      fmtNum(unidades));

    // Gráfica compras por mes (últimos 12 meses)
    const mensual = await fetchDatosMensuales();
    createBarChart('chart-compras-mes', mensual.meses,
      [{ label:'Compras', data:mensual.compras, backgroundColor:'rgba(249,115,22,0.7)' }],
      'compras-mes');

    // Gráfica por proveedor
    if (provSorted.length) {
      const top6prov = provSorted.slice(0,6);
      createDoughnutChart('chart-compras-proveedor', top6prov.map(([l])=>l), top6prov.map(([,v])=>v), 'compras-proveedor');
      const provTotal = top6prov.reduce((s,[,v])=>s+v,0);
      renderDonutLegend('proveedores-legend', top6prov.map(([l])=>l), top6prov.map(([,v])=>v), provTotal);
    }

    // Compras recientes
    const tbody = document.getElementById('compras-recientes-tbody');
    if (tbody) {
      tbody.innerHTML = compras.slice(0,10).map(c => `
        <tr>
          <td><span style="font-family:var(--font-mono);font-size:12px;color:var(--accent);font-weight:700">${esc(c.numero)}</span></td>
          <td class="td-muted">${fmtFecha(c.fecha)}</td>
          <td style="font-weight:500">${esc(c.proveedor_nombre||'—')}</td>
          <td class="td-right td-mono" style="color:var(--accent-3)">${fmt(c.total)}</td>
          <td><span class="badge badge-success">Completada</span></td>
        </tr>`).join('') || emptyRow(5,'Sin compras en este período');
    }

  } catch(e) { console.error('loadComprasTab:', e); }
}

/* ============================================================
   TAB: INVENTARIO
   ============================================================ */
async function loadInventario() {
  try {
    const [productos, detalles] = await Promise.all([fetchProductos(), fetchVentasDetalles()]);
    const prods    = (productos||[]).filter(p=>p.tipo==='producto');
    const servicios= (productos||[]).filter(p=>p.tipo==='servicio');
    const activos  = prods.filter(p=>p.activo);
    const valorInv = activos.reduce((s,p)=>s+(Number(p.stock_actual||0)*Number(p.costo||0)),0);
    const stockBajo= activos.filter(esStockBajo);

    // Productos sin movimiento (sin ventas en este período)
    const prodsConVentas = new Set((detalles||[]).filter(d=>!d.es_devolucion).map(d=>d.producto_id));
    const sinMovimiento  = activos.filter(p=>!prodsConVentas.has(p.id));

    setEl('inv-valor',   fmt(valorInv));
    setEl('inv-total',   activos.length.toString());
    setEl('inv-servicios', `${servicios.length} servicios`);
    // "Stock bajo" en 0 es algo BUENO (nada requiere atención), pero un "0"
    // solo puede leerse como "tu stock está en cero" — se aclara con texto
    // y color en vez de dejar solo el número.
    const bajoEl    = document.getElementById('inv-bajo');
    const bajoSubEl = document.getElementById('inv-bajo-sub');
    const bajoIconWrap = document.getElementById('inv-bajo-icon-wrap');
    if (bajoEl) {
      if (stockBajo.length === 0) {
        bajoEl.textContent = '✅';
        bajoEl.style.color = 'var(--success)';
        if (bajoSubEl) bajoSubEl.textContent = 'Todo en orden, ningún producto bajo';
        if (bajoIconWrap) {
          bajoIconWrap.style.background = 'var(--success-soft)';
          const svgStroke = bajoIconWrap.querySelector('svg');
          if (svgStroke) svgStroke.setAttribute('stroke', 'var(--success)');
        }
      } else {
        bajoEl.textContent = stockBajo.length.toString();
        bajoEl.style.color = 'var(--danger)';
        if (bajoSubEl) bajoSubEl.textContent = 'requieren atención';
        if (bajoIconWrap) {
          bajoIconWrap.style.background = 'var(--danger-soft)';
          const svgStroke = bajoIconWrap.querySelector('svg');
          if (svgStroke) svgStroke.setAttribute('stroke', 'var(--danger)');
        }
      }
    }
    setEl('inv-sin-mov', sinMovimiento.length.toString());

    // Mayor valor en inventario
    const tbodyValor = document.getElementById('inv-mayor-valor');
    if (tbodyValor) {
      const top = activos.filter(p=>Number(p.stock_actual)>0)
        .map(p=>({...p, valor:Number(p.stock_actual||0)*Number(p.costo||0)}))
        .sort((a,b)=>b.valor-a.valor).slice(0,8);
      tbodyValor.innerHTML = top.length ? top.map((p,i) => `
        <tr>
          <td class="td-rank">${rankIcon(i)}</td>
          <td style="font-weight:500">${esc(p.nombre)}</td>
          <td class="td-right td-mono">${fmtStockU(p)}</td>
          <td class="td-right td-mono" style="color:var(--accent)">${fmt(p.valor)}</td>
        </tr>`).join('') : emptyRow(4,'Sin productos con stock');
    }

    // Stock bajo
    const tbodyBajo = document.getElementById('inv-stock-bajo');
    if (tbodyBajo) {
      tbodyBajo.innerHTML = stockBajo.length ? stockBajo.slice(0,10).map(p => {
        const pct = Number(p.stock_minimo)>0 ? ((Number(p.stock_actual)/Number(p.stock_minimo))*100).toFixed(0) : 0;
        const badgeCls = Number(p.stock_actual)===0 ? 'badge-danger' : 'badge-warning';
        const badgeTxt = Number(p.stock_actual)===0 ? 'Sin stock' : 'Stock bajo';
        return `<tr>
          <td style="font-weight:500">${esc(p.nombre)}</td>
          <td class="td-right td-mono" style="color:var(--danger)">${fmtStockU(p)}</td>
          <td class="td-right td-mono">${fmtNum(p.stock_minimo)}</td>
          <td><span class="badge ${badgeCls}">${badgeTxt}</span></td>
        </tr>`;
      }).join('') : emptyRow(4,'Sin productos con stock bajo ✅');
    }

    // Filtro secundario "Marca / Proveedor" — solo se muestra si hay marcas configuradas
    const marcasUnicas = [...new Map(
      activos.filter(p=>p.proveedor_id).map(p=>[p.proveedor_id, p.proveedor_nombre])
    ).entries()];
    const filtroMarcaWrap = document.getElementById('inv-filtro-marca-wrap');
    const filtroMarcaSel  = document.getElementById('inv-filtro-marca');
    if (filtroMarcaWrap && filtroMarcaSel) {
      if (!marcasUnicas.length) {
        filtroMarcaWrap.style.display = 'none';
      } else {
        filtroMarcaWrap.style.display = '';
        if (!filtroMarcaSel.dataset.bound) {
          filtroMarcaSel.innerHTML = '<option value="">Todas las marcas</option>' +
            marcasUnicas.map(([id,nombre]) => `<option value="${id}">${esc(nombre)}</option>`).join('');
          filtroMarcaSel.addEventListener('change', () => renderInventarioTablaCompleta(activos, filtroMarcaSel.value));
          filtroMarcaSel.dataset.bound = '1';
        }
      }
    }

    // Valor de inventario por marca / proveedor (panel opcional)
    const marcaValorEl  = document.getElementById('inv-marcas-list');
    const marcaValorWrap = document.getElementById('inv-marcas-wrap');
    if (marcaValorEl && marcaValorWrap) {
      const marcaMap = {};
      activos.forEach(p => {
        if (!p.proveedor_nombre) return;
        marcaMap[p.proveedor_nombre] = (marcaMap[p.proveedor_nombre]||0) + (Number(p.stock_actual||0)*Number(p.costo||0));
      });
      const entries = Object.entries(marcaMap);
      if (!entries.length) {
        marcaValorWrap.style.display = 'none';
      } else {
        marcaValorWrap.style.display = '';
        const total  = entries.reduce((a,[,v])=>a+v,0);
        const sorted = entries.sort((a,b)=>b[1]-a[1]);
        marcaValorEl.innerHTML = sorted.map(([marca,val],i) => `
          <div style="margin-bottom:10px">
            <div style="display:flex;justify-content:space-between;margin-bottom:4px">
              <span style="font-size:12.5px;font-weight:600;color:var(--text-primary)">🏷️ ${esc(marca)}</span>
              <span style="font-size:12.5px;font-weight:700;font-family:var(--font-mono)">${fmt(val)}</span>
            </div>
            <div class="progress-bar-wrap">
              <div class="progress-bar">
                <div class="progress-bar-fill" style="width:${total>0?(val/total*100).toFixed(0):0}%;background:${CHART_COLORS[i%10]}"></div>
              </div>
              <span class="progress-label">${total>0?((val/total)*100).toFixed(0):0}%</span>
            </div>
          </div>`).join('');
      }
    }

    // Tabla completa
    renderInventarioTablaCompleta(activos, '');

  } catch(e) { console.error('loadInventario:', e); }
}

/* ============================================================
   ACTIVOS FIJOS
   Mismo cálculo de depreciación por línea recta ya usado y probado
   en activos.js — duplicado aquí a propósito, evita cargar todo ese
   archivo solo para esto.
   ============================================================ */
async function fetchActivos() {
  const data = await leerTodo(() => sb.from('activos_fijos').select('*').eq('auth_user_id', R.userId).order('created_at', { ascending: false }).order('id'), 'activos fijos');
  R.cache.activos = data || [];
  return R.cache.activos;
}

function calcularDepreciacionActivo(a) {
  const costo = Number(a.costo_adquisicion);
  const residual = Number(a.valor_residual || 0);
  const vidaUtilMeses = Number(a.vida_util_anos) * 12;
  const depreciable = Math.max(0, costo - residual);
  const depreciacionMensual = vidaUtilMeses > 0 ? depreciable / vidaUtilMeses : 0;

  const fechaAdq = new Date(a.fecha_adquisicion + 'T00:00:00');
  const hoy = new Date();
  let meses = (hoy.getFullYear() - fechaAdq.getFullYear()) * 12 + (hoy.getMonth() - fechaAdq.getMonth());
  if (hoy.getDate() < fechaAdq.getDate()) meses -= 1;
  meses = Math.max(0, Math.min(meses, vidaUtilMeses));

  const depreciacionAcumulada = Math.round(depreciacionMensual * meses * 100) / 100;
  const valorEnLibros = Math.round((costo - depreciacionAcumulada) * 100) / 100;
  return { depreciacionAcumulada, valorEnLibros, mesesRestantes: vidaUtilMeses - meses };
}

const ESTADO_ACTIVO_LABEL_REP = { activo:'Activo', mantenimiento:'En mantenimiento', baja:'Dado de baja' };

async function loadActivosTab() {
  try {
    const activos = await fetchActivos();
    const activosVivos = activos.filter(a => a.estado !== 'baja');

    let valorLibrosTotal = 0, depreciacionTotal = 0, casiDepreciados = 0;
    activosVivos.forEach(a => {
      const dep = calcularDepreciacionActivo(a);
      valorLibrosTotal += dep.valorEnLibros;
      depreciacionTotal += dep.depreciacionAcumulada;
      if (dep.mesesRestantes <= 2) casiDepreciados++;
    });

    setEl('act-total', activos.length.toString());
    setEl('act-mantenimiento', `${activos.filter(a=>a.estado==='mantenimiento').length} en mantenimiento`);
    setEl('act-valor-libros', fmt(valorLibrosTotal));
    setEl('act-depreciacion', fmt(depreciacionTotal));
    setEl('act-casi-depreciados', casiDepreciados.toString());

    const tbody = document.getElementById('act-tabla-completa');
    if (tbody) {
      if (!activos.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted)">Todavía no has registrado ningún activo fijo.</td></tr>`;
      } else {
        tbody.innerHTML = activos.map(a => {
          const dep = calcularDepreciacionActivo(a);
          return `<tr>
            <td>${esc(a.numero)}</td><td>${esc(a.nombre)}</td><td>${esc(a.categoria)}</td>
            <td>${ESTADO_ACTIVO_LABEL_REP[a.estado]||a.estado}</td>
            <td class="th-right">${fmt(a.costo_adquisicion)}</td>
            <td class="th-right">${fmt(dep.depreciacionAcumulada)}</td>
            <td class="th-right">${fmt(dep.valorEnLibros)}</td>
          </tr>`;
        }).join('');
      }
    }
  } catch(e) { console.error('loadActivosTab:', e); }
}

// Tabla completa de inventario — separada para poder re-renderizar al
// cambiar el filtro secundario de Marca/Proveedor sin duplicar lógica.
function renderInventarioTablaCompleta(activos, filtroProveedorId) {
  const tbodyFull = document.getElementById('inv-tabla-completa');
  if (!tbodyFull) return;
  const lista = filtroProveedorId
    ? activos.filter(p => p.proveedor_id === filtroProveedorId)
    : activos;
  const sorted = [...lista].sort((a,b)=>a.nombre.localeCompare(b.nombre));
  tbodyFull.innerHTML = sorted.length ? sorted.map(p => {
    const precio = Number(p.precio||0), costo = Number(p.costo||0);
    const margen = precio>0 ? ((precio-costo)/precio*100).toFixed(1) : 0;
    const margenCls = margen>=40?'style="color:var(--success);font-weight:700"' : margen>=20?'style="color:var(--warning);font-weight:700"' : 'style="color:var(--danger);font-weight:700"';
    const valor = Number(p.stock_actual||0)*costo;
    return `<tr>
      <td style="font-weight:500">${esc(p.nombre)}</td>
      <td class="td-muted" style="font-family:var(--font-mono);font-size:12px">${esc(p.sku||'—')}</td>
      <td class="td-muted">
        ${esc(p.categoria||'—')}
        ${p.proveedor_nombre ? `<div style="font-size:11px;color:var(--text-muted)">🏷️ ${esc(p.proveedor_nombre)}</div>` : ''}
      </td>
      <td class="td-right td-mono">${fmtStockU(p)}</td>
      <td class="td-right td-mono">${fmt(costo)}</td>
      <td class="td-right td-mono">${fmt(precio)}</td>
      <td class="td-right" ${margenCls}>${margen}%</td>
      <td class="td-right td-mono" style="color:var(--accent)">${fmt(valor)}</td>
    </tr>`;
  }).join('') : emptyRow(8,'Sin productos registrados');
}

/* ============================================================
   TAB: CLIENTES
   ============================================================ */
async function loadClientesTab() {
  try {
    const [clientes] = await Promise.all([fetchClientes()]);
    const { from, to } = getDateRange();
    const hace60   = ymd(new Date(Date.now()-60*86400000));

    const nuevos    = (clientes||[]).filter(c=>enPeriodo(c.created_at, from, to)).length;
    const activos   = (clientes||[]).filter(c=>c.ultima_compra && c.ultima_compra>=hace60).length;
    const frecuentes= (clientes||[]).filter(c=>Number(c.num_compras)>=5).length;
    const inactivos = (clientes||[]).filter(c=>c.ultima_compra && c.ultima_compra<hace60).length;

    setEl('cli-nuevos',     nuevos.toString());
    setEl('cli-activos',    activos.toString());
    setEl('cli-frecuentes', frecuentes.toString());
    setEl('cli-inactivos',  inactivos.toString());

    // Top por facturación
    const topFac = (clientes||[]).filter(c=>Number(c.num_compras)>0)
      .sort((a,b)=>Number(b.total_compras)-Number(a.total_compras)).slice(0,10);
    const tbodyFac = document.getElementById('top-clientes-tabla');
    if (tbodyFac) {
      tbodyFac.innerHTML = topFac.length ? topFac.map((c,i) => `
        <tr>
          <td class="td-rank">${rankIcon(i)}</td>
          <td style="font-weight:500">${esc(c.nombre)}</td>
          <td class="td-right td-mono">${c.num_compras}</td>
          <td class="td-right td-mono" style="color:var(--accent)">${fmt(c.total_compras)}</td>
          <td class="td-muted">${fmtFecha(c.ultima_compra)}</td>
        </tr>`).join('') : emptyRow(5,'Sin clientes con compras registradas');
    }

    // Top por frecuencia
    const topFrec = (clientes||[]).filter(c=>Number(c.num_compras)>0)
      .sort((a,b)=>Number(b.num_compras)-Number(a.num_compras)).slice(0,10);
    const tbodyFrec = document.getElementById('top-clientes-frecuencia');
    if (tbodyFrec) {
      tbodyFrec.innerHTML = topFrec.length ? topFrec.map((c,i) => `
        <tr>
          <td class="td-rank">${rankIcon(i)}</td>
          <td style="font-weight:500">${esc(c.nombre)}</td>
          <td class="td-right td-mono" style="color:var(--accent-4)">${c.num_compras}</td>
          <td class="td-right td-mono">${fmt(c.total_compras)}</td>
        </tr>`).join('') : emptyRow(4,'Sin datos');
    }

    // NUEVO: compras de cada cliente en el período (qué compró, cuándo, cuánto)
    if (window.N360ReportesDetalle) {
      if (!R.cache.ventas.length) await fetchVentas();
      if (!R.cache.ventasDetalles || !R.cache.ventasDetalles.length) R.cache.ventasDetalles = await fetchVentasDetalles();
      N360ReportesDetalle.panelClientes(ctxDetalle());
    }

  } catch(e) { console.error('loadClientesTab:', e); }
}

/* ============================================================
   TAB: CRÉDITOS
   - "Monto producto/capital": lo que vale el producto/servicio (venta)
     o el capital financiado (préstamo), SIN intereses ni impuestos.
   - "Total con impuestos e intereses": suma de todas las cuotas del
     crédito (capital + interés + impuesto de cada cuota).
   - "Ganancia estimada": solo el interés generado, menos el impuesto
     que se cobró sobre ese interés (nunca incluye el valor del
     producto ni los impuestos sobre el capital).
   ============================================================ */
// Proforma de origen de cada crédito (PR-…), por lotes: devuelve un Map(credito_id -> número).
async function mapaProformasCreditos(lista) {
  const out = new Map();
  if (!window.N360ProformaCredito || !lista.length) return out;
  try {
    for (let i = 0; i < lista.length; i += LOTE_IDS) {
      const m = await N360ProformaCredito.mapa(sb, R.userId, lista.slice(i, i + LOTE_IDS));
      m.forEach((v, k) => out.set(k, v));
    }
  } catch (e) { console.warn('mapaProformasCreditos:', e); }
  return out;
}

async function fetchCreditosReporte() {
  const creditos = await leerTodo(() => sb.from('creditos').select('*')
    .eq('auth_user_id', R.userId)
    .gte('fecha_inicio', getDateRange().from)
    .lte('fecha_inicio', getDateRange().to).order('id'), 'créditos');

  const lista = creditos || [];
  if (!lista.length) return [];
  // Proforma de origen de cada crédito (PR-…), solo para mostrar
  const prMap = await mapaProformasCreditos(lista);

  const ids = lista.map(c => c.id);
  const cuotas = await leerPorIds(ids, ch => sb.from('creditos_cuotas')
    .select('id,credito_id,monto_total,impuesto')
    .in('credito_id', ch).order('id'), 'cuotas de créditos');

  const clienteIds = [...new Set(lista.map(c => c.cliente_id).filter(Boolean))];
  const clientesData = await leerPorIds(clienteIds, ch => sb.from('clientes').select('id,nombre,apellido')
    .in('id', ch).order('id'), 'clientes de créditos');
  const clienteMap = new Map((clientesData||[]).map(c => [c.id, c]));

  const sumaPorCredito = new Map(); // credito_id -> { totalCuotas, totalImpuesto }
  (cuotas||[]).forEach(c => {
    const acc = sumaPorCredito.get(c.credito_id) || { totalCuotas: 0, totalImpuesto: 0 };
    acc.totalCuotas += Number(c.monto_total||0);
    acc.totalImpuesto += Number(c.impuesto||0);
    sumaPorCredito.set(c.credito_id, acc);
  });

  return lista.map(c => {
    const sum = sumaPorCredito.get(c.id) || { totalCuotas: Number(c.total_financiado||0), totalImpuesto: 0 };
    const cliente = clienteMap.get(c.cliente_id);
    // El impuesto de un crédito por venta se cobra sobre el capital (no es parte de la
    // ganancia por interés); el de un crédito financiero se cobra sobre el interés.
    const impuestoSobreInteres = c.tipo === 'financiero' ? sum.totalImpuesto : 0;
    const gananciaEstimada = Math.max(0, Number(c.total_intereses||0) - impuestoSobreInteres);
    return {
      id: c.id,
      numero_credito: c.numero_credito,
      numero_proforma: prMap.get(c.id) || null,
      cliente: cliente ? `${cliente.nombre} ${cliente.apellido||''}`.trim() : '—',
      tipo: c.tipo,
      fecha_inicio: c.fecha_inicio,
      montoProducto: Number(c.capital_financiado||0),
      totalCuotas: sum.totalCuotas,
      gananciaEstimada,
      estado: c.estado,
    };
  });
}

/* ------------------------------------------------------------
   HISTORIAL DE PAGOS — una fila por cuota, con datos del cliente.
   Solo incluye créditos del cliente (nunca clientes sin crédito).
   Cubre tanto cuotas ya pagadas como las que faltan (pendiente,
   vencida, parcial), que es justo el "historial de pagos" que se
   muestra en pantalla y se usa para exportar (individual y en el
   Reporte General).
   ------------------------------------------------------------ */

// Detalle por factura del estado de cuenta: cantidad, producto, fecha de entrega, total por factura y gran total.
function filasDetalleFacturas(numeros) {
  const prods = R.cache.creditosProductos || new Map();
  const fact = R.cache.creditosFactura || new Map();
  const fechaC = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.slice(8, 10) + '/' + iso.slice(5, 10).slice(0, 2) + '/' + iso.slice(0, 4) : '';
  const filas = [], totales = new Set(); let gran = 0, hay = false;
  numeros.filter(nc => prods.has(nc)).sort().forEach(nc => {
    const f = fact.get(nc) || {}, lin = prods.get(nc); hay = true;
    let suma = 0;
    lin.forEach(d => {
      const sub = Number(d.subtotal != null ? d.subtotal : Number(d.cantidad || 0) * Number(d.precio || 0));
      suma += sub;
      filas.push([nc, fechaC(f.fecha), Number(d.cantidad || 0), d.producto_nombre || '—', Number(d.precio || 0), sub]);
    });
    const tot = f.total > 0 ? f.total : suma; gran += tot;
    filas.push([nc, '', '', 'Total ' + nc, '', tot]); totales.add(filas.length - 1);
  });
  if (hay) { filas.push(['', '', '', 'GRAN TOTAL', '', gran]); totales.add(filas.length - 1); }
  return { filas, totales, gran, hay };
}

async function fetchCreditosHistorialPagos() {
  const creditos = await leerTodo(() => sb.from('creditos').select('id,numero_credito,tipo,cliente_id,num_cuotas,venta_id,fecha_inicio,total_financiado')
    .eq('auth_user_id', R.userId)
    .gte('fecha_inicio', getDateRange().from)
    .lte('fecha_inicio', getDateRange().to).order('id'), 'créditos');

  const lista = creditos || [];
  if (!lista.length) { R.cache.creditosProductos = new Map(); R.cache.creditosFactura = new Map(); return []; }

  const creditoMap = new Map(lista.map(c => [c.id, c]));
  const ids = lista.map(c => c.id);
  const prMapH = await mapaProformasCreditos(lista);

  // Productos financiados — se leen de la venta que originó cada
  // crédito (creditos NUNCA guarda productos directamente). Los
  // créditos creados sin venta (deuda existente migrada) simplemente
  // no tienen nada aquí.
  const ventaIds = lista.map(c => c.venta_id).filter(Boolean);
  const productosPorCredito = new Map();
  if (ventaIds.length) {
    const detalles = await leerPorIds(ventaIds, ch => sb.from('venta_detalles').select('id,venta_id,producto_nombre,cantidad,precio,subtotal').in('venta_id', ch).order('id'), 'productos de créditos');
    const porVenta = new Map();
    (detalles||[]).forEach(d => {
      if (!porVenta.has(d.venta_id)) porVenta.set(d.venta_id, []);
      porVenta.get(d.venta_id).push(d);
    });
    lista.forEach(c => {
      if (c.venta_id && porVenta.has(c.venta_id)) productosPorCredito.set(c.numero_credito, porVenta.get(c.venta_id));
    });
  }
  R.cache.creditosProductos = productosPorCredito;
  // Fecha de entrega (fecha del crédito) y total de cada factura, para el detalle por producto del estado de cuenta.
  R.cache.creditosFactura = new Map(lista.map(c => [c.numero_credito, { fecha: String(c.fecha_inicio || '').slice(0, 10), total: Number(c.total_financiado || 0) }]));

  const cuotas = await leerPorIds(ids, ch => sb.from('creditos_cuotas')
    .select('id,credito_id,numero,fecha_vencimiento,monto_total,monto_pagado,saldo,estado,updated_at')
    .in('credito_id', ch)
    .order('numero').order('id'), 'cuotas de créditos');

  const clienteIds = [...new Set(lista.map(c => c.cliente_id).filter(Boolean))];
  const clientesData = await leerPorIds(clienteIds, ch => sb.from('clientes').select('id,nombre,apellido,telefono,correo')
    .in('id', ch).order('id'), 'clientes de créditos');
  const clienteMap = new Map((clientesData||[]).map(c => [c.id, c]));

  return (cuotas||[]).map(cu => {
    const credito = creditoMap.get(cu.credito_id) || {};
    const cliente  = clienteMap.get(credito.cliente_id);
    return {
      cliente_id:     credito.cliente_id || null,
      cliente:        cliente ? `${cliente.nombre} ${cliente.apellido||''}`.trim() : '—',
      telefono:       cliente?.telefono || '—',
      email:          cliente?.correo || '—',
      numero_credito: credito.numero_credito || '—',
      numero_proforma: prMapH.get(credito.id) || null,
      cuota:          `${cu.numero}/${credito.num_cuotas||'?'}`,
      fecha_venc:     cu.fecha_vencimiento,
      monto_cuota:    Number(cu.monto_total||0),
      pagado:         Number(cu.monto_pagado||0),
      // El saldo real de ESTA cuota es lo que falta de pagar de ella
      // misma -- nunca el campo cu.saldo, que en realidad es el saldo
      // del cronograma completo (siempre da 0 en la última cuota,
      // sin importar si se pagó o no).
      saldo:          Math.max(0, Number(cu.monto_total||0) - Number(cu.monto_pagado||0)),
      estado:         cu.estado,
      fecha_estado:   cu.updated_at,
    };
  });
}

// Etiqueta legible + clase de badge para el estado de una cuota.
function estadoCuotaInfo(estado) {
  const map = {
    pagada:    { label:'Pagada',        badge:'badge-success' },
    pendiente: { label:'Pendiente',     badge:'badge-neutral' },
    vencida:   { label:'Vencida',       badge:'badge-danger'  },
    parcial:   { label:'Pago parcial',  badge:'badge-warning' },
  };
  return map[estado] || { label: estado || '—', badge:'badge-neutral' };
}

// Etiqueta legible + clase de badge para el estado de una cuota.
function estadoCuotaInfo(estado) {
  const map = {
    pagada:    { label:'Pagada',        badge:'badge-success' },
    pendiente: { label:'Pendiente',     badge:'badge-neutral' },
    vencida:   { label:'Vencida',       badge:'badge-danger'  },
    parcial:   { label:'Pago parcial',  badge:'badge-warning' },
  };
  return map[estado] || { label: estado || '—', badge:'badge-neutral' };
}

/* ------------------------------------------------------------
   SELECTOR DE CLIENTE — el historial de pagos SIEMPRE es de UN
   cliente a la vez, elegido por el usuario con un buscador (para
   no mostrar una lista mezclada de todos los clientes). Se usa
   tanto en la pestaña Créditos (pantalla) como en el modal de
   exportación de Créditos.
   ------------------------------------------------------------ */
function clientesConCredito() {
  const map = new Map();
  (R.cache.creditosPagos||[]).forEach(f => {
    if (f.cliente_id && !map.has(f.cliente_id)) {
      map.set(f.cliente_id, { id: f.cliente_id, nombre: f.cliente, telefono: f.telefono });
    }
  });
  return [...map.values()].sort((a,b) => a.nombre.localeCompare(b.nombre));
}

function filtrarClientesCredito(q) {
  const query = (q||'').trim().toLowerCase();
  const todos = clientesConCredito();
  if (!query) return todos;
  return todos.filter(c => c.nombre.toLowerCase().includes(query));
}

// Pinta la lista desplegable de resultados del buscador (reutilizado por
// la pantalla de Créditos y por el modal de exportación).
function pintarListaClientesCredito(contEl, clientes, onSelect) {
  if (!contEl) return;
  if (!clientes.length) {
    contEl.innerHTML = `<div class="buscador-cliente-vacio">Sin clientes con crédito que coincidan</div>`;
    contEl.classList.add('show');
    return;
  }
  contEl.innerHTML = clientes.map(c => `
    <div class="buscador-cliente-item" data-id="${esc(c.id)}">
      <span>${esc(c.nombre)}</span>
      <span class="buscador-cliente-tel">${esc(c.telefono||'')}</span>
    </div>`).join('');
  contEl.classList.add('show');
  contEl.querySelectorAll('.buscador-cliente-item').forEach(el => {
    el.addEventListener('click', () => {
      const c = clientes.find(x => x.id === el.dataset.id);
      if (c) onSelect(c);
    });
  });
}

/* ---- Uso en pantalla (pestaña Créditos) ---- */
function buscarClienteCredito(q) {
  const cont = document.getElementById('cr-lista-clientes');
  pintarListaClientesCredito(cont, filtrarClientesCredito(q), seleccionarClienteCredito);
}

function seleccionarClienteCredito(c) {
  R.creditoClienteSeleccionado = c.id;
  const buscar = document.getElementById('cr-buscar-cliente');
  const lista  = document.getElementById('cr-lista-clientes');
  const activo = document.getElementById('cr-cliente-activo');
  const nombreEl = document.getElementById('cr-cliente-activo-nombre');
  if (buscar) buscar.value = '';
  if (lista) { lista.classList.remove('show'); lista.innerHTML = ''; }
  if (nombreEl) nombreEl.textContent = c.nombre;
  if (activo) activo.style.display = 'flex';
  const wrap = document.getElementById('cr-buscador-wrap');
  if (wrap) wrap.style.display = 'none';
  renderHistorialPagosCreditos();
}

function limpiarClienteCredito() {
  R.creditoClienteSeleccionado = null;
  const activo = document.getElementById('cr-cliente-activo');
  const wrap   = document.getElementById('cr-buscador-wrap');
  if (activo) activo.style.display = 'none';
  if (wrap) wrap.style.display = '';
  renderHistorialPagosCreditos();
}

// Pinta la tabla de historial SOLO del cliente elegido (nunca de todos a
// la vez). Si aún no se eligió cliente, invita a buscarlo.
// Saldo restante REAL de un cliente: suma el saldo de sus cuotas que
// todavía deben algo (pendiente, vencida, parcial) — nunca cuenta lo
// que ya está pagado. Se usa igual en pantalla y en ambas
// exportaciones, para que el número sea siempre el mismo en todos
// lados.
// El campo "saldo" de cada fila YA viene calculado correctamente
// desde fetchCreditosHistorialPagos() (monto_cuota - pagado, nunca
// el campo crudo de la base de datos que tiene otro significado) --
// aquí solo se suma, sin volver a calcular nada por nuestra cuenta.
function saldoRestanteCliente(filas, clienteId) {
  const total = (filas||[])
    .filter(f => f.cliente_id === clienteId && f.estado !== 'pagada')
    .reduce((s, f) => s + Number(f.saldo||0), 0);
  return Math.round(total * 100) / 100;
}

function renderHistorialPagosCreditos() {
  const tbody = document.getElementById('creditos-historial-pagos-tbody');
  if (!tbody) return;

  const clienteId = R.creditoClienteSeleccionado;
  if (!clienteId) {
    tbody.innerHTML = emptyRow(7, 'Busca y elige un cliente arriba para ver su historial de pagos');
    return;
  }

  const selEstado    = document.getElementById('cr-filtro-estado');
  const filtroEstado = selEstado ? selEstado.value : '';
  const filas = (R.cache.creditosPagos||[])
    .filter(f => f.cliente_id === clienteId && (!filtroEstado || f.estado === filtroEstado))
    .sort((a,b) => (a.fecha_venc||'').localeCompare(b.fecha_venc||''));

  // Saldo restante REAL del cliente — siempre sobre TODAS sus cuotas,
  // sin importar el filtro de estado que se esté viendo en la tabla
  // de abajo (el saldo pendiente real no cambia solo por filtrar la vista).
  const saldoEl = document.getElementById('cr-saldo-restante');
  if (saldoEl) saldoEl.textContent = fmt(saldoRestanteCliente(R.cache.creditosPagos, clienteId));

  tbody.innerHTML = filas.length ? filas.map(f => {
    const info = estadoCuotaInfo(f.estado);
    return `
    <tr>
      <td><span style="font-family:var(--font-mono);font-weight:700;color:var(--accent)">${esc(f.numero_proforma || f.numero_credito)}</span>${f.numero_proforma ? `<div style="font-size:10.5px;color:var(--text-muted);font-family:var(--font-mono)">crédito ${esc(f.numero_credito)}</div>` : ''}</td>
      <td class="td-mono">${esc(f.cuota)}</td>
      <td>${fmtFecha(f.fecha_venc)}</td>
      <td class="td-mono">${fmt(f.monto_cuota)}</td>
      <td class="td-mono">${fmt(f.pagado)}</td>
      <td class="td-mono">${fmt(f.saldo)}</td>
      <td><span class="badge ${info.badge}">${info.label}</span></td>
    </tr>`;
  }).join('') : emptyRow(7, 'Este cliente no tiene cuotas de crédito en este período');
}

async function loadCreditosTab() {
  const tbody = document.getElementById('creditos-reporte-tbody');
  if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Cargando créditos…</td></tr>';

  try {
    const filas = await fetchCreditosReporte();

    // Historial de pagos (cuotas pagadas y faltantes) para la tabla de abajo
    // y para que quede en caché disponible al exportar (individual/general).
    R.cache.creditosPagos = await fetchCreditosHistorialPagos();
    renderHistorialPagosCreditos();

    const capitalTotal   = filas.reduce((s,f)=>s+f.montoProducto, 0);
    const cuotasTotal    = filas.reduce((s,f)=>s+f.totalCuotas, 0);
    const gananciaTotal  = filas.reduce((s,f)=>s+f.gananciaEstimada, 0);
    const activos        = filas.filter(f => ['activo','al_dia','con_atraso','en_proceso'].includes(f.estado)).length;
    const conAtraso      = filas.filter(f => f.estado === 'con_atraso').length;

    setEl('cr-capital',      fmt(capitalTotal));
    setEl('cr-total-cuotas', fmt(cuotasTotal));
    setEl('cr-ganancia',     fmt(gananciaTotal));
    setEl('cr-activos',      activos.toString());
    setEl('cr-atraso',       conAtraso.toString());

    // Ventas a crédito por mes (solo tipo='venta', este año, monto del producto sin intereses/impuestos)
    const year = new Date().getFullYear();
    const creditosAnio = await leerTodo(() => sb.from('creditos').select('id,tipo,capital_financiado,fecha_inicio')
      .eq('auth_user_id', R.userId).eq('tipo','venta')
      .gte('fecha_inicio', `${year}-01-01`).lte('fecha_inicio', `${year}-12-31`).order('id'), 'créditos del año');
    const mesesLabel = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
    const porMes = new Array(12).fill(0);
    (creditosAnio||[]).forEach(c => {
      const d = parseFechaSegura(c.fecha_inicio);
      if (!d) return;
      porMes[d.getMonth()] += Number(c.capital_financiado||0);
    });
    createBarChart('chart-creditos-mes', mesesLabel,
      [{ label:'Ventas a crédito', data:porMes, backgroundColor:'rgba(90,90,244,0.6)' }],
      'creditos-mes');

    if (tbody) {
      tbody.innerHTML = filas.length ? filas
        .sort((a,b) => (b.fecha_inicio||'').localeCompare(a.fecha_inicio||''))
        .map(f => `
        <tr>
          <td><span style="font-family:var(--font-mono);font-weight:700;color:var(--accent)">${esc(f.numero_proforma || f.numero_credito)}</span>${f.numero_proforma ? `<div style="font-size:10.5px;color:var(--text-muted);font-family:var(--font-mono)">crédito ${esc(f.numero_credito)}</div>` : ''}</td>
          <td>${esc(f.cliente)}</td>
          <td><span class="badge ${f.tipo==='venta'?'badge-success':'badge-accent'}">${f.tipo==='venta'?'Por venta':'Financiero'}</span></td>
          <td class="td-mono">${fmt(f.montoProducto)}</td>
          <td class="td-mono">${fmt(f.totalCuotas)}</td>
          <td class="td-mono" style="color:var(--success);font-weight:700">${fmt(f.gananciaEstimada)}</td>
          <td>${esc(f.estado)}</td>
        </tr>`).join('') : emptyRow(7,'No hay créditos en este período');
    }
  } catch(e) {
    console.error('loadCreditosTab:', e);
    if (tbody) tbody.innerHTML = emptyRow(7,'No se pudo cargar el reporte de créditos');
    const tbodyHist = document.getElementById('creditos-historial-pagos-tbody');
    if (tbodyHist) tbodyHist.innerHTML = emptyRow(7,'No se pudo cargar el historial de pagos');
  }
}

/* ============================================================
   TAB: GASTOS
   ============================================================ */
async function loadGastosTab() {
  try {
    const [gastos, programados, mensual] = await Promise.all([
      fetchGastos(), fetchGastosProgramados(), fetchDatosMensuales(),
    ]);

    const total    = gastos.reduce((s,g)=>s+Number(g.monto),0);
    const mayor    = gastos.length ? gastos.reduce((m,g)=>Number(g.monto)>Number(m.monto)?g:m) : null;

    // Categoría con mayor gasto
    const catMap = {};
    gastos.forEach(g => { catMap[g.categoria||'Sin categoría'] = (catMap[g.categoria||'Sin categoría']||0)+Number(g.monto); });
    const catSorted = Object.entries(catMap).sort((a,b)=>b[1]-a[1]);
    const catMayor  = catSorted[0] || ['—', 0];

    setEl('g-total',       fmt(total));
    setEl('g-count',       `${gastos.length} gasto${gastos.length!==1?'s':''}`);
    setEl('g-mayor',       mayor ? fmt(mayor.monto) : '—');
    setEl('g-mayor-concepto', mayor ? esc(mayor.concepto) : '—');
    setEl('g-cat-mayor',   catMayor[0]);
    setEl('g-cat-monto',   fmt(catMayor[1]));
    setEl('g-recurrentes', programados.length.toString());

    // Donut categorías
    if (catSorted.length) {
      createDoughnutChart('chart-gastos-cat', catSorted.map(([l])=>l), catSorted.map(([,v])=>v), 'gastos-cat');
      renderDonutLegend('gastos-cat-legend', catSorted.map(([l])=>l), catSorted.map(([,v])=>v), total);
    }

    // Barras gastos por mes
    createBarChart('chart-gastos-mes', mensual.meses,
      [{ label:'Gastos', data:mensual.gastos, backgroundColor:'rgba(239,68,68,0.6)' }],
      'gastos-mes');

    // Detalle por categoría
    const detEl = document.getElementById('gastos-cat-detalle');
    if (detEl) {
      detEl.innerHTML = catSorted.length ? catSorted.map(([cat, val], i) => {
        const items = gastos.filter(g=>(g.categoria||'Sin categoría')===cat);
        const pct   = total>0 ? ((val/total)*100).toFixed(0) : 0;
        return `
          <div style="margin-bottom:16px;padding-bottom:16px;border-bottom:1px solid var(--border)">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
              <div style="display:flex;align-items:center;gap:8px">
                <div style="width:12px;height:12px;border-radius:3px;background:${CHART_COLORS[i%10]};flex-shrink:0"></div>
                <span style="font-size:13.5px;font-weight:700;color:var(--text-primary)">${esc(cat)}</span>
                <span class="badge badge-neutral">${items.length} gasto${items.length!==1?'s':''}</span>
              </div>
              <div style="text-align:right">
                <span style="font-size:14px;font-weight:800;font-family:var(--font-mono);color:var(--danger)">${fmt(val)}</span>
                <span style="font-size:11.5px;color:var(--text-muted);margin-left:6px">${pct}%</span>
              </div>
            </div>
            <div class="progress-bar-wrap">
              <div class="progress-bar" style="height:8px">
                <div class="progress-bar-fill" style="width:${pct}%;background:${CHART_COLORS[i%10]}"></div>
              </div>
            </div>
          </div>`;
      }).join('') : '<p style="color:var(--text-muted);text-align:center;padding:20px">Sin gastos en este período</p>';
    }

  } catch(e) { console.error('loadGastosTab:', e); }
}

/* ============================================================
   TAB: SALARIOS -- combina pagos de salario (empleados) y de
   comision (freelancers) en un solo reporte unificado.
   ============================================================ */
async function loadSalariosTab() {
  const tbody = document.getElementById('salarios-detalle-tbody');
  try {
    const filas = await fetchSalarios();

    const total = filas.reduce((s,f) => s + Number(f.monto||0), 0);
    const filasEmp = filas.filter(f => f.tipo === 'Salario');
    const filasFrl = filas.filter(f => f.tipo !== 'Salario');
    const totalEmp = filasEmp.reduce((s,f) => s + Number(f.monto||0), 0);
    const totalFrl = filasFrl.reduce((s,f) => s + Number(f.monto||0), 0);
    const mayor = filas.length ? filas.reduce((m,f) => Number(f.monto)>Number(m.monto)?f:m) : null;

    setEl('sal-total',            fmt(total));
    setEl('sal-count',            `${filas.length} pago${filas.length!==1?'s':''}`);
    setEl('sal-total-empleados',  fmt(totalEmp));
    setEl('sal-count-empleados',  `${filasEmp.length} pago${filasEmp.length!==1?'s':''}`);
    setEl('sal-total-freelancers',fmt(totalFrl));
    setEl('sal-count-freelancers',`${filasFrl.length} pago${filasFrl.length!==1?'s':''}`);
    setEl('sal-mayor',            mayor ? fmt(mayor.monto) : '—');
    setEl('sal-mayor-nombre',     mayor ? esc(mayor.nombre) : '—');

    // Donut: Salarios vs Comisiones
    if (total > 0) {
      createDoughnutChart('chart-salarios-tipo', ['Salarios (empleados)', 'Comisiones (freelancers)'], [totalEmp, totalFrl], 'salarios-tipo');
      renderDonutLegend('salarios-tipo-legend', ['Salarios (empleados)', 'Comisiones (freelancers)'], [totalEmp, totalFrl], total);
    }

    // Barras: pagado por mes, este año
    const year = new Date().getFullYear();
    const mesesLabel = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
    const porMes = new Array(12).fill(0);
    filas.forEach(f => {
      const d = parseFechaSegura(f.fecha);
      if (!d || d.getFullYear() !== year) return;
      porMes[d.getMonth()] += Number(f.monto||0);
    });
    createBarChart('chart-salarios-mes', mesesLabel,
      [{ label:'Pagado', data:porMes, backgroundColor:'rgba(90,90,244,0.6)' }],
      'salarios-mes');

    if (tbody) {
      tbody.innerHTML = filas.length ? filas.map(f => `
        <tr>
          <td>${esc(f.nombre)}</td>
          <td><span class="badge ${f.tipo==='Salario'?'badge-accent':'badge-success'}">${esc(f.tipo)}</span></td>
          <td>${fmtFecha(f.fecha)}</td>
          <td>${esc(f.metodo_pago)}</td>
          <td class="td-mono">${fmt(f.monto)}</td>
        </tr>`).join('') : emptyRow(5,'No hay pagos de salario o comisión en este período');
    }
  } catch(e) {
    console.error('loadSalariosTab:', e);
    if (tbody) tbody.innerHTML = emptyRow(5,'No se pudo cargar el reporte de salarios');
  }
}

/* ============================================================
   TAB: HOTEL -- ocupacion, tarifa promedio (ADR), ingreso por
   habitacion disponible (RevPAR), solo relevante para cuentas con
   el modulo de Hotel activo. Se calcula sobre las reservas cuya
   fecha de ENTRADA cae dentro del periodo seleccionado -- mismo
   criterio que ya usa el resto de Reportes (filtrar por la fecha
   del evento, no por rango de cobertura).
   ============================================================ */
function aplicarVisibilidadTabHotel() {
  const tabNav = document.getElementById('tab-nav-hotel');
  if (tabNav) tabNav.style.display = R.empresaConfig?.usa_modulo_hotel === true ? '' : 'none';
}

async function loadHotelTab() {
  const tbody = document.getElementById('hot-tbody');
  try {
    const { from, to } = getDateRange();

    const [reservas, habitaciones] = await Promise.all([
      leerTodo(() => sb.from('hotel_reservaciones').select('*, hotel_habitaciones(numero)')
        .eq('auth_user_id', R.userId).neq('estado', 'cancelada')
        .lte('fecha_entrada', to).gt('fecha_salida', from)
        .order('fecha_entrada', { ascending: false }).order('id'), 'reservaciones'),
      leerTodo(() => sb.from('hotel_habitaciones').select('id').eq('auth_user_id', R.userId).eq('activo', true).order('id'), 'habitaciones'),
    ]);

    const lista = reservas || [];
    const totalHabitaciones = (habitaciones || []).length;

    // Dias del periodo elegido (inclusive) -- base para ocupacion y RevPAR.
    const diasPeriodo = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000) + 1);
    const nochesDisponibles = totalHabitaciones * diasPeriodo;

    // Solo cuentan las noches que caen DENTRO del período (una estadía que cruza el límite se parte).
    const nochesEnPeriodo = r => {
      const ini = Math.max(Date.parse(String(r.fecha_entrada).slice(0, 10) + 'T00:00:00Z'), Date.parse(from + 'T00:00:00Z'));
      const fin = Math.min(Date.parse(String(r.fecha_salida).slice(0, 10) + 'T00:00:00Z'), Date.parse(to + 'T00:00:00Z') + 86400000);
      return Math.max(0, Math.round((fin - ini) / 86400000));
    };
    let nochesVendidas = 0, ingresoHabitacion = 0;
    lista.forEach(r => {
      const noches = nochesEnPeriodo(r);
      nochesVendidas += noches;
      ingresoHabitacion += noches * Number(r.tarifa_acordada || 0);
    });

    const ocupacionPct = nochesDisponibles > 0 ? (nochesVendidas / nochesDisponibles) * 100 : 0;
    const adr = nochesVendidas > 0 ? ingresoHabitacion / nochesVendidas : 0;
    const revpar = nochesDisponibles > 0 ? ingresoHabitacion / nochesDisponibles : 0;

    document.getElementById('hot-ocupacion').textContent = `${ocupacionPct.toFixed(1)}%`;
    document.getElementById('hot-ocupacion-sub').textContent = `${nochesVendidas} de ${nochesDisponibles} noches`;
    document.getElementById('hot-adr').textContent = fmt(adr);
    document.getElementById('hot-revpar').textContent = fmt(revpar);
    document.getElementById('hot-ingresos').textContent = fmt(ingresoHabitacion);
    document.getElementById('hot-reservas-count').textContent = `${lista.length} reservación${lista.length===1?'':'es'}`;

    const ESTADO_LABEL_REP = { confirmada:'Confirmada', pendiente:'Pendiente', completada:'Completada' };
    tbody.innerHTML = lista.length ? lista.map(r => {
      const noches = nochesEnPeriodo(r);
      return `<tr>
        <td>${esc(r.cliente_nombre)}</td>
        <td>Hab. ${esc(r.hotel_habitaciones?.numero || '—')}</td>
        <td>${fmtFechaCorta(r.fecha_entrada)}</td>
        <td>${fmtFechaCorta(r.fecha_salida)}</td>
        <td>${noches}</td>
        <td class="td-mono">${fmt(r.tarifa_acordada)}</td>
        <td>${ESTADO_LABEL_REP[r.estado] || r.estado}</td>
      </tr>`;
    }).join('') : emptyRow(7, 'No hay reservaciones en este período');
  } catch(e) {
    console.error('loadHotelTab:', e);
    if (tbody) tbody.innerHTML = emptyRow(7, 'No se pudo cargar el reporte de hotel');
  }
}

/* ============================================================
   TAB: REGALÍAS -- cuanto se ha regalado (costo real, no precio de
   venta, ya que el precio de una regalia es C$0 o simbolico y no
   refleja el impacto real en el negocio). Reutiliza fetchVentas() y
   fetchVentasDetalles() -- ya cargan las ventas y sus lineas del
   periodo -- solo se filtra por es_regalia=true, sin ninguna
   consulta nueva a la base de datos.
   ============================================================ */
async function loadRegaliasTab() {
  try {
    const [, detalles] = await Promise.all([fetchVentas(), fetchVentasDetalles()]);
    const regalias = detalles.filter(d => d.es_regalia);

    const totalCosto = regalias.reduce((s,d) => s + Number(d.costo||0) * Number(d.cantidad||0), 0);
    const totalUnidades = regalias.reduce((s,d) => s + Number(d.cantidad||0), 0);
    const ventasConRegalia = new Set(regalias.map(d => d.venta_id)).size;

    setEl('rg-costo-total', fmt(totalCosto));
    setEl('rg-unidades', totalUnidades.toString());
    setEl('rg-ventas-count', `${ventasConRegalia} venta${ventasConRegalia!==1?'s':''}`);

    // Top productos regalados -- por cuantas veces se regalaron, no
    // por monto (regalar 1 producto caro una vez no es lo mismo que
    // regalar 50 unidades baratas -- lo segundo importa mas para
    // decidir si conviene seguir haciendolo).
    const porProducto = {};
    regalias.forEach(d => {
      const nombre = d.producto_nombre || 'Producto';
      if (!porProducto[nombre]) porProducto[nombre] = { unidades: 0, costo: 0, veces: 0 };
      porProducto[nombre].unidades += Number(d.cantidad||0);
      porProducto[nombre].costo += Number(d.costo||0) * Number(d.cantidad||0);
      porProducto[nombre].veces += 1;
    });
    const topProductos = Object.entries(porProducto).sort((a,b) => b[1].unidades - a[1].unidades).slice(0, 10);

    const tbody = document.getElementById('rg-top-tbody');
    if (tbody) {
      tbody.innerHTML = topProductos.length ? topProductos.map(([nombre, info]) => `
        <tr>
          <td style="font-weight:500">${esc(nombre)}</td>
          <td class="td-right">${info.unidades}</td>
          <td class="td-right">${info.veces}</td>
          <td class="td-right td-money">${fmt(info.costo)}</td>
        </tr>`).join('') : `<tr><td colspan="4" class="empty-cell">Sin regalías registradas en este período</td></tr>`;
    }
  } catch(e) { console.error('loadRegaliasTab:', e); }
}

/* ============================================================
   TAB: ALERTAS
   ============================================================ */
async function loadAlertas() {
  const grid = document.getElementById('alertas-grid');
  if (!grid) return;
  grid.innerHTML = '<div class="section-loading"><div class="mini-spinner"></div><br>Analizando tu negocio…</div>';

  try {
    const [productos, clientes, gastosProg, ventas] = await Promise.all([
      fetchProductos(), fetchClientes(), fetchGastosProgramados(), fetchVentas(),
    ]);

    const alertas = [];
    const today = todayISO();
    const hace60 = ymd(new Date(Date.now()-60*86400000));
    const hace3  = ymd(new Date(Date.now()-3*86400000));

    // STOCK BAJO
    const prods = (productos||[]).filter(p=>p.tipo==='producto'&&p.activo);
    const stockBajo = prods.filter(esStockBajo);
    if (stockBajo.length) {
      alertas.push({
        tipo:'danger', icon:'📦',
        titulo: `${stockBajo.length} producto${stockBajo.length!==1?'s':''} con stock bajo`,
        desc: stockBajo.slice(0,3).map(p=>`${p.nombre} (stock: ${p.stock_actual})`).join(', '),
        tag: '⚠️ Urgente', tagCls:'',
        accion: () => navigate('inventario.html'),
      });
    }

    // SIN STOCK
    const sinStock = prods.filter(p=>Number(p.stock_actual||0)===0 && p.activo);
    if (sinStock.length) {
      alertas.push({
        tipo:'danger', icon:'🚨',
        titulo: `${sinStock.length} producto${sinStock.length!==1?'s':''} sin stock`,
        desc: sinStock.slice(0,3).map(p=>p.nombre).join(', '),
        tag: '🔴 Sin stock', tagCls:'',
        accion: () => navigate('compras.html'),
      });
    }

    // CLIENTES INACTIVOS
    const inactivos = (clientes||[]).filter(c=>c.ultima_compra && c.ultima_compra<hace60 && Number(c.num_compras)>0);
    if (inactivos.length) {
      alertas.push({
        tipo:'warning', icon:'😴',
        titulo: `${inactivos.length} cliente${inactivos.length!==1?'s':''} inactivo${inactivos.length!==1?'s':''}`,
        desc: `Sin comprar en los últimos 60 días. Últ: ${fmtFecha(inactivos[0]?.ultima_compra)}`,
        tag: '💤 Atención', tagCls:'warn',
        accion: () => navigate('clientes.html?filter=inactivos'),
      });
    }

    // GASTOS PROGRAMADOS PRÓXIMOS A VENCER
    const proxGastos = (gastosProg||[]).filter(g=>g.fecha_proxima && g.fecha_proxima<=hace3);
    if (proxGastos.length) {
      alertas.push({
        tipo:'warning', icon:'⏰',
        titulo: `${proxGastos.length} gasto${proxGastos.length!==1?'s':''} programado${proxGastos.length!==1?'s':''} vencido${proxGastos.length!==1?'s':''}`,
        desc: proxGastos.slice(0,2).map(g=>`${g.nombre} — ${fmt(g.monto)}`).join('; '),
        tag: '⏳ Vencido', tagCls:'warn',
        accion: () => navigate('gastos.html?section=programados'),
      });
    }

    // DÍAS SIN VENTAS
    const ultimaVenta = (ventas||[]).sort((a,b)=>b.fecha.localeCompare(a.fecha))[0];
    if (ultimaVenta) {
      const fechaUlt = parseFechaSegura(ultimaVenta.fecha);
      const diffDias = fechaUlt ? Math.floor((new Date()-fechaUlt)/86400000) : 0;
      if (diffDias >= 3) {
        alertas.push({
          tipo:'info', icon:'📉',
          titulo: `${diffDias} día${diffDias!==1?'s':''} sin registrar ventas`,
          desc: `La última venta fue el ${fmtFecha(ultimaVenta.fecha)}`,
          tag: '📊 Info', tagCls:'info',
          accion: () => navigate('ventas.html?action=new'),
        });
      }
    }

    // CAJA BAJA
    const capital = await fetchCapital();
    if (capital < 500) {
      alertas.push({
        tipo:'danger', icon:'💰',
        titulo: 'Caja disponible baja',
        desc: `Saldo actual: ${fmt(capital)}. Considera revisar gastos o aumentar ventas.`,
        tag: '⚠️ Urgente', tagCls:'',
        accion: () => navigate('caja.html'),
      });
    }

    if (!alertas.length) {
      grid.innerHTML = `
        <div style="grid-column:1/-1;text-align:center;padding:40px">
          <div style="font-size:40px;margin-bottom:12px">✅</div>
          <div style="font-size:15px;font-weight:700;color:var(--text-primary);margin-bottom:6px">¡Todo en orden!</div>
          <div style="font-size:13.5px;color:var(--text-muted)">No hay alertas activas. Tu negocio está funcionando bien.</div>
        </div>`;
      return;
    }

    const iconoColorMap = { danger:'var(--danger-soft)', warning:'var(--warning-soft)', info:'var(--accent-soft)' };
    const iconoCMap     = { danger:'var(--danger)', warning:'var(--warning)', info:'var(--accent)' };

    grid.innerHTML = alertas.map(a => `
      <div class="alerta-item" onclick="${a.accion ? `navigate('${window.location.href}')` : ''}" style="cursor:${a.accion?'pointer':'default'}">
        <div class="alerta-icon" style="background:${iconoColorMap[a.tipo]};color:${iconoCMap[a.tipo]}">
          <span style="font-size:18px">${a.icon}</span>
        </div>
        <div class="alerta-body">
          <div class="alerta-title">${a.titulo}</div>
          <div class="alerta-desc">${a.desc}</div>
          <span class="alerta-tag ${a.tagCls}">${a.tag}</span>
        </div>
      </div>`).join('');

  } catch(e) { console.error('loadAlertas:', e); grid.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text-muted)">Error al cargar alertas.</div>'; }
}

/* ============================================================
   HELPER setEl
   ============================================================ */
function setEl(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }

/* ============================================================
   ======================================================
   EXPORTACIONES
   NO guarda en Supabase. Genera dinámicamente en el browser.
   Se exporta en formato PDF o Excel (.xlsx).
   Esta sección sigue usando sus propias consultas y R.cache,
   tal como estaba antes; el soporte de Excel reutiliza
   exactamente las mismas cachés que ya llenaba ensureCaches(),
   así que no se agregan nuevas consultas a Supabase para esto.
   ======================================================
   ============================================================ */

// El módulo de Créditos exporta el HISTORIAL DE PAGOS de UN cliente a la
// vez (nunca una lista mezclada de todos), así que en vez de exportar de
// una, se abre un modal para que el usuario elija a quién.
async function exportar(tipo, formato) {
  if (tipo === 'creditos') { await abrirModalExportarCredito(formato); return; }
  await ejecutarExportacion(tipo, formato);
}

async function ejecutarExportacion(tipo, formato, clienteId, clienteNombre) {
  const ext = formato === 'xlsx' ? 'xlsx' : 'pdf';
  // Texto al pie: se puede cambiar aquí mismo y queda guardado como predeterminado
  if (ext === 'pdf' && R.empresaConfig && (window.N360PiePDF ? await N360PiePDF.confirmar({ sb: sb, userId: R.userId, cfg: R.empresaConfig, nombre: R.empresaConfig.nombre_comercial || R.empresaConfig.nombre_negocio }) : '') === null) return;
  showToast(`Generando ${tipo}.${ext}…`, 'info');
  try {
    R.fallaLectura = false;
    await ensureCaches();
    // Candado: un reporte incompleto NUNCA se descarga como si estuviera completo.
    if (R.fallaLectura) throw new Error('Faltaron datos al leer: no se generó el archivo para evitar un reporte incompleto.');
    if (ext === 'xlsx') await exportarExcel(tipo, clienteId, clienteNombre);
    else                await exportarPDF(tipo, clienteId, clienteNombre);
    showToast(`✅ ${tipo}.${ext} descargado`, 'success');
  } catch(e) {
    console.error('exportar:', e);
    showToast('Error al generar el archivo', 'error');
  }
}

async function ensureCaches() {
  if (!R.cache.ventas.length)    await fetchVentas();
  // NUEVO: detalles de venta (para el conteo de "Productos vendidos" en Ventas/General)
  if (!R.cache.ventasDetalles || !R.cache.ventasDetalles.length) {
    R.cache.ventasDetalles = await fetchVentasDetalles();
  }
  await cargarDescripcionesExport(R.cache.ventasDetalles);
  if (window.N360VentasTipo) await N360VentasTipo.cargarContenidoCombos(R.cache.ventasDetalles);
  if (!R.cache.compras.length)   await fetchCompras();
  if (!R.cache.comprasDetalles || !R.cache.comprasDetalles.length) await cargarDetalleComprasExport();
  if (!R.cache.gastos.length)    await fetchGastos();
  if (!R.cache.clientes.length)  await fetchClientes();
  if (!R.cache.productos.length) await fetchProductos();
  if (!R.cache.activos || !R.cache.activos.length) await fetchActivos();
  // Historial de pagos de créditos (cuotas pagadas/pendientes con datos
  // del cliente) — se usa para el reporte individual de Créditos, filtrado
  // siempre a UN cliente elegido por el usuario en el modal de exportación.
  if (!R.cache.creditosPagos || !R.cache.creditosPagos.length) {
    R.cache.creditosPagos = await fetchCreditosHistorialPagos();
  }
  // Resumen por crédito (todos los clientes, una fila por crédito) — SOLO
  // se usa dentro del Reporte General, como una sección más de resumen del
  // negocio (igual que Ventas/Compras/Gastos ahí), nunca como "historial".
  if (!R.cache.creditosResumen || !R.cache.creditosResumen.length) {
    R.cache.creditosResumen = await fetchCreditosReporte();
  }
  // Salarios (empleados + comisiones de freelancers, combinados) —
  // si el usuario exporta sin haber visitado antes la pestaña
  // Salarios, R.cache.salarios puede estar vacío o no existir aún.
  if (!R.cache.salarios || !R.cache.salarios.length) {
    R.cache.salarios = await fetchSalarios();
  }
  // El "Reporte General" necesita el resumen financiero calculado —
  // si el usuario exporta sin haber visitado antes la pestaña
  // Ejecutivo/Financiero, R.cache.resumen puede estar vacío.
  if (!R.cache.resumen || Object.keys(R.cache.resumen).length === 0) {
    const vRes = calcVentasResumen(R.cache.ventas);
    const totalComp = R.cache.compras.reduce((s,c)=>s+Number(c.total),0);
    const totalGast = R.cache.gastos.reduce((s,g)=>s+Number(g.monto),0) + await fetchSalariosPagados();
    const capital   = await fetchCapital();
    const otros     = await fetchOtrosMovimientos();
    R.cache.resumen = {
      ventas: vRes.total, compras: totalComp, gastos: totalGast,
      gananciaBruta: vRes.ganancia,
      gananciaNeta: vRes.ganancia - totalGast + otros.otrosIngresos - otros.otrosEgresos,
      capital, otrosIngresos: otros.otrosIngresos, otrosEgresos: otros.otrosEgresos,
    };
  }
}

/* ============================================================
   MODAL "EXPORTAR HISTORIAL DE CRÉDITO" — al exportar Créditos en
   PDF/Excel, se pregunta primero de qué cliente (con buscador, para
   listas grandes), en vez de mezclar a todos los clientes en un solo
   archivo.
   ============================================================ */
async function abrirModalExportarCredito(formato) {
  MX.formato = formato; MX.clienteId = null; MX.clienteNombre = null;

  const overlay = document.getElementById('modal-exportar-credito');
  const buscar  = document.getElementById('modal-cr-buscar');
  const lista   = document.getElementById('modal-cr-lista');
  const sel     = document.getElementById('modal-cr-seleccionado');
  const btn     = document.getElementById('modal-cr-btn-exportar');

  if (btn) btn.disabled = true;
  if (sel) sel.style.display = 'none';
  if (buscar) buscar.value = '';
  if (lista) { lista.innerHTML = '<div class="buscador-cliente-vacio">Cargando clientes…</div>'; lista.classList.add('show'); }
  if (overlay) overlay.classList.add('modal-open');

  if (!R.cache.creditosPagos || !R.cache.creditosPagos.length) {
    try { R.cache.creditosPagos = await fetchCreditosHistorialPagos(); }
    catch(e) { console.error('abrirModalExportarCredito:', e); }
  }
  buscarClienteExportModal('');
}

function buscarClienteExportModal(q) {
  const cont = document.getElementById('modal-cr-lista');
  pintarListaClientesCredito(cont, filtrarClientesCredito(q), seleccionarClienteExportModal);
}

function seleccionarClienteExportModal(c) {
  MX.clienteId = c.id; MX.clienteNombre = c.nombre;
  const buscar = document.getElementById('modal-cr-buscar');
  const lista  = document.getElementById('modal-cr-lista');
  const sel    = document.getElementById('modal-cr-seleccionado');
  const nombreEl = document.getElementById('modal-cr-seleccionado-nombre');
  const btn    = document.getElementById('modal-cr-btn-exportar');
  if (buscar) buscar.value = c.nombre;
  if (lista) { lista.classList.remove('show'); lista.innerHTML = ''; }
  if (nombreEl) nombreEl.textContent = c.nombre;
  if (sel) sel.style.display = 'inline-flex';
  if (btn) btn.disabled = false;
}

// Reporte general de créditos — todos los clientes juntos, respetando
// el mismo período que ya eligió el usuario en la pantalla de Reportes.
function seleccionarTodosClientesExportModal() {
  MX.clienteId = null; MX.clienteNombre = 'Todos los clientes';
  const buscar = document.getElementById('modal-cr-buscar');
  const lista  = document.getElementById('modal-cr-lista');
  const sel    = document.getElementById('modal-cr-seleccionado');
  const nombreEl = document.getElementById('modal-cr-seleccionado-nombre');
  const btn    = document.getElementById('modal-cr-btn-exportar');
  if (buscar) buscar.value = '';
  if (lista) { lista.classList.remove('show'); lista.innerHTML = ''; }
  if (nombreEl) nombreEl.textContent = '👥 Todos los clientes';
  if (sel) sel.style.display = 'inline-flex';
  if (btn) btn.disabled = false;
}

function cerrarModalExportarCredito() {
  const overlay = document.getElementById('modal-exportar-credito');
  if (overlay) overlay.classList.remove('modal-open');
}

function confirmarExportarCredito() {
  if (!MX.clienteNombre) return; // nada elegido todavía (ni cliente individual ni "todos")
  const { formato, clienteId, clienteNombre } = MX;
  cerrarModalExportarCredito();
  ejecutarExportacion('creditos', formato, clienteId, clienteNombre);
}

// Nombre de archivo seguro a partir del nombre del cliente.
function slugify(s) {
  return (s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'') || 'cliente';
}

/* ============================================================
   CONFIGURAR EXPORTACIONES — columnas elegibles por el cliente
   El cliente decide, por cada tipo de reporte, qué columnas
   quiere ver en el PDF y en el Excel. La selección se guarda en
   configuracion_empresa.metadata.exportConfig (columna jsonb que
   ya existía y no se usaba en ningún otro módulo del sistema),
   así que no hace falta ninguna migración ni tabla nueva.
   Si el cliente nunca configuró nada, TODAS las columnas quedan
   activas por defecto — el comportamiento es idéntico al de
   antes de este cambio.
   ============================================================ */

// Definición de columnas disponibles por reporte. El orden aquí
// define el orden en el PDF/Excel. `tipo` sirve para dar formato:
// 'texto' (tal cual), 'moneda' (símbolo + 2 decimales), 'entero'
// (sin decimales) o 'cantidad' (hasta 2 decimales, sin símbolo).
const COLUMNAS_REPORTES = {
  ventas: [
    { key:'codigosBarras', label:'Código(s) de barras', tipo:'texto' },
    { key:'numero',    label:'#Venta',            tipo:'texto' },
    { key:'fecha',     label:'Fecha',              tipo:'fecha' },
    { key:'cliente',   label:'Cliente',            tipo:'texto' },
    { key:'metodo',    label:'Método de pago',     tipo:'texto' },
    { key:'productos', label:'Productos vendidos', tipo:'texto' },
    { key:'servicios', label:'Servicios vendidos', tipo:'texto' },
    { key:'combos',    label:'Combos / promociones', tipo:'texto' },
    { key:'proveedor', label:'Proveedor',           tipo:'texto' },
    { key:'producto',    label:'Producto',          tipo:'texto' },
    { key:'descripcion', label:'Descripción',       tipo:'texto' },
    { key:'cantidad',    label:'Cantidad',          tipo:'cantidad' },
    { key:'subTotal',    label:'Sub Total',         tipo:'moneda' },
    { key:'subTotalNeto',label:'Sub Total Neto',    tipo:'moneda' },
    { key:'total',     label:'Total venta',        tipo:'moneda' },
    { key:'ganancia',  label:'Ganancia',           tipo:'moneda' },
  ],
  compras: [
    { key:'numero',    label:'#Compra',   tipo:'texto' },
    { key:'fecha',     label:'Fecha',     tipo:'fecha' },
    { key:'proveedor', label:'Proveedor', tipo:'texto' },
    { key:'producto',    label:'Producto',          tipo:'texto' },
    { key:'descripcion', label:'Descripción',       tipo:'texto' },
    { key:'cantidad',    label:'Cantidad',          tipo:'cantidad' },
    { key:'subTotal',    label:'Sub Total',         tipo:'moneda' },
    { key:'subTotalNeto',label:'Sub Total Neto',    tipo:'moneda' },
    { key:'total',     label:'Total compra', tipo:'moneda' },
    { key:'estado',    label:'Estado',    tipo:'texto' },
  ],
  clientes: [
    { key:'nombre',       label:'Nombre',        tipo:'texto' },
    { key:'telefono',     label:'Teléfono',      tipo:'texto' },
    { key:'email',        label:'Email',         tipo:'texto' },
    { key:'compras',      label:'Compras',       tipo:'entero' },
    { key:'totalGastado', label:'Total gastado', tipo:'moneda' },
    { key:'ultimaCompra', label:'Última compra', tipo:'fecha' },
  ],
  inventario: [
    { key:'codigoBarras', label:'Código de barras', tipo:'texto' },
    { key:'producto',   label:'Producto',        tipo:'texto' },
    { key:'sku',        label:'SKU',             tipo:'texto' },
    { key:'categoria',  label:'Categoría',       tipo:'texto' },
    { key:'marca',      label:'Marca/Proveedor', tipo:'texto' },
    { key:'stock',      label:'Stock',           tipo:'cantidad' },
    { key:'costo',      label:'Costo',           tipo:'moneda' },
    { key:'precio',     label:'Precio',          tipo:'moneda' },
    { key:'valorTotal', label:'Valor total',     tipo:'moneda' },
  ],
  activos: [
    { key:'numero',        label:'Número',              tipo:'texto' },
    { key:'nombre',        label:'Nombre',              tipo:'texto' },
    { key:'categoria',     label:'Categoría',           tipo:'texto' },
    { key:'estado',        label:'Estado',              tipo:'texto' },
    { key:'fechaAdq',      label:'Fecha de adquisición',tipo:'fecha' },
    { key:'vidaUtil',      label:'Vida útil (años)',    tipo:'cantidad' },
    { key:'costo',         label:'Costo',               tipo:'moneda' },
    { key:'depreciacion',  label:'Depreciación acum.',  tipo:'moneda' },
    { key:'valorLibros',   label:'Valor en libros',     tipo:'moneda' },
  ],
  gastos: [
    { key:'concepto',  label:'Concepto',  tipo:'texto' },
    { key:'categoria', label:'Categoría', tipo:'texto' },
    { key:'fecha',     label:'Fecha',     tipo:'fecha' },
    { key:'monto',     label:'Monto',     tipo:'moneda' },
    { key:'tipo',      label:'Tipo',      tipo:'texto' },
  ],
  salarios: [
    { key:'nombre',      label:'Nombre',          tipo:'texto' },
    { key:'tipo',        label:'Tipo',            tipo:'texto' },
    { key:'fecha',       label:'Fecha',           tipo:'fecha' },
    { key:'metodo_pago', label:'Método de pago',  tipo:'texto' },
    { key:'monto',       label:'Monto',           tipo:'moneda' },
  ],
  // Historial de pagos de créditos: una fila por cuota. Solo aparecen
  // clientes que adquirieron un crédito, con su información y el
  // detalle de cuotas ya pagadas y las que faltan (pendiente/vencida/parcial).
  creditos: [
    { key:'cliente',        label:'Cliente',         tipo:'texto' },
    { key:'telefono',       label:'Teléfono',        tipo:'texto' },
    { key:'numero_credito', label:'N° crédito',      tipo:'texto' },
    { key:'cuota',          label:'Cuota',           tipo:'texto' },
    { key:'fecha_venc',     label:'Vencimiento',     tipo:'fecha' },
    { key:'monto_cuota',    label:'Monto cuota',     tipo:'moneda' },
    { key:'pagado',         label:'Pagado',          tipo:'moneda' },
    { key:'saldo',          label:'Saldo',           tipo:'moneda' },
    { key:'estado',         label:'Estado',          tipo:'texto' },
  ],
};

const ICONO_MODULO = { ventas:'🛒', compras:'📦', clientes:'👥', inventario:'🏭', activos:'🏗️', gastos:'💸', creditos:'💳', salarios:'👤' };
const NOMBRE_MODULO = { ventas:'Ventas', compras:'Compras', clientes:'Clientes', inventario:'Inventario', activos:'Activos Fijos', gastos:'Gastos', creditos:'Créditos', salarios:'Salarios' };

// ¿Está activa la columna `key` del reporte `tipoReporte`? Por defecto
// (si el cliente no ha guardado configuración, o esta columna es nueva
// y no existía cuando guardó) la columna está ACTIVA.
function colActiva(tipoReporte, key) {
  const cfg = R.exportConfig?.[tipoReporte];
  if (!cfg) return true;
  return cfg[key] !== false;
}

function columnasActivas(tipoReporte) {
  return (COLUMNAS_REPORTES[tipoReporte]||[]).filter(c => colActiva(tipoReporte, c.key));
}

// ---- Construcción de filas (independiente del formato de salida) ----
function filaVenta(v, detMap) {
  const info = detMap[v.id];
  return {
    codigosBarras: fmtCodigosBarraVenta(info),
    numero: v.numero_venta, fecha: fmtFecha(v.fecha), _iso: { fecha: v.fecha },
    cliente: v.cliente_nombre||'Consumidor Final', metodo: v.metodo_pago_nombre||'—',
    productos: fmtProductosVenta(info), servicios: fmtServiciosVenta(info),
    combos: fmtCombosVenta(info),
    proveedor: fmtProveedorVenta(info),
    total: Number(v.total||0), ganancia: Number(v.ganancia||0),
  };
}
// Una fila por producto/servicio vendido (si hay columnas de detalle
// activas). Sub Total = parte de la linea en el total cobrado (con IVA,
// ya con descuentos); Sub Total Neto = esa misma parte sin IVA. Las
// lineas suman exactamente el total de la venta. "Total venta" y
// "Ganancia" salen solo en la primera linea para no contarse doble.
function filasVentaExport(cols, detMap) {
  const conDetalle = cols.some(c => COLS_DETALLE_COMPRA.includes(c.key));
  if (!conDetalle) return R.cache.ventas.map(v => filaVenta(v, detMap));
  const porVenta = {};
  (R.cache.ventasDetalles || []).forEach(d => { (porVenta[d.venta_id] = porVenta[d.venta_id] || []).push(d); });
  const prods = {};
  (R.cache.productos || []).forEach(p => { prods[p.id] = p; });
  const out = [];
  R.cache.ventas.forEach(v => {
    const base = filaVenta(v, detMap);
    const lineas = porVenta[v.id] || [];
    const total = Number(v.total||0), imp = Number(v.impuesto||0);
    if (!lineas.length) {
      out.push({ ...base, producto:'—', descripcion:'', cantidad:'', subTotal:total, subTotalNeto:total-imp });
      return;
    }
    const sumLin = lineas.reduce((s,d) => s + Number(d.subtotal||0), 0);
    lineas.forEach((d, i) => {
      const parte = sumLin !== 0 ? Number(d.subtotal||0) / sumLin : 1 / lineas.length;
      const sub = total * parte;
      const p = prods[d.producto_id];
      const esServ = d.tipo_item === 'servicio';
      const esCombo = !!(d.combo_id || d.promocion_id);
      const nombre = d.producto_nombre || (esServ ? 'Servicio' : 'Producto');
      out.push({ ...base,
        codigosBarras: p?.codigo_barras || '—',
        productos: (esServ || esCombo) ? 'No producto' : `${nombre} x${fmtNum(Number(d.cantidad||0))}`,
        servicios: esServ ? nombre : '—',
        combos: esCombo ? `${nombre}${d.promocion_id ? ' (promo)' : ''} x${fmtNum(Number(d.cantidad||0))}` : '—',
        proveedor: p?.proveedor_nombre || '—',
        total: i === 0 ? base.total : '',
        ganancia: i === 0 ? base.ganancia : '',
        producto: nombre,
        descripcion: R.cache.productosDescripcion?.[d.producto_id] || '',
        cantidad: Number(d.cantidad||0),
        _unidad: esServ ? '' : abrevExport(R.cache.productosUnidad?.[d.producto_id]),
        subTotal: sub,
        subTotalNeto: sub - imp * parte });
    });
  });
  return out;
}
function filaCompra(c) {
  return { numero:c.numero, fecha:fmtFecha(c.fecha), _iso:{ fecha:c.fecha }, proveedor:c.proveedor_nombre||'—', total:Number(c.total||0), estado:c.estado||'' };
}
// Una fila por producto comprado (si hay columnas de detalle activas).
// Sub Total = lo cobrado por la linea (con IVA); Sub Total Neto = sin IVA.
// El "Total compra" se muestra solo en la primera linea de cada compra
// para que al sumar la columna no se cuente varias veces.
const COLS_DETALLE_COMPRA = ['producto','descripcion','cantidad','subTotal','subTotalNeto'];
function filasCompraExport(cols) {
  const conDetalle = cols.some(c => COLS_DETALLE_COMPRA.includes(c.key));
  if (!conDetalle) return R.cache.compras.map(c => filaCompra(c));
  const porCompra = {};
  (R.cache.comprasDetalles || []).forEach(d => { (porCompra[d.compra_id] = porCompra[d.compra_id] || []).push(d); });
  const out = [];
  R.cache.compras.forEach(c => {
    const base = filaCompra(c);
    const lineas = porCompra[c.id] || [];
    if (!lineas.length) {
      out.push({ ...base, producto: c.concepto || '—', descripcion:'', cantidad:'', subTotal:Number(c.total||0), subTotalNeto:Number(c.subtotal||0) });
      return;
    }
    lineas.forEach((d, i) => {
      const sub = Number(d.subtotal||0);
      out.push({ ...base,
        total: i === 0 ? base.total : '',
        producto: d.producto_nombre || '—',
        descripcion: R.cache.productosDescripcion?.[d.producto_id] || '',
        cantidad: Number(d.cantidad||0),
        _unidad: abrevExport(R.cache.productosUnidad?.[d.producto_id]),
        subTotal: sub,
        subTotalNeto: sub - Number(d.iva_monto||0) });
    });
  });
  return out;
}
function filaCliente(c) {
  return { nombre:c.nombre||'', telefono:c.telefono||'—', email:c.correo||'—', compras:Number(c.num_compras||0), totalGastado:Number(c.total_compras||0), ultimaCompra:fmtFecha(c.ultima_compra), _iso:{ ultimaCompra:c.ultima_compra } };
}
function filaProducto(p) {
  return { codigoBarras:p.codigo_barras||'—', producto:p.nombre||'', sku:p.sku||'—', categoria:p.categoria||'—', marca:p.proveedor_nombre||'—',
    stock:Number(p.stock_actual||0), _unidad: abrevExport(p.unidad_codigo), costo:Number(p.costo||0), precio:Number(p.precio||0),
    valorTotal:Number(p.stock_actual||0)*Number(p.costo||0) };
}
function filaActivoFijo(a) {
  const dep = calcularDepreciacionActivo(a);
  const estadoLabel = { activo:'Activo', mantenimiento:'En mantenimiento', baja:'Dado de baja' }[a.estado] || a.estado;
  return { numero:a.numero||'', nombre:a.nombre||'', categoria:a.categoria||'—', estado:estadoLabel,
    fechaAdq:fmtFecha(a.fecha_adquisicion), _iso:{ fechaAdq:a.fecha_adquisicion }, vidaUtil:Number(a.vida_util_anos||0),
    costo:Number(a.costo_adquisicion||0), depreciacion:dep.depreciacionAcumulada, valorLibros:dep.valorEnLibros };
}
function filaGasto(g) {
  return { concepto:g.concepto||'', categoria:g.categoria||'—', fecha:fmtFecha(g.fecha), _iso:{ fecha:g.fecha }, monto:Number(g.monto||0), tipo:g.tipo||'' };
}
function filaSalario(s) {
  return { nombre:s.nombre||'', tipo:s.tipo||'', fecha:fmtFecha(s.fecha), _iso:{ fecha:s.fecha }, metodo_pago:s.metodo_pago||'', monto:Number(s.monto||0) };
}
function filaCreditoPago(f) {
  return {
    cliente: f.cliente||'', telefono: f.telefono||'—', numero_credito: f.numero_credito||'',
    cuota: f.cuota||'', fecha_venc: fmtFecha(f.fecha_venc), _iso: { fecha_venc: f.fecha_venc },
    monto_cuota: Number(f.monto_cuota||0), pagado: Number(f.pagado||0), saldo: Number(f.saldo||0),
    estado: estadoCuotaInfo(f.estado).label,
  };
}

// Fila de "Totales" del reporte de Ventas, respetando solo las columnas
// activas. La etiqueta "TOTALES" se coloca en la primera columna de
// texto disponible que no sea numérica.
function filaTotalesVentas(cols, totUnidadesProd, totMonto, totGanancia, paraExcel, totImpuesto) {
  let etiquetaPuesta = false;
  return cols.map(c => {
    if (c.key === 'codigosBarras') return '';
    if (c.key === 'productos') return `Uds. producto: ${fmtNum(totUnidadesProd)}`;
    // En Excel el total también se convierte a la moneda de visualización
    // (igual que cada fila, vía celdaXLSX) para que cuadre con el PDF.
    const cx = (n) => convertirParaMostrar(Number(n||0), R.moneda);
    if (c.key === 'subTotal')     return paraExcel ? cx(totMonto) : fmt(totMonto);
    if (c.key === 'subTotalNeto') { const n = totMonto - (totImpuesto||0); return paraExcel ? cx(n) : fmt(n); }
    if (c.key === 'total')     return paraExcel ? cx(totMonto) : fmt(totMonto);
    if (c.key === 'ganancia')  return paraExcel ? cx(totGanancia) : fmt(totGanancia);
    if (!etiquetaPuesta) { etiquetaPuesta = true; return 'TOTALES'; }
    return '';
  });
}

// ---- Formateo de celdas según destino (PDF = texto, Excel = número) ----
// Abreviatura de unidad (lb, kg...) de un producto para las columnas de cantidad/stock.
function abrevExport(codigo) {
  if (!codigo || codigo === 'unidad') return '';
  return window.N360Unidades?.porCodigo(codigo)?.abreviatura || '';
}
function celdaPDF(valor, tipoCol, unidad) {
  if (valor === '' || valor === null || valor === undefined) return '';
  if (tipoCol === 'moneda') return fmt(valor);
  if (tipoCol === 'entero' || tipoCol === 'cantidad') return fmtNum(valor) + (tipoCol === 'cantidad' && unidad ? ' ' + unidad : '');
  return valor ?? '';
}
function celdaXLSX(valor, tipoCol) {
  // BUG REAL CORREGIDO: esta funcion usaba el numero crudo tal cual
  // venia de la base de datos -- el encabezado de la columna SI
  // mostraba el simbolo correcto segun la moneda de visualizacion
  // (via sym()), pero el NUMERO seguia en la moneda oficial siempre.
  // Si el dueno cambiaba a Dolar, el encabezado decia "$" pero el
  // numero seguia siendo el monto en Cordobas -- una mezcla
  // confusa e incorrecta. Ahora se convierte igual que ya hacia el
  // PDF (celdaPDF ya usaba fmt(), que si convertia correctamente).
  if (valor === '' || valor === null || valor === undefined) return '';
  if (tipoCol === 'moneda') return convertirParaMostrar(Number(valor||0), R.moneda);
  if (tipoCol === 'entero' || tipoCol === 'cantidad') return Number(valor||0);
  return valor ?? '';
}
const COLS_CON_UNIDAD = ['cantidad', 'stock'];
function filaAPDF(fila, cols)  { return cols.map(c => celdaPDF(fila[c.key], c.tipo, COLS_CON_UNIDAD.includes(c.key) ? fila._unidad : '')); }
// En Excel el valor sigue siendo un NUMERO (se puede sumar); la unidad se muestra
// con el formato de la celda (ej. 1.5 lb), asi no se rompen filtros ni formulas.
// FIX 23-oct-2026: en Excel las fechas iban como TEXTO ("01 sept 2026"), así
// el filtro no las agrupaba por año/mes/día ni se podían ordenar. Ahora van
// como fecha real de Excel (número de serie con formato dd/mm/aaaa).
const NUM_FECHA = 'dd/mm/yyyy';
function fechaSerialExcel(iso) {
  const d = parseFechaSegura(iso);
  if (!d) return null;
  return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000;
}
function filaAXLSX(fila, cols) {
  const arr = cols.map(c => {
    if (c.tipo === 'fecha') { const n = fechaSerialExcel(fila._iso?.[c.key]); if (n !== null) return n; }
    return celdaXLSX(fila[c.key], c.tipo);
  });
  if (fila._unidad) {
    const z = {};
    cols.forEach((c, ci) => { if (COLS_CON_UNIDAD.includes(c.key) && c.tipo === 'cantidad' && typeof arr[ci] === 'number') z[ci] = `#,##0.###" ${String(fila._unidad).replace(/"/g, '')}"`; });
    if (Object.keys(z).length) arr._z = z;
  }
  return arr;
}
function headersPDF(cols)  { return cols.map(c => c.label); }
function headersXLSX(cols) { return cols.map(c => c.tipo==='moneda' ? `${c.label} (${sym()})` : c.label); }
function formatosXLSX(cols) {
  return cols.map(c => c.tipo==='moneda' ? NUM_MONEDA : c.tipo==='entero' ? NUM_ENTERO : c.tipo==='cantidad' ? NUM_CANT : c.tipo==='fecha' ? NUM_FECHA : null);
}

// ---- TOTALES por tipo de reporte (Fase 2) ----
// Columnas que se suman en la fila de TOTALES de cada reporte. Solo se
// suman las columnas que estén activas en "Configurar exportaciones".
const COLS_SUMA = {
  compras:    ['cantidad','subTotal','subTotalNeto','total'],
  clientes:   ['compras','totalGastado'],
  inventario: ['stock','valorTotal'],
  activos:    ['costo','depreciacion','valorLibros'],
  gastos:     ['monto'],
  salarios:   ['monto'],
  creditos:   ['monto_cuota','pagado','saldo'],
};
const UNIDAD_REGISTROS = { compras:'compras', clientes:'clientes', inventario:'productos', activos:'activos', gastos:'gastos', salarios:'pagos', creditos:'cuotas' };
// Suma por columna (null = esa columna no se suma). Ignora celdas vacías
// (p. ej. "Total compra" solo va en la 1.ª línea de cada compra).
function sumasReporte(tipoRep, cols, filas) {
  const claves = COLS_SUMA[tipoRep] || [];
  return cols.map(c => claves.includes(c.key)
    ? filas.reduce((a, f) => a + (typeof f[c.key] === 'number' ? f[c.key] : 0), 0)
    : null);
}
function colEtiquetaTotales(cols, sumas) {
  const i = sumas.findIndex(s => s === null);
  return i < 0 ? -1 : i;
}
function textoTotales(tipoRep, n) { return `TOTALES (${fmtNum(n)} ${UNIDAD_REGISTROS[tipoRep] || 'registros'})`; }
// Filas de pie para jsPDF-autotable. Devuelve [] si no hay datos.
function footPDF(tipoRep, cols, filas, n) {
  if (!filas.length || !cols.length) return [];
  const sumas = sumasReporte(tipoRep, cols, filas);
  if (!sumas.some(s => s !== null)) return [];
  const ie = colEtiquetaTotales(cols, sumas);
  const out = [cols.map((c, i) => sumas[i] !== null ? celdaPDF(sumas[i], c.tipo, '') : (i === ie ? textoTotales(tipoRep, n) : ''))];
  if (tipoRep === 'compras') {
    const ia = cols.findIndex(c => c.key === 'subTotal'), ib = cols.findIndex(c => c.key === 'subTotalNeto');
    if (ia >= 0 && ib >= 0) {
      const fila = cols.map(() => '');
      const ie2 = ie >= 0 && ie !== ia && ie !== ib ? ie : (ia > 0 ? 0 : -1);
      if (ie2 >= 0 && ie2 !== ia) fila[ie2] = 'IVA incluido en compras';
      fila[ia] = celdaPDF(sumas[ia] - sumas[ib], 'moneda', '');
      out.push(fila);
    }
  }
  return out;
}
// Opciones de totales para appendSheetXLSX (fórmulas SUBTOTAL: respetan filtros).
function totalesXLSX(tipoRep, cols, filas, n) {
  if (!filas.length || !cols.length) return null;
  const sumas = sumasReporte(tipoRep, cols, filas);
  if (!sumas.some(s => s !== null)) return null;
  const opts = { sumas, colEtiqueta: colEtiquetaTotales(cols, sumas), etiqueta: textoTotales(tipoRep, n) };
  if (tipoRep === 'compras') {
    const ia = cols.findIndex(c => c.key === 'subTotal'), ib = cols.findIndex(c => c.key === 'subTotalNeto');
    if (ia >= 0 && ib >= 0) opts.iva = { colA: ia, colB: ib, colEtiqueta: opts.colEtiqueta >= 0 && opts.colEtiqueta !== ia ? opts.colEtiqueta : 0, etiqueta: 'IVA incluido en compras' };
  }
  return opts;
}

/* ---- UI: pintar los checkboxes de configuración en la pestaña Exportar ---- */
function renderConfigExportar() {
  const cont = document.getElementById('config-exportar-grid');
  if (!cont) return;
  cont.innerHTML = Object.keys(COLUMNAS_REPORTES).map(tipoReporte => {
    const cols = COLUMNAS_REPORTES[tipoReporte];
    const items = cols.map(c => {
      const activa = colActiva(tipoReporte, c.key);
      return `<label class="config-col-item${activa?'':' disabled'}">
        <input type="checkbox" ${activa?'checked':''}
          onchange="toggleColumnaExportar('${tipoReporte}','${c.key}',this.checked,this)">
        ${c.label}
      </label>`;
    }).join('');
    return `<div class="config-exportar-modulo">
      <div class="config-exportar-modulo-title"><span class="icon">${ICONO_MODULO[tipoReporte]}</span> ${NOMBRE_MODULO[tipoReporte]}</div>
      <div class="config-col-list">${items}</div>
    </div>`;
  }).join('');
}

// Marca/desmarca en memoria (aún no guarda en Supabase — eso ocurre al
// presionar "Guardar configuración", para poder cambiar varias casillas
// sin disparar una escritura por cada clic).
function toggleColumnaExportar(tipoReporte, key, activa, checkboxEl) {
  if (!R.exportConfig[tipoReporte]) R.exportConfig[tipoReporte] = {};
  R.exportConfig[tipoReporte][key] = !!activa;
  const label = checkboxEl?.closest('.config-col-item');
  if (label) label.classList.toggle('disabled', !activa);
}

// Guarda R.exportConfig dentro de configuracion_empresa.metadata, sin
// tocar ninguna otra clave que ya exista en ese campo jsonb.
async function guardarConfigExportar() {
  try {
    const metadataActual = (R.empresaConfig && typeof R.empresaConfig.metadata === 'object' && R.empresaConfig.metadata) || {};
    const nuevaMetadata  = { ...metadataActual, exportConfig: R.exportConfig };
    const { error } = await sb.from('configuracion_empresa')
      .update({ metadata: nuevaMetadata })
      .eq('auth_user_id', R.userId);
    if (error) throw error;
    R.empresaConfig.metadata = nuevaMetadata;
    showToast('✅ Configuración de exportaciones guardada', 'success');
    const badge = document.getElementById('config-exportar-guardado');
    if (badge) { badge.classList.add('show'); setTimeout(()=>badge.classList.remove('show'), 2500); }
  } catch(e) {
    console.error('guardarConfigExportar:', e);
    showToast('Error al guardar la configuración', 'error');
  }
}

// Restaura todas las columnas de todos los reportes a "activas" (el
// comportamiento por defecto) y guarda ese estado.
async function restaurarConfigExportar() {
  R.exportConfig = {};
  renderConfigExportar();
  await guardarConfigExportar();
}

/* ---- LOGO EN PDF ----
   Descarga el logo del negocio (guardado en Personalización/Editar
   Perfil) y lo convierte a base64 para poder dibujarlo con
   doc.addImage(). Si falla por cualquier motivo (sin logo, formato
   no soportado como SVG, error de red), se devuelve null y el PDF
   se sigue generando normal, solo sin la imagen — nunca rompe la
   exportación por esto. */
// Calcula el tamaño real que debe dibujarse el logo dentro de un
// espacio máximo (maxAncho x maxAlto), respetando su proporción
// original — nunca lo estira ni lo aplasta.
function ajustarLogoSinDeformar(anchoNatural, altoNatural, maxAncho, maxAlto) {
  const escala = Math.min(maxAncho / (anchoNatural || 1), maxAlto / (altoNatural || 1));
  return { w: Math.round((anchoNatural || 1) * escala * 100) / 100, h: Math.round((altoNatural || 1) * escala * 100) / 100 };
}

/* =====================================================
   PERSONALIZAR DOCUMENTOS — compartido con Compras (Órdenes de
   Compra), misma tabla configuracion_documentos.
===================================================== */
async function cargarConfigDocumentos() {
  try {
    const { data } = await sb.from('configuracion_documentos').select('*').eq('auth_user_id', R.userId).maybeSingle();
    R.configDocumentos = data || { color_principal:'#6C63FF', color_tabla_usa_mismo:true, color_tabla:'#6C63FF', mostrar_ruc:true, mostrar_direccion:true, mostrar_telefono:true, mensaje_pie:null, logo_tamano:'mediano' };
  } catch (e) { R.configDocumentos = { color_principal:'#6C63FF', color_tabla_usa_mismo:true, color_tabla:'#6C63FF', mostrar_ruc:true, mostrar_direccion:true, mostrar_telefono:true, mensaje_pie:null, logo_tamano:'mediano' }; }
}
function hexARgbDocumentos(hex) {
  if (!hex || typeof hex !== 'string') return null;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const num = parseInt(m[1], 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

async function abrirPersonalizarDocumentos() {
  await cargarConfigDocumentos();
  const c = R.configDocumentos;
  document.getElementById('pd-color-principal').value = c.color_principal || '#6C63FF';
  document.getElementById('pd-hex-principal').value = c.color_principal || '#6C63FF';
  document.getElementById('pd-mismo-color').checked = c.color_tabla_usa_mismo !== false;
  document.getElementById('pd-color-tabla').value = c.color_tabla || c.color_principal || '#6C63FF';
  document.getElementById('pd-hex-tabla').value = c.color_tabla || c.color_principal || '#6C63FF';
  document.getElementById('pd-mensaje-pie').value = c.mensaje_pie || '';
  document.getElementById('pd-logo-tamano').value = c.logo_tamano || 'mediano';
  document.getElementById('pd-mostrar-ruc').checked = c.mostrar_ruc !== false;
  document.getElementById('pd-mostrar-direccion').checked = c.mostrar_direccion !== false;
  document.getElementById('pd-mostrar-telefono').checked = c.mostrar_telefono !== false;
  document.getElementById('pd-error').textContent = '';
  pdToggleMismoColor();
  pdActualizarVista();
  document.getElementById('modal-personalizar-documentos').classList.add('modal-open');
}

function cerrarModalPersonalizarDocumentos() {
  document.getElementById('modal-personalizar-documentos').classList.remove('modal-open');
}

function pdSyncColor(colorId, hexId) { document.getElementById(hexId).value = document.getElementById(colorId).value; }
function pdSyncHex(hexId, colorId) {
  const v = document.getElementById(hexId).value;
  if (/^#[0-9a-fA-F]{6}$/.test(v)) document.getElementById(colorId).value = v;
}
function pdToggleMismoColor() {
  document.getElementById('pd-color-tabla-wrap').style.display = document.getElementById('pd-mismo-color').checked ? 'none' : '';
}
function pdActualizarVista() {
  const bizName = R.empresaConfig?.nombre_comercial || 'Mi Negocio';
  const colorPrincipal = document.getElementById('pd-color-principal').value;
  const usaMismo = document.getElementById('pd-mismo-color').checked;
  const colorTabla = usaMismo ? colorPrincipal : document.getElementById('pd-color-tabla').value;
  document.getElementById('pd-preview-header').style.background = colorPrincipal;
  document.getElementById('pd-preview-nombre').textContent = bizName;
  document.getElementById('pd-preview-tabla-head').style.background = colorTabla;
  const datos = [];
  if (document.getElementById('pd-mostrar-ruc').checked) datos.push('RUC');
  if (document.getElementById('pd-mostrar-direccion').checked) datos.push('Dirección');
  if (document.getElementById('pd-mostrar-telefono').checked) datos.push('Tel');
  document.getElementById('pd-preview-datos').textContent = datos.join(' · ') || '(sin datos de contacto mostrados)';
  const mensaje = document.getElementById('pd-mensaje-pie').value.trim();
  document.getElementById('pd-preview-pie').textContent = (mensaje ? mensaje + ' · ' : '') + (((R.empresaConfig)?.pie_pdf || '').trim() || bizName);
}

async function guardarPersonalizarDocumentos() {
  const errEl = document.getElementById('pd-error');
  errEl.textContent = '';
  const colorPrincipal = document.getElementById('pd-hex-principal').value.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(colorPrincipal)) { errEl.textContent = 'El color del encabezado no es válido.'; return; }
  const usaMismo = document.getElementById('pd-mismo-color').checked;
  const colorTabla = usaMismo ? colorPrincipal : document.getElementById('pd-hex-tabla').value.trim();
  if (!usaMismo && !/^#[0-9a-fA-F]{6}$/.test(colorTabla)) { errEl.textContent = 'El color de la tabla no es válido.'; return; }

  try {
    await sb.from('configuracion_documentos').upsert({
      auth_user_id: R.userId, color_principal: colorPrincipal, color_tabla_usa_mismo: usaMismo, color_tabla: colorTabla,
      mensaje_pie: document.getElementById('pd-mensaje-pie').value.trim() || null,
      logo_tamano: document.getElementById('pd-logo-tamano').value,
      mostrar_ruc: document.getElementById('pd-mostrar-ruc').checked,
      mostrar_direccion: document.getElementById('pd-mostrar-direccion').checked,
      mostrar_telefono: document.getElementById('pd-mostrar-telefono').checked,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'auth_user_id' });
    R.configDocumentos = null;
    showToast('Personalización guardada');
    document.getElementById('modal-personalizar-documentos').classList.remove('modal-open');
  } catch (e) {
    errEl.textContent = 'Error al guardar: ' + (e.message||'');
  }
}

// Recorta el espacio transparente sobrante alrededor del logo real
// (muy común en PNG exportados desde herramientas de diseño, que
// dejan mucho margen invisible) — sin esto, agrandar la "caja" no
// sirve de nada porque se agranda TODO el lienzo, relleno incluido,
// y el logo visible se queda igual de chiquito dentro.
function recortarTransparenciaLogo(dataUrl, formato) {
  return new Promise((resolve) => {
    if (formato !== 'PNG' && formato !== 'WEBP') { resolve(null); return; } // JPEG no tiene transparencia que recortar
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);

        let minX = width, minY = height, maxX = 0, maxY = 0, encontrado = false;
        const UMBRAL_ALPHA = 10; // ignora píxeles casi invisibles (antialiasing)
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const alpha = data[(y * width + x) * 4 + 3];
            if (alpha > UMBRAL_ALPHA) {
              encontrado = true;
              if (x < minX) minX = x; if (x > maxX) maxX = x;
              if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
          }
        }
        // Si no hay nada transparente que recortar (ya ocupa todo el
        // lienzo), o la imagen resultó vacía, se deja como estaba.
        if (!encontrado || (minX === 0 && minY === 0 && maxX === width-1 && maxY === height-1)) { resolve(null); return; }

        const anchoRecorte = maxX - minX + 1, altoRecorte = maxY - minY + 1;
        const cv2 = document.createElement('canvas');
        cv2.width = anchoRecorte; cv2.height = altoRecorte;
        cv2.getContext('2d').drawImage(canvas, minX, minY, anchoRecorte, altoRecorte, 0, 0, anchoRecorte, altoRecorte);
        resolve({ dataUrl: cv2.toDataURL('image/png'), anchoNatural: anchoRecorte, altoNatural: altoRecorte });
      } catch (e) { resolve(null); } // si algo falla (imagen de otro dominio, etc.), se usa la original sin recortar
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function cargarLogoParaPDF() {
  const url = R.empresaConfig?.logo_principal_url || R.empresaConfig?.logo_url;
  if (!url) return null;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const m = /^data:image\/(\w+);base64,/.exec(dataUrl || '');
    const tipo = m ? m[1].toLowerCase() : '';
    const formato = tipo === 'png' ? 'PNG' : (tipo === 'jpeg' || tipo === 'jpg') ? 'JPEG' : tipo === 'webp' ? 'WEBP' : null;
    if (!formato) return null; // SVG u otro formato que jsPDF no puede dibujar directo
    // Se mide el tamaño REAL de la imagen — sin esto, el logo se
    // estira o se aplasta para encajar en un cuadro fijo si no es
    // cuadrado (la mayoría de logos no lo son).
    const { anchoNatural, altoNatural } = await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ anchoNatural: img.naturalWidth || 1, altoNatural: img.naturalHeight || 1 });
      img.onerror = () => resolve({ anchoNatural: 1, altoNatural: 1 });
      img.src = dataUrl;
    });

    const recortado = await recortarTransparenciaLogo(dataUrl, formato);
    if (recortado) return { dataUrl: recortado.dataUrl, formato: 'PNG', anchoNatural: recortado.anchoNatural, altoNatural: recortado.altoNatural };

    return { dataUrl, formato, anchoNatural, altoNatural };
  } catch (e) {
    console.warn('No se pudo cargar el logo para el PDF:', e);
    return null;
  }
}

function docHeader(tipo) {
  // FIX: priorizar nombre_comercial (campo real guardado por personalizacion.html)
  const biz    = R.empresaConfig?.nombre_comercial || R.empresaConfig?.nombre_negocio || 'Mi Negocio';
  const moneda = sym();
  const { from, to } = getDateRange();
  const periodo = from===to ? fmtFecha(from) : `${fmtFecha(from)} — ${fmtFecha(to)}`;
  const ahora  = new Date().toLocaleString('es-NI');
  return { biz, moneda, periodo, ahora, tipo };
}

/* ---- PDF ---- */
const FOOT_STYLE_PDF = { fillColor:[230,230,250], textColor:[30,30,40], fontStyle:'bold' };
/* FIX: el "Reporte General" solo mostraba el resumen financiero y
   ventas — al llegar a la sección de ventas se reasignaba la
   variable `tipo` a 'ventas-section', y como los bloques de
   compras/clientes/inventario/gastos comparaban contra el `tipo`
   original ('general'), esa comparación ya nunca coincidía y esas
   secciones se saltaban por completo. Ahora se usa una bandera
   `esGeneral` separada que nunca se sobreescribe, y cada sección
   se agrega en una página nueva para que todo quede legible.
   Los reportes individuales (ventas, compras, etc. por separado)
   se comportan exactamente igual que antes. */
async function exportarPDF(tipo, clienteId, clienteNombre) {
  const { jsPDF } = window.jspdf;
  const doc  = new jsPDF({ orientation:'landscape', unit:'mm', format:'a4' });
  const h    = docHeader(tipo);
  const W    = doc.internal.pageSize.getWidth();
  const esGeneral = tipo === 'general';
  const logo = await cargarLogoParaPDF();
  if (!R.configDocumentos) await cargarConfigDocumentos();
  const cfgDoc = R.configDocumentos;
  const [rDoc, gDoc, bDoc] = hexARgbDocumentos(cfgDoc.color_principal) || [90, 90, 244];

  function pintarCabecera() {
    doc.setFillColor(rDoc, gDoc, bDoc);
    doc.rect(0,0,W,20,'F');
    let textoX = 10;
    const TAMANOS_LOGO_REP = { pequeno: {ancho:22, alto:14}, mediano: {ancho:30, alto:17}, grande: {ancho:38, alto:18} };
    const cajaLogoRep = TAMANOS_LOGO_REP[cfgDoc.logo_tamano] || TAMANOS_LOGO_REP.mediano;
    if (logo) {
      try {
        const { w, h } = ajustarLogoSinDeformar(logo.anchoNatural, logo.altoNatural, cajaLogoRep.ancho, cajaLogoRep.alto);
        doc.addImage(logo.dataUrl, logo.formato, 8, (20-h)/2, w, h);
        textoX = 12 + w;
      } catch (e) { /* si falla, se sigue sin logo */ }
    }
    doc.setTextColor(255,255,255);
    doc.setFontSize(14); doc.setFont(undefined,'bold');
    doc.text(`${h.biz} — Reporte ${esGeneral ? 'General (Completo)' : `de ${tituloTipo(tipo)}`}`, textoX, 13);
    doc.setFontSize(9); doc.setFont(undefined,'normal');
    doc.text(`Período: ${h.periodo} | Moneda: ${h.moneda} | Generado: ${h.ahora}`, W-10, 13, { align:'right' });
    if (tipo === 'creditos') {
      doc.setFontSize(7.5);
      doc.text(`Filtro: ${clienteNombre ? 'Cliente ' + clienteNombre : 'Todos los clientes con crédito'}`, textoX, 18);
    }
  }

  pintarCabecera();
  let startY = 28;

  function tituloSeccion(txt) {
    doc.setTextColor(30,30,40);
    doc.setFontSize(11); doc.setFont(undefined,'bold');
    doc.text(txt, 10, startY);
    startY += 6;
  }

  // ---- RESUMEN FINANCIERO (solo en reporte general) ----
  if (esGeneral) {
    const r = R.cache.resumen || {};
    tituloSeccion('Resumen Financiero');
    const finRows = [
      ['Ventas totales', fmt(r.ventas)], ['Compras totales', fmt(r.compras)],
      ['Total gastos', fmt(r.gastos)], ['Ganancia bruta', fmt(r.gananciaBruta)],
      ['Otros ingresos', fmt(r.otrosIngresos)], ['Otros egresos', fmt(r.otrosEgresos)],
      ['Ganancia neta', fmt(r.gananciaNeta)], ['Caja disponible', fmt(r.capital)],
    ];
    doc.autoTable({ startY, head:[['Concepto','Monto']], body:finRows, theme:'striped',
      headStyles:{fillColor:[90,90,244]}, margin:{left:10,right:10}, styles:{fontSize:9} });
    startY = doc.lastAutoTable.finalY + 10;
  }

  // ---- VENTAS ----
  if (tipo==='ventas' || esGeneral) {
    if (esGeneral) tituloSeccion('Ventas');
    const cols = columnasActivas('ventas');
    if (!cols.length) {
      doc.setFontSize(9); doc.setTextColor(150,150,150);
      doc.text('No hay columnas seleccionadas para Ventas (revisa "Configurar exportaciones").', 10, startY);
      startY += 10;
    } else {
      const detMap = detalleVentaPorVenta(R.cache.ventasDetalles);
      const filas  = filasVentaExport(cols, detMap);
      const rows   = filas.map(f => filaAPDF(f, cols));
      const totImpuesto = R.cache.ventas.reduce((s,v)=>s+Number(v.impuesto||0),0);
      const totUnidadesProd = totalUnidadesProducto(detMap);
      const totMonto        = R.cache.ventas.reduce((s,v)=>s+Number(v.total||0),0);
      const totGanancia     = R.cache.ventas.reduce((s,v)=>s+Number(v.ganancia||0),0);
      doc.autoTable({ startY, head:[headersPDF(cols)],
        body:rows.length?rows:[['Sin datos en este período', ...Array(cols.length-1).fill('')]],
        foot:rows.length?[filaTotalesVentas(cols, totUnidadesProd, totMonto, totGanancia, false, totImpuesto)]:[],
        theme:'striped', headStyles:{fillColor:[90,90,244]},
        footStyles:{fillColor:[230,230,250], textColor:[30,30,40], fontStyle:'bold'},
        margin:{left:10,right:10}, styles:{fontSize:8, overflow:'linebreak'} });
      startY = doc.lastAutoTable.finalY + 10;
    }
    // Ventas por tipo (productos / servicios / combos), en su propia página
    if (window.N360VentasTipo) {
      doc.addPage(); pintarCabecera(); startY = 28;
      startY = N360VentasTipo.pdf(doc, startY, { tituloSeccion, pintarCabecera });
    }
  }

  // ---- COMPRAS ----
  if (tipo==='compras' || esGeneral) {
    if (esGeneral) {
      doc.addPage();
      pintarCabecera();
      startY = 28;
      tituloSeccion('Compras');
    }
    const cols = columnasActivas('compras');
    if (!cols.length) {
      doc.setFontSize(9); doc.setTextColor(150,150,150);
      doc.text('No hay columnas seleccionadas para Compras (revisa "Configurar exportaciones").', 10, startY);
      startY += 10;
    } else {
      const filasC = filasCompraExport(cols);
      const rows = filasC.map(f => filaAPDF(f, cols));
      doc.autoTable({ startY, head:[headersPDF(cols)],
        body:rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], theme:'striped',
        foot: footPDF('compras', cols, filasC, R.cache.compras.length), showFoot:'lastPage', footStyles:FOOT_STYLE_PDF,
        headStyles:{fillColor:[249,115,22]}, margin:{left:10,right:10}, styles:{fontSize:8} });
      startY = doc.lastAutoTable.finalY + 10;
    }
  }

  // ---- CLIENTES ----
  if (tipo==='clientes' || esGeneral) {
    if (esGeneral) {
      doc.addPage();
      pintarCabecera();
      startY = 28;
      tituloSeccion('Clientes');
    }
    const cols = columnasActivas('clientes');
    if (!cols.length) {
      doc.setFontSize(9); doc.setTextColor(150,150,150);
      doc.text('No hay columnas seleccionadas para Clientes (revisa "Configurar exportaciones").', 10, startY);
      startY += 10;
    } else {
      const filasCl = R.cache.clientes.map(c => filaCliente(c));
      const rows = filasCl.map(f => filaAPDF(f, cols));
      doc.autoTable({ startY, head:[headersPDF(cols)],
        body:rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], theme:'striped',
        foot: footPDF('clientes', cols, filasCl, filasCl.length), showFoot:'lastPage', footStyles:FOOT_STYLE_PDF,
        headStyles:{fillColor:[34,197,94]}, margin:{left:10,right:10}, styles:{fontSize:8} });
      startY = doc.lastAutoTable.finalY + 10;
    }
  }

  // ---- INVENTARIO ----
  if (tipo==='inventario' || esGeneral) {
    if (esGeneral) {
      doc.addPage();
      pintarCabecera();
      startY = 28;
      tituloSeccion('Inventario');
    }
    const prods = (R.cache.productos||[]).filter(p=>p.tipo==='producto'&&p.activo);
    const cols = columnasActivas('inventario');
    if (!cols.length) {
      doc.setFontSize(9); doc.setTextColor(150,150,150);
      doc.text('No hay columnas seleccionadas para Inventario (revisa "Configurar exportaciones").', 10, startY);
      startY += 10;
    } else {
      const filasP = prods.map(p => filaProducto(p));
      const rows = filasP.map(f => filaAPDF(f, cols));
      doc.autoTable({ startY, head:[headersPDF(cols)],
        body:rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], theme:'striped',
        foot: footPDF('inventario', cols, filasP, filasP.length), showFoot:'lastPage', footStyles:FOOT_STYLE_PDF,
        headStyles:{fillColor:[8,182,212]}, margin:{left:10,right:10}, styles:{fontSize:8} });
      startY = doc.lastAutoTable.finalY + 10;
    }
  }

  // ---- ACTIVOS FIJOS ----
  if (tipo==='activos') {
    const cols = columnasActivas('activos');
    if (!cols.length) {
      doc.setFontSize(9); doc.setTextColor(150,150,150);
      doc.text('No hay columnas seleccionadas para Activos Fijos (revisa "Configurar exportaciones").', 10, startY);
      startY += 10;
    } else {
      const filasA = (R.cache.activos||[]).map(a => filaActivoFijo(a));
      const rows = filasA.map(f => filaAPDF(f, cols));
      doc.autoTable({ startY, head:[headersPDF(cols)],
        body:rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], theme:'striped',
        foot: footPDF('activos', cols, filasA, filasA.length), showFoot:'lastPage', footStyles:FOOT_STYLE_PDF,
        headStyles:{fillColor:[8,182,212]}, margin:{left:10,right:10}, styles:{fontSize:8} });
      startY = doc.lastAutoTable.finalY + 10;
    }
  }

  // ---- GASTOS ----
  if (tipo==='gastos' || esGeneral) {
    if (esGeneral) {
      doc.addPage();
      pintarCabecera();
      startY = 28;
      tituloSeccion('Gastos');
    }
    const cols = columnasActivas('gastos');
    if (!cols.length) {
      doc.setFontSize(9); doc.setTextColor(150,150,150);
      doc.text('No hay columnas seleccionadas para Gastos (revisa "Configurar exportaciones").', 10, startY);
    } else {
      const filasG = R.cache.gastos.map(g => filaGasto(g));
      const rows = filasG.map(f => filaAPDF(f, cols));
      doc.autoTable({ startY, head:[headersPDF(cols)],
        body:rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], theme:'striped',
        foot: footPDF('gastos', cols, filasG, filasG.length), showFoot:'lastPage', footStyles:FOOT_STYLE_PDF,
        headStyles:{fillColor:[239,68,68]}, margin:{left:10,right:10}, styles:{fontSize:8} });
    }
  }

  if (tipo==='salarios' || esGeneral) {
    if (esGeneral) {
      doc.addPage();
      pintarCabecera();
      startY = 28;
      tituloSeccion('Salarios');
    }
    const cols = columnasActivas('salarios');
    if (!cols.length) {
      doc.setFontSize(9); doc.setTextColor(150,150,150);
      doc.text('No hay columnas seleccionadas para Salarios (revisa "Configurar exportaciones").', 10, startY);
    } else {
      const filasS = (R.cache.salarios||[]).map(x => filaSalario(x));
      const rows = filasS.map(f => filaAPDF(f, cols));
      doc.autoTable({ startY, head:[headersPDF(cols)],
        body:rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], theme:'striped',
        foot: footPDF('salarios', cols, filasS, filasS.length), showFoot:'lastPage', footStyles:FOOT_STYLE_PDF,
        headStyles:{fillColor:[90,90,244]}, margin:{left:10,right:10}, styles:{fontSize:8} });
    }
  }

  // ---- CRÉDITOS — historial de pagos de UN cliente (exportación individual) ----
  // Nunca mezcla clientes: siempre viene filtrado al que se elige en el modal.
  if (tipo === 'creditos') {
    const filasCliente = (R.cache.creditosPagos||[])
      .filter(f => !clienteId || f.cliente_id === clienteId)
      // Sin cliente elegido (modo "todos"): se agrupa por cliente
      // dentro del mismo reporte — antes salían revueltos porque venían
      // ordenados solo por número de cuota, sin importar de quién era.
      .sort((a, b) => !clienteId ? (a.cliente||'').localeCompare(b.cliente||'', 'es') : 0);
    const nombreCliente = clienteNombre || filasCliente[0]?.cliente || 'cliente seleccionado';
    tituloSeccion(`Historial de pagos — ${nombreCliente}`);

    // Saldo restante, en grande, justo debajo del título — el dato
    // que más le importa ver al negocio de un vistazo, en el momento
    // exacto en que se generó este reporte.
    if (clienteId) {
      const saldoCliente = saldoRestanteCliente(R.cache.creditosPagos, clienteId);
      doc.setFontSize(13); doc.setFont(undefined, 'bold'); doc.setTextColor(220, 38, 38);
      doc.text(`Saldo restante: ${fmt(saldoCliente)}`, 10, startY);
      doc.setTextColor(0, 0, 0); doc.setFont(undefined, 'normal');
      startY += 9;
    }

    // Productos financiados por cada crédito incluido en este reporte
    // — antes solo se veía el monto, nunca qué se compró al crédito.
    const numerosCreditoEnReporte = [...new Set(filasCliente.map(f => f.numero_credito))];
    const det = filasDetalleFacturas(numerosCreditoEnReporte);
    if (det.hay) {
      doc.setFontSize(10); doc.setTextColor(60,60,60); doc.setFont(undefined,'bold');
      doc.text('Detalle de productos por factura', 10, startY);
      startY += 5;
      const bodyDet = det.filas.map(r => r.map((v, i) => (i === 4 || i === 5) && v !== '' ? fmt(v) : (i === 2 && v !== '' ? Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }) : v)));
      doc.autoTable({ startY, head:[['Crédito','Fecha de entrega','Cantidad','Producto','Precio','Subtotal']], body:bodyDet, theme:'grid',
        headStyles:{fillColor:[108,99,255]}, margin:{left:10,right:10}, styles:{fontSize:7.5, cellWidth:'wrap'},
        columnStyles:{0:{cellWidth:22}, 1:{cellWidth:26}, 2:{cellWidth:18, halign:'right'}, 4:{halign:'right'}, 5:{halign:'right'}},
        didParseCell: (d) => { if (d.section === 'body' && det.totales.has(d.row.index)) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fillColor = [238, 238, 250]; } } });
      startY = doc.lastAutoTable.finalY + 8;
    }

    const cols = columnasActivas('creditos');
    if (!cols.length) {
      doc.setFontSize(9); doc.setTextColor(150,150,150);
      doc.text('No hay columnas seleccionadas para Créditos (revisa "Configurar exportaciones").', 10, startY);
      startY += 10;
    } else {
      // Modo "todos los clientes": se inserta una fila separadora con
      // el nombre de cada cliente antes de sus cuotas — antes una
      // terminaba y la otra empezaba sin ninguna división visible.
      const filasSeparadoras = new Set();
      let rows;
      if (!clienteId) {
        rows = [];
        let clienteAnterior = null;
        filasCliente.forEach(f => {
          if (f.cliente !== clienteAnterior) {
            const saldoEsteCliente = saldoRestanteCliente(R.cache.creditosPagos, f.cliente_id);
            const filaSeparadora = Array(cols.length).fill('');
            filaSeparadora[0] = `👤 ${f.cliente}`;
            if (cols.length > 1) filaSeparadora[cols.length - 1] = `Saldo: ${fmt(saldoEsteCliente)}`;
            rows.push(filaSeparadora);
            filasSeparadoras.add(rows.length - 1);
            clienteAnterior = f.cliente;
          }
          rows.push(filaAPDF(filaCreditoPago(f), cols));
        });
      } else {
        rows = filasCliente.map(f => filaAPDF(filaCreditoPago(f), cols));
      }
      doc.autoTable({ startY, head:[headersPDF(cols)],
        body:rows.length?rows:[[`Sin cuotas para ${nombreCliente}`, ...Array(cols.length-1).fill('')]], theme:'striped',
        foot: footPDF('creditos', cols, filasCliente.map(f => filaCreditoPago(f)), filasCliente.length), showFoot:'lastPage', footStyles:FOOT_STYLE_PDF,
        didParseCell: (data) => {
          if (data.section === 'body' && filasSeparadoras.has(data.row.index)) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [237, 233, 254];
            data.cell.styles.textColor = [88, 28, 135];
          }
        },
        headStyles:{fillColor:[168,85,247]}, margin:{left:10,right:10}, styles:{fontSize:8} });
      startY = doc.lastAutoTable.finalY + 10;
    }
  }

  // ---- CRÉDITOS — resumen (SOLO en Reporte General, todos los clientes) ----
  // Es un resumen del negocio (como Ventas/Compras/Gastos ahí), no un
  // "historial de pagos" — ese sigue siendo siempre por cliente elegido.
  if (esGeneral) {
    doc.addPage();
    pintarCabecera();
    startY = 28;
    tituloSeccion('Créditos (resumen)');
    const filas = R.cache.creditosResumen || [];
    const rows = filas.map(f => [
      f.numero_credito, f.cliente, f.tipo==='venta'?'Por venta':'Financiero',
      fmt(f.montoProducto), fmt(f.totalCuotas), fmt(f.gananciaEstimada), f.estado,
    ]);
    doc.autoTable({
      startY,
      head:[['N° crédito','Cliente','Tipo','Monto producto/capital','Total con impuestos e intereses','Ganancia estimada','Estado']],
      body: rows.length ? rows : [['Sin créditos en este período','','','','','','']],
      foot: filas.length ? [[`TOTALES (${fmtNum(filas.length)} créditos)`, '', '',
        fmt(filas.reduce((a,f)=>a+Number(f.montoProducto||0),0)),
        fmt(filas.reduce((a,f)=>a+Number(f.totalCuotas||0),0)),
        fmt(filas.reduce((a,f)=>a+Number(f.gananciaEstimada||0),0)), '']] : [],
      showFoot:'lastPage', footStyles:FOOT_STYLE_PDF,
      theme:'striped', headStyles:{fillColor:[168,85,247]}, margin:{left:10,right:10}, styles:{fontSize:8},
    });
    startY = doc.lastAutoTable.finalY + 10;
  }

  // Pie de página
  const pages = doc.internal.getNumberOfPages();
  for (let i=1;i<=pages;i++) {
    doc.setPage(i);
    doc.setFontSize(8); doc.setTextColor(150,150,180);
    doc.text(`${(((R.empresaConfig)?.pie_pdf || '').trim() || R.empresaConfig?.nombre_comercial || R.empresaConfig?.nombre_negocio || 'Negocio360')} — Página ${i} de ${pages}`, W/2, doc.internal.pageSize.getHeight()-5, {align:'center'});
  }

  const sufijoCliente = tipo === 'creditos' ? `_${slugify(clienteNombre)}` : '';
  doc.save(`negocio360_${tipo}${sufijoCliente}_${todayISO()}.pdf`);
}

/* ---- EXCEL (.xlsx) ---- */
/* Usa la librería SheetJS (window.XLSX), que ya se carga en reportes.html.
   Genera un libro bien estructurado: encabezados claros, columnas de
   moneda/cantidad como NÚMEROS reales (no texto) con formato numérico
   aplicado, ancho de columna autoajustado ("escalado") según el
   contenido, fila de encabezado congelada y autofiltro activado.
   No reemplaza ni modifica la exportación en PDF: es un camino
   totalmente independiente que reutiliza las mismas cachés. */

/* Crea y agrega una hoja a partir de encabezados + filas, aplicando
   formato numérico por columna, ancho autoajustado, fila fija y
   autofiltro. `formatos` es un array paralelo a `headers`: null para
   texto, o un formato numérico de Excel (ej. '#,##0.00') para números. */
function appendSheetXLSX(wb, nombreHoja, headers, rows, formatos, opts) {
  // Columnas Año y Mes al final de toda hoja con fecha (para filtrar por mes en Excel).
  if (window.N360ReportesDetalle) { const am = N360ReportesDetalle.conAnioMes(headers, rows, formatos, NUM_FECHA); if (am) ({ headers, rows, formatos } = am); }
  const aoa = [headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Formato numérico por celda de datos (no toca el encabezado)
  rows.forEach((row, ri) => {
    formatos.forEach((f, ci) => {
      if (!f) return;
      const ref = XLSX.utils.encode_cell({ r: ri + 1, c: ci });
      if (ws[ref] && typeof ws[ref].v === 'number') ws[ref].z = (row._z && row._z[ci]) || f;
    });
  });

  // Ancho de columna autoajustado ("escalado") según el contenido real
  ws['!cols'] = headers.map((h, ci) => {
    const maxLen = rows.reduce((m, r) => Math.max(m, String(r[ci] ?? '').length), h.length);
    return { wch: Math.min(Math.max(maxLen + 2, 10), 42) };
  });

  // FILA DE TOTALES (fuera del autofiltro, tras una fila en blanco, para que
  // al ordenar/filtrar nunca se mezcle con los datos). Con `sumas` usa
  // fórmulas SUBTOTAL(109) (suman solo lo visible al filtrar); con `fija`
  // pone valores ya calculados (p. ej. Ventas).
  if (opts && rows.length) {
    const ult = rows.length + 1;           // última fila de datos (1-based)
    const rt  = rows.length + 2;           // fila de totales (0-based)
    const col = XLSX.utils.encode_col;
    const poner = (r, c, cell) => { ws[XLSX.utils.encode_cell({ r, c })] = cell; };
    let ultimaR = rt;
    if (opts.fija) {
      opts.fija.forEach((v, ci) => {
        if (v === '' || v === null || v === undefined) return;
        const num = typeof v === 'number';
        poner(rt, ci, num ? { t:'n', v, z: formatos[ci] || undefined } : { t:'s', v:String(v) });
      });
    } else if (opts.sumas) {
      opts.sumas.forEach((sm, ci) => {
        if (sm === null) return;
        const L = col(ci);
        const cache = rows.reduce((a, row) => a + (typeof row[ci] === 'number' ? row[ci] : 0), 0);
        poner(rt, ci, { t:'n', f:`SUBTOTAL(109,${L}2:${L}${ult})`, v:cache, z: formatos[ci] || undefined });
      });
      if (opts.colEtiqueta >= 0 && !opts.sumas[opts.colEtiqueta]) poner(rt, opts.colEtiqueta, { t:'s', v:opts.etiqueta });
      if (opts.iva) {
        const La = col(opts.iva.colA), Lb = col(opts.iva.colB), tr = rt + 1;
        const ca = ws[XLSX.utils.encode_cell({ r:rt, c:opts.iva.colA })], cb = ws[XLSX.utils.encode_cell({ r:rt, c:opts.iva.colB })];
        poner(rt + 1, opts.iva.colEtiqueta, { t:'s', v:opts.iva.etiqueta });
        poner(rt + 1, opts.iva.colA, { t:'n', f:`${La}${tr}-${Lb}${tr}`, v:(ca?.v||0)-(cb?.v||0), z: formatos[opts.iva.colA] || undefined });
        ultimaR = rt + 1;
      }
    }
    ws['!ref'] = XLSX.utils.encode_range({ s:{ r:0, c:0 }, e:{ r:ultimaR, c:Math.max(headers.length - 1, 0) } });
  }

  // Fila de encabezado congelada, para desplazarse sin perderla de vista
  ws['!freeze'] = { xSplit: '0', ySplit: '1', topLeftCell: 'A2', activePane: 'bottomLeft', state: 'frozen' };

  // Autofiltro en la fila de encabezado (permite ordenar/filtrar en Excel)
  if (headers.length && rows.length) {
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s:{r:0,c:0}, e:{r:rows.length,c:headers.length-1} }) };
  }

  // Presentación (solo estilo: no cambia ningún dato ni fórmula). Si la librería no soporta estilos, se ignoran sin error.
  try { estilizarHojaXLSX(ws, headers.length, rows.length, formatos); } catch (e) { console.warn('Estilo Excel omitido:', e); }

  XLSX.utils.book_append_sheet(wb, ws, nombreHoja.slice(0, 31));
  return ws;
}

/* Estilo visual de las hojas de Excel: encabezado oscuro con texto blanco, filas con rayas suaves,
   bordes finos, números alineados a la derecha, fechas centradas y filas de TOTALES resaltadas. */
function estilizarHojaXLSX(ws, nCols, nFilas, formatos) {
  if (!ws['!ref'] || !nCols) return;
  const FUENTE = 'Arial';
  const borde = (c) => ({ style: 'thin', color: { rgb: c } });
  const bordes = { top: borde('D5DAE3'), bottom: borde('D5DAE3'), left: borde('D5DAE3'), right: borde('D5DAE3') };
  const ultima = XLSX.utils.decode_range(ws['!ref']).e.r;
  const filaTot = nFilas + 2;      // las filas de totales empiezan aquí (0-based), tras una fila en blanco
  for (let r = 0; r <= ultima; r++) {
    if (r === nFilas + 1 && ultima >= filaTot) continue;   // fila en blanco que separa los totales
    const esEnc = r === 0, esTot = r >= filaTot;
    for (let c = 0; c < nCols; c++) {
      const ref = XLSX.utils.encode_cell({ r, c });
      let cell = ws[ref];
      if (!cell) { if (!esTot && !esEnc) continue; cell = ws[ref] = { t: 's', v: '' }; }
      const esNum = cell.t === 'n';
      const z = String(cell.z || '');
      const esFecha = esNum && /d{1,2}[\/\-]m{1,2}|yy/i.test(z);
      if (esEnc) {
        cell.s = { font: { name: FUENTE, sz: 10, bold: true, color: { rgb: 'FFFFFF' } }, fill: { patternType: 'solid', fgColor: { rgb: '1F3864' } },
          alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: bordes };
      } else if (esTot) {
        cell.s = { font: { name: FUENTE, sz: 10, bold: true, color: { rgb: '1F3864' } }, fill: { patternType: 'solid', fgColor: { rgb: 'DCE6F4' } },
          alignment: { horizontal: esNum ? 'right' : 'left', vertical: 'center' },
          border: { top: { style: 'medium', color: { rgb: '1F3864' } }, bottom: borde('1F3864'), left: borde('D5DAE3'), right: borde('D5DAE3') } };
      } else {
        cell.s = { font: { name: FUENTE, sz: 10, color: { rgb: '1F2937' } },
          fill: r % 2 === 0 ? { patternType: 'solid', fgColor: { rgb: 'F3F6FB' } } : { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
          alignment: { horizontal: esFecha ? 'center' : (esNum ? 'right' : 'left'), vertical: 'center' }, border: bordes };
      }
    }
  }
  ws['!rows'] = ws['!rows'] || [];
  ws['!rows'][0] = { hpt: 28 };
}

const NUM_MONEDA = '#,##0.00';
const NUM_ENTERO = '#,##0';
const NUM_CANT   = '#,##0.###';

function hojaVentasXLSX(wb) {
  const cols = columnasActivas('ventas');
  if (!cols.length) {
    appendSheetXLSX(wb, 'Ventas', ['Aviso'], [['No hay columnas seleccionadas para Ventas (revisa "Configurar exportaciones").']], [null]);
    return;
  }
  const detMap = detalleVentaPorVenta(R.cache.ventasDetalles);
  const filas  = filasVentaExport(cols, detMap);
  const rows   = filas.map(f => filaAXLSX(f, cols));
  const totImpuesto = R.cache.ventas.reduce((s,v)=>s+Number(v.impuesto||0),0);
  let optsTot = null;
  if (rows.length) {
    const totUnidadesProd = totalUnidadesProducto(detMap);
    const totMonto        = R.cache.ventas.reduce((s,v)=>s+Number(v.total||0),0);
    const totGanancia     = R.cache.ventas.reduce((s,v)=>s+Number(v.ganancia||0),0);
    // Mismos valores de siempre, pero fuera del autofiltro y ya en la
    // moneda de visualización (antes iban pegados a los datos y sin convertir).
    optsTot = { fija: filaTotalesVentas(cols, totUnidadesProd, totMonto, totGanancia, true, totImpuesto) };
  }
  appendSheetXLSX(wb, 'Ventas', headersXLSX(cols),
    rows.length?rows:[['Sin datos en este período', ...Array(cols.length-1).fill('')]], formatosXLSX(cols), optsTot);
  if (window.N360VentasTipo) N360VentasTipo.hojasXLSX(wb);
}

function hojaComprasXLSX(wb) {
  const cols = columnasActivas('compras');
  if (!cols.length) {
    appendSheetXLSX(wb, 'Compras', ['Aviso'], [['No hay columnas seleccionadas para Compras (revisa "Configurar exportaciones").']], [null]);
    return;
  }
  const filasC = filasCompraExport(cols);
  const rows = filasC.map(f => filaAXLSX(f, cols));
  appendSheetXLSX(wb, 'Compras', headersXLSX(cols),
    rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], formatosXLSX(cols),
    totalesXLSX('compras', cols, filasC, R.cache.compras.length));
}

function hojaClientesXLSX(wb) {
  const cols = columnasActivas('clientes');
  if (!cols.length) {
    appendSheetXLSX(wb, 'Clientes', ['Aviso'], [['No hay columnas seleccionadas para Clientes (revisa "Configurar exportaciones").']], [null]);
    return;
  }
  const filasCl = R.cache.clientes.map(c => filaCliente(c));
  const rows = filasCl.map(f => filaAXLSX(f, cols));
  appendSheetXLSX(wb, 'Clientes', headersXLSX(cols),
    rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], formatosXLSX(cols),
    totalesXLSX('clientes', cols, filasCl, filasCl.length));
}

function hojaInventarioXLSX(wb) {
  const cols = columnasActivas('inventario');
  if (!cols.length) {
    appendSheetXLSX(wb, 'Inventario', ['Aviso'], [['No hay columnas seleccionadas para Inventario (revisa "Configurar exportaciones").']], [null]);
    return;
  }
  const prods = (R.cache.productos||[]).filter(p=>p.tipo==='producto'&&p.activo);
  const filasP = prods.map(p => filaProducto(p));
  const rows = filasP.map(f => filaAXLSX(f, cols));
  appendSheetXLSX(wb, 'Inventario', headersXLSX(cols),
    rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], formatosXLSX(cols),
    totalesXLSX('inventario', cols, filasP, filasP.length));
}

function hojaActivosXLSX(wb) {
  const cols = columnasActivas('activos');
  if (!cols.length) {
    appendSheetXLSX(wb, 'Activos Fijos', ['Aviso'], [['No hay columnas seleccionadas para Activos Fijos (revisa "Configurar exportaciones").']], [null]);
    return;
  }
  const filasA = (R.cache.activos||[]).map(a => filaActivoFijo(a));
  const rows = filasA.map(f => filaAXLSX(f, cols));
  appendSheetXLSX(wb, 'Activos Fijos', headersXLSX(cols),
    rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], formatosXLSX(cols),
    totalesXLSX('activos', cols, filasA, filasA.length));
}

function hojaGastosXLSX(wb) {
  const cols = columnasActivas('gastos');
  if (!cols.length) {
    appendSheetXLSX(wb, 'Gastos', ['Aviso'], [['No hay columnas seleccionadas para Gastos (revisa "Configurar exportaciones").']], [null]);
    return;
  }
  const filasG = R.cache.gastos.map(g => filaGasto(g));
  const rows = filasG.map(f => filaAXLSX(f, cols));
  appendSheetXLSX(wb, 'Gastos', headersXLSX(cols),
    rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], formatosXLSX(cols),
    totalesXLSX('gastos', cols, filasG, filasG.length));
}

function hojaSalariosXLSX(wb) {
  const cols = columnasActivas('salarios');
  if (!cols.length) {
    appendSheetXLSX(wb, 'Salarios', ['Aviso'], [['No hay columnas seleccionadas para Salarios (revisa "Configurar exportaciones").']], [null]);
    return;
  }
  const filasS = (R.cache.salarios||[]).map(x => filaSalario(x));
  const rows = filasS.map(f => filaAXLSX(f, cols));
  appendSheetXLSX(wb, 'Salarios', headersXLSX(cols),
    rows.length?rows:[['Sin datos', ...Array(cols.length-1).fill('')]], formatosXLSX(cols),
    totalesXLSX('salarios', cols, filasS, filasS.length));
}

// Historial de pagos de UN cliente (nunca mezcla clientes). `clienteId`
// siempre llega desde el modal de exportación en el caso individual.
function hojaCreditosXLSX(wb, clienteId, clienteNombre) {
  const cols = columnasActivas('creditos');
  const filasCliente = (R.cache.creditosPagos||[])
      .filter(f => !clienteId || f.cliente_id === clienteId)
      // Sin cliente elegido (modo "todos"): se agrupa por cliente
      // dentro del mismo reporte — antes salían revueltos porque venían
      // ordenados solo por número de cuota, sin importar de quién era.
      .sort((a, b) => !clienteId ? (a.cliente||'').localeCompare(b.cliente||'', 'es') : 0);
  const nombreCliente = clienteNombre || filasCliente[0]?.cliente || 'cliente seleccionado';
  if (!cols.length) {
    appendSheetXLSX(wb, 'Créditos', ['Aviso'], [['No hay columnas seleccionadas para Créditos (revisa "Configurar exportaciones").']], [null]);
    return;
  }
  // Modo "todos los clientes": se inserta "▶ NOMBRE" + una fila en
  // blanco antes de las cuotas de cada cliente — Excel gratuito no
  // permite poner negrita/color por fila fácilmente, así que esta es
  // la forma confiable de que la división se note igual.
  let rows;
  if (!clienteId) {
    rows = [];
    let clienteAnterior = null;
    filasCliente.forEach(f => {
      if (f.cliente !== clienteAnterior) {
        if (clienteAnterior !== null) rows.push(Array(cols.length).fill(''));
        const saldoEsteCliente = saldoRestanteCliente(R.cache.creditosPagos, f.cliente_id);
        const filaSeparadora = Array(cols.length).fill('');
        filaSeparadora[0] = `▶ ${f.cliente}`;
        if (cols.length > 1) filaSeparadora[cols.length - 1] = `Saldo: ${fmt(saldoEsteCliente)}`;
        rows.push(filaSeparadora);
        clienteAnterior = f.cliente;
      }
      rows.push(filaAXLSX(filaCreditoPago(f), cols));
    });
  } else {
    // Saldo restante en grande, como primera fila del reporte
    // individual — el dato que más le importa ver al negocio. Solo
    // se agrega si de verdad hay cuotas; si el cliente no tiene
    // ninguna, se deja el mensaje de "sin cuotas" de siempre, sin
    // anteponer nada.
    if (filasCliente.length) {
      const saldoCliente = saldoRestanteCliente(R.cache.creditosPagos, clienteId);
      const filaSaldo = Array(cols.length).fill('');
      filaSaldo[0] = `💰 SALDO RESTANTE: ${fmt(saldoCliente)}`;
      rows = [filaSaldo, Array(cols.length).fill(''), ...filasCliente.map(f => filaAXLSX(filaCreditoPago(f), cols))];
    } else {
      rows = [];
    }
  }
  const filasCr = filasCliente.map(f => filaCreditoPago(f));
  appendSheetXLSX(wb, 'Créditos', headersXLSX(cols),
    rows.length?rows:[[`Sin cuotas para ${nombreCliente}`, ...Array(cols.length-1).fill('')]], formatosXLSX(cols),
    totalesXLSX('creditos', cols, filasCr, filasCr.length));

  // Hoja aparte con los productos financiados de cada crédito incluido
  // — antes solo se veía el monto, nunca qué se compró al crédito.
  const numerosCreditoEnReporte = [...new Set(filasCliente.map(f => f.numero_credito))];
  const detX = filasDetalleFacturas(numerosCreditoEnReporte);
  if (detX.hay) {
    appendSheetXLSX(wb, 'Productos financiados', ['Crédito','Fecha de entrega','Cantidad','Producto','Precio','Subtotal'], detX.filas, [null, null, '#,##0.##', null, '#,##0.00', '#,##0.00']);
  }
}

// Resumen por crédito (todos los clientes) — SOLO para el Reporte
// General, igual que las demás hojas de resumen del negocio.
function hojaCreditosResumenXLSX(wb) {
  const filas = R.cache.creditosResumen || [];
  const headers = ['N° crédito','Cliente','Tipo', `Monto producto/capital (${sym()})`,
    `Total con impuestos e intereses (${sym()})`, `Ganancia estimada (${sym()})`, 'Estado'];
  const rows = filas.map(f => [
    f.numero_credito, f.cliente, f.tipo==='venta'?'Por venta':'Financiero',
    convertirParaMostrar(Number(f.montoProducto||0), R.moneda), convertirParaMostrar(Number(f.totalCuotas||0), R.moneda),
    convertirParaMostrar(Number(f.gananciaEstimada||0), R.moneda), f.estado,
  ]);
  appendSheetXLSX(wb, 'Créditos (resumen)', headers,
    rows.length?rows:[['Sin créditos en este período','','','','','','']],
    [null, null, null, NUM_MONEDA, NUM_MONEDA, NUM_MONEDA, null],
    rows.length ? { sumas:[null,null,null,0,0,0,null], colEtiqueta:0, etiqueta:`TOTALES (${fmtNum(rows.length)} créditos)` } : null);
}

function hojaResumenXLSX(wb) {
  const r = R.cache.resumen || {};
  const cx = (n) => convertirParaMostrar(Number(n||0), R.moneda);
  const headers = ['Concepto', `Monto (${sym()})`];
  const rows = [
    ['Ventas totales', cx(r.ventas)], ['Compras totales', cx(r.compras)],
    ['Total gastos', cx(r.gastos)], ['Ganancia bruta', cx(r.gananciaBruta)],
    ['Otros ingresos', cx(r.otrosIngresos)], ['Otros egresos', cx(r.otrosEgresos)],
    ['Ganancia neta', cx(r.gananciaNeta)], ['Caja disponible', cx(r.capital)],
  ];
  appendSheetXLSX(wb, 'Resumen', headers, rows, [null, NUM_MONEDA]);
}

async function exportarExcel(tipo, clienteId, clienteNombre) {
  if (!window.XLSX) throw new Error('Librería XLSX no disponible');
  const wb = XLSX.utils.book_new();
  const esGeneral = tipo === 'general';

  if (esGeneral) hojaResumenXLSX(wb);
  if (tipo==='ventas'     || esGeneral) hojaVentasXLSX(wb);
  if (tipo==='compras'    || esGeneral) hojaComprasXLSX(wb);
  if (tipo==='clientes'   || esGeneral) hojaClientesXLSX(wb);
  if (tipo==='inventario' || esGeneral) hojaInventarioXLSX(wb);
  if (tipo==='activos') hojaActivosXLSX(wb);
  if (tipo==='gastos'     || esGeneral) hojaGastosXLSX(wb);
  if (tipo==='salarios'   || esGeneral) hojaSalariosXLSX(wb);
  if (tipo==='creditos')  hojaCreditosXLSX(wb, clienteId, clienteNombre);
  if (esGeneral)          hojaCreditosResumenXLSX(wb);
  // Detalle por cliente / producto / mes (hojas nuevas; las de arriba no cambian)
  if ((tipo==='clientes' || tipo==='ventas' || esGeneral) && window.N360ReportesDetalle) {
    N360ReportesDetalle.hojasExcel(wb, ctxDetalle(), tipo);
  }

  // Hoja "Parámetros": con qué datos y filtros se generó este archivo.
  const hp = docHeader(tipo);
  const filasParam = [
    ['Negocio', hp.biz], ['Reporte', esGeneral ? 'General (Completo)' : tituloTipo(tipo)],
    ['Período', hp.periodo], ['Moneda', hp.moneda], ['Generado', hp.ahora],
  ];
  if (tipo === 'creditos') filasParam.push(['Cliente', clienteNombre || 'Todos los clientes con crédito']);
  filasParam.push(['Nota', 'Las filas TOTALES usan SUBTOTAL: al filtrar columnas en Excel suman solo lo visible.']);
  if (tipo==='clientes' || tipo==='ventas' || esGeneral) filasParam.push(['Filtrar por mes', 'Las hojas con fecha traen las columnas Año y Mes: usa el filtro del encabezado para ver un mes, un cliente o un producto.']);
  appendSheetXLSX(wb, 'Parámetros', ['Parámetro', 'Valor'], filasParam, [null, null]);
  wb.Workbook = wb.Workbook || {}; wb.Workbook.CalcPr = { fullCalcOnLoad: true };

  const sufijoCliente = tipo === 'creditos' ? `_${slugify(clienteNombre)}` : '';
  XLSX.writeFile(wb, `negocio360_${tipo}${sufijoCliente}_${todayISO()}.xlsx`);
}

// Datos que usa reportes-detalle.js (las mismas cachés del período; no consulta nada nuevo)
function ctxDetalle() {
  return {
    ventas: R.cache.ventas || [], detalles: R.cache.ventasDetalles || [], clientes: R.cache.clientes || [],
    devPorVenta: R.cache.devPorVenta || {},
    negocio: () => '', conNegocio: false, parse: parseFechaSegura,
    ventasYaPorLinea: true,   // la hoja Ventas de esta página ya trae una fila por producto
    append: appendSheetXLSX, moneda: n => convertirParaMostrar(Number(n || 0), R.moneda), sym: sym(),
    NUM: { MONEDA: NUM_MONEDA, ENTERO: NUM_ENTERO, CANT: NUM_CANT, FECHA: NUM_FECHA },
    fmt, esc, fmtFecha, desde: getDateRange().from, hasta: getDateRange().to,
    exportar: () => exportar('clientes', 'xlsx'),
  };
}

function tituloTipo(tipo) {
  const m = { ventas:'Ventas', compras:'Compras', clientes:'Clientes',
    inventario:'Inventario', activos:'Activos Fijos', gastos:'Gastos', creditos:'Créditos', general:'General (Completo)',
    financiero:'Finanzas' };
  return m[tipo] || tipo;
}

/* ============================================================
   API PÚBLICA — para que Dashboard consuma sin recalcular
   ============================================================ */
window.ReportesAPI = {

  async getResumenEjecutivo(userId) {
    // Devuelve los datos ya calculados para el dashboard
    if (!R.userId) R.userId = userId;
    try {
      await Promise.all([fetchVentas(), fetchCompras(), fetchGastos(), fetchClientes(), fetchProductos()]);
      const ventas  = R.cache.ventas;
      const compras = R.cache.compras;
      const gastos  = R.cache.gastos;
      const vRes    = calcVentasResumen(ventas);
      const totalComp = compras.reduce((s,c)=>s+Number(c.total),0);
      const totalGast = gastos.reduce((s,g)=>s+Number(g.monto),0);
      const capital = await fetchCapital();
      const otros   = await fetchOtrosMovimientos();
      const prods   = (R.cache.productos||[]).filter(p=>p.tipo==='producto'&&p.activo);
      const valorInv= prods.reduce((s,p)=>s+(Number(p.stock_actual||0)*Number(p.costo||0)),0);
      return {
        ventas: vRes.total, ventasCount: vRes.count, gananciaEstimada: vRes.ganancia,
        compras: totalComp, gastos: totalGast, capital, valorInventario: valorInv,
        otrosIngresos: otros.otrosIngresos, otrosEgresos: otros.otrosEgresos,
        gananciaNeta: vRes.ganancia - totalGast + otros.otrosIngresos - otros.otrosEgresos,
        ticketPromedio: vRes.ticket,
      };
    } catch(e) { console.error('ReportesAPI.getResumenEjecutivo:', e); return {}; }
  },

  async getCapital() { return fetchCapital(); },

  // Para que el dashboard llame una sola función
  async getKPIsDashboard(userId) {
    return this.getResumenEjecutivo(userId);
  },
};

/* ============================================================
   INIT PRINCIPAL
   ============================================================ */
// El botón "REPORTE GENERAL" solo se habilita si el grupo tiene más
// de una cuenta (Central + al menos 1 sucursal/bodega) — si solo
// existe la Central, no hay nada que combinar, así que se queda
// deshabilitado.
async function activarBotonReporteGeneralSiAplica() {
  const btn = document.getElementById('btnReporteGeneral');
  if (!btn) return;
  try {
    const { data, error } = await sb.rpc('contar_grupo');
    if (error) throw error;
    if ((data || 1) > 1) {
      btn.disabled = false;
      btn.style.opacity = '';
      btn.style.cursor = '';
      btn.title = 'Ver el reporte combinado de toda tu Central, sucursales y bodegas';
    } else {
      btn.title = 'Solo existe tu cuenta Central — crea una sucursal o bodega para habilitar este reporte combinado';
    }
  } catch (e) {
    console.warn('activarBotonReporteGeneralSiAplica:', e);
    // Ante cualquier duda, se deja deshabilitado (nunca se arriesga a
    // mostrar un reporte combinado incompleto o roto).
  }
}
// "REPORTE UNIFICADO": solo aparece si esta cuenta pertenece a un grupo unificado
// (varios negocios del mismo dueño, configurado por el administrador del sistema).
async function activarBotonReporteUnificadoSiAplica() {
  const btn = document.getElementById('btnReporteUnificado');
  if (!btn) return;
  try {
    const { data, error } = await sb.rpc('grupo_unificado_info');
    if (error || !data) return;
    const nombres = (data.negocios || []).map(n => n.etiqueta).filter(Boolean);
    btn.title = 'Reporte de ' + (nombres.length ? nombres.join(' + ') : 'todos tus negocios') + ' juntos';
    btn.style.display = '';
  } catch (e) { console.warn('activarBotonReporteUnificadoSiAplica:', e); }
}
function irAReporteGeneral() {
  window.location.href = 'general.html';
}

async function initReportes() {
  // Tema
  applyTheme(localStorage.getItem('n360_theme')||'light');

  // Fecha header
  const fechaEl = document.getElementById('header-fecha');
  if (fechaEl) fechaEl.textContent = new Date().toLocaleDateString('es-NI',{day:'numeric',month:'long',year:'numeric'});

  // Período info inicial
  actualizarPeriodoInfo();

  try {
    const { data:{user}, error } = await sb.auth.getUser();
    if (error||!user) { window.location.href = 'login.html'; return; }

    R.userId    = user.id;
    try { window.N360Unidades?.cargarPersonalizadas(sb, user.id); } catch (_) {}
    try { window.N360Export?.init(sb, user.id); } catch (_) {}
    R.userEmail = user.email;
    if (user.email) checkAdminAccess(user.email);

    activarBotonReporteGeneralSiAplica();
    activarBotonReporteUnificadoSiAplica();

    await loadEmpresaConfig(user.id);
    const profile = await loadUserProfile(user.id);
    if (profile) renderUserInfo(profile, user.email);
    else {
      document.getElementById('header-name').textContent   = user.email?.split('@')[0]||'Usuario';
      document.getElementById('header-avatar').textContent = (user.email||'U')[0].toUpperCase();
    }

    document.getElementById('loader').classList.add('hidden');
    document.getElementById('app').style.display = 'flex';

    // Cargar tab inicial (Resumen Ejecutivo)
    await loadEjecutivo();

    // Verificar si hay parámetro en URL para abrir tab específico
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('type');
    if (params.get('tab') === 'anulaciones') switchTab('anulaciones');
    else if (tabParam) {
      const tabMap = { diario:'ejecutivo', mensual:'ejecutivo', anual:'ejecutivo', comparativo:'financiero' };
      switchTab(tabMap[tabParam]||'ejecutivo');
    }

    if (window.Negocio360Tutorial) {
      const pasosReportes = [
        { icono: '📈', titulo: 'Bienvenido a Reportes', texto: 'Aquí ves el desempeño real de tu negocio -- ventas, ganancias, gastos, todo resumido y comparado por período.' },
        { icono: '📅', titulo: 'Elige tu período', texto: 'Puedes ver reportes diarios, mensuales o anuales, y comparar un período contra otro para ver si vas mejorando.' },
        { icono: '📄', titulo: 'Exporta cuando quieras', texto: 'Cualquier reporte lo puedes descargar en PDF, listo para imprimir o enviar a tu contador.' },
      ];
      Negocio360Tutorial.verificarYMostrar('reportes', pasosReportes);
      Negocio360Tutorial.agregarBotonAyuda('reportes', pasosReportes);
    }

  } catch(err) {
    console.error('initReportes:', err);
    document.getElementById('loader').classList.add('hidden');
    document.getElementById('app').style.display = 'flex';
  }
}

/* ============================================================
   AUTH LISTENER
   ============================================================ */
sb.auth.onAuthStateChange(event => {
  if (event==='SIGNED_OUT') window.location.href = 'login.html';
});

/* ============================================================
   ARRANQUE
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  initReportes();
  if (window.lucide) lucide.createIcons();
});


/* ============================================================
   MODAL DE MONEDA DE VISUALIZACION -- agregado para que este
   modulo tambien pueda ver todo en otra moneda (nunca toca los
   datos reales, solo como se muestran).
   ============================================================ */
function abrirModalMonedaVis() {
  const oficial = R.moneda || 'NIO';
  document.getElementById('mv-moneda-oficial').textContent = oficial;
  document.getElementById('mv-select-moneda').value = monedaVisualizacionActiva() || '';
  document.getElementById('mv-tasa').value = tasaVisualizacionActiva() || '';
  document.getElementById('mv-error').textContent = '';
  onCambiarSelectMonedaVis();
  document.getElementById('modal-moneda-vis').style.display = 'flex';
}
function onCambiarSelectMonedaVis() {
  const oficial = R.moneda || 'NIO';
  const elegida = document.getElementById('mv-select-moneda').value;
  document.getElementById('mv-wrap-tasa').style.display = (elegida && elegida !== oficial) ? '' : 'none';
}
function guardarMonedaVis() {
  const oficial = R.moneda || 'NIO';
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
  let intentos = 0;
  const intervalo = setInterval(() => {
    intentos++;
    if (R.empresaConfig || intentos >= 30) {
      clearInterval(intervalo);
      const btn = document.getElementById('btn-moneda-vis-texto');
      if (btn) btn.textContent = monedaParaMostrar(R.empresaConfig?.moneda);
    }
  }, 100);
});
