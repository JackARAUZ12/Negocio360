/* Pruebas en navegador real (Chromium) de los Pedidos por QR + "en vivo" del Restaurante.
   Base de datos SIMULADA (clinica/pruebas/supabase-simulado.js); las reglas de la base real se probaron aparte en SQL.
   Ejecutar desde la raíz del repo:
     NODE_PATH=/opt/node22/lib/node_modules node restaurante/pruebas/qr-navegador.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const PARCHE = `;(function(){const o=window.supabase.createClient;window.supabase.createClient=function(){const c=o.apply(this,arguments);const ch=c.channel;
  c.channel=function(n){const x=ch.call(c,n);const on=x.on;x.on=function(t,f,cb){if(t==='postgres_changes'){(window.__PGH=window.__PGH||[]).push({tabla:f.table,filtro:f.filter,cb});return x;}return on.apply(x,arguments);};return x;};return c;};})();`;
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8') + PARCHE;
const XSS = '<img src=x onerror="window.__xss=1">';

function semilla() {
  const vistos = ['restaurante_mesas', 'restaurante_comandas', 'restaurante_cocina', 'restaurante_qr', 'dashboard'].map(k => ({ auth_user_id: UID, modulo_key: k }));
  const ahora = new Date(Date.now() - 5 * 60000).toISOString();
  return {
    configuracion_empresa: [{ id: 'cfg1', auth_user_id: UID, usa_modulo_restaurante: true, nombre_comercial: 'Fritanga Doña Tere', moneda: 'C$', pais: 'NI', onboarding_completado: true }],
    usuarios: [{ id: 'us1', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
    tutoriales_vistos: vistos,
    restaurante_mesas: [
      { id: 'm1', auth_user_id: UID, numero: '1', zona: 'interior', capacidad: 4, estado: 'disponible', activo: true },
      { id: 'm2', auth_user_id: UID, numero: '2', zona: 'terraza', capacidad: 2, estado: 'disponible', activo: true },
    ],
    productos: [
      { id: 'p-carne', auth_user_id: UID, nombre: 'Carne asada ' + XSS, tipo: 'producto', categoria: 'Platos', precio: 260, costo: 120, stock_actual: 25, activo: true, es_materia_prima: false },
      { id: 'p-cerveza', auth_user_id: UID, nombre: 'Cerveza nacional', tipo: 'producto', categoria: 'Bebidas', precio: 60, costo: 30, stock_actual: 96, activo: true, es_materia_prima: false },
      { id: 'p-harina', auth_user_id: UID, nombre: 'Harina (insumo)', tipo: 'producto', categoria: 'Insumos', precio: 10, costo: 5, stock_actual: 9, activo: true, es_materia_prima: true },
    ],
    restaurante_comandas: [], restaurante_comanda_items: [],
  };
}
function servidor() {
  const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
  return http.createServer((req, res) => {
    const f = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': tipos[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0);
}
const fallas = [], oks = [];
const verificar = (c, m) => { (c ? oks : fallas).push(m); if (!c) console.error('  ✗', m); };
async function pagina(browser, base, ancho, alto, init) {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto }, isMobile: ancho < 500, hasTouch: ancho < 500 });
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.endsWith('.js') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' });
  });
  await ctx.addInitScript(s => { window.__SEED = s; }, semilla());
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage(); page.__errores = [];
  page.on('pageerror', e => page.__errores.push(String(e))); page.on('dialog', d => d.accept());
  return { ctx, page };
}
const db = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
const log = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__LOG') || '[]'));
const esperarListo = page => page.waitForFunction(() => document.getElementById('app')?.style.display === 'flex', null, { timeout: 15000 });
async function sinDesborde(page, n) { const w = await page.evaluate(() => ({ d: document.documentElement.scrollWidth, v: window.innerWidth })); verificar(w.d <= w.v + 1, `${n}: sin desborde horizontal (${w.d} <= ${w.v})`); }

/* ---- A) Módulo de configuración ---- */
async function pruebaConfig(browser, base, ancho, alto) {
  const tag = ancho < 500 ? 'celular' : 'computadora'; console.log(`\n▶ Configuración de QR en ${tag}`);
  const { ctx, page } = await pagina(browser, base, ancho, alto, () => {
    window.__RPC = {
      restaurante_qr_mesas: () => [{ id: 'm1', numero: '1', zona: 'interior', token: 'a'.repeat(32) }, { id: 'm2', numero: '2', zona: 'terraza', token: 'b'.repeat(32) }],
      restaurante_qr_menu_guardar: a => ({ ok: true, total: (a.p_ids || []).length }),
      restaurante_qr_regenerar: () => ({ ok: true, token: 'c'.repeat(32) }),
    };
  });
  await page.goto(base + '/restaurante-qr.html'); await page.waitForSelector('#qrs .qr');
  verificar(await page.locator('#qrs .qr img').count() === 2, `${tag}: un QR por mesa`);
  verificar(await page.locator('#lista .prod').count() === 2, `${tag}: solo salen platillos vendibles (el insumo no aparece)`);
  verificar(!(await page.locator('#lista').innerHTML()).includes('<img src=x'), `${tag}: el nombre del platillo no ejecuta código`);
  verificar(await page.evaluate(() => window.__xss !== 1), `${tag}: sin XSS`);
  await page.click('#sw-b');
  verificar((await page.textContent('#toast')).includes('Primero elige'), `${tag}: no deja encender sin menú`);
  await page.click('#sel-todo'); await page.click('#menu-guardar');
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('Menú guardado'));
  const l = await log(page);
  const g = l.find(x => x.op === 'rpc' && x.tabla === 'restaurante_qr_menu_guardar');
  verificar(g && g.datos.p_ids.length === 2 && !g.datos.p_ids.includes('p-harina'), `${tag}: guarda solo los 2 platillos elegidos`);
  await page.click('#sw-b'); await page.waitForFunction(() => document.getElementById('sw-t').textContent === 'Encendido');
  const d = await db(page);
  verificar((d.restaurante_qr_config || []).some(c => c.activo === true && c.auth_user_id === UID), `${tag}: queda encendido en la configuración`);
  await page.click('[data-cambiar="m1"]'); await page.waitForFunction(() => document.getElementById('toast').textContent.includes('QR nuevo'));
  verificar((await log(page)).some(x => x.tabla === 'restaurante_qr_regenerar'), `${tag}: se puede cambiar el QR de una mesa`);
  await sinDesborde(page, `${tag} configuración`);
  verificar(page.__errores.length === 0, `${tag}: sin errores de JavaScript (${page.__errores.join(' | ')})`);
  await ctx.close();
}

