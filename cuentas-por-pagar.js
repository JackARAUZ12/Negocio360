/* =====================================================
   CUENTAS-POR-PAGAR.JS — NEGOCIO360
   Deudas con proveedores originadas por compras a crédito.

   ARQUITECTURA:
     Cuentas por Pagar → Productos (aumenta stock_actual, igual que Compras)
     Cuentas por Pagar → Compras   (crea la fila en "compras": esta es la
                                     única puerta de entrada para compras
                                     a crédito; Compras solo la muestra
                                     como historial, nunca la duplica)
     Cuentas por Pagar → Caja      (NUNCA al crear la compra — este módulo
                                     es 100% a crédito, por eso se llama
                                     "Cuentas por Pagar". Caja solo se
                                     toca al registrar un pago, vía
                                     window.CajaAPI, igual que Créditos)
     Por ahora este módulo solo se abre desde el Dashboard (no tiene
     ítem propio en el sidebar todavía).
===================================================== */

'use strict';

/* =====================================================
   SUPABASE CLIENT — misma URL/KEY que el resto del sistema
===================================================== */
const SUPABASE_URL = 'https://zvlincmqmmoclqhykejv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
const sbClient     = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

/* =====================================================
   ESTADO GLOBAL
===================================================== */
let STATE = {
  userId: null, userEmail: null, empresaConfig: {}, currentUser: {},

  cuentas: [],        // todas las cuentas por pagar cargadas (con proximaFecha calculada)
  proveedores: [],
  productos: [],      // solo tipo=producto y activo=true
  metodosPago: [],

  filtro: 'todos',
  search: '',
  page: 1,
  perPage: 15,

  // Nueva compra
  carrito: [],
  proveedorSeleccionado: null,
  ivaActivo: false,
  ivaPorcentaje: 15,
  tipoCredito: 'fecha_fija',// fecha_fija | cuotas

  // Pagar / detalle
  cuentaActual: null,
  cuotaSugeridaId: null,

  ultimoComprobante: null,
};

/* =====================================================
   HELPERS: FECHA (fix de zona horaria: todo en UTC manual,
   igual que en caja.js / compras.js / creditos.js)
===================================================== */
function ymd(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function todayISO() { return ymd(new Date()); }

function ymdUTC(dt) { return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth()+1).padStart(2,'0')}-${String(dt.getUTCDate()).padStart(2,'0')}`; }

// Suma n periodos (semanal/quincenal/mensual) a una fecha ISO, en UTC puro
// para no arrastrar bugs de huso horario. Mensual respeta fin de mes
// (ej. 31 de enero + 1 mes → 28/29 de febrero, no "3 de marzo").
function sumarFrecuenciaCxP(fechaISO, frecuencia, n) {
  const [y, m, d] = fechaISO.split('-').map(Number);
  if (frecuencia === 'semanal' || frecuencia === 'quincenal') {
    const paso = frecuencia === 'semanal' ? 7 : 15;
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + paso * n);
    return ymdUTC(dt);
  }
  // mensual
  let mm = (m - 1) + n;
  const yy = y + Math.floor(mm / 12);
  mm = ((mm % 12) + 12) % 12;
  const ultimoDiaMes = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  const dd = Math.min(d, ultimoDiaMes);
  return ymdUTC(new Date(Date.UTC(yy, mm, dd)));
}

function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

/* =====================================================
   HELPERS: FORMATO
===================================================== */
function sym() { return monedaParaMostrar(STATE.empresaConfig?.moneda); }
function fmt(amount) {
  const n = convertirParaMostrar(amount, STATE.empresaConfig?.moneda);
  return `${sym()} ${n.toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtDate(iso) {
  if (!iso) return '—';
  const [y,m,d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
function fmtNum(v) { return Number(v || 0).toLocaleString('es-NI'); }
function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/* =====================================================
   THEME / SIDEBAR / NAV (idéntico al resto del sistema)
===================================================== */
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('n360_theme', theme);
  const sun = document.getElementById('icon-sun'), moon = document.getElementById('icon-moon');
  if (sun)  sun.style.display  = theme === 'dark'  ? 'block' : 'none';
  if (moon) moon.style.display = theme === 'light' ? 'block' : 'none';
}
function toggleTheme() {
  const curr = document.documentElement.getAttribute('data-theme');
  applyTheme(curr === 'dark' ? 'light' : 'dark');
}
function isMobileViewport() { return window.innerWidth <= 860; }
function toggleSidebar() {
  if (isMobileViewport()) {
    document.getElementById('sidebar').classList.toggle('mobile-open');
    document.getElementById('sidebar-overlay').classList.toggle('active');
  } else {
    document.getElementById('sidebar').classList.toggle('collapsed');
    document.getElementById('main').classList.toggle('sidebar-collapsed');
  }
}
function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('mobile-open');
  document.getElementById('sidebar-overlay').classList.remove('active');
}
function navigate(url) { closeMobileSidebar(); window.location.href = url; }

/* =====================================================
   CONFIG EMPRESA / PERFIL / ADMIN (copiado del resto del sistema)
===================================================== */
async function loadEmpresaConfig(userId) {
  try {
    const { data } = await sbClient.from('configuracion_empresa').select('*').eq('auth_user_id', userId).maybeSingle();
    STATE.empresaConfig = data || {};
    if (data) {
      const bizName = data.nombre_comercial || data.nombre_negocio || data.nombre || 'Mi negocio';
      const lt = document.getElementById('sidebar-logo-text');
      if (lt) lt.textContent = bizName;
      if (data.color_principal || data.color_primario) {
        const col = data.color_principal || data.color_primario;
        document.documentElement.style.setProperty('--accent', col);
        document.documentElement.style.setProperty('--accent-soft', col + '22');
        document.documentElement.style.setProperty('--border-focus', col);
      }
      if (data.logo_principal_url || data.logo_url) {
        const li = document.querySelector('.logo-icon');
        if (li) li.innerHTML = `<img src="${data.logo_principal_url || data.logo_url}" style="width:28px;height:28px;object-fit:contain;border-radius:6px" alt="logo">`;
      }
    }
  } catch (e) { console.warn('loadEmpresaConfig:', e); }
}
async function loadUserProfile(userId) {
  try {
    const { data } = await sbClient.from('usuarios').select('*').eq('auth_user_id', userId).maybeSingle();
    STATE.currentUser = data || {};
    return data;
  } catch (e) { console.warn('loadUserProfile:', e); return null; }
}
function renderUserInfo(profile, email) {
  const name = profile?.nombre || email?.split('@')[0] || 'Usuario';
  const biz  = STATE.empresaConfig?.nombre_comercial || 'Mi negocio';
  const hName = document.getElementById('header-name'); if (hName) hName.textContent = name;
  const hBiz  = document.getElementById('header-biz');  if (hBiz)  hBiz.textContent  = biz;
  const hAv   = document.getElementById('header-avatar'); if (hAv) hAv.textContent = (name || 'U')[0].toUpperCase();
}
async function checkAdminAccess(email) {
  try {
    const { data } = await sbClient.from('administradores').select('email, activo').eq('email', email).eq('activo', true).maybeSingle();
    if (data) { const nav = document.getElementById('nav-admin'); if (nav) nav.style.display = 'flex'; }
  } catch (e) { /* silencioso */ }
}

/* =====================================================
   MÉTODOS DE PAGO
===================================================== */
async function loadMetodosPago() {
  try {
    const { data } = await sbClient.from('metodos_pago').select('id, nombre, activo, es_default')
      .eq('auth_user_id', STATE.userId).eq('activo', true).order('orden');
    STATE.metodosPago = data || [];
  } catch (e) {
    console.warn('loadMetodosPago:', e);
    STATE.metodosPago = [{ id: null, nombre: 'Efectivo', es_default: true }];
  }
  populateMetodosSelect();
}
function populateMetodosSelect() {
  const metodos = STATE.metodosPago.length ? STATE.metodosPago : [{ id: null, nombre: 'Efectivo', es_default: true }];
  const opciones = metodos.map(m => `<option value="${m.id||''}" data-nombre="${esc(m.nombre)}">${esc(m.nombre)}</option>`).join('');
  const def = metodos.find(m => m.es_default);
  ['pg-metodo', 'ncd-metodo-prima'].forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = opciones;
    if (def) sel.value = def.id || '';
  });
}

// Mismo mecanismo ya probado en Gastos/Salarios/Ventas: si el metodo
// elegido es Tarjeta o Transferencia y la cuenta ya tiene bancos
// creados, se pide elegir de cual banco sale/entra el dinero. Se le
// pasa el prefijo de IDs del formulario ("pg" para Registrar Pago,
// "ncd" para la prima de una Nueva Cuenta Directa).
let _bancosCacheCxP = null;
async function cargarBancosDisponiblesCxP() {
  if (_bancosCacheCxP) return _bancosCacheCxP;
  try {
    const { data } = await sbClient.from('bancos').select('id, nombre, moneda').eq('auth_user_id', STATE.userId).eq('activo', true).order('nombre');
    _bancosCacheCxP = data || [];
  } catch (e) { _bancosCacheCxP = []; }
  return _bancosCacheCxP;
}

async function onCambiarMetodoPagoCxP(prefijo) {
  const sel = document.getElementById(`${prefijo}-metodo`) || document.getElementById(`${prefijo}-metodo-prima`);
  const nombreMetodo = (sel?.selectedOptions[0]?.dataset.nombre || '').toLowerCase();
  const wrap = document.getElementById(`${prefijo}-wrap-banco`);
  const bancoSel = document.getElementById(`${prefijo}-banco`);
  if (!wrap || !bancoSel) return;
  const necesitaBanco = nombreMetodo.includes('tarjeta') || nombreMetodo.includes('transferencia');

  if (!necesitaBanco) { wrap.style.display = 'none'; bancoSel.value = ''; return; }

  const bancos = await cargarBancosDisponiblesCxP();
  if (!bancos.length) { wrap.style.display = 'none'; bancoSel.value = ''; return; }

  bancoSel.innerHTML = '<option value="">Selecciona un banco…</option>' +
    bancos.map(b => `<option value="${b.id}">${esc(b.nombre)}</option>`).join('');
  wrap.style.display = '';
}

/* =====================================================
   PRODUCTOS (solo tipo=producto, para el carrito)
===================================================== */
async function loadProductosDisponibles() {
  try {
    const { data } = await N360Leer.todo(() => sbClient.from('productos')
      .select('id, nombre, sku, categoria, stock_actual, costo, activo, tipo_costo')
      .eq('auth_user_id', STATE.userId).eq('tipo', 'producto').eq('activo', true).order('nombre'), 'productos');
    STATE.productos = data || [];
    STATE.escalasCosto = {};
    try {
      const { data: ec } = await sbClient.from('costos_escala').select('id, producto_id, nombre, costo, orden')
        .eq('auth_user_id', STATE.userId).order('orden');
      (ec || []).forEach(e => { (STATE.escalasCosto[e.producto_id] = STATE.escalasCosto[e.producto_id] || []).push(e); });
    } catch (_) {}
  } catch (e) { console.warn('loadProductosDisponibles:', e); }
}

/* =====================================================
   PROVEEDORES
===================================================== */
async function loadProveedores() {
  try {
    const { data } = await sbClient.from('proveedores').select('*').eq('auth_user_id', STATE.userId).order('nombre');
    STATE.proveedores = data || [];
    llenarSelectProveedores();
  } catch (e) { console.warn('loadProveedores:', e); }
}
function llenarSelectProveedores() {
  const opciones = `<option value="">— Selecciona un proveedor —</option>` +
    STATE.proveedores.filter(p => p.activo).map(p =>
      `<option value="${p.id}">${esc(p.nombre)}${p.telefono ? ' — '+esc(p.telefono) : ''}</option>`
    ).join('');
  const sel = document.getElementById('np-proveedor-select');
  if (sel) sel.innerHTML = opciones;
}
function onSelectProveedorCxP() {
  const sel = document.getElementById('np-proveedor-select');
  const id = sel?.value;
  STATE.proveedorSeleccionado = id ? (STATE.proveedores.find(p => p.id === id) || null) : null;
  if (id) toggleNuevoProveedorCxP(false);
}
function toggleNuevoProveedorCxP(mostrar) {
  const form = document.getElementById('np-nuevo-proveedor-form');
  if (form) form.style.display = mostrar ? 'block' : 'none';
  if (mostrar) {
    const sel = document.getElementById('np-proveedor-select');
    if (sel) sel.value = '';
    STATE.proveedorSeleccionado = null;
  }
}
async function guardarNuevoProveedorCxP() {
  const nombre = document.getElementById('np-prov-nombre')?.value.trim();
  if (!nombre) { showToast('El nombre del proveedor es requerido', 'error'); return; }
  const payload = {
    auth_user_id: STATE.userId, nombre,
    telefono: document.getElementById('np-prov-telefono')?.value.trim() || null,
    email: document.getElementById('np-prov-email')?.value.trim() || null,
    direccion: document.getElementById('np-prov-direccion')?.value.trim() || null,
    observaciones: document.getElementById('np-prov-obs')?.value.trim() || null,
    activo: true,
  };
  try {
    setBtnLoading('btn-guardar-proveedor-cxp', true);
    const { data, error } = await sbClient.from('proveedores').insert(payload).select().single();
    if (error) throw error;
    STATE.proveedores.push(data);
    STATE.proveedorSeleccionado = data;
    llenarSelectProveedores();
    const sel = document.getElementById('np-proveedor-select');
    if (sel) sel.value = data.id;
    toggleNuevoProveedorCxP(false);
    showToast('Proveedor guardado');
  } catch (e) {
    showToast('Error al guardar proveedor: ' + (e.message||''), 'error');
  } finally {
    setBtnLoading('btn-guardar-proveedor-cxp', false);
  }
}

/* =====================================================
   CARRITO DE PRODUCTOS
===================================================== */
function buscarProductoCxP() {
  const q = (document.getElementById('np-producto-search')?.value || '').toLowerCase().trim();
  const res = document.getElementById('np-search-results');
  if (!res) return;
  if (!q) { res.innerHTML = ''; return; }
  const filtrados = STATE.productos.filter(p =>
    p.nombre.toLowerCase().includes(q) || (p.sku||'').toLowerCase().includes(q) || (p.categoria||'').toLowerCase().includes(q)
  ).slice(0, 10);
  if (!filtrados.length) {
    res.innerHTML = `<div class="search-no-results">Sin resultados para "${esc(q)}"</div>`;
    return;
  }
  res.innerHTML = filtrados.map(p => `
    <div class="search-result-item" onclick="agregarProductoAlCarritoCxP('${p.id}')">
      <div class="sri-info">
        <span class="sri-nombre">${esc(p.nombre)}</span>
        <span class="sri-meta">${p.sku?'SKU: '+esc(p.sku)+' · ':''}${p.categoria?esc(p.categoria)+' · ':''}Stock: ${fmtNum(p.stock_actual)}</span>
      </div>
      <span class="sri-costo">${fmt(p.costo)}</span>
    </div>`).join('');
}
function agregarProductoAlCarritoCxP(productoId, escalaElegida) {
  const p = STATE.productos.find(x => x.id === productoId);
  if (!p) return;
  const _escalasP = (p.tipo_costo === 'escala' && STATE.escalasCosto && STATE.escalasCosto[p.id]) || [];
  if (!escalaElegida && _escalasP.length && !STATE.carrito.find(l => l.producto.id === productoId)) {
    abrirSelectorEscalaCostoCxP(productoId);
    return;
  }
  const existente = STATE.carrito.find(l => l.producto.id === productoId);
  if (existente) { existente.cantidad++; recalcularLineaCxP(existente); }
  else {
    const linea = { producto: p, cantidad: 1, precioUnitario: Number(escalaElegida ? escalaElegida.costo : (p.costo||0)), descuento: 0, ivaPorc: STATE.ivaActivo?STATE.ivaPorcentaje:0 };
    recalcularLineaCxP(linea);
    STATE.carrito.push(linea);
  }
  renderCarritoCxP();
  const sp = document.getElementById('np-producto-search'); if (sp) sp.value = '';
  const sr = document.getElementById('np-search-results');  if (sr) sr.innerHTML = '';
}

