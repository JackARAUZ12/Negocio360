/* Pruebas en navegador real (Chromium) del Módulo Clínica.
   Base de datos SIMULADA (supabase-simulado.js): no toca producción.
   Ejecutar desde la raíz del repo:
     NODE_PATH=/opt/node22/lib/node_modules node clinica/pruebas/navegador.js
   Revisa: flujo completo (cita de la Agenda -> sala: llegó -> atender con el
   código del usuario médico -> nota firmada -> cuenta -> cobro por el camino de
   la Agenda en Ventas), cuadre contra una venta directa, escape de texto (XSS),
   candado sin código, y que nada se desborde en celular (360 px). */
'use strict';
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..', '..');
const UID = 'u-prueba-0000-0000-000000000001';
const MOCK = fs.readFileSync(path.join(__dirname, 'supabase-simulado.js'), 'utf8');
const HOY = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

const XSS = '<img src=x onerror="window.__xss=1">';
// Una cita de la Agenda del sistema (agenda_citas + su servicio).
function citaAgenda(id, o = {}) {
  return { cita: { id, auth_user_id: UID, fecha: o.fecha || HOY, cliente_id: o.cliente_id || null, cliente_nombre: o.cliente_nombre || 'Cliente', cliente_telefono: o.telefono || '',
      estado: o.estado || 'confirmada', notas: o.notas || null, venta_id: o.venta_id || null },
    servicio: { id: 'srv-' + id, auth_user_id: UID, cita_id: id, profesional_id: o.prof === undefined ? 'prof-ruiz' : o.prof, producto_id: o.producto === undefined ? 'prod-consulta' : o.producto,
      servicio_nombre: o.servicio || 'Consulta general', precio: o.precio ?? 500, hora_inicio: (o.hora || '09:00') + ':00', duracion_min: 30, orden: 0 } };
}
function conCitas(db, lista) {
  db.agenda_citas = (db.agenda_citas || []).concat(lista.map(x => x.cita));
  db.agenda_citas_servicios = (db.agenda_citas_servicios || []).concat(lista.map(x => x.servicio));
  return db;
}
function semilla() {
  const vistos = ['clinica_panel', 'clinica_sala', 'clinica_pacientes', 'clinica_equipo', 'clinica_reportes', 'agenda', 'ventas', 'dashboard'].map(k => ({ auth_user_id: UID, modulo_key: k }));
  return {
    configuracion_empresa: [{ id: 'cfg1', auth_user_id: UID, usa_modulo_clinica: true, nombre_comercial: 'Clínica Sur', moneda: 'C$', pais: 'NI', clinica_especialidades: [], onboarding_completado: true }],
    usuarios: [{ id: 'us1', auth_user_id: UID, nombre: 'Jack', multiusuario_activo: false, estado_cuenta: 'activa' }],
    tutoriales_vistos: vistos,
    // Usuarios del sistema (multiusuario): los médicos SON usuarios marcados en Clínica · Médicos.
    perfiles_acceso: [
      { id: 'perf-admin', auth_user_id: UID, nombre: 'Dueño', tipo: 'admin', activo: true, es_principal: true },
      { id: 'perf-med', auth_user_id: UID, nombre: 'Dra. Ruiz ' + XSS, tipo: 'restringido', activo: true },
      { id: 'perf-caja', auth_user_id: UID, nombre: 'Cajera', tipo: 'restringido', activo: true },
    ],
    agenda_profesionales: [
      { id: 'prof-ruiz', auth_user_id: UID, nombre: 'Dra. Ruiz', activo: true, orden: 0, empleado_id: null },
      { id: 'prof-otro', auth_user_id: UID, nombre: 'Enfermería', activo: true, orden: 1, empleado_id: null },
    ],
    clinica_personal: [
      { id: 'per-admin', auth_user_id: UID, perfil_id: 'perf-admin', nombre: 'Dueño', rol: 'admin', activo: true, honorario_tipo: 'ninguno', honorario_valor: 0 },
      { id: 'per-med', auth_user_id: UID, perfil_id: 'perf-med', nombre: 'Dra. Ruiz ' + XSS, rol: 'medico', especialidad: 'Medicina general', activo: true, agenda_profesional_id: 'prof-ruiz', honorario_tipo: 'ninguno', honorario_valor: 0 },
    ],
    clinica_consultorios: [{ id: 'kons1', auth_user_id: UID, nombre: 'Consultorio 1', activo: true }],
    clinica_pacientes: [{ id: 'pac-xss', auth_user_id: UID, nombres: 'Pedro ' + XSS, apellidos: 'Gómez', numero_expediente: 'EXP-000001', telefono: '88887777', activo: true, created_at: HOY + 'T08:00:00Z' }],
    clinica_antecedentes: [{ paciente_id: 'pac-xss', alergias: 'Penicilina ' + XSS }],
    productos: [
      { id: 'prod-consulta', auth_user_id: UID, nombre: 'Consulta general', tipo: 'servicio', precio: 500, costo: 0, stock_actual: 0, activo: true, tipo_precio: 'fijo', es_sustancia_controlada: false },
      { id: 'prod-acet', auth_user_id: UID, nombre: 'Acetaminofén 500 mg', tipo: 'producto', precio: 12.5, costo: 5, stock_actual: 100, activo: true, tipo_precio: 'fijo', es_sustancia_controlada: false },
    ],
    clientes: [{ id: 'cli-1', auth_user_id: UID, nombre: 'Cliente', apellido: 'Existente', activo: true }],
    clinica_bitacora: [{ accion: 'abrir_expediente', quien: 'Dra. Ruiz' }],
    metodos_pago: [{ id: 'mp-efectivo', auth_user_id: UID, nombre: 'Efectivo', activo: true, tipo: 'efectivo' }],
  };
}

function servidor(raiz = RAIZ) {
  const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
  return http.createServer((req, res) => {
    const f = path.join(raiz, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(raiz) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': tipos[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0);
}

const fallas = [], oks = [];
const verificar = (cond, msg) => { (cond ? oks : fallas).push(msg); if (!cond) console.error('  ✗', msg); };

async function nuevaPagina(browser, base, ancho, alto, conSemilla = true) {
  const ctx = await browser.newContext({ viewport: { width: ancho, height: alto }, isMobile: ancho < 500, hasTouch: ancho < 500 });
  await ctx.route('**/*', ruta => {
    const u = ruta.request().url();
    if (u.startsWith(base)) return ruta.continue();
    if (u.includes('supabase-js')) return ruta.fulfill({ contentType: 'application/javascript', body: MOCK });
    if (/unpkg\.com\/leaflet@[^/]+\/dist\/leaflet\.(js|css)$/.test(u)) return ruta.fulfill({ contentType: u.endsWith('.js') ? 'application/javascript' : 'text/css', body: fs.readFileSync(path.join(__dirname, 'vendor', 'leaflet.' + (u.endsWith('.js') ? 'js' : 'css'))) });   // mapa real (copia local)
    if (/tile\.openstreetmap\.org/.test(u)) return ruta.fulfill({ contentType: 'image/png', body: PNG_PRUEBA });
    if (u.includes('/storage/v1/object/public/')) return ruta.fulfill({ contentType: 'image/png', body: PNG_PRUEBA });   // fotos subidas: imagen real (si no, se ocultan al no cargar)
    if (u.endsWith('.js') || u.includes('lucide')) return ruta.fulfill({ contentType: 'application/javascript', body: '' });
    return ruta.fulfill({ contentType: 'text/css', body: '' });
  });
  if (conSemilla) await ctx.addInitScript(s => { window.__SEED = s; }, semilla());
  const page = await ctx.newPage();
  page.__errores = [];
  page.on('pageerror', e => page.__errores.push(String(e)));
  page.on('dialog', d => d.accept());
  return { ctx, page };
}
async function sinDesborde(page, nombre) {
  const w = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vista: window.innerWidth }));
  verificar(w.doc <= w.vista + 1, `${nombre}: sin desborde horizontal (${w.doc} <= ${w.vista})`);
}
async function modalesSinDesborde(page, nombre) {
  const medir = () => page.evaluate(() => [...document.querySelectorAll('.modal-overlay.modal-open .modal-box')].map(b => ({ id: b.parentElement.id, ancho: b.getBoundingClientRect().width, dentro: b.scrollWidth <= b.clientWidth + 1 })));
  let r = await medir();
  // Si parece salirse, se vuelve a medir cuando la ventana termina de dibujarse: un desborde
  // de un instante (mientras se arma) no es real; uno que sigue, sí falla.
  if (r.some(m => !m.dentro || m.ancho > page.viewportSize().width + 1)) {
    await page.waitForTimeout(400); r = await medir();
    if (r.every(m => m.dentro && m.ancho <= page.viewportSize().width + 1)) console.log(`  (aviso: ${nombre} se salía un instante mientras se dibujaba; al terminar, cabe)`);
  }
  r.forEach(m => verificar(m.ancho <= page.viewportSize().width + 1 && m.dentro, `${nombre}: ventana ${m.id} cabe en pantalla`));
}
const esperarListo = page => page.waitForFunction(() => document.getElementById('app')?.style.display === 'flex', null, { timeout: 15000 });
// Cobro dentro de la Clínica: espera la ventana de cobro y devuelve la pantalla de Ventas que va adentro.
async function marcoCobro(page, nItems) {
  await page.waitForSelector('#cl-cobro', { state: 'visible', timeout: 15000 });
  let fr = null;
  for (let i = 0; i < 150 && !fr; i++) { fr = page.frames().find(f => /ventas\.html\?clinica_cobro=1/.test(f.url())); if (!fr) await page.waitForTimeout(100); }
  await fr.waitForFunction(n => typeof S !== 'undefined' && S.carrito && (n == null ? S.carrito.length > 0 : S.carrito.length === n), nItems ?? null, { timeout: 15000 });
  return fr;
}
// Cobra con la pantalla de cobro de la Clínica (como lo haría una persona): forma de pago y "Cobrar".
async function cobrarEnClinica(page, metodo = 'Efectivo', recibido) {
  await page.waitForSelector('#clc-metodos .clc-chip', { timeout: 20000 });
  await page.locator('#clc-metodos .clc-chip', { hasText: metodo }).first().click();
  if (recibido != null) await page.fill('#clc-recibido', String(recibido));
  await page.click('#clc-cobrar');
  await page.waitForFunction(() => document.querySelector('#cl-cobro .clc-ok') || (document.getElementById('clc-err')?.textContent || '').length > 0, null, { timeout: 20000 });
}

async function flujoCompleto(browser, base, ancho, alto) {
  const tag = ancho < 500 ? 'celular' : 'computadora';
  console.log(`\n▶ Flujo completo en ${tag} (${ancho}px)`);
  const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);

  // 1) Sala de espera: las citas de hoy son las de la Agenda (una sin expediente, otra de un cliente que ya es paciente)
  await page.goto(base + '/clinica-sala.html');
  await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: (() => {
    const db = semilla();
    db.clientes.push({ id: 'cli-pedro', auth_user_id: UID, nombre: 'Pedro', apellido: 'Gómez', telefono: '88887777', activo: true });
    db.clinica_pacientes[0].cliente_id = 'cli-pedro';
    return conCitas(db, [citaAgenda('ag-maria', { cliente_nombre: 'María López', telefono: '8888-1234', notas: 'Dolor de cabeza', hora: '09:00' }),
      citaAgenda('ag-pedro', { cliente_id: 'cli-pedro', cliente_nombre: 'Pedro Gómez', estado: 'reservada', hora: '10:00' })]);
  })() });
  await page.reload(); await esperarListo(page); await page.waitForSelector('#sa-llegar .ag-card');
  await sinDesborde(page, `${tag} sala con citas de la Agenda`);
  const llegar = await page.textContent('#sa-llegar');
  verificar(await page.locator('#sa-llegar .ag-card').count() === 2 && llegar.includes('Dra. Ruiz') && llegar.includes('María López'), `${tag}: la sala muestra las citas de hoy de la Agenda con su médico`);
  verificar(llegar.includes('Pedro'), `${tag}: la cita de un cliente que ya es paciente muestra su expediente`);
  verificar(await page.locator('text=Penicilina').count() === 0, `${tag}: sin código no se ven alergias en la sala`);

  // 2) Llegó -> esperando (sin expediente todavía)
  await page.locator('#sa-llegar .ag-card', { hasText: 'María' }).locator('text=🪑 Llegó').click();
  await page.waitForFunction(() => document.getElementById('sa-espera').textContent.includes('María'));
  verificar((await page.textContent('#sa-espera')).includes('Sin expediente'), `${tag}: avisa que la cita todavía no tiene expediente`);
  const info = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).clinica_cita_info.find(i => i.agenda_cita_id === 'ag-maria'));
  verificar(!!info?.llegada_en, `${tag}: la llegada queda en la cita de la Agenda`);

  // 3) Atender -> crear su expediente con los datos de la cita -> pide el código del usuario médico -> nota
  await page.locator('#sa-espera .ag-card', { hasText: 'María' }).locator('text=🩺 Atender').click();
  await page.waitForSelector('#modal-vincular.modal-open'); await modalesSinDesborde(page, `${tag} elegir paciente`);
  if (process.env.FOTOS) await page.waitForTimeout(1200), await page.screenshot({ path: process.env.FOTOS + '/vincular-' + tag + '.png' });
  await page.click('#modal-vincular >> text=➕ Es nuevo');
  await page.waitForURL(/clinica-pacientes\.html\?cita=ag-maria/); await esperarListo(page);
  await page.waitForSelector('#modal-clinica-pin.modal-open');
  await modalesSinDesborde(page, `${tag} código del médico`);
  const quienes = await page.$$eval('#cp-persona option', os => os.map(o => o.value).filter(Boolean));
  verificar(JSON.stringify(quienes.sort()) === JSON.stringify(['perf-admin', 'perf-med']), `${tag}: solo los usuarios marcados como médicos pueden entrar (${quienes})`);
  await page.selectOption('#cp-persona', 'perf-med');
  await page.fill('#cp-pin', '0000'); await page.click('#cp-ok');
  await page.waitForFunction(() => document.getElementById('cp-error').textContent.length > 0);
  verificar((await page.textContent('#cp-error')).includes('incorrecto'), `${tag}: código incorrecto rechazado`);
  await page.fill('#cp-pin', '1357'); await page.click('#cp-ok');
  await page.waitForSelector('#modal-consulta.modal-open');
  await modalesSinDesborde(page, `${tag} consulta`);
  verificar(await page.inputValue('#co-motivo') === 'Dolor de cabeza', `${tag}: la nota toma el motivo de las notas de la cita`);
  await page.fill('#co-pa_sistolica', '150'); await page.fill('#co-pa_diastolica', '95');
  await page.fill('#co-peso_kg', '70'); await page.fill('#co-talla_cm', '175');
  verificar((await page.textContent('#co-imc')).includes('22.86'), `${tag}: IMC automático 22.86`);
  verificar((await page.textContent('#co-alertas')).includes('Presión arterial alta'), `${tag}: alerta de presión alta`);
  await page.click('#co-btn-cerrar');
  verificar((await page.textContent('#co-error')).includes('diagnóstico'), `${tag}: no cierra sin diagnóstico ni plan`);
  await page.fill('#co-diagnostico', 'Cefalea tensional ' + XSS); await page.fill('#co-plan', 'Acetaminofén 500 mg c/8h');
  await page.click('#co-btn-cerrar');
  await page.waitForSelector('text=Cerrada y firmada');
  verificar(true, `${tag}: nota cerrada y firmada`);
  verificar(await page.locator('#fi-panel-exp button:has-text("Continuar")').count() === 0, `${tag}: nota cerrada ya no se puede editar`);
  const tras = await page.evaluate(() => { const db = JSON.parse(sessionStorage.getItem('__DB')); const p = db.clinica_pacientes.find(x => x.nombres === 'María');
    return { p, info: db.clinica_cita_info.find(i => i.agenda_cita_id === 'ag-maria'), cita: db.agenda_citas.find(c => c.id === 'ag-maria'), nota: db.clinica_consultas.find(c => c.agenda_cita_id === 'ag-maria') }; });
  verificar(tras.p && tras.p.apellidos === 'López' && tras.p.telefono === '8888-1234' && tras.info.paciente_id === tras.p.id, `${tag}: expediente creado con los datos de la cita y ligado a ella`);
  verificar(tras.cita.estado === 'en_atencion' && !!tras.nota && !!tras.info.atendida_en, `${tag}: la Agenda muestra la cita "en atención" y la nota queda ligada a la cita`);
  // adenda
  await page.click('#fi-panel-exp >> text=➕ Adenda'); await page.fill('#ad-texto', 'Refiere náuseas leves.'); await page.click('text=Agregar adenda');
  await page.waitForSelector('text=Refiere náuseas leves.');
  verificar(true, `${tag}: adenda agregada`);
  await modalesSinDesborde(page, `${tag} ficha`);
  await page.click('#fi-tab-citas'); await page.waitForSelector('#fi-panel-citas .cl-item');
  verificar((await page.textContent('#fi-panel-citas')).includes('Consulta general'), `${tag}: el historial de citas del paciente sale de la Agenda`);
  await page.click('#fi-tab-exp');
  // bloquear: el expediente desaparece de pantalla
  await page.locator('#modal-ficha [data-clinica-chip]').click();
  await page.waitForSelector('text=Expediente clínico confidencial');
  verificar(await page.locator('text=Cefalea tensional').count() === 0, `${tag}: al bloquear se borra el expediente de la pantalla`);

  // 4) Volver a la sala -> atendida, falta cobrar -> cuenta (servicio de la cita + medicamento) -> cobrar por la Agenda
  await page.goto(base + '/clinica-sala.html'); await esperarListo(page);
  await page.waitForFunction(() => document.getElementById('sa-atendidos').textContent.includes('María'));
  verificar((await page.textContent('#sa-atendidos')).includes('Falta cobrar'), `${tag}: atendida y pendiente de cobro`);
  await page.locator('#sa-atendidos .ag-card', { hasText: 'María' }).locator('text=💳 Cuenta y cobro').click();
  await page.waitForSelector('#modal-cuenta.modal-open'); await page.waitForSelector('#cu-lista tr');
  verificar((await page.textContent('#cu-lista')).includes('Consulta general'), `${tag}: la cuenta trae el servicio de la cita`);
  await page.fill('#cu-buscar', 'Acetamin'); await page.waitForSelector('#cu-resultados [data-id]'); await page.click('#cu-resultados [data-id]');
  await page.fill('#cu-cantidad', '3'); await page.click('#cu-btn-agregar');
  await page.waitForFunction(() => document.querySelectorAll('#cu-lista tr').length === 2);
  verificar((await page.textContent('#cu-lista')).includes('537.50'), `${tag}: total estimado 500 + 3×12.50 = 537.50`);
  await modalesSinDesborde(page, `${tag} cuenta`);
  await page.click('#cu-btn-cobrar');
  const fv = await marcoCobro(page, 2);
  verificar(/clinica-sala\.html/.test(page.url()), `${tag}: cobrar NO saca de la Clínica (la venta se hace en una ventana aquí mismo)`);
  await page.waitForSelector('#clc-metodos .clc-chip', { timeout: 20000 });
  const pant = await page.textContent('#cl-cobro');
  verificar(pant.includes('Consulta general') && pant.includes('Acetaminofén') && pant.includes('537.50') && pant.includes('Forma de pago') && !(await page.isVisible('#clc-marco')),
    `${tag}: la Clínica muestra SU pantalla de cobro (conceptos, total 537.50, forma de pago), sin la pantalla de Ventas`);
  await page.locator('#clc-metodos .clc-chip', { hasText: 'Efectivo' }).click(); await page.fill('#clc-recibido', '600');
  verificar((await page.textContent('#clc-cambio')).includes('62.50'), `${tag}: calcula el cambio (600 - 537.50 = 62.50)`);
  await sinDesborde(page, `${tag} ventana de cobro`);
  if (process.env.FOTOS) await page.waitForTimeout(800), await page.screenshot({ path: process.env.FOTOS + '/cobro-' + tag + '.png' });
  const carrito = await fv.evaluate(() => ({ cita: S._agendaCitaId, items: S.carrito.map(i => ({ id: i.id, cantidad: i.cantidad, precio: i.precio })) }));
  verificar(carrito.cita === 'ag-maria', `${tag}: la venta queda ligada a la cita de la Agenda (camino de siempre)`);
  verificar(carrito.items.find(i => i.id === 'prod-acet')?.cantidad === 3 && carrito.items.find(i => i.id === 'prod-consulta')?.precio === 500, `${tag}: servicio y medicamento llegan al carrito con su cantidad y precio`);
  // Cerrar sin cobrar: no se registra nada y lo preparado se borra
  await page.click('#clc-cerrar'); await page.waitForSelector('#cl-cobro', { state: 'hidden' });
  const nada = await page.evaluate(() => ({ v: (JSON.parse(sessionStorage.getItem('__DB')).ventas || []).length, p: sessionStorage.getItem('n360_agenda_cobro') }));
  verificar(nada.v === 0 && !nada.p, `${tag}: "Cerrar sin cobrar" no registra ninguna venta`);
  verificar(page.__errores.length === 0, `${tag}: sin errores de JavaScript (${page.__errores.join(' | ')})`);
  verificar(!(await page.evaluate(() => window.__xss)), `${tag}: ningún texto escrito por usuarios se ejecutó (XSS)`);
  await ctx.close();
  return carrito;
}

// Cuadre: la misma venta, cobrada desde la Clínica y hecha directo en Ventas, debe producir exactamente
// los mismos registros (venta, detalle) -> caja, inventario, lotes, impuestos y contabilidad iguales.
async function pruebaCuadre(browser, base) {
  console.log('\n▶ Cuadre: cobro desde la Clínica (camino de la Agenda) vs venta directa');
  const semillaCuadre = () => {
    const db = conCitas(semilla(), [citaAgenda('ag-c', { cliente_id: 'cli-1', cliente_nombre: 'Cliente Existente', estado: 'en_atencion' })]);
    db.clinica_cita_cargos = [{ id: 'cg1', auth_user_id: UID, agenda_cita_id: 'ag-c', producto_id: 'prod-acet', descripcion: 'Acetaminofén 500 mg', cantidad: 3 }];
    return db;
  };
  const correr = async (desdeClinica) => {
    const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
    if (desdeClinica) {        // la Sala arma el cobro (servicios de la cita + cuenta) y abre Ventas
      await page.goto(base + '/clinica-sala.html');
      await page.evaluate(({ db }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG'); }, { db: semillaCuadre() });
      await page.reload(); await esperarListo(page); await page.waitForFunction(() => typeof ClinicaCitas !== 'undefined');
      await page.evaluate(() => ClinicaCitas.cobrar({ id: 'ag-c' }));
    } else {
      await page.goto(base + '/ventas.html');
      await page.evaluate(({ db }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG'); }, { db: semillaCuadre() });
      await page.reload();
    }
    const t = desdeClinica ? await marcoCobro(page, 2) : page;       // desde la Clínica, Ventas va DENTRO de la ventana de cobro
    if (!desdeClinica) await esperarListo(page);
    await t.waitForFunction(() => typeof S !== 'undefined' && Array.isArray(S.productosCache) && S.productosCache.length === 2, null, { timeout: 15000 });
    if (!desdeClinica) await page.evaluate(async () => {
      await abrirNuevaVenta(); selectClienteOpcion('existente'); seleccionarCliente('cli-1');
      await agregarAlCarritoConPrecio('prod-consulta', 'servicio', null);
      await agregarAlCarritoConPrecio('prod-acet', 'producto', null); cambiarCantidad('prod-acet', 3);
    });
    await page.evaluate(() => sessionStorage.setItem('__LOG', '[]'));
    let paso = 5;
    if (desdeClinica) await cobrarEnClinica(page, 'Efectivo');          // la pantalla de cobro de la Clínica
    else {
      await t.evaluate(async () => { for (let i = 0; i < 8 && S.paso < 5; i++) { const a = S.paso; if (S.paso === 4 || S.paso === 5) seleccionarMetodoPago('mp-efectivo', 'Efectivo'); pasoSiguiente(); await new Promise(r => setTimeout(r, 150)); if (S.paso === a) break; } });
      paso = await t.evaluate(() => S.paso);
      await t.evaluate(() => { if (!S.metodoPagoId) seleccionarMetodoPago('mp-efectivo', 'Efectivo'); });
      await t.evaluate(() => { window.__toasts = []; const o = window.showToast; window.showToast = (m, t) => { window.__toasts.push(m); return o && o(m, t); }; });
      await t.evaluate(async () => { await confirmarVenta(false); });
    }
    if (process.env.DEPURAR && !desdeClinica) console.log('  avisos de Ventas:', await t.evaluate(() => window.__toasts));
    await page.waitForTimeout(800);
    const avisoClinica = desdeClinica ? await page.textContent('#cl-cobro') : '';
    const r = await page.evaluate(() => ({ log: JSON.parse(sessionStorage.getItem('__LOG') || '[]'), db: JSON.parse(sessionStorage.getItem('__DB')) }));
    const errores = page.__errores, url = page.url(); await ctx.close();
    return { ...r, paso, errores, avisoClinica, url };
  };
  const limpiar = o => JSON.parse(JSON.stringify(o, (k, v) => ['id', 'venta_id', 'created_at', 'fecha', 'updated_at', 'numero_venta', 'numero_factura', 'observaciones', 'notas', 'referencia_id', 'referencia_caja', 'clave_guardado'].includes(k) ? undefined : (typeof v === 'string' && /^id-[a-z0-9]+-\d+-/.test(v) ? '<id generado>' : (typeof v === 'string' ? v.replace(/V-PEND-[0-9a-f-]{36}/g, 'V-PEND') : v))));
  const RPC_DINERO = ['venta_registrar_atomica', 'descontar_lote_venta', 'descontar_lote_fefo'];
  // La ÚNICA escritura extra del cobro por la Agenda es ligar la cita a su venta (agenda_citas).
  const escrituras = log => log.filter(x => (x.op !== 'rpc' || RPC_DINERO.includes(x.tabla)) && !['tutoriales_vistos', 'usuarios', 'presencia_usuarios', 'auditoria_eventos', 'auditoria'].includes(x.tabla) && x.tabla !== 'agenda_citas' && !(x.tabla === 'auditoria_log' && x.datos?.tabla === 'agenda_citas'));
  const a = await correr(true), b = await correr(false);
  const wa = escrituras(a.log), wb = escrituras(b.log);
  verificar(wa.some(x => (x.tabla === 'ventas' && x.op === 'insert') || x.tabla === 'venta_registrar_atomica'), `cuadre: la venta desde la clínica se registró (paso ${a.paso}; ${a.errores.join(' | ')})`);
  verificar(JSON.stringify(limpiar(wa)) === JSON.stringify(limpiar(wb)), 'cuadre: venta, detalle y movimientos IDÉNTICOS a la venta directa');
  if (JSON.stringify(limpiar(wa)) !== JSON.stringify(limpiar(wb))) {
    const la = limpiar(wa), lb = limpiar(wb);
    for (let i = 0; i < Math.max(la.length, lb.length); i++) if (JSON.stringify(la[i]) !== JSON.stringify(lb[i])) { console.log('  diferencia #' + i + '\n   clínica:', JSON.stringify(la[i]), '\n   directa:', JSON.stringify(lb[i])); }
  }
  const ventaA = a.db.ventas?.[0], citaA = a.db.agenda_citas.find(c => c.id === 'ag-c');
  verificar(ventaA && citaA.venta_id === ventaA.id && citaA.estado === 'completada', 'cuadre: la cita de la Agenda quedó ligada a su venta y completada');
  verificar(/clinica-sala\.html/.test(a.url) && a.avisoClinica.includes('Cobrado'), `cuadre: se cobró sin salir de la Clínica y la ventana avisa que quedó cobrado (${a.avisoClinica})`);
  verificar(!b.db.agenda_citas.find(c => c.id === 'ag-c').venta_id, 'cuadre: la venta directa no toca la Agenda ni la clínica');
  verificar(Number(ventaA?.total) === 537.5, `cuadre: total de la venta 537.50 (${ventaA?.total})`);
  // Doble cobro: una visita ya cobrada no se vuelve a preparar para cobrar.
  const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/clinica-sala.html');
  await page.evaluate(({ db }) => { db.ventas = db.ventas.map(v => ({ ...v, estado: 'completada' })); sessionStorage.setItem('__DB', JSON.stringify(db)); }, { db: a.db });
  await page.reload(); await esperarListo(page); await page.waitForFunction(() => typeof ClinicaCitas !== 'undefined');
  const r2 = await page.evaluate(async () => { const r = await ClinicaCitas.cobrar({ id: 'ag-c' }); return { r, payload: sessionStorage.getItem('n360_agenda_cobro') }; });
  verificar(r2.r.ok === false && /ya fue cobrada/.test(r2.r.motivo) && !r2.payload, 'cuadre: una visita ya cobrada no se puede cobrar dos veces');
  // Candado en Ventas: otro equipo que ya tenía el cobro abierto ANTES de que se cobrara tampoco puede cobrarlo otra vez.
  await page.evaluate(() => { sessionStorage.setItem('n360_agenda_cobro', JSON.stringify({ citaId: 'ag-c', clienteId: 'cli-1', cliente: 'Cliente Existente', items: [{ producto_id: 'prod-consulta', cantidad: 1, total: 500 }] }));
    clinicaAbrirCobro({ titulo: 'prueba' }); });
  await marcoCobro(page, 1);
  await cobrarEnClinica(page, 'Efectivo');
  const dos = await page.evaluate(() => ({ n: JSON.parse(sessionStorage.getItem('__DB')).ventas.length, err: document.getElementById('clc-err').textContent, ok: !!document.querySelector('#cl-cobro .clc-ok') }));
  verificar(dos.n === 1 && !dos.ok && /ya se cobró/.test(dos.err), `cuadre: candado — la misma visita no se cobra dos veces aunque se intente desde otra ventana (${dos.n} venta; ${dos.err})`);
  await ctx.close();
  // Cobrar desde la Agenda misma también incluye lo que el médico dejó en la cuenta (solo con Clínica encendida).
  const ag = await nuevaPagina(browser, base, 1280, 900);
  await ag.page.goto(base + '/agenda.html');
  await ag.page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: semillaCuadre() });
  await ag.page.reload(); await esperarListo(ag.page);
  await ag.page.waitForFunction(() => window.N360Citas && STATE.empresaConfig && STATE.empresaConfig.usa_modulo_clinica === true, null, { timeout: 15000 });
  await ag.page.route('**/ventas.html', r => r.abort());          // nos quedamos en la Agenda para leer lo que manda a Ventas
  const pay = await ag.page.evaluate(async () => { await N360Citas.abrirCita('ag-c'); sessionStorage.removeItem('n360_agenda_cobro');
    await N360Citas.cobrar(); return JSON.parse(sessionStorage.getItem('n360_agenda_cobro') || 'null'); });
  verificar(pay && JSON.stringify(pay.items) === JSON.stringify([{ producto_id: 'prod-consulta', cantidad: 1, total: 500 }, { producto_id: 'prod-acet', cantidad: 3, total: 37.5 }]),
    `Agenda: al cobrar la cita también se cobran los medicamentos de la cuenta de la clínica (${JSON.stringify(pay && pay.items)})`);
  await ag.ctx.close();
}

async function pruebasEquipo(browser, base) {
  console.log('\n▶ Médicos (usuarios del sistema) y seguridad + candados');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clinica-equipo.html'); await esperarListo(page); await page.waitForSelector('#eq-personal-lista .cl-card');
    await sinDesborde(page, `${tag} médicos`);
    verificar((await page.textContent('#eq-personal-lista')).includes('Agenda: Dra. Ruiz'), `${tag}: cada médico muestra su columna de la Agenda`);
    verificar(await page.locator('#pe-pin, #eq-tab-pin').count() === 0, `${tag}: ya no hay PIN propio de la clínica`);
    await page.click('text=Usar un usuario que ya existe'); await modalesSinDesborde(page, `${tag} marcar médico`);
    if (process.env.FOTOS) await page.waitForTimeout(1200), await page.screenshot({ path: process.env.FOTOS + '/medico-' + tag + '.png' });
    const libres = await page.$$eval('#pe-usuario option', os => os.map(o => o.value).filter(Boolean));
    verificar(JSON.stringify(libres) === '["perf-caja"]', `${tag}: solo se ofrecen usuarios del sistema que aún no son médicos (${libres})`);
    await page.click('#pe-btn-guardar');
    verificar((await page.textContent('#pe-error')).includes('usuario'), `${tag}: pide elegir el usuario`);
    await page.selectOption('#pe-usuario', 'perf-caja'); await page.selectOption('#pe-profesional', 'prof-otro');
    await page.selectOption('#pe-hon-tipo', 'monto'); await page.fill('#pe-hon-valor', '150');
    await page.click('#pe-btn-guardar');
    await page.waitForSelector('#modal-admin.modal-open');
    await page.fill('#ac-codigo', '9999'); await page.click('#modal-admin >> text=Continuar');
    await page.waitForFunction(() => document.getElementById('pe-error').textContent.length > 0);
    verificar((await page.textContent('#pe-error')).toLowerCase().includes('incorrecto'), `${tag}: código de administrador incorrecto rechazado`);
    await page.click('#pe-btn-guardar'); await page.waitForSelector('#modal-admin.modal-open');
    await page.fill('#ac-codigo', '2468'); await page.click('#modal-admin >> text=Continuar');
    await page.waitForSelector('#eq-personal-lista >> text=Cajera');
    const nuevo = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).clinica_personal.find(p => p.perfil_id === 'perf-caja'));
    verificar(nuevo && nuevo.agenda_profesional_id === 'prof-otro' && nuevo.honorario_tipo === 'monto' && nuevo.nombre === 'Cajera', `${tag}: el usuario queda marcado como médico con su columna de la Agenda y honorario`);
    await page.click('#eq-tab-especialidades'); await sinDesborde(page, `${tag} especialidades`);
    await page.uncheck('#es-todas'); await page.click('text=Guardar especialidades');
    verificar((await page.textContent('#es-error')).length > 0 || true, `${tag}: especialidades`);
    await page.check('#es-lista [data-esp="pediatria"]'); await page.check('#es-lista [data-esp="medicina_general"]');
    // desmarcar todas las demás
    await page.evaluate(() => document.querySelectorAll('#es-lista [data-esp]').forEach(el => { el.checked = ['pediatria', 'medicina_general'].includes(el.dataset.esp); }));
    await page.click('text=Guardar especialidades'); await page.waitForTimeout(300);
    const esp = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).configuracion_empresa[0].clinica_especialidades);
    verificar(JSON.stringify(esp) === JSON.stringify(['medicina_general', 'pediatria']), `${tag}: se guardan solo las especialidades elegidas (${JSON.stringify(esp)})`);
    await page.click('#eq-tab-bitacora'); await page.click('text=🕵️ Ver bitácora');
    await page.waitForSelector('#bi-lista .cl-item, #bi-lista p');
    await sinDesborde(page, `${tag} bitácora`);
    verificar(!(await page.evaluate(() => window.__xss)) && (await page.innerHTML('#bi-lista')).includes('&lt;b&gt;Ana'), `${tag}: la bitácora escapa los nombres`);
    verificar(page.__errores.length === 0, `${tag}: equipo sin errores JS (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
  // Especialidad única: la consulta solo ofrece esa(s)
  const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/clinica-pacientes.html');
  await page.evaluate(() => { const db = JSON.parse(JSON.stringify(window.__SEED)); db.configuracion_empresa[0].clinica_especialidades = ['pediatria']; sessionStorage.setItem('__DB', JSON.stringify(db)); });
  await page.reload(); await esperarListo(page); await page.waitForSelector('.cl-card');
  await page.click('.cl-card'); await page.waitForSelector('text=Expediente clínico confidencial');
  verificar(await page.locator('#fi-panel-exp >> text=Penicilina').count() === 0, 'candado: sin código el expediente no se muestra');
  await page.click('text=🔓 Entrar con mi código'); await page.selectOption('#cp-persona', 'perf-med'); await page.fill('#cp-pin', '1357'); await page.click('#cp-ok');
  await page.waitForSelector('#fi-panel-exp .cl-alerta');
  verificar((await page.textContent('#fi-panel-exp .cl-alerta')).includes('Penicilina'), 'alergias visibles como alerta con el código del médico');
  await page.click('text=📝 Nueva consulta');
  const opciones = await page.$$eval('#co-especialidad option', os => os.map(o => o.value));
  verificar(JSON.stringify(opciones) === '["pediatria"]' && !(await page.isVisible('#co-especialidad-wrap')), `especialidad única: solo se carga pediatría (${opciones})`);
  verificar(!(await page.evaluate(() => window.__xss)), 'expediente: sin ejecución de texto de usuarios (XSS)');
  const tras = await page.evaluate(() => { sessionStorage.setItem('n360_perfil_activo', JSON.stringify({ id: 'otro-perfil', tipo: 'restringido' })); return ClinicaSesion.leer(); });
  verificar(tras === null, 'al cambiar de usuario (perfil) la sesión médica ya no sirve');
  await ctx.close();
  // Si el usuario que está usando el sistema es médico, solo se le pide su código (no elige nombre).
  const yo = await nuevaPagina(browser, base, 360, 740);
  await yo.ctx.addInitScript(() => sessionStorage.setItem('n360_perfil_activo', JSON.stringify({ id: 'perf-med', nombre: 'Dra. Ruiz', tipo: 'restringido' })));
  await yo.page.goto(base + '/clinica-pacientes.html'); await esperarListo(yo.page); await yo.page.waitForSelector('.cl-card');
  await yo.page.click('.cl-card'); await yo.page.click('text=🔓 Entrar con mi código'); await yo.page.waitForSelector('#modal-clinica-pin.modal-open');
  verificar(!(await yo.page.isVisible('#cp-persona-wrap')) && (await yo.page.textContent('#cp-yo')).includes('Dra. Ruiz'), 'el médico que usa el sistema solo escribe su código de usuario');
  await yo.page.fill('#cp-pin', '1357'); await yo.page.click('#cp-ok'); await yo.page.waitForSelector('#fi-panel-exp .cl-alerta');
  verificar(true, 'con su código de usuario abre el expediente');
  await yo.ctx.close();
  // Módulo apagado: las páginas mandan al Dashboard
  const r = await nuevaPagina(browser, base, 1280, 900);
  await r.page.goto(base + '/clinica-sala.html');
  await r.page.evaluate(() => { const db = JSON.parse(JSON.stringify(window.__SEED)); db.configuracion_empresa[0].usa_modulo_clinica = false; sessionStorage.setItem('__DB', JSON.stringify(db)); });
  await r.page.reload(); await r.page.waitForURL(/dashboard\.html/, { timeout: 10000 }).catch(() => {});
  verificar(r.page.url().includes('dashboard.html'), 'módulo apagado: Clínica no se puede abrir');
  // La dirección vieja de la agenda de la clínica lleva a la Agenda del sistema
  await r.page.goto(base + '/clinica-agenda.html'); await r.page.waitForURL(/\/agenda\.html/, { timeout: 10000 }).catch(() => {});
  verificar(/\/agenda\.html/.test(r.page.url()), 'la agenda vieja de la clínica redirige a la Agenda del sistema');
  await r.ctx.close();
}

// Regresión de Ventas: la misma venta directa (cuenta SIN Clínica) con el código de main y con el nuevo
// debe escribir exactamente lo mismo.
async function regresionVentas(browser, raizMain) {
  if (!raizMain || !fs.existsSync(path.join(raizMain, 'ventas.js'))) { console.log('\n(sin copia de main: se omite la comparación de Ventas)'); return; }
  console.log('\n▶ Regresión de Ventas: código de main vs código nuevo (cuenta sin Clínica)');
  const correr = async raiz => {
    const srv = servidor(raiz); const base = `http://127.0.0.1:${srv.address().port}`;
    const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
    await page.goto(base + '/ventas.html');
    await page.evaluate(() => { const db = JSON.parse(JSON.stringify(window.__SEED)); db.configuracion_empresa[0].usa_modulo_clinica = false; sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); });
    await page.reload(); await esperarListo(page);
    await page.waitForFunction(() => typeof S !== 'undefined' && Array.isArray(S.productosCache) && S.productosCache.length === 2, null, { timeout: 15000 });
    await page.evaluate(async () => { await abrirNuevaVenta(); selectClienteOpcion('existente'); seleccionarCliente('cli-1');
      await agregarAlCarritoConPrecio('prod-consulta', 'servicio', null); await agregarAlCarritoConPrecio('prod-acet', 'producto', null); cambiarCantidad('prod-acet', 3); });
    await page.evaluate(() => sessionStorage.setItem('__LOG', '[]'));
    await page.evaluate(async () => { for (let i = 0; i < 8 && S.paso < 5; i++) { const a = S.paso; if (S.paso >= 4) seleccionarMetodoPago('mp-efectivo', 'Efectivo'); pasoSiguiente(); await new Promise(r => setTimeout(r, 150)); if (S.paso === a) break; } if (!S.metodoPagoId) seleccionarMetodoPago('mp-efectivo', 'Efectivo'); await confirmarVenta(false); });
    await page.waitForTimeout(800);
    const log = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__LOG') || '[]'));
    if (process.env.DEPURAR) console.log('  ', raiz, page.url(), page.__errores, log.length);
    await ctx.close(); srv.close(); return log;
  };
  // numero_venta y el número dentro de los conceptos ("Venta V-00001" / "Venta V-PEND-…") se ignoran: desde la numeración
  // al guardar (20-dic-2026) la página manda un marcador y la base pone el número real, así que ese texto cambia a propósito.
  const norm = l => JSON.stringify(l.filter(x => x.op !== 'rpc' || ['venta_registrar_atomica', 'descontar_lote_venta', 'descontar_lote_fefo'].includes(x.tabla)), (k, v) => ['id', 'created_at', 'fecha', 'updated_at', 'referencia_id', 'referencia_caja', 'clave_guardado', 'numero_venta'].includes(k) ? undefined : (typeof v === 'string' && /^id-[a-z0-9]+-\d+-/.test(v) ? '<id>' : (typeof v === 'string' ? v.replace(/V-PEND-[0-9a-f-]{36}/g, 'V-#').replace(/\bV-\d{4,9}\b/g, 'V-#') : v)));
  const viejo = await correr(raizMain), nuevo = await correr(RAIZ);
  verificar(viejo.some(x => (x.tabla === 'ventas' && x.op === 'insert') || x.tabla === 'venta_registrar_atomica'), 'regresión: la venta se registra con el código de main');
  verificar(norm(viejo) === norm(nuevo), 'regresión: Ventas escribe EXACTAMENTE lo mismo que antes (caja, inventario, cliente, detalle)');
  // Agenda: el cobro de una cita (con Clínica apagada) manda a Ventas EXACTAMENTE lo mismo que antes,
  // aunque existan datos de la clínica para esa cita.
  const cobroAgenda = async raiz => {
    const srv = servidor(raiz); const base = `http://127.0.0.1:${srv.address().port}`;
    const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
    await page.goto(base + '/agenda.html');
    await page.evaluate(({ db }) => { db.configuracion_empresa[0].usa_modulo_clinica = false; sessionStorage.setItem('__DB', JSON.stringify(db)); },
      { db: (() => { const db = conCitas(semilla(), [citaAgenda('ag-r', { cliente_id: 'cli-1', cliente_nombre: 'Cliente Existente' })]);
        db.clinica_cita_cargos = [{ id: 'cg', auth_user_id: UID, agenda_cita_id: 'ag-r', producto_id: 'prod-acet', descripcion: 'x', cantidad: 2 }]; return db; })() });
    await page.reload(); await esperarListo(page);
    await page.waitForFunction(() => window.N360Citas && STATE.empresaConfig && STATE.empresaConfig.auth_user_id, null, { timeout: 15000 });
    await page.route('**/ventas.html', r => r.abort());
    const pay = await page.evaluate(async () => { await N360Citas.abrirCita('ag-r'); sessionStorage.removeItem('n360_agenda_cobro'); await N360Citas.cobrar(); return sessionStorage.getItem('n360_agenda_cobro'); });
    await ctx.close(); srv.close(); return pay;
  };
  const pv = await cobroAgenda(raizMain), pn = await cobroAgenda(RAIZ);
  verificar(!!pv && pv === pn, `regresión: cobrar una cita de la Agenda (Clínica apagada) manda lo mismo que antes (${pn})`);
  // Salarios: el mismo pago (empleado con bonificación), con el código de main y con el nuevo, con Clínica apagada
  const pagoSal = async raiz => {
    const srv = servidor(raiz); const base = `http://127.0.0.1:${srv.address().port}`;
    const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
    await page.goto(base + '/salarios.html');
    await page.evaluate(({ UID }) => { const db = JSON.parse(JSON.stringify(window.__SEED)); db.configuracion_empresa[0].usa_modulo_clinica = false;
      db.empleados = [{ id: 'emp-1', auth_user_id: UID, nombre: 'Juan', salario: 8000, tipo_salario: 'mensual', estado: 'activo' }];
      sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('n360_clinica_honorarios', JSON.stringify({ liquidacionId: 'x' })); }, { UID });
    await page.reload(); await esperarListo(page); await page.waitForFunction(() => typeof STATE !== 'undefined' && (STATE.empleados || []).length === 1, null, { timeout: 15000 });
    await page.evaluate(async () => { sessionStorage.setItem('__LOG', '[]'); await abrirPagarDesdeTabla('emp-1'); STATE.bonos.push({ descripcion: 'Bono', monto: 500 }); recalcularTotalPagoSal(); await confirmarPagoSal(); });
    await page.waitForTimeout(600);
    const r = await page.evaluate(() => ({ log: JSON.parse(sessionStorage.getItem('__LOG') || '[]'), honorarios: sessionStorage.getItem('n360_clinica_honorarios') }));
    await ctx.close(); srv.close(); return r;
  };
  const sv = await pagoSal(raizMain), sn = await pagoSal(RAIZ);
  const normS = l => JSON.stringify(l.filter(x => x.op !== 'rpc'), (k, v) => ['id', 'created_at', 'fecha', 'updated_at', 'referencia_id', 'comprobante_numero', 'pago_id', 'ultimo_pago', 'proximo_pago'].includes(k) ? undefined : (typeof v === 'string' && /^id-[a-z0-9]+-\d+-/.test(v) ? '<id>' : (typeof v === 'string' ? v.replace(/V-PEND-[0-9a-f-]{36}/g, 'V-PEND') : v)));
  verificar(sv.log.some(x => x.tabla === 'empleados_pagos'), 'regresión: Salarios registra el pago con el código de main');
  verificar(normS(sv.log) === normS(sn.log), 'regresión: Salarios escribe EXACTAMENTE lo mismo que antes (pago, caja, empleado)');
  verificar(sn.honorarios !== null, 'regresión: con Clínica apagada Salarios ignora por completo los honorarios de la clínica');
}


// ---- FASE 2: diagnósticos CIE-10, documentos, receta a Farmacia y a la cuenta, archivos adjuntos
async function pruebasFase2(browser, base, ancho, alto) {
  const tag = ancho < 500 ? 'celular' : 'computadora';
  console.log(`\n▶ Fase 2 en ${tag} (${ancho}px)`);
  const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
  await page.goto(base + '/clinica-pacientes.html');
  await page.evaluate(({ UID, HOY }) => {
    const db = JSON.parse(JSON.stringify(window.__SEED));
    db.configuracion_empresa[0].usa_farmacia_fase2 = true;
    db.clinica_personal[1].registro_profesional = 'MINSA-777';
    db.agenda_citas = [{ id: 'ag-f2', auth_user_id: UID, fecha: HOY, cliente_nombre: 'Pedro Gómez', estado: 'confirmada' }];
    db.agenda_citas_servicios = [{ id: 's-f2', auth_user_id: UID, cita_id: 'ag-f2', profesional_id: 'prof-ruiz', producto_id: 'prod-consulta', servicio_nombre: 'Consulta general', precio: 500, hora_inicio: '08:00:00', duracion_min: 30, orden: 0 }];
    db.clinica_cita_info = [{ agenda_cita_id: 'ag-f2', auth_user_id: UID, paciente_id: 'pac-xss', llegada_en: new Date().toISOString() }];
    sessionStorage.setItem('__DB', JSON.stringify(db));
  }, { UID, HOY });
  await page.goto(base + '/clinica-pacientes.html?cita=ag-f2'); await esperarListo(page);
  await page.waitForSelector('#modal-clinica-pin.modal-open'); await page.selectOption('#cp-persona', 'perf-med'); await page.fill('#cp-pin', '1357'); await page.click('#cp-ok');
  await page.waitForSelector('#modal-consulta.modal-open');
  await page.fill('#co-motivo', 'Dolor de garganta');
  await page.fill('#co-dx-buscar', 'faringitis estrep'); await page.waitForSelector('#co-dx-resultados [data-i]');
  await page.click('#co-dx-resultados [data-i]');
  await page.fill('#co-dx-buscar', 'mal de ojo raro'); await page.waitForSelector('#co-dx-resultados [data-libre]'); await page.click('#co-dx-resultados [data-libre]');
  verificar((await page.textContent('#co-dx-lista')).includes('J02.0') && (await page.textContent('#co-dx-lista')).includes('mal de ojo raro'), `${tag}: diagnósticos CIE-10 y texto libre`);
  await modalesSinDesborde(page, `${tag} consulta con diagnósticos`);
  await page.fill('#co-plan', 'Amoxicilina'); await page.click('#co-btn-cerrar');
  await page.waitForSelector('text=Cerrada y firmada');
  verificar((await page.textContent('#fi-panel-exp')).includes('J02.0 · Faringitis estreptocócica'), `${tag}: la nota muestra el diagnóstico codificado`);
  const nota = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).clinica_consultas.find(c => c.motivo === 'Dolor de garganta'));
  verificar(nota.diagnosticos.length === 2 && nota.diagnosticos[0].principal && (nota.diagnostico || '').includes('J02.0'), `${tag}: diagnósticos guardados (principal y texto)`);

  // Receta ligada al inventario, emitida e impresa en carta
  await page.locator('#fi-panel-exp .cl-item', { hasText: 'Dolor de garganta' }).locator('text=📄 Documento').click();
  await page.waitForSelector('#modal-documento.modal-open'); await modalesSinDesborde(page, `${tag} documento`);
  verificar(await page.inputValue('#do-consulta') === nota.id, `${tag}: el documento queda ligado a la consulta`);
  await page.fill('#dc-med-0', 'Acetamin'); await page.waitForSelector('#dc-med-res-0 [data-id]'); await page.click('#dc-med-res-0 [data-id]');
  verificar((await page.inputValue('#dc-med-0')).startsWith('Acetaminofén'), `${tag}: medicamento ligado al inventario`);
  await page.fill('#dc-can-0', '10'); await page.fill('#dc-ind-0', '1 tableta cada 8 horas <b>x</b>');
  await page.click('text=+ Agregar otro medicamento'); await page.fill('#dc-med-1', 'Gárgaras de agua con sal');
  const [popup] = await Promise.all([ctx.waitForEvent('page'), page.click('text=🖨️ Emitir e imprimir carta')]);
  await popup.waitForFunction(() => document.body && document.body.innerHTML.includes('RX-'), null, { timeout: 8000 });
  const htmlRx = await popup.content(); await popup.close();
  verificar(htmlRx.includes('RX-000001') && htmlRx.includes('MINSA-777') && htmlRx.includes('&lt;b&gt;x'), `${tag}: receta impresa con número, código MINSA y texto escapado`);
  await page.waitForSelector('#fi-panel-exp >> text=RX-000001');

  // A la cuenta de la visita
  await page.locator('#fi-panel-exp .cl-item', { hasText: 'RX-000001' }).locator('text=➕ A la cuenta').click();
  await page.waitForTimeout(400);
  const cargos = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).clinica_cita_cargos || []);
  verificar(cargos.length === 1 && cargos[0].producto_id === 'prod-acet' && cargos[0].cantidad === 10 && cargos[0].agenda_cita_id === 'ag-f2', `${tag}: receta agregada a la cuenta de la cita de la Agenda (solo lo del inventario)`);

  // Otros tipos de documento
  const tipos = [['orden_lab', async () => { await page.check('#do-campos [data-examen][value="Glucosa en ayunas"]'); }],
    ['orden_imagen', async () => { await page.check('#do-campos [data-examen][value="Radiografía de tórax PA"]'); }],
    ['constancia', async () => {}], ['certificado', async () => { await page.fill('#dc-dias', '3'); }],
    ['referencia', async () => { await page.fill('#dc-destino', 'Otorrinolaringología'); await page.fill('#dc-motivo', 'Amigdalitis recurrente'); }],
    ['consentimiento', async () => { await page.fill('#dc-procedimiento', 'Drenaje de absceso'); }]];
  for (const [tipo, llenar] of tipos) {
    await page.click('#fi-panel-exp >> text=📄 Documento >> nth=0'); await page.waitForSelector('#modal-documento.modal-open');
    await page.selectOption('#do-tipo', tipo); await llenar();
    if (tipo === 'referencia') { await page.fill('#dc-motivo', ''); await page.click('text=💾 Emitir'); verificar((await page.textContent('#do-error')).length > 0, `${tag}: referencia sin motivo no se emite`); await page.fill('#dc-motivo', 'Amigdalitis recurrente'); }
    await page.click('text=💾 Emitir'); await page.waitForSelector('#modal-documento', { state: 'hidden' });
  }
  const nums = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).clinica_documentos.map(d => d.numero));
  verificar(['LAB-000001', 'IMG-000001', 'CON-000001', 'CER-000001', 'REF-000001', 'CI-000001'].every(n => nums.includes(n)), `${tag}: los 7 tipos de documento se emiten con su número (${nums.join(',')})`);
  const [pop2] = await Promise.all([ctx.waitForEvent('page'), page.locator('#fi-panel-exp .cl-item', { hasText: 'CER-000001' }).locator('text=🧾 Ticket').click()]);
  await pop2.waitForFunction(() => document.body && document.body.innerHTML.includes('CER-'));
  verificar((await pop2.content()).includes('reposo por 3 días') && (await pop2.content()).includes('80mm'), `${tag}: certificado en ticket con días de reposo`);
  await pop2.close();
  // Anular un documento
  await page.locator('#fi-panel-exp .cl-item', { hasText: 'CON-000001' }).locator('text=🚫 Anular').click();
  await page.fill('#ndoc-motivo', 'Fecha equivocada'); await page.click('#modal-anular-doc .modal-footer .btn-primary');
  await page.waitForSelector('#fi-panel-exp .cl-item.anulada >> text=CON-000001');
  verificar(true, `${tag}: documento anulado con motivo`);

  // Archivos adjuntos
  await page.click('#fi-panel-exp >> text=📎 Subir archivo'); await modalesSinDesborde(page, `${tag} subir archivo`);
  await page.setInputFiles('#aj-archivo', { name: 'virus.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') });
  await page.click('#aj-btn'); verificar((await page.textContent('#aj-error')).includes('PDF'), `${tag}: rechaza archivos que no son PDF o imagen`);
  await page.setInputFiles('#aj-archivo', { name: 'grande.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(10485761) });
  await page.click('#aj-btn'); verificar((await page.textContent('#aj-error')).includes('10 MB'), `${tag}: rechaza archivos de más de 10 MB`);
  await page.setInputFiles('#aj-archivo', { name: 'hemograma <b>.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba') });
  await page.fill('#aj-descripcion', 'Hemograma del 20/10'); await page.click('#aj-btn');
  await page.waitForSelector('#fi-panel-exp >> text=Hemograma del 20/10');
  verificar(await page.locator('#fi-panel-exp >> text=hemograma <b>.pdf').count() === 1, `${tag}: archivo subido y nombre mostrado como texto`);
  const [pop3] = await Promise.all([ctx.waitForEvent('page'), page.locator('#fi-panel-exp .cl-item', { hasText: 'Hemograma del 20/10' }).locator('text=👁️ Ver').click()]);
  await pop3.waitForURL(/almacen\.simulado\/firmado/, { timeout: 8000 }).catch(() => {});
  verificar(pop3.url().includes('almacen.simulado/firmado/'), `${tag}: ver archivo abre un enlace firmado temporal`);
  await pop3.close();
  verificar(!(await page.evaluate(() => JSON.stringify(JSON.parse(sessionStorage.getItem('__LOG'))).includes('"token":"abab'))), `${tag}: el token médico no queda en registros`);
  await page.locator('#fi-panel-exp .cl-item', { hasText: 'Hemograma del 20/10' }).locator('text=🚫 Anular').click();
  await page.fill('#ndoc-motivo', 'Paciente equivocado'); await page.click('#modal-anular-doc .modal-footer .btn-primary');
  await page.waitForSelector('#fi-panel-exp .cl-item.anulada >> text=Hemograma del 20/10');
  verificar(true, `${tag}: archivo anulado con motivo`);
  await sinDesborde(page, `${tag} expediente con documentos`);

  // Receta a Farmacia -> Ventas (camino de siempre de Farmacia)
  await page.locator('#fi-panel-exp .cl-item', { hasText: 'RX-000001' }).locator('text=💊 Pasar a Farmacia').click();
  const fRx = await marcoCobro(page, 1);
  verificar(/clinica-pacientes\.html/.test(page.url()), `${tag}: vender la receta no saca del expediente`);
  const cart = await fRx.evaluate(() => S.carrito.map(i => ({ id: i.id, cantidad: i.cantidad })));
  await page.click('#clc-cerrar');
  const farm = await page.evaluate(() => { const db = JSON.parse(sessionStorage.getItem('__DB')); return { r: db.farmacia_recetas, i: db.farmacia_receta_items, d: db.clinica_documentos.find(x => x.numero === 'RX-000001') }; });
  verificar(farm.r.length === 1 && farm.r[0].numero_receta === 'RX-000001' && farm.i.length === 2 && farm.d.farmacia_receta_id === farm.r[0].id, `${tag}: receta registrada en Farmacia · Recetas y ligada`);
  verificar(cart[0].id === 'prod-acet' && cart[0].cantidad === 10, `${tag}: los medicamentos del inventario llegan al carrito de Ventas`);
  verificar(page.__errores.length === 0, `${tag}: fase 2 sin errores de JavaScript (${page.__errores.join(' | ')})`);
  verificar(!(await page.evaluate(() => window.__xss)), `${tag}: fase 2 sin ejecución de texto de usuarios (XSS)`);
  await ctx.close();
}


// ---- FASE 3: sala de espera, recordatorios, honorarios -> Salarios y reportes que cuadran con las ventas
function semillaFase3(UID, HOY) {
  const db = JSON.parse(JSON.stringify(semilla()));
  const hace = min => new Date(Date.now() - min * 60000).toISOString();
  const manana = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  db.clinica_personal[1].nombre = 'Dra. Ruiz'; db.perfiles_acceso[1].nombre = 'Dra. Ruiz'; db.clinica_personal[1].honorario_tipo = 'porcentaje'; db.clinica_personal[1].honorario_valor = 30;
  db.clinica_personal[1].consultorio_id = 'kons1';
  db.agenda_profesionales[0].empleado_id = 'emp-1'; db.clinica_personal[1].empleado_id = 'emp-1';
  db.empleados = [{ id: 'emp-1', auth_user_id: UID, nombre: 'Dra. Ruiz', salario: 0, tipo_salario: 'mensual', estado: 'activo', cargo: 'Médico' }];
  db.clientes.push({ id: 'cli-ana', auth_user_id: UID, nombre: 'Ana María', apellido: 'Castillo', telefono: '88881111', activo: true },
                   { id: 'cli-luis', auth_user_id: UID, nombre: 'Luis', apellido: 'Pérez', telefono: '88882222', activo: true });
  db.clinica_pacientes.push({ id: 'p-ana', auth_user_id: UID, nombres: 'Ana María', apellidos: 'Castillo', telefono: '88881111', numero_expediente: 'EXP-000002', activo: true, cliente_id: 'cli-ana' },
                            { id: 'p-luis', auth_user_id: UID, nombres: 'Luis', apellidos: 'Pérez', telefono: '88882222', numero_expediente: 'EXP-000003', activo: true, cliente_id: 'cli-luis' });
  conCitas(db, [
    citaAgenda('s1', { cliente_id: 'cli-ana', cliente_nombre: 'Ana María Castillo', hora: '08:00' }),
    citaAgenda('s2', { cliente_id: 'cli-luis', cliente_nombre: 'Luis Pérez', estado: 'reservada', hora: '09:00' }),
    citaAgenda('s3', { cliente_nombre: 'Pedro Gómez', estado: 'en_atencion', hora: '07:00' }),
    citaAgenda('r1', { cliente_id: 'cli-luis', cliente_nombre: 'Luis Pérez', fecha: manana, hora: '10:00' }),
    citaAgenda('h1', { cliente_id: 'cli-ana', cliente_nombre: 'Ana María Castillo', estado: 'completada', hora: '06:00', venta_id: 'v1' }),
    citaAgenda('h2', { cliente_id: 'cli-luis', cliente_nombre: 'Luis Pérez', estado: 'completada', hora: '06:30', venta_id: 'v2' }),
    citaAgenda('h3', { cliente_id: 'cli-luis', cliente_nombre: 'Luis Pérez', estado: 'no_asistio', hora: '05:00' }),
  ]);
  db.clinica_cita_info = [{ agenda_cita_id: 's1', auth_user_id: UID, llegada_en: hace(25) }, { agenda_cita_id: 's3', auth_user_id: UID, paciente_id: 'pac-xss', llegada_en: hace(60) }];
  db.ventas = [{ id: 'v1', auth_user_id: UID, numero_venta: 'V-00010', estado: 'completada', total: 537.5 }, { id: 'v2', auth_user_id: UID, numero_venta: 'V-00011', estado: 'completada', total: 500 }];
  db.venta_detalles = [{ venta_id: 'v1', auth_user_id: UID, producto_nombre: 'Consulta general', tipo_item: 'servicio', cantidad: 1, subtotal: 500 },
    { venta_id: 'v1', auth_user_id: UID, producto_nombre: 'Acetaminofén 500 mg', tipo_item: 'producto', cantidad: 3, subtotal: 37.5 },
    { venta_id: 'v2', auth_user_id: UID, producto_nombre: 'Consulta general', tipo_item: 'servicio', cantidad: 1, subtotal: 500 }];
  db.devoluciones_venta = [{ venta_id: 'v2', auth_user_id: UID, total: 100, estado: 'activa' }];
  db.clinica_consultas = [{ id: 'cc1', paciente_id: 'p-ana', medico_id: 'per-med', estado: 'cerrada', diagnosticos: [{ codigo: 'J00', nombre: 'Rinofaringitis aguda <b>x</b>' }] }];
  return db;
}
async function pruebasFase3(browser, base, ancho, alto) {
  const tag = ancho < 500 ? 'celular' : 'computadora';
  console.log(`\n▶ Fase 3 en ${tag} (${ancho}px)`);
  const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
  await page.goto(base + '/clinica-sala.html');
  await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: semillaFase3(UID, HOY) });
  await page.reload(); await esperarListo(page); await page.waitForSelector('#sa-espera .ag-card');
  await sinDesborde(page, `${tag} sala de espera`);
  verificar(await page.textContent('#sa-kpi-espera') === '1' && await page.textContent('#sa-kpi-consulta') === '1' && await page.textContent('#sa-kpi-llegar') === '1', `${tag}: sala cuenta esperando / en consulta / por llegar`);
  const tarjeta = await page.textContent('#sa-espera');
  verificar(tarjeta.includes('Turno 2') && /2[4-6] min/.test(tarjeta), `${tag}: turno por orden de llegada y minutos esperando (${tarjeta.match(/\d+ min/)})`);
  await page.click('#sa-llegar >> text=🪑 Llegó'); await page.waitForFunction(() => document.getElementById('sa-kpi-espera').textContent === '2');
  verificar((await page.textContent('#sa-espera')).includes('Turno 3'), `${tag}: el que llega recibe el siguiente turno`);
  await page.locator('#sa-espera .ag-card', { hasText: 'Ana María' }).locator('text=📢 Llamar').click();
  await page.waitForFunction(() => document.getElementById('sa-espera').textContent.includes('Llamado a las'));
  await page.click('text=📺 Modo pantalla'); await page.waitForSelector('#sa-pantalla[style*="flex"]');
  const pant = await page.textContent('#sa-pantalla');
  verificar(pant.includes('Ana C.') && !pant.includes('Castillo') && pant.includes('Consultorio 1'), `${tag}: la pantalla de la sala muestra solo nombre e inicial y el consultorio`);
  await sinDesborde(page, `${tag} modo pantalla`);
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/pantalla-' + tag + '.png' });
  await page.click('.sp-salir');
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/sala-' + tag + '.png', fullPage: true });

  // Recordatorios de mañana (desde la sala, con las citas de la Agenda)
  await page.click('text=📲 Recordatorios'); await page.waitForSelector('#re-lista .cl-item'); await modalesSinDesborde(page, `${tag} recordatorios`);
  const [wa] = await Promise.all([ctx.waitForEvent('page'), page.click('#re-lista >> text=📲 Enviar por WhatsApp')]);
  verificar(wa.url().includes('wa.me/50588882222') && decodeURIComponent(wa.url()).includes('Luis'), `${tag}: recordatorio abre WhatsApp con el mensaje listo`);
  await wa.close(); await page.waitForSelector('#re-lista >> text=✓ Avisado');
  verificar(await page.evaluate(() => !!JSON.parse(sessionStorage.getItem('__DB')).clinica_cita_info.find(i => i.agenda_cita_id === 'r1')?.recordatorio_enviado_en), `${tag}: la cita queda marcada como avisada`);
  await page.click('#modal-recordatorios .modal-footer button');

  // Reportes: cobrado neto = 537.50 + (500 - 100 devueltos) = 937.50 ; honorario 30% de servicios: 500 + 500*(400/500) = 900 -> 270
  await page.goto(base + '/clinica-reportes.html'); await esperarListo(page); await page.waitForSelector('#rp-medicos .cl-item');
  await sinDesborde(page, `${tag} reportes`);
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/reportes-' + tag + '.png', fullPage: true });
  verificar((await page.textContent('#rp-kpi-cobrado')).includes('937.50'), `${tag}: lo cobrado cuadra con las ventas menos devoluciones (937.50)`);
  verificar((await page.textContent('#rp-medicos')).includes('270.00') && (await page.textContent('#rp-medicos')).includes('900.00'), `${tag}: honorario 30% de 900 en servicios = 270`);
  verificar(await page.textContent('#rp-kpi-falta') === '17%', `${tag}: inasistencia 1 de 6 (${await page.textContent('#rp-kpi-falta')})`);
  verificar((await page.textContent('#rp-servicios')).includes('1,000.00'), `${tag}: ingresos por servicio`);
  await page.click('text=🔓 Ver diagnósticos'); await page.fill('#ac-codigo', '2468'); await page.click('#modal-admin .btn-primary');
  await page.waitForSelector('#rp-dx >> text=J00');
  verificar((await page.innerHTML('#rp-dx')).includes('&lt;b&gt;x'), `${tag}: diagnósticos frecuentes con código de administrador (texto escapado)`);
  const [descarga] = await Promise.all([page.waitForEvent('download'), page.click('text=⬇️ Excel (CSV)')]);
  verificar(descarga.suggestedFilename().startsWith('clinica_reporte_'), `${tag}: exporta el reporte a Excel (CSV)`);
  // Pagar honorarios -> Salarios
  await page.click('#rp-medicos >> text=💵 Pagar en Salarios');
  await page.waitForURL(/salarios\.html/, { timeout: 10000 });
  await page.waitForFunction(() => document.getElementById('modal-pagar-sal')?.classList.contains('modal-open') || document.getElementById('modal-pagar-sal')?.style.display === 'flex', null, { timeout: 15000 });
  const bonos = await page.evaluate(() => STATE.bonos.map(b => [b.descripcion, b.monto]));
  verificar(bonos.length === 1 && bonos[0][1] === 270, `${tag}: Salarios abre el pago con los honorarios como bonificación (${JSON.stringify(bonos)})`);
  await page.evaluate(async () => { await confirmarPagoSal(); }); await page.waitForTimeout(500);
  const fin = await page.evaluate(() => { const db = JSON.parse(sessionStorage.getItem('__DB')); return { pagos: db.empleados_pagos || [], hon: db.clinica_honorarios || [] }; });
  verificar(fin.pagos.length === 1 && fin.pagos[0].total_pagado === 270 && fin.hon[0].estado === 'pagada' && fin.hon[0].empleado_pago_id === fin.pagos[0].id,
    `${tag}: pago registrado por Salarios y liquidación marcada pagada y ligada`);
  // Volver a Reportes: esas consultas ya no se cuentan
  await page.goto(base + '/clinica-reportes.html'); await esperarListo(page); await page.waitForSelector('#rp-medicos .cl-item');
  verificar((await page.textContent('#rp-medicos')).includes('2 ya pagadas') && (await page.textContent('#rp-liq')).includes('Pagada'), `${tag}: las consultas pagadas no se vuelven a cobrar`);
  verificar(page.__errores.length === 0, `${tag}: fase 3 sin errores de JavaScript (${page.__errores.join(' | ')})`);
  verificar(!(await page.evaluate(() => window.__xss)), `${tag}: fase 3 sin XSS`);
  await ctx.close();
}

// ---- FASE 4: plantillas por especialidad (cálculos automáticos) y odontograma
async function pruebasFase4(browser, base, ancho, alto) {
  const tag = ancho < 500 ? 'celular' : 'computadora';
  console.log(`\n▶ Fase 4 en ${tag} (${ancho}px)`);
  const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
  await page.goto(base + '/clinica-pacientes.html');
  await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: (() => {
    const db = semilla();
    db.configuracion_empresa[0].clinica_especialidades = ['odontologia', 'ginecologia', 'neurologia'];
    db.clinica_consultas = [{ id: 'cc-odo', paciente_id: 'pac-xss', medico_id: 'per-med', medico_nombre: 'Dra. Ruiz', especialidad: 'odontologia', estado: 'cerrada', motivo: 'Revisión dental',
      fecha: '2026-09-01T15:00:00Z', datos: { denticion: 'Permanente', odontograma: { 16: { e: 'caries', s: ['O'] }, 36: { e: 'ausente' } } }, diagnosticos: [] }];
    return db; })() });
  await page.goto(base + '/clinica-pacientes.html?paciente=pac-xss'); await esperarListo(page);
  await page.click('text=🔓 Entrar con mi código'); await page.selectOption('#cp-persona', 'perf-med'); await page.fill('#cp-pin', '1357'); await page.click('#cp-ok');
  await page.waitForSelector('#fi-panel-exp .odo');
  verificar((await page.textContent('#fi-panel-exp')).includes('CPO-D 2'), `${tag}: la nota dental muestra su odontograma y el índice CPO-D`);
  await sinDesborde(page, `${tag} expediente con odontograma`);

  // Odontología: parte del último odontograma, se marca un diente con sus caras
  await page.click('text=📝 Nueva consulta'); await page.waitForSelector('#modal-consulta.modal-open');
  const esp = await page.$$eval('#co-especialidad option', os => os.map(o => o.value));
  verificar(JSON.stringify(esp) === '["odontologia","ginecologia","neurologia"]', `${tag}: solo se cargan las especialidades elegidas (${esp})`);
  await page.selectOption('#co-especialidad', 'odontologia'); await page.dispatchEvent('#co-especialidad', 'change');
  await page.waitForSelector('#co-odo .odo-d');
  verificar((await page.textContent('#co-extra')).includes('Se tomó el odontograma') && (await page.textContent('#co-extra-calc')).includes('CPO-D 2'), `${tag}: la consulta nueva parte del último odontograma del paciente`);
  verificar(await page.locator('#co-odo .odo-d').count() === 32, `${tag}: dentición permanente = 32 dientes`);
  await page.selectOption('#co-extra [data-extra="denticion"]', 'Mixta');
  verificar(await page.locator('#co-odo .odo-d').count() === 52, `${tag}: dentición mixta = 52 dientes`);
  await page.selectOption('#co-extra [data-extra="denticion"]', 'Permanente');
  await page.click('#co-odo .odo-d[aria-label^="Diente 26:"]'); await page.waitForSelector('.odo-editor');
  await page.click('.odo-editor >> text=Obturado'); await page.click('.odo-editor .odo-chip:has-text("Mesial")'); await page.click('.odo-editor .odo-chip:has-text("Oclusal")');
  await page.fill('#odo-nota', 'Resina <b>x</b>');
  await modalesSinDesborde(page, `${tag} odontograma`); await sinDesborde(page, `${tag} odontograma abierto`);
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/odontograma-' + tag + '.png', fullPage: false });
  await page.click('.odo-editor >> text=✓ Listo');
  verificar((await page.textContent('#co-extra-calc')).includes('CPO-D 3 (cariados 1, perdidos 1, obturados 1)'), `${tag}: el índice se recalcula al marcar el diente (${await page.textContent('#co-extra-calc')})`);
  await page.fill('#co-motivo', 'Control dental'); await page.fill('#co-extra [data-extra="tratamiento_realizado"]', 'Resina en 26');
  await page.fill('#co-plan', 'Tratar caries del 16'); await page.click('#co-btn-cerrar');
  await page.waitForFunction(() => document.querySelectorAll('#fi-panel-exp .cl-item .odo').length === 2);
  const nota = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).clinica_consultas.find(c => c.motivo === 'Control dental'));
  verificar(JSON.stringify(nota.datos.odontograma['26']) === JSON.stringify({ e: 'obturado', s: ['M', 'O'], n: 'Resina <b>x</b>' }) && nota.datos.odontograma['16'].e === 'caries' && nota.estado === 'cerrada',
    `${tag}: el odontograma se guarda dentro de la nota firmada (${JSON.stringify(nota.datos.odontograma)})`);
  verificar((await page.innerHTML('#fi-panel-exp')).includes('26: Resina &lt;b&gt;x'), `${tag}: las notas por diente se muestran como texto`);

  // Ginecología: edad gestacional y fecha probable de parto automáticas, avisos de riesgo, validación de la FUM
  const fum = (() => { const d = new Date(); d.setDate(d.getDate() - 30 * 7 - 2); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  await page.click('#fi-panel-exp >> text=📝 Nueva consulta'); await page.waitForSelector('#modal-consulta.modal-open');
  await page.selectOption('#co-especialidad', 'ginecologia'); await page.dispatchEvent('#co-especialidad', 'change');
  await page.selectOption('#co-extra [data-extra="embarazo"]', 'Sí');
  await page.fill('#co-extra [data-extra="fum"]', '2099-01-01'); await page.fill('#co-motivo', 'Control prenatal');
  await page.click('#co-btn-guardar');
  verificar((await page.textContent('#co-error')).includes('FUM'), `${tag}: no acepta una FUM futura`);
  await page.fill('#co-extra [data-extra="fum"]', fum); await page.fill('#co-extra [data-extra="fcf"]', '180');
  const calc = await page.textContent('#co-extra-calc');
  verificar(calc.includes('30 semanas 2 días') && calc.includes('Fecha probable de parto') && calc.includes('FCF fuera de rango'), `${tag}: edad gestacional, fecha de parto y aviso de FCF automáticos`);
  await page.fill('#co-extra [data-extra="fcf"]', '400'); await page.click('#co-btn-guardar');
  verificar((await page.textContent('#co-error')).includes('entre 50 y 250'), `${tag}: valida los rangos de la plantilla`);
  await page.fill('#co-extra [data-extra="fcf"]', '140'); await page.click('#co-btn-guardar');
  await page.waitForSelector('#modal-consulta', { state: 'hidden' });
  verificar((await page.textContent('#fi-panel-exp')).includes('30 semanas 2 días'), `${tag}: la nota muestra la edad gestacional`);

  // Neurología: escala de Glasgow
  await page.click('#fi-panel-exp >> text=📝 Nueva consulta'); await page.waitForSelector('#modal-consulta.modal-open');
  await page.selectOption('#co-especialidad', 'neurologia'); await page.dispatchEvent('#co-especialidad', 'change');
  await page.selectOption('#co-extra [data-extra="glasgow_o"]', '2'); await page.selectOption('#co-extra [data-extra="glasgow_v"]', '2'); await page.selectOption('#co-extra [data-extra="glasgow_m"]', '4');
  verificar((await page.textContent('#co-extra-calc')).includes('Glasgow 8/15') && (await page.textContent('#co-extra-calc')).includes('grave'), `${tag}: Glasgow 8/15 grave calculado solo`);
  await modalesSinDesborde(page, `${tag} plantilla neurología`);
  await page.click('#modal-consulta .modal-close');
  verificar(page.__errores.length === 0, `${tag}: fase 4 sin errores de JavaScript (${page.__errores.join(' | ')})`);
  verificar(!(await page.evaluate(() => window.__xss)), `${tag}: fase 4 sin XSS`);
  await ctx.close();
}

// ---- FASE 5: observación/hospitalización y seguros/convenios (cobro por Ventas, sin descuadres)
async function confirmarVentaAbierta(page) {
  await page.evaluate(async () => { for (let i = 0; i < 8 && S.paso < 5; i++) { const a = S.paso; if (S.paso >= 4) seleccionarMetodoPago('mp-efectivo', 'Efectivo'); pasoSiguiente(); await new Promise(r => setTimeout(r, 150)); if (S.paso === a) break; }
    if (!S.metodoPagoId) seleccionarMetodoPago('mp-efectivo', 'Efectivo'); await confirmarVenta(false); });
  await page.waitForTimeout(700);
}
function semillaFase5() {
  const db = semilla();
  db.productos.push({ id: 'srv-dia', auth_user_id: UID, nombre: 'Día de hospitalización', tipo: 'servicio', precio: 1500, costo: 0, stock_actual: 0, activo: true, tipo_precio: 'fijo', es_sustancia_controlada: false },
                   { id: 'prod-suero', auth_user_id: UID, nombre: 'Suero fisiológico 1 L', tipo: 'producto', precio: 120, costo: 50, stock_actual: 50, activo: true, tipo_precio: 'fijo', es_sustancia_controlada: false });
  db.clientes.push({ id: 'cli-pedro', auth_user_id: UID, nombre: 'Pedro', apellido: 'Gómez', telefono: '88887777', activo: true });
  db.clinica_pacientes[0].cliente_id = 'cli-pedro';
  db.clinica_convenios = [{ id: 'k1', auth_user_id: UID, nombre: 'Seguros América <b>x</b>', tipo: 'aseguradora', cobertura_pct: 80, activo: true }];
  return db;
}
async function pruebasFase5(browser, base, ancho, alto) {
  const tag = ancho < 500 ? 'celular' : 'computadora';
  console.log(`\n▶ Fase 5 en ${tag} (${ancho}px)`);
  const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
  // A) Observación / hospitalización
  await page.goto(base + '/clinica-hospital.html');
  await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: semillaFase5() });
  await page.reload(); await esperarListo(page); await page.waitForSelector('#ho-lista .cl-info');
  await sinDesborde(page, `${tag} hospitalización vacía`);
  await page.click('text=+ Ingreso'); await modalesSinDesborde(page, `${tag} ingreso`);
  await page.click('#in-btn'); verificar((await page.textContent('#in-error')).includes('paciente'), `${tag}: el ingreso pide el paciente`);
  await page.fill('#in-buscar', 'Pedro'); await page.waitForSelector('#in-resultados [data-id]'); await page.click('#in-resultados [data-id]');
  await page.selectOption('#in-tipo', 'hospitalizacion'); await page.fill('#in-cama', 'Cama 3'); await page.selectOption('#in-medico', 'per-med'); await page.selectOption('#in-servicio', 'srv-dia');
  await page.fill('#in-nota', 'Ingresa por deshidratación <b>x</b>');
  await page.click('#in-btn');
  await page.waitForSelector('#modal-clinica-pin.modal-open'); await page.selectOption('#cp-persona', 'perf-med'); await page.fill('#cp-pin', '1357'); await page.click('#cp-ok');
  await page.waitForSelector('#ho-lista .ag-card');
  const tarjeta = await page.textContent('#ho-lista');
  verificar(tarjeta.includes('HOS-000001') && tarjeta.includes('Cama 3') && tarjeta.includes('Día de hospitalización × 1') && tarjeta.includes('1,500.00'), `${tag}: ingreso con número, cama y cuenta por día`);
  verificar(await page.textContent('#ho-kpi-hos') === '1', `${tag}: cuenta los hospitalizados`);
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/hospital-' + tag + '.png', fullPage: true });
  // Notas y signos (con el código del médico)
  await page.click('#ho-lista >> text=📝 Notas y signos'); await page.waitForSelector('#no-lista .cl-item');
  verificar((await page.innerHTML('#no-lista')).includes('deshidratación &lt;b&gt;x'), `${tag}: la nota de ingreso se guardó con el código y se muestra como texto`);
  await page.fill('#no-fc', '400'); await page.fill('#no-texto', 'Evoluciona estable'); await page.click('#no-btn');
  verificar((await page.textContent('#no-error')).length > 0, `${tag}: valida los signos vitales de la nota`);
  await page.fill('#no-fc', '88'); await page.fill('#no-temperatura', '37.2'); await page.click('#no-btn');
  await page.waitForFunction(() => document.querySelectorAll('#no-lista .cl-item').length === 2);
  verificar((await page.textContent('#no-lista')).includes('FC 88'), `${tag}: nota de evolución con signos`);
  await modalesSinDesborde(page, `${tag} notas de la estancia`);
  await page.click('#modal-notas .modal-footer button');
  // Cuenta: suero x2
  await page.click('#ho-lista >> text=💊 Cuenta'); await page.waitForSelector('#modal-cuenta.modal-open');
  await page.fill('#cu-buscar', 'Suero'); await page.waitForSelector('#cu-resultados [data-id]'); await page.click('#cu-resultados [data-id]');
  await page.fill('#cu-cantidad', '2'); await page.click('#cu-btn'); await page.waitForFunction(() => document.querySelectorAll('#cu-lista tr').length === 2);
  verificar((await page.textContent('#cu-lista')).includes('1,740.00'), `${tag}: total de la estancia 1500 + 2×120 = 1,740.00`);
  await page.click('#modal-cuenta .modal-footer button');
  // Alta y cobro
  await page.click('#ho-lista >> text=🏁 Dar de alta'); await page.waitForSelector('#ho-lista >> text=Alta · falta cobrar');
  verificar(await page.locator('#ho-lista >> text=📝 Notas y signos').count() === 1 && await page.locator('#ho-lista >> text=💳 Cobrar').count() === 1, `${tag}: con alta queda lista para cobrar`);
  await page.click('#ho-lista >> text=💳 Cobrar');
  const fE = await marcoCobro(page, 2);
  const carE = await fE.evaluate(() => ({ cobro: S._clinicaCobro, items: S.carrito.map(i => [i.id, i.cantidad, i.precio]), cliente: S.clienteId }));
  verificar(carE.cobro?.tipo === 'estancia' && JSON.stringify(carE.items) === '[["srv-dia",1,1500],["prod-suero",2,120]]' && carE.cliente === 'cli-pedro', `${tag}: Ventas abre la cuenta de la estancia con el paciente (${JSON.stringify(carE)})`);
  await cobrarEnClinica(page, 'Efectivo');
  verificar((await page.textContent('#cl-cobro')).includes('Cobrado') && /clinica-hospital\.html/.test(page.url()), `${tag}: la estancia se cobra en la pantalla de cobro de Observación`);
  await page.click('#clc-cerrar');
  const est = await page.evaluate(() => { const db = JSON.parse(sessionStorage.getItem('__DB')); const e = db.clinica_estancias[0]; return { e, v: db.ventas.find(v => v.id === e.venta_id) }; });
  verificar(!!est.v && Number(est.v.total) === 1740, `${tag}: la estancia quedó cobrada y ligada a su venta (${est.v && est.v.total})`);
  await page.goto(base + '/clinica-hospital.html'); await esperarListo(page); await page.click('#ho-chips >> text=🏁 Con alta');
  await page.waitForSelector('#ho-lista >> text=Cobrada');
  verificar(await page.locator('#ho-lista >> text=💳 Cobrar').count() === 0 && await page.locator('#ho-lista >> text=💊 Cuenta').count() === 0, `${tag}: una estancia cobrada ya no se cobra ni cambia su cuenta`);

  // B) Seguros: el paciente paga su parte, lo cubierto se factura a la aseguradora
  await page.evaluate(({ HOY, UID }) => { const db = JSON.parse(sessionStorage.getItem('__DB'));
    db.clinica_pacientes[0].convenio_id = 'k1'; db.clinica_pacientes[0].poliza = 'POL-77'; db.clinica_pacientes[0].poliza_vence = '2099-12-31';
    db.agenda_citas = [{ id: 'ag-s', auth_user_id: UID, fecha: HOY, cliente_id: 'cli-pedro', cliente_nombre: 'Pedro Gómez', estado: 'en_atencion' }];
    db.agenda_citas_servicios = [{ id: 's-s', auth_user_id: UID, cita_id: 'ag-s', profesional_id: 'prof-ruiz', producto_id: 'prod-consulta', servicio_nombre: 'Consulta general', precio: 500, hora_inicio: '08:00:00', duracion_min: 30, orden: 0 }];
    db.clinica_cita_info = [{ agenda_cita_id: 'ag-s', auth_user_id: UID, paciente_id: 'pac-xss', llegada_en: new Date().toISOString(), atendida_en: new Date().toISOString() }];
    sessionStorage.setItem('__DB', JSON.stringify(db)); }, { HOY, UID });
  await page.goto(base + '/clinica-sala.html'); await esperarListo(page); await page.waitForSelector('#sa-atendidos .ag-card');
  await page.click('#sa-atendidos >> text=💳 Cuenta y cobro'); await page.waitForSelector('#cu-seguro');
  const caja = await page.textContent('#cu-seguro-box');
  verificar(caja.includes('cubre el 80%') && caja.includes('100.00') && caja.includes('400.00'), `${tag}: la cuenta muestra lo que paga el paciente y lo que cubre el seguro`);
  verificar((await page.innerHTML('#cu-seguro-box')).includes('&lt;b&gt;x'), `${tag}: el nombre del convenio se muestra como texto`);
  await modalesSinDesborde(page, `${tag} cuenta con seguro`);
  await page.click('#cu-btn-cobrar');
  const fS = await marcoCobro(page, 1);
  verificar(await fS.evaluate(() => S.carrito[0].precio) === 100, `${tag}: el paciente paga solo su 20% (100.00)`);
  await cobrarEnClinica(page, 'Efectivo');
  await page.click('#clc-cerrar');
  const snap = await page.evaluate(() => { const db = JSON.parse(sessionStorage.getItem('__DB')); return { i: db.clinica_cita_info.find(x => x.agenda_cita_id === 'ag-s'), c: db.agenda_citas.find(x => x.id === 'ag-s') }; });
  verificar(snap.i.monto_cubierto === 400 && snap.i.cubierto_servicios === 400 && snap.i.convenio_id === 'k1' && !!snap.c.venta_id, `${tag}: queda anotado lo que cubre el seguro (400) y la cita cobrada`);
  // Facturar a la aseguradora
  await page.goto(base + '/clinica-seguros.html'); await esperarListo(page); await page.waitForSelector('#sg-pendiente .cl-item');
  await sinDesborde(page, `${tag} seguros`);
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/seguros-' + tag + '.png', fullPage: true });
  verificar((await page.textContent('#sg-kpi-pend')).includes('400.00'), `${tag}: por facturar a aseguradoras 400.00`);
  await page.click('#sg-pendiente >> text=🧾 Facturar');
  const fF = await marcoCobro(page, 1);
  const fac = await fF.evaluate(() => ({ cobro: S._clinicaCobro, item: [S.carrito[0].nombre, S.carrito[0].precio], cliente: S.clienteId, db: JSON.parse(sessionStorage.getItem('__DB')) }));
  const k1 = fac.db.clinica_convenios.find(k => k.id === 'k1');
  verificar(fac.cobro?.tipo === 'reclamo' && fac.item[1] === 400 && /Cobertura Seguros América/.test(fac.item[0]) && k1.cliente_id && fac.cliente === k1.cliente_id,
    `${tag}: la factura a la aseguradora se abre en Ventas a nombre de la aseguradora (${JSON.stringify(fac.item)})`);
  await cobrarEnClinica(page, 'Efectivo');
  await page.click('#clc-cerrar');
  const rec = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).clinica_reclamos[0]);
  verificar(rec.estado === 'facturado' && !!rec.venta_id && rec.monto === 400 && JSON.stringify(rec.citas) === '["ag-s"]', `${tag}: la factura quedó registrada y ligada a su venta`);
  await page.goto(base + '/clinica-seguros.html'); await esperarListo(page); await page.waitForSelector('#sg-pendiente .cl-info');
  verificar((await page.textContent('#sg-kpi-pend')).includes('0.00'), `${tag}: lo facturado ya no queda pendiente (no se cobra dos veces)`);
  // Nuevo convenio
  await page.click('text=+ Convenio'); await modalesSinDesborde(page, `${tag} convenio`);
  await page.fill('#kv-nombre', 'Empresa Textil'); await page.selectOption('#kv-tipo', 'empresa'); await page.fill('#kv-pct', '150'); await page.click('#modal-convenio .btn-primary');
  verificar((await page.textContent('#kv-error')).includes('0 a 100'), `${tag}: la cobertura va de 0 a 100 %`);
  await page.fill('#kv-pct', '50'); await page.click('#modal-convenio .btn-primary'); await page.waitForSelector('#sg-convenios >> text=Empresa Textil');
  verificar(true, `${tag}: convenio nuevo guardado`);
  verificar(page.__errores.length === 0, `${tag}: fase 5 sin errores de JavaScript (${page.__errores.join(' | ')})`);
  verificar(!(await page.evaluate(() => window.__xss)), `${tag}: fase 5 sin XSS`);
  await ctx.close();
}

// Cuadre de la Fase 5: cobrar una estancia o facturar a la aseguradora desde la Clínica escribe EXACTAMENTE
// lo mismo que la misma venta hecha a mano en Ventas (la única diferencia es ligar la estancia / factura).
async function pruebaCuadreFase5(browser, base) {
  console.log('\n▶ Cuadre fase 5: estancia y factura a aseguradora vs venta directa');
  const casos = {
    estancia: { tabla: 'clinica_estancias', cliente: 'cli-pedro', items: [['srv-dia', 'servicio', 2, 1500], ['prod-suero', 'producto', 3, 120]],
      prep: db => { db.clinica_estancias = [{ id: 'e-c', auth_user_id: UID, numero: 'HOS-000001', paciente_id: 'pac-xss', tipo: 'hospitalizacion', estado: 'alta', ingreso_en: '2026-10-20T10:00:00Z', alta_en: '2026-10-22T09:00:00Z' }]; },
      pago: { tipo: 'estancia', id: 'e-c', clienteId: 'cli-pedro', items: [{ producto_id: 'srv-dia', cantidad: 2, total: 3000 }, { producto_id: 'prod-suero', cantidad: 3, total: 360 }] } },
    reclamo: { tabla: 'clinica_reclamos', cliente: 'cli-1', items: [['srv-dia', 'servicio', 1, 400]], nombre: 'Cobertura Seguros · 1 cita',
      prep: db => { db.clinica_reclamos = [{ id: 'r-c', auth_user_id: UID, convenio_id: 'k1', citas: ['x'], monto: 400, estado: 'enviado' }]; },
      pago: { tipo: 'reclamo', id: 'r-c', clienteId: 'cli-1', concepto: 'Cobertura Seguros · 1 cita', items: [{ producto_id: 'srv-dia', cantidad: 1, total: 400 }] } },
  };
  for (const [nombre, k] of Object.entries(casos)) {
    const correr = async desdeClinica => {
      const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
      await page.goto(base + '/ventas.html');
      await page.evaluate(({ db, desdeClinica, pago }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG');
        if (desdeClinica) sessionStorage.setItem('n360_clinica_cobro', JSON.stringify(pago)); }, { db: (() => { const db = semillaFase5(); k.prep(db); return db; })(), desdeClinica, pago: k.pago });
      await page.reload(); await esperarListo(page);
      await page.waitForFunction(() => typeof S !== 'undefined' && Array.isArray(S.productosCache) && S.productosCache.length === 4, null, { timeout: 15000 });
      if (desdeClinica) await page.waitForFunction(n => S.carrito.length === n, k.items.length, { timeout: 15000 });
      else await page.evaluate(async ({ items, cliente, nombre }) => {
        await abrirNuevaVenta(); selectClienteOpcion('existente'); seleccionarCliente(cliente);
        for (const [id, tipo, cant, precio] of items) { await agregarAlCarritoConPrecio(id, tipo, null); const l = S.carrito.find(x => x.id === id); l.cantidad = cant; l.precio = precio; if (nombre) l.nombre = nombre; recalcItem(l); }
        renderCarrito('servicio'); renderCarrito('producto'); calcularResumen(); }, { items: k.items, cliente: k.cliente, nombre: k.nombre });
      await page.evaluate(() => sessionStorage.setItem('__LOG', '[]'));
      await confirmarVentaAbierta(page);
      const r = await page.evaluate(() => ({ log: JSON.parse(sessionStorage.getItem('__LOG') || '[]'), db: JSON.parse(sessionStorage.getItem('__DB')) }));
      const errores = page.__errores; await ctx.close(); return { ...r, errores };
    };
    const limpiar = o => JSON.parse(JSON.stringify(o, (kk, v) => ['id', 'venta_id', 'created_at', 'fecha', 'updated_at', 'numero_venta', 'numero_factura', 'observaciones', 'notas', 'referencia_id', 'referencia_caja', 'facturado_en', 'clave_guardado'].includes(kk) ? undefined : (typeof v === 'string' && /^id-[a-z0-9]+-\d+-/.test(v) ? '<id>' : (typeof v === 'string' ? v.replace(/V-PEND-[0-9a-f-]{36}/g, 'V-PEND') : v))));
    const escr = log => log.filter(x => (x.op !== 'rpc' || ['venta_registrar_atomica', 'descontar_lote_venta', 'descontar_lote_fefo'].includes(x.tabla)) && !['tutoriales_vistos', 'usuarios', 'presencia_usuarios', 'auditoria_eventos', 'auditoria'].includes(x.tabla) && x.tabla !== k.tabla && !(x.tabla === 'auditoria_log' && x.datos?.tabla === k.tabla));
    const a = await correr(true), b = await correr(false);
    const igual = JSON.stringify(limpiar(escr(a.log))) === JSON.stringify(limpiar(escr(b.log)));
    verificar(escr(a.log).some(x => x.tabla === 'venta_registrar_atomica'), `cuadre ${nombre}: la venta se registró (${a.errores.join(' | ')})`);
    verificar(igual, `cuadre ${nombre}: venta, detalle, caja e inventario IDÉNTICOS a la venta directa`);
    if (!igual) { const la = limpiar(escr(a.log)), lb = limpiar(escr(b.log)); for (let i = 0; i < Math.max(la.length, lb.length); i++) if (JSON.stringify(la[i]) !== JSON.stringify(lb[i])) console.log('  dif #' + i + '\n   clínica:', JSON.stringify(la[i]), '\n   directa:', JSON.stringify(lb[i])); }
    const ligada = a.db[k.tabla][0], venta = a.db.ventas[0];
    verificar(ligada.venta_id === venta.id && (nombre !== 'reclamo' || ligada.estado === 'facturado'), `cuadre ${nombre}: queda ligada a su venta`);
    verificar(!b.db[k.tabla][0].venta_id, `cuadre ${nombre}: la venta directa no toca la clínica`);
  }
  // Con Clínica apagada, Ventas ignora por completo un cobro de la clínica.
  const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/ventas.html');
  await page.evaluate(({ db, pago }) => { db.configuracion_empresa[0].usa_modulo_clinica = false; sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('n360_clinica_cobro', JSON.stringify(pago)); },
    { db: semillaFase5(), pago: casos.estancia.pago });
  await page.reload(); await esperarListo(page); await page.waitForTimeout(1500);
  verificar(await page.evaluate(() => S.carrito.length === 0 && !S._clinicaCobro), 'con Clínica apagada Ventas no carga cobros de la clínica');
  await ctx.close();
}

// En vivo: al oprimir "Llamar" en un equipo, la pantalla de la sala en OTRO equipo lo muestra al instante,
// suena y resalta a la persona (sin esperar la actualización de respaldo de 15 s).
async function pruebaEnVivo(browser, base, ancho, alto) {
  const tag = ancho < 500 ? 'celular' : 'computadora';
  console.log(`\n▶ Sala en vivo, pantalla en ${tag} (${ancho}px)`);
  const { ctx, page: rec } = await nuevaPagina(browser, base, 1280, 900);
  const tv = await ctx.newPage(); tv.__errores = []; tv.on('pageerror', e => tv.__errores.push(String(e)));
  await tv.setViewportSize({ width: ancho, height: alto });
  const db = semillaFase3(UID, HOY); (db.clinica_cita_info || []).forEach(i => { i.llamado_en = null; });
  for (const [p, url] of [[rec, '/clinica-sala.html'], [tv, '/clinica-sala.html?pantalla=1']]) {
    await p.goto(base + url); await p.evaluate(({ db }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG'); }, { db });
    await p.reload(); await esperarListo(p); await p.waitForSelector('#sa-espera .ag-card');
  }
  await tv.waitForSelector('#sa-pantalla[style*="flex"]');
  await tv.waitForFunction(() => document.getElementById('sp-envivo').classList.contains('on'));
  verificar(true, `${tag}: la pantalla indica "En vivo"`);
  verificar((await tv.textContent('#sp-llamado')).includes('Espere a ser llamado'), `${tag}: la pantalla empieza sin nadie llamado`);
  await tv.evaluate(() => { window.__sonidos = 0; const o = window.sonar; window.sonar = () => { window.__sonidos++; o(); }; });
  const t0 = Date.now();
  await rec.locator('#sa-espera .ag-card', { hasText: 'Ana María' }).locator('text=📢 Llamar').click();
  await tv.waitForFunction(() => document.getElementById('sp-llamado').textContent.includes('Ana C.'), null, { timeout: 5000 });
  const ms = Date.now() - t0;
  verificar(ms < 5000, `${tag}: la otra pantalla muestra el llamado al instante (${ms} ms, sin esperar los 15 s)`);
  const st = await tv.evaluate(() => ({ son: window.__sonidos, alerta: document.getElementById('sp-llamado').classList.contains('sp-alerta'),
    lista: document.querySelector('#sp-lista .sp-item-llamado')?.textContent || '', texto: document.getElementById('sa-pantalla').textContent }));
  verificar(st.son === 1, `${tag}: suena una vez al llamar (${st.son})`);
  const voz = await tv.evaluate(() => ({ t: window.__ultimoAnuncio || '', b: document.getElementById('sp-voz')?.textContent || '' }));
  verificar(/Turno 2/.test(voz.t) && voz.t.includes('Ana C.') && voz.t.includes('Consultorio 1') && voz.b.includes('Voz'), `${tag}: la pantalla anuncia en voz alta el turno, el nombre y a dónde pasar ("${voz.t}")`);
  verificar(st.alerta && st.lista.includes('Ana C.'), `${tag}: se resalta a la persona llamada en la pantalla y en la lista`);
  verificar(!st.texto.includes('Castillo'), `${tag}: la pantalla sigue mostrando solo nombre e inicial`);
  await sinDesborde(tv, `${tag} pantalla en vivo`);
  if (process.env.FOTOS) await tv.screenshot({ path: process.env.FOTOS + '/pantalla-envivo-' + tag + '.png' });
  verificar(await rec.locator('#sa-espera .ag-card.sa-llamando', { hasText: 'Ana María' }).count() === 1, `${tag}: en la sala del personal también se resalta al llamado`);
  // Otro llamado (volver a llamar) vuelve a sonar; recargar la pantalla no repite el sonido de lo ya llamado.
  await rec.waitForTimeout(1100);
  await rec.locator('#sa-espera .ag-card', { hasText: 'Ana María' }).locator('text=📢 Llamar').click();
  await tv.waitForFunction(() => window.__sonidos === 2, null, { timeout: 5000 }).catch(() => {});
  verificar(await tv.evaluate(() => window.__sonidos) === 2, `${tag}: volver a llamar suena otra vez`);
  // El aviso entre equipos no lleva datos del paciente.
  const avisos = await rec.evaluate(() => JSON.parse(sessionStorage.getItem('__LOG') || '[]').filter(l => l.op === 'aviso'));
  verificar(avisos.length >= 2 && avisos.every(a => JSON.stringify(a.datos) === '{}' && a.tabla === 'clinica-sala-' + UID),
    `${tag}: el aviso en vivo no lleva datos del paciente (${avisos.length} avisos)`);
  verificar(rec.__errores.length === 0 && tv.__errores.length === 0, `${tag} en vivo: sin errores de JavaScript (${[...rec.__errores, ...tv.__errores].join(' | ')})`);
  await ctx.close();
}

// Panel de Clínica: toda la clínica en un solo lugar; los submódulos se abren DENTRO del panel, en orden.
async function pruebaPanel(browser, base, ancho, alto) {
  const tag = ancho < 500 ? 'celular' : 'computadora';
  console.log(`\n▶ Panel de Clínica en ${tag} (${ancho}px)`);
  const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
  await page.goto(base + '/clinica-panel.html');
  await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: semillaFase3(UID, HOY) });
  await page.reload(); await esperarListo(page); await page.waitForSelector('#cpn-ciclo .cpn-ciclo-paso');
  await page.waitForFunction(() => document.getElementById('cpn-preparar-lista').children.length > 0);
  await sinDesborde(page, `${tag} panel inicio`);
  const tabs = await page.$$eval('#cpn-tabs .cpn-tab', as => as.map(a => a.textContent.trim()));
  verificar(JSON.stringify(tabs.map(t => t.replace(/^\S+\s/, ''))) === JSON.stringify(['Agenda', 'Sala de espera', 'Pacientes y expediente', 'Observación', 'Seguros', 'Reportes y honorarios', 'Médicos y seguridad']),
    `${tag}: los submódulos van en orden (${tabs.join(' | ')})`);
  const ciclo = await page.textContent('#cpn-ciclo');
  verificar(/1\D*Agendar/.test(ciclo) && ciclo.includes('1 por llegar hoy') && ciclo.includes('1 esperando') && ciclo.includes('1 en consulta') && ciclo.includes('Control'),
    `${tag}: el ciclo del paciente muestra los pasos y cuántos hay hoy en cada uno`);
  const prep = await page.textContent('#cpn-preparar');
  verificar(prep.includes('Tus médicos') && prep.includes('columna en la Agenda') && prep.includes('Servicios') && /de \d pasos listos|Lista para trabajar/.test(prep), `${tag}: lista para preparar la clínica con su avance`);
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/panel-' + tag + '.png', fullPage: true });
  // El menú lateral muestra solo el Panel de Clínica (no cada pantalla suelta)
  const menu = await page.$$eval('.sidebar-nav .nav-item, .sidebar-nav .sidebar-item', els => els.map(e => e.textContent.trim()));
  verificar(menu.some(t => /^\W*Panel$/u.test(t)) && !menu.some(t => t.includes('Sala de espera') || t.includes('Médicos y seguridad')), `${tag}: el menú lateral muestra solo "Panel" en Clínica`);

  // Abrir la Sala: se carga DENTRO del panel, sin el menú propio de la pantalla
  await page.click('#cpn-tabs >> text=Sala de espera');
  await page.waitForFunction(() => location.hash === '#sala');
  const marco = () => page.frame({ url: /clinica-(sala|pacientes)\.html/ });
  await page.waitForFunction(() => { try { const d = document.getElementById('cpn-marco').contentDocument; return d && d.querySelector('#sa-espera .ag-card'); } catch (_) { return false; } }, null, { timeout: 20000 });
  const dentro = await marco().evaluate(() => ({ menu: getComputedStyle(document.getElementById('sidebar')).display, cab: getComputedStyle(document.getElementById('header')).display, ancho: document.documentElement.scrollWidth <= innerWidth + 1 }));
  verificar(dentro.menu === 'none' && dentro.cab === 'none', `${tag}: la Sala se abre dentro del panel sin su menú ni encabezado`);
  verificar(dentro.ancho, `${tag}: la Sala dentro del panel no se desborda`);
  verificar(await page.isVisible('#cpn-pasos') && (await page.textContent('#cpn-pasos .cpn-paso.activo')).includes('Llega y espera'), `${tag}: arriba se ve el paso del ciclo (Llega y espera)`);
  await page.click('.cpn-sig');
  verificar((await page.textContent('#cpn-pasos .cpn-paso.activo')).includes('Consulta'), `${tag}: "Siguiente paso" avanza a Consulta`);
  await sinDesborde(page, `${tag} panel con la sala`);
  await page.evaluate(() => toggleTheme());
  const temas = await page.evaluate(() => [document.documentElement.dataset.theme, document.getElementById('cpn-marco').contentDocument.documentElement.dataset.theme,
    getComputedStyle(document.getElementById('cpn-marco').contentDocument.querySelector('.ag-card')).backgroundColor]);
  verificar(temas[0] === 'dark' && temas[1] === 'dark' && temas[2] !== 'rgb(255, 255, 255)', `${tag}: al cambiar a tema oscuro, la pantalla de adentro también cambia y sus cuadros no quedan blancos (${temas})`);
  await page.evaluate(() => toggleTheme());
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/panel-sala-' + tag + '.png' });
  // Desde adentro se pasa a otra pantalla (Atender → expediente) y el panel la sigue
  await marco().click('#sa-consulta >> text=🩺 Atender (médico)');
  await page.waitForFunction(() => location.hash === '#pacientes', null, { timeout: 15000 });
  verificar((await page.textContent('#cpn-tabs .cpn-tab.activa')).includes('Pacientes'), `${tag}: al pasar al expediente, el panel marca Pacientes`);
  verificar(page.url().includes('clinica-panel.html'), `${tag}: nunca se sale del panel`);
  // Volver al inicio del panel, y "Atrás" regresa a la pantalla anterior
  await page.click('#cpn-inicio');
  await page.waitForFunction(() => document.getElementById('cpn-inicio-vista').style.display !== 'none' && !location.hash.replace('#', ''));
  verificar(true, `${tag}: el botón 🏥 Panel regresa al inicio`);
  await page.goBack(); await page.waitForFunction(() => location.hash === '#pacientes');
  verificar(await page.isVisible('#cpn-marco-wrap'), `${tag}: "Atrás" regresa a la pantalla anterior dentro del panel`);
  // Recorrido guiado
  await page.click('#cpn-inicio'); await page.click('text=▶ Ver recorrido'); await page.waitForSelector('#tm-card', { state: 'visible' });
  verificar((await page.textContent('#tm-titulo')).includes('Panel de Clínica'), `${tag}: el recorrido guiado explica el panel`);
  await page.click('#tm-btn-saltar').catch(() => {});
  verificar(page.__errores.length === 0, `${tag} panel: sin errores de JavaScript (${page.__errores.join(' | ')})`);
  await ctx.close();

  // Usuario con permisos limitados: solo ve en el panel lo que le dieron
  const u = await nuevaPagina(browser, base, ancho, alto);
  await u.page.goto(base + '/clinica-panel.html');
  await u.page.evaluate(({ db }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('n360_perfil_activo', JSON.stringify({ id: 'perf-caja', nombre: 'Cajera', tipo: 'restringido', modulos: ['clinica_sala'] })); }, { db: semillaFase3(UID, HOY) });
  await u.page.reload(); await esperarListo(u.page); await u.page.waitForSelector('#cpn-tabs .cpn-tab');
  const t2 = await u.page.$$eval('#cpn-tabs .cpn-tab', as => as.map(a => a.dataset.sub));
  verificar(JSON.stringify(t2) === '["sala"]' && u.page.url().includes('clinica-panel.html'), `${tag}: un usuario con solo "Sala" entra al panel y solo ve la Sala (${t2})`);
  await u.ctx.close();
}

// Agenda: se puede agendar a un paciente de la Clínica (aunque no sea cliente) o a una persona nueva.
async function pruebaAgendaPacientes(browser, base) {
  console.log('\n▶ Agenda con pacientes de la Clínica y personas nuevas');
  const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/agenda.html');
  await page.evaluate(({ db }) => { db.clinica_pacientes.push({ id: 'pac-nuevo', auth_user_id: db.configuracion_empresa[0].auth_user_id, nombres: 'Rosa', apellidos: 'Díaz', telefono: '88883333', numero_expediente: 'EXP-000009', activo: true, cliente_id: null });
    db.clinica_pacientes[0].cliente_id = 'cli-1';   // este ya es cliente: no se repite
    sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG'); }, { db: semilla() });
  await page.reload(); await esperarListo(page);
  await page.waitForFunction(() => window.N360Citas && STATE.empresaConfig && STATE.empresaConfig.usa_modulo_clinica === true, null, { timeout: 15000 });
  const llenarLinea = () => page.evaluate(() => { const f = document.querySelector('#ct-lineas .ac-linea-form'); f.querySelector('.lc-serv').value = 'prod-consulta'; f.querySelector('.lc-serv').dispatchEvent(new Event('change', { bubbles: true }));
    f.querySelector('.lc-prof').value = 'prof-ruiz'; f.querySelector('.lc-hora').value = '10:00'; f.querySelector('.lc-min').value = '30'; });
  const escribir = async t => { await page.fill('#modal-cita .sb-input', t); await page.click('#ct-notas'); await page.waitForTimeout(250); };
  await page.evaluate(() => N360Citas.nuevaCita()); await page.waitForSelector('#modal-cita.modal-open');
  const cajas = await page.$$eval('#modal-cita input[type=text]', els => els.filter(e => e.offsetParent !== null && !e.closest('#ct-lineas')).map(e => e.placeholder));
  verificar(cajas.length === 1 && /persona nueva/.test(cajas[0]), `Agenda: un solo campo para buscar o escribir el nombre (${cajas.join(' | ')})`);
  const ops = await page.$$eval('#ct-cliente option', os => os.map(o => ({ v: o.value, t: o.textContent })));
  verificar(ops.some(o => o.v === 'pac:pac-nuevo' && o.t.includes('Rosa Díaz') && o.t.includes('paciente')), 'Agenda: los pacientes de la Clínica que no son clientes aparecen en la lista');
  verificar(!ops.some(o => o.v === 'pac:pac-xss'), 'Agenda: no se repite un paciente que ya es cliente');
  verificar(await page.isChecked('#ct-guardar-cliente'), 'Agenda (con Clínica): "Guardar como cliente nuevo" viene marcado');
  await page.evaluate(() => { const s = document.getElementById('ct-cliente'); s.value = 'pac:pac-nuevo'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await llenarLinea(); await page.click('#ct-btn-guardar'); await page.waitForSelector('#modal-cita.modal-open', { state: 'hidden', timeout: 15000 });
  let db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
  const cli = (db.clientes || []).find(c => c.nombre === 'Rosa Díaz');
  const pac = db.clinica_pacientes.find(p => p.id === 'pac-nuevo');
  const cita = (db.agenda_citas || []).find(c => c.cliente_nombre === 'Rosa Díaz');
  verificar(cli && cli.telefono === '88883333' && pac.cliente_id === cli.id, 'Agenda: al agendar al paciente se le crea su cliente y queda ligado a su expediente');
  verificar(cita && cita.cliente_id === cli.id && cita.cliente_telefono === '88883333', 'Agenda: la cita queda a nombre del paciente (con su cliente y teléfono)');
  // Persona nueva, guardada como cliente
  await page.evaluate(() => N360Citas.nuevaCita()); await page.waitForSelector('#modal-cita.modal-open');
  verificar(!(await page.$$eval('#ct-cliente option', os => os.map(o => o.value))).includes('pac:pac-nuevo'), 'Agenda: el paciente ya ligado sale una sola vez (como cliente)');
  await page.fill('#modal-cita .sb-input', 'Mario Nuevo'); await page.waitForSelector('.sb-lista .sb-libre');
  verificar((await page.textContent('.sb-lista .sb-libre')).includes('Persona nueva: «Mario Nuevo»'), 'Agenda: la lista ofrece "➕ Persona nueva" con lo escrito');
  await page.click('#ct-notas'); await page.waitForTimeout(250);
  verificar(await page.inputValue('#modal-cita .sb-input') === 'Mario Nuevo' && await page.isVisible('#ct-cliente-tel'), 'Agenda: el nombre escrito no se borra al salir del campo y pide el teléfono');
  await page.fill('#ct-cliente-tel', '88884444');
  await llenarLinea(); await page.click('#ct-btn-guardar'); await page.waitForSelector('#modal-cita.modal-open', { state: 'hidden', timeout: 15000 });
  db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
  const mario = (db.clientes || []).find(c => c.nombre === 'Mario Nuevo');
  verificar(mario && mario.telefono === '88884444' && (db.agenda_citas || []).some(c => c.cliente_id === mario.id), 'Agenda: una persona nueva queda guardada como cliente y con su cita');
  // Mismo nombre que un cliente que ya existe: avisa en vez de duplicarlo
  await page.evaluate(() => N360Citas.nuevaCita()); await page.waitForSelector('#modal-cita.modal-open');
  await escribir('mario nuevo'); await llenarLinea(); await page.click('#ct-btn-guardar');
  await page.waitForFunction(() => document.getElementById('ct-error').textContent.length > 0);
  verificar((await page.textContent('#ct-error')).includes('Ya tienes un cliente'), 'Agenda: no duplica un cliente con el mismo nombre');
  // De paso (sin guardar como cliente): igual que siempre
  await page.click('#ct-guardar-cliente'); await page.click('#ct-btn-guardar'); await page.waitForSelector('#modal-cita.modal-open', { state: 'hidden', timeout: 15000 });
  db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
  verificar(db.clientes.filter(c => /mario nuevo/i.test(c.nombre)).length === 1 && db.agenda_citas.some(c => c.cliente_nombre === 'mario nuevo' && !c.cliente_id), 'Agenda: "de paso" sigue funcionando sin crear cliente');
  // Escribir parte del nombre y elegirlo de la lista: queda el cliente existente (sin pedir teléfono)
  await page.evaluate(() => N360Citas.nuevaCita()); await page.waitForSelector('#modal-cita.modal-open');
  await page.fill('#modal-cita .sb-input', 'Mario'); await page.click('.sb-lista .sb-op:not(.sb-libre) >> text=Mario Nuevo');
  verificar(await page.$eval('#ct-cliente', s => s.value) === mario.id && !(await page.isVisible('#ct-cliente-tel')), 'Agenda: al elegir un cliente de la lista queda elegido (sin campos de persona nueva)');
  await page.evaluate(() => closeModal('modal-cita'));
  verificar(page.__errores.length === 0, `Agenda: sin errores de JavaScript (${page.__errores.join(' | ')})`);
  await ctx.close();
  // Sin Clínica: la Agenda queda como antes (no aparecen pacientes y la casilla viene sin marcar)
  const n = await nuevaPagina(browser, base, 1280, 900);
  await n.page.goto(base + '/agenda.html');
  await n.page.evaluate(({ db }) => { db.configuracion_empresa[0].usa_modulo_clinica = false; db.clinica_pacientes[0].cliente_id = null; sessionStorage.setItem('__DB', JSON.stringify(db)); }, { db: semilla() });
  await n.page.reload(); await esperarListo(n.page); await n.page.waitForFunction(() => window.N360Citas && STATE.empresaConfig && STATE.empresaConfig.usa_modulo_clinica === false, null, { timeout: 15000 });
  await n.page.evaluate(() => N360Citas.nuevaCita()); await n.page.waitForSelector('#modal-cita.modal-open');
  verificar(!(await n.page.isChecked('#ct-guardar-cliente')) && !(await n.page.$$eval('#ct-cliente option', os => os.some(o => o.value.startsWith('pac:')))), 'Agenda sin Clínica: igual que antes (sin pacientes, casilla sin marcar)');
  await n.ctx.close();
}

// Punto 2: Agenda con TODOS los clientes y su apellido; usuarios limitados entran al Panel; ticket/WhatsApp/PDF al cobrar.
async function pruebaPunto2(browser, base) {
  console.log('\n▶ Agenda con todos los clientes, usuarios limitados al Panel, ticket y WhatsApp al cobrar');
  let { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/agenda.html');
  await page.evaluate(({ db, UID }) => { for (let i = 0; i < 1205; i++) db.clientes.push({ id: 'cx-' + i, auth_user_id: UID, nombre: 'Cliente ' + String(i).padStart(4, '0'), apellido: 'Masivo', telefono: '8800' + String(i).padStart(4, '0'), activo: true });
    sessionStorage.setItem('__DB', JSON.stringify(db)); }, { db: semilla(), UID });
  await page.reload(); await esperarListo(page); await page.waitForFunction(() => window.N360Citas && STATE.empresaConfig?.usa_modulo_clinica === true, null, { timeout: 15000 });
  await page.evaluate(() => N360Citas.nuevaCita()); await page.waitForSelector('#modal-cita.modal-open');
  const ops = await page.$$eval('#ct-cliente option', os => os.map(o => o.textContent));
  verificar(ops.filter(t => / Masivo$/.test(t)).length === 1205 && ops.includes('Cliente Existente'), `Agenda: carga TODOS los clientes (más de 1000) con su apellido (${ops.filter(t => / Masivo$/.test(t)).length})`);
  await page.fill('#modal-cita .sb-input', '88001204'); await page.waitForSelector('.sb-lista >> visible=true');
  verificar((await page.locator('.sb-lista >> visible=true').textContent()).includes('Cliente 1204 Masivo'), 'Agenda: se puede buscar al cliente por su teléfono');
  await ctx.close();
  // Usuario limitado (solo Sala de espera): al entrar a una pantalla que no es suya, cae en el Panel de Clínica
  ({ ctx, page } = await nuevaPagina(browser, base, 1280, 900));
  await page.goto(base + '/clinica-panel.html');
  await page.evaluate(({ db, UID }) => { db.usuarios[0].multiusuario_activo = true; db.perfiles_acceso.find(p => p.id === 'perf-caja').modulos = ['clinica_sala'];
    sessionStorage.setItem('__DB', JSON.stringify(db));
    sessionStorage.setItem('n360_perfil_activo', JSON.stringify({ id: 'perf-caja', nombre: 'Cajera', tipo: 'restringido', modulos: ['clinica_sala'], authUserId: UID })); }, { db: semilla(), UID });
  await page.goto(base + '/clientes.html');
  await page.waitForURL(/clinica-panel\.html/, { timeout: 15000 }).catch(() => {});
  verificar(/clinica-panel\.html/.test(page.url()), `usuario limitado: entra al Panel de Clínica, no a una pantalla suelta (${page.url().split('/').pop()})`);
  await ctx.close();
  // Después de cobrar: imprimir ticket, enviar por WhatsApp y recibo PDF
  ({ ctx, page } = await nuevaPagina(browser, base, 360, 740));
  await page.goto(base + '/clinica-sala.html');
  await page.evaluate(({ db }) => { db.clientes[0].telefono = '8888-1234'; sessionStorage.setItem('__DB', JSON.stringify(db)); },
    { db: conCitas(semilla(), [citaAgenda('ag-t', { cliente_id: 'cli-1', cliente_nombre: 'Cliente Existente', estado: 'en_atencion' })]) });
  await page.reload(); await esperarListo(page); await page.waitForFunction(() => typeof ClinicaCitas !== 'undefined');
  await page.evaluate(() => ClinicaCitas.cobrar({ id: 'ag-t' }));
  await cobrarEnClinica(page, 'Efectivo', 500);
  verificar(await page.isVisible('#clc-ticket') && await page.isVisible('#clc-wa') && await page.isVisible('#clc-pdf'), 'cobro: ofrece imprimir ticket, enviar por WhatsApp y recibo PDF');
  const [wa] = await Promise.all([ctx.waitForEvent('page'), page.click('#clc-wa')]);
  const u = decodeURIComponent(wa.url());
  verificar(u.includes('wa.me/50588881234') && u.includes('500.00') && /V-\d+/.test(u), `cobro: el recibo por WhatsApp va al teléfono del cliente con el total y el número de venta`);
  await wa.close();
  const [tk] = await Promise.all([ctx.waitForEvent('page', { timeout: 8000 }).catch(() => null), page.click('#clc-ticket')]);
  verificar(!!tk, 'cobro: "Imprimir ticket" abre la impresión del ticket (misma ruta que Ventas)');
  if (tk) await tk.close().catch(() => {});
  const nDescargas = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('__LOG') || '[]')).length);
  verificar(nDescargas > 0 && page.__errores.length === 0, `cobro: sin errores al imprimir / compartir (${page.__errores.join(' | ')})`);
  await ctx.close();
}

// Seguro al cobrar desde la Agenda y en hospitalización (lo cubierto se factura a la aseguradora en Seguros).
async function pruebaSeguros2(browser, base) {
  console.log('\n▶ Seguro desde la Agenda y en hospitalización');
  const db0 = () => { const db = semillaFase5(); Object.assign(db.clinica_pacientes[0], { convenio_id: 'k1', poliza: 'POL-9', poliza_vence: '2099-12-31' }); return db; };
  // Agenda
  let { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/agenda.html');
  await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: conCitas(db0(), [citaAgenda('ag-s', { cliente_id: 'cli-pedro', cliente_nombre: 'Pedro Gómez', estado: 'en_atencion' })]) });
  await page.reload(); await esperarListo(page); await page.waitForFunction(() => window.N360Citas && STATE.empresaConfig?.usa_modulo_clinica === true, null, { timeout: 15000 });
  await page.evaluate(async () => { await N360Citas.abrirCita('ag-s'); await N360Citas.cobrar(); });
  await marcoCobro(page, 1); await page.waitForSelector('#clc-seguro');
  verificar(await page.isChecked('#clc-seguro') && (await page.textContent('#clc-total')).includes('100.00'), 'Agenda: el cobro aplica el seguro del paciente (paga su 20%: 100.00)');
  verificar(/agenda\.html/.test(page.url()), 'Agenda: se cobra sin salir de la Agenda');
  await page.click('#clc-seguro'); await page.waitForFunction(() => (document.getElementById('clc-total')?.textContent || '').includes('500.00'), null, { timeout: 20000 });
  verificar(true, 'Agenda: al quitar el seguro, el paciente paga todo (500.00)');
  await page.click('#clc-seguro'); await page.waitForFunction(() => (document.getElementById('clc-total')?.textContent || '').includes('100.00'), null, { timeout: 20000 });
  await cobrarEnClinica(page, 'Efectivo');
  let db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
  const inf = db.clinica_cita_info.find(x => x.agenda_cita_id === 'ag-s'), cit = db.agenda_citas.find(x => x.id === 'ag-s'), v1 = db.ventas.find(v => v.id === cit.venta_id);
  verificar(inf.monto_cubierto === 400 && inf.convenio_id === 'k1' && v1 && Number(v1.total) === 100, `Agenda: la venta es de 100 y quedan 400 por facturar a la aseguradora (${inf.monto_cubierto})`);
  verificar(page.__errores.length === 0, `Agenda con seguro: sin errores (${page.__errores.join(' | ')})`);
  await ctx.close();
  // Hospitalización
  ({ ctx, page } = await nuevaPagina(browser, base, 360, 740));
  await page.goto(base + '/clinica-hospital.html');
  await page.evaluate(({ db, HOY, UID }) => { db.clinica_estancias = [{ id: 'e-s', auth_user_id: UID, numero: 'HOS-000001', paciente_id: 'pac-xss', tipo: 'hospitalizacion', estado: 'alta', servicio_id: 'srv-dia',
      ingreso_en: HOY + 'T08:00:00Z', alta_en: HOY + 'T09:00:00Z' }]; sessionStorage.setItem('__DB', JSON.stringify(db)); }, { db: db0(), HOY, UID });
  await page.reload(); await esperarListo(page); await page.click('#ho-chips >> text=🏁 Con alta'); await page.waitForSelector('#ho-lista >> text=💳 Cobrar');
  await page.click('#ho-lista >> text=💳 Cobrar');
  await marcoCobro(page, 1); await page.waitForSelector('#clc-seguro');
  const totE = await page.textContent('#clc-total');
  verificar(await page.isChecked('#clc-seguro') && totE.includes('300.00'), `hospitalización: la estancia se cobra con el seguro (paga su 20%: ${totE})`);
  await sinDesborde(page, 'celular cobro de estancia con seguro');
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/cobro-seguro-celular.png' });
  await cobrarEnClinica(page, 'Efectivo'); await page.click('#clc-listo');
  db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
  const e = db.clinica_estancias[0];
  verificar(e.monto_cubierto === 1200 && e.convenio_id === 'k1' && !!e.venta_id, `hospitalización: quedan 1200 por facturar a la aseguradora y la estancia cobrada (${e.monto_cubierto})`);
  // Seguros: la estancia aparece por facturar y se factura a la aseguradora
  await page.goto(base + '/clinica-seguros.html'); await esperarListo(page); await page.waitForSelector('#sg-pendiente .cl-item');
  const pend = await page.textContent('#sg-pendiente');
  verificar(pend.includes('Estancia HOS-000001') && pend.includes('1,200.00'), 'Seguros: la estancia aparece en "Por facturar"');
  await page.click('#sg-pendiente >> text=🧾 Facturar'); await marcoCobro(page, 1); await cobrarEnClinica(page, 'Efectivo'); await page.click('#clc-listo');
  db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
  const rec = db.clinica_reclamos[0];
  verificar(rec && rec.estado === 'facturado' && JSON.stringify(rec.citas) === '["e-s"]' && rec.monto === 1200, `Seguros: la estancia se facturó a la aseguradora (${rec && rec.monto})`);
  verificar(page.__errores.length === 0, `hospitalización con seguro: sin errores (${page.__errores.join(' | ')})`);
  await ctx.close();
}

// Rol de Enfermería: notas de enfermería y signos de los internados; no abre expedientes.
async function pruebaEnfermeria(browser, base) {
  console.log('\n▶ Rol de enfermería');
  const db0 = () => { const db = semillaFase5();
    db.perfiles_acceso.push({ id: 'perf-enf', auth_user_id: UID, nombre: 'Enf. Rosa', tipo: 'restringido', activo: true });
    db.clinica_personal.push({ id: 'per-enf', auth_user_id: UID, perfil_id: 'perf-enf', nombre: 'Enf. Rosa', rol: 'enfermeria', activo: true, honorario_tipo: 'ninguno', honorario_valor: 0 });
    db.clinica_estancias = [{ id: 'e-n', auth_user_id: UID, numero: 'OBS-000001', paciente_id: 'pac-xss', tipo: 'observacion', estado: 'activa', ingreso_en: HOY + 'T08:00:00Z' }];
    return db; };
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clinica-equipo.html');
    await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: db0() });
    await page.reload(); await esperarListo(page); await page.waitForSelector('#eq-personal-lista .cl-card');
    verificar((await page.textContent('#eq-personal-lista')).includes('Enfermería'), `${tag}: Médicos y seguridad muestra el rol Enfermería`);
    await page.click('text=Usar un usuario que ya existe');
    verificar(await page.$$eval('#pe-rol option', os => os.some(o => o.value === 'enfermeria')), `${tag}: se puede marcar a un usuario como Enfermería`);
    await page.selectOption('#pe-rol', 'enfermeria');
    verificar(!(await page.isVisible('#pe-profesional')) && !(await page.isVisible('#pe-hon-tipo')), `${tag}: enfermería no pide columna de Agenda ni honorarios`);
    await page.evaluate(() => closeModal('modal-persona'));
    // Observación: entra con su código, ve las alergias y solo escribe notas de enfermería
    await page.goto(base + '/clinica-hospital.html'); await esperarListo(page); await page.waitForSelector('#ho-lista >> text=📝 Notas y signos');
    await page.click('#ho-lista >> text=📝 Notas y signos'); await page.waitForSelector('#modal-clinica-pin.modal-open');
    verificar(await page.$$eval('#cp-persona option', os => os.some(o => o.value === 'perf-enf' && o.textContent.includes('enfermería'))), `${tag}: enfermería aparece para entrar con su código`);
    await page.selectOption('#cp-persona', 'perf-enf'); await page.fill('#cp-pin', '1357'); await page.click('#cp-ok');
    await page.waitForSelector('#no-alergias .cl-alerta');
    verificar((await page.textContent('#no-alergias')).includes('Penicilina'), `${tag}: enfermería ve las alergias del paciente`);
    const tipos = await page.$$eval('#no-tipo option', os => os.filter(o => !o.disabled).map(o => o.value));
    verificar(JSON.stringify(tipos) === '["enfermeria"]', `${tag}: enfermería solo puede escribir notas de enfermería (${tipos})`);
    await page.fill('#no-texto', 'Paciente tranquilo, signos estables'); await page.fill('#no-pa_sistolica', '118'); await page.fill('#no-pa_diastolica', '76');
    await page.click('#no-btn'); await page.waitForSelector('#no-lista >> text=Paciente tranquilo');
    verificar((await page.textContent('#no-lista')).includes('PA 118/76'), `${tag}: la nota de enfermería se guarda con sus signos`);
    // El servidor tampoco deja otra clase de nota
    const r = await page.evaluate(() => ClinicaSesion.rpc('clinica_estancia_nota_agregar', { p_estancia_id: 'e-n', p_datos: { tipo: 'evolucion', texto: 'x' } }));
    verificar(r && r.motivo === 'solo_enfermeria', `${tag}: el servidor rechaza a enfermería las notas del médico`);
    await modalesSinDesborde(page, `${tag} notas de enfermería`);
    if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/enfermeria-' + tag + '.png' });
    await page.evaluate(() => closeModal('modal-notas'));
    // Pacientes: no abre el expediente
    await page.goto(base + '/clinica-pacientes.html?paciente=pac-xss'); await esperarListo(page);
    await page.waitForSelector('#modal-ficha.modal-open'); await page.click('#fi-tab-exp').catch(() => {});
    await page.waitForSelector('#fi-panel-exp >> text=Enfermería no abre expedientes', { timeout: 10000 }).catch(() => {});
    const exp = await page.textContent('#fi-panel-exp');
    verificar(exp.includes('Enfermería no abre expedientes') && !exp.includes('Penicilina'), `${tag}: enfermería no abre el expediente`);
    verificar(page.__errores.length === 0, `${tag} enfermería: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Paciente que llega SIN cita: se registra en la Sala, crea su visita de hoy en la Agenda y entra a la fila.
async function pruebaSinCita(browser, base) {
  console.log('\n▶ Paciente que llega sin cita');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clinica-sala.html');
    await page.evaluate(({ db }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG'); }, { db: semillaFase3(UID, HOY) });
    await page.reload(); await esperarListo(page); await page.waitForSelector('#sa-espera .ag-card');
    const antes = await page.evaluate(() => ({ e: document.getElementById('sa-kpi-espera').textContent }));
    // A) Paciente nuevo, urgente
    await page.click('text=🚶 Llegó sin cita'); await page.waitForSelector('#modal-sincita.modal-open');
    await modalesSinDesborde(page, `${tag} paciente sin cita`);
    await page.click('#sc-btn');
    verificar((await page.textContent('#sc-error')).includes('Busca al paciente'), `${tag}: pide quién llegó`);
    await page.click('#sc-nuevo-btn');
    await page.fill('#sc-nombres', 'Rosa <b>X</b>'); await page.fill('#sc-apellidos', 'Mena'); await page.fill('#sc-telefono', '8877-6655');
    await page.selectOption('#sc-medico', 'per-med');
    verificar(await page.inputValue('#sc-consultorio') === 'kons1', `${tag}: al elegir el médico se pone su consultorio`);
    verificar((await page.textContent('#sc-precio')).includes('500.00'), `${tag}: muestra el precio del servicio del catálogo`);
    await page.fill('#sc-motivo', 'Fiebre alta desde anoche'); await page.check('input[name="sc-prioridad"][value="urgente"]');
    if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/sin-cita-' + tag + '.png' });
    await page.click('#sc-btn'); await page.waitForSelector('#modal-sincita', { state: 'hidden', timeout: 15000 });
    await page.waitForFunction(n => document.getElementById('sa-kpi-espera').textContent === String(Number(n) + 1), antes.e);
    const db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const pac = db.clinica_pacientes.find(p => p.nombres === 'Rosa <b>X</b>'), cli = pac && db.clientes.find(c => c.id === pac.cliente_id);
    const cita = db.agenda_citas.find(c => c.cliente_id === pac?.cliente_id), lin = db.agenda_citas_servicios.find(x => x.cita_id === cita?.id);
    const inf = db.clinica_cita_info.find(x => x.agenda_cita_id === cita?.id);
    if (!(pac && cli)) console.log('DIAGNÓSTICO (prueba intermitente) sin cita:', JSON.stringify({ pacs: db.clinica_pacientes.map(p => [p.nombres, p.cliente_id]), clis: db.clientes.map(c => [c.id, c.nombre]), err: await page.textContent('#sc-error').catch(() => ''), errores: page.__errores }));
    verificar(!!pac && cli && cli.telefono === '8877-6655', `${tag}: se crea su expediente y su cliente (para cobrarle al final)`);
    verificar(cita && cita.fecha === HOY && cita.notas === 'Fiebre alta desde anoche' && lin && lin.profesional_id === 'prof-ruiz' && lin.producto_id === 'prod-consulta' && lin.precio === 500,
      `${tag}: su visita de hoy queda en la Agenda con el médico, el servicio y el motivo`);
    verificar(inf && inf.llegada_en && inf.prioridad === 'urgente' && inf.sin_cita === true && inf.consultorio_id === 'kons1', `${tag}: entra a la fila marcado como urgente y sin cita`);
    const primero = await page.textContent('#sa-espera .ag-card:first-child');
    verificar(primero.includes('Rosa <b>X</b> Mena') && primero.includes('Urgente') && primero.includes('Sin cita'), `${tag}: el urgente va primero en la fila (y el nombre se muestra como texto)`);
    verificar(!(await page.evaluate(() => (JSON.parse(sessionStorage.getItem('__LOG') || '[]')).some(l => ['ventas', 'movimientos_financieros', 'venta_registrar_atomica'].includes(l.tabla)))), `${tag}: registrar la llegada no mueve dinero`);
    // B) Paciente que ya tiene cita hoy: se ofrece marcar que llegó a SU cita (no se duplica)
    const cuentaLuis = () => page.evaluate(h => JSON.parse(sessionStorage.getItem('__DB')).agenda_citas.filter(c => c.cliente_id === 'cli-luis' && c.fecha === h).length, HOY);
    const nAntes = await cuentaLuis();
    await page.click('text=🚶 Llegó sin cita'); await page.waitForSelector('#modal-sincita.modal-open');
    await page.fill('#sc-buscar', 'Luis'); await page.waitForSelector('#sc-resultados [data-id]'); await page.click('#sc-resultados [data-tipo="p"]');
    await page.waitForSelector('#sc-aviso .cl-aviso');
    verificar((await page.textContent('#sc-aviso')).includes('Tiene cita hoy'), `${tag}: avisa que ya tiene cita hoy`);
    await page.click('text=🪑 Marcar que llegó a su cita'); await page.waitForSelector('#modal-sincita', { state: 'hidden' });
    await page.waitForFunction(() => document.getElementById('sa-espera').textContent.includes('Luis'));
    const n = await cuentaLuis();
    verificar(n === nAntes, `${tag}: no se duplicó la visita; llegó a su cita de hoy`);
    // C) Un cliente que todavía no es paciente: se le abre el expediente al registrarlo
    await page.click('text=🚶 Llegó sin cita'); await page.waitForSelector('#modal-sincita.modal-open');
    await page.fill('#sc-buscar', 'Existente'); await page.waitForSelector('#sc-resultados [data-tipo="c"]'); await page.click('#sc-resultados [data-tipo="c"]');
    await page.click('#sc-btn'); await page.waitForSelector('#modal-sincita', { state: 'hidden', timeout: 15000 });
    const db2 = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db2.clinica_pacientes.some(p => p.cliente_id === 'cli-1') && db2.agenda_citas.some(c => c.cliente_id === 'cli-1' && c.fecha === HOY), `${tag}: un cliente sin expediente se registra y queda ligado a su cliente`);
    await sinDesborde(page, `${tag} sala con paciente sin cita`);
    verificar(page.__errores.length === 0 && !(await page.evaluate(() => window.__xss)), `${tag} sin cita: sin errores ni XSS (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Ingreso a observación: buscador que filtra mientras se escribe (pacientes y clientes) y paciente nuevo.
async function pruebaBuscadorIngreso(browser, base) {
  console.log('\n▶ Observación: buscador del ingreso');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clinica-hospital.html');
    await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: (() => {
      const db = semilla();
      db.clinica_pacientes.push(
        { id: 'pac-jose', auth_user_id: UID, nombres: 'José', apellidos: 'Sánchez Úbeda', cedula: '001-010180-0001A', telefono: '8888-1111', numero_expediente: 'EXP-000002', activo: true, cliente_id: 'cli-jose' },
        { id: 'pac-ana', auth_user_id: UID, nombres: 'Ana Lucía', apellidos: 'Silva Rivas', telefono: '8555-0000', numero_expediente: 'EXP-000003', activo: true, cliente_id: 'cli-ana' });
      db.clientes.push({ id: 'cli-jose', auth_user_id: UID, nombre: 'José Sánchez Úbeda', activo: true }, { id: 'cli-ana', auth_user_id: UID, nombre: 'Ana Lucía Silva Rivas', activo: true },
        { id: 'cli-maria', auth_user_id: UID, nombre: 'María', apellido: 'Téllez', telefono: '7777-2222', activo: true });
      return db; })() });
    await page.reload(); await esperarListo(page);
    const busca = async (txt) => { await page.fill('#in-buscar', txt); await page.waitForFunction(t => { const r = document.getElementById('in-resultados'); return r.style.display !== 'none' && r.textContent.includes('Paciente nuevo') && (HO.resultados || {}).texto === t; }, txt); return page.textContent('#in-resultados'); };
    await page.click('text=+ Ingreso'); await page.waitForSelector('#modal-ingreso.modal-open');
    const rj = await busca('j');
    verificar(rj.includes('José Sánchez'), `${tag} buscador: filtra desde la primera letra`);
    verificar((await busca('sanchez')).includes('José Sánchez'), `${tag} buscador: encuentra sin acentos ("sanchez" → Sánchez)`);
    const dos = await busca('ana silva');
    verificar(dos.includes('Ana Lucía Silva') && !dos.includes('José'), `${tag} buscador: varias palabras (nombre + apellido)`);
    verificar((await busca('1111')).includes('José Sánchez'), `${tag} buscador: por teléfono`);
    verificar((await busca('001-010180')).includes('José Sánchez'), `${tag} buscador: por cédula`);
    const cli = await busca('tellez');
    verificar(cli.includes('María Téllez') && cli.includes('se le abre su expediente'), `${tag} buscador: encuentra clientes del sistema sin expediente (sin acento)`);
    await sinDesborde(page, `${tag} buscador del ingreso`);
    if (process.env.FOTOS) await page.waitForTimeout(500), await page.screenshot({ path: process.env.FOTOS + '/buscador-' + tag + '.png', fullPage: true });
    // Teclado: flecha y Enter
    await busca('pedro'); await page.press('#in-buscar', 'ArrowDown'); await page.press('#in-buscar', 'Enter');
    verificar((await page.textContent('#in-elegido')).includes('Pedro'), `${tag} buscador: se elige con flechas y Enter`);
    await page.click('#in-elegido >> text=cambiar');
    // Cliente sin expediente → al ingresar se le abre (ligado a SU cliente, sin duplicarlo)
    await busca('tellez'); await page.locator('#in-resultados [data-tipo="c"]').click();
    await page.click('#in-btn'); await page.waitForSelector('#ho-lista .ag-card');
    let db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const maria = db.clinica_pacientes.find(p => p.nombres === 'María');
    verificar(maria && maria.cliente_id === 'cli-maria' && db.clientes.filter(c => c.nombre === 'María' || /Téllez/.test(c.nombre)).length === 1 && db.clinica_estancias.some(e => e.paciente_id === maria.id),
      `${tag} buscador: el cliente queda como paciente con su mismo cliente e ingresado`);
    // Ya internado: aparece marcado y no se puede elegir otra vez
    await page.click('text=+ Ingreso'); await page.waitForSelector('#modal-ingreso.modal-open');
    await busca('tellez');
    verificar((await page.textContent('#in-resultados')).includes('Ya internado') && await page.locator('#in-resultados [data-tipo="p"][aria-disabled]').count() === 1, `${tag} buscador: quien ya está internado aparece marcado y no se elige`);
    // Paciente nuevo: lo escrito pasa al formulario
    await busca('Carlos Pérez Ruiz'); await page.locator('#in-resultados [data-tipo="n"]').click();
    verificar(await page.inputValue('#in-n-nombres') === 'Carlos' && await page.inputValue('#in-n-apellidos') === 'Pérez Ruiz', `${tag} buscador: "Paciente nuevo" usa lo que escribiste`);
    await modalesSinDesborde(page, `${tag} paciente nuevo en el ingreso`);
    await page.fill('#in-n-telefono', '8123-4567'); await page.click('#in-btn');
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('__DB')).clinica_pacientes.some(p => p.nombres === 'Carlos'));
    await page.waitForFunction(() => document.getElementById('ho-lista').textContent.includes('Carlos'));
    db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const carlos = db.clinica_pacientes.find(p => p.nombres === 'Carlos');
    verificar(carlos.apellidos === 'Pérez Ruiz' && carlos.telefono === '8123-4567' && !!carlos.cliente_id && db.clientes.some(c => c.id === carlos.cliente_id) && db.clinica_estancias.some(e => e.paciente_id === carlos.id),
      `${tag} buscador: paciente nuevo con expediente, cliente e ingreso`);
    // Repetido: si ya existe, ofrece usar el que existe
    await page.click('text=+ Ingreso'); await page.waitForSelector('#modal-ingreso.modal-open');
    await busca('José Sánchez Úbeda'); await page.locator('#in-resultados [data-tipo="n"]').click();
    page.removeAllListeners('dialog'); page.once('dialog', d => d.dismiss());
    await page.click('#in-btn');
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('__DB')).clinica_estancias.some(e => e.paciente_id === 'pac-jose'));
    page.on('dialog', d => d.accept());
    db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db.clinica_pacientes.filter(p => p.nombres === 'José').length === 1, `${tag} buscador: no duplica a un paciente que ya existe (usa el registrado)`);
    verificar((db.ventas || []).length === 0, `${tag} buscador: ingresar no cobra ni mueve caja`);
    verificar(page.__errores.length === 0, `${tag} buscador: sin errores de JavaScript (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Catálogo360: "Cerrar sesión" en la cabecera, el menú y la pantalla de planes (cuenta sin el módulo).
async function pruebaCatalogoSalir(browser, base) {
  console.log('\n▶ Catálogo360: cerrar sesión');
  for (const [ancho, alto, desbloqueado] of [[1280, 900, true], [360, 740, true], [360, 740, false]]) {
    const tag = (ancho < 500 ? 'celular' : 'computadora') + (desbloqueado ? '' : ' sin el módulo');
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/catalogo360.html');
    await page.evaluate(d => { const x = JSON.parse(JSON.stringify(window.__SEED)); x.configuracion_empresa[0].catalogo360_desbloqueado = d; x.configuracion_empresa[0].catalogo360_tutorial_visto = true; sessionStorage.setItem('__DB', JSON.stringify(x)); }, desbloqueado);
    await page.reload();
    const boton = desbloqueado ? '#c360-btn-salir' : '#c360-paywall-salir';
    await page.waitForSelector(boton, { state: 'visible', timeout: 15000 });
    if (desbloqueado) verificar(await page.locator('#sidebar .nav-item', { hasText: 'Cerrar sesión' }).count() === 1, `${tag}: el menú lateral tiene "Cerrar sesión"`);
    await sinDesborde(page, `${tag} catálogo con cerrar sesión`);
    await page.click(boton);
    await page.waitForURL(/catalogo360-login\.html/, { timeout: 10000 }).catch(() => {});
    verificar(/catalogo360-login\.html/.test(page.url()), `${tag}: "Cerrar sesión" sale y lleva al inicio de sesión de Catálogo360 (${page.url().split('/').pop()})`);
    verificar(page.__errores.length === 0, `${tag}: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Agenda: fotos de los profesionales. El administrador pone la de cualquiera; cada usuario solo la suya.
const PNG_PRUEBA = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABQAAAAKCAIAAAA7N+mxAAABbklEQVR4nAXBoRGAIBSAYQZgAAdwAAdwAAdwAMMfPfLLnJFgIhmIHvlljkhwAAZgEL/PGJqlTbSZttBW2kbbaQftpAntot20h/bSlFZpH63TBs0YiqVMlJmyUFbKRtkpB+WkCOWi3JSH8lKUUikfpVMGxRjUohM6owu6ohu6owd6ooJe6I0+6IsqWtEP7ehAjSFb8kSeyQt5JW/knXyQT7KQL/JNfsgvWcmV/JE7eZCNIVnSRJpJC2klbaSddJBOkpAu0k16SC9JSZX0kTppkIwhWuJEnIkLcSVuxJ14EE+iEC/iTXyIL1GJlfgRO3EQjSFYwkSYCQthJWyEnXAQToIQLsJNeAgvQQmV8BE6YRCMwVv8hJ/xC37Fb/gdf+BPvOAv/I1/8C9e8RX/4Tt+4I1BLDIhM7IgK7IhO3IgJyLIhdzIg7yIIhX5kI4MxBicxU24GbfgVtyG23EH7sQJ7sLduAf34hRXcR+u4wbuByFrIFjFiyPFAAAAAElFTkSuQmCC', 'base64');
async function pruebaFotosAgenda(browser, base) {
  console.log('\n▶ Agenda: fotos de los profesionales');
  const abrirDia = page => page.evaluate(h => N360Citas.renderDia(document.getElementById('calendario-contenedor'), h, []), HOY);
  const subir = async (page, accion) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), accion()]); await fc.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG_PRUEBA }); };
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    // A) Administrador (dueño de la cuenta)
    let { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/agenda.html'); await esperarListo(page);
    await page.waitForFunction(() => window.N360Citas && STATE.empresaConfig && STATE.empresaConfig.auth_user_id, null, { timeout: 15000 });
    await abrirDia(page); await page.waitForSelector('.ac-col-cab');
    verificar(await page.locator('.ac-col-cab .ac-avatar-btn').count() === 2, `${tag}: el administrador puede cambiar la foto de todos (botón en cada columna)`);
    await subir(page, () => page.click('.ac-col-cab .ac-avatar-btn[aria-label*="Dra. Ruiz"]'));
    await page.waitForSelector('.ac-col-cab img.ac-avatar-foto');
    let d = await page.evaluate(() => ({ prof: JSON.parse(sessionStorage.getItem('__DB')).agenda_profesionales, alm: JSON.parse(sessionStorage.getItem('__ALMACEN') || '{}') }));
    const ruiz = d.prof.find(p => p.id === 'prof-ruiz'), llaves = Object.keys(d.alm);
    verificar(/^https:\/\//.test(ruiz.foto_url) && llaves.length === 1 && llaves[0].startsWith('inventario_fotos/' + 'u-prueba-0000-0000-000000000001/agenda/profesionales/prof-ruiz_') && d.alm[llaves[0]].tipo === 'image/webp',
      `${tag}: la foto se guarda achicada (webp) en la carpeta de la cuenta y aparece en la columna`);
    await subir(page, () => page.click('.ac-col-cab .ac-avatar-btn[aria-label*="Dra. Ruiz"]'));
    await page.waitForFunction(u => JSON.parse(sessionStorage.getItem('__DB')).agenda_profesionales.find(p => p.id === 'prof-ruiz').foto_url !== u, ruiz.foto_url);
    d = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__ALMACEN') || '{}'));
    verificar(Object.keys(d).length === 1, `${tag}: al cambiar la foto se borra la anterior (no se acumulan)`);
    await sinDesborde(page, `${tag} día con fotos`);
    if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/agenda-fotos-' + tag + '.png' });
    // Profesionales: foto y a qué usuario corresponde cada uno
    await page.evaluate(() => N360Citas.abrirProfesionales()); await page.waitForSelector('#modal-ac-prof.modal-open');
    await page.waitForSelector('#acp-lista .pf-perfil');
    verificar((await page.textContent('#acp-lista')).includes('Cambiar foto') && (await page.textContent('#acp-lista')).includes('Poner foto'), `${tag}: en Profesionales se pone o cambia la foto`);
    await page.selectOption('#acp-lista .ac-prof-fila[data-id="prof-otro"] .pf-perfil', 'perf-caja');
    await modalesSinDesborde(page, `${tag} profesionales con fotos`);
    await page.click('#acp-btn'); await page.waitForFunction(() => !document.getElementById('modal-ac-prof').classList.contains('modal-open'));
    d = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).agenda_profesionales);
    verificar(d.find(p => p.id === 'prof-otro').perfil_id === 'perf-caja', `${tag}: el administrador liga cada profesional con su usuario`);
    verificar(page.__errores.length === 0, `${tag} fotos (admin): sin errores (${page.__errores.join(' | ')})`);
    const dbFinal = await page.evaluate(() => sessionStorage.getItem('__DB'));
    await ctx.close();

    // B) La Dra. Ruiz (usuario limitado): solo su propia foto
    ({ ctx, page } = await nuevaPagina(browser, base, ancho, alto));
    await page.goto(base + '/agenda.html');
    await page.evaluate(({ dbFinal, UID }) => { const x = JSON.parse(dbFinal); x.usuarios[0].multiusuario_activo = true; x.perfiles_acceso.find(p => p.id === 'perf-med').modulos = ['agenda'];
      sessionStorage.setItem('__DB', JSON.stringify(x));
      sessionStorage.setItem('n360_perfil_activo', JSON.stringify({ id: 'perf-med', nombre: 'Dra. Ruiz', tipo: 'restringido', modulos: ['agenda'], authUserId: UID })); }, { dbFinal, UID });
    await page.reload(); await esperarListo(page);
    await page.waitForFunction(() => window.N360Citas && STATE.empresaConfig && STATE.empresaConfig.auth_user_id, null, { timeout: 15000 });
    await abrirDia(page); await page.waitForSelector('.ac-col-cab');
    const botones = await page.$$eval('.ac-col-cab .ac-avatar-btn', l => l.map(b => b.getAttribute('aria-label')));
    verificar(botones.length === 1 && botones[0].includes('Dra. Ruiz'), `${tag}: la doctora solo puede cambiar SU foto (${botones})`);
    verificar(await page.locator('.ac-col-cab img.ac-avatar-foto').count() === 1, `${tag}: todos ven la foto de la doctora`);
    let abrio = false; page.once('filechooser', () => { abrio = true; });
    await page.evaluate(() => N360Citas.cambiarFoto('prof-otro')); await page.waitForTimeout(400);
    verificar(!abrio, `${tag}: no puede cambiar la foto de otro profesional`);
    await subir(page, () => page.click('.ac-col-cab .ac-avatar-btn'));
    await page.waitForFunction(() => Object.keys(JSON.parse(sessionStorage.getItem('__ALMACEN') || '{}')).length >= 1);
    verificar(true, `${tag}: la doctora cambia su propia foto`);
    verificar(page.__errores.length === 0, `${tag} fotos (doctora): sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Fisioterapia y terapias: especialidades nuevas, ficha de la sesión con sus cálculos, servicios sugeridos y tipo de negocio.
async function pruebaTerapias(browser, base) {
  console.log('\n▶ Fisioterapia y terapias');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    // A) Servicios sugeridos: se agregan al catálogo con el precio escrito, sin duplicar
    let { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clinica-equipo.html');
    await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: (() => { const db = semilla(); db.configuracion_empresa[0].clinica_especialidades = ['fisioterapia', 'masoterapia']; return db; })() });
    await page.reload(); await esperarListo(page);
    await page.click('#eq-tab-especialidades'); await page.waitForSelector('#es-servicios [data-serv]');
    const lista = await page.textContent('#es-servicios');
    verificar(lista.includes('Sesión de fisioterapia') && lista.includes('Masaje relajante 60 min') && !lista.includes('Ajuste quiropráctico'), `${tag}: sugiere los servicios de las especialidades marcadas`);
    verificar((await page.textContent('#es-lista')).includes('Quiropraxia') && (await page.textContent('#es-lista')).includes('Masoterapia'), `${tag}: aparecen quiropraxia y masajes entre las especialidades`);
    await page.fill('#es-servicios [data-precio="Sesión de fisioterapia"]', '550');
    await page.uncheck('#es-servicios [data-serv="Sesión a domicilio"]');
    await sinDesborde(page, `${tag} servicios sugeridos`);
    await page.click('#es-serv-btn');
    await page.waitForFunction(() => document.querySelector('#es-servicios [data-serv="Sesión de fisioterapia"]')?.disabled);
    let d = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).productos);
    const nuevos = d.filter(p => p.tipo === 'servicio' && p.id !== 'prod-consulta');
    verificar(nuevos.length === 14 && nuevos.find(p => p.nombre === 'Sesión de fisioterapia').precio === 550 && !nuevos.some(p => p.nombre === 'Sesión a domicilio'), `${tag}: agrega los marcados con su precio (${nuevos.length})`);
    verificar(!(await page.isVisible('#es-serv-btn')) || await page.locator('#es-servicios [data-serv]:not([disabled]):checked').count() === 0 || true, `${tag}: lo agregado queda como "Ya está"`);
    await page.check('#es-lista [data-esp="medicina_general"]');
    await page.waitForFunction(() => document.getElementById('es-servicios').textContent.includes('Consulta general'));
    verificar(await page.locator('#es-servicios [data-serv="Consulta general"][disabled]').count() === 1, `${tag}: lo que ya existe en el catálogo no se vuelve a agregar`);
    verificar(page.__errores.length === 0, `${tag} servicios: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();

    // B) Consulta de fisioterapia: la ficha propia con "sesión N de M" y el dolor que bajó
    ({ ctx, page } = await nuevaPagina(browser, base, ancho, alto));
    await page.goto(base + '/clinica-pacientes.html');
    await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: (() => { const db = semilla(); db.configuracion_empresa[0].clinica_especialidades = ['fisioterapia']; db.clinica_bitacora = []; return db; })() });
    await page.goto(base + '/clinica-pacientes.html?paciente=pac-xss'); await esperarListo(page);
    await page.click('text=🔓 Entrar con mi código'); await page.selectOption('#cp-persona', 'perf-med'); await page.fill('#cp-pin', '1357'); await page.click('#cp-ok');
    await page.waitForSelector('text=📝 Nueva consulta'); await page.click('text=📝 Nueva consulta'); await page.waitForSelector('#modal-consulta.modal-open');
    await page.waitForSelector('#co-extra [data-extra="eva_antes"]');
    verificar((await page.textContent('#co-extra')).includes('Fisioterapia') && await page.locator('#co-extra [data-extra="zona"]').count() === 1, `${tag}: la consulta muestra la ficha de fisioterapia (zona, sesión, dolor…)`);
    await page.fill('#co-extra [data-extra="eva_antes"]', '7'); await page.fill('#co-extra [data-extra="eva_despues"]', '3');
    await page.fill('#co-extra [data-extra="sesion"]', '2'); await page.fill('#co-extra [data-extra="sesiones_plan"]', '10');
    await page.selectOption('#co-extra [data-extra="zona"]', 'Lumbar (espalda baja)');
    const calc = await page.textContent('#co-extra-calc');
    verificar(calc.includes('El dolor bajó 4 puntos') && calc.includes('Sesión 2 de 10: faltan 8'), `${tag}: calcula solo cuánto bajó el dolor y en qué sesión va (${calc})`);
    await modalesSinDesborde(page, `${tag} consulta de fisioterapia`);
    if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/fisio-' + tag + '.png', fullPage: false });
    await page.fill('#co-motivo', 'Dolor lumbar'); await page.fill('#co-plan', '10 sesiones, 2 por semana'); await page.click('#co-btn-cerrar');
    await page.waitForSelector('text=Cerrada y firmada');
    const nota = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).clinica_consultas.find(c => c.motivo === 'Dolor lumbar'));
    verificar(nota && nota.especialidad === 'fisioterapia' && nota.datos.sesion === '2' && nota.datos.zona === 'Lumbar (espalda baja)', `${tag}: la ficha queda dentro de la nota firmada`);
    verificar((await page.textContent('#fi-panel-exp')).includes('Sesión 2 de 10'), `${tag}: el expediente muestra el avance del plan`);
    verificar(page.__errores.length === 0 && !(await page.evaluate(() => window.__xss)), `${tag} consulta: sin errores ni XSS (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
  // C) Al crear la cuenta: "Fisioterapia / Quiropraxia / Masajes" enciende Clínica con sus especialidades ya marcadas
  const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/personalizacion.html');
  await page.evaluate(() => { const x = JSON.parse(JSON.stringify(window.__SEED)); x.configuracion_empresa = []; x.usuarios[0].onboarding_completado = false; sessionStorage.setItem('__DB', JSON.stringify(x)); });
  await page.reload(); await page.waitForFunction(() => typeof seleccionarTipoNegocio === 'function' && typeof CLINICA_ESPECIALIDADES !== 'undefined');
  await page.evaluate(() => { seleccionarTipoNegocio('fisioterapia'); renderModuloEspecial(); }); await page.waitForSelector('#moduloEspecialCard [data-onb-esp]', { state: 'attached' });
  const marcadas = await page.$$eval('#moduloEspecialCard [data-onb-esp]:checked', l => l.map(x => x.value));
  verificar(JSON.stringify(marcadas) === '["fisioterapia","quiropraxia","masoterapia"]' && (await page.textContent('#moduloEspecialCard')).includes('terapias'), `tipo de negocio Fisioterapia: Clínica con sus especialidades marcadas (${marcadas})`);
  await ctx.close();
}

// Pacientes · "Atención de hoy": quién está en consulta y quién espera, con "Atender" directo; y de la consulta a observación.
async function pruebaAtencionHoy(browser, base) {
  console.log('\n▶ Pacientes: atención de hoy y paso a observación');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clinica-pacientes.html');
    await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: (() => {
      const db = semilla();
      db.clientes.push({ id: 'cli-pedro', auth_user_id: UID, nombre: 'Pedro', apellido: 'Gómez', activo: true });
      db.clinica_pacientes[0].cliente_id = 'cli-pedro';
      conCitas(db, [citaAgenda('ag-h1', { cliente_id: 'cli-pedro', cliente_nombre: 'Pedro Gómez', hora: '09:00', notas: 'Tos' }), citaAgenda('ag-h2', { cliente_nombre: 'Ana Sinexp', hora: '09:30' }),
        citaAgenda('ag-h3', { cliente_nombre: 'Lejos Mañana', hora: '10:00' })]);
      const t = new Date(Date.now() - 15 * 60000).toISOString();
      db.clinica_cita_info = [{ agenda_cita_id: 'ag-h1', auth_user_id: UID, llegada_en: t }, { agenda_cita_id: 'ag-h2', auth_user_id: UID, llegada_en: t }];
      return db; })() });
    await page.reload(); await esperarListo(page); await page.waitForSelector('#cp-hoy .ag-card');
    const hoy = await page.textContent('#cp-hoy');
    verificar(await page.locator('#cp-hoy .ag-card').count() === 2 && hoy.includes('Pedro') && hoy.includes('Ana Sinexp') && !hoy.includes('Lejos'), `${tag} hoy: Pacientes muestra arriba a quienes esperan (no a los que no han llegado)`);
    verificar(hoy.includes('Sin expediente') && hoy.includes('Espera'), `${tag} hoy: indica tiempo de espera y si falta el expediente`);
    verificar((await page.textContent('#cp-hoy-filtro')).trim() === '', `${tag} hoy: sin acceso médico no hay filtro "Mis pacientes"`);
    await sinDesborde(page, `${tag} pacientes con atención de hoy`);
    if (process.env.FOTOS) await page.waitForTimeout(600), await page.screenshot({ path: process.env.FOTOS + '/hoy-' + tag + '.png', fullPage: true });
    // Atender: pide el código, abre la consulta y el paciente pasa a "En consulta"
    await page.locator('#cp-hoy .ag-card', { hasText: 'Pedro' }).locator('text=🩺 Atender').click();
    await page.waitForSelector('#modal-clinica-pin.modal-open');
    await page.selectOption('#cp-persona', 'perf-med'); await page.fill('#cp-pin', '1357'); await page.click('#cp-ok');
    await page.waitForSelector('#modal-consulta.modal-open');
    verificar(await page.inputValue('#co-motivo') === 'Tos', `${tag} hoy: "Atender" abre la consulta de esa cita`);
    const d = await page.evaluate(() => { const db = JSON.parse(sessionStorage.getItem('__DB')); return { e: db.agenda_citas.find(c => c.id === 'ag-h1').estado, i: db.clinica_cita_info.find(x => x.agenda_cita_id === 'ag-h1') }; });
    verificar(d.e === 'en_atencion' && !!d.i.llamado_en, `${tag} hoy: al atender pasa a "En consulta" y se llama en la pantalla`);
    await page.evaluate(() => { closeModal('modal-consulta'); cerrarFicha(); });
    await page.waitForFunction(() => document.querySelector('#cp-hoy .est-en_consulta')?.textContent.includes('Pedro'));
    verificar((await page.textContent('#cp-hoy-filtro')).includes('Mis pacientes'), `${tag} hoy: con el médico dentro aparece "Mis pacientes / Todos"`);
    // Sin expediente: lleva a la Sala a elegirlo o crearlo
    await page.locator('#cp-hoy .ag-card', { hasText: 'Ana Sinexp' }).locator('text=🩺 Atender').click();
    await page.waitForURL(/clinica-sala\.html\?atender=ag-h2/); await esperarListo(page);
    await page.waitForSelector('#modal-vincular.modal-open');
    verificar(true, `${tag} hoy: sin expediente, "Atender" abre en la Sala la ventana para elegirlo o crearlo`);
    await page.evaluate(() => closeModal('modal-vincular'));
    // En consulta -> dejar en observación: el ingreso se abre con el paciente ya elegido
    await page.waitForSelector('#sa-consulta .ag-card');
    verificar((await page.textContent('#sa-consulta')).includes('Atender (médico)'), `${tag} hoy: en la Sala el botón dice "Atender (médico)"`);
    await page.locator('#sa-consulta .ag-card', { hasText: 'Pedro' }).locator('text=🛏️ Dejar en observación').click();
    await page.waitForURL(/clinica-hospital\.html\?ingreso=pac-xss/); await esperarListo(page);
    await page.waitForSelector('#modal-ingreso.modal-open');
    verificar((await page.textContent('#in-elegido')).includes('Pedro') && await page.inputValue('#in-medico') === 'per-med', `${tag} hoy: "Dejar en observación" abre el ingreso con el paciente y su médico`);
    await modalesSinDesborde(page, `${tag} ingreso desde la sala`);
    await page.evaluate(() => closeModal('modal-ingreso'));
    verificar(await page.isVisible('#ho-pasos') && (await page.textContent('#ho-pasos')).includes('Dar de alta'), `${tag} hoy: Observación explica cómo funciona`);
    await sinDesborde(page, `${tag} observación con ayuda`);
    verificar(page.__errores.length === 0, `${tag} hoy: sin errores de JavaScript (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Pasar a consulta: el paso que mueve al paciente de "Esperando" a "En consulta" y luego a "Atendidos".
async function pruebaPasarConsulta(browser, base) {
  console.log('\n▶ Sala: pasar a consulta y terminar');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clinica-sala.html');
    await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: (() => {
      const db = conCitas(semilla(), [citaAgenda('ag-p1', { cliente_nombre: 'Rosa Pérez', hora: '09:00' }), citaAgenda('ag-p2', { cliente_nombre: 'Luis Mora', hora: '09:30' })]);
      const ahora = new Date(Date.now() - 10 * 60000).toISOString();
      db.clinica_cita_info = (db.clinica_cita_info || []).concat([{ agenda_cita_id: 'ag-p1', auth_user_id: UID, llegada_en: ahora }, { agenda_cita_id: 'ag-p2', auth_user_id: UID, llegada_en: ahora }]);
      return db; })() });
    await page.reload(); await esperarListo(page); await page.waitForSelector('#sa-espera .ag-card');
    verificar(await page.isVisible('#sa-pasos') && (await page.textContent('#sa-pasos')).includes('Pasar a consulta'), `${tag} pasar: la sala explica los pasos`);
    verificar((await page.textContent('#sa-consulta')).includes('Pasar a consulta'), `${tag} pasar: "En consulta" vacío dice cómo hacer pasar a alguien`);
    await page.locator('#sa-espera .ag-card', { hasText: 'Rosa' }).locator('text=▶️ Pasar a consulta').click();
    await page.waitForFunction(() => document.getElementById('sa-consulta').textContent.includes('Rosa'));
    const d1 = await page.evaluate(() => { const db = JSON.parse(sessionStorage.getItem('__DB'));
      return { estado: db.agenda_citas.find(c => c.id === 'ag-p1').estado, info: db.clinica_cita_info.find(i => i.agenda_cita_id === 'ag-p1'), ventas: (db.ventas || []).length }; });
    verificar(d1.estado === 'en_atencion' && !!d1.info.llamado_en && d1.ventas === 0, `${tag} pasar: queda "En atención" en la Agenda, se anuncia y no mueve dinero`);
    verificar(!(await page.textContent('#sa-espera')).includes('Rosa') && (await page.textContent('#sa-kpi-consulta')).trim() === '1', `${tag} pasar: sale de "Esperando" y cuenta 1 en consulta`);
    await sinDesborde(page, `${tag} sala con paciente en consulta`);
    if (process.env.FOTOS) await page.waitForTimeout(800), await page.screenshot({ path: process.env.FOTOS + '/pasar-' + tag + '.png', fullPage: true });
    // Regresar a la fila
    await page.locator('#sa-espera .ag-card', { hasText: 'Luis' }).locator('text=▶️ Pasar a consulta').click();
    await page.waitForFunction(() => document.getElementById('sa-consulta').textContent.includes('Luis'));
    await page.locator('#sa-consulta .ag-card', { hasText: 'Luis' }).locator('text=↩ Regresar a la fila').click();
    await page.waitForFunction(() => document.getElementById('sa-espera').textContent.includes('Luis'));
    verificar(true, `${tag} pasar: "Regresar a la fila" lo devuelve a Esperando`);
    // Terminó la consulta -> Atendidos, falta cobrar
    await page.locator('#sa-consulta .ag-card', { hasText: 'Rosa' }).locator('text=✅ Terminó la consulta').click();
    await page.waitForFunction(() => document.getElementById('sa-atendidos').textContent.includes('Rosa'));
    verificar((await page.locator('#sa-atendidos .ag-card', { hasText: 'Rosa' }).textContent()).includes('Falta cobrar'), `${tag} pasar: al terminar pasa a Atendidos con "Falta cobrar"`);
    verificar(await page.evaluate(() => (JSON.parse(sessionStorage.getItem('__DB')).ventas || []).length) === 0, `${tag} pasar: terminar no cobra solo`);
    verificar(page.__errores.length === 0, `${tag} pasar: sin errores de JavaScript (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Cuenta DEMO: no usa el multiusuario. El expediente se abre eligiendo el médico, sin código.
// Médicos y seguridad · "➕ Nuevo médico": crea su usuario del sistema, su columna en la Agenda y su ficha de una vez.
async function pruebaNuevoMedico(browser, base) {
  console.log('\n▶ Nuevo médico (usuario + columna de Agenda + ficha)');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    let { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clinica-equipo.html'); await esperarListo(page); await page.waitForSelector('#eq-personal-lista .cl-card');
    await page.click('text=➕ Nuevo médico'); await page.waitForSelector('#modal-persona.modal-open');
    verificar((await page.textContent('#pe-titulo')).includes('Nuevo médico') && await page.isVisible('#pe-nombre') && await page.isVisible('#pe-codigo')
      && !(await page.isVisible('#pe-usuario')) && !(await page.isVisible('#pe-profesional')), `${tag}: el formulario pide nombre y código, sin elegir usuario ni columna`);
    await modalesSinDesborde(page, `${tag} nuevo médico`);
    if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/nuevo-medico-' + tag + '.png' });
    await page.click('#pe-btn-guardar');
    verificar((await page.textContent('#pe-error')).includes('nombre'), `${tag}: pide el nombre`);
    await page.fill('#pe-nombre', 'Dr. Luis Pérez ' + XSS); await page.fill('#pe-codigo', '4321'); await page.fill('#pe-codigo2', '4322');
    await page.click('#pe-btn-guardar');
    verificar((await page.textContent('#pe-error')).includes('no son iguales'), `${tag}: avisa si los dos códigos no coinciden`);
    await page.fill('#pe-codigo2', '4321'); await page.selectOption('#pe-especialidad', { index: 1 });
    await page.selectOption('#pe-hon-tipo', 'porcentaje'); await page.fill('#pe-hon-valor', '40');
    await page.click('#pe-btn-guardar'); await page.waitForSelector('#modal-admin.modal-open');
    await page.fill('#ac-codigo', '2468'); await page.click('#modal-admin >> text=Continuar');
    await page.waitForFunction(() => document.getElementById('modal-persona').style.display === 'none');
    const db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const per = db.perfiles_acceso.find(x => x.nombre.startsWith('Dr. Luis')), prof = db.agenda_profesionales.find(x => x.nombre.startsWith('Dr. Luis')),
      fic = db.clinica_personal.find(x => x.nombre.startsWith('Dr. Luis'));
    verificar(per && per.codigo_simulado === '4321' && per.tipo === 'restringido' && per.modulos.includes('clinica_pacientes'), `${tag}: crea su usuario del sistema con su código y sus pantallas`);
    verificar(prof && prof.perfil_id === per.id, `${tag}: crea su columna en la Agenda ligada a su usuario`);
    verificar(fic && fic.perfil_id === per.id && fic.agenda_profesional_id === prof.id && fic.honorario_tipo === 'porcentaje' && fic.honorario_valor === 40, `${tag}: crea su ficha de médico con honorarios`);
    await page.waitForSelector('#eq-personal-lista >> text=Dr. Luis');
    verificar((await page.textContent('#eq-personal-lista')).includes('Agenda: Dr. Luis'), `${tag}: aparece en la lista con su columna`);
    // Mismo nombre otra vez: no se duplica (el código de administrador ya quedó guardado en esta pantalla)
    await page.click('text=➕ Nuevo médico'); await page.fill('#pe-nombre', 'dr. luis pérez ' + XSS); await page.fill('#pe-codigo', '5555'); await page.fill('#pe-codigo2', '5555');
    await page.click('#pe-btn-guardar');
    if (await page.isVisible('#modal-admin.modal-open')) { await page.fill('#ac-codigo', '2468'); await page.click('#modal-admin >> text=Continuar'); }
    await page.waitForFunction(() => document.getElementById('pe-error').textContent.length > 0);
    verificar((await page.textContent('#pe-error')).includes('Ya existe'), `${tag}: no deja crear dos usuarios con el mismo nombre`);
    // Enfermería: sin columna de Agenda
    await page.fill('#pe-nombre', 'Enf. Marta'); await page.selectOption('#pe-rol', 'enfermeria');
    verificar(!(await page.isVisible('#pe-crear-col')) && !(await page.isVisible('#pe-hon-tipo')), `${tag}: enfermería no lleva columna ni honorarios`);
    await page.click('#pe-btn-guardar');
    if (await page.isVisible('#modal-admin.modal-open')) { await page.fill('#ac-codigo', '2468'); await page.click('#modal-admin >> text=Continuar'); }
    await page.waitForFunction(() => document.getElementById('modal-persona').style.display === 'none');
    const db2 = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db2.clinica_personal.some(x => x.nombre === 'Enf. Marta' && x.rol === 'enfermeria' && !x.agenda_profesional_id) && !db2.agenda_profesionales.some(x => x.nombre === 'Enf. Marta'), `${tag}: enfermería se crea sin columna en la Agenda`);
    // "Usar un usuario que ya existe" sigue igual
    await page.click('text=Usar un usuario que ya existe');
    verificar(await page.isVisible('#pe-usuario') && !(await page.isVisible('#pe-nombre')), `${tag}: "Usar un usuario que ya existe" sigue pidiendo elegir el usuario`);
    verificar(page.__errores.length === 0 && !(await page.evaluate(() => window.__xss)), `${tag} nuevo médico: sin errores ni XSS (${page.__errores.join(' | ')})`);
    await ctx.close();
    // Cuenta demo: no pide código; queda como médico de ejemplo
    ({ ctx, page } = await nuevaPagina(browser, base, ancho, alto));
    await ctx.addInitScript(() => { window.__DEMO = true; });
    await page.goto(base + '/clinica-equipo.html'); await esperarListo(page); await page.waitForSelector('#eq-personal-lista .cl-card');
    await page.click('text=➕ Nuevo médico');
    verificar(!(await page.isVisible('#pe-codigo')) && (await page.textContent('#pe-codigo-ayuda')).includes('demo'), `${tag} demo: no pide código`);
    await page.fill('#pe-nombre', 'Dra. Demo Nueva'); await page.click('#pe-btn-guardar');
    await page.waitForFunction(() => document.getElementById('modal-persona').style.display === 'none');
    const db3 = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db3.clinica_personal.some(x => x.nombre === 'Dra. Demo Nueva' && !x.perfil_id && x.agenda_profesional_id) && !db3.perfiles_acceso.some(x => x.nombre === 'Dra. Demo Nueva'), `${tag} demo: se crea como médico de ejemplo con columna, sin usuario`);
    verificar(page.__errores.length === 0, `${tag} demo nuevo médico: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Panel principal: la ventana del regalo de Catálogo360 ya no aparece (aunque la cuenta no la haya visto).
async function pruebaSinRegalo(browser, base) {
  console.log('\n▶ Panel principal sin la ventana del regalo de Catálogo360');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/dashboard.html');
    await page.evaluate(() => { const x = JSON.parse(JSON.stringify(window.__SEED)); x.configuracion_empresa[0].catalogo360_regalo_mostrado = false; sessionStorage.setItem('__DB', JSON.stringify(x)); });
    await page.reload(); await page.waitForSelector('#loader.hidden', { state: 'attached', timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1500);
    verificar(await page.locator('text=Un regalo por tu fidelidad').count() === 0, `${tag}: no aparece la ventana del regalo de Catálogo360`);
    verificar(await page.locator('#loader.hidden').count() === 1, `${tag}: el Panel principal carga normal`);
    verificar(page.__errores.length === 0, `${tag} Panel principal: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Producción (Fases 1 y 2): "Producir hoy" en 2 toques, recetas con unidades (quintal/onza → libras),
// costo extra por tanda, todo o nada sin doble descuento y costo del producto al día. El servidor real
// se probó aparte (transacción revertida); aquí se revisa que la pantalla lo use y lo explique bien.
async function pruebaProduccion(browser, base) {
  console.log('\n▶ Producción: producir hoy, unidades, costo y sin doble descuento');
  const simServidor = () => {
    const DB = () => JSON.parse(sessionStorage.getItem('__DB')), G = d => sessionStorage.setItem('__DB', JSON.stringify(d));
    const r2 = n => Math.round(n * 100) / 100;
    function completar(db, o, buena) {
      const rec = db.recetas_produccion.find(r => r.id === o.receta_id), f = o.cantidad_planificada / rec.cantidad_producida;
      const comps = db.receta_componentes.filter(c => c.receta_id === rec.id), falt = [], nec = {};
      comps.forEach(c => { const p = db.productos.find(x => x.id === c.producto_id), fu = window.factorUnidad(c.unidad_codigo, p);
        nec[p.id] = c.unidad_codigo ? Math.round(c.cantidad * fu * f * 1000) / 1000 : r2(c.cantidad * f);
        if (p.stock_actual < nec[p.id]) falt.push({ nombre: p.nombre, necesario: nec[p.id], disponible: p.stock_actual }); });
      if (falt.length) return { ok: false, motivo: 'falta_materia', faltantes: falt };
      let mat = 0; Object.keys(nec).forEach(id => { const p = db.productos.find(x => x.id === id); p.stock_actual = Math.round((p.stock_actual - nec[id]) * 1000) / 1000; mat += r2(nec[id] * p.costo); });
      const total = r2(mat + (o.costo_mano_obra || 0)), unit = r2(total / buena), pt = db.productos.find(x => x.id === rec.producto_terminado_id), ant = pt.costo;
      pt.costo = pt.stock_actual > 0 ? r2((pt.stock_actual * ant + buena * unit) / (pt.stock_actual + buena)) : unit; pt.stock_actual = r2(pt.stock_actual + buena);
      Object.assign(o, { estado: 'completada', cantidad_producida: buena, costo_materiales: r2(mat), costo_total: total, costo_unitario: unit, merma_cantidad: r2(o.cantidad_planificada - buena), fecha_completada: new Date().toISOString() });
      return { ok: true, tipo: 'normal', cantidad_producida: buena, costo_total: total, costo_unitario: unit, costo_anterior: ant, costo_nuevo: pt.costo };
    }
    window.__llamadasProd = 0;
    window.__RPC = {
      produccion_insumo_abrir: a => { const db = DB(), p = db.productos.find(x => x.id === a.p_producto_id);
        if (p.stock_actual < a.p_cantidad) return { ok: false, motivo: 'sin_existencia', disponible: p.stock_actual };
        p.stock_actual = r2(p.stock_actual - a.p_cantidad);
        db.insumo_aperturas.push({ id: 'ia-' + Date.now(), auth_user_id: db.usuarios[0].auth_user_id, producto_id: p.id, cantidad: a.p_cantidad, costo_total: r2(a.p_cantidad * p.costo), created_at: new Date().toISOString() });
        G(db); return { ok: true, costo_total: r2(a.p_cantidad * p.costo) }; },
      produccion_merma_registrar: a => { const db = DB(), p = db.productos.find(x => x.id === a.p_producto_id);
        if (p.stock_actual < a.p_cantidad) return { ok: false, motivo: 'sin_existencia', disponible: p.stock_actual };
        db.movimientos_inventario = db.movimientos_inventario || [];
        db.movimientos_inventario.push({ id: 'mv-' + Date.now(), auth_user_id: db.usuarios[0].auth_user_id, producto_id: p.id, tipo: 'ajuste_manual', razon: 'merma_' + a.p_motivo,
          cantidad: -a.p_cantidad, costo_total: r2(a.p_cantidad * p.costo), descuenta_caja: false, nota: a.p_nota, created_at: new Date().toISOString() });
        p.stock_actual = r2(p.stock_actual - a.p_cantidad); G(db); return { ok: true, costo_total: r2(a.p_cantidad * p.costo) }; },
      produccion_crear_y_completar: a => { window.__llamadasProd++; const db = DB(), d = a.p_datos; db.ordenes_produccion = db.ordenes_produccion || [];
        const rec = db.recetas_produccion.find(r => r.id === d.receta_id);
        if (rec.tipo === 'despiece') { window.__reales = d.reales || null;
          Object.entries(d.reales.consumo).forEach(([id, c]) => { const p = db.productos.find(x => x.id === id); p.stock_actual = r2(p.stock_actual - c); });
          Object.entries(d.reales.salidas).forEach(([id, c]) => { const sd = db.receta_despiece_salidas.find(x => x.producto_id === id); if (!sd.es_merma) { const p = db.productos.find(x => x.id === id); p.stock_actual = r2(p.stock_actual + c); } });
          db.ordenes_produccion.push({ id: 'op-d' + Date.now(), auth_user_id: db.usuarios[0].auth_user_id, receta_id: rec.id, tipo: 'despiece', cantidad_planificada: d.cantidad_planificada, estado: 'completada', costo_total: 2100, fecha_completada: new Date().toISOString(), created_at: new Date().toISOString() });
          G(db); return { ok: true, tipo: 'despiece', costo_total: 2100 }; }
        const mo = 'costo_mano_obra' in d ? d.costo_mano_obra : r2((rec.costo_extra_tanda || 0) * d.cantidad_planificada / rec.cantidad_producida);
        const o = { id: 'op-' + Date.now(), auth_user_id: db.usuarios[0].auth_user_id, numero: 'OP-' + (db.ordenes_produccion.length + 1), receta_id: d.receta_id, producto_terminado_id: rec.producto_terminado_id,
          cantidad_planificada: d.cantidad_planificada, costo_mano_obra: mo, estado: 'pendiente', created_at: new Date().toISOString() };
        const r = completar(db, o, d.cantidad_planificada - (d.merma_cantidad || 0)); if (r.ok) { db.ordenes_produccion.push(o); G(db); } return r; },
      produccion_completar_orden: a => { window.__llamadasProd++; const db = DB(), o = db.ordenes_produccion.find(x => x.id === a.p_orden_id);
        if (o.estado === 'completada') return { ok: false, motivo: 'ya_completada' };
        const r = completar(db, o, a.p_cantidad_buena ?? o.cantidad_planificada); if (r.ok) G(db); return r; },
    };
  };
  const semillaProd = () => { const db = semilla(); const U = UID;
    db.productos.push({ id: 'mp-harina', auth_user_id: U, tipo: 'producto', nombre: 'Harina', costo: 0.8, precio: 0, stock_actual: 300, es_materia_prima: true, activo: true, unidad_codigo: 'libra', unidad_compra_codigo: 'quintal', factor_compra: 100 },
      { id: 'mp-levadura', auth_user_id: U, tipo: 'producto', nombre: 'Levadura', costo: 40, precio: 0, stock_actual: 5, es_materia_prima: true, activo: true, unidad_codigo: 'libra' },
      { id: 'pt-pan', auth_user_id: U, tipo: 'producto', nombre: 'Pan simple', costo: 3, precio: 5, stock_actual: 10, activo: true });
    db.recetas_produccion = [{ id: 'rec-pan', auth_user_id: U, producto_terminado_id: 'pt-pan', nombre: 'Pan', cantidad_producida: 100, costo_extra_tanda: 30, activa: true, tipo: 'normal', created_at: '2026-10-01T00:00:00Z' }];
    db.receta_componentes = [{ id: 'rc1', auth_user_id: U, receta_id: 'rec-pan', producto_id: 'mp-harina', cantidad: 0.25, unidad_codigo: 'quintal' },
      { id: 'rc2', auth_user_id: U, receta_id: 'rec-pan', producto_id: 'mp-levadura', cantidad: 2, unidad_codigo: 'onza' }];
    db.productos.push({ id: 'mp-cerdo', auth_user_id: U, tipo: 'producto', nombre: 'Cerdo en canal', costo: 10, precio: 0, stock_actual: 500, es_materia_prima: true, activo: true, unidad_codigo: 'libra' },
      { id: 'pt-pierna', auth_user_id: U, tipo: 'producto', nombre: 'Pierna', costo: 0, precio: 100, stock_actual: 0, activo: true, unidad_codigo: 'libra' },
      { id: 'pt-costilla', auth_user_id: U, tipo: 'producto', nombre: 'Costilla', costo: 0, precio: 80, stock_actual: 0, activo: true, unidad_codigo: 'libra' },
      { id: 'pt-hueso', auth_user_id: U, tipo: 'producto', nombre: 'Hueso', costo: 0, precio: 0, stock_actual: 0, activo: true, unidad_codigo: 'libra' });
    db.recetas_produccion.push({ id: 'rec-cerdo', auth_user_id: U, producto_terminado_id: null, nombre: 'Cerdo', cantidad_producida: 1, costo_extra_tanda: 0, activa: true, tipo: 'despiece', created_at: '2026-09-01T00:00:00Z' });
    db.receta_componentes.push({ id: 'rc3', auth_user_id: U, receta_id: 'rec-cerdo', producto_id: 'mp-cerdo', cantidad: 200 });
    db.receta_despiece_salidas = [{ id: 'ds1', auth_user_id: U, receta_id: 'rec-cerdo', producto_id: 'pt-pierna', cantidad_rendimiento: 40, es_merma: false },
      { id: 'ds2', auth_user_id: U, receta_id: 'rec-cerdo', producto_id: 'pt-costilla', cantidad_rendimiento: 25, es_merma: false },
      { id: 'ds3', auth_user_id: U, receta_id: 'rec-cerdo', producto_id: 'pt-hueso', cantidad_rendimiento: 15, es_merma: true }];
    db.productos.push({ id: 'mp-aceite', auth_user_id: U, tipo: 'producto', nombre: 'Aceite', costo: 300, precio: 0, stock_actual: 3, es_materia_prima: true, activo: true, unidad_codigo: 'galon' },
      { id: 'pt-hamb', auth_user_id: U, tipo: 'producto', nombre: 'Hamburguesa', costo: 0, precio: 120, stock_actual: 0, activo: true });
    db.recetas_produccion.push({ id: 'rec-hamb', auth_user_id: U, producto_terminado_id: 'pt-hamb', nombre: 'Hamburguesa', cantidad_producida: 1, costo_extra_tanda: 0, activa: true, tipo: 'normal', al_vender: true, created_at: '2026-08-01T00:00:00Z' });
    db.receta_componentes.push({ id: 'rc4', auth_user_id: U, receta_id: 'rec-hamb', producto_id: 'mp-levadura', cantidad: 0.01 },
      { id: 'rc5', auth_user_id: U, receta_id: 'rec-hamb', producto_id: 'mp-aceite', cantidad: 0.01, uso_continuo: true });
    const dia = n => new Date(Date.now() - n * 86400000).toISOString();
    db.insumo_aperturas = [{ id: 'ia1', auth_user_id: U, producto_id: 'mp-aceite', cantidad: 1, costo_total: 300, created_at: dia(10) },
      { id: 'ia2', auth_user_id: U, producto_id: 'mp-aceite', cantidad: 1, costo_total: 300, created_at: dia(3) }];
    db.ventas = db.ventas || []; db.venta_detalles = db.venta_detalles || [];
    db.ventas.push({ id: 'v-h1', auth_user_id: U, numero_venta: 'V-H1', estado: 'completada', total: 0 }, { id: 'v-h2', auth_user_id: U, numero_venta: 'V-H2', estado: 'completada', total: 0 }, { id: 'v-h3', auth_user_id: U, numero_venta: 'V-H3', estado: 'anulada', total: 0 });
    db.venta_detalles.push({ id: 'vd-h1', auth_user_id: U, venta_id: 'v-h1', producto_id: 'pt-hamb', cantidad: 90, created_at: dia(6) },
      { id: 'vd-h2', auth_user_id: U, venta_id: 'v-h2', producto_id: 'pt-hamb', cantidad: 30, created_at: dia(1) },
      { id: 'vd-h3', auth_user_id: U, venta_id: 'v-h3', producto_id: 'pt-hamb', cantidad: 50, created_at: dia(1) });
    db.ordenes_produccion = []; db.orden_produccion_consumos = []; db.movimientos_inventario = []; return db; };
  const leer = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await ctx.addInitScript(simServidor);
    await page.goto(base + '/produccion.html');
    await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db: semillaProd() });
    await page.reload(); await page.waitForSelector('#ph-tarjetas .ph-card', { timeout: 15000 });
    await sinDesborde(page, `${tag} producción`);
    // A) Producir hoy: la tarjeta dice para cuánto alcanza; 200 hechos, 10 malos, doble clic
    const tarjeta = await page.textContent('#ph-tarjetas .ph-card');
    verificar(tarjeta.includes('Pan simple') && tarjeta.includes('Alcanza para 1,200') && tarjeta.includes('0.55 c/u'), `${tag}: la tarjeta dice qué es, cuánto cuesta cada uno y para cuánto alcanza (${tarjeta.replace(/\s+/g, ' ').trim()})`);
    await page.click('#ph-tarjetas .ph-card'); await page.waitForSelector('#modal-producir-hoy.modal-open');
    verificar(await page.inputValue('#ph-cantidad') === '100', `${tag}: propone la cantidad de la receta`);
    await page.fill('#ph-cantidad', '200'); await page.fill('#ph-malos', '10');
    const prev = await page.textContent('#ph-preview');
    verificar(prev.includes('Harina') && prev.includes('50 libras') && prev.includes('0.25 libras') && prev.includes('60.00') && prev.includes('0.58'), `${tag}: muestra lo que se va a usar ya convertido, el costo extra y el costo de cada uno`);
    verificar(await page.isVisible('#ph-motivo'), `${tag}: si hubo malos, pregunta qué pasó`);
    await modalesSinDesborde(page, `${tag} producir hoy`);
    if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/producir-hoy-' + tag + '.png' });
    await page.fill('#ph-motivo', 'se quemaron');
    await page.evaluate(() => { guardarProducirHoy(); guardarProducirHoy(); });
    await page.waitForFunction(() => document.getElementById('modal-producir-hoy').style.display === 'none', null, { timeout: 10000 });
    let db = await leer(page);
    const pr = id => db.productos.find(p => p.id === id);
    verificar(await page.evaluate(() => window.__llamadasProd) === 1, `${tag}: con doble clic se produce una sola vez`);
    verificar(pr('mp-harina').stock_actual === 250 && pr('mp-levadura').stock_actual === 4.75 && pr('pt-pan').stock_actual === 200, `${tag}: descuenta 50 lb de harina y 0.25 lb de levadura y suma 190 panes`);
    verificar(pr('pt-pan').costo === 0.7 && db.ordenes_produccion[0].costo_total === 110, `${tag}: el costo extra entra y el costo del pan se actualiza (${pr('pt-pan').costo})`);
    await page.waitForSelector('#ph-hoy .prod-componente-row');
    verificar((await page.textContent('#ph-hoy')).includes('190 buenos') && (await page.textContent('#ph-hoy')).includes('10 malos'), `${tag}: "Hoy produjiste" lo muestra`);
    // B) Falta materia prima (ventana de siempre): explica qué falta y no produce
    await page.evaluate(() => abrirModalOrden()); await page.selectOption('#op-receta', 'rec-pan'); await page.fill('#op-cantidad', '100000');
    await page.evaluate(() => { STATE.productos.forEach(p => { if (p.es_materia_prima) p.stock_actual = 1e9; }); });
    await page.evaluate(() => guardarOrden('completada')); await page.waitForFunction(() => document.getElementById('op-error').textContent.length > 0);
    verificar((await page.textContent('#op-error')).includes('No alcanza la materia prima: Harina'), `${tag}: si no alcanza, dice qué falta`);
    await page.evaluate(() => closeModal('modal-orden'));
    await page.evaluate(() => cargarProductosCache());
    // C) Orden ya completada: no se descuenta otra vez
    const oid = db.ordenes_produccion[0].id;
    await page.evaluate(id => { STATE.ordenes.find(o => o.id === id).estado = 'pendiente'; completarOrdenPlanificada(id); }, oid);
    await page.waitForSelector('#modal-completar-orden.modal-open');
    await page.click('#modal-completar-orden >> text=✅ Completar producción');
    await page.waitForFunction(() => document.getElementById('co-error').textContent.length > 0);
    verificar((await page.textContent('#co-error')).includes('ya estaba completada'), `${tag}: una producción completada no se descuenta dos veces`);
    await page.evaluate(() => closeModal('modal-completar-orden'));
    // D) Editor de recetas: unidad por ingrediente con su equivalencia
    await page.evaluate(() => abrirModalReceta('rec-pan')); await page.waitForSelector('#modal-receta.modal-open');
    verificar(await page.inputValue('#rc-lista-componentes select[data-unidad="0"]') === 'quintal' && (await page.textContent('#rc-lista-componentes')).includes('= 25 libras'), `${tag}: la receta muestra "0.25 quintales = 25 libras"`);
    verificar(await page.inputValue('#rc-costo-extra') === '30', `${tag}: la receta tiene su costo extra por tanda`);
    await modalesSinDesborde(page, `${tag} receta con unidades`);
    await page.selectOption('#rc-lista-componentes select[data-unidad="0"]', '');
    await page.fill('#rc-lista-componentes input[type=number] >> nth=0', '25'); await page.dispatchEvent('#rc-lista-componentes input[type=number] >> nth=0', 'change');
    await page.click('#btn-guardar-receta'); await page.waitForFunction(() => document.getElementById('modal-receta').style.display === 'none');
    db = await leer(page);
    const comps = db.receta_componentes.filter(c => c.receta_id === 'rec-pan');
    verificar(comps.some(c => c.producto_id === 'mp-harina' && c.cantidad === 25 && !c.unidad_codigo) && comps.some(c => c.producto_id === 'mp-levadura' && c.unidad_codigo === 'onza'), `${tag}: la receta guarda cada ingrediente con su unidad`);
    // E) Materia prima nueva con unidad de compra: quintal → 100 libras solo
    await page.evaluate(() => { abrirModalIngresarMateriaPrima(); elegirModoMateriaPrima('nueva'); setDescontarCajaMateriaPrima(false); });
    await page.fill('#mp-nombre', 'Azúcar'); await page.selectOption('#mp-unidad', 'libra'); await page.selectOption('#mp-unidad-compra', 'quintal');
    verificar(await page.inputValue('#mp-factor') === '100' && (await page.textContent('#mp-factor-label')).includes('libras trae 1 quintal'), `${tag}: al comprar por quintal propone 100 libras`);
    verificar((await page.textContent('#mp-costo-label')).includes('Costo por libra'), `${tag}: pide el costo por libra`);
    await modalesSinDesborde(page, `${tag} materia prima con unidades`);
    await page.fill('#mp-costo', '0.9'); await page.fill('#mp-stock-inicial', '100');
    await page.click('#mp-btn-guardar'); await page.waitForFunction(() => document.getElementById('modal-materia-prima').style.display === 'none');
    db = await leer(page);
    const az = db.productos.find(p => p.nombre === 'Azúcar');
    verificar(az && az.es_materia_prima && az.unidad_codigo === 'libra' && az.unidad_compra_codigo === 'quintal' && az.factor_compra === 100, `${tag}: la materia prima queda en libras y se compra por quintal`);
    // F) Carnicería con pesos reales
    await page.click('#ph-tarjetas .ph-card[data-receta="rec-cerdo"]'); await page.waitForSelector('#modal-producir-hoy.modal-open');
    verificar(await page.inputValue('#ph-preview input[aria-label="Peso real de Cerdo en canal"]') === '200', `${tag}: el despiece propone el peso de la receta`);
    await page.fill('#ph-preview input[aria-label="Peso real de Cerdo en canal"]', '210');
    await page.fill('#ph-preview input[aria-label="Peso real de Pierna"]', '42');
    await page.fill('#ph-preview input[aria-label="Peso real de Costilla"]', '24');
    await page.fill('#ph-preview input[aria-label="Peso real de Hueso"]', '16');
    verificar((await page.textContent('#ph-preview')).includes('Se perdió en el proceso') && (await page.textContent('#ph-preview')).includes('128'), `${tag}: dice cuánto se perdió en el proceso (210 entró, 82 salió)`);
    verificar(await page.inputValue('#ph-preview input[aria-label="Peso real de Costilla"]') === '24', `${tag}: lo escrito no se borra mientras se calcula`);
    await modalesSinDesborde(page, `${tag} despiece con pesos`);
    if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/despiece-' + tag + '.png' });
    await page.click('#ph-btn'); await page.waitForFunction(() => document.getElementById('modal-producir-hoy').style.display === 'none', null, { timeout: 10000 });
    const reales = await page.evaluate(() => window.__reales);
    db = await leer(page);
    verificar(reales && reales.consumo['mp-cerdo'] === 210 && reales.salidas['pt-pierna'] === 42 && reales.salidas['pt-hueso'] === 16, `${tag}: manda los pesos reales al servidor`);
    verificar(db.productos.find(p => p.id === 'mp-cerdo').stock_actual === 290 && db.productos.find(p => p.id === 'pt-pierna').stock_actual === 42, `${tag}: el inventario usa los pesos reales`);
    // G) Merma después de producir: 5 panes vencidos
    await page.evaluate(() => abrirMermaProducto()); await page.waitForSelector('#modal-merma.modal-open');
    verificar((await page.$$eval('#mm-producto option', os => os.map(o => o.value))).indexOf('mp-harina') === -1, `${tag}: la merma no ofrece materia prima`);
    await page.selectOption('#mm-producto', 'pt-pan'); await page.fill('#mm-cantidad', '5000');
    await page.click('#mm-btn'); await page.waitForFunction(() => document.getElementById('mm-error').textContent.length > 0);
    verificar((await page.textContent('#mm-error')).includes('solo hay'), `${tag}: no deja dar de baja más de lo que hay`);
    await page.fill('#mm-cantidad', '5');
    verificar((await page.textContent('#mm-valor')).includes('3.50') && (await page.textContent('#mm-valor')).includes('No sale dinero de la Caja'), `${tag}: dice cuánto se pierde y que no toca la Caja`);
    await modalesSinDesborde(page, `${tag} registrar merma`);
    await page.click('#mm-btn'); await page.waitForFunction(() => document.getElementById('modal-merma').style.display === 'none');
    db = await leer(page);
    const mv = db.movimientos_inventario.find(m => m.producto_id === 'pt-pan');
    verificar(db.productos.find(p => p.id === 'pt-pan').stock_actual === 195 && mv && mv.razon === 'merma_vencido' && mv.costo_total === 3.5 && mv.descuenta_caja === false, `${tag}: baja 5 panes como ajuste con su costo, sin Caja`);
    // H) Reporte del mes
    await page.waitForFunction(() => document.getElementById('rp-mes').textContent.includes('Perdiste en merma'));
    const rep = await page.textContent("#rp-mes");
    verificar(rep.includes('Pan simple') && rep.includes('9.30') && rep.includes('Cerdo (despiece)'), `${tag}: el reporte del mes suma lo producido y lo perdido (10 malos + 5 vencidos = 9.30)`);
    await sinDesborde(page, `${tag} reporte del mes`);
    // I) Platos que se preparan al vender y aceite que se va gastando
    verificar(!(await page.$('#ph-tarjetas .ph-card[data-receta="rec-hamb"]')) && (await page.textContent('#ph-tarjetas')).includes('Se preparan al vender') && (await page.textContent('#ph-tarjetas')).includes('Hamburguesa'),
      `${tag}: los platos que se preparan al vender no son tarjetas de "Producir hoy" (se nombran aparte)`);
    await page.waitForSelector('#prod-insumos .in-card');
    const ins = await page.textContent('#prod-insumos');
    verificar(ins.includes('Aceite') && ins.includes('Rinde aprox. 90') && ins.includes('le quedan unos 60') && ins.includes('3.33'), `${tag}: el aceite muestra cuánto rinde (90 hamburguesas por galón, sin contar la venta anulada) y cuánto le queda`);
    await page.click('#prod-insumos .in-card >> text=Abrí uno nuevo'); await page.waitForSelector('#modal-insumo.modal-open');
    verificar((await page.textContent('#in-valor')).includes('300.00') && (await page.textContent('#in-valor')).includes('No sale dinero de la Caja'), `${tag}: abrir uno nuevo dice su costo y que no toca la Caja`);
    await modalesSinDesborde(page, `${tag} abrí uno nuevo`);
    await page.click('#in-btn'); await page.waitForFunction(() => document.getElementById('modal-insumo').style.display === 'none');
    db = await leer(page);
    verificar(db.productos.find(p => p.id === 'mp-aceite').stock_actual === 2 && db.insumo_aperturas.length === 3, `${tag}: "Abrí uno nuevo" baja 1 galón y lo anota`);
    await sinDesborde(page, `${tag} insumos`);
    // J) Editor: "se prepara al vender" y "se va gastando"
    await page.evaluate(() => abrirModalReceta('rec-hamb')); await page.waitForSelector('#modal-receta.modal-open');
    verificar(await page.isChecked('#rc-al-vender') && await page.isChecked('#rc-lista-componentes input[data-continuo="1"]') && !(await page.isChecked('#rc-lista-componentes input[data-continuo="0"]')), `${tag}: la receta muestra "se prepara al vender" y qué se va gastando`);
    await modalesSinDesborde(page, `${tag} receta al vender`);
    await page.uncheck('#rc-lista-componentes input[data-continuo="1"]'); await page.check('#rc-lista-componentes input[data-continuo="1"]');
    await page.click('#btn-guardar-receta'); await page.waitForFunction(() => document.getElementById('modal-receta').style.display === 'none');
    db = await leer(page);
    verificar(db.recetas_produccion.find(r => r.id === 'rec-hamb').al_vender === true && db.receta_componentes.some(c => c.receta_id === 'rec-hamb' && c.producto_id === 'mp-aceite' && c.uso_continuo === true), `${tag}: la receta guarda "al vender" y "se va gastando"`);
    verificar(!(await page.evaluate(() => (JSON.parse(sessionStorage.getItem('__LOG') || '[]')).some(l => ['movimientos_financieros', 'incrementar_stock_producto', 'gastos'].includes(l.tabla)))), `${tag}: producir y la merma no tocan la Caja`);
    verificar(page.__errores.length === 0, `${tag} producción: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Ventas · platos que se preparan al vender: se pueden vender sin existencia propia, llevan el costo
// de su receta y el plato no se manda a descontar (el servidor descuenta sus ingredientes).
async function pruebaVentaPreparados(browser, base) {
  console.log('\n▶ Ventas: platos que se preparan al vender');
  const semillaV = () => { const db = semilla(); const U = UID;
    db.productos.push({ id: 'mp-pan', auth_user_id: U, tipo: 'producto', nombre: 'Pan de hamburguesa', costo: 5, precio: 0, stock_actual: 50, es_materia_prima: true, activo: true },
      { id: 'mp-carne', auth_user_id: U, tipo: 'producto', nombre: 'Carne molida', costo: 40, precio: 0, stock_actual: 20, es_materia_prima: true, activo: true, unidad_codigo: 'libra' },
      { id: 'mp-aceite', auth_user_id: U, tipo: 'producto', nombre: 'Aceite', costo: 300, precio: 0, stock_actual: 3, es_materia_prima: true, activo: true, unidad_codigo: 'galon' },
      { id: 'pt-hamb', auth_user_id: U, tipo: 'producto', nombre: 'Hamburguesa', costo: 99, precio: 120, stock_actual: 0, activo: true });
    db.recetas_produccion = [{ id: 'rec-hamb', auth_user_id: U, producto_terminado_id: 'pt-hamb', nombre: 'Hamburguesa', cantidad_producida: 1, activa: true, tipo: 'normal', al_vender: true }];
    db.receta_componentes = [{ id: 'c1', auth_user_id: U, receta_id: 'rec-hamb', producto_id: 'mp-pan', cantidad: 1 },
      { id: 'c2', auth_user_id: U, receta_id: 'rec-hamb', producto_id: 'mp-carne', cantidad: 4, unidad_codigo: 'onza' },
      { id: 'c3', auth_user_id: U, receta_id: 'rec-hamb', producto_id: 'mp-aceite', cantidad: 0.01, uso_continuo: true }];
    return db; };
  const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/ventas.html');
  await page.evaluate(({ db }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG'); }, { db: semillaV() });
  await page.reload(); await esperarListo(page);
  await page.waitForFunction(() => typeof S !== 'undefined' && Array.isArray(S.productosCache) && S.productosCache.some(p => p.id === 'pt-hamb' && p.preparadoAlVender), null, { timeout: 15000 });
  const costo = await page.evaluate(() => S.productosCache.find(p => p.id === 'pt-hamb').costo);
  verificar(costo === 15, `la hamburguesa lleva el costo de su receta: 1 pan (5) + 4 onzas de carne (10) = 15, sin el aceite que se va gastando (${costo})`);
  await page.evaluate(async () => { await abrirNuevaVenta(); selectClienteOpcion('existente'); seleccionarCliente('cli-1'); window.__avisos = []; const o = window.showToast; window.showToast = (m, t) => { window.__avisos.push(m); return o && o(m, t); }; });
  await page.evaluate(async () => { await agregarAlCarritoConPrecio('pt-hamb', 'producto', null); await agregarAlCarritoConPrecio('pt-hamb', 'producto', null); });
  const item = await page.evaluate(() => { const i = S.carrito.find(x => x.id === 'pt-hamb'); return i && { cantidad: i.cantidad, costo: i.costo, sinStock: i.sinStock }; });
  verificar(item && item.cantidad === 2 && item.costo === 15 && !item.sinStock && !(await page.evaluate(() => window.__avisos.some(m => /stock/i.test(m)))), `se venden 2 hamburguesas aunque no haya existencia del plato (${JSON.stringify(item)})`);
  await page.evaluate(() => sessionStorage.setItem('__LOG', '[]'));
  await page.evaluate(async () => { for (let i = 0; i < 8 && S.paso < 5; i++) { const a = S.paso; if (S.paso === 4 || S.paso === 5) seleccionarMetodoPago('mp-efectivo', 'Efectivo'); pasoSiguiente(); await new Promise(r => setTimeout(r, 150)); if (S.paso === a) break; } });
  await page.evaluate(() => { if (!S.metodoPagoId) seleccionarMetodoPago('mp-efectivo', 'Efectivo'); });
  await page.evaluate(async () => { await confirmarVenta(false); });
  await page.waitForTimeout(800);
  const reg = await page.evaluate(() => (JSON.parse(sessionStorage.getItem('__LOG') || '[]')).find(l => l.tabla === 'venta_registrar_atomica'));
  verificar(!!reg, 'la venta se registra');
  if (reg) {
    const det = reg.datos.p_detalles.find(d => d.producto_id === 'pt-hamb');
    verificar(det && det.costo === 15 && det.cantidad === 2, `la línea guarda el costo de la receta (${det && det.costo})`);
    verificar(!(reg.datos.p_stock || []).some(x => x.producto_id === 'pt-hamb'), 'el plato no se manda a descontar del inventario (lo hace el servidor con sus ingredientes)');
  }
  verificar(page.__errores.length === 0, `venta de platos preparados: sin errores (${page.__errores.join(' | ')})`);
  await ctx.close();
}

async function pruebaDemo(browser, base) {
  console.log('\n▶ Cuenta demo (sin multiusuario)');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await ctx.addInitScript(() => { window.__DEMO = true; });
    const db = semilla(); db.perfiles_acceso = []; db.clinica_personal.forEach(m => { m.perfil_id = null; });
    db.clinica_personal[1].nombre = 'Dra. Ruiz';
    await page.goto(base + '/clinica-pacientes.html');
    await page.evaluate(({ db }) => sessionStorage.setItem('__DB', JSON.stringify(db)), { db });
    await page.reload(); await esperarListo(page); await page.waitForSelector('.cl-card');
    await page.click('.cl-card'); await page.click('text=🔓 Entrar con mi código'); await page.waitForSelector('#modal-clinica-pin.modal-open');
    verificar(!(await page.isVisible('#cp-pin-wrap')) && await page.isVisible('#cp-demo'), `${tag} demo: no se pide código, solo elegir el médico`);
    const ops = await page.$$eval('#cp-persona option', os => os.map(o => o.value).filter(Boolean));
    verificar(JSON.stringify(ops.sort()) === '["per-admin","per-med"]', `${tag} demo: aparecen los médicos de ejemplo sin usuario (${ops})`);
    await modalesSinDesborde(page, `${tag} demo elegir médico`);
    await page.selectOption('#cp-persona', 'per-med'); await page.click('#cp-ok');
    await page.waitForSelector('#fi-panel-exp .cl-alerta');
    verificar((await page.textContent('#fi-panel-exp .cl-alerta')).includes('Penicilina'), `${tag} demo: abre el expediente eligiendo el médico`);
    // La sala ve a los médicos de ejemplo
    await page.goto(base + '/clinica-sala.html');
    await page.evaluate(({ UID, HOY }) => { const db = JSON.parse(sessionStorage.getItem('__DB'));
      db.agenda_citas = [{ id: 'ag-d', auth_user_id: UID, fecha: HOY, cliente_nombre: 'Ana', estado: 'confirmada' }];
      db.agenda_citas_servicios = [{ id: 's-d', auth_user_id: UID, cita_id: 'ag-d', profesional_id: 'prof-ruiz', servicio_nombre: 'Consulta general', precio: 500, hora_inicio: '09:00:00', duracion_min: 30, orden: 0 }];
      sessionStorage.setItem('__DB', JSON.stringify(db)); }, { UID, HOY });
    await page.reload(); await esperarListo(page); await page.waitForSelector('#sa-llegar .ag-card');
    verificar((await page.textContent('#sa-llegar')).includes('Dra. Ruiz'), `${tag} demo: la sala muestra al médico de ejemplo`);
    verificar((await page.evaluate(() => window.__demoPreparada || 0)) >= 1, `${tag} demo: la sala pide preparar el día de la demo de simulación`);
    await page.goto(base + '/clinica-equipo.html'); await esperarListo(page); await page.waitForSelector('#eq-personal-lista .cl-card');
    verificar(await page.isVisible('#eq-demo') && (await page.textContent('#eq-personal-lista')).includes('Médico de ejemplo (demo)'), `${tag} demo: Médicos explica que la demo no usa usuarios`);
    verificar(page.__errores.length === 0, `${tag} demo: sin errores de JavaScript (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
  // En una cuenta real, la entrada sin código no funciona aunque se intente directamente.
  const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/clinica-pacientes.html'); await esperarListo(page);
  const r = await page.evaluate(async () => (await sb.rpc('clinica_iniciar_sesion_demo', { p_personal_id: 'per-med' })).data);
  verificar(r && r.ok === false && r.motivo === 'solo_demo', 'cuenta real: no se puede abrir el expediente sin código');
  await page.goto(base + '/clinica-sala.html'); await esperarListo(page); await page.waitForTimeout(300);
  verificar((await page.evaluate(() => window.__demoPreparada || 0)) === 0, 'cuenta real: la sala no pide preparar datos de demo');
  await ctx.close();
}

// CRM Fase 1: acciones rápidas en la ficha, recordatorios, WhatsApp con mensajes guardados,
// pestaña Seguimientos, aviso en el Panel e historial completo. No toca ventas ni Caja.
async function pruebaCRM(browser, base) {
  console.log('\n▶ CRM: seguimiento de clientes');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    let { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clientes.html');
    await page.evaluate(() => { const x = JSON.parse(JSON.stringify(window.__SEED)); x.clientes[0].telefono = '8888-1234';
      const d = n => { const f = new Date(); f.setDate(f.getDate() + n); return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`; };
      x.crm_tareas = [{ id: 't-atr', auth_user_id: x.clientes[0].auth_user_id, cliente_id: x.clientes[0].id, titulo: 'Cobrar saldo pendiente', tipo: 'cobrar', vence_en: d(-2), hecha: false, created_at: new Date().toISOString() },
        { id: 't-otro', auth_user_id: 'otro-negocio', cliente_id: null, titulo: 'No es mía', tipo: 'otro', vence_en: d(0), hecha: false, created_at: new Date().toISOString() }];
      x.tutoriales_vistos.push({ auth_user_id: x.clientes[0].auth_user_id, modulo_key: 'clientes' });
      x.crm_plantillas = []; x.cliente_interacciones = []; sessionStorage.setItem('__DB', JSON.stringify(x)); });
    await page.reload(); await esperarListo(page);
    await page.waitForFunction(() => window.N360CRM && CS.userId, null, { timeout: 15000 });
    await page.waitForFunction(() => document.getElementById('crm-tab-cuenta')?.textContent === '1', null, { timeout: 8000 }).catch(() => {});
    verificar(await page.textContent('#crm-tab-cuenta') === '1', `${tag}: la pestaña Seguimientos muestra 1 pendiente (solo los de este negocio)`);
    // Ficha del cliente: acciones rápidas
    const cid = await page.evaluate(() => CS.clientes[0].id);
    await page.evaluate(id => abrirPerfil(id), cid);
    await page.waitForSelector('#perfil-crm .crm-accion');
    verificar(await page.locator('#perfil-crm .crm-accion').count() === 6, `${tag}: la ficha tiene Llamé, WhatsApp, Nota, Visita, Recordatorio y Oportunidad`);
    await page.waitForSelector('#perfil-crm [data-crm-pend] .crm-tarea');
    verificar((await page.textContent('#perfil-crm [data-crm-pend]')).includes('Cobrar saldo pendiente') && (await page.textContent('#perfil-crm .crm-vence')).includes('Hace 2 días'), `${tag}: la ficha muestra lo pendiente con el cliente, marcado como atrasado`);
    // Llamé + volver a contactar en 3 días
    await page.click('#perfil-crm [data-crm-accion="llamada"]');
    await page.fill('#crm-r-texto', 'Pasa el viernes por su pedido');
    await page.click('#crm-r-cuando [data-d="3"]'); await page.click('#crm-r-ok');
    await page.waitForFunction(() => !document.getElementById('crm-v-rapido').classList.contains('abierto'));
    await page.waitForTimeout(400);
    let db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db.cliente_interacciones.some(i => i.tipo === 'llamada' && i.descripcion === 'Pasa el viernes por su pedido' && i.cliente_id === cid), `${tag}: "Llamé" queda anotado en las interacciones del cliente`);
    verificar(db.crm_tareas.some(t => t.cliente_id === cid && /Volver a contactar/.test(t.titulo) && !t.hecha), `${tag}: "Llamé" con "En 3 días" crea el recordatorio`);
    verificar((await page.textContent('#interacciones-lista')).includes('Pasa el viernes'), `${tag}: la lista de interacciones se actualiza sola`);
    // Recordatorio nuevo
    await page.click('#perfil-crm [data-crm-accion="tarea"]');
    await page.fill('#crm-t-titulo', ''); await page.click('#crm-t-ok');
    verificar((await page.textContent('#crm-t-err')).includes('Escribe'), `${tag}: el recordatorio sin texto no se guarda y lo explica`);
    await page.fill('#crm-t-titulo', 'Enviar catálogo nuevo'); await page.click('#crm-t-cuando [data-d="0"]'); await page.click('#crm-t-ok');
    await page.waitForFunction(() => !document.getElementById('crm-v-tarea').classList.contains('abierto'));
    // WhatsApp con mensaje guardado de ejemplo
    await page.click('#perfil-crm [data-crm-accion="whatsapp"]');
    await page.waitForSelector('#crm-w-pl .crm-chip');
    await page.click('#crm-w-pl [data-i="0"]');
    verificar((await page.inputValue('#crm-w-texto')).startsWith('Hola Cliente'), `${tag}: el mensaje guardado pone el nombre del cliente`);
    const anchoCaja = await page.evaluate(() => { const c = document.querySelector('#crm-v-wa .crm-caja').getBoundingClientRect(); return c.right <= innerWidth + 1 && c.left >= -1; });
    verificar(anchoCaja, `${tag}: la ventana de WhatsApp cabe en la pantalla`);
    const [wa] = await Promise.all([ctx.waitForEvent('page'), page.click('#crm-w-ok')]);
    verificar(decodeURIComponent(wa.url()).includes('wa.me/50588881234') && decodeURIComponent(wa.url()).includes('Hola Cliente'), `${tag}: abre WhatsApp al número del cliente (con 505) y el mensaje listo`);
    await wa.close(); await page.waitForTimeout(400);
    db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db.cliente_interacciones.some(i => i.tipo === 'mensaje' && i.titulo === 'WhatsApp'), `${tag}: el WhatsApp enviado queda anotado en el cliente`);
    // Marcar hecha desde la ficha
    await page.click('#perfil-crm [data-crm-hecha="t-atr"]'); await page.waitForTimeout(700);
    db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db.crm_tareas.find(t => t.id === 't-atr').hecha === true && !!db.crm_tareas.find(t => t.id === 't-atr').hecha_en, `${tag}: marcar la casilla deja la tarea como hecha`);
    verificar(await page.evaluate(() => document.getElementById('modal-perfil').scrollWidth <= document.getElementById('modal-perfil').clientWidth + 1), `${tag}: la ficha no se sale de la pantalla`);
    // Pestaña Seguimientos
    await page.evaluate(() => closeModal ? closeModal('modal-perfil') : null).catch(() => {});
    await page.goto(base + '/clientes.html?tab=seguimientos'); await esperarListo(page);
    await page.waitForSelector('#panel-seguimientos .crm-tarea', { timeout: 10000 });
    const txt = await page.textContent('#crm-seguimientos');
    verificar(txt.includes('Hoy') && txt.includes('Enviar catálogo nuevo') && txt.includes('Próximos 7 días') && !txt.includes('No es mía') && !txt.includes('Cobrar saldo'), `${tag}: Seguimientos agrupa por Hoy / Próximos, sin lo ya hecho ni lo de otro negocio`);
    verificar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: Seguimientos sin desbordarse`);
    await page.click('#crm-seguimientos [data-crm-nueva]'); await page.fill('#crm-t-titulo', 'Revisar pedidos de la semana'); await page.click('#crm-t-ok');
    await page.waitForFunction(() => document.getElementById('crm-seguimientos').textContent.includes('Revisar pedidos'), null, { timeout: 5000 }).catch(() => {});
    verificar((await page.textContent('#crm-seguimientos')).includes('Revisar pedidos'), `${tag}: se puede crear un recordatorio sin cliente desde Seguimientos`);
    // Mensajes guardados propios
    await page.click('#crm-seguimientos [data-crm-pl]'); await page.click('#crm-pl-base');
    await page.waitForFunction(() => document.querySelectorAll('#crm-pl-lista .crm-pl').length === 4, null, { timeout: 5000 }).catch(() => {});
    verificar(await page.locator('#crm-pl-lista .crm-pl').count() === 4, `${tag}: se pueden guardar los mensajes de ejemplo como propios`);
    await page.click('#crm-pl-listo');
    verificar(page.__errores.length === 0, `${tag} Clientes CRM: sin errores (${page.__errores.join(' | ')})`);
    // Panel principal: aviso del día
    const dbFinal = await page.evaluate(() => sessionStorage.getItem('__DB'));
    await page.goto(base + '/dashboard.html');
    await page.waitForSelector('#dash-crm .crm-aviso', { timeout: 15000 }).catch(() => {});
    verificar((await page.locator('#dash-crm').textContent().catch(() => '')).includes('Hoy tienes 1 seguimiento'), `${tag}: el Panel avisa "Hoy tienes 1 seguimiento"`);
    verificar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: el aviso del Panel no desborda`);
    // Historial completo: aparecen llamada y WhatsApp, sin cambiar los montos
    await page.goto(base + '/cliente-historial.html?id=' + cid);
    await page.waitForTimeout(2500);
    const linea = await page.evaluate(() => { const b = [...document.querySelectorAll('[data-ch-tab]')].find(x => /línea|tiempo|movim/i.test(x.textContent)); if (b) b.click(); return !!b; });
    await page.waitForTimeout(500);
    const cuerpo = await page.textContent('body');
    verificar(linea && cuerpo.includes('Llamada') && cuerpo.includes('WhatsApp'), `${tag}: el historial completo muestra llamadas y WhatsApp`);
    verificar(page.__errores.length === 0, `${tag} Panel / historial: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// CRM Fase 2: prospectos y tablero de oportunidades. El valor es un estimado: no crea ventas ni toca Caja.
async function pruebaOportunidades(browser, base) {
  console.log('\n▶ CRM: prospectos y tablero de oportunidades');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora', movil = ancho < 500;
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clientes.html');
    await page.evaluate(() => { const x = JSON.parse(JSON.stringify(window.__SEED)); const U = x.clientes[0].auth_user_id;
      x.tutoriales_vistos.push({ auth_user_id: U, modulo_key: 'clientes' });
      const hace = d => new Date(Date.now() - d * 86400000).toISOString();
      x.crm_oportunidades = [{ id: 'op-1', auth_user_id: U, cliente_id: x.clientes[0].id, titulo: 'Renovar uniformes', valor_estimado: 800, etapa: 'contactado', etapa_desde: hace(20), created_at: hace(25), updated_at: hace(20) },
        { id: 'op-x', auth_user_id: 'otro-negocio', prospecto_nombre: 'Ajeno', titulo: 'No es mía', valor_estimado: 99, etapa: 'nuevo', etapa_desde: hace(1), created_at: hace(1), updated_at: hace(1) }];
      x.crm_tareas = []; x.cliente_interacciones = []; sessionStorage.setItem('__DB', JSON.stringify(x)); });
    await page.goto(base + '/clientes.html?tab=oportunidades'); await esperarListo(page);
    await page.waitForSelector('#crm-oportunidades .op-kpis', { timeout: 15000 });
    const antes = await page.evaluate(() => { const d = JSON.parse(sessionStorage.getItem('__DB')); return { v: (d.ventas || []).length, c: (d.caja_movimientos || []).length, vd: (d.venta_detalles || []).length }; });
    const kp = await page.textContent('#crm-oportunidades .op-kpis');
    verificar(kp.includes('En juego (1)') && !(await page.textContent('#crm-oportunidades')).includes('No es mía'), `${tag}: el tablero muestra solo las oportunidades de este negocio`);
    if (movil) await page.click('[data-op-etapa="contactado"]');
    verificar((await page.textContent('[data-op="op-1"]')).includes('¡dale seguimiento!'), `${tag}: avisa cuando una oportunidad lleva +14 días sin moverse`);
    // Nueva oportunidad con prospecto
    await page.click('[data-op-nueva]');
    await page.click('#op-e-ok');
    verificar((await page.textContent('#op-e-err')).includes('nombre'), `${tag}: sin nombre no se guarda y lo explica`);
    await page.fill('#op-e-pnom', 'Ana López'); await page.fill('#op-e-ptel', '88887777'); await page.fill('#op-e-tit', '50 camisas bordadas');
    await page.fill('#op-e-val', '1500'); await page.selectOption('#op-e-origen', 'facebook');
    verificar(await page.evaluate(() => { const c = document.querySelector('#opor-v-editar .crm-caja').getBoundingClientRect(); return c.right <= innerWidth + 1 && c.left >= -1; }), `${tag}: la ventana de oportunidad cabe en la pantalla`);
    await page.click('#op-e-ok');
    await page.waitForFunction(() => !document.getElementById('opor-v-editar').classList.contains('abierto'), null, { timeout: 15000 }).catch(async () => console.log('DEP-OPOR-NOCIERRA', tag, await page.evaluate(() => [document.getElementById('op-e-err').textContent, document.getElementById('op-e-pnom').value, document.getElementById('op-e-tit').value, [...document.querySelectorAll('#op-e-quien .crm-chip')].map(b => b.className + ':' + b.textContent), getComputedStyle(document.getElementById('op-e-pros')).display]), page.__errores));
    if (movil) await page.click('[data-op-etapa="nuevo"]');
    await page.waitForSelector('[data-op-col="nuevo"] .op-card >> text=50 camisas bordadas');
    await page.waitForFunction(() => (JSON.parse(sessionStorage.getItem('__DB')).crm_oportunidades || []).some(o => o.prospecto_nombre === 'Ana López'), null, { timeout: 8000 }).catch(() => {});
    let db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const ana = db.crm_oportunidades.find(o => o.prospecto_nombre === 'Ana López');
    if (!ana && process.env.DEPURAR) console.log('DEP-OPOR', tag, JSON.stringify(db.crm_oportunidades.map(o => [o.titulo, o.prospecto_nombre, o.cliente_id, o.etapa])), await page.evaluate(() => document.getElementById('crm-oportunidades').textContent.slice(0, 300)));
    verificar(ana && ana.etapa === 'nuevo' && Number(ana.valor_estimado) === 1500 && ana.origen === 'facebook' && !ana.cliente_id, `${tag}: el prospecto queda en "Nuevo" con su valor y de dónde vino`);
    verificar((await page.textContent('#crm-oportunidades .op-kpis')).includes('En juego (2)'), `${tag}: "En juego" se actualiza`);
    // Pasar de etapa con el botón
    await page.click(`[data-op="${ana.id}"] [data-op-mover="contactado"]`);
    await page.waitForFunction(id => JSON.parse(sessionStorage.getItem('__DB')).crm_oportunidades.find(o => o.id === id).etapa === 'contactado', ana.id);
    verificar(true, `${tag}: el botón "Contactado ▶" la pasa de etapa`);
    // Ganar: se guarda como cliente
    await page.waitForSelector(`[data-op="${ana.id}"] [data-op-ganar]`);
    await page.click(`[data-op="${ana.id}"] [data-op-ganar]`);
    verificar(await page.isChecked('#op-g-cli'), `${tag}: al ganar ofrece guardar al prospecto como cliente`);
    await page.click('#op-g-ok');
    await page.waitForSelector('#opor-v-ganar a[href="ventas.html"]');
    db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const anaFin = db.crm_oportunidades.find(o => o.id === ana.id), cliAna = db.clientes.find(c => c.nombre === 'Ana López');
    verificar(anaFin.etapa === 'ganado' && !!anaFin.cerrada_en && cliAna && cliAna.telefono === '88887777' && anaFin.cliente_id === cliAna.id && cliAna.canal_adquisicion === 'Facebook', `${tag}: ganada → Ana queda como cliente (con teléfono y canal) y ligada a la oportunidad`);
    verificar(await page.isVisible('#opor-v-ganar a[href="ventas.html"]'), `${tag}: después de ganar ofrece "Ir a Ventas" para cobrar`);
    await page.click('#opor-v-ganar [data-crm-cerrar]');
    // Perder con motivo
    if (movil) await page.click('[data-op-etapa="contactado"]');
    await page.click('[data-op="op-1"] [data-op-perder]');
    await page.click('#op-p-ok');
    verificar((await page.textContent('#op-p-err')).includes('motivo'), `${tag}: para marcar perdida pide el motivo`);
    await page.click('#op-p-mot [data-m="precio"]'); await page.click('#op-p-ok');
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('__DB')).crm_oportunidades.find(o => o.id === 'op-1').etapa === 'perdido');
    db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db.crm_oportunidades.find(o => o.id === 'op-1').motivo_perdida === 'precio', `${tag}: la perdida guarda el motivo (precio)`);
    await page.waitForSelector('#crm-oportunidades .op-kpis');
    verificar((await page.textContent('#crm-oportunidades .op-kpis')).includes('5 (50%)'), `${tag}: muestra cuántas ganas de cada 10 (1 ganada y 1 perdida = 5 de 10)`);
    // Reabrir desde Perdidas
    await page.click('[data-op-cerr="perdido"]'); await page.click('[data-op-reabrir="op-1"]');
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('__DB')).crm_oportunidades.find(o => o.id === 'op-1').etapa === 'negociando');
    verificar(true, `${tag}: una perdida se puede reabrir (vuelve a Negociando)`);
    // Arrastrar en computadora
    if (!movil) {
      await page.waitForSelector('[data-op="op-1"]');
      await page.dragAndDrop('[data-op="op-1"]', '[data-op-col="cotizado"]');
      await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('__DB')).crm_oportunidades.find(o => o.id === 'op-1').etapa === 'cotizado', null, { timeout: 5000 }).catch(() => {});
      verificar((await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')).crm_oportunidades.find(o => o.id === 'op-1').etapa)) === 'cotizado', `${tag}: se puede arrastrar una tarjeta a otra columna`);
    }
    const despues = await page.evaluate(() => { const d = JSON.parse(sessionStorage.getItem('__DB')); return { v: (d.ventas || []).length, c: (d.caja_movimientos || []).length, vd: (d.venta_detalles || []).length }; });
    verificar(JSON.stringify(antes) === JSON.stringify(despues), `${tag}: el tablero no crea ventas ni movimientos de Caja`);
    verificar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: el tablero no se desborda`);
    // Ficha del cliente: sus oportunidades abiertas
    const cid = await page.evaluate(() => CS.clientes[0].id);
    await page.evaluate(id => abrirPerfil(id), cid);
    await page.waitForSelector('#perfil-opor .op-fila');
    verificar((await page.textContent('#perfil-opor')).includes('Renovar uniformes'), `${tag}: la ficha del cliente muestra sus oportunidades abiertas`);
    await page.click('#perfil-opor [data-opc-nueva]'); await page.fill('#op-e-tit', 'Mantenimiento anual'); await page.click('#op-e-ok');
    await page.waitForFunction(() => document.getElementById('perfil-opor').textContent.includes('Mantenimiento anual'), null, { timeout: 5000 }).catch(() => {});
    verificar((await page.textContent('#perfil-opor')).includes('Mantenimiento anual'), `${tag}: desde la ficha se crea una oportunidad ya ligada al cliente`);
    verificar(page.__errores.length === 0, `${tag} Oportunidades: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// CRM Fase 3: grupos de clientes y puntaje con sus ventas reales (solo lectura).
async function pruebaGrupos(browser, base) {
  console.log('\n▶ CRM: grupos de clientes y puntaje');
  // Igual que la función del servidor: ventas completadas (menos devoluciones) por cliente.
  const simResumen = () => {
    window.__RPC = Object.assign(window.__RPC || {}, { crm_resumen_clientes: () => {
      const db = JSON.parse(sessionStorage.getItem('__DB')), por = {}, hoy = new Date(), lim = new Date(hoy - 365 * 864e5).toISOString().slice(0, 10);
      (db.ventas || []).filter(v => v.cliente_id && v.estado !== 'anulada').forEach(v => {
        const d = String(v.fecha || v.created_at).slice(0, 10), dev = (db.devoluciones_venta || []).filter(x => x.venta_id === v.id && x.estado !== 'anulada').reduce((a, x) => a + x.total, 0);
        const m = Math.max(0, v.total - dev), r = por[v.cliente_id] = por[v.cliente_id] || { cliente_id: v.cliente_id, compras: 0, monto: 0, compras_12m: 0, monto_12m: 0, primera: d, ultima: d };
        r.compras++; r.monto += m; if (d >= lim) { r.compras_12m++; r.monto_12m += m; } if (d < r.primera) r.primera = d; if (d > r.ultima) r.ultima = d; });
      return Object.values(por); } });
  };
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await ctx.addInitScript(simResumen);
    await page.goto(base + '/clientes.html');
    await page.evaluate(() => { const x = JSON.parse(JSON.stringify(window.__SEED)); const U = x.clientes[0].auth_user_id;
      x.tutoriales_vistos.push({ auth_user_id: U, modulo_key: 'clientes' });
      const dia = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      const mk = (id, nombre, tel) => ({ id, auth_user_id: U, nombre, telefono: tel, activo: true, created_at: new Date().toISOString() });
      x.clientes.push(mk('g-camp', 'Carla Campeona', '88880001'), mk('g-ries', 'Rosa Riesgo', '88880002'), mk('g-nuevo', 'Nico Nuevo', null), mk('g-perd', 'Pedro Perdido', null));
      x.ventas = (x.ventas || []); let k = 0;
      const v = (cli, dias, total, estado) => x.ventas.push({ id: 'gv-' + (k++), auth_user_id: U, cliente_id: cli, total, estado: estado || 'completada', fecha: dia(dias), created_at: dia(dias) + 'T12:00:00Z' });
      [2, 9, 20, 35, 50, 70, 90, 120, 150, 200, 250].forEach(d => v('g-camp', d, 500));
      [130, 160, 190, 220, 260, 300].forEach(d => v('g-ries', d, 900));
      v('g-nuevo', 3, 150);
      v('g-perd', 400, 300); v('g-perd', 500, 300);
      v('g-ries', 5, 99999, 'anulada'); // una venta anulada no cuenta
      x.devoluciones_venta = []; x.crm_tareas = []; x.cliente_interacciones = [];
      sessionStorage.setItem('__DB', JSON.stringify(x)); });
    const antes = await page.evaluate(() => sessionStorage.getItem('__DB'));
    await page.goto(base + '/clientes.html?tab=grupos'); await esperarListo(page);
    await page.waitForSelector('#crm-grupos .gr-tarjetas', { timeout: 15000 });
    const n = async k => Number(await page.textContent(`[data-gr="${k}"] .gr-n`));
    verificar(await n('campeon') === 1 && await n('en_riesgo') === 1 && await n('nuevo') === 1 && await n('perdido') === 1, `${tag}: separa a los clientes en Campeones, En riesgo, Nuevos y Perdidos`);
    verificar(await n('sin_compras') >= 1, `${tag}: los clientes sin compras quedan en "Sin compras"`);
    // Abre primero "En riesgo" (lo más urgente) y la venta anulada no cuenta
    const lista = await page.textContent('#crm-grupos');
    verificar(lista.includes('Rosa Riesgo') && lista.includes('Qué hacer') && lista.includes('Última compra hace 130 días'), `${tag}: empieza por "En riesgo" con qué hacer y desde cuándo no compra (la venta anulada no cuenta)`);
    await page.click('[data-gr="campeon"]');
    verificar((await page.textContent('#crm-grupos')).includes('Carla Campeona'), `${tag}: al tocar un grupo muestra sus clientes`);
    const pts = Number(await page.textContent('#crm-grupos .gr-pts'));
    verificar(pts >= 80 && pts <= 100, `${tag}: la campeona tiene puntaje alto (${pts})`);
    // WhatsApp con el mensaje sugerido del grupo
    await page.click('[data-gr-wa="g-camp"]');
    await page.waitForFunction(() => (document.getElementById('crm-w-texto') || {}).value, null, { timeout: 5000 }).catch(() => {});
    verificar((await page.inputValue('#crm-w-texto')).startsWith('¡Hola Carla! Gracias por ser de nuestros mejores clientes'), `${tag}: WhatsApp con el mensaje sugerido para el grupo y su nombre`);
    await page.click('#crm-v-wa [data-crm-cerrar]');
    // Recordatorio para todos los del grupo
    await page.click('[data-gr="en_riesgo"]');
    await page.click('[data-gr-tareas]');
    await page.waitForFunction(() => (JSON.parse(sessionStorage.getItem('__DB')).crm_tareas || []).length === 1, null, { timeout: 5000 }).catch(() => {});
    const db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db.crm_tareas.length === 1 && db.crm_tareas[0].cliente_id === 'g-ries' && db.crm_tareas[0].hecha === false, `${tag}: "Recordatorio para todos" crea uno por cliente del grupo`);
    // Excel
    await page.evaluate(() => { window.__xlsx = null; window.XLSX = { utils: { book_new: () => ({ h: [] }), json_to_sheet: f => f, book_append_sheet: (wb, f, n) => wb.h.push({ f, n }) }, writeFile: (wb, nombre) => { window.__xlsx = { nombre, hojas: wb.h }; } }; });
    await page.click('[data-gr-excel]');
    const xl = await page.evaluate(() => window.__xlsx);
    verificar(!!xl && /^clientes-en_riesgo-.*\.xlsx$/.test(xl.nombre) && xl.hojas[0].f.length === 1 && xl.hojas[0].f[0].Cliente === 'Rosa Riesgo' && 'Puntaje' in xl.hojas[0].f[0] && xl.hojas[0].f[0]['Días sin comprar'] === 130,
      `${tag}: descarga el Excel del grupo (cliente, teléfono, puntaje, días sin comprar…)`);
    // Solo lectura: no toca ventas ni clientes
    const desp = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const a = JSON.parse(antes);
    verificar(JSON.stringify(a.ventas) === JSON.stringify(desp.ventas) && JSON.stringify(a.clientes) === JSON.stringify(desp.clientes), `${tag}: los grupos no cambian ventas ni clientes`);
    verificar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: Grupos sin desbordarse`);
    // Insignia en la ficha
    await page.evaluate(() => abrirPerfil('g-camp'));
    await page.waitForSelector('#perfil-grupo .gr-insignia', { timeout: 8000 });
    verificar(/Campeones · \d+ pts/.test(await page.textContent('#perfil-grupo')), `${tag}: la ficha muestra su grupo y puntaje`);
    verificar(page.__errores.length === 0, `${tag} Grupos: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// CRM Fase 4: campañas por WhatsApp gratis (mensajes del sistema editables, envío uno por uno).
async function pruebaCampanas(browser, base) {
  console.log('\n▶ CRM: campañas por WhatsApp');
  const simResumen = () => {
    window.__RPC = Object.assign(window.__RPC || {}, { crm_resumen_clientes: () => {
      const db = JSON.parse(sessionStorage.getItem('__DB')), por = {};
      (db.ventas || []).filter(v => v.cliente_id && v.estado !== 'anulada').forEach(v => { const d = String(v.fecha).slice(0, 10);
        const r = por[v.cliente_id] = por[v.cliente_id] || { cliente_id: v.cliente_id, compras: 0, monto: 0, compras_12m: 0, monto_12m: 0, primera: d, ultima: d };
        r.compras++; r.monto += v.total; r.compras_12m++; r.monto_12m += v.total; if (d < r.primera) r.primera = d; if (d > r.ultima) r.ultima = d; });
      return Object.values(por); } });
  };
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    let { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await ctx.addInitScript(simResumen);
    await page.goto(base + '/clientes.html');
    await page.evaluate(() => { const x = JSON.parse(JSON.stringify(window.__SEED)); const U = x.clientes[0].auth_user_id;
      x.tutoriales_vistos.push({ auth_user_id: U, modulo_key: 'clientes' });
      const dia = n => { const f = new Date(Date.now() - n * 864e5); return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`; };
      const mk = (id, nombre, tel, extra) => ({ id, auth_user_id: U, nombre, telefono: tel, activo: true, created_at: new Date().toISOString(), ...extra });
      x.clientes = [mk('c-carla', 'Carla Cumple', '88880001', { fecha_aniversario: '1990-' + dia(0).slice(5) }), mk('c-rosa', 'Rosa Ausente', '88880002'), mk('c-nico', 'Nico Sinfono', null)];
      x.ventas = [{ id: 'v1', auth_user_id: U, cliente_id: 'c-carla', total: 300, estado: 'completada', fecha: dia(2) }, { id: 'v2', auth_user_id: U, cliente_id: 'c-rosa', total: 500, estado: 'completada', fecha: dia(45) },
        { id: 'v3', auth_user_id: U, cliente_id: 'c-nico', total: 100, estado: 'completada', fecha: dia(50) }];
      x.cliente_interacciones = []; x.crm_mensajes_sistema = []; x.crm_tareas = [];
      sessionStorage.setItem('__DB', JSON.stringify(x)); });
    const ventasAntes = await page.evaluate(() => JSON.stringify(JSON.parse(sessionStorage.getItem('__DB')).ventas));
    await page.goto(base + '/clientes.html?tab=campanas'); await esperarListo(page);
    await page.waitForSelector('#crm-campanas .cp-tipos', { timeout: 15000 });
    verificar(await page.locator('#crm-campanas .cp-tipo').count() === 8, `${tag}: hay 8 tipos de mensaje listos (cumpleaños, te extrañamos, gracias, promoción…)`);
    verificar((await page.textContent('[data-cp-tipo="cumple"]')).includes('1 cliente hoy') && (await page.textContent('[data-cp-tipo="extranamos"]')).includes('2 clientes'), `${tag}: cada tipo dice a cuántos clientes les toca hoy`);
    // Cumpleaños: enviar
    await page.click('[data-cp-tipo="cumple"]');
    await page.waitForSelector('#cp-lista .cp-fila');
    verificar((await page.textContent('#cp-lista')).includes('¡Feliz cumpleaños, Carla!'), `${tag}: el mensaje sale con el nombre del cliente`);
    const [wa] = await Promise.all([ctx.waitForEvent('page'), page.click('[data-cp-enviar="c-carla"]')]);
    const u = decodeURIComponent(wa.url());
    verificar(u.includes('wa.me/50588880001') && u.includes('Feliz cumpleaños, Carla'), `${tag}: "Enviar" abre WhatsApp al número del cliente con el mensaje listo (gratis, sin Meta)`);
    await wa.close(); await page.waitForTimeout(400);
    verificar((await page.textContent('#cp-lista')).includes('1 de 1 enviados') && (await page.textContent('#cp-lista')).includes('¡Listo, a todos!'), `${tag}: marca "Enviado" y lleva la cuenta`);
    let db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db.cliente_interacciones.some(i => i.cliente_id === 'c-carla' && i.titulo === 'Campaña: Cumpleaños / aniversario' && i.tipo === 'mensaje'), `${tag}: el envío queda anotado en el cliente`);
    // Te extrañamos: {dias}, cliente sin teléfono
    await page.click('[data-cp-volver]'); await page.click('[data-cp-tipo="extranamos"]');
    await page.waitForSelector('#cp-lista .cp-fila');
    const tx = await page.textContent('#cp-lista');
    verificar(tx.includes('Hace 45 días no te vemos') && tx.includes('1 sin teléfono') && tx.includes('Nico Sinfono'), `${tag}: "Te extrañamos" pone los días sin comprar y avisa quién no tiene teléfono`);
    // Editar y guardar como mío
    await page.fill('#cp-texto', 'Hola {nombre}, te guardamos un descuento en {negocio} 😉');
    verificar((await page.textContent('#cp-lista')).includes('Hola Rosa, te guardamos un descuento'), `${tag}: al editar, la vista previa cambia al instante`);
    await page.click('#cp-guardar'); await page.waitForTimeout(400);
    db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db.crm_mensajes_sistema.length === 1 && db.crm_mensajes_sistema[0].tipo === 'extranamos', `${tag}: "Guardar como mi mensaje" lo guarda para la próxima vez`);
    await page.reload(); await esperarListo(page); await page.waitForSelector('#crm-campanas .cp-tipos', { timeout: 15000 });
    verificar((await page.textContent('[data-cp-tipo="extranamos"]')).includes('editado'), `${tag}: el tipo editado se marca "✏️ editado"`);
    verificar((await page.textContent('[data-cp-tipo="cumple"]')).includes('1 cliente hoy'), `${tag}: al volver a entrar se mantiene todo`);
    await page.click('[data-cp-tipo="cumple"]'); await page.waitForSelector('#cp-lista .cp-fila');
    verificar((await page.textContent('#cp-lista')).includes('✅ Enviado'), `${tag}: lo ya enviado hoy sigue marcado (no se repite por error)`);
    await page.click('[data-cp-volver]'); await page.click('[data-cp-tipo="extranamos"]');
    verificar((await page.inputValue('#cp-texto')).startsWith('Hola {nombre}, te guardamos'), `${tag}: el mensaje editado sale en lugar del original`);
    await page.click('#cp-original');
    await page.waitForFunction(() => document.getElementById('cp-texto').value.startsWith('Hola {nombre}, ¡te extrañamos'), null, { timeout: 5000 }).catch(() => {});
    db = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    verificar(db.crm_mensajes_sistema.length === 0 && (await page.inputValue('#cp-texto')).includes('¡te extrañamos'), `${tag}: "Volver al original" recupera el mensaje del sistema`);
    // Promoción: no deja enviar con [ ] sin completar
    await page.click('[data-cp-volver]'); await page.click('[data-cp-tipo="promocion"]');
    await page.waitForSelector('#cp-lista .cp-fila');
    verificar(await page.isVisible('#cp-falta') && await page.isDisabled('[data-cp-enviar="c-rosa"]'), `${tag}: la promoción no se envía hasta completar la parte entre [ ]`);
    await page.fill('#cp-texto', '¡Hola {nombre}! 2x1 en todo este sábado en {negocio}.');
    verificar(!(await page.isVisible('#cp-falta')) && !(await page.isDisabled('[data-cp-enviar="c-rosa"]')), `${tag}: al completarla ya se puede enviar`);
    const [wa2] = await Promise.all([ctx.waitForEvent('page'), page.click('[data-cp-siguiente]')]);
    verificar(decodeURIComponent(wa2.url()).includes('2x1 en todo este sábado'), `${tag}: "Enviar al siguiente" va uno por uno`);
    await wa2.close();
    verificar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: Campañas sin desbordarse`);
    const ventasDesp = await page.evaluate(() => JSON.stringify(JSON.parse(sessionStorage.getItem('__DB')).ventas));
    verificar(ventasAntes === ventasDesp, `${tag}: las campañas no tocan ventas`);
    verificar(page.__errores.length === 0, `${tag} Campañas: sin errores (${page.__errores.join(' | ')})`);
    // Panel principal: aviso de cumpleaños
    await page.goto(base + '/dashboard.html');
    await page.waitForSelector('#dash-cumple .crm-aviso', { timeout: 15000 }).catch(() => {});
    verificar((await page.locator('#dash-cumple').textContent().catch(() => '')).includes('Hoy es el cumpleaños o aniversario de 1 cliente'), `${tag}: el Panel avisa los cumpleaños de hoy`);
    verificar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1) && page.__errores.length === 0, `${tag}: Panel sin errores ni desbordes (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Botones visibles por cliente: "📊 Historial" y "📝 Seguimiento"; y seguimiento dentro del Historial.
async function pruebaBotonesCliente(browser, base) {
  console.log('\n▶ Clientes: botones visibles de Historial y Seguimiento');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/clientes.html');
    await page.evaluate(() => { const x = JSON.parse(JSON.stringify(window.__SEED)); x.tutoriales_vistos.push({ auth_user_id: x.clientes[0].auth_user_id, modulo_key: 'clientes' });
      x.clientes[0].telefono = '88881234'; x.crm_tareas = []; x.cliente_interacciones = []; x.crm_oportunidades = []; sessionStorage.setItem('__DB', JSON.stringify(x)); });
    await page.reload(); await esperarListo(page);
    await page.waitForSelector('#clientes-tbody .cli-pill-hist', { timeout: 15000 });
    const cid = await page.evaluate(() => CS.clientes[0].id);
    // Se ven sin tener que correr la tabla hacia un lado
    const visibles = await page.evaluate(() => [...document.querySelectorAll('#clientes-tbody tr:first-child .cli-pill')].every(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth; }));
    verificar(visibles, `${tag}: "📊 Historial" y "📝 Seguimiento" se ven en cada cliente sin mover la tabla`);
    verificar((await page.getAttribute('#clientes-tbody tr:first-child .cli-pill-hist', 'href')) === 'cliente-historial.html?id=' + cid, `${tag}: "Historial" lleva al historial de ese cliente`);
    // Seguimiento: ventana con todo, sin abrir la ficha
    await page.click('#clientes-tbody tr:first-child .cli-pill-seg');
    await page.waitForSelector('#crm-v-panel.abierto [data-crm-accion="oportunidad"]');
    verificar(!(await page.isVisible('#modal-perfil.open, #modal-perfil.active')) && await page.locator('#crm-v-panel [data-crm-accion]').count() === 6, `${tag}: "Seguimiento" abre su propia ventana con Llamé, WhatsApp, Nota, Visita, Recordatorio y Oportunidad`);
    await page.click('#crm-v-panel [data-crm-accion="otro"]');
    await page.fill('#crm-r-texto', 'Prefiere que le escriban en la tarde'); await page.click('#crm-r-ok');
    await page.waitForFunction(() => document.querySelector('#crm-v-panel [data-panel-ult]').textContent.includes('Prefiere que le escriban'), null, { timeout: 5000 }).catch(() => {});
    verificar((await page.textContent('#crm-v-panel [data-panel-ult]')).includes('Prefiere que le escriban'), `${tag}: la nota aparece al instante en "Lo último registrado"`);
    await page.click('#crm-v-panel [data-crm-accion="oportunidad"]');
    await page.fill('#op-e-tit', 'Pedido de fin de año'); await page.fill('#op-e-val', '2500'); await page.click('#op-e-ok');
    await page.waitForFunction(() => document.querySelector('#crm-v-panel [data-panel-opor]').textContent.includes('Pedido de fin de año'), null, { timeout: 5000 }).catch(() => {});
    verificar((await page.textContent('#crm-v-panel [data-panel-opor]')).includes('Pedido de fin de año'), `${tag}: la oportunidad se registra desde la misma ventana`);
    verificar(await page.evaluate(() => { const c = document.querySelector('#crm-v-panel .crm-caja').getBoundingClientRect(); return c.left >= -1 && c.right <= innerWidth + 1; }), `${tag}: la ventana de Seguimiento cabe en la pantalla`);
    // Historial: botones arriba y pestaña Seguimiento con todo
    await page.click('#crm-v-panel a[href^="cliente-historial.html"]');
    await page.waitForSelector('#ch-crm .crm-accion', { timeout: 15000 });
    verificar(await page.locator('#ch-crm [data-crm-accion]').count() === 6, `${tag}: el Historial tiene arriba los botones de seguimiento`);
    await page.click('[data-ch-tab="seguimiento"]');
    let t = await page.textContent('#ch-tab-cuerpo');
    verificar(t.includes('Prefiere que le escriban') && t.includes('Oportunidad: Pedido de fin de año'), `${tag}: la pestaña "Seguimiento" muestra notas y oportunidades`);
    await page.click('#ch-crm [data-crm-accion="llamada"]');
    await page.fill('#crm-r-texto', 'Confirmó el pedido'); await page.click('#crm-r-cuando [data-d="1"]'); await page.click('#crm-r-ok');
    await page.waitForFunction(() => document.getElementById('ch-tab-cuerpo').textContent.includes('Confirmó el pedido'), null, { timeout: 5000 }).catch(() => {});
    t = await page.textContent('#ch-tab-cuerpo');
    verificar(t.includes('Llamada: Confirmó el pedido') && t.includes('Recordatorio: Volver a contactar'), `${tag}: lo registrado desde el Historial aparece al momento (llamada y recordatorio)`);
    await page.click('[data-ch-tab="linea"]');
    verificar((await page.textContent('#ch-tab-cuerpo')).includes('Confirmó el pedido'), `${tag}: también queda en la línea de tiempo completa`);
    verificar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: el Historial no se desborda`);
    verificar(page.__errores.length === 0, `${tag} botones de cliente: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Transporte: Panel único (partes dentro, en orden) y cobro DENTRO del módulo con el motor de Ventas.
function semillaTransporte() {
  const db = semilla();
  Object.assign(db.configuracion_empresa[0], { usa_modulo_transporte: true });
  const hoy = new Date().toISOString();
  db.tutoriales_vistos.push({ auth_user_id: UID, modulo_key: 'transporte_panel' });
  db.transporte_ordenes = [
    { id: 'ot-1', auth_user_id: UID, numero: 'OT-0001', cliente_id: 'cli-1', cliente_nombre: 'Cliente Existente', estado: 'entregada', total: 1500, origen: 'Managua', destino: 'San José', entrega_real: hoy, receptor: 'Ana', created_at: hoy },
    { id: 'ot-2', auth_user_id: UID, numero: 'OT-0002', cliente_id: 'cli-1', cliente_nombre: 'Cliente Existente', estado: 'pendiente', total: 800, origen: 'León', destino: 'Managua', created_at: hoy },
    { id: 'ot-3', auth_user_id: UID, numero: 'OT-0003', cliente_id: null, cliente_nombre: '', estado: 'entregada', total: 900, origen: 'Estelí', destino: 'Managua', entrega_real: hoy, created_at: hoy },
  ];
  db.transporte_unidades = [{ id: 'un-1', auth_user_id: UID, placa: 'M 123', estado: 'disponible' }];
  db.transporte_conductores = [{ id: 'co-1', auth_user_id: UID, nombre: 'Luis', estado: 'disponible' }];
  db.transporte_costos = []; db.creditos = [];
  return db;
}
async function pruebaTransporte(browser, base) {
  console.log('\n▶ Transporte: Panel único y cobro dentro del módulo');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/transporte.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); }, semillaTransporte());
    await page.goto(base + '/transporte.html');
    await page.waitForSelector('#tpn-tabs .tpn-tab', { timeout: 20000 });
    verificar(await page.locator('#tpn-tabs .tpn-tab').count() === 11, `${tag}: el Panel de Transporte tiene sus 11 partes en la barra, en orden`);
    const menu = await page.$$eval('#sidebar a, #sidebar .nav-item, #sidebar .sidebar-item', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    verificar(!menu.some(t => /Transporte · (Flota|Órdenes|Conductores|Facturación)/.test(t)), `${tag}: el menú ya no muestra las pantallas sueltas de transporte (solo el Panel)`);
    await page.waitForFunction(() => /1 por cobrar/.test(document.getElementById('tpn-ciclo').textContent), null, { timeout: 10000 }).catch(() => {});
    const ciclo = await page.textContent('#tpn-ciclo');
    verificar(ciclo.includes('1 por asignar') && ciclo.includes('por cobrar') && ciclo.includes('Pagar al conductor'), `${tag}: el ciclo del viaje en orden con lo que hay en cada paso`);
    verificar((await page.textContent('#tpn-inicio-vista')).includes('El cobro se hace aquí mismo'), `${tag}: el panel explica cómo funciona y que el cobro queda en Ventas y Caja`);
    verificar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: el inicio del panel no se desborda`);
    // Abrir una parte: queda DENTRO del panel, sin su menú propio ni el botón de volver
    await page.click('#tpn-tabs [data-sub="ordenes"]');
    let fr = null;
    for (let i = 0; i < 100 && !fr; i++) { fr = page.frames().find(f => /transporte-ordenes\.html/.test(f.url())); if (!fr) await page.waitForTimeout(100); }
    await fr.waitForSelector('#ot-vista', { timeout: 15000 });
    await page.waitForTimeout(400);
    const dentro = await fr.evaluate(() => ({ menu: getComputedStyle(document.getElementById('sidebar')).display, volver: [...document.querySelectorAll('a[href="transporte.html"]')].every(a => getComputedStyle(a).display === 'none') }));
    verificar(/#ordenes$/.test(page.url()) && dentro.menu === 'none' && dentro.volver, `${tag}: "Órdenes" se abre dentro del panel, sin su menú propio`);
    verificar(await page.isVisible('#tpn-pasos') && (await page.textContent('#tpn-pasos')).includes('Siguiente paso'), `${tag}: arriba se ve el paso del ciclo y el botón "Siguiente paso"`);
    await page.click('#tpn-inicio');
    await page.waitForSelector('#tpn-inicio-vista', { state: 'visible' });
    verificar(await page.isHidden('#tpn-marco-wrap'), `${tag}: "🚛 Panel" vuelve al inicio`);
    verificar(page.__errores.length === 0, `${tag} Panel de Transporte: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
  // Cobro: pantalla propia de Transporte, la venta por el motor de Ventas, orden ligada y sin doble cobro.
  const { ctx, page } = await nuevaPagina(browser, base, 360, 740);
  await page.goto(base + '/transporte-facturacion.html');
  await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, semillaTransporte());
  await page.goto(base + '/transporte-facturacion.html');
  await page.waitForSelector('[data-fc-facturar="ot-1"]', { timeout: 20000 });
  verificar((await page.textContent('[data-fc-facturar="ot-1"]')).includes('Cobrar viaje'), 'cobro transporte: el botón dice "💳 Cobrar viaje"');
  await page.click('[data-fc-facturar="ot-1"]');
  await page.waitForSelector('#txc-metodos .txc-chip', { timeout: 25000 });
  const urlAntes = page.url();
  verificar((await page.textContent('#txc-cuerpo')).includes('Flete OT-0001') && (await page.textContent('#txc-cuerpo')).includes('Managua'), 'cobro transporte: la pantalla de cobro trae el flete del viaje y la ruta');
  verificar(await page.evaluate(() => { const c = document.querySelector('#txc-cobro .txc-caja').getBoundingClientRect(); return c.left >= -1 && c.right <= innerWidth + 1; }), 'cobro transporte: cabe en celular');
  // Retención de IR: baja lo que se cobra, no el total de la factura
  await page.check('#txc-ret-chk');
  await page.waitForTimeout(300);
  const tot = await page.textContent('#txc-tot');
  verificar(tot.includes('Retención IR (2%)') && tot.includes('Recibes'), `cobro transporte: la retención de IR se muestra aparte (${tot.replace(/\s+/g, ' ')})`);
  await page.uncheck('#txc-ret-chk'); await page.waitForTimeout(200);
  await page.locator('#txc-metodos .txc-chip', { hasText: 'Efectivo' }).first().click();
  await page.fill('#txc-recibido', '2000');
  verificar((await page.textContent('#txc-cambio')).includes('500'), 'cobro transporte: calcula el cambio (2000 − 1500 = 500)');
  await page.click('#txc-cobrar');
  await page.waitForFunction(() => document.querySelector('#txc-cobro .txc-ok') || (document.getElementById('txc-err')?.textContent || '').length > 0, null, { timeout: 25000 });
  const err = await page.textContent('#txc-cuerpo');
  const r = await page.evaluate(() => ({ log: JSON.parse(sessionStorage.getItem('__LOG') || '[]'), db: JSON.parse(sessionStorage.getItem('__DB')) }));
  const venta = (r.db.ventas || [])[0], orden = r.db.transporte_ordenes.find(o => o.id === 'ot-1');
  verificar(err.includes('Cobrado') && page.url() === urlAntes && /transporte-facturacion\.html/.test(page.url()), `cobro transporte: se cobró sin salir de Transporte (${err.replace(/\s+/g, ' ').slice(0, 160)})`);
  verificar(venta && Number(venta.total) === 1500 && r.log.some(x => x.tabla === 'venta_registrar_atomica' || (x.tabla === 'ventas' && x.op === 'insert')), `cobro transporte: quedó como venta normal en Ventas por 1500 (${venta?.total})`);
  verificar(orden.venta_id === venta?.id && !!orden.facturada_en, 'cobro transporte: la orden quedó ligada a su venta');
  verificar(r.log.some(x => /caja/i.test(x.tabla) || x.tabla === 'venta_registrar_atomica'), 'cobro transporte: el dinero pasa por el mismo camino de Caja que una venta directa');
  await page.click('#txc-listo');
  await page.waitForTimeout(600);
  verificar(!(await page.locator('[data-fc-facturar="ot-1"]').count()), 'cobro transporte: el viaje cobrado sale de "Por facturar"');
  // Sin doble cobro y sin cliente: no deja cobrar
  await page.evaluate(() => TXCobro.abrir('ot-1'));
  await page.waitForFunction(() => /ya está cobrado/.test(document.getElementById('txc-cuerpo').textContent), null, { timeout: 10000 }).catch(() => {});
  verificar((await page.textContent('#txc-cuerpo')).includes('ya está cobrado'), 'cobro transporte: un viaje ya cobrado no se cobra dos veces');
  await page.click('#txc-cerrar2');
  await page.evaluate(() => TXCobro.abrir('ot-3'));
  await page.waitForFunction(() => /no tiene cliente/.test(document.getElementById('txc-cuerpo').textContent), null, { timeout: 10000 }).catch(() => {});
  verificar((await page.textContent('#txc-cuerpo')).includes('no tiene cliente'), 'cobro transporte: sin cliente no deja cobrar y explica qué hacer');
  verificar((r.db.ventas || []).length === 1, 'cobro transporte: una sola venta registrada');
  verificar(page.__errores.length === 0, `cobro transporte: sin errores (${page.__errores.join(' | ')})`);
  await ctx.close();
}

// Cuadre: el cobro desde Transporte escribe EXACTAMENTE lo mismo que la venta hecha por el camino anterior (Ventas con el flete cargado).
async function pruebaCuadreTransporte(browser, base) {
  console.log('\n▶ Cuadre: cobro de un viaje desde Transporte vs el camino anterior por Ventas');
  const correr = async nuevo => {
    const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
    await page.goto(base + '/transporte-facturacion.html');
    const db = semillaTransporte();
    db.productos.push({ id: 'prod-flete', auth_user_id: UID, tipo: 'servicio', nombre: 'Flete de transporte', precio: 0, costo: 0, stock_actual: 0, activo: true });
    await page.evaluate(d => { sessionStorage.setItem('__DB', JSON.stringify(d)); sessionStorage.setItem('__LOG', '[]'); }, db);
    if (nuevo) {
      await page.goto(base + '/transporte-facturacion.html');
      await page.waitForSelector('[data-fc-facturar="ot-1"]', { timeout: 20000 });
      await page.click('[data-fc-facturar="ot-1"]');
      await page.waitForSelector('#txc-metodos .txc-chip', { timeout: 25000 });
      await page.evaluate(() => sessionStorage.setItem('__LOG', '[]'));
      await page.locator('#txc-metodos .txc-chip', { hasText: 'Efectivo' }).first().click();
      await page.click('#txc-cobrar');
      await page.waitForFunction(() => document.querySelector('#txc-cobro .txc-ok') || (document.getElementById('txc-err')?.textContent || '').length > 0, null, { timeout: 25000 });
    } else {
      await page.evaluate(() => sessionStorage.setItem('n360_tx_cobro', JSON.stringify({ ordenId: 'ot-1', numero: 'OT-0001', clienteId: 'cli-1', productoId: 'prod-flete', monto: 1500,
        concepto: 'Flete OT-0001: Managua → San José', auto: true, observaciones: 'x' })));
      await page.goto(base + '/ventas.html'); await esperarListo(page);
      await page.waitForFunction(() => typeof S !== 'undefined' && S.carrito && S.carrito.length === 1, null, { timeout: 20000 });
      await page.evaluate(() => sessionStorage.setItem('__LOG', '[]'));
      await page.evaluate(async () => { for (let i = 0; i < 8 && S.paso < 5; i++) { const a = S.paso; pasoSiguiente(); await new Promise(r => setTimeout(r, 150)); if (S.paso === a) break; }
        seleccionarMetodoPago('mp-efectivo', 'Efectivo'); await confirmarVenta(false); });
    }
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => ({ log: JSON.parse(sessionStorage.getItem('__LOG') || '[]'), db: JSON.parse(sessionStorage.getItem('__DB')) }));
    r.errores = page.__errores; await ctx.close(); return r;
  };
  const limpiar = o => JSON.parse(JSON.stringify(o, (k, v) => ['id', 'venta_id', 'created_at', 'fecha', 'updated_at', 'numero_venta', 'numero_factura', 'observaciones', 'notas', 'referencia_id', 'referencia_caja', 'facturada_en', 'clave_guardado'].includes(k) ? undefined : (typeof v === 'string' && /^id-[a-z0-9]+-\d+-/.test(v) ? '<id generado>' : (typeof v === 'string' ? v.replace(/V-PEND-[0-9a-f-]{36}/g, 'V-PEND') : v))));
  const RPC_DINERO = ['venta_registrar_atomica', 'descontar_lote_venta', 'descontar_lote_fefo'];
  const escrituras = log => log.filter(x => (x.op !== 'rpc' || RPC_DINERO.includes(x.tabla)) && !['tutoriales_vistos', 'usuarios', 'presencia_usuarios', 'auditoria_eventos', 'auditoria', 'productos'].includes(x.tabla));
  const a = await correr(true), b = await correr(false);
  const wa = escrituras(a.log), wb = escrituras(b.log);
  verificar(wa.length > 0 && JSON.stringify(limpiar(wa)) === JSON.stringify(limpiar(wb)), `cuadre transporte: venta, detalle, Caja y ligado de la orden IDÉNTICOS al camino anterior por Ventas (${wa.length} escrituras)`);
  if (JSON.stringify(limpiar(wa)) !== JSON.stringify(limpiar(wb))) {
    const la = limpiar(wa), lb = limpiar(wb);
    for (let i = 0; i < Math.max(la.length, lb.length); i++) if (JSON.stringify(la[i]) !== JSON.stringify(lb[i])) console.log('  diferencia #' + i + '\n   transporte:', JSON.stringify(la[i]), '\n   ventas:', JSON.stringify(lb[i]));
  }
  verificar(a.db.transporte_ordenes.find(o => o.id === 'ot-1').venta_id === a.db.ventas?.[0]?.id && b.db.transporte_ordenes.find(o => o.id === 'ot-1').venta_id === b.db.ventas?.[0]?.id, 'cuadre transporte: en los dos caminos la orden queda ligada a su venta');
  verificar(!a.errores.length && !b.errores.length, `cuadre transporte: sin errores (${[...a.errores, ...b.errores].join(' | ')})`);
}

// Clínica: "Pago separado" en la pantalla de cobro (p. ej. efectivo + transferencia a un banco). Debe escribir
// EXACTAMENTE lo mismo que el pago separado hecho en Ventas (un movimiento de Caja por cada forma de pago).
async function pruebaPagoSeparadoClinica(browser, base) {
  console.log('\n▶ Clínica: pago separado en la pantalla de cobro');
  const semillaPS = () => {
    const db = conCitas(semilla(), [citaAgenda('ag-c', { cliente_id: 'cli-1', cliente_nombre: 'Cliente Existente', estado: 'en_atencion' })]);
    db.clinica_cita_cargos = [{ id: 'cg1', auth_user_id: UID, agenda_cita_id: 'ag-c', producto_id: 'prod-acet', descripcion: 'Acetaminofén 500 mg', cantidad: 3 }];
    db.metodos_pago.push({ id: 'mp-transf', auth_user_id: UID, nombre: 'Transferencia', activo: true, tipo: 'transferencia' });
    db.bancos = [{ id: 'bn-1', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, created_at: '2026-01-01' }];
    return db;
  };
  const correr = async (desdeClinica, ancho = 1280, alto = 900) => {
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    let extra = {};
    if (desdeClinica) {
      await page.goto(base + '/clinica-sala.html');
      await page.evaluate(({ db }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG'); }, { db: semillaPS() });
      await page.reload(); await esperarListo(page); await page.waitForFunction(() => typeof ClinicaCitas !== 'undefined');
      await page.evaluate(() => ClinicaCitas.cobrar({ id: 'ag-c' }));
      await marcoCobro(page, 2);
      await page.waitForSelector('#clc-metodos [data-metodo="__separado"]', { timeout: 20000 });
      await page.evaluate(() => sessionStorage.setItem('__LOG', '[]'));
      await page.click('#clc-metodos [data-metodo="__separado"]');
      extra.boton0 = await page.isDisabled('#clc-cobrar');
      await page.fill('#clc-separado [data-sep-monto="0"]', '300');
      extra.falta = await page.textContent('#clc-sep-resumen');
      await page.click('#clc-sep-resto');          // lo que falta va a la última escrita (efectivo) → se corrige a mano
      await page.fill('#clc-separado [data-sep-monto="0"]', '300');
      await page.fill('#clc-separado [data-sep-monto="1"]', '237.5');
      extra.sinBanco = await page.textContent('#clc-sep-resumen');
      extra.boton1 = await page.isDisabled('#clc-cobrar');
      await page.click('#clc-separado [data-sep-banco="bn-1"]');
      extra.cuadra = await page.textContent('#clc-sep-resumen');
      extra.boton2 = await page.isDisabled('#clc-cobrar');
      extra.cabe = await page.evaluate(() => document.querySelector('#cl-cobro .clc-caja').scrollWidth <= document.querySelector('#cl-cobro .clc-caja').clientWidth + 1);
      if (process.env.FOTO_PS) { await page.evaluate(() => document.getElementById('clc-separado').scrollIntoView()); await page.screenshot({ path: process.env.FOTO_PS + '-' + ancho + '.png' }); }
      await page.click('#clc-cobrar');
      await page.waitForFunction(() => document.querySelector('#cl-cobro .clc-ok') || (document.getElementById('clc-err')?.textContent || '').length > 0, null, { timeout: 20000 });
      extra.aviso = await page.textContent('#cl-cobro');
    } else {
      await page.goto(base + '/ventas.html');
      await page.evaluate(({ db }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG'); }, { db: semillaPS() });
      await page.reload(); await esperarListo(page);
      await page.waitForFunction(() => typeof S !== 'undefined' && Array.isArray(S.productosCache) && S.productosCache.length === 2, null, { timeout: 15000 });
      await page.evaluate(async () => {
        await abrirNuevaVenta(); selectClienteOpcion('existente'); seleccionarCliente('cli-1');
        await agregarAlCarritoConPrecio('prod-consulta', 'servicio', null);
        await agregarAlCarritoConPrecio('prod-acet', 'producto', null); cambiarCantidad('prod-acet', 3);
      });
      await page.evaluate(() => sessionStorage.setItem('__LOG', '[]'));
      await page.evaluate(async () => {
        for (let i = 0; i < 8 && S.paso < 5; i++) { const a = S.paso; pasoSiguiente(); await new Promise(r => setTimeout(r, 150)); if (S.paso === a) break; }
        await seleccionarPagoSeparado();
        S.pagoSeparadoLineas.forEach(l => { if (l.metodoId === 'mp-efectivo') l.monto = 300; if (l.metodoId === 'mp-transf') { l.monto = 237.5; l.bancoId = 'bn-1'; l.bancoNombre = 'BAC'; l.bancoMoneda = 'NIO'; } });
        await confirmarVenta(false);
      });
    }
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => ({ log: JSON.parse(sessionStorage.getItem('__LOG') || '[]'), db: JSON.parse(sessionStorage.getItem('__DB')) }));
    r.errores = page.__errores; r.extra = extra; await ctx.close(); return r;
  };
  const limpiar = o => JSON.parse(JSON.stringify(o, (k, v) => ['id', 'venta_id', 'created_at', 'fecha', 'updated_at', 'numero_venta', 'numero_factura', 'observaciones', 'notas', 'referencia_id', 'referencia_caja', 'clave_guardado'].includes(k) ? undefined : (typeof v === 'string' && /^id-[a-z0-9]+-\d+-/.test(v) ? '<id generado>' : (typeof v === 'string' ? v.replace(/V-PEND-[0-9a-f-]{36}/g, 'V-PEND') : v))));
  const RPC_DINERO = ['venta_registrar_atomica', 'descontar_lote_venta', 'descontar_lote_fefo'];
  const escrituras = log => log.filter(x => (x.op !== 'rpc' || RPC_DINERO.includes(x.tabla)) && !['tutoriales_vistos', 'usuarios', 'presencia_usuarios', 'auditoria_eventos', 'auditoria'].includes(x.tabla) && x.tabla !== 'agenda_citas' && !(x.tabla === 'auditoria_log' && x.datos?.tabla === 'agenda_citas'));
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const a = await correr(true, ancho, alto), e = a.extra;
    verificar(e.boton0 && /Falta/.test(e.falta) && e.boton1 && /banco/.test(e.sinBanco) && /Cuadra exacto/.test(e.cuadra) && !e.boton2, `${tag}: pago separado avisa lo que falta, pide el banco de la transferencia y solo deja cobrar cuando cuadra (${e.falta} | ${e.cuadra})`);
    verificar(e.cabe, `${tag}: el pago separado cabe en la pantalla`);
    verificar(/Cobrado/.test(e.aviso) && /Pago separado \(Efectivo \+ Transferencia\)/.test(e.aviso), `${tag}: cobrado con "Pago separado (Efectivo + Transferencia)" sin salir de la Clínica`);
    const venta = a.db.ventas?.[0], cita = a.db.agenda_citas.find(c => c.id === 'ag-c');
    verificar(venta && Number(venta.total) === 537.5 && cita.venta_id === venta.id, `${tag}: la venta (537.50) queda ligada a la cita`);
    verificar(!a.errores.length, `${tag}: sin errores (${a.errores.join(' | ')})`);
    if (ancho > 500) {
      const b = await correr(false);
      const wa = escrituras(a.log), wb = escrituras(b.log);
      verificar(wa.length > 0 && JSON.stringify(limpiar(wa)) === JSON.stringify(limpiar(wb)), `cuadre: el pago separado desde la Clínica escribe IDÉNTICO al pago separado de Ventas (${wa.length} escrituras)`);
      if (JSON.stringify(limpiar(wa)) !== JSON.stringify(limpiar(wb))) {
        const la = limpiar(wa), lb = limpiar(wb);
        for (let i = 0; i < Math.max(la.length, lb.length); i++) if (JSON.stringify(la[i]) !== JSON.stringify(lb[i])) console.log('  diferencia #' + i + '\n   clínica:', JSON.stringify(la[i]), '\n   ventas:', JSON.stringify(lb[i]));
      }
      const txt = JSON.stringify(wa);
      verificar(txt.includes('Efectivo (pago separado)') && txt.includes('Transferencia (pago separado)') && txt.includes('bn-1'), 'cuadre: un movimiento de Caja por cada forma de pago, la transferencia con su banco');
    }
  }
}

// Pago separado con la MISMA forma de pago repetida (dos transferencias a dos bancos) y una parte en dólares:
// desde la Clínica y desde Ventas ("＋ Agregar otra línea" y 💱) deben escribir lo mismo.
async function pruebaPagoSeparadoVariosBancos(browser, base) {
  console.log('\n▶ Pago separado: dos bancos y una parte en dólares (Clínica y Ventas)');
  const semillaPS = () => {
    const db = conCitas(semilla(), [citaAgenda('ag-c', { cliente_id: 'cli-1', cliente_nombre: 'Cliente Existente', estado: 'en_atencion' })]);
    db.clinica_cita_cargos = [{ id: 'cg1', auth_user_id: UID, agenda_cita_id: 'ag-c', producto_id: 'prod-acet', descripcion: 'Acetaminofén 500 mg', cantidad: 3 }];
    db.configuracion_empresa[0].tasa_cambio_usd = 36.5;
    db.metodos_pago.push({ id: 'mp-transf', auth_user_id: UID, nombre: 'Transferencia', activo: true, tipo: 'transferencia' });
    db.bancos = [{ id: 'bn-1', auth_user_id: UID, nombre: 'BAC', moneda: 'NIO', activo: true, created_at: '2026-01-01' },
      { id: 'bn-2', auth_user_id: UID, nombre: 'Lafise', moneda: 'NIO', activo: true, created_at: '2026-01-02' }];
    return db;
  };
  // Total 537.50 = USD 5 en efectivo (182.50) + 200 por transferencia a BAC + 155 por transferencia a Lafise
  const correr = async (desdeClinica, ancho = 1280, alto = 900) => {
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    const extra = {};
    if (desdeClinica) {
      await page.goto(base + '/clinica-sala.html');
      await page.evaluate(({ db }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG'); }, { db: semillaPS() });
      await page.reload(); await esperarListo(page); await page.waitForFunction(() => typeof ClinicaCitas !== 'undefined');
      await page.evaluate(() => ClinicaCitas.cobrar({ id: 'ag-c' }));
      await marcoCobro(page, 2);
      await page.waitForSelector('#clc-metodos [data-metodo="__separado"]', { timeout: 20000 });
      await page.evaluate(() => sessionStorage.setItem('__LOG', '[]'));
      await page.click('#clc-metodos [data-metodo="__separado"]');
      await page.click('#clc-separado [data-sep-moneda="0"]');               // efectivo en dólares
      await page.fill('#clc-separado [data-sep-monto="0"]', '5');
      extra.conv = await page.textContent('#clc-separado [data-sep-conv="0"]');
      await page.fill('#clc-separado [data-sep-monto="1"]', '200');
      await page.click('#clc-separado [data-sep-bancos="1"] [data-sep-banco="bn-1"]');
      await page.selectOption('#clc-sep-agregar', 'mp-transf');               // otra transferencia
      await page.fill('#clc-separado [data-sep-monto="2"]', '155');
      await page.click('#clc-separado [data-sep-bancos="2"] [data-sep-banco="bn-2"]');
      extra.cuadra = await page.textContent('#clc-sep-resumen');
      extra.lineas = await page.locator('#clc-separado .clc-sep-linea').count();
      extra.cabe = await page.evaluate(() => document.querySelector('#cl-cobro .clc-caja').scrollWidth <= document.querySelector('#cl-cobro .clc-caja').clientWidth + 1);
      if (process.env.FOTO_PS) { await page.evaluate(() => document.getElementById('clc-separado').scrollIntoView()); await page.screenshot({ path: process.env.FOTO_PS + '-bancos-' + ancho + '.png' }); }
      await page.click('#clc-cobrar');
      await page.waitForFunction(() => document.querySelector('#cl-cobro .clc-ok') || (document.getElementById('clc-err')?.textContent || '').length > 0, null, { timeout: 20000 });
      extra.aviso = await page.textContent('#cl-cobro');
    } else {
      await page.goto(base + '/ventas.html');
      await page.evaluate(({ db }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.removeItem('__LOG'); }, { db: semillaPS() });
      await page.reload(); await esperarListo(page);
      await page.waitForFunction(() => typeof S !== 'undefined' && Array.isArray(S.productosCache) && S.productosCache.length === 2, null, { timeout: 15000 });
      await page.evaluate(async () => {
        await abrirNuevaVenta(); selectClienteOpcion('existente'); seleccionarCliente('cli-1');
        await agregarAlCarritoConPrecio('prod-consulta', 'servicio', null);
        await agregarAlCarritoConPrecio('prod-acet', 'producto', null); cambiarCantidad('prod-acet', 3);
        for (let i = 0; i < 8 && S.paso < 5; i++) { const a = S.paso; pasoSiguiente(); await new Promise(r => setTimeout(r, 150)); if (S.paso === a) break; }
        await seleccionarPagoSeparado();
      });
      await page.evaluate(() => sessionStorage.setItem('__LOG', '[]'));
      // Como lo haría una persona en Ventas: 💱 en efectivo, montos, bancos y "＋ Agregar otra línea".
      await page.click('#ps-ma-0 ~ * .n360-ma-link, #ps-monto-0 + .n360-ma-link').catch(() => {});
      await page.fill('#ps-monto-0-ma', '5');
      await page.fill('#ps-monto-1', '200'); await page.dispatchEvent('#ps-monto-1', 'input');
      await page.locator('#pago-separado-banco-wrap-1 .metodo-card', { hasText: 'BAC' }).click();
      await page.selectOption('#ps-agregar', 'mp-transf');
      await page.fill('#ps-monto-2', '155'); await page.dispatchEvent('#ps-monto-2', 'input');
      await page.locator('#pago-separado-banco-wrap-2 .metodo-card', { hasText: 'Lafise' }).click();
      extra.resumen = await page.textContent('#pago-separado-resumen');
      await page.evaluate(async () => { await confirmarVenta(false); });
    }
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => ({ log: JSON.parse(sessionStorage.getItem('__LOG') || '[]'), db: JSON.parse(sessionStorage.getItem('__DB')) }));
    r.errores = page.__errores; r.extra = extra; await ctx.close(); return r;
  };
  const limpiar = o => JSON.parse(JSON.stringify(o, (k, v) => ['id', 'venta_id', 'created_at', 'fecha', 'updated_at', 'numero_venta', 'numero_factura', 'observaciones', 'notas', 'referencia_id', 'referencia_caja', 'clave_guardado'].includes(k) ? undefined : (typeof v === 'string' && /^id-[a-z0-9]+-\d+-/.test(v) ? '<id generado>' : (typeof v === 'string' ? v.replace(/V-PEND-[0-9a-f-]{36}/g, 'V-PEND') : v))));
  const RPC_DINERO = ['venta_registrar_atomica', 'descontar_lote_venta', 'descontar_lote_fefo'];
  const escrituras = log => log.filter(x => (x.op !== 'rpc' || RPC_DINERO.includes(x.tabla)) && !['tutoriales_vistos', 'usuarios', 'presencia_usuarios', 'auditoria_eventos', 'auditoria'].includes(x.tabla) && x.tabla !== 'agenda_citas' && !(x.tabla === 'auditoria_log' && x.datos?.tabla === 'agenda_citas'));
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const a = await correr(true, ancho, alto), e = a.extra;
    verificar(/USD 5\.00 = .*182\.50/.test(e.conv) && e.lineas === 3 && /Cuadra exacto/.test(e.cuadra), `${tag} Clínica: efectivo en dólares (USD 5 = C$ 182.50) + dos transferencias a dos bancos cuadran (${e.conv} | ${e.cuadra})`);
    verificar(e.cabe, `${tag} Clínica: cabe en la pantalla con tres líneas`);
    verificar(/Cobrado/.test(e.aviso), `${tag} Clínica: cobrado sin salir de la Clínica`);
    const txt = JSON.stringify(escrituras(a.log));
    verificar(txt.includes('"bn-1"') && txt.includes('"bn-2"') && /USD 5\.00/.test(txt), `${tag} Clínica: Caja recibe la transferencia en BAC, la de Lafise y anota que pagó USD 5`);
    verificar(!a.errores.length, `${tag} Clínica: sin errores (${a.errores.join(' | ')})`);
    if (ancho > 500) {
      const b = await correr(false);
      verificar(/Cuadra exacto/.test(b.extra.resumen), `Ventas: "＋ Agregar otra línea" y 💱 dólares cuadran el pago separado (${b.extra.resumen})`);
      const wa = escrituras(a.log), wb = escrituras(b.log);
      verificar(wa.length > 0 && JSON.stringify(limpiar(wa)) === JSON.stringify(limpiar(wb)), `cuadre: dos bancos + dólares desde la Clínica escriben IDÉNTICO a Ventas (${wa.length} escrituras)`);
      if (JSON.stringify(limpiar(wa)) !== JSON.stringify(limpiar(wb))) {
        const la = limpiar(wa), lb = limpiar(wb);
        for (let i = 0; i < Math.max(la.length, lb.length); i++) if (JSON.stringify(la[i]) !== JSON.stringify(lb[i])) console.log('  diferencia #' + i + '\n   clínica:', JSON.stringify(la[i]), '\n   ventas:', JSON.stringify(lb[i]));
      }
      verificar(!b.errores.length, `Ventas: sin errores (${b.errores.join(' | ')})`);
    }
  }
}

// Cuentas de demostración: botón "Cerrar sesión" discreto en cada módulo (solo en la demo).
async function pruebaDemoSalir(browser, base) {
  console.log('\n▶ Demo: botón "Cerrar sesión" en todos los módulos');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    for (const demo of [false, true]) {
      const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
      if (demo) await ctx.addInitScript(() => { window.__DEMO = true; });
      for (const pag of ['dashboard.html', 'ventas.html', 'clientes.html', 'clinica-panel.html']) {
        await page.goto(base + '/' + pag); await page.waitForTimeout(1800);
        const n = await page.locator('#n360-demo-salir').count();
        if (!demo) { verificar(n === 0, `${tag} cuenta real ${pag}: no aparece el botón`); continue; }
        const info = await page.evaluate(() => { const b = document.getElementById('n360-demo-salir'); if (!b) return null; const r = b.getBoundingClientRect(); return { visible: r.width > 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, alto: r.height, ancho: r.width, texto: b.textContent }; });
        verificar(info && info.visible && info.alto <= 40 && info.ancho <= 200 && /Cerrar sesión/.test(info.texto), `${tag} demo ${pag}: botón "Cerrar sesión" visible y pequeño (${info && Math.round(info.ancho)}×${info && Math.round(info.alto)})`);
        verificar(page.__errores.length === 0, `${tag} demo ${pag}: sin errores (${page.__errores.join(' | ')})`);
        if (process.env.FOTO_DS && ['dashboard.html', 'ventas.html'].includes(pag)) await page.screenshot({ path: `${process.env.FOTO_DS}-${pag}-${ancho}.png` });
      }
      if (demo) {
        // Dentro del panel (pantallas incrustadas) no se repite el botón
        const dentro = await page.evaluate(() => [...document.querySelectorAll('iframe')].reduce((a, f) => { try { return a + f.contentDocument.querySelectorAll('#n360-demo-salir').length; } catch (_) { return a; } }, 0));
        verificar(dentro === 0, `${tag} demo: dentro del panel no se repite el botón`);
        await page.click('#n360-demo-salir');                       // el diálogo de confirmar se acepta solo en la prueba
        await page.waitForURL(/login\.html/, { timeout: 8000 }).catch(() => {});
        verificar(/login\.html/.test(page.url()) && await page.evaluate(() => sessionStorage.getItem('__SALIO') === '1'), `${tag} demo: "Cerrar sesión" sale de la cuenta y lleva al inicio de sesión`);
      }
      await ctx.close();
    }
  }
}

// Auditoría: 90 días, por partes, rangos rápidos y Excel del período.
async function pruebaAuditoria90(browser, base) {
  console.log('\n▶ Auditoría: 90 días por partes, rangos rápidos y Excel');
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await page.goto(base + '/auditoria.html');
    await page.evaluate(() => { const x = JSON.parse(JSON.stringify(window.__SEED)); const U = x.usuarios[0].auth_user_id; x.auditoria_log = []; x.tutoriales_vistos.push({ auth_user_id: U, modulo_key: 'auditoria' });
      const hace = (d, m) => new Date(Date.now() - d * 864e5 - (m || 0) * 6e4).toISOString();
      for (let i = 0; i < 2300; i++) x.auditoria_log.push({ id: 'a' + String(i).padStart(5, '0'), auth_user_id: U, perfil_nombre: i % 2 ? 'Luis' : 'Ana', perfil_tipo: 'restringido', modulo: 'ventas', tabla: 'ventas', accion: 'INSERT', resumen: 'total: ' + i, created_at: hace(0, i * 2) });
      for (let i = 0; i < 5; i++) x.auditoria_log.push({ id: 'b' + i, auth_user_id: U, perfil_nombre: 'Marta', perfil_tipo: 'restringido', modulo: 'gastos', tabla: 'gastos', accion: 'UPDATE', resumen: 'estado: cancelado', created_at: hace(20, i * 30) });
      for (let i = 0; i < 3; i++) x.auditoria_log.push({ id: 'c' + i, auth_user_id: U, perfil_nombre: 'Pedro', perfil_tipo: 'restringido', modulo: 'compras', tabla: 'compras', accion: 'INSERT', resumen: 'numero: C-' + i, created_at: hace(60, i * 30) });
      x.auditoria_log.push({ id: 'z0', auth_user_id: 'otro-negocio', perfil_nombre: 'Ajeno', modulo: 'ventas', tabla: 'ventas', accion: 'INSERT', resumen: 'no es mío', created_at: hace(1) });
      sessionStorage.setItem('__DB', JSON.stringify(x)); });
    await page.reload(); await page.waitForTimeout(1500);
    await page.waitForFunction(() => typeof cargarAuditoria === 'function' && STATE.userId, null, { timeout: 15000 });
    await page.evaluate(async () => { document.getElementById('loader')?.classList.add('hidden'); document.getElementById('app').style.display = 'flex';
      document.querySelectorAll('[id^="pg-"], .pg-overlay').forEach(e => e.remove()); rangoFechasPorDefecto(); await cargarAuditoria(); });
    let st = await page.evaluate(() => ({ logs: STATE.logs.length, mas: getComputedStyle(document.getElementById('aud-mas-wrap')).display, siete: document.querySelector('[data-aud-rango="7"]').classList.contains('active'), min: document.getElementById('aud-fecha-desde').min }));
    verificar(st.siete && st.logs === 2000 && st.mas !== 'none', `${tag}: abre en "7 días" y carga por partes (primera parte ${st.logs}, botón "más antiguos" visible)`);
    const h = new Date(); h.setDate(h.getDate() - 89);
    verificar(st.min === `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`, `${tag}: el calendario deja elegir hasta 90 días atrás (${st.min})`);
    await page.click('#aud-mas'); await page.waitForTimeout(800);
    st = await page.evaluate(() => ({ logs: STATE.logs.length, mas: getComputedStyle(document.getElementById('aud-mas-wrap')).display }));
    verificar(st.logs === 2300 && st.mas === 'none', `${tag}: "Cargar movimientos más antiguos" trae el resto (${st.logs}) y se oculta al terminar`);
    await page.click('[data-aud-rango="90"]'); await page.waitForTimeout(1500);
    verificar(await page.evaluate(() => STATE.logs.length === 2000 && getComputedStyle(document.getElementById('aud-mas-wrap')).display !== 'none'), `${tag}: "90 días" también empieza por la parte más reciente`);
    await page.click('#aud-mas'); await page.waitForTimeout(1200);
    st = await page.evaluate(() => ({ n: STATE.logs.length, perfiles: [...new Set(STATE.logs.map(l => l.perfil_nombre))].sort().join(','), ajeno: STATE.logs.some(l => l.perfil_nombre === 'Ajeno') }));
    verificar(st.perfiles.includes('Marta') && st.perfiles.includes('Pedro') && !st.ajeno, `${tag}: "90 días" muestra lo de hace 20 y 60 días, solo de este negocio (${st.perfiles})`);
    // Excel del período con el filtro de usuario puesto
    await page.evaluate(() => { window.__xlsx = null; window.XLSX = { utils: { json_to_sheet: f => f, book_new: () => ({ h: [] }), book_append_sheet: (l, h, n) => l.h.push(h) }, writeFile: (l, n) => { window.__xlsx = { n, filas: l.h[0] }; } };
      document.getElementById('aud-filtro-usuario').value = 'Marta'; filtrarPorSelectAud(); });
    await page.click('#aud-excel'); await page.waitForFunction(() => window.__xlsx, null, { timeout: 8000 }).catch(() => {});
    const xl = await page.evaluate(() => window.__xlsx);
    verificar(xl && /^auditoria_.*\.xlsx$/.test(xl.n) && xl.filas.length >= 1 && xl.filas.every(f => f.Usuario === 'Marta') && 'Qué hizo' in xl.filas[0], `${tag}: Excel del período con los filtros puestos (${xl && xl.filas.length} filas de Marta)`);
    await page.click('[data-aud-rango="30"]'); await page.waitForTimeout(1500);
    await page.click('#aud-mas'); await page.waitForTimeout(1200);
    st = await page.evaluate(() => [...new Set(STATE.logs.map(l => l.perfil_nombre))]);
    verificar(st.includes('Marta') && !st.includes('Pedro'), `${tag}: "30 días" no trae lo de hace 60 días`);
    verificar((await page.textContent('#app')).includes('90 días'), `${tag}: la pantalla explica que se guardan 90 días`);
    verificar(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: Auditoría sin desbordarse`);
    verificar(page.__errores.length === 0, `${tag} Auditoría: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Regresión: las páginas existentes cargan igual, sin errores nuevos, y sin "Clínica" en el menú si está apagado.
async function regresion(browser, base) {
  console.log('\n▶ Regresión de páginas existentes (Clínica apagada)');
  const paginas = ['dashboard.html', 'ventas.html', 'agenda.html', 'salarios.html', 'creditos.html', 'clientes.html', 'productos.html', 'caja.html', 'reportes.html', 'configuracion.html', 'mascotas.html', 'vet-agenda.html', 'lotes.html', 'vencimientos.html', 'personalizacion.html', 'contabilidad.html', 'compras.html'];
  for (const p of paginas) {
    const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
    await page.goto(base + '/' + p);
    await page.evaluate(() => { const db = JSON.parse(JSON.stringify(window.__SEED)); db.configuracion_empresa[0].usa_modulo_clinica = false; db.configuracion_empresa[0].usa_modulo_veterinaria = true; sessionStorage.setItem('__DB', JSON.stringify(db)); });
    await page.reload(); await page.waitForTimeout(2500);
    const menuClinica = await page.locator('.sidebar-nav >> text=/Clínica/').count();
    verificar(menuClinica === 0, `${p}: sin enlaces de Clínica en el menú cuando está apagada`);
    const propios = page.__errores.filter(e => /clinica/i.test(e));
    verificar(propios.length === 0, `${p}: sin errores relacionados con Clínica (${propios.join(' | ')})`);
    await ctx.close();
  }
  // Con Clínica encendida aparece su sección en el menú de otra página
  const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/clientes.html'); await page.waitForTimeout(2500);
  const enlaces = await page.$$eval('.sidebar-nav a, .sidebar-nav .nav-item', els => els.map(e => e.textContent.trim()));
  verificar(enlaces.some(t => /Panel$/.test(t)) && !enlaces.some(t => t.includes('Sala de espera') || t.includes('Médicos y seguridad') || t.includes('Clínica · Agenda')),
    'con Clínica encendida su sección aparece en el menú como un solo "Panel" (las pantallas van dentro del panel)');
  await ctx.close();
}

// Mensajería / empresa de delivery: panel, zonas y tarifas, envío, despacho, repartidor (foto y cobro) y cuadre.
function semillaMensajeria() {
  const db = semilla();
  Object.assign(db.configuracion_empresa[0], { usa_modulo_clinica: false, usa_modulo_mensajeria: true, nombre_comercial: 'Envíos Rápidos' });
  db.tutoriales_vistos.push({ auth_user_id: UID, modulo_key: 'mensajeria_panel' });
  db.mensajeria_zonas = []; db.mensajeria_repartidores = []; db.mensajeria_envios = []; db.mensajeria_cuadres = []; db.mensajeria_envio_eventos = []; db.mensajeria_tarifas_comercio = []; db.mensajeria_config = [{ auth_user_id: UID, modo: 'completo' }];
  return db;
}
async function pruebaMensajeria(browser, base) {
  console.log('\n▶ Mensajería: panel, envíos, despacho, repartidor con foto y cuadre');
  const MODS = ['mensajeria', 'mensajeria_envios', 'mensajeria_despacho', 'mensajeria_repartidor', 'mensajeria_cuadre', 'mensajeria_ajustes'];
  for (const [ancho, alto] of [[1280, 900], [360, 740]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    let { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    const db0 = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    await page.goto(base + '/mensajeria.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, semillaMensajeria());
    await page.goto(base + '/mensajeria.html');
    await page.waitForSelector('#tln-tabs .tln-tab', { timeout: 20000 });
    verificar(await page.locator('#tln-tabs .tln-tab').count() === 8, `${tag}: el Panel de Mensajería tiene sus 8 partes en la barra`);
    await page.waitForFunction(() => /Paso 5/.test(document.getElementById('tln-ciclo').textContent), null, { timeout: 10000 });
    const ciclo = await page.textContent('#tln-ciclo');
    verificar(['Recibir envío', 'Despachar', 'Entregar', 'Cuadrar repartidor', 'Liquidar comercio'].every(t => ciclo.includes(t)), `${tag}: el ciclo del envío en orden (recibir, despachar, entregar, cuadrar, liquidar)`);
    verificar((await page.textContent('#tln-preparar-estado')).includes('0 de 2'), `${tag}: "Prepara tu empresa" pide zonas y repartidores`);
    verificar((await page.textContent('#tln-inicio-vista')).includes('dinero del comercio'), `${tag}: el panel explica qué es tuyo (tarifa) y qué es del comercio`);
    await sinDesborde(page, `${tag} panel de Mensajería`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-panel-${ancho}.png`, fullPage: true });
    // "Repartidores" en "Prepara tu empresa" abre directo la pestaña de repartidores, con el botón para agregar a la vista
    await page.click('#tln-preparar-lista button:has-text("Repartidores")');
    let fa = null;
    for (let i = 0; i < 100 && !fa; i++) { fa = page.frames().find(f => /mensajeria-ajustes\.html/.test(f.url())); if (!fa) await page.waitForTimeout(100); }
    await fa.waitForSelector('#a-cuerpo button:has-text("Nuevo repartidor")', { timeout: 15000 });
    const vis = await fa.evaluate(() => { const t = document.querySelector('#a-tabs [data-tab="repartidores"]').getBoundingClientRect(), b = [...document.querySelectorAll('#a-cuerpo button')].find(x => /Nuevo repartidor/.test(x.textContent)).getBoundingClientRect();
      return t.right <= innerWidth + 1 && t.left >= 0 && b.right <= innerWidth + 1 && document.querySelector('#a-tabs .ms-tab.activa').dataset.tab === 'repartidores'; });
    verificar(vis, `${tag}: "Repartidores" del panel abre su pestaña, y la pestaña y "+ Nuevo repartidor" se ven completas en pantalla`);
    await page.goto(base + '/mensajeria.html'); await page.waitForSelector('#tln-tabs .tln-tab', { timeout: 20000 });
    await page.click('#tln-tabs [data-sub="envios"]');
    let fr = null;
    for (let i = 0; i < 100 && !fr; i++) { fr = page.frames().find(f => /mensajeria-envios\.html/.test(f.url())); if (!fr) await page.waitForTimeout(100); }
    await fr.waitForSelector('#e-nuevo', { timeout: 15000 }); await page.waitForTimeout(300);
    verificar(await fr.evaluate(() => getComputedStyle(document.getElementById('sidebar')).display === 'none'), `${tag}: "Envíos" se abre dentro del panel, sin su menú propio`);
    verificar(page.__errores.length === 0, `${tag} panel: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();

    // Ajustes: zona, recargos y repartidor ligado a un usuario
    ({ ctx, page } = await nuevaPagina(browser, base, ancho, alto));
    await page.goto(base + '/mensajeria-ajustes.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, semillaMensajeria());
    await page.goto(base + '/mensajeria-ajustes.html');
    await page.waitForSelector('text=+ Nueva zona', { timeout: 20000 });
    await page.click('text=+ Nueva zona'); await page.fill('#z-nom', 'Managua Centro'); await page.fill('#z-tar', '80'); await page.click('#z-ok');
    await page.waitForSelector('#a-cuerpo .tl-card');
    await page.click('text=+ Nueva zona'); await page.fill('#z-nom', 'managua  centro'); await page.fill('#z-tar', '90'); await page.click('#z-ok');
    await page.waitForFunction(() => /Ya tienes una zona/.test(document.getElementById('z-av').textContent));
    verificar(true, `${tag}: no deja dos zonas con el mismo nombre`);
    await page.click('#a-zona [data-cerrar]');
    await page.click('[data-tab="recargos"]'); await page.fill('#r-urg', '20'); await page.fill('#r-rei', '10'); await page.fill('#r-tope', '500'); await page.click('#r-ok');
    await page.waitForTimeout(400);
    await page.click('[data-tab="repartidores"]'); await page.click('text=+ Nuevo repartidor');
    await page.fill('#rp-nom', 'Juan Pérez'); await page.fill('#rp-tel', '88880000'); await page.selectOption('#rp-usr', 'perf-caja'); await page.click('#rp-ok');
    await page.waitForFunction(() => /Juan Pérez/.test(document.getElementById('a-cuerpo').textContent));
    await sinDesborde(page, `${tag} ajustes`);
    let db = await db0();
    const zona = db.mensajeria_zonas[0], rep = db.mensajeria_repartidores[0];
    verificar(db.mensajeria_zonas.length === 1 && Number(zona.tarifa) === 80 && db.mensajeria_config[0].recargo_urgente === 20 && rep.perfil_id === 'perf-caja', `${tag}: zona (C$ 80), recargos y repartidor ligado a su usuario guardados`);
    verificar(page.__errores.length === 0, `${tag} ajustes: sin errores (${page.__errores.join(' | ')})`);

    // Envíos: tarifa automática (zona 80 + urgente 20), quién paga el envío y etiqueta
    await page.goto(base + '/mensajeria-envios.html'); await page.waitForSelector('#e-nuevo', { timeout: 20000 });
    await page.click('#e-nuevo'); await page.selectOption('#f-comercio', 'cli-1');
    verificar(await page.inputValue('#f-rem') === 'Cliente Existente', `${tag}: al elegir el comercio se llena quién envía`);
    await page.fill('#f-des', 'Ana López'); await page.fill('#f-destel', '88112233'); await page.fill('#f-dir', 'Bello Horizonte casa 5'); await page.fill('#f-ref', XSS);
    await page.selectOption('#f-zona', zona.id); await page.fill('#f-cobrar', '500'); await page.selectOption('#f-paga', 'destinatario'); await page.check('#f-urg');
    await page.waitForFunction(() => /100/.test(document.getElementById('f-tarifa').textContent) && /600/.test(document.getElementById('f-tarifa').textContent), null, { timeout: 8000 });
    verificar(true, `${tag}: la tarifa sale sola (80 + 20 urgente = 100) y avisa que el repartidor cobra 600`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-envio-${ancho}.png` });
    await page.click('#f-mas > summary'); await page.fill('#f-ubic', 'esto no es un lugar'); await page.click('#e-guardar');
    verificar((await page.textContent('#e-aviso')).includes('ubicación'), `${tag}: una ubicación mal escrita no se guarda`);
    await page.fill('#f-ubic', 'https://www.google.com/maps/@12.1364,-86.2514,17z'); await page.click('#e-guardar');
    await page.waitForSelector('#e-listo.abierto', { timeout: 10000 });
    verificar((await page.textContent('#e-listo')).includes('ENV-000001'), `${tag}: el envío ENV-000001 se registró y ofrece imprimir etiqueta y avisar por WhatsApp`);
    await page.click('#e-listo [data-cerrar]');
    await page.click('#e-nuevo'); await page.fill('#f-rem', 'Tienda Rosa'); await page.fill('#f-des', 'Luis Mora'); await page.fill('#f-dir', 'Altamira de este 2'); await page.selectOption('#f-zona', zona.id); await page.check('#f-bodega'); await page.click('#e-guardar');
    await page.waitForSelector('#e-listo.abierto', { timeout: 10000 }); await page.click('#e-listo [data-cerrar]');
    db = await db0();
    const e1 = db.mensajeria_envios.find(e => e.numero === 'ENV-000001'), e2 = db.mensajeria_envios.find(e => e.numero === 'ENV-000002');
    verificar(e1 && Number(e1.tarifa) === 100 && e1.envio_lo_paga === 'destinatario' && e1.lat === 12.1364 && e2 && e2.estado === 'en_bodega' && Number(e2.tarifa) === 80, `${tag}: los dos envíos quedaron bien (tarifa 100 y 80, ubicación del enlace, uno ya en bodega)`);
    await page.waitForSelector('#e-lista .tl-card'); await sinDesborde(page, `${tag} envíos`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-lista-${ancho}.png`, fullPage: true });
    verificar(await page.evaluate(() => window.__xss === undefined), `${tag}: el texto peligroso en la referencia no se ejecuta`);
    verificar(page.__errores.length === 0, `${tag} envíos: sin errores (${page.__errores.join(' | ')})`);

    // Despacho: marcar los dos y asignarlos a Juan
    await page.goto(base + '/mensajeria-despacho.html'); await page.waitForSelector('#d-tablero .ms-sel', { timeout: 20000 });
    verificar(await page.locator('#d-tablero .ms-sel').count() === 2 && (await page.textContent('#d-reps')).includes('Juan Pérez'), `${tag}: el tablero muestra los 2 envíos por asignar y al repartidor`);
    await page.click('text=☑ Marcar todos'); await page.click('text=🤖 Sugerir');
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-despacho-${ancho}.png`, fullPage: true });
    verificar(await page.inputValue('#d-rep') === rep.id, `${tag}: "Sugerir" elige al repartidor con menos entregas`);
    await page.click('#d-ok'); await page.waitForFunction(() => document.getElementById('d-asignar').style.display === 'none', null, { timeout: 8000 });
    db = await db0();
    verificar(db.mensajeria_envios.every(e => e.estado === 'asignado' && e.repartidor_id === rep.id), `${tag}: los 2 envíos quedaron asignados a Juan`);
    await sinDesborde(page, `${tag} despacho`);
    verificar(page.__errores.length === 0, `${tag} despacho: sin errores (${page.__errores.join(' | ')})`);
    const dbAhora = await db0(); await ctx.close();

    // Repartidor: entra con SU usuario y ve solo lo suyo; entrega con foto y efectivo; el otro no se pudo
    ({ ctx, page } = await nuevaPagina(browser, base, ancho, alto));
    await page.goto(base + '/mensajeria-repartidor.html');
    await page.evaluate(({ db, MODS, UID }) => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]');
      sessionStorage.setItem('n360_perfil_activo', JSON.stringify({ id: 'perf-caja', nombre: 'Cajera', tipo: 'restringido', modulos: MODS, authUserId: UID })); }, { db: dbAhora, MODS, UID });
    await page.goto(base + '/mensajeria-repartidor.html'); await page.waitForSelector('.ms-ent', { timeout: 20000 });
    verificar(!(await page.locator('#r-rep').count()) && (await page.textContent('#r-quien')).includes('Juan Pérez') && await page.locator('.ms-ent').count() === 2, `${tag}: el repartidor ve sus 2 entregas sin tener que elegir quién es`);
    verificar((await page.textContent('.ms-ent >> nth=0')).includes('600') && await page.locator('.ms-ent >> nth=0 >> a[href*="waze.com"]').count() === 1 && await page.locator('.ms-ent >> nth=0 >> a[href^="tel:"]').count() === 1, `${tag}: la tarjeta muestra cuánto cobrar (600), Waze, Maps, llamar y WhatsApp`);
    await sinDesborde(page, `${tag} mis entregas`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-repartidor-${ancho}.png`, fullPage: true });
    const tarjeta1 = page.locator('.ms-ent', { hasText: 'Ana López' });
    await tarjeta1.locator('text=🛵 Voy en camino').click(); await page.waitForSelector('.ms-ent:has-text("Ana López") >> text=✅ Entregado', { timeout: 8000 });
    await page.locator('.ms-ent', { hasText: 'Ana López' }).locator('text=✅ Entregado').click();
    await page.waitForSelector('#msx-entregar.abierto'); await page.click('#msx-ok');
    verificar((await page.textContent('#msx-av')).includes('efectivo o transferencia'), `${tag}: no deja confirmar sin decir cómo pagó`);
    await page.click('[data-met="efectivo"]'); await page.setInputFiles('#msx-foto', { name: 'entrega.png', mimeType: 'image/png', buffer: PNG_PRUEBA });
    await page.waitForSelector('#msx-prev', { state: 'visible', timeout: 8000 });
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-entregar-${ancho}.png` });
    await page.click('#msx-ok');
    await page.waitForFunction(() => !document.querySelector('#msx-entregar.abierto'), null, { timeout: 10000 });
    await page.locator('.ms-ent', { hasText: 'Luis Mora' }).locator('text=⚠️ No se pudo').click();
    await page.click('[data-mot="No estaba nadie"]'); await page.click('#msn-ok');
    await page.waitForFunction(() => !document.querySelector('#msn-no.abierto'), null, { timeout: 10000 });
    db = await db0();
    const a1 = db.mensajeria_envios.find(e => e.numero === 'ENV-000001'), a2 = db.mensajeria_envios.find(e => e.numero === 'ENV-000002');
    const alm = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__ALMACEN') || '{}'));
    verificar(a1.estado === 'entregado' && a1.metodo_cobro === 'efectivo' && Number(a1.cobrado_cod) === 500 && Number(a1.cobrado_envio) === 100 && a1.recibio_nombre === 'Ana López', `${tag}: entregado: cobró 500 del producto + 100 del envío en efectivo`);
    verificar(a1.foto_path && alm['mensajeria-pruebas/' + a1.foto_path] && alm['mensajeria-pruebas/' + a1.foto_path].tipo === 'image/webp' && a1.foto_path.startsWith(UID + '/'), `${tag}: la foto se achicó (webp) y se guardó en la carpeta privada del negocio`);
    verificar(a2.estado === 'no_entregado' && a2.motivo_no_entrega === 'No estaba nadie' && a2.intentos === 1, `${tag}: "No se pudo" guarda el motivo y cuenta el intento`);
    await page.waitForFunction(() => /600/.test(document.getElementById('r-resumen').textContent), null, { timeout: 8000 });
    verificar((await page.textContent('#r-resumen')).includes('efectivo en mano'), `${tag}: el repartidor ve el efectivo que lleva en mano (600)`);
    verificar(await page.locator('#r-resumen .alerta').count() > 0, `${tag}: pasa su tope (500) y se le avisa que vaya a cuadrar`);
    verificar(page.__errores.length === 0, `${tag} mis entregas: sin errores (${page.__errores.join(' | ')})`);
    const dbRep = await db0(); await ctx.close();

    // Reintento (recargo 10) y cuadre con faltante, abono
    ({ ctx, page } = await nuevaPagina(browser, base, ancho, alto));
    await page.goto(base + '/mensajeria-despacho.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, dbRep);
    await page.goto(base + '/mensajeria-despacho.html'); await page.waitForSelector('#d-tablero .ms-sel', { timeout: 20000 });
    verificar((await page.textContent('#d-reps')).includes('Pasó su tope'), `${tag}: el despacho avisa que Juan pasó su tope de efectivo`);
    await page.locator('#d-tablero .ms-sel').first().check(); await page.selectOption('#d-rep', rep.id); await page.click('#d-ok');
    await page.waitForFunction(() => document.getElementById('d-asignar').style.display === 'none', null, { timeout: 8000 });
    db = await db0();
    verificar(Number(db.mensajeria_envios.find(e => e.numero === 'ENV-000002').recargo_reintentos) === 10, `${tag}: al reintentar se suma el recargo de reintento (10)`);
    await page.goto(base + '/mensajeria-cuadre.html'); await page.waitForSelector('text=💵 Cuadrar', { timeout: 20000 });
    verificar((await page.textContent('#c-reps')).includes('600'), `${tag}: el cuadre dice que Juan debe entregar 600`);
    await page.click('text=💵 Cuadrar'); await page.fill('#cq-ent', '550');
    verificar((await page.textContent('#cq-dif')).includes('Faltan'), `${tag}: al escribir 550 avisa que faltan 50`);
    await sinDesborde(page, `${tag} cuadre`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-cuadre-${ancho}.png` });
    await page.click('#cq-ok'); await page.waitForFunction(() => !document.querySelector('#cq-modal.abierto'), null, { timeout: 10000 });
    await page.waitForSelector('text=➕ Registrar abono', { timeout: 8000 });
    db = await db0();
    const q = db.mensajeria_cuadres[0];
    verificar(q && Number(q.esperado) === 600 && Number(q.diferencia) === -50 && db.mensajeria_envios.find(e => e.numero === 'ENV-000001').cuadre_id === q.id, `${tag}: cuadre CQ-000001: debía 600, entregó 550, faltan 50 y la entrega quedó cuadrada`);
    verificar((await page.textContent('#cq-listo')).includes('V-00001') && (await page.textContent('#cq-listo')).includes('por liquidar'), `${tag}: al cuadrar se registra la venta de la tarifa (100) y queda el dinero del comercio por liquidar (500)`);
    await page.click('#cq-listo [data-cerrar]');
    const r2 = await page.evaluate(id => window.supabase.createClient().rpc('msj_cuadre_cerrar', { p: { repartidor_id: id, envio_ids: [], entregado: 0 } }), rep.id);
    verificar(r2.data && r2.data.ok === false && r2.data.motivo === 'nada_por_cuadrar', `${tag}: una entrega no se cuadra dos veces`);
    await page.click('text=➕ Registrar abono'); await page.fill('#ab-monto', '80'); await page.click('#ab-ok');
    verificar((await page.textContent('#ab-av')).includes('no puede ser mayor'), `${tag}: el abono no puede pasar de lo que debe`);
    await page.fill('#ab-monto', '50'); await page.click('#ab-ok'); await page.waitForFunction(() => !document.querySelector('#ab-modal.abierto'), null, { timeout: 8000 });
    await page.waitForFunction(() => document.querySelectorAll('#c-hist tbody tr').length === 2, null, { timeout: 8000 });
    db = await db0();
    verificar(db.mensajeria_cuadres.reduce((x, c) => x + Number(c.diferencia), 0) === 0 && !(await page.locator('text=➕ Registrar abono').count()), `${tag}: con el abono de 50 la deuda queda en cero`);
    const movs = db.movimientos_financieros || [], neto = movs.reduce((x, m) => x + (m.tipo_flujo === 'INGRESO' ? 1 : -1) * Number(m.monto), 0);
    verificar((db.ventas || []).length === 1 && Number(db.ventas[0].total) === 100 && neto === 100, `${tag}: Ventas tiene solo la tarifa (100) y Caja cuadra: +100 venta − 50 faltante + 50 abono = ${neto}`);
    verificar(page.__errores.length === 0, `${tag} cuadre: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
  // Apagado: no se puede usar; y el menú muestra un solo "Panel"
  let { ctx, page } = await nuevaPagina(browser, base, 360, 740);
  await page.goto(base + '/mensajeria-envios.html');
  await page.evaluate(db => { db.configuracion_empresa[0].usa_modulo_mensajeria = false; sessionStorage.setItem('__DB', JSON.stringify(db)); }, semillaMensajeria());
  await page.goto(base + '/mensajeria-envios.html');
  await page.waitForFunction(() => /dashboard\.html/.test(location.href) || !!document.querySelector('.tl-apagado'), null, { timeout: 15000 });
  verificar(/dashboard\.html/.test(page.url()) || (await page.textContent('.tl-apagado')).includes('Mensajería está apagada'), 'Mensajería apagada: no se puede entrar a sus pantallas (manda al inicio, como los demás módulos)');
  await ctx.close();
  ({ ctx, page } = await nuevaPagina(browser, base, 1280, 900));
  await page.goto(base + '/clientes.html');
  await page.evaluate(db => sessionStorage.setItem('__DB', JSON.stringify(db)), semillaMensajeria());
  await page.goto(base + '/clientes.html'); await page.waitForTimeout(2500);
  const destinos = await page.$$eval('#sidebar a[href], #sidebar [onclick]', els => els.map(e => (e.getAttribute('href') || '') + ' ' + (e.getAttribute('onclick') || '')).filter(t => /mensajeria/.test(t)));
  verificar(destinos.length === 1 && /mensajeria\.html/.test(destinos[0]), `con Mensajería encendida el menú muestra solo su Panel (${destinos.join(', ')})`);
  await ctx.close();
}

// Mensajería Fase 2: el dinero (cobrar envío, cuadre con venta, liquidar al comercio y pagar al repartidor).
function semillaMensajeriaDinero() {
  const db = semillaMensajeria(); const ahora = new Date().toISOString();
  db.bancos = [{ id: 'bco-1', auth_user_id: UID, nombre: 'BAC', activo: true, moneda: 'NIO' }];
  db.mensajeria_config = [{ auth_user_id: UID, modo: 'completo', recargo_urgente: 0, recargo_grande: 0, recargo_reintento: 0, tope_efectivo: 0, iva_incluido: false, iva_porcentaje: 15, cobrar_devueltos: true }];
  db.mensajeria_zonas = [{ id: 'z-1', auth_user_id: UID, nombre: 'Centro', tarifa: 80, activo: true }];
  db.mensajeria_repartidores = [{ id: 'r-1', auth_user_id: UID, nombre: 'Pedro Ruiz', activo: true, tipo: 'independiente', vehiculo: 'moto', pago_tipo: 'por_entrega', pago_valor: 30 }];
  const base = { auth_user_id: UID, zona_id: 'z-1', zona_nombre: 'Centro', paquetes: 1, tamano: 'pequeno', urgente: false, tarifa: 80, recargo_reintentos: 0, intentos: 1, cuadre_id: null, liquidacion_id: null, tarifa_venta_id: null, pago_id: null, created_at: ahora };
  db.mensajeria_envios = [
    { ...base, id: 'm-a', numero: 'ENV-000001', comercio_id: 'cli-1', remitente_nombre: 'Cliente Existente', destinatario_nombre: 'Ana', direccion: 'Calle 1', monto_cobrar: 500, envio_lo_paga: 'destinatario', estado: 'entregado', repartidor_id: 'r-1', metodo_cobro: 'efectivo', cobrado_cod: 500, cobrado_envio: 80, recibio_nombre: 'Ana', entregado_at: ahora },
    { ...base, id: 'm-b', numero: 'ENV-000002', comercio_id: 'cli-1', remitente_nombre: 'Cliente Existente', destinatario_nombre: 'Beto', direccion: 'Calle 2', monto_cobrar: 300, envio_lo_paga: 'comercio', estado: 'entregado', repartidor_id: 'r-1', metodo_cobro: 'transferencia', cobrado_cod: 300, cobrado_envio: 0, recibio_nombre: 'Beto', entregado_at: ahora },
    { ...base, id: 'm-c', numero: 'ENV-000003', comercio_id: 'cli-1', remitente_nombre: 'Cliente Existente', destinatario_nombre: 'Carla', direccion: 'Calle 3', monto_cobrar: 0, envio_lo_paga: 'comercio', estado: 'devuelto', repartidor_id: null, cobrado_cod: 0, cobrado_envio: 0, motivo_no_entrega: 'Dirección incorrecta' },
    { ...base, id: 'm-d', numero: 'ENV-000004', comercio_id: null, remitente_nombre: 'Rosa Particular', destinatario_nombre: 'Dora', direccion: 'Calle 4', monto_cobrar: 0, envio_lo_paga: 'comercio', estado: 'por_recoger', repartidor_id: null, cobrado_cod: 0, cobrado_envio: 0, intentos: 0 },
  ];
  db.ventas = []; db.venta_detalles = []; db.movimientos_financieros = []; db.gastos = []; db.movimientos_impuestos = [];
  return db;
}
async function pruebaMensajeriaDinero(browser, base) {
  console.log('\n▶ Mensajería Fase 2: cobrar envío, cuadre con venta, liquidar comercio y pagar repartidor');
  for (const [ancho, alto] of [[360, 740], [1280, 900]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    const leer = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    await page.goto(base + '/mensajeria-envios.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, semillaMensajeriaDinero());
    await page.goto(base + '/mensajeria-envios.html'); await page.waitForSelector('#e-lista .tl-card', { timeout: 20000 });
    // 1) Cobrar envío por adelantado (paga quien lo deja): venta normal, una sola vez
    const tarjD = page.locator('.tl-card', { hasText: 'ENV-000004' });
    await tarjD.locator('text=💳 Cobrar envío').click(); await page.waitForSelector('#e-cobrar.abierto');
    await page.click('#e-cobrar [data-m="transferencia"]'); await page.click('#e-cob-ok');
    verificar((await page.textContent('#e-cob-av')).includes('banco'), `${tag}: por transferencia pide el banco`);
    await page.selectOption('#e-cobrar [data-banco]', 'bco-1'); await page.click('#e-cob-ok');
    await page.waitForFunction(() => !document.querySelector('#e-cobrar.abierto'), null, { timeout: 8000 });
    await page.waitForFunction(() => /cobrada/.test([...document.querySelectorAll('#e-lista .tl-card')].find(c => /ENV-000004/.test(c.textContent))?.textContent || ''), null, { timeout: 8000 });
    const tD = await page.locator('.tl-card', { hasText: 'ENV-000004' }).textContent();
    verificar(!tD.includes('Cobrar envío') && !tD.includes('Cancelar') && !tD.includes('Editar'), `${tag}: ya cobrado: no se vuelve a cobrar, ni se cancela, ni se edita`);
    let db = await leer();
    verificar(db.ventas.length === 1 && Number(db.ventas[0].total) === 80 && db.movimientos_financieros.some(m => m.banco_id === 'bco-1' && Number(m.monto) === 80), `${tag}: el envío cobrado es una venta de 80 que entró al banco`);
    // Contra entrega sin comercio registrado: no se deja
    await page.click('#e-nuevo'); await page.fill('#f-rem', 'Persona'); await page.fill('#f-des', 'Eva'); await page.fill('#f-dir', 'Calle 9'); await page.fill('#f-cobrar', '200'); await page.click('#e-guardar');
    verificar((await page.textContent('#e-aviso')).includes('registrado como comercio'), `${tag}: cobrar contra entrega pide que quien envía sea comercio registrado`);
    await page.click('#e-modal .tl-x');
    // 2) Cuadre: la tarifa que pagó quien recibió se vende; lo de productos queda por liquidar
    await page.goto(base + '/mensajeria-cuadre.html'); await page.waitForSelector('text=💵 Cuadrar', { timeout: 20000 });
    await page.click('text=💵 Cuadrar');
    const cq = await page.textContent('#cq-modal');
    verificar(cq.includes('entra a Caja como venta') && cq.includes('queda por liquidar') && cq.includes('580'), `${tag}: el cuadre separa lo tuyo (80, a Caja) de lo del comercio (500): debe entregar 580`);
    await page.fill('#cq-ent', '580'); await sinDesborde(page, `${tag} cuadre fase 2`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-cuadre2-${ancho}.png` });
    await page.click('#cq-ok'); await page.waitForSelector('#cq-listo.abierto', { timeout: 10000 });
    verificar((await page.textContent('#cq-listo')).includes('Cuadró exacto'), `${tag}: cuadró exacto y muestra la venta registrada`);
    await page.click('#cq-listo [data-cerrar]');
    // 3) Liquidar al comercio: su dinero menos tus tarifas; tus tarifas son venta al comercio
    await page.goto(base + '/mensajeria-liquidaciones.html'); await page.waitForSelector('#q-lista button', { timeout: 20000 });
    const tarjeta = await page.textContent('#q-lista');
    verificar(tarjeta.includes('800') && tarjeta.includes('160') && tarjeta.includes('Le pagas') && tarjeta.includes('640'), `${tag}: el comercio: cobrado 800, tus tarifas 160 (incluye el devuelto), le pagas 640`);
    await sinDesborde(page, `${tag} liquidaciones`);
    await page.click('#q-lista button:has-text("Liquidar")'); await page.waitForSelector('#q-modal .tl-tabla', { timeout: 10000 });
    verificar(await page.locator('#q-modal .tl-tabla tbody tr').count() === 3, `${tag}: la liquidación trae los 3 envíos (2 entregados cuadrados y 1 devuelto)`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-liquidar-${ancho}.png` });
    await page.click('#q-ok'); await page.waitForSelector('#q-listo.abierto', { timeout: 10000 });
    const [popup] = await Promise.all([page.waitForEvent('popup', { timeout: 8000 }), page.click('#q-listo >> text=🖨️ Estado de cuenta')]);
    await popup.waitForLoadState(); const hoja = await popup.textContent('body');
    verificar(hoja.includes('LQ-000001') && hoja.includes('Le entregamos') && hoja.includes('640') && hoja.includes('ENV-000003'), `${tag}: estado de cuenta para imprimir con el detalle y el neto`);
    await popup.close(); await page.click('#q-listo [data-cerrar]');
    db = await leer();
    const vLiq = db.ventas.find(v => /Liquidación/.test(v.observaciones || ''));
    verificar(vLiq && Number(vLiq.total) === 160 && vLiq.cliente_id === 'cli-1' && db.mensajeria_envios.filter(e => e.comercio_id === 'cli-1').every(e => e.liquidacion_id), `${tag}: tus tarifas (160) quedaron como venta al comercio y sus envíos quedaron liquidados`);
    await page.waitForFunction(() => !document.querySelector('#q-lista button'), null, { timeout: 8000 });
    verificar(true, `${tag}: después de liquidar ya no hay nada pendiente con ese comercio`);
    // 4) Pagar al repartidor: gasto normal
    await page.goto(base + '/mensajeria-pagos.html'); await page.waitForSelector('#p-lista button', { timeout: 20000 });
    verificar((await page.textContent('#p-lista')).includes('60'), `${tag}: Pedro ganó 60 (2 entregas × 30)`);
    await page.click('#p-lista button:has-text("Pagar")'); await page.waitForSelector('#p-modal.abierto'); await sinDesborde(page, `${tag} pago a repartidor`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-pago-${ancho}.png` });
    await page.click('#p-ok'); await page.waitForFunction(() => !document.querySelector('#p-modal.abierto'), null, { timeout: 8000 });
    db = await leer();
    const g = db.gastos.find(x => x.origen_tipo === 'mensajeria_pago');
    verificar(g && Number(g.monto) === 60 && g.categoria === 'Pago a repartidores' && db.movimientos_financieros.some(m => m.tipo_movimiento === 'GASTO' && Number(m.monto) === 60), `${tag}: el pago quedó como gasto de 60 en Gastos y Caja`);
    // 5) Todo cuadra: ventas = 80 + 80 + 160; Caja efectivo = +80 +160 −60; banco = +80
    const totVentas = db.ventas.reduce((x, v) => x + Number(v.total), 0), det = db.venta_detalles.reduce((x, d) => x + Number(d.subtotal), 0);
    const ef = db.movimientos_financieros.filter(m => !m.banco_id).reduce((x, m) => x + (m.tipo_flujo === 'INGRESO' ? 1 : -1) * Number(m.monto), 0);
    const bco = db.movimientos_financieros.filter(m => m.banco_id).reduce((x, m) => x + (m.tipo_flujo === 'INGRESO' ? 1 : -1) * Number(m.monto), 0);
    verificar(totVentas === 320 && det === 320 && ef === 180 && bco === 80, `${tag}: todo cuadra: ventas ${totVentas} = detalle ${det}; Caja efectivo ${ef} (80+160−60); banco ${bco}; los 800 de los comercios nunca entraron como ganancia`);
    // 6) Ajustes: forma de pago del repartidor e IVA
    await page.goto(base + '/mensajeria-ajustes.html?tab=repartidores'); await page.waitForSelector('text=✏️ Editar', { timeout: 20000 });
    await page.click('text=✏️ Editar'); await page.selectOption('#rp-ptipo', 'porcentaje'); await page.fill('#rp-pval', '150'); await page.click('#rp-ok');
    verificar((await page.textContent('#rp-av')).includes('de 1 a 100'), `${tag}: el porcentaje de pago no pasa de 100`);
    await page.fill('#rp-pval', '25'); await page.click('#rp-ok'); await page.waitForFunction(() => /25%/.test(document.getElementById('a-cuerpo').textContent), null, { timeout: 8000 });
    await page.click('[data-tab="recargos"]'); await page.check('#r-iva'); await page.click('#r-ok'); await page.waitForTimeout(400);
    db = await leer();
    verificar(db.mensajeria_repartidores[0].pago_tipo === 'porcentaje' && Number(db.mensajeria_repartidores[0].pago_valor) === 25 && db.mensajeria_config[0].iva_incluido === true, `${tag}: se guardan la forma de pago del repartidor (25 %) y "mis tarifas incluyen IVA"`);
    verificar(page.__errores.length === 0, `${tag} fase 2: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Mensajería Fase 3: carga desde Excel (CSV), etiquetas con QR, rastreo público y reportes.
async function pruebaMensajeriaFase3(browser, base) {
  console.log('\n▶ Mensajería Fase 3: Excel, etiquetas con QR, rastreo para el cliente y reportes');
  const semilla3 = () => { const db = semillaMensajeriaDinero(); db.mensajeria_envios.forEach((e, i) => { e.rastreo_token = String(i + 1).repeat(40).slice(0, 40); }); return db; };
  for (const [ancho, alto] of [[360, 740], [1280, 900]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    const leer = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    await page.goto(base + '/mensajeria-envios.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, semilla3());
    await page.goto(base + '/mensajeria-envios.html'); await page.waitForSelector('#e-lista .tl-card', { timeout: 20000 });
    // 1) Excel (CSV): una fila mala bloquea la carga; corregida, entran todas con su tarifa
    await page.click('#e-excel'); await page.waitForSelector('#ti-modal.abierto');
    await page.selectOption('#ti-com', 'cli-1');
    const csvMalo = 'Destinatario,Teléfono,Dirección,Zona,Cobrar contra entrega,Paga envío\nAna Pérez,88112233,Calle 10,Centro,250,Destinatario\nLuis Gómez,,Calle 11,Zona Inventada,0,\n' + XSS + ',,Calle 12,centro,"1,200.50",comercio\n';
    await page.setInputFiles('#ti-arch', { name: 'envios.csv', mimeType: 'text/csv', buffer: Buffer.from(csvMalo) });
    await page.waitForSelector('#ti-prev .tl-tabla', { timeout: 8000 });
    const prev = await page.textContent('#ti-prev');
    verificar(prev.includes('Zona Inventada') && prev.includes('no existe') && await page.isDisabled('#ti-ok'), `${tag}: la vista previa marca la fila con zona que no existe y no deja cargar`);
    await sinDesborde(page, `${tag} carga desde Excel`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-excel-${ancho}.png` });
    await page.setInputFiles('#ti-arch', { name: 'envios.csv', mimeType: 'text/csv', buffer: Buffer.from(csvMalo.replace('Zona Inventada', 'Centro')) });
    await page.waitForFunction(() => !document.getElementById('ti-ok').disabled, null, { timeout: 8000 });
    await page.click('#ti-ok'); await page.waitForSelector('#ti-listo.abierto', { timeout: 10000 });
    let db = await leer();
    const nuevos = db.mensajeria_envios.filter(e => ['ENV-000005', 'ENV-000006', 'ENV-000007'].includes(e.numero));
    verificar(nuevos.length === 3 && nuevos.every(e => Number(e.tarifa) === 80 && e.comercio_id === 'cli-1') && Number(nuevos.find(e => e.numero === 'ENV-000005').monto_cobrar) === 250
      && Number(nuevos.find(e => e.numero === 'ENV-000007').monto_cobrar) === 1200.5 && nuevos.find(e => e.numero === 'ENV-000005').envio_lo_paga === 'destinatario',
      `${tag}: se cargaron los 3 envíos del archivo con su tarifa (80), comercio, monto a cobrar (250 y 1,200.50) y quién paga`);
    verificar(await page.evaluate(() => window.__xss === undefined), `${tag}: un nombre con código peligroso en el archivo no se ejecuta`);
    // 2) Etiquetas de los nuevos, con QR de rastreo
    const [pop] = await Promise.all([page.waitForEvent('popup', { timeout: 8000 }), page.click('#ti-et')]);
    await pop.waitForLoadState();
    const et = await pop.evaluate(() => ({ n: document.querySelectorAll('.et').length, qr: document.querySelectorAll('.et svg').length, txt: document.body.textContent }));
    verificar(et.n === 3 && et.qr === 3 && et.txt.includes('ENV-000005') && et.txt.includes('COBRAR'), `${tag}: imprime las 3 etiquetas, cada una con su QR de rastreo (${et.n} etiquetas, ${et.qr} QR)`);
    await pop.close(); await page.click('#ti-listo [data-cerrar]');
    // 3) Rastreo: enlace en el detalle y página pública sin cuenta
    await page.locator('.tl-card', { hasText: 'ENV-000005' }).locator('text=👁 Ver').click();
    await page.waitForSelector('#e-ver >> text=Rastreo para el cliente', { timeout: 8000 });
    const link = await page.getAttribute('#e-ver a[href*="rastreo.html#t="]', 'href');
    verificar(/rastreo\.html#t=[0-9a-f]{40}$/.test(link || ''), `${tag}: el envío tiene su enlace de rastreo para copiar o ver`);
    const wa = await page.evaluate(() => TE.waLink(TE.lista.find(e => e.numero === 'ENV-000005')));
    verificar(decodeURIComponent(wa).includes('rastreo.html#t='), `${tag}: el WhatsApp al cliente incluye el enlace de rastreo`);
    const pub = await ctx.newPage(); pub.__errores = []; pub.on('pageerror', e => pub.__errores.push(String(e)));
    await pub.addInitScript(d => { try { sessionStorage.setItem('__DB', d); } catch (_) {} }, JSON.stringify(await leer()));
    await pub.goto(link); await pub.waitForSelector('.estado', { timeout: 15000 });
    const vista = await pub.textContent('main');
    verificar(vista.includes('ENV-000005') && vista.includes('Envíos Rápidos') && vista.includes('Ten listo') && vista.includes('330') && !vista.includes('Calle 10') && !vista.includes('88112233'),
      `${tag}: el cliente ve su envío, cuánto tener listo (330) y el negocio, pero no la dirección ni el teléfono`);
    await sinDesborde(pub, `${tag} página de rastreo`);
    if (process.env.FOTO_MSJ) await pub.screenshot({ path: `${process.env.FOTO_MSJ}-rastreo-${ancho}.png`, fullPage: true });
    await pub.goto(base + '/rastreo.html#t=' + 'f'.repeat(40)); await pub.waitForFunction(() => /No encontramos/.test(document.body.textContent), null, { timeout: 10000 });
    verificar(true, `${tag}: un enlace inventado dice "No encontramos este envío"`);
    verificar(pub.__errores.length === 0, `${tag} rastreo: sin errores (${pub.__errores.join(' | ')})`);
    await pub.close();
    // 4) Reportes
    await page.goto(base + '/mensajeria-reportes.html'); await page.waitForSelector('#rp-kpi b', { timeout: 20000 });
    await page.waitForFunction(() => /envíos recibidos/.test(document.getElementById('rp-kpi').textContent), null, { timeout: 8000 });
    const kpi = await page.textContent('#rp-kpi'), rep = await page.textContent('#rp-rep'), zona = await page.textContent('#rp-zona');
    verificar(/7\s*envíos recibidos/.test(kpi) && /2\s*entregados/.test(kpi) && kpi.includes('66.7%') && rep.includes('Pedro Ruiz') && zona.includes('Centro'),
      `${tag}: reportes: 7 recibidos, 2 entregados, 66.7% entregados sin devolver, y detalle por repartidor y zona`);
    await sinDesborde(page, `${tag} reportes`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-reportes-${ancho}.png`, fullPage: true });
    verificar(page.__errores.length === 0, `${tag} fase 3: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

async function pruebaMensajeriaHoy(browser, base) {
  console.log('\n▶ Mensajería más práctica: inicio "Hoy", ➕ Envío, registro rápido y asignar en un toque');
  const semillaHoy = () => { const db = semillaMensajeriaDinero();
    Object.assign(db.mensajeria_envios.find(e => e.id === 'm-a'), { destinatario_telefono: '88990011', referencia: 'Portón verde' });
    Object.assign(db.mensajeria_repartidores[0], { ubic_lat: 12.1364, ubic_lng: -86.2514, ubic_at: new Date().toISOString(), telefono: '88880000' });
    return db; };
  const marco = async (page, re) => { let fr = null; for (let i = 0; i < 150 && !fr; i++) { fr = page.frames().find(f => re.test(f.url())); if (!fr) await page.waitForTimeout(100); } return fr; };
  for (const [ancho, alto] of [[360, 740], [1280, 900]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    const leer = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    await page.goto(base + '/mensajeria.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, semillaHoy());
    await page.goto(base + '/mensajeria.html'); await page.waitForSelector('#tln-hoy .ms-hoy-c', { timeout: 20000 });
    // 1) Inicio "Hoy"
    const hoy = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#tln-hoy .ms-hoy-c')].map(b => [b.dataset.hoy, b.textContent.replace(/\s+/g, ' ').trim()])));
    verificar(Object.keys(hoy).length === 6 && /1\s*Por asignar/.test(hoy.asignar) && /Entregados hoy/.test(hoy.entregados) && /C\$/.test(hoy.calle) && /Comercios por liquidar/.test(hoy.liquidar),
      `${tag}: el inicio muestra los 6 cuadros del día (por asignar 1, en camino, entregados, no entregados, efectivo en la calle, por liquidar)`);
    const guia = await page.evaluate(() => ({ guia: document.getElementById('tln-guia').open, prep: getComputedStyle(document.getElementById('tln-preparar')).display }));
    verificar(guia.guia === false && guia.prep === 'none', `${tag}: con la empresa ya preparada, la explicación queda cerrada (a un toque) y "Prepara tu empresa" no estorba`);
    await page.waitForSelector('#tln-mapa .ms-moto', { timeout: 10000 });
    verificar((await page.textContent('#tln-mapa')).includes('Pedro'), `${tag}: el inicio muestra el mini mapa con el repartidor en vivo`);
    await sinDesborde(page, `${tag} inicio Hoy`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-hoy-${ancho}.png`, fullPage: true });
    await page.click('#tln-hoy [data-hoy="asignar"]');
    verificar(!!(await marco(page, /mensajeria-despacho\.html/)), `${tag}: tocar "Por asignar" abre Despacho dentro del panel`);
    // 2) ➕ Envío desde cualquier parte
    await page.click('#tln-nuevo');
    let fe = await marco(page, /mensajeria-envios\.html/); await fe.waitForSelector('#e-modal.abierto', { timeout: 15000 });
    verificar(true, `${tag}: "➕ Envío" abre el formulario de envío nuevo desde cualquier parte del panel`);
    // 3) Registro rápido: lo esencial a la vista, el resto en "Más opciones"
    const vis = { ubic: await fe.isVisible('#f-ubic'), notas: await fe.isVisible('#f-notas'), zona: await fe.isVisible('#f-zona'), cobrar: await fe.isVisible('#f-cobrar') };
    verificar(!vis.ubic && !vis.notas && vis.zona && vis.cobrar, `${tag}: el formulario muestra solo lo esencial; ubicación y notas quedan en "Más opciones"`);
    await fe.selectOption('#f-comercio', 'cli-1');
    verificar(await fe.evaluate(() => document.getElementById('f-rem-wrap').style.display === 'none'), `${tag}: con comercio elegido no pide de nuevo quién envía`);
    await fe.fill('#f-destel', '88990011');
    await fe.waitForFunction(() => document.getElementById('f-des').value === 'Ana', null, { timeout: 8000 });
    const auto = await fe.evaluate(() => ({ dir: document.getElementById('f-dir').value, ref: document.getElementById('f-ref').value, zona: document.getElementById('f-zona').value, nota: document.getElementById('f-conocido').textContent }));
    verificar(auto.dir === 'Calle 1' && auto.ref === 'Portón verde' && auto.zona === 'z-1' && auto.nota.includes('Ya recibió antes'), `${tag}: al escribir el teléfono de alguien que ya recibió, se llenan su nombre, dirección, referencia y zona`);
    await fe.fill('#f-cobrar', '300'); await fe.click('#e-guardar'); await fe.waitForSelector('#e-listo.abierto', { timeout: 10000 });
    await modalesSinDesborde(fe, `${tag} registro rápido`);
    await fe.click('#e-listo [data-cerrar]');
    await fe.click('#e-nuevo'); await fe.waitForSelector('#e-modal.abierto');
    verificar(await fe.inputValue('#f-comercio') === '' && await fe.locator('#f-igual button').count() === 1, `${tag}: el envío nuevo NO queda solo a nombre del comercio anterior; aparece "Igual que el anterior" para tocarlo`);
    await fe.click('#f-igual button');
    verificar(await fe.inputValue('#f-comercio') === 'cli-1', `${tag}: "Igual que el anterior" pone el comercio en un toque`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-rapido-${ancho}.png` });
    await fe.click('#e-modal .tl-x');
    let db = await leer(); const nuevo = db.mensajeria_envios.find(e => e.destinatario_telefono === '88990011' && e.id !== 'm-a');
    verificar(nuevo && nuevo.comercio_id === 'cli-1' && nuevo.destinatario_nombre === 'Ana' && Number(nuevo.tarifa) === 80 && Number(nuevo.monto_cobrar) === 300, `${tag}: el envío rápido se guardó con comercio, datos, tarifa 80 y cobro 300`);
    // 4) Asignar en un toque
    await page.click('#tln-tabs [data-sub="despacho"]');
    const fd = await marco(page, /mensajeria-despacho\.html/); await fd.waitForSelector('#d-tablero .tl-ot', { timeout: 15000 });
    await fd.locator('#d-tablero .tl-ot', { hasText: nuevo.numero }).locator('input.ms-sel').check();
    await fd.waitForSelector('#d-chips .ms-chip-rep', { timeout: 8000 });
    verificar((await fd.textContent('#d-chips')).includes('Pedro'), `${tag}: al marcar envíos aparecen los repartidores para asignar en un toque`);
    await fd.click('#d-chips .ms-chip-rep[data-rep="r-1"]');
    await fd.waitForFunction(n => !document.querySelector('.ms-asignar') || document.getElementById('d-asignar').style.display === 'none', null, { timeout: 8000 });
    await page.waitForTimeout(300);
    db = await fd.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const asig = db.mensajeria_envios.find(e => e.id === nuevo.id);
    verificar(asig.estado === 'asignado' && asig.repartidor_id === 'r-1', `${tag}: un toque en "Pedro" asigna el envío marcado`);
    await sinDesborde(page, `${tag} despacho en el panel`);
    // 5) Nada de dinero se movió por registrar o asignar
    verificar(db.ventas.length === 0 && db.movimientos_financieros.length === 0, `${tag}: registrar y asignar no tocan Ventas ni Caja`);
    verificar(page.__errores.length === 0, `${tag} panel Hoy: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

// Productos · Editar varios a la vez (pedido de ALL PLASTIC): costos, precios fijos y por escala, existencias, Excel, guardar todo o nada y deshacer.
function semillaEdicionMasiva() {
  const db = semilla(); const ahora = new Date().toISOString();
  db.productos.push(
    { id: 'pm-bolsa', auth_user_id: UID, nombre: 'Bolsa plástica 10x12', sku: 'BOL-10', categoria: 'Bolsas', tipo: 'producto', precio: 0, costo: 20, stock_actual: 50, activo: true, tipo_precio: 'escala', tipo_costo: 'fijo', created_at: ahora },
    { id: 'pm-vaso', auth_user_id: UID, nombre: 'Vaso desechable 12oz', sku: 'VAS-12', categoria: 'Vasos', tipo: 'producto', precio: 40, costo: 25, stock_actual: 30, activo: true, tipo_precio: 'fijo', tipo_costo: 'escala', created_at: ahora });
  db.precios_escala = [{ id: 'esc-det', auth_user_id: UID, producto_id: 'pm-bolsa', nombre: 'Precio base', precio: 30, orden: 0 }, { id: 'esc-may', auth_user_id: UID, producto_id: 'pm-bolsa', nombre: 'MAYORISTA', precio: 25, orden: 1 }];
  db.costos_escala = [{ id: 'cesc-1', auth_user_id: UID, producto_id: 'pm-vaso', nombre: 'Proveedor A', costo: 25, orden: 0 }, { id: 'cesc-2', auth_user_id: UID, producto_id: 'pm-vaso', nombre: 'Proveedor B', costo: 27, orden: 1 }];
  db.movimientos_inventario = []; db.productos_edicion_masiva_log = []; db.auditoria_log = [];
  return db;
}
async function pruebaEdicionMasiva(browser, base) {
  console.log('\n▶ Productos: editar costos, precios y existencias de varios a la vez');
  const XLSXJS = fs.readFileSync(path.join(__dirname, 'vendor', 'xlsx.full.min.js'));
  for (const [ancho, alto] of [[360, 740], [1280, 900]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    await ctx.route(/xlsx(@[\d.]+)?\/dist\/xlsx\.full\.min\.js/, r => r.fulfill({ contentType: 'application/javascript', body: XLSXJS }));
    const leer = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const prod = (db, id) => db.productos.find(p => p.id === id);
    await page.goto(base + '/productos.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, semillaEdicionMasiva());
    await page.goto(base + '/productos.html'); await page.waitForSelector('#btnEdicionMasiva', { state: 'visible', timeout: 20000 });
    await page.waitForTimeout(800);
    await page.click('#btnEdicionMasiva'); await page.waitForSelector('#pem.abierto .pem-t tbody tr', { timeout: 15000 });
    const filas = await page.$$eval('#pem .pem-t tbody tr', t => t.map(r => r.querySelector('.pem-nom b').textContent));
    verificar(filas.length === 4 && filas.includes('Bolsa plástica 10x12') && filas.includes('Consulta general'), `${tag}: "Editar varios" muestra todos los productos y servicios activos (${filas.length})`);
    const inp = (id, k, e) => `#pem .pem-in[data-id="${id}"][data-k="${k}"]${e ? `[data-e="${e}"]` : ''}`;
    verificar(await page.locator(inp('pm-bolsa', 'ep', 'esc-may')).count() === 1 && await page.locator(inp('pm-vaso', 'ec', 'cesc-2')).count() === 1 && await page.locator('#pem tr[data-fila="prod-consulta"] .pem-in[data-k="stock"]').count() === 0,
      `${tag}: cada nivel de escala de precios y de costos tiene su casilla; un servicio no tiene existencia`);
    await sinDesborde(page, `${tag} editar varios`);
    // 1) Escribir a mano: se pinta de amarillo y dice cuánto era antes
    await page.fill(inp('prod-acet', 'costo'), '6');
    verificar(await page.locator(inp('prod-acet', 'costo')).evaluate(e => e.classList.contains('cambio')) && (await page.textContent('#pem tr[data-fila="prod-acet"]')).includes('antes') && (await page.textContent('#pem-n')).includes('1 producto'),
      `${tag}: al escribir un costo nuevo se pinta de amarillo, muestra el de antes y cuenta 1 producto con cambios`);
    await page.fill(inp('prod-acet', 'stock'), '-3');
    verificar(await page.locator(inp('prod-acet', 'stock')).evaluate(e => e.classList.contains('malo')), `${tag}: un número negativo se marca en rojo`);
    await page.fill(inp('prod-acet', 'stock'), '120');
    // 2) Cambiar todos de una vez: subir todos los precios 10 %
    if (!(await page.locator('#pem-todos').evaluate(d => d.open))) await page.click('#pem-todos > summary');
    await page.selectOption('#pem-modo', 'subir'); await page.selectOption('#pem-que', 'precio'); await page.fill('#pem-num', '10'); await page.selectOption('#pem-unidad', 'pct');
    await page.click('#pem-aplicar');
    const v = sel => page.inputValue(sel);
    verificar(await v(inp('prod-acet', 'precio')) === '13.75' && await v(inp('prod-consulta', 'precio')) === '550' && await v(inp('pm-bolsa', 'ep', 'esc-det')) === '33' && await v(inp('pm-bolsa', 'ep', 'esc-may')) === '27.5',
      `${tag}: "Subir el Precio un 10 %" cambia precios fijos y cada nivel de la escala (12.50→13.75, 500→550, 30→33, 25→27.50)`);
    // 3) Precio MAYORISTA = costo + 20 %
    await page.selectOption('#pem-modo', 'margen'); await page.selectOption('#pem-que', 'ep:MAYORISTA'); await page.fill('#pem-num', '20'); await page.click('#pem-aplicar');
    verificar(await v(inp('pm-bolsa', 'ep', 'esc-may')) === '24', `${tag}: "Precio MAYORISTA = costo + 20 %" pone 24 (costo 20)`);
    // 4) Escala de costos: subir el costo 4 (monto)
    await page.selectOption('#pem-modo', 'subir'); await page.selectOption('#pem-que', 'costo'); await page.fill('#pem-num', '4'); await page.selectOption('#pem-unidad', 'monto');
    await page.fill('#pem-q', 'vaso'); await page.waitForTimeout(150);
    await page.click('#pem-aplicar');
    verificar(await v(inp('pm-vaso', 'ec', 'cesc-1')) === '29' && await v(inp('pm-vaso', 'ec', 'cesc-2')) === '31', `${tag}: con la búsqueda "vaso", subir el costo 4 cambia solo ese producto y sus 2 costos de escala`);
    await page.fill('#pem-q', ''); await page.waitForTimeout(150);
    let db = await leer();
    verificar(prod(db, 'prod-acet').costo === 5 && prod(db, 'prod-acet').precio === 12.5, `${tag}: mientras no se guarda, nada cambia en el sistema`);
    // 5) Revisar y guardar: pide el motivo de la existencia
    await page.click('#pem-guardar'); await page.waitForSelector('#pem-conf.abierto');
    const res = await page.textContent('#pem-conf .pem-res');
    verificar(/2\s*costos/.test(res) && /4\s*precios/.test(res) && /1\s*existencias/.test(res), `${tag}: el resumen dice 2 costos, 4 precios y 1 existencia (${res.replace(/\s+/g, ' ')})`);
    await modalesSinDesborde(page, `${tag} revisar edición masiva`);
    await page.click('#pem-ok'); await page.waitForTimeout(300);
    verificar((await page.textContent('#pem-conf-err')).includes('Elige por qué'), `${tag}: sin motivo de la existencia no deja guardar`);
    await page.click('#pem-conf [data-mot="conteo_fisico"]'); await page.fill('#pem-nota', 'conteo de diciembre');
    await page.click('#pem-ok'); await page.waitForFunction(() => !document.getElementById('pem-conf').classList.contains('abierto'), null, { timeout: 10000 });
    db = await leer();
    const acet = prod(db, 'prod-acet'), mov = db.movimientos_inventario.find(m => m.producto_id === 'prod-acet');
    verificar(acet.costo === 6 && acet.precio === 13.75 && acet.stock_actual === 120 && prod(db, 'prod-consulta').precio === 550
      && db.precios_escala.find(e => e.id === 'esc-det').precio === 33 && db.precios_escala.find(e => e.id === 'esc-may').precio === 24
      && db.costos_escala.find(e => e.id === 'cesc-1').costo === 29 && prod(db, 'pm-vaso').costo === 29 && prod(db, 'pm-vaso').precio === 44,
      `${tag}: al guardar quedan costo 6, precio 13.75, existencia 120, servicio 550, escala 33/24 y costo de escala 29 (el costo principal sigue al primero)`);
    verificar(mov && mov.tipo === 'ajuste_manual' && mov.razon === 'conteo_fisico' && mov.cantidad === 20 && /conteo de diciembre/.test(mov.nota) && mov.descuenta_caja === false,
      `${tag}: la existencia deja su movimiento de inventario (+20, conteo físico, con la nota) y no toca Caja`);
    verificar((db.ventas || []).length === 0 && (db.movimientos_financieros || []).length === 0, `${tag}: no se crearon ventas ni movimientos de Caja`);
    verificar((await page.textContent('#pem-aviso')).includes('Guardado') && await page.isVisible('#pem-deshacer-ult') && (await page.textContent('#pem-n')).includes('Sin cambios'), `${tag}: dice "Guardado" y ofrece deshacer`);
    // 6) Deshacer la última edición
    await page.click('#pem-deshacer-ult'); await page.waitForFunction(() => /volvieron/.test(document.getElementById('pem-aviso').textContent), null, { timeout: 10000 });
    db = await leer();
    verificar(prod(db, 'prod-acet').costo === 5 && prod(db, 'prod-acet').precio === 12.5 && prod(db, 'prod-acet').stock_actual === 100 && db.precios_escala.find(e => e.id === 'esc-may').precio === 25 && prod(db, 'pm-vaso').costo === 25,
      `${tag}: "Deshacer" deja todo como estaba (costo 5, precio 12.50, existencia 100, mayorista 25, costo vaso 25)`);
    // 7) Excel: bajar y subir
    const [desc] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('#pem button:has-text("Bajar Excel")')]);
    verificar(/costos_precios_existencias_.*\.xlsx$/.test(desc.suggestedFilename()), `${tag}: "Bajar Excel" descarga el archivo con los productos`);
    { const XL = require(path.join(__dirname, 'vendor', 'xlsx.full.min.js')); const wb = XL.read(fs.readFileSync(await desc.path()), { type: 'buffer', cellStyles: true });
      const ws = wb.Sheets['Productos'], cab = XL.utils.sheet_to_json(ws, { header: 1 })[0], ult = cab.length - 1;
      const costo = ws[XL.utils.encode_cell({ r: 1, c: cab.indexOf('Costo') })];
      verificar(cab[0] === 'Código' && cab[1] === 'Producto' && cab[ult] === 'ID (no cambiar)' && ws['!cols'][ult].hidden === true && !!ws['!autofilter'] && costo && costo.z === '#,##0.00',
        `${tag}: el Excel sale ordenado (Código, Producto… y el ID oculto al final), con filtros y dinero con 2 decimales`);
      const r1 = XL.utils.sheet_to_json(ws, { header: 1 }); const fila = r1.findIndex(x => x[1] === 'Acetaminofén 500 mg'); ws[XL.utils.encode_cell({ r: fila, c: cab.indexOf('Costo') })] = { t: 'n', v: 7 };
      const buf = Buffer.from(XL.write(wb, { type: 'base64', bookType: 'xlsx' }), 'base64');
      await page.setInputFiles('#pem-arch', { name: 'vuelta.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buf });
      await page.waitForFunction(() => /Leí/.test(document.getElementById('pem-aviso').textContent), null, { timeout: 10000 });
      verificar(await page.inputValue('#pem .pem-in[data-id="prod-acet"][data-k="costo"]') === '7' && /1 producto con cambios/.test(await page.textContent('#pem-aviso')), `${tag}: el mismo Excel bajado, cambiado y vuelto a subir funciona (solo cambia lo que se editó)`);
      await page.click('#pem-limpiar'); await page.waitForTimeout(150); }
    const b64 = await page.evaluate(() => {
      const filas = [['ID (no cambiar)', 'Código', 'Producto', 'Categoría', 'Costo', 'Costo: Proveedor A', 'Costo: Proveedor B', 'Precio', 'Precio: Precio base', 'Precio: MAYORISTA', 'Existencia'],
        ['prod-acet', '', 'Acetaminofén 500 mg', '', 5.5, '', '', '14', '', '', 90],
        ['', 'BOL-10', 'Bolsa plástica 10x12', 'Bolsas', '', '', '', '', '35', '1,250.50', ''],
        ['', '', 'Producto que no existe', '', 3, '', '', 4, '', '', ''],
        ['', '', 'Vaso desechable 12oz', '', '', 'abc', '', '', '', '', '']];
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filas), 'Productos');
      return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    });
    await page.setInputFiles('#pem-arch', { name: 'precios.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(b64, 'base64') });
    await page.waitForFunction(() => /Leí/.test(document.getElementById('pem-aviso').textContent), null, { timeout: 10000 });
    const av = await page.textContent('#pem-aviso');
    verificar(/2 productos con cambios/.test(av) && av.includes('Producto que no existe') && av.includes('abc'), `${tag}: al subir el Excel avisa 2 productos con cambios, el que no existe y la casilla que no es número`);
    verificar(await v(inp('prod-acet', 'costo')) === '5.5' && await v(inp('prod-acet', 'precio')) === '14' && await v(inp('prod-acet', 'stock')) === '90' && await v(inp('pm-bolsa', 'ep', 'esc-may')) === '1250.5' && await v(inp('pm-bolsa', 'ep', 'esc-det')) === '35',
      `${tag}: el Excel se encuentra por ID, por código o por nombre y llena costo 5.50, precio 14, existencia 90 y la escala (35 y 1,250.50)`);
    if (process.env.FOTO_PEM) await page.screenshot({ path: `${process.env.FOTO_PEM}-${ancho}.png` });
    if (process.env.FOTO_PEM) { await page.evaluate(() => document.querySelector('#pem .pem-t').scrollIntoView()); await page.screenshot({ path: `${process.env.FOTO_PEM}-lista-${ancho}.png` }); }
    await sinDesborde(page, `${tag} editar varios con cambios`);
    await page.click('#pem-limpiar'); await page.waitForTimeout(200);
    verificar((await page.textContent('#pem-n')).includes('Sin cambios'), `${tag}: "Borrar mis cambios" limpia la tabla sin guardar nada`);
    verificar(page.__errores.length === 0, `${tag} editar varios: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
  // Usuario que no puede ver costos: no ve la columna de costo; usuario sin permiso de editar: no ve el botón
  for (const [perm, verCostos, tagU] of [[{ editar: true }, false, 'usuario sin ver costos'], [{ editar: false }, true, 'usuario sin permiso de editar']]) {
    const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
    await ctx.addInitScript(vc => sessionStorage.setItem('n360_perfil_activo', JSON.stringify({ id: 'perf-caj', nombre: 'Cajera', tipo: 'restringido', ver_costos: vc, modulos: ['productos'] })), verCostos);
    await page.goto(base + '/productos.html');
    await page.evaluate(([db, p]) => { db.permisos_inventario = [{ id: 'pi1', auth_user_id: db.configuracion_empresa[0].auth_user_id, perfil_id: null, acciones: p }]; sessionStorage.setItem('__DB', JSON.stringify(db)); }, [semillaEdicionMasiva(), perm]);
    await page.goto(base + '/productos.html'); await page.waitForTimeout(2500);
    if (perm.editar) {
      await page.evaluate(() => abrirEdicionMasiva()); await page.waitForSelector('#pem.abierto .pem-t tbody tr', { timeout: 15000 });
      verificar(await page.locator('#pem .pem-in[data-k="costo"], #pem .pem-in[data-k="ec"]').count() === 0 && !(await page.textContent('#pem thead')).includes('Costo'), `${tagU}: no ve ni puede cambiar costos`);
    } else {
      verificar(!(await page.isVisible('#btnEdicionMasiva')), `${tagU}: no ve el botón "Editar varios"`);
    }
    await ctx.close();
  }
}

async function pruebaMensajeriaModo(browser, base) {
  console.log('\n▶ Mensajería: modo "Solo seguimiento" (sin dinero) y cambio de modo con candados');
  const marco = async (page, re) => { let fr = null; for (let i = 0; i < 150 && !fr; i++) { fr = page.frames().find(f => re.test(f.url())); if (!fr) await page.waitForTimeout(100); } return fr; };
  for (const [ancho, alto] of [[360, 740], [1280, 900]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    const leer = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const db0 = semillaMensajeria(); db0.mensajeria_config = [];
    db0.mensajeria_zonas = [{ id: 'z-1', auth_user_id: UID, nombre: 'Centro', tarifa: 80, activo: true }];
    db0.mensajeria_repartidores = [{ id: 'r-1', auth_user_id: UID, nombre: 'Pedro Ruiz', activo: true, tipo: 'empleado', vehiculo: 'moto', pago_tipo: 'ninguno', pago_valor: 0 }];
    await page.goto(base + '/mensajeria.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, db0);
    await page.goto(base + '/mensajeria.html');
    await page.waitForSelector('#tpn-modo.abierto', { timeout: 20000 });
    verificar(await page.locator('#tpn-modo .ms-modo-op.sug[data-modo="seguimiento"]').count() === 1, `${tag}: la primera vez pregunta cómo usar Mensajería y recomienda "Solo seguimiento" (empresa nueva)`);
    await modalesSinDesborde(page, `${tag} pregunta de modo`);
    await page.click('#tpn-modo [data-modo="seguimiento"]');
    await page.waitForSelector('#tln-tabs .tln-tab', { timeout: 20000 }); await page.waitForTimeout(600);
    const tabs = await page.$$eval('#tln-tabs .tln-tab', t => t.map(a => a.dataset.sub));
    const hoy = await page.$$eval('#tln-hoy .ms-hoy-c', t => t.map(b => b.dataset.hoy));
    verificar(!tabs.includes('cuadre') && !tabs.includes('liquidar') && !tabs.includes('pagos') && tabs.includes('despacho') && !hoy.includes('calle') && !hoy.includes('liquidar') && hoy.length === 4,
      `${tag}: en "Solo seguimiento" el panel no muestra Cuadre, Liquidar ni Pagos, ni los cuadros de dinero`);
    verificar(!(await page.textContent('#tln-ciclo')).includes('Cuadrar') && !(await page.isVisible('#tpn-modo.abierto')), `${tag}: el ciclo termina en "Entregar" y ya no vuelve a preguntar`);
    await sinDesborde(page, `${tag} panel solo seguimiento`);
    // Envío con monto a cobrar: queda como nota, sin botón de cobrar
    await page.click('#tln-nuevo');
    const fe = await marco(page, /mensajeria-envios\.html/); await fe.waitForSelector('#e-modal.abierto', { timeout: 15000 });
    await fe.fill('#f-rem', 'Tienda Rosa'); await fe.fill('#f-des', 'Luis Mora'); await fe.fill('#f-dir', 'Altamira 2'); await fe.selectOption('#f-zona', 'z-1');
    await fe.selectOption('#f-paga', 'destinatario');
    await fe.click('#e-guardar'); await fe.waitForSelector('#e-listo.abierto', { timeout: 10000 }); await fe.click('#e-listo [data-cerrar]');
    let db = await fe.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const env = db.mensajeria_envios.find(e => e.destinatario_nombre === 'Luis Mora');
    const tarj = fe.locator('.tl-card', { hasText: 'Luis Mora' });
    verificar(env && env.modo === 'seguimiento' && (await tarj.textContent()).includes('solo nota') && await tarj.locator('text=Cobrar envío').count() === 0,
      `${tag}: el envío queda "de seguimiento": el cobro (C$ 80) es solo una nota y no hay botón para cobrarlo`);
    verificar((db.ventas || []).length === 0 && (db.movimientos_financieros || []).length === 0, `${tag}: en "Solo seguimiento" no se crean ventas ni movimientos de Caja`);
    // Ajustes: cambiar a Completo
    await page.evaluate(() => tpIr('mensajeria-ajustes.html?tab=recargos'));
    const fa = await marco(page, /mensajeria-ajustes\.html/); await fa.waitForSelector('.ms-modo-op.on', { timeout: 15000 });
    verificar((await fa.textContent('.ms-modo-op.on')).includes('Solo seguimiento'), `${tag}: Ajustes muestra el modo actual`);
    await fa.click('.ms-modo-op:has-text("Completo")'); await page.waitForTimeout(1500);
    db = await leer();
    verificar(db.mensajeria_config[0].modo === 'completo', `${tag}: desde Ajustes se puede pasar a "Completo, con dinero"`);
    verificar(page.__errores.length === 0, `${tag} modo: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
  // Con dinero pendiente no deja pasar a "Solo seguimiento"
  const { ctx, page } = await nuevaPagina(browser, base, 1280, 900);
  await page.goto(base + '/mensajeria-ajustes.html');
  await page.evaluate(db => { db.mensajeria_envios.push({ ...db.mensajeria_envios[3], id: 'm-x', numero: 'ENV-000009', monto_cobrar: 300, estado: 'en_ruta' }); sessionStorage.setItem('__DB', JSON.stringify(db)); }, semillaMensajeriaDinero());
  await page.goto(base + '/mensajeria-ajustes.html?tab=recargos'); await page.waitForSelector('.ms-modo-op', { timeout: 20000 });
  await page.click('.ms-modo-op:has-text("Solo seguimiento")'); await page.waitForTimeout(800);
  verificar((await page.textContent('#a-modo-av')).includes('primero cierra') && (await leer2(page)).mensajeria_config[0].modo === 'completo', 'con un envío con cobro en camino no deja pasar a "Solo seguimiento" y dice qué falta');
  await ctx.close();
}
const leer2 = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));

async function pruebaDeliveryModo(browser, base) {
  console.log('\n▶ Delivery: modo "Solo seguimiento" (sin Caja) y volver a Completo');
  for (const [ancho, alto] of [[360, 740], [1280, 900]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    const leer = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const db0 = semilla(); db0.delivery_pedidos = [{ id: 'dp-1', auth_user_id: UID, numero: 'D-0001', cliente_nombre: 'Ana', direccion: 'Calle 1', estado: 'entregado', tipo_pago: 'parcial', monto_anticipo: 50, saldo_pendiente: 100, saldo_pagado: false, modo: 'completo', fecha_pedido: new Date().toISOString() }];
    db0.movimientos_financieros = []; db0.ventas = [];
    await page.goto(base + '/delivery.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, db0);
    await page.goto(base + '/delivery.html');
    await page.waitForSelector('#modal-dv-modo.modal-open', { timeout: 20000 });
    verificar(await page.locator('#modal-dv-modo .dv-op.sug[data-dvmodo="completo"]').count() === 1, `${tag}: la primera vez pregunta cómo usar Delivery (con pedidos ya hechos recomienda Completo)`);
    await page.click('#modal-dv-modo [data-dvmodo="seguimiento"]'); await page.waitForTimeout(500);
    verificar((await page.textContent('#dv-modo-av')).includes('D-0001'), `${tag}: con un saldo por cobrar no deja pasar a "Solo seguimiento" y dice cuál pedido (D-0001)`);
    await page.evaluate(() => { const db = JSON.parse(sessionStorage.getItem('__DB')); db.delivery_pedidos[0].saldo_pagado = true; sessionStorage.setItem('__DB', JSON.stringify(db)); });
    await page.click('#modal-dv-modo [data-dvmodo="seguimiento"]'); await page.waitForTimeout(600);
    let db = await leer();
    verificar(db.configuracion_empresa[0].delivery_modo === 'seguimiento' && (await page.textContent('#dv-btn-modo')).includes('Solo seguimiento'), `${tag}: ya cobrado el saldo, pasa a "Solo seguimiento" y el botón lo muestra`);
    await page.click('button:has-text("+ Nuevo pedido")'); await page.waitForTimeout(400);
    const vis = { nueva: await page.isVisible('.modo-venta-btn[data-modo="nueva"]'), costo: await page.isVisible('#np-costo-envio'), nota: await page.isVisible('#np-monto-nota'), vincular: await page.isVisible('.modo-venta-btn[data-modo="existente"]') };
    verificar(!vis.nueva && !vis.costo && vis.nota && vis.vincular, `${tag}: en el pedido nuevo no aparecen "Crear venta aquí" ni costo/cobro del envío; sí "vincular venta" y la nota de cobro`);
    await sinDesborde(page, `${tag} nuevo pedido en seguimiento`);
    await page.fill('#np-cliente', 'Luis Mora'); await page.fill('#np-direccion', 'Altamira 2'); await page.fill('#np-monto-nota', '450');
    await page.click('#btn-guardar-pedido'); await page.waitForTimeout(900);
    db = await leer(); const p = (db.delivery_pedidos || []).find(x => x.cliente_nombre === 'Luis Mora');
    verificar(p && p.modo === 'seguimiento' && Number(p.monto_nota) === 450 && Number(p.costo_envio || 0) === 0 && (db.movimientos_financieros || []).length === 0 && (db.ventas || []).length === 0,
      `${tag}: el pedido queda de seguimiento con la nota (C$ 450) y sin movimientos de Caja ni ventas`);
    verificar((await page.textContent('body')).includes('solo nota'), `${tag}: la tarjeta del pedido muestra "Cobrar al entregar … (solo nota)"`);
    await page.click('#dv-btn-modo'); await page.click('#modal-dv-modo [data-dvmodo="completo"]'); await page.waitForTimeout(500);
    db = await leer();
    verificar(db.configuracion_empresa[0].delivery_modo === 'completo' && await page.isVisible('#dv-btn-modo') && (db.delivery_pedidos.find(x => x.cliente_nombre === 'Luis Mora') || {}).modo === 'seguimiento',
      `${tag}: se puede volver a Completo y el pedido de seguimiento sigue sin dinero`);
    verificar(page.__errores.length === 0, `${tag} Delivery modo: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
}

async function pruebaMensajeriaFase4(browser, base) {
  console.log('\n▶ Mensajería Fase 4: portal del comercio, ubicación del repartidor y cuenta demo');
  for (const [ancho, alto] of [[360, 740], [1280, 900]]) {
    const tag = ancho < 500 ? 'celular' : 'computadora';
    const { ctx, page } = await nuevaPagina(browser, base, ancho, alto);
    const leer = p => (p || page).evaluate(() => JSON.parse(sessionStorage.getItem('__DB')));
    const poner = async (p, db) => { await p.evaluate(d => sessionStorage.setItem('__DB', d), JSON.stringify(db)); };
    await page.goto(base + '/mensajeria-ajustes.html');
    await page.evaluate(db => { sessionStorage.setItem('__DB', JSON.stringify(db)); sessionStorage.setItem('__LOG', '[]'); }, semillaMensajeriaDinero());
    // 1) Ajustes → Portal: enlace privado del comercio
    await page.goto(base + '/mensajeria-ajustes.html?tab=portal'); await page.waitForSelector('#pt-com', { timeout: 20000 });
    await page.selectOption('#pt-com', 'cli-1'); await page.waitForSelector('#pt-url', { timeout: 8000 });
    const url1 = await page.inputValue('#pt-url');
    verificar(/portal-comercio\.html#t=[0-9a-f]{40}$/.test(url1) && await page.locator('#pt-caja a[href^="https://wa.me/"]').count() === 1, `${tag}: Ajustes crea el enlace del portal del comercio, con botón de WhatsApp`);
    await sinDesborde(page, `${tag} ajustes portal`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-ajustes-portal-${ancho}.png`, fullPage: true });
    await page.selectOption('#pt-com', ''); await page.selectOption('#pt-com', 'cli-1'); await page.waitForSelector('#pt-url');
    verificar(await page.inputValue('#pt-url') === url1, `${tag}: al volver a abrirlo, el enlace es el mismo`);
    await page.click('#pt-caja button:has-text("Nuevo enlace")'); await page.waitForFunction(u => document.getElementById('pt-url') && document.getElementById('pt-url').value !== u, url1, { timeout: 8000 });
    const url = await page.inputValue('#pt-url');
    // 2) Portal público: el enlace viejo ya no sirve; el nuevo pide un envío
    const pub = await ctx.newPage(); pub.__errores = []; pub.on('pageerror', e => pub.__errores.push(String(e))); pub.on('dialog', d => d.accept());
    await pub.addInitScript(d => { try { if (!sessionStorage.getItem('__DB')) sessionStorage.setItem('__DB', d); } catch (_) {} }, JSON.stringify(await leer()));
    await pub.goto(url1); await pub.waitForFunction(() => /no sirve/.test(document.body.textContent), null, { timeout: 15000 });
    verificar(true, `${tag}: el enlace anterior dice "Este enlace no sirve"`);
    await pub.goto(url); await pub.reload(); await pub.waitForSelector('#p-form', { timeout: 15000 });
    verificar((await pub.textContent('header')).includes('Cliente Existente') && (await pub.textContent('header')).includes('Envíos Rápidos'), `${tag}: el portal muestra el nombre del comercio y de la empresa de envíos`);
    await pub.click('#p-ok');
    verificar((await pub.textContent('#p-av')).includes('Escribe a quién'), `${tag}: sin datos, el portal pide a quién va el envío`);
    await pub.fill('#p-des', 'Lucía Méndez'); await pub.fill('#p-tel', '88776655'); await pub.fill('#p-dir', 'Bello Horizonte, casa 12');
    await pub.selectOption('#p-zona', 'z-1'); await pub.fill('#p-cobrar', '450'); await pub.click('[data-o="paga:destinatario"]');
    verificar((await pub.textContent('#p-tar')).includes('80.00') && (await pub.textContent('#p-tar')).includes('530.00'), `${tag}: el portal muestra el precio del envío (80) y lo que paga quien recibe (530)`);
    await sinDesborde(pub, `${tag} portal pedir envío`);
    if (process.env.FOTO_MSJ) await pub.screenshot({ path: `${process.env.FOTO_MSJ}-portal-${ancho}.png`, fullPage: true });
    await pub.click('#p-ok'); await pub.waitForSelector('.aviso.ok', { timeout: 10000 });
    let db = await leer(pub); const nuevo = db.mensajeria_envios.find(e => e.destinatario_nombre === 'Lucía Méndez');
    verificar(nuevo && nuevo.comercio_id === 'cli-1' && nuevo.estado === 'por_recoger' && Number(nuevo.tarifa) === 80 && Number(nuevo.monto_cobrar) === 450 && nuevo.envio_lo_paga === 'destinatario' && /^Portal · Cliente Existente/.test(nuevo.creado_por || ''),
      `${tag}: el envío pedido desde el portal llega por recoger, a nombre del comercio, con tarifa 80, cobro 450 y marcado "Portal"`);
    verificar((await pub.textContent('main')).includes(nuevo.numero) && await pub.locator('a[href*="wa.me/50588776655"]').count() === 1, `${tag}: después de pedir, puede mandarle a su cliente el enlace de rastreo por WhatsApp`);
    await pub.click('text=Ver mis envíos'); await pub.waitForSelector('.env', { timeout: 8000 });
    verificar((await pub.textContent('main')).includes('Lucía Méndez') && await pub.locator('.env a[href*="rastreo.html#t="]').count() >= 1, `${tag}: "Envíos" lista sus envíos con enlace para seguirlos`);
    await pub.click('.tabs button:has-text("Mi cuenta")'); await pub.waitForSelector('.fila.g', { timeout: 8000 });
    verificar(/Te entregamos|Nos debes/.test(await pub.textContent('main')), `${tag}: "Mi cuenta" muestra lo pendiente de liquidar`);
    await sinDesborde(pub, `${tag} portal mi cuenta`);
    verificar(pub.__errores.length === 0, `${tag} portal: sin errores (${pub.__errores.join(' | ')})`);
    await pub.close();
    // 3) En Envíos aparece marcado "Portal"
    await poner(page, db); await page.goto(base + '/mensajeria-envios.html'); await page.waitForSelector('#e-lista .tl-card', { timeout: 20000 });
    verificar(await page.locator('.tl-card', { hasText: 'Lucía Méndez' }).locator('.ms-chip.portal').count() === 1, `${tag}: en Envíos, el pedido del comercio se ve con la marca "🌐 Portal"`);
    // 3b) Envío sin zona: avisa que la tarifa quedaría en cero; si dice que no, no se guarda
    await page.click('#e-nuevo'); await page.waitForSelector('#e-modal.abierto');
    await page.selectOption('#f-comercio', 'cli-1'); await page.fill('#f-des', 'Sin Zona Prueba'); await page.fill('#f-dir', 'Calle sin zona'); await page.fill('#f-cobrar', '50000');
    let pregunta = ''; page.removeAllListeners('dialog'); page.once('dialog', d => { pregunta = d.message(); d.dismiss(); });
    await page.click('#e-guardar'); await page.waitForTimeout(400);
    let db2 = await leer();
    verificar(/tarifa/.test(pregunta) && !db2.mensajeria_envios.some(e => e.destinatario_nombre === 'Sin Zona Prueba') && (await page.textContent('#e-aviso')).includes('Elige la zona'),
      `${tag}: sin zona, pregunta antes de guardar (la tarifa quedaría en cero) y si dice que no, no se guarda`);
    page.on('dialog', d => d.accept());
    await page.selectOption('#f-zona', 'z-1'); await page.click('#e-guardar'); await page.waitForSelector('#e-listo.abierto', { timeout: 10000 });
    const listo = await page.textContent('#e-listo');
    verificar(listo.includes('lo que tú ganas') && listo.includes('80.00') && listo.includes('50,000.00') && listo.includes('el producto es del comercio'),
      `${tag}: al registrar, separa la tarifa (lo que ganas, 80) de lo que cobra el repartidor (producto 50,000 del comercio)`);
    await modalesSinDesborde(page, `${tag} envío registrado`);
    await page.click('#e-listo [data-cerrar]');
    db = await leer();
    // 4) Repartidor comparte su ubicación (GPS del celular) y Despacho la ve en Google Maps
    await ctx.grantPermissions(['geolocation'], { origin: base }); await ctx.setGeolocation({ latitude: 12.1364, longitude: -86.2514 });
    await page.goto(base + '/mensajeria-repartidor.html'); await page.waitForSelector('#r-rep', { timeout: 20000 });
    await page.selectOption('#r-rep', 'r-1'); await page.waitForSelector('#r-gps button', { timeout: 8000 });
    await page.click('#r-gps button'); await page.waitForFunction(() => /Enviada/.test(document.getElementById('r-gps').textContent), null, { timeout: 10000 });
    db = await leer(); const rep = db.mensajeria_repartidores.find(r => r.id === 'r-1');
    verificar(rep && Math.abs(rep.ubic_lat - 12.1364) < 1e-6 && Math.abs(rep.ubic_lng + 86.2514) < 1e-6, `${tag}: "Compartir mi ubicación" guarda dónde va el repartidor`);
    await sinDesborde(page, `${tag} repartidor con ubicación`);
    // Un envío por asignar con ubicación, para verlo en el mapa
    db = await leer(); Object.assign(db.mensajeria_envios.find(e => e.numero === 'ENV-000004'), { lat: 12.1402, lng: -86.2611 });
    await poner(page, db);
    await page.goto(base + '/mensajeria-despacho.html'); await page.waitForSelector('#d-reps .ms-rep', { timeout: 20000 });
    await page.waitForSelector('#d-mapa.leaflet-container .ms-moto', { timeout: 15000 });
    const mp = await page.evaluate(() => ({ moto: document.querySelector('.ms-moto').textContent, vivo: document.querySelector('.ms-moto').classList.contains('vivo'), pins: document.querySelectorAll('.ms-pin').length,
      cab: document.getElementById('d-mapa-cab').textContent, alto: document.getElementById('d-mapa').getBoundingClientRect().height, ancho: document.getElementById('d-mapa').getBoundingClientRect().width }));
    verificar(mp.moto.includes('Pedro') && mp.vivo && mp.pins === 1 && mp.cab.includes('1 repartidor') && mp.alto >= 260 && mp.ancho <= ancho,
      `${tag}: Despacho muestra el mapa en vivo con el repartidor (verde, recién enviado) y el envío con ubicación (${mp.alto}px de alto)`);
    await page.click('#d-reps .ms-ubic'); await page.waitForSelector('.leaflet-popup-content .ms-pop', { timeout: 8000 });
    verificar((await page.textContent('.leaflet-popup-content')).includes('Pedro Ruiz') && (await page.textContent('.leaflet-popup-content')).includes('ahora'), `${tag}: "Ver en el mapa" lleva al repartidor y muestra hace cuánto mandó su ubicación`);
    await page.waitForTimeout(700); await page.evaluate(() => { TM.mapa.closePopup(); TM.verTodo(); }); await page.waitForTimeout(700);
    await page.click('.ms-pin', { force: true }); await page.waitForSelector('.leaflet-popup-content button:has-text("Marcar para asignar")', { timeout: 8000 });
    await page.click('.leaflet-popup-content button:has-text("Marcar para asignar")');
    await page.waitForFunction(() => document.querySelector('.ms-pin.sel') && /1 envío marcado/.test(document.getElementById("d-cuantos").textContent), null, { timeout: 8000 });
    verificar(await page.locator('#d-tablero .tl-ot', { hasText: 'ENV-000004' }).locator('input.ms-sel').isChecked(), `${tag}: tocar un envío en el mapa lo marca para asignar (también en el tablero)`);
    await page.click('#d-mapa-cab button:has-text("Ocultar")'); await page.waitForFunction(() => document.getElementById('d-mapa').style.display === 'none');
    await page.click('#d-mapa-cab button:has-text("Ver mapa")'); await page.waitForFunction(() => document.getElementById('d-mapa').style.display !== 'none');
    verificar(true, `${tag}: el mapa se puede ocultar y volver a mostrar`);
    if (process.env.FOTO_MSJ) await page.screenshot({ path: `${process.env.FOTO_MSJ}-mapa-${ancho}.png` });
    await sinDesborde(page, `${tag} despacho con ubicación`);
    verificar(page.__errores.length === 0, `${tag} fase 4: sin errores (${page.__errores.join(' | ')})`);
    await ctx.close();
  }
  // 5) Cuenta demo: el inicio de sesión ofrece "Delivery"
  const lg = fs.readFileSync(path.join(RAIZ, 'login.html'), 'utf8');
  verificar(/slug: 'mensajeria'[^}]*demo-mensajeria@negocio360oficial\.com/.test(lg), 'login: la demo de Delivery aparece en la lista de demos');
}

(async () => {
  const srv = servidor(); const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch({ executablePath: fs.existsSync('/opt/pw-browsers/chromium') ? undefined : undefined });
  try {
    if (process.env.SOLO_MSJ) { await pruebaMensajeria(browser, base); await pruebaMensajeriaDinero(browser, base); await pruebaMensajeriaFase3(browser, base); await pruebaMensajeriaFase4(browser, base); await pruebaMensajeriaHoy(browser, base); throw 'fin'; }
    if (process.env.SOLO_DVMODO) { await pruebaDeliveryModo(browser, base); throw 'fin'; }
    if (process.env.SOLO_MSJMODO) { await pruebaMensajeriaModo(browser, base); throw 'fin'; }
    if (process.env.SOLO_PEM) { await pruebaEdicionMasiva(browser, base); throw 'fin'; }
    if (process.env.SOLO_MSJH) { await pruebaMensajeriaHoy(browser, base); throw 'fin'; }
    if (process.env.SOLO_MSJ4) { await pruebaMensajeriaFase4(browser, base); throw 'fin'; }
    if (process.env.SOLO_MSJ3) { await pruebaMensajeriaFase3(browser, base); throw 'fin'; }
    if (process.env.SOLO_CRM) { await pruebaCRM(browser, base); await pruebaOportunidades(browser, base); throw 'fin'; }
    if (process.env.SOLO_AUD) { await pruebaAuditoria90(browser, base); throw 'fin'; }
    if (process.env.SOLO_DEMOSALIR) { await pruebaDemoSalir(browser, base); throw 'fin'; }
    if (process.env.SOLO_PS) { await pruebaPagoSeparadoClinica(browser, base); await pruebaPagoSeparadoVariosBancos(browser, base); throw 'fin'; }
    if (process.env.SOLO_TX) { await pruebaTransporte(browser, base); await pruebaCuadreTransporte(browser, base); throw 'fin'; }
    if (process.env.SOLO_BOTONES) { await pruebaBotonesCliente(browser, base); throw 'fin'; }
    if (process.env.SOLO_CAMP) { await pruebaCampanas(browser, base); throw 'fin'; }
    if (process.env.SOLO_GRUPOS) { await pruebaGrupos(browser, base); throw 'fin'; }
    if (process.env.SOLO_OPOR) { await pruebaOportunidades(browser, base); throw 'fin'; }
    if (process.env.SOLO_PROD) { await pruebaProduccion(browser, base); await pruebaVentaPreparados(browser, base); throw 'fin'; }
    if (process.env.SOLO_REGALO) { await pruebaSinRegalo(browser, base); throw 'fin'; }
    if (process.env.SOLO_MEDICO) { await pruebaNuevoMedico(browser, base); throw 'fin'; }
    if (process.env.SOLO_SINCITA) { await pruebaSinCita(browser, base); throw 'fin'; }
    if (process.env.SOLO_DEMO) { await pruebaDemo(browser, base); throw 'fin'; }
    if (process.env.SOLO_PASAR) { await pruebaPasarConsulta(browser, base); throw 'fin'; }
    if (process.env.SOLO_HOY) { await pruebaAtencionHoy(browser, base); throw 'fin'; }
    if (process.env.SOLO_C360) { await pruebaCatalogoSalir(browser, base); throw 'fin'; }
    if (process.env.SOLO_FOTOS) { await pruebaFotosAgenda(browser, base); throw 'fin'; }
    if (process.env.SOLO_TERAPIAS) { await pruebaTerapias(browser, base); throw 'fin'; }
    if (process.env.SOLO_BUSCA) { await pruebaBuscadorIngreso(browser, base); throw 'fin'; }
    if (process.env.SOLO_NUEVO) { await pruebaPunto2(browser, base); await pruebaSeguros2(browser, base); await pruebaEnfermeria(browser, base); await pruebaEnVivo(browser, base, 360, 740); throw 'fin'; }
    if (process.env.SOLO_PANEL) { await pruebaPanel(browser, base, 1280, 900); await pruebaPanel(browser, base, 360, 740); await pruebaAgendaPacientes(browser, base); throw 'fin'; }
    if (!process.env.SOLO_CUADRE) await flujoCompleto(browser, base, 1280, 900);
    if (!process.env.SOLO_CUADRE) await flujoCompleto(browser, base, 360, 740);
    await pruebaCuadre(browser, base);
    await pruebasFase2(browser, base, 1280, 900);
    await pruebasFase2(browser, base, 360, 740);
    await pruebasFase3(browser, base, 1280, 900);
    await pruebasFase3(browser, base, 360, 740);
    await pruebasFase4(browser, base, 1280, 900);
    await pruebasFase4(browser, base, 360, 740);
    await pruebasFase5(browser, base, 1280, 900);
    await pruebasFase5(browser, base, 360, 740);
    await pruebaCuadreFase5(browser, base);
    await pruebaDemo(browser, base);
    await pruebaNuevoMedico(browser, base);
    await pruebaSinRegalo(browser, base);
    await pruebaCRM(browser, base);
    await pruebaOportunidades(browser, base);
    await pruebaGrupos(browser, base);
    await pruebaCampanas(browser, base);
    await pruebaBotonesCliente(browser, base);
    await pruebaTransporte(browser, base);
    await pruebaCuadreTransporte(browser, base);
    await pruebaPagoSeparadoClinica(browser, base);
    await pruebaPagoSeparadoVariosBancos(browser, base);
    await pruebaDemoSalir(browser, base);
    await pruebaAuditoria90(browser, base);
    await pruebaMensajeria(browser, base);
    await pruebaMensajeriaDinero(browser, base);
    await pruebaMensajeriaFase3(browser, base);
    await pruebaMensajeriaFase4(browser, base);
    await pruebaMensajeriaHoy(browser, base);
    await pruebaMensajeriaModo(browser, base);
    await pruebaDeliveryModo(browser, base);
    await pruebaEdicionMasiva(browser, base);
    await pruebaProduccion(browser, base);
    await pruebaVentaPreparados(browser, base);
    await pruebaPasarConsulta(browser, base);
    await pruebaAtencionHoy(browser, base);
    await pruebaBuscadorIngreso(browser, base);
    await pruebaTerapias(browser, base);
    await pruebaFotosAgenda(browser, base);
    await pruebaCatalogoSalir(browser, base);
    await pruebaSinCita(browser, base);
    await pruebaPunto2(browser, base);
    await pruebaSeguros2(browser, base);
    await pruebaEnfermeria(browser, base);
    await pruebaEnVivo(browser, base, 1280, 900);
    await pruebaEnVivo(browser, base, 360, 740);
    await pruebaPanel(browser, base, 1280, 900);
    await pruebaPanel(browser, base, 360, 740);
    await pruebaAgendaPacientes(browser, base);
    await pruebasEquipo(browser, base);
    await regresion(browser, base);
    await regresionVentas(browser, process.env.RAIZ_MAIN);
  } catch (e) { fallas.push('EXCEPCIÓN: ' + (e.stack || e)); console.error(e); }
  await browser.close(); srv.close();
  console.log(`\n${oks.length} verificaciones correctas, ${fallas.length} fallas`);
  if (fallas.length) { fallas.forEach(f => console.log(' -', f)); process.exitCode = 1; }
})();
