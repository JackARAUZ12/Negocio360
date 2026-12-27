/* =====================================================
   COMPRAS.JS — NEGOCIO360
   Módulo de abastecimiento de inventario.
   Versión: 1.1 — Producción

   ARQUITECTURA:
     Compras → Productos (actualiza stock_actual)
     Compras → Caja     (registra movimiento EGRESO tipo COMPRA)
     Productos → Dashboard  (Dashboard lee de Productos)
     Caja      → Dashboard  (Dashboard lee de Caja)
     Compras NUNCA modifica Dashboard directamente.
===================================================== */

'use strict';

/* =====================================================
   SUPABASE CLIENT
   Reutiliza la misma URL/KEY que caja.js y productos.js
===================================================== */
const SUPABASE_URL = 'https://zvlincmqmmoclqhykejv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
const sbClient     = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Se declaran aquí arriba (no donde se usan más abajo) para que
// nunca queden en "zona muerta temporal" si algo fallara antes.
let _bancosCacheCompra = null;
let _bancoElegidoIdCompra = null;
let _montoBancoConvertidoCompra = null;
let compraToCompletar = null;
let _bancoElegidoIdCompletar = null;
let _montoBancoConvertidoCompletar = null;

/* =====================================================
   ESTADO GLOBAL
===================================================== */
let STATE = {
  userId:        null,
  userEmail:     null,
  empresaConfig: {},
  currentUser:   {},

  // Órdenes de Compra
  modoOrden:            false, // true = se está armando una Orden, no una Compra real
  ordenConvirtiendoId:  null,  // id de la orden que se está convirtiendo en compra real
  cajaChicaAbiertaHoy:  false,
  ordenesCompra:        [],

  // Datos
  compras:       [],
  proveedores:   [],
  productos:     [],       // solo tipo=producto y activo=true
  metodosPago:   [],

  // Filtros tabla
  comprasPage:    1,
  comprasPerPage: 15,
  comprasFiltro:  'mes',   // hoy | semana | mes | año | custom
  comprasSearch:  '',
  comprasDateFrom:'',
  comprasDateTo:  '',
  comprasTotal:   0,
  filtroProveedor:'',
  filtroEstado:   '',

  // Nueva compra — carrito
  carrito:       [],       // [{producto, cantidad, costoUnitario, descuento, ivaPorc, ivaMonto, subtotal}]
  proveedorSeleccionado: null,
  ivaActivo:     false,
  ivaPorcentaje: 15,
  metodoPagoSeleccionado: null,
  estadoCompra:  'completada',
  observacionesCompra: '',
  pasoActual:    1,        // 1-7

  // Sección activa (tab)
  seccionActiva: 'compras', // compras | proveedores

  // Vista proveedor
  proveedoresPage:    1,
  proveedoresPerPage: 20,
  proveedoresSearch:  '',
};

/* =====================================================
   HELPERS: FECHA
   FIX CRÍTICO DE ZONA HORARIA: toISOString() da la fecha en UTC;
   en Nicaragua (UTC-6) eso adelanta el "día" a las 6 PM hora local.
===================================================== */
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function todayISO() { return ymd(new Date()); }
function startOfMonthISO() {
  const _pm = window.N360PeriodoMes && N360PeriodoMes.inicioISO(); if (_pm) return _pm;   // día de cierre del negocio (opcional)
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;
}
function startOfWeekISO() {
  const d   = new Date();
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  return ymd(d);
}
function startOfYearISO() { return `${new Date().getFullYear()}-01-01`; }

function getFilterDates(filter, from, to) {
  const today = todayISO();
  switch (filter) {
    case 'hoy':    return { from: today,             to: today };
    case 'semana': return { from: startOfWeekISO(),  to: today };
    // Mes y Año llegan hasta el último día del periodo: si algo se registró con una fecha
    // más adelante (por error o a propósito), igual se ve en la lista.
    case 'mes':    { const d = new Date(); const fin = new Date(d.getFullYear(), d.getMonth() + 1, 0);
                     return { from: startOfMonthISO(), to: `${fin.getFullYear()}-${String(fin.getMonth()+1).padStart(2,'0')}-${String(fin.getDate()).padStart(2,'0')}` }; }
    case 'año':    return { from: startOfYearISO(),  to: `${new Date().getFullYear()}-12-31` };
    case 'custom': return { from: from || today,     to: to || today };
    default:       return { from: startOfMonthISO(), to: today };
  }
}

/* =====================================================
   HELPERS: FORMATO
===================================================== */
function sym() { return monedaParaMostrar(STATE.empresaConfig?.moneda); }

function fmt(amount) {
  if (amount === null || amount === undefined) return `${sym()} —`;
  return `${sym()} ${convertirParaMostrar(amount, STATE.empresaConfig?.moneda).toLocaleString('es-NI', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  })}`;
}

function fmtShort(amount) {
  const n = Number(amount || 0);
  const s = sym();
  if (n >= 1_000_000) return `${s}${(n/1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `${s}${(n/1_000).toFixed(1)}k`;
  return `${s}${n.toLocaleString('es-NI', { minimumFractionDigits: 0 })}`;
}

function fmtDate(isoDate) {
  if (!isoDate) return '—';
  const d = new Date(isoDate + 'T12:00:00');
  return d.toLocaleDateString('es-NI', { day:'2-digit', month:'short', year:'numeric' });
}

function fmtNum(val) {
  if (val === null || val === undefined) return '—';
  return Number(val).toLocaleString('es-NI', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* =====================================================
   THEME
===================================================== */
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('n360_theme', theme);
  const sun  = document.getElementById('icon-sun');
  const moon = document.getElementById('icon-moon');
  if (sun)  sun.style.display  = theme === 'dark'  ? 'block' : 'none';
  if (moon) moon.style.display = theme === 'light' ? 'block' : 'none';
}
function toggleTheme() {
  const curr = document.documentElement.getAttribute('data-theme');
  applyTheme(curr === 'dark' ? 'light' : 'dark');
}

/* =====================================================
   SIDEBAR — Escritorio (colapsar) y Móvil (overlay deslizante)
===================================================== */
let sidebarCollapsed = false;

function isMobileViewport() {
  return window.innerWidth <= 768;
}

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('mobile-overlay');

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
    document.getElementById('main').classList.toggle('sidebar-collapsed', sidebarCollapsed);
  }
}

function closeMobileSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('mobile-overlay');
  if (sidebar) sidebar.classList.remove('mobile-open');
  if (overlay) overlay.classList.remove('show');
  document.body.style.overflow = '';
}

// Cierra el sidebar móvil automáticamente al navegar o al redimensionar a escritorio
window.addEventListener('resize', () => {
  if (!isMobileViewport()) closeMobileSidebar();
});

function navigate(url) {
  closeMobileSidebar();
  window.location.href = url;
}

/* =====================================================
   EMPRESA CONFIG
===================================================== */
async function loadEmpresaConfig(userId) {
  try {
    const { data } = await sbClient
      .from('configuracion_empresa')
      .select('*')
      .eq('auth_user_id', userId)
      .maybeSingle();
    if (data) {
      STATE.empresaConfig = data;
      // El nombre del negocio se define en personalizacion.html como "nombre_comercial"
      const bizName = data.nombre_comercial || data.nombre_negocio || data.nombre || 'Mi negocio';
      const logoText = document.getElementById('sidebar-logo-text');
      if (logoText) logoText.textContent = bizName;
      if (data.color_principal) {
        document.documentElement.style.setProperty('--accent', data.color_principal);
        document.documentElement.style.setProperty('--accent-soft', data.color_principal + '22');
        document.documentElement.style.setProperty('--border-focus', data.color_principal);
      } else if (data.color_primario) {
        document.documentElement.style.setProperty('--accent', data.color_primario);
        document.documentElement.style.setProperty('--accent-soft', data.color_primario + '22');
        document.documentElement.style.setProperty('--border-focus', data.color_primario);
      }
      if (data.logo_principal_url || data.logo_url) {
        const logoIcon = document.querySelector('.logo-icon');
        if (logoIcon) logoIcon.innerHTML = `<img src="${data.logo_principal_url || data.logo_url}" style="width:28px;height:28px;object-fit:contain;border-radius:6px" alt="logo">`;
      }
    }
  } catch(e) { console.warn('loadEmpresaConfig:', e); }
}

async function loadUserProfile(userId) {
  try {
    const { data } = await sbClient
      .from('usuarios')
      .select('*')
      .eq('auth_user_id', userId)
      .maybeSingle();
    return data;
  } catch(e) { return null; }
}

function renderUserInfo(user, email) {
  if (!user) return;
  STATE.currentUser = user;
  const nombre   = user.nombre   || email?.split('@')[0] || 'Usuario';
  const apellido = user.apellido || '';
  // Prioridad: nombre elegido en personalizacion.html (nombre_comercial)
  const bizName  = STATE.empresaConfig?.nombre_comercial || STATE.empresaConfig?.nombre_negocio || user.nombre_negocio || 'Mi negocio';
  const plan     = user.plan || 'Gratuito';
  const initials = ((nombre[0]||'') + (apellido[0]||'')).toUpperCase();

  const hName   = document.getElementById('header-name');
  const hBiz    = document.getElementById('header-biz');
  const hAvatar = document.getElementById('header-avatar');
  const hPlan   = document.getElementById('plan-text');
  const greet   = document.getElementById('greeting-text');
  const sideLogoText = document.getElementById('sidebar-logo-text');

  if (hName)   hName.textContent   = `${nombre} ${apellido}`.trim();
  if (hBiz)    hBiz.textContent    = bizName;
  if (hAvatar) hAvatar.textContent = initials || nombre[0]?.toUpperCase() || 'U';
  if (hPlan)   hPlan.textContent   = plan.charAt(0).toUpperCase() + plan.slice(1);
  if (sideLogoText) sideLogoText.textContent = bizName;

  const hour = new Date().getHours();
  const g = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';
  if (greet) greet.textContent = `${g}, ${nombre}`;
}

async function checkAdminAccess(email) {
  try {
    const { data } = await sbClient
      .from('administradores')
      .select('email, activo')
      .eq('email', email)
      .eq('activo', true)
      .maybeSingle();
    if (data) {
      const el = document.getElementById('nav-admin');
      if (el) el.style.display = 'flex';
    }
  } catch(e) {}
}

/* =====================================================
   CARGAR MÉTODOS DE PAGO (desde tabla caja)
===================================================== */
async function loadMetodosPago() {
  try {
    const { data } = await sbClient
      .from('metodos_pago')
      .select('id, nombre, activo, es_default')
      .eq('auth_user_id', STATE.userId)
      .eq('activo', true)
      .order('orden');
    // Un método llamado "Crédito"/"Fiado" NO es una forma de pagar: si se usaba aquí, la compra quedaba como pagada
    // y salía el dinero de Caja aunque se debiera. Las compras al crédito van en Cuentas por pagar.
    STATE.metodosCreditoOcultos = (data || []).filter(m => esMetodoCreditoCompra(m.nombre)).length;
    STATE.metodosPago = (data || []).filter(m => !esMetodoCreditoCompra(m.nombre));
    populateMetodosSelect();
  } catch(e) {
    console.warn('loadMetodosPago:', e);
    STATE.metodosPago = [{ id: null, nombre: 'Efectivo', es_default: true }];
    populateMetodosSelect();
  }
}

function esMetodoCreditoCompra(nombre) { return /cr[eé]dito|fiado/i.test(String(nombre || '')); }
// Aviso junto a "Método de pago": dónde se registra una compra al crédito
function avisoCompraCredito(sel) {
  if (!sel || !sel.parentElement || sel.parentElement.querySelector('.n360-aviso-credito')) return;
  const p = document.createElement('p');
  p.className = 'n360-aviso-credito';
  p.style.cssText = 'font-size:12px;color:var(--text-muted);margin:6px 0 0';
  p.innerHTML = sel.id === 'cd-metodo-pago'
    ? '¿Te lo dieron <b>al crédito</b>? Regístralo en <a href="cuentas-por-pagar.html" style="color:var(--accent)">Cuentas por pagar</a> → <b>Cuenta directa</b>: queda la deuda sin sacar dinero de Caja.'
    : '¿Te lo dieron <b>al crédito</b>? Elige arriba <b>📅 Al crédito</b>: entra al inventario y queda la deuda en Cuentas por pagar, sin sacar dinero de Caja.';
  sel.insertAdjacentElement('afterend', p);
}

function populateMetodosSelect() {
  const metodos = STATE.metodosPago.length
    ? STATE.metodosPago
    : [{ id: null, nombre: 'Efectivo', es_default: true }];
  const opciones = metodos.map(m =>
    `<option value="${m.id || ''}" data-nombre="${escHtml(m.nombre)}">${escHtml(m.nombre)}</option>`
  ).join('');
  const def = metodos.find(m => m.es_default);

  // Se llenan ambos selects (el del wizard normal y el del formulario
  // rápido de "Producto nuevo"); si alguno no existe en el DOM, se ignora.
  ['nc-metodo-pago', 'pn-metodo-pago', 'cd-metodo-pago'].forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = opciones;
    if (def) sel.value = def.id || '';
    avisoCompraCredito(sel);
  });
}

/* =====================================================
   CARGAR PRODUCTOS (solo tipo=producto para búsqueda)
===================================================== */
async function loadProductosDisponibles() {
  try {
    const { data } = await N360Leer.todo(() => sbClient
      .from('productos')
      .select('*')
      .eq('auth_user_id', STATE.userId)
      .eq('tipo', 'producto')  // ← SOLO productos, nunca servicios
      .eq('activo', true)
      .order('nombre'), 'productos');
    STATE.productos = data || [];
    // Escala de costos (opcional por producto): si falla, todo sigue con costo fijo.
    STATE.escalasCosto = {};
    try {
      const { data: ec } = await sbClient.from('costos_escala').select('id, producto_id, nombre, costo, orden')
        .eq('auth_user_id', STATE.userId).order('orden');
      (ec || []).forEach(e => { (STATE.escalasCosto[e.producto_id] = STATE.escalasCosto[e.producto_id] || []).push(e); });
    } catch (_) {}
    try { await window.N360Unidades?.cargarPersonalizadas(sbClient, STATE.userId); } catch (_) {}
  } catch(e) { console.warn('loadProductosDisponibles:', e); }
}

/* =====================================================
   KPI CARDS — Compras del mes
===================================================== */
async function loadKPIs() {
  const { from, to } = getFilterDates('mes', '', '');
  try {
    const { data } = await N360Leer.todo(() => sbClient
      .from('compras')
      .select('total, estado, fecha, id')
      .eq('auth_user_id', STATE.userId)
      .gte('fecha', from)
      .lte('fecha', to), 'compras');

    const todas    = data || [];
    const activas  = todas.filter(c => c.estado !== 'anulada');
    const hoy      = todayISO();
    const deHoy    = activas.filter(c => c.fecha === hoy);

    const totalMes = activas.reduce((s, c) => s + Number(c.total), 0);
    const totalHoy = deHoy.reduce((s, c) => s + Number(c.total), 0);

    // Valor inventario actual
    const { data: prods } = await N360Leer.todo(() => sbClient
      .from('productos')
      .select('stock_actual, costo')
      .eq('auth_user_id', STATE.userId)
      .eq('tipo', 'producto')
      .eq('activo', true), 'productos');

    const valorInventario = (prods || []).reduce(
      (s, p) => s + (Number(p.stock_actual || 0) * Number(p.costo || 0)), 0
    );

    // Proveedores activos
    const { count: provCount } = await sbClient
      .from('proveedores')
      .select('id', { count: 'exact', head: true })
      .eq('auth_user_id', STATE.userId)
      .eq('activo', true);

    // Unidades ingresadas este mes
    // Solo los detalles de compras activas del mes (se leen solo esos, por lotes)
    const compraIdsActivas = new Set(activas.map(c => c.id));
    const { data: detalles } = await N360Leer.porIds([...compraIdsActivas], ch => sbClient
      .from('detalle_compras')
      .select('cantidad, compra_id')
      .eq('auth_user_id', STATE.userId)
      .in('compra_id', ch), 'detalle de compras');
    const unidadesMes = (detalles || [])
      .filter(d => compraIdsActivas.has(d.compra_id))
      .reduce((s, d) => s + Number(d.cantidad), 0);

    setKPI('kpi-hoy',        fmt(totalHoy),         `${deHoy.length} compra${deHoy.length !== 1 ? 's' : ''}`);
    setKPI('kpi-mes',        fmt(totalMes),         `${activas.length} compra${activas.length !== 1 ? 's' : ''}`);
    setKPI('kpi-cantidad',   activas.length.toString(),  `${todas.filter(c=>c.estado==='anulada').length} anuladas`);
    setKPI('kpi-unidades',   fmtNum(unidadesMes),        'unidades ingresadas');
    setKPI('kpi-inventario', fmt(valorInventario),  'valor en stock');
    setKPI('kpi-proveedores', (provCount || 0).toString(), 'activos');

  } catch(e) { console.warn('loadKPIs:', e); }
}

function setKPI(id, valor, delta) {
  const el = document.getElementById(id);
  if (el) el.textContent = valor;
  const del = document.getElementById(id + '-delta');
  if (del) del.textContent = delta;
}

/* =====================================================
   CARGAR COMPRAS (tabla principal)
===================================================== */
async function loadCompras() {
  const { from, to } = getFilterDates(
    STATE.comprasFiltro, STATE.comprasDateFrom, STATE.comprasDateTo
  );

  try {
    let query = sbClient
      .from('compras')
      .select('*', { count: 'exact' })
      .eq('auth_user_id', STATE.userId)
      .gte('fecha', from)
      .lte('fecha', to)
      .order('fecha', { ascending: false })
      .order('created_at', { ascending: false });

    if (STATE.comprasSearch.trim()) {
      query = query.or(
        `numero.ilike.%${STATE.comprasSearch.trim()}%,proveedor_nombre.ilike.%${STATE.comprasSearch.trim()}%`
      );
    }
    if (STATE.filtroProveedor) {
      query = query.eq('proveedor_id', STATE.filtroProveedor);
    }
    if (STATE.filtroEstado) {
      query = query.eq('estado', STATE.filtroEstado);
    }

    const fromRange = (STATE.comprasPage - 1) * STATE.comprasPerPage;
    const toRange   = fromRange + STATE.comprasPerPage - 1;
    query = query.range(fromRange, toRange);

    const { data, count, error } = await query;
    if (error) throw error;

    STATE.compras      = data || [];
    STATE.comprasTotal = count || 0;

    // Compras a crédito (con cuenta por pagar viva): se pagan desde Cuentas por pagar,
    // nunca con el botón "Completar" (antes se descontaban dos veces de Caja).
    STATE.comprasConCxp = new Set();
    const idsPend = STATE.compras.filter(c => c.estado === 'pendiente').map(c => c.id);
    if (idsPend.length) {
      const { data: cx } = await sbClient.from('cuentas_por_pagar').select('compra_id')
        .eq('auth_user_id', STATE.userId).neq('estado', 'anulado').in('compra_id', idsPend);
      (cx || []).forEach(x => STATE.comprasConCxp.add(x.compra_id));
    }

    renderCompras();
    renderPaginacionCompras();
  } catch(e) {
    console.warn('loadCompras:', e);
    const tbody = document.getElementById('compras-tbody');
    if (tbody) tbody.innerHTML = `<tr><td colspan="10" class="empty-cell">Error al cargar compras. Intenta de nuevo.</td></tr>`;
  }
}

function renderCompras() {
  const tbody = document.getElementById('compras-tbody');
  if (!tbody) return;

  if (!STATE.compras.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" class="empty-cell">
          <div class="empty-state-mini">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="opacity:0.3"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
            <p>Sin compras en este período</p>
            <button class="btn-primary" onclick="abrirNuevaCompra()" style="margin-top:8px">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Nueva Compra
            </button>
          </div>
        </td>
      </tr>`;
    return;
  }

  tbody.innerHTML = STATE.compras.map(c => {
    const estadoBadge = {
      completada: '<span class="status-badge badge-completada">Completada</span>',
      pendiente:  '<span class="status-badge badge-pendiente">Pendiente</span>',
      anulada:    '<span class="status-badge badge-anulada">Anulada</span>',
    }[c.estado] || c.estado;

    return `
    <tr class="compra-row ${c.estado === 'anulada' ? 'row-anulada' : ''}">
      <td><span class="numero-badge">${escHtml(c.numero)}</span></td>
      <td class="td-fecha">${fmtDate(c.fecha)}${c.fecha > todayISO() ? '<div style="font-size:10.5px;font-weight:700;color:#b45309" title="La fecha de esta compra es posterior a hoy. Revisa si es correcta.">📅 Fecha futura</div>' : ''}</td>
      <td>${escHtml(c.proveedor_nombre || '—')}</td>
      <td>
        <button class="btn-ghost btn-sm" onclick="verDetalleCompra('${c.id}')"
          style="font-size:12px;padding:4px 8px;color:var(--accent)">
          Ver detalle
        </button>
      </td>
      <td class="td-right">—</td>
      <td class="td-right td-money">${fmt(c.total)}</td>
      <td>${escHtml(c.metodo_pago_nombre || '—')}</td>
      <td>${estadoBadge}</td>
      <td style="font-size:12px;color:var(--text-muted)">${escHtml(c.usuario_nombre || '—')}</td>
      <td class="td-actions">
        <button class="btn-icon" onclick="verDetalleCompra('${c.id}')" title="Ver detalle">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
        </button>
        ${c.estado === 'pendiente' && !(STATE.comprasConCxp && STATE.comprasConCxp.has(c.id)) ? `
        <button class="btn-icon" style="color:var(--success)" onclick="abrirCompletarCompra('${c.id}')" title="Completar — ya se pagó, descontar de Caja">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
        </button>` : ''}
        ${c.estado !== 'anulada' ? `
        <button class="btn-icon btn-icon-danger" onclick="confirmarAnularCompra('${c.id}')" title="Anular">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>` : '<span class="anulado-label">Anulada</span>'}
      </td>
    </tr>`;
  }).join('');

  // Cargar unidades en cada fila de forma asíncrona
  STATE.compras.forEach(c => cargarUnidadesCompra(c.id));
}

async function cargarUnidadesCompra(compraId) {
  try {
    const { data } = await sbClient
      .from('detalle_compras')
      .select('cantidad')
      .eq('compra_id', compraId);
    const unidades = (data || []).reduce((s, d) => s + Number(d.cantidad), 0);
    // Buscar la fila y actualizar la celda de unidades
    const rows = document.querySelectorAll('#compras-tbody tr.compra-row');
    rows.forEach(row => {
      const btn = row.querySelector(`button[onclick*="${compraId}"]`);
      if (btn) {
        const td = row.cells[4];
        if (td) td.textContent = fmtNum(unidades);
      }
    });
  } catch(e) {}
}

function renderPaginacionCompras() {
  const totalPages = Math.ceil(STATE.comprasTotal / STATE.comprasPerPage);
  const info       = document.getElementById('paginacion-info');
  if (info) {
    const from = Math.min((STATE.comprasPage - 1) * STATE.comprasPerPage + 1, STATE.comprasTotal);
    const to   = Math.min(STATE.comprasPage * STATE.comprasPerPage, STATE.comprasTotal);
    info.textContent = STATE.comprasTotal > 0 ? `Mostrando ${from}–${to} de ${STATE.comprasTotal}` : 'Sin resultados';
  }
  const prev = document.getElementById('btn-pag-prev');
  const next = document.getElementById('btn-pag-next');
  if (prev) prev.disabled = STATE.comprasPage <= 1;
  if (next) next.disabled = STATE.comprasPage >= totalPages;
}

