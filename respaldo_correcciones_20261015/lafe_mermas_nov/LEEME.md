# Carnicería La fe — mermas de noviembre registradas el 01/12/2026 (corregido 02/12/2026)

- 6 gastos "Merma de inventario" activos (C$1,793.75) pasaron de fecha 2026-12-01 a 2026-11-30.
- Asiento AS-001530 (Pierna con Muslo) pasó al 2026-11-30 (los otros 5 ya los había movido el cliente).
- Sin cambios en montos, inventario ni Caja (ninguna de estas mermas tenía movimiento de Caja).
- Respaldo en la base: tablas respaldo_lafe_20261202_mermas_gastos y respaldo_lafe_20261202_mermas_asientos.
- Para revertir: update gastos/asientos_contables set fecha = (fecha del respaldo) where id = ...
