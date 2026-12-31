/* ============================================================
   RUBRO-PERFIL.JS — Negocio360 · acomoda el sistema según el rubro
   Solo lo carga modulos-guard para cuentas Negocio y Empresa.
   Lee rubro_mi_perfil() (rubros elegidos + funciones) y:
     * expone window.N360Rubro { listo, tiene(f), principal, palabra(k) }
     * Barbería: pone "Agenda" de primero en el menú y, en el
       Dashboard, la tarjeta "Hoy en tu barbería" con las citas del día.
     * Plan Empresa: "🌐 Mi página web" (Web360) en el menú en lugar de
       Catálogo360, y aviso de reservas de la página por confirmar.
   Solo cambia lo que se ve: nunca escribe datos ni toca dinero.
   ============================================================ */
(function () {
  'use strict';
  if (window.N360Rubro) return;
  const client = window.N360RubroCliente;
  const vacio = { rubros: [], funciones: [] };
  let resolver;
  const R = window.N360Rubro = {
    perfil: vacio,
    listo: new Promise(r => { resolver = r; }),
    tiene: f => (R.perfil.funciones || []).includes(f),
    principal: () => (R.perfil.rubros || []).find(x => x.principal) || null,
    es: clave => (R.perfil.rubros || []).some(x => x.clave === clave),
    palabra: (k, def) => { const p = R.principal(); return (p && p.vocabulario && p.vocabulario[k]) || def; },
    olvidar: () => { try { Object.keys(sessionStorage).filter(k => k.startsWith('n360_rubro_')).forEach(k => sessionStorage.removeItem(k)); } catch (_) {} },
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function cargar() {
    if (!client) { resolver(R); return; }
    try {
      const { data: { session } } = await client.auth.getSession();
      if (!session) { resolver(R); return; }
      const clave = 'n360_rubro_' + session.user.id;
      let p = null;
      try { const c = JSON.parse(sessionStorage.getItem(clave) || 'null'); if (c && Date.now() - c.t < 5 * 60 * 1000) p = c.p; } catch (_) {}
      if (!p) {
        const { data, error } = await client.rpc('rubro_mi_perfil');
        if (error) throw error;
        p = data || vacio;
        try { sessionStorage.setItem(clave, JSON.stringify({ t: Date.now(), p })); } catch (_) {}
      }
      R.perfil = { rubros: p.rubros || [], funciones: p.funciones || [] };
      R.uid = session.user.id;
      R.client = client;
    } catch (e) { console.warn('rubro-perfil:', e && e.message); }
    resolver(R);
    try { document.dispatchEvent(new CustomEvent('n360-rubro', { detail: R })); } catch (_) {}
    try { acomodar(); } catch (e) { console.warn('rubro-perfil acomodar:', e); }
    try { web360(); } catch (e) { console.warn('rubro-perfil web360:', e); }
  }

  // ---------- Barbería ----------
  function acomodar() {
    if (!R.es('barberia')) return;
    // 1) Agenda de primero en el menú (justo después de Dashboard)
    const nav = document.querySelector('.sidebar-nav');
    if (nav) {
      const items = [...nav.querySelectorAll('.nav-item')];
      const ag = items.find(el => /agenda\.html/.test(el.getAttribute('onclick') || el.getAttribute('href') || ''));
      const dash = items.find(el => /dashboard\.html/.test(el.getAttribute('onclick') || el.getAttribute('href') || ''));
      if (ag && dash && dash.nextElementSibling !== ag) dash.insertAdjacentElement('afterend', ag);
      if (ag) {
        ag.dataset.tooltip = 'Agenda de citas';
        const txt = [...ag.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
        if (txt && /Agenda/.test(txt.textContent)) txt.textContent = ' Agenda de citas';
        else { const sp = ag.querySelector('span:not(.badge)'); if (sp && /^Agenda$/i.test(sp.textContent.trim())) sp.textContent = 'Agenda de citas'; }
      }
    }
    // 2) Dashboard: "Hoy en tu barbería"
    const archivo = (location.pathname.split('/').pop() || 'dashboard.html');
    if (/^(dashboard\.html)?$/.test(archivo)) tarjetaDashboard();
  }

  const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  async function tarjetaDashboard() {
    const cont = document.getElementById('content'); if (!cont || document.getElementById('rb-hoy')) return;
    const caja = document.createElement('section');
    caja.id = 'rb-hoy';
    caja.className = 'fade-in';
    caja.setAttribute('aria-label', 'Hoy en tu barbería');
    caja.style.cssText = 'margin:0 0 18px;padding:16px;border:1px solid var(--border,#e2e8f0);border-radius:16px;background:var(--bg-surface,#fff)';
    caja.innerHTML = '<div style="font-size:13px;color:var(--text-muted,#64748b)">Cargando tus citas de hoy…</div>';
    const ref = cont.querySelector('.greeting-row');
    if (ref) ref.insertAdjacentElement('afterend', caja); else cont.prepend(caja);
    try {
      const hoy = hoyISO();
      const [{ data: citas }, { data: profs }] = await Promise.all([
        client.from('agenda_citas').select('id, cliente_nombre, estado, venta_id, agenda_citas_servicios(hora_inicio, duracion_min, profesional_id, servicio_nombre)').eq('auth_user_id', R.uid).eq('fecha', hoy).neq('estado', 'cancelada').limit(300),
        client.from('agenda_profesionales').select('id, nombre, color, activo').eq('auth_user_id', R.uid).eq('activo', true).order('orden'),
      ]);
      const lista = (citas || []).map(c => {
        const s = (c.agenda_citas_servicios || []).slice().sort((a, b) => String(a.hora_inicio).localeCompare(String(b.hora_inicio)));
        return { c, s, hora: s[0] ? String(s[0].hora_inicio).slice(0, 5) : '' };
      }).sort((a, b) => a.hora.localeCompare(b.hora));
      const ahora = new Date(); const hhmm = String(ahora.getHours()).padStart(2, '0') + ':' + String(ahora.getMinutes()).padStart(2, '0');
      const pendientes = lista.filter(x => !['completada', 'no_asistio'].includes(x.c.estado));
      const prox = pendientes.find(x => x.hora >= hhmm) || null;
      const nombreDe = id => ((profs || []).find(p => p.id === id) || {}).nombre || '';
      const porProf = (profs || []).map(p => ({ p, n: lista.filter(x => x.s.some(s => s.profesional_id === p.id)).length }));
      const plural = R.palabra('profesionales', 'Barberos').toLowerCase();
      caja.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">
          <div><div style="font-size:16px;font-weight:700">💈 Hoy en tu barbería</div>
            <div style="font-size:13px;color:var(--text-muted,#64748b)">${lista.length ? `${lista.length} cita${lista.length === 1 ? '' : 's'} · ${pendientes.length} por atender` : 'Todavía no hay citas para hoy.'}</div></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <a href="agenda.html" class="rb-btn" style="padding:9px 14px;border-radius:10px;background:var(--accent,#2563eb);color:#fff;font-weight:600;font-size:13.5px;text-decoration:none">📅 Abrir agenda</a></div>
        </div>
        ${prox ? `<div style="padding:12px;border-radius:12px;background:var(--accent-soft,rgba(37,99,235,.1));margin-bottom:12px;display:flex;gap:12px;align-items:center">
            <div style="font-size:22px;font-weight:800">${esc(prox.hora)}</div>
            <div style="min-width:0"><div style="font-weight:700">Próxima: ${esc(prox.c.cliente_nombre || 'Cliente')}</div>
            <div style="font-size:13px;color:var(--text-muted,#64748b);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(prox.s.map(s => s.servicio_nombre).filter(Boolean).join(', '))}${nombreDe(prox.s[0] && prox.s[0].profesional_id) ? ' · con ' + esc(nombreDe(prox.s[0].profesional_id)) : ''}</div></div></div>` : ''}
        ${(profs || []).length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(150px,100%),1fr));gap:8px">${porProf.map(({ p, n }) => `
            <div style="display:flex;align-items:center;gap:8px;padding:10px;border:1px solid var(--border,#e2e8f0);border-radius:12px;min-width:0">
              <span style="width:10px;height:10px;border-radius:50%;background:${esc(p.color || '#a855f7')};flex-shrink:0"></span>
              <span style="font-weight:600;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${esc(p.nombre)}</span>
              <b style="font-size:15px">${n}</b></div>`).join('')}</div>`
          : `<div style="font-size:13.5px">Agrega a tus ${esc(plural)} en la Agenda (botón <b>👥 Profesionales</b>) para repartir las citas.</div>`}`;
    } catch (e) {
      caja.innerHTML = '<div style="font-size:13px;color:var(--text-muted,#64748b)">No se pudieron cargar las citas de hoy. <a href="agenda.html">Abrir agenda</a></div>';
    }
  }

  // ---------- Web360 (solo plan Empresa) ----------
  function planActual() {
    try { const c = JSON.parse(sessionStorage.getItem('n360_plan_' + R.uid) || 'null'); return c && c.v ? c.v.plan : null; } catch (_) { return null; }
  }
  const ICONO_WEB = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>';
  async function web360() {
    if (!R.uid || planActual() !== 'empresa') return;
    const nav = document.querySelector('.sidebar-nav');
    if (nav) {
      const items = [...nav.querySelectorAll('.nav-item')];
      const ruta = el => el.getAttribute('onclick') || el.getAttribute('href') || '';
      // en Empresa la página web reemplaza a Catálogo360 en el menú
      items.filter(el => /catalogo360\.html/.test(ruta(el))).forEach(el => { el.style.display = 'none'; el.classList.add('mg-oculto-modulo'); });
      if (!items.some(el => /web360\.html/.test(ruta(el)))) {
        const ref = items.find(el => /agenda\.html/.test(ruta(el)) && R.es('barberia')) || items.find(el => /dashboard\.html/.test(ruta(el)));
        const it = document.createElement('div');
        it.className = 'nav-item'; it.dataset.tooltip = 'Mi página web';
        it.setAttribute('onclick', "navigate('web360.html')");
        it.innerHTML = ICONO_WEB + '<span class="nav-label">Mi página web</span>';
        if (ref) ref.insertAdjacentElement('afterend', it); else nav.prepend(it);
      }
      // Aprobaciones del dueño (plan Empresa)
      const items2 = [...nav.querySelectorAll('.nav-item')];
      if (!items2.some(el => /aprobaciones\.html/.test(ruta(el)))) {
        const web = items2.find(el => /web360\.html/.test(ruta(el)));
        const ap = document.createElement('div');
        ap.className = 'nav-item'; ap.dataset.tooltip = 'Aprobaciones';
        ap.setAttribute('onclick', "navigate('aprobaciones.html')");
        ap.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg><span class="nav-label">Aprobaciones</span>';
        if (web) web.insertAdjacentElement('afterend', ap); else nav.prepend(ap);
      }
    }
    const archivo = (location.pathname.split('/').pop() || 'dashboard.html');
    if (/^(dashboard\.html)?$/.test(archivo)) { avisoAprobaciones(); tarjetaMetas(); }
    if (!/^(dashboard\.html|agenda\.html|hotel-reservaciones\.html)?$/.test(archivo)) return;
    try {
      const { data } = await client.rpc('web360_mi_sitio');
      const enHotel = /hotel-reservaciones\.html$/.test(archivo);
      const n = enHotel ? 0 : data && data.reservas_por_confirmar, np = enHotel ? 0 : (data && data.pedidos_por_confirmar) || 0, ne = (data && data.estadias_por_confirmar) || 0;
      if ((!n && !np && !ne) || document.getElementById('rb-web-res')) return;
      const cont = document.getElementById('content') || document.querySelector('.page-content'); if (!cont) return;
      const a = document.createElement('div');
      a.id = 'rb-web-res'; a.setAttribute('role', 'status');
      a.style.cssText = 'margin:0 0 14px;padding:12px 14px;border-radius:12px;background:rgba(234,179,8,.14);border:1px solid rgba(234,179,8,.45);font-size:14px;line-height:1.45';
      const partes = [];
      if (ne && !/agenda\.html$/.test(archivo)) partes.push(`🛏️ Tienes <b>${ne}</b> reserva${ne === 1 ? '' : 's'} de habitación desde tu página por confirmar. `
        + (enHotel ? 'Búscalas como <b>Pendiente</b> (dicen 🌐 Reservada desde tu página web), revisa y cámbialas a <b>Confirmada</b>.' : '<a href="hotel-reservaciones.html" style="font-weight:700">Ir a Reservaciones</a>'));
      if (np && !/agenda\.html$/.test(archivo)) partes.push(`🛍️ Tienes <b>${np}</b> pedido${np === 1 ? '' : 's'} de tu página web por confirmar. <a href="web360.html#pedidos" style="font-weight:700">Ver pedidos</a>`);
      if (n) partes.push(`🌐 Tienes <b>${n}</b> reserva${n === 1 ? '' : 's'} desde tu página web por confirmar. `
        + (/agenda\.html$/.test(archivo) ? 'Búscalas en la agenda (dicen <b>🌐 Reservada desde tu página web</b>), ábrelas y cambia el estado a <b>Confirmada</b>.' : '<a href="agenda.html" style="font-weight:700">Ir a la agenda</a>'));
      if (!partes.length) return;
      a.innerHTML = partes.join('<br>');
      const ref = cont.querySelector('#rb-hoy') || cont.querySelector('.greeting-row');
      if (ref) ref.insertAdjacentElement('afterend', a); else cont.prepend(a);
    } catch (_) {}
  }

  // Dashboard: solicitudes de aprobación esperando (solo lo ve el administrador o el dueño sin perfiles)
  async function avisoAprobaciones() {
    try {
      const pf = JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null');
      if (pf && pf.tipo !== 'admin') return;
      const { data } = await client.rpc('aprob_bandeja', { p_vista: 'pendientes' });
      const n = data && data.pendientes;
      if (!n || document.getElementById('rb-aprob')) return;
      const cont = document.getElementById('content'); if (!cont) return;
      const a = document.createElement('div');
      a.id = 'rb-aprob'; a.setAttribute('role', 'status');
      a.style.cssText = 'margin:0 0 14px;padding:12px 14px;border-radius:12px;background:rgba(59,130,246,.12);border:1px solid rgba(59,130,246,.4);font-size:14px;line-height:1.45';
      a.innerHTML = `✅ Tienes <b>${n}</b> solicitud${n === 1 ? '' : 'es'} esperando tu aprobación. <a href="aprobaciones.html" style="font-weight:700">Revisar ahora</a>`;
      const ref = cont.querySelector('#rb-hoy') || cont.querySelector('.greeting-row');
      if (ref) ref.insertAdjacentElement('afterend', a); else cont.prepend(a);
    } catch (_) {}
  }

  // Dashboard: avance de las metas del mes (solo si hay metas puestas; solo administrador)
  async function tarjetaMetas() {
    try {
      const pf = JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null');
      if (pf && pf.tipo !== 'admin') return;
      const { data: mv } = await client.rpc('metas_ver', { p_mes: null });
      if (!mv || !mv.permitido || !Object.keys(mv.metas || {}).length || document.getElementById('rb-metas')) return;
      const { data: rp } = await client.rpc('reporte_vendedores', { p_desde: mv.mes, p_hasta: mv.hoy });
      if (!rp || !rp.ok) return;
      const filas = rp.filas || [];
      const L = Object.entries(mv.metas).map(([id, meta]) => { const f = filas.find(x => x.vendedor_id === id) || {};
        const v = Math.max(0, Number(f.total || 0) - Number(f.devuelto || 0)); return { nombre: f.nombre || '', meta: Number(meta), v, pct: Number(meta) > 0 ? v / Number(meta) * 100 : 0 }; })
        .sort((a, b) => b.pct - a.pct).slice(0, 5);
      const cont = document.getElementById('content'); if (!cont) return;
      const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      const el = document.createElement('div');
      el.id = 'rb-metas';
      el.style.cssText = 'margin:0 0 14px;padding:14px 16px;border-radius:14px;background:var(--bg-surface,#fff);border:1px solid var(--border,#e2e8f0)';
      el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px"><b style="font-size:15px">🎯 Metas del mes</b><a href="vendedores.html#metas" style="font-size:13px;font-weight:600">Ver todo</a></div>`
        + L.map((x, i) => `<div style="display:grid;grid-template-columns:minmax(0,1fr) 2fr 48px;gap:10px;align-items:center;font-size:13.5px;margin:6px 0">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${['🥇', '🥈', '🥉'][i] && x.pct > 0 ? ['🥇', '🥈', '🥉'][i] + ' ' : ''}${esc(x.nombre)}</span>
            <span style="height:8px;border-radius:99px;background:var(--bg-hover,#f1f5f9);overflow:hidden"><i style="display:block;height:100%;width:${Math.min(100, x.pct)}%;background:${x.pct >= 100 ? '#16a34a' : 'var(--accent,#16a34a)'};border-radius:99px"></i></span>
            <b style="text-align:right">${Math.round(x.pct)}%</b></div>`).join('');
      const ref = cont.querySelector('#rb-aprob') || cont.querySelector('#rb-hoy') || cont.querySelector('.greeting-row');
      if (ref) ref.insertAdjacentElement('afterend', el); else cont.prepend(el);
    } catch (_) {}
  }

  cargar();
})();
