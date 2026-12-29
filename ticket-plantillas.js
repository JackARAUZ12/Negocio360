/* ============================================================
   TICKET-PLANTILLAS.JS — Diseños del ticket (impresión del navegador)
   ------------------------------------------------------------
   - "Clásico" = el ticket de siempre: este archivo NO lo dibuja,
     ventas.js sigue usando su propio código intacto.
   - Las demás plantillas usan las mismas reglas que ya funcionan en
     térmicas: texto negro, Arial, sin fondos de color (si la
     impresora no imprime fondos, nada se pierde), filas con <div>
     (nunca tablas) y palabras que no se cortan.
   - Solo cambia CÓMO se ve el ticket, nunca cómo se manda a la
     impresora ni los montos (llegan calculados desde ventas.js).
   - Bluetooth, USB, RawBT y la app de escritorio siguen con su
     formato directo de siempre. Carta/A4 y Epson TM-U220: igual.
   ============================================================ */
(function () {
  'use strict';

  const PLANTILLAS = [
    { id: 'clasico', nombre: 'Clásico', desc: 'El ticket de siempre, sin cambios.', titulo: 'RECIBO DE VENTA' },
    { id: 'moderno', nombre: 'Moderno', desc: 'Logo grande, total destacado en recuadro.', titulo: 'RECIBO DE VENTA', logo: 'grande' },
    { id: 'compacto', nombre: 'Compacto', desc: 'Lo justo y necesario: ahorra papel.', titulo: '', logo: 'ninguno' },
    { id: 'elegante', nombre: 'Elegante', desc: 'Líneas dobles, columnas ordenadas.', titulo: 'RECIBO', logo: 'mediano' },
    { id: 'detallado', nombre: 'Detallado / Factura', desc: 'RUC, cliente, cantidades, firma.', titulo: 'FACTURA', logo: 'mediano' },
    { id: 'grande', nombre: 'Letra grande', desc: 'Fácil de leer, para impresoras de letra pequeña.', titulo: 'RECIBO', logo: 'pequeno' },
    { id: 'promocional', nombre: 'Promocional', desc: 'Invita a volver: mensaje y QR grandes.', titulo: '¡TE ESPERAMOS PRONTO!', logo: 'mediano', qr: 'whatsapp' },
  ];
  const SIMBOLOS = { NIO: 'C$', USD: 'US$', CRC: '₡', HNL: 'L', GTQ: 'Q', MXN: '$', EUR: '€', PAB: 'B/.', DOP: 'RD$', COP: '$', SVC: '$' };

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cortar = (s, n) => String(s == null ? '' : s).slice(0, n);
  const plantilla = id => PLANTILLAS.find(p => p.id === id) || PLANTILLAS[0];

  /* Opciones guardadas → opciones limpias (nunca confía en lo guardado) */
  function normalizar(d) {
    d = (d && typeof d === 'object') ? d : {};
    const p = plantilla(d.plantilla);
    const urlOk = /^https?:\/\/[^\s<>"']{3,300}$/i.test(String(d.qr_url || '').trim());
    return {
      plantilla: p.id,
      logo: ['auto', 'ninguno', 'pequeno', 'mediano', 'grande'].includes(d.logo) ? d.logo : 'auto',
      moneda: d.moneda === 'codigo' ? 'codigo' : 'simbolo',
      titulo: typeof d.titulo === 'string' ? cortar(d.titulo.trim(), 30) : null,
      mostrar_ruc: d.mostrar_ruc !== false,
      cliente_final: d.cliente_final === 'mostrar' ? 'mostrar' : 'ocultar',
      mostrar_atendido: d.mostrar_atendido !== false,
      pie_extra: cortar(String(d.pie_extra || '').replace(/\r/g, ''), 200).split('\n').slice(0, 4).join('\n'),
      qr: ['ninguno', 'whatsapp', 'enlace'].includes(d.qr) ? d.qr : (p.qr || 'ninguno'),
      qr_url: urlOk ? String(d.qr_url).trim() : '',
      qr_texto: cortar(String(d.qr_texto || '').trim(), 60),
      letra: d.letra === 'grande' ? 'grande' : 'normal',
    };
  }
  function usaPlantilla(diseno) { return !!diseno && typeof diseno === 'object' && plantilla(diseno.plantilla).id !== 'clasico'; }

  /* QR como imagen (usa qrcode-lib.js si está cargado; si no, sin QR) */
  function qrDataURL(texto) {
    try {
      if (typeof window.qrcode !== 'function' || !texto) return '';
      const qr = window.qrcode(0, 'M'); qr.addData(texto); qr.make();
      return qr.createDataURL(4, 1);
    } catch (_) { return ''; }
  }
  function textoQR(o, d) {
    if (o.qr === 'enlace' && o.qr_url) return o.qr_url;
    if (o.qr === 'whatsapp') {
      const tel = String(d.negocio.telefono || '').replace(/\D/g, '');
      if (tel.length >= 8) return 'https://wa.me/' + (tel.length === 8 ? '505' + tel : tel);
    }
    return '';
  }

  /* ---------- Dibujo ---------- */
  function render(disenoGuardado, d) {
    const o = normalizar(disenoGuardado);
    const P = plantilla(o.plantilla);
    if (P.id === 'clasico') return null;
    const ancho = ['58mm', '76mm', '80mm'].includes(d.ancho) ? d.ancho : '80mm';
    const angosto = ancho === '58mm';
    const k = (o.letra === 'grande' ? 1.18 : 1) * (P.id === 'grande' ? 1.32 : 1);
    const fs = n => Math.round((angosto ? n * 0.88 : n) * k * 10) / 10;
    const simb = o.moneda === 'simbolo' ? (SIMBOLOS[String(d.simbolo).toUpperCase()] || d.simbolo) : d.simbolo;
    const num = n => (Number(d.conv(n)) || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const $ = n => `${esc(simb)}${/^[A-Z]{2,}$/.test(simb) ? ' ' : ''}${num(n)}`;
    const neg = n => '-' + $(Math.abs(n));
    const N = d.negocio, V = d.venta;
    const ruc = o.mostrar_ruc ? (N.ruc || N.rucEmpresa || '') : '';
    const titulo = o.titulo !== null ? o.titulo : P.titulo;
    const logoTam = o.logo === 'auto' ? (P.logo || 'mediano') : o.logo;
    const logoW = { pequeno: angosto ? 52 : 64, mediano: angosto ? 72 : 92, grande: angosto ? 120 : 160 }[logoTam] || 0;
    const logoH = { pequeno: 40, mediano: 60, grande: 90 }[logoTam] || 0;
    const logo = N.logo && logoW ? `<img class="ticket-logo" src="${esc(N.logo)}" alt="" style="max-width:${logoW}px;max-height:${logoH}px" onerror="this.style.display='none'"/>` : '';
    const clienteVisible = V.cliente || o.cliente_final === 'mostrar';
    const nombreCliente = V.cliente || 'Consumidor final';
    const atendido = o.mostrar_atendido && V.atendido ? V.atendido : '';
    const nArt = d.items.reduce((a, i) => a + 1, 0);
    const pieLineas = [d.pie].concat(o.pie_extra ? o.pie_extra.split('\n') : []).filter(x => String(x || '').trim());
    const qrTxt = textoQR(o, d);
    const qrImg = qrTxt ? qrDataURL(qrTxt) : '';
    const qrTam = (P.id === 'promocional' ? (angosto ? 120 : 150) : (angosto ? 92 : 110));
    const qrHTML = qrImg ? `<div class="c" style="margin-top:8px"><img src="${qrImg}" alt="" style="width:${qrTam}px;height:${qrTam}px;image-rendering:pixelated"/>
      <div style="font-size:${fs(10.5)}px">${esc(o.qr_texto || (o.qr === 'whatsapp' ? 'Escríbenos por WhatsApp' : 'Escanea el código'))}</div></div>` : '';
    const fila = (izq, der, extra) => `<div class="f"${extra ? ` style="${extra}"` : ''}><span>${izq}</span><span>${der}</span></div>`;
    const totalesHTML = (estilo) => d.totales.map(t => fila(esc(t.etq), t.monto < 0 ? neg(t.monto) : $(t.monto), estilo)).join('');
    const despuesTotal = d.despues.map(t => fila(esc(t.etq), t.monto < 0 ? neg(t.monto) : $(t.monto), t.negrita ? 'font-weight:700' : '')).join('');
    const detalle = i => i.detalle.map(x => `<div style="font-size:${fs(10)}px;padding-left:6px">${esc(x)}</div>`).join('')
      + (i.sku ? `<div style="font-size:${fs(10)}px">SKU: ${esc(i.sku)}</div>` : '');

    const base = fs(11), grandeT = fs(P.id === 'moderno' || P.id === 'promocional' ? 16 : 14), nombreF = fs(P.id === 'moderno' ? 17 : 14);
    let cuerpo = '';

    if (P.id === 'moderno') {
      cuerpo = `${logo}
        <div class="c b" style="font-size:${nombreF}px;letter-spacing:.4px">${esc(N.nombre)}</div>
        ${ruc ? `<div class="c s">RUC ${esc(ruc)}</div>` : ''}${N.direccion ? `<div class="c s">${esc(N.direccion)}</div>` : ''}${N.telefono ? `<div class="c s">Tel. ${esc(N.telefono)}</div>` : ''}
        ${titulo ? `<div class="c b" style="margin-top:8px;letter-spacing:1px">${esc(titulo)}</div>` : ''}
        <div class="f s" style="margin-top:6px"><span>${esc(V.numero)}</span><span>${esc(V.fecha)}</span></div>
        ${clienteVisible ? `<div class="s">Cliente: <b>${esc(nombreCliente)}</b>${V.clienteNumero ? ' · N° ' + esc(V.clienteNumero) : ''}</div>` : ''}
        ${atendido ? `<div class="s">Atendió: ${esc(atendido)}</div>` : ''}
        <div class="gruesa"></div>
        ${d.items.map(i => `<div class="it"><div class="b">${esc(i.nombre)}</div>${detalle(i)}${fila(`${esc(i.cant)} × ${$(i.precio)}`, `<b>${$(i.subtotal)}</b>`)}</div>`).join('')}
        <div class="gruesa"></div>
        ${totalesHTML('')}
        <div class="caja f b" style="font-size:${grandeT}px"><span>TOTAL</span><span>${$(d.total)}</span></div>
        ${despuesTotal}
        <div class="f s"><span>${esc(V.metodo)}</span><span>${nArt} artículo${nArt === 1 ? '' : 's'}</span></div>
        ${d.vueltoHTML || ''}
        ${qrHTML}
        <div class="c" style="margin-top:8px">${pieLineas.map((x, n) => `<div class="${n === 0 ? 'b' : 's'}">${esc(x)}</div>`).join('')}</div>`;
    } else if (P.id === 'compacto') {
      cuerpo = `${logo}
        <div class="c b" style="font-size:${fs(13)}px">${esc(N.nombre)}</div>
        ${N.telefono ? `<div class="c s">Tel. ${esc(N.telefono)}</div>` : ''}${ruc ? `<div class="c s">RUC ${esc(ruc)}</div>` : ''}
        ${titulo ? `<div class="c b s" style="margin-top:3px">${esc(titulo)}</div>` : ''}
        <div class="l"></div>
        <div class="f s"><span>${esc(V.numero)}</span><span>${esc(V.fecha)}</span></div>
        ${clienteVisible ? `<div class="s">${esc(nombreCliente)}</div>` : ''}
        <div class="l"></div>
        ${d.items.map(i => `${fila(`${esc(i.cant)} ${esc(i.nombre)}`, $(i.subtotal))}${detalle(i)}`).join('')}
        <div class="l"></div>
        ${totalesHTML('font-size:' + fs(10.5) + 'px')}
        <div class="f b" style="font-size:${fs(13)}px"><span>TOTAL</span><span>${$(d.total)}</span></div>
        ${despuesTotal}
        <div class="s">${esc(V.metodo)}${atendido ? ' · ' + esc(atendido) : ''}</div>
        ${d.vueltoHTML || ''}
        ${qrHTML}
        <div class="c s" style="margin-top:5px">${pieLineas.map(esc).join('<br>')}</div>`;
    } else if (P.id === 'elegante') {
      cuerpo = `${logo}
        <div class="c b" style="font-size:${nombreF}px;letter-spacing:2px;text-transform:uppercase">${esc(N.nombre)}</div>
        ${N.direccion ? `<div class="c s">${esc(N.direccion)}</div>` : ''}${N.telefono ? `<div class="c s">Tel. ${esc(N.telefono)}</div>` : ''}${ruc ? `<div class="c s">RUC ${esc(ruc)}</div>` : ''}
        <div class="doble"></div>
        ${titulo ? `<div class="c b" style="letter-spacing:3px">${esc(titulo)}</div><div class="doble"></div>` : ''}
        ${fila('N°', `<b>${esc(V.numero)}</b>`)}${fila('Fecha', esc(V.fecha))}${fila('Pago', esc(V.metodo))}
        ${clienteVisible ? fila('Cliente', esc(nombreCliente)) : ''}${atendido ? fila('Atendió', esc(atendido)) : ''}
        <div class="l"></div>
        <div class="f b s"><span>CANT · DESCRIPCIÓN</span><span>IMPORTE</span></div>
        <div class="l"></div>
        ${d.items.map(i => `<div class="it">${fila(`${esc(i.cant)} · ${esc(i.nombre)}`, $(i.subtotal))}${detalle(i)}<div class="s" style="padding-left:6px">${$(i.precio)} c/u</div></div>`).join('')}
        <div class="doble"></div>
        ${totalesHTML('')}
        <div class="f b" style="font-size:${grandeT}px;margin-top:3px"><span>TOTAL</span><span>${$(d.total)}</span></div>
        ${despuesTotal}
        ${d.vueltoHTML || ''}
        <div class="doble"></div>
        ${qrHTML}
        <div class="c" style="margin-top:4px">${pieLineas.map((x, n) => `<div class="${n === 0 ? 'b' : 's'}">${n === 0 ? '* ' + esc(x) + ' *' : esc(x)}</div>`).join('')}</div>`;
    } else if (P.id === 'detallado') {
      cuerpo = `${logo}
        <div class="c b" style="font-size:${nombreF}px">${esc(N.nombre)}</div>
        ${ruc ? `<div class="c b">RUC: ${esc(ruc)}</div>` : ''}${N.direccion ? `<div class="c s">${esc(N.direccion)}</div>` : ''}${N.telefono ? `<div class="c s">Tel: ${esc(N.telefono)}</div>` : ''}
        <div class="l"></div>
        ${titulo ? `<div class="c b" style="font-size:${fs(13)}px">${esc(titulo)}</div>` : ''}
        ${fila('N°:', `<b>${esc(V.numero)}</b>`)}${fila('Fecha:', esc(V.fecha))}${fila('Forma de pago:', esc(V.metodo))}
        ${atendido ? fila('Atendido por:', esc(atendido)) : ''}
        <div class="l"></div>
        ${fila('<b>Cliente:</b>', `<b>${esc(nombreCliente)}</b>`)}${V.clienteNumero ? fila('N° cliente:', esc(V.clienteNumero)) : ''}
        <div class="l"></div>
        <div class="f b"><span>Descripción</span><span>Importe</span></div>
        <div class="l"></div>
        ${d.items.map(i => `<div class="it"><div>${esc(i.nombre)}</div>${detalle(i)}${fila(`<span class="s">${esc(i.cant)} x ${$(i.precio)}</span>`, $(i.subtotal))}</div>`).join('')}
        <div class="l"></div>
        ${fila('Artículos:', String(nArt))}
        ${totalesHTML('')}
        <div class="f b" style="font-size:${grandeT}px;margin-top:3px"><span>TOTAL</span><span>${$(d.total)}</span></div>
        ${despuesTotal}
        ${d.vueltoHTML || ''}
        <div style="margin-top:22px;border-top:1px solid #000;padding-top:2px" class="c s">Recibí conforme</div>
        ${qrHTML}
        <div class="l"></div>
        <div class="c s">${pieLineas.map(esc).join('<br>')}</div>`;
    } else if (P.id === 'grande') {
      cuerpo = `${logo}
        <div class="c b" style="font-size:${fs(15)}px">${esc(N.nombre)}</div>
        ${N.telefono ? `<div class="c">Tel. ${esc(N.telefono)}</div>` : ''}${ruc ? `<div class="c">RUC ${esc(ruc)}</div>` : ''}
        ${titulo ? `<div class="c b" style="margin-top:4px">${esc(titulo)}</div>` : ''}
        <div class="l"></div>
        <div class="b">${esc(V.numero)}</div><div>${esc(V.fecha)}</div>
        ${clienteVisible ? `<div>Cliente: ${esc(nombreCliente)}</div>` : ''}
        <div class="l"></div>
        ${d.items.map(i => `<div class="it"><div class="b">${esc(i.nombre)}</div>${detalle(i)}${fila(`${esc(i.cant)} x ${$(i.precio)}`, `<b>${$(i.subtotal)}</b>`)}</div>`).join('')}
        <div class="l"></div>
        ${totalesHTML('')}
        <div class="caja f b" style="font-size:${fs(15)}px"><span>TOTAL</span><span>${$(d.total)}</span></div>
        ${despuesTotal}
        <div>${esc(V.metodo)}</div>
        ${d.vueltoHTML || ''}
        ${qrHTML}
        <div class="c b" style="margin-top:6px">${pieLineas.map(esc).join('<br>')}</div>`;
    } else { // promocional
      cuerpo = `${logo}
        <div class="c b" style="font-size:${fs(15)}px">${esc(N.nombre)}</div>
        ${N.direccion ? `<div class="c s">${esc(N.direccion)}</div>` : ''}${N.telefono ? `<div class="c s">Tel. ${esc(N.telefono)}</div>` : ''}${ruc ? `<div class="c s">RUC ${esc(ruc)}</div>` : ''}
        <div class="l"></div>
        <div class="f s"><span>${esc(V.numero)}</span><span>${esc(V.fecha)}</span></div>
        ${clienteVisible ? `<div class="s">Cliente: ${esc(nombreCliente)}</div>` : ''}
        <div class="l"></div>
        ${d.items.map(i => `<div class="it">${fila(`${esc(i.cant)} x ${esc(i.nombre)}`, $(i.subtotal))}${detalle(i)}</div>`).join('')}
        <div class="l"></div>
        ${totalesHTML('')}
        <div class="f b" style="font-size:${fs(14)}px"><span>TOTAL</span><span>${$(d.total)}</span></div>
        ${despuesTotal}
        <div class="s">${esc(V.metodo)}${atendido ? ' · Atendió ' + esc(atendido) : ''}</div>
        ${d.vueltoHTML || ''}
        <div class="caja c" style="margin-top:10px">
          ${titulo ? `<div class="b" style="font-size:${grandeT}px">${esc(titulo)}</div>` : ''}
          ${pieLineas.map((x, n) => `<div class="${n === 0 && !titulo ? 'b' : ''}" style="margin-top:2px">${esc(x)}</div>`).join('')}
        </div>
        ${qrHTML}`;
    }

    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Ticket ${esc(V.numero)}</title>
<style>
  @page { size: ${ancho} auto; margin: 0; }
  * { box-sizing: border-box; }
  body { width: ${ancho}; margin: 0 auto; padding: 6px ${angosto ? 6 : 8}px 10px; font-family: Arial, Helvetica, sans-serif; font-size: ${base}px; line-height: 1.32; color: #000; background: #fff;
         word-break: keep-all; overflow-wrap: normal; white-space: normal; }
  .c { text-align: center; } .b { font-weight: 700; } .s { font-size: ${fs(10)}px; }
  .l { border-top: 1px dashed #000; margin: 5px 0; }
  .gruesa { border-top: 2px solid #000; margin: 6px 0; }
  .doble { border-top: 3px double #000; margin: 6px 0; }
  .caja { border: 2px solid #000; padding: 6px 7px; margin: 7px 0 5px; }
  .it { margin-top: 4px; }
  .f { display: flex; justify-content: space-between; gap: 6px; }
  .f > :first-child { min-width: 0; overflow-wrap: anywhere; }
  .f > :last-child { flex-shrink: 0; white-space: nowrap; text-align: right; }
  .ticket-logo { display: block; margin: 0 auto 4px; object-fit: contain; }
  body > div { overflow-wrap: anywhere; }
</style></head>
<body>${cuerpo}
</body></html>`;
  }

  /* Ticket de ejemplo para la vista previa y la prueba de impresión */
  function datosEjemplo(base) {
    base = base || {};
    return Object.assign({
      ancho: '80mm', simbolo: 'NIO', conv: n => n,
      negocio: { nombre: 'Mi negocio', ruc: '', rucEmpresa: '', direccion: '', telefono: '', logo: '' },
      venta: { numero: 'V-000123', fecha: new Date().toLocaleDateString('es-NI') + ' ' + new Date().toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit' }), metodo: 'Efectivo', atendido: 'Cajero 1', cliente: '', clienteNumero: '' },
      items: [
        { nombre: 'Producto de ejemplo con nombre largo', detalle: [], sku: '', cant: '2', precio: 120, subtotal: 240 },
        { nombre: 'Otro producto', detalle: [], sku: '', cant: '1', precio: 85.5, subtotal: 85.5 },
      ],
      totales: [{ etq: 'Subtotal', monto: 325.5 }], total: 325.5, despues: [], vueltoHTML: '', pie: 'Gracias por su compra',
    }, base);
  }

  /* Copia del ticket clásico SOLO para la vista previa (nunca se usa para imprimir ventas). */
  function vistaClasico(d) {
    const ancho = ['58mm', '76mm', '80mm'].includes(d.ancho) ? d.ancho : '80mm';
    const fsBase = ancho === '58mm' ? 9.5 : 11, fsTotal = ancho === '58mm' ? 11.5 : 13, fsNombre = ancho === '58mm' ? 12 : 13;
    const logoMaxW = ancho === '58mm' ? 70 : ancho === '76mm' ? 85 : 95;
    const num = n => (Number(d.conv(n)) || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const $ = n => `${esc(d.simbolo)} ${num(n)}`;
    const N = d.negocio, V = d.venta;
    const fila = (a, b, c) => `<div class="fila-dato${c ? ' ' + c : ''}"><span>${a}</span><span>${b}</span></div>`;
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
      @page { size: ${ancho} auto; margin: 0; } * { box-sizing: border-box; }
      body { width: ${ancho}; margin: 0 auto; padding: 6px 8px; font-family: Arial, Helvetica, sans-serif; font-size: ${fsBase}px; color: #000; background:#fff; }
      .centro { text-align: center; } .negrita { font-weight: 700; } .linea { border-top: 1px dashed #000; margin: 6px 0; }
      .ticket-logo { max-width: ${logoMaxW}px; max-height: 60px; object-fit: contain; margin: 0 auto 4px; display: block; }
      .fila-dato { display: flex; justify-content: space-between; gap: 6px; } .fila-dato > :last-child { flex-shrink: 0; white-space: nowrap; }
    </style></head><body>
      ${N.logo ? `<img class="ticket-logo" src="${esc(N.logo)}" alt="" onerror="this.style.display='none'"/>` : ''}
      <div class="centro negrita" style="font-size:${fsNombre}px">${esc(N.nombre)}</div>
      ${N.ruc ? `<div class="centro">RUC: ${esc(N.ruc)}</div>` : ''}${N.direccion ? `<div class="centro">${esc(N.direccion)}</div>` : ''}${N.telefono ? `<div class="centro">Tel: ${esc(N.telefono)}</div>` : ''}
      <div class="linea"></div><div class="centro negrita">RECIBO DE VENTA</div><div class="linea"></div>
      ${fila('No. Venta:', `<b>${esc(V.numero)}</b>`)}${fila('Fecha:', esc(V.fecha))}${fila('Método de pago:', esc(V.metodo))}
      ${V.atendido ? fila('Atendido por:', esc(V.atendido)) : ''}
      <div class="linea"></div>${fila('Cliente:', esc(V.cliente || 'Cliente'), 'negrita')}${fila('N° Cliente:', esc(V.cliente ? V.clienteNumero : V.numero))}
      <div class="linea"></div>${fila('Descripción', 'Subtotal', 'negrita')}<div class="linea"></div>
      ${d.items.map(i => `<div style="margin-top:5px">${esc(i.nombre)}</div>${fila(`${esc(i.cant)} x ${$(i.precio)}`, $(i.subtotal))}`).join('')}
      <div class="linea"></div>${d.totales.map(t => fila(esc(t.etq), $(t.monto))).join('')}
      <div class="fila-dato negrita" style="font-size:${fsTotal}px;margin-top:4px"><span>TOTAL</span><span>${$(d.total)}</span></div>
      <div class="linea"></div><div class="centro">${esc(d.pie)}</div></body></html>`;
  }

  window.N360TicketPlantillas = { PLANTILLAS, normalizar, usaPlantilla, render, datosEjemplo, vistaClasico, SIMBOLOS };
})();
