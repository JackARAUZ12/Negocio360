/* ============================================================
   VENTAS › NOTA DE CRÉDITO (comprobante de una devolución)
   ------------------------------------------------------------
   Solo arma e imprime el DOCUMENTO de una devolución ya registrada:
   no toca inventario, Caja, crédito ni impuestos (eso lo hace
   registrar_devolucion_venta, sin cambios).

   • Ticket: con el mismo encabezado, ancho de papel e impresoras que
     el recibo de venta (RawBT, app de escritorio, Bluetooth, USB o la
     impresión normal). Si el negocio usa "Carta", sale el PDF.
   • PDF tamaño carta (comprobante-carta.js) con "Nota de Crédito",
     la factura que corrige, el detalle, IVA, cómo se devolvió y firmas.
   • Enviar por WhatsApp o correo (N360Enviar).
   • Lista de devoluciones con búsqueda, para reimprimir/descargar/enviar.

   Usa lo que ya existe en ventas.js y en los archivos de impresión.
   ============================================================ */
(function () {
  'use strict';
  if (window.N360NotaCredito) return;

  const $ = id => document.getElementById(id);
  const e = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const fmtCant = n => Number(n || 0).toLocaleString('es-NI', { maximumFractionDigits: 3 });
  const fecha = f => (typeof fmtFecha === 'function' && f) ? fmtFecha(f) : (f || '');
  const cfgTicket = () => (typeof VR !== 'undefined' && VR.config) || {};
  const negocio = cfg => cfg.nombre_ticket || S.empresaConfig?.nombre_comercial || 'Mi negocio';

  /* ---------- Datos de una devolución (todo lo que necesitan los documentos) ---------- */
  async function datos(id) {
    const { data: d, error } = await sb.from('devoluciones_venta').select('*').eq('id', id).eq('auth_user_id', S.userId).maybeSingle();
    if (error || !d) throw error || new Error('No se encontró la devolución');
    const [{ data: det }, { data: v }, banco] = await Promise.all([
      sb.from('devolucion_venta_detalles').select('*').eq('devolucion_id', d.id).eq('auth_user_id', S.userId).order('created_at'),
      sb.from('ventas').select('id, numero_venta, fecha, cliente_id, cliente_nombre, iva_porcentaje').eq('id', d.venta_id).eq('auth_user_id', S.userId).maybeSingle(),
      d.banco_id ? sb.from('bancos').select('nombre').eq('id', d.banco_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    const items = (det || []).map(x => {
      const cant = Number(x.cantidad) || 0, monto = r2(x.monto);
      return { nombre: x.producto_nombre || 'Ítem', cantidad: cant, precio: cant > 0 ? r2(monto / cant) : monto, subtotal: monto,
        producto_id: x.producto_id || null, tipo_item: x.tipo_item, reingresa: !!x.reingresa };
    });
    const total = r2(d.total), impuesto = r2(d.impuesto);
    // Cómo se devolvió el valor: dinero (con su método/banco), rebajado de la deuda, intereses que ya no se cobran.
    const forma = [];
    if (Number(d.monto_dinero) > 0) forma.push({ t: `Devuelto en dinero${d.metodo_pago_nombre ? ' (' + d.metodo_pago_nombre + (banco.data?.nombre ? ' · ' + banco.data.nombre : '') + ')' : ''}`, m: r2(d.monto_dinero) });
    if (Number(d.monto_credito) > 0) forma.push({ t: 'Rebajado de su deuda', m: r2(d.monto_credito) });
    if (Number(d.deuda_condonada) > 0) forma.push({ t: 'Intereses que ya no se cobran', m: r2(d.deuda_condonada) });
    return { d, v: v || {}, items, total, impuesto, subtotal: r2(total - impuesto), forma };
  }

  /* ---------- PDF tamaño carta ---------- */
  async function pdfDoc(id, X) {
    X = X || await datos(id);
    const { d, v } = X;
    const info = [['Corrige la factura', v.numero_venta || '—'], ['Fecha de la factura', fecha(v.fecha) || '—'], ['Motivo', d.motivo || '—']];
    X.forma.forEach(f => info.push([f.t, fmt(f.m)]));
    return generarComprobanteCartaPDF('venta', {
      titulo: 'Nota de Crédito (devolución)', userId: S.userId,
      numero: d.numero, fecha: fecha(d.fecha),
      cliente_nombre: v.cliente_nombre || 'Consumidor final', cliente_id: v.cliente_id || null,
      subtotal: X.subtotal, descuento: 0, impuesto: X.impuesto, iva_porcentaje: X.impuesto > 0 ? v.iva_porcentaje : null, total: X.total,
      infoCredito: info,
      destacado: { titulo: 'VALOR DEVUELTO AL CLIENTE', valor: fmt(X.total), nota: `Corrige la factura ${v.numero_venta || ''}`.trim() },
      observaciones: X.items.some(i => i.tipo_item !== 'servicio')
        ? X.items.filter(i => i.tipo_item !== 'servicio').map(i => `${i.nombre}: ${i.reingresa ? 'vuelve al inventario' : 'no vuelve al inventario (dañado)'}`).join(' · ') : '',
      atendido_por: d.usuario_nombre || '',
      firmas: ['Entregó (negocio)', 'Recibí conforme (cliente)'], sinMensajeTicket: true,
      empresaNombre: cfgTicket().nombre_ticket || S.empresaConfig?.nombre_comercial || 'Mi negocio',
      empresaDireccion: S.empresaConfig?.direccion || '', empresaTelefono: S.empresaConfig?.telefono || S.empresaConfig?.whatsapp || '',
      empresaRuc: S.empresaConfig?.ruc || '', moneda_simbolo: typeof monedaParaMostrar === 'function' ? monedaParaMostrar(S.empresaConfig?.moneda) : 'C$',
    }, X.items.map(i => ({ nombre: i.nombre, cantidad: i.cantidad, precio: i.precio, descuento: 0, subtotal: i.subtotal, producto_id: i.producto_id })));
  }
  const nombreArchivo = d => `Nota_de_credito_${String(d.numero || 'devolucion').replace(/[^\w\-]/g, '')}.pdf`;
  async function descargarPDF(id) {
    try {
      const X = await datos(id);
      const doc = await pdfDoc(id, X);
      if (typeof entregarPDFRecibo === 'function') entregarPDFRecibo(doc, nombreArchivo(X.d), true); else doc.save(nombreArchivo(X.d));
    } catch (err) { console.error('Nota de crédito PDF:', err); showToast('No se pudo generar la nota de crédito', 'error'); }
  }

  /* ---------- Enviar por WhatsApp o correo ---------- */
  async function enviar(id) {
    let X;
    try { X = await datos(id); } catch (err) { showToast('No se pudo cargar la devolución', 'error'); return; }
    if (!window.N360Enviar) { descargarPDF(id); return; }
    const neg = S.empresaConfig?.nombre_comercial || '';
    const primer = String(X.v.cliente_nombre || '').trim().split(' ')[0];
    const generico = !primer || /^(cliente|consumidor)/i.test(primer);
    N360Enviar.abrir({
      titulo: `nota de crédito ${X.d.numero}`,
      archivo: nombreArchivo(X.d),
      asunto: `Nota de crédito ${X.d.numero}${neg ? ' — ' + neg : ''}`,
      texto: `Hola${generico ? '' : ' ' + primer} 👋 Te compartimos la nota de crédito ${X.d.numero} por tu devolución de ${fmt(X.total)} (factura ${X.v.numero_venta || ''}).${neg ? '\n— ' + neg : ''}`,
      cliente: { nombre: X.v.cliente_nombre || '' },
      generar: () => pdfDoc(id, X),
    });
    if (X.v.cliente_id) {
      try {
        const { data } = await sb.from('clientes').select('telefono,whatsapp,correo').eq('id', X.v.cliente_id).eq('auth_user_id', S.userId).maybeSingle();
        const w = $('n360env-wa'), c = $('n360env-correo');
        if (data && w && !w.value) w.value = data.whatsapp || data.telefono || '';
        if (data && c && !c.value) c.value = data.correo || '';
      } catch (_) { /* se escriben a mano */ }
    }
  }

  /* ---------- Ticket (mismas impresoras que el recibo de venta) ---------- */
  // ¿Se imprime por una vía directa (sin ventana del navegador)? Mismo criterio que "Reimprimir ticket".
  function viaDirectaLista(c) {
    const btListo = typeof btActivoLocal === 'function' && btActivoLocal() && typeof ESCPOS_BT_DEVICE !== 'undefined' && !!ESCPOS_BT_DEVICE;
    const usbListo = !!$('vrc-usar-usb')?.checked && typeof escposConectado === 'function' && escposConectado();
    const nativaLista = !!(window.negocio360Print?.disponible && localStorage.getItem('n360_impresora_nativa'));
    return btListo || usbListo || nativaLista || (c || {}).ancho_ticket === 'carta' || !!(window.rawbtActivo && window.rawbtActivo(c || {}));
  }
  // Se llama EN EL CLIC (antes de cualquier espera) para que el navegador no bloquee la ventana del ticket.
  function preabrirVentana() {
    const app = typeof enAppAndroid === 'function' && enAppAndroid();
    if (app || viaDirectaLista(cfgTicket())) return null;
    try {
      const w = window.open('', '_blank', 'width=380,height=640');
      if (w) w.document.write('<p style="font-family:sans-serif;color:#888;padding:20px">Generando la nota de crédito…</p>');
      return w;
    } catch (_) { return null; }
  }
  // Datos simples para las impresoras directas (ESC/POS: app de escritorio, Bluetooth, USB).
  function datosESCPOS(cfg, X) {
    const { d, v } = X;
    const lineas = [];
    X.items.forEach(i => { lineas.push(i.nombre); lineas.push(`  ${fmtCant(i.cantidad)} x ${fmt(i.precio)}  ${fmt(i.subtotal)}`); });
    const pie = [`Subtotal: ${fmt(X.subtotal)}`];
    if (X.impuesto > 0) pie.push(`IVA: ${fmt(X.impuesto)}`);
    pie.push(`TOTAL DEVUELTO: ${fmt(X.total)}`);
    X.forma.forEach(f => pie.push(`${f.t}: ${fmt(f.m)}`));
    return {
      nombreNegocio: negocio(cfg),
      encabezadoLineas: [
        ...(cfg.ruc_ticket ? ['RUC: ' + cfg.ruc_ticket] : []), ...(cfg.direccion_ticket ? [cfg.direccion_ticket] : []), ...(cfg.telefono_ticket ? ['Tel: ' + cfg.telefono_ticket] : []),
        'NOTA DE CREDITO (DEVOLUCION)', `No.: ${d.numero}`, `Fecha: ${fecha(d.fecha)}`, `Corrige factura: ${v.numero_venta || '-'}`,
        `Cliente: ${v.cliente_nombre || 'Consumidor final'}`, `Motivo: ${d.motivo || '-'}`,
      ],
      items: lineas,
      totalTexto: pie.join('\n'),
      piePagina: '\n\n______________________\nRecibi conforme (cliente)' + (d.usuario_nombre ? `\nAtendio: ${d.usuario_nombre}` : ''),
      columnas: typeof columnasImpresionDirecta === 'function' ? columnasImpresionDirecta(cfg.ancho_ticket) : 40,
    };
  }
  // Para RawBT (Android): mismos datos, como elementos de impresora.
  function elementosRawBT(cfg, X) {
    const { d, v } = X, el = [];
    const logo = S.empresaConfig?.logo_principal_url || S.empresaConfig?.logo_url || '';
    if (logo) el.push({ t: 'logo', url: logo });
    el.push({ t: 'centro', texto: negocio(cfg), negrita: true, grande: true });
    if (cfg.ruc_ticket) el.push({ t: 'centro', texto: 'RUC: ' + cfg.ruc_ticket });
    if (cfg.direccion_ticket) el.push({ t: 'centro', texto: cfg.direccion_ticket });
    if (cfg.telefono_ticket) el.push({ t: 'centro', texto: 'Tel: ' + cfg.telefono_ticket });
    el.push({ t: 'linea' }, { t: 'centro', texto: 'NOTA DE CRÉDITO', negrita: true }, { t: 'centro', texto: '(Devolución)' }, { t: 'linea' });
    el.push({ t: 'fila', izq: 'No.:', der: d.numero, negrita: true }, { t: 'fila', izq: 'Fecha:', der: fecha(d.fecha) },
      { t: 'fila', izq: 'Corrige factura:', der: v.numero_venta || '—' }, { t: 'fila', izq: 'Cliente:', der: v.cliente_nombre || 'Consumidor final' },
      { t: 'texto', texto: 'Motivo: ' + (d.motivo || '—') }, { t: 'linea' });
    X.items.forEach(i => { el.push({ t: 'texto', texto: i.nombre }, { t: 'fila', izq: `${fmtCant(i.cantidad)} x ${fmt(i.precio)}`, der: fmt(i.subtotal) }); });
    el.push({ t: 'linea' }, { t: 'fila', izq: 'Subtotal', der: fmt(X.subtotal) });
    if (X.impuesto > 0) el.push({ t: 'fila', izq: 'IVA', der: fmt(X.impuesto) });
    el.push({ t: 'fila', izq: 'TOTAL DEVUELTO', der: fmt(X.total), negrita: true, grande: true });
    X.forma.forEach(f => el.push({ t: 'fila', izq: f.t, der: fmt(f.m) }));
    el.push({ t: 'linea' }, { t: 'texto', texto: ' ' }, { t: 'texto', texto: ' ' }, { t: 'centro', texto: '______________________' }, { t: 'centro', texto: 'Recibí conforme (cliente)' });
    if (d.usuario_nombre) el.push({ t: 'centro', texto: 'Atendió: ' + d.usuario_nombre });
    return el;
  }
  // Ticket normal (ventana del navegador), con el mismo ancho y estilo que el recibo de venta.
  function htmlTicket(cfg, X) {
    const { d, v } = X;
    const anchos = ['58mm', '76mm', '80mm'], esEpson = cfg.ancho_ticket === 'epson_tmu220';
    const ancho = esEpson ? '76mm' : (anchos.includes(cfg.ancho_ticket) ? cfg.ancho_ticket : '80mm');
    const fs = ancho === '58mm' ? 9.5 : 11, fsT = ancho === '58mm' ? 11.5 : 13, fsN = ancho === '58mm' ? 12 : 13;
    const logo = S.empresaConfig?.logo_principal_url || S.empresaConfig?.logo_url || '';
    const fila = (a, b, neg) => `<div class="f${neg ? ' n' : ''}"><span>${a}</span><span>${b}</span></div>`;
    return `<!doctype html><html><head><meta charset="utf-8"><title>${e(d.numero)}</title>
<style>@page{size:${ancho} auto;margin:0}*{box-sizing:border-box}
body{width:${ancho};margin:0 auto;padding:6px 8px;font-family:${esEpson ? "'Courier New',Courier,monospace" : 'Arial,Helvetica,sans-serif'};font-size:${fs}px;color:#000;word-break:keep-all}
.c{text-align:center}.n{font-weight:700}.l{border-top:1px dashed #000;margin:6px 0}.s{font-size:${fs - 1.5}px}
.f{display:flex;justify-content:space-between;gap:6px}.f>:first-child{min-width:0;overflow-wrap:anywhere}.f>:last-child{flex-shrink:0;white-space:nowrap;text-align:right}
.logo{max-width:${ancho === '58mm' ? 70 : 95}px;max-height:60px;object-fit:contain;margin:0 auto 4px;display:block}
.firma{margin-top:38px;border-top:1px solid #000;text-align:center;padding-top:3px}
@media print{button{display:none}}</style></head><body>
${logo ? `<img class="logo" src="${e(logo)}" alt="" onerror="this.style.display='none'">` : ''}
<div class="c n" style="font-size:${fsN}px">${e(negocio(cfg))}</div>
${cfg.ruc_ticket ? `<div class="c">RUC: ${e(cfg.ruc_ticket)}</div>` : ''}${cfg.direccion_ticket ? `<div class="c">${e(cfg.direccion_ticket)}</div>` : ''}${cfg.telefono_ticket ? `<div class="c">Tel: ${e(cfg.telefono_ticket)}</div>` : ''}
<div class="l"></div><div class="c n">NOTA DE CRÉDITO</div><div class="c s">(Devolución)</div><div class="l"></div>
${fila('No.:', `<b>${e(d.numero)}</b>`)}${fila('Fecha:', e(fecha(d.fecha)))}${fila('Corrige factura:', e(v.numero_venta || '—'))}
${fila('Cliente:', e(v.cliente_nombre || 'Consumidor final'), true)}
<div>Motivo: ${e(d.motivo || '—')}</div>
<div class="l"></div>${fila('Descripción', 'Subtotal', true)}<div class="l"></div>
${X.items.map(i => `<div style="margin-top:5px">${e(i.nombre)}</div>${i.tipo_item !== 'servicio' ? `<div class="s">${i.reingresa ? 'Vuelve al inventario' : 'No vuelve al inventario'}</div>` : ''}${fila(`${fmtCant(i.cantidad)} x ${e(fmt(i.precio))}`, e(fmt(i.subtotal)))}`).join('')}
<div class="l"></div>
${fila('Subtotal', e(fmt(X.subtotal)))}${X.impuesto > 0 ? fila('IVA', e(fmt(X.impuesto))) : ''}
<div class="f n" style="font-size:${fsT}px;margin-top:4px"><span>TOTAL DEVUELTO</span><span>${e(fmt(X.total))}</span></div>
${X.forma.map(f => fila(e(f.t), e(fmt(f.m)))).join('')}
<div class="firma">Recibí conforme (cliente)</div>
${d.usuario_nombre ? `<div class="c s" style="margin-top:6px">Atendió: ${e(d.usuario_nombre)}</div>` : ''}
<button onclick="window.print()" style="width:100%;padding:10px;margin-top:10px">Imprimir</button>
<script>setTimeout(function(){window.print()},400)<\/script></body></html>`;
  }

  async function ticket(id, ventanaPrevia) {
    let w = ventanaPrevia === undefined ? preabrirVentana() : ventanaPrevia;
    const cerrarW = () => { try { if (w && !w.closed) w.close(); } catch (_) {} w = null; };
    try {
      if (typeof cargarConfigVentaRapida === 'function') { try { await cargarConfigVentaRapida(); } catch (_) {} }
      const cfg = cfgTicket();
      const X = await datos(id);
      // Hoja carta configurada, o la app de Android: se entrega el PDF.
      if (cfg.ancho_ticket === 'carta' || (typeof enAppAndroid === 'function' && enAppAndroid())) {
        cerrarW();
        const doc = await pdfDoc(id, X);
        if (typeof entregarPDFRecibo === 'function') entregarPDFRecibo(doc, nombreArchivo(X.d), cfg.descargar_pdf_automatico !== false); else doc.save(nombreArchivo(X.d));
        return;
      }
      // RawBT (Android, 80 mm)
      if (window.rawbtActivo && window.rawbtActivo(cfg) && window.rawbtImprimirElementos) {
        try { const rb = await window.rawbtImprimirElementos(elementosRawBT(cfg, X)); if (rb && rb.ok) { cerrarW(); return; } } catch (err) { console.warn('RawBT:', err); }
      }
      const esc = datosESCPOS(cfg, X);
      // App de escritorio (impresión directa)
      const nativa = localStorage.getItem('n360_impresora_nativa') || '';
      if (window.negocio360Print?.disponible && nativa && typeof construirReciboESCPOS === 'function') {
        try { const r = await window.negocio360Print.imprimir(nativa, construirReciboESCPOS(esc)); if (r.ok) { cerrarW(); return; } } catch (err) { console.warn('Impresión nativa:', err); }
      }
      // Bluetooth
      if (typeof btActivoLocal === 'function' && btActivoLocal() && typeof escposBTConectado === 'function' && escposBTConectado() && typeof imprimirReciboBluetooth === 'function') {
        try { const r = await imprimirReciboBluetooth({ ...esc, columnas: typeof columnasTicketBT === 'function' ? columnasTicketBT() : esc.columnas }); if (r.ok) { cerrarW(); return; } } catch (err) { console.warn('Bluetooth:', err); }
      }
      // USB del navegador
      if ($('vrc-usar-usb')?.checked && typeof escposConectado === 'function' && escposConectado() && typeof imprimirReciboESCPOS === 'function') {
        try { const r = await imprimirReciboESCPOS(esc); if (r.ok) { cerrarW(); return; } } catch (err) { console.warn('USB:', err); }
      }
      // Impresión normal
      if (!w || w.closed) w = window.open('', '_blank', 'width=380,height=640');
      if (!w) { showToast('Tu navegador bloqueó la ventana del ticket. Usa "Notas de crédito" para imprimirla o descargar el PDF.', 'warning'); return; }
      w.document.open(); w.document.write(htmlTicket(cfg, X)); w.document.close();
    } catch (err) {
      console.error('Nota de crédito (ticket):', err);
      try { if (w && !w.closed) w.document.body.innerHTML = '<p style="font-family:sans-serif;color:#c00;padding:20px">No se pudo generar la nota de crédito.</p>'; } catch (_) {}
      showToast('No se pudo generar la nota de crédito', 'error');
    }
  }

  /* ---------- Lista de devoluciones (notas de crédito) ---------- */
  const L = { filas: [] };
  function asegurarModal() {
    if ($('modal-notas-credito')) return;
    const div = document.createElement('div');
    div.innerHTML = `
<div class="modal-overlay" id="modal-notas-credito" onclick="if(event.target===this)closeModal('modal-notas-credito')">
  <div class="modal-box modal-md" style="max-width:820px">
    <div class="modal-header">
      <div><div class="modal-title">🧾 Notas de crédito</div><div class="modal-subtitle">Los comprobantes de cada devolución: imprímelos, descárgalos o envíalos al cliente.</div></div>
      <button class="modal-close" onclick="closeModal('modal-notas-credito')" aria-label="Cerrar">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <div class="modal-body">
      <div class="nc-filtros">
        <label>Desde<input type="date" id="nc-desde"></label>
        <label>Hasta<input type="date" id="nc-hasta"></label>
        <label class="nc-buscar">Buscar<input type="search" id="nc-buscar" placeholder="Número, factura o cliente"></label>
      </div>
      <div id="nc-resumen" class="nc-resumen"></div>
      <div id="nc-lista" class="nc-lista"></div>
    </div>
  </div>
</div>`;
    document.body.appendChild(div.firstElementChild);
    const st = document.createElement('style');
    st.textContent = `
.nc-filtros{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px}
.nc-filtros label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;color:var(--text-secondary)}
.nc-filtros input{padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-input,var(--bg-card));color:var(--text-primary);font-size:13px}
.nc-buscar{flex:1;min-width:180px}
.nc-resumen{font-size:12.5px;color:var(--text-secondary);margin-bottom:8px}
.nc-lista{display:flex;flex-direction:column;gap:8px;max-height:60vh;overflow:auto}
.nc-fila{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-card)}
.nc-info{flex:1;min-width:200px}
.nc-num{font-family:var(--font-mono);font-weight:700}
.nc-sub{font-size:12px;color:var(--text-secondary);margin-top:2px;overflow-wrap:anywhere}
.nc-monto{font-weight:700;white-space:nowrap}
.nc-acc{display:flex;gap:6px;flex-wrap:wrap}
.nc-acc button{padding:6px 10px;font-size:12px}
.nc-vacio{padding:24px;text-align:center;color:var(--text-muted)}`;
    document.head.appendChild(st);
    let t = null;
    const recargar = () => { clearTimeout(t); t = setTimeout(cargarLista, 250); };
    $('nc-desde').addEventListener('change', recargar);
    $('nc-hasta').addEventListener('change', recargar);
    $('nc-buscar').addEventListener('input', () => pintarLista());
  }
  async function abrirLista() {
    asegurarModal();
    const hoy = typeof todayISO === 'function' ? todayISO() : new Date().toISOString().slice(0, 10);
    if (!$('nc-desde').value) $('nc-desde').value = hoy.slice(0, 8) + '01';
    if (!$('nc-hasta').value) $('nc-hasta').value = hoy;
    openModal('modal-notas-credito');
    await cargarLista();
  }
  async function cargarLista() {
    $('nc-lista').innerHTML = '<div class="nc-vacio">Cargando…</div>';
    try {
      let q = sb.from('devoluciones_venta').select('id, numero, fecha, venta_id, total, motivo, monto_dinero, monto_credito, metodo_pago_nombre, estado')
        .eq('auth_user_id', S.userId).order('fecha', { ascending: false }).order('numero', { ascending: false }).limit(500);
      if ($('nc-desde').value) q = q.gte('fecha', $('nc-desde').value);
      if ($('nc-hasta').value) q = q.lte('fecha', $('nc-hasta').value);
      const { data, error } = await q;
      if (error) throw error;
      const ids = [...new Set((data || []).map(x => x.venta_id).filter(Boolean))];
      const ventas = {};
      for (let i = 0; i < ids.length; i += 200) {
        const { data: vs } = await sb.from('ventas').select('id, numero_venta, cliente_nombre').in('id', ids.slice(i, i + 200)).eq('auth_user_id', S.userId);
        (vs || []).forEach(v => { ventas[v.id] = v; });
      }
      L.filas = (data || []).map(x => ({ ...x, factura: ventas[x.venta_id]?.numero_venta || '', cliente: ventas[x.venta_id]?.cliente_nombre || 'Consumidor final' }));
      pintarLista();
    } catch (err) {
      console.error('Notas de crédito:', err);
      $('nc-lista').innerHTML = '<div class="nc-vacio">No se pudieron cargar las devoluciones. Revisa tu conexión.</div>';
    }
  }
  function pintarLista() {
    const b = ($('nc-buscar').value || '').trim().toLowerCase();
    const filas = L.filas.filter(f => !b || [f.numero, f.factura, f.cliente, f.motivo].some(x => String(x || '').toLowerCase().includes(b)));
    const total = filas.reduce((s, f) => s + Number(f.total || 0), 0);
    $('nc-resumen').textContent = filas.length ? `${filas.length} nota${filas.length === 1 ? '' : 's'} de crédito · ${fmt(total)} devueltos` : '';
    $('nc-lista').innerHTML = filas.length ? filas.map(f => `
      <div class="nc-fila">
        <div class="nc-info">
          <div><span class="nc-num">${e(f.numero)}</span> · ${e(fecha(f.fecha))}</div>
          <div class="nc-sub">Factura ${e(f.factura || '—')} · ${e(f.cliente)}${f.motivo ? ' · ' + e(f.motivo) : ''}</div>
        </div>
        <div class="nc-monto">${e(fmt(f.total))}</div>
        <div class="nc-acc">
          <button class="btn-secondary" onclick="N360NotaCredito.ticket('${f.id}')" title="Imprimir ticket">🖨️ Ticket</button>
          <button class="btn-secondary" onclick="N360NotaCredito.descargarPDF('${f.id}')" title="Descargar PDF tamaño carta">📄 PDF</button>
          <button class="btn-secondary" onclick="N360NotaCredito.enviar('${f.id}')" title="Enviar por WhatsApp o correo">📤 Enviar</button>
        </div>
      </div>`).join('') : '<div class="nc-vacio">No hay devoluciones en esas fechas.</div>';
  }

  // Botón "🧾 Notas de crédito" junto a "Anulaciones y devoluciones" (en la parte de arriba de Ventas).
  function ponerBoton() {
    if ($('btn-notas-credito')) return;
    const ref = $('btn-reporte-anulaciones');
    if (!ref) return;
    const b = document.createElement('button');
    b.className = 'btn-secondary'; b.id = 'btn-notas-credito'; b.type = 'button';
    b.title = 'Comprobantes de las devoluciones: imprimir, descargar o enviar';
    b.innerHTML = '🧾 Notas de crédito';
    b.onclick = abrirLista;
    ref.insertAdjacentElement('afterend', b);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ponerBoton); else ponerBoton();

  window.N360NotaCredito = { datos, ticket, preabrirVentana, pdfDoc, descargarPDF, enviar, abrirLista, _htmlTicket: htmlTicket, _datosESCPOS: datosESCPOS };
})();
