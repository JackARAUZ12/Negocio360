/* ============================================================
   ADMIN-BASICO.JS — Panel admin: Plan Básico (US$5)
   - Crear códigos de acceso del plan Básico
   - Ver las cuentas del plan Básico
   - Subir o bajar los usuarios permitidos (cada extra = US$1)
   - Pasar una cuenta al sistema completo
   No toca nada de las demás cuentas.
   ============================================================ */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const aviso = (t, m, tipo) => { try { toast(t, m || '', tipo || 'success'); } catch (_) { alert(t + (m ? '\n' + m : '')); } };
  const BASE = 2;     // usuarios incluidos en el plan (dueño + 1)
  let cargando = false;

  function codigoAzar() {
    const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = '';
    const r = new Uint32Array(6); crypto.getRandomValues(r);
    r.forEach(x => { s += a[x % a.length]; });
    return 'BAS-' + s;
  }

  function marco() {
    const el = document.getElementById('ab-app'); if (!el) return null;
    if (el.dataset.listo) return el;
    el.dataset.listo = '1';
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:18px">
        <div><h2 style="margin:0;font-size:22px">Plan Básico (US$5)</h2>
          <p style="margin:4px 0 0;color:var(--text-secondary,#64748b);font-size:14px">Dashboard, Vender, Inventario, Caja y Reportes. Incluye ${BASE} usuarios (dueño + 1). Cada usuario extra: US$1.</p></div>
        <button class="btn btn-primary" type="button" id="ab-nuevo">+ Crear código Básico</button>
      </div>
      <div id="ab-cod-box" style="display:none;border:1px solid var(--border,#e2e8f0);border-radius:14px;padding:16px;margin-bottom:18px;background:var(--bg-card,#fff)">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;align-items:end">
          <label style="display:grid;gap:4px;font-size:13px;font-weight:600">Código<input class="form-control" id="ab-codigo" maxlength="40"></label>
          <label style="display:grid;gap:4px;font-size:13px;font-weight:600">Para quién (nota)<input class="form-control" id="ab-desc" maxlength="120" placeholder="Ej.: Pulpería de doña Rosa"></label>
          <label style="display:grid;gap:4px;font-size:13px;font-weight:600">Usos<input class="form-control" id="ab-usos" type="number" min="1" max="50" value="1"></label>
          <div style="display:flex;gap:8px"><button class="btn btn-primary" type="button" id="ab-guardar">Guardar código</button><button class="btn btn-secondary" type="button" id="ab-cancelar">Cancelar</button></div>
        </div>
        <p style="margin:10px 0 0;font-size:12.5px;color:var(--text-secondary,#64748b)">Quien se registre con este código entra directo al sistema Básico, con límite de ${BASE} usuarios.</p>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:18px" id="ab-kpis"></div>
      <h3 style="font-size:16px;margin:0 0 8px">Cuentas del plan Básico</h3>
      <div style="overflow-x:auto;border:1px solid var(--border,#e2e8f0);border-radius:14px"><table class="data-table" style="width:100%;min-width:720px"><thead><tr>
        <th>Cliente</th><th>Estado</th><th>Registrado</th><th style="text-align:center">Usuarios en uso</th><th style="text-align:center">Permitidos</th><th style="text-align:right">Cobro mensual</th><th></th></tr></thead>
        <tbody id="ab-cuentas"><tr><td colspan="7" style="padding:20px;text-align:center">Cargando…</td></tr></tbody></table></div>
      <h3 style="font-size:16px;margin:22px 0 8px">Códigos Básico</h3>
      <div style="overflow-x:auto;border:1px solid var(--border,#e2e8f0);border-radius:14px"><table class="data-table" style="width:100%;min-width:560px"><thead><tr><th>Código</th><th>Nota</th><th style="text-align:center">Usos</th><th>Estado</th><th></th></tr></thead>
        <tbody id="ab-codigos"></tbody></table></div>`;
    document.getElementById('ab-nuevo').onclick = () => { document.getElementById('ab-cod-box').style.display = ''; document.getElementById('ab-codigo').value = codigoAzar(); document.getElementById('ab-desc').focus(); };
    document.getElementById('ab-cancelar').onclick = () => { document.getElementById('ab-cod-box').style.display = 'none'; };
    document.getElementById('ab-guardar').onclick = crearCodigo;
    return el;
  }

  async function crearCodigo() {
    const btn = document.getElementById('ab-guardar'); if (btn.disabled) return;
    const codigo = document.getElementById('ab-codigo').value.trim().toUpperCase();
    const desc = document.getElementById('ab-desc').value.trim();
    const usos = Math.max(1, Math.min(50, parseInt(document.getElementById('ab-usos').value, 10) || 1));
    if (!/^[A-Z0-9-]{4,40}$/.test(codigo)) { aviso('Código no válido', 'Usa letras, números y guiones (mínimo 4).', 'warning'); return; }
    btn.disabled = true; const t = btn.textContent; btn.textContent = 'Guardando…';
    try {
      const { error } = await sb.from('codigos_acceso').insert({ codigo, descripcion: desc ? 'Plan Básico · ' + desc : 'Plan Básico', plan: 'basico', activo: true, usos_maximos: usos, usos_actuales: 0 });
      if (error) throw error;
      document.getElementById('ab-cod-box').style.display = 'none';
      try { await navigator.clipboard.writeText(codigo); } catch (_) {}
      aviso('Código Básico creado', codigo + ' (copiado)');
      cargar();
    } catch (e) { aviso(e.code === '23505' ? 'Ese código ya existe' : 'No se pudo crear', e.code === '23505' ? 'Genera otro.' : e.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = t; }
  }

  async function cargar() {
    if (cargando) return; cargando = true;
    try {
      if (!marco()) return;
      const [cu, co] = await Promise.all([
        sb.from('usuarios').select('id, auth_user_id, nombre, apellido, nombre_negocio, email, telefono, estado_cuenta, created_at, limite_perfiles, ultima_conexion').eq('plan', 'basico').order('created_at', { ascending: false }),
        sb.from('codigos_acceso').select('id, codigo, descripcion, activo, usos_maximos, usos_actuales, created_at').eq('plan', 'basico').order('created_at', { ascending: false }).limit(200),
      ]);
      if (cu.error) throw cu.error; if (co.error) throw co.error;
      const cuentas = cu.data || [];
      // usuarios en uso (perfiles activos) por cuenta
      const uso = {};
      try { const { data } = await sb.rpc('admin_basico_uso'); (data || []).forEach(r => { uso[r.auth_user_id] = Math.max(1, r.en_uso || 0); }); } catch (_) {}
      const activas = cuentas.filter(c => (c.estado_cuenta || 'activa') === 'activa');
      const extras = activas.reduce((a, c) => a + Math.max(0, (c.limite_perfiles || BASE) - BASE), 0);
      document.getElementById('ab-kpis').innerHTML = [
        ['Cuentas Básico', cuentas.length], ['Activas', activas.length], ['Usuarios extra', extras], ['Ingreso mensual estimado', 'US$' + (activas.length * 5 + extras)],
      ].map(([t, v]) => `<div style="border:1px solid var(--border,#e2e8f0);border-radius:14px;padding:14px;background:var(--bg-card,#fff)"><div style="font-size:12.5px;color:var(--text-secondary,#64748b);font-weight:600">${t}</div><div style="font-size:22px;font-weight:800;margin-top:4px">${esc(v)}</div></div>`).join('');
      document.getElementById('ab-cuentas').innerHTML = cuentas.map(c => {
        const lim = c.limite_perfiles || BASE, enUso = uso[c.auth_user_id] || 1, ext = Math.max(0, lim - BASE);
        const est = c.estado_cuenta || 'activa';
        return `<tr data-id="${esc(c.id)}"><td><b>${esc(c.nombre_negocio || ((c.nombre || '') + ' ' + (c.apellido || '')).trim() || 'Sin nombre')}</b><br><small style="color:var(--text-secondary,#64748b)">${esc(c.email || '')}${c.telefono ? ' · ' + esc(c.telefono) : ''}</small></td>
          <td><span class="badge ${est === 'activa' ? 'badge-success' : 'badge-danger'}">${esc(est)}</span></td>
          <td>${c.created_at ? new Date(c.created_at).toLocaleDateString('es-NI') : ''}</td>
          <td style="text-align:center">${enUso}</td>
          <td style="text-align:center;white-space:nowrap"><button class="btn btn-secondary btn-sm" type="button" data-menos ${lim <= BASE ? 'disabled' : ''} title="Quitar un usuario extra">−</button> <b style="display:inline-block;min-width:26px">${lim}</b> <button class="btn btn-secondary btn-sm" type="button" data-mas ${lim >= 20 ? 'disabled' : ''} title="Agregar un usuario extra (US$1)">+</button></td>
          <td style="text-align:right">US$${5 + ext}${ext ? `<br><small style="color:var(--text-secondary,#64748b)">5 + ${ext} extra</small>` : ''}</td>
          <td style="text-align:right"><button class="btn btn-secondary btn-sm" type="button" data-completo>Pasar a sistema completo</button></td></tr>`;
      }).join('') || '<tr><td colspan="7" style="padding:20px;text-align:center;color:var(--text-secondary,#64748b)">Todavía no hay cuentas del plan Básico.</td></tr>';
      document.getElementById('ab-cuentas').onclick = e => {
        const tr = e.target.closest('tr[data-id]'); if (!tr) return;
        const c = cuentas.find(x => x.id === tr.dataset.id); if (!c) return;
        if (e.target.closest('[data-mas]')) cambiarLimite(c, (c.limite_perfiles || BASE) + 1, uso[c.auth_user_id] || 1, e.target.closest('button'));
        if (e.target.closest('[data-menos]')) cambiarLimite(c, (c.limite_perfiles || BASE) - 1, uso[c.auth_user_id] || 1, e.target.closest('button'));
        if (e.target.closest('[data-completo]')) pasarCompleto(c, e.target.closest('button'));
      };
      document.getElementById('ab-codigos').innerHTML = (co.data || []).map(k => `<tr><td><b style="font-family:monospace">${esc(k.codigo)}</b></td><td>${esc(k.descripcion || '')}</td><td style="text-align:center">${k.usos_actuales || 0} / ${k.usos_maximos || 1}</td>
        <td><span class="badge ${k.activo && (k.usos_actuales || 0) < (k.usos_maximos || 1) ? 'badge-success' : 'badge-secondary'}">${!k.activo ? 'Desactivado' : (k.usos_actuales || 0) >= (k.usos_maximos || 1) ? 'Usado' : 'Disponible'}</span></td>
        <td style="text-align:right"><button class="btn btn-secondary btn-sm" type="button" data-copiar="${esc(k.codigo)}">Copiar</button></td></tr>`).join('') || '<tr><td colspan="5" style="padding:16px;text-align:center;color:var(--text-secondary,#64748b)">Aún no hay códigos Básico.</td></tr>';
      document.getElementById('ab-codigos').onclick = async e => { const b = e.target.closest('[data-copiar]'); if (!b) return; try { await navigator.clipboard.writeText(b.dataset.copiar); aviso('Copiado', b.dataset.copiar); } catch (_) { prompt('Copia el código:', b.dataset.copiar); } };
    } catch (e) {
      const el = document.getElementById('ab-cuentas'); if (el) el.innerHTML = `<tr><td colspan="7" style="padding:20px;color:#b91c1c">No se pudo cargar: ${esc(e.message)}</td></tr>`;
    } finally { cargando = false; }
  }

  async function cambiarLimite(c, nuevo, enUso, btn) {
    if (nuevo < BASE || nuevo > 20) return;
    if (nuevo < enUso) { aviso('No se puede bajar', `La cuenta tiene ${enUso} usuarios en uso. Pídele que quite uno primero.`, 'warning'); return; }
    const nombre = c.nombre_negocio || c.email;
    const msg = nuevo > (c.limite_perfiles || BASE)
      ? `¿Dar 1 usuario extra a ${nombre}?\n\nQuedará con ${nuevo} usuarios (cobro: US$${5 + nuevo - BASE} al mes).`
      : `¿Quitar 1 usuario extra a ${nombre}?\n\nQuedará con ${nuevo} usuarios (cobro: US$${5 + nuevo - BASE} al mes).`;
    if (!confirm(msg)) return;
    if (btn) btn.disabled = true;
    try {
      const { data, error } = await sb.from('usuarios').update({ limite_perfiles: nuevo }).eq('id', c.id).eq('plan', 'basico').eq('limite_perfiles', c.limite_perfiles || BASE).select('id');
      if (error) throw error;
      if (!data || !data.length) throw new Error('La cuenta cambió mientras tanto. Recarga e intenta de nuevo.');
      aviso('Usuarios actualizados', `${nombre}: ${nuevo} usuarios`);
    } catch (e) { aviso('No se pudo cambiar', e.message, 'error'); }
    cargar();
  }

  async function pasarCompleto(c, btn) {
    const nombre = c.nombre_negocio || c.email;
    if (!confirm(`¿Pasar a ${nombre} al SISTEMA COMPLETO (plan premium)?\n\nConserva todos sus productos, ventas y caja. La próxima vez que entre verá el sistema completo. Su límite de usuarios se pone en 5.`)) return;
    if (btn) btn.disabled = true;
    try {
      const { data, error } = await sb.from('usuarios').update({ plan: 'premium', limite_perfiles: Math.max(5, c.limite_perfiles || 0) }).eq('id', c.id).eq('plan', 'basico').select('id');
      if (error) throw error;
      if (!data || !data.length) throw new Error('No se encontró la cuenta en plan Básico.');
      aviso('Cuenta pasada al sistema completo', nombre);
    } catch (e) { aviso('No se pudo cambiar', e.message, 'error'); }
    cargar();
  }

  window.AdminBasico = { cargar };
})();
