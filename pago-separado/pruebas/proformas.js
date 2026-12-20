/* Pruebas del Pago separado en el ANTICIPO de Proformas (Fase 4). Base SIMULADA (nunca toca la real).
   La función del servidor (proforma_cobrar_anticipo_separado) se probó aparte en la base real dentro
   de transacciones revertidas: 2 partes = 2 certificados + 2 entradas a Caja; si una falla, no queda nada.
   NODE_PATH=/opt/node22/lib/node_modules node pago-separado/pruebas/proformas.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };

const semilla = () => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Taller Prueba', moneda: 'NIO', pais: 'NI', onboarding_completado: true,
    usa_ciclo_produccion_pedidos: true, usa_anticipo_pedidos: true, usa_modulo_certificados: true }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  tutoriales_vistos: [{ auth_user_id: UID, modulo_key: 'proformas' }],
  metodos_pago: [
    { id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 },
    { id: 'm-tr', auth_user_id: UID, nombre: 'Transferencia', activo: true, orden: 2 },
    { id: 'm-tj', auth_user_id: UID, nombre: 'Tarjeta', activo: true, orden: 3 }],
  bancos: [{ id: 'b-bac', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, created_at: '2026-01-01' },
    { id: 'b-usd', auth_user_id: UID, nombre: 'Lafise USD', moneda: 'USD', activo: true, created_at: '2026-01-02' }],
  proformas: [{ id: 'pf1', auth_user_id: UID, numero_proforma: 'PF-0001', cliente_nombre: 'Ana', total: 1000, estado: 'aprobada', fecha: '2026-12-20', created_at: '2026-12-20T10:00:00Z' }],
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
  await ctx.addInitScript(() => {
    // Simula las funciones del servidor y anota cada llamada.
    window.__LLAMADAS = []; let ya = 0, n = 0;
    window.__RPC = {
      proforma_anticipo_resumen: () => ({ certificados: [], aplicable: ya }),
      proforma_cobrar_anticipo: a => { window.__LLAMADAS.push(['uno', a]); ya += a.p.monto; return { ok: true, codigo: 'GC-' + (++n), monto: a.p.monto }; },
      proforma_cobrar_anticipo_separado: a => {
        window.__LLAMADAS.push(['separado', a]);
        const suma = a.p.partes.reduce((t, x) => t + x.monto, 0);
        if (ya + suma > 1000) return { ok: false, motivo: 'excede', total: 1000, ya_cobrado: ya };
        ya += suma; return { ok: true, codigos: a.p.partes.map(() => 'GC-' + (++n)), monto: suma, partes: a.p.partes.length };
      },
    };
    window.__TOASTS = [];
  });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/proformas.html'); await page.waitForTimeout(2500);
  await page.evaluate(() => { const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o(m, t); } catch (_) {} }; window.verDetalleProf = () => {}; });
  return { ctx, page, errs };
}
const abrir = page => page.evaluate(async () => { STATE.proformaActual = STATE.proformas?.find(x => x.id === 'pf1') || { id: 'pf1', numero_proforma: 'PF-0001', total: 1000, estado: 'aprobada' }; await N360ProfAnt.abrir(); await new Promise(r => setTimeout(r, 200)); });
const cobrarCon = (page, monto, partes) => page.evaluate(async ([monto, partes]) => {
  document.getElementById('pfa-monto').value = monto;
  if (partes) {
    const ps = N360PagoSeparado._i('pf-anticipo'); await ps.activar();
    partes.forEach((p, i) => { if (i >= ps._estado().lineas.length) ps._agregar(); });
    partes.forEach((p, i) => { const opt = [...document.getElementById('pfa-metodo').options].find(o => o.dataset.nombre === p.metodo); ps._metodo(i, { value: opt.value, selectedOptions: [opt] }); });
    await new Promise(r => setTimeout(r, 100));
    partes.forEach((p, i) => { ps._monto(i, p.monto); if (p.banco) ps._banco(i, p.banco); });
  }
  await N360ProfAnt.cobrar(); await new Promise(r => setTimeout(r, 200));
  return document.getElementById('pfa-error').textContent;
}, [monto, partes]);

(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  let { ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 });

  console.log('— Anticipo con pago separado');
  await abrir(page);
  ok(await page.evaluate(() => /cobrar con varios/.test(document.getElementById('ps-pf-anticipo-link')?.textContent || '')), 'aparece "➗ Pago separado (cobrar con varios métodos)"');
  let err = await cobrarCon(page, 500, [{ metodo: 'Efectivo', monto: 300 }, { metodo: 'Transferencia', monto: 200, banco: 'b-bac' }]);
  let ll = await page.evaluate(() => window.__LLAMADAS);
  const s1 = ll.find(x => x[0] === 'separado');
  ok(!err && s1 && s1[1].p.partes.length === 2 && s1[1].p.partes[0].monto === 300 && s1[1].p.partes[1].banco_id === 'b-bac' && s1[1].p.partes[1].metodo_pago_nombre === 'Transferencia', 'envía al servidor 2 partes (300 efectivo + 200 BAC) en UNA sola operación ' + err);
  ok(!ll.some(x => x[0] === 'uno'), 'no usa el cobro de un solo método');
  ok(await page.evaluate(() => window.__TOASTS.some(t => /2 partes/.test(t[0]))), 'avisa: "Anticipo cobrado en 2 partes"');

  console.log('— Validaciones');
  await abrir(page);
  err = await cobrarCon(page, 400, [{ metodo: 'Efectivo', monto: 100 }, { metodo: 'Tarjeta', monto: 100, banco: 'b-bac' }]);
  ok(/iguales/.test(err) && /cobrar/.test(err), 'si no cuadra lo explica (con la palabra "cobrar"): "' + err + '"');
  await abrir(page);
  err = await cobrarCon(page, 400, [{ metodo: 'Efectivo', monto: 200 }, { metodo: 'Tarjeta', monto: 200 }]);
  ok(/banco/.test(err), 'si falta el banco lo pide: "' + err + '"');
  await abrir(page);
  err = await cobrarCon(page, 600, [{ metodo: 'Efectivo', monto: 300 }, { metodo: 'Transferencia', monto: 300, banco: 'b-bac' }]);
  ok(/no puede pasar del total/.test(err), 'si pasa del total de la proforma lo explica: "' + err + '"');

  console.log('— Un solo método: igual que antes');
  await abrir(page);
  err = await cobrarCon(page, 100, null);
  ll = await page.evaluate(() => window.__LLAMADAS);
  const u = ll.filter(x => x[0] === 'uno');
  ok(!err && u.length === 1 && u[0][1].p.monto === 100 && u[0][1].p.metodo_pago_nombre === 'Efectivo', 'un solo método: usa el cobro de siempre (100 en efectivo)');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Con clics, en celular 360 px');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 360, height: 740 }));
  await abrir(page);
  await page.fill('#pfa-monto', '800');
  await page.click('#ps-pf-anticipo-link');
  await page.waitForSelector('#ps-pf-anticipo-wrap .ps-gen-fila');
  const fila = i => page.locator('#ps-pf-anticipo-wrap .ps-gen-fila').nth(i);
  await fila(0).locator('.ps-gen-monto').fill('500');
  await fila(1).locator('select').first().selectOption({ label: 'Transferencia' });
  await page.waitForTimeout(150);
  const opciones = await fila(1).locator('select').nth(1).locator('option').allTextContents();
  ok(opciones.some(o => /BAC/.test(o)) && !opciones.some(o => /USD/.test(o)), 'solo ofrece bancos en la moneda principal: ' + opciones.join(', '));
  await fila(1).locator('select').nth(1).selectOption('b-bac');
  await page.click('#ps-pf-anticipo-wrap button:has-text("Poner lo que falta")');
  const sumaTxt = await page.textContent('#ps-pf-anticipo-suma');
  ok(/800\.00 de 800\.00/.test(sumaTxt) && /Cuadra/.test(sumaTxt), 'la suma cuadra — "' + sumaTxt.trim() + '"');
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360, 'sin desborde horizontal');
  await page.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'ps-anticipo-movil.png') });
  await page.click('#pfa-ok'); await page.waitForTimeout(400);
  ll = await page.evaluate(() => window.__LLAMADAS);
  ok(ll.length === 1 && ll[0][0] === 'separado' && ll[0][1].p.partes[1].monto === 300, 'cobrado con clics: 500 efectivo + 300 BAC');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
