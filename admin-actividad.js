/* ============================================================
   ADMIN-ACTIVIDAD.JS — Negocio360 · Panel de administración
   Sección "Actividad de clientes": qué tanto trabajó cada negocio hoy
   (o ayer, 7 días, 30 días): ventas, compras, gastos, productos y
   clientes nuevos, proformas, abonos, cobros de agua, cierres de caja
   y cambios en pantallas. Ranking, quién no ha hecho nada y a qué hora
   se trabaja más.
   SOLO LEE datos (RPC admin_actividad_clientes, solo administrador).
   Lo de sucursales/bodegas se suma a su negocio central.
   ============================================================ */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = n => Number(n || 0).toLocaleString('es-NI');
  const $ = id => document.getElementById(id);
  const DIA = 86400000;

  const TIPOS = [
    ['ventas', 'Ventas'], ['compras', 'Compras'], ['gastos', 'Gastos'], ['productos', 'Productos nuevos'],
    ['clientes', 'Clientes nuevos'], ['proformas', 'Proformas'], ['abonos', 'Abonos cobrados'],
    ['cobros_agua', 'Cobros de agua'], ['cierres_caja', 'Cierres de caja'], ['ventas_anuladas', 'Ventas anuladas'],
  ];
  const RANGOS = { hoy: 'Hoy', ayer: 'Ayer', d7: '7 días', d30: '30 días' };
  const E = { rango: 'hoy', datos: null, cargando: false, buscar: '', filtro: 'todos', abierto: null, soloActivas: true };

  // Fecha de Managua (YYYY-MM-DD) sin depender de la zona de la computadora
  function hoyManagua() {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Managua', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return p; // en-CA => YYYY-MM-DD
  }
  function sumarDias(iso, n) {
    const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function rangoFechas(r) {
    const h = hoyManagua();
    if (r === 'ayer') { const a = sumarDias(h, -1); return [a, a]; }
    if (r === 'd7') return [sumarDias(h, -6), h];
    if (r === 'd30') return [sumarDias(h, -29), h];
    return [h, h];
  }
  const nDias = () => { const [a, b] = rangoFechas(E.rango); return Math.round((new Date(b) - new Date(a)) / DIA) + 1; };

  const movimientos = c => TIPOS.reduce((s, [k]) => s + (k === 'ventas_anuladas' ? 0 : Number(c[k] || 0)), 0);
  const total = c => movimientos(c) + Number(c.acciones || 0);
  function nivel(c) {
    const t = total(c) / nDias();
    if (!total(c)) return { k: 'nada', t: 'Sin actividad' };
    if (t >= 40) return { k: 'muy', t: '🔥 Muy activo' };
    if (t >= 8) return { k: 'act', t: 'Activo' };
    return { k: 'poco', t: 'Poca actividad' };
  }
  const nombreModulo = m => {
    const s = String(m || 'otro').replace(/[-_]/g, ' ').trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  function hace(iso) {
    if (!iso) return '—';
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 1) return 'hace un momento';
    if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `hace ${h} h`;
    const d = Math.round(h / 24);
    return d === 1 ? 'hace 1 día' : `hace ${d} días`;
  }
  const horaCorta = iso => iso ? new Date(iso).toLocaleTimeString('es-NI', { timeZone: 'America/Managua', hour: 'numeric', minute: '2-digit' }) : '—';
  const fechaCorta = iso => iso ? new Date(iso).toLocaleString('es-NI', { timeZone: 'America/Managua', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';

  /* ---------------- Datos ---------------- */
  async function cargar() {
    const cont = $('ac-contenido'); if (!cont) return;
    if (E.cargando) return;
    E.cargando = true;
    if (!E.datos) cont.innerHTML = '<div class="ac-vacio">Cargando actividad…</div>';
    try {
      const [desde, hasta] = rangoFechas(E.rango);
      const { data, error } = await sb.rpc('admin_actividad_clientes', { p_desde: desde, p_hasta: hasta });
      if (error) throw error;
      E.datos = data; E.abierto = null;
      pintar();
    } catch (e) {
      console.error('[actividad]', e);
      cont.innerHTML = `<div class="ac-vacio">No se pudo cargar la actividad. ${esc(e && e.message || '')}<br><br><button type="button" class="btn-icon btn-primary btn-sm" onclick="AdminActividad.cargar()">Reintentar</button></div>`;
    } finally { E.cargando = false; }
  }

  /* ---------------- Pintar ---------------- */
  function pintar() {
    const D = E.datos; const cont = $('ac-contenido'); if (!D || !cont) return;
    const C = (D.clientes || []).filter(c => !E.soloActivas || c.estado === 'activa' || total(c) > 0);
    const conAct = C.filter(c => total(c) > 0);
    const activasSinNada = C.filter(c => c.estado === 'activa' && !total(c));
    const sum = k => C.reduce((s, c) => s + Number(c[k] || 0), 0);
    const esDia = nDias() === 1;
    const etiqueta = ({ hoy: 'hoy', ayer: 'ayer', d7: 'en los últimos 7 días', d30: 'en los últimos 30 días' })[E.rango];

    const kpis = `
      <div class="ac-kpis">
        <div class="ac-kpi"><div class="ac-kpi-lbl">Negocios que trabajaron ${esc(etiqueta)}</div><div class="ac-kpi-val">${nf(conAct.length)} <span style="font-size:15px;color:var(--text-muted);font-weight:600">de ${nf(C.length)}</span></div><div class="ac-kpi-sub">${C.length ? Math.round(conAct.length / C.length * 100) : 0}% registró algo en el sistema</div></div>
        <div class="ac-kpi"><div class="ac-kpi-lbl">Ventas registradas</div><div class="ac-kpi-val">${nf(sum('ventas'))}</div><div class="ac-kpi-sub">${sum('ventas_anuladas') ? nf(sum('ventas_anuladas')) + ' anuladas aparte' : 'Sin ventas anuladas'}</div></div>
        <div class="ac-kpi"><div class="ac-kpi-lbl">Movimientos en total</div><div class="ac-kpi-val">${nf(C.reduce((s, c) => s + total(c), 0))}</div><div class="ac-kpi-sub">Ventas, compras, gastos, productos… y cambios en pantallas</div></div>
        <div class="ac-kpi ${activasSinNada.length ? 'alerta' : ''}"><div class="ac-kpi-lbl">Cuentas activas sin actividad</div><div class="ac-kpi-val">${nf(activasSinNada.length)}</div><div class="ac-kpi-sub">Pagan (o están activas) pero no registraron nada ${esc(etiqueta)}</div></div>
      </div>`;

    // Gráfico: por hora (1 día) o por día (varios días)
    let graf;
    if (esDia) {
      const ph = D.por_hora || []; const max = Math.max(1, ...ph.map(x => x.n));
      const pico = ph.reduce((a, b) => (b.n > a.n ? b : a), { h: 0, n: 0 });
      graf = `<div class="ac-card"><div class="ac-card-h"><div class="ac-card-t">¿A qué hora trabajan?</div><div class="ac-card-s">${pico.n ? `Hora más movida: <b>${horaTxt(pico.h)}</b> (${nf(pico.n)} movimientos)` : 'Sin movimientos todavía'}</div></div>
        <div class="ac-card-b"><div class="ac-vbarras">${ph.map(x => `<div class="ac-vcol" data-tip="${horaTxt(x.h)} · ${nf(x.n)} movimientos"><div class="ac-vbar" style="height:${x.n ? Math.max(2, x.n / max * 100) : 0}%"></div></div>`).join('')}</div>
        <div class="ac-vejes">${ph.map(x => `<span>${x.h % 3 === 0 ? horaTxt(x.h, true) : ''}</span>`).join('')}</div></div></div>`;
    } else {
      const pd = D.por_dia || []; const max = Math.max(1, ...pd.map(x => x.negocios));
      const prom = pd.length ? Math.round(pd.reduce((s, x) => s + x.negocios, 0) / pd.length) : 0;
      const cada = pd.length > 10 ? 5 : 1;
      graf = `<div class="ac-card"><div class="ac-card-h"><div class="ac-card-t">Negocios que trabajaron cada día</div><div class="ac-card-s">En promedio <b>${nf(prom)}</b> negocios por día</div></div>
        <div class="ac-card-b"><div class="ac-vbarras">${pd.map(x => `<div class="ac-vcol" data-tip="${esc(diaTxt(x.d))} · ${nf(x.negocios)} negocios · ${nf(x.n)} movimientos"><div class="ac-vbar" style="height:${x.negocios ? Math.max(2, x.negocios / max * 100) : 0}%"></div></div>`).join('')}</div>
        <div class="ac-vejes">${pd.map((x, i) => `<span>${(i % cada === 0 || i === pd.length - 1) ? esc(diaTxt(x.d, true)) : ''}</span>`).join('')}</div></div></div>`;
    }

    const tot = TIPOS.map(([k, t]) => ({ k, t, n: sum(k) })).filter(x => x.n > 0);
    const maxT = Math.max(1, ...tot.map(x => x.n));
    const tipos = `<div class="ac-card"><div class="ac-card-h"><div class="ac-card-t">¿Qué hicieron?</div><div class="ac-card-s">Todo lo que registraron tus clientes ${esc(etiqueta)}</div></div>
      <div class="ac-card-b"><div class="ac-tipos">${tot.map(x => `<div class="ac-tipo" data-tip="${esc(x.t)}: ${nf(x.n)}"><span>${esc(x.t)}</span><div class="ac-tipo-pista"><div class="ac-tipo-barra" style="width:${x.n ? Math.max(2, x.n / maxT * 100) : 0}%"></div></div><b>${nf(x.n)}</b></div>`).join('') || '<div style="color:var(--text-muted);font-size:13px">Nada registrado todavía</div>'}</div>
        <div class="ac-tipos-pie">Además hicieron <b>${nf(sum('acciones'))}</b> cambios en pantallas (editar productos, contabilidad, créditos…)</div></div></div>`;

    cont.innerHTML = `${kpis}<div class="ac-grid2">${graf}${tipos}</div>
      <div class="ac-card">
        <div class="ac-card-h"><div class="ac-card-t">Negocio por negocio</div><div class="ac-card-s">Ordenado de más a menos activo. Toca un negocio para ver en qué módulos trabajó.</div></div>
        <div class="ac-barra-filtros">
          <input type="search" id="ac-buscar" class="form-control" placeholder="Buscar negocio o dueño…" autocomplete="off" value="${esc(E.buscar)}"/>
          <select id="ac-filtro" class="form-control">
            <option value="todos">Todos</option>
            <option value="con">Con actividad</option>
            <option value="sin">Sin actividad</option>
          </select>
          <label class="ac-check"><input type="checkbox" id="ac-solo-activas" ${E.soloActivas ? 'checked' : ''}/> Ocultar suspendidas/canceladas sin actividad</label>
        </div>
        <div class="ac-tabla-wrap" id="ac-tabla"></div>
      </div>
      <p class="ac-pie">Actualizado ${fechaCorta(D.generado)} · Rango ${esc(diaTxt(D.desde))}${D.desde !== D.hasta ? ' – ' + esc(diaTxt(D.hasta)) : ''} (hora de Nicaragua) · Lo de sucursales y bodegas se suma a su negocio. No incluye cuentas de prueba ni solo de Catálogo360. Esta sección solo lee datos: no cambia nada.</p>`;

    $('ac-filtro').value = E.filtro;
    $('ac-buscar').addEventListener('input', e => { E.buscar = e.target.value; pintarTabla(); });
    $('ac-filtro').addEventListener('change', e => { E.filtro = e.target.value; pintarTabla(); });
    $('ac-solo-activas').addEventListener('change', e => { E.soloActivas = e.target.checked; pintar(); });
    pintarTabla();
  }

  function pintarTabla() {
    const D = E.datos; const box = $('ac-tabla'); if (!D || !box) return;
    const q = E.buscar.trim().toLowerCase();
    let C = (D.clientes || []).filter(c => !E.soloActivas || c.estado === 'activa' || total(c) > 0);
    C = C.slice().sort((a, b) => total(b) - total(a) || Number(b.ventas) - Number(a.ventas)
      || new Date(b.ultima_conexion || 0) - new Date(a.ultima_conexion || 0));
    const pos = new Map(C.map((c, i) => [c.id, total(c) ? i + 1 : null]));
    if (E.filtro === 'con') C = C.filter(c => total(c) > 0);
    if (E.filtro === 'sin') C = C.filter(c => !total(c));
    if (q) C = C.filter(c => `${c.negocio || ''} ${c.nombre || ''}`.toLowerCase().includes(q));
    if (!C.length) { box.innerHTML = '<div class="ac-vacio">No hay negocios con ese filtro.</div>'; return; }
    const celda = n => `<td class="n ${Number(n) ? '' : 'cero'}">${nf(n)}</td>`;
    const otros = c => ['productos', 'clientes', 'proformas', 'abonos', 'cobros_agua', 'cierres_caja'].reduce((s, k) => s + Number(c[k] || 0), 0);
    box.innerHTML = `<table class="ac-tabla"><thead><tr>
        <th>#</th><th>Negocio</th><th>Nivel</th><th class="n">Ventas</th><th class="n opc">Compras</th><th class="n opc">Gastos</th><th class="n opc">Otros</th><th class="n">Cambios</th><th class="opc">Última acción</th>
      </tr></thead><tbody>${C.map(c => {
        const nv = nivel(c); const p = pos.get(c.id);
        const sub = [c.nombre, c.estado && c.estado !== 'activa' ? c.estado : '', c.sucursales_activas ? `${c.sucursales_activas} sucursal${c.sucursales_activas > 1 ? 'es' : ''} con actividad` : ''].filter(Boolean).join(' · ');
        const ult = c.ultimo ? (nDias() === 1 ? horaCorta(c.ultimo) : fechaCorta(c.ultimo)) : `<span style="color:var(--text-muted)">Entró ${esc(hace(c.ultima_conexion))}</span>`;
        return `<tr class="ac-fila" data-id="${esc(c.id)}">
          <td>${p ? `<span class="ac-pos ${p <= 3 ? 'top' : ''}">${p}</span>` : '<span class="ac-pos">–</span>'}</td>
          <td class="ac-neg">${esc(c.negocio || '(sin nombre)')}<small>${esc(sub)}</small></td>
          <td><span class="ac-nivel ${nv.k}">${nv.t}</span></td>
          ${celda(c.ventas)}<td class="n opc ${c.compras ? '' : 'cero'}">${nf(c.compras)}</td><td class="n opc ${c.gastos ? '' : 'cero'}">${nf(c.gastos)}</td><td class="n opc ${otros(c) ? '' : 'cero'}">${nf(otros(c))}</td>${celda(c.acciones)}
          <td class="opc" style="white-space:nowrap">${ult}</td>
        </tr>${E.abierto === c.id ? detalle(c) : ''}`;
      }).join('')}</tbody></table>`;
    box.querySelectorAll('tr.ac-fila').forEach(tr => tr.addEventListener('click', () => {
      E.abierto = E.abierto === tr.dataset.id ? null : tr.dataset.id; pintarTabla();
    }));
    const btn = box.querySelector('[data-ac-ficha]');
    if (btn) btn.addEventListener('click', ev => { ev.stopPropagation(); abrirFicha(btn.dataset.acFicha); });
  }

  function detalle(c) {
    const hechos = TIPOS.filter(([k]) => Number(c[k])).map(([k, t]) => `<span class="ac-chip">${esc(t)}: <b>${nf(c[k])}</b></span>`).join('');
    const mods = Object.entries(c.modulos || {}).sort((a, b) => b[1] - a[1]);
    const modsHtml = mods.length ? mods.map(([m, n]) => `<span class="ac-chip">${esc(nombreModulo(m))}: <b>${nf(n)}</b></span>`).join('') : '<span style="color:var(--text-muted);font-size:12.5px">Sin cambios en pantallas</span>';
    const extra = [
      c.personas ? `${nf(c.personas)} persona${c.personas > 1 ? 's' : ''} trabajando` : '',
      c.de_sucursales ? `${nf(c.de_sucursales)} registros hechos desde sucursales` : '',
      nDias() > 1 ? `trabajó ${nf(c.dias || 0)} de ${nDias()} días` : '',
      `última vez que entró: ${esc(hace(c.ultima_conexion))}`,
    ].filter(Boolean).join(' · ');
    return `<tr class="ac-detalle"><td colspan="9"><div class="ac-det">
        <div><h4>Lo que registró</h4><div class="ac-chips">${hechos || '<span style="color:var(--text-muted);font-size:12.5px">No registró ventas, compras ni gastos</span>'}</div></div>
        <div><h4>Módulos donde hizo cambios</h4><div class="ac-chips">${modsHtml}</div></div>
      </div>
      <div class="ac-det-pie"><span>${extra}</span><button type="button" class="btn-icon btn-ghost btn-sm" data-ac-ficha="${esc(c.id)}">Ver ficha del cliente</button></div>
    </td></tr>`;
  }

  // Abre la ficha que ya existe en "Usuarios" (no se duplica nada)
  async function abrirFicha(authId) {
    try {
      if (typeof allUsers !== 'undefined' && !allUsers.length && typeof loadUsers === 'function') await loadUsers();
      const u = (typeof allUsers !== 'undefined' ? allUsers : []).find(x => x.auth_user_id === authId);
      if (u && typeof viewUser === 'function') viewUser(u.id);
      else (window.toast || console.log)('Ficha', 'No se encontró la ficha de este cliente en Usuarios.', 'warning');
    } catch (e) { console.error(e); }
  }

  function horaTxt(h, corto) {
    const s = h === 0 ? 12 : h > 12 ? h - 12 : h; const ap = h < 12 ? 'am' : 'pm';
    return corto ? `${s}${ap}` : `${s}:00 ${ap}`;
  }
  function diaTxt(iso, corto) {
    if (!iso) return '';
    const d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z');
    return d.toLocaleDateString('es-NI', corto ? { day: 'numeric', month: 'short', timeZone: 'UTC' } : { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  /* ---------------- Tooltip ---------------- */
  function tooltip() {
    let tip = $('ac-tip');
    if (!tip) { tip = document.createElement('div'); tip.id = 'ac-tip'; document.body.appendChild(tip); }
    const pag = $('page-actividad-clientes'); if (!pag || pag.dataset.acTipListo) return; pag.dataset.acTipListo = '1';
    pag.addEventListener('mousemove', e => {
      const n = e.target.closest('[data-tip]');
      if (!n) { tip.style.display = 'none'; return; }
      tip.textContent = n.dataset.tip; tip.style.display = 'block';
      const w = tip.offsetWidth; let x = e.clientX + 12; if (x + w > innerWidth - 8) x = e.clientX - w - 12;
      tip.style.left = x + 'px'; tip.style.top = (e.clientY - 34) + 'px';
    });
    pag.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  }

  function iniciar() {
    const pag = $('page-actividad-clientes'); if (!pag) return;
    pag.querySelectorAll('[data-ac-rango]').forEach(b => b.addEventListener('click', () => {
      if (E.cargando) return;
      E.rango = b.dataset.acRango;
      pag.querySelectorAll('[data-ac-rango]').forEach(x => x.classList.toggle('activo', x === b));
      cargar();
    }));
    const act = $('ac-actualizar'); if (act) act.addEventListener('click', cargar);
    tooltip();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();

  window.AdminActividad = { cargar, _E: E };
})();
