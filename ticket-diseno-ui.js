/* ============================================================
   TICKET-DISENO-UI.JS — Pantalla "Diseño del ticket" (Ventas)
   Se abre desde la configuración del ticket. Muestra las plantillas
   con vista previa en vivo, permite imprimir una prueba y guarda
   SOLO la columna diseno_ticket del propio negocio.
   ============================================================ */
(function () {
  'use strict';
  const TP = () => window.N360TicketPlantillas;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t) => { try { showToast(m, t); } catch (_) { alert(m); } };
  const cfgVR = () => { try { return (typeof VR !== 'undefined' && VR.config) || {}; } catch (_) { return {}; } };
  const est = () => { try { return typeof S !== 'undefined' ? S : {}; } catch (_) { return {}; } };
  let D = null, guardando = false;

  function css() {
    if (document.getElementById('tpd-css')) return;
    const st = document.createElement('style'); st.id = 'tpd-css';
    st.textContent = `
.tpd-fondo *,.tpd-fondo *::before,.tpd-fondo *::after{box-sizing:border-box}
.tpd-fondo [hidden]{display:none!important}
.tpd-corto{display:none}
.tpd-fondo{position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:14px}
.tpd{width:100%;max-width:1120px;max-height:94vh;display:flex;flex-direction:column;background:var(--bg-card,#fff);color:var(--text,#0f172a);border-radius:18px;box-shadow:0 30px 80px rgba(0,0,0,.35);overflow:hidden}
.tpd-cab{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid var(--border,#e2e8f0)}
.tpd-cab h3{margin:0;font-size:18px}.tpd-cab p{margin:2px 0 0;font-size:13px;color:var(--text-secondary,#64748b)}
.tpd-x{margin-left:auto;border:0;background:none;font-size:22px;cursor:pointer;color:inherit;width:38px;height:38px;border-radius:10px}
.tpd-cuerpo{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:0;overflow:auto;flex:1}
.tpd-izq{padding:16px 20px;overflow:auto}.tpd-der{padding:16px 20px;background:var(--bg-secondary,#f1f5f9);display:flex;flex-direction:column;align-items:center;gap:10px;min-height:0}
.tpd-gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin-bottom:16px}
.tpd-pl{text-align:left;border:2px solid var(--border,#e2e8f0);background:var(--bg-card,#fff);color:inherit;border-radius:12px;padding:10px 11px;cursor:pointer;font:inherit}
.tpd-pl b{display:block;font-size:14px}.tpd-pl span{display:block;font-size:12px;color:var(--text-secondary,#64748b);margin-top:2px;line-height:1.35}
.tpd-pl[aria-pressed="true"]{border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.15)}
.tpd-sec{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--text-secondary,#64748b);margin:14px 0 8px}
.tpd-g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.tpd-c{display:grid;gap:4px;font-size:13px;font-weight:600}
.tpd-c input,.tpd-c select,.tpd-c textarea{font:inherit;font-weight:400;padding:9px 10px;border-radius:10px;border:1px solid var(--border,#cbd5e1);background:var(--bg-input,var(--bg-card,#fff));color:inherit;width:100%}
.tpd-ch{display:flex;align-items:center;gap:8px;font-size:13.5px;padding:6px 0;cursor:pointer}.tpd-ch input{width:18px;height:18px}
.tpd-vista{flex:none;background:#fff;border-radius:6px;box-shadow:0 6px 24px rgba(15,23,42,.18);border:0;display:block}
.tpd-nota{font-size:12.5px;line-height:1.45;color:var(--text-secondary,#64748b);background:var(--bg-card,#fff);border:1px solid var(--border,#e2e8f0);border-radius:10px;padding:9px 11px;width:100%}
.tpd-aviso{font-size:13px;background:#fef3c7;color:#78350f;border-radius:10px;padding:9px 11px;margin-bottom:10px}
.tpd-pie{display:flex;gap:10px;align-items:center;justify-content:flex-end;padding:12px 20px;border-top:1px solid var(--border,#e2e8f0);flex-wrap:wrap}
.tpd-btn{font:inherit;font-weight:700;padding:10px 16px;border-radius:11px;border:1px solid var(--border,#cbd5e1);background:var(--bg-card,#fff);color:inherit;cursor:pointer}
.tpd-btn.prim{background:#2563eb;border-color:#2563eb;color:#fff}.tpd-btn:disabled{opacity:.6;cursor:not-allowed}
.tpd-abrir{display:flex;align-items:center;gap:12px;border:1px dashed var(--border,#cbd5e1);border-radius:12px;padding:10px 12px;margin:6px 0 12px}
.tpd-abrir b{display:block}.tpd-abrir small{color:var(--text-secondary,#64748b)}
@media (max-width:820px){.tpd-cuerpo{grid-template-columns:1fr;grid-auto-rows:max-content}.tpd-der,.tpd-izq{min-height:auto;overflow:visible}.tpd-der{order:-1}.tpd-g{grid-template-columns:1fr}.tpd{max-height:100vh;height:100%;border-radius:0}.tpd-fondo{padding:0}
.tpd-pie{padding:10px 12px calc(10px + env(safe-area-inset-bottom));gap:8px;flex-wrap:nowrap}.tpd-pie>span{display:none}.tpd-pie .tpd-btn{flex:1;padding:11px 8px;font-size:14px;white-space:nowrap}.tpd-largo{display:none}.tpd-corto{display:inline}
.tpd-cab{padding:12px 14px}.tpd-cab p{font-size:12px}.tpd-izq,.tpd-der{padding:12px 14px}}`;
    document.head.appendChild(st);
  }

  function valorForm(id, defecto) { const el = document.getElementById(id); return el && typeof el.value === 'string' && el.value.trim() ? el.value.trim() : defecto; }
  function anchoActual() {
    const r = document.querySelector('input[name="vrc-ancho"]:checked');
    return (r && r.value) || cfgVR().ancho_ticket || '80mm';
  }
  function datosVista() {
    const s = est(), c = cfgVR(), emp = s.empresaConfig || {};
    let simbolo = 'NIO'; try { simbolo = sym(); } catch (_) {}
    const conv = n => { try { return convertirParaMostrar(parseFloat(n || 0), s.moneda); } catch (_) { return n; } };
    const a = anchoActual();
    return TP().datosEjemplo({
      ancho: ['58mm', '76mm', '80mm'].includes(a) ? a : '80mm', simbolo, conv,
      negocio: {
        nombre: valorForm('vrc-nombre', c.nombre_ticket || emp.nombre_comercial || 'Mi negocio'),
        ruc: valorForm('vrc-ruc', c.ruc_ticket || ''), rucEmpresa: emp.ruc || '',
        direccion: valorForm('vrc-direccion', c.direccion_ticket || ''), telefono: valorForm('vrc-telefono', c.telefono_ticket || ''),
        logo: emp.logo_principal_url || emp.logo_url || '',
      },
      pie: valorForm('vrc-mensaje', c.mensaje_pie_ticket || 'Gracias por su compra'),
    });
  }
  function htmlVista() {
    const d = datosVista();
    return TP().usaPlantilla(D) ? (TP().render(D, d) || TP().vistaClasico(d)) : TP().vistaClasico(d);
  }

  function pintarVista() {
    const f = document.getElementById('tpd-vista'); if (!f) return;
    const a = datosVista().ancho, px = a === '58mm' ? 230 : a === '76mm' ? 290 : 305;
    f.style.width = px + 'px';
    const medir = () => { try { const d = f.contentDocument; const h = Math.max(d.documentElement.scrollHeight, d.body ? d.body.scrollHeight : 0); if (h > 50) f.style.height = Math.min(1600, h + 6) + 'px'; } catch (_) {} };
    f.onload = () => { medir(); setTimeout(medir, 250); };
    f.srcdoc = htmlVista();
    const etq = document.getElementById('tpd-ancho'); if (etq) etq.textContent = 'Papel ' + a + ' · vista previa con una venta de ejemplo';
  }

  function leerForm() {
    const v = id => document.getElementById(id);
    D = TP().normalizar({
      plantilla: D.plantilla,
      logo: v('tpd-logo').value, moneda: v('tpd-moneda').value,
      titulo: v('tpd-titulo').value, mostrar_ruc: v('tpd-ruc').checked,
      cliente_final: v('tpd-cf').checked ? 'mostrar' : 'ocultar', mostrar_atendido: v('tpd-at').checked,
      pie_extra: v('tpd-pie').value, qr: v('tpd-qr').value, qr_url: v('tpd-qrurl').value, qr_texto: v('tpd-qrtxt').value,
      letra: v('tpd-letra').checked ? 'grande' : 'normal',
    });
    const urlOk = D.qr !== 'enlace' || !!D.qr_url;
    v('tpd-qrurl-wrap').hidden = D.qr !== 'enlace';
    v('tpd-qrurl-err').textContent = urlOk ? '' : 'Escribe un enlace completo que empiece con https://';
    pintarVista();
  }
  function pintarForm() {
    const P = TP().PLANTILLAS.find(p => p.id === D.plantilla) || TP().PLANTILLAS[0];
    const clasico = P.id === 'clasico';
    let simb = 'NIO'; try { simb = sym(); } catch (_) {}
    const simbBonito = TP().SIMBOLOS[String(simb).toUpperCase()] || simb;
    document.getElementById('tpd-opciones').innerHTML = clasico
      ? `<div class="tpd-nota">El ticket <b>Clásico</b> es el de siempre: no tiene opciones de diseño. Sus datos (nombre, RUC, dirección, teléfono y mensaje) se cambian en la configuración del ticket.</div>`
      : `<div class="tpd-g">
          <label class="tpd-c">Logo<select id="tpd-logo">${[['auto', 'Como trae el diseño'], ['ninguno', 'Sin logo'], ['pequeno', 'Pequeño'], ['mediano', 'Mediano'], ['grande', 'Grande']].map(([k, t]) => `<option value="${k}"${D.logo === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="tpd-c">Moneda<select id="tpd-moneda"><option value="simbolo"${D.moneda === 'simbolo' ? ' selected' : ''}>${esc(simbBonito)} 720.00</option><option value="codigo"${D.moneda === 'codigo' ? ' selected' : ''}>${esc(simb)} 720.00</option></select></label>
          <label class="tpd-c" style="grid-column:1/-1">Título del ticket<input id="tpd-titulo" maxlength="30" placeholder="Sin título" value="${esc(D.titulo !== null ? D.titulo : P.titulo)}"></label>
        </div>
        <label class="tpd-ch"><input type="checkbox" id="tpd-ruc"${D.mostrar_ruc ? ' checked' : ''}> Mostrar RUC</label>
        <label class="tpd-ch"><input type="checkbox" id="tpd-at"${D.mostrar_atendido ? ' checked' : ''}> Mostrar quién atendió</label>
        <label class="tpd-ch"><input type="checkbox" id="tpd-cf"${D.cliente_final === 'mostrar' ? ' checked' : ''}> Mostrar "Consumidor final" cuando no hay cliente</label>
        <label class="tpd-ch"><input type="checkbox" id="tpd-letra"${D.letra === 'grande' ? ' checked' : ''}> Letra más grande</label>
        <div class="tpd-sec">Al final del ticket</div>
        <label class="tpd-c">Texto extra (hasta 4 líneas)<textarea id="tpd-pie" rows="3" maxlength="200" placeholder="Ej.: Horario: lunes a sábado, 8 am a 6 pm&#10;Síguenos en Facebook: OrtXclean">${esc(D.pie_extra)}</textarea></label>
        <div class="tpd-g" style="margin-top:10px">
          <label class="tpd-c">Código QR<select id="tpd-qr"><option value="ninguno"${D.qr === 'ninguno' ? ' selected' : ''}>Sin QR</option><option value="whatsapp"${D.qr === 'whatsapp' ? ' selected' : ''}>A mi WhatsApp (teléfono del ticket)</option><option value="enlace"${D.qr === 'enlace' ? ' selected' : ''}>A un enlace (catálogo, Facebook…)</option></select></label>
          <label class="tpd-c">Texto bajo el QR<input id="tpd-qrtxt" maxlength="60" placeholder="Ej.: Pide por WhatsApp" value="${esc(D.qr_texto)}"></label>
          <label class="tpd-c" id="tpd-qrurl-wrap" style="grid-column:1/-1"${D.qr === 'enlace' ? '' : ' hidden'}>Enlace del QR<input id="tpd-qrurl" maxlength="300" placeholder="https://…" value="${esc(D.qr_url)}" aria-describedby="tpd-qrurl-err"><small id="tpd-qrurl-err" style="color:#b91c1c;font-weight:500" aria-live="polite"></small></label>
        </div>`;
    document.querySelectorAll('.tpd-pl').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pl === D.plantilla)));
    pintarVista();
  }

  function abrir() {
    if (!TP()) { toast('No se pudo cargar el diseño de tickets. Recarga la página.', 'error'); return; }
    css();
    D = TP().normalizar(cfgVR().diseno_ticket || { plantilla: 'clasico' });
    const a = anchoActual();
    const avisoAncho = a === 'carta' ? 'Elegiste <b>Carta / A4</b>: ese formato usa su propio comprobante de hoja completa. Las plantillas se usan con papel de 58, 76 u 80 mm.'
      : a === 'epson_tmu220' ? 'Con <b>EPSON TM-U220</b> se imprime el ticket clásico con letra de matriz. Las plantillas se usan con papel de 58, 76 u 80 mm.' : '';
    const f = document.createElement('div'); f.className = 'tpd-fondo'; f.id = 'tpd-fondo';
    f.innerHTML = `<div class="tpd" role="dialog" aria-modal="true" aria-labelledby="tpd-t">
      <div class="tpd-cab"><div><h3 id="tpd-t">🎨 Diseño del ticket</h3><p>Elige cómo se ve tu ticket. Los montos y la forma de imprimir no cambian.</p></div><button class="tpd-x" type="button" data-cerrar aria-label="Cerrar">×</button></div>
      <div class="tpd-cuerpo">
        <div class="tpd-izq">
          ${avisoAncho ? `<div class="tpd-aviso">${avisoAncho}</div>` : ''}
          <div class="tpd-sec" style="margin-top:0">Plantillas</div>
          <div class="tpd-gal">${TP().PLANTILLAS.map(p => `<button type="button" class="tpd-pl" data-pl="${p.id}" aria-pressed="false"><b>${esc(p.nombre)}</b><span>${esc(p.desc)}</span></button>`).join('')}</div>
          <div class="tpd-sec">Opciones</div>
          <div id="tpd-opciones"></div>
        </div>
        <div class="tpd-der">
          <div id="tpd-ancho" style="font-size:12.5px;color:var(--text-secondary,#64748b)"></div>
          <iframe id="tpd-vista" class="tpd-vista" title="Vista previa del ticket" sandbox="allow-same-origin" style="height:520px"></iframe>
          <div class="tpd-nota">Se usa en <b>Venta rápida</b> y <b>Nueva venta</b> al imprimir desde el navegador, y al reimprimir. Si imprimes por Bluetooth, USB, RawBT o la app de escritorio, el ticket sale con su formato directo de siempre.</div>
        </div>
      </div>
      <div class="tpd-pie">
        <button class="tpd-btn" type="button" data-prueba>🖨️ <span class="tpd-largo">Imprimir prueba</span><span class="tpd-corto">Prueba</span></button>
        <span style="flex:1"></span>
        <button class="tpd-btn" type="button" data-cerrar>Cancelar</button>
        <button class="tpd-btn prim" type="button" data-guardar>Guardar<span class="tpd-largo"> diseño</span></button>
      </div></div>`;
    document.body.appendChild(f);
    f.addEventListener('click', e => {
      if (e.target === f || e.target.closest('[data-cerrar]')) { cerrar(); return; }
      const pl = e.target.closest('[data-pl]');
      if (pl) { const base = TP().normalizar({ plantilla: pl.dataset.pl }); D = Object.assign(base, { pie_extra: D.pie_extra, qr_url: D.qr_url, qr_texto: D.qr_texto, moneda: D.moneda, mostrar_ruc: D.mostrar_ruc, mostrar_atendido: D.mostrar_atendido, cliente_final: D.cliente_final, letra: D.letra }); pintarForm(); return; }
      if (e.target.closest('[data-prueba]')) { imprimirPrueba(); return; }
      if (e.target.closest('[data-guardar]')) guardar(e.target.closest('[data-guardar]'));
    });
    f.addEventListener('input', e => { if (e.target.closest('#tpd-opciones')) leerForm(); });
    f.addEventListener('change', e => { if (e.target.closest('#tpd-opciones')) leerForm(); });
    document.addEventListener('keydown', alEsc);
    pintarForm();
  }
  function alEsc(e) { if (e.key === 'Escape') cerrar(); }
  function cerrar() { const f = document.getElementById('tpd-fondo'); if (f) f.remove(); document.removeEventListener('keydown', alEsc); }

  function imprimirPrueba() {
    const html = htmlVista();
    let win = null;
    try { win = window.open('', '_blank', 'width=380,height=600'); } catch (_) {}
    if (!win && typeof ventanaImpresionSinPopup === 'function') win = ventanaImpresionSinPopup();
    if (!win) { toast('El navegador bloqueó la ventana de impresión (permite pop-ups)', 'error'); return; }
    win.document.open(); win.document.write(html); win.document.close();
    let ya = false; const imprimir = () => { if (ya) return; ya = true; try { win.focus(); win.print(); } catch (_) {} };
    const img = win.document.querySelector('.ticket-logo');
    if (img && !img.complete) { img.addEventListener('load', imprimir); img.addEventListener('error', imprimir); setTimeout(imprimir, 1500); }
    else { win.onload = imprimir; setTimeout(imprimir, 400); }
  }

  async function guardar(btn) {
    if (guardando) return;
    if (D.qr === 'enlace' && !D.qr_url) { toast('Escribe el enlace del QR (https://…) o elige otra opción de QR', 'error'); return; }
    const s = est();
    if (!s.userId || typeof sb === 'undefined') { toast('Sesión no lista. Recarga la página.', 'error'); return; }
    guardando = true; btn.disabled = true; const t = btn.innerHTML; btn.textContent = 'Guardando…';
    const valor = D.plantilla === 'clasico' ? null : Object.assign({}, D, { guardado_en: new Date().toISOString() });
    try {
      const { data, error } = await sb.from('configuracion_venta_rapida').update({ diseno_ticket: valor, updated_at: new Date().toISOString() })
        .eq('auth_user_id', s.userId).select('diseno_ticket').maybeSingle();
      if (error) throw error;
      if (!data) { toast('Primero guarda la configuración del ticket (botón Guardar de esta ventana) y luego elige el diseño.', 'error'); return; }
      try { if (typeof VR !== 'undefined') { VR.config = VR.config || {}; VR.config.diseno_ticket = data.diseno_ticket; } } catch (_) {}
      pintarBoton();
      cerrar();
      toast('🎨 Diseño del ticket guardado: ' + (TP().PLANTILLAS.find(p => p.id === D.plantilla) || {}).nombre, 'success');
    } catch (e) {
      toast('No se pudo guardar el diseño. Revisa tu conexión e intenta de nuevo.', 'error');
    } finally { guardando = false; btn.disabled = false; btn.innerHTML = t; }
  }

  /* Botón dentro de la configuración del ticket */
  function pintarBoton() {
    const b = document.getElementById('tpd-boton'); if (!b || !TP()) return;
    const d = TP().normalizar(cfgVR().diseno_ticket);
    const P = TP().PLANTILLAS.find(p => p.id === d.plantilla) || TP().PLANTILLAS[0];
    b.querySelector('[data-actual]').textContent = 'Diseño actual: ' + P.nombre;
  }
  function insertarBoton() {
    const modal = document.getElementById('modal-vr-config'); if (!modal) return false;
    if (document.getElementById('tpd-boton')) { pintarBoton(); return true; }
    const titulo = [...modal.querySelectorAll('.form-section-title')].find(x => /ticket/i.test(x.textContent));
    if (!titulo) return false;
    const div = document.createElement('div'); div.className = 'tpd-abrir'; div.id = 'tpd-boton';
    div.innerHTML = `<span style="font-size:24px">🎨</span><div style="flex:1;min-width:0"><b>Diseño del ticket</b><small data-actual>Diseño actual: Clásico</small></div><button type="button" class="btn btn-secondary btn-sm">Elegir diseño</button>`;
    div.querySelector('button').addEventListener('click', abrir);
    titulo.insertAdjacentElement('afterend', div);
    css(); pintarBoton();
    return true;
  }
  function iniciar() {
    if (insertarBoton()) {
      // Al abrir la configuración, refresca el nombre del diseño actual
      const modal = document.getElementById('modal-vr-config');
      new MutationObserver(() => pintarBoton()).observe(modal, { attributes: true, attributeFilter: ['class', 'style'] });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  window.N360TicketDiseno = { abrir };
})();
