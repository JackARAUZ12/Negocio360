/* Pruebas del Pago separado en DELIVERY (Fase 4b). Base SIMULADA (nunca toca la real).
   NODE_PATH=/opt/node22/lib/node_modules node pago-separado/pruebas/delivery.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };

const semilla = () => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Taller Prueba', moneda: 'NIO', pais: 'NI', onboarding_completado: true }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  tutoriales_vistos: [{ auth_user_id: UID, modulo_key: 'delivery' }],
  metodos_pago: [
    { id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 },
    { id: 'm-tr', auth_user_id: UID, nombre: 'Transferencia', activo: true, orden: 2 },
    { id: 'm-tj', auth_user_id: UID, nombre: 'Tarjeta', activo: true, orden: 3 }],
  bancos: [{ id: 'b-bac', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, created_at: '2026-01-01' },
    { id: 'b-usd', auth_user_id: UID, nombre: 'Lafise USD', moneda: 'USD', activo: true, created_at: '2026-01-02' }],
  productos: [{ id: 'p1', auth_user_id: UID, nombre: 'Pizza', tipo: 'producto', precio: 300, costo: 100, stock_actual: 50, activo: true }],
  ventas: [{ id: 'v-old', auth_user_id: UID, numero_venta: 'V-0001', total: 1000, estado: 'completada', estado_pago: 'parcial' }], venta_detalles: [],
  delivery_pedidos: [{ id: 'dp1', auth_user_id: UID, numero: 'D-0001', venta_id: 'v-old', estado: 'entregado', tipo_pago: 'parcial', monto_anticipo: 400, saldo_pendiente: 600, saldo_pagado: false, created_at: '2026-12-01T10:00:00Z' }],
  movimientos_financieros: [{ id: 'm0', auth_user_id: UID, tipo_flujo: 'INGRESO', monto: 50000, saldo_resultante: 50000, estado: 'completado', created_at: '2026-12-01T10:00:00Z' }],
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
    if (u.endsWith('.js') || u.includes('.js?') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' });
  });
  await ctx.addInitScript(s => { window.__SEED = s; }, semilla());
  await ctx.addInitScript(() => { window.__RPC = { generar_numero_venta: () => 'V-0099', siguiente_numero_delivery: () => 'D-0099', ajustar_stock_relativo: () => null }; window.__TOASTS = []; });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/delivery.html'); await page.waitForTimeout(2500);
  await page.evaluate(() => { const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o(m, t); } catch (_) {} }; window.confirm = () => true; });
  return { ctx, page, errs };
}
const DB = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB') || '{}'));
const movs = (db, tipo, id) => (db.movimientos_financieros || []).filter(m => m.referencia_tipo === tipo && m.referencia_id === id && m.tipo_flujo === 'EGRESO');
const llenarSrc = (async (id, sel, partes) => {
  const ps = N360PagoSeparado._i(id); await ps.activar();
  partes.forEach((p, i) => { if (i >= ps._estado().lineas.length) ps._agregar(); });
  partes.forEach((p, i) => { const opt = [...document.getElementById(sel).options].find(o => o.dataset.nombre === p.metodo); ps._metodo(i, { value: opt.value, selectedOptions: [opt] }); });
  await new Promise(r => setTimeout(r, 100));
  partes.forEach((p, i) => { ps._monto(i, p.monto); if (p.banco) ps._banco(i, p.banco); });
}).toString();


(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  let { ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 });
  const ingresos = (db, v) => (db.movimientos_financieros || []).filter(m => m.referencia_tipo === 'venta' && m.referencia_id === v && m.tipo_flujo === 'INGRESO');

  console.log('— Cobrar el saldo final del pedido en partes');
  let err = await page.evaluate(async src => {
    const llenar = eval('(' + src + ')');
    await cargarPedidos(); abrirConfirmarSaldo('dp1'); await new Promise(r => setTimeout(r, 300));
    await llenar('del-cs', 'cs-metodo', [{ metodo: 'Efectivo', monto: 200 }, { metodo: 'Transferencia', monto: 400, banco: 'b-bac' }]);
    await confirmarSaldo(); await new Promise(r => setTimeout(r, 400));
    return document.getElementById('cs-error').textContent;
  }, llenarSrc).catch(e => 'EXC ' + e.message);
  let db = await DB(page); let ing = ingresos(db, 'v-old'); const dp = (db.delivery_pedidos || []).find(p => p.id === 'dp1') || {};
  ok(!err && ing.length === 2 && ing[0].monto === 200 && ing[1].monto === 400 && ing[1].banco_id === 'b-bac' && dp.saldo_pagado === true && dp.movimiento_saldo_id === ing[0].id, 'saldo de 600 cobrado en 2 partes (200 + 400 BAC) y el pedido queda pagado ' + err);
  ok(await page.evaluate(() => /cobrar con varios/.test(document.getElementById('ps-del-cs-link')?.textContent || '')), 'dice "cobrar con varios métodos"');

  console.log('— Venta nueva del pedido, en partes');
  const r = await page.evaluate(async src => {
    const llenar = eval('(' + src + ')');
    abrirNuevoPedido(); await new Promise(r => setTimeout(r, 300));
    STATE.modoVentaPedido = 'nueva'; STATE.tipoPagoVentaPedido = 'completo';
    STATE.productosCacheDelivery = STATE.productosCacheDelivery || [{ id: 'p1', nombre: 'Pizza', tipo: 'producto', stock_actual: 50 }]; STATE.carritoVentaDelivery = [{ producto_id: 'p1', nombre: 'Pizza', tipo: 'producto', precio: 300, costo: 100, cantidad: 2 }];
    await llenar('del-np-venta', 'np-venta-metodo', [{ metodo: 'Efectivo', monto: 250 }, { metodo: 'Tarjeta', monto: 350, banco: 'b-bac' }]);
    try { return await crearVentaDesdeDelivery('D-0099'); } catch (e) { return { error: e.message }; }
  }, llenarSrc);
  db = await DB(page); const v = (db.ventas || []).find(x => x.id === r.ventaId); ing = v ? ingresos(db, v.id) : [];
  ok(!r.error && v && v.metodo_pago_nombre === 'Pago separado (Efectivo + Tarjeta)' && ing.length === 2 && ing[0].monto + ing[1].monto === 600 && r.movimientoAnticipoId === ing[0].id, 'venta de 600 cobrada en 2 partes ' + (r.error || ''));
  const r2 = await page.evaluate(async src => {
    const llenar = eval('(' + src + ')');
    abrirNuevoPedido(); await new Promise(r => setTimeout(r, 300));
    STATE.modoVentaPedido = 'nueva'; STATE.tipoPagoVentaPedido = 'completo';
    STATE.productosCacheDelivery = STATE.productosCacheDelivery || [{ id: 'p1', nombre: 'Pizza', tipo: 'producto', stock_actual: 50 }]; STATE.carritoVentaDelivery = [{ producto_id: 'p1', nombre: 'Pizza', tipo: 'producto', precio: 300, costo: 100, cantidad: 1 }];
    await llenar('del-np-venta', 'np-venta-metodo', [{ metodo: 'Efectivo', monto: 100 }, { metodo: 'Tarjeta', monto: 100, banco: 'b-bac' }]);
    const n = JSON.parse(sessionStorage.getItem('__DB')).ventas.length;
    try { await crearVentaDesdeDelivery('D-0100'); return { n, n2: JSON.parse(sessionStorage.getItem('__DB')).ventas.length }; } catch (e) { return { error: e.message, n, n2: JSON.parse(sessionStorage.getItem('__DB')).ventas.length }; }
  }, llenarSrc);
  ok(/iguales/.test(r2.error || '') && r2.n === r2.n2, 'si no cuadra no se crea la venta: "' + (r2.error || '') + '"');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