/* ---- B) Menú público del cliente ---- */
async function pruebaMenu(browser, base, ancho, alto) {
  const tag = ancho < 500 ? 'celular' : 'computadora'; console.log(`\n▶ Menú público en ${tag}`);
  const { ctx, page } = await pagina(browser, base, ancho, alto, () => {
    window.__ESTADO = 'esperando'; window.__FALLA = 0;
    window.__RPC = {
      restaurante_qr_menu: a => a.p_token === 'T'.repeat(32) ? { ok: true, negocio: 'Fritanga Doña Tere', moneda: 'NIO', mesa: '7', mensaje: 'Gracias por visitarnos', max_unidades: 5, logo: null,
        productos: [{ id: 'p1', nombre: 'Carne asada <b>x</b>', descripcion: 'Con gallo pinto', categoria: 'Platos', precio: 260 }, { id: 'p2', nombre: 'Cerveza', descripcion: null, categoria: 'Bebidas', precio: 60 }] } : { ok: false, motivo: a.p_token === 'PAUSA' ? 'pausado' : 'qr' },
      restaurante_qr_pedir: a => { if (window.__FALLA-- > 0) throw new Error('red'); window.__PEDIDOS = (window.__PEDIDOS || []).concat([a]); return { ok: true, estado: 'por_confirmar' }; },
      restaurante_qr_estado: () => ({ ok: true, estado: window.__ESTADO }),
    };
  });
  await page.goto(base + '/menu-qr.html?m=' + 'T'.repeat(32)); await page.waitForSelector('#v-menu:not(.oculto) .prod');
  verificar((await page.textContent('#neg')) === 'Fritanga Doña Tere' && (await page.textContent('#mesa')) === 'Mesa 7', `${tag}: muestra el negocio y la mesa`);
  verificar((await page.locator('#lista').innerHTML()).includes('&lt;b&gt;x'), `${tag}: el nombre se muestra como texto (sin código)`);
  verificar((await page.textContent('#lista')).includes('C$ 260.00'), `${tag}: el precio sale con el símbolo C$`);
  verificar(await page.locator('#ver-pedido').isDisabled(), `${tag}: sin platillos no se puede enviar`);
  for (let i = 0; i < 2; i++) await page.click('[data-mas="p1"]'); await page.click('[data-mas="p2"]');
  verificar((await page.textContent('#ver-pedido')).includes('3') && (await page.textContent('#ver-pedido')).includes('580.00'), `${tag}: total correcto (2×260 + 60 = 580)`);
  for (let i = 0; i < 4; i++) await page.click('[data-mas="p2"]');   // intenta pasar el máximo (5)
  verificar((await page.textContent('#ver-pedido')).includes('· 5 ·'), `${tag}: respeta el máximo de platillos (5)`);
  await page.click('#ver-pedido'); await page.fill('#h-nom', 'Ana');
  await page.evaluate(() => { window.__FALLA = 1; });   // primer envío falla por red
  await page.click('#h-enviar'); await page.waitForSelector('#h-err:not(.oculto)');
  verificar((await page.textContent('#h-err')).includes('no se duplicará'), `${tag}: si se corta la señal avisa y permite reintentar`);
  await page.click('#h-enviar'); await page.waitForSelector('#v-seg:not(.oculto)');
  const pedidos = await page.evaluate(() => window.__PEDIDOS);
  verificar(pedidos.length === 1 && pedidos[0].p_items.length === 2 && pedidos[0].p_items.every(i => i.precio === undefined), `${tag}: envía solo producto y cantidad (nunca precios)`);
  verificar(pedidos[0].p_ref && pedidos[0].p_ref.length >= 8, `${tag}: manda una referencia para no duplicar`);
  verificar((await page.textContent('#s-t')).includes('Esperando confirmación'), `${tag}: queda "esperando confirmación"`);
  await page.evaluate(() => { window.__ESTADO = 'preparando'; }); await page.waitForFunction(() => document.getElementById('s-t').textContent.includes('preparando'), null, { timeout: 9000 });
  await page.evaluate(() => { window.__ESTADO = 'listo'; }); await page.waitForFunction(() => document.getElementById('s-t').textContent.includes('listo'), null, { timeout: 9000 });
  verificar(true, `${tag}: sigue el pedido hasta "listo"`);
  await page.reload(); await page.waitForSelector('#v-seg:not(.oculto)');
  verificar(true, `${tag}: al recargar sigue mostrando su pedido`);
  await sinDesborde(page, `${tag} menú`);
  verificar(page.__errores.length === 0, `${tag}: sin errores de JavaScript (${page.__errores.join(' | ')})`);
  const p2 = await ctx.newPage(); await p2.goto(base + '/menu-qr.html?m=malo');
  await p2.waitForSelector('#v-error:not(.oculto)'); verificar((await p2.textContent('#e-t')).includes('no es válido'), `${tag}: QR inválido muestra mensaje claro`);
  const p3 = await ctx.newPage(); await p3.goto(base + '/menu-qr.html?m=PAUSA');
  await p3.waitForSelector('#v-error:not(.oculto)'); verificar((await p3.textContent('#e-t')).includes('pausados'), `${tag}: QR apagado muestra "pausado"`);
  await ctx.close();
}

