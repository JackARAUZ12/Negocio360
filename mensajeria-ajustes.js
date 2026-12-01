/* =====================================================
   MENSAJERIA-AJUSTES.JS — NEGOCIO360 · Mensajería: Zonas, tarifas y repartidores
   Zonas con su precio, precios especiales por comercio, recargos
   (urgente, grande, reintento), tope de efectivo, y repartidores
   (con su usuario del sistema para que cada uno vea solo lo suyo),
   y el enlace del portal para que cada comercio pida sus envíos.
   Todo cambio pasa por funciones del servidor (msj_*).
===================================================== */
'use strict';
const TA = { tabActual: 'zonas', zonas: [], reps: [], cfg: {}, comercios: [], usuarios: [], ocupado: false };
const $a = id => document.getElementById(id);

TA.tab = function (t) {
  TA.tabActual = t;
  document.querySelectorAll('#a-tabs .ms-tab').forEach(b => { const si = b.dataset.tab === t; b.classList.toggle('activa', si); b.setAttribute('aria-selected', si ? 'true' : 'false'); });
  ({ zonas: TA.pintarZonas, precios: TA.pintarPrecios, recargos: TA.pintarRecargos, repartidores: TA.pintarReps, portal: TA.pintarPortal })[t]();
};
TA.recargar = async function () {
  const [z, r, c] = await Promise.all([msZonas(false), msRepartidores(false), msConfig()]);
  TA.zonas = z; TA.reps = r; TA.cfg = c; TA.tab(TA.tabActual);
};

/* ---------- Zonas ---------- */
TA.pintarZonas = function () {
  $a('a-cuerpo').innerHTML = `<div class="tl-bar"><span class="tl-muted" style="flex:1 1 220px">Cada zona tiene su precio de envío. Al registrar un envío eliges la zona y la tarifa sale sola.</span>
      <button type="button" class="btn-primary" onclick="TA.zona()">+ Nueva zona</button></div>
    <div class="tl-cards">${TA.zonas.map(z => `<div class="tl-card" style="${z.activo ? '' : 'opacity:.6'}"><h3><span>${esc(z.nombre)}</span><span class="ms-monto">${fmt(z.tarifa)}</span></h3>
      ${z.notas ? `<div class="tl-muted">${esc(z.notas)}</div>` : ''}${z.activo ? '' : '<span class="ms-chip cancelado">Desactivada</span>'}
      <div class="tl-acc"><button type="button" class="btn-secondary" onclick="TA.zona('${z.id}')">✏️ Editar</button>
        <button type="button" class="btn-secondary" onclick="TA.zonaActivar('${z.id}',${!z.activo})">${z.activo ? '⏸ Desactivar' : '▶ Activar'}</button></div></div>`).join('')
      || '<div class="tl-vacio" style="grid-column:1/-1">Aún no tienes zonas. Ejemplo: “Managua centro” C$ 80, “Ciudad Sandino” C$ 120.</div>'}</div>`;
};
TA.zona = function (id) {
  const z = TA.zonas.find(x => x.id === id) || {};
  const m = msVentana('a-zona', id ? 'Editar zona' : 'Nueva zona', `<div class="tl-f"><label for="z-nom">Nombre de la zona *</label><input class="tl-inp" id="z-nom" maxlength="80" autocomplete="off" value="${esc(z.nombre || '')}" placeholder="Ej. Managua centro"></div>
    <div class="tl-f"><label for="z-tar">Precio del envío *</label><input class="tl-inp" id="z-tar" type="number" inputmode="decimal" min="0" step="0.01" value="${z.tarifa ?? ''}"></div>
    <div class="tl-f"><label for="z-notas">Barrios que incluye / notas</label><input class="tl-inp" id="z-notas" maxlength="300" autocomplete="off" value="${esc(z.notas || '')}"></div><div id="z-av"></div>`,
    '<button type="button" class="btn-secondary" data-cerrar>Cancelar</button><button type="button" class="btn-primary" id="z-ok">Guardar zona</button>', 460);
  m.querySelector('#z-ok').onclick = async () => {
    const nom = m.querySelector('#z-nom').value.trim(), t = m.querySelector('#z-tar').value, av = m.querySelector('#z-av');
    if (nom.length < 2) { av.innerHTML = '<div class="tl-aviso">Escribe el nombre de la zona.</div>'; return; }
    if (t === '' || !(Number(t) >= 0)) { av.innerHTML = '<div class="tl-aviso">Escribe el precio del envío (puede ser 0).</div>'; return; }
    const r = await msRpc('msj_zona_guardar', { p: { id: id || null, nombre: nom, tarifa: Number(t), notas: m.querySelector('#z-notas').value.trim() } });
    if (!r.ok) { av.innerHTML = `<div class="tl-aviso">${esc(r.motivo === 'nombre_duplicado' ? 'Ya tienes una zona con ese nombre.' : r.msg)}</div>`; return; }
    m.classList.remove('abierto'); showToast('✅ Zona guardada'); TA.recargar();
  };
  setTimeout(() => { if (!m.contains(document.activeElement)) m.querySelector('#z-nom').focus(); }, 60);
};
TA.zonaActivar = async function (id, activo) {
  const r = await msRpc('msj_zona_activar', { p_id: id, p_activo: activo });
  if (!r.ok) showToast(r.msg, 'error'); else showToast(activo ? 'Zona activada' : 'Zona desactivada: ya no aparece al registrar envíos');
  TA.recargar();
};

