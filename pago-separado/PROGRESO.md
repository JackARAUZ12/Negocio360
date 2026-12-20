# Progreso — Pago separado en todos los módulos

| Fase | Estado | Notas |
|---|---|---|
| 1 — Componente común + Compras | Terminada y probada | Compra con productos, compra directa y completar compra pendiente |
| 2 — Cuentas por pagar | Terminada y probada | Abonos y pago total a proveedores |
| 3 — Gastos | Terminada y probada | Gasto inmediato, gasto programado (primer pago y "Registrar pago") |
| 4a — Proformas (anticipo) | Terminada y probada | Cobrar anticipo con varios métodos |
| 4b — Demás pagos | Terminada y probada | Salarios, Activos, Transporte, Delivery (ver bitácora: qué no aplica y por qué) |

## Bitácora
- 2026-12-20 — **Fase 1**: `pago-separado.js` (componente común, reutilizable para pagos y cobros).
  Compras: "➗ Pago separado" en compra con productos, compra directa y completar compra pendiente. Cada parte es su
  propia salida de Caja (método, banco y Caja Chica solo para el efectivo del día), con saldo encadenado. La retención
  de IR se respeta (las partes suman el neto que sale de Caja). Todo o nada: si una parte falla se anulan las anteriores.
  Anular la compra anula todas sus partes (con un solo método el resultado es idéntico al de antes: se verificó en la base
  real que hoy cada compra tiene exactamente 1 salida de Caja). Comisión de tarjeta y bancos en otra moneda: solo con un
  método (se explica en pantalla). La compra rápida de "producto nuevo" sigue con un solo método.
  Pruebas: `pago-separado/pruebas/compras.js` (computadora y celular 360 px) — todo pasa.
- 2026-12-20 — **Fase 2**: Cuentas por pagar. Al registrar un pago a proveedor aparece "➗ Pago separado". Cada parte
  es su propia salida de Caja (tipo PAGO, ligada a la cuenta) y todas llevan el número de comprobante en el concepto.
  Con retención de IR las partes suman el neto; la deuda baja el monto completo y la retención va a Impuestos como siempre.
  Todo o nada: si una parte falla se anulan las que entraron y se devuelve la deuda a como estaba. El historial de pagos
  guarda "Pago separado (Efectivo + Transferencia)" con el detalle en observaciones; el comprobante muestra el detalle.
  Otra moneda, comisión de tarjeta y bancos en otra moneda: solo con un método (se explica en pantalla).
  Pruebas: `pago-separado/pruebas/cuentas-por-pagar.js` (computadora y celular 360 px) — todo pasa. Las de Compras siguen pasando.
- 2026-12-20 — **Fase 3**: Gastos. "➗ Pago separado" en el gasto inmediato, en el gasto programado con primer pago
  hoy y en "Registrar pago" de un gasto recurrente (en un programado sin pago hoy no se ofrece). El componente común ganó
  `N360PagoSeparado.registrar(sb, …)`: registra una salida por parte con saldo encadenado y es todo o nada. Si una parte
  falla, se anulan las que entraron y el gasto recién creado queda cancelado (y su retención anulada); el mensaje lo explica.
  Caja Chica: solo el efectivo sale de Caja Chica; tarjeta/transferencia salen de Caja General. Cancelar el gasto anula
  todas sus partes (ya lo hacía por referencia). Retención de IR: las partes suman el neto. Los gastos automáticos por
  fecha no cambian. Comisión de tarjeta y bancos en otra moneda: solo con un método.
  Pruebas: `pago-separado/pruebas/gastos.js` (computadora y celular 360 px) — todo pasa; Compras y Cuentas por pagar siguen pasando.
  Regresión general (`clinica/pruebas/navegador.js`): solo las 4 fallas que ya existían (CRM 8 mensajes, Transporte 11 partes).
