/* Pruebas del Pago separado en SALARIOS (Fase 4b). Base SIMULADA (nunca toca la real).
   NODE_PATH=/opt/node22/lib/node_modules node pago-separado/pruebas/salarios.js */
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
  tutoriales_vistos: [{ auth_user_id: UID, modulo_key: 'salarios' }],
  metodos_pago: [
    { id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 },
    { id: 'm-tr', auth_user_id: UID, nombre: 'Transferencia', activo: true, orden: 2 },
    { id: 'm-tj', auth_user_id: UID, nombre: 'Tarjeta', activo: true, orden: 3 }],
  bancos: [{ id: 'b-bac', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, created_at: '2026-01-01' },
    { id: 'b-usd', auth_user_id: UID, nombre: 'Lafise USD', moneda: 'USD', activo: true, created_at: '2026-01-02' }],
  empleados: [{ id: 'e1', auth_user_id: UID, nombre: 'María López', cargo: 'Cajera', salario: 9000, tipo_salario: 'mensual', estado: 'activo', fecha_ingreso: '2024-01-15' }],
  empleados_pagos: [], empleados_adelantos: [], empleados_liquidaciones: [], nomina_conceptos: [], freelancers: [],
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
  await ctx.addInitScript(() => { window.__RPC = {}; window.__TOASTS = []; });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/salarios.html'); await page.waitForTimeout(2500);
  await page.evaluate(() => { const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o(m, t); } catch (_) {} }; window.mostrarComprobanteSal = () => {}; window.confirm = () => true; });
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

  console.log('— Pago de salario con pago separado');
  const pagar = partes => page.evaluate(async ([partes, src]) => {
    const llenar = eval('(' + src + ')');
    await abrirPagarDesdeTabla('e1'); await new Promise(r => setTimeout(r, 300));
    if (partes) await llenar('sal-pg-sal', 'pg-sal-metodo', partes);
    await confirmarPagoSal(); await new Promise(r => setTimeout(r, 400));
    return document.getElementById('pg-sal-error').textContent;
  }, [partes, llenarSrc]);
  let err = await pagar([{ metodo: 'Efectivo', monto: 4000 }, { metodo: 'Transferencia', monto: 5000, banco: 'b-bac' }]);
  let db = await DB(page); let pg = (db.empleados_pagos || []).slice(-1)[0]; let eg = pg ? movs(db, 'salario', pg.id) : [];
  ok(!err && pg && pg.total_pagado === 9000 && pg.metodo_pago_nombre === 'Pago separado (Efectivo + Transferencia)' && /Pago separado:/.test(pg.observaciones || ''), 'el pago guarda "Pago separado (Efectivo + Transferencia)" ' + err);
  ok(eg.length === 2 && eg[0].monto === 4000 && eg[1].monto === 5000 && eg[1].banco_id === 'b-bac' && eg.every(m => m.tipo_movimiento === 'PAGO_SALARIO'), 'dos salidas de Caja (4,000 efectivo + 5,000 BAC), tipo PAGO_SALARIO');
  ok(await page.evaluate(() => window.__TOASTS.some(t => /2 partes/.test(t[0]))), 'avisa: "salió de Caja en 2 partes"');

  err = await pagar(null);
  db = await DB(page); pg = db.empleados_pagos.slice(-1)[0]; eg = movs(db, 'salario', pg.id);
  ok(!err && eg.length === 1 && eg[0].monto === 9000 && !/parte/.test(eg[0].concepto), 'un solo método: 1 salida de 9,000, igual que antes');

  const nP = (await DB(page)).empleados_pagos.length;
  err = await pagar([{ metodo: 'Efectivo', monto: 100 }, { metodo: 'Tarjeta', monto: 100, banco: 'b-bac' }]);
  ok(/iguales/.test(err) && (await DB(page)).empleados_pagos.length === nP, 'si no cuadra, no guarda nada y lo explica');
  err = await pagar([{ metodo: 'Efectivo', monto: 4000 }, { metodo: 'Tarjeta', monto: 5000, banco: 'b-usd' }]);
  ok(/moneda principal/.test(err) && (await DB(page)).empleados_pagos.length === nP, 'banco en otra moneda: no se permite');

  console.log('— Falla a mitad');
  await page.evaluate(() => {
    const reg = N360PagoSeparado.registrar;
    N360PagoSeparado.registrar = (sb, d) => reg({ from: t => { const b = sb.from(t); if (t !== 'movimientos_financieros') return b; const ins = b.insert.bind(b);
      b.insert = x => (x && /parte 2/.test(x.concepto || '')) ? { select: () => ({ single: async () => ({ data: null, error: { message: 'falla simulada' } }) }) } : ins(x); return b; } }, d);
  });
  err = await pagar([{ metodo: 'Efectivo', monto: 4000 }, { metodo: 'Transferencia', monto: 5000, banco: 'b-bac' }]);
  db = await DB(page);
  const ultimoMov = db.movimientos_financieros.slice(-1)[0];
  ok(/NO se guardó/.test(err) && ultimoMov.estado === 'anulado' && /revirtió/.test(ultimoMov.anulado_motivo || ''), 'la parte que entró se anula y el pago NO queda guardado: "' + err.slice(0, 80) + '…"');
  ok(!db.empleados_pagos.some(p => p.estado === 'pagado' && !movs(db, 'salario', p.id).some(m => m.estado === 'completado')), 'no queda ningún pago "pagado" sin su dinero en Caja');
  await ctx.close();

  console.log('— Adelanto y liquidación');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 }));
  err = await page.evaluate(async src => {
    const llenar = eval('(' + src + ')');
    STATE.empleadoActual = STATE.empleados.find(e => e.id === 'e1');
    abrirAdelanto ? await abrirAdelanto('e1') : null; await new Promise(r => setTimeout(r, 200));
    document.getElementById('adel-monto').value = 1500;
    await llenar('sal-adel', 'adel-metodo', [{ metodo: 'Efectivo', monto: 500 }, { metodo: 'Transferencia', monto: 1000, banco: 'b-bac' }]);
    await guardarAdelanto(); await new Promise(r => setTimeout(r, 300));
    return document.getElementById('adel-error').textContent;
  }, llenarSrc).catch(e => 'EXC ' + e.message);
  db = await DB(page); const ad = (db.empleados_adelantos || []).slice(-1)[0]; eg = ad ? movs(db, 'empleado', ad.id) : [];
  ok(!err && ad && ad.metodo_pago_nombre === 'Pago separado (Efectivo + Transferencia)' && eg.length === 2 && eg[1].monto === 1000, 'adelanto de 1,500 en 2 partes ' + err);

  err = await page.evaluate(async src => {
    const llenar = eval('(' + src + ')');
    await abrirLiquidar('e1'); await new Promise(r => setTimeout(r, 300));
    const t = LIQ_EMPLEADO_ACTUAL._calculo.total; const a = Math.round(t * 0.4 * 100) / 100;
    await llenar('sal-liq', 'liq-metodo', [{ metodo: 'Efectivo', monto: a }, { metodo: 'Transferencia', monto: Math.round((t - a) * 100) / 100, banco: 'b-bac' }]);
    await confirmarLiquidacion(); await new Promise(r => setTimeout(r, 300));
    return document.getElementById('liq-error').textContent;
  }, llenarSrc);
  db = await DB(page); const lq = (db.empleados_liquidaciones || []).slice(-1)[0]; eg = lq ? movs(db, 'salario', lq.id) : [];
  ok(!err && lq && /Pago separado/.test(lq.metodo_pago_nombre) && eg.length === 2 && Math.abs(eg[0].monto + eg[1].monto - lq.total_pagado) < 0.01, 'liquidación en 2 partes que suman el total ' + err);
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Con clics, en celular 360 px');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 360, height: 740 }));
  await page.evaluate(() => abrirPagarDesdeTabla('e1')); await page.waitForTimeout(400);
  await page.click('#ps-sal-pg-sal-link');
  await page.waitForSelector('#ps-sal-pg-sal-wrap .ps-gen-fila');
  const fila = i => page.locator('#ps-sal-pg-sal-wrap .ps-gen-fila').nth(i);
  await fila(0).locator('.ps-gen-monto').fill('3000');
  await fila(1).locator('select').first().selectOption({ label: 'Transferencia' });
  await page.waitForTimeout(150);
  await fila(1).locator('select').nth(1).selectOption('b-bac');
  await page.click('#ps-sal-pg-sal-wrap button:has-text("Poner lo que falta")');
  const sumaTxt = await page.textContent('#ps-sal-pg-sal-suma');
  ok(/9,?000\.00 de 9,?000\.00/.test(sumaTxt) && /Cuadra/.test(sumaTxt), 'la suma cuadra — "' + sumaTxt.trim() + '"');
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360, 'sin desborde horizontal');
  await page.locator('#ps-sal-pg-sal-zona').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'ps-salario-movil.png') });
  await page.click('#btn-confirmar-pago-sal'); await page.waitForTimeout(700);
  db = await DB(page); pg = (db.empleados_pagos || []).slice(-1)[0]; eg = pg ? movs(db, 'salario', pg.id) : [];
  ok(eg.length === 2 && eg[0].monto === 3000 && eg[1].monto === 6000, 'pagado con clics: 3,000 efectivo + 6,000 BAC');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
