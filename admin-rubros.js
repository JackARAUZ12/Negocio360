/* ============================================================
   ADMIN-RUBROS.JS — Panel admin: Rubros (perfiles de rubro)
   - Ver y editar la ficha de cada rubro: qué planes lo usan,
     qué interruptores enciende y cuál es su módulo principal.
   - Bitácora de cambios de rubros por cuenta, con Deshacer.
   Editar una ficha NO cambia ninguna cuenta: solo aplica a las
   cuentas que elijan ese rubro de ahí en adelante.
   Todo pasa por admin_rubros_listar / admin_rubro_guardar /
   rubro_deshacer (solo administradores).
   ============================================================ */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const aviso = (t, m, tipo) => { try { toast(t, m || '', tipo || 'success'); } catch (_) { alert(t + (m ? '\n' + m : '')); } };
  const caja = 'border:1px solid var(--border,#e2e8f0);border-radius:14px;background:var(--bg-card,#fff)';
  const gris = 'color:var(--text-secondary,#64748b)';
  const NOMBRES = {
    maneja_cxc: 'Cuentas por cobrar', maneja_cxp: 'Cuentas por pagar', maneja_descuentos: 'Descuentos', maneja_iva: 'IVA',
    maneja_lotes_vencimiento: 'Lotes y vencimientos', maneja_presentaciones: 'Presentaciones', usa_anticipo_pedidos: 'Anticipo en pedidos',
    usa_ciclo_produccion_pedidos: 'Producción por pedido', usa_convenios: 'Convenios', usa_farmacia_fase2: 'Farmacia avanzada (recetas)',
    usa_inventario_imagenes: 'Fotos en inventario', usa_modelo_producto: 'Modelo de producto', usa_negocios_vinculados: 'Mis Negocios',
    usa_numero_serie: 'Número de serie', usa_orden_auto_al_aprobar: 'Orden al aprobar', usa_puntos: 'Puntos de cliente',
    usa_reserva_producto_terminado: 'Reserva de producto terminado', usa_stock_minimo_produccion: 'Mínimo en producción', usa_vendedores: 'Vendedores',
    usa_modulo_agro: 'Agroservicio', usa_modulo_agua: 'Agua potable', usa_modulo_certificados: 'Certificados', usa_modulo_clinica: 'Clínica',
    usa_modulo_comisiones: 'Comisiones', usa_modulo_cotizaciones: 'Cotizaciones', usa_modulo_diseno: 'Diseño / imprenta', usa_modulo_farmacia: 'Farmacia',
    usa_modulo_fiados: 'Fiados', usa_modulo_heladeria: 'Heladería', usa_modulo_hotel: 'Hotel', usa_modulo_insumos: 'Insumos médicos',
    usa_modulo_mensajeria: 'Mensajería', usa_modulo_microfinanciera: 'Microfinanciera', usa_modulo_panaderia: 'Panadería', usa_modulo_recepcion: 'Recepción',
    usa_modulo_restaurante: 'Restaurante', usa_modulo_taller: 'Taller', usa_modulo_transporte: 'Transporte', usa_modulo_veterinaria: 'Veterinaria',
  };
  const nombreFlag = f => NOMBRES[f] || String(f).replace(/^(usa_modulo_|usa_|maneja_)/, '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  const WEB = { '': 'Sin página', catalogo: 'Catálogo y cotizar', cita: 'Reservar cita', estadia: 'Reservar estadía', pedido: 'Pedido', inscripcion: 'Inscripción', consulta: 'Consulta' };
  let datos = null, cargando = false;

  function marco() {
    const el = document.getElementById('ar-app'); if (!el) return null;
    if (el.dataset.listo) return el;
    el.dataset.listo = '1';
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:16px">
        <div><h2 style="margin:0;font-size:22px">Rubros</h2>
          <p style="margin:4px 0 0;${gris};font-size:14px;max-width:720px">Cada rubro dice qué módulos y funciones necesita un tipo de negocio. Se usa en los planes Negocio y Empresa. Cambiar una ficha no toca ninguna cuenta: aplica a quien elija ese rubro desde ahora.</p></div>
        <button class="btn btn-primary" type="button" id="ar-nuevo">+ Nuevo rubro</button>
      </div>
      <div id="ar-kpis" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:16px"></div>
      <div id="ar-editor" style="display:none;${caja};padding:16px;margin-bottom:18px"></div>
      <div id="ar-lista" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr));gap:12px"></div>
      <h3 style="font-size:16px;margin:24px 0 8px">Rubros de cada cuenta (Negocio y Empresa)</h3>
      <div style="overflow-x:auto;${caja}"><table class="data-table" style="width:100%;min-width:680px"><thead><tr>
        <th>Cuenta</th><th>Plan</th><th>Rubros</th><th></th></tr></thead><tbody id="ar-cuentas"></tbody></table></div>
      <div id="ar-cuenta-editor" style="display:none;${caja};padding:16px;margin-top:12px"></div>
      <p style="font-size:12.5px;${gris};margin:8px 0 0">Las cuentas Clásico, Catálogo360 y Base no usan rubros y no aparecen aquí.</p>
      <h3 style="font-size:16px;margin:24px 0 8px">Cambios de rubros en cuentas</h3>
      <div style="overflow-x:auto;${caja}"><table class="data-table" style="width:100%;min-width:760px"><thead><tr>
        <th>Fecha</th><th>Cuenta</th><th>Rubros</th><th>Interruptores que cambiaron</th><th>Por</th><th></th></tr></thead>
        <tbody id="ar-bitacora"></tbody></table></div>
      <p style="font-size:12.5px;${gris};margin:8px 0 0">Deshacer devuelve la cuenta a como estaba antes de ese cambio. Solo se puede deshacer el más reciente de cada cuenta.</p>`;
    el.querySelector('#ar-nuevo').onclick = () => editor(null);
    el.querySelector('#ar-lista').onclick = e => { const b = e.target.closest('[data-editar]'); if (b) editor(datos.rubros.find(r => r.clave === b.dataset.editar)); };
    el.querySelector('#ar-cuentas').onclick = e => { const b = e.target.closest('[data-cuenta]'); if (b) editorCuenta(datos.cuentas.find(c => c.auth_user_id === b.dataset.cuenta)); };
    el.querySelector('#ar-bitacora').onclick = e => { const b = e.target.closest('[data-deshacer]'); if (b) deshacer(Number(b.dataset.deshacer), b); };
    return el;
  }

  async function cargar() {
    const el = marco(); if (!el || cargando) return;
    cargando = true;
    try {
      const { data, error } = await sb.rpc('admin_rubros_listar');
      if (error) throw error;
      datos = data || { rubros: [], flags_validos: [], bitacora: [] };
      pintar();
    } catch (e) {
      el.querySelector('#ar-lista').innerHTML = `<div style="${caja};padding:16px;color:#b91c1c">No se pudo cargar: ${esc(e.message || e)}</div>`;
    } finally { cargando = false; }
  }

  function pintar() {
    const R = datos.rubros || [], B = datos.bitacora || [];
    const kpi = (t, v, s) => `<div style="${caja};padding:14px"><div style="font-size:12.5px;${gris};font-weight:600">${t}</div><div style="font-size:26px;font-weight:800;margin-top:2px">${v}</div>${s ? `<div style="font-size:12px;${gris}">${s}</div>` : ''}</div>`;
    document.getElementById('ar-kpis').innerHTML =
      kpi('Rubros activos', R.filter(r => r.activo).length, `${R.length} fichas en total`) +
      kpi('Cuentas en el motor', R.reduce((a, r) => a + Number(r.cuentas || 0), 0), 'Negocio y Empresa') +
      kpi('Cambios registrados', B.length, 'últimos 50');
    document.getElementById('ar-lista').innerHTML = R.map(r => {
      const FUN = { comision_servicio: 'Comisión por servicio', propina: 'Propinas', recordatorio_whatsapp: 'Recordatorio por WhatsApp' };
      const extra = (r.modulos || []).map(m => `<span style="display:inline-block;padding:3px 8px;border-radius:999px;font-size:12px;margin:2px 4px 2px 0;background:#dcfce7;color:#166534;font-weight:600">📅 ${esc(m === 'agenda' ? 'Agenda' : m)}</span>`).join('')
        + (r.funciones || []).map(f => `<span style="display:inline-block;padding:3px 8px;border-radius:999px;font-size:12px;margin:2px 4px 2px 0;background:#fef3c7;color:#92400e">✨ ${esc(FUN[f] || f)}</span>`).join('');
      const chips = extra + (r.flags || []).map(f => `<span style="display:inline-block;padding:3px 8px;border-radius:999px;font-size:12px;margin:2px 4px 2px 0;background:${f === r.flag_principal ? '#dbeafe' : 'var(--bg-secondary,#f1f5f9)'};${f === r.flag_principal ? 'color:#1d4ed8;font-weight:700' : ''}">${esc(nombreFlag(f))}</span>`).join('');
      const planes = (r.planes || []).map(p => `<span style="font-size:11.5px;font-weight:700;padding:2px 7px;border-radius:6px;background:${p === 'empresa' ? '#0f172a' : '#e2e8f0'};color:${p === 'empresa' ? '#fff' : '#0f172a'};margin-right:4px">${p === 'empresa' ? 'Empresa' : 'Negocio'}</span>`).join('') || `<span style="font-size:12px;color:#b91c1c">Ningún plan</span>`;
      return `<div style="${caja};padding:14px;display:grid;gap:8px;${r.activo ? '' : 'opacity:.55'}">
        <div style="display:flex;gap:10px;align-items:center"><div style="font-size:28px;line-height:1">${esc(r.icono)}</div>
          <div style="flex:1;min-width:0"><b style="font-size:15.5px">${esc(r.nombre)}</b>${r.activo ? '' : ' <span style="font-size:11.5px;color:#b91c1c">(apagado)</span>'}<div style="font-size:12.5px;${gris}">${esc(r.descripcion)}</div></div>
          <button class="btn btn-secondary" type="button" data-editar="${esc(r.clave)}" style="padding:6px 12px">Editar</button></div>
        <div>${planes}</div>
        <div>${chips || `<span style="font-size:12.5px;${gris}">${r.clave === 'general' ? 'No enciende nada: es el sistema tal como está.' : 'Sin interruptores.'}</span>`}</div>
        <div style="font-size:12px;${gris};display:flex;gap:12px;flex-wrap:wrap"><span>🌐 ${esc(WEB[r.web_modo || ''] || r.web_modo)}</span><span>Con el módulo hoy: <b>${Number(r.cuentas_hoy || 0)}</b></span><span>En el motor: <b>${Number(r.cuentas || 0)}</b></span></div>
      </div>`;
    }).join('') || `<div style="${caja};padding:16px">No hay rubros.</div>`;
    const nombreR = k => { const r = (datos.rubros || []).find(x => x.clave === k); return r ? r.icono + ' ' + r.nombre : k; };
    document.getElementById('ar-cuentas').innerHTML = (datos.cuentas || []).map(c => {
      const rs = (c.rubros || []).length ? c.rubros.map(x => esc(nombreR(x.rubro)) + (x.principal && c.rubros.length > 1 ? ' ★' : '')).join(', ')
        : (c.deducidos || []).length ? `<span style="${gris}">Sin inscribir · hoy tiene: ${esc(c.deducidos.map(nombreR).join(', '))}</span>` : `<span style="${gris}">General</span>`;
      return `<tr><td><b>${esc(c.nombre)}</b></td><td>${c.plan === 'empresa' ? 'Empresa' : 'Negocio'}</td><td style="font-size:13.5px">${rs}</td>
        <td><button class="btn btn-secondary" type="button" data-cuenta="${esc(c.auth_user_id)}" style="padding:5px 10px">Cambiar</button></td></tr>`;
    }).join('') || `<tr><td colspan="4" style="padding:18px;text-align:center;${gris}">No hay cuentas Negocio ni Empresa.</td></tr>`;
    const ultimoDe = {}; B.forEach(b => { if (!b.deshecho_en && !(b.auth_user_id in ultimoDe)) ultimoDe[b.auth_user_id] = b.id; });
    const lista = j => (j || []).map(x => x.rubro + (x.principal ? ' ★' : '')).join(', ') || 'General';
    document.getElementById('ar-bitacora').innerHTML = B.map(b => {
      const cambios = Object.keys(b.flags_despues || {}).map(f => `${b.flags_despues[f] ? '✅' : '⛔'} ${esc(nombreFlag(f))}`).join('<br>') || `<span style="${gris}">Ninguno</span>`;
      const puede = !b.deshecho_en && ultimoDe[b.auth_user_id] === b.id;
      return `<tr><td style="white-space:nowrap">${esc(new Date(b.hecho_en).toLocaleString('es-NI', { dateStyle: 'short', timeStyle: 'short' }))}</td>
        <td><code style="font-size:12px">${esc(String(b.auth_user_id).slice(0, 8))}</code></td>
        <td style="font-size:13px">${esc(lista(b.rubros_antes))} → <b>${esc(lista(b.rubros_despues))}</b></td>
        <td style="font-size:13px">${cambios}</td><td style="font-size:13px">${esc(b.hecho_por || '')}</td>
        <td>${b.deshecho_en ? `<span style="font-size:12px;${gris}">Deshecho</span>` : puede ? `<button class="btn btn-secondary" type="button" data-deshacer="${b.id}" style="padding:5px 10px">Deshacer</button>` : ''}</td></tr>`;
    }).join('') || `<tr><td colspan="6" style="padding:18px;text-align:center;${gris}">Todavía no hay cambios.</td></tr>`;
  }

  function editor(r) {
    const nuevo = !r; r = r || { clave: '', nombre: '', icono: '🧩', descripcion: '', orden: 100, activo: true, planes: ['negocio', 'empresa'], flags: [], flag_principal: null, web_modo: '' };
    const box = document.getElementById('ar-editor'); box.style.display = '';
    const validos = datos.flags_validos || [];
    const modulos = validos.filter(f => f.startsWith('usa_modulo_')), funciones = validos.filter(f => !f.startsWith('usa_modulo_'));
    const casilla = f => `<label style="display:flex;gap:8px;align-items:center;font-size:13.5px;padding:4px 0"><input type="checkbox" data-flag="${esc(f)}" ${(r.flags || []).includes(f) ? 'checked' : ''} ${r.clave === 'general' ? 'disabled' : ''}> ${esc(nombreFlag(f))}</label>`;
    box.innerHTML = `
      <h3 style="margin:0 0 12px;font-size:17px">${nuevo ? 'Nuevo rubro' : 'Editar ' + esc(r.nombre)}</h3>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px">
        <label style="display:grid;gap:4px;font-size:13px;font-weight:600">Clave (sin espacios)<input class="form-control" id="ar-clave" maxlength="40" value="${esc(r.clave)}" ${nuevo ? '' : 'disabled'} placeholder="barberia"></label>
        <label style="display:grid;gap:4px;font-size:13px;font-weight:600">Nombre<input class="form-control" id="ar-nombre" maxlength="60" value="${esc(r.nombre)}" placeholder="Barbería / Salón"></label>
        <label style="display:grid;gap:4px;font-size:13px;font-weight:600">Ícono<input class="form-control" id="ar-icono" maxlength="4" value="${esc(r.icono)}"></label>
        <label style="display:grid;gap:4px;font-size:13px;font-weight:600">Orden<input class="form-control" id="ar-orden" type="number" value="${Number(r.orden) || 100}"></label>
      </div>
      <label style="display:grid;gap:4px;font-size:13px;font-weight:600;margin-top:12px">Descripción corta<input class="form-control" id="ar-desc" maxlength="300" value="${esc(r.descripcion)}"></label>
      <div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:12px;font-size:13.5px">
        <b style="font-size:13px">Planes:</b>
        <label><input type="checkbox" id="ar-p-negocio" ${(r.planes || []).includes('negocio') ? 'checked' : ''}> Negocio (US$10)</label>
        <label><input type="checkbox" id="ar-p-empresa" ${(r.planes || []).includes('empresa') ? 'checked' : ''}> Empresa (US$20)</label>
        <label><input type="checkbox" id="ar-activo" ${r.activo ? 'checked' : ''}> Activo (se puede elegir)</label>
        <label style="display:flex;gap:6px;align-items:center">Página web: <select class="form-control" id="ar-web" style="width:auto">${Object.keys(WEB).map(k => `<option value="${k}" ${(r.web_modo || '') === k ? 'selected' : ''}>${WEB[k]}</option>`).join('')}</select></label>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:14px;margin-top:14px">
        <div style="${caja};padding:12px"><b style="font-size:13.5px">Módulos que enciende</b>${modulos.map(casilla).join('')}</div>
        <div style="${caja};padding:12px"><b style="font-size:13.5px">Funciones que enciende</b>${funciones.map(casilla).join('')}</div>
      </div>
      <label style="display:grid;gap:4px;font-size:13px;font-weight:600;margin-top:12px;max-width:420px">Módulo principal (se apaga si la cuenta quita este rubro)<select class="form-control" id="ar-principal"></select></label>
      <div id="ar-err" style="color:#b91c1c;font-size:13.5px;margin-top:10px"></div>
      <div style="display:flex;gap:8px;margin-top:12px"><button class="btn btn-primary" type="button" id="ar-guardar">Guardar ficha</button><button class="btn btn-secondary" type="button" id="ar-cancelar">Cancelar</button></div>
      <p style="font-size:12.5px;${gris};margin:10px 0 0">Guardar no cambia ninguna cuenta. Las cuentas que ya tienen este rubro conservan lo que tienen.</p>`;
    const pintarPrincipal = () => {
      const marcados = [...box.querySelectorAll('[data-flag]:checked')].map(x => x.dataset.flag);
      const sel = box.querySelector('#ar-principal'), actual = sel.value || r.flag_principal || '';
      sel.innerHTML = '<option value="">— Ninguno —</option>' + marcados.map(f => `<option value="${esc(f)}">${esc(nombreFlag(f))}</option>`).join('');
      sel.value = marcados.includes(actual) ? actual : (marcados.find(f => f.startsWith('usa_modulo_')) || '');
    };
    box.querySelectorAll('[data-flag]').forEach(x => x.onchange = pintarPrincipal);
    pintarPrincipal();
    box.querySelector('#ar-cancelar').onclick = () => { box.style.display = 'none'; box.innerHTML = ''; };
    box.querySelector('#ar-guardar').onclick = async ev => {
      const b = ev.currentTarget; if (b.disabled) return;
      const err = box.querySelector('#ar-err'); err.textContent = '';
      const p = {
        clave: box.querySelector('#ar-clave').value.trim().toLowerCase(), nombre: box.querySelector('#ar-nombre').value.trim(),
        icono: box.querySelector('#ar-icono').value.trim(), descripcion: box.querySelector('#ar-desc').value.trim(),
        orden: Number(box.querySelector('#ar-orden').value) || 100, activo: box.querySelector('#ar-activo').checked,
        planes: ['negocio', 'empresa'].filter(k => box.querySelector('#ar-p-' + k).checked),
        flags: [...box.querySelectorAll('[data-flag]:checked')].map(x => x.dataset.flag),
        flag_principal: box.querySelector('#ar-principal').value || null, web_modo: box.querySelector('#ar-web').value,
      };
      if (!/^[a-z][a-z0-9_]{1,40}$/.test(p.clave)) { err.textContent = 'La clave va en minúsculas y sin espacios (ej.: barberia).'; return; }
      if (p.nombre.length < 2) { err.textContent = 'Escribe el nombre del rubro.'; return; }
      if (!p.planes.length && p.activo) { err.textContent = 'Marca al menos un plan, o apaga el rubro.'; return; }
      if (nuevo && datos.rubros.some(x => x.clave === p.clave)) { err.textContent = 'Ya existe un rubro con esa clave.'; return; }
      b.disabled = true; b.textContent = 'Guardando…';
      try {
        const { error } = await sb.rpc('admin_rubro_guardar', { p });
        if (error) throw error;
        aviso('Ficha guardada', p.nombre);
        box.style.display = 'none'; box.innerHTML = '';
        await cargar();
      } catch (e) { err.textContent = e.message || String(e); b.disabled = false; b.textContent = 'Guardar ficha'; }
    };
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function editorCuenta(c) {
    if (!c) return;
    const box = document.getElementById('ar-cuenta-editor'); box.style.display = '';
    const lim = c.plan === 'empresa' ? 2 : 1;
    const actuales = (c.rubros || []).map(x => x.rubro).concat((c.rubros || []).length ? [] : (c.deducidos || []));
    const disp = (datos.rubros || []).filter(r => r.clave !== 'general' && r.activo && (r.planes || []).includes(c.plan));
    box.innerHTML = `<h3 style="margin:0 0 6px;font-size:16px">Rubros de ${esc(c.nombre)}</h3>
      <p style="font-size:13px;${gris};margin:0 0 10px">Plan ${c.plan === 'empresa' ? 'Empresa' : 'Negocio'}: incluye ${lim} rubro${lim === 1 ? '' : 's'} (más los adicionales que tenga). Sin marcar ninguno = General. Quitar un rubro solo oculta su módulo: no borra datos.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(230px,100%),1fr));gap:6px">${disp.map(r => `<label style="display:flex;gap:8px;align-items:center;font-size:13.5px;padding:6px 8px;border:1px solid var(--border,#e2e8f0);border-radius:10px">
        <input type="checkbox" data-r="${esc(r.clave)}" ${actuales.includes(r.clave) ? 'checked' : ''}> ${esc(r.icono)} ${esc(r.nombre)}</label>`).join('')}</div>
      <label style="display:grid;gap:4px;font-size:13px;font-weight:600;margin-top:10px;max-width:360px">Rubro principal (decide palabras, menú e inicio)<select class="form-control" id="ar-c-principal"></select></label>
      <div id="ar-c-err" style="color:#b91c1c;font-size:13.5px;margin-top:8px"></div>
      <div style="display:flex;gap:8px;margin-top:10px"><button class="btn btn-primary" type="button" id="ar-c-ok">Aplicar</button><button class="btn btn-secondary" type="button" id="ar-c-can">Cancelar</button></div>`;
    const pp = (c.rubros || []).find(x => x.principal);
    const pintarP = () => {
      const m = [...box.querySelectorAll('[data-r]:checked')].map(x => x.dataset.r), sel = box.querySelector('#ar-c-principal'), act = sel.value || (pp && pp.rubro) || '';
      sel.innerHTML = m.length ? m.map(k => `<option value="${esc(k)}">${esc((disp.find(r => r.clave === k) || {}).nombre || k)}</option>`).join('') : '<option value="">General</option>';
      sel.value = m.includes(act) ? act : (m[0] || '');
    };
    box.querySelectorAll('[data-r]').forEach(x => x.onchange = pintarP); pintarP();
    box.querySelector('#ar-c-can').onclick = () => { box.style.display = 'none'; box.innerHTML = ''; };
    box.querySelector('#ar-c-ok').onclick = async ev => {
      const b = ev.currentTarget; if (b.disabled) return;
      const m = [...box.querySelectorAll('[data-r]:checked')].map(x => x.dataset.r), err = box.querySelector('#ar-c-err'); err.textContent = '';
      if (!confirm(`¿Aplicar a ${c.nombre}: ${m.length ? m.join(', ') : 'General'}?\n\nSe encienden los módulos del rubro; lo que se quite solo se oculta (sus datos no se borran). Se puede deshacer desde la bitácora.`)) return;
      b.disabled = true; b.textContent = 'Aplicando…';
      try {
        const { data, error } = await sb.rpc('rubro_aplicar', { p_uid: c.auth_user_id, p_rubros: m, p_principal: box.querySelector('#ar-c-principal').value || null });
        if (error) throw error;
        aviso('Rubros aplicados', `${(data.encendidos || []).length} encendido(s), ${(data.apagados || []).length} ocultado(s)`);
        box.style.display = 'none'; box.innerHTML = '';
        await cargar();
      } catch (e) { err.textContent = e.message || String(e); b.disabled = false; b.textContent = 'Aplicar'; }
    };
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function deshacer(id, b) {
    if (!confirm('¿Deshacer este cambio? La cuenta vuelve a como estaba antes (módulos y funciones). Sus datos no se borran.')) return;
    b.disabled = true; b.textContent = 'Deshaciendo…';
    try {
      const { error } = await sb.rpc('rubro_deshacer', { p_bitacora_id: id });
      if (error) throw error;
      aviso('Cambio deshecho');
      await cargar();
    } catch (e) { aviso('No se pudo deshacer', e.message || String(e), 'error'); b.disabled = false; b.textContent = 'Deshacer'; }
  }

  window.AdminRubros = { cargar, _nombreFlag: nombreFlag };
})();
