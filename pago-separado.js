/* ============================================================
   PAGO-SEPARADO.JS — NEGOCIO360
   "➗ Pago separado" reutilizable para CUALQUIER pantalla que paga o
   cobra (Compras, Cuentas por pagar, Gastos, Proformas…): un mismo pago
   hecho con varios métodos (ej. C$3,000 en efectivo + C$7,000 por
   transferencia del BAC).
   Esta pieza SOLO arma y valida las líneas en pantalla. La pantalla que la
   usa es la que registra, con estas reglas (pago-separado/PLAN.md):
     · la suma de las líneas debe ser EXACTAMENTE el monto a pagar;
     · cada línea es su propio movimiento de Caja (con su método y banco);
     · si una línea falla, se anulan las que ya entraron (todo o nada);
     · anular el documento anula TODAS sus líneas.
   Si no se toca "Pago separado", la pantalla funciona exactamente igual.

   Uso:
     const ps = N360PagoSeparado.crear({
       id: 'compra',                       // único en la página
       select: 'nc-metodo-pago',           // <select> de métodos (value = id, data-nombre)
       total: () => 1234.5,                // monto que deben sumar las líneas
       bancos: async () => [{ id, nombre, moneda }],
       verbo: 'sale',                      // 'sale' (pagos) o 'entra' (cobros)
       ocultar: ['nc-banco-elegir-wrap'],  // elementos del método único a esconder
       alCambiar: activo => {},            // opcional
     });
     ps.activo(); await ps.validar(total) → { ok, msg, lineas }; ps.descripcion(lineas); ps.reset();
   ============================================================ */
