/* Pruebas en navegador (Chromium) de "Dispositivos autorizados" con base SIMULADA.
   NODE_PATH=/opt/node22/lib/node_modules node dispositivos/pruebas/navegador.js */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(RAIZ, 'clinica', 'pruebas', 'supabase-simulado.js'), 'utf8');
const fallas = [], oks = [];
const ok = (c, m) => { (c ? oks : fallas).push(m); if (!c) console.error('  ✗', m); else console.log('  ✓', m); };
const SES = (id, nombre, tipo, mods) => JSON.stringify({ id, nombre, tipo, modulos: mods, authUserId: UID });
function semilla() {
  return {
    configuracion_empresa: [{ id: 'c', auth_user_id: UID, nombre_comercial: 'T', moneda: 'C$', pais: 'NI', onboarding_completado: true }],
    usuarios: [{ id: 'u', auth_user_id: UID, nombre: 'J', multiusuario_activo: true, estado_cuenta: 'activa' }],
    perfiles_acceso: [{ id: 'adm', auth_user_id: UID, nombre: 'Dueño', tipo: 'admin', activo: true, es_principal: true },
      { id: 'caj', auth_user_id: UID, nombre: 'Cajero', tipo: 'restringido', activo: true, modulos: ['dashboard', 'ventas'] }],
    tutoriales_vistos: [],
  };
}
function servidor() {
  return http.createServer((req, res) => {
    const f = path.join(RAIZ, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0);
}
async function caso(browser, base, nombre, { estado, ses, fallar }, fn) {
  console.log('\n▶ ' + nombre);
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  await ctx.route('**/*', r => { const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (u.endsWith('.js') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
    return r.fulfill({ contentType: 'text/css', body: '' }); });
  await ctx.addInitScript(({ s, st, ses, fallar, UID }) => {
    window.__SEED = s; window.__RPC = window.__RPC || {};
    if (st) window.__RPC.dispositivos_estado = () => { if (fallar && sessionStorage.getItem('__off')) throw new Error('offline'); return st; };
    if (ses && !sessionStorage.getItem('n360_perfil_activo')) sessionStorage.setItem('n360_perfil_activo', ses);
  }, { s: semilla(), st: estado, ses, fallar, UID });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept());
  await page.goto(base + '/dashboard.html'); await page.waitForTimeout(1500);
  await fn(page); ok(errs.length === 0, 'sin errores de JS ' + errs.join('|'));
  await ctx.close();
}
const sesion = p => p.evaluate(() => sessionStorage.getItem('n360_perfil_activo'));
(async () => {
  const srv = servidor(), base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  const caj = SES('caj', 'Cajero', 'restringido', ['dashboard', 'ventas']);
  await caso(browser, base, 'Apagado: nada cambia', { estado: { habilitado: false }, ses: caj }, async p => {
    ok((await sesion(p)) !== null, 'el cajero sigue adentro'); });
  await caso(browser, base, 'Encendido, cajero sin equipos asignados: entra', { estado: { habilitado: true, dispositivo_id: null, restringidos: {} }, ses: caj }, async p => {
    ok((await sesion(p)) !== null, 'el cajero sigue adentro'); });
  await caso(browser, base, 'Cajero limitado y este equipo NO está autorizado: se le saca', { estado: { habilitado: true, dispositivo_id: null, restringidos: { caj: ['d1'] } }, ses: caj }, async p => {
    ok((await sesion(p)) === null, 'sesión del cajero cerrada'); ok(await p.isVisible('#pg-overlay, .pg-overlay, [class*=pg-card]'), 'se muestra el selector'); });
  await caso(browser, base, 'Cajero limitado y este equipo SÍ autorizado: entra', { estado: { habilitado: true, dispositivo_id: 'd1', restringidos: { caj: ['d1'] } }, ses: caj }, async p => {
    ok((await sesion(p)) !== null, 'el cajero sigue adentro'); });
  await caso(browser, base, 'Administrador nunca se limita', { estado: { habilitado: true, dispositivo_id: null, restringidos: { adm: [] , caj: [] } }, ses: SES('adm', 'Dueño', 'admin', []) }, async p => {
    ok((await sesion(p)) !== null, 'el admin sigue adentro'); });
  await caso(browser, base, 'Equipo quitado (lista vacía): cajero fuera', { estado: { habilitado: true, dispositivo_id: null, restringidos: { caj: [] } }, ses: caj }, async p => {
    ok((await sesion(p)) === null, 'sesión cerrada'); });
  // Pantalla de equipos: autorizar este equipo y asignar al cajero
  console.log('\n▶ Pantalla Equipos autorizados');
  {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
    await ctx.route('**/*', r => { const u = r.request().url();
      if (u.startsWith(base)) return r.continue();
      if (u.includes('supabase-js')) return r.fulfill({ contentType: 'application/javascript', body: MOCK });
      if (u.endsWith('.js') || u.includes('lucide')) return r.fulfill({ contentType: 'application/javascript', body: '' });
      return r.fulfill({ contentType: 'text/css', body: '' }); });
    await ctx.addInitScript(({ s }) => {
      s.perfiles_acceso[0].codigo_configurado = true; window.__SEED = s;
      const devs = []; const asig = {};
      window.__RPC = {
        dispositivos_estado: () => ({ habilitado: true, dispositivo_id: devs[0] ? devs[0].id : null, restringidos: Object.fromEntries(Object.entries(asig).map(([k, v]) => [k, v])) }),
        admin_verificar_codigo: a => ({ ok: a.p_pin === '1234', perfil_id: 'adm', nombre: 'Dueño', principal: true, motivo: 'incorrecto' }),
        dispositivos_autorizar: a => { if (a.p_pin !== '1234') return { ok: false, motivo: 'incorrecto' }; devs.push({ id: 'd' + (devs.length + 1), nombre: a.p_nombre, activo: true, autorizado_por: 'Dueño', perfiles: [] }); return { ok: true, token: 'tok'.repeat(10), id: 'd1' }; },
        dispositivos_listar: () => devs.map(d => ({ ...d, perfiles: Object.keys(asig).filter(k => asig[k].includes(d.id)) })),
        dispositivos_asignar: a => { if (a.p_dispositivos.length) asig[a.p_perfil_id] = a.p_dispositivos; else delete asig[a.p_perfil_id]; window.__ASIG = JSON.stringify(asig); return { ok: true }; },
      };
    }, { s: semilla() });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('dialog', d => d.accept());
    await page.goto(base + '/dashboard.html'); await page.waitForSelector('#pg-manage-link', { timeout: 8000 });
    await page.evaluate(() => document.getElementById('pg-manage-link').click());
    await page.waitForSelector('#pg-pin-1'); await page.fill('#pg-pin-1', '1234'); await page.evaluate(() => document.getElementById('pg-pin-ok').click());
    await page.waitForSelector('#pg-equipos', { timeout: 8000 });
    ok(true, 'aparece el botón Equipos autorizados');
    await page.evaluate(() => document.getElementById('pg-equipos').click()); await page.waitForSelector('#pg-dp-autorizar');
    await page.fill('#pg-dp-nombre', 'Caja 1'); await page.fill('#pg-dp-pin', '0000'); await page.evaluate(() => document.getElementById('pg-dp-autorizar').click());
    await page.waitForTimeout(500); ok(/incorrecto/i.test(await page.textContent('body')), 'código malo: mensaje de error');
    await page.fill('#pg-dp-nombre', 'Caja 1'); await page.fill('#pg-dp-pin', '1234'); await page.evaluate(() => document.getElementById('pg-dp-autorizar').click());
    await page.waitForSelector('text=Este equipo quedó autorizado');
    ok(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('n360_disp_') && !k.startsWith('n360_dispc_'))), 'el token se guarda en el navegador');
    await page.evaluate(() => { document.querySelector('.pg-dp-chk').checked = true; }); await page.evaluate(() => document.querySelector('.pg-dp-guardar').click()); await page.waitForSelector('text=Guardado');
    ok((await page.evaluate(() => window.__ASIG)).includes('caj'), 'se asigna el cajero al equipo');
    ok(errs.length === 0, 'sin errores de JS ' + errs.join('|')); await ctx.close();
  }
  await browser.close(); srv.close();
  console.log(`\n${oks.length} bien, ${fallas.length} fallas`); process.exit(fallas.length ? 1 : 0);
})();
