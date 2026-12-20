# Progreso — Pago separado en todos los módulos

| Fase | Estado | Notas |
|---|---|---|
| 1 — Componente común + Compras | Terminada y probada | Compra con productos, compra directa y completar compra pendiente |
| 2 — Cuentas por pagar | En curso | |
| 3 — Gastos | Pendiente | |
| 4 — Proformas y demás pagos | Pendiente | |

## Bitácora
- 2026-12-20 — **Fase 1**: `pago-separado.js` (componente común, reutilizable para pagos y cobros).
  Compras: "➗ Pago separado" en compra con productos, compra directa y completar compra pendiente. Cada parte es su
  propia salida de Caja (método, banco y Caja Chica solo para el efectivo del día), con saldo encadenado. La retención
  de IR se respeta (las partes suman el neto que sale de Caja). Todo o nada: si una parte falla se anulan las anteriores.
  Anular la compra anula todas sus partes (con un solo método el resultado es idéntico al de antes: se verificó en la base
  real que hoy cada compra tiene exactamente 1 salida de Caja). Comisión de tarjeta y bancos en otra moneda: solo con un
  método (se explica en pantalla). La compra rápida de "producto nuevo" sigue con un solo método.
  Pruebas: `pago-separado/pruebas/compras.js` (computadora y celular 360 px) — todo pasa.
