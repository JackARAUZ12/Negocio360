/* Pruebas de la NUMERACIÓN SIN SALTOS: las páginas ya no piden el número antes; lo pone la base al guardar.
   Base SIMULADA (el simulador imita el disparador del servidor). La parte de la base se probó aparte en la
   base real dentro de transacciones revertidas (ver numeracion-ventas/PROGRESO.md).
   NODE_PATH=/opt/node22/lib/node_modules node numeracion-ventas/pruebas/navegador.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };

const semilla = () => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Tienda Prueba', moneda: 'NIO', pais: 'NI', onboarding_completado: true, usa_modulo_fiados: true }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  tutoriales_vistos: ['ventas', 'caja', 'fiados', 'clientes'].map(k => ({ auth_user_id: UID, modulo_key: k })),
  metodos_pago: [{ id: 'm-ef', auth_user_id: UID, nombre: 'Efectivo', activo: true, es_default: true, orden: 1 }],
  productos: [{ id: 'p1', auth_user_id: UID, nombre: 'Jabón', tipo: 'producto', precio: 50, costo: 30, stock_actual: 100, activo: true }],
  clientes: [{ id: 'cl1', auth_user_id: UID, nombre: 'Ana', activo: true }],
  ventas: [], venta_detalles: [], fiados: [], movimientos_financieros: [],
});

function servidor() {
  return http.createServer((req, res) => {
    const f = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
}
async function pagina(browser, base, archivo) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.endsWith('.js') || u.includes('.js?') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' });
  });
  await ctx.addInitScript(s => { window.__SEED = s; }, semilla());
  await ctx.addInitScript(() => { window.__RPC = {}; window.__TOASTS = []; window.open = () => null; window.print = () => {}; });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/' + archivo); await page.waitForTimeout(3000);
  await page.evaluate(() => { const o = window.showToast; window.showToast = (m, t) => { window.__TOASTS.push([m, t]); try { o && o(m, t); } catch (_) {} }; });
  return { ctx, page, errs };
}
const DB = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB') || '{}'));
const LOG = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__LOG') || '[]'));
const pidioNumero = log => log.some(l => l.tabla === 'generar_numero_venta');

(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();

  console.log('— Venta rápida / Caja POS');
  let { ctx, page, errs } = await pagina(browser, base, 'ventas.html');
  const vender = () => page.evaluate(async () => {
    // Se captura lo que se manda a imprimir (ticket y PDF automático) para revisar el número.
    window.__IMPRESOS = window.__IMPRESOS || [];
    if (!window.__envuelto) {
      window.__envuelto = true;
      const t = window.imprimirTicketVentaRapida, d = window.descargarReciboDeVenta;
      window.imprimirTicketVentaRapida = (v, ...r) => { window.__IMPRESOS.push(['ticket', v.numero_venta]); };
      window.descargarReciboDeVenta = (v, ...r) => { window.__IMPRESOS.push(['pdf', v.numero_venta]); };
    }
    await abrirVentaRapida('pos'); await new Promise(r => setTimeout(r, 300));
    const prod = (S.productos || S.productosCache || []).find(p => p.id === 'p1') || { id: 'p1', nombre: 'Jabón', tipo: 'producto', precio: 50, costo: 30, stock_actual: 100 };
    agregarAlCarritoVR(prod);
    VR.metodoPagoId = 'm-ef'; VR.metodoPagoNombre = 'Efectivo';
    await confirmarVentaRapida(); await new Promise(r => setTimeout(r, 400));
    return window.__TOASTS.map(t => t[0]).filter(t => /Venta rápida/.test(t)).slice(-1)[0] || '';
  });
  const t1 = await vender();
  let log = await LOG(page), db = await DB(page);
  const rpc = log.filter(l => l.tabla === 'venta_registrar_atomica');
  const a1 = rpc[0] && (rpc[0].datos || rpc[0].args || {});
  const pv = a1.p_venta || {};
  ok(!pidioNumero(log), 'la página ya NO pide el número antes de guardar');
  ok(/^V-PEND-/.test(pv.numero_venta || '') && pv.clave_guardado && pv.numero_venta === 'V-PEND-' + pv.clave_guardado, 'manda el marcador "V-PEND-…" con la clave del intento');
  ok((a1.p_caja || []).every(c => /V-PEND-/.test(c.concepto)), 'el concepto de Caja lleva el marcador (la base lo cambia por el número real)');
  ok(db.ventas.length === 1 && db.ventas[0].numero_venta === 'V-00001' && /V-00001/.test(t1), 'la venta queda con el número real y el aviso lo muestra: "' + t1 + '"');
  const impresos = await page.evaluate(() => window.__IMPRESOS);
  ok(impresos.length > 0 && impresos.every(x => x[1] === 'V-00001'), 'el ticket / PDF que se entrega al cliente lleva el número REAL (V-00001), nunca el marcador: ' + JSON.stringify(impresos));
  const t2 = await vender();
  db = await DB(page);
  ok(db.ventas.length === 2 && db.ventas[1].numero_venta === 'V-00002' && /V-00002/.test(t2), 'la siguiente venta es la V-00002 (en orden)');
  log = await LOG(page);
  const claves = log.filter(l => l.tabla === 'venta_registrar_atomica').map(l => (l.datos || l.args || {}).p_venta?.clave_guardado);
  ok(claves.length === 2 && claves[0] !== claves[1], 'cada venta tiene su propia clave de intento');

  console.log('— Se corta el internet y se reintenta: no duplica');
  const r = await page.evaluate(async () => {
    const orig = sb.rpc.bind(sb); let n = 0;
    sb.rpc = async (nombre, args) => {
      if (nombre === 'venta_registrar_atomica' && n++ === 0) { await orig(nombre, args); return { data: null, error: { code: '08006', message: 'conexión perdida' } }; }   // se guardó, pero la respuesta se perdió
      return orig(nombre, args);
    };
    await abrirVentaRapida('pos'); await new Promise(r => setTimeout(r, 300));
    agregarAlCarritoVR({ id: 'p1', nombre: 'Jabón', tipo: 'producto', precio: 50, costo: 30, stock_actual: 100 });
    VR.metodoPagoId = 'm-ef'; VR.metodoPagoNombre = 'Efectivo';
    await confirmarVentaRapida(); await new Promise(r => setTimeout(r, 2500));
    sb.rpc = orig;
    return window.__TOASTS.map(t => t[0]).filter(t => /Venta rápida/.test(t)).slice(-1)[0] || '';
  });
  db = await DB(page);
  ok(db.ventas.length === 3 && db.ventas[2].numero_venta === 'V-00003' && /V-00003/.test(r), 'la venta quedó UNA sola vez (V-00003) aunque se reintentó: "' + r + '"');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Caja: venta registrada desde Caja');
  ({ ctx, page, errs } = await pagina(browser, base, 'caja.html'));
  const caja = await page.evaluate(async () => {
    try { await registrarVentaDesdeCaja({ fecha: '2026-12-20', monto: 300, concepto: 'Servicio', metodoPagoId: 'm-ef', metodoPagoNombre: 'Efectivo', bancoId: null, montoMonedaBanco: null }); return 'ok'; }
    catch (e) { return 'ERR ' + e.message; }
  });
  log = await LOG(page); db = await DB(page);
  const ac = (log.find(l => l.tabla === 'venta_registrar_atomica') || {}); const pvc = (ac.datos || ac.args || {}).p_venta || {};
  ok(caja === 'ok' && !pidioNumero(log) && /^V-PEND-/.test(pvc.numero_venta || '') && pvc.clave_guardado && db.ventas.length === 1 && db.ventas[0].numero_venta === 'V-00001', 'Caja: sin pedir número, la venta queda con V-00001 ' + caja);
  ok(errs.length === 0, 'sin errores de JS ' + errs.join(' | '));
  await ctx.close();

  console.log('— Fiados: venta con productos');
  ({ ctx, page, errs } = await pagina(browser, base, 'fiados.html'));
  const fi = await page.evaluate(async () => {
    try { const v = await crearVentaDeFiado({ items: [{ producto_id: 'p1', nombre: 'Jabón', sku: null, tipo_item: 'producto', cantidad: 2, precio: 50, costo: 30 }] }, 'cl1', 'Ana', 100, '2026-12-20'); return v; }
    catch (e) { return { error: e.message }; }
  });
  log = await LOG(page); db = await DB(page);
  if (fi.error) console.log('    errores de la página:', errs.join(' | ').slice(0, 300), '· url:', page.url());
  ok(!fi.error && !pidioNumero(log) && db.ventas.length === 1 && db.ventas[0].numero_venta === 'V-00001', 'Fiados: sin pedir número, la venta queda con V-00001 ' + (fi.error || ''));
  await ctx.close();

  console.log('— Clientes: primer pago recurrente');
  ({ ctx, page, errs } = await pagina(browser, base, 'clientes.html'));
  await page.evaluate(async () => { await registrarPagoInicialRecurrente({ clienteId: 'cl1', clienteNombre: 'Ana', monto: 500, ivaActivo: false, ivaPct: 0 }); });
  log = await LOG(page); db = await DB(page);
  const mov = (db.movimientos_financieros || []).find(m => /Pago recurrente/.test(m.concepto || ''));
  ok(!pidioNumero(log) && db.ventas.length === 1 && db.ventas[0].numero_venta === 'V-00001' && mov && /\(V-00001\)/.test(mov.concepto), 'Clientes: venta V-00001 y el concepto de Caja lleva ese número: "' + (mov && mov.concepto) + '"');
  await ctx.close();

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
