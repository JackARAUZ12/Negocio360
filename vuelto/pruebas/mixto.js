/* Prueba de la calculadora de vuelto con pago MEZCLADO (dólares + córdobas). Ejecutar: node vuelto/pruebas/mixto.js */
const vm = require('vm'), fs = require('fs'), assert = require('assert');
function crear(base, total, tasa) {
  const ctx = { console, window: {}, document: { getElementById: () => null, addEventListener() {}, visibilityState: 'visible' }, addEventListener() {}, localStorage: { getItem: () => null, setItem() {} } };
  ctx.window = ctx; ctx.S = { metodoPagoId: 'x', metodoPagoNombre: 'Efectivo', _resumen: { cobrar: total }, empresaConfig: { moneda: base, tasa_cambio_usd: tasa } };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(__dirname + '/../../vuelto-efectivo.js', 'utf8'), ctx);
  const V = ctx.N360Vuelto; V.reset('nv'); const e = V._estado.nv; e.moneda = 'USD';
  return { V, e, set(mon, c, otraMon, otraC) { e.moneda = mon; e.centavos = c; e.guardado = { NIO: 0, USD: 0 }; if (otraMon) e.guardado[otraMon] = otraC; return V._calcular('nv'); } };
}
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log('✓', m); };
for (const base of ['USD', 'NIO']) {
  const t = base === 'USD' ? 200 : 7420, T = crear(base, t, 37.1);
  let r = T.set('NIO', 667800, 'USD', 2000); ok(r.estado === 'exacto' && r.mixto, `${base}: $20 + C$6,678 = venta de $200 → pago exacto`);
  r = T.set('NIO', 667000, 'USD', 2000); ok(r.estado === 'falta' && r.faltaLocalC === 800, `${base}: $20 + C$6,670 → faltan C$8.00`);
  r = T.set('NIO', 700000, 'USD', 2000); ok(r.estado === 'ok' && r.vueltoLocalC === 32200, `${base}: $20 + C$7,000 → vuelto C$322.00`);
  r = T.set('USD', 2000, 'NIO', 667800); ok(r.estado === 'exacto', `${base}: se puede empezar por córdobas y luego los dólares`);
  r = T.set('NIO', 0, 'USD', 2000); ok(r.estado === 'falta' && r.faltaLocalC === 667800, `${base}: solo $20 recibidos → faltan C$6,678.00`);
  r = T.set('NIO', 742000, null); ok(r.estado === 'exacto' && !r.mixto, `${base}: solo córdobas sigue como antes (exacto)`);
  r = T.set('USD', 20000, null); ok(r.estado === 'exacto' && !r.mixto, `${base}: solo dólares sigue como antes (exacto)`);
  r = T.set('NIO', 667000, 'USD', 2000); ok(T.V.error('nv') && /faltan/.test(T.V.error('nv')), `${base}: el candado no deja confirmar si falta`);
  T.set('NIO', 667800, 'USD', 2000); const nota = T.V.nota('nv'); ok(/\$ 20\.00 \+ C\$ 6,678\.00/.test(nota) && /sin vuelto/.test(nota), `${base}: la nota de la venta dice lo recibido en cada moneda (${nota})`);
}
console.log(`\n${n} verificaciones correctas`);