/* =====================================================
   FILTROS
===================================================== */
function setFiltro(filtro) {
  STATE.comprasFiltro = filtro;
  STATE.comprasPage   = 1;
  document.querySelectorAll('.filter-btn[data-filtro]').forEach(b => {
    b.classList.toggle('active', b.dataset.filtro === filtro);
  });
  const cd = document.getElementById('custom-dates');
  if (cd) cd.style.display = filtro === 'custom' ? 'flex' : 'none';
  loadCompras();
}

function buscarCompras() {
  STATE.comprasSearch = document.getElementById('compras-search')?.value || '';
  STATE.comprasPage   = 1;
  loadCompras();
}

function paginaAnterior() {
  if (STATE.comprasPage > 1) { STATE.comprasPage--; loadCompras(); }
}

function paginaSiguiente() {
  const total = Math.ceil(STATE.comprasTotal / STATE.comprasPerPage);
  if (STATE.comprasPage < total) { STATE.comprasPage++; loadCompras(); }
}

/* =====================================================
   DETALLE DE COMPRA
===================================================== */
async function verDetalleCompra(compraId) {
  try {
    const compra = STATE.compras.find(c => c.id === compraId);
    if (!compra) return;

    const { data: lineas } = await sbClient
      .from('detalle_compras')
      .select('*')
      .eq('compra_id', compraId);

    const estadoColor = {
      completada: 'var(--success)', pendiente: 'var(--warning)', anulada: 'var(--danger)',
    }[compra.estado] || 'var(--text-muted)';

    const lineasHtml = (lineas || []).map(l => `
      <tr>
        <td>${escHtml(l.producto_nombre)}</td>
        <td style="font-family:var(--font-mono);font-size:12px;color:var(--text-muted)">${escHtml(l.producto_sku||'—')}</td>
        <td class="td-right">${fmtNum(l.cantidad)}${l.cantidad_comprada ? `<div style="font-size:11px;color:var(--text-muted)">(${fmtNum(l.cantidad_comprada)} ${escHtml(nombreU(l.unidad_compra_codigo, Number(l.cantidad_comprada) !== 1) || 'u. de compra')})</div>` : ''}</td>
        <td class="td-right">${fmt(l.costo_unitario)}</td>
        <td class="td-right">${l.descuento > 0 ? fmt(l.descuento) : '—'}</td>
        <td class="td-right">${l.iva_porcentaje > 0 ? l.iva_porcentaje+'%' : '—'}</td>
        <td class="td-right td-money">${fmt(l.subtotal)}</td>
      </tr>
    `).join('');

    document.getElementById('detalle-content').innerHTML = `
      <div class="detalle-grid">
        <div class="detalle-fila">
          <span class="detalle-label">Número</span>
          <span class="detalle-valor numero-badge">${escHtml(compra.numero)}</span>
        </div>
        <div class="detalle-fila">
          <span class="detalle-label">Fecha</span>
          <span class="detalle-valor">${fmtDate(compra.fecha)}</span>
        </div>
        <div class="detalle-fila">
          <span class="detalle-label">Proveedor</span>
          <span class="detalle-valor">${escHtml(compra.proveedor_nombre || '—')}</span>
        </div>
        <div class="detalle-fila">
          <span class="detalle-label">Método de pago</span>
          <span class="detalle-valor">${escHtml(compra.metodo_pago_nombre)}</span>
        </div>
        <div class="detalle-fila">
          <span class="detalle-label">Estado</span>
          <span class="detalle-valor" style="color:${estadoColor};font-weight:700">${compra.estado.charAt(0).toUpperCase()+compra.estado.slice(1)}</span>
        </div>
        <div class="detalle-fila">
          <span class="detalle-label">Usuario</span>
          <span class="detalle-valor">${escHtml(compra.usuario_nombre || '—')}</span>
        </div>
        ${compra.observaciones ? `
        <div class="detalle-fila full">
          <span class="detalle-label">Observaciones</span>
          <span class="detalle-valor">${escHtml(compra.observaciones)}</span>
        </div>` : ''}
      </div>

      ${compra.es_directa ? `
      <div class="detalle-grid" style="margin-top:4px">
        <div class="detalle-fila full">
          <span class="detalle-label">📄 Compra directa — ¿de qué es?</span>
          <span class="detalle-valor">${escHtml(compra.concepto || '—')}</span>
        </div>
      </div>
      ` : `
      <div style="margin:16px 0 8px;font-size:12px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em">Productos</div>
      <div style="overflow-x:auto">
        <table style="width:100%;border-collapse:collapse;font-size:13px">
          <thead>
            <tr>
              ${['Producto','SKU','Cantidad','Costo unit.','Descuento','IVA','Subtotal'].map(h =>
                `<th style="padding:8px 10px;text-align:${h==='Producto'||h==='SKU'?'left':'right'};font-size:11px;color:var(--text-muted);border-bottom:1px solid var(--border);font-weight:700;text-transform:uppercase;letter-spacing:.06em">${h}</th>`
              ).join('')}
            </tr>
          </thead>
          <tbody>
            ${lineasHtml || '<tr><td colspan="7" style="text-align:center;padding:16px;color:var(--text-muted)">Sin líneas</td></tr>'}
          </tbody>
        </table>
      </div>
      `}

      <div style="margin-top:16px;border-top:1px solid var(--border);padding-top:14px">
        <div style="display:flex;flex-direction:column;gap:6px;max-width:280px;margin-left:auto">
          <div style="display:flex;justify-content:space-between;font-size:13px">
            <span style="color:var(--text-secondary)">Subtotal</span>
            <span>${fmt(compra.subtotal)}</span>
          </div>
          ${Number(compra.descuento_total) > 0 ? `
          <div style="display:flex;justify-content:space-between;font-size:13px">
            <span style="color:var(--text-secondary)">Descuento</span>
            <span style="color:var(--danger)">-${fmt(compra.descuento_total)}</span>
          </div>` : ''}
          ${Number(compra.iva_monto) > 0 ? `
          <div style="display:flex;justify-content:space-between;font-size:13px">
            <span style="color:var(--text-secondary)">IVA (${compra.iva_porcentaje}%)</span>
            <span>${fmt(compra.iva_monto)}</span>
          </div>` : ''}
          <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;border-top:1px solid var(--border);padding-top:8px;margin-top:2px">
            <span>Total</span>
            <span style="color:var(--accent)">${fmt(compra.total)}</span>
          </div>
        </div>
      </div>
    `;

    openModal('modal-detalle');
  } catch(e) {
    showToast('Error al cargar detalle', 'error');
  }
}

/* =====================================================
   NUEVA COMPRA — MODAL MULTI-PASO
===================================================== */
function mostrarSeccionOrdenes() {
  document.getElementById('seccion-compras').style.display = 'none';
  document.getElementById('seccion-ordenes').style.display = '';
  cargarOrdenesCompra();
}
function mostrarSeccionCompras() {
  document.getElementById('seccion-ordenes').style.display = 'none';
  document.getElementById('seccion-compras').style.display = '';
}

/* =====================================================
   PERSONALIZAR DOCUMENTOS — compartido con Reportes, propio de su
   tabla (configuracion_documentos), independiente de Perfil.
===================================================== */
STATE.configDocumentos = null;

async function cargarConfigDocumentos() {
  try {
    const { data } = await sbClient.from('configuracion_documentos').select('*').eq('auth_user_id', STATE.userId).maybeSingle();
    STATE.configDocumentos = data || { color_principal:'#6C63FF', color_tabla_usa_mismo:true, color_tabla:'#6C63FF', mostrar_ruc:true, mostrar_direccion:true, mostrar_telefono:true, mensaje_pie:null, logo_tamano:'mediano' };
  } catch (e) { STATE.configDocumentos = { color_principal:'#6C63FF', color_tabla_usa_mismo:true, color_tabla:'#6C63FF', mostrar_ruc:true, mostrar_direccion:true, mostrar_telefono:true, mensaje_pie:null, logo_tamano:'mediano' }; }
}

async function abrirPersonalizarDocumentos() {
  await cargarConfigDocumentos();
  const c = STATE.configDocumentos;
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
  openModal('modal-personalizar-documentos');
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
  const bizName = STATE.empresaConfig?.nombre_comercial || STATE.currentUser?.nombre_negocio || 'Mi Negocio';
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
  document.getElementById('pd-preview-pie').textContent = (mensaje ? mensaje + ' · ' : '') + (((STATE.empresaConfig)?.pie_pdf || '').trim() || bizName);
}

async function guardarPersonalizarDocumentos() {
  const errEl = document.getElementById('pd-error');
  errEl.textContent = '';
  const colorPrincipal = document.getElementById('pd-hex-principal').value.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(colorPrincipal)) { errEl.textContent = 'El color del encabezado no es válido.'; return; }
  const usaMismo = document.getElementById('pd-mismo-color').checked;
  const colorTabla = usaMismo ? colorPrincipal : document.getElementById('pd-hex-tabla').value.trim();
  if (!usaMismo && !/^#[0-9a-fA-F]{6}$/.test(colorTabla)) { errEl.textContent = 'El color de la tabla no es válido.'; return; }

  setBtnLoading('btn-guardar-personalizar-documentos', true);
  try {
    await sbClient.from('configuracion_documentos').upsert({
      auth_user_id: STATE.userId, color_principal: colorPrincipal, color_tabla_usa_mismo: usaMismo, color_tabla: colorTabla,
      mensaje_pie: document.getElementById('pd-mensaje-pie').value.trim() || null,
      logo_tamano: document.getElementById('pd-logo-tamano').value,
      mostrar_ruc: document.getElementById('pd-mostrar-ruc').checked,
      mostrar_direccion: document.getElementById('pd-mostrar-direccion').checked,
      mostrar_telefono: document.getElementById('pd-mostrar-telefono').checked,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'auth_user_id' });
    STATE.configDocumentos = null;
    showToast('Personalización guardada');
    closeModal('modal-personalizar-documentos');
  } catch (e) {
    errEl.textContent = 'Error al guardar: ' + (e.message||'');
  } finally {
    setBtnLoading('btn-guardar-personalizar-documentos', false);
  }
}

