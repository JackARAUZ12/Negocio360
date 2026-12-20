/* Pruebas en navegador del módulo Kardex (Fase 1). Base SIMULADA (nunca toca la real).
   Uso: NODE_PATH=/opt/node22/lib/node_modules LIBS=<carpeta con node_modules de jspdf, jspdf-autotable y exceljs> node kardex/pruebas/navegador.js
   Revisa: carga sin errores, menú (Kardex justo debajo de Productos), buscador y lector, tarjeta, saldo inicial/final,
   paginación, diferencias, filtro, documento, XSS, PDF y Excel, celular 360 px sin desborde, sucursales y regresión
   del menú en páginas existentes (mismo menú que antes + Kardex). */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..'), LIBS = process.env.LIBS || '/tmp/libs';
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const L = n => fs.readFileSync(path.join(LIBS, 'node_modules', n), 'utf8');
const RESPALDO = path.join(RAIZ, 'respaldo_correcciones_20261015', 'kardex_20261219');
const fallas = []; const ok = (c, m) => { if (!c) fallas.push(m); console.log(c ? '  ✓' : '  ✗', m); };

const P1 = '11111111-1111-4111-8111-111111111111', P2 = '22222222-2222-4222-8222-222222222222';
const SUC = '33333333-3333-4333-8333-333333333333';
const XSS = '<img src=x onerror="window.__xss=1">';
// Kardex simulado: 400 movimientos con diferencia, sin existencia y textos peligrosos
function kardexSimulado(args) {
  const XSS = '<img src=x onerror="window.__xss=1">';
  const filas = []; let saldo = 50; const t0 = Date.parse('2026-12-01T14:00:00Z');
  for (let i = 0; i < 400; i++) {
    const f = new Date(t0 + i * 3600e3).toISOString();
    if (i === 10) { filas.push({ f, t: 'diferencia', det: 'La existencia guardada por el sistema no coincide con los documentos', e: 3, s: 0, sal: saldo + 3 }); saldo += 3; continue; }
    if (i % 7 === 0) { saldo += 12; filas.push({ f, t: 'compra', dt: 'compra', di: 'aaaaaaaa-0000-4000-8000-' + String(i).padStart(12, '0'), doc: 'C-' + String(i).padStart(6, '0'), det: i === 14 ? XSS : 'Proveedor Uno', u: 'Ana', e: 12, s: 0, sal: saldo }); continue; }
    if (i % 11 === 0) { saldo -= 2; filas.push({ f, t: 'mov:transferencia_sucursal', dt: 'movimiento', di: 'bbbbbbbb-0000-4000-8000-' + String(i).padStart(12, '0'), doc: 'TR-' + String(i).padStart(4, '0'), det: 'Traslado TR hacia Bodega', e: 0, s: 2, sal: saldo }); continue; }
    saldo -= 1.5; filas.push({ f, t: 'venta', dt: 'venta', di: 'cccccccc-0000-4000-8000-' + String(i).padStart(12, '0'), doc: 'V-' + String(i).padStart(6, '0'), det: i === 3 ? 'Cliente <b>negrita</b>' : 'Cliente ' + i, u: 'Luis', e: 0, s: 1.5, sal: saldo });
  }
  let val = 50 * 80, cp = 80;
  filas.forEach(f => { if (f.e) { const c = f.t === 'compra' ? 90 : cp; f.cu = c; f.ve = Math.round(f.e * c * 100) / 100; val += f.ve; cp = val / f.sal; } else { f.cu = cp; f.vs = Math.round(f.s * cp * 100) / 100; val -= f.vs; } f.cp = Math.round(cp * 10000) / 10000; f.val = Math.round(val * 100) / 100; });
  const ent = filas.reduce((a, f) => a + f.e, 0), sal = filas.reduce((a, f) => a + f.s, 0);
  const vent = filas.reduce((a, f) => a + (f.ve || 0), 0), vsal = filas.reduce((a, f) => a + (f.vs || 0), 0);
  window.__LLAMADAS = (window.__LLAMADAS || []).concat([args]);
  return { producto: { id: args.p_producto, nombre: 'Aceite 1L ' + XSS, sku: 'ACE-1', codigo_barras: '7441000000017', categoria: 'Abarrotes', unidad: 'und', stock_actual: saldo, stock_minimo: 10, stock_maximo: 500, costo: 85.5, precio: 110, activo: true },
    desde: args.p_desde, hasta: args.p_hasta, saldo_inicial: 50, saldo_final: saldo, entradas: ent, salidas: sal,
    costo_inicial: 80, costo_final: cp, valor_inicial: 4000, valor_entradas: vent, valor_salidas: vsal, valor_final: Math.round(val * 100) / 100, diferencias: 1,
    por_tipo: { venta: { c: -400, v: -32000 }, compra: { c: 684, v: 61560 }, 'mov:transferencia_sucursal': { c: -60, v: -5000 }, diferencia: { c: 3, v: 250 } }, total_filas: filas.length, truncado: false, filas };
}
const semilla = () => ({
  configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'Pulpería La Prueba', moneda: 'NIO', pais: 'NI', onboarding_completado: true }],
  usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
  tutoriales_vistos: [{ auth_user_id: UID, modulo_key: 'kardex' }],
});
const rpcInit = (suc) => {
  window.__RPC = {
    kardex_cuentas: () => [{ cuenta: 'u-prueba-0000-0000-000000000001', nombre: 'Central', tipo: 'propia', propia: true }].concat(window.__SUC ? [{ cuenta: window.__SUC, nombre: 'Sucursal Norte', tipo: 'sucursal', propia: false }] : []),
    kardex_buscar: a => { window.__BUSQ = (window.__BUSQ || []).concat([a]); const t = String(a.p_texto || '').toLowerCase();
      const todos = [{ id: '11111111-1111-4111-8111-111111111111', nombre: 'Aceite 1L <script>x</script>', sku: 'ACE-1', codigo_barras: '7441000000017', categoria: 'Abarrotes', unidad: 'und', stock_actual: 20, activo: true },
        { id: '22222222-2222-4222-8222-222222222222', nombre: 'Arroz 1 lb', sku: 'ARR-1', codigo_barras: '7441000000024', categoria: 'Granos', unidad: 'lb', stock_actual: 7.25, activo: true }];
      return todos.filter(p => !t || p.nombre.toLowerCase().includes(t) || p.sku.toLowerCase() === t || p.codigo_barras === t); },
    kardex_producto: a => window.__KX(a),
    kardex_lotes: a => a.p_producto.startsWith('1111') ? { producto: { id: a.p_producto, stock_actual: 222 }, suma_lotes: 200, sin_lote: 22, lotes: [
      { id: 'l1', lote: 'L-<i>1</i>', vence: '2026-12-01', estado: 'vencido', activo: true, creado: '2026-10-01T12:00:00Z', compra: 'C-000007', compra_id: 'aaaaaaaa-0000-4000-8000-000000000007', inicial: 100, vendido: 30, devuelto: 5, otras: 15, actual: 50, costo: 80, valor: 4000,
        movs: [{ f: '2026-10-01T12:00:00Z', t: 'entrada_lote', dt: 'compra', di: 'aaaaaaaa-0000-4000-8000-000000000007', doc: 'C-000007', e: 100 }, { f: '2026-11-01T12:00:00Z', t: 'venta', dt: 'venta', di: 'cccccccc-0000-4000-8000-000000000009', doc: 'V-000009', det: 'Ana', s: 30 }, { f: '2026-11-05T12:00:00Z', t: 'devolucion_proveedor', det: 'Prov', s: 5 }] },
      { id: 'l2', lote: 'L2', vence: '2028-01-01', estado: 'vigente', activo: true, creado: '2026-11-01T12:00:00Z', compra: null, inicial: 150, vendido: 0, devuelto: 0, otras: 0, actual: 150, costo: 90, valor: 13500,
        movs: [{ f: '2026-11-01T12:00:00Z', t: 'entrada_lote', e: 150 }] }] } : { producto: {}, lotes: [], suma_lotes: 0, sin_lote: 0 },
    kardex_general: a => { window.__GEN = (window.__GEN || []).concat([a]); const total = 130; const filas = [];
      for (let i = a.p_desde_fila; i < Math.min(total, a.p_desde_fila + a.p_cantidad); i++) {
        const vacio = i % 10 === 9;
        filas.push({ id: '44444444-4444-4444-8444-' + String(i).padStart(12, '0'), nombre: (i === 0 ? '<b>Aaa</b> ' : 'Producto ') + String(i).padStart(3, '0'), sku: 'S' + i, categoria: i % 2 ? 'Granos' : 'Bebidas', unidad: 'und',
          ini: vacio ? 0 : 10, ent: vacio ? 0 : 5, sal: vacio ? 0 : 3, fin: vacio ? 0 : 12, vini: vacio ? 0 : 100, vent: vacio ? 0 : 50, vsal: vacio ? 0 : 30, vfin: vacio ? 0 : 120, cp: vacio ? null : 10, dif: i === 5 ? 1 : 0, mov: 3 }); }
      return { total, desde_fila: a.p_desde_fila, filas }; },
    kardex_documento: a => ({ tipo: a.p_tipo === 'movimiento' ? 'movimiento' : a.p_tipo, numero: 'V-000005', fecha: '2026-12-01T18:00:00Z', estado: 'completada', cliente: 'Cliente <i>x</i>', usuario: 'Luis', metodo: 'Efectivo', total: 165,
      razon: 'transferencia_sucursal', antes: 10, despues: 8, cantidad: 2, nota: 'Nota ' + '<svg onload=window.__xss=2>', producto: 'Aceite 1L',
      lineas: [{ nombre: 'Aceite 1L <script>x</script>', cantidad: 1.5, precio: 110, subtotal: 165 }, { nombre: 'Arroz 1 lb', cantidad: 2, precio: 18, subtotal: 36 }] }),
  };
};

