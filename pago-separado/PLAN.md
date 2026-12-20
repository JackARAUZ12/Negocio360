# Pago separado en todos los módulos — Plan

Pedido del dueño (20-dic-2026): que el **pago separado** (un mismo pago con varios métodos: parte en efectivo, parte
por transferencia, parte con tarjeta, cada parte con su banco) que hoy existe en Ventas (y en Créditos, Fiados,
Hotel, Clínica, Restaurante, Agua y Taller para cobros) esté también en **Compras**, **compras al crédito
(Cuentas por pagar)**, **Gastos**, **Proformas** (se interpretó "performance" como Proformas: anticipos) y en
todos los módulos que pagan o cobran. Sin dañar nada, totalmente probado y fácil de entender.

## Reglas (no negociables)
1. **Opcional y sin cambios si no se usa**: si el usuario no toca "➗ Pago separado", cada pantalla funciona
   exactamente igual que hoy.
2. **La suma debe cuadrar exacto** con el monto a pagar (si hay retención de IR, con el neto que sale de Caja).
3. **Cada parte es su propio movimiento en Caja** (`movimientos_financieros`), con su método, su banco y su caja
   (Caja Chica solo para la parte en efectivo del cajón, el mismo día). Así Caja, Bancos y Reportes cuadran por método.
4. **Todo o nada**: si una parte no se registra, se anulan las que ya entraron y el documento no queda pagado a medias.
5. **Anular el documento anula TODAS sus partes** (no solo la primera).
6. El documento guarda como método `Pago separado (Efectivo + Transferencia…)`.
7. Base de datos: solo agregar (si hace falta). No se modifica ningún dato existente.
8. Pruebas por fase: Playwright (computadora y celular 360 px) con base simulada; caso de una sola forma de pago
   idéntico a antes (regresión); anulación; falla a mitad (reversa); suites existentes.

## Fases
- **Fase 1 — Componente común + Compras**: `pago-separado.js` reutilizable (salidas y entradas) y Compras
  (compra con productos, compra directa, completar compra pendiente y compra rápida de producto nuevo) + anulación.
- **Fase 2 — Cuentas por pagar** (abonos a compras al crédito) + anulación del abono.
- **Fase 3 — Gastos** (+ cancelación del gasto).
- **Fase 4 — Proformas** (anticipos) y demás pagos: Salarios, Activos, Producción, Transporte, Mensajería, Comisiones…
  (inventario y prioridad al llegar).
