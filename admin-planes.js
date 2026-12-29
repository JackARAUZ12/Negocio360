/* ============================================================
   ADMIN-PLANES.JS — Panel admin: Plan Negocio (US$10) y Plan Empresa (US$20)
   - Crear códigos del plan Negocio
   - Ver cada cuenta Negocio: lo que usa y lo que tiene permitido
   - Sumar / quitar adicionales (usuario, bodega, paquete de rubro,
     Catálogo360) con el total del mes calculado por el servidor
   Todo pasa por admin_plan_adicional (solo administradores, con
   control de cambios simultáneos e historial). No toca otras cuentas.
   ============================================================ */
(function () {
  'use strict';
  function crearPanel(P) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const aviso = (t, m, tipo) => { try { toast(t, m || '', tipo || 'success'); } catch (_) { alert(t + (m ? '\n' + m : '')); } };
  const usd = n => 'US$' + (Math.round(Number(n || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const PLAN = P.plan;
  let cargando = false, cuentas = [];

  function codigoAzar() {
    const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = '';
    const r = new Uint32Array(6); crypto.getRandomValues(r); r.forEach(x => { s += a[x % a.length]; });
    return P.prefijo + s;
  }
  const caja = 'border:1px solid var(--border,#e2e8f0);border-radius:14px;background:var(--bg-card,#fff)';
  const gris = 'color:var(--text-secondary,#64748b)';

  function marco() {
    const el = document.getElementById(P.pre + '-app'); if (!el) return null;
    if (el.dataset.listo) return el;
    el.dataset.listo = '1';
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:18px">
        <div><h2 style="margin:0;font-size:22px">${esc(P.titulo)}</h2>
          <p style="margin:4px 0 0;${gris};font-size:14px">${esc(P.desc)}</p></div>
        <button class="btn btn-primary" type="button" id="${P.pre}-nuevo">+ Crear código ${esc(P.nombre)}</button>
      </div>
      <div id="${P.pre}-cod-box" style="display:none;${caja};padding:16px;margin-bottom:18px">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;align-items:end">
          <label style="display:grid;gap:4px;font-size:13px;font-weight:600">Código<input class="form-control" id="${P.pre}-codigo" maxlength="40"></label>
          <label style="display:grid;gap:4px;font-size:13px;font-weight:600">Para quién (nota)<input class="form-control" id="${P.pre}-desc" maxlength="120" placeholder="Ej.: Ferretería El Clavo"></label>
          <label style="display:grid;gap:4px;font-size:13px;font-weight:600">Usos<input class="form-control" id="${P.pre}-usos" type="number" min="1" max="50" value="1"></label>
          <div style="display:flex;gap:8px"><button class="btn btn-primary" type="button" id="${P.pre}-guardar">Guardar código</button><button class="btn btn-secondary" type="button" id="${P.pre}-cancelar">Cancelar</button></div>
        </div>
        <p style="margin:10px 0 0;font-size:12.5px;${gris}">${esc(P.nota)}</p>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:18px" id="${P.pre}-kpis"></div>
      <h3 style="font-size:16px;margin:0 0 8px">Cuentas del plan ${esc(P.nombre)}</h3>
      <div style="overflow-x:auto;${caja}"><table class="data-table" style="width:100%;min-width:1000px"><thead><tr>
        <th>Cliente</th><th>Estado</th><th style="text-align:center">Usuarios</th><th style="text-align:center">Sucursales</th><th style="text-align:center">Bodegas</th><th style="text-align:center">Paquetes de rubro</th><th style="text-align:center">${P.ultima === 'negocio' ? 'Negocios (Mis Negocios)' : 'Catálogo360'}</th><th style="text-align:right">Cobro mensual</th></tr></thead>
        <tbody id="${P.pre}-cuentas"><tr><td colspan="8" style="padding:20px;text-align:center">Cargando…</td></tr></tbody></table></div>
      <p style="font-size:12.5px;${gris};margin:8px 0 0">Los números grandes son lo permitido; debajo, lo que la cuenta usa hoy. No se puede bajar un adicional por debajo de lo que la cuenta ya usa.</p>
      <h3 style="font-size:16px;margin:22px 0 8px">Códigos ${esc(P.nombre)}</h3>
      <div style="overflow-x:auto;${caja}"><table class="data-table" style="width:100%;min-width:560px"><thead><tr><th>Código</th><th>Nota</th><th style="text-align:center">Usos</th><th>Estado</th><th></th></tr></thead>
        <tbody id="${P.pre}-codigos"></tbody></table></div>`;
    document.getElementById(P.pre + '-nuevo').onclick = () => { document.getElementById(P.pre + '-cod-box').style.display = ''; document.getElementById(P.pre + '-codigo').value = codigoAzar(); document.getElementById(P.pre + '-desc').focus(); };
    document.getElementById(P.pre + '-cancelar').onclick = () => { document.getElementById(P.pre + '-cod-box').style.display = 'none'; };
    document.getElementById(P.pre + '-guardar').onclick = crearCodigo;
    document.getElementById(P.pre + '-cuentas').onclick = e => {
      const b = e.target.closest('[data-ad]'); if (!b || b.disabled) return;
      const c = cuentas.find(x => x.auth_user_id === b.dataset.uid); if (!c) return;
      cambiar(c, b.dataset.ad, Number(b.dataset.delta), b);
    };
    document.getElementById(P.pre + '-codigos').onclick = async e => { const b = e.target.closest('[data-copiar]'); if (!b) return; try { await navigator.clipboard.writeText(b.dataset.copiar); aviso('Copiado', b.dataset.copiar); } catch (_) { prompt('Copia el código:', b.dataset.copiar); } };
    return el;
  }

  async function crearCodigo() {
    const btn = document.getElementById(P.pre + '-guardar'); if (btn.disabled) return;
    const codigo = document.getElementById(P.pre + '-codigo').value.trim().toUpperCase();
    const desc = document.getElementById(P.pre + '-desc').value.trim();
    const usos = Math.max(1, Math.min(50, parseInt(document.getElementById(P.pre + '-usos').value, 10) || 1));
    if (!/^[A-Z0-9-]{4,40}$/.test(codigo)) { aviso('Código no válido', 'Usa letras, números y guiones (mínimo 4).', 'warning'); return; }
    btn.disabled = true; const t = btn.textContent; btn.textContent = 'Guardando…';
    try {
      const { error } = await sb.from('codigos_acceso').insert({ codigo, descripcion: desc ? 'Plan ' + P.nombre + ' · ' + desc : 'Plan ' + P.nombre, plan: PLAN, activo: true, usos_maximos: usos, usos_actuales: 0 });
      if (error) throw error;
      document.getElementById(P.pre + '-cod-box').style.display = 'none';
      try { await navigator.clipboard.writeText(codigo); } catch (_) {}
      aviso('Código ' + P.nombre + ' creado', codigo + ' (copiado)');
      cargar();
    } catch (e) { aviso(e.code === '23505' ? 'Ese código ya existe' : 'No se pudo crear', e.code === '23505' ? 'Genera otro.' : e.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = t; }
  }

  // celda con + / − : permitido grande, uso debajo
  function celda(c, tipo, limite, uso, extra) {
    const ad = c.plan_info || {};
    const precio = (ad.precios_adicionales || {})[tipo];
    const max = (ad.maximos_adicionales || {})[tipo];
    const tope = max != null && extra >= Number(max);
    return `<td style="text-align:center;white-space:nowrap">
      <button class="btn btn-secondary btn-sm" type="button" data-ad="${tipo}" data-delta="-1" data-uid="${esc(c.auth_user_id)}" ${extra <= 0 ? 'disabled' : ''} title="Quitar 1 adicional">−</button>
      <b style="display:inline-block;min-width:26px;font-size:16px">${limite}</b>
      <button class="btn btn-secondary btn-sm" type="button" data-ad="${tipo}" data-delta="1" data-uid="${esc(c.auth_user_id)}" ${tope ? 'disabled' : ''} title="${tope ? 'Máximo del plan: ' + max + ' extra' : 'Agregar 1 (' + usd(precio) + '/mes)'}">+</button>
      <div style="font-size:11.5px;${gris}">usa ${uso}${extra > 0 ? ` · ${extra} extra` : ''}${tope ? ' · máximo' : ''}</div></td>`;
  }

  async function cargar() {
    if (cargando) return; cargando = true;
    try {
      if (!marco()) return;
      const [cu, co] = await Promise.all([
        sb.rpc('admin_plan_cuentas', { p_plan: PLAN }),
        sb.from('codigos_acceso').select('id, codigo, descripcion, activo, usos_maximos, usos_actuales, created_at').eq('plan', PLAN).order('created_at', { ascending: false }).limit(200),
      ]);
      if (cu.error) throw cu.error; if (co.error) throw co.error;
      cuentas = cu.data || [];
      const activas = cuentas.filter(c => (c.estado_cuenta || 'activa') === 'activa');
      const ingreso = activas.reduce((a, c) => a + Number((c.plan_info || {}).total_mensual || 0), 0);
      const conExtras = activas.filter(c => Number((c.plan_info || {}).total_mensual || 0) > Number((c.plan_info || {}).precio_base || 0)).length;
      document.getElementById(P.pre + '-kpis').innerHTML = [['Cuentas ' + P.nombre, cuentas.length], ['Activas', activas.length], ['Con adicionales', conExtras], ['Ingreso mensual estimado', usd(ingreso)]]
        .map(([t, v]) => `<div style="${caja};padding:14px"><div style="font-size:12.5px;${gris};font-weight:600">${t}</div><div style="font-size:22px;font-weight:800;margin-top:4px">${esc(v)}</div></div>`).join('');
      document.getElementById(P.pre + '-cuentas').innerHTML = cuentas.map(c => {
        const p = c.plan_info || {}, l = p.limites || {}, u = p.uso || {}, b = p.base || {}, ad = p.adicionales || {};
        const est = c.estado_cuenta || 'activa';
        const tieneCat = Number(ad.catalogo360 || 0) > 0;
        return `<tr><td><b>${esc(c.nombre || 'Sin nombre')}</b><br><small style="${gris}">${esc(c.email || '')}${c.telefono ? ' · ' + esc(c.telefono) : ''}</small></td>
          <td><span class="badge ${est === 'activa' ? 'badge-success' : 'badge-danger'}">${esc(est)}</span></td>
          ${celda(c, 'usuario', l.usuarios || 0, u.usuarios || 0, (l.usuarios || 0) - (b.usuarios || 0))}
          ${celda(c, 'sucursal', l.sucursales || 0, u.sucursales || 0, Number(ad.sucursal || 0))}
          ${celda(c, 'bodega', l.bodegas || 0, u.bodegas || 0, Number(ad.bodega || 0))}
          ${celda(c, 'rubro', l.rubros || 0, u.rubros || 0, Number(ad.rubro || 0))}
          ${P.ultima === 'negocio' ? celda(c, 'negocio', l.negocios || 0, u.negocios || 0, Number(ad.negocio || 0)) : `<td style="text-align:center"><button class="btn btn-sm ${tieneCat ? 'btn-primary' : 'btn-secondary'}" type="button" data-ad="catalogo360" data-delta="${tieneCat ? -1 : 1}" data-uid="${esc(c.auth_user_id)}">${tieneCat ? 'Sí · quitar' : 'Agregar'}</button>
            <div style="font-size:11.5px;${gris}">${usd((p.precios_adicionales || {}).catalogo360)}/mes</div></td>`}
          <td style="text-align:right"><b style="font-size:16px">${usd(p.total_mensual)}</b>${Number(p.total_mensual) > Number(p.precio_base) ? `<br><small style="${gris}">${usd(p.precio_base)} + adicionales</small>` : ''}</td></tr>`;
      }).join('') || `<tr><td colspan="8" style="padding:20px;text-align:center;${gris}">Todavía no hay cuentas del plan ${esc(P.nombre)}.</td></tr>`;
      document.getElementById(P.pre + '-codigos').innerHTML = (co.data || []).map(k => `<tr><td><b style="font-family:monospace">${esc(k.codigo)}</b></td><td>${esc(k.descripcion || '')}</td><td style="text-align:center">${k.usos_actuales || 0} / ${k.usos_maximos || 1}</td>
        <td><span class="badge ${k.activo && (k.usos_actuales || 0) < (k.usos_maximos || 1) ? 'badge-success' : 'badge-secondary'}">${!k.activo ? 'Usado o desactivado' : (k.usos_actuales || 0) >= (k.usos_maximos || 1) ? 'Usado' : 'Disponible'}</span></td>
        <td style="text-align:right"><button class="btn btn-secondary btn-sm" type="button" data-copiar="${esc(k.codigo)}">Copiar</button></td></tr>`).join('') || `<tr><td colspan="5" style="padding:16px;text-align:center;${gris}">Aún no hay códigos ${esc(P.nombre)}.</td></tr>`;
    } catch (e) {
      const el = document.getElementById(P.pre + '-cuentas'); if (el) el.innerHTML = `<tr><td colspan="8" style="padding:20px;color:#b91c1c">No se pudo cargar: ${esc(e.message)}</td></tr>`;
    } finally { cargando = false; }
  }

  async function cambiar(c, tipo, delta, btn) {
    const p = c.plan_info || {}, l = p.limites || {}, b = p.base || {}, ad = p.adicionales || {};
    const actual = tipo === 'usuario' ? (l.usuarios || 0) - (b.usuarios || 0) : Number(ad[tipo] || 0);
    const nuevo = Math.max(0, actual + delta);
    const nombres = { usuario: 'usuario', sucursal: 'sucursal', bodega: 'bodega', rubro: 'paquete de rubro', catalogo360: 'Catálogo360', negocio: 'negocio (Mis Negocios)' };
    const precio = Number((p.precios_adicionales || {})[tipo] || 0);
    const nuevoTotal = Number(p.total_mensual || 0) + (tipo === 'catalogo360' ? (delta > 0 ? precio : -precio) : delta * precio);
    if (!confirm(`${delta > 0 ? 'Agregar' : 'Quitar'} 1 ${nombres[tipo]} a ${c.nombre || c.email}?\n\nCobro mensual: ${usd(p.total_mensual)} → ${usd(nuevoTotal)}`)) return;
    if (btn) btn.disabled = true;
    try {
      const { error } = await sb.rpc('admin_plan_adicional', { p_uid: c.auth_user_id, p_tipo: tipo, p_cantidad: nuevo, p_esperado: actual });
      if (error) throw error;
      aviso('Plan actualizado', `${c.nombre || c.email}: ${usd(nuevoTotal)} al mes`);
    } catch (e) { aviso('No se pudo cambiar', e.message, 'error'); }
    cargar();
  }

  return { cargar };
  }

  window.AdminPlanes = crearPanel({
    plan: 'negocio', pre: 'ap', prefijo: 'NEG-', nombre: 'Negocio', titulo: 'Plan Negocio (US$10)',
    desc: 'El Negocio360 completo para un local: 3 usuarios, 1 bodega y 1 paquete de rubro. Sucursal extra US$8 (máximo 2). Sin módulos de Empresa (salarios, contabilidad…).',
    nota: 'Quien se registre con este código entra al Negocio360 completo con los límites del plan Negocio.',
    ultima: 'catalogo360',
  });
  window.AdminPlanesEmpresa = crearPanel({
    plan: 'empresa', pre: 'apE', prefijo: 'EMP-', nombre: 'Empresa', titulo: 'Plan Empresa (US$20)',
    desc: 'Todo Negocio360 + Centro de Empresa: 5 usuarios, central + 1 sucursal + 1 bodega y 2 paquetes de rubro. Adicionales: usuario US$2, sucursal US$5, bodega US$5, rubro US$5, negocio US$8.',
    nota: 'Quien se registre con este código entra a Negocio360 Empresa: elige sus módulos y llega a su Centro de Empresa.',
    ultima: 'negocio',
  });
})();
