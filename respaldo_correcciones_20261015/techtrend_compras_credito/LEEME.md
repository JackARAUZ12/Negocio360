# TechTrend Market — compras al crédito pasadas a Cuentas por pagar (28/29-nov-2026)
- Migración: supabase/migraciones/20261129a_techtrend_compras_credito_a_cxp.sql
- Respaldo en la base: tablas respaldo_techtrend_20261129_compras (8 compras tal como estaban) y respaldo_techtrend_20261129_movs (sus 8 egresos de Caja).
- Se crearon CXP-000017 a CXP-000024 y 8 ingresos de corrección a Caja General (US$1,405). Ningún movimiento anterior se modificó.
- Para deshacer: anular cada CXP nueva (sin pagos), anular los 8 ingresos "Corrección: compra ... era a crédito" y devolver las compras a estado 'completada' con su movimiento_caja_id original (ver respaldo).