/* ---------- Precios especiales por comercio ---------- */
TA.pintarPrecios = async function () {
  if (!TA.comercios.length) TA.comercios = await msComercios();
  const zs = TA.zonas.filter(z => z.activo);
  $a('a-cuerpo').innerHTML = `<div class="tl-muted" style="margin-bottom:10px">Si un comercio tiene un precio distinto (por ejemplo, porque manda muchos envíos), ponlo aquí. Deja en blanco para usar el precio normal de la zona.</div>
    ${!zs.length ? '<div class="tl-aviso">Primero crea tus zonas.</div>' : !TA.comercios.length ? '<div class="tl-aviso">Aún no tienes comercios. Regístralos en Clientes o al crear un envío.</div>' : `
    <div class="tl-bar"><select class="tl-sel" id="p-com" onchange="TA.cargarPrecios()" aria-label="Comercio"><option value="">Elige el comercio…</option>${TA.comercios.map(c => `<option value="${c.id}">${esc(c.completo)}</option>`).join('')}</select></div>
    <div id="p-tabla"></div>`}`;
};
TA.cargarPrecios = async function () {
  const com = $a('p-com').value; if (!com) { $a('p-tabla').innerHTML = ''; return; }
  const { data } = await sb.from('mensajeria_tarifas_comercio').select('*').eq('auth_user_id', TL.userId).eq('comercio_id', com).eq('activo', true);
  const esp = {}; (data || []).forEach(t => { esp[t.zona_id] = t.tarifa; });
  $a('p-tabla').innerHTML = `<table class="tl-tabla"><thead><tr><th>Zona</th><th class="tl-num">Precio normal</th><th>Precio para este comercio</th><th></th></tr></thead><tbody>
    ${TA.zonas.filter(z => z.activo).map(z => `<tr><td data-t="Zona"><b>${esc(z.nombre)}</b></td><td data-t="Normal" class="tl-num">${fmt(z.tarifa)}</td>
      <td data-t="Especial"><input class="tl-inp" style="max-width:150px" type="number" inputmode="decimal" min="0" step="0.01" id="p-${z.id}" value="${esp[z.id] ?? ''}" placeholder="Normal" aria-label="Precio especial en ${esc(z.nombre)}"></td>
      <td class="tl-ac"><button type="button" class="btn-secondary" onclick="TA.guardarPrecio('${z.id}')">Guardar</button></td></tr>`).join('')}</tbody></table>`;
};
TA.guardarPrecio = async function (zona) {
  const com = $a('p-com').value, v = $a('p-' + zona).value.trim();
  if (v !== '' && !(Number(v) >= 0)) { showToast('El precio no es válido.', 'error'); return; }
  const r = await msRpc('msj_tarifa_comercio_guardar', { p_comercio: com, p_zona: zona, p_tarifa: v === '' ? null : Number(v) });
  if (!r.ok) showToast(r.msg, 'error'); else showToast(v === '' ? 'Vuelve al precio normal de la zona' : '✅ Precio especial guardado');
};

