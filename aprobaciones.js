/* ============================================================
   APROBACIONES.JS — Negocio360 · visto bueno del administrador (plan Empresa)
   Uso en cualquier pantalla:
     const a = await N360Aprob.revisar(cliente, 'descuento', { pct, monto, resumen, detalle });
     if (!a.ok) return;          // no autorizado: no se hace nada
     // a.por = nombre de quien autorizó (o null si no hacía falta)
   - Sin plan Empresa, sin reglas encendidas, o si quien usa la pantalla es
     administrador: devuelve { ok:true } al instante (todo sigue igual que antes).
   - Si hace falta: el administrador escribe su código ahí mismo, o el empleado
     envía la solicitud y espera a que el administrador la apruebe en "Aprobaciones".
   El servidor verifica el código y deja registro. No toca ventas, caja ni inventario.
   ============================================================ */
(function () {
  'use strict';
  const C = { cfg: null, promesa: null, cliente: null };
  const TIPOS = { descuento: '🏷️ Descuento', anular: '🗑️ Anular venta', fiado: '📒 Venta al fiado', salida_caja: '💸 Salida de caja' };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function perfil() { try { return JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); } catch (_) { return null; } }
  // Quien no usa perfiles (el dueño solo) o el administrador: nunca necesita autorización.
  function esAdmin() { const p = perfil(); return !p || p.tipo === 'admin'; }

  function cargar(cliente) {
    if (cliente) C.cliente = cliente;
    if (C.promesa) return C.promesa;
    C.promesa = (async () => {
      try { const { data, error } = await C.cliente.rpc('aprob_config_ver'); if (error) throw error; C.cfg = data || { permitido: false }; }
      catch (e) { console.warn('aprobaciones:', e); C.cfg = { permitido: false }; C.promesa = null; }
      return C.cfg;
    })();
    return C.promesa;
  }

  async function necesita(cliente, tipo, o) {
    if (esAdmin() || !cliente) return false;
    const cfg = await cargar(cliente);
    if (!cfg || !cfg.permitido) return false;
    const r = (cfg.reglas || {})[tipo];
    if (!r || !r.activo) return false;
    o = o || {};
    if (tipo === 'descuento') return Number(o.pct) > Number(r.pct || 0) + 0.0001;
    if (tipo === 'anular') return true;
    return Number(o.monto) > Number(r.monto || 0) + 0.0001;
  }

  async function revisar(cliente, tipo, o) {
    if (!(await necesita(cliente, tipo, o))) return { ok: true, por: null };
    return autorizar(cliente, tipo, o || {});
  }

  function estilos() {
    if (document.getElementById('n360-aprob-css')) return;
    const st = document.createElement('style'); st.id = 'n360-aprob-css';
    st.textContent = `
      .apb-fondo{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px}
      .apb{background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);border-radius:18px;width:min(440px,100%);max-height:92vh;overflow:auto;box-shadow:0 24px 60px rgba(0,0,0,.3);font-family:inherit}
      .apb-cab{padding:18px 20px 6px;display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
      .apb-cab h3{margin:0;font-size:18px}
      .apb-x{border:0;background:var(--bg-hover,#f1f5f9);width:34px;height:34px;border-radius:50%;cursor:pointer;font-size:15px;color:inherit;flex-shrink:0}
      .apb-cuerpo{padding:6px 20px 20px;display:flex;flex-direction:column;gap:12px}
      .apb-res{padding:12px 14px;border-radius:12px;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.4);font-size:14px;line-height:1.45}
      .apb-res small{display:block;color:var(--text-muted,#64748b);margin-top:3px}
      .apb-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border-radius:12px;background:var(--bg-hover,#f1f5f9)}
      .apb-tabs button{border:0;background:transparent;padding:10px 6px;border-radius:9px;font-weight:700;font-size:13.5px;cursor:pointer;color:var(--text-muted,#64748b);font-family:inherit}
      .apb-tabs button[aria-selected=true]{background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);box-shadow:0 1px 3px rgba(0,0,0,.12)}
      .apb label{font-size:13.5px;font-weight:600;display:flex;flex-direction:column;gap:6px}
      .apb input{border:1.5px solid var(--border,#e2e8f0);border-radius:11px;padding:12px;font-size:20px;letter-spacing:6px;text-align:center;background:var(--bg-input,var(--bg-surface,#fff));color:inherit;font-family:inherit}
      .apb-btn{border:0;border-radius:12px;padding:12px 14px;font-weight:700;font-size:15px;cursor:pointer;font-family:inherit;min-height:46px}
      .apb-pri{background:var(--accent,#16a34a);color:#fff}
      .apb-sec{background:transparent;border:1.5px solid var(--border,#e2e8f0);color:inherit}
      .apb-btn:disabled{opacity:.6;cursor:wait}
      .apb-err{color:var(--danger,#dc2626);font-size:13.5px;min-height:0}
      .apb-err:empty{display:none}
      .apb-esp{display:flex;gap:12px;align-items:center;padding:14px;border-radius:12px;background:var(--bg-hover,#f1f5f9);font-size:14px;line-height:1.45}
      .apb-rueda{width:26px;height:26px;border-radius:50%;border:3px solid var(--border,#e2e8f0);border-top-color:var(--accent,#16a34a);animation:apbgira 1s linear infinite;flex-shrink:0}
      @keyframes apbgira{to{transform:rotate(360deg)}}
      .apb-suave{color:var(--text-muted,#64748b);font-size:12.5px;margin:0}`;
    document.head.appendChild(st);
  }

  function autorizar(cliente, tipo, o) {
    estilos();
    return new Promise(resolve => {
      const p = perfil(), quien = (p && p.nombre) || '';
      const resumen = String(o.resumen || TIPOS[tipo] || 'Autorización').slice(0, 300);
      const det = o.detalle && typeof o.detalle === 'object' ? o.detalle : {};
      const monto = Number(o.monto) || 0;
      const fondo = document.createElement('div'); fondo.className = 'apb-fondo';
      let modo = 'codigo', solId = null, timer = null, listo = false;
      const fin = r => { if (listo) return; listo = true; clearTimeout(timer); fondo.remove(); document.removeEventListener('keydown', tecla); resolve(r); };
      const tecla = e => { if (e.key === 'Escape') cancelar(); };
      async function cancelar() { if (solId) { try { await cliente.rpc('aprob_cancelar', { p_id: solId }); } catch (_) {} } fin({ ok: false }); }
      const msgPin = r => r.motivo === 'bloqueado' ? `Demasiados intentos. Espera ${Math.ceil((r.bloqueado_seg || 300) / 60)} minutos.`
        : r.motivo === 'incorrecto' ? `Código incorrecto.${r.restantes != null ? ' Te quedan ' + r.restantes + ' intentos.' : ''}`
        : r.motivo === 'formato' ? 'Escribe el código completo.' : 'No se pudo verificar el código.';
      function pintar() {
        fondo.innerHTML = `<div class="apb" role="dialog" aria-modal="true" aria-labelledby="apb-t">
          <div class="apb-cab"><h3 id="apb-t">🔒 Necesita autorización</h3><button class="apb-x" data-x aria-label="Cancelar">✕</button></div>
          <div class="apb-cuerpo">
            <div class="apb-res"><b>${esc(TIPOS[tipo] || '')}</b><br>${esc(resumen)}<small>Esta acción necesita el visto bueno de un administrador.</small></div>
            ${solId ? '' : `<div class="apb-tabs" role="tablist">${[['codigo', '🔑 Está aquí'], ['pedir', '📲 Pedirle']].map(([k, t]) => `<button role="tab" data-m="${k}" aria-selected="${modo === k}">${t}</button>`).join('')}</div>`}
            ${solId ? `<div class="apb-esp" role="status"><div class="apb-rueda"></div><div><b>Esperando respuesta…</b><br>El administrador la ve en <b>Aprobaciones</b>. No cierres esta ventana.</div></div>
                <div class="apb-err" id="apb-err"></div><button class="apb-btn apb-sec" data-x>Cancelar solicitud</button>`
            : modo === 'codigo' ? `<label>Código del administrador<input id="apb-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="32" placeholder="••••"></label>
                <div class="apb-err" id="apb-err" role="alert"></div><button class="apb-btn apb-pri" id="apb-ok">Autorizar</button>
                <p class="apb-suave">El administrador escribe su código en esta pantalla.</p>`
            : `<p class="apb-suave" style="font-size:14px">Se envía la solicitud y esperas aquí mientras el administrador la revisa desde su teléfono o computadora.</p>
                <div class="apb-err" id="apb-err" role="alert"></div><button class="apb-btn apb-pri" id="apb-enviar">Enviar solicitud</button>`}
          </div></div>`;
        fondo.querySelectorAll('[data-x]').forEach(b => b.onclick = cancelar);
        fondo.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { modo = b.dataset.m; pintar(); });
        const pin = fondo.querySelector('#apb-pin');
        if (pin) { setTimeout(() => pin.focus(), 30); pin.onkeydown = e => { if (e.key === 'Enter') conCodigo(); }; }
        const ok = fondo.querySelector('#apb-ok'); if (ok) ok.onclick = conCodigo;
        const en = fondo.querySelector('#apb-enviar'); if (en) en.onclick = pedir;
      }
      const err = t => { const e = fondo.querySelector('#apb-err'); if (e) e.textContent = t || ''; };
      async function conCodigo() {
        const b = fondo.querySelector('#apb-ok'), v = (fondo.querySelector('#apb-pin').value || '').trim();
        if (v.length < 4) { err('Escribe el código completo.'); return; }
        b.disabled = true; b.textContent = 'Verificando…'; err('');
        try {
          const { data, error } = await cliente.rpc('aprob_con_codigo', { p_tipo: tipo, p_resumen: resumen, p_detalle: det, p_monto: monto, p_pedido_por: quien, p_pin: v });
          if (error) throw error;
          if (!data || !data.ok) { err(msgPin(data || {})); fondo.querySelector('#apb-pin').value = ''; return; }
          const u = await cliente.rpc('aprob_usar', { p_id: data.id, p_ref: o.ref || null });
          if (u.error || !u.data || !u.data.ok) { err('No se pudo registrar la autorización. Intenta de nuevo.'); return; }
          fin({ ok: true, por: data.por, id: data.id });
        } catch (e) { err((e && e.message) || 'Sin conexión. Intenta de nuevo.'); }
        finally { const bb = fondo.querySelector('#apb-ok'); if (bb) { bb.disabled = false; bb.textContent = 'Autorizar'; } }
      }
      async function pedir() {
        const b = fondo.querySelector('#apb-enviar'); b.disabled = true; b.textContent = 'Enviando…'; err('');
        try {
          const { data, error } = await cliente.rpc('aprob_pedir', { p_tipo: tipo, p_resumen: resumen, p_detalle: det, p_monto: monto, p_pedido_por: quien });
          if (error) throw error;
          solId = data.id; pintar(); esperar();
        } catch (e) { err((e && e.message) || 'Sin conexión. Intenta de nuevo.'); b.disabled = false; b.textContent = 'Enviar solicitud'; }
      }
      async function esperar() {
        if (listo) return;
        try {
          const { data } = await cliente.rpc('aprob_estado', { p_id: solId });
          const e = data && data.estado;
          if (e === 'aprobada') {
            const u = await cliente.rpc('aprob_usar', { p_id: solId, p_ref: o.ref || null });
            if (u.data && u.data.ok) { fin({ ok: true, por: data.resuelto_por, id: solId }); return; }
          }
          if (e === 'rechazada' || e === 'vencida' || e === 'cancelada') {
            const box = fondo.querySelector('.apb-esp');
            if (box) box.innerHTML = `<span style="font-size:24px">❌</span><div><b>${e === 'rechazada' ? 'No fue autorizado' : 'La solicitud venció'}</b>${data.resuelto_por ? `<br>${esc(data.resuelto_por)}` : ''}${data.motivo ? `: ${esc(data.motivo)}` : ''}</div>`;
            const bt = fondo.querySelector('[data-x].apb-btn'); if (bt) { bt.textContent = 'Cerrar'; bt.onclick = () => fin({ ok: false }); }
            solId = null; return;
          }
        } catch (_) {}
        timer = setTimeout(esperar, document.hidden ? 8000 : 3500);
      }
      document.addEventListener('keydown', tecla);
      document.body.appendChild(fondo); pintar();
    });
  }

  // Para mostrar quién autorizó en notas/motivos ("Autorizó: Ana")
  function nota(a) { return a && a.por ? `Autorizó: ${a.por}` : ''; }

  window.N360Aprob = { cargar, necesita, revisar, autorizar, nota, _c: C };
})();
