-- Ahorro de tráfico (egress) — 30-nov-2026. SOLO LECTURA, mismas reglas de acceso (SECURITY INVOKER: corre con los
-- permisos y RLS de quien pregunta, igual que las consultas que reemplaza). Devuelven el MISMO resultado ya sumado,
-- en vez de bajar miles de filas al navegador para sumarlas allá.
-- Las fechas se reciben como texto y se comparan igual que lo hacía la consulta anterior ('YYYY-MM-DD' convertido a fecha-hora).

-- 1) Dashboard: dona Productos/Servicios y Top 5 productos del período (antes: todos los ids de ventas + todas las líneas, 2 veces)
create or replace function public.dashboard_mes_productos(p_user uuid, p_desde text, p_hasta text, p_creado_por text default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with v as (
    select id from ventas
     where auth_user_id = p_user and estado = 'completada'
       and fecha >= p_desde::timestamptz and fecha <= p_hasta::timestamptz
       and (p_creado_por is null or creado_por_nombre = p_creado_por)
  ), d as (
    select dd.id, dd.producto_nombre, dd.cantidad, dd.subtotal, dd.tipo_item
      from venta_detalles dd where dd.auth_user_id = p_user and dd.venta_id in (select id from v)
  )
  select jsonb_build_object(
    'ventas', (select count(*) from v),
    'categorias', coalesce((select jsonb_object_agg(cat, tot) from (
        select case when tipo_item = 'servicio' then 'Servicios' else 'Productos' end cat, sum(coalesce(subtotal, 0)) tot
          from d group by 1) c), '{}'::jsonb),
    'top', coalesce((select jsonb_agg(jsonb_build_object('nombre', nombre, 'cantidad', cantidad, 'subtotal', subtotal) order by subtotal desc, primero) from (
        select coalesce(nullif(producto_nombre, ''), 'Sin nombre') nombre, sum(coalesce(cantidad, 0)) cantidad, sum(coalesce(subtotal, 0)) subtotal, min(id::text) primero
          from d where tipo_item = 'producto' group by 1 order by 3 desc, 4 limit 5) t), '[]'::jsonb),
    'lineas_producto', (select count(*) from d where tipo_item = 'producto'));
$$;
revoke all on function public.dashboard_mes_productos(uuid, text, text, text) from public, anon;
grant execute on function public.dashboard_mes_productos(uuid, text, text, text) to authenticated;

-- 2) Ventas → tarjetas del mes: totales agrupados por forma de pago (antes: todas las ventas del mes, fila por fila)
create or replace function public.ventas_resumen_periodo(p_user uuid, p_desde text, p_hasta_excl text, p_creado_por text default null)
returns table(estado_pago text, metodo_pago text, total numeric, impuesto numeric, ganancia numeric, n bigint)
language sql stable security invoker set search_path = public as $$
  select v.estado_pago, v.metodo_pago, sum(coalesce(v.total, 0)), sum(coalesce(v.impuesto, 0)), sum(coalesce(v.ganancia, 0)), count(*)
    from ventas v
   where v.auth_user_id = p_user and v.estado = 'completada'
     and v.fecha >= p_desde::timestamptz and v.fecha < p_hasta_excl::timestamptz
     and (p_creado_por is null or v.creado_por_nombre = p_creado_por)
   group by v.estado_pago, v.metodo_pago;
$$;
revoke all on function public.ventas_resumen_periodo(uuid, text, text, text) from public, anon;
grant execute on function public.ventas_resumen_periodo(uuid, text, text, text) to authenticated;