- 2026-12-20 — **Fase 4a**: Proformas, "💵 Cobrar anticipo". Nueva función en la base (solo se agregó, no se cambió
  nada): `proforma_cobrar_anticipo_separado` (migración `20261220_pago_separado_anticipo.sql`). Cada parte usa la función
  de siempre: un anticipo (certificado) y una entrada a Caja por parte con su método y banco. Al convertir la proforma en
  venta se aplican todos (ya funcionaba así). Todo o nada dentro de la base. Se probó en la base real dentro de
  transacciones revertidas: 2 partes = 2 certificados + 2 entradas a Caja; tope del total; banco inexistente en la 2ª
  parte = no queda ninguna; proforma no aprobada = se rechaza. El componente ahora dice "cobrar" y "entra a Caja" cuando es
  un ingreso. Pruebas: `pago-separado/pruebas/proformas.js` (computadora y celular 360 px) — todo pasa.
- 2026-12-20 — **Corrección Fase 2 (Cuentas por pagar)**, aprobada por Jack. Al probar contra la base real se vio que la
  regla `cxp_pago_anular_desde_caja` (se dispara al anular un pago a proveedor) busca el pago por monto exacto. Con pago
  separado no lo encontraba, así que una parte fallida no se podía revertir y el abono no se podía anular desde Caja.
  Ajuste mínimo (migración `20261220b_pago_separado_cxp_anular.sql`, respaldo del original en
  `respaldo_correcciones_20261015/pago_separado_20261220/`): si el movimiento es "parte" de un pago separado, el pago se
  identifica por su comprobante. Si el pago aún no existe, no hace nada; si existe, lo devuelve completo y anula las
  demás partes. Probado en la base real en transacción revertida: abono separado; anular la parte 2 desde Caja anula la 1
  y la deuda vuelve exacta; reversión a mitad sin error; pago normal se anula igual que antes; pago normal sin coincidencia
  sigue bloqueado con el mismo mensaje.
- 2026-12-20 — **Fase 4b** (Jack pidió seguir con todos). El componente ganó `registrarComoCaja` (igual que
  CajaAPI pero una parte por movimiento, todo o nada) y `errorMoneda`. Además, si la zona de partes queda dentro del
  mismo recuadro del método único, solo se atenúa el selector (antes se atenuaba todo el recuadro).
  * **Salarios**: pago de salario, adelanto, comisión de freelancer, bono anual y liquidación. Si una parte del pago de
    salario falla, se revierten las partes y el pago NO queda guardado (igual que ya hacía con un solo método).
    Al anular desde Caja UNA parte de un pago de salario separado se anula el pago completo (ver corrección abajo).
    La planilla (varios empleados a la vez) sigue con un solo método.
  * **Activos**: compra (sale de Caja, revisa el saldo de cada banco) y venta del activo (entra a Caja).
    Mantenimiento y mejoras siempre se registran en efectivo (no tienen selector de método): no aplica.
  * **Transporte**: mantenimiento (cerrar orden), trámites de frontera, costos de una orden y flete subcontratado de
    contado (con retención: las partes suman el neto). Cada parte queda ligada al mismo Gasto; anular/cancelar el gasto
    anula todas. Ayudantes comunes en `transporte-comun.js` (TX.psMontar/psLeer/psCaja/psNombre).
    Liquidación de conductores: su ventana se vuelve a dibujar completa, sigue con un solo método por ahora.
  * **Delivery**: venta del pedido (anticipo o total) y saldo final. Anular la venta ya reversa cada entrada.
  * **No aplica**: Producción (compra de materia prima siempre en efectivo, sin selector), Comisiones y Mensajería
    (no registran dinero en Caja), Caja (los movimientos manuales ya son uno por método).
  Pruebas nuevas: `pago-separado/pruebas/{salarios,activos,transporte,delivery}.js` — todo pasa; las de las fases
  anteriores siguen pasando.
- 2026-12-20 — **Corrección Salarios**, aprobada por Jack. La regla `salario_anular_desde_caja` dejaba el pago como
  "pagado" si se anulaba desde Caja solo una de sus partes (Salarios y Caja no cuadraban). Ajuste mínimo (migración
  `20261220c_pago_separado_salario_anular.sql`, respaldo del original en `respaldo_correcciones_20261015/pago_separado_20261220/`):
  si el movimiento es "parte" de un pago separado, se anulan también las demás partes y el pago completo (adelantos
  descontados vuelven a pendiente y se anulan sus asientos, igual que siempre). Probado en la base real en transacción
  revertida: anular la parte 2 anula la 1 y el pago (una sola nota de anulación); pago de un solo método se anula igual
  que antes; pago viejo con 2 salidas que no son "partes" se comporta exactamente como antes.
