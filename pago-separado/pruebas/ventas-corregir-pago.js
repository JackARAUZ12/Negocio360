/* Pruebas de "Corregir forma de pago" (Ventas). Base SIMULADA. Las funciones del servidor se probaron aparte en la base real (transacciones revertidas).
   NODE_PATH=/opt/node22/lib/node_modules node pago-separado/pruebas/ventas-corregir-pago.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };
const semilla = () => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Taller', moneda: 'NIO', pais: 'NI', onboarding_completado: true }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  metodos_pago: [
    { id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, orden: 1 },
    { id: 'm-tr', auth_user_id: UID, nombre: 'Transferencia', activo: true, orden: 2 },
    { id: 'm-cr', auth_user_id: UID, nombre: 'Crédito', activo: true, orden: 3 }],
  bancos: [{ id: 'b-bac', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, created_at: '2026-01-01' }],
});
function servidor() { return http.createServer((req, res) => {
  const f = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res); }).listen(0); }
(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.endsWith('.js') || u.includes('.js?') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' }); });
  await ctx.addInitScript(s => { window.__SEED = s; }, semilla());
  await ctx.addInitScript(() => {
    window.__LL = []; window.__TOASTS = []; window.__DIAS = 0; window.__CIERRE = false; window.__MOTIVO = null; window.__CONFIRMS = 0;
    window.confirm = () => { window.__CONFIRMS++; return true; };
    window.__RPC = {
      venta_pago_estado: () => window.__MOTIVO ? { ok: false, motivo: window.__MOTIVO } :
        ({ ok: true, numero: 'V-000127', total: 620, base: 620, caja: 620, fecha: '2026-12-30', dias_atras: window.__DIAS, cierre: window.__CIERRE, metodo: 'Efectivo', lineas: [{ metodo_id: 'm-ef', metodo: 'Efectivo', banco: null, monto: 620 }] }),
      venta_corregir_pago: a => { window.__LL.push(a); return { ok: true }; },
    };
  });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/ventas.html'); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.S = window.S || {}; window.loadVentas = async () => {}; window.abrirDetalle = async () => {}; const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o && o(m, t); } catch (_) {} }; });
  ok(await page.evaluate(() => !!window.N360CorregirPago && !!document.getElementById('btn-corregir-pago')), 'cargó el módulo y el botón existe');
  const abrir = () => page.evaluate(async () => { await N360CorregirPago.abrir('v1'); await new Promise(r => setTimeout(r, 200)); });

  console.log('— Un método con banco');
  await abrir();
  ok(await page.evaluate(() => document.getElementById('modal-corregir-pago')?.classList.contains('modal-open')), 'se abre el modal');
  ok(await page.evaluate(() => !document.getElementById('cp-metodo').innerHTML.includes('Crédito')), 'no ofrece Crédito/Fiado');
  await page.selectOption('#cp-metodo', 'm-tr'); await page.waitForTimeout(150);
  await page.click('#cp-guardar'); await page.waitForTimeout(300);
  ok(/banco/i.test(await page.textContent('#cp-error')) && await page.evaluate(() => window.__LL.length) === 0, 'sin banco no llama al servidor: "' + (await page.textContent('#cp-error')) + '"');
  await page.selectOption('#cp-banco', 'b-bac');
  await page.evaluate(() => { document.getElementById('cp-guardar').click(); document.getElementById('cp-guardar').click(); document.getElementById('cp-guardar').click(); });
  await page.waitForTimeout(500);
  let ll = await page.evaluate(() => window.__LL);
  ok(ll.length === 1 && ll[0].p_partes.length === 1 && ll[0].p_partes[0].metodo_id === 'm-tr' && ll[0].p_partes[0].banco_id === 'b-bac' && ll[0].p_partes[0].monto === 620, '3 clics seguidos = UNA sola llamada (620 transferencia BAC)');
  ok(await page.evaluate(() => !document.getElementById('modal-corregir-pago').classList.contains('modal-open')), 'se cierra al guardar');
  ok(await page.evaluate(() => window.__CONFIRMS === 0), 'venta de hoy: sin advertencia');

  console.log('— Día anterior con cierre: advierte');
  await page.evaluate(() => { window.__DIAS = 3; window.__CIERRE = true; });
  await abrir();
  ok(/hace 3 d/.test(await page.textContent('#cp-aviso')) && /cierre de caja/.test(await page.textContent('#cp-aviso')), 'el aviso del modal menciona los días y el cierre');
  await page.evaluate(() => document.getElementById('cp-guardar').click()); await page.waitForTimeout(400);
  ok(await page.evaluate(() => window.__CONFIRMS === 1 && window.__LL.length === 2), 'pide confirmar y luego guarda');

  console.log('— Pago separado');
  await page.evaluate(() => { window.__DIAS = 0; window.__CIERRE = false; });
  await abrir();
  await page.evaluate(async () => { const ps = N360PagoSeparado._i('corregir'); await ps.activar(); });
  await page.waitForTimeout(200);
  const filas = await page.locator('#ps-corregir-wrap .ps-gen-fila').count().catch(() => 0);
  ok(filas >= 2, 'el pago separado muestra filas: ' + filas);
  if (filas >= 2) {
    await page.locator('#ps-corregir-wrap .ps-gen-monto').nth(0).fill('20');
    await page.locator('#ps-corregir-wrap .ps-gen-fila').nth(1).locator('select').first().selectOption({ label: 'Transferencia' });
    await page.waitForTimeout(150);
    await page.locator('#ps-corregir-wrap .ps-gen-fila').nth(1).locator('select').nth(1).selectOption('b-bac');
    await page.locator('#ps-corregir-wrap .ps-gen-monto').nth(1).fill('500');
    await page.click('#cp-guardar'); await page.waitForTimeout(300);
    ok(/iguales|cuadr|total/i.test(await page.textContent('#cp-error')) && await page.evaluate(() => window.__LL.length) === 2, 'suma 520 de 620: no guarda y explica: "' + (await page.textContent('#cp-error')) + '"');
    await page.locator('#ps-corregir-wrap .ps-gen-monto').nth(1).fill('600');
    await page.click('#cp-guardar'); await page.waitForTimeout(400);
    ll = await page.evaluate(() => window.__LL);
    ok(ll.length === 3 && ll[2].p_partes.length === 2 && ll[2].p_partes[0].monto === 20 && ll[2].p_partes[1].monto === 600 && ll[2].p_partes[1].banco_id === 'b-bac', 'envía 20 efectivo + 600 BAC en una sola llamada');
  }

  console.log('— Venta no corregible');
  await page.evaluate(() => { window.__MOTIVO = 'Tiene devoluciones'; });
  await abrir();
  ok(await page.evaluate(() => !document.getElementById('modal-corregir-pago').classList.contains('modal-open')) && await page.evaluate(() => window.__TOASTS.some(t => /devoluciones/.test(t[0]))), 'si el servidor dice que no, no abre y explica');
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360, 'sin desborde en 360 px');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron'); process.exit(fallas.length ? 1 : 0);
})();
