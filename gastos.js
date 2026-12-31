/* =====================================================
   GASTOS.JS — NEGOCIO360  v1.5
   IIFE wrapper: todas las variables son privadas al
   módulo y no chocan con las de cajaAPI.js (STATE,
   sbClient, SUPABASE_URL, SUPABASE_KEY, etc.)
   Las funciones llamadas desde HTML se exponen
   explícitamente en window.xxx al final.
===================================================== */

(function () {
  'use strict';

  /* ===================================================
     SUPABASE CLIENT — reutiliza el de cajaAPI.js
  =================================================== */
  const _sb = window.__cajaSB || window.supabase.createClient(
    'https://zvlincmqmmoclqhykejv.supabase.co',
    'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t'
  );

  /* ===================================================
     CATEGORÍAS / FRECUENCIAS
  =================================================== */
  const CATEGORIAS_GASTO = [
    'Publicidad', 'Salarios', 'Internet', 'Electricidad', 'Agua', 'Alquiler',
    'Combustible', 'Impuestos', 'Activos Fijos', 'Licencias', 'Hosting',
    'Dominio', 'Servicios', 'Mantenimiento', 'Otros',
  ];

  const FRECUENCIAS = [
    { v: 'semanal',    l: 'Semanal' },
    { v: 'quincenal',  l: 'Quincenal' },
    { v: 'mensual',    l: 'Mensual' },
    { v: 'trimestral', l: 'Trimestral' },
    { v: 'semestral',  l: 'Semestral' },
    { v: 'anual',      l: 'Anual' },
  ];

  /* ===================================================
     ESTADO LOCAL (privado al módulo)
  =================================================== */
  const GS = {
    userId:        null,
    userEmail:     null,
    empresaConfig: {},
    currentUser:   {},
    metodosPago:   [],
    categoriasPersonalizadas: [],
    gastos:          [],
    gastosPage:      1,
    gastosPerPage:   15,
    gastosTotal:     0,
    gastosFiltro:    'todos',
    gastosSearch:    '',
    gastosCategoria: '',
    gastosProgramados: [],
    kpis: { hoy:0, mes:0, anio:0, pendientes:0, recurrentesActivos:0, salariosPendientes:0 },
    activeSection: 'gastos',
  };

  /* ===================================================
     HELPERS FECHA
     FIX CRÍTICO DE ZONA HORARIA: toISOString() da la fecha en UTC;
     en Nicaragua (UTC-6) eso adelanta el "día" a las 6 PM hora local.
  =================================================== */
  function ymd(d) {
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  function todayISO() { return ymd(new Date()); }
  function startOfMonthISO() {
  const _pm = window.N360PeriodoMes && N360PeriodoMes.inicioISO(); if (_pm) return _pm;   // día de cierre del negocio (opcional)
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;
  }
  function startOfYearISO() { return `${new Date().getFullYear()}-01-01`; }

  function daysDiff(dateISO) {
    const t = new Date(todayISO()+'T00:00:00');
    const x = new Date(dateISO  +'T00:00:00');
    return Math.round((x - t) / 86400000);
  }

  function calcularProximaFecha(fechaBaseISO, frecuencia) {
    const d = new Date(fechaBaseISO + 'T12:00:00');
    switch (frecuencia) {
      case 'semanal':    d.setDate(d.getDate() + 7);        break;
      case 'quincenal':  d.setDate(d.getDate() + 15);       break;
      case 'mensual':    d.setMonth(d.getMonth() + 1);      break;
      case 'trimestral': d.setMonth(d.getMonth() + 3);      break;
      case 'semestral':  d.setMonth(d.getMonth() + 6);      break;
      case 'anual':      d.setFullYear(d.getFullYear() + 1); break;
      default:           d.setMonth(d.getMonth() + 1);
    }
    return ymd(d);
  }

  /* ===================================================
     HELPERS FORMATO
  =================================================== */
  function sym() { return monedaParaMostrar(GS.empresaConfig?.moneda); }

  function fmt(amount) {
    if (amount === null || amount === undefined) return `${sym()} —`;
    return `${sym()} ${convertirParaMostrar(amount, GS.empresaConfig?.moneda).toLocaleString('es-NI', { minimumFractionDigits:2, maximumFractionDigits:2 })}`;
  }

  function fmtDate(isoDate) {
    if (!isoDate) return '—';
    return new Date(isoDate + 'T12:00:00').toLocaleDateString('es-NI', { day:'2-digit', month:'short', year:'numeric' });
  }

  function escHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function setEl(id, value) { const e = document.getElementById(id); if (e) e.textContent = value; }

  /* ===================================================
     NOMBRE DEL NEGOCIO
     El onboarding (personalizacion.html) guarda el nombre
     comercial en la columna `nombre_comercial` de
     `configuracion_empresa`. Aceptamos también variantes
     por si el esquema cambia (nombre_negocio / nombre).
  =================================================== */
  function nombreNegocio() {
    return (
      GS.empresaConfig?.nombre_comercial ||
      GS.empresaConfig?.nombre_negocio ||
      GS.empresaConfig?.nombre ||
      GS.currentUser?.nombre_negocio ||
      'Mi negocio'
    );
  }

  /* ===================================================
     CAJA API
  =================================================== */
  async function _registrarEnCaja(params) {
    if (!window.CajaAPI || typeof window.CajaAPI.registrarMovimiento !== 'function') {
      console.error('CajaAPI no disponible');
      return { ok: false, error: 'CajaAPI no disponible' };
    }
    return window.CajaAPI.registrarMovimiento(params);
  }

  /* ===================================================
     THEME
  =================================================== */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('n360_theme', theme);
    const sun  = document.getElementById('icon-sun');
    const moon = document.getElementById('icon-moon');
    if (sun)  sun.style.display  = theme === 'dark'  ? 'block' : 'none';
    if (moon) moon.style.display = theme === 'light' ? 'block' : 'none';
  }
  function toggleTheme() {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  }

  /* ===================================================
     SIDEBAR / NAV (con soporte responsive para móvil)
  =================================================== */
  let _sidebarCollapsed = false;

  function isMobileViewport() {
    return window.matchMedia('(max-width: 768px)').matches;
  }

  function toggleSidebar() {
    if (isMobileViewport()) {
      // En móvil, el sidebar es un drawer que se superpone
      const sb = document.getElementById('sidebar');
      const ov = document.getElementById('sidebar-overlay');
      const isOpen = sb.classList.toggle('mobile-open');
      if (ov) ov.classList.toggle('show', isOpen);
      document.body.style.overflow = isOpen ? 'hidden' : '';
    } else {
      _sidebarCollapsed = !_sidebarCollapsed;
      document.getElementById('sidebar').classList.toggle('collapsed', _sidebarCollapsed);
      document.getElementById('main').classList.toggle('sidebar-collapsed', _sidebarCollapsed);
    }
  }

  function closeMobileSidebar() {
    const sb = document.getElementById('sidebar');
    const ov = document.getElementById('sidebar-overlay');
    sb.classList.remove('mobile-open');
    if (ov) ov.classList.remove('show');
    document.body.style.overflow = '';
  }

  function navigate(url) {
    closeMobileSidebar();
    window.location.href = url;
  }

  // Si la ventana pasa de móvil a escritorio (o rota), limpiar estado del drawer
  window.addEventListener('resize', () => {
    if (!isMobileViewport()) closeMobileSidebar();
  });

  /* ===================================================
     EMPRESA CONFIG / PERFIL
  =================================================== */
  async function loadEmpresaConfig(userId) {
    try {
      const { data } = await _sb.from('configuracion_empresa').select('*').eq('auth_user_id', userId).maybeSingle();
      if (data) {
        GS.empresaConfig = data;
        const logoText = document.getElementById('sidebar-logo-text');
        if (logoText) logoText.textContent = nombreNegocio();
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
          const li = document.querySelector('.logo-icon');
          if (li) li.innerHTML = `<img src="${data.logo_principal_url || data.logo_url}" style="width:28px;height:28px;object-fit:contain;border-radius:6px" alt="logo">`;
        }
      }
    } catch(e) { console.warn('loadEmpresaConfig:', e); }
  }

  async function loadUserProfile(userId) {
    try {
      const { data } = await _sb.from('usuarios').select('*').eq('auth_user_id', userId).maybeSingle();
      return data;
    } catch(e) { return null; }
  }

  function renderUserInfo(user, email) {
    if (!user) return;
    GS.currentUser = user;
    const nombre   = user.nombre   || email?.split('@')[0] || 'Usuario';
    const apellido = user.apellido || '';
    const plan     = user.plan || 'Gratuito';
    const initials = ((nombre[0]||'') + (apellido[0]||'')).toUpperCase();
    document.getElementById('header-name').textContent   = `${nombre} ${apellido}`.trim();
    document.getElementById('header-biz').textContent    = nombreNegocio();
    document.getElementById('header-avatar').textContent = initials || nombre[0]?.toUpperCase() || 'U';
    document.getElementById('plan-text').textContent     = plan.charAt(0).toUpperCase() + plan.slice(1);
    const hour = new Date().getHours();
    const greet = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';
    document.getElementById('greeting-text').textContent = `${greet}, ${nombre}`;
  }

  async function checkAdminAccess(email) {
    try {
      const { data } = await _sb.from('administradores').select('email,activo').eq('email', email).eq('activo', true).maybeSingle();
      if (data) { const el = document.getElementById('nav-admin'); if (el) el.style.display = 'flex'; }
    } catch(e) {}
  }

  /* ===================================================
     MÉTODOS DE PAGO
  =================================================== */
  async function loadMetodosPago() {
    try {
      const { data } = await _sb.from('metodos_pago').select('*').eq('auth_user_id', GS.userId).eq('activo', true).order('orden');
      GS.metodosPago = data || [];
      populateMetodoSelects();
    } catch(e) { console.warn('loadMetodosPago:', e); }
  }

  function populateMetodoSelects() {
    ['gasto-metodo','pago-metodo'].forEach(id => {
      const sel = document.getElementById(id);
      if (!sel) return;
      // Si la cuenta ya tiene metodos de pago reales (que normalmente
      // ya incluyen su propio "Efectivo" marcado como default), se
      // usan solo esos -- antes se concatenaba ademas una opcion fija
      // "Efectivo (predeterminado)", duplicando la palabra "Efectivo"
      // cuando la cuenta ya tenia su propio metodo con ese nombre.
      if (GS.metodosPago.length) {
        sel.innerHTML = GS.metodosPago.map(m => `<option value="${m.id||''}">${escHtml(m.nombre)}</option>`).join('');
      } else {
        sel.innerHTML = `<option value="">Efectivo (predeterminado)</option>`;
      }
    });
  }

  /* ===================================================
     BANCOS -- conecta el gasto con el saldo real del banco. Un
     "método de pago" (Tarjeta/Transferencia) es distinto de un
     "banco" (BAC, LAFISE...) -- son 2 sistemas separados en Caja,
     y hasta ahora el gasto nunca pasaba el banco_id, por lo que
     nunca descontaba del banco real, solo quedaba registrado en el
     historico general de Caja.
  =================================================== */
  async function loadBancosGasto() {
    try {
      const { data } = await _sb.from('bancos').select('id, nombre').eq('auth_user_id', GS.userId).eq('activo', true).order('nombre');
      GS.bancos = data || [];
    } catch(e) { console.warn('loadBancosGasto:', e); GS.bancos = []; }
  }

  // Se llama al cambiar el metodo de pago elegido (o al abrir el
  // formulario) -- si el metodo es Tarjeta o Transferencia Y la
  // cuenta ya tiene bancos creados, se pide elegir de cual banco
  // sale el dinero. Si es Efectivo, o no hay bancos creados
  // todavia, el selector se oculta y no es obligatorio.
  function onCambiarMetodoGasto(prefijo) {
    const metodoSel = document.getElementById(`${prefijo}-metodo`);
    const wrap = document.getElementById(`${prefijo}-banco-wrap`);
    const bancoSel = document.getElementById(`${prefijo}-banco`);
    if (!metodoSel || !wrap || !bancoSel) return;

    const metodoNombre = (metodoSel.selectedOptions[0]?.textContent || '').toLowerCase();
    const necesitaBanco = (metodoNombre.includes('tarjeta') || metodoNombre.includes('transferencia')) && GS.bancos.length > 0;

    if (!necesitaBanco) { wrap.style.display = 'none'; bancoSel.value = ''; return; }

    bancoSel.innerHTML = `<option value="">Selecciona un banco...</option>` +
      GS.bancos.map(b => `<option value="${b.id}">${escHtml(b.nombre)}</option>`).join('');
    wrap.style.display = '';
  }

  // Muestra/oculta el campo de IVA del gasto -- si nadie configura el
  // mapeo contable "iva_gastos" (Contabilidad), este monto simplemente
  // queda guardado sin usarse todavia, sin afectar nada mas.
  function onToggleIvaGasto(prefijo) {
    const check = document.getElementById(`${prefijo}-tiene-iva`);
    const wrap = document.getElementById(`${prefijo}-wrap-iva`);
    if (!check || !wrap) return;
    wrap.style.display = check.checked ? '' : 'none';
    if (!check.checked) document.getElementById(`${prefijo}-iva`).value = '';
  }

  /* ===================================================
     KPIs
  =================================================== */
  async function loadKpis() {
    try {
      const [hoyRes,mesRes,anioRes,pendRes,progActRes] = await Promise.all([
        _sb.from('gastos').select('monto').eq('auth_user_id',GS.userId).eq('estado','activo').eq('fecha',todayISO()),
        _sb.from('gastos').select('monto').eq('auth_user_id',GS.userId).eq('estado','activo').gte('fecha',startOfMonthISO()),
        _sb.from('gastos').select('monto').eq('auth_user_id',GS.userId).eq('estado','activo').gte('fecha',startOfYearISO()),
        _sb.from('gastos_programados').select('id,monto,fecha_proxima').eq('auth_user_id',GS.userId).eq('activo',true),
        _sb.from('gastos_programados').select('id',{count:'exact',head:true}).eq('auth_user_id',GS.userId).eq('activo',true),
      ]);
      const sum = rows => (rows||[]).reduce((s,r)=>s+Number(r.monto||0),0);
      GS.kpis.hoy  = sum(hoyRes.data);
      GS.kpis.mes  = sum(mesRes.data);
      GS.kpis.anio = sum(anioRes.data);
      const hoyDate = todayISO();
      const pendList = pendRes.data || [];
      GS.kpis.pendientes         = sum(pendList.filter(p=>p.fecha_proxima<=hoyDate));
      GS.kpis.recurrentesActivos = progActRes.count || 0;
      const { data: sal } = await _sb.from('gastos_programados').select('monto,fecha_proxima,categoria').eq('auth_user_id',GS.userId).eq('activo',true).eq('categoria','Salarios');
      GS.kpis.salariosPendientes = sum((sal||[]).filter(s=>s.fecha_proxima<=hoyDate));
      renderKpis();
    } catch(e) { console.warn('loadKpis:', e); }
  }

  function renderKpis() {
    setEl('kpi-gastos-hoy',  fmt(GS.kpis.hoy));
    setEl('kpi-gastos-mes',  fmt(GS.kpis.mes));
    setEl('kpi-gastos-anio', fmt(GS.kpis.anio));
    setEl('kpi-pendientes',  fmt(GS.kpis.pendientes));
    setEl('kpi-recurrentes', GS.kpis.recurrentesActivos.toString());
    setEl('kpi-salarios',    fmt(GS.kpis.salariosPendientes));
  }

  /* ===================================================
     TABLA GASTOS
  =================================================== */
  async function loadGastos() {
    try {
      let q = _sb.from('gastos').select('*',{count:'exact'}).eq('auth_user_id',GS.userId)
        .order('fecha',{ascending:false}).order('created_at',{ascending:false});
      if (GS.gastosFiltro==='inmediatos')  q = q.eq('tipo','inmediato').eq('estado','activo');
      else if (GS.gastosFiltro==='programados') q = q.eq('tipo','programado').eq('estado','activo');
      else if (GS.gastosFiltro==='pagados')     q = q.eq('estado','activo');
      if (GS.gastosCategoria)         q = q.eq('categoria', GS.gastosCategoria);
      if (GS.gastosSearch.trim())     q = q.ilike('concepto', `%${GS.gastosSearch.trim()}%`);
      const from = (GS.gastosPage-1)*GS.gastosPerPage;
      q = q.range(from, from+GS.gastosPerPage-1);
      const { data, count } = await q;
      GS.gastos      = data || [];
      GS.gastosTotal = count || 0;
      renderGastosTable();
      renderPaginacion();
    } catch(e) {
      console.warn('loadGastos:', e);
      const tbody = document.getElementById('gastos-tbody');
      if (tbody) tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">Error al cargar gastos.</td></tr>`;
    }
  }

  // Editar un gasto ya registrado -- limitado a proposito a los datos
  // descriptivos (categoria, concepto, empleado, observaciones). El
  // monto/fecha/metodo de pago YA generaron un movimiento real en
  // Caja -- cambiarlos aqui dejaria ese movimiento desajustado, asi
  // que quedan de solo lectura; para corregirlos, se cancela el
  // gasto y se registra uno nuevo (funcion que ya existia).
  function abrirEditarGastoInmediato(id) {
    const g = GS.gastos.find(x => x.id === id);
    if (!g) return;
    document.getElementById('edit-gasto-error').textContent = '';
    document.getElementById('edit-gasto-id').value = id;
    // Si la categoría del gasto no está en la lista (ej. "Merma de inventario", que crea Productos), se agrega
    // para que al guardar NO se pierda (antes quedaba vacía).
    const selCat = document.getElementById('edit-gasto-categoria');
    if (g.categoria && selCat && ![...selCat.options].some(o => o.value === g.categoria)) {
      const o = document.createElement('option'); o.value = g.categoria; o.textContent = g.categoria; selCat.appendChild(o);
    }
    selCat.value = g.categoria;
    document.getElementById('edit-gasto-concepto').value = g.concepto || '';
    document.getElementById('edit-gasto-observaciones').value = g.observaciones || '';
    const empleadoWrap = document.getElementById('edit-gasto-empleado-wrap');
    if (g.categoria === 'Salarios' || g.empleado) {
      empleadoWrap.style.display = 'block';
      document.getElementById('edit-gasto-empleado').value = g.empleado || '';
    } else {
      empleadoWrap.style.display = 'none';
    }
    document.getElementById('edit-gasto-monto-ro').textContent = fmt(g.monto);
    document.getElementById('edit-gasto-fecha-ro').textContent = fmtDate(g.fecha);
    // Fecha editable SOLO si el gasto no movió dinero (mismo criterio que el servidor, que es el que decide)
    const sinDinero = gastoSinDinero(g);
    const fw = document.getElementById('edit-gasto-fecha-wrap'), fi = document.getElementById('edit-gasto-fecha');
    const fn = document.getElementById('edit-gasto-fecha-nota'), mw = document.getElementById('edit-gasto-fecha-motivo-wrap');
    if (fw && fi) {
      fw.style.display = sinDinero ? '' : 'none';
      if (fn) fn.style.display = sinDinero ? 'none' : '';
      const hoy = todayISO(), d = new Date();
      fi.value = g.fecha; fi.max = hoy;
      fi.min = ymd(new Date(d.getFullYear(), d.getMonth() - 2, 1));
      fi.dataset.original = g.fecha;
      document.getElementById('edit-gasto-fecha-motivo').value = '';
      if (mw) mw.style.display = 'none';
      fi.onchange = () => { if (mw) mw.style.display = fi.value && fi.value !== fi.dataset.original ? '' : 'none'; };
    }
    openModal('modal-editar-gasto');
  }

  function gastoSinDinero(g) {
    return !!g && g.estado === 'activo' && !g.movimiento_financiero_id && !g.metodo_pago_id && !String(g.metodo_pago_nombre || '').trim()
      && !g.venta_id && !g.gasto_programado_id;
  }
  function nombreQuienEdita() {
    try { const p = JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); if (p && p.nombre) return String(p.nombre).slice(0, 80); } catch (_) {}
    return null;
  }

  async function guardarEdicionGasto() {
    const errEl = document.getElementById('edit-gasto-error');
    errEl.textContent = '';
    const id = document.getElementById('edit-gasto-id').value;
    const categoria = document.getElementById('edit-gasto-categoria').value;
    const concepto = document.getElementById('edit-gasto-concepto').value.trim();
    const observaciones = document.getElementById('edit-gasto-observaciones').value.trim();
    const empleadoWrap = document.getElementById('edit-gasto-empleado-wrap');
    const empleado = empleadoWrap.style.display !== 'none' ? document.getElementById('edit-gasto-empleado').value.trim() : null;

    if (!concepto) { errEl.textContent = 'El concepto es obligatorio.'; return; }
    if (empleadoWrap.style.display !== 'none' && !empleado) { errEl.textContent = 'El nombre del empleado es obligatorio.'; return; }
    const fi = document.getElementById('edit-gasto-fecha');
    const fwVisible = document.getElementById('edit-gasto-fecha-wrap')?.style.display !== 'none';
    const nuevaFecha = fwVisible && fi && fi.value && fi.value !== fi.dataset.original ? fi.value : null;
    const motivoFecha = (document.getElementById('edit-gasto-fecha-motivo')?.value || '').trim();
    if (nuevaFecha && nuevaFecha > todayISO()) { errEl.textContent = 'La fecha no puede ser futura.'; return; }
    if (nuevaFecha && motivoFecha.length < 3) { errEl.textContent = 'Escribe por qué cambias la fecha.'; document.getElementById('edit-gasto-fecha-motivo')?.focus(); return; }

    setBtnLoading('btn-guardar-edit-gasto', true);
    try {
      const { error } = await _sb.from('gastos')
        .update({ categoria, concepto, observaciones: observaciones || null, empleado: empleado || null })
        .eq('id', id).eq('auth_user_id', GS.userId);
      if (error) throw error;
      // La fecha va DESPUÉS (el servidor agrega su nota en Observaciones y mueve el asiento contable)
      if (nuevaFecha) {
        const { error: eF } = await _sb.rpc('gasto_cambiar_fecha', { p_gasto_id: id, p_fecha: nuevaFecha, p_motivo: motivoFecha, p_usuario: nombreQuienEdita() });
        if (eF) { errEl.textContent = eF.message || 'No se pudo cambiar la fecha.'; await refrescarTodo(); return; }
      }
      showToast(nuevaFecha ? 'Gasto actualizado y fecha corregida.' : 'Gasto actualizado.');
      closeModal('modal-editar-gasto');
      await refrescarTodo();
    } catch (e) {
      console.error('guardarEdicionGasto:', e);
      errEl.textContent = 'No se pudo guardar. Intenta de nuevo.';
    } finally {
      setBtnLoading('btn-guardar-edit-gasto', false);
    }
  }

  function renderGastosTable() {
    const tbody = document.getElementById('gastos-tbody');
    if (!tbody) return;
    if (!GS.gastos.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-cell"><div class="empty-state-mini"><p>Sin gastos registrados</p></div></td></tr>`;
      return;
    }
    tbody.innerHTML = GS.gastos.map(g => {
      const tipoLabel = g.tipo==='inmediato' ? 'Inmediato' : 'Programado';
      const tipoClass = g.tipo==='inmediato' ? 'badge-inmediato' : 'badge-programado';
      const estadoBadge = g.estado==='cancelado'
        ? `<span class="status-badge badge-inactive">Cancelado</span>`
        : `<span class="status-badge badge-active">Pagado</span>`;
      const prog    = g.gasto_programado_id ? GS.gastosProgramados.find(p=>p.id===g.gasto_programado_id) : null;
      const proximo = prog ? fmtDate(prog.fecha_proxima) : '—';
      return `<tr class="mov-row ${g.estado==='cancelado'?'mov-anulado':''}">
        <td class="td-fecha">${fmtDate(g.fecha)}</td>
        <td class="td-concepto">
          <span class="concepto-text">${escHtml(g.concepto)}</span>
          ${g.empleado      ? `<span class="concepto-obs">Empleado: ${escHtml(g.empleado)}</span>` : ''}
          ${g.observaciones ? `<span class="concepto-obs">${escHtml(g.observaciones)}</span>` : ''}
        </td>
        <td><span class="cat-badge">${escHtml(g.categoria)}</span></td>
        <td><span class="tipo-badge ${tipoClass}">${tipoLabel}</span></td>
        <td class="td-monto td-salida">${fmt(g.monto)}</td>
        <td>${estadoBadge}</td>
        <td class="td-fecha">${proximo}</td>
        <td class="td-actions"><div class="action-cell">
          <button class="btn-icon" onclick="verDetalleGasto('${g.id}')" title="Ver detalle">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
          ${g.tipo==='inmediato' && g.estado!=='cancelado' ? `<button class="btn-icon" onclick="abrirEditarGastoInmediato('${g.id}')" title="Editar">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>` : ''}
          ${g.estado!=='cancelado' ? `<button class="btn-icon btn-icon-danger" onclick="confirmarCancelarGasto('${g.id}')" title="Cancelar">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>` : ''}
        </div></td>
      </tr>`;
    }).join('');
  }

  function renderPaginacion() {
    const totalPages = Math.ceil(GS.gastosTotal / GS.gastosPerPage) || 1;
    const info = document.getElementById('paginacion-info');
    if (info) {
      const from = Math.min((GS.gastosPage-1)*GS.gastosPerPage+1, GS.gastosTotal);
      const to   = Math.min(GS.gastosPage*GS.gastosPerPage, GS.gastosTotal);
      info.textContent = GS.gastosTotal > 0 ? `Mostrando ${from}–${to} de ${GS.gastosTotal}` : 'Sin resultados';
    }
    const prev = document.getElementById('btn-pag-prev');
    const next = document.getElementById('btn-pag-next');
    if (prev) prev.disabled = GS.gastosPage <= 1;
    if (next) next.disabled = GS.gastosPage >= totalPages;
  }

  function paginaAnterior()  { if (GS.gastosPage > 1) { GS.gastosPage--; loadGastos(); } }
  function paginaSiguiente() {
    if (GS.gastosPage < Math.ceil(GS.gastosTotal/GS.gastosPerPage)) { GS.gastosPage++; loadGastos(); }
  }

  function setFiltroGastos(filtro) {
    GS.gastosFiltro = filtro; GS.gastosPage = 1;
    document.querySelectorAll('.filter-btn[data-filtro]').forEach(b => b.classList.toggle('active', b.dataset.filtro===filtro));
    loadGastos();
  }

  function setCategoriaFiltro() {
    GS.gastosCategoria = document.getElementById('filtro-categoria')?.value || '';
    GS.gastosPage = 1; loadGastos();
  }

  function buscarGastos() {
    GS.gastosSearch = document.getElementById('gastos-search')?.value || '';
    GS.gastosPage = 1; loadGastos();
  }

  /* ===================================================
     GASTOS PROGRAMADOS
  =================================================== */
  async function loadGastosProgramados() {
    try {
      const { data } = await _sb.from('gastos_programados').select('*').eq('auth_user_id',GS.userId).order('fecha_proxima',{ascending:true});
      GS.gastosProgramados = data || [];
      renderGastosProgramados();
    } catch(e) { console.warn('loadGastosProgramados:', e); }
  }

  function vencimientoBadge(fechaISO, activo) {
    if (!activo) return `<span class="status-badge badge-inactive">Pausado</span>`;
    const diff = daysDiff(fechaISO);
    if (diff < 0)  return `<span class="venc-badge venc-vencido">⚠ Vencido</span>`;
    if (diff===0)  return `<span class="venc-badge venc-hoy">⚠ Vence hoy</span>`;
    if (diff===1)  return `<span class="venc-badge venc-pronto">⚠ Vence mañana</span>`;
    if (diff<=3)   return `<span class="venc-badge venc-pronto">⚠ Vence en ${diff} días</span>`;
    return `<span class="venc-badge venc-ok">${fmtDate(fechaISO)}</span>`;
  }

  function renderGastosProgramados() {
    const tbody = document.getElementById('programados-tbody');
    if (!tbody) return;
    if (!GS.gastosProgramados.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Sin gastos programados.</td></tr>`;
      return;
    }
    tbody.innerHTML = GS.gastosProgramados.map(p => {
      const freqLabel = (FRECUENCIAS.find(f=>f.v===p.frecuencia)||{}).l || p.frecuencia;
      return `<tr class="mov-row ${!p.activo?'mov-anulado':''}">
        <td><span class="concepto-text">${escHtml(p.nombre)}</span>${p.empleado?`<span class="concepto-obs">Empleado: ${escHtml(p.empleado)}</span>`:''}</td>
        <td><span class="cat-badge">${escHtml(p.categoria)}</span></td>
        <td class="td-monto td-salida">${fmt(p.monto)}</td>
        <td>${freqLabel}</td>
        <td>${vencimientoBadge(p.fecha_proxima,p.activo)}</td>
        <td><span class="status-badge ${p.activo?'badge-active':'badge-inactive'}">${p.activo?'Activo':'Pausado'}</span></td>
        <td class="td-actions"><div class="action-cell">
          ${p.activo ? `
          <button class="btn-primary" style="padding:6px 12px;font-size:12px" onclick="abrirRegistrarPago('${p.id}')">Registrar pago</button>
          <button class="btn-icon" onclick="editarProgramado('${p.id}')" title="Editar">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="btn-icon btn-icon-danger" onclick="togglePausarProgramado('${p.id}',false)" title="Pausar">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
          </button>` : `
          <button class="btn-icon btn-icon-success" onclick="togglePausarProgramado('${p.id}',true)" title="Reactivar">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
          </button>`}
        </div></td>
      </tr>`;
    }).join('');
  }

  /* ===================================================
     ➗ PAGO SEPARADO (pago-separado.js) -- opcional. Si no se usa,
     el gasto queda exactamente igual que siempre (un solo método).
     Cada parte es su propia salida de Caja ligada al gasto, así que
     cancelar el gasto anula todas las partes (ya lo hacía por referencia).
  =================================================== */
  const _psGastos = {};
  async function _bancosPS() {
    try {
      const { data } = await _sb.from('bancos').select('id, nombre, moneda').eq('auth_user_id', GS.userId).eq('activo', true).order('nombre');
      return data || [];
    } catch (e) { return []; }
  }
  // Lo que sale de Caja en el gasto nuevo: el monto menos la retención de IR (si aplica).
  function totalAPagarGasto() {
    const monto = parseFloat(document.getElementById('gasto-monto')?.value) || 0;
    const tipo = document.getElementById('gasto-tipo-flujo')?.value;
    if (tipo !== 'inmediato' || !document.getElementById('gasto-ret-chk')?.checked) return monto;
    const iva = document.getElementById('gasto-tiene-iva')?.checked ? (parseFloat(document.getElementById('gasto-iva')?.value) || 0) : 0;
    const pct = Math.min(100, Math.max(0, parseFloat(document.getElementById('gasto-ret-pct')?.value) || 0));
    const ret = Math.round(Math.max(monto - iva, 0) * pct) / 100;
    return Math.round((monto - ret) * 100) / 100;
  }
  function montarPagoSeparadoGasto(pref, total) {
    if (!window.N360PagoSeparado) return null;
    if (!_psGastos[pref]) _psGastos[pref] = N360PagoSeparado.crear({ id: 'gasto-' + pref, select: pref + '-metodo', verbo: 'sale',
      total, bancos: _bancosPS, ocultar: [pref + '-banco-wrap', pref + '-comision-tarjeta-wrap'] });
    _psGastos[pref].reset(); _psGastos[pref].montar();
    return _psGastos[pref];
  }
  // En un gasto programado sin "pagar ya" no sale dinero hoy: no se ofrece.
  function actualizarZonaPagoSeparadoGasto() {
    const z = document.getElementById('ps-gasto-gasto-zona'); if (!z) return;
    const tipo = document.getElementById('gasto-tipo-flujo')?.value;
    const mostrar = tipo === 'inmediato' || !!document.getElementById('gasto-pagar-ya')?.checked;
    if (!mostrar && _psGastos.gasto) _psGastos.gasto.desactivar();
    z.style.display = mostrar ? '' : 'none';
    if (_psGastos.gasto) _psGastos.gasto.refrescar();
  }
  ['input', 'change'].forEach(ev => document.addEventListener(ev, e => {
    const id = e.target && e.target.id;
    if (['gasto-monto', 'gasto-ret-chk', 'gasto-ret-pct', 'gasto-tiene-iva', 'gasto-iva', 'gasto-tipo-flujo', 'gasto-pagar-ya'].includes(id)) actualizarZonaPagoSeparadoGasto();
  }));
  // Valida las partes: suma exacta, bancos en la moneda principal y aviso de efectivo.
  async function validarPagoSeparadoGasto(pref, total, origenCaja) {
    const ps = _psGastos[pref];
    if (!ps || !ps.activo()) return { lineas: null };
    const v = await ps.validar(total);
    if (!v.ok) return { error: v.msg };
    const monedaBase = GS.empresaConfig?.moneda === 'USD' ? 'USD' : 'NIO';
    if (v.lineas.some(l => l.bancoId && (l.bancoMoneda || 'NIO') !== monedaBase))
      return { error: `En el pago separado usa bancos en ${monedaBase === 'USD' ? 'dólares' : 'córdobas'} (tu moneda principal). Para un banco en otra moneda usa un solo método.` };
    const efectivo = Math.round(v.lineas.filter(l => l.efectivo).reduce((a, l) => a + l.monto, 0) * 100) / 100;
    if (efectivo > 0 && window.AvisoEfectivo) {
      const seguir = await window.AvisoEfectivo.verificar({ sb: _sb, userId: GS.userId, monto: efectivo, origenCaja });
      if (!seguir) return { cancelado: true };
    }
    return { lineas: v.lineas };
  }
  // Registra las partes en Caja. Si alguna falla, se revierten y el gasto recién creado
  // se cancela: no queda nada a medias.
  async function registrarPartesGasto(psLineas, gastoRow, concepto, origenCaja, observaciones, fecha) {
    const r = await N360PagoSeparado.registrar(_sb, { userId: GS.userId, lineas: psLineas, flujo: 'EGRESO', tipo: 'GASTO', concepto,
      referenciaTipo: 'gasto', referenciaId: gastoRow.id, origenCaja, fecha, observaciones });
    if (!r.ok) {
      await _sb.from('gastos').update({ estado: 'cancelado', cancelado_en: new Date().toISOString(), cancelado_motivo: 'Pago separado incompleto: se revirtió' })
        .eq('id', gastoRow.id).eq('auth_user_id', GS.userId);
      try { await _sb.from('retenciones_ir').update({ estado: 'anulada' }).eq('gasto_id', gastoRow.id).eq('auth_user_id', GS.userId).eq('estado', 'pendiente'); } catch (_) {}
      throw new Error('no se pudo sacar el dinero de Caja (' + r.error + '). No quedó nada a medias: el gasto no se registró, intenta de nuevo.');
    }
    // Con pago separado el documento NO se liga a una sola parte: así Contabilidad (Ubicación del dinero) toma TODAS sus partes por la referencia.
  }

  /* ===================================================
     MODAL: NUEVO GASTO
  =================================================== */
  async function openNuevoGasto() {
    document.getElementById('gasto-form').reset();
    document.getElementById('gasto-tipo-flujo').value = 'inmediato';
    document.getElementById('gasto-fecha').value = todayISO();
    document.getElementById('gasto-frecuencia-wrap').style.display = 'none';
    document.getElementById('gasto-checkbox-wrap').style.display   = 'none';
    toggleCategoriaEspecial();
    if (window.N360ComisionPago) {
      N360ComisionPago.montar({ prefijo: 'gasto', despuesDe: 'gasto-banco-wrap', metodo: 'gasto-metodo', monto: 'gasto-monto' });
      N360ComisionPago.limpiar('gasto'); N360ComisionPago.actualizar('gasto');
    }
    montarPagoSeparadoGasto('gasto', totalAPagarGasto);
    actualizarZonaPagoSeparadoGasto();
    openModal('modal-gasto');

    const abierta = await hayCajaChicaAbiertaHoy();
    document.getElementById('gasto-origen-caja-wrap').style.display = abierta ? '' : 'none';
    if (abierta) document.getElementById('gasto-origen-caja').value = 'chica';
  }

  function toggleTipoGasto() {
    const tipo = document.getElementById('gasto-tipo-flujo').value;
    document.getElementById('gasto-frecuencia-wrap').style.display = tipo==='programado' ? 'block' : 'none';
    document.getElementById('gasto-checkbox-wrap').style.display   = tipo==='programado' ? 'flex'  : 'none';
    document.getElementById('gasto-fecha-label').textContent = tipo==='programado'
      ? 'Fecha de inicio / próximo vencimiento' : 'Fecha del gasto';
    actualizarZonaPagoSeparadoGasto();
  }

  function toggleCategoriaEspecial() {
    const cat = document.getElementById('gasto-categoria').value;
    const wrap = document.getElementById('gasto-empleado-wrap');
    if (wrap) wrap.style.display = cat==='Salarios' ? 'block' : 'none';
  }

  // ¿Hay una sesión de Caja Chica abierta hoy? Si sí, es obligatorio
  // indicar de dónde sale el dinero antes de guardar. Si no hay
  // ninguna abierta, todo sigue exactamente como siempre (sin este paso).
  async function hayCajaChicaAbiertaHoy() {
    try {
      const hoy = todayISO();
      const { data } = await _sb.from('caja_chica_sesiones')
        .select('id').eq('auth_user_id', GS.userId).eq('fecha', hoy).eq('estado', 'abierta').maybeSingle();
      return !!data;
    } catch (e) { return false; }
  }

  async function saveGasto() {
    const tipo          = document.getElementById('gasto-tipo-flujo').value;
    const categoria     = document.getElementById('gasto-categoria').value;
    const concepto      = document.getElementById('gasto-concepto').value.trim();
    const monto         = parseFloat(document.getElementById('gasto-monto').value);
    const fecha         = document.getElementById('gasto-fecha').value || todayISO();
    const metodoId      = document.getElementById('gasto-metodo').value;
    let observaciones   = document.getElementById('gasto-obs').value.trim();
    const empleado      = document.getElementById('gasto-empleado')?.value.trim() || null;

    if (!concepto)            { showToast('El concepto es requerido','error'); return; }
    if (!monto || monto <= 0) { showToast('El monto debe ser mayor a 0','error'); return; }
    if (categoria==='Salarios' && !empleado) { showToast('Indica el nombre del empleado','error'); return; }

    // Plan Empresa: si el dueño lo configuró, un gasto grande que sale de Caja ahora necesita el visto bueno de un administrador.
    if (window.N360Aprob && (tipo === 'inmediato' || !!document.getElementById('gasto-pagar-ya')?.checked)) {
      const ap = await N360Aprob.revisar(_sb, 'salida_caja', { monto, resumen: `Gasto de C$ ${monto.toFixed(2)}: ${concepto}${categoria ? ' (' + categoria + ')' : ''}`, detalle: { origen: 'gastos', categoria } });
      if (!ap.ok) return;
      if (ap.por) observaciones = [observaciones, N360Aprob.nota(ap)].filter(Boolean).join(' · ');
    }

    // Obligatorio solo si hay Caja Chica abierta hoy — si no la hay,
    // el select ni se muestra y origenCaja queda null (comportamiento
    // de siempre, sale de la Caja general sin preguntar nada).
    let origenCaja = null;
    if (document.getElementById('gasto-origen-caja-wrap').style.display !== 'none') {
      origenCaja = document.getElementById('gasto-origen-caja').value;
      if (!origenCaja) { showToast('Indica de dónde sale este dinero (Caja Chica o Caja General)', 'error'); return; }
    }

    // Obligatorio solo si el selector de banco esta visible (metodo
    // Tarjeta/Transferencia con bancos ya creados) -- si es Efectivo,
    // o no hay bancos creados, bancoId queda null y el gasto se
    // registra igual que siempre, sin descontar de ningun banco
    // especifico.
    let bancoId = null;
    if (document.getElementById('gasto-banco-wrap').style.display !== 'none') {
      bancoId = document.getElementById('gasto-banco').value;
      if (!bancoId) { showToast('Indica de qué banco sale este dinero', 'error'); return; }
    }

    const metodoNombre = GS.metodosPago.find(m=>m.id===metodoId)?.nombre || 'Efectivo';

    // IVA opcional del gasto -- si el checkbox no esta marcado, queda 0
    // (comportamiento identico al de siempre). Nunca puede ser mayor
    // que el monto total del gasto.
    let ivaGasto = 0;
    if (document.getElementById('gasto-tiene-iva').checked) {
      ivaGasto = parseFloat(document.getElementById('gasto-iva').value) || 0;
      if (ivaGasto <= 0) { showToast('Indica cuánto de ese monto es IVA', 'error'); return; }
      if (ivaGasto >= monto) { showToast('El IVA no puede ser mayor o igual al monto del gasto', 'error'); return; }
    }

    // Retención de IR practicada (opcional, solo gasto inmediato): sobre el valor sin IVA.
    const retOn = tipo === 'inmediato' && !!document.getElementById('gasto-ret-chk')?.checked;
    const retPct = retOn ? Math.min(100, Math.max(0, parseFloat(document.getElementById('gasto-ret-pct')?.value) || 0)) : 0;
    const retMonto = retOn ? Math.round(Math.max(monto - ivaGasto, 0) * retPct) / 100 : 0;

    // Aviso (no bloqueante): pago en efectivo mayor al efectivo disponible.
    const _pagaYa = tipo==='inmediato' || !!document.getElementById('gasto-pagar-ya')?.checked;

    // ➗ Pago separado (opcional): las partes deben sumar EXACTO lo que sale de Caja.
    let psLineas = null;
    if (_pagaYa) {
      const vps = await validarPagoSeparadoGasto('gasto', retMonto > 0 ? Math.round((monto - retMonto) * 100) / 100 : monto, origenCaja);
      if (vps.cancelado) return;
      if (vps.error) { showToast(vps.error, 'error'); return; }
      psLineas = vps.lineas;
    }

    // Comisión opcional por pagar con tarjeta (solo si se paga ahora y con un solo método).
    let comision = null;
    try { comision = (_pagaYa && !psLineas && window.N360ComisionPago) ? N360ComisionPago.leer('gasto') : null; }
    catch (eCom) { showToast(eCom.message, 'error'); return; }
    if (_pagaYa && !psLineas && !bancoId && /efectivo/i.test(metodoNombre) && window.AvisoEfectivo) {
      const _neto = retMonto > 0 ? Math.round((monto - retMonto) * 100) / 100 : monto;
      const _seguir = await window.AvisoEfectivo.verificar({ sb: _sb, userId: GS.userId, monto: _neto, origenCaja });
      if (!_seguir) return;
    }

    try {
      setBtnLoading('btn-save-gasto', true);
      if (tipo==='inmediato') {
        await registrarGastoInmediato({ categoria, concepto, monto, fecha, metodoId, metodoNombre, observaciones, empleado, origenCaja, bancoId, ivaGasto, retMonto, retPct, comision, psLineas });
      } else {
        const frecuencia = document.getElementById('gasto-frecuencia').value;
        const pagarYa    = document.getElementById('gasto-pagar-ya').checked;
        await crearGastoProgramado({ categoria, nombre: concepto, monto, fecha, frecuencia, metodoId, metodoNombre, observaciones, empleado, pagarYa, origenCaja, bancoId, comision, psLineas });
      }
      closeModal('modal-gasto');
      showToast(psLineas ? `Gasto registrado — salió de Caja en ${psLineas.length} partes` : 'Gasto registrado correctamente');
      await refrescarTodo();
    } catch(e) {
      console.error('saveGasto:', e);
      showToast('Error al guardar: ' + (e.message||e), 'error');
    } finally {
      setBtnLoading('btn-save-gasto', false);
    }
  }

  /* ===================================================
     GASTO INMEDIATO
  =================================================== */
  async function registrarGastoInmediato({ categoria, concepto, monto, fecha, metodoId, metodoNombre, observaciones, empleado, origenCaja, bancoId, ivaGasto, retMonto, retPct, comision, psLineas }) {
    const ps = psLineas ? _psGastos.gasto : null;
    const { data: gastoRow, error: errGasto } = await _sb.from('gastos').insert({
      auth_user_id: GS.userId, tipo:'inmediato', concepto, categoria, monto, fecha,
      metodo_pago_id: ps ? null : (metodoId||null), metodo_pago_nombre: ps ? ps.nombreMetodo(psLineas) : metodoNombre, impuesto: ivaGasto || 0,
      observaciones: (ps ? [ps.descripcion(psLineas), observaciones].filter(Boolean).join(' · ') : observaciones)||null, empleado: empleado||null, estado:'activo',
      ...(retMonto > 0 ? { retencion_ir_monto: retMonto, retencion_ir_porcentaje: retPct } : {}),
    }).select().single();
    if (errGasto) throw errGasto;

    if (retMonto > 0) {
      const { error: eRet } = await _sb.from('retenciones_ir').insert({
        auth_user_id: GS.userId, lado: 'por_pagar', origen: 'gasto', gasto_id: gastoRow.id, estado: 'pendiente',
        contraparte_nombre: concepto, fecha, base: Math.round(Math.max(monto - (ivaGasto || 0), 0) * 100) / 100, porcentaje: retPct, monto: retMonto,
      });
      if (eRet) { console.warn('Retención IR no registrada:', eRet); showToast('Gasto guardado, pero no se registró la retención en Impuestos: ' + eRet.message, 'warning'); }
    }

    if (ps) {
      await registrarPartesGasto(psLineas, gastoRow, retMonto > 0 ? `${categoria}: ${concepto} (neto de retención IR ${retPct}%)` : `${categoria}: ${concepto}`, origenCaja, observaciones, fecha);
      return;
    }

    const mov = await _registrarEnCaja({
      auth_user_id: GS.userId, tipo_flujo:'EGRESO', tipo_movimiento:'GASTO',
      concepto: retMonto > 0 ? `${categoria}: ${concepto} (neto de retención IR ${retPct}%)` : `${categoria}: ${concepto}`, monto: retMonto > 0 ? Math.round((monto - retMonto) * 100) / 100 : monto,
      metodo_pago_id: metodoId||null, metodo_pago_nombre: metodoNombre, origen_caja: origenCaja || null,
      banco_id: bancoId || null,
      referencia_tipo:'gasto', referencia_id: gastoRow.id, observaciones, fecha,
    });
    if (!mov.ok) { console.error('No se pudo registrar en Caja:', mov.error); return; }

    const movId = await getUltimoMovimientoId();
    if (movId) await _sb.from('gastos').update({ movimiento_financiero_id: movId }).eq('id', gastoRow.id);
    await registrarComisionTarjeta(comision, { fecha, metodoId, metodoNombre, bancoId, origenCaja, descripcion: `${categoria}: ${concepto}`, gastoId: gastoRow.id });
  }

  // Comisión opcional por pagar con tarjeta: gasto aparte + su egreso,
  // ligados a este gasto (si se cancela este gasto, se cancela también).
  async function registrarComisionTarjeta(comision, { fecha, metodoId, metodoNombre, bancoId, origenCaja, descripcion, gastoId }) {
    if (!comision || !window.N360ComisionPago) return;
    const r = await N360ComisionPago.registrar(_sb, { userId: GS.userId, comision, fecha, metodoId, metodoNombre, bancoId, origenCaja,
      descripcion, origenTipo: 'gasto', origenId: gastoId });
    if (!r.ok) { console.error('Comisión por pago con tarjeta:', r.error); showToast('El gasto se guardó, pero no se pudo registrar la comisión de la tarjeta. Regístrala como gasto aparte.', 'warning'); }
  }

  async function getUltimoMovimientoId() {
    try {
      const { data } = await _sb.from('movimientos_financieros').select('id').eq('auth_user_id',GS.userId).order('created_at',{ascending:false}).limit(1).maybeSingle();
      return data?.id || null;
    } catch(e) { return null; }
  }

  /* ===================================================
     GASTO PROGRAMADO
  =================================================== */
  async function crearGastoProgramado({ categoria, nombre, monto, fecha, frecuencia, metodoId, metodoNombre, observaciones, empleado, pagarYa, origenCaja, bancoId, comision, psLineas }) {
    const { data: progRow, error } = await _sb.from('gastos_programados').insert({
      auth_user_id: GS.userId, nombre, categoria, monto, frecuencia,
      fecha_proxima: fecha, empleado: empleado||null, observaciones: observaciones||null, activo: true,
    }).select().single();
    if (error) throw error;
    if (pagarYa) await ejecutarPagoProgramado(progRow, { fecha, metodoId, metodoNombre, observaciones, origenCaja, bancoId, comision, psLineas, ps: _psGastos.gasto });
  }

  async function ejecutarPagoProgramado(programado, { fecha, metodoId, metodoNombre, observaciones, origenCaja, bancoId, comision, psLineas, ps }) {
    const fechaPago   = fecha || todayISO();
    const separado    = !!(psLineas && ps);
    const metodoFinal = separado ? ps.nombreMetodo(psLineas) : (metodoNombre || 'Efectivo');
    const obsGasto    = separado ? [ps.descripcion(psLineas), observaciones || programado.observaciones].filter(Boolean).join(' · ') : (observaciones||programado.observaciones||null);

    const { data: gastoRow, error } = await _sb.from('gastos').insert({
      auth_user_id: GS.userId, tipo:'programado', concepto: programado.nombre,
      categoria: programado.categoria, monto: programado.monto, fecha: fechaPago,
      metodo_pago_id: separado ? null : (metodoId||null), metodo_pago_nombre: metodoFinal,
      observaciones: obsGasto,
      empleado: programado.empleado||null, gasto_programado_id: programado.id, estado:'activo',
    }).select().single();
    if (error) throw error;

    // ➗ Pago separado: una salida por parte (si una falla, no queda nada y no avanza la fecha).
    const mov = separado
      ? (await registrarPartesGasto(psLineas, gastoRow, `${programado.categoria}: ${programado.nombre}`, origenCaja, observaciones, fechaPago), { ok: true, separado: true })
      : await _registrarEnCaja({
      auth_user_id: GS.userId, tipo_flujo:'EGRESO', tipo_movimiento:'GASTO',
      concepto: `${programado.categoria}: ${programado.nombre}`, monto: programado.monto,
      metodo_pago_id: metodoId||null, metodo_pago_nombre: metodoFinal, origen_caja: origenCaja || null,
      banco_id: bancoId || null,
      referencia_tipo:'gasto', referencia_id: gastoRow.id, observaciones, fecha: fechaPago,
    });
    if (mov.separado) {
      // ya quedó ligado a su primera parte
    } else if (mov.ok) {
      const movId = await getUltimoMovimientoId();
      if (movId) await _sb.from('gastos').update({ movimiento_financiero_id: movId }).eq('id', gastoRow.id);
      await registrarComisionTarjeta(comision, { fecha: fechaPago, metodoId, metodoNombre: metodoFinal, bancoId, origenCaja,
        descripcion: `${programado.categoria}: ${programado.nombre}`, gastoId: gastoRow.id });
    } else {
      console.error('No se pudo registrar pago en Caja:', mov.error);
    }

    await _sb.from('historial_gastos').insert({
      auth_user_id: GS.userId, gasto_programado_id: programado.id,
      gasto_id: gastoRow.id, monto: programado.monto, fecha_pago: fechaPago,
    });

    const proxima = calcularProximaFecha(fechaPago, programado.frecuencia);
    await _sb.from('gastos_programados').update({ fecha_proxima: proxima }).eq('id', programado.id);
  }

  /* ===================================================
     GENERACION AUTOMATICA -- esta es la pieza que faltaba: el
     sistema YA tenia toda la infraestructura de gastos programados
     (crear, ejecutar, avanzar la fecha, pausar/reactivar), pero
     ejecutarPagoProgramado() solo se disparaba cuando el usuario
     hacia clic en "Registrar pago" a mano. Esta funcion revisa, al
     abrir Gastos, cuales programaciones ya vencieron (fecha_proxima
     <= hoy) y las ejecuta SOLA -- reutilizando exactamente la misma
     funcion ya construida y probada, sin duplicar ninguna logica de
     Caja/historial/avance de fecha.

     IMPORTANTE (limite real del sistema, sin servidor propio con
     tareas programadas): esto se dispara la PRIMERA VEZ que alguien
     abre Gastos despues de la fecha -- no es un proceso corriendo
     en segundo plano las 24 horas. Si un ciclo mensual vence un dia
     que nadie entra al sistema, se genera en cuanto alguien lo abre
     despues, con la fecha real que le tocaba (no la fecha de hoy).
  =================================================== */
  async function verificarYEjecutarGastosVencidos() {
    try {
      const hoy = todayISO();
      const { data: vencidos } = await _sb.from('gastos_programados')
        .select('*').eq('auth_user_id', GS.userId).eq('activo', true).lte('fecha_proxima', hoy);
      if (!vencidos || !vencidos.length) return;

      let generados = 0;
      for (const prog of vencidos) {
        // Por si el usuario no abrio el sistema en varios ciclos
        // seguidos (ej. 3 meses de un gasto mensual): se generan
        // TODOS los ciclos vencidos, uno por uno, con un tope de
        // seguridad para nunca quedar en un bucle infinito por un
        // error de calculo de fecha.
        let fechaProxima = prog.fecha_proxima;
        let tope = 24;
        while (fechaProxima <= hoy && tope > 0) {
          try {
            await ejecutarPagoProgramado(
              { ...prog, fecha_proxima: fechaProxima },
              { fecha: fechaProxima, metodoId: null, metodoNombre: 'Automático', observaciones: 'Generado automáticamente por su fecha programada' }
            );
            generados++;
          } catch (eUno) {
            console.error('verificarYEjecutarGastosVencidos, un gasto individual falló:', prog.nombre, eUno);
            break; // no reintenta el mismo indefinidamente si algo fallo de verdad
          }
          fechaProxima = calcularProximaFecha(fechaProxima, prog.frecuencia);
          tope--;
        }
      }
      if (generados > 0) {
        showToast(`${generados} gasto${generados===1?'':'s'} recurrente${generados===1?'':'s'} generado${generados===1?'':'s'} automáticamente`);
      }
    } catch (e) {
      console.error('verificarYEjecutarGastosVencidos:', e);
      // Nunca bloquea la carga normal de Gastos si esto falla.
    }
  }

  /* ===================================================
     MODAL REGISTRAR PAGO
  =================================================== */
  let _programadoEnPago = null;

  async function abrirRegistrarPago(programadoId) {
    const prog = GS.gastosProgramados.find(p=>p.id===programadoId);
    if (!prog) return;
    _programadoEnPago = prog;
    document.getElementById('pago-prog-nombre').textContent    = prog.nombre;
    document.getElementById('pago-prog-monto').textContent     = fmt(prog.monto);
    document.getElementById('pago-prog-vencimiento').innerHTML = vencimientoBadge(prog.fecha_proxima, prog.activo);
    document.getElementById('pago-fecha').value  = todayISO();
    document.getElementById('pago-metodo').innerHTML = document.getElementById('gasto-metodo').innerHTML;
    document.getElementById('pago-metodo').value = '';
    document.getElementById('pago-banco-wrap').style.display = 'none';
    document.getElementById('pago-obs').value    = '';
    if (window.N360ComisionPago) {
      N360ComisionPago.montar({ prefijo: 'pago', despuesDe: 'pago-banco-wrap', metodo: 'pago-metodo', monto: () => (_programadoEnPago && _programadoEnPago.monto) || 0 });
      N360ComisionPago.limpiar('pago'); N360ComisionPago.actualizar('pago');
    }
    montarPagoSeparadoGasto('pago', () => (_programadoEnPago && Number(_programadoEnPago.monto)) || 0);
    openModal('modal-registrar-pago');

    const abierta = await hayCajaChicaAbiertaHoy();
    document.getElementById('pago-origen-caja-wrap').style.display = abierta ? '' : 'none';
    if (abierta) document.getElementById('pago-origen-caja').value = 'chica';
  }

  async function confirmarRegistrarPago() {
    if (!_programadoEnPago) return;
    const fecha        = document.getElementById('pago-fecha').value || todayISO();
    const metodoId     = document.getElementById('pago-metodo').value;
    const metodoNombre = GS.metodosPago.find(m=>m.id===metodoId)?.nombre || 'Efectivo';
    const observaciones = document.getElementById('pago-obs').value.trim();
    let origenCaja = null;
    if (document.getElementById('pago-origen-caja-wrap').style.display !== 'none') {
      origenCaja = document.getElementById('pago-origen-caja').value;
      if (!origenCaja) { showToast('Indica de dónde sale este dinero (Caja Chica o Caja General)', 'error'); return; }
    }
    let bancoId = null;
    if (document.getElementById('pago-banco-wrap').style.display !== 'none') {
      bancoId = document.getElementById('pago-banco').value;
      if (!bancoId) { showToast('Indica de qué banco sale este dinero', 'error'); return; }
    }
    const vps = await validarPagoSeparadoGasto('pago', Number(_programadoEnPago.monto) || 0, origenCaja);
    if (vps.cancelado) return;
    if (vps.error) { showToast(vps.error, 'error'); return; }
    const psLineas = vps.lineas;
    let comision = null;
    try { comision = (!psLineas && window.N360ComisionPago) ? N360ComisionPago.leer('pago') : null; }
    catch (eCom) { showToast(eCom.message, 'error'); return; }
    try {
      setBtnLoading('btn-confirmar-pago', true);
      await ejecutarPagoProgramado(_programadoEnPago, { fecha, metodoId, metodoNombre, observaciones, origenCaja, bancoId, comision, psLineas, ps: _psGastos.pago });
      closeModal('modal-registrar-pago');
      _programadoEnPago = null;
      showToast(psLineas ? `Pago registrado — salió de Caja en ${psLineas.length} partes` : 'Pago registrado correctamente');
      await refrescarTodo();
    } catch(e) {
      showToast(psLineas ? 'Error al registrar el pago: ' + (e.message || e) : 'Error al registrar el pago','error');
    } finally {
      setBtnLoading('btn-confirmar-pago', false);
    }
  }

  /* ===================================================
     EDITAR / PAUSAR PROGRAMADO
  =================================================== */
  function editarProgramado(id) {
    const p = GS.gastosProgramados.find(x=>x.id===id);
    if (!p) return;
    document.getElementById('edit-prog-id').value         = p.id;
    document.getElementById('edit-prog-nombre').value     = p.nombre;
    document.getElementById('edit-prog-categoria').value  = p.categoria;
    document.getElementById('edit-prog-monto').value      = p.monto;
    document.getElementById('edit-prog-frecuencia').value = p.frecuencia;
    document.getElementById('edit-prog-fecha').value      = p.fecha_proxima;
    document.getElementById('edit-prog-obs').value        = p.observaciones || '';
    const empWrap = document.getElementById('edit-prog-empleado-wrap');
    if (empWrap) {
      empWrap.style.display = p.categoria==='Salarios' ? 'block' : 'none';
      document.getElementById('edit-prog-empleado').value = p.empleado || '';
    }
    openModal('modal-editar-programado');
  }

  function toggleCategoriaEspecialEdit() {
    const cat = document.getElementById('edit-prog-categoria').value;
    const wrap = document.getElementById('edit-prog-empleado-wrap');
    if (wrap) wrap.style.display = cat==='Salarios' ? 'block' : 'none';
  }

  async function guardarEdicionProgramado() {
    const id           = document.getElementById('edit-prog-id').value;
    const nombre       = document.getElementById('edit-prog-nombre').value.trim();
    const categoria    = document.getElementById('edit-prog-categoria').value;
    const monto        = parseFloat(document.getElementById('edit-prog-monto').value);
    const frecuencia   = document.getElementById('edit-prog-frecuencia').value;
    const fechaProxima = document.getElementById('edit-prog-fecha').value;
    const observaciones = document.getElementById('edit-prog-obs').value.trim();
    const empleado     = document.getElementById('edit-prog-empleado')?.value.trim() || null;
    if (!nombre)            { showToast('El nombre es requerido','error'); return; }
    if (!monto || monto<=0) { showToast('El monto debe ser mayor a 0','error'); return; }
    try {
      setBtnLoading('btn-guardar-edicion-prog', true);
      await _sb.from('gastos_programados').update({
        nombre, categoria, monto, frecuencia, fecha_proxima: fechaProxima,
        observaciones: observaciones||null, empleado: empleado||null,
      }).eq('id',id).eq('auth_user_id',GS.userId);
      closeModal('modal-editar-programado');
      showToast('Programación actualizada');
      await refrescarTodo();
    } catch(e) { showToast('Error al actualizar','error'); }
    finally { setBtnLoading('btn-guardar-edicion-prog', false); }
  }

  async function togglePausarProgramado(id, activar) {
    try {
      await _sb.from('gastos_programados').update({activo:activar}).eq('id',id).eq('auth_user_id',GS.userId);
      showToast(activar ? 'Programación reactivada' : 'Programación pausada');
      await refrescarTodo();
    } catch(e) { showToast('Error al actualizar','error'); }
  }

  /* ===================================================
     CANCELAR GASTO
  =================================================== */
  let _gastoToCancelar = null;

  function confirmarCancelarGasto(id) { _gastoToCancelar = id; openModal('modal-confirmar-cancelar'); }

  /* ---------------------------------------------------------------
     MERMA CANCELADA = PRODUCTO DE VUELTA AL INVENTARIO
     Un gasto "Merma de inventario" nace de una baja de producto
     (Productos > Movimiento especial), que ya descontó el stock.
     Antes, cancelar ese gasto devolvía el dinero pero dejaba el stock
     descontado para siempre. Ahora, al cancelarlo, se busca la baja
     que lo originó y se devuelve la misma cantidad al producto.
     - La baja se identifica por cliente + tipo merma + mismo monto +
       creada en el mismo instante que el gasto (el gasto no guarda un
       enlace directo; así también funciona con mermas ya existentes).
     - Nunca se devuelve dos veces la misma baja.
     - Si no se encuentra la baja, el gasto se cancela igual y se avisa
       para que el stock se ajuste a mano.
     Devuelve { estado: 'no_aplica'|'devuelto'|'no_encontrada'|'error', ... }
  --------------------------------------------------------------- */
  async function devolverStockDeMerma(gastoId) {
    try {
      const { data: g } = await _sb.from('gastos')
        .select('concepto,monto,created_at,estado')
        .eq('id', gastoId).eq('auth_user_id', GS.userId).maybeSingle();
      if (!g || g.estado === 'cancelado' || !/^merma de inventario/i.test(String(g.concepto || ''))) {
        return { estado: 'no_aplica' };
      }
      const t = new Date(g.created_at).getTime();
      const desde = new Date(t - 60000).toISOString();
      const hasta = new Date(t + 60000).toISOString();
      const { data: movs, error: eM } = await _sb.from('movimientos_inventario')
        .select('id,producto_id,cantidad,costo_total,created_at')
        .eq('auth_user_id', GS.userId).eq('tipo', 'merma').eq('descuenta_caja', true)
        .gte('created_at', desde).lte('created_at', hasta);
      if (eM) return { estado: 'no_encontrada' };
      const candidatos = (movs || [])
        .filter(m => Math.abs(Number(m.costo_total || 0) - Number(g.monto || 0)) < 0.01 && Number(m.cantidad) < 0)
        .sort((a, b) => Math.abs(new Date(a.created_at) - t) - Math.abs(new Date(b.created_at) - t));
      if (!candidatos.length) return { estado: 'no_encontrada' };

      // Se descarta toda baja que ya fue devuelta antes (para no devolver dos veces).
      let mov = null;
      for (const c of candidatos) {
        const { data: ya } = await _sb.from('movimientos_inventario').select('id')
          .eq('auth_user_id', GS.userId).eq('razon', 'merma_cancelada')
          .like('nota', '%' + c.id + '%').limit(1);
        if (!ya || !ya.length) { mov = c; break; }
      }
      if (!mov) return { estado: 'no_aplica' };

      const cant = Math.abs(Number(mov.cantidad));
      const { data: nuevo, error: eS } = await _sb.rpc('incrementar_stock_producto', {
        p_producto_id: mov.producto_id, p_auth_user_id: GS.userId, p_cantidad: cant,
      });
      if (eS) return { estado: 'error' };
      const stockDespues = Array.isArray(nuevo) ? Number(nuevo[0]?.stock_actual) : Number(nuevo?.stock_actual);

      const { data: prod } = await _sb.from('productos').select('nombre')
        .eq('id', mov.producto_id).eq('auth_user_id', GS.userId).maybeSingle();
      try {
        await _sb.from('movimientos_inventario').insert([{
          auth_user_id: GS.userId, producto_id: mov.producto_id,
          tipo: 'ajuste_manual', razon: 'merma_cancelada', cantidad: cant,
          stock_antes: isFinite(stockDespues) ? stockDespues - cant : null,
          stock_despues: isFinite(stockDespues) ? stockDespues : null,
          nota: 'Se canceló el gasto de merma; el producto volvió al inventario. Baja original: ' + mov.id,
          descuenta_caja: false,
        }]);
      } catch (_) { /* el stock ya volvió; el registro es solo historial */ }
      return { estado: 'devuelto', cantidad: cant, nombre: prod?.nombre || 'el producto' };
    } catch (e) {
      console.warn('devolverStockDeMerma:', e);
      return { estado: 'error' };
    }
  }

  async function cancelarGasto() {
    if (!_gastoToCancelar) return;
    try {
      setBtnLoading('btn-confirmar-cancelar', true);

      // Si es una merma, primero se devuelve el producto al inventario.
      // Si eso falla, NO se cancela (así el gasto y el stock nunca quedan descuadrados).
      const rMerma = await devolverStockDeMerma(_gastoToCancelar);
      if (rMerma.estado === 'error') {
        showToast('No se pudo devolver el producto al inventario. Intenta de nuevo.', 'error');
        return;
      }

      // BUG REAL CORREGIDO: cancelar un gasto solo cambiaba el estado
      // del gasto, pero NUNCA anulaba el movimiento de Caja que ya se
      // habia creado -- el dinero seguia contandose como "salido de
      // verdad" en Flujo de Efectivo para siempre, aunque el gasto ya
      // estuviera cancelado. Mismo patron ya usado en Compras
      // (anularCompra): anular el movimiento de Caja si existe, antes
      // de marcar el gasto como cancelado.
      await _sb.from('movimientos_financieros')
        .update({ estado:'anulado', anulado_en: new Date().toISOString(), anulado_motivo:'Gasto cancelado' })
        .eq('referencia_tipo','gasto').eq('referencia_id',_gastoToCancelar).eq('auth_user_id',GS.userId).eq('estado','completado');

      await _sb.from('gastos').update({
        estado:'cancelado', cancelado_en: new Date().toISOString(), cancelado_motivo:'Cancelado manualmente',
      }).eq('id',_gastoToCancelar).eq('auth_user_id',GS.userId);
      // Si al pagarlo con tarjeta el proveedor cobró comisión, se cancela también (gasto + egreso).
      if (window.N360ComisionPago) {
        try { await N360ComisionPago.anular(_sb, GS.userId, 'gasto', _gastoToCancelar, 'Gasto cancelado'); }
        catch (eComC) { console.warn('comisión no anulada:', eComC); showToast('El gasto se canceló, pero revisa su comisión de tarjeta en Gastos.', 'warning'); }
      }
      try {
        await _sb.from('retenciones_ir').update({ estado:'anulada' })
          .eq('gasto_id',_gastoToCancelar).eq('auth_user_id',GS.userId).eq('estado','pendiente');
      } catch (eRetC) { console.warn('retención no anulada:', eRetC); }
      closeModal('modal-confirmar-cancelar');
      _gastoToCancelar = null;
      if (rMerma.estado === 'devuelto') {
        showToast('Gasto cancelado. Volvieron ' + rMerma.cantidad + ' u. de ' + rMerma.nombre + ' al inventario.');
      } else if (rMerma.estado === 'no_encontrada') {
        showToast('Gasto cancelado. No se encontró la baja de inventario: ajusta el stock del producto a mano.');
      } else {
        showToast('Gasto cancelado.');
      }
      await refrescarTodo();
    } catch(e) { showToast('Error al cancelar','error'); }
    finally { setBtnLoading('btn-confirmar-cancelar', false); }
  }

  /* ===================================================
     DETALLE GASTO
  =================================================== */
  async function verDetalleGasto(id) {
    const g = GS.gastos.find(x=>x.id===id);
    if (!g) return;
    let historialHtml = '<p style="color:var(--text-muted);font-size:12.5px">Sin historial.</p>';
    let progInfo = '';
    if (g.gasto_programado_id) {
      const prog = GS.gastosProgramados.find(p=>p.id===g.gasto_programado_id);
      if (prog) {
        const fl = (FRECUENCIAS.find(f=>f.v===prog.frecuencia)||{}).l || prog.frecuencia;
        progInfo = `<div class="detalle-row"><span>Frecuencia</span><strong>${fl}</strong></div>
          <div class="detalle-row"><span>Próximo vencimiento</span><strong>${fmtDate(prog.fecha_proxima)}</strong></div>`;
      }
      try {
        const { data: hist } = await _sb.from('historial_gastos').select('monto,fecha_pago')
          .eq('gasto_programado_id',g.gasto_programado_id).eq('auth_user_id',GS.userId)
          .order('fecha_pago',{ascending:false}).limit(10);
        if (hist?.length) historialHtml = hist.map(h=>`<div class="detalle-row"><span>${fmtDate(h.fecha_pago)}</span><strong>${fmt(h.monto)}</strong></div>`).join('');
      } catch(e) {}
    }
    document.getElementById('detalle-gasto-body').innerHTML = `
      <div class="detalle-row"><span>Concepto</span><strong>${escHtml(g.concepto)}</strong></div>
      <div class="detalle-row"><span>Categoría</span><strong>${escHtml(g.categoria)}</strong></div>
      <div class="detalle-row"><span>Tipo</span><strong>${g.tipo==='inmediato'?'Inmediato':'Programado'}</strong></div>
      <div class="detalle-row"><span>Monto</span><strong>${fmt(g.monto)}</strong></div>
      <div class="detalle-row"><span>Fecha</span><strong>${fmtDate(g.fecha)}</strong></div>
      <div class="detalle-row"><span>Método</span><strong>${escHtml(g.metodo_pago_nombre||'Efectivo')}</strong></div>
      ${g.empleado ? `<div class="detalle-row"><span>Empleado</span><strong>${escHtml(g.empleado)}</strong></div>` : ''}
      <div class="detalle-row"><span>Estado</span><strong>${g.estado==='activo'?'Pagado':'Cancelado'}</strong></div>
      ${g.observaciones ? `<div class="detalle-row"><span>Observaciones</span><strong>${escHtml(g.observaciones)}</strong></div>` : ''}
      ${(g.movimiento_financiero_id || /^Pago separado/.test(g.metodo_pago_nombre || '')) ? `<div class="detalle-row"><span>En Caja</span><strong style="color:var(--accent)">Generado ✓</strong></div>` : ''}
      ${progInfo}
      <div class="detalle-divider"></div>
      <p style="font-size:11.5px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.06em;margin-bottom:8px">Historial de pagos</p>
      ${historialHtml}`;
    openModal('modal-detalle-gasto');
  }

  /* ===================================================
     SECCIONES / REFRESCAR
  =================================================== */
  function setSection(section) {
    GS.activeSection = section;
    document.querySelectorAll('.section-tab').forEach(t => t.classList.toggle('active', t.dataset.section===section));
    document.querySelectorAll('.section-panel').forEach(p => p.style.display = p.dataset.section===section ? 'block' : 'none');
    if (section==='gastos')      loadGastos();
    if (section==='programados') loadGastosProgramados();
  }

  async function refrescarTodo() {
    await Promise.allSettled([loadKpis(), loadGastos(), loadGastosProgramados()]);
  }

  /* ===================================================
     MODALES
  =================================================== */
  function openModal(id) {
    const el = document.getElementById(id);
    if (el) { el.style.display='flex'; el.classList.add('modal-open'); document.body.style.overflow='hidden'; }
  }
  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) { el.style.display='none'; el.classList.remove('modal-open'); document.body.style.overflow=''; }
  }

  document.addEventListener('click', e => {
    if (e.target.classList.contains('modal-overlay')) {
      e.target.style.display = 'none'; document.body.style.overflow = '';
    }
  });

  /* ===================================================
     TOAST / HELPERS UI
  =================================================== */
  function showToast(msg, type='success') {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = `toast toast-${type} toast-show`;
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('toast-show'), 3500);
  }

  function setBtnLoading(id, loading) {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = loading; el.style.opacity = loading ? '0.6' : '1';
  }

  // Categorias personalizadas -- se combinan con la lista fija del
  // sistema, sin reemplazarla. Cada cuenta ve las suyas propias.
  async function cargarCategoriasPersonalizadas() {
    try {
      const { data, error } = await _sb.from('categorias_gasto_personalizadas')
        .select('nombre').eq('auth_user_id', GS.userId).order('nombre');
      if (error) throw error;
      GS.categoriasPersonalizadas = (data || []).map(c => c.nombre);
      populateCategoriaSelects();
    } catch (e) {
      console.error('cargarCategoriasPersonalizadas:', e);
    }
  }

  function abrirModalNuevaCategoria() {
    document.getElementById('nueva-categoria-nombre').value = '';
    document.getElementById('nueva-categoria-error').textContent = '';
    openModal('modal-nueva-categoria');
  }

  async function guardarNuevaCategoria() {
    const errEl = document.getElementById('nueva-categoria-error');
    errEl.textContent = '';
    const nombre = document.getElementById('nueva-categoria-nombre').value.trim();
    if (!nombre) { errEl.textContent = 'Escribe un nombre para la categoría.'; return; }
    const todasCategorias = [...CATEGORIAS_GASTO, ...GS.categoriasPersonalizadas];
    if (todasCategorias.some(c => c.toLowerCase() === nombre.toLowerCase())) {
      errEl.textContent = 'Ya existe una categoría con ese nombre.'; return;
    }
    const btn = document.getElementById('btn-guardar-categoria');
    setBtnLoading('btn-guardar-categoria', true);
    try {
      const { error } = await _sb.from('categorias_gasto_personalizadas')
        .insert({ auth_user_id: GS.userId, nombre });
      if (error) throw error;
      GS.categoriasPersonalizadas.push(nombre);
      populateCategoriaSelects();
      document.getElementById('gasto-categoria').value = nombre; // la deja lista para usar de una vez
      toggleCategoriaEspecial();
      showToast(`Categoría "${nombre}" agregada.`);
      closeModal('modal-nueva-categoria');
    } catch (e) {
      console.error('guardarNuevaCategoria:', e);
      errEl.textContent = 'No se pudo guardar. Intenta de nuevo.';
    } finally {
      setBtnLoading('btn-guardar-categoria', false);
    }
  }

  function populateCategoriaSelects() {
    const todasCategorias = [...CATEGORIAS_GASTO, ...GS.categoriasPersonalizadas];
    ['gasto-categoria','edit-prog-categoria','filtro-categoria','edit-gasto-categoria'].forEach(id => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const valorPrevio = sel.value;
      const isFiltro = id==='filtro-categoria';
      sel.innerHTML = (isFiltro ? '<option value="">Todas las categorías</option>' : '') +
        todasCategorias.map(c=>`<option value="${c}">${c}</option>`).join('');
      if (valorPrevio && todasCategorias.includes(valorPrevio)) sel.value = valorPrevio;
    });
    ['gasto-frecuencia','edit-prog-frecuencia'].forEach(id => {
      const sel = document.getElementById(id);
      if (!sel) return;
      sel.innerHTML = FRECUENCIAS.map(f=>`<option value="${f.v}">${f.l}</option>`).join('');
    });
  }

  /* ===================================================
     INIT
  =================================================== */
  async function initGastos() {
    applyTheme(localStorage.getItem('n360_theme') || 'light');
    const fechaEl = document.getElementById('header-fecha');
    if (fechaEl) fechaEl.textContent = new Date().toLocaleDateString('es-NI',{day:'numeric',month:'long',year:'numeric'});
    populateCategoriaSelects();
    try {
      const { data: { user }, error } = await _sb.auth.getUser();
      if (error || !user) { window.location.href = 'login.html'; return; }
      GS.userId = user.id; GS.userEmail = user.email;
      if (user.email) checkAdminAccess(user.email);
      await loadEmpresaConfig(user.id);
      await cargarCategoriasPersonalizadas();
      const profile = await loadUserProfile(user.id);
      if (profile) renderUserInfo(profile, user.email);
      else {
        document.getElementById('header-name').textContent   = user.email?.split('@')[0]||'Usuario';
        document.getElementById('header-avatar').textContent = (user.email||'U')[0].toUpperCase();
        document.getElementById('header-biz').textContent    = nombreNegocio();
      }
      document.getElementById('loader').classList.add('hidden');
      document.getElementById('app').style.display = 'flex';
      await loadMetodosPago();
      await loadBancosGasto();
      await verificarYEjecutarGastosVencidos();
      await refrescarTodo();
      if (new URLSearchParams(window.location.search).get('action')==='new') openNuevoGasto();

      if (window.Negocio360Tutorial) {
        const pasosGastos = [
          { icono: '💸', titulo: 'Bienvenido a Gastos', texto: 'Aquí registras todo lo que sale de tu negocio -- desde renta y servicios, hasta compras pequeñas del día a día.' },
          { icono: '🏷️', titulo: 'Elige una categoría', texto: 'Cada gasto va en una categoría (renta, servicios, transporte, etc.) para que tus reportes salgan más claros.' },
          { icono: '📊', titulo: 'Se refleja en tu Dashboard', texto: 'Cada gasto que registres se descuenta de tus ganancias reales, visibles al instante en el Dashboard.' },
        ];
        Negocio360Tutorial.verificarYMostrar('gastos', pasosGastos);
        Negocio360Tutorial.agregarBotonAyuda('gastos', pasosGastos);
      }
    } catch(err) {
      console.error('initGastos:', err);
      document.getElementById('loader').classList.add('hidden');
      document.getElementById('app').style.display = 'flex';
    }
  }

  _sb.auth.onAuthStateChange(event => {
    if (event==='SIGNED_OUT') window.location.href = 'login.html';
  });

  /* ===================================================
     EXPONER AL SCOPE GLOBAL (para onclick en HTML)
  =================================================== */
  window.openNuevoGasto          = openNuevoGasto;
  window.saveGasto               = saveGasto;
  window.toggleTipoGasto         = toggleTipoGasto;
  window.toggleCategoriaEspecial = toggleCategoriaEspecial;
  window.toggleCategoriaEspecialEdit = toggleCategoriaEspecialEdit;
  window.setSection              = setSection;
  window.setFiltroGastos         = setFiltroGastos;
  window.setCategoriaFiltro      = setCategoriaFiltro;
  window.buscarGastos            = buscarGastos;
  window.paginaAnterior          = paginaAnterior;
  window.paginaSiguiente         = paginaSiguiente;
  window.openModal               = openModal;
  window.closeModal              = closeModal;
  window.abrirRegistrarPago      = abrirRegistrarPago;
  window.confirmarRegistrarPago  = confirmarRegistrarPago;
  window.editarProgramado        = editarProgramado;
  window.guardarEdicionProgramado= guardarEdicionProgramado;
  window.togglePausarProgramado  = togglePausarProgramado;
  window.confirmarCancelarGasto  = confirmarCancelarGasto;
  window.cancelarGasto           = cancelarGasto;
  window.verDetalleGasto         = verDetalleGasto;
  window.toggleSidebar           = toggleSidebar;
  window.closeMobileSidebar      = closeMobileSidebar;
  window.toggleTheme             = toggleTheme;
  window.navigate                = navigate;
  window.onCambiarMetodoGasto    = onCambiarMetodoGasto;
  window.abrirModalNuevaCategoria = abrirModalNuevaCategoria;
  window.abrirEditarGastoInmediato = abrirEditarGastoInmediato;
  window.guardarEdicionGasto       = guardarEdicionGasto;
  window.guardarNuevaCategoria    = guardarNuevaCategoria;
  window.onToggleIvaGasto        = onToggleIvaGasto;
  // GS vive dentro de este IIFE, pero el modal de moneda de
  // visualizacion esta definido FUERA (al final del archivo) y
  // necesita leer GS.empresaConfig -- sin esto, al abrir el modal
  // lanzaba "GS is not defined" y no pasaba nada al tocar el boton.
  window.GS                      = GS;

  document.addEventListener('DOMContentLoaded', () => {
    initGastos();
    if (window.lucide) lucide.createIcons();
  });

})(); // fin IIFE


/* ============================================================
   MODAL DE MONEDA DE VISUALIZACION -- agregado para que este
   modulo tambien pueda ver todo en otra moneda (nunca toca los
   datos reales, solo como se muestran).
   ============================================================ */
function abrirModalMonedaVis() {
  const oficial = GS.empresaConfig?.moneda || 'NIO';
  document.getElementById('mv-moneda-oficial').textContent = oficial;
  document.getElementById('mv-select-moneda').value = monedaVisualizacionActiva() || '';
  document.getElementById('mv-tasa').value = tasaVisualizacionActiva() || '';
  document.getElementById('mv-error').textContent = '';
  onCambiarSelectMonedaVis();
  document.getElementById('modal-moneda-vis').style.display = 'flex';
}
function onCambiarSelectMonedaVis() {
  const oficial = GS.empresaConfig?.moneda || 'NIO';
  const elegida = document.getElementById('mv-select-moneda').value;
  document.getElementById('mv-wrap-tasa').style.display = (elegida && elegida !== oficial) ? '' : 'none';
}
function guardarMonedaVis() {
  const oficial = GS.empresaConfig?.moneda || 'NIO';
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
    if (GS.empresaConfig || intentos >= 30) {
      clearInterval(intervalo);
      const btn = document.getElementById('btn-moneda-vis-texto');
      if (btn) btn.textContent = monedaParaMostrar(GS.empresaConfig?.moneda);
    }
  }, 100);
});
