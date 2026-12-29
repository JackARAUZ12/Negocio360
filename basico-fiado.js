/* ============================================================
   BASICO-FIADO.JS — Negocio360 Base · Fiado (cuentas de clientes)
   - Clientes con su deuda, límite de crédito y teléfono.
   - Vender fiado: desde aquí ("Fiar") o en Vender eligiendo "Fiado".
   - Abonos en UNA sola operación del servidor (basico_fiado_abonar): entran
     a Caja, se aplican del fiado más antiguo al más nuevo y quedan en el
     historial. Con clave: doble clic o caída de internet nunca duplican.
   - Estado de cuenta con saldo corrido, impresión y recordatorio por WhatsApp.
   Usa las MISMAS tablas del sistema completo (clientes, fiados, fiado_pagos).
   ============================================================ */
(function () {
  'use strict';
  const N = window.BN, B = window.B;
  const { sb, esc, r2, dinero, iniciales, colorDe, uuid, I, toast, msgError, modal, confirmar, conBoton, rpcSegura, leer } = N;
  const $ = N.$;
  const puede = x => N.puede(x);
  const F = { q: '', filtro: 'deuda', lista: [] };
  const fecha = d => d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('es-NI', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const dias = d => d ? Math.max(0, Math.floor((Date.now() - new Date(d + 'T12:00:00').getTime()) / 864e5)) : 0;
  function telWa(t) { let d = String(t || '').replace(/\D/g, ''); if (d.length === 8) d = '505' + d; return d.length >= 10 ? d : ''; }

  async function fiado(main) {
    if (!puede('fiado')) { N.ir('inicio'); return; }
    main.innerHTML = `${tipFiado()}<div class="v-cab"><div><h1>Fiado</h1><p>Lo que te deben tus clientes y sus abonos.</p></div>
        ${puede('fiado.clientes') ? `<div class="v-acc"><button class="btn btn-pri btn-lg" type="button" id="f-nuevo">${I.mas}Nuevo cliente</button></div>` : ''}</div>
      <div class="grid g3" id="f-kpis" style="margin-bottom:16px"></div>
      <div class="pos-buscar" style="position:static"><input class="inp" id="f-q" type="search" placeholder="Buscar cliente por nombre o teléfono…" autocomplete="off" aria-label="Buscar cliente"></div>
      <div class="chips" id="f-filtros"></div>
      <div id="f-lista"><div class="giro" style="margin:30px auto"></div></div>`;
    const bn = $('f-nuevo'); if (bn) bn.onclick = () => formCliente(null, () => fiado(main));
    const q = $('f-q'); q.value = F.q; q.oninput = () => { F.q = q.value; pintar(); };
    try { F.lista = await leer(sb.rpc('basico_fiado_clientes')); if (main.dataset.v === 'fiado') pintar(); }
    catch (e) { $('f-lista').innerHTML = `<div class="b-banda mal">${esc(msgError(e))}</div>`; }
    function pintar() {
      const L = F.lista.filter(c => c.activo !== false);
      const conDeuda = L.filter(c => Number(c.deuda) > 0.004);
      const total = conDeuda.reduce((a, c) => a + Number(c.deuda), 0);
      const pasados = L.filter(c => Number(c.limite_credito) > 0 && Number(c.deuda) > Number(c.limite_credito) + 0.004);
      const viejo = conDeuda.reduce((a, c) => Math.max(a, dias(c.debe_desde)), 0);
      $('f-kpis').innerHTML = `<div class="kpi ac"><span class="ki">📒</span><small>Te deben en total</small><b class="num">${dinero(total)}</b><em>${conDeuda.length} cliente${conDeuda.length === 1 ? '' : 's'} con deuda</em></div>
        <div class="kpi"><span class="ki">⏳</span><small>Deuda más antigua</small><b class="num">${viejo ? viejo + ' día' + (viejo === 1 ? '' : 's') : '—'}</b><em>desde el primer fiado sin pagar</em></div>
        <div class="kpi"><span class="ki">⚠️</span><small>Pasados de su límite</small><b class="num">${pasados.length}</b><em>de ${L.length} clientes</em></div>`;
      $('f-filtros').innerHTML = [['deuda', `Con deuda (${conDeuda.length})`], ['todos', `Todos (${L.length})`], ['limite', `Pasados de límite (${pasados.length})`]]
        .map(([k, t]) => `<button class="chip ${F.filtro === k ? 'act' : ''}" type="button" data-f="${k}">${t}</button>`).join('');
      $('f-filtros').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { F.filtro = b.dataset.f; pintar(); } };
      const t = F.q.trim().toLowerCase();
      const base = F.filtro === 'deuda' ? conDeuda : F.filtro === 'limite' ? pasados : L;
      const vis = base.filter(c => !t || c.nombre.toLowerCase().includes(t) || (c.telefono || '').includes(t) || (c.whatsapp || '').includes(t));
      $('f-lista').innerHTML = vis.length ? `<div class="f-tabla"><table class="tabla"><thead><tr><th>Cliente</th><th class="solo-pc">Teléfono</th><th class="solo-pc">Debe desde</th><th class="solo-pc">Último abono</th><th class="der">Debe</th></tr></thead><tbody>
        ${vis.map(c => { const d = Number(c.deuda), lim = Number(c.limite_credito), pasa = lim > 0 && d > lim + 0.004;
          return `<tr data-c="${esc(c.id)}" style="cursor:pointer"><td><div class="pn" style="display:flex;gap:10px;align-items:center"><span class="b-av" style="background:${colorDe(c.nombre)}">${esc(iniciales(c.nombre))}</span><div style="min-width:0"><b>${esc(c.nombre)}</b><br><small style="color:var(--tx3)">${d > 0.004 ? (c.debe_desde ? 'Hace ' + dias(c.debe_desde) + ' días' : '') : 'Al día'}${lim > 0 ? ' · límite ' + dinero(lim) : ''}</small></div></div></td>
            <td class="solo-pc">${esc(c.telefono || c.whatsapp || '—')}</td><td class="solo-pc">${d > 0.004 ? fecha(c.debe_desde) : '—'}</td><td class="solo-pc">${c.ultimo_abono ? fecha(c.ultimo_abono) : '—'}</td>
            <td class="der num"><b style="color:${d > 0.004 ? (pasa ? 'var(--mal)' : 'var(--tx)') : 'var(--ok)'}">${d > 0.004 ? dinero(d) : 'Al día'}</b>${pasa ? '<br><span class="pill mal">Pasó su límite</span>' : ''}</td></tr>`; }).join('')}
        </tbody></table></div>`
        : `<div class="vacio"><b>📒</b>${L.length ? (F.filtro === 'deuda' ? '¡Nadie te debe! 🎉' : 'Nadie con ese nombre.') : 'Todavía no tienes clientes.'}${!L.length && puede('fiado.clientes') ? '<br><br><button class="btn btn-pri" type="button" id="f-nuevo2">Agregar mi primer cliente</button>' : ''}</div>`;
      const b2 = $('f-nuevo2'); if (b2) b2.onclick = () => formCliente(null, () => fiado(main));
      const tb = main.querySelector('.f-tabla tbody'); if (tb) tb.onclick = e => { const tr = e.target.closest('[data-c]'); if (tr) detalle(tr.dataset.c, () => fiado(main)); };
    }
  }
  function tipFiado() {
    let visto = false; try { visto = localStorage.getItem('n360b_tip_fiado') === '1'; } catch (_) {}
    if (visto) return '';
    return `<div class="tip" data-tip="fiado"><span class="ico">📒</span><div><b>Cómo funciona el fiado</b><ol>
      <li>Agrega a tu cliente con su teléfono y, si quieres, un límite de crédito.</li>
      <li>Para fiar, en Vender elige "Fiado" al cobrar (o toca "Fiar" en el cliente).</li>
      <li>Cuando te pague, toca "Recibir abono": el dinero entra a la caja y su deuda baja.</li></ol></div>
      <button class="cerrar" type="button" aria-label="Entendido" data-cerrar-tip>✕</button></div>`;
  }

  /* ---------- detalle del cliente y estado de cuenta ---------- */
  async function detalle(id, despues) {
    const m = modal({ titulo: 'Cliente', ancho: true, html: '<div class="giro" style="margin:30px auto"></div>', alCerrar: () => { if (m._cambio && despues) despues(); } });
    const cargar = async () => {
      try {
        const [lista, ec] = await Promise.all([leer(sb.rpc('basico_fiado_clientes')), leer(sb.rpc('basico_fiado_estado_cuenta', { p_cliente_id: id }))]);
        const c = lista.find(x => x.id === id); if (!c) { m.q('.modal-cuerpo').innerHTML = '<div class="b-banda mal">Cliente no encontrado.</div>'; return; }
        const d = Number(c.deuda), lim = Number(c.limite_credito);
        const movs = [].concat((ec.cargos || []).map(x => ({ t: 'c', f: x.creado, monto: Number(x.monto), d: x })), (ec.abonos || []).map(x => ({ t: 'a', f: x.fecha, monto: Number(x.monto), d: x })))
          .sort((a, b) => String(a.f).localeCompare(String(b.f)));
        let saldo = 0; movs.forEach(x => { saldo = r2(saldo + (x.t === 'c' ? x.monto : -x.monto)); x.saldo = saldo; });
        const wa = telWa(c.whatsapp || c.telefono);
        m.q('.modal-cab h3').textContent = c.nombre;
        m.q('.modal-cuerpo').innerHTML = `
          <div class="f-cab"><div class="f-deuda ${d > 0.004 ? '' : 'ok'}"><small>${d > 0.004 ? 'Debe' : 'Está al día'}</small><b class="num">${dinero(d)}</b>
            <em>${lim > 0 ? `Límite ${dinero(lim)} · disponible ${dinero(Math.max(0, r2(lim - d)))}` : 'Sin límite de crédito'}</em></div>
            <div class="f-datos">${c.telefono ? `<div>📞 ${esc(c.telefono)}</div>` : ''}${c.whatsapp && c.whatsapp !== c.telefono ? `<div>💬 ${esc(c.whatsapp)}</div>` : ''}${c.notas ? `<div>📝 ${esc(c.notas)}</div>` : ''}${d > 0.004 && c.debe_desde ? `<div>⏳ Debe desde el ${fecha(c.debe_desde)} (${dias(c.debe_desde)} días)</div>` : ''}</div></div>
          <div class="f-acciones">
            ${puede('fiado.abonar') && d > 0.004 ? `<button class="btn btn-ok btn-lg" type="button" id="d-abonar">💵 Recibir abono</button>` : ''}
            ${puede('vender') ? `<button class="btn btn-sec btn-lg" type="button" id="d-fiar">${I.vender}Fiar (vender)</button>` : ''}
            ${wa && d > 0.004 ? `<button class="btn btn-sec" type="button" id="d-wa">${I.wa}Recordar por WhatsApp</button>` : ''}
            <button class="btn btn-sec" type="button" id="d-imp">${I.impr}Estado de cuenta</button>
            ${puede('fiado.clientes') ? `<button class="btn btn-ghost" type="button" id="d-edit">Editar cliente</button>` : ''}
          </div>
          <h4 style="font:700 15px var(--fh);margin:18px 0 8px">Movimientos</h4>
          <div style="overflow-x:auto"><table class="tabla"><thead><tr><th>Fecha</th><th>Detalle</th><th class="der">Fiado</th><th class="der">Abono</th><th class="der">Saldo</th></tr></thead><tbody>
            ${movs.slice().reverse().map(x => `<tr><td>${fecha(x.f)}<br><small style="color:var(--tx3)">${new Date(x.f).toLocaleTimeString('es-NI', { hour: 'numeric', minute: '2-digit' })}</small></td>
              <td>${x.t === 'c' ? `<b>${esc(x.d.venta || 'Fiado')}</b><br><small style="color:var(--tx3)">${esc(x.d.descripcion || '')}</small>` : `<b>Abono</b><br><small style="color:var(--tx3)">${esc(x.d.metodo || '')}</small>`}</td>
              <td class="der num">${x.t === 'c' ? dinero(x.monto) : ''}</td><td class="der num" style="color:var(--ok)">${x.t === 'a' ? dinero(x.monto) : ''}</td><td class="der num"><b>${dinero(x.saldo)}</b></td></tr>`).join('') || '<tr><td colspan="5"><div class="vacio">Sin movimientos todavía.</div></td></tr>'}
          </tbody></table></div>`;
        const ba = m.q('#d-abonar'); if (ba) ba.onclick = () => abonar(c, () => { m._cambio = true; cargar(); });
        const bf = m.q('#d-fiar'); if (bf) bf.onclick = () => { if (!lim || d < lim) { window.BVistas._fiarA({ id: c.id, nombre: c.nombre, deuda: d, limite: lim }); m.cerrar(); } else toast('Llegó a su límite de crédito. Cobra un abono primero.', 'av'); };
        const bw = m.q('#d-wa'); if (bw) bw.onclick = () => window.open(`https://wa.me/${wa}?text=${encodeURIComponent(`Hola ${c.nombre}, le saludamos de ${B.cfg.nombre_comercial || 'nuestro negocio'}. Le recordamos que tiene un saldo pendiente de ${dinero(d)}. ¡Muchas gracias!`)}`, '_blank', 'noopener');
        m.q('#d-imp').onclick = () => imprimirEstado(c, movs);
        const be = m.q('#d-edit'); if (be) be.onclick = () => formCliente(c, () => { m._cambio = true; cargar(); });
      } catch (e) { m.q('.modal-cuerpo').innerHTML = `<div class="b-banda mal">${esc(msgError(e))}</div>`; }
    };
    cargar();
  }

  /* ---------- recibir abono (una sola operación, sin duplicar) ---------- */
  function abonar(c, despues) {
    const d = Number(c.deuda);
    const metodos = B.metodos.length ? B.metodos : [{ id: null, nombre: 'Efectivo' }];
    let met = metodos.find(x => /efectivo/i.test(x.nombre)) || metodos[0];
    const clave = uuid();   // la MISMA clave en todos los intentos: el servidor nunca la registra dos veces
    const m = modal({
      titulo: 'Recibir abono',
      html: `<p style="color:var(--tx2);font-size:14px;margin-bottom:12px"><b>${esc(c.nombre)}</b> debe <b class="num">${dinero(d)}</b></p>
        <label class="campo"><span>¿Cuánto abona?</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp grande num" id="ab-m" inputmode="decimal" placeholder="0.00" autofocus></div></label>
        <div class="billetes" style="margin:-6px 0 12px"><button type="button" data-todo>Paga todo (${dinero(d)})</button></div>
        <div class="campo"><span>¿Cómo paga?</span><div class="metodos">${metodos.slice(0, 5).map(x => `<button type="button" class="metodo ${x === met ? 'act' : ''}" data-m="${esc(x.id || '')}">${esc(x.nombre)}</button>`).join('')}</div></div>
        <label class="campo"><span>Nota (opcional)</span><input class="inp" id="ab-n" maxlength="150"></label>
        <div class="b-banda info" id="ab-prev" style="margin:0">Después del abono debe: <b class="num">${dinero(d)}</b></div><div class="err" id="ab-err" style="margin-top:8px"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-ok" type="button" id="ab-ok">${I.check}Registrar abono</button>`,
    });
    const val = () => { const v = String(m.q('#ab-m').value).replace(/[^\d.,]/g, '').replace(',', '.'); return v === '' ? NaN : Number(v); };
    const prev = () => { const v = val(); m.q('#ab-prev').innerHTML = v > d + 0.004 ? '<b>Es más de lo que debe.</b>' : `Después del abono debe: <b class="num">${dinero(Math.max(0, r2(d - (v > 0 ? v : 0))))}</b>`; };
    m.q('#ab-m').oninput = prev;
    m.q('[data-todo]').onclick = () => { m.q('#ab-m').value = String(r2(d)); prev(); };
    m.qa('.metodo').forEach(b => b.onclick = () => { met = metodos.find(x => (x.id || '') === b.dataset.m) || met; m.qa('.metodo').forEach(x => x.classList.toggle('act', x === b)); });
    m.q('#ab-m').onkeydown = e => { if (e.key === 'Enter') m.q('#ab-ok').click(); };
    m.q('#ab-ok').onclick = () => conBoton(m.q('#ab-ok'), async () => {
      const v = val(); m.q('#ab-err').textContent = '';
      if (!(v > 0)) { m.q('#ab-err').textContent = 'Escribe cuánto abona.'; return; }
      if (v > d + 0.004) { m.q('#ab-err').textContent = 'El abono no puede ser mayor que lo que debe.'; return; }
      if (!B.online) { m.q('#ab-err').textContent = 'Sin internet. Espera a que vuelva e intenta de nuevo (no se duplicará).'; return; }
      try {
        const r = await rpcSegura('basico_fiado_abonar', { p_clave: clave, p_cliente_id: c.id, p_monto: r2(v), p_metodo_id: met.id || null, p_metodo_nombre: met.nombre, p_quien: B.actor ? B.actor.nombre : 'Dueño', p_nota: m.q('#ab-n').value.trim() || null }, 5);
        m.cerrar(); if (despues) despues();
        recibo(c, r);
      } catch (e) {
        m.q('#ab-err').textContent = N.esErrorRed(e) ? 'Se cortó el internet y no se pudo confirmar. Vuelve a tocar "Registrar abono": si ya se guardó, no se duplica.' : msgError(e);
      }
    }, 'Registrando…');
  }
  function recibo(c, r) {
    const v = { numero: 'Abono', titulo: 'RECIBO DE ABONO', total: Number(r.abonado), metodo: r.metodo, recibido: null, vuelto: null, fecha: new Date(r.fecha || Date.now()), vendedor: r.quien || (B.actor ? B.actor.nombre : ''),
      items: [{ nombre: 'Abono a cuenta', cantidad: 1, precio: Number(r.abonado) }], cliente: c.nombre, deudaAhora: null, abono: { antes: Number(r.deuda_antes), monto: Number(r.abonado), ahora: Number(r.deuda_ahora) } };
    const wa = telWa(c.whatsapp || c.telefono);
    const m = modal({
      titulo: '', html: `<div class="recibo"><div class="check">${I.check}</div><h3>Abono registrado</h3><div style="color:var(--tx2);font-weight:600">${esc(c.nombre)} · ${esc(r.metodo)}</div><div class="monto num">${dinero(r.abonado)}</div>
        <div class="b-banda ${Number(r.deuda_ahora) > 0.004 ? 'info' : 'ok'}" style="width:100%;margin:4px 0 0">${Number(r.deuda_ahora) > 0.004 ? `Ahora debe <b class="num">&nbsp;${dinero(r.deuda_ahora)}</b>` : '🎉 ¡Quedó al día! Ya no debe nada.'}</div></div>`,
      pie: `<button class="btn btn-sec" type="button" id="rc-imp">${I.impr}Recibo</button>${wa ? `<button class="btn btn-sec" type="button" id="rc-wa">${I.wa}WhatsApp</button>` : ''}<button class="btn btn-pri" type="button" data-cerrar>Listo</button>`,
    });
    m.q('#rc-imp').onclick = () => conBoton(m.q('#rc-imp'), () => window.BImp && window.BImp.imprimirVenta(v, { gesto: true, sinCajon: true }), 'Imprimiendo…');
    const bw = m.q('#rc-wa'); if (bw) bw.onclick = () => window.open(`https://wa.me/${wa}?text=${encodeURIComponent(`Hola ${c.nombre}, recibimos su abono de ${dinero(r.abonado)} (${r.metodo}). ${Number(r.deuda_ahora) > 0.004 ? 'Su saldo pendiente es ' + dinero(r.deuda_ahora) + '.' : '¡Su cuenta quedó al día!'} Gracias, ${B.cfg.nombre_comercial || ''}`)}`, '_blank', 'noopener');
  }

  /* ---------- agregar / editar cliente ---------- */
  function formCliente(c, despues) {
    const nuevo = !c;
    const idNuevo = uuid();
    const m = modal({
      titulo: nuevo ? 'Nuevo cliente' : 'Editar cliente',
      html: `<label class="campo"><span>Nombre completo *</span><input class="inp" id="fc-n" maxlength="80" value="${esc(c ? c.nombre : '')}" placeholder="Ej.: María López" autofocus></label>
        <div class="dos"><label class="campo"><span>Teléfono / WhatsApp</span><input class="inp" id="fc-t" maxlength="20" inputmode="tel" value="${esc(c ? (c.whatsapp || c.telefono || '') : '')}" placeholder="Ej.: 8888 8888"></label>
        <label class="campo"><span>Límite de crédito</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp num" id="fc-l" inputmode="decimal" value="${c && Number(c.limite_credito) > 0 ? esc(c.limite_credito) : ''}" placeholder="Sin límite"></div><small>Lo máximo que te puede deber. Vacío = sin límite.</small></label></div>
        <label class="campo"><span>Notas (opcional)</span><input class="inp" id="fc-o" maxlength="200" value="${esc(c ? c.notas || '' : '')}" placeholder="Ej.: vecina de la esquina, paga los viernes"></label>
        ${!nuevo ? `<button class="btn btn-ghost btn-sm" type="button" id="fc-baja" style="color:var(--mal)">Desactivar cliente</button>` : ''}<div class="err" id="fc-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="fc-ok">${nuevo ? 'Guardar cliente' : 'Guardar cambios'}</button>`,
    });
    m.q('#fc-ok').onclick = () => conBoton(m.q('#fc-ok'), async () => {
      const err = m.q('#fc-err'); err.textContent = '';
      const nombre = m.q('#fc-n').value.trim().replace(/\s+/g, ' ');
      const tel = m.q('#fc-t').value.trim();
      const limTxt = m.q('#fc-l').value.trim().replace(/[^\d.,]/g, '').replace(',', '.');
      const lim = limTxt === '' ? 0 : Number(limTxt);
      if (nombre.length < 2) { err.textContent = 'Escribe el nombre del cliente.'; return; }
      if (!(lim >= 0) || lim > 100000000) { err.textContent = 'El límite no es válido.'; return; }
      if (tel && tel.replace(/\D/g, '').length < 7) { err.textContent = 'El teléfono parece incompleto.'; return; }
      try {
        if (nuevo) {
          let existentes = []; try { existentes = await leer(sb.rpc('basico_fiado_clientes')); } catch (_) {}
          const dup = existentes.find(x => x.nombre.trim().toLowerCase() === nombre.toLowerCase());
          if (dup && !(await confirmar('Nombre repetido', `Ya tienes un cliente llamado <b>${esc(dup.nombre)}</b>. ¿Crear otro con el mismo nombre?`, 'Sí, crear'))) return;
          const partes = nombre.split(' ');
          const fila = { id: idNuevo, auth_user_id: B.uid, nombre: partes.length > 2 ? partes.slice(0, -2).join(' ') : partes[0], apellido: partes.length > 2 ? partes.slice(-2).join(' ') : (partes.slice(1).join(' ') || null),
            telefono: tel || null, whatsapp: tel || null, limite_credito: r2(lim), notas: m.q('#fc-o').value.trim() || null, activo: true, tipo_cliente: 'recurrente', canal_adquisicion: 'Negocio360 Base' };
          const { error } = await sb.from('clientes').insert(fila);
          if (error && !(error.code === '23505' && /pkey/.test(error.message || ''))) throw error;
          toast('Cliente guardado ✅', 'ok'); m.cerrar(); if (despues) despues({ id: idNuevo, nombre, limite_credito: r2(lim) });
        } else {
          const partes = nombre.split(' ');
          await leer(sb.from('clientes').update({ nombre: partes.length > 2 ? partes.slice(0, -2).join(' ') : partes[0], apellido: partes.length > 2 ? partes.slice(-2).join(' ') : (partes.slice(1).join(' ') || null),
            telefono: tel || null, whatsapp: tel || null, limite_credito: r2(lim), notas: m.q('#fc-o').value.trim() || null }).eq('id', c.id).eq('auth_user_id', B.uid).select('id'));
          toast('Cambios guardados', 'ok'); m.cerrar(); if (despues) despues(c);
        }
      } catch (e) { err.textContent = msgError(e); }
    }, 'Guardando…');
    const bb = m.q('#fc-baja');
    if (bb) bb.onclick = async () => {
      if (Number(c.deuda) > 0.004) { toast('No se puede desactivar: todavía debe ' + dinero(c.deuda) + '.', 'av'); return; }
      if (!(await confirmar('Desactivar cliente', `¿Desactivar a <b>${esc(c.nombre)}</b>? Su historial se conserva.`, 'Desactivar', true))) return;
      try { await leer(sb.from('clientes').update({ activo: false }).eq('id', c.id).eq('auth_user_id', B.uid).select('id')); toast('Cliente desactivado', 'ok'); m.cerrar(); if (despues) despues(c); }
      catch (e) { toast(msgError(e), 'mal'); }
    };
  }

  function imprimirEstado(c, movs) {
    const w = window.open('', '_blank'); if (!w) { toast('Permite las ventanas emergentes para imprimir.', 'av'); return; }
    const lg = N.logoNegocio();
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Estado de cuenta ${esc(c.nombre)}</title><style>body{font-family:Inter,Arial,sans-serif;padding:24px;color:#111;font-size:13px}h1{font-size:19px;margin:0}table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border-bottom:1px solid #ddd;padding:6px;text-align:left}th{background:#f1f3f6;font-size:11px;text-transform:uppercase}.d{text-align:right}.tot{margin-top:14px;font-size:17px;font-weight:800;text-align:right}</style></head><body>
      ${lg ? `<img src="${esc(lg)}" style="max-height:56px;max-width:180px;object-fit:contain" alt="">` : ''}<h1>${esc(B.cfg.nombre_comercial || 'Mi negocio')}</h1><p>Estado de cuenta de <b>${esc(c.nombre)}</b>${c.telefono ? ' · ' + esc(c.telefono) : ''} · ${new Date().toLocaleDateString('es-NI', { dateStyle: 'long' })}</p>
      <table><thead><tr><th>Fecha</th><th>Detalle</th><th class="d">Fiado</th><th class="d">Abono</th><th class="d">Saldo</th></tr></thead><tbody>
      ${movs.map(x => `<tr><td>${esc(fecha(x.f))}</td><td>${x.t === 'c' ? esc((x.d.venta || 'Fiado') + ' — ' + (x.d.descripcion || '')) : 'Abono · ' + esc(x.d.metodo || '')}</td><td class="d">${x.t === 'c' ? esc(dinero(x.monto)) : ''}</td><td class="d">${x.t === 'a' ? esc(dinero(x.monto)) : ''}</td><td class="d">${esc(dinero(x.saldo))}</td></tr>`).join('')}
      </tbody></table><div class="tot">Saldo pendiente: ${esc(dinero(c.deuda))}</div><script>window.onload=function(){window.print()}<\/script></body></html>`);
    w.document.close();
  }

  window.BVistas = window.BVistas || {};
  window.BVistas.fiado = fiado;
  window.BFiado = { formCliente, abonar, detalle };
})();
