/* Pruebas del Pago separado en COMPRAS (Fase 1). Base SIMULADA (nunca toca la real).
   NODE_PATH=/opt/node22/lib/node_modules node pago-separado/pruebas/compras.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };

const semilla = () => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Ferretería Prueba', moneda: 'NIO', pais: 'NI', onboarding_completado: true }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  tutoriales_vistos: [{ auth_user_id: UID, modulo_key: 'compras' }],
  metodos_pago: [
    { id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 },
    { id: 'm-tr', auth_user_id: UID, nombre: 'Transferencia', activo: true, orden: 2 },
    { id: 'm-tj', auth_user_id: UID, nombre: 'Tarjeta', activo: true, orden: 3 }],
  bancos: [{ id: 'b-bac', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, saldo_inicial: 50000, created_at: '2026-01-01' },
    { id: 'b-usd', auth_user_id: UID, nombre: 'Lafise USD', moneda: 'USD', activo: true, saldo_inicial: 5000, created_at: '2026-01-02' }],
  productos: [{ id: 'p1', auth_user_id: UID, nombre: 'Martillo', tipo: 'producto', costo: 100, precio: 150, stock_actual: 5, activo: true }],
  proveedores: [], compras: [], detalle_compras: [], cuentas_por_pagar: [],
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
  await ctx.addInitScript(() => {
    let n = 0;
    window.__RPC = { siguiente_numero_compra: () => 'C-' + String(++n).padStart(6, '0'), incrementar_stock_producto: a => [{ id: a.p_producto_id, stock_actual: 5 + a.p_cantidad }] };
    window.__TOASTS = [];
  });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/compras.html'); await page.waitForTimeout(2500);
  await page.evaluate(() => { const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o(m, t); } catch (_) {} }; window.AvisoEfectivo = null; });
  return { ctx, page, errs };
}
const LOG = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__LOG') || '[]'));
const DB = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB') || '{}'));
const egresos = (db, compraId) => (db.movimientos_financieros || []).filter(m => m.referencia_tipo === 'compra' && m.referencia_id === compraId && m.tipo_flujo === 'EGRESO');

(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();

  console.log('— Compra con productos (pago separado)');
  let { ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 });
  const compraNueva = async (cant, separado) => page.evaluate(async ([cant, separado]) => {
    abrirNuevaCompra(); await new Promise(r => setTimeout(r, 300));
    agregarProductoAlCarrito('p1'); STATE.carrito[0].cantidad = cant; recalcularLinea(STATE.carrito[0]);
    document.getElementById('nc-estado').value = 'completada'; toggleOrigenCajaCompra();
    if (separado) {
      const ps = N360PagoSeparado._i('compra-nc'); await ps.activar();
      separado.forEach((p, i) => { if (i >= ps._estado().lineas.length) ps._agregar(); });
      await new Promise(r => setTimeout(r, 100));
      separado.forEach((p, i) => { const s = document.querySelectorAll('#ps-compra-nc-wrap .ps-gen-fila select')[0]; });
      const st = ps._estado();
      separado.forEach((p, i) => {
        const opt = [...document.getElementById('nc-metodo-pago').options].find(o => o.dataset.nombre === p.metodo);
        const fake = { value: opt.value, selectedOptions: [opt] }; ps._metodo(i, fake);
      });
      await new Promise(r => setTimeout(r, 100));
      separado.forEach((p, i) => { ps._monto(i, p.monto); if (p.banco) ps._banco(i, p.banco); });
    }
    await guardarCompra(); await new Promise(r => setTimeout(r, 400));
    return STATE.compras;
  }, [cant, separado]);
  await compraNueva(10, [{ metodo: 'Efectivo', monto: 400 }, { metodo: 'Transferencia', monto: 600, banco: 'b-bac' }]);
  ok(await page.evaluate(() => !!document.getElementById('ps-compra-nc-link')), 'aparece "➗ Pago separado" en la compra nueva');
  let db = await DB(page);
  let c1 = (db.compras || []).slice(-1)[0];
  ok(c1 && c1.metodo_pago_nombre === 'Pago separado (Efectivo + Transferencia)' && c1.metodo_pago_id == null, 'la compra guarda "Pago separado (Efectivo + Transferencia)"');
  let eg = egresos(db, c1 && c1.id);
  ok(eg.length === 2 && eg[0].monto === 400 && eg[1].monto === 600, 'dos salidas de Caja: 400 en efectivo y 600 por transferencia');
  ok(eg[1] && eg[1].banco_id === 'b-bac' && eg[1].metodo_pago_nombre === 'Transferencia' && eg[0].banco_id == null, 'cada parte con su método y banco');
  ok(eg[1] && Math.abs(eg[1].saldo_resultante - (20000 - 1000)) < 0.01, 'saldo de Caja encadenado (20,000 − 1,000)');
  ok(c1 && !c1.movimiento_caja_id, 'la compra NO se liga a una sola parte (Contabilidad toma todas sus partes por la referencia)');

  // Un solo método: igual que antes
  await compraNueva(2, null);
  db = await DB(page); const c2 = db.compras.slice(-1)[0]; const eg2 = egresos(db, c2.id);
  ok(c2.metodo_pago_nombre === 'Efectivo' && eg2.length === 1 && eg2[0].monto === 200 && !/parte/.test(eg2[0].concepto), 'con un solo método todo queda igual que antes (1 salida de 200)');

  // No cuadra
  const antes = (await DB(page)).compras.length;
  await compraNueva(3, [{ metodo: 'Efectivo', monto: 100 }, { metodo: 'Tarjeta', monto: 100, banco: 'b-bac' }]);
  db = await DB(page);
  ok(db.compras.length === antes && (await page.evaluate(() => window.__TOASTS.slice(-1)[0][0])).includes('deben ser iguales'), 'si las partes no suman el total, no guarda nada y lo explica');
  // Banco en otra moneda
  await compraNueva(3, [{ metodo: 'Efectivo', monto: 100 }, { metodo: 'Tarjeta', monto: 200, banco: 'b-usd' }]);
  db = await DB(page);
  ok(db.compras.length === antes && /moneda principal/.test(await page.evaluate(() => window.__TOASTS.slice(-1)[0][0])), 'banco en otra moneda: no se permite en pago separado (se explica)');
  // Falta el banco
  await compraNueva(3, [{ metodo: 'Efectivo', monto: 100 }, { metodo: 'Tarjeta', monto: 200 }]);
  ok((await DB(page)).compras.length === antes && /banco/.test(await page.evaluate(() => window.__TOASTS.slice(-1)[0][0])), 'si falta elegir el banco de la tarjeta, lo pide');

  // Falla a mitad: la segunda parte no entra → se revierte la primera
  await page.evaluate(() => {
    const orig = sbClient.from.bind(sbClient); let n = 0;
    sbClient.from = t => { const b = orig(t); if (t !== 'movimientos_financieros') return b; const ins = b.insert.bind(b);
      b.insert = d => { if (d && d.tipo_movimiento === 'COMPRA' && /parte 2/.test(d.concepto || '')) { return { select: () => ({ single: async () => ({ data: null, error: { message: 'falla simulada' } }) }) }; } return ins(d); }; return b; };
  });
  await compraNueva(4, [{ metodo: 'Efectivo', monto: 150 }, { metodo: 'Transferencia', monto: 250, banco: 'b-bac' }]);
  db = await DB(page); const c3 = db.compras.slice(-1)[0]; const eg3 = egresos(db, c3.id);
  ok(eg3.length === 1 && eg3[0].estado === 'anulado' && /revirtió/.test(eg3[0].anulado_motivo || ''), 'si una parte falla, la que ya entró se anula (no queda pagado a medias)');
  ok(await page.evaluate(() => window.__TOASTS.some(t => /no quedó nada a medias/.test(t[0]))), 'avisa claramente qué pasó');
  await ctx.close();

  console.log('— Anular compra con pago separado');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 }));
  await compraNueva(10, [{ metodo: 'Efectivo', monto: 300 }, { metodo: 'Tarjeta', monto: 700, banco: 'b-bac' }]);
  db = await DB(page); const ca = db.compras.slice(-1)[0];
  const tAn = await page.evaluate(async id => { await loadCompras(); compraToAnular = id; await anularCompra(); await new Promise(r => setTimeout(r, 300)); return [STATE.compras.length, window.__TOASTS.slice(-2)]; }, ca.id);
  db = await DB(page); const ega = egresos(db, ca.id);
  ok(ega.length === 2 && ega.every(m => m.estado === 'anulado'), 'anular la compra anula sus 2 partes en Caja');

  console.log('— Completar compra pendiente con pago separado');
  await page.evaluate(async () => {
    abrirNuevaCompra(); await new Promise(r => setTimeout(r, 300));
    agregarProductoAlCarrito('p1'); STATE.carrito[0].cantidad = 5; recalcularLinea(STATE.carrito[0]);
    document.getElementById('nc-estado').value = 'pendiente'; toggleOrigenCajaCompra();
  });
  ok(await page.evaluate(() => document.getElementById('ps-compra-nc-zona').style.display === 'none'), 'en compra pendiente (no se paga hoy) no se ofrece pago separado');
  await page.evaluate(async () => { await guardarCompra(); await new Promise(r => setTimeout(r, 300)); await loadCompras(); });
  db = await DB(page); const cp = db.compras.slice(-1)[0];
  ok(cp.estado === 'pendiente' && egresos(db, cp.id).length === 0, 'la compra pendiente no toca Caja');
  await page.evaluate(async id => {
    abrirCompletarCompra(id); await new Promise(r => setTimeout(r, 200));
    const ps = N360PagoSeparado._i('compra-cc'); await ps.activar(); await new Promise(r => setTimeout(r, 100));
    ps._monto(0, 200); const opt = [...document.getElementById('cc-metodo-pago').options].find(o => o.dataset.nombre === 'Transferencia');
    ps._metodo(1, { value: opt.value, selectedOptions: [opt] }); await new Promise(r => setTimeout(r, 100)); ps._monto(1, 300); ps._banco(1, 'b-bac');
    await completarCompra(); await new Promise(r => setTimeout(r, 300));
  }, cp.id);
  db = await DB(page); const cp2 = db.compras.find(x => x.id === cp.id); const egp = egresos(db, cp.id);
  ok(cp2.estado === 'completada' && /Pago separado/.test(cp2.metodo_pago_nombre) && egp.length === 2 && egp.reduce((a, m) => a + m.monto, 0) === 500, 'completar compra pendiente: 2 partes que suman 500');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Compra directa (con clics) y retención de IR');
  for (const vp of [{ width: 1280, height: 860, n: 'computadora' }, { width: 360, height: 740, n: 'celular 360 px' }]) {
    ({ ctx, page, errs } = await pagina(browser, base, { width: vp.width, height: vp.height }));
    await page.evaluate(() => abrirCompraDirecta()); await page.waitForTimeout(300);
    await page.fill('#cd-concepto', 'Pintura para el local');
    await page.fill('#cd-monto', '1000');
    await page.evaluate(() => { const c = document.getElementById('cd-ret-chk'); if (c) { c.checked = true; c.dispatchEvent(new Event('change')); } const p = document.getElementById('cd-ret-pct'); if (p) { p.value = '2'; p.dispatchEvent(new Event('input')); } });
    await page.click('#ps-compra-cd-link');
    await page.waitForSelector('#ps-compra-cd-wrap .ps-gen-fila');
    const filas = await page.$$('#ps-compra-cd-wrap .ps-gen-fila');
    ok(filas.length === 2, `${vp.n}: se abren 2 partes para llenar`);
    await page.locator('#ps-compra-cd-wrap .ps-gen-fila').nth(0).locator('.ps-gen-monto').fill('480');
    await page.locator('#ps-compra-cd-wrap .ps-gen-fila').nth(1).locator('select').first().selectOption({ label: 'Transferencia' });
    await page.waitForTimeout(150);
    await page.locator('#ps-compra-cd-wrap .ps-gen-fila').nth(1).locator('select').nth(1).selectOption('b-bac');
    await page.click('#ps-compra-cd-wrap button:has-text("Poner lo que falta")');
    await page.waitForTimeout(150);
    const sumaTxt = await page.textContent('#ps-compra-cd-suma');
    ok(/980\.00 de 980\.00/.test(sumaTxt) && /Cuadra/.test(sumaTxt), `${vp.n}: con retención del 2% las partes deben sumar 980 (neto que sale de Caja) — "${sumaTxt.trim()}"`);
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
    ok(ancho <= vp.width, `${vp.n}: sin desborde horizontal (${ancho})`);
    if (vp.width < 400) await page.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'ps-compra-directa-movil.png') });
    await page.click('#cd-btn-guardar'); await page.waitForTimeout(600);
    db = await DB(page); const cd = db.compras.slice(-1)[0]; const egd = cd ? egresos(db, cd.id) : [];
    ok(cd && egd.length === 2 && egd[0].monto === 480 && egd[1].monto === 500 && egd[1].banco_id === 'b-bac', `${vp.n}: compra directa guardada con 2 salidas (480 efectivo + 500 BAC)`);
    ok(cd && cd.retencion_ir_monto === 20, `${vp.n}: la retención de IR (20) se registra igual que siempre`);
    ok(errs.length === 0, `${vp.n}: sin errores de JS ` + errs.join(' | '));
    await ctx.close();
  }

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
