-- =====================================================================
-- Rendimiento de venta_registrar_atomica (auditoría SQL, P1–P3 aprobadas)
-- Solo AGREGA índices. No cambia ninguna función, dato, RLS ni permiso.
-- Medido en caliente (promedio de 50 repeticiones, cuenta más grande):
--   alerta de stock bajo  3.18 ms -> 0.064 ms
--   saldo de Caja         3.20 ms -> 0.036 ms
-- Para revertir:
--   drop index public.idx_dashboard_alertas_stock_bajo_ref;
--   drop index public.idx_mov_fin_saldo_encadenado;
--   drop index public.idx_sucursales_auth_user_id_sucursal;
-- =====================================================================
-- P1: handle_stock_bajo_alerta busca/actualiza la alerta sin leer de cada producto vendido.
create index if not exists idx_dashboard_alertas_stock_bajo_ref on public.dashboard_alertas (referencia_id) where tipo = 'stock_bajo' and leida = false;
-- P2: fn_encadenar_saldo_movimiento toma el último saldo (orden por created_at, id) en cada movimiento de Caja.
create index if not exists idx_mov_fin_saldo_encadenado on public.movimientos_financieros (auth_user_id, created_at desc, id desc) where estado = 'completado';
-- P3: las reglas de sucursales buscan la cuenta de la sucursal.
create index if not exists idx_sucursales_auth_user_id_sucursal on public.sucursales (auth_user_id_sucursal);
analyze public.dashboard_alertas;
analyze public.movimientos_financieros;
analyze public.sucursales;
