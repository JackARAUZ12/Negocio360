/* ============================================================
   VENTA-CORREGIR-PAGO.JS — NEGOCIO360
   "💳 Corregir forma de pago" de una venta ya registrada (cualquier venta de contado, también de días anteriores).
   Cambia SOLO cómo entró el dinero (método y banco, uno o varios): el total de la venta, el inventario y el
   IVA no se tocan. Todo lo hace una sola operación del servidor (venta_corregir_pago): anula los ingresos de
   Caja anteriores (quedan guardados) y crea los nuevos en el mismo día de la venta. Queda en Auditoría.
   Protecciones: un solo clic a la vez; si la respuesta se pierde y se repite, el servidor ve que ya quedó
   igual y no duplica nada; si falla algo no cambia nada.
   Usa lo que ya existe en Ventas: sb, S, showToast, openModal/closeModal, loadVentas, abrirDetalle, fmt.
   ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const necesitaBanco = nom => /tarjeta|transferencia/i.test(String(nom || ''));
  const aviso = (m, t) => { try { showToast(m, t || 'error'); } catch (_) { alert(m); } };
  let ocupado = false, ps = null, info = null, ventaId = null, bancos = [], metodos = [];

  function perfilTipo() {
    try { const p = JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); return p && p.tipo === 'restringido' ? 'restringido' : 'admin'; } catch (_) { return 'admin'; }
  }
  function fechaBonita(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
  }

  function armarModal() {
    if ($('modal-corregir-pago')) return;
    const d = document.createElement('div');
    d.className = 'modal-overlay'; d.id = 'modal-corregir-pago';
    d.setAttribute('onclick', "if(event.target===this)N360CorregirPago.cerrar()");
    d.innerHTML = `
      <div class="modal-box modal-sm">
        <div class="modal-header">
          <span class="modal-title" id="cp-titulo">Corregir forma de pago</span>
          <button class="modal-close" type="button" aria-label="Cerrar" onclick="N360CorregirPago.cerrar()">&times;</button>
        </div>
        <div class="modal-body">
          <div id="cp-actual" style="font-size:13.5px;margin-bottom:10px"></div>
          <div id="cp-aviso" style="display:none;font-size:12.5px;padding:9px 11px;border-radius:10px;background:var(--warning-soft,#fef3c7);color:#92400e;margin-bottom:10px"></div>
          <div class="form-group">
            <label>Nuevo método de pago</label>
            <select id="cp-metodo" onchange="N360CorregirPago._cambioMetodo()"></select>
          </div>
          <div class="form-group" id="cp-banco-wrap" style="display:none">
            <label>Banco donde entró el dinero *</label>
            <select id="cp-banco"></select>
          </div>
          <p id="cp-nota" style="font-size:12px;color:var(--text-muted);margin:6px 0 0"></p>
          <p id="cp-error" style="color:var(--danger);font-size:12.5px;margin-top:8px"></p>
        </div>
        <div class="modal-footer">
          <button class="btn-ghost" type="button" onclick="N360CorregirPago.cerrar()">Cancelar</button>
          <button class="btn-primary" type="button" id="cp-guardar" onclick="N360CorregirPago.guardar()">Guardar corrección</button>
        </div>
      </div>`;
    document.body.appendChild(d);
  }

  async function cargarListas() {
    const [m, b] = await Promise.all([
      sb.from('metodos_pago').select('id,nombre,activo').eq('auth_user_id', S.userId).eq('activo', true).order('orden'),
      sb.from('bancos').select('id,nombre,moneda').eq('auth_user_id', S.userId).eq('activo', true).order('created_at'),
    ]);
    if (m.error) throw m.error;
    metodos = (m.data || []).filter(x => !/cr[eé]dito|fiado/i.test(x.nombre || ''));
    bancos = (b.data || []);
  }

  function pintarBancoUnico() {
    const sel = $('cp-metodo'); const nombre = sel.selectedOptions[0]?.dataset.nombre || '';
    const wrap = $('cp-banco-wrap'), bs = $('cp-banco');
    if (!necesitaBanco(nombre) || !bancos.length) { wrap.style.display = 'none'; bs.innerHTML = ''; return; }
    const previo = bs.value;
    bs.innerHTML = '<option value="">Selecciona un banco…</option>' + bancos.map(x => `<option value="${esc(x.id)}">${esc(x.nombre)}${x.moneda && x.moneda !== 'NIO' ? ' (' + esc(x.moneda) + ')' : ''}</option>`).join('');
    if (previo) bs.value = previo;
    wrap.style.display = '';
  }

  async function abrir(id) {
    if (ocupado || !id) return;
    ocupado = true;
    try {
      const { data, error } = await sb.rpc('venta_pago_estado', { p_venta_id: id });
      if (error) throw error;
      if (!data || !data.ok) { aviso((data && data.motivo) || 'No se puede corregir el pago de esta venta.'); return; }
      await cargarListas();
      armarModal();
      info = data; ventaId = id;
      $('cp-titulo').textContent = `Corregir forma de pago — ${data.numero || ''}`;
      $('cp-actual').innerHTML = `Ahora está registrado como:<br><b>${(data.lineas || []).map(l => esc(l.metodo || '—') + (l.banco ? ' (' + esc(l.banco) + ')' : '') + ' ' + num(l.monto)).join(' + ')}</b><br><span style="color:var(--text-muted);font-size:12px">Total a repartir: ${num(data.base)}</span>`;
      const av = $('cp-aviso'); const partes = [];
      if (Number(data.dias_atras) > 0) partes.push(`Esta venta es del ${fechaBonita(data.fecha)} (hace ${data.dias_atras} día${data.dias_atras === 1 ? '' : 's'}). Al corregirla cambian los totales por método de ese día en Caja, Bancos y Reportes.`);
      if (data.cierre) partes.push('Ese día ya tiene cierre de caja: el arqueo se recalcula con el nuevo reparto.');
      av.style.display = partes.length ? '' : 'none'; av.innerHTML = '⚠ ' + partes.map(esc).join(' ');
      $('cp-nota').textContent = Math.abs(Number(data.base) - Number(data.caja)) > 0.01
        ? `De ese total, ${num(data.caja)} entra a Caja (lo demás es IVA o retención). El sistema reparte en proporción.` : 'Solo cambia cómo entró el dinero; el total, el inventario y el IVA de la venta no se tocan.';
      $('cp-error').textContent = '';
      const sel = $('cp-metodo');
      sel.innerHTML = metodos.map(m => `<option value="${esc(m.id)}" data-nombre="${esc(m.nombre)}">${esc(m.nombre)}</option>`).join('');
      const actual = (data.lineas || [])[0];
      if (actual && actual.metodo_id && (data.lineas || []).length === 1) sel.value = actual.metodo_id;
      pintarBancoUnico();
      if (!window.N360PagoSeparado) { const l = $('ps-corregir-zona'); if (l) l.style.display = 'none'; }
      else {
        if (!ps) ps = N360PagoSeparado.crear({ id: 'corregir', select: 'cp-metodo', verbo: 'entra', total: () => Number(info && info.base) || 0,
          bancos: async () => bancos, ocultar: ['cp-banco-wrap'] });
        ps.reset(); ps.montar();
        const z = $('ps-corregir-zona'); if (z) z.style.display = '';
      }
      openModal('modal-corregir-pago');
    } catch (e) {
      console.error('N360CorregirPago.abrir:', e);
      aviso('No se pudo leer el pago de la venta. Revisa tu conexión e intenta de nuevo.');
    } finally { ocupado = false; }
  }

  function cerrar() { if (ocupado) return; try { if (ps) ps.reset(); } catch (_) {} closeModal('modal-corregir-pago'); }

  async function guardar() {
    if (ocupado || !info) return;
    const err = $('cp-error'); err.textContent = '';
    ocupado = true; const btn = $('cp-guardar'); btn.disabled = true; const txt = btn.textContent; btn.textContent = 'Guardando…';
    try {
      let partes;
      if (ps && ps.activo()) {
        const v = await ps.validar(Number(info.base));
        if (!v.ok) { err.textContent = v.msg; return; }
        partes = v.lineas.map(l => ({ metodo_id: l.metodoId, banco_id: l.bancoId || null, monto: l.monto }));
      } else {
        const sel = $('cp-metodo'); const nombre = sel.selectedOptions[0]?.dataset.nombre || '';
        if (!sel.value) { err.textContent = 'Elige el método de pago.'; return; }
        let banco = null;
        if (necesitaBanco(nombre) && bancos.length) {
          banco = $('cp-banco').value || null;
          if (!banco) { err.textContent = 'Elige el banco donde entró el dinero.'; return; }
        }
        partes = [{ metodo_id: sel.value, banco_id: banco, monto: Number(info.base) }];
      }
      if (Number(info.dias_atras) > 0 || info.cierre) {
        const ok = confirm(`Esta venta es del ${fechaBonita(info.fecha)}${Number(info.dias_atras) > 0 ? ` (hace ${info.dias_atras} día${info.dias_atras === 1 ? '' : 's'})` : ''}.\n\n` +
          `Al corregir su forma de pago cambian los totales por método de ese día en Caja, Bancos y Reportes${info.cierre ? ', y el arqueo de ese día se recalcula' : ''}.\n` +
          'Quedará registrado en Auditoría con tu nombre.\n\n¿Continuar?');
        if (!ok) return;
      }
      const { data, error } = await sb.rpc('venta_corregir_pago', { p_venta_id: ventaId, p_partes: partes, p_usuario: (typeof obtenerNombrePerfilActivo === 'function' ? obtenerNombrePerfilActivo() : 'Admin'), p_perfil_tipo: perfilTipo() });
      if (error) {
        console.error('venta_corregir_pago:', error);
        err.textContent = error.code === 'P0001' ? (error.message || 'No se pudo corregir.') : 'No se pudo guardar (puede ser la conexión). Revisa la venta antes de volver a intentar.';
        return;
      }
      const id = ventaId;
      ocupado = false; cerrar(); ocupado = true;
      aviso(data && data.sin_cambios ? 'La venta ya estaba registrada así: no se cambió nada.' : '✅ Forma de pago corregida. Quedó en Auditoría.', data && data.sin_cambios ? 'warning' : 'success');
      try { await loadVentas(); await abrirDetalle(id); } catch (_) {}
    } catch (e) {
      console.error('N360CorregirPago.guardar:', e);
      err.textContent = 'No se pudo guardar (puede ser la conexión). Revisa la venta antes de volver a intentar.';
    } finally { ocupado = false; btn.disabled = false; btn.textContent = txt; }
  }

  window.N360CorregirPago = { abrir, cerrar, guardar, _cambioMetodo: pintarBancoUnico };
})();
