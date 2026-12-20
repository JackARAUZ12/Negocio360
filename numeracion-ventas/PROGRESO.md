# Progreso — Numeración sin saltos y Créditos desde Ventas

| Fase | Estado |
|---|---|
| 1 — El número lo pone la base al guardar | Base aplicada y probada; páginas listas en la rama (falta integrar a main) |
| 2 — "Nuevo crédito" desde Ventas | Pendiente |
| 3 — Créditos para seguimiento | Pendiente |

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
