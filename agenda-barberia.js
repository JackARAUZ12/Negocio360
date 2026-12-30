/* ============================================================
   AGENDA-BARBERIA.JS — Negocio360 · herramientas del rubro Barbería
   Solo se activa si la cuenta tiene el rubro (N360Rubro, Negocio/Empresa).
   Para todas las demás cuentas este archivo no hace nada.
     * 💈 Panel "Barberos": comisión por servicio, propinas y pagos.
     * En cada cita: 📲 Recordar por WhatsApp y 💵 Propina (ya cobrada).
     * Primeros pasos: crear los servicios típicos con sus precios.
   El dinero solo se mueve con funciones del servidor (comision_pagar,
   propina_registrar / propina_pagar / propina_anular), con candados.
   ============================================================ */
(function () {
  'use strict';
  const e$ = id => document.getElementById(id);
  const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const din = n => { try { return fmt(Number(n) || 0); } catch (_) { return 'C$ ' + (Number(n) || 0).toFixed(2); } };
  const toast = (t, m, ty) => { try { showToast(ty || 'success', t, m || ''); } catch (_) { alert(t + (m ? '\n' + m : '')); } };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const perfil = () => { try { return JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); } catch (_) { return null; } };
  const esDueno = () => { const p = perfil(); return !p || p.tipo === 'admin'; };
  const quien = () => { const p = perfil(); return (p && p.nombre) || 'Dueño'; };
  const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const msgErr = e => { const m = (e && (e.message || e.details)) || String(e || ''); return /Failed to fetch|NetworkError/i.test(m) ? 'Sin conexión. Revisa tu internet e intenta de nuevo.' : m; };
  let R = null, metodos = null;
  const B = { periodo: 'mes', datos: null };

  function iniciar() {
    if (window.N360Rubro) window.N360Rubro.listo.then(arranque);
    else document.addEventListener('n360-rubro', ev => arranque(ev.detail), { once: true });
  }
  function arranque(rubro) {
    R = rubro;
    if (!R || !(R.tiene('comision_servicio') || R.tiene('propina') || R.tiene('recordatorio_whatsapp'))) return;
    estilos();
    modales();
    engancharCitas();
    const pon = () => { botonBarra(); bannerServicios(); };
    pon();
    new MutationObserver(() => { clearTimeout(pon._t); pon._t = setTimeout(pon, 80); }).observe(document.body, { childList: true, subtree: true });
  }

  function estilos() {
    const st = document.createElement('style');
    st.textContent = `
      .bb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:10px}
      .bb-card{border:1px solid var(--border);border-radius:14px;padding:12px;display:grid;gap:8px;background:var(--bg-surface)}
      .bb-card .bb-top{display:flex;align-items:center;gap:8px}.bb-dot{width:12px;height:12px;border-radius:50%;flex-shrink:0}
      .bb-kpis{display:grid;grid-template-columns:1fr 1fr;gap:6px}.bb-kpis div{background:var(--bg-surface-2);border-radius:10px;padding:8px}
      .bb-kpis small{display:block;font-size:11.5px;color:var(--text-muted)}.bb-kpis b{font-size:15px}
      .bb-fila{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.bb-fila select,.bb-fila input{padding:7px 8px;border:1px solid var(--border);border-radius:8px;background:var(--bg-surface);color:var(--text-primary);font-size:13px}
      .bb-fila input{width:84px}.bb-pend{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:var(--accent-soft)}
      .bb-chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.bb-chips button{padding:7px 12px;border-radius:999px;border:1px solid var(--border);background:var(--bg-surface);font-size:13px;font-weight:600;color:var(--text-secondary)}
      .bb-chips button.act{background:var(--accent);border-color:var(--accent);color:#fff}
      .bb-rap{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.bb-rap button{padding:8px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-surface);font-weight:700}
      .bb-serv{display:grid;gap:6px}.bb-sfila{display:grid;grid-template-columns:22px minmax(0,1fr) 92px;gap:8px;align-items:center}.bb-sfila input{min-width:0}
      .bb-banner{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:12px 14px;border-radius:14px;border:1px dashed var(--accent);background:var(--accent-soft);margin:0 0 12px}
      .bb-serv input[type=checkbox]{width:18px;height:18px;padding:0}.bb-fila select{width:auto;flex:1;min-width:150px}
      #bb-extras{display:contents}`;
    document.head.appendChild(st);
  }
  const marco = (id, titulo, cuerpo, pie, grande) => `
    <div class="modal-overlay" id="${id}" onclick="if(event.target===this)closeModal('${id}')">
      <div class="modal-box ${grande ? 'modal-lg' : 'modal-sm'}" style="${grande ? 'max-width:880px;width:100%' : ''}">
        <div class="modal-header"><span class="modal-title" id="${id}-tit">${titulo}</span>
          <button class="modal-close" onclick="closeModal('${id}')" aria-label="Cerrar"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button></div>
        <div class="modal-body" id="${id}-cuerpo" style="max-height:72vh;overflow:auto">${cuerpo}</div>
        ${pie ? `<div class="modal-footer" id="${id}-pie" style="flex-wrap:wrap;gap:6px">${pie}</div>` : ''}
      </div></div>`;
  function modales() {
    if (e$('bb-panel')) return;
    const d = document.createElement('div');
    d.innerHTML = marco('bb-panel', '💈 ' + h(R.palabra('profesionales', 'Barberos')) + ': comisiones y propinas', '', '', true)
      + marco('bb-propina', '💵 Propina', '', `<button class="btn-ghost" onclick="closeModal('bb-propina')">Cancelar</button><button class="btn-primary" id="bb-prop-ok">Guardar propina</button>`)
      + marco('bb-pagar', 'Pagar', '', `<button class="btn-ghost" onclick="closeModal('bb-pagar')">Cancelar</button><button class="btn-primary" id="bb-pag-ok">Pagar</button>`)
      + marco('bb-servs', '✂️ Tus servicios', '', `<button class="btn-ghost" onclick="closeModal('bb-servs')">Cancelar</button><button class="btn-primary" id="bb-serv-ok">Crear servicios</button>`);
    document.body.append(...d.children);
  }
  async function cargarMetodos() {
    if (metodos) return metodos;
    try {
      const { data } = await R.client.from('metodos_pago').select('id, nombre, activo').eq('auth_user_id', R.uid).order('orden').limit(50);
      metodos = (data || []).filter(m => m.activo !== false);
    } catch (_) { metodos = []; }
    if (!metodos.length) metodos = [{ id: null, nombre: 'Efectivo' }];
    return metodos;
  }
  // abre encima de cualquier otra ventana (la de la cita se crea después que las nuestras)
  const abrir = id => { const el = e$(id); if (el) document.body.appendChild(el); openModal(id); };
  let _negocio = null;
  async function nombreNegocio() {
    if (_negocio) return _negocio;
    try { const { data } = await R.client.from('configuracion_empresa').select('nombre_comercial').eq('auth_user_id', R.uid).maybeSingle(); _negocio = (data && data.nombre_comercial) || ''; } catch (_) { _negocio = ''; }
    return _negocio;
  }
  const opcMetodos = ms => ms.map((m, i) => `<option value="${i}">${h(m.nombre)}</option>`).join('');

  // ---------- botón en la barra de la agenda ----------
  function botonBarra() {
    const barra = document.querySelector('.ac-barra');
    if (!barra || barra.querySelector('#bb-btn-panel') || !(R.tiene('comision_servicio') || R.tiene('propina'))) return;
    const b = document.createElement('button');
    b.className = 'btn-secondary btn-sm'; b.id = 'bb-btn-panel'; b.type = 'button';
    b.textContent = '💈 ' + R.palabra('profesionales', 'Barberos') + ': comisiones y propinas';
    b.onclick = abrirPanel;
    barra.appendChild(b);
  }

  // ---------- primeros pasos: servicios típicos ----------
  let _servChequeado = false, _hayServicios = true;
  async function bannerServicios() {
    if (!esDueno()) return;
    const barra = document.querySelector('.ac-barra'); if (!barra) return;
    if (!_servChequeado) {
      _servChequeado = true;
      try {
        const { count } = await R.client.from('productos').select('id', { count: 'exact', head: true }).eq('auth_user_id', R.uid).eq('tipo', 'servicio').eq('activo', true);
        _hayServicios = (count || 0) > 0;
      } catch (_) { _hayServicios = true; }
    }
    if (_hayServicios || document.getElementById('bb-banner')) return;
    const d = document.createElement('div'); d.id = 'bb-banner'; d.className = 'bb-banner';
    d.innerHTML = `<div><b>✂️ Primer paso: crea tus servicios</b><div style="font-size:13px;color:var(--text-secondary)">Te dejamos los típicos listos; solo revisa los precios.</div></div>
      <button class="btn-primary btn-sm" type="button" id="bb-banner-btn">Crear mis servicios</button>`;
    barra.insertAdjacentElement('beforebegin', d);
    e$('bb-banner-btn').onclick = abrirServicios;
  }
  function abrirServicios() {
    const p = R.principal(); const lista = ((p && p.datos_arranque && p.datos_arranque.servicios) || []).map(s => Object.assign({ id: uuid() }, s));
    e$('bb-servs-cuerpo').innerHTML = `<p style="font-size:13px;color:var(--text-secondary);margin:0 0 8px">Marca los que haces y pon tu precio. Después los puedes cambiar en Productos/Servicios.</p>
      <div class="bb-serv">${lista.map((s, i) => `<div class="bb-sfila" data-i="${i}"><input type="checkbox" checked aria-label="Crear ${h(s.nombre)}">
        <input type="text" maxlength="80" value="${h(s.nombre)}" aria-label="Nombre"><input type="number" inputmode="decimal" min="0" step="any" value="${h(s.precio)}" aria-label="Precio"></div>`).join('')}</div>
      <div id="bb-serv-err" style="color:var(--danger);font-size:13px;margin-top:8px"></div>`;
    const ok = e$('bb-serv-ok'); ok.disabled = false; ok.textContent = 'Crear servicios';
    ok.onclick = async () => {
      if (ok.disabled) return;
      const filas = [...e$('bb-servs-cuerpo').querySelectorAll('.bb-sfila[data-i]')].filter(tr => tr.querySelector('input[type=checkbox]').checked).map(tr => {
        const s = lista[Number(tr.dataset.i)], ins = tr.querySelectorAll('input');
        return { id: s.id, auth_user_id: R.uid, nombre: ins[1].value.trim(), precio: Math.round((Number(String(ins[2].value).replace(',', '.')) || 0) * 100) / 100, costo: 0, tipo: 'servicio', activo: true, tipo_precio: 'fijo', stock_actual: 0 };
      });
      const err = e$('bb-serv-err'); err.textContent = '';
      if (!filas.length) { err.textContent = 'Marca al menos un servicio.'; return; }
      if (filas.some(f => f.nombre.length < 2)) { err.textContent = 'Cada servicio necesita nombre.'; return; }
      if (filas.some(f => !(f.precio > 0))) { err.textContent = 'Pon el precio de cada servicio marcado.'; return; }
      ok.disabled = true; ok.textContent = 'Creando…';
      try {
        const { error } = await R.client.from('productos').upsert(filas, { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw error;
        closeModal('bb-servs'); toast('Servicios creados', `${filas.length} servicio${filas.length === 1 ? '' : 's'} listos para tus citas.`);
        _hayServicios = true; const bn = e$('bb-banner'); if (bn) bn.remove();
        try { if (window.N360Citas && N360Citas._C) N360Citas._C.cargado = false; } catch (_) {}
      } catch (e) { err.textContent = msgErr(e); ok.disabled = false; ok.textContent = 'Crear servicios'; }
    };
    abrir('bb-servs');
  }

  // ---------- panel de barberos ----------
  function rango() {
    const hoy = hoyISO(), d = new Date(hoy + 'T12:00:00');
    if (B.periodo === 'hoy') return [hoy, hoy];
    if (B.periodo === 'semana') { const x = new Date(d); x.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return [x.toISOString().slice(0, 10), hoy]; }
    return [hoy.slice(0, 8) + '01', hoy];
  }
  async function abrirPanel() {
    abrir('bb-panel');
    await pintarPanel(true);
  }
  async function pintarPanel(generar) {
    const cu = e$('bb-panel-cuerpo');
    cu.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-muted)">Cargando…</div>';
    try {
      if (generar && R.tiene('comision_servicio')) await R.client.rpc('comision_generar', { p_desde: null, p_hasta: null });
      const [d1, d2] = rango();
      const { data, error } = await R.client.rpc('barberia_resumen', { p_desde: d1, p_hasta: d2 });
      if (error) throw error;
      B.datos = data || { profesionales: [] };
    } catch (e) { cu.innerHTML = `<div style="color:var(--danger);padding:12px">${h(msgErr(e))}</div>`; return; }
    const P = (B.datos.profesionales || []).filter(p => p.activo || Number(p.comision_pendiente) > 0 || Number(p.propinas_pendiente) > 0);
    const dueno = esDueno(), plural = R.palabra('profesionales', 'Barberos');
    const per = [['hoy', 'Hoy'], ['semana', 'Esta semana'], ['mes', 'Este mes']];
    cu.innerHTML = `<div class="bb-chips">${per.map(([k, t]) => `<button type="button" data-per="${k}" class="${B.periodo === k ? 'act' : ''}">${t}</button>`).join('')}</div>
      ${!P.length ? `<p>Todavía no tienes ${h(plural.toLowerCase())}. Agrégalos con <b>👥 Profesionales</b> en la agenda.</p>` : `<div class="bb-grid">${P.map(p => `
        <div class="bb-card" data-prof="${h(p.id)}">
          <div class="bb-top"><span class="bb-dot" style="background:${h(p.color || '#a855f7')}"></span><b style="font-size:15px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${h(p.nombre)}</b></div>
          <div class="bb-kpis"><div><small>Servicios cobrados</small><b>${Number(p.servicios) || 0}</b></div><div><small>Vendió</small><b>${din(p.vendido)}</b></div></div>
          ${R.tiene('comision_servicio') ? `<div class="bb-fila"><small style="width:100%;color:var(--text-muted)">Comisión por servicio</small>
            <select data-base ${dueno ? '' : 'disabled'} aria-label="Tipo de comisión"><option value="servicio" ${p.comision_activa && p.base === 'servicio' ? 'selected' : ''}>% del servicio</option>
              <option value="servicio_fijo" ${p.comision_activa && p.base === 'servicio_fijo' ? 'selected' : ''}>Monto fijo por servicio</option><option value="ninguna" ${!p.comision_activa ? 'selected' : ''}>Sin comisión</option></select>
            <input data-valor type="number" min="0" step="any" value="${p.comision_activa ? h(Number(p.valor)) : ''}" placeholder="${p.base === 'servicio_fijo' ? 'C$' : '%'}" ${dueno ? '' : 'disabled'} aria-label="Valor de la comisión">
            ${dueno ? '<button class="btn-secondary btn-sm" type="button" data-guardar>Guardar</button>' : ''}</div>
            <div class="bb-pend"><span>Comisión por pagar<br><b>${din(p.comision_pendiente)}</b></span>${dueno && Number(p.comision_pendiente) > 0 ? `<button class="btn-primary btn-sm" type="button" data-pagar="comision">Pagar</button>` : ''}</div>` : ''}
          ${R.tiene('propina') ? `<div class="bb-pend"><span>Propinas por entregar<br><b>${din(p.propinas_pendiente)}</b></span>${dueno && Number(p.propinas_pendiente) > 0 ? `<button class="btn-primary btn-sm" type="button" data-pagar="propina">Entregar</button>` : ''}</div>` : ''}
        </div>`).join('')}</div>`}
      <p style="font-size:12.5px;color:var(--text-muted);margin:12px 0 0">La comisión se calcula sola de cada servicio <b>cobrado</b>, desde el día en que la configuras (no hacia atrás). Si se anula la venta, su comisión se anula. Las propinas son del ${h(R.palabra('profesional', 'barbero').toLowerCase())}: entran a Caja como propina, no como venta.</p>`;
    cu.querySelectorAll('[data-per]').forEach(b => b.onclick = () => { B.periodo = b.dataset.per; pintarPanel(false); });
    cu.querySelectorAll('[data-guardar]').forEach(b => b.onclick = () => guardarComision(b));
    cu.querySelectorAll('[data-pagar]').forEach(b => b.onclick = () => pagar(b.closest('[data-prof]').dataset.prof, b.dataset.pagar));
  }
  async function guardarComision(b) {
    const card = b.closest('[data-prof]'), base = card.querySelector('[data-base]').value, valor = Number(String(card.querySelector('[data-valor]').value).replace(',', '.'));
    if (base !== 'ninguna' && !(valor >= 0)) { toast('Escribe el valor de la comisión', '', 'error'); return; }
    if (base === 'servicio' && valor > 100) { toast('El porcentaje no puede pasar de 100', '', 'error'); return; }
    b.disabled = true; b.textContent = 'Guardando…';
    try {
      const { error } = await R.client.rpc('barberia_comision_config', { p_profesional_id: card.dataset.prof, p_base: base, p_valor: base === 'ninguna' ? 0 : valor });
      if (error) throw error;
      toast('Comisión guardada', base === 'ninguna' ? 'Sin comisión' : 'Aplica a los servicios que se cobren desde hoy.');
      await pintarPanel(true);
    } catch (e) { toast('No se pudo guardar', msgErr(e), 'error'); b.disabled = false; b.textContent = 'Guardar'; }
  }
  async function pagar(profId, tipo) {
    const p = (B.datos.profesionales || []).find(x => x.id === profId); if (!p) return;
    const ms = await cargarMetodos();
    const monto = tipo === 'comision' ? p.comision_pendiente : p.propinas_pendiente;
    const ids = tipo === 'comision' ? p.comision_ids : p.propina_ids;
    e$('bb-pagar-tit').textContent = (tipo === 'comision' ? 'Pagar comisión a ' : 'Entregar propinas a ') + p.nombre;
    e$('bb-pagar-cuerpo').innerHTML = `<div style="font-size:28px;font-weight:800;margin-bottom:6px">${din(monto)}</div>
      <div style="font-size:13px;color:var(--text-secondary);margin-bottom:12px">${ids.length} ${tipo === 'comision' ? 'servicio' + (ids.length === 1 ? '' : 's') : 'propina' + (ids.length === 1 ? '' : 's')} pendiente${ids.length === 1 ? '' : 's'}. El dinero sale de Caja.</div>
      <div class="form-group"><label>¿De dónde sale el dinero?</label><select id="bb-pag-met" class="form-control">${opcMetodos(ms)}</select></div>
      <div id="bb-pag-err" style="color:var(--danger);font-size:13px"></div>`;
    const ok = e$('bb-pag-ok'); ok.disabled = false; ok.textContent = tipo === 'comision' ? 'Pagar ' + din(monto) : 'Entregar ' + din(monto);
    ok.onclick = async () => {
      if (ok.disabled) return;
      const m = ms[Number(e$('bb-pag-met').value) || 0];
      ok.disabled = true; ok.textContent = 'Pagando…';
      try {
        let r;
        if (tipo === 'comision') {
          r = await R.client.rpc('comision_pagar', { p_beneficiario_id: p.beneficiario_id, p_mov_ids: ids, p: { metodo_pago_id: m.id, metodo_pago_nombre: m.nombre, por: quien() } });
          if (r.error) throw r.error;
          if (!r.data || !r.data.ok) throw new Error(r.data && r.data.motivo === 'cambiaron' ? 'Las comisiones cambiaron. Recarga e intenta de nuevo.' : 'No se pudo pagar.');
        } else {
          r = await R.client.rpc('propina_pagar', { p_profesional_id: p.id, p_ids: ids, p_metodo_pago_id: m.id, p_metodo_nombre: m.nombre });
          if (r.error) throw r.error;
        }
        closeModal('bb-pagar'); toast(tipo === 'comision' ? 'Comisión pagada' : 'Propinas entregadas', `${p.nombre}: ${din(monto)}`);
        await pintarPanel(false);
      } catch (e) { e$('bb-pag-err').textContent = msgErr(e); ok.disabled = false; ok.textContent = 'Reintentar'; }
    };
    abrir('bb-pagar');
  }

  // ---------- en cada cita: recordar y propina ----------
  function engancharCitas() {
    const N = window.N360Citas; if (!N || N.__bb) return;
    N.__bb = true;
    const abrir = N.abrirCita, nueva = N.nuevaCita;
    N.abrirCita = async function (id) { quitarExtras(); const r = await abrir.apply(this, arguments); try { await extrasCita(id); } catch (e) { console.warn('barbería cita:', e); } return r; };
    N.nuevaCita = async function () { quitarExtras(); return nueva.apply(this, arguments); };
  }
  function quitarExtras() { document.querySelectorAll('.bb-extra').forEach(x => x.remove()); }
  async function extrasCita(id) {
    const ref = e$('ct-btn-cobrar'); if (!ref) return;
    const { data: c } = await R.client.from('agenda_citas').select('id, fecha, cliente_nombre, cliente_telefono, estado, venta_id, agenda_citas_servicios(servicio_nombre, hora_inicio, profesional_id, orden)').eq('id', id).eq('auth_user_id', R.uid).maybeSingle();
    if (!c) return;
    quitarExtras();
    const servs = (c.agenda_citas_servicios || []).slice().sort((a, b) => (a.orden || 0) - (b.orden || 0));
    let venta = null;
    if (c.venta_id) { const { data: v } = await R.client.from('ventas').select('estado').eq('id', c.venta_id).maybeSingle(); venta = v; }
    if (R.tiene('recordatorio_whatsapp') && c.estado !== 'cancelada' && !c.venta_id) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn-secondary bb-extra'; b.textContent = '📲 Recordar por WhatsApp';
      b.onclick = () => recordar(c, servs);
      ref.insertAdjacentElement('beforebegin', b);
    }
    if (R.tiene('propina') && venta && venta.estado === 'completada') {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn-secondary bb-extra'; b.textContent = '💵 Propina';
      b.onclick = () => abrirPropina(c, servs);
      ref.insertAdjacentElement('beforebegin', b);
    }
  }
  function telWa(t) {
    let d = String(t || '').replace(/\D/g, '');
    if (d.length === 8) d = '505' + d;
    return d.length >= 8 ? d : '';
  }
  async function recordar(c, servs) {
    let tel = telWa(c.cliente_telefono);
    if (!tel) {
      const t = prompt('Escribe el WhatsApp del cliente (ej.: 8888 8888):', '');
      tel = telWa(t); if (!tel) { if (t !== null) toast('Número no válido', 'Escribe 8 dígitos o el número con código de país.', 'error'); return; }
    }
    let profs = [];
    try { const { data } = await R.client.from('agenda_profesionales').select('id, nombre').eq('auth_user_id', R.uid); profs = data || []; } catch (_) {}
    const nom = id => (profs.find(p => p.id === id) || {}).nombre;
    const s0 = servs[0] || {};
    const fecha = new Date(c.fecha + 'T12:00:00').toLocaleDateString('es-NI', { weekday: 'long', day: 'numeric', month: 'long' });
    const negocio = (await nombreNegocio()) || 'nuestro negocio';
    const msg = `Hola ${c.cliente_nombre || ''} 👋, te recordamos tu cita en ${negocio} el ${fecha}${s0.hora_inicio ? ' a las ' + String(s0.hora_inicio).slice(0, 5) : ''}${nom(s0.profesional_id) ? ' con ' + nom(s0.profesional_id) : ''}.` +
      (servs.length ? `\nServicio: ${servs.map(s => s.servicio_nombre).filter(Boolean).join(', ')}.` : '') + '\n¡Te esperamos! 💈';
    window.open('https://wa.me/' + tel + '?text=' + encodeURIComponent(msg), '_blank', 'noopener');
  }
  async function abrirPropina(c, servs) {
    const ms = await cargarMetodos();
    let profs = [];
    try { const { data } = await R.client.from('agenda_profesionales').select('id, nombre, activo').eq('auth_user_id', R.uid).order('orden'); profs = data || []; } catch (_) {}
    const enCita = [...new Set(servs.map(s => s.profesional_id).filter(Boolean))];
    const opciones = profs.filter(p => p.activo || enCita.includes(p.id)).sort((a, b) => (enCita.includes(b.id) ? 1 : 0) - (enCita.includes(a.id) ? 1 : 0));
    let ya = [];
    try { const { data } = await R.client.from('propinas').select('id, monto, estado, profesional_id, metodo_pago_nombre').eq('auth_user_id', R.uid).eq('cita_id', c.id).neq('estado', 'anulada'); ya = data || []; } catch (_) {}
    const clave = uuid();
    e$('bb-propina-tit').textContent = '💵 Propina · ' + (c.cliente_nombre || 'Cliente');
    e$('bb-propina-cuerpo').innerHTML = `
      ${ya.length ? `<div style="margin-bottom:10px;font-size:13px">${ya.map(t => `<div class="bb-pend" style="margin-bottom:6px"><span>${h((profs.find(p => p.id === t.profesional_id) || {}).nombre || '')} · <b>${din(t.monto)}</b> · ${h(t.metodo_pago_nombre)}${t.estado === 'pagada' ? ' · entregada' : ''}</span>${t.estado === 'pendiente' ? `<button type="button" class="btn-ghost btn-sm" data-anular="${h(t.id)}" style="color:var(--danger)">Anular</button>` : ''}</div>`).join('')}</div>` : ''}
      ${!opciones.length ? '<p>Primero agrega a tus barberos en 👥 Profesionales.</p>' : `
      <div class="form-group"><label>¿Para quién?</label><select id="bb-prop-prof" class="form-control">${opciones.map(p => `<option value="${h(p.id)}">${h(p.nombre)}</option>`).join('')}</select></div>
      <div class="form-group"><label>Monto</label><input id="bb-prop-monto" class="form-control" type="number" inputmode="decimal" min="0" step="any" placeholder="0">
        <div class="bb-rap">${[20, 50, 100].map(v => `<button type="button" data-rap="${v}">${din(v)}</button>`).join('')}</div></div>
      <div class="form-group"><label>¿Cómo la dio?</label><select id="bb-prop-met" class="form-control">${opcMetodos(ms)}</select></div>`}
      <p style="font-size:12.5px;color:var(--text-muted);margin:4px 0 0">La propina entra a Caja como propina (no es venta) y queda pendiente de entregar al barbero.</p>
      <div id="bb-prop-err" style="color:var(--danger);font-size:13px;margin-top:6px"></div>`;
    const cu = e$('bb-propina-cuerpo');
    cu.querySelectorAll('[data-rap]').forEach(b => b.onclick = () => { e$('bb-prop-monto').value = b.dataset.rap; e$('bb-prop-err').textContent = ''; });
    cu.querySelectorAll('[data-anular]').forEach(b => b.onclick = async () => {
      if (!confirm('¿Anular esta propina? Su ingreso en Caja también se anula.')) return;
      b.disabled = true;
      try { const { error } = await R.client.rpc('propina_anular', { p_id: b.dataset.anular }); if (error) throw error; toast('Propina anulada'); closeModal('bb-propina'); }
      catch (e) { toast('No se pudo anular', msgErr(e), 'error'); b.disabled = false; }
    });
    const ok = e$('bb-prop-ok'); ok.disabled = !opciones.length; ok.textContent = 'Guardar propina';
    ok.onclick = async () => {
      if (ok.disabled) return;
      const err = e$('bb-prop-err'); err.textContent = '';
      const monto = Number(String(e$('bb-prop-monto').value).replace(',', '.'));
      if (!(monto > 0)) { err.textContent = 'Escribe el monto de la propina.'; return; }
      if (monto > 100000) { err.textContent = 'El monto es demasiado alto.'; return; }
      const m = ms[Number(e$('bb-prop-met').value) || 0];
      ok.disabled = true; ok.textContent = 'Guardando…';
      try {
        const { error } = await R.client.rpc('propina_registrar', { p_clave: clave, p_cita_id: c.id, p_profesional_id: e$('bb-prop-prof').value, p_monto: monto, p_metodo_pago_id: m.id, p_metodo_nombre: m.nombre, p_por: quien() });
        if (error) throw error;
        closeModal('bb-propina'); toast('Propina guardada', din(monto));
      } catch (e) { err.textContent = msgErr(e); ok.disabled = false; ok.textContent = 'Reintentar'; }
    };
    abrir('bb-propina');
    setTimeout(() => { const i = e$('bb-prop-monto'); if (i) i.focus(); }, 50);
  }

  window.N360Barberia = { abrirPanel, abrirServicios };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