/* ---------- Recargos y tope de efectivo ---------- */
TA.pintarRecargos = function () {
  const c = TA.cfg, v = x => Number(x || 0) ? Number(x) : '', md = msModo(c);
  const pfm = msPerfil(), admin = !(pfm && pfm.tipo && pfm.tipo !== 'admin');
  const modoHTML = `<div class="tl-sec" style="max-width:560px;margin-bottom:12px"><b>🧭 Modo de uso</b>
    <div class="ms-modo">${[['seguimiento', '📍 Solo seguimiento', 'Solo el camino de cada envío (asignado, en camino, entregado). No toca Caja ni Ventas; los montos son una nota.'],
      ['completo', '🧾 Completo, con dinero', 'Tarifas como venta, cuadre de repartidores, liquidación a comercios y pago a repartidores.']].map(([k, t, d]) =>
      `<button type="button" class="ms-modo-op${md === k ? ' on' : ''}" ${admin ? `onclick="TA.cambiarModo('${k}')"` : 'disabled'}><b>${t}${md === k ? ' ✓' : ''}</b><span>${d}</span></button>`).join('')}</div>
    ${admin ? '' : '<div class="tl-muted">Solo el administrador puede cambiar el modo.</div>'}<div id="a-modo-av"></div></div>`;
  $a('a-cuerpo').innerHTML = modoHTML + `<div class="tl-sec" style="max-width:560px"><b>➕ Recargos que se suman a la tarifa</b>
    <div class="tl-grid">
      <div class="tl-f"><label for="r-urg">🚨 Envío urgente</label><input class="tl-inp" id="r-urg" type="number" inputmode="decimal" min="0" step="0.01" value="${v(c.recargo_urgente)}" placeholder="0.00"></div>
      <div class="tl-f"><label for="r-gra">📦 Paquete grande</label><input class="tl-inp" id="r-gra" type="number" inputmode="decimal" min="0" step="0.01" value="${v(c.recargo_grande)}" placeholder="0.00"></div>
      <div class="tl-f"><label for="r-rei">🔁 Cada reintento</label><input class="tl-inp" id="r-rei" type="number" inputmode="decimal" min="0" step="0.01" value="${v(c.recargo_reintento)}" placeholder="0.00"><span class="tl-muted">Se suma cuando un envío no entregado se vuelve a asignar.</span></div>
    </div>
    <b>💵 Tope de efectivo por repartidor</b>
    <div class="tl-f"><label for="r-tope">Avisar cuando un repartidor ande con más de</label><input class="tl-inp" id="r-tope" type="number" inputmode="decimal" min="0" step="0.01" value="${v(c.tope_efectivo)}" placeholder="Sin tope"><span class="tl-muted">Por seguridad: si lo pasa, se le avisa que venga a cuadrar. Cada repartidor puede tener su propio tope.</span></div>
    <b>🧾 Ventas e IVA</b>
    <label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" class="ms-sel" id="r-iva" ${c.iva_incluido ? 'checked' : ''}> Mis tarifas ya incluyen IVA</label>
    <div class="tl-f" style="max-width:200px"><label for="r-ivap">Porcentaje de IVA</label><input class="tl-inp" id="r-ivap" type="number" inputmode="decimal" min="0" max="100" step="0.01" value="${Number(c.iva_porcentaje ?? 15)}"></div>
    <span class="tl-muted">Si está marcado, de cada tarifa cobrada se separa el IVA y se manda a Impuestos (una tarifa de C$ 115 con 15 % = C$ 100 + C$ 15 de IVA).</span>
    <label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" class="ms-sel" id="r-dev" ${c.cobrar_devueltos === false ? '' : 'checked'}> Cobrar la tarifa de los envíos devueltos al comercio</label>
    <div id="r-av"></div><div><button type="button" class="btn-primary" id="r-ok" onclick="TA.guardarRecargos()">Guardar</button></div></div>`;
};
TA.guardarRecargos = async function () {
  const g = id => $a(id).value.trim() === '' ? 0 : Number($a(id).value);
  const p = { recargo_urgente: g('r-urg'), recargo_grande: g('r-gra'), recargo_reintento: g('r-rei'), tope_efectivo: g('r-tope') };
  if (Object.values(p).some(x => !(x >= 0))) { $a('r-av').innerHTML = '<div class="tl-aviso">Los montos no pueden ser negativos.</div>'; return; }
  const ivap = g('r-ivap'); if (!(ivap >= 0 && ivap <= 100)) { $a('r-av').innerHTML = '<div class="tl-aviso">El IVA va de 0 a 100.</div>'; return; }
  Object.assign(p, { iva_incluido: $a('r-iva').checked, iva_porcentaje: ivap, cobrar_devueltos: $a('r-dev').checked });
  const r = await msRpc('msj_config_guardar', { p });
  if (!r.ok) { $a('r-av').innerHTML = `<div class="tl-aviso">${esc(r.msg)}</div>`; return; }
  showToast('✅ Recargos guardados'); TA.recargar();
};

