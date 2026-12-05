/* ============================================================
   ADMIN-COBROS.JS — Negocio360 · Panel de administración
   Sección "Agenda de cobros": quién te debe pagar hoy, esta semana,
   en lo que queda del mes y quién está atrasado (y cuánto), con
   botón de WhatsApp con el mensaje ya escrito.
   CANDADOS
     - Usa EXACTAMENTE los mismos cálculos de vencimiento del Dashboard
       (getCicloAPagar, getNextCycleAfter, precioDe en admin.js): no hay
       dos lógicas distintas que puedan dar fechas diferentes.
     - Solo lee. "Marcar pagado" abre el MISMO flujo de siempre
       (openConfirmMarkPaid), con su confirmación y comprobante.
     - WhatsApp solo ABRE el chat con el mensaje escrito: tú decides si
       lo envías.
   ============================================================ */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = n => '$' + Number(n || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const $ = id => document.getElementById(id);
  const DIA = 86400000;
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DSEM = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const S = { cargando: false, filas: null, cobradoMes: 0, pagosMes: new Map(), grupo: 'todo', buscar: '', hora: null };

  const d0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const DLARGO = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const fLarga = d => `${DLARGO[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
  const fCorta = d => `${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`;
  const nombreDe = u => [u.nombre, u.apellido].filter(Boolean).join(' ') || u.email || 'Cliente';
  const primerNombre = u => String(u.nombre || '').trim().split(/\s+/)[0] || '';

  /* ---------------- Cálculo (misma lógica del Dashboard) ---------------- */
  function calcular(u, hoy) {
    if (u.plan !== 'premium' || u.estado_cuenta === 'cancelada' || !u.created_at) return null;
    if (/@negocio360\.internal$/i.test(u.email || '')) return null;
    const primer = getCicloAPagar(u, hoy);             // primer ciclo sin pagar
    if (!primer) return { u, alDia: true, unicoPagado: true };
    const vence = d0(primer);
    const precio = precioDe(u);
    const dias = Math.round((hoy - vence) / DIA);       // >0 = días de atraso
    // Ciclos vencidos sin pagar hasta hoy (un cliente puede deber varios meses)
    const vencidos = [];
    if (u.ciclo_facturacion === 'unico') { if (dias >= 0) vencidos.push(vence); }
    else {
      let c = vence, guard = 0;
      while (c && d0(c) <= hoy && guard++ < 36) { vencidos.push(d0(c)); c = getNextCycleAfter(u, c); }
    }
    return { u, vence, precio, dias, vencidos, deuda: vencidos.length * precio, suspendida: u.estado_cuenta === 'suspendida' };
  }

  function grupoDe(f, hoy) {
    if (f.alDia) return 'aldia';
    const finSemana = new Date(hoy.getTime() + 7 * DIA);
    const finMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0);
    if (f.dias >= 2 || (f.suspendida && f.dias >= 0)) return 'atrasado';
    if (f.dias >= 0) return 'hoy';                       // vence hoy o venció ayer (mismo criterio del Dashboard)
    if (f.vence <= finSemana) return 'semana';
    if (f.vence <= finMes) return 'mes';
    return 'aldia';
  }

  /* ---------------- Datos ---------------- */
  async function cargar() {
    const cont = $('cb-contenido'); if (!cont || S.cargando) return;
    S.cargando = true;
    if (!S.filas) cont.innerHTML = '<div class="cb-vacio">Cargando agenda…</div>';
    try {
      await loadUsers();                               // misma lista (y filtros) de la sección Usuarios
      const hoy = d0(new Date());
      const iniMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
      const { data: pagos, error } = await sb.from('plataforma_pagos').select('auth_user_id, monto, created_at').gte('created_at', iniMes.toISOString());
      if (error) throw error;
      const ids = new Set(allUsers.map(u => u.auth_user_id));
      S.pagosMes = new Map(); S.cobradoMes = 0;
      (pagos || []).forEach(p => {
        if (!ids.has(p.auth_user_id)) return;
        S.cobradoMes += Number(p.monto) || 0;
        const a = S.pagosMes.get(p.auth_user_id) || { n: 0, monto: 0, ultimo: null };
        a.n++; a.monto += Number(p.monto) || 0; if (!a.ultimo || p.created_at > a.ultimo) a.ultimo = p.created_at;
        S.pagosMes.set(p.auth_user_id, a);
      });
      S.filas = allUsers.map(u => calcular(u, hoy)).filter(Boolean).map(f => Object.assign(f, { g: grupoDe(f, hoy) }));
      S.hora = new Date();
      pintar();
    } catch (e) {
      console.error('[cobros]', e);
      cont.innerHTML = `<div class="cb-vacio">No se pudo cargar la agenda. ${esc(e && e.message || '')}<br><br><button type="button" class="btn-icon btn-primary btn-sm" onclick="AdminCobros.cargar()">Reintentar</button></div>`;
    } finally { S.cargando = false; }
  }

  /* ---------------- Mensajes de WhatsApp ---------------- */
  function mensaje(f) {
    const hola = `Hola${primerNombre(f.u) ? ' ' + primerNombre(f.u) : ''}, le saludamos de Negocio360 👋`;
    const negocio = f.u.nombre_negocio ? ` de ${f.u.nombre_negocio}` : '';
    const cierre = 'Cuando realice el pago, por favor envíenos el comprobante por aquí. ¡Muchas gracias por su preferencia!';
    const ciclo = f.u.ciclo_facturacion === 'anual' ? 'anualidad' : f.u.ciclo_facturacion === 'unico' ? 'pago' : 'mensualidad';
    if (f.g === 'atrasado') {
      const n = f.vencidos.length;
      const que = n > 1 ? `${n} ${ciclo === 'anualidad' ? 'anualidades' : 'mensualidades'} pendientes (desde el ${fLarga(f.vence)})` : `la ${ciclo} que venció el ${fLarga(f.vence)}`;
      return `${hola}\n\nLe recordamos que su cuenta${negocio} tiene ${que}, por un total de ${usd(f.deuda)}.\n\n${cierre}`;
    }
    if (f.g === 'hoy') {
      return `${hola}\n\nLe recordamos que su ${ciclo}${negocio} de ${usd(f.precio)} vence ${f.dias === 0 ? 'hoy' : 'desde ayer'} (${fLarga(f.vence)}).\n\n${cierre}`;
    }
    return `${hola}\n\nLe recordamos que su próxima ${ciclo}${negocio} de ${usd(f.precio)} vence el ${fLarga(f.vence)}.\n\n${cierre}`;
  }

  /* ---------------- Pintar ---------------- */
  const GRUPOS = [
    ['atrasado', '🔴 Atrasados', 'Ya pasó su fecha de pago (o la cuenta está suspendida por falta de pago)'],
    ['hoy', '🟠 Pagan hoy', 'Vence hoy o venció ayer'],
    ['semana', '🔵 Esta semana', 'Vence en los próximos 7 días'],
    ['mes', '⚪ Resto del mes', 'Vence más adelante este mes'],
  ];

  function pintar() {
    const cont = $('cb-contenido'); if (!cont || !S.filas) return;
    const hoy = d0(new Date());
    const iniMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    const finMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0);
    const F = S.filas;
    const pendientes = F.filter(f => f.g !== 'aldia');
    // Deuda vieja (meses anteriores) vs lo que vence este mes
    let atrasMeses = 0, venceEsteMes = 0;
    F.forEach(f => {
      if (f.alDia) return;
      f.vencidos.forEach(v => { if (v < iniMes) atrasMeses += f.precio; else venceEsteMes += f.precio; });
      // lo que vence más adelante en este mes (aún no vencido)
      if (!f.vencidos.length && f.vence <= finMes) venceEsteMes += f.precio;
      else if (f.vencidos.length && u_siguienteEnMes(f, finMes)) venceEsteMes += f.precio;
    });
    const nAtr = F.filter(f => f.g === 'atrasado');
    const alDia = F.filter(f => f.g === 'aldia').length;
    const meta = S.cobradoMes + venceEsteMes;
    const pct = meta > 0 ? Math.round(S.cobradoMes / meta * 100) : 0;

    cont.innerHTML = `
      <div class="cb-kpis">
        <div class="cb-kpi ok"><div class="cb-kpi-lbl">Cobrado en ${MESES[hoy.getMonth()]}</div><div class="cb-kpi-val">${usd(S.cobradoMes)}</div>
          <div class="cb-prog" title="${pct}% de lo que toca cobrar este mes"><div style="width:${Math.min(100, pct)}%"></div></div><div class="cb-kpi-sub">${pct}% de ${usd(meta)} que toca este mes</div></div>
        <div class="cb-kpi"><div class="cb-kpi-lbl">Falta cobrar de este mes</div><div class="cb-kpi-val">${usd(venceEsteMes)}</div><div class="cb-kpi-sub">Mensualidades que vencen en ${MESES[hoy.getMonth()]} y no se han pagado</div></div>
        <div class="cb-kpi ${atrasMeses ? 'mal' : ''}"><div class="cb-kpi-lbl">Deuda de meses anteriores</div><div class="cb-kpi-val">${usd(atrasMeses)}</div><div class="cb-kpi-sub">${nAtr.length} cliente${nAtr.length === 1 ? '' : 's'} atrasado${nAtr.length === 1 ? '' : 's'} en total</div></div>
        <div class="cb-kpi"><div class="cb-kpi-lbl">Clientes al día</div><div class="cb-kpi-val">${alDia} <span class="cb-de">de ${F.length}</span></div><div class="cb-kpi-sub">Premium sin nada pendiente hasta fin de mes</div></div>
      </div>
      ${calendario(hoy, iniMes, finMes)}
      <div class="cb-card">
        <div class="cb-barra">
          <div class="cb-tabs" role="group" aria-label="Filtrar">
            ${[['todo', 'Todo', pendientes.length], ...GRUPOS.map(([k, t]) => [k, t.replace(/^\S+\s/, ''), F.filter(f => f.g === k).length]), ['pagaron', 'Ya pagaron este mes', S.pagosMes.size]]
              .map(([k, t, n]) => `<button type="button" data-cb-g="${k}" class="${S.grupo === k ? 'activo' : ''}">${esc(t)} <span>${n}</span></button>`).join('')}
          </div>
          <input type="search" id="cb-buscar" class="form-control" placeholder="Buscar cliente o negocio…" value="${esc(S.buscar)}" autocomplete="off"/>
        </div>
        <div id="cb-lista"></div>
      </div>
      <p class="cb-pie">Actualizado ${S.hora.toLocaleTimeString('es-NI', { hour: 'numeric', minute: '2-digit' })} · Solo plan Premium (las pruebas no pagan). Fechas con el mismo cálculo del Dashboard y de "Marcar pagado": día de registro o el "Día de pago" que le pusiste. Montos en US$ según el precio de cada cliente.</p>`;

    cont.querySelectorAll('[data-cb-g]').forEach(b => b.addEventListener('click', () => { S.grupo = b.dataset.cbG; pintar(); }));
    cont.querySelectorAll('[data-cb-dia]').forEach(b => b.addEventListener('click', () => { S.buscar = ''; S.grupo = 'dia:' + b.dataset.cbDia; pintar(); }));
    $('cb-buscar').addEventListener('input', e => { S.buscar = e.target.value; pintarLista(); });
    pintarLista();
  }

  // ¿Al cliente atrasado le vence OTRO ciclo más adelante dentro de este mes?
  function u_siguienteEnMes(f, finMes) {
    if (f.u.ciclo_facturacion === 'unico') return false;
    const ult = f.vencidos[f.vencidos.length - 1];
    const sig = getNextCycleAfter(f.u, ult);
    return sig && d0(sig) <= finMes;
  }

  function calendario(hoy, iniMes, finMes) {
    const porDia = new Map();
    S.filas.forEach(f => {
      if (f.alDia) return;
      const fechas = f.vencidos.filter(v => v >= iniMes).slice();
      if (!f.vencidos.length && f.vence <= finMes) fechas.push(f.vence);
      if (f.vencidos.length && u_siguienteEnMes(f, finMes)) fechas.push(d0(getNextCycleAfter(f.u, f.vencidos[f.vencidos.length - 1])));
      fechas.forEach(v => { const k = v.getDate(); const a = porDia.get(k) || { n: 0, m: 0 }; a.n++; a.m += f.precio; porDia.set(k, a); });
    });
    const celdas = [];
    for (let i = 0; i < iniMes.getDay(); i++) celdas.push('<div class="cb-dia vacio"></div>');
    for (let d = 1; d <= finMes.getDate(); d++) {
      const a = porDia.get(d); const esHoy = d === hoy.getDate(); const pasado = d < hoy.getDate();
      const cls = ['cb-dia', esHoy ? 'hoy' : '', a ? (pasado ? 'debe' : 'toca') : '', S.grupo === 'dia:' + d ? 'sel' : ''].join(' ');
      celdas.push(a
        ? `<button type="button" class="${cls}" data-cb-dia="${d}" title="${a.n} cobro${a.n > 1 ? 's' : ''} sin pagar · ${usd(a.m)}"><b>${d}</b><span>${a.n} · ${usd(a.m)}</span></button>`
        : `<div class="${cls}"><b>${d}</b></div>`);
    }
    return `<div class="cb-card cb-cal-card"><div class="cb-card-h"><div class="cb-card-t">Calendario de ${MESES[hoy.getMonth()]}</div>
      <div class="cb-card-s">Cobros que faltan, día por día. <span class="cb-ley debe"></span> ya venció sin pagar · <span class="cb-ley toca"></span> por vencer. Toca un día para ver quiénes son.</div></div>
      <div class="cb-cal">${DSEM.map(x => `<div class="cb-dsem">${x}</div>`).join('')}${celdas.join('')}</div></div>`;
  }

  function pintarLista() {
    const box = $('cb-lista'); if (!box) return;
    const q = S.buscar.trim().toLowerCase();
    let L;
    if (S.grupo === 'pagaron') {
      L = S.filas.filter(f => S.pagosMes.has(f.u.auth_user_id));
      if (q) L = L.filter(f => `${nombreDe(f.u)} ${f.u.nombre_negocio || ''}`.toLowerCase().includes(q));
      box.innerHTML = L.length ? L.sort((a, b) => S.pagosMes.get(b.u.auth_user_id).ultimo.localeCompare(S.pagosMes.get(a.u.auth_user_id).ultimo)).map(f => {
        const p = S.pagosMes.get(f.u.auth_user_id);
        return `<div class="cb-item"><div class="cb-av ok">✓</div><div class="cb-info"><div class="cb-nom">${esc(nombreDe(f.u))}</div><div class="cb-sub">${esc(f.u.nombre_negocio || '')}${f.alDia ? '' : ' · aún le falta otro ciclo'}</div></div>
          <div class="cb-monto"><b>${usd(p.monto)}</b><span>Pagó el ${fCorta(new Date(p.ultimo))}${p.n > 1 ? ` (${p.n} pagos)` : ''}</span></div>
          <div class="cb-acc"><button type="button" class="btn-icon btn-ghost btn-sm" data-cb-ficha="${esc(f.u.id)}">Ficha</button></div></div>`;
      }).join('') : '<div class="cb-vacio">Nadie ha pagado todavía este mes.</div>';
      enlazar(box); return;
    }
    if (S.grupo.startsWith('dia:')) {
      const d = Number(S.grupo.slice(4)); const hoy = d0(new Date());
      const finMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0);
      L = S.filas.filter(f => !f.alDia && (f.vencidos.some(v => v.getDate() === d && v.getMonth() === hoy.getMonth() && v.getFullYear() === hoy.getFullYear())
        || (!f.vencidos.length && f.vence.getDate() === d && f.vence <= finMes)
        || (f.vencidos.length && u_siguienteEnMes(f, finMes) && d0(getNextCycleAfter(f.u, f.vencidos[f.vencidos.length - 1])).getDate() === d)));
    } else {
      L = S.filas.filter(f => S.grupo === 'todo' ? f.g !== 'aldia' : f.g === S.grupo);
    }
    if (q) L = L.filter(f => `${nombreDe(f.u)} ${f.u.nombre_negocio || ''} ${f.u.email || ''}`.toLowerCase().includes(q));
    const orden = { atrasado: 0, hoy: 1, semana: 2, mes: 3 };
    L.sort((a, b) => (orden[a.g] - orden[b.g]) || (a.g === 'atrasado' ? b.deuda - a.deuda || b.dias - a.dias : a.vence - b.vence));
    if (!L.length) { box.innerHTML = `<div class="cb-vacio">${S.grupo === 'atrasado' ? '¡Nadie está atrasado! 🎉' : 'No hay cobros en esta lista.'}</div>`; return; }
    const titulo = S.grupo.startsWith('dia:') ? `<div class="cb-gtit">Cobros del día ${S.grupo.slice(4)} <button type="button" class="btn-icon btn-ghost btn-sm" data-cb-g2="todo">Ver todo</button></div>` : '';
    let ultimoG = null;
    box.innerHTML = titulo + L.map(f => {
      const cab = (S.grupo === 'todo' && f.g !== ultimoG) ? (() => { ultimoG = f.g; const g = GRUPOS.find(x => x[0] === f.g); return `<div class="cb-gtit">${g[1]} <small>${g[2]}</small></div>`; })() : '';
      const tel = normalizarNumeroWhatsApp(f.u.telefono);
      let estado, monto;
      if (f.g === 'atrasado') {
        estado = `<span class="cb-tag mal">${f.dias > 0 ? `${f.dias} día${f.dias === 1 ? '' : 's'} de atraso` : 'Atrasado'}</span>${f.suspendida ? '<span class="cb-tag gris">Suspendida</span>' : ''}`;
        monto = `<b>${usd(f.deuda)}</b><span>${f.vencidos.length > 1 ? `${f.vencidos.length} ciclos × ${usd(f.precio)}` : `Venció ${fCorta(f.vence)}`}</span>`;
      } else if (f.g === 'hoy') {
        estado = `<span class="cb-tag hoy">${f.dias === 0 ? 'Vence hoy' : 'Venció ayer'}</span>`;
        monto = `<b>${usd(f.precio)}</b><span>${fCorta(f.vence)}</span>`;
      } else {
        const n = Math.round((f.vence - d0(new Date())) / DIA);
        estado = `<span class="cb-tag info">En ${n} día${n === 1 ? '' : 's'}</span>`;
        monto = `<b>${usd(f.precio)}</b><span>${fLarga(f.vence)}</span>`;
      }
      const ciclo = f.u.ciclo_facturacion === 'anual' ? ' · Anual' : f.u.ciclo_facturacion === 'unico' ? ' · Pago único' : '';
      const wa = tel
        ? `<a class="btn-icon btn-sm cb-wa" href="https://wa.me/${tel}?text=${encodeURIComponent(mensaje(f))}" target="_blank" rel="noopener" title="Abre WhatsApp con el mensaje escrito; tú decides si lo envías">WhatsApp</a>`
        : `<button type="button" class="btn-icon btn-ghost btn-sm" disabled title="Este cliente no tiene teléfono guardado">Sin teléfono</button>`;
      return `${cab}<div class="cb-item">
        <div class="cb-av ${f.g}">${esc(nombreDe(f.u).charAt(0).toUpperCase())}</div>
        <div class="cb-info"><div class="cb-nom">${esc(nombreDe(f.u))}</div><div class="cb-sub">${esc(f.u.nombre_negocio || '')}${ciclo}</div><div class="cb-tags">${estado}</div></div>
        <div class="cb-monto">${monto}</div>
        <div class="cb-acc">${wa}
          <button type="button" class="btn-icon btn-ghost btn-sm" data-cb-copiar="${esc(f.u.id)}" title="Copiar el mensaje para enviarlo por otro medio">Copiar mensaje</button>
          <button type="button" class="btn-icon btn-primary btn-sm" data-cb-pagado="${esc(f.u.id)}" title="Abre la confirmación de siempre: registra el pago y envía el comprobante">Marcar pagado</button>
          <button type="button" class="btn-icon btn-ghost btn-sm" data-cb-ficha="${esc(f.u.id)}">Ficha</button>
        </div></div>`;
    }).join('');
    enlazar(box);
  }

  function enlazar(box) {
    box.querySelectorAll('[data-cb-pagado]').forEach(b => b.addEventListener('click', () => openConfirmMarkPaid(b.dataset.cbPagado)));
    box.querySelectorAll('[data-cb-ficha]').forEach(b => b.addEventListener('click', () => viewUser(b.dataset.cbFicha)));
    box.querySelectorAll('[data-cb-g2]').forEach(b => b.addEventListener('click', () => { S.grupo = b.dataset.cbG2; pintar(); }));
    box.querySelectorAll('[data-cb-copiar]').forEach(b => b.addEventListener('click', async () => {
      const f = S.filas.find(x => x.u.id === b.dataset.cbCopiar); if (!f) return;
      try { await navigator.clipboard.writeText(mensaje(f)); toast('Mensaje copiado', 'Pégalo donde quieras enviarlo', 'success'); }
      catch (_) { toast('No se pudo copiar', 'Tu navegador no dejó copiar al portapapeles', 'warning'); }
    }));
  }

  // Tras "Marcar pagado" (admin.js ya actualizó allUsers), se recalcula sin recargar todo.
  function refrescar() {
    if (!S.filas || !$('page-agenda-cobros')?.classList.contains('active')) return;
    cargar();
  }

  function iniciar() { const b = $('cb-actualizar'); if (b) b.addEventListener('click', cargar); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();

  window.AdminCobros = { cargar, refrescar, _S: S, _mensaje: mensaje };
})();