function hexARgbDocumentos(hex) {
  if (!hex || typeof hex !== 'string') return null;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const num = parseInt(m[1], 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function abrirNuevaCompra() {
  // Reset estado
  STATE.carrito = [];
  STATE.proveedorSeleccionado = null;
  STATE.ivaActivo   = false;
  STATE.ivaPorcentaje = 15;
  STATE.metodoPagoSeleccionado = null;
  STATE.estadoCompra = 'completada';
  STATE.observacionesCompra = '';
  STATE.pasoActual  = 1;
  STATE.modoOrden = false;
  STATE.ordenConvirtiendoId = null;
  STATE.cajaChicaAbiertaHoy = false;
  _bancoElegidoIdCompra = null; _montoBancoConvertidoCompra = null;
  const ncbew = document.getElementById('nc-banco-elegir-wrap'); if (ncbew) ncbew.style.display = 'none';
  const ncbdw = document.getElementById('nc-banco-elegido-wrap'); if (ncbdw) ncbdw.style.display = 'none';
  actualizarTextosModoOrden();

  // Reset UI
  resetNuevaCompraUI();
  resetFormProductoNuevo();
  mostrarPasoSeleccion();
  montarComisionTarjetaCompra('nc', 'nc-banco-elegido-wrap', 'nc-metodo-pago', () => calcularTotales().total);
  montarPagoSeparadoCompra('nc', () => totalAPagarNuevaCompra(), ['nc-banco-elegir-wrap', 'nc-banco-elegido-wrap']);
  openModal('modal-nueva-compra');

  hayCajaChicaAbiertaHoy().then(abierta => {
    STATE.cajaChicaAbiertaHoy = abierta;
    toggleOrigenCajaCompra();
  });
}

// ¿Hay una sesión de Caja Chica abierta hoy? Si sí, es obligatorio
// indicar de dónde sale el dinero de esta compra antes de guardar.
// Si no hay ninguna abierta, todo sigue exactamente como siempre.
async function hayCajaChicaAbiertaHoy() {
  try {
    const hoy = todayISO();
    const { data } = await sbClient.from('caja_chica_sesiones')
      .select('id').eq('auth_user_id', STATE.userId).eq('fecha', hoy).eq('estado', 'abierta').maybeSingle();
    return !!data;
  } catch (e) { return false; }
}
// Lo que sale de Caja en la compra nueva: total menos la retención de IR (si se marcó).
function totalAPagarNuevaCompra() {
  const { subtotal, descTotal, total } = calcularTotales();
  const estado = document.getElementById('nc-estado')?.value || 'completada';
  const retChk = document.getElementById('nc-ret-chk')?.checked;
  const retPct = Math.min(100, Math.max(0, parseFloat(document.getElementById('nc-ret-pct')?.value) || 0));
  const retMonto = (retChk && estado === 'completada') ? Math.round(Math.max(subtotal - descTotal, 0) * retPct) / 100 : 0;
  return Math.round((total - retMonto) * 100) / 100;
}
function toggleOrigenCajaCompra() {
  const estado = document.getElementById('nc-estado')?.value || 'completada';
  const credito = typeof esCompraCredito === 'function' && esCompraCredito();
  mostrarPagoSeparadoCompra('nc', estado === 'completada' && !STATE.modoOrden && !credito);
  const wrap = document.getElementById('nc-origen-caja-wrap');
  if (!wrap) return;
  const mostrar = !!STATE.cajaChicaAbiertaHoy && estado === 'completada' && !credito;
  wrap.style.display = mostrar ? '' : 'none';
  if (mostrar) document.getElementById('nc-origen-caja').value = 'chica';
}

/* =====================================================
   COMPRA AL CRÉDITO (27-dic-2026)
   En el paso 5 se elige "De contado" (lo de siempre) o "Al crédito".
   Al crédito: entra al inventario y se crea su cuenta en Cuentas por
   pagar, TODO en un solo paso en la base (compra_credito_registrar):
   si algo falla no se guarda nada y no se salta ningún número.
   Nunca toca Caja. La cuenta se paga después en Cuentas por pagar.
===================================================== */
function esCompraCredito() { return STATE.formaPago === 'credito' && !STATE.modoOrden; }

function elegirFormaPagoCompra(forma) {
  STATE.formaPago = forma === 'credito' ? 'credito' : 'contado';
  const cr = STATE.formaPago === 'credito';
  const set = (id, on) => { const e = document.getElementById(id); if (e) { e.classList.toggle('activo', on); e.setAttribute('aria-checked', on ? 'true' : 'false'); } };
  set('nc-forma-contado', !cr); set('nc-forma-credito', cr);
  const show = (id, on) => { const e = document.getElementById(id); if (e) e.style.display = on ? '' : 'none'; };
  show('nc-credito-wrap', cr); show('nc-pago-contado-wrap', !cr);
  show('nc-estado-credito', cr); show('nc-estado-contado-wrap', !cr);
  if (cr) {
    // La retención de IR se aplica al pagar la cuenta, no aquí.
    const rc = document.getElementById('nc-ret-chk'); if (rc) rc.checked = false;
    const fv = document.getElementById('nc-cr-vencimiento');
    if (fv && !fv.value) plazoRapidoCompra(30);
    const pr = document.getElementById('nc-cr-primera');
    if (pr && !pr.value) pr.value = sumarFrecuenciaCompra(fechaCompraElegida(), 'mensual', 1);
    previewCuotasCompra();
  }
  toggleOrigenCajaCompra();
  actualizarFinalCompra();
}
function elegirTipoCreditoCompra(tipo) {
  STATE.tipoCreditoCompra = tipo === 'cuotas' ? 'cuotas' : 'fecha_fija';
  const c = STATE.tipoCreditoCompra === 'cuotas';
  document.getElementById('nc-tc-fecha_fija')?.classList.toggle('activo', !c);
  document.getElementById('nc-tc-cuotas')?.classList.toggle('activo', c);
  const r = document.querySelector(`input[name="nc-tipo-credito"][value="${STATE.tipoCreditoCompra}"]`); if (r) r.checked = true;
  const a = document.getElementById('nc-cr-fecha-fija'); if (a) a.style.display = c ? 'none' : '';
  const b = document.getElementById('nc-cr-cuotas'); if (b) b.style.display = c ? '' : 'none';
  previewCuotasCompra();
  actualizarFinalCompra();
}
function fechaCompraElegida() { return document.getElementById('nc-fecha')?.value || todayISO(); }
function plazoRapidoCompra(dias) {
  const [y, m, d] = fechaCompraElegida().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + dias));
  const fv = document.getElementById('nc-cr-vencimiento');
  if (fv) fv.value = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth()+1).padStart(2,'0')}-${String(dt.getUTCDate()).padStart(2,'0')}`;
  actualizarFinalCompra();
}
// Misma regla que Cuentas por pagar y que la base: mensual respeta fin de mes.
function sumarFrecuenciaCompra(fechaISO, frecuencia, n) {
  const [y, m, d] = fechaISO.split('-').map(Number);
  const f = (dt) => `${dt.getUTCFullYear()}-${String(dt.getUTCMonth()+1).padStart(2,'0')}-${String(dt.getUTCDate()).padStart(2,'0')}`;
  if (frecuencia === 'semanal' || frecuencia === 'quincenal') {
    const dt = new Date(Date.UTC(y, m - 1, d)); dt.setUTCDate(dt.getUTCDate() + (frecuencia === 'semanal' ? 7 : 15) * n); return f(dt);
  }
  let mm = (m - 1) + n; const yy = y + Math.floor(mm / 12); mm = ((mm % 12) + 12) % 12;
  const ult = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return f(new Date(Date.UTC(yy, mm, Math.min(d, ult))));
}
// Total exactamente como lo guarda la base (cada parte redondeada a centavos).
function totalCreditoCompra() {
  const { subtotal, descTotal, ivaTotal } = calcularTotales();
  return round2(round2(subtotal) - round2(descTotal) + round2(ivaTotal));
}
function cuotasCompra(total, n, primera, frecuencia) {
  n = Math.max(1, parseInt(n) || 1);
  const base = Math.floor((total / n) * 100) / 100;
  let acum = 0; const out = [];
  for (let i = 0; i < n; i++) {
    const monto = i === n - 1 ? round2(total - acum) : base;
    acum = round2(acum + monto);
    out.push({ numero: i + 1, fecha: sumarFrecuenciaCompra(primera, frecuencia, i), monto });
  }
  return out;
}
function previewCuotasCompra() {
  const el = document.getElementById('nc-cr-preview'); if (!el) return;
  if (STATE.tipoCreditoCompra !== 'cuotas') { el.innerHTML = ''; return; }
  const total = totalCreditoCompra();
  const n = parseInt(document.getElementById('nc-cr-num-cuotas')?.value) || 0;
  const primera = document.getElementById('nc-cr-primera')?.value;
  const frec = document.getElementById('nc-cr-frecuencia')?.value || 'mensual';
  if (!(total > 0) || n < 1 || !primera) { el.textContent = 'Escribe el número de cuotas y la fecha de la primera para ver cuánto pagas en cada una.'; actualizarFinalCompra(); return; }
  if (n > 360) { el.textContent = 'Máximo 360 cuotas.'; return; }
  const cs = cuotasCompra(total, n, primera, frec);
  const filas = cs.length <= 12 ? cs : cs.slice(0, 6).concat([null]).concat(cs.slice(-3));
  el.innerHTML = `<b>${n} cuota${n === 1 ? '' : 's'}</b> · total ${fmt(total)}<table>${filas.map(c => c
    ? `<tr><td>Cuota ${c.numero}</td><td>${fmtDate(c.fecha)}</td><td>${fmt(c.monto)}</td></tr>`
    : `<tr><td colspan="3" style="text-align:center;color:var(--text-muted)">…</td></tr>`).join('')}</table>`;
  actualizarFinalCompra();
}
// Paso 7 y botón: qué va a pasar al guardar.
function actualizarFinalCompra() {
  const cr = esCompraCredito();
  const fin = document.getElementById('nc-final-credito'), con = document.getElementById('nc-final-contado');
  if (con) con.style.display = cr ? 'none' : '';
  if (fin) {
    fin.style.display = cr ? '' : 'none';
    if (cr) {
      const total = totalCreditoCompra();
      let plazo = '';
      if (STATE.tipoCreditoCompra === 'cuotas') {
        const n = parseInt(document.getElementById('nc-cr-num-cuotas')?.value) || 0;
        const primera = document.getElementById('nc-cr-primera')?.value;
        plazo = n && primera ? `en <b>${n} cuota${n === 1 ? '' : 's'}</b> desde el ${fmtDate(primera)}` : 'en cuotas';
      } else {
        const v = document.getElementById('nc-cr-vencimiento')?.value;
        plazo = v ? `a más tardar el <b>${fmtDate(v)}</b>` : 'en un solo pago';
      }
      fin.innerHTML = `📅 <b>Compra al crédito</b> con ${escHtml(STATE.proveedorSeleccionado?.nombre || '—')}<br>
        • El <b>stock</b> de los productos se actualiza ahora.<br>
        • Se crea su cuenta en <b>Cuentas por pagar</b> por <b>${fmt(total)}</b>, a pagar ${plazo}.<br>
        • <b>No sale dinero</b> de Caja ni del banco hasta que registres el pago.`;
    }
  }
  const t = document.getElementById('nc-btn-save-texto');
  if (t && !STATE.modoOrden) t.textContent = cr ? 'Guardar compra al crédito' : (STATE.ordenConvirtiendoId ? 'Registrar compra' : 'Guardar compra');
}
function resetFormaPagoCompra() {
  STATE.formaPago = 'contado';
  STATE.tipoCreditoCompra = 'fecha_fija';
  ['nc-cr-vencimiento', 'nc-cr-primera', 'nc-cr-factura'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
  const n = document.getElementById('nc-cr-num-cuotas'); if (n) n.value = '2';
  const f = document.getElementById('nc-cr-frecuencia'); if (f) f.value = 'mensual';
  const fp = document.getElementById('nc-forma-pago'); if (fp) fp.style.display = STATE.modoOrden ? 'none' : '';
  elegirTipoCreditoCompra('fecha_fija');
  elegirFormaPagoCompra('contado');
  elegirFormaPagoProductoNuevo('contado');
}
// Formulario rápido "Producto nuevo": al crédito crea el producto y pasa
// al paso 5 del asistente para poner el plazo (no guarda nada de dinero).
function elegirFormaPagoProductoNuevo(forma) {
  STATE.pnCredito = forma === 'credito';
  document.getElementById('pn-forma-contado')?.classList.toggle('activo', !STATE.pnCredito);
  document.getElementById('pn-forma-credito')?.classList.toggle('activo', STATE.pnCredito);
  const w = document.getElementById('pn-metodo-wrap'); if (w) w.style.display = STATE.pnCredito ? 'none' : '';
  const b = document.getElementById('nc-btn-comprar-nuevo');
  if (b && !b.disabled) b.lastChild.textContent = STATE.pnCredito ? ' Crear producto y elegir el plazo' : ' Comprar y agregar al inventario';
}

async function guardarCompraCredito() {
  const irA = (paso, msg) => { showToast(msg, 'error'); irAPaso(paso); };
  if (!STATE.proveedorSeleccionado?.id) return irA(1, 'Elige el proveedor: una compra al crédito siempre es con un proveedor.');
  for (const l of STATE.carrito) {
    if (!(Number(l.cantidad) > 0)) return irA(3, `Cantidad inválida en "${l.producto.nombre}".`);
  }
  const fecha = fechaCompraElegida();
  const tipo = STATE.tipoCreditoCompra === 'cuotas' ? 'cuotas' : 'fecha_fija';
  const venc = document.getElementById('nc-cr-vencimiento')?.value || '';
  const nCuotas = parseInt(document.getElementById('nc-cr-num-cuotas')?.value) || 0;
  const primera = document.getElementById('nc-cr-primera')?.value || '';
  const frec = document.getElementById('nc-cr-frecuencia')?.value || 'mensual';
  if (tipo === 'fecha_fija') {
    if (!venc) return irA(5, 'Indica hasta cuándo tienes para pagar.');
    if (venc < fecha) return irA(5, 'La fecha para pagar no puede ser antes de la fecha de compra.');
  } else {
    if (nCuotas < 1 || nCuotas > 360) return irA(5, 'El número de cuotas debe estar entre 1 y 360.');
    if (!primera) return irA(5, 'Indica la fecha de la primera cuota.');
    if (primera < fecha) return irA(5, 'La primera cuota no puede ser antes de la fecha de compra.');
  }
  if (!(totalCreditoCompra() > 0)) return irA(3, 'El total debe ser mayor a cero.');

  const lotes = STATE.empresaConfig?.maneja_lotes_vencimiento === true;
  const lineas = STATE.carrito.map(linea => {
    const factor = factorLinea(linea);
    const cantInv = Math.round(Number(linea.cantidad) * factor * 10000) / 10000;
    const costoInv = factor > 1 ? Math.round((Number(linea.costoUnitario) / factor) * 10000) / 10000 : Number(linea.costoUnitario);
    return {
      producto_id: linea.producto.id, producto_nombre: linea.producto.nombre,
      cantidad: cantInv, costo_unitario: costoInv,
      base: Number(linea.cantidad) * Number(linea.costoUnitario),
      descuento: Number(linea.descuento || 0), iva_porcentaje: Number(linea.ivaPorc || 0),
      iva_monto: Number(linea.ivaMonto || 0), subtotal: Number(linea.subtotal || 0),
      es_regalia: !!linea.esRegalia,
      ...(factor > 1 ? { cantidad_comprada: Number(linea.cantidad), unidad_compra_codigo: linea.producto.unidad_compra_codigo, factor_compra: factor } : {}),
      ...(lotes && linea.fechaVencimiento ? { lote_vencimiento: linea.fechaVencimiento, numero_lote: linea.numeroLote || '' } : {}),
    };
  });

  setBtnLoading('nc-btn-save', true);
  try {
    const { data: r, error } = await sbClient.rpc('compra_credito_registrar', { p: {
      proveedor_id: STATE.proveedorSeleccionado.id, fecha, hoy: todayISO(),
      tipo_credito: tipo, fecha_vencimiento: tipo === 'fecha_fija' ? venc : null,
      num_cuotas: tipo === 'cuotas' ? nCuotas : null, fecha_primera_cuota: tipo === 'cuotas' ? primera : null,
      frecuencia: tipo === 'cuotas' ? frec : null,
      iva_porcentaje: STATE.ivaActivo ? STATE.ivaPorcentaje : 0,
      factura: document.getElementById('nc-cr-factura')?.value.trim() || '',
      observaciones: document.getElementById('nc-observaciones')?.value.trim() || '',
      usuario_nombre: STATE.currentUser?.nombre || STATE.userEmail?.split('@')[0] || 'Usuario',
      maneja_lotes: lotes, orden_id: STATE.ordenConvirtiendoId || null, lineas,
    }});
    if (error) throw error;

    // Auditoría (la función de la base no pasa por el registro automático de la página).
    try {
      let perfil = null; try { perfil = JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); } catch (_) {}
      const base = { auth_user_id: STATE.userId, perfil_nombre: perfil?.nombre || 'Admin', perfil_tipo: perfil?.tipo === 'restringido' ? 'restringido' : 'admin', modulo: 'compras.html', accion: 'INSERT' };
      sbClient.from('auditoria_log').insert([
        { ...base, tabla: 'compras', resumen: `numero: ${r.numero} · proveedor: ${STATE.proveedorSeleccionado.nombre} · total: ${r.total} · al crédito` },
        { ...base, tabla: 'cuentas_por_pagar', resumen: `numero: ${r.cuenta_numero} · compra: ${r.numero} · monto_total: ${r.total}` },
      ]).then(() => {}, () => {});
    } catch (_) {}

    closeModal('modal-nueva-compra');
    showToast(`Compra ${r.numero} al crédito guardada — su cuenta ${r.cuenta_numero} ya está en Cuentas por pagar`);
    const carritoGuardado = STATE.carrito || [];
    const prov = { id: STATE.proveedorSeleccionado.id, nombre: STATE.proveedorSeleccionado.nombre };
    STATE.ordenConvirtiendoId = null;
    if (STATE.empresaConfig?.usa_modulo_agro === true && window.N360AgroBodega) {
      N360AgroBodega.avisarCompra(sbClient, STATE.userId, carritoGuardado.map(l => l?.producto?.id || null));
    }
    try { localStorage.setItem('n360_caja_updated', new Date().toISOString()); } catch (_) {}
    await Promise.allSettled([loadKPIs(), loadCompras(), loadProveedores(), loadProductosDisponibles()]);
    try {
      if (window.N360Series && STATE.empresaConfig?.usa_numero_serie === true) {
        window.N360Series.despuesDeCompra({ sb: sbClient, userId: STATE.userId, empresaConfig: STATE.empresaConfig, compraId: r.compra_id, numero: r.numero, fecha, proveedor: prov });
      }
    } catch (eSer) { console.warn('series compra crédito:', eSer); }
  } catch (e) {
    console.error('guardarCompraCredito:', e);
    showToast('No se guardó la compra (no quedó nada a medias): ' + (e.message || 'intenta de nuevo'), 'error');
  } finally {
    setBtnLoading('nc-btn-save', false);
  }
}

// Misma ventana/asistente que "Nueva Compra" — solo que se guarda como
// una Orden pendiente (nunca toca Caja ni Inventario) en vez de una
// compra real.
function abrirNuevaOrdenCompra() {
  STATE.carrito = [];
  STATE.proveedorSeleccionado = null;
  STATE.ivaActivo   = false;
  STATE.ivaPorcentaje = 15;
  STATE.metodoPagoSeleccionado = null;
  STATE.estadoCompra = 'completada';
  STATE.observacionesCompra = '';
  STATE.pasoActual  = 1;
  STATE.modoOrden = true;
  STATE.ordenConvirtiendoId = null;
  actualizarTextosModoOrden();

  resetNuevaCompraUI();
  resetFormProductoNuevo();
  mostrarPasoSeleccion();
  openModal('modal-nueva-compra');
}

// Ajusta los textos del asistente según si se está armando una Orden
// o una Compra real (mismo formulario, distinto destino al guardar).
function actualizarTextosModoOrden() {
  const titulo = document.getElementById('nc-modal-titulo-texto');
  const btnTexto = document.getElementById('nc-btn-save-texto');
  if (titulo)   titulo.textContent   = STATE.modoOrden ? (STATE.ordenConvirtiendoId ? 'Convertir orden en Compra' : 'Nueva Orden de Compra') : 'Nueva Compra';
  if (btnTexto) btnTexto.textContent = STATE.modoOrden ? 'Guardar orden' : (STATE.ordenConvirtiendoId ? 'Registrar compra' : 'Guardar compra');
}

// ── PASO 0: elegir "producto existente" vs "producto nuevo" ──────────────
function mostrarPasoSeleccion() {
  document.getElementById('nc-paso-0').style.display = '';
  document.getElementById('nc-form-producto-nuevo').style.display = 'none';
  document.getElementById('nc-wizard-body').style.display = 'none';
  document.getElementById('nc-steps').style.display = 'none';
  document.getElementById('nc-mobile-step-info').style.display = 'none';
  document.getElementById('nc-btn-prev').style.display = 'none';
  document.getElementById('nc-btn-next').style.display = 'none';
  document.getElementById('nc-btn-save').style.display = 'none';
  document.getElementById('nc-btn-comprar-nuevo').style.display = 'none';
}

function elegirTipoNuevaCompra(tipo) {
  document.getElementById('nc-paso-0').style.display = 'none';

  if (tipo === 'existente') {
    // Comportamiento de siempre, sin ningún cambio.
    document.getElementById('nc-wizard-body').style.display = '';
    document.getElementById('nc-steps').style.display = '';
    document.getElementById('nc-mobile-step-info').style.display = ''; // deja que la media query original decida (solo se ve en móvil)
    irAPaso(1);
  } else {
    // Formulario rápido de producto nuevo.
    document.getElementById('nc-form-producto-nuevo').style.display = '';
    document.getElementById('nc-btn-comprar-nuevo').style.display = 'inline-flex';
    document.getElementById('pn-lote-wrap').style.display = STATE.empresaConfig?.maneja_lotes_vencimiento === true ? '' : 'none';
    llenarSelectProveedores();
    populateMetodosSelect();
    document.getElementById('pn-nombre')?.focus();
  }
}

// ── FORMULARIO "PRODUCTO NUEVO" ───────────────────────────────────────────
function resetFormProductoNuevo() {
  ['pn-nombre','pn-categoria','pn-sku','pn-costo','pn-precio','pn-stock'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const err = document.getElementById('pn-error');
  if (err) err.textContent = '';
  _bancoElegidoIdCompra = null; _montoBancoConvertidoCompra = null;
  STATE.esperandoBancoParaProductoNuevo = false;
  const pnbew = document.getElementById('pn-banco-elegir-wrap'); if (pnbew) pnbew.style.display = 'none';
  const pnbanner = document.getElementById('pn-banco-espera-banner'); if (pnbanner) pnbanner.style.display = 'none';
  actualizarPreviewProductoNuevo();
}

function actualizarPreviewProductoNuevo() {
  const costo = parseDecimalLocal(document.getElementById('pn-costo')?.value) || 0;
  const stock = parseFloat(document.getElementById('pn-stock')?.value) || 0;
  const total = costo * stock;
  const el = document.getElementById('pn-total-preview');
  if (el) el.textContent = `Total a descontar de caja: ${fmt(total)}`;
}

async function crearProductoYComprar() {
  const errEl = document.getElementById('pn-error');
  if (errEl) errEl.textContent = '';

  const nombre    = (document.getElementById('pn-nombre')?.value || '').trim();
  const categoria = (document.getElementById('pn-categoria')?.value || '').trim();
  const sku       = (document.getElementById('pn-sku')?.value || '').trim();
  const costo     = parseDecimalLocal(document.getElementById('pn-costo')?.value);
  const precio    = parseDecimalLocal(document.getElementById('pn-precio')?.value);
  const stock     = parseFloat(document.getElementById('pn-stock')?.value);
  const provSel   = document.getElementById('pn-proveedor-select');
  const proveedorId     = provSel?.value || null;
  const proveedorNombre = proveedorId
    ? (STATE.proveedores.find(p => p.id === proveedorId)?.nombre || null)
    : null;
  const metodoSel = document.getElementById('pn-metodo-pago');
  const metodoPagoId     = metodoSel?.value || null;
  const metodoPagoNombre = metodoSel?.options[metodoSel.selectedIndex]?.getAttribute('data-nombre') || 'Efectivo';

  if (!nombre) { if (errEl) errEl.textContent = 'El nombre del producto es obligatorio'; return; }
  if (isNaN(costo) || costo <= 0) { if (errEl) errEl.textContent = 'El costo debe ser mayor a 0'; return; }
  if (isNaN(precio) || precio < 0) { if (errEl) errEl.textContent = 'El precio de venta no es válido'; return; }
  if (isNaN(stock) || stock <= 0) { if (errEl) errEl.textContent = 'La cantidad/stock inicial debe ser mayor a 0'; return; }

  // Si el método necesita banco (Tarjeta/Transferencia) y el negocio
  // sí tiene bancos creados, se PAUSA aquí — se muestran las tarjetas
  // de banco (reutilizando el mismo selector de "Nueva Compra") y esta
  // misma función se vuelve a llamar sola en cuanto se elija uno. Para
  // Efectivo, PayPal, o cualquier otro método que no dependa de un
  // banco propio, esto se salta por completo y guarda directo, igual
  // que siempre.
  // Al crédito: el proveedor es obligatorio y no se elige método ni banco.
  if (STATE.pnCredito && !proveedorId) { if (errEl) errEl.textContent = 'Elige el proveedor: una compra al crédito siempre es con un proveedor.'; return; }
  const metodoLower = STATE.pnCredito ? '' : (metodoPagoNombre || '').toLowerCase();
  const necesitaBanco = metodoLower.includes('tarjeta') || metodoLower.includes('transferencia');
  if (necesitaBanco && !_bancoElegidoIdCompra) {
    const bancos = await cargarBancosDisponiblesCompra();
    if (bancos.length) {
      STATE.esperandoBancoParaProductoNuevo = true;
      await mostrarSelectorBancoCompra(metodoPagoNombre);
      document.getElementById('pn-error').textContent = '';
      const banner = document.getElementById('pn-banco-espera-banner');
      if (banner) banner.style.display = '';
      return;
    }
  }
  STATE.esperandoBancoParaProductoNuevo = false;
  const bancoAnteriorBanner = document.getElementById('pn-banco-espera-banner');
  if (bancoAnteriorBanner) bancoAnteriorBanner.style.display = 'none';
  // _bancoElegidoIdCompra / _montoBancoConvertidoCompra se dejan tal
  // cual — guardarCompra() los lee directamente más abajo, en el
  // mismo insert que ya usa para "Nueva Compra".

  // Mismo límite que ya existe en Productos/Servicios para el monto que
  // puede registrarse en Caja (columna numeric(14,2)).
  const montoCompra = costo * stock;
  const LIMITE_MONTO_CAJA = 999999999999.99;
  if (montoCompra > LIMITE_MONTO_CAJA) {
    if (errEl) errEl.textContent = `El total (${fmt(montoCompra)}) es demasiado grande para registrarse en Caja. Ajusta el costo o la cantidad.`;
    return;
  }

  const btn = document.getElementById('nc-btn-comprar-nuevo');
  btn.disabled = true;
  const textoOriginal = btn.innerHTML;
  btn.innerHTML = '<span class="btn-spinner"></span> Comprando...';

  try {
    // 1. Crear el producto (mismo esquema que usa Productos/Servicios),
    // con stock_actual en 0: la cantidad comprada la asigna guardarCompra()
    // más abajo, igual que con cualquier otra compra de producto existente,
    // para no duplicar la lógica de actualización de stock.
    const { data: nuevoProd, error: errProd } = await sbClient
      .from('productos')
      .insert({
        auth_user_id:     STATE.userId,
        tipo:             'producto',
        nombre,
        descripcion:      null,
        categoria:        categoria || null,
        proveedor_id:     proveedorId,
        proveedor_nombre: proveedorNombre,
        sku:              sku || null,
        codigo_barras:    null,
        costo,
        precio,
        tipo_precio:      'fijo',
        stock_actual:     0,
        stock_minimo:     0,
        activo:           true,
      })
      .select()
      .single();

    if (errProd) throw errProd;

    // 2. Seleccionar este mismo proveedor para la compra (si se eligió uno)
    if (proveedorId) {
      STATE.proveedorSeleccionado = STATE.proveedores.find(p => p.id === proveedorId) || null;
    }

    // 3. Armar el carrito con esta única línea y reutilizar EXACTAMENTE la
    // misma lógica de guardado que ya usa el resto del módulo de Compras
    // (crea la cabecera de compra, el detalle, actualiza el stock del
    // producto, y registra el egreso en Caja) — así se garantiza que quede
    // igual de consistente que cualquier otra compra.
    STATE.carrito = [{
      producto: { id: nuevoProd.id, nombre: nuevoProd.nombre, sku: nuevoProd.sku, stock_actual: 0 },
      cantidad: stock,
      costoUnitario: costo,
      descuento: 0,
      ivaPorc: 0,
      ivaMonto: 0,
      subtotal: montoCompra,
      numeroLote: document.getElementById('pn-lote')?.value.trim() || '',
      fechaVencimiento: document.getElementById('pn-vencimiento')?.value || '',
    }];
    STATE.ivaActivo = false;
    STATE.ivaPorcentaje = 0;

    // Al crédito: el producto ya quedó creado (con stock 0). Se pasa al
    // paso 5 del asistente con "Al crédito" elegido para poner el plazo;
    // el stock y la deuda se guardan juntos al confirmar.
    if (STATE.pnCredito) {
      const l0 = STATE.carrito[0]; l0.factorActivo = 1; l0.ivaPorc = 0; recalcularLinea(l0);
      STATE.productos = (STATE.productos || []).concat([nuevoProd]);
      document.getElementById('nc-form-producto-nuevo').style.display = 'none';
      document.getElementById('nc-btn-comprar-nuevo').style.display = 'none';
      document.getElementById('nc-wizard-body').style.display = '';
      document.getElementById('nc-steps').style.display = '';
      document.getElementById('nc-mobile-step-info').style.display = '';
      llenarSelectProveedores();
      const sp = document.getElementById('nc-proveedor-select'); if (sp) sp.value = proveedorId;
      const ivaCheck = document.getElementById('nc-iva-activo'); if (ivaCheck) ivaCheck.checked = false;
      toggleIVA(false);
      const obsEl = document.getElementById('nc-observaciones');
      if (obsEl && !obsEl.value) obsEl.value = 'Producto nuevo creado directamente desde Compras';
      elegirFormaPagoCompra('credito');
      irAPaso(5);
      showToast(`Producto "${nuevoProd.nombre}" creado. Ahora elige el plazo para pagar.`);
      return;
    }

    // Método de pago / estado / fecha que guardarCompra() lee del wizard
    // normal — se fuerzan aquí ya que este formulario los pide directamente.
    const selWizardMetodo = document.getElementById('nc-metodo-pago');
    if (selWizardMetodo) selWizardMetodo.value = metodoPagoId || '';
    // Nota: este formulario rápido guarda de inmediato, sin pausa para
    // elegir banco — si el negocio necesita elegir a qué banco entra
    // este pago específico, debe usar "Nueva Compra" (el flujo normal,
    // con pasos), que sí lo permite.
    const estadoEl = document.getElementById('nc-estado');
    if (estadoEl) estadoEl.value = 'completada'; // siempre descuenta de caja, sin excepción
    const fechaEl = document.getElementById('nc-fecha');
    if (fechaEl && !fechaEl.value) fechaEl.value = todayISO();
    const obsEl = document.getElementById('nc-observaciones');
    if (obsEl) obsEl.value = 'Producto nuevo creado directamente desde Compras';

    await guardarCompra(); // ya cierra el modal y refresca todo por su cuenta
  } catch (e) {
    console.error('crearProductoYComprar:', e);
    if (errEl) errEl.textContent = 'Error al crear el producto: ' + (e.message || 'intenta de nuevo');
  } finally {
    btn.disabled = false;
    btn.innerHTML = textoOriginal;
  }
}

function resetNuevaCompraUI() {
  // Paso 1 — Proveedor
  const selProv = document.getElementById('nc-proveedor-select');
  if (selProv) selProv.value = '';
  ['nc-prov-nombre','nc-prov-telefono','nc-prov-email','nc-prov-direccion','nc-prov-obs'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  toggleNuevoProveedor(false);

  // Paso 2 — Búsqueda de producto
  const sp = document.getElementById('nc-producto-search');
  if (sp) sp.value = '';
  const sr = document.getElementById('nc-search-results');
  if (sr) sr.innerHTML = '';

  // Paso 3 — Carrito
  renderCarrito();

  // IVA
  const ivaCheck = document.getElementById('nc-iva-activo');
  if (ivaCheck) ivaCheck.checked = false;
  const ivaPorcEl = document.getElementById('nc-iva-porcentaje');
  if (ivaPorcEl) ivaPorcEl.value = '15';
  toggleIVA(false);
  const rc = document.getElementById('nc-ret-chk'); if (rc) rc.checked = false;

  // Paso 5 — Método pago
  populateMetodosSelect();

  // Paso 6 — Estado
  const estadoSel = document.getElementById('nc-estado');
  if (estadoSel) estadoSel.value = 'completada';

  // Paso 7 — Obs
  const obs = document.getElementById('nc-observaciones');
  if (obs) obs.value = '';

  // Paso 5 — De contado (lo de siempre) hasta que se elija "Al crédito"
  resetFormaPagoCompra();

  actualizarResumen();
}

function irAPaso(paso) {
  STATE.pasoActual = paso;
  // Mostrar/ocultar pasos
  document.querySelectorAll('.nc-paso').forEach(p => {
    p.style.display = parseInt(p.dataset.paso) === paso ? 'block' : 'none';
  });
  // Actualizar indicadores
  document.querySelectorAll('.paso-indicator').forEach(ind => {
    const n = parseInt(ind.dataset.paso);
    ind.classList.toggle('active',    n === paso);
    ind.classList.toggle('completado', n < paso);
  });
  // Botones nav
  const btnPrev = document.getElementById('nc-btn-prev');
  const btnNext = document.getElementById('nc-btn-next');
  const btnSave = document.getElementById('nc-btn-save');
  if (btnPrev) btnPrev.style.display = paso > 1 ? 'inline-flex' : 'none';
  if (btnNext) btnNext.style.display = paso < 7 ? 'inline-flex' : 'none';
  if (btnSave) btnSave.style.display = paso === 7 ? 'inline-flex' : 'none';

  // Al llegar al resumen (paso 4) actualizar
  if (paso === 4) actualizarResumen();
  if (paso === 5 && esCompraCredito()) previewCuotasCompra();
  if (paso === 7) actualizarFinalCompra();
  // Al llegar al paso 1, cargar proveedores en select
  if (paso === 1) llenarSelectProveedores();
}

function pasoAnterior() {
  if (STATE.pasoActual > 1) irAPaso(STATE.pasoActual - 1);
}

function pasoSiguiente() {
  if (!validarPaso(STATE.pasoActual)) return;
  if (STATE.pasoActual < 7) irAPaso(STATE.pasoActual + 1);
}

function validarPaso(paso) {
  if (paso === 3 && STATE.carrito.length === 0) {
    showToast('Agrega al menos un producto al carrito', 'error');
    return false;
  }
  return true;
}

/* =====================================================
   PASO 1 — PROVEEDORES
===================================================== */
async function loadProveedores() {
  try {
    const { data } = await sbClient
      .from('proveedores')
      .select('*')
      .eq('auth_user_id', STATE.userId)
      .order('nombre');
    STATE.proveedores = data || [];
    llenarSelectProveedores();
    renderProveedoresList();
  } catch(e) { console.warn('loadProveedores:', e); }
}

function llenarSelectProveedores() {
  const opciones = `<option value="">— Sin proveedor / Seleccionar —</option>` +
    (STATE.proveedores.filter(p => p.activo).map(p =>
      `<option value="${p.id}">${escHtml(p.nombre)}${p.telefono ? ' — '+escHtml(p.telefono) : ''}</option>`
    ).join(''));

  // Se llenan ambos selects (wizard normal + formulario rápido de
  // "Producto nuevo"); si alguno no existe en el DOM, se ignora.
  ['nc-proveedor-select', 'pn-proveedor-select'].forEach(id => {
    const sel = document.getElementById(id);
    if (sel) sel.innerHTML = opciones;
  });
}

function onSelectProveedor() {
  const sel = document.getElementById('nc-proveedor-select');
  if (!sel) return;
  const id = sel.value;
  if (id) {
    STATE.proveedorSeleccionado = STATE.proveedores.find(p => p.id === id) || null;
    toggleNuevoProveedor(false);
  } else {
    STATE.proveedorSeleccionado = null;
  }
}

function toggleNuevoProveedor(mostrar) {
  const form = document.getElementById('nc-nuevo-proveedor-form');
  if (form) form.style.display = mostrar ? 'block' : 'none';
  if (mostrar) {
    const sel = document.getElementById('nc-proveedor-select');
    if (sel) sel.value = '';
    STATE.proveedorSeleccionado = null;
  }
}

async function guardarNuevoProveedorRapido() {
  const nombre = document.getElementById('nc-prov-nombre')?.value.trim();
  if (!nombre) { showToast('El nombre del proveedor es requerido', 'error'); return; }

  const payload = {
    auth_user_id: STATE.userId,
    nombre,
    telefono:     document.getElementById('nc-prov-telefono')?.value.trim() || null,
    email:        document.getElementById('nc-prov-email')?.value.trim()    || null,
    direccion:    document.getElementById('nc-prov-direccion')?.value.trim()|| null,
    observaciones:document.getElementById('nc-prov-obs')?.value.trim()      || null,
    activo: true,
  };

  try {
    setBtnLoading('btn-guardar-proveedor-rapido', true);
    const { data, error } = await sbClient.from('proveedores').insert(payload).select().single();
    if (error) throw error;
    STATE.proveedores.push(data);
    STATE.proveedorSeleccionado = data;
    llenarSelectProveedores();
    const sel = document.getElementById('nc-proveedor-select');
    if (sel) sel.value = data.id;
    toggleNuevoProveedor(false);
    showToast('Proveedor guardado');
  } catch(e) {
    showToast('Error al guardar proveedor: ' + (e.message || ''), 'error');
  } finally {
    setBtnLoading('btn-guardar-proveedor-rapido', false);
  }
}

/* =====================================================
   PASO 2 — BÚSQUEDA DE PRODUCTOS
===================================================== */
function buscarProductoNuevaCompra() {
  const q   = (document.getElementById('nc-producto-search')?.value || '').toLowerCase().trim();
  const res = document.getElementById('nc-search-results');
  if (!res) return;

  if (!q) { res.innerHTML = ''; return; }

  // Solo tipo PRODUCTO (nunca servicios) — ya filtrado en STATE.productos
  // También busca por marca/proveedor del producto (ej. "Genven" lista todos sus productos)
  const marcaDe = p => (p.proveedor_nombre ||
    ((STATE.proveedores || []).find(x => x.id === p.proveedor_id) || {}).nombre || '');
  const filtrados = STATE.productos.filter(p =>
    p.nombre.toLowerCase().includes(q) ||
    (p.sku || '').toLowerCase().includes(q) ||
    (p.categoria || '').toLowerCase().includes(q) ||
    marcaDe(p).toLowerCase().includes(q)
  ).slice(0, 25);

  if (!filtrados.length) {
    res.innerHTML = `<div class="search-no-results">Sin resultados para "${escHtml(q)}"</div>`;
    return;
  }

  res.innerHTML = filtrados.map(p => `
    <div class="search-result-item" onclick="agregarProductoAlCarrito('${p.id}')">
      <div class="sri-info">
        <span class="sri-nombre">${escHtml(p.nombre)}</span>
        <span class="sri-meta">${p.sku ? 'SKU: '+escHtml(p.sku)+' · ' : ''}${p.categoria ? escHtml(p.categoria)+' · ' : ''}${marcaDe(p) ? 'Marca: '+escHtml(marcaDe(p))+' · ' : ''}Stock: ${fmtNum(p.stock_actual)}${abrevU(p.unidad_codigo) ? ' ' + abrevU(p.unidad_codigo) : ''}${productoTieneUnidadCompra(p) ? ' · Compra en ' + nombreU(p.unidad_compra_codigo) : ''}</span>
      </div>
      <span class="sri-costo">${fmt(p.costo)}</span>
    </div>
  `).join('');
}

/* ---- UNIDADES DE MEDIDA ---- */
function abrevU(codigo) {
  if (!codigo || codigo === 'unidad') return '';
  return window.N360Unidades?.porCodigo(codigo)?.abreviatura || '';
}
function nombreU(codigo, plural) {
  const u = window.N360Unidades?.porCodigo(codigo);
  return u ? (plural ? u.plural : u.nombre).toLowerCase() : '';
}
// Cuántas unidades de inventario (venta) trae 1 unidad de la línea.
function factorLinea(l) { return Number(l.factorActivo) > 0 ? Number(l.factorActivo) : 1; }
function productoTieneUnidadCompra(p) {
  return !!(p && p.unidad_compra_codigo && Number(p.factor_compra) > 0);
}

// Cambia la línea entre "unidad de compra" (quintal) y "unidad de venta" (libra),
// convirtiendo cantidad y costo para que el total en dinero no cambie.
function cambiarUnidadLineaCompra(idx, modo) {
  const l = STATE.carrito[idx];
  if (!l || !productoTieneUnidadCompra(l.producto)) return;
  const f = Number(l.producto.factor_compra);
  const actual = factorLinea(l);
  const destino = modo === 'compra' ? f : 1;
  if (actual === destino) return;
  const razon = destino / actual;                       // >1 al pasar a compra, <1 al volver a venta
  l.cantidad = Math.round((l.cantidad / razon) * 10000) / 10000;
  l.costoUnitario = Math.round((l.costoUnitario * razon) * 10000) / 10000;
  if (l.costoAntesRegalia != null) l.costoAntesRegalia = Math.round((l.costoAntesRegalia * razon) * 10000) / 10000;
  l.factorActivo = destino;
  recalcularLinea(l);
  renderCarrito();
  actualizarResumen();
}

// Escala de costos: si el producto tiene varios costos guardados, se elige cuál aplica
// a esta línea. Es solo un atajo para llenar el costo (que sigue editable a mano).
function escalasCostoDe(producto) {
  if (!producto || producto.tipo_costo !== 'escala') return [];
  return (STATE.escalasCosto && STATE.escalasCosto[producto.id]) || [];
}
function selectorEscalaCostoCompra(linea, idx) {
  const escalas = escalasCostoDe(linea.producto);
  if (!escalas.length) return '';
  const f = factorLinea(linea);
  const actual = escalas.find(e => Math.abs(Math.round(Number(e.costo) * f * 10000) / 10000 - Number(linea.costoUnitario)) < 0.0001);
  return `<select onchange="elegirCostoEscalaCompra(${idx}, this.value)" title="Escala de costos" style="width:100%;margin-bottom:4px;font-size:11.5px;padding:2px 6px;border:1px solid var(--border);border-radius:6px;background:var(--bg-surface,#fff);color:inherit">
    ${escalas.map(e => `<option value="${e.id}" ${actual && actual.id === e.id ? 'selected' : ''}>${escHtml(e.nombre)} — ${fmt(e.costo)}</option>`).join('')}
    ${actual ? '' : '<option value="" selected>Otro costo (escrito a mano)</option>'}
  </select>`;
}
let _escalaCostoPendiente = null;
function abrirSelectorEscalaCosto(productoId) {
  const prod = STATE.productos.find(p => p.id === productoId);
  const escalas = prod ? escalasCostoDe(prod) : [];
  if (!prod || !escalas.length) return;
  _escalaCostoPendiente = productoId;
  document.getElementById('esc-costo-title').textContent = prod.nombre;
  document.getElementById('esc-costo-lista').innerHTML = escalas.map((e, i) => `
    <label class="esc-costo-opcion">
      <input type="radio" name="esc-costo-radio" value="${e.id}" ${i === 0 ? 'checked' : ''} />
      <span class="esc-costo-nombre">${escHtml(e.nombre)}</span>
      <span class="esc-costo-valor">${fmt(e.costo)}</span>
    </label>`).join('');
  openModal('modal-escala-costo');
}
function confirmarSeleccionEscalaCosto() {
  const id = _escalaCostoPendiente; if (!id) return;
  const radio = document.querySelector('input[name="esc-costo-radio"]:checked');
  if (!radio) { showToast('Selecciona un costo', 'error'); return; }
  const prod = STATE.productos.find(p => p.id === id);
  const e = prod && escalasCostoDe(prod).find(x => x.id === radio.value);
  if (!e) return;
  closeModal('modal-escala-costo');
  _escalaCostoPendiente = null;
  agregarProductoAlCarrito(id, e);
}
function cerrarSelectorEscalaCosto() { closeModal('modal-escala-costo'); _escalaCostoPendiente = null; }

function elegirCostoEscalaCompra(idx, escalaId) {
  const linea = STATE.carrito[idx]; if (!linea || !escalaId) return;
  const e = escalasCostoDe(linea.producto).find(x => x.id === escalaId); if (!e) return;
  linea.costoUnitario = Math.round(Number(e.costo) * factorLinea(linea) * 10000) / 10000;
  recalcularLinea(linea);
  renderCarrito();
  actualizarResumen();
}

function agregarProductoAlCarrito(productoId, escalaElegida) {
  const p = STATE.productos.find(x => x.id === productoId);
  if (!p) return;

  // Escala de costos: igual que la escala de precios en Ventas, al elegir un producto NUEVO
  // en el carrito se abre una ventana para elegir con qué costo se compra.
  if (!escalaElegida && escalasCostoDe(p).length && !STATE.carrito.find(l => l.producto.id === productoId)) {
    abrirSelectorEscalaCosto(productoId);
    return;
  }

  // Si ya está en el carrito, aumentar cantidad
  const existente = STATE.carrito.find(l => l.producto.id === productoId);
  if (existente) {
    existente.cantidad++;
    recalcularLinea(existente);
  } else {
    const linea = {
      producto:       p,
      cantidad:       1,
      factorActivo:   productoTieneUnidadCompra(p) ? Number(p.factor_compra) : 1,
      costoUnitario:  productoTieneUnidadCompra(p)
        ? Math.round(Number(escalaElegida ? escalaElegida.costo : (p.costo || 0)) * Number(p.factor_compra) * 10000) / 10000
        : Number(escalaElegida ? escalaElegida.costo : (p.costo || 0)),
      descuento:      0,
      ivaPorc:        STATE.ivaActivo ? STATE.ivaPorcentaje : 0,
      numeroLote:     '',
      fechaVencimiento: '',
    };
    recalcularLinea(linea);
    STATE.carrito.push(linea);
  }

  renderCarrito();
  actualizarResumen();

  // Limpiar búsqueda
  const sp = document.getElementById('nc-producto-search');
  const sr = document.getElementById('nc-search-results');
  if (sp) sp.value = '';
  if (sr) sr.innerHTML = '';
}

function recalcularLinea(linea) {
  const base      = linea.cantidad * linea.costoUnitario;
  const baseDesc  = base - (linea.descuento || 0);
  linea.ivaPorc   = STATE.ivaActivo ? STATE.ivaPorcentaje : 0;
  linea.ivaMonto  = baseDesc * (linea.ivaPorc / 100);
  linea.subtotal  = baseDesc + linea.ivaMonto;
}

/* =====================================================
   PASO 3 — CARRITO
===================================================== */
function renderCarrito() {
  const tbody = document.getElementById('carrito-tbody');
  if (!tbody) return;

  if (!STATE.carrito.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="empty-cell" style="padding:24px">
          Busca y agrega productos en el paso anterior
        </td>
      </tr>`;
    return;
  }

  const manejaLotes = STATE.empresaConfig?.maneja_lotes_vencimiento === true;

  tbody.innerHTML = STATE.carrito.map((linea, idx) => `
    <tr>
      <td style="font-weight:500">${escHtml(linea.producto.nombre)}${linea.producto.sku && String(linea.producto.sku).trim() && String(linea.producto.sku).trim() !== '-' ? `<div style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted);font-weight:400">Código: ${escHtml(linea.producto.sku)}</div>` : ''}${linea.esRegalia ? `<div style="font-size:11px;color:#d6336c;font-weight:600">🎀 Regalía del proveedor</div>` : ''}
        ${productoTieneUnidadCompra(linea.producto) ? `
          <div style="margin-top:4px;font-size:11.5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span style="color:var(--text-muted)">Comprando en:</span>
            <select onchange="cambiarUnidadLineaCompra(${idx}, this.value)" style="font-size:11.5px;padding:2px 6px;border:1px solid var(--border);border-radius:6px;background:var(--bg-surface,#fff);color:var(--text-primary,#111)">
              <option value="compra" ${factorLinea(linea) > 1 ? 'selected' : ''}>${escHtml(nombreU(linea.producto.unidad_compra_codigo, true))} (1 = ${fmtNum(linea.producto.factor_compra)} ${escHtml(abrevU(linea.producto.unidad_codigo) || nombreU(linea.producto.unidad_codigo, true) || 'u')})</option>
              <option value="venta" ${factorLinea(linea) > 1 ? '' : 'selected'}>${escHtml(nombreU(linea.producto.unidad_codigo, true) || 'unidades')}</option>
            </select>
          </div>` : ''}</td>
      <td>
        <input type="text" inputmode="decimal" class="carrito-input" value="${linea.cantidad}"
          min="0.01"
          oninput="saneaDecimalInput(this)"
          onchange="actualizarLineaCarrito(${idx},'cantidad',this.value)"
          style="width:70px"/>
        ${factorLinea(linea) > 1 ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px">Entran ${fmtNum(linea.cantidad * factorLinea(linea))} ${escHtml(abrevU(linea.producto.unidad_codigo) || 'u')} al inventario</div>` : ''}
      </td>
      <td>
        ${selectorEscalaCostoCompra(linea, idx)}
        <div style="display:flex;align-items:center;gap:4px">
          <input type="text" inputmode="decimal" class="carrito-input" value="${linea.costoUnitario}"
            min="0"
            oninput="saneaDecimalInput(this)"
            onchange="actualizarLineaCarrito(${idx},'costoUnitario',this.value)"
            style="width:90px"/>
          <button type="button" onclick="alternarRegaliaCompra(${idx})" title="${linea.esRegalia?'Quitar regalía':'Marcar como regalía del proveedor (costo C$0)'}" style="flex-shrink:0;width:26px;height:26px;border-radius:6px;border:1px solid ${linea.esRegalia?'#d6336c':'var(--border)'};background:${linea.esRegalia?'#d6336c22':'var(--bg-hover,#f0f0f5)'};cursor:pointer;font-size:13px">🎀</button>
        </div>
      </td>
      <td>
        <input type="text" inputmode="decimal" class="carrito-input" value="${linea.descuento}"
          min="0"
          oninput="saneaDecimalInput(this)"
          onchange="actualizarLineaCarrito(${idx},'descuento',this.value)"
          style="width:80px"/>
      </td>
      <td class="td-right" style="font-size:12px;color:var(--text-muted)">
        ${linea.ivaPorc > 0 ? linea.ivaPorc+'%' : '—'}
      </td>
      <td class="td-right td-money">${fmt(linea.subtotal)}</td>
      <td>
        <button class="btn-icon btn-icon-danger" onclick="eliminarLineaCarrito(${idx})" title="Eliminar">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </td>
    </tr>
    ${manejaLotes ? `
    <tr class="fila-lote">
      <td colspan="7" style="padding:4px 8px 10px;background:var(--bg-app)">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px">
          <span style="color:var(--text-muted)">🏷️ Lote:</span>
          <input type="text" class="carrito-input" placeholder="Número de lote (opcional)" value="${escHtml(linea.numeroLote||'')}"
            onchange="actualizarLineaCarrito(${idx},'numeroLote',this.value)" style="width:150px"/>
          <span style="color:var(--text-muted)">Vence:</span>
          <input type="date" class="carrito-input" value="${linea.fechaVencimiento||''}"
            onchange="actualizarLineaCarrito(${idx},'fechaVencimiento',this.value)" style="width:150px"/>
        </div>
      </td>
    </tr>` : ''}
  `).join('');

  actualizarResumen();
}

function actualizarLineaCarrito(idx, campo, valor) {
  const linea = STATE.carrito[idx];
  if (!linea) return;
  // Antes esto convertía TODO a número con parseFloat — incluyendo la
  // fecha de vencimiento y el número de lote, que son texto. Una
  // fecha como "2026-08-20" se volvía "2026" a secas, y un lote como
  // "L-2026-08" se volvía 0. Ahora solo los campos numéricos de
  // verdad pasan por parseFloat.
  const camposNumericos = ['cantidad', 'costoUnitario', 'descuento'];
  linea[campo] = camposNumericos.includes(campo) ? (parseDecimalLocal(valor) || 0) : valor;
  if (camposNumericos.includes(campo)) recalcularLinea(linea);
  renderCarrito();
}

function eliminarLineaCarrito(idx) {
  STATE.carrito.splice(idx, 1);
  renderCarrito();
  actualizarResumen();
}

// Mismo mecanismo exacto ya probado en Ventas/Proformas/Creditos, en
// la direccion contraria: aca el inventario AUMENTA igual que
// cualquier compra normal (nunca se duplica esa logica), solo que el
// costo de esta linea queda en C$0 -- para cuando un proveedor regala
// mercaderia al comprar por volumen. Costo editable despues igual que
// en Ventas (puede ser un costo simbolico, no forzado a C$0 fijo).
function alternarRegaliaCompra(idx) {
  const linea = STATE.carrito[idx];
  if (!linea) return;
  if (linea.esRegalia) {
    linea.esRegalia = false;
    linea.costoUnitario = linea.costoAntesRegalia != null ? linea.costoAntesRegalia : linea.costoUnitario;
    linea.costoAntesRegalia = undefined;
  } else {
    linea.costoAntesRegalia = linea.costoUnitario;
    linea.esRegalia = true;
    linea.costoUnitario = 0;
    // Un descuento sobre un costo ya en C$0 daria un subtotal
    // negativo sin sentido -- se limpia al marcar como regalia.
    linea.descuento = 0;
  }
  recalcularLinea(linea);
  renderCarrito();
}

/* =====================================================
   IVA
===================================================== */
function toggleIVA(activo) {
  STATE.ivaActivo = activo;
  const wrap = document.getElementById('nc-iva-porcentaje-wrap');
  if (wrap) wrap.style.display = activo ? 'flex' : 'none';
  // Recalcular todas las líneas
  STATE.carrito.forEach(l => recalcularLinea(l));
  renderCarrito();
  actualizarResumen();
}

function actualizarIVAPorcentaje() {
  const val = parseDecimalLocal(document.getElementById('nc-iva-porcentaje')?.value || 15);
  STATE.ivaPorcentaje = isNaN(val) ? 15 : val;
  STATE.carrito.forEach(l => recalcularLinea(l));
  renderCarrito();
  actualizarResumen();
}

/* =====================================================
   PASO 4 — RESUMEN
===================================================== */
function calcularTotales() {
  let subtotal    = 0;
  let descTotal   = 0;
  let ivaTotal    = 0;
  STATE.carrito.forEach(l => {
    subtotal  += l.cantidad * l.costoUnitario;
    descTotal += l.descuento || 0;
    ivaTotal  += l.ivaMonto  || 0;
  });
  const total = subtotal - descTotal + ivaTotal;
  return { subtotal, descTotal, ivaTotal, total };
}

function actualizarResumen() {
  const { subtotal, descTotal, ivaTotal, total } = calcularTotales();
  const set = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
  set('resumen-subtotal', fmt(subtotal));
  set('resumen-descuento', descTotal > 0 ? `-${fmt(descTotal)}` : '—');
  set('resumen-iva', ivaTotal > 0 ? fmt(ivaTotal) : '—');
  set('resumen-total', fmt(total));
  // Mini resumen en botón de guardar
  const totalBtn = document.getElementById('nc-total-preview');
  if (totalBtn) totalBtn.textContent = fmt(total);
}

/* =====================================================
   GUARDAR COMPRA — TRANSACCIÓN COMPLETA
===================================================== */

/* ============================================================
   ➗ PAGO SEPARADO EN COMPRAS (pago-separado.js · pago-separado/PLAN.md)
   Una compra pagada con varios métodos: cada parte es su propio EGRESO
   en Caja (con su método, banco y caja). Si una parte falla, se anulan las
   que ya entraron. Anular la compra anula TODAS sus partes.
   Si no se usa, cada pantalla funciona exactamente igual que antes.
   ============================================================ */
const _psCompras = {};
function montarPagoSeparadoCompra(pref, total, ocultar) {
  if (!window.N360PagoSeparado) return null;
  if (!_psCompras[pref]) {
    _psCompras[pref] = N360PagoSeparado.crear({
      id: 'compra-' + pref, select: pref + '-metodo-pago', total, verbo: 'sale',
      bancos: cargarBancosDisponiblesCompra,
      ocultar: (ocultar || []).concat([pref + '-comision-tarjeta-wrap']),
    });
  }
  _psCompras[pref].reset(); _psCompras[pref].montar();
  return _psCompras[pref];
}
function pagoSeparadoCompraActivo(pref) { return !!(_psCompras[pref] && _psCompras[pref].activo()); }
function mostrarPagoSeparadoCompra(pref, mostrar) {
  const z = document.getElementById(`ps-compra-${pref}-zona`); if (!z) return;
  if (!mostrar && _psCompras[pref]) _psCompras[pref].desactivar();
  z.style.display = mostrar ? '' : 'none';
}
// Valida las partes: suma exacta, bancos en la moneda principal, saldo de cada banco y aviso de efectivo.
async function validarPagoSeparadoCompra(pref, monto, origenCaja) {
  const ps = _psCompras[pref];
  const v = await ps.validar(monto);
  if (!v.ok) return { error: v.msg };
  const lineas = v.lineas;
  const monedaBase = STATE.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  if (lineas.some(l => l.bancoId && (l.bancoMoneda || 'NIO') !== monedaBase)) return { error: `En el pago separado usa bancos en ${monedaBase === 'USD' ? 'dólares' : 'córdobas'} (tu moneda principal). Para pagar desde un banco en otra moneda, usa un solo método.` };
  const porBanco = {};
  lineas.filter(l => l.bancoId).forEach(l => { porBanco[l.bancoId] = Math.round(((porBanco[l.bancoId] || 0) + l.monto) * 100) / 100; });
  for (const [bid, m] of Object.entries(porBanco)) {
    const saldo = await saldoActualBanco(bid);
    if (m > saldo + 0.01) { const b = lineas.find(l => l.bancoId === bid); return { error: `Saldo insuficiente en ${b?.bancoNombre || 'ese banco'} — tiene ${saldo.toLocaleString('es-NI', { minimumFractionDigits: 2 })} disponible` }; }
  }
  const efectivo = Math.round(lineas.filter(l => l.efectivo).reduce((a, l) => a + l.monto, 0) * 100) / 100;
  if (efectivo > 0 && window.AvisoEfectivo) {
    const seguir = await window.AvisoEfectivo.verificar({ sb: sbClient, userId: STATE.userId, monto: efectivo, origenCaja });
    if (!seguir) return { cancelado: true };
  }
  return { lineas };
}
// Registra una salida de Caja por parte. Todo o nada: si una falla, anula las anteriores.
async function registrarEgresosPagoSeparadoCompra(lineas, d) {
  const ids = [];
  let saldoAnt = null;
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    if (saldoAnt === null) {   // el saldo se lee una vez y cada parte sigue desde la anterior
      const { data: ult } = await sbClient.from('movimientos_financieros').select('saldo_resultante')
        .eq('auth_user_id', STATE.userId).eq('estado', 'completado').order('created_at', { ascending: false }).limit(1).maybeSingle();
      saldoAnt = ult ? Number(ult.saldo_resultante) : 0;
    }
    const origen = d.origenCaja === 'chica' && l.efectivo ? 'chica' : (d.origenCaja ? 'general' : null);
    const { data: mov, error } = await sbClient.from('movimientos_financieros').insert({
      auth_user_id: STATE.userId, tipo_flujo: 'EGRESO', tipo_movimiento: 'COMPRA',
      concepto: `${d.concepto} · parte ${i + 1} de ${lineas.length}: ${l.metodoNombre}${l.bancoNombre ? ' (' + l.bancoNombre + ')' : ''}`,
      monto: l.monto, saldo_anterior: saldoAnt, saldo_resultante: Math.round((saldoAnt - l.monto) * 100) / 100,
      metodo_pago_id: l.metodoId || null, metodo_pago_nombre: l.metodoNombre, banco_id: l.bancoId || null, monto_moneda_banco: null,
      origen_caja: origen, referencia_tipo: 'compra', referencia_id: d.compraId, observaciones: d.observaciones || null, fecha: d.fecha, estado: 'completado',
    }).select('id').single();
    if (error || !mov) {
      if (ids.length) await sbClient.from('movimientos_financieros').update({ estado: 'anulado', anulado_en: new Date().toISOString(), anulado_motivo: 'Pago separado incompleto: se revirtió' })
        .in('id', ids).eq('auth_user_id', STATE.userId);
      return { ok: false, error: error ? error.message : 'sin respuesta' };
    }
    ids.push(mov.id);
    saldoAnt = Math.round((saldoAnt - l.monto) * 100) / 100;
  }
  return { ok: true, ids };
}

async function cargarBancosDisponiblesCompra() {
  if (_bancosCacheCompra) return _bancosCacheCompra;
  try {
    const { data } = await sbClient.from('bancos').select('*').eq('auth_user_id', STATE.userId).eq('activo', true).order('created_at');
    _bancosCacheCompra = data || [];
  } catch (e) { _bancosCacheCompra = []; }
  return _bancosCacheCompra;
}

// Version simple (un <select> normal, sin las tarjetas visuales ni la
// conversion de moneda del selector complejo de la Compra normal) --
// usada solo en Compra Directa, un formulario mas chico y rapido.
async function onCambiarMetodoPagoCompraDirecta() {
  const sel = document.getElementById('cd-metodo-pago');
  const nombreMetodo = (sel?.selectedOptions[0]?.dataset.nombre || '').toLowerCase();
  const wrap = document.getElementById('cd-wrap-banco');
  const bancoSel = document.getElementById('cd-banco');
  if (!wrap || !bancoSel) return;
  const necesitaBanco = nombreMetodo.includes('tarjeta') || nombreMetodo.includes('transferencia');

  if (!necesitaBanco) { wrap.style.display = 'none'; bancoSel.value = ''; return; }

  const bancos = await cargarBancosDisponiblesCompra();
  if (!bancos.length) { wrap.style.display = 'none'; bancoSel.value = ''; return; }

  bancoSel.innerHTML = '<option value="">Selecciona un banco…</option>' +
    bancos.map(b => `<option value="${b.id}">${esc(b.nombre)}</option>`).join('');
  wrap.style.display = '';
}

async function saldoActualBanco(bancoId) {
  const { data: movs } = await sbClient.from('movimientos_financieros')
    .select('tipo_flujo, monto, monto_moneda_banco').eq('auth_user_id', STATE.userId).eq('banco_id', bancoId).eq('estado', 'completado');
  const { data: banco } = await sbClient.from('bancos').select('saldo_inicial, moneda').eq('id', bancoId).single();
  const monedaBase = STATE.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  const esOtraMoneda = (banco?.moneda||'NIO') !== monedaBase;
  const montoDe = (m) => esOtraMoneda ? Number(m.monto_moneda_banco ?? m.monto) : Number(m.monto);
  const suma = (movs||[]).reduce((s,m) => s + (m.tipo_flujo==='INGRESO' ? montoDe(m) : -montoDe(m)), 0);
  return Number(banco?.saldo_inicial||0) + suma;
}

async function mostrarSelectorBancoCompra(metodoPagoNombre) {
  // Detecta si está activo el formulario rápido de "producto nuevo"
  // o el asistente normal de "Nueva Compra" — cada uno tiene su
  // propio bloque de tarjetas de banco en el HTML, ya que viven en
  // secciones que se ocultan entre sí.
  const enProductoNuevo = document.getElementById('nc-form-producto-nuevo')?.style.display !== 'none';
  const prefijo = enProductoNuevo ? 'pn' : 'nc';

  const metodo = (metodoPagoNombre || '').toLowerCase();
  const elWrapElegir = document.getElementById(`${prefijo}-banco-elegir-wrap`);
  const elWrapElegido = document.getElementById(`nc-banco-elegido-wrap`); // solo existe en el asistente normal
  if (elWrapElegir) elWrapElegir.style.display = 'none';
  if (!enProductoNuevo && elWrapElegido) elWrapElegido.style.display = 'none';
  _bancoElegidoIdCompra = null; _montoBancoConvertidoCompra = null;
  if (!metodo.includes('tarjeta') && !metodo.includes('transferencia')) return;

  const bancos = await cargarBancosDisponiblesCompra();
  if (!bancos.length) return; // sin bancos creados, sigue todo normal

  const monedaBase = STATE.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  const elMetodoTexto = document.getElementById(`${prefijo}-banco-elegir-metodo`);
  if (elMetodoTexto) elMetodoTexto.textContent = metodoPagoNombre;
  const elGrid = document.getElementById(`${prefijo}-banco-elegir-grid`);
  if (elGrid) elGrid.innerHTML = bancos.map(b => `
    <div class="metodo-card" onclick="elegirBancoCompra('${b.id}','${esc(b.nombre)}','${b.moneda||'NIO'}')">
      <span class="mc-icon">🏦</span>
      <span class="mc-name">${esc(b.nombre)}${(b.moneda||'NIO')!==monedaBase ? ` <b style="color:var(--accent)">(${b.moneda})</b>` : ''}</span>
    </div>`).join('');
  if (elWrapElegir) elWrapElegir.style.display = '';
}

async function elegirBancoCompra(bancoId, bancoNombre, monedaBanco) {
  const enProductoNuevo = document.getElementById('nc-form-producto-nuevo')?.style.display !== 'none';
  _bancoElegidoIdCompra = bancoId;

  const monedaBase = STATE.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  const esOtraMoneda = (monedaBanco||'NIO') !== monedaBase;

  if (enProductoNuevo) {
    // En "producto nuevo" no hay una tarjeta de "banco elegido" aparte
    // — se oculta el selector y se continúa directo con el guardado,
    // ya con el banco (y su conversión, si aplica) ya calculados.
    document.getElementById('pn-banco-elegir-wrap').style.display = 'none';
    if (esOtraMoneda) {
      const tasa = Number(STATE.empresaConfig?.tasa_cambio_usd || 0);
      const costo = parseDecimalLocal(document.getElementById('pn-costo')?.value) || 0;
      const stock = parseFloat(document.getElementById('pn-stock')?.value) || 0;
      const total = costo * stock;
      if (tasa) _montoBancoConvertidoCompra = monedaBase === 'NIO' ? round2(total / tasa) : round2(total * tasa);
    }
    if (STATE.esperandoBancoParaProductoNuevo) await crearProductoYComprar();
    return;
  }

  document.getElementById('nc-banco-elegir-wrap').style.display = 'none';
  const { total } = calcularTotales();
  const elNombre = document.getElementById('nc-banco-elegido-nombre');

  if (esOtraMoneda) {
    const tasa = Number(STATE.empresaConfig?.tasa_cambio_usd || 0);
    if (!tasa) {
      elNombre.innerHTML = `${esc(bancoNombre)} <span style="color:var(--danger)">— falta configurar tu tasa de cambio en Caja › Bancos</span>`;
    } else {
      const montoConvertido = monedaBase === 'NIO' ? round2(total / tasa) : round2(total * tasa);
      _montoBancoConvertidoCompra = montoConvertido;
      elNombre.innerHTML = `${esc(bancoNombre)} — se descontará ${monedaBanco==='USD'?'$':'C$'} ${montoConvertido.toLocaleString('es-NI',{minimumFractionDigits:2})}`;
    }
  } else {
    elNombre.textContent = bancoNombre;
  }
  document.getElementById('nc-banco-elegido-wrap').style.display = 'flex';
}

function cancelarSeleccionBancoCompra() {
  const enProductoNuevo = document.getElementById('nc-form-producto-nuevo')?.style.display !== 'none';
  _bancoElegidoIdCompra = null; _montoBancoConvertidoCompra = null;
  STATE.esperandoBancoParaProductoNuevo = false;
  const prefijo = enProductoNuevo ? 'pn' : 'nc';
  document.getElementById(`${prefijo}-metodo-pago`).value = '';
  const elWrap = document.getElementById(`${prefijo}-banco-elegir-wrap`); if (elWrap) elWrap.style.display = 'none';
  if (!enProductoNuevo) document.getElementById('nc-banco-elegido-wrap').style.display = 'none';
  const banner = document.getElementById('pn-banco-espera-banner'); if (banner) banner.style.display = 'none';
}

function round2(n) { return Math.round((Number(n)||0) * 100) / 100; }

// Los campos type="number" en HTML SOLO aceptan punto como separador
// decimal -- pero el teclado numerico de un telefono en español
// muestra COMA. Al escribir "150,50" el navegador descarta la coma en
// silencio y el valor queda "15050" (¡no "150"!) porque simplemente
// concatena los digitos que siguen -- un error financiero grave y
// nada obvio para quien lo escribio. Estos 2 ayudantes resuelven esto
// en los campos de dinero/decimales de Compras, que ahora son
// type="text" en vez de type="number" (los inputs de texto SI dejan
// escribir cualquier caracter, incluida la coma, sin mutilar nada).
function saneaDecimalInput(el) {
  if (!el) return;
  const cursor = el.selectionStart;
  const antes = el.value;
  // Solo digitos, un unico separador (coma o punto, se normaliza a punto)
  let limpio = antes.replace(',', '.').replace(/[^\d.]/g, '');
  const primerPunto = limpio.indexOf('.');
  if (primerPunto !== -1) {
    limpio = limpio.slice(0, primerPunto + 1) + limpio.slice(primerPunto + 1).replace(/\./g, '');
  }
  if (limpio !== antes) {
    el.value = limpio;
    const diff = antes.length - limpio.length;
    if (cursor != null) el.setSelectionRange(cursor - diff, cursor - diff);
  }
}
function parseDecimalLocal(valor) {
  return parseFloat(String(valor ?? '').replace(',', '.'));
}

/* =====================================================
   COMPRA DIRECTA — gasto de contado con un proveedor que NO es
   compra de mercancia. Nunca toca detalle_compras/productos --
   crea la cabecera de compra directo (es_directa=true) y el
   EGRESO en Caja, igual que una compra normal completada.
===================================================== */
function abrirCompraDirecta() {
  document.getElementById('cd-proveedor-select').innerHTML =
    `<option value="">— Sin proveedor —</option>` +
    (STATE.proveedores||[]).filter(p => p.activo !== false).map(p =>
      `<option value="${p.id}">${escHtml(p.nombre)}</option>`
    ).join('');
  document.getElementById('cd-nuevo-proveedor-form').style.display = 'none';
  document.getElementById('cd-prov-nombre').value = '';
  document.getElementById('cd-concepto').value = '';
  document.getElementById('cd-clase').value = 'inventario';
  document.getElementById('cd-monto').value = '';
  const cdRc = document.getElementById('cd-ret-chk'); if (cdRc) cdRc.checked = false;
  document.getElementById('cd-fecha').value = todayISO();
  document.getElementById('cd-observaciones').value = '';
  document.getElementById('cd-error').textContent = '';
  document.getElementById('cd-origen-caja-wrap').style.display = 'none';
  document.getElementById('cd-wrap-banco').style.display = 'none';
  document.getElementById('cd-banco').value = '';
  STATE.proveedorSeleccionadoDirectaCompra = null;
  populateMetodosSelect();
  montarComisionTarjetaCompra('cd', 'cd-wrap-banco', 'cd-metodo-pago', 'cd-monto');
  montarPagoSeparadoCompra('cd', () => {
    const m = parseDecimalLocal(document.getElementById('cd-monto')?.value) || 0;
    const pct = document.getElementById('cd-ret-chk')?.checked ? Math.min(100, Math.max(0, parseFloat(document.getElementById('cd-ret-pct')?.value) || 0)) : 0;
    return Math.round((m - Math.round(m * pct) / 100) * 100) / 100;
  }, ['cd-wrap-banco']);
  ['cd-monto', 'cd-ret-pct', 'cd-ret-chk'].forEach(id => { const e = document.getElementById(id); if (e && !e._psCd) { e._psCd = true; e.addEventListener('input', () => _psCompras.cd && _psCompras.cd.refrescar()); e.addEventListener('change', () => _psCompras.cd && _psCompras.cd.refrescar()); } });
  openModal('modal-compra-directa');

  hayCajaChicaAbiertaHoy().then(abierta => {
    document.getElementById('cd-origen-caja-wrap').style.display = abierta ? '' : 'none';
    if (abierta) document.getElementById('cd-origen-caja').value = 'chica';
  });
}

function onSelectProveedorDirectaCompra() {
  const id = document.getElementById('cd-proveedor-select')?.value;
  STATE.proveedorSeleccionadoDirectaCompra = id ? (STATE.proveedores.find(p => p.id === id) || null) : null;
  if (id) toggleNuevoProveedorDirectaCompra(false);
}

function toggleNuevoProveedorDirectaCompra(mostrar) {
  document.getElementById('cd-nuevo-proveedor-form').style.display = mostrar ? 'block' : 'none';
  if (mostrar) {
    document.getElementById('cd-proveedor-select').value = '';
    STATE.proveedorSeleccionadoDirectaCompra = null;
  }
}

async function guardarNuevoProveedorDirectaCompra() {
  const nombre = document.getElementById('cd-prov-nombre')?.value.trim();
  if (!nombre) { showToast('El nombre del proveedor es requerido', 'error'); return; }
  try {
    setBtnLoading('btn-guardar-proveedor-directa-compra', true);
    const { data, error } = await sbClient.from('proveedores')
      .insert({ auth_user_id: STATE.userId, nombre, activo: true }).select().single();
    if (error) throw error;
    STATE.proveedores.push(data);
    STATE.proveedorSeleccionadoDirectaCompra = data;
    document.getElementById('cd-proveedor-select').innerHTML =
      `<option value="">— Sin proveedor —</option>` +
      STATE.proveedores.filter(p => p.activo !== false).map(p => `<option value="${p.id}">${escHtml(p.nombre)}</option>`).join('');
    document.getElementById('cd-proveedor-select').value = data.id;
    toggleNuevoProveedorDirectaCompra(false);
    showToast('Proveedor guardado');
  } catch (e) {
    showToast('Error al guardar proveedor: ' + (e.message||''), 'error');
  } finally {
    setBtnLoading('btn-guardar-proveedor-directa-compra', false);
  }
}

let _guardandoCompraDirecta = false;
async function guardarCompraDirecta() {
  if (_guardandoCompraDirecta) return;
  _guardandoCompraDirecta = true;
  const b = document.getElementById('cd-btn-guardar'); if (b) b.disabled = true;
  try { await _guardarCompraDirectaInterno(); }
  finally { _guardandoCompraDirecta = false; if (b) { b.disabled = false; b.style.opacity = ''; } }
}
async function _guardarCompraDirectaInterno() {
  const errEl = document.getElementById('cd-error');
  errEl.textContent = '';

  const concepto = document.getElementById('cd-concepto')?.value.trim();
  if (!concepto) { errEl.textContent = 'Escribe de qué es esta compra.'; return; }
  const monto = parseDecimalLocal(document.getElementById('cd-monto')?.value);
  if (!monto || monto <= 0) { errEl.textContent = 'Escribe un monto válido.'; return; }
  const fecha = document.getElementById('cd-fecha')?.value;
  if (!fecha) { errEl.textContent = 'Elige la fecha.'; return; }

  let origenCaja = null;
  if (document.getElementById('cd-origen-caja-wrap').style.display !== 'none') {
    origenCaja = document.getElementById('cd-origen-caja').value;
    if (!origenCaja) { errEl.textContent = 'Indica de dónde sale este dinero.'; return; }
  }

  const metodoSel = document.getElementById('cd-metodo-pago');
  const metodoPagoId = metodoSel?.value || null;
  const metodoPagoNombre = metodoSel?.selectedOptions[0]?.dataset.nombre || 'Efectivo';
  let bancoPagoId = null;
  if (document.getElementById('cd-wrap-banco').style.display !== 'none') {
    bancoPagoId = document.getElementById('cd-banco').value || null;
    if (!bancoPagoId) { errEl.textContent = 'Indica de qué banco sale este pago.'; return; }
  }
  // 🔒 Solo el EFECTIVO pagado HOY puede salir de Caja Chica. Si se paga por banco/transferencia/tarjeta,
  // o la compra es de otro día (ya contado y cerrado), el dinero no sale de la gaveta de Caja Chica.
  if (origenCaja === 'chica' && (bancoPagoId || !/efectivo/i.test(metodoPagoNombre || '') || fecha !== todayISO())) origenCaja = 'general';
  const observaciones = document.getElementById('cd-observaciones')?.value.trim() || null;
  const proveedor = STATE.proveedorSeleccionadoDirectaCompra;
  // Retención de IR practicada al proveedor (opcional). Sale de Caja el neto; la retención queda por pagar a la DGI.
  const cdRetOn = !!document.getElementById('cd-ret-chk')?.checked;
  const cdRetPct = Math.min(100, Math.max(0, parseFloat(document.getElementById('cd-ret-pct')?.value) || 0));
  const cdRet = cdRetOn ? Math.round(monto * cdRetPct) / 100 : 0;
  const cdNeto = Math.round((monto - cdRet) * 100) / 100;

  // ➗ Pago separado (opcional)
  let psLineas = null;
  if (pagoSeparadoCompraActivo('cd')) {
    if (origenCaja === 'chica' && fecha !== todayISO()) origenCaja = 'general';
    const r = await validarPagoSeparadoCompra('cd', cdNeto, origenCaja);
    if (r.cancelado) return;
    if (r.error) { errEl.textContent = r.error; return; }
    psLineas = r.lineas;
  }

  if (!psLineas && !bancoPagoId && /efectivo/i.test(metodoPagoNombre) && window.AvisoEfectivo) {
    const seguir = await window.AvisoEfectivo.verificar({ sb: sbClient, userId: STATE.userId, monto: cdNeto, origenCaja });
    if (!seguir) return;
  }

  let comision = null;
  if (!psLineas) { try { comision = leerComisionTarjetaCompra('cd'); } catch (eCom) { errEl.textContent = eCom.message; return; } }

  setBtnLoading('cd-btn-guardar', true);
  try {
    const { data: numData } = await sbClient.rpc('siguiente_numero_compra', { p_user_id: STATE.userId });
    const numero = numData || ('C-' + String(Date.now()).slice(-6));

    // Cabecera de compra -- SIN detalle_compras, SIN tocar productos.
    // es_directa=true marca claramente que esta compra no tiene
    // lineas de producto, para que el detalle la muestre bien.
    const { data: compra, error: errCompra } = await sbClient.from('compras').insert({
      auth_user_id: STATE.userId, numero,
      proveedor_id: proveedor?.id || null, proveedor_nombre: proveedor?.nombre || null,
      fecha, subtotal: monto, descuento_total: 0, iva_porcentaje: 0, iva_monto: 0, total: monto,
      metodo_pago_id: psLineas ? null : metodoPagoId, metodo_pago_nombre: psLineas ? _psCompras.cd.nombreMetodo(psLineas) : metodoPagoNombre,
      estado: 'completada', es_directa: true, concepto, observaciones,
      ...(cdRet > 0 ? { retencion_ir_monto: cdRet, retencion_ir_porcentaje: cdRetPct } : {}),
      clase_costo: document.getElementById('cd-clase')?.value === 'servicio' ? 'servicio' : 'inventario',
      usuario_nombre: STATE.currentUser?.nombre || STATE.userEmail?.split('@')[0] || 'Usuario',
    }).select().single();
    if (errCompra) throw errCompra;

    // Registrar el EGRESO en Caja -- mismo mecanismo exacto que una
    // compra normal completada (saldo encadenado real, no solo un
    // monto suelto).
    if (psLineas) {
      const rps = await registrarEgresosPagoSeparadoCompra(psLineas, {
        concepto: `Compra directa ${numero} — ${concepto}${cdRet > 0 ? ` (neto de retención IR ${cdRetPct}%)` : ''}`,
        compraId: compra.id, fecha, origenCaja, observaciones: `Proveedor: ${proveedor?.nombre || 'Sin proveedor'}`,
      });
      // Con pago separado el documento NO se liga a una sola parte: así Contabilidad (Ubicación del dinero) toma TODAS sus partes por la referencia.
      if (!rps.ok) showToast('La compra se guardó, pero el pago separado no se pudo registrar en Caja (no quedó nada a medias). Anula la compra y vuelve a hacerla. ' + rps.error, 'error');
    }
    if (!psLineas) {
      const { data: movResult } = await sbClient.from('movimientos_financieros')
        .select('saldo_resultante').eq('auth_user_id', STATE.userId).eq('estado', 'completado')
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      const saldoAnt = movResult ? Number(movResult.saldo_resultante) : 0;
      const saldoRes = saldoAnt - cdNeto;

      const { data: mov, error: errMov } = await sbClient.from('movimientos_financieros').insert({
        auth_user_id: STATE.userId, tipo_flujo: 'EGRESO', tipo_movimiento: 'COMPRA',
        concepto: `Compra directa ${numero} — ${concepto}${cdRet > 0 ? ` (neto de retención IR ${cdRetPct}%)` : ''}`, monto: cdNeto,
        saldo_anterior: saldoAnt, saldo_resultante: saldoRes,
        metodo_pago_id: metodoPagoId, metodo_pago_nombre: metodoPagoNombre, banco_id: bancoPagoId,
        origen_caja: origenCaja || null, referencia_tipo: 'compra', referencia_id: compra.id,
        observaciones: `Proveedor: ${proveedor?.nombre || 'Sin proveedor'}`, fecha,
      }).select().single();
      if (errMov) showToast('La compra se guardó, pero no se pudo registrar en Caja: ' + errMov.message, 'error');
      else {
        await sbClient.from('compras').update({ movimiento_caja_id: mov.id }).eq('id', compra.id);
        await registrarComisionTarjetaCompra(comision, { fecha, metodoId: metodoPagoId, metodoNombre: metodoPagoNombre, bancoId: bancoPagoId,
          origenCaja, descripcion: `Compra directa ${numero} — ${concepto}`, origenId: compra.id });
      }
    }

    if (cdRet > 0) {
      const { error: eRetD } = await sbClient.from('retenciones_ir').insert({
        auth_user_id: STATE.userId, lado: 'por_pagar', origen: 'compra', compra_id: compra.id, estado: 'pendiente',
        contraparte_nombre: proveedor?.nombre || null, fecha, base: monto, porcentaje: cdRetPct, monto: cdRet,
      });
      if (eRetD) { console.warn('Retención IR no registrada:', eRetD); showToast('Compra guardada, pero no se registró la retención en Impuestos: ' + eRetD.message, 'warning'); }
    }

    // Métricas del proveedor -- igual que en una compra normal
    if (proveedor?.id) {
      await sbClient.from('proveedores').update({
        ultima_compra: fecha,
        monto_acumulado: Number(proveedor.monto_acumulado||0) + monto,
        total_compras: Number(proveedor.total_compras||0) + 1,
      }).eq('id', proveedor.id).eq('auth_user_id', STATE.userId);
    }

    closeModal('modal-compra-directa');
    showToast(`Compra directa ${compra.numero} registrada`);
    await Promise.allSettled([loadCompras(), loadProveedores()]);
  } catch (e) {
    console.error('guardarCompraDirecta:', e);
    errEl.textContent = 'Error al guardar: ' + (e.message||'');
  } finally {
    setBtnLoading('cd-btn-guardar', false);
  }
}

// Comisión opcional por pagar con tarjeta (si el proveedor la cobra):
// gasto aparte + su egreso del mismo banco, ligados a la compra.
function montarComisionTarjetaCompra(prefijo, despuesDe, metodo, monto) {
  if (!window.N360ComisionPago) return;
  N360ComisionPago.montar({ prefijo, despuesDe, metodo, monto });
  N360ComisionPago.limpiar(prefijo); N360ComisionPago.actualizar(prefijo);
}
function leerComisionTarjetaCompra(prefijo) {
  return window.N360ComisionPago ? N360ComisionPago.leer(prefijo) : null; // lanza Error si falta un dato
}
async function registrarComisionTarjetaCompra(comision, d) {
  if (!comision || !window.N360ComisionPago) return;
  const r = await N360ComisionPago.registrar(sbClient, { userId: STATE.userId, comision, ...d, origenTipo: 'compra' });
  if (!r.ok) { console.error('Comisión por pago con tarjeta:', r.error); showToast('La compra se guardó, pero no se pudo registrar la comisión de la tarjeta. Regístrala en Gastos.', 'warning'); }
}

// Evita guardar la misma compra dos veces con doble clic: el botón se apagaba recién
// después de varias revisiones (banco, aviso de efectivo) y un segundo clic rápido
// alcanzaba a entrar (pasó el 29-oct: C-000315 quedó dos veces, a 0.14 s).
let _guardandoCompra = false;
async function guardarCompra() {
  if (_guardandoCompra) return;
  _guardandoCompra = true;
  const b = document.getElementById('nc-btn-save'); if (b) b.disabled = true;
  try { await _guardarCompraInterno(); }
  finally { _guardandoCompra = false; if (b) { b.disabled = false; b.style.opacity = ''; } }
}
async function _guardarCompraInterno() {
  if (STATE.carrito.length === 0) {
    showToast('El carrito está vacío', 'error');
    return;
  }

  // Modo Orden de Compra: nunca toca Caja ni Inventario — se guarda
  // aparte, en su propia tabla, y esta función termina aquí.
  if (STATE.modoOrden) {
    await guardarOrdenCompra();
    return;
  }
  // Al crédito: todo en un solo paso en la base; nunca toca Caja.
  if (esCompraCredito()) {
    await guardarCompraCredito();
    return;
  }

  const { subtotal, descTotal, ivaTotal, total } = calcularTotales();
  const metodoPagoSel = document.getElementById('nc-metodo-pago');
  const metodoPagoId  = metodoPagoSel?.value || null;
  const metodoPagoNombre = metodoPagoSel?.options[metodoPagoSel.selectedIndex]?.getAttribute('data-nombre') || 'Efectivo';
  const estado        = document.getElementById('nc-estado')?.value || 'completada';
  const observaciones = document.getElementById('nc-observaciones')?.value.trim() || null;
  const fecha         = document.getElementById('nc-fecha')?.value || todayISO();
  // Retención de IR practicada al proveedor (opcional): solo en compras pagadas de contado.
  const retChk = document.getElementById('nc-ret-chk')?.checked;
  const retPct = Math.min(100, Math.max(0, parseFloat(document.getElementById('nc-ret-pct')?.value) || 0));
  const retMonto = (retChk && estado === 'completada') ? Math.round(Math.max(subtotal - descTotal, 0) * retPct) / 100 : 0;
  const retNeto = Math.round((total - retMonto) * 100) / 100;

  // Obligatorio solo si hay Caja Chica abierta hoy y la compra queda
  // "completada" (afecta Caja de inmediato) — si no hay ninguna
  // abierta, el select ni se muestra y sale de la Caja general sin
  // preguntar nada, igual que siempre.
  let origenCaja = null;
  if (estado === 'completada' && document.getElementById('nc-origen-caja-wrap').style.display !== 'none') {
    origenCaja = document.getElementById('nc-origen-caja').value;
    if (!origenCaja) { showToast('Indica de dónde sale este dinero (Caja Chica o Caja General)', 'error'); return; }
  }

  // 🔒 Solo el EFECTIVO pagado HOY puede salir de Caja Chica (ver compra directa).
  const psActivo = estado === 'completada' && pagoSeparadoCompraActivo('nc');
  if (origenCaja === 'chica' && !psActivo && (_bancoElegidoIdCompra || !/efectivo/i.test(metodoPagoNombre || '') || fecha !== todayISO())) origenCaja = 'general';
  if (origenCaja === 'chica' && psActivo && fecha !== todayISO()) origenCaja = 'general';

  // ➗ Pago separado: valida las partes (suma = lo que sale de Caja, bancos y efectivo).
  let psLineas = null;
  if (psActivo) {
    const r = await validarPagoSeparadoCompra('nc', retNeto, origenCaja);
    if (r.cancelado) return;
    if (r.error) { showToast(r.error, 'error'); return; }
    psLineas = r.lineas;
  }

  // Si se eligió un banco para este egreso, se valida que tenga saldo
  // suficiente ANTES de guardar nada — a diferencia de un ingreso, un
  // banco específico nunca debería poder quedar en negativo.
  if (!psLineas && _bancoElegidoIdCompra && estado === 'completada') {
    const bancoInfo = (await cargarBancosDisponiblesCompra()).find(b => b.id === _bancoElegidoIdCompra);
    const monedaBase = STATE.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
    const esOtraMoneda = bancoInfo && (bancoInfo.moneda||'NIO') !== monedaBase;
    if (esOtraMoneda && !STATE.empresaConfig?.tasa_cambio_usd) {
      showToast('Falta configurar tu tasa de cambio en Caja › Bancos antes de continuar', 'error');
      return;
    }
    if (esOtraMoneda && retMonto > 0) { showToast('La retención de IR no se puede combinar con un banco en otra moneda. Quita la retención o usa otro banco.', 'error'); return; }
    const montoADescontar = esOtraMoneda ? _montoBancoConvertidoCompra : retNeto;
    const saldoBanco = await saldoActualBanco(_bancoElegidoIdCompra);
    if (montoADescontar > saldoBanco + 0.01) {
      showToast(`Saldo insuficiente en ${bancoInfo?.nombre || 'ese banco'} — tiene ${saldoBanco.toLocaleString('es-NI',{minimumFractionDigits:2})} disponible`, 'error');
      return;
    }
  }

  // Aviso (no bloqueante): pago en efectivo mayor al efectivo disponible.
  if (!psLineas && estado === 'completada' && !_bancoElegidoIdCompra && /efectivo/i.test(metodoPagoNombre) && window.AvisoEfectivo) {
    const seguir = await window.AvisoEfectivo.verificar({ sb: sbClient, userId: STATE.userId, monto: retNeto, origenCaja });
    if (!seguir) return;
  }

  let comision = null;
  if (estado === 'completada' && !psLineas) {
    try { comision = leerComisionTarjetaCompra('nc'); } catch (eCom) { showToast(eCom.message, 'error'); return; }
  }

  setBtnLoading('nc-btn-save', true);

  try {
    // 1. Número de compra
    const { data: numData } = await sbClient
      .rpc('siguiente_numero_compra', { p_user_id: STATE.userId });
    const numero = numData || ('C-' + String(Date.now()).slice(-6));

    // 2. Crear cabecera de compra
    const { data: compra, error: errCompra } = await sbClient
      .from('compras')
      .insert({
        auth_user_id:       STATE.userId,
        numero,
        proveedor_id:       STATE.proveedorSeleccionado?.id || null,
        proveedor_nombre:   STATE.proveedorSeleccionado?.nombre || null,
        fecha,
        subtotal,
        descuento_total:    descTotal,
        iva_porcentaje:     STATE.ivaActivo ? STATE.ivaPorcentaje : 0,
        iva_monto:          ivaTotal,
        total,
        metodo_pago_id:     psLineas ? null : (metodoPagoId  || null),
        metodo_pago_nombre: psLineas ? _psCompras.nc.nombreMetodo(psLineas) : metodoPagoNombre,
        estado,
        observaciones,
        usuario_nombre:     STATE.currentUser?.nombre || STATE.userEmail?.split('@')[0] || 'Usuario',
        ...(retMonto > 0 ? { retencion_ir_monto: retMonto, retencion_ir_porcentaje: retPct } : {}),
      })
      .select()
      .single();

    if (errCompra) throw errCompra;

    // 3. Insertar líneas de detalle y actualizar stock de productos
    for (const linea of STATE.carrito) {
      // Suma el stock de forma ATÓMICA, en un solo paso dentro de la
      // propia base de datos -- ya no se lee/calcula/escribe desde
      // aquí, eliminando de raíz el riesgo de basarse en un dato
      // viejo si algo más tocó este mismo producto al mismo tiempo.
      // Si la línea se compró en otra unidad (ej. quintales y se vende en
      // libras), al inventario, al detalle y a los lotes entra SIEMPRE la
      // cantidad convertida a la unidad de venta; el dinero no cambia.
      const factor     = factorLinea(linea);
      const cantInv    = Math.round(Number(linea.cantidad) * factor * 10000) / 10000;
      const costoInv   = factor > 1 ? Math.round((Number(linea.costoUnitario) / factor) * 10000) / 10000 : linea.costoUnitario;
      const stockAntesReferencia = Number(linea.producto.stock_actual || 0); // solo de referencia visual
      let stockDespues = stockAntesReferencia + Number(cantInv);
      let stockAntes = stockAntesReferencia;

      const { data: resultadoStock, error: errStock } = await sbClient
        .rpc('incrementar_stock_producto', {
          p_producto_id: linea.producto.id,
          p_auth_user_id: STATE.userId,
          p_cantidad: Number(cantInv),
        });

      if (!errStock && resultadoStock && resultadoStock.length) {
        // Caso normal: usa el valor REAL devuelto por la base de datos
        // (más confiable que cualquier cálculo hecho aquí en JS).
        stockDespues = Number(resultadoStock[0].stock_actual);
        stockAntes = Math.round((stockDespues - Number(cantInv)) * 1000) / 1000;
      } else {
        // Caso rarísimo: el producto no se encontró para actualizar.
        // NUNCA se le muestra esto al cliente ni se interrumpe su
        // compra -- queda registrado en silencio para que el dueño
        // del sistema lo revise con calma, sin arriesgar duplicar
        // inventario por una corrección tardía.
        try {
          await sbClient.from('log_stock_fallido').insert({
            auth_user_id: STATE.userId, compra_id: compra.id,
            producto_id: linea.producto.id, producto_nombre: linea.producto.nombre,
            cantidad_no_aplicada: cantInv,
            motivo: errStock ? String(errStock.message || errStock) : 'La actualización no encontró el producto (0 filas afectadas)',
          });
        } catch (eLog) { console.warn('No se pudo registrar en log_stock_fallido:', eLog); }
      }

      // Costo promedio ponderado (opcional: solo si el negocio lo activó en Configuración).
      // nuevo = (stock_antes × costo_actual + cantidad × costo_compra) / stock_después
      // Si no había stock (o era negativo), el costo pasa a ser el de esta compra.
      let cpCostoAntes = null, cpCostoNuevo = null;
      if (STATE.empresaConfig?.costo_promedio_activo === true && linea.producto.tipo_costo !== 'escala' && !linea.esRegalia && Number(costoInv) > 0) {
        try {
          const { data: pc } = await sbClient.from('productos').select('costo').eq('id', linea.producto.id).eq('auth_user_id', STATE.userId).maybeSingle();
          if (pc) {
            cpCostoAntes = Number(pc.costo || 0);
            const base = Math.max(stockAntes, 0);
            cpCostoNuevo = stockDespues > 0
              ? round2((base * cpCostoAntes + Number(cantInv) * Number(costoInv)) / (base + Number(cantInv)))
              : round2(Number(costoInv));
          }
        } catch (eCp) { console.warn('Costo promedio no calculado:', eCp); cpCostoAntes = cpCostoNuevo = null; }
      }

      // a. Detalle
      const { error: errDet } = await sbClient.from('detalle_compras').insert({
        auth_user_id:   STATE.userId,
        compra_id:      compra.id,
        producto_id:    linea.producto.id,
        producto_nombre:linea.producto.nombre,
        producto_sku:   linea.producto.sku || null,
        cantidad:       cantInv,
        costo_unitario: costoInv,
        ...(factor > 1 ? {
          cantidad_comprada:     Number(linea.cantidad),
          unidad_compra_codigo:  linea.producto.unidad_compra_codigo,
          factor_compra:         factor,
        } : {}),
        descuento:      linea.descuento || 0,
        iva_porcentaje: linea.ivaPorc   || 0,
        iva_monto:      linea.ivaMonto  || 0,
        subtotal:       linea.subtotal,
        stock_antes:    stockAntes,
        stock_despues:  stockDespues,
        es_regalia:     !!linea.esRegalia,
        ...(cpCostoNuevo !== null ? { costo_antes: cpCostoAntes, costo_despues: cpCostoNuevo } : {}),
      });
      if (errDet) throw errDet;
      if (cpCostoNuevo !== null) {
        const { error: eCosto } = await sbClient.from('productos').update({ costo: cpCostoNuevo, updated_at: new Date().toISOString() })
          .eq('id', linea.producto.id).eq('auth_user_id', STATE.userId);
        if (eCosto) console.warn('No se pudo actualizar el costo promedio (la compra y el stock ya quedaron bien):', eCosto);
      }

      // c. Registrar el lote (si el negocio activó Lotes y Vencimientos,
      // y se indicó una fecha de vencimiento para este producto). Esto
      // es una capa aparte — nunca afecta el stock_actual de arriba,
      // que ya se actualizó igual que siempre.
      if (STATE.empresaConfig?.maneja_lotes_vencimiento === true && linea.fechaVencimiento) {
        const { error: errLote } = await sbClient.from('producto_lotes').insert({
          auth_user_id:      STATE.userId,
          producto_id:       linea.producto.id,
          numero_lote:       linea.numeroLote || null,
          fecha_vencimiento: linea.fechaVencimiento,
          cantidad_inicial:  cantInv,
          cantidad_actual:   cantInv,
          costo_unitario:    costoInv,
          compra_id:         compra.id,
        });
        if (errLote) console.warn('No se pudo registrar el lote (la compra y el stock ya quedaron bien):', errLote);
      }
    }

    // 4. Registrar movimiento en Caja (solo si estado = completada)
    // Compras → Caja (la arquitectura correcta)
    // Una compra transforma Dinero → Inventario
    // Resultado: Capital disponible disminuye. Ingresos NO cambian.
    if (estado === 'completada' && psLineas) {
      // ➗ Pago separado: una salida de Caja por cada parte (todo o nada).
      const rps = await registrarEgresosPagoSeparadoCompra(psLineas, {
        concepto: retMonto > 0 ? `Compra ${numero} (neto de retención IR ${retPct}%)` : `Compra ${numero}`,
        compraId: compra.id, fecha, origenCaja,
        observaciones: `Proveedor: ${STATE.proveedorSeleccionado?.nombre || 'Sin proveedor'}`,
      });
      // Con pago separado el documento NO se liga a una sola parte: así Contabilidad (Ubicación del dinero) toma TODAS sus partes por la referencia.
      if (!rps.ok) showToast('La compra se guardó, pero el pago separado no se pudo registrar en Caja (no quedó nada a medias). Anula la compra y vuelve a hacerla. ' + rps.error, 'error');
    } else if (estado === 'completada') {
      const { data: movResult } = await sbClient
        .from('movimientos_financieros')
        .select('saldo_resultante')
        .eq('auth_user_id', STATE.userId)
        .eq('estado', 'completado')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const saldoAnt = movResult ? Number(movResult.saldo_resultante) : 0;
      const saldoRes = saldoAnt - retNeto; // Compra = EGRESO (neto de la retención de IR, si hay)

      const { data: mov, error: errMov } = await sbClient
        .from('movimientos_financieros')
        .insert({
          auth_user_id:       STATE.userId,
          tipo_flujo:         'EGRESO',
          tipo_movimiento:    'COMPRA',
          concepto:           retMonto > 0 ? `Compra ${numero} (neto de retención IR ${retPct}%)` : `Compra ${numero}`,
          monto:              retNeto,
          saldo_anterior:     saldoAnt,
          saldo_resultante:   saldoRes,
          metodo_pago_id:     metodoPagoId  || null,
          metodo_pago_nombre: metodoPagoNombre,
          banco_id:           _bancoElegidoIdCompra || null,
          monto_moneda_banco: _bancoElegidoIdCompra ? (_montoBancoConvertidoCompra ?? null) : null,
          origen_caja:        origenCaja || null,
          referencia_tipo:    'compra',
          referencia_id:      compra.id,
          observaciones:      `Proveedor: ${STATE.proveedorSeleccionado?.nombre || 'Sin proveedor'}`,
          fecha,
        })
        .select()
        .single();

      if (errMov) console.warn('Movimiento caja no registrado:', errMov);

      // Guardar referencia al movimiento en la compra
      if (mov) {
        await sbClient.from('compras')
          .update({ movimiento_caja_id: mov.id })
          .eq('id', compra.id);
        await registrarComisionTarjetaCompra(comision, { fecha, metodoId: metodoPagoId, metodoNombre: metodoPagoNombre,
          bancoId: _bancoElegidoIdCompra || null, origenCaja, descripcion: `Compra ${numero}${STATE.proveedorSeleccionado?.nombre ? ' — ' + STATE.proveedorSeleccionado.nombre : ''}`, origenId: compra.id });
      }
    }

    // 4.5 Retención de IR practicada: queda por pagar a la DGI (módulo Impuestos)
    if (retMonto > 0) {
      const { error: eRet } = await sbClient.from('retenciones_ir').insert({
        auth_user_id: STATE.userId, lado: 'por_pagar', origen: 'compra', compra_id: compra.id, estado: 'pendiente',
        contraparte_nombre: STATE.proveedorSeleccionado?.nombre || null, fecha,
        base: Math.round(Math.max(subtotal - descTotal, 0) * 100) / 100, porcentaje: retPct, monto: retMonto,
      });
      if (eRet) { console.warn('Retención IR no registrada:', eRet); showToast('Compra guardada, pero no se registró la retención en Impuestos: ' + eRet.message, 'warning'); }
    }

    // 5. Actualizar métricas del proveedor
    if (STATE.proveedorSeleccionado?.id) {
      const prov = STATE.proveedorSeleccionado;
      await sbClient.from('proveedores').update({
        ultima_compra:  fecha,
        monto_acumulado: Number(prov.monto_acumulado || 0) + total,
        total_compras:  Number(prov.total_compras || 0) + 1,
      }).eq('id', prov.id).eq('auth_user_id', STATE.userId);
    }

    // 5.5. Si esta compra vino de convertir una Orden de Compra, se
    // marca esa orden como "convertida" y se enlaza a la compra real
    // resultante — así nunca se puede convertir la misma orden dos veces.
    if (STATE.ordenConvirtiendoId) {
      await sbClient.from('ordenes_compra')
        .update({ estado: 'convertida', compra_id: compra.id, updated_at: new Date().toISOString() })
        .eq('id', STATE.ordenConvirtiendoId).eq('auth_user_id', STATE.userId);
    }

    // 6. Cerrar modal y recargar
    closeModal('modal-nueva-compra');
    showToast(STATE.ordenConvirtiendoId ? `Orden convertida — Compra ${numero} registrada` : `Compra ${numero} registrada correctamente`);
    // Agroservicio: aviso de en qué área de bodega va cada producto (solo lectura).
    if (STATE.empresaConfig?.usa_modulo_agro === true && window.N360AgroBodega) {
      N360AgroBodega.avisarCompra(sbClient, STATE.userId, (STATE.carrito || []).map(l => l?.producto?.id || l?.producto_id || null));
    }
    STATE.ordenConvirtiendoId = null;

    // Actualizar cache localStorage para que Dashboard lo lea desde Caja
    try {
      localStorage.setItem('n360_caja_updated', new Date().toISOString());
    } catch(e) {}

    await Promise.allSettled([loadKPIs(), loadCompras(), loadProveedores(), loadProductosDisponibles()]);

    // Series del proveedor (solo si el negocio activó números de serie). No bloquea ni cambia la compra.
    try {
      if (window.N360Series && STATE.empresaConfig?.usa_numero_serie === true) {
        window.N360Series.despuesDeCompra({ sb: sbClient, userId: STATE.userId, empresaConfig: STATE.empresaConfig, compraId: compra.id, numero, fecha,
          proveedor: STATE.proveedorSeleccionado ? { id: STATE.proveedorSeleccionado.id, nombre: STATE.proveedorSeleccionado.nombre } : null });
      }
    } catch (eSer) { console.warn('series compra:', eSer); }

  } catch(e) {
    console.error('guardarCompra:', e);
    showToast('Error al guardar la compra: ' + (e.message || ''), 'error');
  } finally {
    setBtnLoading('nc-btn-save', false);
  }
}

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/* ============================================================
   ÓRDENES DE COMPRA — solicitud/cotización al proveedor. Nunca toca
   Caja ni Inventario. Se convierte en una Compra real (que sí lo
   hace) reutilizando exactamente guardarCompra().
   ============================================================ */
async function guardarOrdenCompra() {
  const { subtotal, descTotal, ivaTotal, total } = calcularTotales();
  const observaciones = document.getElementById('nc-observaciones')?.value.trim() || null;
  const fecha = document.getElementById('nc-fecha')?.value || todayISO();

  setBtnLoading('nc-btn-save', true);
  try {
    const { data: numData } = await sbClient.rpc('siguiente_numero_orden_compra', { p_user_id: STATE.userId });
    const numero = numData || ('OC-' + String(Date.now()).slice(-6));

    const { data: orden, error: errOrden } = await sbClient.from('ordenes_compra').insert({
      auth_user_id:     STATE.userId,
      numero,
      proveedor_id:      STATE.proveedorSeleccionado?.id || null,
      proveedor_nombre:  STATE.proveedorSeleccionado?.nombre || null,
      fecha,
      subtotal, descuento_total: descTotal, iva_porcentaje: STATE.ivaActivo ? STATE.ivaPorcentaje : 0,
      iva_monto: ivaTotal, total,
      ...((document.getElementById('nc-ret-chk')?.checked && (parseFloat(document.getElementById('nc-ret-pct')?.value) || 0) > 0)
        ? { retencion_ir_porcentaje: Math.min(100, Math.max(0, parseFloat(document.getElementById('nc-ret-pct').value) || 0)) } : {}),
      estado: 'pendiente',
      observaciones,
      usuario_nombre: STATE.currentUser?.nombre || STATE.userEmail?.split('@')[0] || 'Usuario',
    }).select().single();
    if (errOrden) throw errOrden;

    const detallesPayload = STATE.carrito.map(l => ({
      auth_user_id: STATE.userId, orden_compra_id: orden.id,
      producto_id: l.producto.id, producto_nombre: l.producto.nombre, producto_sku: l.producto.sku || null,
      cantidad: Math.round(l.cantidad * factorLinea(l) * 10000) / 10000,
      costo_unitario: factorLinea(l) > 1 ? Math.round((l.costoUnitario / factorLinea(l)) * 10000) / 10000 : l.costoUnitario,
      descuento: l.descuento || 0,
      iva_porcentaje: l.ivaPorc || 0, iva_monto: l.ivaMonto || 0, subtotal: l.subtotal,
    }));
    const { error: errDet } = await sbClient.from('orden_compra_detalles').insert(detallesPayload);
    if (errDet) throw errDet;

    closeModal('modal-nueva-compra');
    showToast(`Orden de compra ${numero} guardada — no afecta Caja ni Inventario`);
    STATE.modoOrden = false;
    await cargarOrdenesCompra();
  } catch (e) {
    console.error('guardarOrdenCompra:', e);
    showToast('Error al guardar la orden: ' + (e.message || ''), 'error');
  } finally {
    setBtnLoading('nc-btn-save', false);
  }
}

async function cargarOrdenesCompra() {
  const tbody = document.getElementById('ordenes-tbody');
  try {
    const { data, error } = await sbClient.from('ordenes_compra')
      .select('*, orden_compra_detalles(id)').eq('auth_user_id', STATE.userId)
      .order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    STATE.ordenesCompra = data || [];
    renderOrdenesCompra();
  } catch (e) {
    console.error('cargarOrdenesCompra:', e);
    if (tbody) tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">No se pudieron cargar las órdenes</td></tr>`;
  }
}