function servidor(sustituir) {
  return http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]);
    let f = path.join(RAIZ, rel);
    if (sustituir && sustituir[path.basename(rel)]) f = sustituir[path.basename(rel)];
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
}
async function contexto(browser, base, opciones) {
  const ctx = await browser.newContext({ acceptDownloads: true, ...opciones });
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.includes('jspdf-autotable')) return r.fulfill({ contentType: 'application/javascript', body: L('jspdf-autotable/dist/jspdf.plugin.autotable.min.js') });
    if (u.includes('jspdf')) return r.fulfill({ contentType: 'application/javascript', body: L('jspdf/dist/jspdf.umd.min.js') });
    if (u.includes('exceljs')) return r.fulfill({ contentType: 'application/javascript', body: L('exceljs/dist/exceljs.min.js') });
    if (u.endsWith('.js') || u.includes('lucide') || u.includes('.js?')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' });
  });
  await ctx.addInitScript(s => { window.__SEED = s; }, semilla());
  await ctx.addInitScript(`(${rpcInit.toString()})(); window.__KX = ${kardexSimulado.toString()};`);
  return ctx;
}
const navItems = page => page.evaluate(() => [...document.querySelectorAll('.sidebar-nav .nav-item, .sidebar-nav .sidebar-item')]
  .filter(e => getComputedStyle(e).display !== 'none').map(e => { const c = e.cloneNode(true); c.querySelectorAll('.sidebar-icon, .sidebar-badge, .badge').forEach(x => x.remove());
    return ((c.querySelector('.nav-label') || c).textContent || '').replace(/\s+/g, ' ').trim(); }));