/* ------------------------------------------------------------
   PRODUCTO NUEVO — misma idea que "Comprar y agregar al inventario"
   de Compras: crea el producto sin salir del flujo de compra. Aquí
   se agrega como una línea más del carrito (stock_actual arranca en
   0 y la cantidad de esta compra se suma al guardar, igual que con
   cualquier otro producto — incluyendo el costo promedio ponderado).
   ------------------------------------------------------------ */
function toggleProductoNuevoCxP(mostrar) {
  const form = document.getElementById('np-producto-nuevo-form');
  if (!form) return;
  const mostrarForm = mostrar !== undefined ? mostrar : form.style.display === 'none';
  form.style.display = mostrarForm ? 'block' : 'none';
  if (mostrarForm) {
    ['pn-nombre','pn-categoria','pn-sku','pn-costo','pn-precio'].forEach(id => { const e=document.getElementById(id); if(e) e.value=''; });
    const cant = document.getElementById('pn-cantidad'); if (cant) cant.value = '1';
    const err = document.getElementById('pn-error'); if (err) err.textContent = '';
  }
}

async function crearProductoNuevoCxP() {
  const errEl = document.getElementById('pn-error');
  errEl.textContent = '';

  const nombre = document.getElementById('pn-nombre')?.value.trim();
  const categoria = document.getElementById('pn-categoria')?.value.trim() || null;
  const sku = document.getElementById('pn-sku')?.value.trim() || null;
  const costo = parseFloat(document.getElementById('pn-costo')?.value);
  const precio = parseFloat(document.getElementById('pn-precio')?.value);
  const cantidad = parseFloat(document.getElementById('pn-cantidad')?.value);

  if (!nombre) { errEl.textContent = 'El nombre del producto es requerido.'; return; }
  if (isNaN(costo) || costo < 0) { errEl.textContent = 'Indica un costo unitario válido.'; return; }
  if (isNaN(precio) || precio < 0) { errEl.textContent = 'Indica un precio de venta válido.'; return; }
  if (!(cantidad > 0)) { errEl.textContent = 'La cantidad debe ser mayor a cero.'; return; }

  setBtnLoading('btn-crear-producto-cxp', true);
  try {
    const { data: nuevoProd, error } = await sbClient.from('productos').insert({
      auth_user_id: STATE.userId, tipo: 'producto', nombre, categoria, sku,
      costo, precio, stock_actual: 0, activo: true,
    }).select().single();
    if (error) throw error;

    STATE.productos.push(nuevoProd);
    const linea = { producto: nuevoProd, cantidad, precioUnitario: costo, descuento: 0, ivaPorc: STATE.ivaActivo?STATE.ivaPorcentaje:0 };
    recalcularLineaCxP(linea);
    STATE.carrito.push(linea);
    renderCarritoCxP();

    toggleProductoNuevoCxP(false);
    showToast(`Producto "${nombre}" creado y agregado al carrito`);
  } catch (e) {
    console.error('crearProductoNuevoCxP:', e);
    errEl.textContent = 'Error al crear el producto: ' + (e.message||'');
  } finally {
    setBtnLoading('btn-crear-producto-cxp', false);
  }
}
function recalcularLineaCxP(linea) {
  const base = linea.cantidad * linea.precioUnitario;
  const baseDesc = base - (linea.descuento||0);
  linea.ivaPorc = STATE.ivaActivo ? STATE.ivaPorcentaje : 0;
  linea.ivaMonto = baseDesc * (linea.ivaPorc/100);
  linea.subtotal = baseDesc + linea.ivaMonto;
}
function renderCarritoCxP() {
  const tbody = document.getElementById('np-carrito-tbody');
  if (!tbody) return;
  if (!STATE.carrito.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Busca y agrega productos arriba</td></tr>`;
    actualizarResumenCxP();
    return;
  }
  tbody.innerHTML = STATE.carrito.map((l, idx) => `
    <tr>
      <td style="font-weight:500">${esc(l.producto.nombre)}${l.producto.sku && String(l.producto.sku).trim() && String(l.producto.sku).trim() !== '-' ? `<div style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted);font-weight:400">Código: ${esc(l.producto.sku)}</div>` : ''}</td>
      <td><input type="number" class="carrito-input" value="${l.cantidad}" min="0.01" step="0.01" onchange="actualizarLineaCarritoCxP(${idx},'cantidad',this.value)" style="width:70px"/></td>
      <td>${selectorEscalaCostoCxP(l, idx)}<input type="number" class="carrito-input" value="${l.precioUnitario}" min="0" step="0.01" onchange="actualizarLineaCarritoCxP(${idx},'precioUnitario',this.value)" style="width:90px"/></td>
      <td><input type="number" class="carrito-input" value="${l.descuento}" min="0" step="0.01" onchange="actualizarLineaCarritoCxP(${idx},'descuento',this.value)" style="width:80px"/></td>
      <td class="td-right" style="font-size:12px;color:var(--text-muted)">${l.ivaPorc>0?l.ivaPorc+'%':'—'}</td>
      <td class="td-right td-money">${fmt(l.subtotal)}</td>
      <td><button class="btn-icon btn-icon-danger" onclick="eliminarLineaCarritoCxP(${idx})" title="Eliminar"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button></td>
    </tr>`).join('');
  actualizarResumenCxP();
}
// Escala de costos (opcional por producto): atajo para llenar el costo; sigue editable a mano.
function selectorEscalaCostoCxP(linea, idx) {
  const p = linea.producto;
  const escalas = (p && p.tipo_costo === 'escala' && STATE.escalasCosto && STATE.escalasCosto[p.id]) || [];
  if (!escalas.length) return '';
  const actual = escalas.find(e => Math.abs(Number(e.costo) - Number(linea.precioUnitario)) < 0.0001);
  return `<select onchange="elegirCostoEscalaCxP(${idx}, this.value)" title="Escala de costos" style="width:100%;margin-bottom:4px;font-size:11.5px;padding:2px 6px;border:1px solid var(--border);border-radius:6px;background:var(--bg-surface,#fff);color:inherit">
    ${escalas.map(e => `<option value="${e.id}" ${actual && actual.id === e.id ? 'selected' : ''}>${esc(e.nombre)} — ${fmt(e.costo)}</option>`).join('')}
    ${actual ? '' : '<option value="" selected>Otro costo (escrito a mano)</option>'}
  </select>`;
}
let _escalaCostoPendienteCxP = null;
function abrirSelectorEscalaCostoCxP(productoId) {
  const prod = STATE.productos.find(p => p.id === productoId);
  const escalas = (prod && prod.tipo_costo === 'escala' && STATE.escalasCosto && STATE.escalasCosto[prod.id]) || [];
  if (!prod || !escalas.length) return;
  _escalaCostoPendienteCxP = productoId;
  document.getElementById('esc-costo-title').textContent = prod.nombre;
  document.getElementById('esc-costo-lista').innerHTML = escalas.map((e, i) => `
    <label class="esc-costo-opcion">
      <input type="radio" name="esc-costo-radio" value="${e.id}" ${i === 0 ? 'checked' : ''} />
      <span class="esc-costo-nombre">${esc(e.nombre)}</span>
      <span class="esc-costo-valor">${fmt(e.costo)}</span>
    </label>`).join('');
  openModal('modal-escala-costo');
}
function confirmarSeleccionEscalaCosto() {
  const id = _escalaCostoPendienteCxP; if (!id) return;
  const radio = document.querySelector('input[name="esc-costo-radio"]:checked');
  if (!radio) return;
  const prod = STATE.productos.find(p => p.id === id);
  const e = (((STATE.escalasCosto || {})[id]) || []).find(x => x.id === radio.value);
  if (!prod || !e) return;
  closeModal('modal-escala-costo');
  _escalaCostoPendienteCxP = null;
  agregarProductoAlCarritoCxP(id, e);
}
function cerrarSelectorEscalaCosto() { closeModal('modal-escala-costo'); _escalaCostoPendienteCxP = null; }

function elegirCostoEscalaCxP(idx, escalaId) {
  const l = STATE.carrito[idx]; if (!l || !escalaId) return;
  const e = ((STATE.escalasCosto || {})[l.producto.id] || []).find(x => x.id === escalaId); if (!e) return;
  l.precioUnitario = Number(e.costo);
  recalcularLineaCxP(l);
  renderCarritoCxP();
}
function actualizarLineaCarritoCxP(idx, campo, valor) {
  const l = STATE.carrito[idx]; if (!l) return;
  l[campo] = parseFloat(valor) || 0;
  recalcularLineaCxP(l);
  renderCarritoCxP();
}
function eliminarLineaCarritoCxP(idx) { STATE.carrito.splice(idx,1); renderCarritoCxP(); }

function toggleIVACxP(activo) {
  STATE.ivaActivo = activo;
  const wrap = document.getElementById('np-iva-porcentaje-wrap');
  if (wrap) wrap.style.display = activo ? 'flex' : 'none';
  STATE.carrito.forEach(recalcularLineaCxP);
  renderCarritoCxP();
}
function actualizarIVAPorcentajeCxP() {
  const val = parseFloat(document.getElementById('np-iva-porcentaje')?.value || 15);
  STATE.ivaPorcentaje = isNaN(val) ? 15 : val;
  STATE.carrito.forEach(recalcularLineaCxP);
  renderCarritoCxP();
}
function calcularTotalesCxP() {
  let subtotal=0, descTotal=0, ivaTotal=0;
  STATE.carrito.forEach(l => { subtotal += l.cantidad*l.precioUnitario; descTotal += l.descuento||0; ivaTotal += l.ivaMonto||0; });
  const total = subtotal - descTotal + ivaTotal;
  return { subtotal, descTotal, ivaTotal, total };
}
function actualizarResumenCxP() {
  const { subtotal, descTotal, ivaTotal, total } = calcularTotalesCxP();
  const set = (id,v) => { const e=document.getElementById(id); if(e) e.textContent=v; };
  set('np-resumen-subtotal', fmt(subtotal));
  set('np-resumen-descuento', descTotal>0?`-${fmt(descTotal)}`:'—');
  set('np-resumen-iva', ivaTotal>0?fmt(ivaTotal):'—');
  set('np-resumen-total', fmt(total));
  const btnPreview = document.getElementById('np-total-preview');
  if (btnPreview) btnPreview.textContent = fmt(total);
  previewCuotasCxP();
}

/* =====================================================
   TIPO DE PAGO / TIPO DE CRÉDITO
===================================================== */
function seleccionarTipoCreditoCxP(tipo) {
  STATE.tipoCredito = tipo;
  document.getElementById('tc-opt-fecha_fija').classList.toggle('activo', tipo==='fecha_fija');
  document.getElementById('tc-opt-cuotas').classList.toggle('activo', tipo==='cuotas');
  document.getElementById('np-form-fecha-fija').style.display = tipo==='fecha_fija' ? 'block' : 'none';
  document.getElementById('np-form-cuotas').style.display     = tipo==='cuotas'    ? 'block' : 'none';
  previewCuotasCxP();
}
function generarCuotasCxP(total, numCuotas, fechaInicio, frecuencia) {
  numCuotas = Math.max(1, parseInt(numCuotas)||1);
  const base = Math.floor((total/numCuotas)*100)/100;
  let acumulado = 0;
  const cuotas = [];
  for (let i=0; i<numCuotas; i++) {
    let monto = base;
    if (i === numCuotas-1) monto = round2(total - acumulado); // la última absorbe el redondeo
    acumulado = round2(acumulado + monto);
    cuotas.push({
      numero: i+1,
      fecha_vencimiento: sumarFrecuenciaCxP(fechaInicio, frecuencia, i),
      monto_total: monto, monto_pagado: 0, saldo: monto, estado: 'pendiente',
    });
  }
  return cuotas;
}
function previewCuotasCxP() {
  const el = document.getElementById('np-cuotas-preview');
  if (!el || STATE.tipoCredito!=='cuotas') { if(el) el.textContent=''; return; }
  const { total } = calcularTotalesCxP();
  const numCuotas = parseInt(document.getElementById('np-num-cuotas')?.value)||0;
  const fechaInicio = document.getElementById('np-fecha-primera-cuota')?.value;
  const frecuencia = document.getElementById('np-frecuencia')?.value || 'mensual';
  if (!total || !numCuotas || !fechaInicio) { el.textContent = 'Completa el total, número de cuotas y fecha para ver el detalle.'; return; }
  const cuotas = generarCuotasCxP(total, numCuotas, fechaInicio, frecuencia);
  el.innerHTML = `${numCuotas} cuotas de ${fmt(cuotas[0].monto_total)} c/u (última: ${fmt(cuotas[cuotas.length-1].monto_total)}). Última fecha: ${fmtDate(cuotas[cuotas.length-1].fecha_vencimiento)}.`;
}

/* =====================================================
   ABRIR / RESET MODAL NUEVA CUENTA
===================================================== */
/* =====================================================
   CUENTA DIRECTA — gasto o deuda con un proveedor que NO es compra
   de mercancia. Nunca toca productos/detalle_compras/compras --
   crea la fila en cuentas_por_pagar directo, con compra_id en null
   (la tabla y el resto del modulo ya soportan esto desde antes:
   pagos, edicion y eliminacion ya revisan "if (cuenta.compra_id)"
   antes de tocar la parte de inventario, asi que una cuenta sin
   compra_id se comporta exactamente igual en todo lo demas).
===================================================== */
/* =====================================================
   AMORTIZACION CON PRIMA E INTERES (Cuenta Directa)
   Misma matematica ya probada en Creditos, sin impuestos (no
   aplica para un gasto/deuda que no es venta de productos).
===================================================== */
function calcularPrimaDirecta(monto, tipo, valor) {
  monto = Number(monto)||0; valor = Number(valor)||0;
  if (tipo === 'fija') return Math.min(round2(valor), monto);
  if (tipo === 'porcentual') return round2(monto * valor / 100);
  return 0;
}

function generarAmortizacionDirecta({ capitalFinanciado, tasaInteres, metodo, frecuencia, numCuotas, fechaInicio }) {
  capitalFinanciado = Number(capitalFinanciado)||0;
  numCuotas = Math.max(1, parseInt(numCuotas)||1);
  tasaInteres = Number(tasaInteres)||0;
  const cuotas = [];
  let totalIntereses = 0;

  if (tasaInteres <= 0) {
    const capitalCuota = round2(capitalFinanciado / numCuotas);
    let saldo = capitalFinanciado;
    for (let i = 1; i <= numCuotas; i++) {
      const esUltima = i === numCuotas;
      const cap = esUltima ? round2(saldo) : capitalCuota;
      saldo = round2(saldo - cap);
      cuotas.push({ numero: i, fecha_vencimiento: sumarFrecuenciaCxP(fechaInicio, frecuencia, i), capital: cap, interes: 0, monto_total: cap, saldo });
    }
  } else if (metodo === 'frances') {
    const r = tasaInteres / 100;
    const cuotaFija = capitalFinanciado * (r * Math.pow(1+r, numCuotas)) / (Math.pow(1+r, numCuotas) - 1);
    let saldo = capitalFinanciado;
    for (let i = 1; i <= numCuotas; i++) {
      const interes = round2(saldo * r);
      let cap = round2(cuotaFija - interes);
      const esUltima = i === numCuotas;
      if (esUltima) cap = round2(saldo);
      saldo = round2(saldo - cap);
      totalIntereses = round2(totalIntereses + interes);
      cuotas.push({ numero: i, fecha_vencimiento: sumarFrecuenciaCxP(fechaInicio, frecuencia, i), capital: cap, interes, monto_total: round2(cap+interes), saldo });
    }
  } else {
    // "simple": interes total = capital*tasa (un solo cargo), prorrateado en partes iguales
    totalIntereses = round2(capitalFinanciado * tasaInteres / 100);
    const interesCuota = round2(totalIntereses / numCuotas);
    const capitalCuota = round2(capitalFinanciado / numCuotas);
    let saldo = capitalFinanciado;
    for (let i = 1; i <= numCuotas; i++) {
      const esUltima = i === numCuotas;
      const cap = esUltima ? round2(saldo) : capitalCuota;
      const interes = esUltima ? round2(totalIntereses - interesCuota*(numCuotas-1)) : interesCuota;
      saldo = round2(saldo - cap);
      cuotas.push({ numero: i, fecha_vencimiento: sumarFrecuenciaCxP(fechaInicio, frecuencia, i), capital: cap, interes, monto_total: round2(cap+interes), saldo });
    }
  }
  return { cuotas, totalIntereses, totalFinanciado: round2(capitalFinanciado + totalIntereses) };
}

// Calculo INVERSO para el modo "manual": dado un monto fijo mensual
// que el usuario ya sabe que puede pagar, calcula cuantas cuotas
// hacen falta -- en vez de elegir el numero de cuotas y que el
// sistema calcule cuanto sale cada una (el modo normal).
function calcularCuotasNecesarias(capitalFinanciado, tasaInteres, metodo, montoFijo) {
  capitalFinanciado = Number(capitalFinanciado)||0;
  tasaInteres = Number(tasaInteres)||0;
  montoFijo = Number(montoFijo)||0;
  if (montoFijo <= 0) return null;

  if (tasaInteres <= 0) return Math.max(1, Math.ceil(capitalFinanciado / montoFijo));

  if (metodo === 'frances') {
    const r = tasaInteres / 100;
    // El pago fijo debe cubrir al menos el interes del primer periodo
    // -- si no, la deuda nunca terminaria de pagarse.
    if (montoFijo <= capitalFinanciado * r) return null;
    return Math.max(1, Math.ceil(Math.log(montoFijo / (montoFijo - capitalFinanciado*r)) / Math.log(1+r)));
  }
  // "simple": el interes total es fijo (un solo cargo), no depende de N
  const totalIntereses = round2(capitalFinanciado * tasaInteres / 100);
  return Math.max(1, Math.ceil(round2(capitalFinanciado + totalIntereses) / montoFijo));
}

function abrirNuevaCuentaDirecta() {
  document.getElementById('ncd-proveedor-select').innerHTML =
    `<option value="">— Selecciona un proveedor —</option>` +
    STATE.proveedores.filter(p => p.activo).map(p =>
      `<option value="${p.id}">${esc(p.nombre)}${p.telefono ? ' — '+esc(p.telefono) : ''}</option>`
    ).join('');
  document.getElementById('ncd-nuevo-proveedor-form').style.display = 'none';
  document.getElementById('ncd-prov-nombre').value = '';
  document.getElementById('ncd-concepto').value = '';
  document.getElementById('ncd-clase').value = 'inventario';
  document.getElementById('ncd-monto').value = '';
  document.getElementById('ncd-fecha').value = todayISO();
  document.getElementById('ncd-prima-tipo').value = 'ninguna';
  document.getElementById('ncd-prima-valor').value = '';
  document.getElementById('ncd-prima-valor').disabled = true;
  document.getElementById('ncd-wrap-metodo-prima').style.display = 'none';
  document.getElementById('ncd-wrap-banco').style.display = 'none';
  document.getElementById('ncd-banco').value = '';
  document.getElementById('ncd-tasa-interes').value = 0;
  document.getElementById('ncd-metodo-amortizacion').value = 'frances';
  document.getElementById('ncd-fecha-vencimiento').value = '';
  document.getElementById('ncd-num-cuotas').value = 2;
  document.getElementById('ncd-monto-fijo').value = '';
  document.getElementById('ncd-fecha-primera-cuota').value = '';
  document.getElementById('ncd-frecuencia').value = 'mensual';
  document.getElementById('ncd-observaciones').value = '';
  document.getElementById('ncd-error').textContent = '';
  STATE.proveedorSeleccionadoDirecto = null;
  STATE.tipoCreditoDirecto = null;
  STATE.modoCalculoDirecto = 'auto';
  STATE.tieneInteresDirecto = false;
  setTipoCreditoDirecto('fecha_fija');
  setModoCalculoDirecto('auto');
  setTieneInteresDirecto(false);
  montarComisionTarjetaCxP('ncd', 'ncd-wrap-banco', 'ncd-metodo-prima', () => {
    const t = document.getElementById('ncd-prima-tipo')?.value || 'ninguna';
    const v = Number(document.getElementById('ncd-prima-valor')?.value) || 0;
    const m = Number(document.getElementById('ncd-monto')?.value) || 0;
    try { return calcularPrimaDirecta(m, t, v); } catch (_) { return 0; }
  });
  openModal('modal-nueva-cuenta-directa');
}

function onSelectProveedorDirecto() {
  const id = document.getElementById('ncd-proveedor-select')?.value;
  STATE.proveedorSeleccionadoDirecto = id ? (STATE.proveedores.find(p => p.id === id) || null) : null;
  if (id) toggleNuevoProveedorDirecto(false);
}

function toggleNuevoProveedorDirecto(mostrar) {
  document.getElementById('ncd-nuevo-proveedor-form').style.display = mostrar ? 'block' : 'none';
  if (mostrar) {
    document.getElementById('ncd-proveedor-select').value = '';
    STATE.proveedorSeleccionadoDirecto = null;
  }
}

async function guardarNuevoProveedorDirecto() {
  const nombre = document.getElementById('ncd-prov-nombre')?.value.trim();
  if (!nombre) { showToast('El nombre del proveedor es requerido', 'error'); return; }
  try {
    setBtnLoading('btn-guardar-proveedor-directo', true);
    const { data, error } = await sbClient.from('proveedores')
      .insert({ auth_user_id: STATE.userId, nombre, activo: true }).select().single();
    if (error) throw error;
    STATE.proveedores.push(data);
    STATE.proveedorSeleccionadoDirecto = data;
    document.getElementById('ncd-proveedor-select').innerHTML =
      `<option value="">— Selecciona un proveedor —</option>` +
      STATE.proveedores.filter(p => p.activo).map(p => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('');
    document.getElementById('ncd-proveedor-select').value = data.id;
    toggleNuevoProveedorDirecto(false);
    showToast('Proveedor guardado');
  } catch (e) {
    showToast('Error al guardar proveedor: ' + (e.message||''), 'error');
  } finally {
    setBtnLoading('btn-guardar-proveedor-directo', false);
  }
}

function setTipoCreditoDirecto(tipo) {
  STATE.tipoCreditoDirecto = tipo;
  const btnFija = document.getElementById('ncd-tipo-fecha-fija');
  const btnCuotas = document.getElementById('ncd-tipo-cuotas');
  // Cambio visual directo (sin depender de una clase CSS compartida
  // con otro tipo de boton) -- autonomo, no puede afectar nada mas.
  btnFija.style.borderColor   = tipo === 'fecha_fija' ? 'var(--accent)' : '';
  btnFija.style.background    = tipo === 'fecha_fija' ? 'var(--accent-soft)' : '';
  btnCuotas.style.borderColor = tipo === 'cuotas' ? 'var(--accent)' : '';
  btnCuotas.style.background  = tipo === 'cuotas' ? 'var(--accent-soft)' : '';
  document.getElementById('ncd-wrap-fecha-fija').style.display = tipo === 'fecha_fija' ? 'block' : 'none';
  document.getElementById('ncd-wrap-cuotas').style.display     = tipo === 'cuotas'     ? 'block' : 'none';
  onCambioMontoODatosDirecto();
}

// Apagado (por defecto) deja el formulario simple: solo cuotas o
// monto fijo, sin mas opciones. Encendido muestra tasa+metodo.
function setTieneInteresDirecto(tiene) {
  STATE.tieneInteresDirecto = tiene;
  const btnNo = document.getElementById('ncd-interes-no');
  const btnSi = document.getElementById('ncd-interes-si');
  btnNo.style.borderColor = !tiene ? 'var(--accent)' : '';
  btnNo.style.background  = !tiene ? 'var(--accent-soft)' : '';
  btnSi.style.borderColor = tiene ? 'var(--accent)' : '';
  btnSi.style.background  = tiene ? 'var(--accent-soft)' : '';
  document.getElementById('ncd-wrap-interes-detalle').style.display = tiene ? 'block' : 'none';
  if (!tiene) document.getElementById('ncd-tasa-interes').value = 0;
  onCambioMontoODatosDirecto();
}

function setModoCalculoDirecto(modo) {
  STATE.modoCalculoDirecto = modo;
  const btnAuto = document.getElementById('ncd-modo-auto');
  const btnManual = document.getElementById('ncd-modo-manual');
  btnAuto.style.borderColor   = modo === 'auto' ? 'var(--accent)' : '';
  btnAuto.style.background    = modo === 'auto' ? 'var(--accent-soft)' : '';
  btnManual.style.borderColor = modo === 'manual' ? 'var(--accent)' : '';
  btnManual.style.background  = modo === 'manual' ? 'var(--accent-soft)' : '';
  document.getElementById('ncd-wrap-num-cuotas').style.display  = modo === 'auto'   ? 'block' : 'none';
  document.getElementById('ncd-wrap-monto-fijo').style.display  = modo === 'manual' ? 'block' : 'none';
  onCambioMontoODatosDirecto();
}

// Funcion "maestra" -- se llama cada vez que cambia cualquier campo
// relevante (monto, prima, tasa, metodo, modo, num_cuotas o monto
// fijo). Recalcula todo en cadena: prima -> capital financiado ->
// (modo manual: cuantas cuotas hacen falta) -> tabla de amortizacion.
function onCambioMontoODatosDirecto() {
  const monto = Number(document.getElementById('ncd-monto')?.value) || 0;
  const primaTipo = document.getElementById('ncd-prima-tipo')?.value || 'ninguna';
  const primaValorInput = document.getElementById('ncd-prima-valor');
  primaValorInput.disabled = (primaTipo === 'ninguna');
  const primaValor = Number(primaValorInput.value) || 0;
  const primaMonto = calcularPrimaDirecta(monto, primaTipo, primaValor);

  document.getElementById('ncd-wrap-metodo-prima').style.display = primaMonto > 0 ? 'block' : 'none';
  const resumenPrima = document.getElementById('ncd-prima-resumen');
  if (resumenPrima) resumenPrima.textContent = primaMonto > 0 ? `Se pagan ${fmt(primaMonto)} de inmediato (sale de Caja al guardar) — el resto (${fmt(round2(monto-primaMonto))}) queda como deuda.` : '';

  const capitalFinanciado = round2(monto - primaMonto);
  const tasaInteres = STATE.tieneInteresDirecto ? (Number(document.getElementById('ncd-tasa-interes')?.value) || 0) : 0;
  const metodo = document.getElementById('ncd-metodo-amortizacion')?.value || 'frances';

  const wrapTabla = document.getElementById('ncd-amortizacion-wrap');
  const tbody = document.getElementById('ncd-amortizacion-tbody');
  const resumenIntereses = document.getElementById('ncd-total-intereses-resumen');
  if (STATE.tipoCreditoDirecto !== 'cuotas') { wrapTabla.style.display = 'none'; resumenIntereses.style.display = 'none'; return; }

  const fechaInicio = document.getElementById('ncd-fecha-primera-cuota')?.value;
  const frecuencia = document.getElementById('ncd-frecuencia')?.value || 'mensual';
  const calcCuotasEl = document.getElementById('ncd-num-cuotas-calculado');

  let numCuotas;
  if (STATE.modoCalculoDirecto === 'manual') {
    const montoFijo = Number(document.getElementById('ncd-monto-fijo')?.value) || 0;
    numCuotas = calcularCuotasNecesarias(capitalFinanciado, tasaInteres, metodo, montoFijo);
    if (numCuotas === null) {
      if (calcCuotasEl) calcCuotasEl.innerHTML = `<span style="color:var(--danger)">Ese monto no alcanza ni para cubrir el interés — sube el monto mensual.</span>`;
      wrapTabla.style.display = 'none'; resumenIntereses.style.display = 'none';
      return;
    }
    if (calcCuotasEl) calcCuotasEl.textContent = montoFijo > 0 ? `Con ${fmt(montoFijo)} al mes, hacen falta ${numCuotas} cuota${numCuotas===1?'':'s'}.` : '';
  } else {
    numCuotas = parseInt(document.getElementById('ncd-num-cuotas')?.value) || 0;
  }

  if (!capitalFinanciado || !numCuotas || !fechaInicio) { wrapTabla.style.display = 'none'; resumenIntereses.style.display = 'none'; return; }

  const { cuotas, totalIntereses, totalFinanciado } = generarAmortizacionDirecta({ capitalFinanciado, tasaInteres, metodo, frecuencia, numCuotas, fechaInicio });

  tbody.innerHTML = cuotas.map(c => `
    <tr>
      <td>${c.numero}</td><td>${fmtDate(c.fecha_vencimiento)}</td>
      <td>${fmt(c.capital)}</td><td>${fmt(c.interes)}</td>
      <td>${fmt(c.monto_total)}</td><td>${fmt(c.saldo)}</td>
    </tr>`).join('');
  wrapTabla.style.display = 'block';

  if (totalIntereses > 0) {
    resumenIntereses.textContent = `Total de intereses: ${fmt(totalIntereses)} — total a pagar en cuotas: ${fmt(totalFinanciado)}`;
    resumenIntereses.style.display = 'block';
  } else {
    resumenIntereses.style.display = 'none';
  }
}

async function guardarCuentaDirecta() {
  const errEl = document.getElementById('ncd-error');
  errEl.textContent = '';

  // ---- Validaciones ----
  if (!STATE.proveedorSeleccionadoDirecto?.id) { errEl.textContent = 'Selecciona un proveedor.'; return; }
  const concepto = document.getElementById('ncd-concepto')?.value.trim();
  if (!concepto) { errEl.textContent = 'Escribe de qué es esta cuenta.'; return; }
  const montoOriginal = Number(document.getElementById('ncd-monto')?.value);
  if (!montoOriginal || montoOriginal <= 0) { errEl.textContent = 'Escribe un monto válido.'; return; }
  const fecha = document.getElementById('ncd-fecha')?.value;
  if (!fecha) { errEl.textContent = 'Elige la fecha de la deuda.'; return; }

  // ---- Prima ----
  const primaTipo = document.getElementById('ncd-prima-tipo')?.value || 'ninguna';
  const primaValor = Number(document.getElementById('ncd-prima-valor')?.value) || 0;
  const primaMonto = calcularPrimaDirecta(montoOriginal, primaTipo, primaValor);
  let metodoPrimaId = null, metodoPrimaNombre = null, bancoPrimaId = null;
  if (primaMonto > 0) {
    const selMetodo = document.getElementById('ncd-metodo-prima');
    metodoPrimaId = selMetodo?.value || null;
    metodoPrimaNombre = selMetodo?.selectedOptions[0]?.dataset.nombre || 'Efectivo';
    if (document.getElementById('ncd-wrap-banco').style.display !== 'none') {
      bancoPrimaId = document.getElementById('ncd-banco').value || null;
      if (!bancoPrimaId) { errEl.textContent = 'Indica de qué banco salió la prima.'; return; }
    }
  }
  let comisionPrima = null;
  if (primaMonto > 0) {
    try { comisionPrima = window.N360ComisionPago ? N360ComisionPago.leer('ncd') : null; } catch (eCom) { errEl.textContent = eCom.message; return; }
  }
  const capitalFinanciado = round2(montoOriginal - primaMonto);
  if (capitalFinanciado < 0) { errEl.textContent = 'La prima no puede ser mayor que el monto total.'; return; }

  // ---- Tipo de credito / interes / cuotas ----
  const tasaInteres = STATE.tieneInteresDirecto ? (Number(document.getElementById('ncd-tasa-interes')?.value) || 0) : 0;
  const metodoAmortizacion = tasaInteres > 0 ? (document.getElementById('ncd-metodo-amortizacion')?.value || 'frances') : null;

  let fechaVencimiento = null, numCuotas = null, frecuencia = null, cuotasGeneradas = [], totalIntereses = 0, totalFinanciado = capitalFinanciado;

  if (STATE.tipoCreditoDirecto === 'fecha_fija') {
    fechaVencimiento = document.getElementById('ncd-fecha-vencimiento')?.value;
    if (!fechaVencimiento) { errEl.textContent = 'Elige la fecha de vencimiento.'; return; }
    // Sin cuotas, pero si hay tasa de interes tambien se aplica al monto financiado.
    totalIntereses = tasaInteres > 0 ? round2(capitalFinanciado * tasaInteres / 100) : 0;
    totalFinanciado = round2(capitalFinanciado + totalIntereses);
  } else {
    const fechaPrimeraCuota = document.getElementById('ncd-fecha-primera-cuota')?.value;
    frecuencia = document.getElementById('ncd-frecuencia')?.value || 'mensual';
    if (!fechaPrimeraCuota) { errEl.textContent = 'Elige la fecha de la primera cuota.'; return; }

    if (STATE.modoCalculoDirecto === 'manual') {
      const montoFijo = Number(document.getElementById('ncd-monto-fijo')?.value) || 0;
      if (!montoFijo || montoFijo <= 0) { errEl.textContent = 'Escribe cuánto puedes pagar fijo cada mes.'; return; }
      numCuotas = calcularCuotasNecesarias(capitalFinanciado, tasaInteres, metodoAmortizacion, montoFijo);
      if (numCuotas === null) { errEl.textContent = 'Ese monto fijo no alcanza ni para cubrir el interés — sube el monto.'; return; }
    } else {
      numCuotas = parseInt(document.getElementById('ncd-num-cuotas')?.value) || 0;
      if (numCuotas < 1) { errEl.textContent = 'El número de cuotas debe ser al menos 1.'; return; }
    }

    const resultado = generarAmortizacionDirecta({ capitalFinanciado, tasaInteres, metodo: metodoAmortizacion, frecuencia, numCuotas, fechaInicio: fechaPrimeraCuota });
    cuotasGeneradas = resultado.cuotas;
    totalIntereses = resultado.totalIntereses;
    totalFinanciado = resultado.totalFinanciado;
    fechaVencimiento = cuotasGeneradas[cuotasGeneradas.length-1].fecha_vencimiento;
  }

  const observaciones = document.getElementById('ncd-observaciones')?.value.trim() || null;

  setBtnLoading('ncd-btn-guardar', true);
  try {
    const numero = await generarNumeroCxP();

    // monto_total/saldo_pendiente SIGUEN significando lo mismo que en
    // todo el resto del modulo (saldo_pendiente = monto_total -
    // monto_pagado) -- monto_total ahora incluye el monto ORIGINAL
    // mas los intereses que se generen; monto_pagado arranca en la
    // prima (si la hay), asi el saldo pendiente refleja exacto lo que
    // falta por pagar (el capital financiado + su interes).
    const montoTotalConIntereses = round2(montoOriginal + totalIntereses);
    const { data: cuenta, error: errCuenta } = await sbClient.from('cuentas_por_pagar').insert({
      auth_user_id: STATE.userId, numero,
      proveedor_id: STATE.proveedorSeleccionadoDirecto.id, proveedor_nombre: STATE.proveedorSeleccionadoDirecto.nombre,
      compra_id: null, tipo_credito: STATE.tipoCreditoDirecto, fecha_compra: fecha,
      clase_costo: document.getElementById('ncd-clase')?.value === 'servicio' ? 'servicio' : 'inventario',
      fecha_vencimiento: fechaVencimiento, num_cuotas: STATE.tipoCreditoDirecto==='cuotas'?numCuotas:null,
      frecuencia: STATE.tipoCreditoDirecto==='cuotas'?frecuencia:null,
      monto_original: montoOriginal, prima_tipo: primaTipo, prima_valor: primaValor, prima_monto: primaMonto,
      tasa_interes: tasaInteres, metodo_amortizacion: metodoAmortizacion,
      monto_total: montoTotalConIntereses, monto_pagado: primaMonto, saldo_pendiente: round2(montoTotalConIntereses - primaMonto),
      estado: 'pendiente',
      observaciones: concepto + (observaciones ? ' — '+observaciones : ''),
      usuario_nombre: STATE.currentUser?.nombre || STATE.userEmail?.split('@')[0] || 'Usuario',
    }).select().single();
    if (errCuenta) throw errCuenta;

    if (STATE.tipoCreditoDirecto === 'cuotas') {
      const cuotasInsert = cuotasGeneradas.map(c => ({
        auth_user_id: STATE.userId, cuenta_id: cuenta.id, numero: c.numero,
        fecha_vencimiento: c.fecha_vencimiento, monto_total: c.monto_total, monto_pagado: 0, saldo: c.monto_total, estado: 'pendiente',
      }));
      const { error: errCuotas } = await sbClient.from('cuentas_por_pagar_cuotas').insert(cuotasInsert);
      if (errCuotas) throw errCuotas;
    }

    // La prima se paga DE INMEDIATO -- sale de Caja ahora mismo, y
    // queda registrada igual que cualquier otro pago a este proveedor
    // (mismo mecanismo ya usado en "Registrar pago", referencia_tipo
    // 'cuenta_por_pagar' apuntando a esta misma cuenta).
    if (primaMonto > 0) {
      const cajaRes = await window.CajaAPI.registrarMovimiento({
        auth_user_id: STATE.userId, tipo_flujo: 'EGRESO', tipo_movimiento: 'PAGO',
        concepto: `Prima — ${cuenta.numero} (${concepto})`, monto: primaMonto,
        metodo_pago_id: metodoPrimaId, metodo_pago_nombre: metodoPrimaNombre, banco_id: bancoPrimaId,
        referencia_tipo: 'cuenta_por_pagar', referencia_id: cuenta.id, observaciones: 'Prima / pago inicial',
      });
      if (!cajaRes.ok) {
        // La prima no salió de Caja: la cuenta NO puede quedar como si ya se hubiera pagado.
        // Se deja la deuda completa (sin prima pagada) y se avisa.
        await sbClient.from('cuentas_por_pagar').update({
          monto_pagado: 0, saldo_pendiente: montoTotalConIntereses, prima_monto: 0, prima_tipo: 'ninguna', prima_valor: 0,
          observaciones: (concepto + (observaciones ? ' — '+observaciones : '')) + ' [La prima de ' + fmt(primaMonto) + ' no pudo salir de Caja y no se registró]',
        }).eq('id', cuenta.id);
        if (STATE.tipoCreditoDirecto === 'cuotas') {
          // las cuotas se generaron sobre el capital financiado (sin la prima); se avisa para rehacerla
          showToast('La cuenta se creó pero la prima NO salió de Caja. Anula esta cuenta y vuelve a crearla: ' + cajaRes.error, 'error');
        } else {
          showToast('La cuenta se creó sin prima porque no pudo salir de Caja: ' + cajaRes.error, 'error');
        }
      } else {
        await sbClient.from('cuentas_por_pagar_pagos').insert({
          auth_user_id: STATE.userId, cuenta_id: cuenta.id, proveedor_id: STATE.proveedorSeleccionadoDirecto.id,
          monto: primaMonto, metodo_pago_id: metodoPrimaId, metodo_pago_nombre: metodoPrimaNombre, banco_id: bancoPrimaId,
          observaciones: 'Prima / pago inicial', saldo_anterior: montoTotalConIntereses, saldo_nuevo: round2(montoTotalConIntereses-primaMonto),
          comprobante_numero: `PAG-${cuenta.numero}-PRIMA`,
          usuario_nombre: STATE.currentUser?.nombre || STATE.userEmail?.split('@')[0] || 'Usuario',
        });
        await registrarComisionTarjetaCxP(comisionPrima, { fecha: todayISO(), metodoId: metodoPrimaId, metodoNombre: metodoPrimaNombre,
          bancoId: bancoPrimaId, descripcion: `Prima ${cuenta.numero} (${concepto})`, origenTipo: 'prima_cxp', origenId: cuenta.id });
      }
    }

    // Métricas del proveedor -- igual que en la compra normal
    await sbClient.from('proveedores').update({
      ultima_compra: fecha,
      monto_acumulado: Number(STATE.proveedorSeleccionadoDirecto.monto_acumulado||0) + montoTotalConIntereses,
      total_compras: Number(STATE.proveedorSeleccionadoDirecto.total_compras||0) + 1,
    }).eq('id', STATE.proveedorSeleccionadoDirecto.id).eq('auth_user_id', STATE.userId);

    closeModal('modal-nueva-cuenta-directa');
    showToast(`Cuenta directa ${cuenta.numero} creada`);
    await Promise.allSettled([loadKPIsCxP(), loadCuentasCxP(), loadProveedores()]);
  } catch (e) {
    console.error('guardarCuentaDirecta:', e);
    errEl.textContent = 'Error al guardar: ' + (e.message||'');
  } finally {
    setBtnLoading('ncd-btn-guardar', false);
  }
}

// Las compras al crédito se registran en Compras (con su número de compra en
// orden y todo en un solo paso). Aquí solo se ven, se pagan y se imprimen.
function irACompraCredito() { window.location.href = 'compras.html?credito=1'; }

function abrirNuevaCuenta() {
  resetFormNuevaCuentaCxP();
  openModal('modal-nueva-cuenta');
}
function resetFormNuevaCuentaCxP() {
  STATE.carrito = [];
  STATE.proveedorSeleccionado = null;
  STATE.ivaActivo = false; STATE.ivaPorcentaje = 15;
  STATE.tipoCredito = 'fecha_fija';

  const sel = document.getElementById('np-proveedor-select'); if (sel) sel.value = '';
  toggleNuevoProveedorCxP(false);
  ['np-prov-nombre','np-prov-telefono','np-prov-email','np-prov-direccion','np-prov-obs'].forEach(id=>{const e=document.getElementById(id); if(e) e.value='';});

  const fecha = document.getElementById('np-fecha'); if (fecha) fecha.value = todayISO();
  const factura = document.getElementById('np-factura'); if (factura) factura.value = '';

  const sp = document.getElementById('np-producto-search'); if (sp) sp.value='';
  const sr = document.getElementById('np-search-results');  if (sr) sr.innerHTML='';
  toggleProductoNuevoCxP(false);
  renderCarritoCxP();

  const ivaCheck = document.getElementById('np-iva-activo'); if (ivaCheck) ivaCheck.checked=false;
  const ivaPorc  = document.getElementById('np-iva-porcentaje'); if (ivaPorc) ivaPorc.value='15';
  toggleIVACxP(false);

  document.querySelector('input[name="np-tipo-credito"][value="fecha_fija"]').checked = true;
  seleccionarTipoCreditoCxP('fecha_fija');

  const fechaVenc = document.getElementById('np-fecha-vencimiento'); if (fechaVenc) fechaVenc.value='';
  const numCuotas = document.getElementById('np-num-cuotas'); if (numCuotas) numCuotas.value='2';
  const fechaPrimeraCuota = document.getElementById('np-fecha-primera-cuota'); if (fechaPrimeraCuota) fechaPrimeraCuota.value='';
  const frecuencia = document.getElementById('np-frecuencia'); if (frecuencia) frecuencia.value='mensual';
  const preview = document.getElementById('np-cuotas-preview'); if (preview) preview.textContent='';

  const obs = document.getElementById('np-observaciones'); if (obs) obs.value='';
  const err = document.getElementById('np-error'); if (err) err.textContent='';
}

/* =====================================================
   NUMERACIÓN
===================================================== */
async function generarNumeroCompraCxP() {
  try {
    const { data } = await sbClient.rpc('siguiente_numero_compra', { p_user_id: STATE.userId });
    return data || ('C-' + String(Date.now()).slice(-6));
  } catch (e) { return 'C-' + String(Date.now()).slice(-6); }
}
async function generarNumeroCxP() {
  try {
    const { data, error } = await sbClient.rpc('generar_numero_cxp', { p_user_id: STATE.userId });
    if (error) throw error;
    return data;
  } catch (e) { return 'CXP-' + String(Date.now()).slice(-6); }
}

/* =====================================================
   GUARDAR NUEVA CUENTA — TRANSACCIÓN COMPLETA
===================================================== */
async function guardarNuevaCuentaCxP() {
  const errEl = document.getElementById('np-error');
  errEl.textContent = '';

  // ---- Validaciones ----
  if (!STATE.proveedorSeleccionado?.id) { errEl.textContent = 'Selecciona un proveedor.'; return; }
  if (!STATE.carrito.length) { errEl.textContent = 'Agrega al menos un producto.'; return; }
  for (const l of STATE.carrito) {
    if (!(l.cantidad > 0)) { errEl.textContent = `Cantidad inválida en "${l.producto.nombre}".`; return; }
    if (l.precioUnitario < 0) { errEl.textContent = `Precio inválido en "${l.producto.nombre}".`; return; }
  }
  const fecha = document.getElementById('np-fecha')?.value || todayISO();
  const factura = document.getElementById('np-factura')?.value.trim() || null;
  const observaciones = document.getElementById('np-observaciones')?.value.trim() || null;

  let fechaVencimiento = null, numCuotas = null, frecuencia = null, cuotasGeneradas = [];
  if (STATE.tipoCredito === 'fecha_fija') {
    fechaVencimiento = document.getElementById('np-fecha-vencimiento')?.value;
    if (!fechaVencimiento) { errEl.textContent = 'Indica la fecha de vencimiento.'; return; }
    if (fechaVencimiento < fecha) { errEl.textContent = 'La fecha de vencimiento no puede ser anterior a la fecha de compra.'; return; }
  } else {
    numCuotas = parseInt(document.getElementById('np-num-cuotas')?.value) || 0;
    const fechaPrimeraCuota = document.getElementById('np-fecha-primera-cuota')?.value;
    frecuencia = document.getElementById('np-frecuencia')?.value || 'mensual';
    if (numCuotas < 1) { errEl.textContent = 'El número de cuotas debe ser al menos 1.'; return; }
    if (!fechaPrimeraCuota) { errEl.textContent = 'Indica la fecha de la primera cuota.'; return; }
    if (fechaPrimeraCuota < fecha) { errEl.textContent = 'La fecha de la primera cuota no puede ser anterior a la fecha de compra.'; return; }
  }

  const { subtotal, descTotal, ivaTotal, total } = calcularTotalesCxP();
  if (total <= 0) { errEl.textContent = 'El total debe ser mayor a cero.'; return; }

  if (STATE.tipoCredito === 'cuotas') {
    const fechaPrimeraCuota = document.getElementById('np-fecha-primera-cuota').value;
    cuotasGeneradas = generarCuotasCxP(total, numCuotas, fechaPrimeraCuota, frecuencia);
    fechaVencimiento = cuotasGeneradas[cuotasGeneradas.length-1].fecha_vencimiento; // informativo
  }

  setBtnLoading('np-btn-guardar', true);
  try {
    const numero = await generarNumeroCompraCxP();

    // 1) Cabecera de compra (misma tabla que usa el módulo Compras).
    //    Cuentas por Pagar SIEMPRE es a crédito, así que la compra
    //    siempre queda "pendiente" (nunca descuenta Caja al crearla).
    const { data: compra, error: errCompra } = await sbClient.from('compras').insert({
      auth_user_id: STATE.userId, numero,
      proveedor_id: STATE.proveedorSeleccionado.id, proveedor_nombre: STATE.proveedorSeleccionado.nombre,
      fecha, subtotal, descuento_total: descTotal, iva_porcentaje: STATE.ivaActivo?STATE.ivaPorcentaje:0, iva_monto: ivaTotal, total,
      metodo_pago_nombre: 'Crédito', estado: 'pendiente',
      observaciones: factura ? `Factura ${factura}${observaciones?' — '+observaciones:''}` : observaciones,
      usuario_nombre: STATE.currentUser?.nombre || STATE.userEmail?.split('@')[0] || 'Usuario',
    }).select().single();
    if (errCompra) throw errCompra;

    // 2) Detalle + stock + COSTO PROMEDIO PONDERADO.
    //    Aunque una compra a crédito no descuenta Caja de inmediato, el
    //    inventario que entra sí tiene un valor — si no se actualizara el
    //    costo, "Productos/Servicios" seguiría mostrando el valor de
    //    inventario con el costo viejo, subestimando lo que en realidad
    //    vale el stock después de esta compra.
    //    Fórmula: nuevo_costo = (stock_antes×costo_antes + cantidad×precio_compra) / stock_después
    for (const l of STATE.carrito) {
      const cantidadComprada = Number(l.cantidad);
      // Existencia y costo promedio se calculan en el servidor sobre los
      // valores REALES del momento (antes se usaban los que la página
      // cargó al abrir; si se vendía algo en ese rato, se pisaba).
      const { data: ent, error: errStock } = await sbClient.rpc('stock_entrada_costo', {
        p_producto_id: l.producto.id, p_cantidad: cantidadComprada, p_costo_unitario: Number(l.precioUnitario), p_promediar: true,
      });
      if (errStock) throw errStock;
      const stockAntes = Number(ent?.antes ?? 0), stockDespues = Number(ent?.despues ?? cantidadComprada);

      const { error: errDet } = await sbClient.from('detalle_compras').insert({
        auth_user_id: STATE.userId, compra_id: compra.id, producto_id: l.producto.id,
        producto_nombre: l.producto.nombre, producto_sku: l.producto.sku||null,
        cantidad: l.cantidad, costo_unitario: l.precioUnitario, descuento: l.descuento||0,
        iva_porcentaje: l.ivaPorc||0, iva_monto: l.ivaMonto||0, subtotal: l.subtotal,
        stock_antes: stockAntes, stock_despues: stockDespues,
        // Para que al anular la compra se pueda devolver el costo anterior (igual que en Compras)
        ...(ent && ent.costo_nuevo != null && Number(ent.costo_nuevo) !== Number(ent.costo_antes) ? { costo_antes: Number(ent.costo_antes), costo_despues: Number(ent.costo_nuevo) } : {}),
      });
      if (errDet) throw errDet;
    }

    // 3) Crea la cuenta por pagar — NUNCA descuenta Caja al crearla
    //    (eso solo pasa cuando se registra un pago, en confirmarPagoCxP).
    const numeroCxP = await generarNumeroCxP();
    const { data: cuenta, error: errCuenta } = await sbClient.from('cuentas_por_pagar').insert({
      auth_user_id: STATE.userId, numero: numeroCxP,
      proveedor_id: STATE.proveedorSeleccionado.id, proveedor_nombre: STATE.proveedorSeleccionado.nombre,
      compra_id: compra.id, tipo_credito: STATE.tipoCredito, fecha_compra: fecha,
      fecha_vencimiento: fechaVencimiento, num_cuotas: STATE.tipoCredito==='cuotas'?numCuotas:null,
      frecuencia: STATE.tipoCredito==='cuotas'?frecuencia:null,
      monto_total: total, monto_pagado: 0, saldo_pendiente: total, estado: 'pendiente',
      observaciones, usuario_nombre: STATE.currentUser?.nombre || STATE.userEmail?.split('@')[0] || 'Usuario',
    }).select().single();
    if (errCuenta) throw errCuenta;

    if (STATE.tipoCredito === 'cuotas') {
      const cuotasInsert = cuotasGeneradas.map(c => ({ auth_user_id: STATE.userId, cuenta_id: cuenta.id, ...c }));
      const { error: errCuotas } = await sbClient.from('cuentas_por_pagar_cuotas').insert(cuotasInsert);
      if (errCuotas) throw errCuotas;
    }

    // 4) El IVA de la compra se registra en Impuestos como crédito fiscal
    //    (IVA_COMPRA): reduce el IVA neto a pagar, igual que Créditos ya
    //    hace con el IVA_VENTA para las ventas a crédito.
    if (ivaTotal > 0) await registrarImpuestoCompra(ivaTotal, compra, numeroCxP);

    // 5) Métricas del proveedor (igual que Compras)
    await sbClient.from('proveedores').update({
      ultima_compra: fecha,
      monto_acumulado: Number(STATE.proveedorSeleccionado.monto_acumulado||0) + total,
      total_compras: Number(STATE.proveedorSeleccionado.total_compras||0) + 1,
    }).eq('id', STATE.proveedorSeleccionado.id).eq('auth_user_id', STATE.userId);

    closeModal('modal-nueva-cuenta');
    showToast(`Compra ${numero} registrada — Cuenta ${cuenta.numero} creada`);
    await Promise.allSettled([loadKPIsCxP(), loadCuentasCxP(), loadProveedores(), loadProductosDisponibles()]);
  } catch (e) {
    console.error('guardarNuevaCuentaCxP:', e);
    errEl.textContent = 'Error al guardar: ' + (e.message||'');
  } finally {
    setBtnLoading('np-btn-guardar', false);
  }
}

// Registra el IVA de una compra a crédito como crédito fiscal (IVA_COMPRA)
// en el mismo libro que usa Impuestos, encadenando el saldo igual que
// Créditos hace con registrarImpuestoCredito — pero restando, porque el
// IVA pagado a un proveedor reduce el IVA neto que se debe, no lo aumenta.
async function registrarImpuestoCompra(montoImpuesto, compra, numeroCxP) {
  if (!montoImpuesto || montoImpuesto <= 0) return;
  try {
    const { data: ultMov } = await sbClient.from('movimientos_impuestos')
      .select('saldo_resultante').eq('auth_user_id', STATE.userId)
      .order('created_at', { ascending:false }).limit(1).maybeSingle();
    const saldoAnt = ultMov ? Number(ultMov.saldo_resultante) : 0;
    const saldoRes = round2(saldoAnt - montoImpuesto);
    await sbClient.from('movimientos_impuestos').insert({
      auth_user_id: STATE.userId, tipo_movimiento: 'IVA_COMPRA',
      concepto: `IVA pagado en compra ${compra.numero} (cuenta ${numeroCxP})`,
      monto: montoImpuesto, saldo_anterior: saldoAnt, saldo_resultante: saldoRes,
      fecha: todayISO(),
    });
  } catch (e) { console.warn('registrarImpuestoCompra:', e); }
}

/* =====================================================
   CARGA DE CUENTAS + ESTADOS AUTOMÁTICOS
===================================================== */

// Recalcula (en memoria) el estado de una cuenta a partir de su saldo y
// fechas — el estado NUNCA se edita a mano, siempre se deriva.
function calcularEstadoCuenta(cuenta, proximaFecha) {
  if (cuenta.estado === 'anulado') return 'anulado';   // su compra se anuló: no es deuda ni está pagada
  if (Number(cuenta.saldo_pendiente) <= 0.01) return 'pagado';
  const ref = proximaFecha || cuenta.fecha_vencimiento;
  if (ref && ref < todayISO()) return 'vencido';
  return 'pendiente';
}

async function loadCuentasCxP() {
  const tbody = document.getElementById('cxp-tbody');
  if (tbody) tbody.innerHTML = `<tr><td colspan="10" class="empty-cell">Cargando cuentas por pagar…</td></tr>`;
  try {
    const { data: cuentas, error } = await sbClient.from('cuentas_por_pagar').select('*')
      .eq('auth_user_id', STATE.userId).order('created_at', { ascending: false });
    if (error) throw error;

    const lista = cuentas || [];
    const idsCuotas = lista.filter(c => c.tipo_credito === 'cuotas').map(c => c.id);
    let proximaPorCuenta = {};
    if (idsCuotas.length) {
      const { data: cuotas } = await sbClient.from('cuentas_por_pagar_cuotas')
        .select('cuenta_id, fecha_vencimiento, estado').in('cuenta_id', idsCuotas).neq('estado', 'pagada').order('fecha_vencimiento');
      (cuotas||[]).forEach(cu => {
        if (!proximaPorCuenta[cu.cuenta_id]) proximaPorCuenta[cu.cuenta_id] = cu.fecha_vencimiento;
      });
    }

    // Recalcula y sincroniza estados vencidos (igual que marcarCuotasVencidas de Créditos)
    const actualizaciones = [];
    lista.forEach(c => {
      const proxima = proximaPorCuenta[c.id];
      const nuevoEstado = calcularEstadoCuenta(c, proxima);
      c._proximaFecha = proxima || c.fecha_vencimiento;
      if (nuevoEstado !== c.estado) { c.estado = nuevoEstado; actualizaciones.push({ id: c.id, estado: nuevoEstado }); }
    });
    await Promise.allSettled(actualizaciones.map(a => sbClient.from('cuentas_por_pagar').update({ estado: a.estado }).eq('id', a.id)));

    // Marca cuotas vencidas individualmente (visual, en el detalle)
    if (idsCuotas.length) {
      await sbClient.from('cuentas_por_pagar_cuotas')
        .update({ estado: 'vencida' }).eq('estado','pendiente').lt('fecha_vencimiento', todayISO()).in('cuenta_id', idsCuotas);
    }

    STATE.cuentas = lista;
    STATE.page = 1;
    renderTablaCxP();
  } catch (e) {
    console.error('loadCuentasCxP:', e);
    if (tbody) tbody.innerHTML = `<tr><td colspan="10" class="empty-cell">No se pudieron cargar las cuentas por pagar</td></tr>`;
  }
}

function cuentasFiltradas() {
  const q = STATE.search.toLowerCase().trim();
  return STATE.cuentas.filter(c => {
    if (STATE.filtro === 'pendiente' && c.estado !== 'pendiente') return false;
    if (STATE.filtro === 'pagado'    && c.estado !== 'pagado')    return false;
    if (STATE.filtro === 'vencido'   && c.estado !== 'vencido')   return false;
    if (STATE.filtro === 'fecha_fija'&& c.tipo_credito !== 'fecha_fija') return false;
    if (STATE.filtro === 'cuotas'    && c.tipo_credito !== 'cuotas')     return false;
    if (!q) return true;
    return (c.proveedor_nombre||'').toLowerCase().includes(q) ||
           (c.numero||'').toLowerCase().includes(q) ||
           (c.observaciones||'').toLowerCase().includes(q);
  });
}

const ESTADO_INFO = {
  pendiente: { label: 'Pendiente', badge: 'badge-pendiente' },
  vencido:   { label: 'Vencido',   badge: 'badge-vencido' },
  pagado:    { label: 'Pagado',    badge: 'badge-pagado' },
  anulado:   { label: 'Anulada',   badge: 'badge-cancelado' },
};
const TIPO_CREDITO_INFO = {
  fecha_fija: { label: 'A fecha fija', badge: 'badge-fecha_fija' },
  cuotas:     { label: 'En cuotas',    badge: 'badge-cuotas' },
};

function renderTablaCxP() {
  const tbody = document.getElementById('cxp-tbody');
  if (!tbody) return;
  const filtradas = cuentasFiltradas();
  const totalPag = Math.max(1, Math.ceil(filtradas.length / STATE.perPage));
  STATE.page = Math.min(STATE.page, totalPag);
  const inicio = (STATE.page-1)*STATE.perPage;
  const pagina = filtradas.slice(inicio, inicio+STATE.perPage);

  if (!pagina.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="empty-cell">No hay cuentas por pagar con estos filtros</td></tr>`;
  } else {
    tbody.innerHTML = pagina.map(c => {
      const ei = ESTADO_INFO[c.estado] || ESTADO_INFO.pendiente;
      const ti = TIPO_CREDITO_INFO[c.tipo_credito] || TIPO_CREDITO_INFO.fecha_fija;
      const sinPagos = Number(c.monto_pagado||0) <= 0 && c.estado !== 'anulado';
      return `
      <tr class="${c.estado==='vencido'?'cxp-row-vencida':''}">
        <td style="font-weight:500">${esc(c.proveedor_nombre||'—')}</td>
        <td><span style="font-family:var(--font-mono);font-weight:700;color:var(--accent)">${esc(c.numero)}</span></td>
        <td>${fmtDate(c.fecha_compra)}</td>
        <td><span class="status-badge ${ti.badge}">${ti.label}</span></td>
        <td class="td-right td-money">${fmt(c.monto_total)}</td>
        <td class="td-right td-money">${fmt(c.monto_pagado)}</td>
        <td class="td-right td-money">${fmt(c.saldo_pendiente)}</td>
        <td>${fmtDate(c._proximaFecha || c.fecha_vencimiento)}</td>
        <td><span class="status-badge ${ei.badge}">${ei.label}</span></td>
        <td class="td-actions">
          <button class="btn-icon" title="Ver" onclick="verDetalleCxP('${c.id}')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg></button>
          <button class="btn-icon" title="Imprimir esta cuenta (como el ticket de una venta)" aria-label="Imprimir" onclick="imprimirCuentaCxP('${c.id}')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg></button>
          ${(c.estado!=='pagado' && c.estado!=='anulado') ? `<button class="btn-icon" title="Pagar" onclick="abrirPagarDesdeTabla('${c.id}')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg></button>` : ''}
          ${sinPagos ? `<button class="btn-icon" title="Editar" onclick="abrirEditarCxP('${c.id}')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z"/></svg></button>
          <button class="btn-icon btn-icon-danger" title="Eliminar" onclick="confirmarEliminarCxP('${c.id}')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></button>` : ''}
        </td>
      </tr>`;
    }).join('');
  }

  const info = document.getElementById('paginacion-info');
  if (info) info.textContent = filtradas.length ? `${inicio+1}–${Math.min(inicio+STATE.perPage,filtradas.length)} de ${filtradas.length}` : '—';
  const prev = document.getElementById('btn-pag-prev'); if (prev) prev.disabled = STATE.page<=1;
  const next = document.getElementById('btn-pag-next'); if (next) next.disabled = STATE.page>=totalPag;
}
function setFiltroCxP(f) {
  STATE.filtro = f; STATE.page = 1;
  document.querySelectorAll('.filter-btn[data-filtro]').forEach(b => b.classList.toggle('active', b.dataset.filtro===f));
  renderTablaCxP();
}
function buscarCxP() { STATE.search = document.getElementById('cxp-search')?.value || ''; STATE.page = 1; renderTablaCxP(); }
function paginaAnterior() { if (STATE.page>1) { STATE.page--; renderTablaCxP(); } }
function paginaSiguiente() { STATE.page++; renderTablaCxP(); }

/* =====================================================
   KPIs
===================================================== */
async function loadKPIsCxP() {
  try {
    const cuentas = STATE.cuentas.length ? STATE.cuentas : (await sbClient.from('cuentas_por_pagar').select('*').eq('auth_user_id', STATE.userId)).data || [];
    const hoy = todayISO();
    const enUnaSemana = sumarFrecuenciaCxP(hoy, 'semanal', 1);

    const pendientesYVencidas = cuentas.filter(c => c.estado !== 'pagado' && c.estado !== 'anulado');
    const totalPendiente = pendientesYVencidas.reduce((s,c)=>s+Number(c.saldo_pendiente||0),0);
    const totalVencido = cuentas.filter(c=>c.estado==='vencido').reduce((s,c)=>s+Number(c.saldo_pendiente||0),0);
    const venceHoy = pendientesYVencidas.filter(c => (c._proximaFecha||c.fecha_vencimiento) === hoy).length;
    const venceSemana = pendientesYVencidas.filter(c => {
      const f = c._proximaFecha||c.fecha_vencimiento;
      return f && f >= hoy && f <= enUnaSemana;
    }).length;
    const cantidadPendientes = pendientesYVencidas.length;

    const inicioMes = hoy.slice(0,7)+'-01';
    const { data: pagosMes } = await sbClient.from('cuentas_por_pagar_pagos').select('monto')
      .eq('auth_user_id', STATE.userId).gte('created_at', inicioMes);
    const pagadoMes = (pagosMes||[]).reduce((s,p)=>s+Number(p.monto||0),0);

    const set = (id,v) => { const e=document.getElementById(id); if(e) e.textContent=v; };
    set('kpi-total-pendiente', fmt(totalPendiente));
    set('kpi-total-vencido', fmt(totalVencido));
    set('kpi-vence-hoy', fmtNum(venceHoy));
    set('kpi-vence-semana', fmtNum(venceSemana));
    set('kpi-pagado-mes', fmt(pagadoMes));
    set('kpi-cantidad-pendientes', fmtNum(cantidadPendientes));
  } catch (e) { console.warn('loadKPIsCxP:', e); }
}

/* =====================================================
   PAGAR — modal genérico + distribución oldest-first en cuotas
===================================================== */
function poblarSelectCuentasPagables(preseleccionar) {
  const sel = document.getElementById('pg-cuenta-select');
  if (!sel) return;
  const pagables = STATE.cuentas.filter(c => c.estado !== 'pagado' && c.estado !== 'anulado');
  sel.innerHTML = `<option value="">Selecciona una cuenta…</option>` + pagables.map(c =>
    `<option value="${c.id}">${esc(c.proveedor_nombre||'—')} — ${esc(c.numero)} — Pendiente: ${fmt(c.saldo_pendiente)}</option>`
  ).join('');
  if (preseleccionar) sel.value = preseleccionar;
}
// 💱 Ingresar el monto en la otra moneda (córdobas/dólares). Solo ayuda a
// escribir: lo que se guarda sigue siendo el monto en la moneda de la cuenta.
function prepararMonedaAlternaCxP() {
  if (!window.N360MonedaAlterna) return;
  N360MonedaAlterna.adjuntar('pg-monto', () => ({ moneda: STATE.empresaConfig?.moneda, tasa: STATE.empresaConfig?.tasa_cambio_usd }));
  N360MonedaAlterna.reset('pg-monto');
}
// Comisión opcional por pagar con tarjeta (si el proveedor la cobra):
// gasto aparte + su egreso del mismo banco, ligados al pago.
function montarComisionTarjetaCxP(prefijo, despuesDe, metodo, monto) {
  if (!window.N360ComisionPago) return;
  N360ComisionPago.montar({ prefijo, despuesDe, metodo, monto });
  N360ComisionPago.limpiar(prefijo); N360ComisionPago.actualizar(prefijo);
}
async function registrarComisionTarjetaCxP(comision, d) {
  if (!comision || !window.N360ComisionPago) return;
  const r = await N360ComisionPago.registrar(sbClient, { userId: STATE.userId, comision, ...d });
  if (!r.ok) { console.error('Comisión por pago con tarjeta:', r.error); showToast('El pago se guardó, pero no se pudo registrar la comisión de la tarjeta. Regístrala en Gastos.', 'warning'); }
}

// ➗ Pago separado (pago-separado.js): pagar un abono con varios métodos.
// Las partes suman lo que sale de Caja (el neto si hay retención de IR).
function montarPagoSeparadoCxP() {
  if (!window.N360PagoSeparado) return;
  if (!N360PagoSeparado._i('cxp-pg')) N360PagoSeparado.crear({ id: 'cxp-pg', select: 'pg-metodo', verbo: 'sale',
    total: () => calcularRetencionCxP().neto, bancos: cargarBancosDisponiblesCxP, ocultar: ['pg-wrap-banco', 'pg-comision-tarjeta-wrap'] });
  const ps = N360PagoSeparado._i('cxp-pg'); ps.reset(); ps.montar();
}
['input', 'change'].forEach(ev => document.addEventListener(ev, e => {
  const ps = window.N360PagoSeparado && N360PagoSeparado._i('cxp-pg');
  if (ps && e.target && ['pg-monto', 'pg-ret-chk', 'pg-ret-pct'].includes(e.target.id)) ps.refrescar();
}));
function abrirPagarGenerico() {
  prepararMonedaAlternaCxP();
  document.getElementById('pg-error').textContent = '';
  document.getElementById('pg-resumen').style.display = 'none';
  document.getElementById('pg-select-cuenta-row').style.display = '';
  document.getElementById('pg-monto').value = '';
  document.getElementById('pg-observaciones').value = '';
  populateMetodosSelect();
  document.getElementById('pg-wrap-banco').style.display = 'none';
  document.getElementById('pg-banco').value = '';
  poblarSelectCuentasPagables(null);
  STATE.cuentaActual = null;
  montarComisionTarjetaCxP('pg', 'pg-wrap-banco', 'pg-metodo', 'pg-monto');
  montarPagoSeparadoCxP();
  openModal('modal-pagar-cxp');
}
function abrirPagarDesdeTabla(id) {
  prepararMonedaAlternaCxP();
  document.getElementById('pg-error').textContent = '';
  document.getElementById('pg-ret-chk').checked = false; document.getElementById('pg-ret-pct').value = '2'; onCambioRetencionCxP();
  document.getElementById('pg-observaciones').value = '';
  populateMetodosSelect();
  document.getElementById('pg-wrap-banco').style.display = 'none';
  document.getElementById('pg-banco').value = '';
  poblarSelectCuentasPagables(id);
  onSelectCuentaPagarCxP();
  montarComisionTarjetaCxP('pg', 'pg-wrap-banco', 'pg-metodo', 'pg-monto');
  montarPagoSeparadoCxP();
  openModal('modal-pagar-cxp');
}
function onSelectCuentaPagarCxP() {
  const id = document.getElementById('pg-cuenta-select')?.value;
  const cuenta = STATE.cuentas.find(c => c.id === id);
  STATE.cuentaActual = cuenta || null;
  const resumen = document.getElementById('pg-resumen');
  if (!cuenta) { resumen.style.display = 'none'; return; }
  resumen.style.display = 'grid';
  document.getElementById('pg-proveedor').textContent = cuenta.proveedor_nombre || '—';
  document.getElementById('pg-total').textContent = fmt(cuenta.monto_total);
  document.getElementById('pg-pagado').textContent = fmt(cuenta.monto_pagado);
  document.getElementById('pg-pendiente').textContent = fmt(cuenta.saldo_pendiente);
  document.getElementById('pg-vencimiento').textContent = fmtDate(cuenta._proximaFecha || cuenta.fecha_vencimiento);
  const montoEl = document.getElementById('pg-monto');
  if (!montoEl.value) montoEl.value = round2(cuenta.saldo_pendiente);
}
// Atajo: pagar exactamente una cuota (siempre se paga en orden, oldest-first;
// si la cuota elegida no es la más antigua pendiente, el pago igual se
// aplicará primero a la más antigua — así se evita dejar "huecos" de cuotas
// atrasadas sin pagar mientras se paga una futura).
function pagarCuotaIndividual(cuentaId, montoSugerido) {
  abrirPagarDesdeTabla(cuentaId);
  setTimeout(() => { const m = document.getElementById('pg-monto'); if (m) m.value = round2(montoSugerido); }, 0);
}

/* Retención de IR practicada al proveedor: la deuda baja por el monto COMPLETO,
   a Caja solo sale el neto, y la retención queda como pasivo por pagar. */
function calcularRetencionCxP() {
  const on = document.getElementById('pg-ret-chk')?.checked;
  const monto = round2(parseFloat(document.getElementById('pg-monto')?.value) || 0);
  const pct = Math.min(100, Math.max(0, parseFloat(document.getElementById('pg-ret-pct')?.value) || 0));
  const ret = on ? round2(monto * pct / 100) : 0;
  return { on, pct, ret, neto: round2(monto - ret), monto };
}
function onCambioRetencionCxP() {
  const c = calcularRetencionCxP();
  const campos = document.getElementById('pg-ret-campos'); if (campos) campos.style.display = c.on ? '' : 'none';
  const n = document.getElementById('pg-ret-neto');
  if (n) n.textContent = c.on ? `${fmt(c.neto)} (retención ${fmt(c.ret)})` : '—';
}
document.addEventListener('input', e => { if (e.target && e.target.id === 'pg-monto') onCambioRetencionCxP(); });

async function confirmarPagoCxP() {
  const errEl = document.getElementById('pg-error');
  errEl.textContent = '';
  const cuenta = STATE.cuentaActual;
  if (!cuenta) { errEl.textContent = 'Selecciona una cuenta.'; return; }
  const monto = round2(parseFloat(document.getElementById('pg-monto')?.value) || 0);
  if (monto <= 0) { errEl.textContent = 'El monto debe ser mayor a cero.'; return; }

  const metodoSel = document.getElementById('pg-metodo');
  const metodoId = metodoSel?.value || null;
  const metodoNombre = metodoSel?.selectedOptions[0]?.dataset.nombre || 'Efectivo';
  let bancoId = null;
  if (document.getElementById('pg-wrap-banco').style.display !== 'none') {
    bancoId = document.getElementById('pg-banco').value || null;
    if (!bancoId) { errEl.textContent = 'Indica de qué banco sale este pago.'; return; }
  }
  const otraMonedaCxP = window.N360MonedaAlterna ? N360MonedaAlterna.estado('pg-monto') : null;
  const notaOtraCxP = window.N360MonedaAlterna ? N360MonedaAlterna.nota('pg-monto') : '';
  const observaciones = [document.getElementById('pg-observaciones')?.value.trim(), notaOtraCxP].filter(Boolean).join(' · ') || null;
  // Si sale de un banco en esa misma moneda, el banco descuenta el monto exacto
  // (sin retención; con retención sale el neto y lo convierte CajaAPI).
  let montoMonedaBancoCxP = null;
  if (bancoId && otraMonedaCxP && !(calcularRetencionCxP().ret > 0)) {
    const bInfo = (await cargarBancosDisponiblesCxP()).find(b => b.id === bancoId);
    if (bInfo && (bInfo.moneda || 'NIO') === otraMonedaCxP.moneda) montoMonedaBancoCxP = otraMonedaCxP.monto;
  }

  // ➗ Pago separado (opcional): partes que suman EXACTO lo que sale de Caja.
  const psCxP = window.N360PagoSeparado ? N360PagoSeparado._i('cxp-pg') : null;
  let psLineas = null;
  if (psCxP && psCxP.activo()) {
    if (otraMonedaCxP) { errEl.textContent = 'Para pagar en otra moneda usa un solo método (quita el pago separado).'; return; }
    const v = await psCxP.validar(calcularRetencionCxP().neto);
    if (!v.ok) { errEl.textContent = v.msg; return; }
    const monedaBase = STATE.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
    if (v.lineas.some(l => l.bancoId && (l.bancoMoneda || 'NIO') !== monedaBase)) { errEl.textContent = `En el pago separado usa bancos en ${monedaBase === 'USD' ? 'dólares' : 'córdobas'} (tu moneda principal). Para un banco en otra moneda usa un solo método.`; return; }
    psLineas = v.lineas;
  }

  let comision = null;
  if (!psLineas) { try { comision = window.N360ComisionPago ? N360ComisionPago.leer('pg') : null; } catch (eCom) { errEl.textContent = eCom.message; return; } }

  if (STATE._pagandoCxP) return;   // candado contra doble clic
  STATE._pagandoCxP = true;
  setBtnLoading('btn-confirmar-pago-cxp', true);
  try {
    // Releer la cuenta fresca (evita pisar cambios de otra pestaña)
    const { data: cuentaFresca, error: errC } = await sbClient.from('cuentas_por_pagar').select('*').eq('id', cuenta.id).single();
    if (errC) throw errC;
    if (cuentaFresca.estado === 'anulado') {
      errEl.textContent = 'Esta cuenta está anulada (su compra se anuló): no se le pueden registrar pagos.';
      setBtnLoading('btn-confirmar-pago-cxp', false);
      return;
    }

    if (monto > Number(cuentaFresca.saldo_pendiente) + 0.01) {
      errEl.textContent = `El monto excede el saldo pendiente (${fmt(cuentaFresca.saldo_pendiente)}).`;
      setBtnLoading('btn-confirmar-pago-cxp', false);
      return;
    }

    const saldoAnterior = Number(cuentaFresca.saldo_pendiente);
    const saldoNuevo = round2(Math.max(0, saldoAnterior - monto));
    const montoPagadoNuevo = round2(Number(cuentaFresca.monto_pagado) + monto);
    const nuevoEstado = calcularEstadoCuenta({ ...cuentaFresca, saldo_pendiente: saldoNuevo }, null);

    // 1) "Reserva" el pago sobre la deuda SOLO si nadie la cambió mientras tanto
    //    (evita que dos pagos al mismo tiempo se pisen y dejen el saldo mal).
    const { data: reservada, error: errRes } = await sbClient.from('cuentas_por_pagar').update({
      monto_pagado: montoPagadoNuevo, saldo_pendiente: saldoNuevo, estado: nuevoEstado, updated_at: new Date().toISOString(),
    }).eq('id', cuentaFresca.id).eq('saldo_pendiente', cuentaFresca.saldo_pendiente).eq('monto_pagado', cuentaFresca.monto_pagado).select('id');
    if (errRes) throw errRes;
    if (!reservada || !reservada.length) {
      errEl.textContent = 'Esta cuenta cambió mientras registrabas el pago (otra pestaña u otro usuario). No se hizo ningún cambio: cierra esta ventana, revisa el saldo y vuelve a intentar.';
      return;
    }

    // 2) Egreso en Caja: pagar a un proveedor es SALIDA de dinero. Si falla, se DESHACE
    //    la reserva: la deuda no puede bajar sin que el dinero haya salido.
    const retCxP = calcularRetencionCxP();
    let cajaRes;
    // ➗ Pago separado: una salida de Caja por parte. El número de comprobante va en el
    // concepto de cada parte para poder deshacerlas todas si una falla (todo o nada).
    const compPS = psLineas ? `PAG-${cuentaFresca.numero}-${Date.now().toString().slice(-7)}` : null;
    if (psLineas) {
      cajaRes = { ok: true };
      for (let i = 0; i < psLineas.length; i++) {
        const l = psLineas[i];
        let r;
        try {
          r = await window.CajaAPI.registrarMovimiento({
            auth_user_id: STATE.userId, tipo_flujo: 'EGRESO', tipo_movimiento: 'PAGO',
            concepto: `Pago a proveedor — ${cuentaFresca.numero} · ${compPS} · parte ${i + 1} de ${psLineas.length}: ${l.metodoNombre}${l.bancoNombre ? ' (' + l.bancoNombre + ')' : ''}${retCxP.ret > 0 ? ' (neto, retención IR ' + retCxP.pct + '%)' : ''}`,
            monto: l.monto, metodo_pago_id: l.metodoId || null, metodo_pago_nombre: l.metodoNombre, banco_id: l.bancoId || null,
            monto_moneda_banco: null, referencia_tipo: 'cuenta_por_pagar', referencia_id: cuentaFresca.id, observaciones,
          });
        } catch (eP) { r = { ok: false, error: eP?.message || String(eP) }; }
        if (!r || !r.ok) {
          if (i > 0) await sbClient.from('movimientos_financieros').update({ estado: 'anulado', anulado_en: new Date().toISOString(), anulado_motivo: 'Pago separado incompleto: se revirtió' })
            .eq('auth_user_id', STATE.userId).eq('referencia_tipo', 'cuenta_por_pagar').eq('referencia_id', cuentaFresca.id).ilike('concepto', `%${compPS}%`);
          cajaRes = { ok: false, error: (r?.error || 'error desconocido') + (i > 0 ? ' (las partes anteriores se revirtieron: no quedó nada a medias)' : '') };
          break;
        }
      }
    } else try {
      cajaRes = await window.CajaAPI.registrarMovimiento({
        auth_user_id: STATE.userId, tipo_flujo: 'EGRESO', tipo_movimiento: 'PAGO',
        concepto: `Pago a proveedor — ${cuentaFresca.numero}${retCxP.ret > 0 ? ' (neto, retención IR ' + retCxP.pct + '%)' : ''}`, monto: retCxP.ret > 0 ? retCxP.neto : monto,
        metodo_pago_id: metodoId, metodo_pago_nombre: metodoNombre, banco_id: bancoId,
        monto_moneda_banco: montoMonedaBancoCxP,
        referencia_tipo: 'cuenta_por_pagar', referencia_id: cuentaFresca.id, observaciones,
      });
    } catch (eCaja) { cajaRes = { ok: false, error: eCaja?.message || String(eCaja) }; }
    if (!cajaRes || !cajaRes.ok) {
      await sbClient.from('cuentas_por_pagar').update({
        monto_pagado: cuentaFresca.monto_pagado, saldo_pendiente: cuentaFresca.saldo_pendiente, estado: cuentaFresca.estado, updated_at: new Date().toISOString(),
      }).eq('id', cuentaFresca.id).eq('saldo_pendiente', saldoNuevo);
      errEl.textContent = 'No se pudo sacar el dinero de Caja, así que el pago NO se registró y la deuda sigue igual: ' + (cajaRes?.error || 'error desconocido');
      return;
    }

    // 3) Ya salió el dinero: ahora sí se aplica a las cuotas y a la compra.
    if (cuentaFresca.tipo_credito === 'cuotas') {
      const { data: cuotasPendientes } = await sbClient.from('cuentas_por_pagar_cuotas').select('*')
        .eq('cuenta_id', cuentaFresca.id).neq('estado','pagada').order('numero');
      let restante = monto;
      for (const cu of (cuotasPendientes||[])) {
        if (restante <= 0) break;
        const debe = round2(cu.monto_total - cu.monto_pagado);
        if (debe <= 0) continue;
        const aplicar = Math.min(restante, debe);
        const nuevoPagado = round2(cu.monto_pagado + aplicar);
        const nuevoSaldo = round2(cu.monto_total - nuevoPagado);
        const nuevoEstadoCuota = nuevoSaldo <= 0.01 ? 'pagada' : 'parcial';
        await sbClient.from('cuentas_por_pagar_cuotas').update({
          monto_pagado: nuevoPagado, saldo: nuevoSaldo, estado: nuevoEstadoCuota, updated_at: new Date().toISOString(),
        }).eq('id', cu.id);
        restante = round2(restante - aplicar);
      }
    }
    // Si queda totalmente pagada, refleja "completada" en el historial de Compras
    if (nuevoEstado === 'pagado' && cuentaFresca.compra_id) {
      await sbClient.from('compras').update({ estado: 'completada' }).eq('id', cuentaFresca.compra_id);
    }

    const comprobanteNumero = compPS || `PAG-${cuentaFresca.numero}-${Date.now().toString().slice(-5)}`;
    const metodoFinal = psLineas ? psCxP.nombreMetodo(psLineas) : metodoNombre;
    const obsFinal = psLineas ? [psCxP.descripcion(psLineas), observaciones].filter(Boolean).join(' · ') : observaciones;
    const { data: pagoIns, error: errPagoIns } = await sbClient.from('cuentas_por_pagar_pagos').insert({
      auth_user_id: STATE.userId, cuenta_id: cuentaFresca.id, proveedor_id: cuentaFresca.proveedor_id,
      monto, metodo_pago_id: psLineas ? null : metodoId, metodo_pago_nombre: metodoFinal, banco_id: psLineas ? null : bancoId, observaciones: obsFinal,
      retencion_monto: retCxP.ret, retencion_porcentaje: retCxP.ret > 0 ? retCxP.pct : null,
      saldo_anterior: saldoAnterior, saldo_nuevo: saldoNuevo, comprobante_numero: comprobanteNumero,
      usuario_nombre: STATE.currentUser?.nombre || STATE.userEmail?.split('@')[0] || 'Usuario',
    }).select('id').maybeSingle();
    if (errPagoIns) { console.warn('pago no quedó en el historial:', errPagoIns); showToast('El dinero salió y la deuda bajó, pero el pago no quedó en el historial: avisa a soporte (' + errPagoIns.message + ')', 'error'); }
    await registrarComisionTarjetaCxP(comision, { fecha: todayISO(), metodoId, metodoNombre, bancoId,
      descripcion: `Pago a proveedor ${cuentaFresca.numero}${cuentaFresca.proveedor_nombre ? ' — ' + cuentaFresca.proveedor_nombre : ''}`,
      origenTipo: 'pago_cxp', origenId: pagoIns?.id || cuentaFresca.id });

    // Retención de IR practicada al proveedor: queda por pagar a la DGI (módulo Impuestos)
    if (retCxP.ret > 0) {
      const { error: eRetP } = await sbClient.from('retenciones_ir').insert({
        auth_user_id: STATE.userId, lado: 'por_pagar', origen: 'cxp_pago', estado: 'pendiente', cxp_pago_id: pagoIns?.id || null,
        contraparte_nombre: cuentaFresca.proveedor_nombre || null, fecha: todayISO(),
        base: monto, porcentaje: retCxP.pct, monto: retCxP.ret,
      });
      if (eRetP) { console.warn('retención IR no registrada:', eRetP); showToast('Pago guardado, pero no se registró la retención en Impuestos: ' + eRetP.message, 'warning'); }
    }

    showToast(psLineas ? `Pago registrado — salió de Caja en ${psLineas.length} partes` : 'Pago registrado correctamente');
    closeModal('modal-pagar-cxp');
    mostrarComprobanteCxP({
      titulo: 'Pago a proveedor', numero: comprobanteNumero, cuenta: cuentaFresca.numero,
      proveedor: cuentaFresca.proveedor_nombre || '—', fecha: todayISO(),
      usuario: STATE.currentUser?.nombre || STATE.userEmail, monto, metodo: psLineas ? psCxP.descripcion(psLineas) : metodoNombre, retencion: retCxP.ret, retencionPct: retCxP.pct,
      saldoAnterior, saldoNuevo, estado: ESTADO_INFO[nuevoEstado]?.label || nuevoEstado,
    });
    await Promise.allSettled([loadKPIsCxP(), loadCuentasCxP()]);
  } catch (e) {
    console.error('confirmarPagoCxP:', e);
    errEl.textContent = 'Error al registrar el pago: ' + (e.message||'');
  } finally {
    STATE._pagandoCxP = false;
    setBtnLoading('btn-confirmar-pago-cxp', false);
  }
}

/* =====================================================
   DETALLE (cuotas + historial de pagos)
===================================================== */
async function verDetalleCxP(id) {
  const cuenta = STATE.cuentas.find(c => c.id === id);
  if (!cuenta) return;
  STATE.cuentaActual = cuenta;
  document.getElementById('det-cxp-title').textContent = `Cuenta ${cuenta.numero} — ${cuenta.proveedor_nombre||'—'}`;
  const btnPagar = document.getElementById('det-cxp-btn-pagar');
  btnPagar.style.display = (cuenta.estado === 'pagado' || cuenta.estado === 'anulado') ? 'none' : 'inline-flex';
  const body = document.getElementById('detalle-cxp-body');
  body.innerHTML = 'Cargando…';
  openModal('modal-detalle-cxp');

  try {
    const [{ data: cuotas }, { data: pagos }] = await Promise.all([
      cuenta.tipo_credito === 'cuotas'
        ? sbClient.from('cuentas_por_pagar_cuotas').select('*').eq('cuenta_id', id).order('numero')
        : Promise.resolve({ data: [] }),
      sbClient.from('cuentas_por_pagar_pagos').select('*').eq('cuenta_id', id).order('created_at', { ascending: false }),
    ]);

    const ei = ESTADO_INFO[cuenta.estado] || ESTADO_INFO.pendiente;
    const ti = TIPO_CREDITO_INFO[cuenta.tipo_credito] || TIPO_CREDITO_INFO.fecha_fija;

    let html = `
      <div class="form-row">
        <div><label>Proveedor</label><div class="stat-readonly">${esc(cuenta.proveedor_nombre||'—')}</div></div>
        <div><label>N° compra</label><div class="stat-readonly">${esc(cuenta.numero)}</div></div>
        <div><label>Tipo de crédito</label><div class="stat-readonly"><span class="status-badge ${ti.badge}">${ti.label}</span></div></div>
        <div><label>Estado</label><div class="stat-readonly"><span class="status-badge ${ei.badge}">${ei.label}</span></div></div>
        <div><label>Fecha de compra</label><div class="stat-readonly">${fmtDate(cuenta.fecha_compra)}</div></div>
        <div><label>Vencimiento</label><div class="stat-readonly">${fmtDate(cuenta._proximaFecha||cuenta.fecha_vencimiento)}</div></div>
        <div><label>Total</label><div class="stat-readonly">${fmt(cuenta.monto_total)}</div></div>
        <div><label>Pagado</label><div class="stat-readonly">${fmt(cuenta.monto_pagado)}</div></div>
        <div><label>Saldo pendiente</label><div class="stat-readonly" style="font-weight:800;color:var(--accent)">${fmt(cuenta.saldo_pendiente)}</div></div>
      </div>
      ${cuenta.observaciones ? `<p style="margin-top:10px;font-size:12.5px;color:var(--text-secondary)"><strong>Observaciones:</strong> ${esc(cuenta.observaciones)}</p>` : ''}
    `;

    if (cuenta.tipo_credito === 'cuotas') {
      html += `<div class="nc-paso-title" style="margin-top:16px">Cuotas</div>
        <div class="table-wrap"><table><thead><tr><th>Cuota</th><th>Vencimiento</th><th class="th-right">Monto</th><th class="th-right">Pagado</th><th class="th-right">Saldo</th><th>Estado</th><th></th></tr></thead><tbody>
        ${(cuotas||[]).map(cu => {
          const ci = { pendiente:'badge-pendiente', vencida:'badge-vencido', pagada:'badge-pagado', parcial:'badge-parcial' }[cu.estado] || 'badge-pendiente';
          const labelCu = { pendiente:'Pendiente', vencida:'Vencida', pagada:'Pagada', parcial:'Pago parcial' }[cu.estado] || cu.estado;
          return `<tr>
            <td>${cu.numero}/${cuenta.num_cuotas}</td><td>${fmtDate(cu.fecha_vencimiento)}</td>
            <td class="td-right td-money">${fmt(cu.monto_total)}</td><td class="td-right td-money">${fmt(cu.monto_pagado)}</td><td class="td-right td-money">${fmt(cu.saldo)}</td>
            <td><span class="status-badge ${ci}">${labelCu}</span></td>
            <td>${cu.estado!=='pagada' ? `<button class="btn-icon" title="Pagar esta cuota" onclick="closeModal('modal-detalle-cxp');pagarCuotaIndividual('${cuenta.id}', ${cu.saldo})"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg></button>` : ''}</td>
          </tr>`;
        }).join('') || '<tr><td colspan="7" class="empty-cell">Sin cuotas</td></tr>'}
        </tbody></table></div>`;
    }

    html += `<div class="nc-paso-title" style="margin-top:16px">Historial de pagos</div>
      <div class="table-wrap cxp-pagos-wrap"><table class="cxp-pagos-tabla"><thead><tr><th>Fecha</th><th class="th-right">Monto</th><th>Método</th><th>Usuario</th><th>Observaciones</th><th></th></tr></thead><tbody>
      ${(pagos||[]).map(p => `<tr>
        <td data-l="Fecha">${fmtDate((p.created_at||'').slice(0,10))}</td>
        <td data-l="Monto" class="td-right td-money">${fmt(p.monto)}</td>
        <td data-l="Método">${esc(p.metodo_pago_nombre||'—')}</td>
        <td data-l="Usuario">${esc(p.usuario_nombre||'—')}</td>
        <td data-l="Observaciones" class="cxp-pago-obs" style="max-width:260px;white-space:normal" id="cxp-obs-${p.id}">${esc(p.observaciones||'—')}</td>
        <td class="cxp-pago-acc"><button class="btn-icon" title="Editar observaciones de este pago (no cambia el monto)" aria-label="Editar observaciones" onclick="editarObsPagoCxP('${p.id}')">✏️</button></td>
      </tr>`).join('') || '<tr><td colspan="6" class="empty-cell">Sin pagos registrados todavía</td></tr>'}
      </tbody></table></div>`;

    STATE.pagosDetalle = pagos || [];
    body.innerHTML = html;
  } catch (e) {
    console.error('verDetalleCxP:', e);
    body.innerHTML = 'No se pudo cargar el detalle.';
  }
}
/* Editar SOLO las observaciones de un pago ya hecho. No toca monto, caja,
   bancos ni contabilidad: es solo el texto de la nota. */
function editarObsPagoCxP(pagoId) {
  const pago = (STATE.pagosDetalle || []).find(x => x.id === pagoId);
  if (!pago) return;
  document.getElementById('n360-obs-pago')?.remove();
  const m = document.createElement('div');
  m.id = 'n360-obs-pago';
  m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
  m.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px';
  m.innerHTML = `<div style="background:var(--bg-surface,#fff);color:var(--text-primary,#111);border:1px solid var(--border,#ddd);border-radius:14px;width:100%;max-width:460px;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,.4)">
    <h3 style="margin:0 0 4px;font-size:16px">Editar observaciones del pago</h3>
    <p style="margin:0 0 12px;font-size:12.5px;color:var(--text-muted,#777)">Pago de ${fmt(pago.monto)} del ${fmtDate((pago.created_at||'').slice(0,10))}. Solo cambia la nota; el monto y el dinero no se tocan.</p>
    <textarea id="n360-obs-pago-txt" rows="5" maxlength="1000" style="width:100%;box-sizing:border-box;font-size:14px"></textarea>
    <div id="n360-obs-pago-err" style="display:none;color:var(--danger,#e5484d);font-size:12.5px;margin-top:6px"></div>
    <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap">
      <button type="button" class="btn-secondary" id="n360-obs-pago-cancelar" style="flex:1;min-width:120px">Cancelar</button>
      <button type="button" class="btn-primary" id="n360-obs-pago-ok" style="flex:1;min-width:120px">Guardar</button>
    </div></div>`;
  document.body.appendChild(m);
  const txt = m.querySelector('#n360-obs-pago-txt');
  txt.value = pago.observaciones || '';
  txt.focus();
  const cerrar = () => { m.remove(); document.removeEventListener('keydown', tecla); };
  const tecla = e => { if (e.key === 'Escape') cerrar(); };
  document.addEventListener('keydown', tecla);
  m.addEventListener('click', e => { if (e.target === m) cerrar(); });
  m.querySelector('#n360-obs-pago-cancelar').onclick = cerrar;
  m.querySelector('#n360-obs-pago-ok').onclick = async () => {
    const btn = m.querySelector('#n360-obs-pago-ok'), err = m.querySelector('#n360-obs-pago-err');
    const nuevo = txt.value.trim() || null;
    if (nuevo === (pago.observaciones || null)) { cerrar(); return; }
    btn.disabled = true; btn.textContent = 'Guardando…'; err.style.display = 'none';
    try {
      const { data, error } = await sbClient.from('cuentas_por_pagar_pagos')
        .update({ observaciones: nuevo }).eq('id', pago.id).select('id, observaciones');
      if (error) throw error;
      if (!data || !data.length) throw new Error('No tienes permiso para editar este pago.');
      pago.observaciones = data[0].observaciones;
      const celda = document.getElementById('cxp-obs-' + pago.id);
      if (celda) celda.textContent = pago.observaciones || '—';
      cerrar();
      if (typeof showToast === 'function') showToast('Observaciones guardadas', 'success');
    } catch (e) {
      console.error('editarObsPagoCxP:', e);
      err.textContent = 'No se pudo guardar: ' + (e.message || e);
      err.style.display = '';
      btn.disabled = false; btn.textContent = 'Guardar';
    }
  };
}
window.editarObsPagoCxP = editarObsPagoCxP;

function abrirPagarDesdeDetalle() {
  const cuenta = STATE.cuentaActual;
  closeModal('modal-detalle-cxp');
  if (cuenta) abrirPagarDesdeTabla(cuenta.id);
}

/* =====================================================
   EDITAR (solo observaciones / vencimiento, sin pagos)
===================================================== */
function abrirEditarCxP(id) {
  const cuenta = STATE.cuentas.find(c => c.id === id);
  if (!cuenta) return;
  if (Number(cuenta.monto_pagado) > 0) { showToast('No se puede editar: ya tiene pagos registrados', 'error'); return; }
  if (cuenta.estado === 'anulado') { showToast('Esta cuenta está anulada (su compra se anuló).', 'error'); return; }
  STATE.cuentaActual = cuenta;
  const wrap = document.getElementById('ed-venc-wrap');
  wrap.style.display = cuenta.tipo_credito === 'fecha_fija' ? 'block' : 'none';
  document.getElementById('ed-fecha-vencimiento').value = cuenta.fecha_vencimiento || '';
  document.getElementById('ed-observaciones').value = cuenta.observaciones || '';
  openModal('modal-editar-cxp');
}
async function guardarEdicionCxP() {
  const cuenta = STATE.cuentaActual;
  if (!cuenta) return;
  setBtnLoading('btn-guardar-edicion-cxp', true);
  try {
    const payload = { observaciones: document.getElementById('ed-observaciones').value.trim() || null, updated_at: new Date().toISOString() };
    if (cuenta.tipo_credito === 'fecha_fija') {
      const nuevaFecha = document.getElementById('ed-fecha-vencimiento').value;
      if (nuevaFecha && nuevaFecha < cuenta.fecha_compra) { showToast('La fecha de vencimiento no puede ser anterior a la de compra', 'error'); return; }
      payload.fecha_vencimiento = nuevaFecha || null;
    }
    const { error } = await sbClient.from('cuentas_por_pagar').update(payload).eq('id', cuenta.id);
    if (error) throw error;
    showToast('Cambios guardados');
    closeModal('modal-editar-cxp');
    await loadCuentasCxP();
  } catch (e) {
    console.error('guardarEdicionCxP:', e);
    showToast('Error al guardar: ' + (e.message||''), 'error');
  } finally {
    setBtnLoading('btn-guardar-edicion-cxp', false);
  }
}

/* =====================================================
   ELIMINAR (solo si no tiene pagos, revierte stock)
===================================================== */
function confirmarEliminarCxP(id) {
  const cuenta = STATE.cuentas.find(c => c.id === id);
  if (!cuenta) return;
  if (Number(cuenta.monto_pagado) > 0) { showToast('No se puede eliminar: ya tiene pagos registrados', 'error'); return; }
  if (cuenta.estado === 'anulado') { showToast('Esta cuenta ya está anulada (su compra se anuló).', 'error'); return; }
  STATE.cuentaActual = cuenta;
  openModal('modal-confirmar-eliminar-cxp');
}
async function eliminarCuentaCxP() {
  const cuenta = STATE.cuentaActual;
  if (!cuenta) return;
  setBtnLoading('btn-confirmar-eliminar-cxp', true);
  try {
    if (Number(cuenta.monto_pagado) > 0) throw new Error('Esta cuenta ya tiene pagos registrados');

    // Todo en una sola operación segura en la base (o se hace completo o no se hace):
    // anula la cuenta, su asiento contable y su IVA, y devuelve el inventario solo
    // si todavía hay existencia suficiente. Ya no se borra nada.
    const { error: errAnul } = await sbClient.rpc('anular_cuenta_por_pagar', { p_cuenta_id: cuenta.id });
    if (errAnul) throw errAnul;

    showToast('Cuenta por pagar anulada');
    closeModal('modal-confirmar-eliminar-cxp');
    await Promise.allSettled([loadKPIsCxP(), loadCuentasCxP(), loadProductosDisponibles()]);
  } catch (e) {
    console.error('eliminarCuentaCxP:', e);
    showToast('Error al eliminar: ' + (e.message||''), 'error');
  } finally {
    setBtnLoading('btn-confirmar-eliminar-cxp', false);
  }
}

/* =====================================================
   COMPROBANTE
===================================================== */
function mostrarComprobanteCxP(c) {
  STATE.ultimoComprobante = c;
  document.getElementById('comprobante-cxp-body').innerHTML = `
    <div class="ticket-print">
      <div style="text-align:center;font-weight:800;margin-bottom:4px">${esc(STATE.empresaConfig?.nombre_comercial || 'Negocio360')}</div>
      <div style="text-align:center;color:var(--text-muted);margin-bottom:8px">${esc(c.titulo)}</div>
      <hr/>
      <div class="tp-row"><span>N° comprobante:</span><b>${esc(c.numero)}</b></div>
      <div class="tp-row"><span>Cuenta:</span><b>${esc(c.cuenta)}</b></div>
      <div class="tp-row"><span>Proveedor:</span><b>${esc(c.proveedor)}</b></div>
      <div class="tp-row"><span>Fecha:</span><b>${fmtDate(c.fecha)}</b></div>
      <div class="tp-row"><span>Usuario:</span><b>${esc(c.usuario)}</b></div>
      <hr/>
      <div class="tp-row"><span>Monto pagado:</span><b>${fmt(c.monto)}</b></div>
      ${c.retencion > 0 ? `<div class="tp-row"><span>Retención IR (${esc(c.retencionPct)}%):</span><b>− ${fmt(c.retencion)}</b></div><div class="tp-row"><span>Neto entregado:</span><b>${fmt(c.monto - c.retencion)}</b></div>` : ''}
      <div class="tp-row"><span>Método de pago:</span><b>${esc(c.metodo)}</b></div>
      <div class="tp-row"><span>Saldo anterior:</span><b>${fmt(c.saldoAnterior)}</b></div>
      <div class="tp-row"><span>Saldo nuevo:</span><b>${fmt(c.saldoNuevo)}</b></div>
      <hr/>
      <div class="tp-row"><span>Estado de la cuenta:</span><b>${esc(c.estado)}</b></div>
    </div>`;
  openModal('modal-comprobante-cxp');
}
/* Ancho de papel: el mismo que el negocio usa para imprimir sus ventas
   (Configuración de venta: 58mm / 76mm / 80mm / carta). Por defecto 80mm. */
async function anchoTicketNegocio() {
  if (STATE._anchoTicket) return STATE._anchoTicket;
  let a = '80mm';
  try {
    const { data } = await sbClient.from('configuracion_venta_rapida').select('ancho_ticket').eq('auth_user_id', STATE.userId).maybeSingle();
    if (data && data.ancho_ticket) a = data.ancho_ticket;
  } catch (_) {}
  STATE._anchoTicket = a;
  return a;
}

/* Imprimir UNA cuenta por pagar (lo que se ingresó: proveedor, productos,
   total, pagado, saldo y pagos), como el ticket de una venta. Solo lee. */
async function imprimirCuentaCxP(id) {
  const cuenta = STATE.cuentas.find(c => c.id === id) || (STATE.cuentaActual && STATE.cuentaActual.id === id ? STATE.cuentaActual : null);
  if (!cuenta) return;
  const body = document.getElementById('comprobante-cxp-body');
  body.innerHTML = 'Cargando…';
  openModal('modal-comprobante-cxp');
  try {
    const [rCompra, rItems, rCuotas, rPagos] = await Promise.all([
      cuenta.compra_id ? sbClient.from('compras').select('numero, fecha, subtotal, descuento_total, iva_monto, total, observaciones, concepto').eq('id', cuenta.compra_id).maybeSingle() : Promise.resolve({ data: null }),
      cuenta.compra_id ? sbClient.from('detalle_compras').select('producto_nombre, producto_sku, cantidad, costo_unitario, subtotal, es_regalia').eq('compra_id', cuenta.compra_id).order('created_at') : Promise.resolve({ data: [] }),
      cuenta.tipo_credito === 'cuotas' ? sbClient.from('cuentas_por_pagar_cuotas').select('numero, fecha_vencimiento, monto_total, saldo, estado').eq('cuenta_id', id).order('numero') : Promise.resolve({ data: [] }),
      sbClient.from('cuentas_por_pagar_pagos').select('created_at, monto, metodo_pago_nombre, comprobante_numero').eq('cuenta_id', id).order('created_at'),
    ]);
    for (const r of [rCompra, rItems, rCuotas, rPagos]) if (r && r.error) throw r.error;
    const compra = rCompra.data, items = rItems.data || [], cuotas = rCuotas.data || [], pagos = rPagos.data || [];
    const E = STATE.empresaConfig || {};
    const ei = ESTADO_INFO[cuenta.estado] || ESTADO_INFO.pendiente;
    const ti = TIPO_CREDITO_INFO[cuenta.tipo_credito] || TIPO_CREDITO_INFO.fecha_fija;
    const fila = (k, v) => v === undefined || v === null || v === '' ? '' : `<div class="tp-row"><span>${k}</span><b>${v}</b></div>`;
    const num = n => Number(n || 0).toLocaleString('es-NI', { maximumFractionDigits: 3 });
    const obs = [cuenta.observaciones, compra && compra.observaciones].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
    body.innerHTML = `
    <div class="ticket-print" id="cxp-ticket">
      <div class="tp-c" style="text-align:center;font-weight:800;font-size:1.1em">${esc(E.nombre_comercial || 'Negocio360')}</div>
      ${E.ruc ? `<div class="tp-c" style="text-align:center">RUC: ${esc(E.ruc)}</div>` : ''}
      ${E.direccion ? `<div class="tp-c" style="text-align:center">${esc(E.direccion)}</div>` : ''}
      ${E.telefono ? `<div class="tp-c" style="text-align:center">Tel: ${esc(E.telefono)}</div>` : ''}
      <div class="tp-c" style="text-align:center;font-weight:700;margin-top:6px">COMPRA AL CRÉDITO</div>
      <div class="tp-c" style="text-align:center;color:var(--text-muted)">Cuenta por pagar</div>
      <hr/>
      ${fila('N° cuenta:', esc(cuenta.numero))}
      ${compra && compra.numero ? fila('N° compra:', esc(compra.numero)) : ''}
      ${fila('Proveedor:', esc(cuenta.proveedor_nombre || '—'))}
      ${fila('Fecha compra:', fmtDate(cuenta.fecha_compra))}
      ${fila('Tipo:', esc(ti.label))}
      ${cuenta.tipo_credito === 'cuotas' ? fila('Cuotas:', esc(String(cuenta.num_cuotas || cuotas.length))) : fila('Vence:', fmtDate(cuenta.fecha_vencimiento))}
      ${fila('Registró:', esc(cuenta.usuario_nombre || ''))}
      ${items.length ? `<hr/><div style="font-weight:700">Productos</div>
        ${items.map(it => `<div class="tp-item"><div>${esc(it.producto_nombre || '—')}${it.es_regalia ? ' (regalía)' : ''}</div>
          <div class="tp-row"><span>${num(it.cantidad)} x ${fmt(it.costo_unitario)}</span><b>${fmt(it.subtotal)}</b></div></div>`).join('')}` : ''}
      ${!items.length && compra && compra.concepto ? `<hr/>${fila('Concepto:', esc(compra.concepto))}` : ''}
      <hr/>
      ${compra && Number(compra.descuento_total) > 0 ? fila('Descuento:', '− ' + fmt(compra.descuento_total)) : ''}
      ${compra && Number(compra.iva_monto) > 0 ? fila('IVA:', fmt(compra.iva_monto)) : ''}
      <div class="tp-row" style="font-size:1.1em"><span>TOTAL:</span><b>${fmt(cuenta.monto_total)}</b></div>
      ${fila('Pagado:', fmt(cuenta.monto_pagado))}
      <div class="tp-row" style="font-size:1.05em"><span>SALDO:</span><b>${fmt(cuenta.saldo_pendiente)}</b></div>
      ${fila('Estado:', esc(ei.label))}
      ${cuotas.length ? `<hr/><div style="font-weight:700">Cuotas</div>${cuotas.map(q => fila(`#${q.numero} · ${fmtDate(q.fecha_vencimiento)}`, `${fmt(q.monto_total)}${Number(q.saldo) > 0 ? '' : ' ✓'}`)).join('')}` : ''}
      ${pagos.length ? `<hr/><div style="font-weight:700">Pagos</div>${pagos.map(pg => fila(`${fmtDate((pg.created_at || '').slice(0, 10))} · ${esc(pg.metodo_pago_nombre || '')}`, fmt(pg.monto))).join('')}` : ''}
      ${obs.length ? `<hr/><div style="white-space:pre-wrap;word-break:break-word">Obs.: ${esc(obs.join(' · '))}</div>` : ''}
      <hr/>
      <div class="tp-c" style="text-align:center;color:var(--text-muted)">Impreso: ${new Date().toLocaleString('es-NI')}</div>
    </div>`;
  } catch (e) {
    console.error('imprimirCuentaCxP:', e);
    body.innerHTML = 'No se pudo cargar la cuenta para imprimir. Revisa tu conexión e inténtalo de nuevo.';
  }
}
window.imprimirCuentaCxP = imprimirCuentaCxP;

async function imprimirComprobanteCxP() {
  const html = document.getElementById('comprobante-cxp-body').innerHTML;
  const ancho = await anchoTicketNegocio();
  const carta = ancho === 'carta';
  const mm = carta ? null : (parseInt(ancho, 10) || 80);
  const w = window.open('', '_blank', 'width=' + (carta ? 820 : 380) + ',height=640');
  if (!w) { showToast('Tu navegador bloqueó la ventana de impresión. Permite las ventanas emergentes e inténtalo de nuevo.', 'error'); return; }
  const pagina = carta ? '@page{size:letter;margin:14mm}body{max-width:640px;margin:0 auto;font-size:13px}'
    : `@page{size:${mm}mm auto;margin:2mm}body{width:${mm - 6}mm;margin:0 auto;font-size:${mm <= 58 ? 10.5 : 12}px}`;
  w.document.write(`<html><head><meta charset="UTF-8"><title>Comprobante</title>
    <style>*{box-sizing:border-box}body{font-family:'JetBrains Mono',Consolas,monospace;padding:4px;color:#000;line-height:1.45}${pagina}
    .tp-row{display:flex;justify-content:space-between;gap:8px}.tp-row b{text-align:right;white-space:nowrap}.tp-row span{min-width:0;word-break:break-word}
    .tp-item{margin:3px 0}hr{border:none;border-top:1px dashed #000;margin:6px 0}</style>
    </head><body>${html}<script>window.onload=function(){window.print();setTimeout(function(){window.close()},300)};<\/script></body></html>`);
  w.document.close();
}

/* =====================================================
   MODAL / TOAST / UI HELPERS (idénticos al resto del sistema)
===================================================== */
function openModal(id) {
  const el = document.getElementById(id);
  if (el) { el.style.display='flex'; el.classList.add('modal-open'); document.body.style.overflow='hidden'; }
}
function closeModal(id) {
  const el = document.getElementById(id);
  if (el) { el.style.display='none'; el.classList.remove('modal-open'); document.body.style.overflow=''; }
}
document.addEventListener('click', e => {
  if (e.target.classList.contains('modal-overlay')) { e.target.style.display='none'; document.body.style.overflow=''; }
});
function showToast(msg, type='success') {
  const el = document.getElementById('toast'); if (!el) return;
  el.textContent = msg; el.className = `toast toast-${type} toast-show`;
  clearTimeout(el._timer); el._timer = setTimeout(()=>el.classList.remove('toast-show'), 3500);
}
function setBtnLoading(id, loading) {
  const el = document.getElementById(id); if (!el) return;
  el.disabled = loading; el.style.opacity = loading ? '0.6' : '1';
}

/* =====================================================
   INIT
===================================================== */
async function initCuentasPorPagar() {
  const savedTheme = localStorage.getItem('n360_theme') || 'light';
  applyTheme(savedTheme);

  const fechaEl = document.getElementById('header-fecha');
  if (fechaEl) fechaEl.textContent = new Date().toLocaleDateString('es-NI', { day:'numeric', month:'long', year:'numeric' });

  try {
    const { data: { user }, error } = await sbClient.auth.getUser();
    if (error || !user) { window.location.href = 'login.html'; return; }
    STATE.userId = user.id; STATE.userEmail = user.email;
    if (user.email) checkAdminAccess(user.email);

    await loadEmpresaConfig(user.id);
    const profile = await loadUserProfile(user.id);
    if (profile) renderUserInfo(profile, user.email);

    document.getElementById('loader').classList.add('hidden');
    document.getElementById('app').style.display = 'flex';

    await Promise.allSettled([loadMetodosPago(), loadProductosDisponibles(), loadProveedores()]);
    await loadCuentasCxP();
    await loadKPIsCxP();

    if (window.Negocio360Tutorial) {
      const pasosCxP = [
        { icono: '📤', titulo: 'Bienvenido a Cuentas por Pagar', texto: 'Aquí llevas el control de lo que TÚ le debes a tus proveedores -- compras que hiciste a crédito.' },
        { icono: '💵', titulo: 'Registra tus abonos', texto: 'Cada vez que le pagues algo a un proveedor, lo registras aquí -- el saldo pendiente se actualiza solo.' },
      ];
      Negocio360Tutorial.verificarYMostrar('cuentas-por-pagar', pasosCxP);
      Negocio360Tutorial.agregarBotonAyuda('cuentas-por-pagar', pasosCxP);
    }
  } catch (err) {
    console.error('initCuentasPorPagar:', err);
    document.getElementById('loader').classList.add('hidden');
    document.getElementById('app').style.display = 'flex';
  }
}

sbClient.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') window.location.href = 'login.html'; });

document.addEventListener('DOMContentLoaded', () => {
  initCuentasPorPagar();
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
    if (STATE.empresaConfig || intentos >= 30) {
      clearInterval(intervalo);
      const btn = document.getElementById('btn-moneda-vis-texto');
      if (btn) btn.textContent = monedaParaMostrar(STATE.empresaConfig?.moneda);
    }
  }, 100);
});
