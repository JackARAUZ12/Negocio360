/* Pruebas del Pago separado en TRANSPORTE (Fase 4b). Base SIMULADA (nunca toca la real).
   NODE_PATH=/opt/node22/lib/node_modules node pago-separado/pruebas/transporte.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };

const semilla = () => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Fletes Prueba', moneda: 'NIO', pais: 'NI', onboarding_completado: true, usa_modulo_transporte: true }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  tutoriales_vistos: [{ auth_user_id: UID, modulo_key: 'transporte_mantenimiento' }, { auth_user_id: UID, modulo_key: 'transporte_ordenes' }, { auth_user_id: UID, modulo_key: 'transporte_subcontratistas' }],
  metodos_pago: [
    { id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 },
    { id: 'm-tr', auth_user_id: UID, nombre: 'Transferencia', activo: true, orden: 2 },
    { id: 'm-tj', auth_user_id: UID, nombre: 'Tarjeta', activo: true, orden: 3 }],
  bancos: [{ id: 'b-bac', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, created_at: '2026-01-01' },
    { id: 'b-usd', auth_user_id: UID, nombre: 'Lafise USD', moneda: 'USD', activo: true, created_at: '2026-01-02' }],
  transporte_unidades: [{ id: 'un-1', auth_user_id: UID, nombre: 'Camión 1', placa: 'M 123', estado: 'taller', odometro_km: 1000 }],
  transporte_mant_ordenes: [{ id: 'mo-1', auth_user_id: UID, numero: 'MT-0001', unidad_id: 'un-1', descripcion: 'Cambio de frenos', estado: 'abierta', created_at: '2026-12-01T10:00:00Z' }],
  transporte_mant_planes: [], transporte_llantas: [], transporte_llantas_movs: [],
  transporte_ordenes: [{ id: 'ot-1', auth_user_id: UID, numero: 'OT-0001', cliente_nombre: 'Cliente', estado: 'pendiente', total: 5000, origen: 'Managua', destino: 'León', created_at: '2026-12-01T10:00:00Z' }],
  transporte_costos: [], transporte_conductores: [], gastos: [], retenciones_ir: [],
  transporte_subcontratistas: [{ id: 'sc-1', auth_user_id: UID, nombre: 'Fletes Rápidos', activo: true }], transporte_subcontrataciones: [],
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
  const ctx = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.endsWith('.js') || u.includes('.js?') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' });
  });
  await ctx.addInitScript(s => { window.__SEED = s; }, semilla());
  await ctx.addInitScript(() => { window.__RPC = {}; window.__TOASTS = []; });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/' + (viewport.pagina || 'transporte-mantenimiento.html')); await page.waitForTimeout(2500);
  await page.evaluate(() => { const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o(m, t); } catch (_) {} }; window.confirm = () => true; });
  return { ctx, page, errs };
}
const DB = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB') || '{}'));
const movs = (db, tipo, id) => (db.movimientos_financieros || []).filter(m => m.referencia_tipo === tipo && m.referencia_id === id && m.tipo_flujo === 'EGRESO');
const llenarSrc = (async (id, sel, partes) => {
  const ps = N360PagoSeparado._i(id); await ps.activar();
  partes.forEach((p, i) => { if (i >= ps._estado().lineas.length) ps._agregar(); });
  partes.forEach((p, i) => { const opt = [...document.getElementById(sel).options].find(o => o.textContent.trim() === p.metodo); ps._metodo(i, { value: opt.value, selectedOptions: [opt] }); });
  await new Promise(r => setTimeout(r, 100));
  partes.forEach((p, i) => { ps._monto(i, p.monto); if (p.banco) ps._banco(i, p.banco); });
}).toString();


(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  const egGasto = (db, g) => (db.movimientos_financieros || []).filter(m => m.referencia_tipo === 'gasto' && m.referencia_id === g && m.tipo_flujo === 'EGRESO');

  console.log('— Mantenimiento: cerrar orden pagando en partes');
  let { ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860, pagina: 'transporte-mantenimiento.html' });
  let err = await page.evaluate(async src => {
    const llenar = eval('(' + src + ')');
    abrirCerrar('mo-1'); await new Promise(r => setTimeout(r, 200));
    document.getElementById('mc-mano').value = 1500; document.getElementById('mc-rep').value = 2500;
    const c = document.getElementById('mc-caja'); c.checked = true; c.dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 100));
    await llenar('tx-mc', 'mc-metodo', [{ metodo: 'Efectivo', monto: 1000 }, { metodo: 'Transferencia', monto: 3000, banco: 'b-bac' }]);
    await guardarCierre(); await new Promise(r => setTimeout(r, 500));
    return document.getElementById('mc-error').textContent;
  }, llenarSrc);
  let db = await DB(page); let mo = db.transporte_mant_ordenes.find(o => o.id === 'mo-1'); let g = (db.gastos || []).slice(-1)[0]; let eg = g ? egGasto(db, g.id) : [];
  ok(!err && mo.estado === 'cerrada' && g && g.monto === 4000 && g.metodo_pago_nombre === 'Pago separado (Efectivo + Transferencia)', 'orden cerrada; el gasto de 4,000 dice "Pago separado (Efectivo + Transferencia)" ' + err);
  ok(eg.length === 2 && eg[0].monto === 1000 && eg[1].monto === 3000 && eg[1].banco_id === 'b-bac' && mo.movimiento_caja_id === eg[0].id, 'dos salidas de Caja (1,000 + 3,000 BAC) ligadas a la orden');
  ok(g && !g.movimiento_financiero_id, 'el gasto NO se liga a una sola parte (Contabilidad toma todas sus partes por la referencia)');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Órdenes: costo del viaje en partes, y anularlo');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860, pagina: 'transporte-ordenes.html' }));
  err = await page.evaluate(async src => {
    const llenar = eval('(' + src + ')');
    abrirCosto('ot-1'); await new Promise(r => setTimeout(r, 200));
    document.getElementById('oc2-monto').value = 900;
    const c = document.getElementById('oc2-caja'); c.checked = true; c.dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 100));
    await llenar('tx-oc2', 'oc2-metodo', [{ metodo: 'Efectivo', monto: 400 }, { metodo: 'Tarjeta', monto: 500, banco: 'b-bac' }]);
    await guardarCosto(); await new Promise(r => setTimeout(r, 500));
    return document.getElementById('oc2-error').textContent;
  }, llenarSrc);
  db = await DB(page); g = (db.gastos || []).slice(-1)[0]; eg = g ? egGasto(db, g.id) : [];
  const k = (db.transporte_costos || []).slice(-1)[0];
  ok(!err && eg.length === 2 && eg[0].monto + eg[1].monto === 900 && k && k.gasto_id === g.id && k.movimiento_caja_id === eg[0].id, 'costo de 900 en 2 partes, ligado al gasto ' + err);
  await page.evaluate(async id => { await anularGasto(id, 'prueba'); }, g.id);
  db = await DB(page); eg = egGasto(db, g.id);
  ok(eg.every(m => m.estado === 'anulado') && db.gastos.find(x => x.id === g.id).estado === 'cancelado', 'anular el costo anula sus 2 partes en Caja');
  err = await page.evaluate(async src => {
    const llenar = eval('(' + src + ')');
    abrirCosto('ot-1'); await new Promise(r => setTimeout(r, 200));
    document.getElementById('oc2-monto').value = 300;
    const c = document.getElementById('oc2-caja'); c.checked = true; c.dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 100));
    await llenar('tx-oc2', 'oc2-metodo', [{ metodo: 'Efectivo', monto: 100 }, { metodo: 'Tarjeta', monto: 100, banco: 'b-bac' }]);
    await guardarCosto(); await new Promise(r => setTimeout(r, 300));
    return document.getElementById('oc2-error').textContent;
  }, llenarSrc);
  ok(/iguales/.test(err), 'si no cuadra, lo explica y no guarda: "' + err + '"');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Subcontratistas: flete de contado con retención, en partes');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860, pagina: 'transporte-subcontratistas.html' }));
  err = await page.evaluate(async src => {
    const llenar = eval('(' + src + ')');
    abrirViaje('ot-1'); await new Promise(r => setTimeout(r, 200));
    document.getElementById('sv-forma').value = 'contado'; document.getElementById('sv-forma').dispatchEvent(new Event('change'));
    document.getElementById('sv-monto').value = 2000; const r = document.getElementById('sv-ret'); if (r) r.value = 2;
    await new Promise(r => setTimeout(r, 100));
    await llenar('tx-sv', 'sv-metodo', [{ metodo: 'Efectivo', monto: 960 }, { metodo: 'Transferencia', monto: 1000, banco: 'b-bac' }]);
    await guardarViaje(); await new Promise(r => setTimeout(r, 500));
    return document.getElementById('sv-error').textContent;
  }, llenarSrc);
  db = await DB(page); g = (db.gastos || []).slice(-1)[0]; eg = g ? egGasto(db, g.id) : [];
  ok(!err && g && g.monto === 2000 && eg.length === 2 && eg[0].monto + eg[1].monto === 1960, 'flete de 2,000 con 2% de retención: salen 1,960 en 2 partes ' + err);
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Celular 360 px');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 360, height: 740, pagina: 'transporte-mantenimiento.html' }));
  await page.evaluate(() => { abrirCerrar('mo-1'); document.getElementById('mc-mano').value = 800; const c = document.getElementById('mc-caja'); c.checked = true; c.dispatchEvent(new Event('change')); });
  await page.waitForTimeout(300);
  await page.locator('#ps-tx-mc-link').scrollIntoViewIfNeeded();
  await page.click('#ps-tx-mc-link');
  await page.waitForSelector('#ps-tx-mc-wrap .ps-gen-fila');
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360, 'sin desborde horizontal');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'ps-transporte-movil.png') });
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
