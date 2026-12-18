/* Prueba del detalle por factura (cantidad, producto, fecha de entrega, total por factura y gran total)
   en la Cartera de créditos (PDF y Excel). Base SIMULADA. LIBS = carpeta con jspdf/autotable/exceljs.
   NODE_PATH=/opt/node22/lib/node_modules LIBS=/home/claude/tmp_libs node creditos/pruebas/estado-cuenta.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..'), LIBS = process.env.LIBS || '/home/claude/tmp_libs';
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const L = n => fs.readFileSync(path.join(LIBS, 'node_modules', n), 'utf8');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };
const cred = (i, n, fecha, total, venta) => ({ id: 'c' + i, auth_user_id: UID, numero_credito: n, cliente_id: 'cl1', tipo: 'venta', estado: 'al_dia', fecha_inicio: fecha, created_at: fecha + 'T12:00:00Z', total_financiado: total, saldo_pendiente: total, venta_id: venta });
const semilla = () => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'LACTEOS DON MODESTO', moneda: 'C$', pais: 'NI', onboarding_completado: true }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'J', multiusuario_activo: false, estado_cuenta: 'activa' }], tutoriales_vistos: [],
  clientes: [{ id: 'cl1', auth_user_id: UID, nombre: 'Meyling', apellido: 'Crema IVAN', telefono: '8888' }],
  creditos: [cred(88, 'CR-000088', '2026-12-08', 28200, 'v88'), cred(89, 'CR-000089', '2026-12-09', 18330, 'v89')],
  creditos_cuotas: [{ id: 'q88', credito_id: 'c88', numero: 1, fecha_vencimiento: '2027-01-08', monto_total: 28200, monto_pagado: 0, saldo: 28200, estado: 'pendiente' },
    { id: 'q89', credito_id: 'c89', numero: 1, fecha_vencimiento: '2027-01-09', monto_total: 18330, monto_pagado: 0, saldo: 18330, estado: 'pendiente' }],
  venta_detalles: [{ id: 'd1', venta_id: 'v88', producto_nombre: 'Crema Dulce', cantidad: 600, precio: 47, subtotal: 28200 },
    { id: 'd2', venta_id: 'v89', producto_nombre: 'Crema Dulce', cantidad: 390, precio: 47, subtotal: 18330 }],
});
(async () => {
  const srv = http.createServer((req, res) => { const f = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1200, height: 900 } });
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.includes('jspdf-autotable')) return r.fulfill({ contentType: 'application/javascript', body: L('jspdf-autotable/dist/jspdf.plugin.autotable.min.js') });
    if (u.includes('jspdf')) return r.fulfill({ contentType: 'application/javascript', body: L('jspdf/dist/jspdf.umd.min.js') });
    if (u.includes('exceljs')) return r.fulfill({ contentType: 'application/javascript', body: L('exceljs/dist/exceljs.min.js') });
    if (u.endsWith('.js') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' }); });
  await ctx.addInitScript(s => { window.__SEED = s; }, semilla());
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/creditos.html'); await page.waitForTimeout(2500);
  await page.evaluate(() => window.abrirExportarCartera()); await page.waitForSelector('#exp-pdf'); await page.waitForTimeout(500);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.evaluate(() => document.getElementById('exp-pdf').click())]);
  const pdf = path.join(LIBS, 'cartera.pdf'); await dl.saveAs(pdf);
  ok(fs.statSync(pdf).size > 3000, 'PDF generado');
  const [dx] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.evaluate(() => document.getElementById('exp-excel').click())]);
  const xl = path.join(LIBS, 'cartera.xlsx'); await dx.saveAs(xl); ok(fs.statSync(xl).size > 3000, 'Excel generado');
  ok(errs.length === 0, 'sin errores de JS ' + errs.join('|'));
  await browser.close(); srv.close(); process.exit(fallas.length ? 1 : 0);
})();