(function () {
  'use strict';
  if (window.N360PagoSeparado) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const necesitaBanco = nom => /tarjeta|transferencia/i.test(String(nom || ''));
  const esEfectivo = nom => /efectivo/i.test(String(nom || ''));
  const $ = id => document.getElementById(id);
  const fmtN = n => r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const aviso = (m, t) => { try { (window.showToast || window.mostrarToast || (x => alert(x)))(m, t || 'error'); } catch (_) {} };
  const instancias = {};

  function estilos() {
    if ($('ps-gen-css')) return;
    const s = document.createElement('style'); s.id = 'ps-gen-css';
    s.textContent = `
      .ps-gen-wrap{margin-top:10px;padding:12px;border:1.5px dashed var(--accent,#5a5af4);border-radius:12px;background:var(--bg-surface-2,transparent)}
      .ps-gen-cab{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap}
      .ps-gen-cab b{font-size:13.5px}
      .ps-gen-ayuda{font-size:12px;color:var(--text-muted,#6b7280);margin:-2px 0 8px}
      .ps-gen-fila{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1.3fr) minmax(0,1fr) auto;gap:6px;align-items:center;margin-bottom:6px}
      .ps-gen-fila select,.ps-gen-fila input{width:100%;min-width:0;box-sizing:border-box}
      .ps-gen-sinbanco{font-size:12px;color:var(--text-muted,#6b7280);padding-left:4px}
      .ps-gen-x{background:none;border:1px solid var(--border,#e5e7eb);border-radius:8px;width:34px;height:34px;cursor:pointer;color:var(--danger,#dc2626);font-family:inherit}
      .ps-gen-x:disabled{opacity:.35;cursor:default}
      .ps-gen-suma{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:13px;font-weight:700;padding:8px 10px;border-radius:9px;margin-top:6px}
      .ps-gen-suma.ok{background:var(--success-soft,#dcfce7);color:var(--success,#16a34a)}
      .ps-gen-suma.mal{background:var(--warning-soft,#fef3c7);color:#b45309}
      .ps-gen-link{background:none;border:none;color:var(--accent,#5a5af4);font-weight:700;font-size:13px;cursor:pointer;padding:6px 0;font-family:inherit;text-align:left}
      .ps-gen-acc{display:flex;gap:14px;flex-wrap:wrap}
      @media (max-width:560px){ .ps-gen-fila{grid-template-columns:1fr 1fr} .ps-gen-fila .ps-gen-monto{grid-column:1} }`;
    document.head.appendChild(s);
  }

  function crear(cfg) {
    const id = String(cfg.id || 'ps').replace(/[^a-z0-9_-]/gi, '');
    const verbo = cfg.verbo === 'entra' ? 'entra' : 'sale';
    const P = { activo: false, lineas: [], bancos: null };
    const ref = `N360PagoSeparado._i('${id}')`;
    const sel = () => $(cfg.select);

    function metodos() {
      const s = sel(); if (!s) return [];
      return [...s.options].filter(o => o.value).map(o => ({ id: o.value, nombre: o.dataset.nombre || o.textContent.trim() }));
    }
    async function bancos() {
      if (P.bancos) return P.bancos;
      try { P.bancos = typeof cfg.bancos === 'function' ? ((await cfg.bancos()) || []) : []; } catch (_) { P.bancos = []; }
      return P.bancos;
    }
    const total = () => { try { return r2(typeof cfg.total === 'function' ? cfg.total() : 0); } catch (_) { return 0; } };

    function montar() {
      estilos();
      const s = sel(); if (!s || $(`ps-${id}-zona`)) return;
      const ancla = (cfg.ancla && $(cfg.ancla)) || s.closest('.form-group') || s.parentElement;
      ancla.insertAdjacentHTML('afterend', `<div id="ps-${id}-zona" class="ps-gen-zona">
        <button type="button" class="ps-gen-link" id="ps-${id}-link" onclick="${ref}.activar()">➗ Pago separado (${verbo === 'sale' ? 'pagar' : 'cobrar'} con varios métodos)</button>
        <div id="ps-${id}-wrap" class="ps-gen-wrap" style="display:none"></div></div>`);
    }
    function filaHTML(l, i, mets, bks) {
      const conBanco = necesitaBanco(l.metodoNombre) && bks.length;
      return `<div class="ps-gen-fila" data-i="${i}">
        <select onchange="${ref}._metodo(${i}, this)" aria-label="Método de la parte ${i + 1}">${mets.map(m => `<option value="${esc(m.id)}" data-nombre="${esc(m.nombre)}" ${m.id === l.metodoId ? 'selected' : ''}>${esc(m.nombre)}</option>`).join('')}</select>
        ${conBanco ? `<select onchange="${ref}._banco(${i}, this.value)" aria-label="Banco de la parte ${i + 1}"><option value="">¿De qué banco ${verbo === 'sale' ? 'sale' : 'entra'}?</option>${bks.map(b => `<option value="${esc(b.id)}" ${b.id === l.bancoId ? 'selected' : ''}>🏦 ${esc(b.nombre)}${b.moneda && b.moneda !== 'NIO' ? ' (' + esc(b.moneda) + ')' : ''}</option>`).join('')}</select>` : `<span class="ps-gen-sinbanco">${esEfectivo(l.metodoNombre) ? '💵 En efectivo' : '—'}</span>`}
        <input class="ps-gen-monto" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Monto" value="${l.monto ? l.monto : ''}" oninput="${ref}._monto(${i}, this.value)" aria-label="Monto de la parte ${i + 1}">
        <button type="button" class="ps-gen-x" title="Quitar esta parte" onclick="${ref}._quitar(${i})" ${P.lineas.length <= 2 ? 'disabled' : ''}>✕</button></div>`;
    }
    async function pintar() {
      const w = $(`ps-${id}-wrap`); if (!w) return;
      const mets = metodos(), bks = await bancos();
      w.innerHTML = `<div class="ps-gen-cab"><b>➗ Pago separado</b>
          <button type="button" class="ps-gen-link" onclick="${ref}.desactivar()">Usar un solo método</button></div>
        <div class="ps-gen-ayuda">Divide el pago en partes. Cada parte ${verbo === 'sale' ? 'sale de' : 'entra a'} Caja con su método y su banco.</div>
        ${P.lineas.map((l, i) => filaHTML(l, i, mets, bks)).join('')}
        <div class="ps-gen-acc"><button type="button" class="ps-gen-link" onclick="${ref}._agregar()">＋ Agregar otra parte</button>
          <button type="button" class="ps-gen-link" onclick="${ref}._completar()">⇢ Poner lo que falta en la última</button></div>
        <div id="ps-${id}-suma"></div>`;
      pintarSuma();
    }
    function pintarSuma() {
      const el = $(`ps-${id}-suma`); if (!el) return;
      const t = total(), suma = r2(P.lineas.reduce((s, l) => s + (Number(l.monto) || 0), 0)), dif = r2(t - suma);
      const ok = t > 0 && Math.abs(dif) < 0.005;
      el.className = 'ps-gen-suma ' + (ok ? 'ok' : 'mal');
      el.innerHTML = `<span>Suma: ${fmtN(suma)} de ${fmtN(t)}</span><span>${ok ? '✅ Cuadra' : t <= 0 ? 'Primero completa el monto a pagar' : dif > 0 ? `Falta ${fmtN(dif)}` : `Sobra ${fmtN(-dif)}`}</span>`;
    }
    function bloquearUnico(si) {
      const s = sel();
      if (s) { s.disabled = si; let g = s.closest('.form-group') || s.parentElement; if (g && g.contains($(`ps-${id}-zona`))) g = s; /* si la zona está dentro, solo se atenúa el selector */ if (g) g.style.opacity = si ? '.45' : ''; }
      if (si) (cfg.ocultar || []).forEach(x => { const e = $(x); if (e) { e.dataset.psDisplay = e.style.display; e.style.display = 'none'; } });
    }
    async function activar() {
      montar();
      const mets = metodos();
      if (mets.length < 2) { aviso('Necesitas al menos 2 métodos de pago activos (en Caja / Pagos) para pagar separado'); return; }
      const ef = mets.find(m => esEfectivo(m.nombre)) || mets[0];
      const otro = mets.find(m => m.id !== ef.id) || mets[1];
      P.activo = true;
      P.lineas = [{ metodoId: ef.id, metodoNombre: ef.nombre, bancoId: null, monto: 0 }, { metodoId: otro.id, metodoNombre: otro.nombre, bancoId: null, monto: 0 }];
      bloquearUnico(true);
      $(`ps-${id}-link`).style.display = 'none'; $(`ps-${id}-wrap`).style.display = '';
      await pintar();
      if (typeof cfg.alCambiar === 'function') { try { cfg.alCambiar(true); } catch (_) {} }
    }
    function desactivar() {
      const estaba = P.activo;
      P.activo = false; P.lineas = [];
      bloquearUnico(false);
      const w = $(`ps-${id}-wrap`); if (w) { w.style.display = 'none'; w.innerHTML = ''; }
      const l = $(`ps-${id}-link`); if (l) l.style.display = '';
      if (estaba && typeof cfg.alCambiar === 'function') { try { cfg.alCambiar(false); } catch (_) {} }
    }
    async function validar(t) {
      if (!P.activo) return { ok: true, lineas: null };
      t = r2(t == null ? total() : t);
      const bks = await bancos();
      const lineas = P.lineas.map(l => ({ ...l, monto: r2(l.monto) }));
      if (lineas.length < 2) return { ok: false, msg: 'El pago separado necesita al menos 2 partes' };
      for (const l of lineas) {
        if (!(l.monto > 0)) return { ok: false, msg: 'Cada parte del pago separado debe tener un monto mayor a cero' };
        if (necesitaBanco(l.metodoNombre) && bks.length && !l.bancoId) return { ok: false, msg: `Elige de qué banco ${verbo === 'sale' ? 'sale' : 'entra'} la parte de ${l.metodoNombre}` };
        if (!necesitaBanco(l.metodoNombre)) l.bancoId = null;
      }
      const suma = r2(lineas.reduce((s, l) => s + l.monto, 0));
      if (Math.abs(suma - t) >= 0.005) return { ok: false, msg: `Las partes suman ${fmtN(suma)} y el total a ${verbo === 'sale' ? 'pagar' : 'cobrar'} es ${fmtN(t)}: deben ser iguales` };
      return { ok: true, lineas: lineas.map(l => { const b = bks.find(x => x.id === l.bancoId) || {}; return { ...l, bancoNombre: b.nombre || null, bancoMoneda: b.moneda || null, efectivo: esEfectivo(l.metodoNombre) && !l.bancoId }; }) };
    }
    const inst = {
      montar, activar, desactivar, validar,
      activo: () => P.activo,
      reset: () => { desactivar(); P.bancos = null; },
      refrescar: () => { if (P.activo) pintarSuma(); },
      // Texto que queda en el documento: "Pago separado (Efectivo + Transferencia)"
      nombreMetodo: lineas => `Pago separado (${lineas.map(l => l.metodoNombre).join(' + ')})`,
      descripcion: lineas => 'Pago separado: ' + lineas.map(l => `${l.metodoNombre}${l.bancoNombre ? ' (' + l.bancoNombre + ')' : ''} ${fmtN(l.monto)}`).join(' + '),
      _metodo(i, s) { const o = s.selectedOptions[0]; P.lineas[i].metodoId = s.value; P.lineas[i].metodoNombre = (o && (o.dataset.nombre || o.textContent.trim())) || ''; P.lineas[i].bancoId = null; pintar(); },
      _banco(i, v) { P.lineas[i].bancoId = v || null; },
      _monto(i, v) { P.lineas[i].monto = r2(parseFloat(String(v).replace(',', '.')) || 0); pintarSuma(); },
      _quitar(i) { if (P.lineas.length <= 2) return; P.lineas.splice(i, 1); pintar(); },
      _agregar() { const mets = metodos(); const usados = new Set(P.lineas.map(l => l.metodoId)); const m = mets.find(x => !usados.has(x.id)) || mets[0]; if (!m) return; P.lineas.push({ metodoId: m.id, metodoNombre: m.nombre, bancoId: null, monto: 0 }); pintar(); },
      _completar() { if (!P.lineas.length) return; const otras = r2(P.lineas.slice(0, -1).reduce((s, l) => s + (Number(l.monto) || 0), 0)); P.lineas[P.lineas.length - 1].monto = Math.max(0, r2(total() - otras)); pintar(); },
      _estado: () => JSON.parse(JSON.stringify(P)),
    };
    instancias[id] = inst;
    return inst;
  }

  // Registra un movimiento de Caja por parte, con el saldo encadenado. TODO O NADA:
  // si una parte falla, anula las que ya entraron y devuelve { ok:false, error }.
  // d = { userId, lineas, flujo:'EGRESO'|'INGRESO', tipo, concepto, referenciaTipo, referenciaId,
  //       origenCaja ('chica'|'general'|null), fecha, observaciones }
  async function registrar(sb, d) {
    const ids = []; let saldo = null; const n = d.lineas.length; const signo = d.flujo === 'INGRESO' ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const l = d.lineas[i];
      if (saldo === null) {   // el saldo se lee una vez y cada parte sigue desde la anterior
        const { data: ult } = await sb.from('movimientos_financieros').select('saldo_resultante')
          .eq('auth_user_id', d.userId).eq('estado', 'completado').order('created_at', { ascending: false }).limit(1).maybeSingle();
        saldo = ult ? Number(ult.saldo_resultante) : 0;
      }
      const nuevo = r2(saldo + signo * l.monto);
      let mov = null, error = null;
      try {
        ({ data: mov, error } = await sb.from('movimientos_financieros').insert({
          auth_user_id: d.userId, tipo_flujo: d.flujo, tipo_movimiento: d.tipo,
          concepto: `${d.concepto} · parte ${i + 1} de ${n}: ${l.metodoNombre}${l.bancoNombre ? ' (' + l.bancoNombre + ')' : ''}`,
          monto: l.monto, saldo_anterior: saldo, saldo_resultante: nuevo,
          metodo_pago_id: l.metodoId || null, metodo_pago_nombre: l.metodoNombre, banco_id: l.bancoId || null, monto_moneda_banco: null,
          origen_caja: d.origenCaja === 'chica' && l.efectivo ? 'chica' : (d.origenCaja ? 'general' : null),
          referencia_tipo: d.referenciaTipo || null, referencia_id: d.referenciaId || null,
          observaciones: d.observaciones || null, fecha: d.fecha || undefined, estado: 'completado',
        }).select('id').single());
      } catch (e) { error = e; }
      if (error || !mov) {
        if (ids.length) await sb.from('movimientos_financieros').update({ estado: 'anulado', anulado_en: new Date().toISOString(), anulado_motivo: 'Pago separado incompleto: se revirtió' })
          .in('id', ids).eq('auth_user_id', d.userId);
        return { ok: false, error: (error && error.message) || 'sin respuesta' };
      }
      ids.push(mov.id); saldo = nuevo;
    }
    return { ok: true, ids };
  }

  // Igual que CajaAPI.registrarMovimiento, pero una entrada/salida por parte (todo o nada).
  // params: los mismos que se le pasan a CajaAPI (auth_user_id, tipo_flujo, tipo_movimiento, concepto,
  // referencia_tipo, referencia_id, observaciones, fecha, origen_caja). Devuelve { ok, ids } o { ok:false, error }.
  function registrarComoCaja(sb, lineas, params) {
    return window.N360PagoSeparado.registrar(sb, { userId: params.auth_user_id, lineas, flujo: params.tipo_flujo, tipo: params.tipo_movimiento,
      concepto: params.concepto, referenciaTipo: params.referencia_tipo, referenciaId: params.referencia_id,
      origenCaja: params.origen_caja || null, fecha: params.fecha, observaciones: params.observaciones });
  }
  // Mensaje si alguna parte usa un banco en otra moneda (solo se permite con un método); si no, null.
  function errorMoneda(lineas, moneda) {
    const base = moneda === 'USD' ? 'USD' : 'NIO';
    return lineas.some(l => l.bancoId && (l.bancoMoneda || 'NIO') !== base)
      ? `En el pago separado usa bancos en ${base === 'USD' ? 'dólares' : 'córdobas'} (tu moneda principal). Para un banco en otra moneda usa un solo método.` : null;
  }

  window.N360PagoSeparado = { crear, registrar, registrarComoCaja, errorMoneda, _i: id => instancias[id], esEfectivo, necesitaBanco };
})();