/* ---- C) En vivo + confirmación del mesero ---- */
async function pruebaVivo(browser, base, ancho, alto) {
  const tag = ancho < 500 ? 'celular' : 'computadora'; console.log(`\n▶ En vivo y confirmación en ${tag}`);
  const init = () => {
    window.__SEED.restaurante_qr_config = [{ auth_user_id: 'u-prueba-0000-0000-000000000001', activo: true }];
    window.__PEND = [{ id: 'ped1', mesa_id: 'm1', mesa: '1', zona: 'interior', cliente: 'Ana', nota: 'sin cebolla', total: 320, items: [{ nombre: 'Carne asada', cantidad: 1, precio: 260 }, { nombre: 'Cerveza', cantidad: 1, precio: 60, nota: 'bien fría' }] }];
    window.__RPC = {
      restaurante_qr_pendientes: () => window.__PEND,
      restaurante_qr_confirmar: a => { window.__PEND = window.__PEND.filter(p => p.id !== a.p_pedido_id); window.__OK = (window.__OK || []).concat([a]); return { ok: true, mesa: '1', comanda_id: 'com-x' }; },
      restaurante_qr_rechazar: a => { window.__PEND = window.__PEND.filter(p => p.id !== a.p_pedido_id); window.__NO = (window.__NO || []).concat([a]); return { ok: true }; },
    };
  };
  // Mesas: aviso de pedidos por confirmar + refresco en vivo
  let { ctx, page } = await pagina(browser, base, ancho, alto, init);
  await page.goto(base + '/restaurante-mesas.html'); await esperarListo(page);
  await page.waitForSelector('#rv-qr button[data-rv="abrir"]', { timeout: 15000 });
  verificar((await page.textContent('#rv-qr')).includes('1 por confirmar'), `${tag} mesas: avisa que hay 1 pedido por confirmar`);
  verificar((await page.textContent('#rv-marca')).includes('En vivo'), `${tag} mesas: indicador "En vivo" encendido`);
  await page.click('[data-rv="abrir"]');
  verificar((await page.textContent('#rv-qr')).includes('Carne asada') && (await page.textContent('#rv-qr')).includes('bien fría'), `${tag} mesas: el mesero ve platillos y notas del pedido`);
  await sinDesborde(page, `${tag} mesas con panel`);
  await page.click('[data-rv="ok"]'); await page.waitForFunction(() => (window.__OK || []).length === 1);
  verificar(await page.evaluate(() => window.__OK[0].p_pedido_id === 'ped1' && window.__OK[0].p_quien === 'Jack'), `${tag} mesas: confirmar envía el pedido y quién lo confirmó`);
  await page.waitForFunction(() => !document.querySelector('#rv-qr [data-rv="ok"]'), null, { timeout: 5000 });
  verificar(true, `${tag} mesas: el pedido confirmado sale de la lista`);
  // En vivo: otra pantalla cambia la mesa 2 → aquí se actualiza sin tocar nada
  const antes = await page.locator('.hab-card, .mesa-card, [data-mesa-id]').count();
  await page.evaluate(() => { const d = JSON.parse(sessionStorage.getItem('__DB') || 'null') || JSON.parse(JSON.stringify(window.__SEED)); d.restaurante_mesas.find(m => m.id === 'm2').estado = 'ocupada'; sessionStorage.setItem('__DB', JSON.stringify(d)); window.__PGH.forEach(h => h.cb({})); });
  await page.waitForFunction(() => /Ocupada/i.test(document.body.innerText) && document.body.innerText.match(/Ocupada/gi).length >= 1, null, { timeout: 5000 });
  const tablas = await page.evaluate(() => [...new Set(window.__PGH.map(h => h.tabla))].sort().join(','));
  verificar(tablas === 'restaurante_comanda_items,restaurante_comandas,restaurante_mesas,restaurante_qr_pedidos', `${tag} mesas: escucha en vivo las 4 tablas (${tablas})`);
  verificar((await page.evaluate(() => window.__PGH[0].filtro)).includes('auth_user_id=eq.'), `${tag} mesas: solo escucha lo de su propio negocio`);
  verificar(page.__errores.length === 0, `${tag} mesas: sin errores de JavaScript (${page.__errores.join(' | ')})`);
  await ctx.close();

  // Comandas: rechazar
  ({ ctx, page } = await pagina(browser, base, ancho, alto, init));
  await page.goto(base + '/restaurante-comandas.html'); await esperarListo(page);
  await page.waitForSelector('[data-rv="abrir"]'); await page.click('[data-rv="abrir"]'); await page.click('[data-rv="no"]');
  await page.waitForFunction(() => (window.__NO || []).length === 1);
  verificar(true, `${tag} comandas: se puede rechazar un pedido`);
  // En vivo: llega una comanda nueva (otro mesero) → aparece sola
  await page.evaluate(() => { const d = JSON.parse(sessionStorage.getItem('__DB') || 'null') || JSON.parse(JSON.stringify(window.__SEED)); d.restaurante_comandas.push({ id: 'com-n', auth_user_id: 'u-prueba-0000-0000-000000000001', mesa_id: 'm1', estado: 'enviada', ronda_actual: 1, numero_comensales: 1, created_at: new Date().toISOString() }); sessionStorage.setItem('__DB', JSON.stringify(d)); window.__PGH.forEach(h => h.cb({})); });
  await page.waitForSelector('#com-grid .hab-card', { timeout: 5000 });
  verificar(true, `${tag} comandas: una comanda nueva aparece sola, sin recargar`);
  verificar(page.__errores.length === 0, `${tag} comandas: sin errores de JavaScript (${page.__errores.join(' | ')})`);
  await ctx.close();

  // Cocina: se actualiza sola y NO muestra el panel de confirmar
  ({ ctx, page } = await pagina(browser, base, ancho, alto, init));
  await page.goto(base + '/restaurante-cocina.html'); await esperarListo(page);
  await page.waitForSelector('#rv-marca');
  await page.evaluate(() => { const d = JSON.parse(sessionStorage.getItem('__DB') || 'null') || JSON.parse(JSON.stringify(window.__SEED)); d.restaurante_comandas.push({ id: 'com-k', auth_user_id: 'u-prueba-0000-0000-000000000001', mesa_id: 'm1', estado: 'enviada', ronda_actual: 1, numero_comensales: 1, created_at: new Date().toISOString() });
    d.restaurante_comanda_items.push({ id: 'i-k', auth_user_id: 'u-prueba-0000-0000-000000000001', comanda_id: 'com-k', producto_id: 'p-carne', nombre_producto: 'Carne asada', cantidad: 2, precio_unitario: 260, estado: 'en_preparacion', ronda: 1, created_at: new Date().toISOString() });
    sessionStorage.setItem('__DB', JSON.stringify(d)); window.__PGH.forEach(h => h.cb({})); });
  await page.waitForFunction(() => document.body.innerText.includes('Carne asada'), null, { timeout: 5000 });
  verificar(true, `${tag} cocina: el pedido confirmado aparece solo en cocina`);
  verificar(await page.locator('#rv-qr').count() === 0, `${tag} cocina: no muestra el panel de confirmar (solo mesero)`);
  verificar(page.__errores.length === 0, `${tag} cocina: sin errores de JavaScript (${page.__errores.join(' | ')})`);
  await ctx.close();
}

