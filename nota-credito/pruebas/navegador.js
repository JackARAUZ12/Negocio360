/* Pruebas de la NOTA DE CRÉDITO (comprobante de devolución) en Ventas. Base SIMULADA (nunca toca la real).
   NODE_PATH=/opt/node22/lib/node_modules LIBS=<carpeta con node_modules de jspdf y jspdf-autotable> node nota-credito/pruebas/navegador.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..'), LIBS = process.env.LIBS || '/tmp/libs';
const L = f => fs.readFileSync(path.join(LIBS, 'node_modules', f), 'utf8');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };

const semilla = () => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Ferretería El Clavo', moneda: 'NIO', pais: 'NI', onboarding_completado: true, ruc: 'J0310000012345', direccion: 'Managua, Km 5', telefono: '8888-0000' }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  tutoriales_vistos: [{ auth_user_id: UID, modulo_key: 'ventas' }],
  configuracion_venta_rapida: [{ auth_user_id: UID, nombre_ticket: 'Ferretería El Clavo', ruc_ticket: 'J0310000012345', direccion_ticket: 'Managua, Km 5', telefono_ticket: '8888-0000', ancho_ticket: '58mm' }],
  metodos_pago: [{ id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 }],
  bancos: [{ id: 'b-bac', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true }],
  clientes: [{ id: 'cl1', auth_user_id: UID, nombre: 'Ana Pérez', telefono: '8777-1111', whatsapp: '50587771111', correo: 'ana@ejemplo.com' }],
  ventas: [{ id: 'v1', auth_user_id: UID, numero_venta: 'V-000120', fecha: '2026-12-15', cliente_id: 'cl1', cliente_nombre: 'Ana Pérez', subtotal: 1000, total: 1150, impuesto: 150, iva_porcentaje: 15, estado: 'completada', created_at: '2026-12-15T10:00:00Z' },
           { id: 'v2', auth_user_id: UID, numero_venta: 'V-000121', fecha: '2026-12-18', cliente_nombre: 'Consumidor Final', subtotal: 300, total: 300, impuesto: 0, estado: 'completada', created_at: '2026-12-18T10:00:00Z' }],
  venta_detalles: [],
  devoluciones_venta: [
    { id: 'd1', auth_user_id: UID, numero: 'DEV-000007', venta_id: 'v1', fecha: '2026-12-16', motivo: 'Producto defectuoso', total: 575, impuesto: 75, neto: 500, monto_dinero: 575, monto_credito: 0, metodo_pago_nombre: 'Transferencia', banco_id: 'b-bac', usuario_nombre: 'Jack', estado: 'registrada', created_at: '2026-12-16T10:00:00Z' },
    { id: 'd2', auth_user_id: UID, numero: 'DEV-000008', venta_id: 'v2', fecha: '2026-12-19', motivo: 'Cambio de talla', total: 300, impuesto: 0, neto: 300, monto_dinero: 0, monto_credito: 300, usuario_nombre: 'Jack', estado: 'registrada', created_at: '2026-12-19T10:00:00Z' }],
  devolucion_venta_detalles: [
    { id: 'dd1', auth_user_id: UID, devolucion_id: 'd1', producto_nombre: 'Taladro 500W', tipo_item: 'producto', cantidad: 1, monto: 460, reingresa: false, created_at: '2026-12-16T10:00:00Z' },
    { id: 'dd2', auth_user_id: UID, devolucion_id: 'd1', producto_nombre: 'Brocas x5', tipo_item: 'producto', cantidad: 2, monto: 115, reingresa: true, created_at: '2026-12-16T10:00:01Z' },
    { id: 'dd3', auth_user_id: UID, devolucion_id: 'd2', producto_nombre: 'Guantes', tipo_item: 'producto', cantidad: 3, monto: 300, reingresa: true, created_at: '2026-12-19T10:00:00Z' }],
  movimientos_financieros: [],
});

function servidor() {
  return http.createServer((req, res) => {
    const f = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
}
async function pagina(browser, base, viewport) {
  const ctx = await browser.newContext({ viewport });
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.includes('jspdf-autotable')) return r.fulfill({ contentType: 'application/javascript', body: L('jspdf-autotable/dist/jspdf.plugin.autotable.min.js') });
    if (u.includes('jspdf')) return r.fulfill({ contentType: 'application/javascript', body: L('jspdf/dist/jspdf.umd.min.js') });
    if (u.endsWith('.js') || u.includes('.js?') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' });
  });
  await ctx.addInitScript(s => { window.__SEED = s; }, semilla());
  await ctx.addInitScript(() => { window.__RPC = {}; window.__TOASTS = []; });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/ventas.html'); await page.waitForTimeout(3000);
  await page.evaluate(() => { const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o(m, t); } catch (_) {} }; });
  return { ctx, page, errs };
}

(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  let { ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 });

  console.log('— Datos de la nota de crédito');
  const X = await page.evaluate(async () => { const x = await N360NotaCredito.datos('d1'); return { items: x.items, total: x.total, impuesto: x.impuesto, subtotal: x.subtotal, forma: x.forma, factura: x.v.numero_venta }; });
  ok(X.items.length === 2 && X.items[1].precio === 57.5 && X.items[1].subtotal === 115, 'precio unitario calculado (2 brocas por 115 = 57.50 c/u)');
  ok(X.total === 575 && X.impuesto === 75 && X.subtotal === 500 && X.factura === 'V-000120', 'subtotal 500 + IVA 75 = 575, corrige la factura V-000120');
  ok(X.forma.length === 1 && /Transferencia · BAC/.test(X.forma[0].t) && X.forma[0].m === 575, 'dice cómo se devolvió: "Devuelto en dinero (Transferencia · BAC)"');

  console.log('— Ticket (impresión normal, con el ancho del ticket configurado)');
  const [pop] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.print = () => {}; N360NotaCredito.ticket('d1'); })]);
  await pop.waitForLoadState(); await pop.waitForTimeout(400);
  const tk = await pop.textContent('body');
  ok(/NOTA DE CRÉDITO/.test(tk) && /DEV-000007/.test(tk) && /Corrige factura:\s*V-000120/.test(tk), 'ticket: "NOTA DE CRÉDITO", número y factura que corrige');
  ok(/RUC: J0310000012345/.test(tk) && /Managua, Km 5/.test(tk) && /Tel: 8888-0000/.test(tk), 'ticket: mismo encabezado que el recibo de venta (RUC, dirección, teléfono)');
  ok(/Taladro 500W/.test(tk) && /No vuelve al inventario/.test(tk) && /2 x/.test(tk) && /TOTAL DEVUELTO/.test(tk) && /IVA/.test(tk), 'ticket: productos, cantidad x precio, IVA y total devuelto');
  ok(/Recibí conforme \(cliente\)/.test(tk) && /Atendió: Jack/.test(tk), 'ticket: firma del cliente y quién atendió');
  ok(await pop.evaluate(() => /58mm/.test(document.querySelector('style').textContent)), 'ticket: usa el ancho configurado (58 mm)');
  await pop.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'nc-ticket.png'), fullPage: true });
  await pop.close();

  console.log('— Impresoras directas (Bluetooth / app / USB)');
  const esc = await page.evaluate(async () => N360NotaCredito._datosESCPOS(VR.config || {}, await N360NotaCredito.datos('d2')));
  ok(esc.encabezadoLineas.some(l => /NOTA DE CREDITO/.test(l)) && esc.encabezadoLineas.some(l => /V-000121/.test(l)) && /Rebajado de su deuda/.test(esc.totalTexto), 'texto para impresora directa: título, factura y "Rebajado de su deuda"');
  const bt = await page.evaluate(async () => {
    let enviado = null;
    window.btActivoLocal = () => true; window.escposBTConectado = () => true; window.imprimirReciboBluetooth = async d => { enviado = d; return { ok: true }; };
    let abrio = false; const wo = window.open; window.open = (...a) => { abrio = true; return wo.apply(window, a); };
    await N360NotaCredito.ticket('d2', null); window.open = wo;
    delete window.btActivoLocal;
    return { enviado: !!enviado && /NOTA DE CREDITO/.test(enviado.encabezadoLineas.join(' ')), abrio };
  });
  ok(bt.enviado && !bt.abrio, 'con impresora Bluetooth conectada imprime directo (sin abrir ventana)');

  console.log('— PDF tamaño carta');
  const pdf = await page.evaluate(async () => { const doc = await N360NotaCredito.pdfDoc('d1'); return { txt: doc.output(), paginas: doc.getNumberOfPages() }; });
  ok(/Nota de Cr/.test(pdf.txt) && /DEV-000007/.test(pdf.txt) && /V-000120/.test(pdf.txt), 'PDF: título "Nota de Crédito", número y factura que corrige');
  ok(/VALOR DEVUELTO AL CLIENTE/.test(pdf.txt) && /Recib/.test(pdf.txt) && /Entreg/.test(pdf.txt) && /Producto defectuoso/.test(pdf.txt), 'PDF: valor devuelto, motivo y firmas');
  ok(!/Gracias por su compra/i.test(pdf.txt) && pdf.paginas === 1, 'PDF: sin "gracias por su compra", en una sola hoja');
  const descarga = await Promise.all([page.waitForEvent('download'), page.evaluate(() => N360NotaCredito.descargarPDF('d1'))]).then(([d]) => d.suggestedFilename());
  ok(descarga === 'Nota_de_credito_DEV-000007.pdf', 'descarga: ' + descarga);
  fs.writeFileSync(path.join(process.env.CAPTURAS || '/tmp', 'nc-ejemplo.pdf'), Buffer.from(await page.evaluate(async () => { const d = await N360NotaCredito.pdfDoc('d1'); return Array.from(new Uint8Array(d.output('arraybuffer'))); })));

  console.log('— Enviar por WhatsApp o correo');
  const env = await page.evaluate(async () => {
    let cfg = null; const orig = window.N360Enviar;
    window.N360Enviar = { abrir: c => { cfg = c; const w = document.createElement('input'); w.id = 'n360env-wa'; const m = document.createElement('input'); m.id = 'n360env-correo'; document.body.append(w, m); } };
    await N360NotaCredito.enviar('d1');
    const r = { titulo: cfg?.titulo, archivo: cfg?.archivo, texto: cfg?.texto, wa: document.getElementById('n360env-wa')?.value, correo: document.getElementById('n360env-correo')?.value, pdf: !!(await cfg.generar()) };
    document.getElementById('n360env-wa').remove(); document.getElementById('n360env-correo').remove(); window.N360Enviar = orig; return r;
  });
  ok(env.titulo === 'nota de crédito DEV-000007' && /Hola Ana/.test(env.texto) && /V-000120/.test(env.texto) && env.pdf, 'el mensaje saluda al cliente, dice la factura y adjunta el PDF');
  ok(env.wa === '50587771111' && env.correo === 'ana@ejemplo.com', 'trae el WhatsApp y el correo del cliente');

  console.log('— Lista "Notas de crédito"');
  ok(await page.isVisible('#btn-notas-credito'), 'aparece el botón "🧾 Notas de crédito" en Ventas');
  await page.click('#btn-notas-credito');
  await page.waitForSelector('.nc-fila');
  await page.fill('#nc-desde', '2026-12-01'); await page.dispatchEvent('#nc-desde', 'change'); await page.waitForTimeout(600);
  let n = await page.locator('.nc-fila').count();
  ok(n === 2 && /2 notas de crédito/.test(await page.textContent('#nc-resumen')), 'lista las 2 devoluciones del mes con su total');
  await page.fill('#nc-buscar', 'ana'); await page.waitForTimeout(200);
  ok(await page.locator('.nc-fila').count() === 1 && /DEV-000007/.test(await page.textContent('.nc-fila')), 'buscar por cliente ("ana") encuentra su nota');
  await page.fill('#nc-buscar', 'V-000121'); await page.waitForTimeout(200);
  ok(await page.locator('.nc-fila').count() === 1 && /DEV-000008/.test(await page.textContent('.nc-fila')), 'buscar por número de factura');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Celular 360 px');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 360, height: 740 }));
  await page.evaluate(() => N360NotaCredito.abrirLista());
  await page.waitForSelector('.nc-fila');
  await page.fill('#nc-desde', '2026-12-01'); await page.dispatchEvent('#nc-desde', 'change'); await page.waitForTimeout(600);
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360, 'lista sin desborde horizontal');
  ok(await page.evaluate(() => [...document.querySelectorAll('.nc-acc button')].every(b => b.getBoundingClientRect().right <= 360)), 'los botones caben en la pantalla');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'nc-lista-movil.png') });
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
