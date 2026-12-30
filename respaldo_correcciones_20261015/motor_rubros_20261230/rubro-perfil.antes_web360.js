/* ============================================================
   RUBRO-PERFIL.JS — Negocio360 · acomoda el sistema según el rubro
   Solo lo carga modulos-guard para cuentas Negocio y Empresa.
   Lee rubro_mi_perfil() (rubros elegidos + funciones) y:
     * expone window.N360Rubro { listo, tiene(f), principal, palabra(k) }
     * Barbería: pone "Agenda" de primero en el menú y, en el
       Dashboard, la tarjeta "Hoy en tu barbería" con las citas del día.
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

  cargar();
})();
