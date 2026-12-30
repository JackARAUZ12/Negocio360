/* ============================================================
   BASICO-IMPRESION.JS — Negocio360 Base · impresión de tickets
   Funciona con CUALQUIER impresora:
   - "Impresora del equipo": diálogo de impresión del sistema. Sirve para
     cualquier impresora instalada (USB, red, WiFi, Bluetooth emparejada,
     térmica, matricial, láser, tinta, AirPrint en iPhone, Android).
   - "Bluetooth directo": térmicas ESC/POS por Bluetooth (Chrome en Android,
     Windows, Mac). Imprime sin diálogo.
   - "USB / cable directo": térmicas y matriciales ESC/POS por USB-serial
     (Chrome / Edge en computadora). Imprime sin diálogo.
   - "App RawBT (Android)": cualquier impresora que RawBT maneje
     (Bluetooth, USB-OTG, WiFi).
   Papel: 58, 72, 76, 80 mm, medida personalizada, media carta, carta y A4.
   La configuración de la impresora se guarda EN ESTE EQUIPO (cada
   computadora o teléfono puede tener la suya). Los datos del ticket
   (logo, textos) son del negocio y los define el dueño.
   ============================================================ */
(function () {
  'use strict';
  const N = () => window.BN, B = () => window.B;
  const LS = 'n360b_impresora_v1';

  const FORMATOS = {
    '58': { t: '58 mm', d: 'Térmica pequeña', mm: 58, util: 48, cols: 32, dots: 384, rollo: true },
    '72': { t: '72 mm', d: 'Térmica mediana', mm: 72, util: 64, cols: 42, dots: 512, rollo: true },
    '76': { t: '76 mm', d: 'Matricial de rollo', mm: 76, util: 68, cols: 40, dots: 400, rollo: true },
    '80': { t: '80 mm', d: 'Térmica grande', mm: 80, util: 72, cols: 48, dots: 576, rollo: true },
    'otro': { t: 'Otra medida', d: 'Escribe el ancho', mm: 0, util: 0, cols: 0, dots: 0, rollo: true },
    'media': { t: 'Media carta', d: '½ hoja (5.5 × 8.5 in)', hoja: '139.7mm 215.9mm' },
    'carta': { t: 'Carta', d: 'Hoja completa (8.5 × 11 in)', hoja: 'letter' },
    'a4': { t: 'A4', d: 'Hoja completa (21 × 29.7 cm)', hoja: 'A4' },
  };
  const CONEXIONES = {
    sistema: { t: 'Impresora del equipo', d: 'Cualquier impresora instalada: USB, red, WiFi, Bluetooth, AirPrint. Abre el diálogo de impresión.' },
    bluetooth: { t: 'Bluetooth directo', d: 'Térmicas Bluetooth (ESC/POS). Imprime sin diálogo. Chrome en Android y computadora.' },
    serial: { t: 'USB / cable directo', d: 'Térmicas y matriciales con cable (ESC/POS). Imprime sin diálogo. Chrome o Edge en computadora.' },
    rawbt: { t: 'App RawBT (Android)', d: 'Usa la app gratuita RawBT para imprimir en cualquier impresora desde Android.' },
  };
  const DEF = { formato: '80', ancho_mm: 80, conexion: 'sistema', copias: 1, auto: false, letra: 'normal', matricial: false, cortar: true, cajon: false, acentos: true, margen: 2, columnas: 0, baudios: 9600, bt_nombre: '' };

  function config() { let c = {}; try { c = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (_) {} return Object.assign({}, DEF, c); }
  function guardarConfig(c) { const x = Object.assign({}, config(), c); try { localStorage.setItem(LS, JSON.stringify(x)); } catch (_) {} return x; }
  function formatoDe(c) {
    const f = Object.assign({}, FORMATOS[c.formato] || FORMATOS['80']);
    if (c.formato === 'otro') { const mm = Math.max(40, Math.min(120, Number(c.ancho_mm) || 80)); f.mm = mm; f.util = Math.round(mm * 0.88); f.cols = Math.max(24, Math.round(mm * 0.6)); f.dots = Math.round(f.util * 8); }
    if (f.rollo && Number(c.columnas) >= 20 && Number(c.columnas) <= 80) f.cols = Number(c.columnas);
    return f;
  }
  // Datos del ticket (del negocio; los guarda el dueño en configuracion_empresa.metadata.basico_ticket)
  const TDEF = { logo: true, titulo: 'TICKET DE VENTA', encabezado: '', pie: '¡Gracias por su compra!', ruc: true, telefono: true, direccion: true, vendedor: true, metodo: true };
  function ticketCfg() { const m = (B().cfg && B().cfg.metadata) || {}; return Object.assign({}, TDEF, (m && m.basico_ticket) || {}); }

  /* ---------- utilidades ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const din = v => N().dinero(v);
  const cant = v => N().cant(v);
  // "1.5 lb" para productos por peso/medida; por unidad queda igual que antes
  const cantI = it => it && it.ab ? `${cant(it.cantidad)} ${it.ab}` : cant(it.cantidad);
  const fechaHora = d => new Date(d).toLocaleString('es-NI', { dateStyle: 'short', timeStyle: 'short' });
  function logoUrl() { return N().logoNegocio(); }

  /* ---------- modelo de ticket (lo mismo para HTML y ESC/POS) ---------- */
  function datosNegocio() {
    const c = B().cfg || {}, t = ticketCfg();
    return { nombre: c.nombre_comercial || 'Mi negocio', ruc: t.ruc && c.ruc ? c.ruc : '', tel: t.telefono && c.telefono ? c.telefono : '', dir: t.direccion && c.direccion ? c.direccion : '', t };
  }
  function ejemplo() {
    return { numero: 'V-000123', fecha: new Date(), metodo: 'Efectivo', recibido: 200, vuelto: 38, vendedor: (B().actor && B().actor.nombre) || 'Dueño',
      items: [{ nombre: 'Arroz 1 lb', cantidad: 2, precio: 20 }, { nombre: 'Gaseosa 500 ml', cantidad: 3, precio: 22 }, { nombre: 'Jabón de baño', cantidad: 1, precio: 22 }, { nombre: 'Galletas paquete', cantidad: 2, precio: 17 }], total: 162, prueba: true };
  }

  /* ---------- HTML (impresora del equipo) ---------- */
  function htmlTicket(v, c) {
    c = c || config(); const f = formatoDe(c), n = datosNegocio(), t = n.t, lg = t.logo && !c.matricial ? logoUrl() : '';
    const tam = c.letra === 'grande' ? 1.15 : c.letra === 'pequena' ? 0.88 : 1;
    if (!f.rollo) return htmlHoja(v, c, f, n, lg);
    const fs = (f.util <= 50 ? 11 : 12.5) * tam;
    const filas = v.items.map(it => `<div class="it"><div class="in">${esc(it.nombre)}</div><div class="iq"><span>${esc(cantI(it))} × ${esc(din(it.precio))}</span><b>${esc(din(it.cantidad * it.precio))}</b></div></div>`).join('');
    return `<div class="tk" style="width:${f.util}mm;font-size:${fs}px">
      ${lg ? `<img class="lg" src="${esc(lg)}" alt="">` : ''}
      <div class="c b g">${esc(n.nombre)}</div>
      ${n.ruc ? `<div class="c">RUC: ${esc(n.ruc)}</div>` : ''}${n.dir ? `<div class="c">${esc(n.dir)}</div>` : ''}${n.tel ? `<div class="c">Tel. ${esc(n.tel)}</div>` : ''}
      ${t.encabezado ? `<div class="c">${esc(t.encabezado).replace(/\n/g, '<br>')}</div>` : ''}
      <div class="sep"></div>
      <div class="c b">${esc(v.titulo || t.titulo || 'TICKET DE VENTA')}${v.prueba ? ' (PRUEBA)' : ''}</div>
      <div class="f"><span>${esc(v.numero)}</span><span>${esc(fechaHora(v.fecha))}</span></div>
      ${t.vendedor && v.vendedor ? `<div>Atendió: ${esc(v.vendedor)}</div>` : ''}
      <div class="sep"></div>${filas}<div class="sep"></div>
      ${v.descuento > 0 ? `<div class="f"><span>Subtotal</span><span>${esc(din(v.subtotal))}</span></div><div class="f"><span>Descuento</span><span>-${esc(din(v.descuento))}</span></div>` : ''}
      <div class="f b g"><span>TOTAL</span><span>${esc(din(v.total))}</span></div>
      ${t.metodo ? `<div class="f"><span>Pago</span><span>${esc(v.metodo || '')}</span></div>` : ''}
      ${v.recibido != null ? `<div class="f"><span>Recibido</span><span>${esc(din(v.recibido))}</span></div><div class="f"><span>Vuelto</span><span>${esc(din(v.vuelto || 0))}</span></div>` : ''}
      ${v.cliente ? `<div class="sep"></div><div>Cliente: ${esc(v.cliente)}</div>${v.deudaAhora != null ? `<div class="f b"><span>Saldo pendiente</span><span>${esc(din(v.deudaAhora))}</span></div>` : ''}` : ''}
      ${v.abono ? `<div class="sep"></div><div class="f"><span>Debía</span><span>${esc(din(v.abono.antes))}</span></div><div class="f b"><span>Abonó</span><span>${esc(din(v.abono.monto))}</span></div><div class="f b g"><span>Saldo</span><span>${esc(din(v.abono.ahora))}</span></div>` : ''}
      ${t.pie ? `<div class="sep"></div><div class="c">${esc(t.pie).replace(/\n/g, '<br>')}</div>` : ''}
    </div>`;
  }
  function cssTicket(c) {
    c = c || config(); const f = formatoDe(c);
    const fuente = c.matricial ? "'Courier New',Courier,monospace" : "ui-monospace,'SF Mono',Menlo,Consolas,'Courier New',monospace";
    return `.tk{font-family:${fuente};color:#000;line-height:1.35;margin:0 auto;word-wrap:break-word}
      .tk .c{text-align:center}.tk .b{font-weight:700}.tk .g{font-size:1.18em}
      .tk .lg{display:block;max-width:70%;max-height:26mm;margin:0 auto 4px;object-fit:contain;filter:grayscale(1) contrast(1.4)}
      .tk .sep{border-top:1px dashed #000;margin:5px 0}
      .tk .f{display:flex;justify-content:space-between;gap:6px}
      .tk .it{margin:2px 0}.tk .iq{display:flex;justify-content:space-between;gap:6px;padding-left:6px}
      .hj{font-family:${c.matricial ? fuente : "Inter,Arial,Helvetica,sans-serif"};color:#111;font-size:12.5px}
      .hj .cab{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:12px}
      .hj .cab img{max-height:64px;max-width:160px;object-fit:contain}
      .hj h1{font-size:19px;margin:0}.hj .doc{text-align:right}.hj .doc b{font-size:16px;display:block}
      .hj table{width:100%;border-collapse:collapse;margin:8px 0}.hj th{background:#f1f3f6;text-align:left;font-size:11px;text-transform:uppercase;padding:6px;border-bottom:1px solid #999}
      .hj td{padding:6px;border-bottom:1px solid #ddd}.hj .d{text-align:right}
      .hj .tot{margin-left:auto;width:260px}.hj .tot div{display:flex;justify-content:space-between;padding:3px 0}.hj .tot .g{font-size:16px;font-weight:800;border-top:2px solid #111;padding-top:6px}
      .hj .pie{margin-top:18px;text-align:center;color:#444;font-size:11.5px}`;
  }
  function htmlHoja(v, c, f, n, lg) {
    const t = n.t;
    return `<div class="hj">
      <div class="cab"><div style="display:flex;gap:12px;align-items:center">${lg ? `<img src="${esc(lg)}" alt="">` : ''}<div><h1>${esc(n.nombre)}</h1>
        ${n.ruc ? `<div>RUC: ${esc(n.ruc)}</div>` : ''}${n.dir ? `<div>${esc(n.dir)}</div>` : ''}${n.tel ? `<div>Tel. ${esc(n.tel)}</div>` : ''}${t.encabezado ? `<div>${esc(t.encabezado).replace(/\n/g, '<br>')}</div>` : ''}</div></div>
        <div class="doc"><b>${esc(v.titulo || t.titulo || 'TICKET DE VENTA')}${v.prueba ? ' (PRUEBA)' : ''}</b><div>${esc(v.numero)}</div><div>${esc(fechaHora(v.fecha))}</div>${t.vendedor && v.vendedor ? `<div>Atendió: ${esc(v.vendedor)}</div>` : ''}</div></div>
      <table><thead><tr><th>Producto</th><th class="d">Cant.</th><th class="d">Precio</th><th class="d">Importe</th></tr></thead><tbody>
        ${v.items.map(it => `<tr><td>${esc(it.nombre)}</td><td class="d">${esc(cantI(it))}</td><td class="d">${esc(din(it.precio))}</td><td class="d">${esc(din(it.cantidad * it.precio))}</td></tr>`).join('')}</tbody></table>
      <div class="tot">${v.descuento > 0 ? `<div><span>Subtotal</span><span>${esc(din(v.subtotal))}</span></div><div><span>Descuento</span><span>-${esc(din(v.descuento))}</span></div>` : ''}<div class="g"><span>TOTAL</span><span>${esc(din(v.total))}</span></div>
        ${t.metodo ? `<div><span>Forma de pago</span><span>${esc(v.metodo || '')}</span></div>` : ''}
        ${v.recibido != null ? `<div><span>Recibido</span><span>${esc(din(v.recibido))}</span></div><div><span>Vuelto</span><span>${esc(din(v.vuelto || 0))}</span></div>` : ''}
        ${v.cliente ? `<div><span>Cliente</span><span>${esc(v.cliente)}</span></div>${v.deudaAhora != null ? `<div><span>Saldo pendiente</span><span>${esc(din(v.deudaAhora))}</span></div>` : ''}` : ''}
        ${v.abono ? `<div><span>Debía</span><span>${esc(din(v.abono.antes))}</span></div><div><span>Abonó</span><span>${esc(din(v.abono.monto))}</span></div><div class="g"><span>Saldo</span><span>${esc(din(v.abono.ahora))}</span></div>` : ''}</div>
      ${t.pie ? `<div class="pie">${esc(t.pie).replace(/\n/g, '<br>')}</div>` : ''}</div>`;
  }
  function esperarImagenes(el) {
    const imgs = [...el.querySelectorAll('img')];
    return Promise.all(imgs.map(i => i.complete ? null : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 2500); })));
  }
  async function imprimirSistema(v, c) {
    const f = formatoDe(c), cont = document.getElementById('b-imprimir');
    const pagina = f.rollo ? `${f.mm}mm auto` : f.hoja;
    const copias = Math.max(1, Math.min(5, Number(c.copias) || 1));
    const uno = htmlTicket(v, c);
    cont.innerHTML = `<style>${cssTicket(c)}
      @page{size:${pagina};margin:${f.rollo ? (Number(c.margen) || 0) + 'mm' : '12mm'}}
      @media print{html,body{background:#fff!important}body>*:not(#b-imprimir){display:none!important}#b-imprimir{display:block!important}.copia{page-break-after:always;break-after:page}.copia:last-child{page-break-after:auto;break-after:auto}}
      </style>${Array.from({ length: copias }, () => `<div class="copia">${uno}</div>`).join('')}`;
    await esperarImagenes(cont);
    await new Promise(r => setTimeout(r, 60));
    window.print();
    setTimeout(() => { cont.innerHTML = ''; }, 1500);
  }

  /* ---------- ESC/POS (Bluetooth, USB-serial, RawBT) ---------- */
  const CP850 = { 'á': 0xA0, 'é': 0x82, 'í': 0xA1, 'ó': 0xA2, 'ú': 0xA3, 'ñ': 0xA4, 'Ñ': 0xA5, 'Á': 0xB5, 'É': 0x90, 'Í': 0xD6, 'Ó': 0xE0, 'Ú': 0xE9, 'ü': 0x81, 'Ü': 0x9A, '¿': 0xA8, '¡': 0xAD, '°': 0xF8, '½': 0xAB, '¼': 0xAC, '€': 0xD5, '×': 0x9E, '·': 0xFA };
  function quitarAcentos(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[¿¡]/g, '').replace(/½/g, '1/2').replace(/×/g, 'x'); }
  class Esc {
    constructor(c) { this.b = []; this.c = c; }
    raw(...x) { x.forEach(v => Array.isArray(v) || v instanceof Uint8Array ? this.b.push(...v) : this.b.push(v)); return this; }
    init() { return this.raw(0x1B, 0x40, 0x1B, 0x74, 2); }           // reinicia y usa página de códigos PC850 (español)
    al(n) { return this.raw(0x1B, 0x61, n); }                        // 0 izq, 1 centro, 2 der
    bold(on) { return this.raw(0x1B, 0x45, on ? 1 : 0); }
    tam(w, h) { return this.raw(0x1D, 0x21, ((w - 1) << 4) | (h - 1)); }
    txt(s) {
      s = String(s == null ? '' : s);
      if (!this.c.acentos) s = quitarAcentos(s);
      for (const ch of s) { const k = ch.charCodeAt(0); this.b.push(k < 128 ? k : (CP850[ch] != null ? CP850[ch] : 0x3F)); }
      return this;
    }
    ln(s) { return this.txt(s || '').raw(0x0A); }
    feed(n) { return this.raw(0x1B, 0x64, n); }
    cortar() { return this.raw(0x1D, 0x56, 0x42, 0x00); }
    cajon() { return this.raw(0x1B, 0x70, 0x00, 0x19, 0xFA); }
    imagen(px, ancho, alto) {                                        // GS v 0 (imagen en bloques)
      const bw = Math.ceil(ancho / 8);
      this.raw(0x1D, 0x76, 0x30, 0x00, bw & 0xFF, bw >> 8, alto & 0xFF, alto >> 8);
      const out = new Uint8Array(bw * alto);
      for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) if (px[y * ancho + x]) out[y * bw + (x >> 3)] |= 0x80 >> (x & 7);
      return this.raw(out);
    }
    bytes() { return new Uint8Array(this.b); }
  }
  function partir(s, n) { const r = []; s = String(s); while (s.length > n) { let k = s.lastIndexOf(' ', n); if (k < n * 0.5) k = n; r.push(s.slice(0, k)); s = s.slice(k).trimStart(); } r.push(s); return r; }
  function dosCol(a, b, n) { a = String(a); b = String(b); if (a.length + b.length + 1 > n) a = a.slice(0, Math.max(1, n - b.length - 1)); return a + ' '.repeat(Math.max(1, n - a.length - b.length)) + b; }
  async function logoRaster(url, dots) {
    if (!url) return null;
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = url + (url.includes('?') ? '&' : '?') + 'esc=1'; setTimeout(rej, 5000); });
      const ancho = Math.min(Math.round(dots * 0.6), 384) & ~7, alto = Math.min(Math.round(img.naturalHeight * ancho / img.naturalWidth), 200);
      const cv = document.createElement('canvas'); cv.width = ancho; cv.height = alto;
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, ancho, alto); g.drawImage(img, 0, 0, ancho, alto);
      const d = g.getImageData(0, 0, ancho, alto).data, px = new Uint8Array(ancho * alto);
      const gris = new Float32Array(ancho * alto);
      for (let i = 0; i < ancho * alto; i++) gris[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11 + (255 - d[i * 4 + 3]);
      for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) {     // tramado Floyd–Steinberg: el logo se ve bien en papel térmico
        const i = y * ancho + x, o = gris[i], n = o < 128 ? 0 : 255, e = o - n; px[i] = n === 0 ? 1 : 0;
        if (x + 1 < ancho) gris[i + 1] += e * 7 / 16; if (y + 1 < alto) { if (x) gris[i + ancho - 1] += e * 3 / 16; gris[i + ancho] += e * 5 / 16; if (x + 1 < ancho) gris[i + ancho + 1] += e / 16; }
      }
      return { px, ancho, alto };
    } catch (_) { return null; }
  }
  async function escposTicket(v, c, conCajon) {
    const f = formatoDe(c), n = datosNegocio(), t = n.t, W = f.cols || 42, e = new Esc(c);
    const copias = Math.max(1, Math.min(5, Number(c.copias) || 1));
    const lg = t.logo && !c.matricial ? await logoRaster(logoUrl(), f.dots || 384) : null;
    for (let k = 0; k < copias; k++) {
      e.init().al(1);
      if (lg) e.imagen(lg.px, lg.ancho, lg.alto).ln();
      e.bold(1).tam(c.letra === 'pequena' ? 1 : 2, c.letra === 'pequena' ? 1 : 2); partir(n.nombre, Math.floor(W / (c.letra === 'pequena' ? 1 : 2))).forEach(l => e.ln(l)); e.tam(1, 1).bold(0);
      if (n.ruc) e.ln('RUC: ' + n.ruc); if (n.dir) partir(n.dir, W).forEach(l => e.ln(l)); if (n.tel) e.ln('Tel. ' + n.tel);
      if (t.encabezado) String(t.encabezado).split('\n').forEach(x => partir(x, W).forEach(l => e.ln(l)));
      e.ln('-'.repeat(W)).bold(1).ln((v.titulo || t.titulo || 'TICKET DE VENTA') + (v.prueba ? ' (PRUEBA)' : '')).bold(0).al(0);
      e.ln(dosCol(v.numero, fechaHora(v.fecha), W));
      if (t.vendedor && v.vendedor) e.ln('Atendió: ' + v.vendedor);
      e.ln('-'.repeat(W));
      v.items.forEach(it => { partir(it.nombre, W).forEach(l => e.ln(l)); e.ln(dosCol('  ' + cantI(it) + ' x ' + din(it.precio), din(it.cantidad * it.precio), W)); });
      e.ln('-'.repeat(W));
      if (v.descuento > 0) { e.ln(dosCol('Subtotal', din(v.subtotal), W)); e.ln(dosCol('Descuento', '-' + din(v.descuento), W)); }
      e.bold(1).tam(1, 2).ln(dosCol('TOTAL', din(v.total), W)).tam(1, 1).bold(0);
      if (t.metodo) e.ln(dosCol('Pago', v.metodo || '', W));
      if (v.recibido != null) { e.ln(dosCol('Recibido', din(v.recibido), W)); e.ln(dosCol('Vuelto', din(v.vuelto || 0), W)); }
      if (v.cliente) { e.ln('-'.repeat(W)); partir('Cliente: ' + v.cliente, W).forEach(l => e.ln(l)); if (v.deudaAhora != null) e.bold(1).ln(dosCol('Saldo pendiente', din(v.deudaAhora), W)).bold(0); }
      if (v.abono) { e.ln('-'.repeat(W)).ln(dosCol('Debía', din(v.abono.antes), W)).bold(1).ln(dosCol('Abonó', din(v.abono.monto), W)).tam(1, 2).ln(dosCol('Saldo', din(v.abono.ahora), W)).tam(1, 1).bold(0); }
      if (t.pie) { e.ln('-'.repeat(W)).al(1); String(t.pie).split('\n').forEach(x => partir(x, W).forEach(l => e.ln(l))); }
      e.al(0).feed(c.matricial ? 6 : 4);
      if (c.cortar && !c.matricial) e.cortar();
    }
    if (conCajon) e.cajon();
    return e.bytes();
  }

  /* ---------- Bluetooth ---------- */
  const SERV_BT = ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ff00-0000-1000-8000-00805f9b34fb', '0000ffe0-0000-1000-8000-00805f9b34fb', '0000fee7-0000-1000-8000-00805f9b34fb', '0000af30-0000-1000-8000-00805f9b34fb'];
  const bt = { dev: null, car: null };
  const btDisponible = () => !!(navigator.bluetooth && window.isSecureContext);
  async function btCaracteristica() {
    const srv = await bt.dev.gatt.connect();
    for (const u of SERV_BT) {
      try { const s = await srv.getPrimaryService(u); const cs = await s.getCharacteristics(); const c = cs.find(x => x.properties.writeWithoutResponse || x.properties.write); if (c) return c; } catch (_) {}
    }
    throw new Error('Esta impresora Bluetooth no es compatible con impresión directa. Usa "Impresora del equipo" o la app RawBT.');
  }
  async function conectarBluetooth() {
    if (!btDisponible()) throw new Error('Este navegador no permite Bluetooth directo. Usa Chrome en Android o computadora, o elige "Impresora del equipo".');
    bt.dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERV_BT });
    bt.dev.addEventListener('gattserverdisconnected', () => { bt.car = null; });
    bt.car = await btCaracteristica();
    guardarConfig({ bt_nombre: bt.dev.name || 'Impresora Bluetooth' });
    return bt.dev.name || 'Impresora Bluetooth';
  }
  async function enviarBluetooth(bytes) {
    if (!bt.dev) throw Object.assign(new Error('Conecta la impresora Bluetooth (toca "Conectar" en Configuración o vuelve a tocar Ticket).'), { necesitaConectar: true });
    if (!bt.car || !bt.dev.gatt.connected) bt.car = await btCaracteristica();
    const sinResp = bt.car.properties.writeWithoutResponse && bt.car.writeValueWithoutResponse;
    for (let i = 0; i < bytes.length; i += 128) {
      const t = bytes.slice(i, i + 128);
      if (sinResp) { await bt.car.writeValueWithoutResponse(t); await new Promise(r => setTimeout(r, 18)); } else await bt.car.writeValue(t);
    }
  }

  /* ---------- USB / serial ---------- */
  const ser = { port: null };
  const serialDisponible = () => !!(navigator.serial && window.isSecureContext);
  async function conectarSerial() {
    if (!serialDisponible()) throw new Error('Este navegador no permite impresión USB directa. Usa Chrome o Edge en computadora, o elige "Impresora del equipo".');
    ser.port = await navigator.serial.requestPort();
    return 'Impresora USB conectada';
  }
  async function enviarSerial(bytes, c) {
    if (!ser.port && serialDisponible()) { const ps = await navigator.serial.getPorts(); ser.port = ps[0] || null; }
    if (!ser.port) throw Object.assign(new Error('Conecta la impresora USB en Configuración.'), { necesitaConectar: true });
    let abierto = false;
    try {
      if (!ser.port.writable) { await ser.port.open({ baudRate: Number(c.baudios) || 9600 }); abierto = true; }
      const w = ser.port.writable.getWriter();
      try { await w.write(bytes); } finally { w.releaseLock(); }
    } finally { if (abierto) { try { await ser.port.close(); } catch (_) {} } }
  }

  /* ---------- RawBT (Android) ---------- */
  function enviarRawbt(bytes) {
    let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    window.location.href = 'rawbt:base64,' + btoa(s);
  }

  /* ---------- punto de entrada ---------- */
  async function imprimirVenta(v, opciones) {
    const c = Object.assign(config(), (opciones && opciones.cfg) || {});
    const f = formatoDe(c);
    try {
      if (c.conexion === 'sistema' || !f.rollo) { await imprimirSistema(v, c); return true; }
      const bytes = await escposTicket(v, c, c.cajon && !(opciones && opciones.sinCajon));
      if (c.conexion === 'bluetooth') {
        if (!bt.dev && opciones && opciones.gesto) await conectarBluetooth();
        await enviarBluetooth(bytes);
      } else if (c.conexion === 'serial') await enviarSerial(bytes, c);
      else if (c.conexion === 'rawbt') enviarRawbt(bytes);
      return true;
    } catch (e) {
      if (e && e.name === 'NotFoundError') { N().toast('No se eligió ninguna impresora.', 'av'); return false; }
      N().toast((e && e.message) || 'No se pudo imprimir', 'mal', 7000);
      return false;
    }
  }
  async function prueba() { return imprimirVenta(ejemplo(), { gesto: true, sinCajon: true }); }
  async function abrirCajon() {
    const c = config();
    if (c.conexion === 'sistema') { N().toast('Para abrir la gaveta desde aquí elige Bluetooth, USB directo o RawBT. Con "Impresora del equipo" la gaveta se abre si el controlador de la impresora lo tiene activado.', 'av', 8000); return; }
    const b = new Esc(c).init().cajon().bytes();
    try { if (c.conexion === 'bluetooth') { if (!bt.dev) await conectarBluetooth(); await enviarBluetooth(b); } else if (c.conexion === 'serial') await enviarSerial(b, c); else enviarRawbt(b); N().toast('Gaveta abierta', 'ok'); }
    catch (e) { N().toast(e.message || 'No se pudo abrir la gaveta', 'mal'); }
  }
  function estado() {
    const c = config();
    if (c.conexion === 'bluetooth') return bt.dev && bt.dev.gatt && bt.dev.gatt.connected ? { ok: true, t: 'Conectada: ' + (bt.dev.name || 'Bluetooth') } : { ok: false, t: c.bt_nombre ? 'Toca "Conectar" para usar ' + c.bt_nombre : 'Sin conectar' };
    if (c.conexion === 'serial') return ser.port ? { ok: true, t: 'Impresora USB lista' } : { ok: false, t: 'Sin conectar' };
    if (c.conexion === 'rawbt') return { ok: true, t: 'Se enviará a la app RawBT' };
    return { ok: true, t: 'Usará el diálogo de impresión del equipo' };
  }

  window.BImp = { FORMATOS, CONEXIONES, config, guardarConfig, formatoDe, ticketCfg, TDEF, htmlTicket, cssTicket, imprimirVenta, prueba, abrirCajon, estado, ejemplo,
    conectarBluetooth, conectarSerial, btDisponible, serialDisponible, _escpos: escposTicket };
})();