/* ---------- Repartidores ---------- */
TA.pintarReps = function () {
  const nomU = id => TA.usuarios.find(u => u.id === id)?.nombre;
  $a('a-cuerpo').innerHTML = `<div class="tl-bar"><span class="tl-muted" style="flex:1 1 220px">Si le das a un repartidor su <b>usuario del sistema</b>, al entrar con su código ve solo sus entregas en “Mis entregas”.</span>
      <button type="button" class="btn-primary" onclick="TA.rep()">+ Nuevo repartidor</button></div>
    <div class="tl-cards">${TA.reps.map(r => `<div class="tl-card" style="${r.activo ? '' : 'opacity:.6'}"><h3><span>${esc(MS_VEHICULOS[r.vehiculo]?.split(' ')[0] || '🛵')} ${esc(r.nombre)}</span>${r.activo ? '' : '<span class="ms-chip cancelado">Desactivado</span>'}</h3>
      <div class="ms-linea">${r.telefono ? '📞 ' + esc(r.telefono) + ' · ' : ''}${r.tipo === 'independiente' ? 'Independiente (por entrega)' : 'Empleado'}${r.placa ? ' · ' + esc(r.placa) : ''}</div>
      <div class="ms-linea">👤 <span>${nomU(r.perfil_id) ? 'Usuario: <b>' + esc(nomU(r.perfil_id)) + '</b>' : 'Sin usuario del sistema'}</span></div>
      ${r.tope_efectivo != null ? `<div class="ms-linea">💵 Tope propio: <b>${fmt(r.tope_efectivo)}</b></div>` : ''}
      <div class="ms-linea">💼 <span>${r.pago_tipo === 'por_entrega' ? 'Se le paga <b>' + fmt(r.pago_valor) + '</b> por entrega' : r.pago_tipo === 'porcentaje' ? 'Se le paga el <b>' + Number(r.pago_valor) + '%</b> de la tarifa' : 'Sin pago por entrega (sueldo en Salarios)'}</span></div>
      <div class="tl-acc"><button type="button" class="btn-secondary" onclick="TA.rep('${r.id}')">✏️ Editar</button>
        <button type="button" class="btn-secondary" onclick="TA.repActivar('${r.id}',${!r.activo})">${r.activo ? '⏸ Desactivar' : '▶ Activar'}</button></div></div>`).join('')
      || '<div class="tl-vacio" style="grid-column:1/-1">Aún no tienes repartidores.</div>'}</div>`;
};
TA.rep = function (id) {
  const r = TA.reps.find(x => x.id === id) || {};
  const usados = new Set(TA.reps.filter(x => x.id !== id && x.perfil_id).map(x => x.perfil_id));
  const ops = TA.usuarios.filter(u => !usados.has(u.id));
  const m = msVentana('a-rep', id ? 'Editar repartidor' : 'Nuevo repartidor', `<div class="tl-grid">
      <div class="tl-f"><label for="rp-nom">Nombre *</label><input class="tl-inp" id="rp-nom" maxlength="120" autocomplete="off" value="${esc(r.nombre || '')}"></div>
      <div class="tl-f"><label for="rp-tel">Teléfono</label><input class="tl-inp" id="rp-tel" type="tel" inputmode="tel" maxlength="30" autocomplete="off" value="${esc(r.telefono || '')}"></div>
      <div class="tl-f"><label for="rp-tipo">Tipo</label><select class="tl-sel" id="rp-tipo"><option value="empleado">Empleado</option><option value="independiente">Independiente (se le paga por entrega)</option></select></div>
      <div class="tl-f"><label for="rp-veh">Vehículo</label><select class="tl-sel" id="rp-veh">${Object.entries(MS_VEHICULOS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
      <div class="tl-f"><label for="rp-placa">Placa</label><input class="tl-inp" id="rp-placa" maxlength="20" autocomplete="off" value="${esc(r.placa || '')}"></div>
      <div class="tl-f"><label for="rp-tope">Tope de efectivo propio</label><input class="tl-inp" id="rp-tope" type="number" inputmode="decimal" min="0" step="0.01" value="${r.tope_efectivo ?? ''}" placeholder="El general"></div>
      <div class="tl-f"><label for="rp-ptipo">¿Cómo se le paga?</label><select class="tl-sel" id="rp-ptipo"><option value="ninguno">Sueldo fijo (en Salarios)</option><option value="por_entrega">Monto fijo por entrega</option><option value="porcentaje">Porcentaje de la tarifa</option></select></div>
      <div class="tl-f"><label for="rp-pval" id="rp-pval-l">Monto por entrega</label><input class="tl-inp" id="rp-pval" type="number" inputmode="decimal" min="0" step="0.01" value="${Number(r.pago_valor || 0) || ''}"></div>
      <div class="tl-f full"><label for="rp-usr">Usuario del sistema</label><select class="tl-sel" id="rp-usr"><option value="">Sin usuario (lo maneja la oficina)</option>${ops.map(u => `<option value="${u.id}">${esc(u.nombre)}</option>`).join('')}</select>
        <span class="tl-muted">Los usuarios se crean en Configuración → Usuarios. Dale acceso a “Mensajería · Mis entregas”.</span></div>
      <div class="tl-f full"><label for="rp-notas">Notas</label><input class="tl-inp" id="rp-notas" maxlength="500" autocomplete="off" value="${esc(r.notas || '')}"></div></div><div id="rp-av"></div>`,
    '<button type="button" class="btn-secondary" data-cerrar>Cancelar</button><button type="button" class="btn-primary" id="rp-ok">Guardar repartidor</button>', 620);
  m.querySelector('#rp-tipo').value = r.tipo || 'empleado'; m.querySelector('#rp-veh').value = r.vehiculo || 'moto';
  const pt = m.querySelector('#rp-ptipo'); pt.value = r.pago_tipo || 'ninguno';
  const pv = () => { const t = pt.value; m.querySelector('#rp-pval').closest('.tl-f').style.display = t === 'ninguno' ? 'none' : ''; m.querySelector('#rp-pval-l').textContent = t === 'porcentaje' ? 'Porcentaje de la tarifa (%)' : 'Monto por entrega'; };
  pt.onchange = pv; pv();
  if (r.perfil_id && !ops.some(u => u.id === r.perfil_id)) m.querySelector('#rp-usr').insertAdjacentHTML('beforeend', `<option value="${r.perfil_id}">Usuario actual</option>`);
  m.querySelector('#rp-usr').value = r.perfil_id || '';
  m.querySelector('#rp-ok').onclick = async () => {
    if (TA.ocupado) return;
    const g = s => m.querySelector(s).value.trim(), av = m.querySelector('#rp-av');
    if (g('#rp-nom').length < 2) { av.innerHTML = '<div class="tl-aviso">Escribe el nombre del repartidor.</div>'; return; }
    if (g('#rp-tope') !== '' && !(Number(g('#rp-tope')) >= 0)) { av.innerHTML = '<div class="tl-aviso">El tope no es válido.</div>'; return; }
    const ptipo = g('#rp-ptipo'), pval = Number(g('#rp-pval') || 0);
    if (ptipo !== 'ninguno' && !(pval > 0 && (ptipo !== 'porcentaje' || pval <= 100))) { av.innerHTML = `<div class="tl-aviso">${ptipo === 'porcentaje' ? 'Escribe el porcentaje (de 1 a 100).' : 'Escribe cuánto se le paga por entrega.'}</div>`; return; }
    TA.ocupado = true;
    const x = await msRpc('msj_repartidor_guardar', { p: { id: id || null, nombre: g('#rp-nom'), telefono: g('#rp-tel'), tipo: g('#rp-tipo'), vehiculo: g('#rp-veh'), placa: g('#rp-placa'),
      tope_efectivo: g('#rp-tope') === '' ? null : Number(g('#rp-tope')), perfil_id: g('#rp-usr') || null, notas: g('#rp-notas'), pago_tipo: ptipo, pago_valor: ptipo === 'ninguno' ? 0 : pval } });
    TA.ocupado = false;
    if (!x.ok) { av.innerHTML = `<div class="tl-aviso">${esc(x.motivo === 'nombre_duplicado' ? 'Ya tienes un repartidor con ese nombre.' : x.msg)}</div>`; return; }
    m.classList.remove('abierto'); showToast('✅ Repartidor guardado'); TA.recargar();
  };
  setTimeout(() => { if (!m.contains(document.activeElement)) m.querySelector('#rp-nom').focus(); }, 60);
};
TA.repActivar = async function (id, activo) {
  const r = await msRpc('msj_repartidor_activar', { p_id: id, p_activo: activo });
  if (!r.ok) showToast(r.msg, 'error'); else showToast(activo ? 'Repartidor activado' : 'Repartidor desactivado');
  TA.recargar();
};