function renderOrdenesCompra() {
  const tbody = document.getElementById('ordenes-tbody');
  if (!tbody) return;
  if (!STATE.ordenesCompra.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Todavía no has creado ninguna orden de compra</td></tr>`;
    return;
  }
  const badgeEstado = { pendiente: 'badge-pendiente', convertida: 'badge-activo', cancelada: 'badge-inactivo' };
  const labelEstado  = { pendiente: 'Pendiente', convertida: 'Convertida', cancelada: 'Cancelada' };

  tbody.innerHTML = STATE.ordenesCompra.map(o => `
    <tr>
      <td style="font-weight:600">${esc(o.numero)}</td>
      <td>${fmtDate(o.fecha)}</td>
      <td>${esc(o.proveedor_nombre || 'Sin proveedor')}</td>
      <td>${(o.orden_compra_detalles || []).length} producto(s)</td>
      <td class="th-right">${fmt(o.total)}</td>
      <td><span class="status-badge ${badgeEstado[o.estado] || ''}">${labelEstado[o.estado] || o.estado}</span></td>
      <td class="td-actions">
        <div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end">
          <button class="btn-icon" title="Descargar PDF" onclick="exportarPDFOrdenCompra('${o.id}')">📄</button>
          ${o.estado === 'pendiente' ? `
            <button class="btn-secondary" style="padding:6px 10px;font-size:12px" onclick="convertirOrdenACompra('${o.id}')">✅ Convertir en Compra</button>
            <button class="btn-icon btn-icon-danger" title="Cancelar orden" onclick="cancelarOrdenCompra('${o.id}')">🗑️</button>
          ` : ''}
        </div>
      </td>
    </tr>`).join('');
}

// Trae la orden + sus productos, y los deja listos en el mismo
// carrito que usa "Nueva Compra" — así el usuario solo revisa y
// confirma, sin volver a escribir nada. Al guardar, se llama a la
// MISMA guardarCompra() de siempre (la que sí toca Caja e Inventario).
async function convertirOrdenACompra(ordenId) {
  try {
    const { data: orden, error: errOrden } = await sbClient.from('ordenes_compra')
      .select('*').eq('id', ordenId).eq('auth_user_id', STATE.userId).maybeSingle();
    if (errOrden) throw errOrden;
    if (!orden) { showToast('Orden no encontrada', 'error'); return; }
    if (orden.estado !== 'pendiente') { showToast('Esta orden ya no está pendiente', 'error'); return; }

    const { data: detalles, error: errDet } = await sbClient.from('orden_compra_detalles')
      .select('*').eq('orden_compra_id', ordenId);
    if (errDet) throw errDet;

    // Se reconstruye cada línea del carrito con el producto ACTUAL
    // (precio/stock de hoy) — si algún producto ya no existe, se avisa
    // y se omite esa línea en vez de romper toda la conversión.
    const productosDisponibles = STATE.productos || [];
    const carritoReconstruido = [];
    const faltantes = [];
    for (const d of (detalles || [])) {
      const prod = productosDisponibles.find(p => p.id === d.producto_id);
      if (!prod) { faltantes.push(d.producto_nombre); continue; }
      const linea = {
        producto: prod, cantidad: Number(d.cantidad), costoUnitario: Number(d.costo_unitario),
        descuento: Number(d.descuento) || 0, ivaPorc: 0, ivaMonto: 0, subtotal: 0,
      };
      recalcularLinea(linea);
      carritoReconstruido.push(linea);
    }
    if (faltantes.length) {
      showToast(`${faltantes.length} producto(s) de la orden ya no existen y se omitieron: ${faltantes.join(', ')}`, 'warning');
    }
    if (!carritoReconstruido.length) {
      showToast('Ningún producto de esta orden sigue disponible para comprar', 'error');
      return;
    }

    STATE.carrito = carritoReconstruido;
    STATE.proveedorSeleccionado = orden.proveedor_id ? { id: orden.proveedor_id, nombre: orden.proveedor_nombre } : null;
    STATE.ivaActivo = Number(orden.iva_porcentaje) > 0;
    STATE.ivaPorcentaje = Number(orden.iva_porcentaje) || 15;
    STATE.metodoPagoSeleccionado = null;
    STATE.estadoCompra = 'completada';
    STATE.observacionesCompra = `Desde orden ${orden.numero}`;
    STATE.modoOrden = false; // ¡ojo! esto YA se guarda como compra real
    STATE.ordenConvirtiendoId = ordenId;
    STATE.pasoActual = 1;

    resetNuevaCompraUI();
    // La retención de IR que se planeó en la orden pasa a la compra (se puede cambiar o quitar antes de confirmar).
    if (Number(orden.retencion_ir_porcentaje) > 0) {
      const rcOrd = document.getElementById('nc-ret-chk'), rpOrd = document.getElementById('nc-ret-pct');
      if (rcOrd) rcOrd.checked = true;
      if (rpOrd) rpOrd.value = String(Number(orden.retencion_ir_porcentaje));
    }
    actualizarTextosModoOrden();
    if (typeof llenarSelectProveedores === 'function') llenarSelectProveedores();
    const selProv = document.getElementById('nc-proveedor-select');
    if (selProv && STATE.proveedorSeleccionado?.id) selProv.value = STATE.proveedorSeleccionado.id;
    montarComisionTarjetaCompra('nc', 'nc-banco-elegido-wrap', 'nc-metodo-pago', () => calcularTotales().total);
   openModal('modal-nueva-compra');
    // Se salta directo al carrito ya lleno — el usuario revisa/ajusta
    // y avanza normalmente por el resto del asistente (método de pago,
    // observaciones, etc.) hasta confirmar en el último paso.
    irAPaso(3);
    renderCarrito();

    hayCajaChicaAbiertaHoy().then(abierta => {
      STATE.cajaChicaAbiertaHoy = abierta;
      toggleOrigenCajaCompra();
    });
  } catch (e) {
    console.error('convertirOrdenACompra:', e);
    showToast('No se pudo cargar la orden: ' + (e.message || ''), 'error');
  }
}

async function cancelarOrdenCompra(ordenId) {
  if (!confirm('¿Cancelar esta orden de compra? Como nunca tocó Caja ni Inventario, no hay nada financiero que revertir.')) return;
  try {
    const { error } = await sbClient.from('ordenes_compra')
      .update({ estado: 'cancelada', updated_at: new Date().toISOString() })
      .eq('id', ordenId).eq('auth_user_id', STATE.userId);
    if (error) throw error;
    showToast('Orden cancelada');
    await cargarOrdenesCompra();
  } catch (e) {
    showToast('Error al cancelar: ' + (e.message || ''), 'error');
  }
}

// Calcula el tamaño real que debe dibujarse el logo dentro de un
// espacio máximo (maxAncho x maxAlto), respetando su proporción
// original — nunca lo estira ni lo aplasta.
function ajustarLogoSinDeformar(anchoNatural, altoNatural, maxAncho, maxAlto) {
  const escala = Math.min(maxAncho / (anchoNatural || 1), maxAlto / (altoNatural || 1));
  return { w: Math.round((anchoNatural || 1) * escala * 100) / 100, h: Math.round((altoNatural || 1) * escala * 100) / 100 };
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
  const url = STATE.empresaConfig?.logo_principal_url || STATE.empresaConfig?.logo_url;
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
    if (!formato) return null;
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

async function exportarPDFOrdenCompra(ordenId) {
  try {
    if (!window.jspdf) throw new Error('jsPDF no está disponible');
    const { data: orden } = await sbClient.from('ordenes_compra').select('*').eq('id', ordenId).eq('auth_user_id', STATE.userId).maybeSingle();
    const { data: items } = await sbClient.from('orden_compra_detalles').select('*').eq('orden_compra_id', ordenId);
    if (!orden) { showToast('Orden no encontrada', 'error'); return; }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const M = 14;
    const logo = await cargarLogoParaPDF();
    if (!STATE.configDocumentos) await cargarConfigDocumentos();
    const cfg = STATE.configDocumentos;

    const biz = {
      nombre:    STATE.empresaConfig?.nombre_comercial || STATE.currentUser?.nombre_negocio || 'Mi Negocio',
      direccion: cfg.mostrar_direccion !== false ? (STATE.empresaConfig?.direccion || '') : '',
      telefono:  cfg.mostrar_telefono !== false ? (STATE.empresaConfig?.telefono || STATE.empresaConfig?.whatsapp || '') : '',
      ruc:       cfg.mostrar_ruc !== false ? (STATE.empresaConfig?.ruc || '') : '',
    };

    const [rC, gC, bC] = hexARgbDocumentos(cfg.color_principal) || [108, 99, 255];
    doc.setFillColor(rC, gC, bC);
    doc.rect(0, 0, W, 38, 'F');
    let textoX = M;
    const TAMANOS_LOGO = { pequeno: {ancho:32, alto:22}, mediano: {ancho:45, alto:28}, grande: {ancho:58, alto:34} };
    const cajaLogo = TAMANOS_LOGO[cfg.logo_tamano] || TAMANOS_LOGO.mediano;
    if (logo) {
      try {
        const { w, h } = ajustarLogoSinDeformar(logo.anchoNatural, logo.altoNatural, cajaLogo.ancho, cajaLogo.alto);
        doc.addImage(logo.dataUrl, logo.formato, M, (38-h)/2, w, h);
        textoX = M + w + 6;
      } catch (e) {}
    }
    doc.setTextColor(255,255,255);
    const anchoDisponibleNombre = (W - M - 40) - textoX;
    let tamanoNombre = 20;
    doc.setFont(undefined,'bold');
    while (tamanoNombre > 12) {
      doc.setFontSize(tamanoNombre);
      if (doc.getTextWidth(biz.nombre) <= anchoDisponibleNombre) break;
      tamanoNombre -= 1;
    }
    doc.text(biz.nombre, textoX, 20);
    doc.setFontSize(11); doc.setFont(undefined,'normal');
    doc.text('Orden de Compra', textoX, 29);
    doc.setFontSize(9);
    doc.text(`N.º ${orden.numero}`, W - M, 18, { align:'right' });
    doc.text(`Fecha: ${fmtDate(orden.fecha)}`, W - M, 24, { align:'right' });

    let y = 50;
    doc.setTextColor(20,20,30);
    doc.setFontSize(9); doc.setFont(undefined,'normal'); doc.setTextColor(90,90,110);
    const infoNegocio = [biz.direccion, biz.telefono ? `Tel: ${biz.telefono}` : '', biz.ruc ? `RUC: ${biz.ruc}` : ''].filter(Boolean);
    infoNegocio.forEach((linea, i) => doc.text(linea, M, y + i*5));

    doc.setFontSize(10); doc.setFont(undefined,'bold'); doc.setTextColor(20,20,30);
    doc.text('Proveedor', W - M - 70, y);
    doc.setFontSize(9); doc.setFont(undefined,'normal'); doc.setTextColor(90,90,110);
    doc.text(orden.proveedor_nombre || 'Sin proveedor', W - M - 70, y + 5);

    y += Math.max(infoNegocio.length, 2) * 5 + 10;
    doc.setDrawColor(230,230,235);
    doc.line(M, y, W - M, y);
    y += 8;

    doc.setFontSize(9); doc.setFont(undefined,'bold'); doc.setTextColor(rC, gC, bC);
    doc.text(`Estado: ${orden.estado === 'pendiente' ? 'Pendiente' : orden.estado === 'convertida' ? 'Convertida en compra' : 'Cancelada'}`, M, y);
    y += 10;

    const filas = (items||[]).map(it => [
      (it.producto_nombre || 'Ítem') + (it.producto_sku && String(it.producto_sku).trim() && String(it.producto_sku).trim() !== '-' ? `\nCódigo: ${it.producto_sku}` : ''),
      Number(it.cantidad).toLocaleString('es-NI', { maximumFractionDigits: 2 }),
      fmt(it.costo_unitario),
      Number(it.descuento) > 0 ? fmt(it.descuento) : '—',
      fmt(it.subtotal),
    ]);
    doc.autoTable({
      startY: y,
      head: [['Descripción', 'Cant.', 'Costo unit.', 'Descuento', 'Subtotal']],
      body: filas,
      theme: 'grid',
      headStyles: { fillColor: hexARgbDocumentos(cfg.color_tabla_usa_mismo !== false ? cfg.color_principal : cfg.color_tabla) || [108,99,255], fontSize: 9 },
      styles: { fontSize: 9, cellPadding: 3 },
      margin: { left: M, right: M },
    });

    let yTot = doc.lastAutoTable.finalY + 8;
    const totalesFilas = [
      ['Subtotal', fmt(orden.subtotal)],
      ...(Number(orden.descuento_total) > 0 ? [['Descuento', '-' + fmt(orden.descuento_total)]] : []),
      ...(Number(orden.iva_monto) > 0 ? [[`Impuesto (${Number(orden.iva_porcentaje)}%)`, fmt(orden.iva_monto)]] : []),
      ...(Number(orden.retencion_ir_porcentaje) > 0 ? [[`Retención IR (${Number(orden.retencion_ir_porcentaje)}%)`, '-' + fmt(Math.round(Math.max(Number(orden.subtotal) - Number(orden.descuento_total || 0), 0) * Number(orden.retencion_ir_porcentaje)) / 100)]] : []),
    ];
    doc.setFontSize(9.5); doc.setFont(undefined,'normal'); doc.setTextColor(60,60,70);
    totalesFilas.forEach(([label, val], i) => {
      doc.text(label, W - M - 55, yTot + i*6);
      doc.text(val, W - M, yTot + i*6, { align:'right' });
    });
    yTot += totalesFilas.length * 6 + 3;
    doc.setDrawColor(220,220,225);
    doc.line(W - M - 55, yTot, W - M, yTot);
    yTot += 7;
    doc.setFontSize(13); doc.setFont(undefined,'bold'); doc.setTextColor(20,20,30);
    doc.text('TOTAL', W - M - 55, yTot);
    doc.text(fmt(orden.total), W - M, yTot, { align:'right' });

    if (orden.observaciones) {
      yTot += 14;
      doc.setFontSize(8.5); doc.setFont(undefined,'italic'); doc.setTextColor(110,110,110);
      const obsLineas = doc.splitTextToSize(`Nota: ${orden.observaciones}`, W - M*2);
      const altoHojaOC = doc.internal.pageSize.getHeight();
      obsLineas.forEach(ln => {
        if (yTot > altoHojaOC - 12) { doc.addPage(); yTot = 20; doc.setFontSize(8.5); doc.setFont(undefined,'italic'); doc.setTextColor(110,110,110); }
        doc.text(ln, M, yTot); yTot += 4.5;
      });
    }

    if (cfg.mensaje_pie) {
      yTot += 10;
      doc.setFontSize(8.5); doc.setFont(undefined,'normal'); doc.setTextColor(90,90,110);
      const lineasPie = doc.splitTextToSize(cfg.mensaje_pie, W - M*2);
      const altoHojaPie = doc.internal.pageSize.getHeight();
      lineasPie.forEach(ln => {
        if (yTot > altoHojaPie - 12) { doc.addPage(); yTot = 20; doc.setFontSize(8.5); doc.setFont(undefined,'normal'); doc.setTextColor(90,90,110); }
        doc.text(ln, M, yTot); yTot += 4.5;
      });
    }

    doc.save(`Orden_Compra_${orden.numero}.pdf`);
  } catch (e) {
    console.error('exportarPDFOrdenCompra:', e);
    showToast('No se pudo generar el PDF: ' + (e.message || ''), 'error');
  }
}

/* =====================================================
   ANULAR COMPRA
===================================================== */
let compraToAnular = null;

function confirmarAnularCompra(id) {
  compraToAnular = id;
  openModal('modal-confirmar-anular');
}

/* =====================================================
   COMPLETAR COMPRA — pasar de "pendiente" a "completada",
   descontando de Caja recién en este momento. Reutiliza
   cargarBancosDisponiblesCompra() y saldoActualBanco(), ya
   construidas para la creación de una compra nueva.
===================================================== */
function abrirCompletarCompra(id) {
  compraToCompletar = id;
  _bancoElegidoIdCompletar = null; _montoBancoConvertidoCompletar = null;
  document.getElementById('cc-error').textContent = '';
  document.getElementById('cc-banco-elegir-wrap').style.display = 'none';
  document.getElementById('cc-banco-elegido-wrap').style.display = 'none';

  const opciones = STATE.metodosPago && STATE.metodosPago.length
    ? STATE.metodosPago.map(m => `<option value="${m.id||''}" data-nombre="${escHtml(m.nombre)}">${escHtml(m.nombre)}</option>`).join('')
    : '<option value="" data-nombre="Efectivo">Efectivo</option>';
  document.getElementById('cc-metodo-pago').innerHTML = opciones;
  montarComisionTarjetaCompra('cc', 'cc-banco-elegido-wrap', 'cc-metodo-pago', () => Number((STATE.compras.find(c => c.id === compraToCompletar) || {}).total) || 0);
  montarPagoSeparadoCompra('cc', () => Number((STATE.compras.find(c => c.id === compraToCompletar) || {}).total) || 0, ['cc-banco-elegir-wrap', 'cc-banco-elegido-wrap']);

  openModal('modal-completar-compra');
}

async function mostrarSelectorBancoCompletar(metodoPagoNombre) {
  const metodo = (metodoPagoNombre || '').toLowerCase();
  document.getElementById('cc-banco-elegir-wrap').style.display = 'none';
  document.getElementById('cc-banco-elegido-wrap').style.display = 'none';
  _bancoElegidoIdCompletar = null; _montoBancoConvertidoCompletar = null;
  if (!metodo.includes('tarjeta') && !metodo.includes('transferencia')) return;

  const bancos = await cargarBancosDisponiblesCompra();
  if (!bancos.length) return;

  const monedaBase = STATE.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  document.getElementById('cc-banco-elegir-grid').innerHTML = bancos.map(b => `
    <div class="metodo-card" onclick="elegirBancoCompletar('${b.id}','${esc(b.nombre)}','${b.moneda||'NIO'}')">
      <span class="mc-icon">🏦</span>
      <span class="mc-name">${esc(b.nombre)}${(b.moneda||'NIO')!==monedaBase ? ` <b style="color:var(--accent)">(${b.moneda})</b>` : ''}</span>
    </div>`).join('');
  document.getElementById('cc-banco-elegir-wrap').style.display = '';
}

function elegirBancoCompletar(bancoId, bancoNombre, monedaBanco) {
  _bancoElegidoIdCompletar = bancoId;
  document.getElementById('cc-banco-elegir-wrap').style.display = 'none';

  const monedaBase = STATE.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
  const esOtraMoneda = (monedaBanco||'NIO') !== monedaBase;
  const compra = STATE.compras.find(c => c.id === compraToCompletar);
  const total = compra ? Number(compra.total) : 0;
  const elNombre = document.getElementById('cc-banco-elegido-nombre');

  if (esOtraMoneda) {
    const tasa = Number(STATE.empresaConfig?.tasa_cambio_usd || 0);
    if (!tasa) {
      elNombre.innerHTML = `${esc(bancoNombre)} <span style="color:var(--danger)">— falta configurar tu tasa de cambio en Caja › Bancos</span>`;
    } else {
      const convertido = monedaBase === 'NIO' ? round2(total / tasa) : round2(total * tasa);
      _montoBancoConvertidoCompletar = convertido;
      elNombre.innerHTML = `${esc(bancoNombre)} — se descontará ${monedaBanco==='USD'?'$':'C$'} ${convertido.toLocaleString('es-NI',{minimumFractionDigits:2})}`;
    }
  } else {
    elNombre.textContent = bancoNombre;
  }
  document.getElementById('cc-banco-elegido-wrap').style.display = 'flex';
}

function cancelarSeleccionBancoCompletar() {
  _bancoElegidoIdCompletar = null; _montoBancoConvertidoCompletar = null;
  document.getElementById('cc-metodo-pago').value = '';
  document.getElementById('cc-banco-elegir-wrap').style.display = 'none';
  document.getElementById('cc-banco-elegido-wrap').style.display = 'none';
}

async function completarCompra() {
  const errEl = document.getElementById('cc-error');
  errEl.textContent = '';
  if (!compraToCompletar) return;

  const compra = STATE.compras.find(c => c.id === compraToCompletar);
  if (!compra) { errEl.textContent = 'No se encontró la compra.'; return; }

  // Compra a crédito: ya tiene cuenta por pagar → se paga desde Cuentas por pagar (si no, sale dos veces de Caja).
  {
    const { data: cx, error: eCx } = await sbClient.from('cuentas_por_pagar').select('numero')
      .eq('auth_user_id', STATE.userId).eq('compra_id', compra.id).neq('estado', 'anulado').limit(1);
    if (eCx) { errEl.textContent = 'No se pudo revisar si la compra es a crédito. Intenta de nuevo.'; return; }
    if (cx && cx.length) {
      errEl.textContent = `Esta compra es a crédito (${cx[0].numero || 'cuenta por pagar'}). Págala desde Cuentas por pagar para que no se descuente dos veces de Caja.`;
      return;
    }
  }

  const metodoSel = document.getElementById('cc-metodo-pago');
  const metodoPagoId = metodoSel.value || null;
  const metodoPagoNombre = metodoSel.selectedOptions[0]?.dataset.nombre || 'Efectivo';

  // ➗ Pago separado (opcional)
  if (pagoSeparadoCompraActivo('cc')) {
    const r = await validarPagoSeparadoCompra('cc', Number(compra.total), null);
    if (r.cancelado) return;
    if (r.error) { errEl.textContent = r.error; return; }
    setBtnLoading('btn-confirmar-completar', true);
    try {
      const rps = await registrarEgresosPagoSeparadoCompra(r.lineas, {
        concepto: `Compra ${compra.numero}${compra.proveedor_nombre ? ' — ' + compra.proveedor_nombre : ''}`, compraId: compra.id, fecha: todayISO(), origenCaja: null,
      });
      if (!rps.ok) throw new Error(rps.error);
      const { error: errUpdate } = await sbClient.from('compras').update({
        estado: 'completada', metodo_pago_id: null, metodo_pago_nombre: _psCompras.cc.nombreMetodo(r.lineas),   // Con pago separado el documento NO se liga a una sola parte: así Contabilidad (Ubicación del dinero) toma TODAS sus partes por la referencia.
      }).eq('id', compra.id).eq('auth_user_id', STATE.userId);
      if (errUpdate) {
        await sbClient.from('movimientos_financieros').update({ estado: 'anulado', anulado_en: new Date().toISOString(), anulado_motivo: 'Pago separado incompleto: se revirtió' }).in('id', rps.ids).eq('auth_user_id', STATE.userId);
        throw errUpdate;
      }
      showToast('Compra completada — se descontó de Caja en ' + r.lineas.length + ' partes');
      closeModal('modal-completar-compra');
      compraToCompletar = null;
      await Promise.allSettled([loadKPIs(), loadCompras()]);
    } catch (e) {
      console.error('completarCompra (pago separado):', e);
      errEl.textContent = 'No se pudo completar la compra. No se descontó nada de Caja. Intenta de nuevo.';
    } finally { setBtnLoading('btn-confirmar-completar', false); }
    return;
  }

  // Mismo candado de saldo insuficiente que ya usa la compra nueva.
  if (_bancoElegidoIdCompletar) {
    const bancoInfo = (await cargarBancosDisponiblesCompra()).find(b => b.id === _bancoElegidoIdCompletar);
    const monedaBase = STATE.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
    const esOtraMoneda = bancoInfo && (bancoInfo.moneda||'NIO') !== monedaBase;
    if (esOtraMoneda && !STATE.empresaConfig?.tasa_cambio_usd) {
      errEl.textContent = 'Falta configurar tu tasa de cambio en Caja › Bancos antes de continuar.';
      return;
    }
    const montoADescontar = esOtraMoneda ? _montoBancoConvertidoCompletar : Number(compra.total);
    const saldoBanco = await saldoActualBanco(_bancoElegidoIdCompletar);
    if (montoADescontar > saldoBanco + 0.01) {
      errEl.textContent = `Saldo insuficiente en ${bancoInfo?.nombre || 'ese banco'} — tiene ${saldoBanco.toLocaleString('es-NI',{minimumFractionDigits:2})} disponible.`;
      return;
    }
  }

  let comision = null;
  try { comision = leerComisionTarjetaCompra('cc'); } catch (eCom) { errEl.textContent = eCom.message; return; }

  setBtnLoading('btn-confirmar-completar', true);
  try {
    const { data: movResult } = await sbClient.from('movimientos_financieros')
      .select('saldo_resultante').eq('auth_user_id', STATE.userId).eq('estado', 'completado')
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    const saldoAnt = movResult ? Number(movResult.saldo_resultante) : 0;
    const saldoRes = saldoAnt - Number(compra.total);

    const { data: mov, error: errMov } = await sbClient.from('movimientos_financieros').insert({
      auth_user_id: STATE.userId, tipo_flujo: 'EGRESO', tipo_movimiento: 'COMPRA',
      concepto: `Compra ${compra.numero}${compra.proveedor_nombre ? ' — ' + compra.proveedor_nombre : ''}`,
      monto: compra.total, saldo_anterior: saldoAnt, saldo_resultante: saldoRes,
      metodo_pago_id: metodoPagoId, metodo_pago_nombre: metodoPagoNombre,
      banco_id: _bancoElegidoIdCompletar || null,
      monto_moneda_banco: _bancoElegidoIdCompletar ? (_montoBancoConvertidoCompletar ?? null) : null,
      referencia_tipo: 'compra', referencia_id: compra.id,
      fecha: todayISO(), estado: 'completado',
    }).select('id').single();
    if (errMov) throw errMov;

    const { error: errUpdate } = await sbClient.from('compras').update({
      estado: 'completada', movimiento_caja_id: mov.id,
      metodo_pago_id: metodoPagoId, metodo_pago_nombre: metodoPagoNombre,
    }).eq('id', compra.id).eq('auth_user_id', STATE.userId);
    if (errUpdate) throw errUpdate;
    await registrarComisionTarjetaCompra(comision, { fecha: todayISO(), metodoId: metodoPagoId, metodoNombre: metodoPagoNombre,
      bancoId: _bancoElegidoIdCompletar || null, descripcion: `Compra ${compra.numero}${compra.proveedor_nombre ? ' — ' + compra.proveedor_nombre : ''}`, origenId: compra.id });

    showToast('Compra completada — se descontó de Caja');
    closeModal('modal-completar-compra');
    compraToCompletar = null;
    await Promise.allSettled([loadKPIs(), loadCompras()]);
  } catch (e) {
    console.error('completarCompra:', e);
    errEl.textContent = 'No se pudo completar la compra. Intenta de nuevo.';
  } finally {
    setBtnLoading('btn-confirmar-completar', false);
  }
}

async function anularCompra() {
  if (!compraToAnular) return;
  setBtnLoading('btn-confirmar-anular', true);

  try {
    const compra = STATE.compras.find(c => c.id === compraToAnular);
    if (!compra) throw new Error('Compra no encontrada');

    // 0. CANDADO (16-oct-2026): si esta compra a crédito ya tiene pagos al
    // proveedor, NO se anula (antes se anulaba y la deuda pagada quedaba
    // suelta). Se revisa ANTES de tocar inventario o Caja. Si no tiene
    // pagos, la base anula sola su cuenta por pagar y su asiento al
    // marcar la compra como anulada (supabase/migraciones/20261016_compras_anular_cxp.sql).
    {
      const { data: cxps, error: eCxp } = await sbClient.from('cuentas_por_pagar')
        .select('id, numero, monto_pagado').eq('compra_id', compraToAnular).eq('auth_user_id', STATE.userId);
      if (eCxp) throw new Error('No se pudo revisar la cuenta por pagar de esta compra. Intenta de nuevo.');
      const ids = (cxps || []).map(x => x.id);
      let pagado = (cxps || []).reduce((s, x) => s + Number(x.monto_pagado || 0), 0);
      if (ids.length && pagado <= 0) {
        const { count, error: ePag } = await sbClient.from('cuentas_por_pagar_pagos')
          .select('id', { count: 'exact', head: true }).in('cuenta_id', ids);
        if (ePag) throw new Error('No se pudo revisar la cuenta por pagar de esta compra. Intenta de nuevo.');
        if ((count || 0) > 0) pagado = 1;
      }
      if (pagado > 0) {
        const num = (cxps || []).map(x => x.numero).filter(Boolean).join(', ');
        throw new Error(`esta compra ya tiene pagos al proveedor en Cuentas por pagar${num ? ' (' + num + ')' : ''}. No se anuló nada.`);
      }
    }

    // 1. Obtener líneas de detalle para revertir stock
    const { data: lineas } = await sbClient
      .from('detalle_compras')
      .select('*')
      .eq('compra_id', compraToAnular);

    // 2. Revertir stock de cada producto
    for (const linea of (lineas || [])) {
      const { data: prod } = await sbClient
        .from('productos')
        .select('stock_actual, costo')
        .eq('id', linea.producto_id)
        .maybeSingle();

      if (prod) {
        // La existencia se resta en el servidor sobre el valor REAL del momento.
        const { error: errStock } = await sbClient.rpc('ajustar_stock_producto', {
          p_producto_id: linea.producto_id, p_delta: -Number(linea.cantidad || 0), p_exigir_existencia: false,
        });
        if (errStock) throw errStock;
        // Si esta compra cambió el costo promedio y nadie lo cambió después, se devuelve el costo anterior
        // (solo si el costo sigue siendo el que se acaba de leer).
        const devolverCosto = linea.costo_antes != null && linea.costo_despues != null && Math.abs(Number(prod.costo) - Number(linea.costo_despues)) < 0.005;
        if (devolverCosto) {
          await sbClient.from('productos')
            .update({ costo: Number(linea.costo_antes), updated_at: new Date().toISOString() })
            .eq('id', linea.producto_id)
            .eq('auth_user_id', STATE.userId)
            .eq('costo', prod.costo);
        }
      }
    }

    // 3. Anular movimiento de caja si existe
    if (compra.movimiento_caja_id) {
      await sbClient.from('movimientos_financieros')
        .update({
          estado:        'anulado',
          anulado_en:    new Date().toISOString(),
          anulado_motivo: `Compra ${compra.numero} anulada`,
        })
        .eq('id', compra.movimiento_caja_id)
        .eq('auth_user_id', STATE.userId);
    }
    // 3a. ➗ Pago separado: anula también las demás partes (salidas de Caja de esta compra).
    //     Con un solo método no hay otras, así que no cambia nada.
    await sbClient.from('movimientos_financieros')
      .update({ estado: 'anulado', anulado_en: new Date().toISOString(), anulado_motivo: `Compra ${compra.numero} anulada` })
      .eq('auth_user_id', STATE.userId).eq('referencia_tipo', 'compra').eq('referencia_id', compra.id)
      .eq('tipo_flujo', 'EGRESO').eq('tipo_movimiento', 'COMPRA').eq('estado', 'completado');

    // 3b. Si al pagarla con tarjeta el proveedor cobró comisión, se anula también (gasto + egreso).
    if (window.N360ComisionPago) {
      await N360ComisionPago.anular(sbClient, STATE.userId, 'compra', compraToAnular, `Compra ${compra.numero} anulada`);
    }

    // 4. Cambiar estado compra a anulada
    await sbClient.from('compras')
      .update({
        estado:         'anulada',
        anulada_en:     new Date().toISOString(),
        anulada_motivo: 'Anulada manualmente',
      })
      .eq('id', compraToAnular)
      .eq('auth_user_id', STATE.userId);

    // La retención de IR practicada en esta compra ya no aplica (si aún no se pagó a la DGI)
    try {
      await sbClient.from('retenciones_ir').update({ estado: 'anulada' })
        .eq('compra_id', compraToAnular).eq('auth_user_id', STATE.userId).eq('estado', 'pendiente');
    } catch (eRA) { console.warn('retención no anulada:', eRA); }

    closeModal('modal-confirmar-anular');
    closeModal('modal-detalle');
    compraToAnular = null;
    showToast('Compra anulada. Stock revertido y, si era a crédito, su cuenta por pagar también quedó anulada.');

    await Promise.allSettled([loadKPIs(), loadCompras(), loadProveedores()]);
  } catch(e) {
    showToast('Error al anular: ' + (e.message || ''), 'error');
  } finally {
    setBtnLoading('btn-confirmar-anular', false);
  }
}

/* =====================================================
   PROVEEDORES — Lista y CRUD
===================================================== */
function renderProveedoresList() {
  const tbody = document.getElementById('proveedores-tbody');
  if (!tbody) return;

  const q = STATE.proveedoresSearch.toLowerCase().trim();
  const filtrados = STATE.proveedores.filter(p =>
    !q ||
    p.nombre.toLowerCase().includes(q) ||
    (p.email || '').toLowerCase().includes(q) ||
    (p.telefono || '').toLowerCase().includes(q)
  );

  if (!filtrados.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Sin proveedores registrados</td></tr>`;
    return;
  }

  tbody.innerHTML = filtrados.map(p => `
    <tr>
      <td style="font-weight:600">${escHtml(p.nombre)}</td>
      <td style="color:var(--text-secondary)">${escHtml(p.telefono || '—')}</td>
      <td style="color:var(--text-secondary)">${escHtml(p.email || '—')}</td>
      <td style="color:var(--text-secondary);font-size:12px">${escHtml(p.direccion || '—')}</td>
      <td style="color:var(--text-secondary)">${p.ultima_compra ? fmtDate(p.ultima_compra) : '—'}</td>
      <td class="td-right td-money">${fmt(p.monto_acumulado || 0)}</td>
      <td>
        <span class="status-badge ${p.activo ? 'badge-activo' : 'badge-inactivo'}">
          ${p.activo ? 'Activo' : 'Inactivo'}
        </span>
      </td>
      <td class="td-actions">
        <button class="btn-icon" onclick="abrirEditarProveedor('${p.id}')" title="Editar">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </button>
        <button class="btn-icon ${p.activo ? 'btn-icon-danger' : 'btn-icon-success'}"
          onclick="toggleProveedorActivo('${p.id}',${!p.activo})" title="${p.activo ? 'Desactivar' : 'Activar'}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            ${p.activo
              ? '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'
              : '<polyline points="20 6 9 17 4 12"/>'}
          </svg>
        </button>
        <button class="btn-icon btn-icon-danger" onclick="abrirEliminarProveedor('${p.id}')" title="Eliminar proveedor">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
        </button>
      </td>
    </tr>
  `).join('');
}

