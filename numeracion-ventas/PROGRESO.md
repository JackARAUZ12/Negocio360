# Progreso — Numeración sin saltos y Créditos desde Ventas

| Fase | Estado |
|---|---|
| 1 — El número lo pone la base al guardar | Base aplicada y probada; páginas listas en la rama (falta integrar a main) |
| 2 — "Nuevo crédito" desde Ventas | Lista y probada en la rama |
| 3 — Créditos para seguimiento | Lista y probada en la rama |

## Bitácora
- 2026-12-20 — **Fase 1, base** (migración `20261220d_ventas_numero_al_guardar.sql`, respaldo de `venta_registrar_atomica`
  en `respaldo_correcciones_20261015/numeracion_20261220/`). Columna `ventas.clave_guardado` + índice único por negocio;
  `_ventas_siguiente_numero` (interna) y trigger `trg_00_ventas_numero_al_guardar` (BEFORE INSERT: venta sin número o
  con marcador `V-PEND-…` recibe el siguiente); `venta_registrar_atomica` acepta el marcador, reconoce reintentos por
  la clave, cambia el marcador por el número real en Caja y devuelve `numero_venta`.
  Probado en la base real en transacción revertida: número en orden (V-007355), reintento con la misma clave no duplica,
  venta que falla no gasta número, la siguiente es consecutiva, la forma vieja (número pedido antes) funciona igual,
  insert directo sin número recibe el suyo. Aplicada (verificado: columna, trigger y función nueva presentes).
  Las funciones del servidor que crean ventas (taller, farmacia controlada, agro, microfinanciera, mensajería) ya
  piden el número dentro de su misma operación: no dejan saltos.
- 2026-12-20 — **Fase 1, páginas**: dejan de pedir el número antes de guardar y usan el real que devuelve la base:
  Nueva venta y Venta rápida/POS (marcador + clave del intento), Caja (venta desde Caja), Pago recurrente (Ventas y
  Clientes), Créditos, Proformas (convertir a venta), Fiados y Delivery. Sin números de emergencia (`V-<hora>`, `V-TMP`).
  Pruebas: `numeracion-ventas/pruebas/navegador.js` (POS en orden, reintento sin duplicar, Caja, Fiados, Clientes) — todo
  pasa. El simulador de pruebas imita el disparador. En la regresión general, las comparaciones "cuadre" ignoran la
  clave del intento (cambia en cada venta).
- 2026-12-20 — **Fase 2** (`ventas-credito.js`): botón "💳 Nuevo crédito" en Ventas y opción "💳 A crédito" entre las
  formas de pago de Nueva venta. Abren, dentro de Ventas, el MISMO formulario de Créditos (`creditos.html?desde=ventas`,
  igual que Proformas); con "A crédito" llegan el cliente y los productos del carrito (el descuento de una línea queda
  en su precio; con promociones, certificado o descuento general se pide quitarlos). Créditos avisa a Ventas al crear el
  crédito (`n360_credito_desde_ventas`): se cierra solo, muestra "venta V-… a crédito" y la venta del carrito no se
  guarda dos veces. Desde Ventas no se ofrecen préstamos. Si el módulo de Créditos está apagado o Ventas está incrustada
  (cobro de Transporte/Clínica), no aparece nada.
- 2026-12-20 — **Fase 3** (Créditos para seguimiento): en Créditos los botones ahora son "🛒 Crédito por venta" (lleva a
  Ventas y abre ahí el crédito nuevo) y "Nuevo préstamo" (solo préstamo de dinero). "Registrar crédito existente",
  abonos, cuotas, estados de cuenta y cobranza siguen igual. La lista muestra primero la factura V- de cada venta a
  crédito (debajo "crédito CR-…" y la proforma si la hay) y se puede buscar por el número V-.
  Pruebas: `numeracion-ventas/pruebas/credito-ventas.js` (19 verificaciones, computadora y celular) — todo pasa.

## Auditoría completa (2026-12-20, a pedido de Jack)
- **Base real (solo lectura):** las 4 ventas reales hechas después del cambio quedaron consecutivas (226→227→228,
  2703→2704, 1791→1792) y Caja lleva el número real. Ninguna venta ni movimiento con el marcador "V-PEND".
  Hallazgos ANTERIORES a este trabajo (no se tocaron): 1 número repetido de octubre (V-000176 de Leon Pharma, dos ventas
  completadas el 16-oct, antes del candado de duplicados) y 1 venta de "Sustancia controlada" sin número (27-sep, cuenta NEGOCIO360).
- **Error encontrado y corregido:** el ticket/PDF impreso justo después de vender (Nueva venta y Venta rápida/POS) salía
  con el marcador "V-PEND-…" en vez del número real (la venta y Caja estaban bien). Afectó 1 venta real (V-001792, Leon
  Pharma). Commit 3dd08b7; la prueba ahora revisa el número del ticket (falla sin el arreglo, pasa con él).
- **Descuadre corregido (pago separado, anular desde Caja):** regla nueva `trg_mf_pago_separado_partes` (migración
  20261220e, solo agrega): anular UNA parte de un adelanto, comisión, bono anual, liquidación o compra/venta de activo
  anula todas sus partes. Probado en la base real (transacción revertida) y aplicada.
- **Descuadre corregido (Contabilidad › Ubicación del dinero):** gastos y compras con pago separado ya no se ligan a una
  sola parte (`movimiento_financiero_id`/`movimiento_caja_id` vacío): la función toma todas sus partes por la referencia
  (igual que ya hacía con ventas y salarios). Transporte igual.
  Pago a proveedor separado: requiere un ajuste mínimo a `contabilidad_ubicar_dinero` (migración 20261220f, con archivo
  para revertir). Probado en la base real (transacción revertida): el pago deja de salir "sin movimiento de Caja" y su
  parte bancaria sale del banco; lo demás igual. **Pendiente de aprobación para aplicarlo.**
- Revisado sin problemas: Kardex (usa documentos, no Caja), Contabilidad de asientos (no usa el método de pago), Caja
  Chica (cada parte lleva su origen), saldos de bancos (por movimiento), anulación de ventas (reversa cada entrada),
  "Corregir venta", funciones del servidor que crean ventas (piden el número dentro de su misma operación).
  Reportes por método de pago agrupan por documento: un pago separado sale como su propia línea "Pago separado (…)"
  (el total cuadra; el detalle por método está en Caja), igual que Ventas desde antes.

- 2026-12-20: APLICADA con aprobación de Jack la migración 20261220f_ubicar_dinero_cxp_pago_separado (Contabilidad › Ubicación del dinero liga todas las partes de un pago separado a proveedor). Verificado: marca presente en contabilidad_ubicar_dinero. Revertir con 20261220f_..._REVERTIR.sql.
