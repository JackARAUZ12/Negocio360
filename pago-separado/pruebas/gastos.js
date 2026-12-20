/* Pruebas del Pago separado en GASTOS (Fase 3). Base SIMULADA (nunca toca la real).
   NODE_PATH=/opt/node22/lib/node_modules node pago-separado/pruebas/gastos.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };

const semilla = (chica) => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Ferretería Prueba', moneda: 'NIO', pais: 'NI', onboarding_completado: true }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  tutoriales_vistos: [{ auth_user_id: UID, modulo_key: 'gastos' }],
  metodos_pago: [
    { id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 },
    { id: 'm-tr', auth_user_id: UID, nombre: 'Transferencia', activo: true, orden: 2 },
    { id: 'm-tj', auth_user_id: UID, nombre: 'Tarjeta', activo: true, orden: 3 }],
  bancos: [{ id: 'b-bac', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, saldo_inicial: 50000, created_at: '2026-01-01' },
    { id: 'b-usd', auth_user_id: UID, nombre: 'Lafise USD', moneda: 'USD', activo: true, saldo_inicial: 5000, created_at: '2026-01-02' }],
  gastos: [], historial_gastos: [], retenciones_ir: [],
  gastos_programados: [{ id: 'gp1', auth_user_id: UID, nombre: 'Alquiler del local', categoria: 'Alquiler', monto: 8000, frecuencia: 'mensual', fecha_proxima: '2027-01-05', activo: true }],
  caja_chica_sesiones: chica ? [{ id: 'cc1', auth_user_id: UID, fecha: new Date().toLocaleDateString('en-CA'), estado: 'abierta' }] : [],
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
async function pagina(browser, base, viewport, chica) {
  const ctx = await browser.newContext({ viewport });
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.endsWith('.js') || u.includes('.js?') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' });
  });
  await ctx.addInitScript(s => { window.__SEED = s; }, semilla(chica));
  await ctx.addInitScript(() => { window.__RPC = {}; window.__TOASTS = []; });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/gastos.html'); await page.waitForTimeout(2500);
  await page.evaluate(() => { const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o(m, t); } catch (_) {} }; window.AvisoEfectivo = null; });
  return { ctx, page, errs };
}
const DB = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB') || '{}'));
const egresos = (db, id) => (db.movimientos_financieros || []).filter(m => m.referencia_tipo === 'gasto' && m.referencia_id === id && m.tipo_flujo === 'EGRESO');
const ultimoToast = page => page.evaluate(() => document.getElementById('toast')?.textContent || '');  // gastos usa su propio aviso (#toast)

// Llena el pago separado de una instancia (id) usando el <select> de métodos (sel).
const llenar = async (id, sel, partes) => {
  const ps = N360PagoSeparado._i(id); await ps.activar();
  partes.forEach((p, i) => { if (i >= ps._estado().lineas.length) ps._agregar(); });
  partes.forEach((p, i) => { const opt = [...document.getElementById(sel).options].find(o => o.textContent.trim() === p.metodo); ps._metodo(i, { value: opt.value, selectedOptions: [opt] }); });
  await new Promise(r => setTimeout(r, 100));
  partes.forEach((p, i) => { ps._monto(i, p.monto); if (p.banco) ps._banco(i, p.banco); });
};
const gastoNuevo = (page, d) => page.evaluate(async ([d, llenarSrc]) => {
  const llenar = eval('(' + llenarSrc + ')');
  await openNuevoGasto(); await new Promise(r => setTimeout(r, 300));
  if (d.tipo) { document.getElementById('gasto-tipo-flujo').value = d.tipo; toggleTipoGasto(); }
  if (d.pagarYa === false) { const c = document.getElementById('gasto-pagar-ya'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); }
  document.getElementById('gasto-concepto').value = d.concepto || 'Reparación del techo';
  const m = document.getElementById('gasto-monto'); m.value = d.monto; m.dispatchEvent(new Event('input', { bubbles: true }));
  if (d.ret) { const c = document.getElementById('gasto-ret-chk'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); const p = document.getElementById('gasto-ret-pct'); if (p) { p.value = d.ret; p.dispatchEvent(new Event('input', { bubbles: true })); } }
  if (d.origen) document.getElementById('gasto-origen-caja').value = d.origen;
  const zonaVisible = document.getElementById('ps-gasto-gasto-zona')?.style.display !== 'none';
  if (d.partes) await llenar('gasto-gasto', 'gasto-metodo', d.partes);
  await saveGasto(); await new Promise(r => setTimeout(r, 400));
  return zonaVisible;
}, [d, llenar.toString()]);

(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();

  console.log('— Gasto inmediato con pago separado');
  let { ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 });
  await gastoNuevo(page, { monto: 1500, partes: [{ metodo: 'Efectivo', monto: 500 }, { metodo: 'Transferencia', monto: 1000, banco: 'b-bac' }] });
  ok(await page.evaluate(() => !!document.getElementById('ps-gasto-gasto-link')), 'aparece "➗ Pago separado" en el gasto nuevo');
  let db = await DB(page); let g = db.gastos.slice(-1)[0]; let eg = egresos(db, g && g.id);
  ok(g && g.metodo_pago_nombre === 'Pago separado (Efectivo + Transferencia)' && g.metodo_pago_id == null && /Pago separado:/.test(g.observaciones || ''), 'el gasto guarda "Pago separado (Efectivo + Transferencia)" y el detalle');
  ok(eg.length === 2 && eg[0].monto === 500 && eg[1].monto === 1000 && eg[1].banco_id === 'b-bac' && eg[0].banco_id == null, 'dos salidas de Caja: 500 en efectivo y 1,000 del BAC');
  ok(eg[1] && eg[1].tipo_movimiento === 'GASTO' && Math.abs(eg[1].saldo_resultante - 18500) < 0.01, 'tipo GASTO y saldo encadenado (20,000 − 1,500)');
  ok(g && !g.movimiento_financiero_id, 'el gasto NO se liga a una sola parte (Contabilidad toma todas sus partes por la referencia)');
  ok((await ultimoToast(page)).includes('2 partes'), 'avisa: "salió de Caja en 2 partes"');

  console.log('— Un solo método: igual que antes');
  await gastoNuevo(page, { monto: 300, concepto: 'Agua' });
  db = await DB(page); g = db.gastos.slice(-1)[0]; eg = egresos(db, g.id);
  ok(eg.length === 1 && eg[0].monto === 300 && !/parte/.test(eg[0].concepto) && g.metodo_pago_nombre === 'Efectivo', 'un solo método: 1 salida de 300, todo como antes');

  console.log('— Errores que no guardan nada');
  let n = (await DB(page)).gastos.length;
  await gastoNuevo(page, { monto: 900, partes: [{ metodo: 'Efectivo', monto: 100 }, { metodo: 'Tarjeta', monto: 100, banco: 'b-bac' }] });
  ok((await DB(page)).gastos.length === n && /iguales/.test(await ultimoToast(page)), 'si no cuadra, no guarda nada y lo explica');
  await gastoNuevo(page, { monto: 900, partes: [{ metodo: 'Efectivo', monto: 400 }, { metodo: 'Tarjeta', monto: 500, banco: 'b-usd' }] });
  ok((await DB(page)).gastos.length === n && /moneda principal/.test(await ultimoToast(page)), 'banco en otra moneda: no se permite (se explica)');
  await gastoNuevo(page, { monto: 900, partes: [{ metodo: 'Efectivo', monto: 400 }, { metodo: 'Tarjeta', monto: 500 }] });
  ok((await DB(page)).gastos.length === n && /banco/.test(await ultimoToast(page)), 'si falta el banco, lo pide');

  console.log('— Retención de IR');
  await gastoNuevo(page, { monto: 1000, ret: 2, partes: [{ metodo: 'Efectivo', monto: 480 }, { metodo: 'Transferencia', monto: 500, banco: 'b-bac' }] });
  db = await DB(page); g = db.gastos.slice(-1)[0]; eg = egresos(db, g.id);
  ok(eg.length === 2 && eg[0].monto + eg[1].monto === 980 && g.monto === 1000, 'con 2% de retención salen 980 en 2 partes (el gasto sigue siendo 1,000)');
  ok(db.retenciones_ir.some(r => r.gasto_id === g.id && r.monto === 20), 'la retención (20) queda para Impuestos igual que siempre');

  console.log('— Cancelar el gasto anula todas las partes');
  const gc = db.gastos.find(x => x.metodo_pago_nombre === 'Pago separado (Efectivo + Transferencia)');
  await page.evaluate(async id => { confirmarCancelarGasto(id); await cancelarGasto(); await new Promise(r => setTimeout(r, 300)); }, gc.id);
  db = await DB(page); eg = egresos(db, gc.id);
  ok(db.gastos.find(x => x.id === gc.id).estado === 'cancelado' && eg.length === 2 && eg.every(m => m.estado === 'anulado'), 'gasto cancelado y sus 2 partes anuladas en Caja');

  console.log('— Falla a mitad: no queda nada a medias');
  await page.evaluate(() => {
    // la 2ª parte falla (p. ej. se cae el internet)
    const reg = N360PagoSeparado.registrar;
    N360PagoSeparado.registrar = (sb, d) => reg({ from: t => { const b = sb.from(t); if (t !== 'movimientos_financieros') return b; const ins = b.insert.bind(b);
      b.insert = x => (x && /parte 2/.test(x.concepto || '')) ? { select: () => ({ single: async () => ({ data: null, error: { message: 'falla simulada' } }) }) } : ins(x); return b; } }, d);
  });
  await gastoNuevo(page, { monto: 700, concepto: 'Pintura', partes: [{ metodo: 'Efectivo', monto: 300 }, { metodo: 'Transferencia', monto: 400, banco: 'b-bac' }] });
  db = await DB(page); g = db.gastos.slice(-1)[0]; eg = egresos(db, g.id);
  ok(g.concepto === 'Pintura' && g.estado === 'cancelado' && eg.length === 1 && eg[0].estado === 'anulado', 'la parte que entró se anula y el gasto queda cancelado (no cuenta)');
  const tf = await ultimoToast(page); ok(/no quedó nada a medias/i.test(tf), 'lo explica claro: "' + tf + '"');
  await page.evaluate(() => location.reload()); await page.waitForTimeout(100);
  await ctx.close();

  console.log('— Caja Chica: solo el efectivo sale de Caja Chica');
  ({ ctx, page, errs } = await pagina(browser, base, { width: 1280, height: 860 }, true));
  await gastoNuevo(page, { monto: 600, origen: 'chica', partes: [{ metodo: 'Efectivo', monto: 200 }, { metodo: 'Tarjeta', monto: 400, banco: 'b-bac' }] });
  db = await DB(page); g = db.gastos.slice(-1)[0]; eg = egresos(db, g && g.id);
  ok(eg.length === 2 && eg[0].origen_caja === 'chica' && eg[1].origen_caja === 'general', 'efectivo → Caja Chica; tarjeta → Caja General');

  console.log('— Gasto programado');
  const vis = await gastoNuevo(page, { tipo: 'programado', pagarYa: false, monto: 2000, concepto: 'Internet' });
  ok(vis === false, 'programado sin "pagar ya": no se ofrece pago separado (no sale dinero hoy)');
  await gastoNuevo(page, { tipo: 'programado', monto: 2000, concepto: 'Internet', origen: 'general', partes: [{ metodo: 'Efectivo', monto: 1200 }, { metodo: 'Transferencia', monto: 800, banco: 'b-bac' }] });
  db = await DB(page); g = db.gastos.slice(-1)[0]; eg = egresos(db, g.id);
  ok(g.tipo === 'programado' && eg.length === 2 && eg[0].monto === 1200 && db.historial_gastos.length === 1, 'programado con primer pago ya: 2 partes y queda en el historial');
  await page.evaluate(async ([llenarSrc]) => {
    const llenar = eval('(' + llenarSrc + ')');
    await abrirRegistrarPago('gp1'); await new Promise(r => setTimeout(r, 300));
    document.getElementById('pago-origen-caja').value = 'general';
    await llenar('gasto-pago', 'pago-metodo', [{ metodo: 'Efectivo', monto: 3000 }, { metodo: 'Transferencia', monto: 5000, banco: 'b-bac' }]);
    await confirmarRegistrarPago(); await new Promise(r => setTimeout(r, 400));
  }, [llenar.toString()]);
  db = await DB(page); g = db.gastos.slice(-1)[0]; eg = egresos(db, g.id);
  ok(g.gasto_programado_id === 'gp1' && /Pago separado/.test(g.metodo_pago_nombre) && eg.length === 2 && eg[1].monto === 5000, '"Registrar pago" del alquiler: 3,000 efectivo + 5,000 BAC');
  ok(db.gastos_programados.find(x => x.id === 'gp1').fecha_proxima > '2027-01-05', 'la próxima fecha del alquiler avanza como siempre');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Con clics, en computadora y celular');
  for (const vp of [{ width: 1280, height: 860, n: 'computadora' }, { width: 360, height: 740, n: 'celular 360 px' }]) {
    ({ ctx, page, errs } = await pagina(browser, base, { width: vp.width, height: vp.height }));
    await page.evaluate(() => openNuevoGasto()); await page.waitForTimeout(400);
    await page.fill('#gasto-concepto', 'Luz del mes');
    await page.fill('#gasto-monto', '2500');
    await page.click('#ps-gasto-gasto-link');
    await page.waitForSelector('#ps-gasto-gasto-wrap .ps-gen-fila');
    const fila = i => page.locator('#ps-gasto-gasto-wrap .ps-gen-fila').nth(i);
    await fila(0).locator('.ps-gen-monto').fill('1000');
    await fila(1).locator('select').first().selectOption({ label: 'Transferencia' });
    await page.waitForTimeout(150);
    await fila(1).locator('select').nth(1).selectOption('b-bac');
    await page.click('#ps-gasto-gasto-wrap button:has-text("Poner lo que falta")');
    await page.waitForTimeout(150);
    const sumaTxt = await page.textContent('#ps-gasto-gasto-suma');
    ok(/2,?500\.00 de 2,?500\.00/.test(sumaTxt) && /Cuadra/.test(sumaTxt), `${vp.n}: la suma cuadra — "${sumaTxt.trim()}"`);
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
    ok(ancho <= vp.width, `${vp.n}: sin desborde horizontal (${ancho})`);
    if (vp.width < 400) { await page.locator('#ps-gasto-gasto-zona').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(process.env.CAPTURAS || '/tmp', 'ps-gasto-movil.png') }); }
    await page.click('#btn-save-gasto'); await page.waitForTimeout(700);
    db = await DB(page); g = db.gastos.slice(-1)[0]; eg = g ? egresos(db, g.id) : [];
    ok(eg.length === 2 && eg[0].monto === 1000 && eg[1].monto === 1500, `${vp.n}: gasto guardado con 1,000 efectivo + 1,500 BAC`);
    ok(errs.length === 0, `${vp.n}: sin errores de JS ` + errs.join(' | '));
    await ctx.close();
  }

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