function abrirNuevoProveedor() {
  document.getElementById('prov-modal-title').textContent = 'Nuevo proveedor';
  document.getElementById('prov-id').value       = '';
  ['prov-nombre','prov-telefono','prov-email','prov-direccion','prov-obs'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  openModal('modal-proveedor');
}

function abrirEditarProveedor(id) {
  const p = STATE.proveedores.find(x => x.id === id);
  if (!p) return;
  document.getElementById('prov-modal-title').textContent = 'Editar proveedor';
  document.getElementById('prov-id').value           = p.id;
  document.getElementById('prov-nombre').value        = p.nombre || '';
  document.getElementById('prov-telefono').value      = p.telefono || '';
  document.getElementById('prov-email').value         = p.email || '';
  document.getElementById('prov-direccion').value     = p.direccion || '';
  document.getElementById('prov-obs').value           = p.observaciones || '';
  openModal('modal-proveedor');
}

async function saveProveedor() {
  const id     = document.getElementById('prov-id')?.value.trim();
  const nombre = document.getElementById('prov-nombre')?.value.trim();
  if (!nombre) { showToast('El nombre es requerido', 'error'); return; }

  const payload = {
    nombre,
    telefono:     document.getElementById('prov-telefono')?.value.trim()  || null,
    email:        document.getElementById('prov-email')?.value.trim()      || null,
    direccion:    document.getElementById('prov-direccion')?.value.trim()  || null,
    observaciones:document.getElementById('prov-obs')?.value.trim()        || null,
  };

  try {
    setBtnLoading('btn-save-proveedor', true);
    if (id) {
      await sbClient.from('proveedores').update(payload)
        .eq('id', id).eq('auth_user_id', STATE.userId);
    } else {
      await sbClient.from('proveedores')
        .insert({ ...payload, auth_user_id: STATE.userId, activo: true });
    }
    closeModal('modal-proveedor');
    showToast(id ? 'Proveedor actualizado' : 'Proveedor creado');
    await loadProveedores();
  } catch(e) {
    showToast('Error al guardar proveedor', 'error');
  } finally {
    setBtnLoading('btn-save-proveedor', false);
  }
}

async function toggleProveedorActivo(id, activo) {
  try {
    await sbClient.from('proveedores').update({ activo })
      .eq('id', id).eq('auth_user_id', STATE.userId);
    await loadProveedores();
    showToast(activo ? 'Proveedor activado' : 'Proveedor desactivado');
  } catch(e) { showToast('Error al actualizar', 'error'); }
}

/* =====================================================
   ELIMINAR PROVEEDOR — pide confirmar mostrando ANTES los productos
   vinculados (si tiene), ya que se eliminan junto con el proveedor.
   Mismo mecanismo ya probado en Productos/Servicios: DELETE real
   sobre productos, nunca toca detalle_compras/venta_detalles (esas
   tablas guardan el nombre/sku por separado, su historial no
   depende de que el producto siga existiendo).
===================================================== */
async function abrirEliminarProveedor(id) {
  const proveedor = STATE.proveedores.find(p => p.id === id);
  if (!proveedor) return;

  STATE.proveedorAEliminar = id;
  document.getElementById('ep-nombre-proveedor').textContent = proveedor.nombre;
  document.getElementById('ep-error').textContent = '';
  document.getElementById('ep-sin-productos').style.display = 'none';
  document.getElementById('ep-con-productos').style.display = 'none';
  document.getElementById('ep-lista-productos').innerHTML = 'Buscando productos vinculados…';
  document.getElementById('ep-sin-productos').style.display = 'block';
  openModal('modal-eliminar-proveedor');

  try {
    const { data: productos } = await sbClient.from('productos')
      .select('id, nombre').eq('auth_user_id', STATE.userId).eq('proveedor_id', id);
    STATE.productosDelProveedorAEliminar = productos || [];
    if (productos && productos.length) {
      document.getElementById('ep-sin-productos').style.display = 'none';
      document.getElementById('ep-con-productos').style.display = 'block';
      document.getElementById('ep-lista-productos').innerHTML = productos.map(p => `• ${escHtml(p.nombre)}`).join('<br>');
    } else {
      document.getElementById('ep-sin-productos').style.display = 'block';
      document.getElementById('ep-con-productos').style.display = 'none';
    }
  } catch (e) {
    console.error('abrirEliminarProveedor:', e);
    document.getElementById('ep-error').textContent = 'No se pudo revisar los productos vinculados, intenta de nuevo.';
  }
}

async function confirmarEliminarProveedor() {
  const id = STATE.proveedorAEliminar;
  if (!id) return;
  const errEl = document.getElementById('ep-error');
  errEl.textContent = '';

  setBtnLoading('btn-confirmar-eliminar-proveedor', true);
  try {
    const productos = STATE.productosDelProveedorAEliminar || [];
    if (productos.length) {
      const { error: errProd } = await sbClient.from('productos').delete()
        .eq('auth_user_id', STATE.userId).eq('proveedor_id', id);
      if (errProd) throw errProd;
    }

    const { error: errProv } = await sbClient.from('proveedores').delete()
      .eq('id', id).eq('auth_user_id', STATE.userId);
    if (errProv) throw errProv;

    closeModal('modal-eliminar-proveedor');
    showToast(productos.length
      ? `Proveedor eliminado, junto con ${productos.length} producto${productos.length===1?'':'s'} vinculado${productos.length===1?'':'s'}`
      : 'Proveedor eliminado');
    await loadProveedores();
  } catch (e) {
    console.error('confirmarEliminarProveedor:', e);
    errEl.textContent = 'Error al eliminar: ' + (e.message || 'intenta de nuevo');
  } finally {
    setBtnLoading('btn-confirmar-eliminar-proveedor', false);
  }
}

/* =====================================================
   SECCIONES (tabs)
===================================================== */
function setSeccion(seccion) {
  STATE.seccionActiva = seccion;
  document.querySelectorAll('.section-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.section === seccion);
  });
  document.querySelectorAll('.section-panel').forEach(p => {
    p.style.display = p.dataset.section === seccion ? 'block' : 'none';
  });
  if (seccion === 'compras')    loadCompras();
  if (seccion === 'proveedores') loadProveedores();
}

