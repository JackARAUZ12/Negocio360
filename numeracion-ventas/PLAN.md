# Numeración de ventas sin saltos + Créditos desde Ventas

Pedido de Jack (2026-12-20): que la numeración de ventas vaya siempre en orden y sin saltos (contado, crédito,
proforma convertida…: todo es venta, serie V-), que desde Ventas se pueda crear un crédito y que el módulo de
Créditos quede para seguimiento. Aprobado: préstamos de dinero se quedan en Créditos; no se renumeran facturas viejas.

## Estudio (base real, 2026-12-20)
- Todas las ventas usan la serie V- (contado, crédito, venta rápida, caja, fiado, delivery, proforma convertida).
  CR- es el número de la cuenta del crédito y PR- el de la proforma (cotización).
- 5,217 números saltados en 56 negocios, casi todos de antes del 10-dic (el número se apartaba al abrir la venta).
  Desde el 11-dic: 17 en 2,728 ventas; desde el 12-dic: 1.
- Causas que quedan: el número se pide ANTES de guardar (en una operación aparte); si guardar falla, se pierde.
  `liberar_numero_venta` marca el número libre pero `generar_numero_venta` nunca lo reutiliza. Números de
  emergencia `V-<hora>` / `V-TMP-…` cuando falla la conexión.

## Fase 1 — El número lo pone la base AL GUARDAR (misma operación)
- Base (solo agrega + ajuste mínimo a `venta_registrar_atomica`):
  * `ventas.clave_guardado` (uuid, opcional, única por negocio): identifica un intento de guardado para que un
    reintento por corte de internet no duplique la venta (antes eso lo hacía el número apartado).
  * Trigger `trg_00_ventas_numero_al_guardar` (BEFORE INSERT): si la venta llega sin número o con el marcador
    `V-PEND-…`, le asigna el siguiente número en orden. Como es la misma operación, si algo falla no se gasta.
  * `venta_registrar_atomica`: acepta el marcador, reconoce reintentos por `clave_guardado`, cambia el marcador
    por el número real en los conceptos de Caja y devuelve `numero_venta`. Con número normal: igual que antes.
- Páginas: dejan de pedir el número antes (Nueva venta, Venta rápida/POS, Caja, Pago recurrente, Créditos,
  Proformas, Fiados, Delivery, Clientes). Sin números de emergencia.
- Una venta anulada conserva su número (no es salto).

## Fase 2 — "Nuevo crédito" desde Ventas
- Botón en Ventas y opción "A crédito" al cobrar: abre el MISMO formulario de Créditos (como ya lo hace Proformas).

## Fase 3 — Créditos para seguimiento
- Créditos muestra la factura V- como número principal; "Nuevo crédito" de productos se hace desde Ventas.
  Préstamos de dinero siguen creándose en Créditos.