/* ---- D) Apagado: si el negocio no usa QR, nada cambia en las pantallas ---- */
async function pruebaApagado(browser, base) {
  console.log('\n▶ Sin QR encendido, las pantallas quedan como estaban');
  const { ctx, page } = await pagina(browser, base, 1280, 900, () => { window.__RPC = { restaurante_qr_pendientes: () => { window.__LLAMO = true; return []; } }; });
  await page.goto(base + '/restaurante-comandas.html'); await esperarListo(page); await page.waitForSelector('#rv-marca', { timeout: 10000 });
  verificar(await page.locator('#rv-qr').count() === 0, 'apagado: no aparece el botón de pedidos por QR');
  verificar(await page.evaluate(() => !window.__LLAMO), 'apagado: ni siquiera consulta pedidos QR');
  verificar(page.__errores.length === 0, `apagado: sin errores de JavaScript (${page.__errores.join(' | ')})`);
  await ctx.close();
}

(async () => {
  const srv = servidor(); const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    await pruebaConfig(browser, base, 1280, 900); await pruebaConfig(browser, base, 360, 740);
    await pruebaMenu(browser, base, 1280, 900); await pruebaMenu(browser, base, 360, 740);
    await pruebaVivo(browser, base, 1280, 900); await pruebaVivo(browser, base, 360, 740);
    await pruebaApagado(browser, base);
  } catch (e) { fallas.push('EXCEPCIÓN: ' + (e.stack || e)); console.error(e); }
  await browser.close(); srv.close();
  console.log(`\n${oks.length} verificaciones correctas, ${fallas.length} fallas`);
  if (fallas.length) { fallas.forEach(f => console.log(' -', f)); process.exitCode = 1; }
})();