(async () => {
  const srv = servidor(); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();

  console.log('— Computadora (1366 px)');
  let ctx = await contexto(browser, base, { viewport: { width: 1366, height: 900 } });
  let page = await ctx.newPage(); let errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/kardex.html'); await page.waitForSelector('#app', { state: 'visible' }); await page.waitForTimeout(1200);
  ok(await page.isVisible('#kx-vacio'), 'muestra el estado vacío con los 3 pasos');
  ok(!(await page.isVisible('#kx-resultados')) && !(await page.isVisible('#kx-cuenta-wrap')), 'sin lista ni selector de sucursal si no hacen falta');
  const items = await navItems(page); const iP = items.findIndex(t => /Productos/.test(t));
  ok(iP >= 0 && items[iP + 1] === 'Kardex', 'Kardex aparece en el menú justo debajo de Productos');
  ok(await page.evaluate(() => !!document.querySelector('.nav-item.active[onclick*="kardex.html"]')), 'Kardex marcado como página activa');
  await page.fill('#kx-buscar', 'ace'); await page.waitForSelector('.kx-res');
  ok((await page.$$('.kx-res')).length === 1, 'el buscador muestra resultados');
  ok(await page.evaluate(() => !document.querySelector('#kx-resultados script')), 'nombre con <script> se muestra como texto');
  await page.click('.kx-res'); await page.waitForSelector('#kx-tabla-wrap .kx-tabla tbody tr');
  ok(await page.isVisible('#kx-tarjeta') && !(await page.isVisible('#kx-vacio')), 'abre la tarjeta Kardex');
  await page.screenshot({ path: path.join(LIBS, 'kx-pc.png') });
  const filasTabla = await page.$$eval('#kx-tabla-wrap .kx-tabla tbody tr', t => t.length);
  ok(filasTabla === 151, `muestra saldo inicial + 150 movimientos y pagina (hay ${filasTabla})`);
  ok(await page.isVisible('#kx-mas'), 'botón "Ver más movimientos" visible');
  await page.waitForSelector('#kx-lotes .kx-lote-fila');
  ok(await page.$$eval('#kx-lotes .kx-lote-fila', t => t.length) === 2, 'sección de lotes con 2 lotes');
  ok(/22 und sin lote/.test(await page.textContent('#kx-lotes')), 'avisa las unidades sin lote asignado');
  ok(await page.evaluate(() => !document.querySelector('#kx-lotes i')), 'número de lote escapado');
  await page.click('#kx-lotes .kx-lote-fila'); await page.waitForTimeout(100);
  ok(await page.isVisible('[data-kx-lote-det="0"]') && /Salidas por vencimiento/.test(await page.textContent('[data-kx-lote-det="0"]')), 'detalle del lote con salidas por vencimiento');
  ok(/Vencido/.test(await page.textContent('#kx-lotes')), 'lote vencido marcado');
  ok(await page.$eval('#kx-tabla-wrap .kx-tabla tbody tr', tr => /Saldo inicial/.test(tr.textContent) && /50/.test(tr.textContent)), 'primera fila: saldo inicial del período = 50');
  ok(await page.$$eval('.kx-fila-dif', t => t.length) === 1, 'la diferencia sin documento se resalta');
  ok(await page.isVisible('#kx-aviso'), 'aviso de diferencias visible');
  ok(await page.$eval('#kx-resumen', e => /Saldo inicial/.test(e.textContent) && /Entradas/.test(e.textContent) && /Saldo final/.test(e.textContent)), 'resumen del período con 4 cifras');
  for (let i = 0; i < 2; i++) { await page.click('#kx-mas-btn'); await page.waitForTimeout(100); }
  ok(await page.$$eval('#kx-tabla-wrap .kx-tabla tbody tr', t => t.length) === 402, 'al ver todo aparece también el saldo final (402 filas)');
  ok(!(await page.isVisible('#kx-mas')), '"Ver más" desaparece al terminar');
  const saldoFinalTxt = await page.$eval('.kx-fila-fin', e => e.textContent);
  ok(/Saldo final/.test(saldoFinalTxt), 'fila de saldo final');
  ok(await page.evaluate(() => !window.__xss && !document.querySelector('#kx-tarjeta img[src="x"]')), 'sin XSS en nombre/detalle');
  ok(await page.evaluate(() => /producto=11111111/.test(location.search)), 'la dirección guarda el producto (se puede compartir/recargar)');
  // períodos
  await page.click('[data-per="mesant"]'); await page.waitForTimeout(300);
  let ult = await page.evaluate(() => window.__LLAMADAS[window.__LLAMADAS.length - 1]);
  const hoy = new Date(); const pad = n => String(n).padStart(2, '0');
  const mesAnt = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1), finAnt = new Date(hoy.getFullYear(), hoy.getMonth(), 0);
  ok(ult.p_desde === `${mesAnt.getFullYear()}-${pad(mesAnt.getMonth() + 1)}-01` && ult.p_hasta === `${finAnt.getFullYear()}-${pad(finAnt.getMonth() + 1)}-${pad(finAnt.getDate())}`, 'Mes anterior pide las fechas correctas ' + JSON.stringify(ult));
  await page.click('[data-per="todo"]'); await page.waitForTimeout(300);
  ult = await page.evaluate(() => window.__LLAMADAS[window.__LLAMADAS.length - 1]);
  ok(ult.p_desde === null && ult.p_hasta === null, 'Todo el historial no manda fechas');
  ok(!(await page.isVisible('#kx-rango')), 'las fechas del rango están ocultas al inicio');
  await page.click('[data-per="rango"]'); ok(await page.isVisible('#kx-rango'), 'Rango muestra las fechas');
  await page.fill('#kx-desde', '2026-12-10'); await page.fill('#kx-hasta', '2026-12-01'); await page.click('#kx-rango-ver'); await page.waitForTimeout(300);
  ult = await page.evaluate(() => window.__LLAMADAS[window.__LLAMADAS.length - 1]);
  ok(ult.p_desde === '2026-12-01' && ult.p_hasta === '2026-12-10', 'rango al revés se corrige solo');
  // filtro
  await page.selectOption('#kx-ver', 'd'); await page.waitForTimeout(150);
  ok(await page.$$eval('#kx-tabla-wrap .kx-tabla tbody tr', t => t.length) === 2 + 1, 'filtro "Solo diferencias" (saldo inicial + 1 + saldo final)');
  await page.selectOption('#kx-ver', 'e'); await page.waitForTimeout(150);
  ok(await page.$$eval('#kx-tabla-wrap .kx-tabla tbody tr:not(.kx-fila-ini):not(.kx-fila-fin)', t => t.every(r => /\+/.test(r.children[3].textContent))), 'filtro "Solo entradas"');
  await page.selectOption('#kx-ver', '');
  // Fase 2: valorizado, gráfica y resumen por tipo
  ok(await page.$eval('#kx-resumen', e => /C\$/.test(e.textContent)), 'el resumen muestra valores en córdobas');
  ok(await page.$$eval('#kx-grafica svg path.linea', x => x.length) === 1, 'gráfica de existencia dibujada');
  await page.$eval('#kx-grafica', e => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(900);
  const box = await page.$eval('#kx-grafica svg', e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await page.mouse.move(box.x + box.w * 0.6, box.y + box.h / 2); await page.waitForTimeout(100);
  ok(await page.isVisible('#kx-tip') && /und/.test(await page.textContent('#kx-tip')), 'la gráfica muestra el dato al pasar el mouse');
  ok(await page.$$eval('#kx-portipo .kx-pt', x => x.length) === 4, 'resumen por tipo con 4 renglones');
  await page.click('.kx-modo-b[data-modo="v"]'); await page.waitForTimeout(150);
  ok(await page.$$eval('#kx-tabla-wrap .kx-tabla thead tr:last-child th', t => t.length) === 12, 'modo valorizado: 12 columnas (entrada, salida y saldo con costo y total)');
  ok(await page.$eval('#kx-tabla-wrap .kx-tabla tbody tr:nth-child(2)', tr => /C\$ 90/.test(tr.textContent)), 'la compra entra a su costo (C$ 90)');
  ok(await page.evaluate(() => localStorage.getItem('n360_kx_modo') === 'v'), 'recuerda el modo valorizado');
  await page.screenshot({ path: path.join(LIBS, 'kx-pc-valorizado.png') });
  const [dPdfV] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('#kx-pdf')]);
  const pdfV = path.join(LIBS, 'kardex-v.pdf'); await dPdfV.saveAs(pdfV); ok(fs.statSync(pdfV).size > 8000, 'PDF valorizado generado');
  await page.click('.kx-modo-b[data-modo="u"]'); await page.waitForTimeout(100);
  // documento
  await page.click('#kx-tabla-wrap .kx-tabla [data-kx-doc="venta"]'); await page.waitForSelector('#kx-modal-doc.open .kx-doc-lineas');
  ok(await page.$eval('#kx-doc-cuerpo', e => /Venta/.test(e.textContent) && /Efectivo/.test(e.textContent)), 'abre el detalle de la venta');
  ok(await page.evaluate(() => !document.querySelector('#kx-doc-cuerpo i, #kx-doc-cuerpo script')), 'detalle del documento escapado');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.click('#kx-tabla-wrap .kx-tabla [data-kx-doc="movimiento"]'); await page.waitForSelector('#kx-modal-doc.open .kx-doc-datos');
  ok(await page.$eval('#kx-doc-cuerpo', e => /Traslado/.test(e.textContent) && /Nota/.test(e.textContent)) && await page.evaluate(() => !window.__xss && !document.querySelector('#kx-doc-cuerpo svg')), 'detalle de traslado con nota escapada');
  await page.keyboard.press('Escape');
  // lector: código exacto + Enter abre directo
  await page.fill('#kx-buscar', '7441000000024'); await page.press('#kx-buscar', 'Enter'); await page.waitForTimeout(500);
  ult = await page.evaluate(() => window.__LLAMADAS[window.__LLAMADAS.length - 1]);
  ok(ult.p_producto === '22222222-2222-4222-8222-222222222222', 'lector de código de barras: Enter abre el producto');
  // exportar
  const [dPdf] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('#kx-pdf')]);
  const pdf = path.join(LIBS, 'kardex.pdf'); await dPdf.saveAs(pdf);
  const pdfTxt = fs.readFileSync(pdf, 'latin1');
  ok(fs.statSync(pdf).size > 8000 && /%PDF/.test(pdfTxt.slice(0, 10)), 'PDF generado (' + fs.statSync(pdf).size + ' bytes)');
  ok(/MediaBox \[0 0 792\.?0* 612\.?0*\]/.test(pdfTxt), 'PDF tamaño carta horizontal');
  const [dXl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('#kx-xls')]);
  const xl = path.join(LIBS, 'kardex.xlsx'); await dXl.saveAs(xl);
  const ExcelJS = require(path.join(LIBS, 'node_modules', 'exceljs'));
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(xl); const ws = wb.getWorksheet('Kardex');
  ok(ws && ws.getCell('A8').value === 'Fecha' && ws.getCell('G9').value === 50, 'Excel con encabezados y saldo inicial');
  ok(ws.rowCount === 8 + 1 + 400 + 1, 'Excel con las 400 filas + saldo inicial y final (filas: ' + ws.rowCount + ')');
  ok(String(ws.getCell('D' + (9 + 15)).value || '').includes('<img'), 'Excel guarda el texto tal cual (sin ejecutar)');
  ok(ws.getCell('L8').value === 'Valor del saldo' && ws.getCell('L9').value === 4000, 'Excel con columnas de valor (valor inicial 4,000)');
  // Kardex general
  await page.click('.kx-vista[data-vista="general"]'); await page.waitForSelector('#kx-gtabla .kx-fila-tot', { timeout: 15000 });
  ok(await page.evaluate(() => window.__GEN.length) === 3, 'el general se pide por páginas (3 de 50 para 130 productos)');
  ok(await page.$$eval('#kx-gtabla .kx-tabla tbody tr', t => t.length) === 117 + 1, 'oculta los productos sin movimiento ni existencia (117 + total)');
  ok(/1[,.]?404/.test(await page.textContent('#kx-gresumen')) || /14,040/.test(await page.textContent('#kx-gresumen')), 'total del valor final correcto (117 × 120 = 14,040)');
  ok(await page.evaluate(() => document.querySelector('[data-kx-gid$="000000000000"]').textContent.includes('<b>Aaa</b>')), 'nombres escapados en el general');
  await page.fill('#kx-gbuscar', 'granos'); await page.waitForTimeout(350);
  ok(await page.$$eval('#kx-gtabla .kx-tabla tbody tr', t => t.length) === 52 + 1, 'filtra por categoría (52 de Granos)');
  await page.fill('#kx-gbuscar', '');
  const [dG] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('#kx-gxls')]);
  const xg = path.join(LIBS, 'general.xlsx'); await dG.saveAs(xg); const wbg = new ExcelJS.Workbook(); await wbg.xlsx.readFile(xg);
  const wsg = wbg.getWorksheet('Kardex general');
  ok(wsg && wsg.getCell('A5').value === 'Producto' && wsg.rowCount === 5 + 117 + 1, 'Excel del general con 117 productos y total');
  const [dGp] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('#kx-gpdf')]);
  const pg = path.join(LIBS, 'general.pdf'); await dGp.saveAs(pg); ok(fs.statSync(pg).size > 5000, 'PDF del general generado');
  await page.screenshot({ path: path.join(LIBS, 'kx-pc-general.png') });
  await page.click('[data-kx-gid="44444444-4444-4444-8444-000000000002"]'); await page.waitForTimeout(400);
  ok(await page.isVisible('#kx-tarjeta') && await page.evaluate(() => window.__LLAMADAS[window.__LLAMADAS.length - 1].p_producto.endsWith('000000000002')), 'tocar un producto del general abre su Kardex');
  ok(errs.length === 0, 'sin errores de JS en computadora ' + errs.join(' | '));
  await ctx.close();

  console.log('— Celular (360 × 740)');
  ctx = await contexto(browser, base, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  page = await ctx.newPage(); errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/kardex.html'); await page.waitForSelector('#app', { state: 'visible' }); await page.waitForTimeout(800);
  const anchoVacio = await page.evaluate(() => document.documentElement.scrollWidth);
  ok(anchoVacio <= 360, 'pantalla inicial sin desborde horizontal (' + anchoVacio + ')');
  await page.screenshot({ path: path.join(LIBS, 'kx-movil-vacio.png') });
  await page.goto(base + '/kardex.html?producto=' + P1); await page.waitForSelector('#kx-tabla-wrap .kx-card'); await page.waitForTimeout(300);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
  ok(ancho <= 360, 'tarjeta Kardex sin desborde horizontal (' + ancho + ')');
  ok(!(await page.isVisible('#kx-tabla-wrap .kx-tabla')) && await page.isVisible('#kx-tabla-wrap .kx-cards'), 'en celular se ven tarjetas, no la tabla');
  ok(await page.$eval('#kx-tabla-wrap .kx-card:nth-child(2) .kx-card-saldo', e => /Saldo/.test(e.textContent)), 'cada tarjeta muestra el saldo');
  const desbordados = await page.evaluate(() => [...document.querySelectorAll('#content *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > 361 && getComputedStyle(e).position !== 'fixed'; }).map(e => e.className || e.tagName).slice(0, 5));
  ok(!desbordados.length, 'ningún elemento se sale del ancho ' + JSON.stringify(desbordados));
  await page.screenshot({ path: path.join(LIBS, 'kx-movil-tarjeta.png'), fullPage: false });
  await page.evaluate(() => window.scrollTo(0, document.querySelector('#kx-resumen').getBoundingClientRect().top + window.scrollY - 70));
  await page.screenshot({ path: path.join(LIBS, 'kx-movil-movs.png') });
  ok(!(await page.isVisible('#kx-rango')), 'celular: fechas del rango ocultas');
  await page.click('#kx-tabla-wrap .kx-cards [data-kx-doc="venta"]'); await page.waitForSelector('#kx-modal-doc.open .kx-doc-lineas');
  ok(await page.evaluate(() => document.querySelector('#kx-modal-doc .tx-box').getBoundingClientRect().right <= 360), 'detalle del documento cabe en el celular');
  await page.screenshot({ path: path.join(LIBS, 'kx-movil-doc.png') });
  await page.keyboard.press('Escape'); await page.click('.kx-modo-b[data-modo="v"]'); await page.waitForTimeout(150);
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360 && await page.isVisible('.kx-card-val'), 'celular valorizado: tarjetas con valor y sin desborde');
  await page.click('.kx-vista[data-vista="general"]'); await page.waitForSelector('#kx-gtabla .kx-card', { timeout: 15000 });
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 360, 'celular: Kardex general sin desborde (' + await page.evaluate(() => document.documentElement.scrollWidth) + ')');
  await page.screenshot({ path: path.join(LIBS, 'kx-movil-general.png') });
  ok(errs.length === 0, 'sin errores de JS en celular ' + errs.join(' | '));
  await ctx.close();

  console.log('— Sucursales (central con una sucursal)');
  ctx = await contexto(browser, base, { viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(s => { window.__SUC = s; }, SUC);
  page = await ctx.newPage(); errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(base + '/kardex.html'); await page.waitForSelector('#app', { state: 'visible' }); await page.waitForTimeout(800);
  ok(await page.isVisible('#kx-cuenta-wrap'), 'la central ve el selector de sucursal');
  await page.selectOption('#kx-cuenta', SUC); await page.fill('#kx-buscar', 'arroz'); await page.waitForSelector('.kx-res');
  ok(await page.evaluate(s => window.__BUSQ[window.__BUSQ.length - 1].p_cuenta === s, SUC), 'busca en la sucursal elegida');
  await page.click('.kx-res'); await page.waitForTimeout(400);
  ok(await page.evaluate(s => window.__LLAMADAS[window.__LLAMADAS.length - 1].p_cuenta === s, SUC), 'el Kardex se pide de la sucursal elegida');
  await page.click('.kx-vista[data-vista="general"]'); await page.waitForTimeout(300);
  await page.selectOption('#kx-cuenta', '__todas'); await page.waitForSelector('#kx-gcuentas:not([hidden]) .kx-fila-tot', { timeout: 20000 });
  ok(await page.$$eval('#kx-gcuentas tbody tr', t => t.length) === 3, 'consolidado: una fila por sucursal + total del grupo');
  ok(/28,080/.test(await page.textContent('#kx-gresumen')), 'consolidado suma el valor de las 2 cuentas (2 × 14,040)');
  await page.click('[data-kx-gid^="n:producto 002"]'); await page.waitForSelector('#kx-modal-doc.open [data-kx-abrir]');
  ok(await page.$$eval('#kx-modal-doc [data-kx-abrir]', t => t.length) === 2, 'producto consolidado muestra su existencia en cada sucursal');
  await page.click('#kx-modal-doc [data-kx-abrir][data-kx-cta]:not([data-kx-cta=""])'); await page.waitForTimeout(500);
  ok(await page.evaluate(s => { const u = window.__LLAMADAS[window.__LLAMADAS.length - 1]; return u.p_cuenta === s && u.p_producto.endsWith('000000000002'); }, SUC), '"Ver Kardex" abre el producto en esa sucursal');
  ok(errs.length === 0, 'sin errores de JS (sucursales) ' + errs.join(' | '));
  await ctx.close();
  // usuario restringido sin permiso de Sucursales: no ve el selector
  ctx = await contexto(browser, base, { viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(([s, uid]) => { window.__SUC = s; sessionStorage.setItem('n360_perfil_activo', JSON.stringify({ authUserId: uid, id: 'pf1', nombre: 'Cajero', tipo: 'restringido', modulos: ['kardex', 'productos'] })); }, [SUC, UID]);
  page = await ctx.newPage();
  await page.goto(base + '/kardex.html'); await page.waitForSelector('#app', { state: 'visible' }); await page.waitForTimeout(800);
  ok(!(await page.isVisible('#kx-cuenta-wrap')), 'usuario restringido sin permiso de Sucursales no ve otras sucursales');
  await ctx.close();

  console.log('— Regresión del menú en páginas existentes (antes vs después)');
  const paginas = ['dashboard.html', 'productos.html', 'ventas.html', 'compras.html', 'reportes.html', 'etiquetas-precio.html', 'consulta-inventario.html', 'caja.html', 'clientes.html'];
  const srvAntes = servidor({ 'modulos-registro.js': path.join(RESPALDO, 'modulos-registro.js'), 'modulos-guard.js': path.join(RESPALDO, 'modulos-guard.js') });
  const baseAntes = 'http://127.0.0.1:' + srvAntes.address().port;
  for (const pg of paginas) {
    const res = {};
    for (const [nom, b] of [['antes', baseAntes], ['despues', base]]) {
      const c = await contexto(browser, b, { viewport: { width: 1280, height: 860 } });
      const p = await c.newPage(); const e2 = []; p.on('pageerror', e => e2.push(String(e)));
      await p.goto(b + '/' + pg); await p.waitForTimeout(2200);
      res[nom] = { items: await navItems(p), errs: e2 };
      await c.close();
    }
    const sinKardex = res.despues.items.filter(t => t !== 'Kardex');
    ok(JSON.stringify(sinKardex) === JSON.stringify(res.antes.items), `${pg}: el menú queda idéntico salvo Kardex`);
    const i = res.despues.items.findIndex(t => /Productos/.test(t));
    ok(res.despues.items.includes('Kardex') && (i < 0 || res.despues.items[i + 1] === 'Kardex'), `${pg}: Kardex debajo de Productos`);
    ok(res.despues.errs.length <= res.antes.errs.length, `${pg}: sin errores nuevos de JS (${res.despues.errs.length} vs ${res.antes.errs.length})`);
  }
  srvAntes.close();

  await browser.close(); srv.close();
  console.log(fallas.length ? `\n${fallas.length} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(fallas.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