TA.cambiarModo = async function (modo) {
  if (msModo(TA.cfg) === modo || TA.ocupado) return;
  if (!confirm(modo === 'seguimiento' ? '¿Pasar a “Solo seguimiento”? Desde ahora los envíos nuevos no tocan Caja ni Ventas.' : '¿Pasar a “Completo, con dinero”? Los envíos nuevos podrán cobrarse, cuadrarse y liquidarse. Los envíos de seguimiento que ya existen siguen sin dinero.')) return;
  TA.ocupado = true; const r = await msRpc('msj_modo_cambiar', { p_modo: modo, p_por: msPor() }); TA.ocupado = false;
  if (!r.ok) { $a('a-modo-av').innerHTML = `<div class="tl-aviso">${esc(msModoMotivo(r))}</div>`; return; }
  showToast(modo === 'seguimiento' ? '📍 Listo: Solo seguimiento' : '🧾 Listo: Completo, con dinero');
  try { if (window.parent !== window) window.parent.location.reload(); else TA.recargar(); } catch (_) { TA.recargar(); }
};

/* ---------- Portal de comercios (enlace privado por comercio) ---------- */
TA.portalUrl = tok => new URL('portal-comercio.html#t=' + tok, location.href).href;
TA.pintarPortal = async function () {
  if (!TA.comercios.length) TA.comercios = await msComercios();
  $a('a-cuerpo').innerHTML = `<div class="tl-muted" style="margin-bottom:10px">Dale a cada comercio su enlace privado: desde su celular pide envíos, los sigue y ve cuánto le toca en la liquidación. No necesita usuario ni contraseña. Si el enlace se comparte con quien no debe, crea uno nuevo y el anterior deja de servir.</div>
    ${!TA.zonas.some(z => z.activo) ? '<div class="tl-aviso">Primero crea tus zonas: el comercio las elige al pedir.</div>' : !TA.comercios.length ? '<div class="tl-aviso">Aún no tienes comercios. Regístralos en Clientes o al crear un envío.</div>' : `
    <div class="tl-bar"><select class="tl-sel" id="pt-com" onchange="TA.portalVer()" aria-label="Comercio"><option value="">Elige el comercio…</option>${TA.comercios.map(c => `<option value="${c.id}">${esc(c.completo)}</option>`).join('')}</select></div>
    <div id="pt-caja"></div>`}`;
};
TA.portalVer = async function (accion) {
  const com = $a('pt-com').value, caja = $a('pt-caja'); if (!com) { caja.innerHTML = ''; return; }
  if (TA.ocupado) return; TA.ocupado = true;
  const r = await msRpc('msj_portal_link', { p_comercio: com, p_accion: accion || 'obtener' }); TA.ocupado = false;
  if (!r.ok) { showToast(r.msg, 'error'); return; }
  const c = TA.comercios.find(x => x.id === com) || {}, tok = r.token;
  if (!tok) { caja.innerHTML = `<div class="tl-card"><div class="tl-muted">El portal de este comercio está apagado.</div><div class="tl-acc"><button type="button" class="btn-primary" onclick="TA.portalVer('nuevo')">🌐 Crear enlace</button></div></div>`; if (accion === 'apagar') showToast('Enlace apagado: ya no sirve'); return; }
  const url = TA.portalUrl(tok), tel = String(c.telefono || '').replace(/\D/g, '');
  const wa = 'https://wa.me/' + (tel.length === 8 ? '505' + tel : tel) + '?text=' + encodeURIComponent(`Hola ${c.nombre || ''}, este es tu enlace para pedir y seguir tus envíos: ${url}`);
  caja.innerHTML = `<div class="tl-card"><h3><span>${esc(c.completo || '')}</span><span class="ms-chip entregado">Activo</span></h3>
    <input class="tl-inp" id="pt-url" readonly value="${esc(url)}" aria-label="Enlace del portal" onclick="this.select()">
    <div class="tl-acc"><button type="button" class="btn-primary" onclick="TA.portalCopiar()">📋 Copiar</button>
      <a class="btn-secondary" href="${esc(wa)}" target="_blank" rel="noopener">💬 Enviar por WhatsApp</a>
      <a class="btn-secondary" href="${esc(url)}" target="_blank" rel="noopener">👁 Abrir</a>
      <button type="button" class="btn-secondary" onclick="TA.portalNuevo()">🔄 Nuevo enlace</button>
      <button type="button" class="btn-secondary" onclick="TA.portalApagar()">⏸ Apagar</button></div></div>`;
  if (r.nuevo) showToast('✅ Enlace listo');
};
TA.portalCopiar = async function () { const u = $a('pt-url').value; try { await navigator.clipboard.writeText(u); showToast('Enlace copiado'); } catch (_) { $a('pt-url').select(); showToast('Selecciona y copia el enlace'); } };
TA.portalNuevo = function () { if (confirm('¿Crear un enlace nuevo? El anterior deja de servir.')) TA.portalVer('nuevo'); };
TA.portalApagar = function () { if (confirm('¿Apagar el portal de este comercio? El enlace deja de servir.')) TA.portalVer('apagar'); };

window.tallerListo = async function () {
  try {
    let { data, error } = await sb.rpc('listar_perfiles_del_grupo_v2');
    if (error) ({ data, error } = await sb.rpc('listar_perfiles_del_grupo'));
    TA.usuarios = (data || []).filter(u => u.activo !== false).map(u => ({ id: u.id, nombre: u.nombre, tipo: u.tipo }));
  } catch (_) { TA.usuarios = []; }
  try { const t = new URLSearchParams(location.search).get('tab'); if (['zonas', 'precios', 'recargos', 'repartidores', 'portal'].includes(t)) TA.tabActual = t; } catch (_) {}
  await TA.recargar();
};
document.addEventListener('keydown', ev => { if (ev.key === 'Escape') document.querySelectorAll('.tl-modal.abierto').forEach(m => m.classList.remove('abierto')); });