/* =====================================================
   MODALES
===================================================== */
function openModal(id) {
  const el = document.getElementById(id);
  if (el) {
    el.style.display = 'flex';
    el.classList.add('modal-open');
    document.body.style.overflow = 'hidden';
  }
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) {
    el.style.display = 'none';
    el.classList.remove('modal-open');
    document.body.style.overflow = '';
  }
}

document.addEventListener('click', e => {
  if (e.target.classList.contains('modal-overlay')) {
    e.target.style.display = 'none';
    document.body.style.overflow = '';
  }
});

/* =====================================================
   TOAST
===================================================== */
function showToast(msg, type = 'success') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className   = `toast toast-${type} toast-show`;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('toast-show'), 3500);
}

/* =====================================================
   HELPERS UI
===================================================== */
function setBtnLoading(id, loading) {
  const el = document.getElementById(id);
  if (!el) return;
  el.disabled     = loading;
  el.style.opacity = loading ? '0.6' : '1';
}

/* =====================================================
   INIT PRINCIPAL
===================================================== */
async function initCompras() {
  // Tema
  const savedTheme = localStorage.getItem('n360_theme') || 'light';
  applyTheme(savedTheme);

  // Fecha en header
  const fechaEl = document.getElementById('header-fecha');
  if (fechaEl) fechaEl.textContent = new Date().toLocaleDateString('es-NI', {
    day: 'numeric', month: 'long', year: 'numeric',
  });

  try {
    // 1. Sesión
    const { data: { user }, error } = await sbClient.auth.getUser();
    if (error || !user) { window.location.href = 'login.html'; return; }

    STATE.userId    = user.id;
    STATE.userEmail = user.email;

    if (user.email) checkAdminAccess(user.email);

    // 2. Config empresa y perfil
    await loadEmpresaConfig(user.id);
    const profile = await loadUserProfile(user.id);
    if (profile) renderUserInfo(profile, user.email);
    else {
      const hName   = document.getElementById('header-name');
      const hAvatar = document.getElementById('header-avatar');
      if (hName)   hName.textContent   = user.email?.split('@')[0] || 'Usuario';
      if (hAvatar) hAvatar.textContent = (user.email || 'U')[0].toUpperCase();
    }

    // 3. Mostrar app
    document.getElementById('loader').classList.add('hidden');
    document.getElementById('app').style.display = 'flex';

    // 4. Cargar datos en paralelo
    await Promise.allSettled([
      loadMetodosPago(),
      loadProductosDisponibles(),
      loadProveedores(),
    ]);

    // 5. KPIs y tabla principal
    await Promise.allSettled([loadKPIs(), loadCompras()]);

    // Viene de Cuentas por pagar → "Compra al crédito": abre la compra ya en crédito.
    try {
      const qp = new URLSearchParams(location.search);
      if (qp.get('credito') === '1') {
        history.replaceState(null, '', location.pathname);
        abrirNuevaCompra();
        elegirFormaPagoCompra('credito');
        elegirFormaPagoProductoNuevo('credito');
      }
    } catch (eQ) { console.warn('compra al crédito (url):', eQ); }

    if (window.Negocio360Tutorial) {
      const pasosCompras = [
        { icono: '🛒', titulo: 'Bienvenido a Compras', texto: 'Aquí registras lo que le compras a tus proveedores -- así tu stock e inventario se actualizan solos.' },
        { icono: '📦', titulo: 'Registra una compra', texto: 'Elige el proveedor y los productos que compraste, con la cantidad y el costo real de cada uno.' },
        { icono: '📈', titulo: 'El stock sube solo', texto: 'Al confirmar la compra, el stock de esos productos aumenta automáticamente -- no hace falta ajustarlo a mano.' },
      ];
      Negocio360Tutorial.verificarYMostrar('compras', pasosCompras);
      Negocio360Tutorial.agregarBotonAyuda('compras', pasosCompras);
    }

  } catch(err) {
    console.error('initCompras:', err);
    document.getElementById('loader').classList.add('hidden');
    document.getElementById('app').style.display = 'flex';
  }
}

