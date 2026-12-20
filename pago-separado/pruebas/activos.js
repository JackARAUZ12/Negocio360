/* Pruebas del Pago separado en ACTIVOS (Fase 4b). Base SIMULADA (nunca toca la real).
   NODE_PATH=/opt/node22/lib/node_modules node pago-separado/pruebas/activos.js */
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
  tutoriales_vistos: [{ auth_user_id: UID, modulo_key: 'activos' }],
  metodos_pago: [
    { id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 },
    { id: 'm-tr', auth_user_id: UID, nombre: 'Transferencia', activo: true, orden: 2 },
    { id: 'm-tj', auth_user_id: UID, nombre: 'Tarjeta', activo: true, orden: 3 }],
  bancos: [{ id: 'b-bac', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, saldo_inicial: 50000, saldo_actual: 50000, created_at: '2026-01-01' },
    { id: 'b-usd', auth_user_id: UID, nombre: 'Lafise USD', moneda: 'USD', activo: true, created_at: '2026-01-02' }],
  activos_fijos: [{ id: 'a1', auth_user_id: UID, numero: 'AF-0001', nombre: 'Laptop vieja', categoria: 'equipo_computo', fecha_adquisicion: '2024-01-01', costo_adquisicion: 20000, vida_util_anos: 2, valor_residual: 0, estado: 'activo' }],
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
  await ctx.addInitScript(() => { window.__RPC = { siguiente_numero_activo: () => 'AF-0099' }; window.__TOASTS = []; });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/activos.html'); await page.waitForTimeout(2500);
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
  const egresos = db => (db.movimientos_financieros || []).filter(m => /Compra de activo fijo/.test(m.concepto || ''));

  console.log('— Comprar un activo con pago separado');
  const comprar = (costo, partes) => page.evaluate(async ([costo, partes, src]) => {
    const llenar = eval('(' + src + ')');
    abrirNuevoActivo(); await new Promise(r => setTimeout(r, 300));
    document.getElementById('na-nombre').value = 'Impresora ' + costo;
    document.getElementById('na-costo').value = costo;
    if (partes) await llenar('act-na', 'na-metodo', partes);
    await guardarNuevoActivo(); await new Promise(r => setTimeout(r, 400));
    return document.getElementById('na-error').textContent;
  }, [costo, partes, llenarSrc]);
  let err = await comprar(12000, [{ metodo: 'Efectivo', monto: 2000 }, { metodo: 'Transferencia', monto: 10000, banco: 'b-bac' }]);
  let db = await DB(page); let act = (db.activos_fijos || []).slice(-1)[0] || {}; let eg = egresos(db);
  ok(!err && act.nombre === 'Impresora 12000' && eg.length === 2 && eg[0].monto === 2000 && eg[1].monto === 10000 && eg[1].banco_id === 'b-bac', 'activo de 12,000 pagado en 2 partes (2,000 efectivo + 10,000 BAC) ' + err);
  ok(act.movimiento_compra_id === eg[0].id && eg.every(m => m.tipo_movimiento === 'OTRO_EGRESO'), 'el activo queda ligado a su primera parte; tipo igual que siempre');
  err = await comprar(3000, null);
  db = await DB(page); eg = egresos(db);
  ok(!err && eg.length === 3 && eg[2].monto === 3000 && !/parte/.test(eg[2].concepto), 'un solo método: 1 salida, igual que antes');
  const n = db.activos_fijos.length;
  err = await comprar(5000, [{ metodo: 'Efectivo', monto: 1000 }, { metodo: 'Tarjeta', monto: 1000, banco: 'b-bac' }]);
  ok(/iguales/.test(err) && (await DB(page)).activos_fijos.length === n, 'si no cuadra, no guarda nada');

  console.log('— Vender un activo (entra dinero) con pago separado');
  err = await page.evaluate(async src => {
    const llenar = eval('(' + src + ')');
    abrirBajaActivo('a1'); await new Promise(r => setTimeout(r, 300));
    document.getElementById('ba-valor-venta').value = 8000;
    await llenar('act-ba', 'ba-metodo', [{ metodo: 'Efectivo', monto: 3000 }, { metodo: 'Transferencia', monto: 5000, banco: 'b-bac' }]);
    await confirmarBajaActivo(); await new Promise(r => setTimeout(r, 400));
    return document.getElementById('ba-error').textContent;
  }, llenarSrc);
  db = await DB(page); const a1 = db.activos_fijos.find(a => a.id === 'a1');
  const ing = db.movimientos_financieros.filter(m => /Venta de activo fijo/.test(m.concepto || ''));
  ok(!err && a1.estado === 'baja' && ing.length === 2 && ing.every(m => m.tipo_flujo === 'INGRESO') && ing[1].monto === 5000 && a1.movimiento_venta_id === ing[0].id, 'venta de 8,000: 2 entradas a Caja (3,000 + 5,000 BAC) ' + err);
  ok(await page.evaluate(() => /cobrar con varios/.test(document.getElementById('ps-act-ba-link')?.textContent || '')), 'en la venta dice "cobrar con varios métodos"');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Celular 360 px');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 360, height: 740 }));
  await page.evaluate(() => abrirNuevoActivo()); await page.waitForTimeout(300);
  await page.fill('#na-costo', '6000');
  await page.locator('#ps-act-na-link').scrollIntoViewIfNeeded();
  await page.click('#ps-act-na-link');
  await page.waitForSelector('#ps-act-na-wrap .ps-gen-fila');
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360, 'sin desborde horizontal');
  await page.waitForTimeout(1200);
  const opac = await page.evaluate(() => { let e = document.getElementById('ps-act-na-wrap'), o = []; while (e) { const st = getComputedStyle(e); if (st.opacity !== '1') o.push((e.id || e.className) + ':' + st.opacity); e = e.parentElement; } return o; });
  ok(opac.length === 0, 'el pago separado se ve normal (sin transparencias) ' + opac.join(','));
  await page.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'ps-activo-movil.png') });
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
