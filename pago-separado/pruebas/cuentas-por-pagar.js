/* Pruebas del Pago separado en CUENTAS POR PAGAR (Fase 2). Base SIMULADA (nunca toca la real).
   NODE_PATH=/opt/node22/lib/node_modules node pago-separado/pruebas/cuentas-por-pagar.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };

const cuenta = (id, num, total, extra = {}) => ({ id, auth_user_id: UID, numero: num, proveedor_id: 'pv1', proveedor_nombre: 'Distribuidora Sol', compra_id: 'c-' + id,
  monto_total: total, monto_pagado: 0, saldo_pendiente: total, estado: 'pendiente', tipo_credito: 'simple', fecha_emision: '2026-12-01', fecha_vencimiento: '2026-12-31', created_at: '2026-12-01T10:00:00Z', ...extra });
const semilla = () => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Ferretería Prueba', moneda: 'NIO', pais: 'NI', onboarding_completado: true }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  tutoriales_vistos: [{ auth_user_id: UID, modulo_key: 'cuentas-por-pagar' }, { auth_user_id: UID, modulo_key: 'cuentas_por_pagar' }],
  metodos_pago: [
    { id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 },
    { id: 'm-tr', auth_user_id: UID, nombre: 'Transferencia', activo: true, orden: 2 },
    { id: 'm-tj', auth_user_id: UID, nombre: 'Tarjeta', activo: true, orden: 3 }],
  bancos: [{ id: 'b-bac', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, saldo_inicial: 50000, created_at: '2026-01-01' },
    { id: 'b-usd', auth_user_id: UID, nombre: 'Lafise USD', moneda: 'USD', activo: true, saldo_inicial: 5000, created_at: '2026-01-02' }],
  proveedores: [{ id: 'pv1', auth_user_id: UID, nombre: 'Distribuidora Sol', activo: true }],
  compras: [{ id: 'c-k1', auth_user_id: UID, estado: 'credito' }, { id: 'c-k2', auth_user_id: UID, estado: 'credito' }, { id: 'c-k3', auth_user_id: UID, estado: 'credito' }],
  cuentas_por_pagar: [cuenta('k1', 'CXP-0001', 1000), cuenta('k2', 'CXP-0002', 2000), cuenta('k3', 'CXP-0003', 900)],
  cuentas_por_pagar_pagos: [], cuentas_por_pagar_cuotas: [], retenciones_ir: [],
  movimientos_financieros: [{ id: 'm0', auth_user_id: UID, tipo_flujo: 'INGRESO', monto: 20000, saldo_resultante: 20000, estado: 'completado', created_at: '2026-12-01T10:00:00Z' }],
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
  await page.goto(base + '/cuentas-por-pagar.html'); await page.waitForTimeout(2500);
  await page.evaluate(() => { const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o(m, t); } catch (_) {} }; });
  return { ctx, page, errs };
}
const DB = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB') || '{}'));
const egresos = (db, id) => (db.movimientos_financieros || []).filter(m => m.referencia_tipo === 'cuenta_por_pagar' && m.referencia_id === id && m.tipo_flujo === 'EGRESO');
const cxp = (db, id) => db.cuentas_por_pagar.find(c => c.id === id);

// Abre "Pagar" de una cuenta, pone el monto y (si se pide) llena el pago separado.
const pagar = (page, id, monto, partes, ret) => page.evaluate(async ([id, monto, partes, ret]) => {
  await loadCuentasCxP(); abrirPagarDesdeTabla(id); await new Promise(r => setTimeout(r, 300));
  const m = document.getElementById('pg-monto'); m.value = monto; m.dispatchEvent(new Event('input', { bubbles: true }));
  if (ret) { const c = document.getElementById('pg-ret-chk'); c.checked = true; onCambioRetencionCxP(); const p = document.getElementById('pg-ret-pct'); p.value = ret; p.dispatchEvent(new Event('input', { bubbles: true })); }
  if (partes) {
    const ps = N360PagoSeparado._i('cxp-pg'); await ps.activar();
    partes.forEach((p, i) => { if (i >= ps._estado().lineas.length) ps._agregar(); });
    partes.forEach((p, i) => { const opt = [...document.getElementById('pg-metodo').options].find(o => o.dataset.nombre === p.metodo); ps._metodo(i, { value: opt.value, selectedOptions: [opt] }); });
    await new Promise(r => setTimeout(r, 100));
    partes.forEach((p, i) => { ps._monto(i, p.monto); if (p.banco) ps._banco(i, p.banco); });
  }
  await confirmarPagoCxP(); await new Promise(r => setTimeout(r, 400));
  return document.getElementById('pg-error').textContent;
}, [id, monto, partes, ret]);

(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();

  console.log('— Abono a proveedor con pago separado');
  let { ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 });
  let err = await pagar(page, 'k1', 600, [{ metodo: 'Efectivo', monto: 250 }, { metodo: 'Transferencia', monto: 350, banco: 'b-bac' }]);
  ok(await page.evaluate(() => !!document.getElementById('ps-cxp-pg-link')), 'aparece "➗ Pago separado" al pagar una cuenta');
  let db = await DB(page);
  let eg = egresos(db, 'k1');
  ok(!err && eg.length === 2 && eg[0].monto === 250 && eg[1].monto === 350, 'dos salidas de Caja: 250 en efectivo y 350 por transferencia ' + err);
  ok(eg[1] && eg[1].banco_id === 'b-bac' && eg[1].metodo_pago_nombre === 'Transferencia' && eg[0].banco_id == null && eg[0].metodo_pago_nombre === 'Efectivo', 'cada parte con su método y su banco');
  ok(cxp(db, 'k1').saldo_pendiente === 400 && cxp(db, 'k1').monto_pagado === 600, 'la deuda baja 600 (queda 400)');
  let pg = db.cuentas_por_pagar_pagos.slice(-1)[0];
  ok(pg && pg.monto === 600 && pg.metodo_pago_nombre === 'Pago separado (Efectivo + Transferencia)' && pg.metodo_pago_id == null && /Pago separado:/.test(pg.observaciones || ''), 'el historial de pagos dice "Pago separado (Efectivo + Transferencia)" con el detalle');
  ok(eg.every(m => m.concepto.includes(pg.comprobante_numero)), 'cada parte lleva el número del comprobante (para ubicarlas)');
  // La regla de la base (cxp_pago_anular_desde_caja) reconoce las partes por este formato exacto.
  ok(eg.every(m => { const r = / · (PAG-[^ ]+) · parte [0-9]+ de [0-9]+/.exec(m.concepto); return r && r[1] === pg.comprobante_numero; }), 'el concepto de cada parte tiene el formato que reconoce la base al anular desde Caja');
  ok(await page.evaluate(() => window.__TOASTS.some(t => /2 partes/.test(t[0]))), 'avisa: "salió de Caja en 2 partes"');

  console.log('— Un solo método: igual que antes');
  err = await pagar(page, 'k1', 100, null);
  db = await DB(page); eg = egresos(db, 'k1');
  ok(!err && eg.length === 3 && eg[2].monto === 100 && !/parte/.test(eg[2].concepto) && db.cuentas_por_pagar_pagos.slice(-1)[0].metodo_pago_nombre === 'Efectivo', 'un solo método: 1 salida de 100, todo como antes');

  console.log('— Errores que no guardan nada');
  const nPagos = db.cuentas_por_pagar_pagos.length, nMov = db.movimientos_financieros.length;
  err = await pagar(page, 'k2', 500, [{ metodo: 'Efectivo', monto: 100 }, { metodo: 'Tarjeta', monto: 100, banco: 'b-bac' }]);
  ok(/iguales/.test(err), 'si las partes no suman el monto, lo explica: "' + err + '"');
  err = await pagar(page, 'k2', 500, [{ metodo: 'Efectivo', monto: 300 }, { metodo: 'Tarjeta', monto: 200, banco: 'b-usd' }]);
  ok(/moneda principal/.test(err), 'banco en otra moneda: no se permite (se explica)');
  err = await pagar(page, 'k2', 500, [{ metodo: 'Efectivo', monto: 300 }, { metodo: 'Tarjeta', monto: 200 }]);
  ok(/banco/i.test(err), 'si falta el banco de la tarjeta, lo pide: "' + err + '"');
  db = await DB(page);
  ok(db.cuentas_por_pagar_pagos.length === nPagos && db.movimientos_financieros.length === nMov && cxp(db, 'k2').saldo_pendiente === 2000, 'en esos casos no se guardó nada y la deuda sigue igual');

  console.log('— Retención de IR: las partes suman el neto');
  err = await pagar(page, 'k2', 1000, [{ metodo: 'Efectivo', monto: 480 }, { metodo: 'Transferencia', monto: 500, banco: 'b-bac' }], 2);
  db = await DB(page); eg = egresos(db, 'k2');
  ok(!err && eg.length === 2 && eg[0].monto + eg[1].monto === 980, 'con 2% de retención salen 980 de Caja en 2 partes ' + err);
  ok(cxp(db, 'k2').saldo_pendiente === 1000, 'la deuda baja el monto completo (1,000)');
  ok(db.retenciones_ir.length === 1 && db.retenciones_ir[0].monto === 20, 'la retención (20) queda para Impuestos igual que siempre');

  console.log('— Falla a mitad: no queda nada a medias');
  await page.evaluate(() => {
    const orig = CajaAPI.registrarMovimiento.bind(CajaAPI);   // la 2ª parte falla (p. ej. se cae el internet)
    CajaAPI.registrarMovimiento = async p => /parte 2/.test(p.concepto || '') ? { ok: false, error: 'falla simulada' } : orig(p);
  });
  err = await pagar(page, 'k3', 900, [{ metodo: 'Efectivo', monto: 400 }, { metodo: 'Transferencia', monto: 500, banco: 'b-bac' }]);
  db = await DB(page); eg = egresos(db, 'k3');
  ok(eg.length === 1 && eg[0].estado === 'anulado' && /revirtió/.test(eg[0].anulado_motivo || ''), 'la parte que sí entró se anula');
  ok(cxp(db, 'k3').saldo_pendiente === 900 && cxp(db, 'k3').monto_pagado === 0 && !db.cuentas_por_pagar_pagos.some(p => p.cuenta_id === 'k3'), 'la deuda queda igual y no hay pago en el historial');
  ok(/no quedó nada a medias/.test(err), 'lo explica claro: "' + err.slice(0, 120) + '…"');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Con clics, en computadora y celular');
  for (const vp of [{ width: 1280, height: 860, n: 'computadora' }, { width: 360, height: 740, n: 'celular 360 px' }]) {
    ({ ctx, page, errs } = await pagina(browser, base, { width: vp.width, height: vp.height }));
    await page.evaluate(async () => { await loadCuentasCxP(); abrirPagarDesdeTabla('k1'); });
    await page.waitForTimeout(300);
    await page.fill('#pg-monto', '1000');
    await page.click('#ps-cxp-pg-link');
    await page.waitForSelector('#ps-cxp-pg-wrap .ps-gen-fila');
    ok(await page.evaluate(() => document.getElementById('pg-wrap-banco').style.display === 'none'), `${vp.n}: al separar se esconde el banco único`);
    const fila = n => page.locator('#ps-cxp-pg-wrap .ps-gen-fila').nth(n);
    await fila(0).locator('.ps-gen-monto').fill('300');
    await fila(1).locator('select').first().selectOption({ label: 'Tarjeta' });
    await page.waitForTimeout(150);
    await fila(1).locator('select').nth(1).selectOption('b-bac');
    await page.click('#ps-cxp-pg-wrap button:has-text("Poner lo que falta")');
    await page.waitForTimeout(150);
    const sumaTxt = await page.textContent('#ps-cxp-pg-suma');
    ok(/1,?000\.00 de 1,?000\.00/.test(sumaTxt) && /Cuadra/.test(sumaTxt), `${vp.n}: la suma cuadra — "${sumaTxt.trim()}"`);
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
    ok(ancho <= vp.width, `${vp.n}: sin desborde horizontal (${ancho})`);
    if (vp.width < 400) await page.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'ps-cxp-movil.png') });
    await page.click('#btn-confirmar-pago-cxp'); await page.waitForTimeout(700);
    const db2 = await DB(page); const e2 = egresos(db2, 'k1');
    ok(e2.length === 2 && e2[0].monto === 300 && e2[1].monto === 700 && cxp(db2, 'k1').estado === 'pagado', `${vp.n}: cuenta pagada completa con 300 efectivo + 700 tarjeta`);
    ok(errs.length === 0, `${vp.n}: sin errores de JS ` + errs.join(' | '));
    await ctx.close();
  }

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