/* Auth listener */
sbClient.auth.onAuthStateChange(event => {
  if (event === 'SIGNED_OUT') window.location.href = 'login.html';
});

document.addEventListener('DOMContentLoaded', () => {
  initCompras();
  if (window.lucide) lucide.createIcons();
});


/* ============================================================
   MODAL DE MONEDA DE VISUALIZACION -- agregado para que este
   modulo tambien pueda ver todo en otra moneda (nunca toca los
   datos reales, solo como se muestran).
   ============================================================ */
function abrirModalMonedaVis() {
  const oficial = STATE.empresaConfig?.moneda || 'NIO';
  document.getElementById('mv-moneda-oficial').textContent = oficial;
  document.getElementById('mv-select-moneda').value = monedaVisualizacionActiva() || '';
  document.getElementById('mv-tasa').value = tasaVisualizacionActiva() || '';
  document.getElementById('mv-error').textContent = '';
  onCambiarSelectMonedaVis();
  document.getElementById('modal-moneda-vis').style.display = 'flex';
}
function onCambiarSelectMonedaVis() {
  const oficial = STATE.empresaConfig?.moneda || 'NIO';
  const elegida = document.getElementById('mv-select-moneda').value;
  document.getElementById('mv-wrap-tasa').style.display = (elegida && elegida !== oficial) ? '' : 'none';
}
function guardarMonedaVis() {
  const oficial = STATE.empresaConfig?.moneda || 'NIO';
  const elegida = document.getElementById('mv-select-moneda').value;
  const errEl = document.getElementById('mv-error');
  errEl.textContent = '';
  if (!elegida || elegida === oficial) {
    desactivarMonedaVisualizacion();
  } else {
    const tasa = parseDecimalLocal(document.getElementById('mv-tasa').value);
    if (!tasa || tasa <= 0) { errEl.textContent = 'Escribe tu tasa de cambio (cordobas por 1 dolar).'; return; }
    activarMonedaVisualizacion(elegida, tasa);
  }
  location.reload();
}
window.addEventListener('DOMContentLoaded', () => {
  let intentos = 0;
  const intervalo = setInterval(() => {
    intentos++;
    if (STATE.empresaConfig || intentos >= 30) {
      clearInterval(intervalo);
      const btn = document.getElementById('btn-moneda-vis-texto');
      if (btn) btn.textContent = monedaParaMostrar(STATE.empresaConfig?.moneda);
    }
  }, 100);
});
