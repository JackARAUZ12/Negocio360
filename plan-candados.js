/* ============================================================
   PLAN-CANDADOS.JS — Configuración (29-dic-2026)
   En cuentas de planes nuevos (Negocio), marca con un candado los
   interruptores que el plan no trae y los paquetes de rubro que pasan
   del límite, con un aviso claro y WhatsApp. El servidor tiene el
   mismo candado (trg_plan_candado_config): esto es solo para que la
   persona entienda, nunca un interruptor que "no hace nada".
   Plan Clásico (todas las cuentas actuales): este archivo no hace nada.
   ============================================================ */
(function () {
  'use strict';
  const WA = '50581294177';
  // interruptor de Configuración → columna en configuracion_empresa
  const TOGGLES = {
    usa_modulo_hotel: 'hotel-toggle', usa_modulo_restaurante: 'rest-toggle', usa_modulo_farmacia: 'farmacia-toggle',
    usa_modulo_veterinaria: 'vet-toggle', usa_modulo_insumos: 'insumos-toggle', usa_modulo_agro: 'agro-toggle',
    usa_modulo_agua: 'agua-toggle', usa_modulo_taller: 'taller-toggle', usa_modulo_panaderia: 'panaderia-toggle',
    usa_modulo_comisiones: 'comisiones-toggle', usa_puntos: 'puntos-toggle', usa_modulo_recepcion: 'recepcion-toggle',
    usa_modulo_transporte: 'transporte-toggle', usa_modulo_mensajeria: 'mensajeria-toggle', usa_modulo_clinica: 'clinica-toggle',
    usa_modulo_microfinanciera: 'microfinanciera-toggle',
  };
  let plan = null;

  function css() {
    if (document.getElementById('plan-candados-css')) return;
    const st = document.createElement('style'); st.id = 'plan-candados-css';
    st.textContent = `.plan-bloq{position:relative}.plan-bloq .cfg-switch{opacity:.45;cursor:not-allowed}
      .plan-chip{display:inline-flex;align-items:center;gap:4px;margin-top:6px;font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:999px;background:#eef2ff;color:#3730a3;cursor:pointer;border:0}
      .plan-chip:hover{background:#e0e7ff}.plan-resumen{margin:0 0 14px;padding:12px 14px;border-radius:12px;background:#f1f5f9;color:#0f172a;font-size:13px;line-height:1.5}
      [data-theme="dark"] .plan-chip{background:#312e81;color:#e0e7ff}[data-theme="dark"] .plan-resumen{background:#1e293b;color:#e2e8f0}`;
    document.head.appendChild(st);
  }
  function aviso(titulo, texto) {
    const msg = encodeURIComponent('Hola, quiero ' + titulo + ' en Negocio360.');
    if (window.confirm(texto + '\n\n¿Quieres escribirnos por WhatsApp para activarlo?')) window.open('https://wa.me/' + WA + '?text=' + msg, '_blank', 'noopener');
  }
  function marcar(fila, motivo, titulo) {
    if (!fila || fila.classList.contains('plan-bloq')) return;
    fila.classList.add('plan-bloq');
    fila.dataset.planMotivo = motivo; fila.dataset.planTitulo = titulo;
    const destino = fila.querySelector('.cfg-row-sub') || fila.querySelector('.cfg-row-label') || fila;
    const chip = document.createElement('button');
    chip.type = 'button'; chip.className = 'plan-chip'; chip.textContent = '🔒 ' + (motivo === 'rubro' ? 'Límite de tu plan' : 'Plan Empresa');
    destino.insertAdjacentElement('afterend', chip);
  }
  function limpiar() {
    document.querySelectorAll('.plan-bloq').forEach(f => { f.classList.remove('plan-bloq'); delete f.dataset.planMotivo; });
    document.querySelectorAll('.plan-chip').forEach(c => c.remove());
  }
  // Un clic en una fila bloqueada nunca llega al interruptor: explica y ofrece WhatsApp.
  document.addEventListener('click', e => {
    const fila = e.target.closest && e.target.closest('.plan-bloq');
    if (!fila) return;
    if (!e.target.closest('.cfg-switch') && !e.target.closest('.plan-chip')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (fila.dataset.planMotivo === 'rubro') {
      const lim = plan && plan.limites ? plan.limites.rubros : 1;
      aviso('un paquete de rubro adicional', `Tu plan ${plan.nombre} incluye ${lim} paquete${lim === 1 ? '' : 's'} de rubro y ya ${lim === 1 ? 'lo usas' : 'los usas'}.\nPuedes apagar el que tienes para cambiarlo por este, o agregar otro paquete por US$${(plan.precios_adicionales && plan.precios_adicionales.rubro) || 5} al mes.`);
    } else {
      aviso(fila.dataset.planTitulo || 'un módulo del plan Empresa', `"${fila.dataset.planTitulo || 'Este módulo'}" es del plan Empresa. Tu plan ${plan.nombre} no lo incluye.`);
    }
  }, true);

  async function cargar(forzar) {
    if (!window.ModulosGuard || !window.supabase) return null;
    try {
      const client = window.sbClient || window.supabase.createClient('https://zvlincmqmmoclqhykejv.supabase.co', 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t');
      const { data: { session } } = await client.auth.getSession();
      if (!session) return null;
      plan = await window.ModulosGuard.cargarPlan(client, session.user.id, forzar);
    } catch (_) { plan = null; }
    return plan;
  }

  async function aplicar(forzar) {
    const p = await cargar(forzar);
    limpiar();
    if (!p || p.clasico !== false) return;   // Clásico y demás: nada cambia
    css();
    // 1) módulos del listado "Editar módulos" que el plan no trae
    (p.excluidos || []).forEach(k => {
      const fila = document.querySelector(`[data-modulo-row="${k}"]`);
      const lbl = fila && fila.querySelector('.cfg-row-label');
      marcar(fila, 'plan', lbl ? lbl.textContent.trim() : k);
    });
    // 2) interruptores propios que el plan no trae
    (p.flags_excluidos || []).forEach(f => {
      const t = TOGGLES[f] && document.getElementById(TOGGLES[f]);
      if (!t || t.checked) return;
      const fila = t.closest('.cfg-row'); const lbl = fila && fila.querySelector('.cfg-row-label');
      marcar(fila, 'plan', lbl ? lbl.textContent.trim() : f);
    });
    // 3) paquetes de rubro: si ya usa los que trae su plan, los demás (apagados) quedan con candado
    const usados = (p.rubros_permitidos || []).filter(f => { const t = TOGGLES[f] && document.getElementById(TOGGLES[f]); return t && t.checked; }).length;
    const lim = (p.limites && p.limites.rubros) || 0;
    if (usados >= lim) {
      (p.rubros_permitidos || []).forEach(f => {
        const t = TOGGLES[f] && document.getElementById(TOGGLES[f]);
        if (!t || t.checked) return;
        const fila = t.closest('.cfg-row'); const lbl = fila && fila.querySelector('.cfg-row-label');
        marcar(fila, 'rubro', lbl ? lbl.textContent.trim() : f);
      });
    }
    // 4) resumen del plan arriba de "Editar módulos"
    const lista = document.getElementById('cfg-modulos-lista');
    if (lista && !document.getElementById('plan-resumen')) {
      const u = p.uso || {}, l = p.limites || {};
      const div = document.createElement('div'); div.id = 'plan-resumen'; div.className = 'plan-resumen';
      div.innerHTML = `<b>Tu plan: ${p.nombre}</b> · Usuarios ${u.usuarios || 0} de ${l.usuarios || 0}${l.sucursales ? ` · Sucursales ${u.sucursales || 0} de ${l.sucursales}` : ''} · Bodegas ${u.bodegas || 0} de ${l.bodegas || 0} · Paquetes de rubro ${u.rubros || 0} de ${l.rubros || 0}`
        + ` · <a href="https://wa.me/${WA}?text=${encodeURIComponent('Hola, quiero ampliar mi plan de Negocio360.')}" target="_blank" rel="noopener">Ampliar mi plan</a>`;
      lista.parentNode.insertBefore(div, lista);
    }
  }

  // Se aplica al cargar y cada vez que se enciende o apaga un interruptor (cambia el conteo de rubros)
  let tAplicar = null;
  const programar = (ms, forzar) => { clearTimeout(tAplicar); tAplicar = setTimeout(() => aplicar(forzar), ms); };
  document.addEventListener('change', e => { if (e.target && e.target.matches && e.target.matches('input[type="checkbox"]')) programar(1200, true); });
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('.cfg-switch-track')) programar(1500, true); });
  const iniciar = () => { programar(1500, false); setTimeout(() => aplicar(false), 4000); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  window.PlanCandados = { aplicar };
})();
