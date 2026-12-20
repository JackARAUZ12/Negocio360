/* Pruebas de "Nuevo crédito" desde VENTAS (Fase 2). Base SIMULADA (nunca toca la real).
   NODE_PATH=/opt/node22/lib/node_modules node numeracion-ventas/pruebas/credito-ventas.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };

const semilla = creditosApagado => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Tienda Prueba', moneda: 'NIO', pais: 'NI', onboarding_completado: true,
    ...(creditosApagado ? { metadata: { modulosOpcionales: { creditos: false } } } : {}) }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  tutoriales_vistos: ['ventas', 'creditos'].map(k => ({ auth_user_id: UID, modulo_key: k })),
  metodos_pago: [{ id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 }],
  productos: [{ id: 'p1', auth_user_id: UID, nombre: 'Refrigeradora', tipo: 'producto', precio: 15000, costo: 11000, stock_actual: 5, activo: true }],
  clientes: [{ id: 'cl1', auth_user_id: UID, nombre: 'Ana', apellido: 'Pérez', activo: true }],
  ventas: [{ id: 'v-cred', auth_user_id: UID, numero_venta: 'V-00042', estado: 'completada', total: 15000, categoria: 'credito' }],
  venta_detalles: [], creditos_cuotas: [], movimientos_financieros: [],
  creditos: [{ id: 'cr-1', auth_user_id: UID, numero_credito: 'CR-000045', tipo: 'venta', cliente_id: 'cl1', venta_id: 'v-cred', capital_financiado: 15000, saldo_pendiente: 9000, estado: 'activo', created_at: '2026-12-01T10:00:00Z' }],
});

function servidor() {
  return http.createServer((req, res) => {
    const f = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
}
async function pagina(browser, base, viewport, apagado) {
  const ctx = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.endsWith('.js') || u.includes('.js?') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' });
  });
  await ctx.addInitScript(s => { window.__SEED = s; }, semilla(apagado));
  await ctx.addInitScript(() => { window.__RPC = {}; window.__TOASTS = []; });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/' + (viewport.pagina || 'ventas.html')); await page.waitForTimeout(3500);
  await page.evaluate(() => { const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o && o(m, t); } catch (_) {} }; });
  return { ctx, page, errs };
}
const marcoCreditos = async page => { for (let i = 0; i < 80; i++) { const f = page.frames().find(f => /creditos\.html/.test(f.url())); if (f) return f; await page.waitForTimeout(100); } return null; };

(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();

  console.log('— Botón "💳 Nuevo crédito" arriba en Ventas');
  let { ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 });
  ok(await page.isVisible('#btn-nuevo-credito'), 'aparece el botón "💳 Nuevo crédito"');
  await page.click('#btn-nuevo-credito');
  let fr = await marcoCreditos(page);
  ok(await page.isVisible('#vc-modal-credito') && fr && /desde=ventas/.test(fr.url()), 'abre Créditos dentro de Ventas (sin salir de la pantalla)');
  await fr.waitForSelector('#modal-nuevo-credito.modal-open, #modal-nuevo-credito.open, #modal-nuevo-credito[style*="flex"]', { timeout: 8000 }).catch(() => {});
  ok(await fr.evaluate(() => { const m = document.getElementById('modal-nuevo-credito'); return !!m && (m.classList.contains('modal-open') || m.classList.contains('open') || getComputedStyle(m).display !== 'none'); }), 'el formulario "Nuevo crédito" ya está abierto');
  await page.click('#vc-modal-credito button:has-text("Cerrar")');
  ok(!(await page.isVisible('#vc-modal-credito')), '"Cerrar sin crear el crédito" vuelve a Ventas');

  console.log('— "A crédito" al cobrar: pasa el carrito');
  await page.evaluate(async () => {
    await abrirNuevaVenta(); await new Promise(r => setTimeout(r, 300));
    S.clienteId = 'cl1'; S.clienteNombre = 'Ana Pérez'; S.clienteOpcion = 'existente';
    S.carrito = [{ id: 'p1', nombre: 'Refrigeradora', sku: '', tipo: 'producto', cantidad: 2, precio: 15000, costo: 11000, descuento: 1000, subtotal: 29000, ganancia: 7000, esCombo: false, escalaId: null, escalaNombre: null, origenStockId: null, origenStockNombre: null }];
    renderMetodosPagoModal();
  });
  ok(await page.evaluate(() => /A crédito/.test(document.getElementById('metodos-grid').textContent)), 'entre las formas de pago aparece "💳 A crédito"');
  await page.evaluate(() => [...document.querySelectorAll('#metodos-grid .metodo-card')].find(c => /A crédito/.test(c.textContent)).click());
  fr = await marcoCreditos(page);
  await page.waitForTimeout(2500);
  const enCred = fr && await fr.evaluate(() => ({ items: (CS.ncItems || []).map(i => ({ n: i.nombre, c: i.cantidad, p: i.precio })), cliente: document.getElementById('nc-cliente')?.value, aviso: document.getElementById('nc-aviso-proforma')?.textContent || '' })).catch(e => ({ error: e.message }));
  ok(enCred && enCred.items && enCred.items.length === 1 && enCred.items[0].c === 2 && enCred.items[0].p === 14500, 'el crédito llega con los productos (2 × 14,500: el descuento de la línea quedó en el precio) ' + JSON.stringify(enCred));
  ok(enCred && enCred.cliente === 'cl1' && /productos de la venta/.test(enCred.aviso), 'llega con el cliente elegido y el aviso de que viene de la venta');

  console.log('— Al crear el crédito, Ventas se entera');
  await fr.evaluate(() => window.parent.postMessage({ tipo: 'n360_credito_desde_ventas', creditoId: 'cr-1', ventaId: 'v-cred' }, '*'));
  await page.waitForTimeout(800);
  const t = await page.evaluate(() => window.__TOASTS.map(x => x[0]).slice(-1)[0] || '');
  ok(!(await page.isVisible('#vc-modal-credito')) && /Crédito creado — venta V-00042 a crédito/.test(t), 'se cierra solo y avisa: "' + t + '"');
  ok(await page.evaluate(() => (S.carrito || []).length === 0 && !document.getElementById('modal-venta')?.classList.contains('modal-open')), 'la venta del carrito no se guarda dos veces (se cierra vacía)');

  console.log('— Promociones / descuento general');
  const msg = await page.evaluate(async () => {
    await abrirNuevaVenta(); await new Promise(r => setTimeout(r, 200));
    S.carrito = [{ id: 'promo', nombre: '2x1', tipo: 'producto', cantidad: 1, precio: 100, costo: 50, esPromocion: true }];
    N360CreditoVentas.desdeCarrito();
    return window.__TOASTS.map(x => x[0]).slice(-1)[0] || '';
  });
  ok(/quita las promociones/.test(msg) && !(await page.isVisible('#vc-modal-credito')), 'con promociones en el carrito lo explica y no abre el crédito');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Créditos apagado');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 }, true));
  await page.evaluate(async () => { await abrirNuevaVenta(); await new Promise(r => setTimeout(r, 200)); renderMetodosPagoModal(); });
  ok(!(await page.isVisible('#btn-nuevo-credito')) && !(await page.evaluate(() => /A crédito/.test(document.getElementById('metodos-grid').textContent))), 'si el módulo de Créditos está apagado, no aparece nada');
  await ctx.close();

  console.log('— Créditos queda para seguimiento');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860, pagina: 'creditos.html' }));
  const botones = await page.evaluate(() => [...document.querySelectorAll('button, .nav-item')].map(b => b.textContent.replace(/\s+/g, ' ').trim()).filter(t => /crédito|préstamo/i.test(t)));
  ok(botones.some(t => /Crédito por venta/.test(t)) && botones.some(t => /Nuevo préstamo/.test(t)) && !botones.some(t => /^Nuevo crédito$/.test(t)), 'en Créditos: "🛒 Crédito por venta" y "Nuevo préstamo" (ya no "Nuevo crédito") — ' + botones.join(' | '));
  await page.evaluate(() => abrirNuevoPrestamo()); await page.waitForTimeout(300);
  ok(await page.evaluate(() => document.getElementById('nc-tipo').value === 'financiero' && document.getElementById('tipo-credito-venta-btn').style.display === 'none' && /préstamo/i.test(document.getElementById('nc-modal-titulo').textContent)), '"Nuevo préstamo" abre el formulario solo para préstamo de dinero');
  await page.evaluate(() => closeModal('modal-nuevo-credito'));
  await page.waitForSelector('#creditos-tbody tr');
  const fila = await page.textContent('#creditos-tbody');
  ok(/V-00042/.test(fila) && /crédito CR-000045/.test(fila), 'la lista muestra primero la factura V-00042 y debajo "crédito CR-000045"');
  await page.evaluate(() => irACreditoPorVenta());
  await page.waitForURL(/ventas\.html\?credito=1/, { timeout: 8000 });
  await page.waitForTimeout(4500);
  ok(await page.isVisible('#vc-modal-credito'), '"Crédito por venta" lleva a Ventas y abre ahí el crédito nuevo');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Celular 360 px');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 360, height: 740 }));
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360, 'el botón nuevo no desborda la pantalla');
  await page.evaluate(() => N360CreditoVentas.abrir()); await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'credito-desde-ventas-movil.png') });
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
