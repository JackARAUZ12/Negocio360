-- Panel admin → "Actividad de clientes" (05-dic-2026).
-- Cuánto trabajó cada negocio en un rango de días (hoy, ayer, 7 días…): ventas, compras, gastos,
-- productos y clientes nuevos, proformas, abonos, cobros de agua, cierres de caja y cambios en bitácora.
-- CANDADOS
--   - SOLO LEE. No escribe ni cambia nada de ningún negocio.
--   - Solo el administrador activo (is_admin_activo) puede usarla.
--   - Lo de las sucursales/bodegas (cuentas técnicas) se suma a su negocio central.
--   - No cuenta cuentas de prueba, cuentas solo de Catálogo360 ni cuentas técnicas huérfanas.
--   - Rango máximo 92 días. Días según la hora de Nicaragua.
create or replace function public.admin_actividad_clientes(p_desde date default null, p_hasta date default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_hoy date := (now() at time zone 'America/Managua')::date;
  v_desde date := coalesce(p_desde, v_hoy);
  v_hasta date := coalesce(p_hasta, coalesce(p_desde, v_hoy));
  t0 timestamptz; t1 timestamptz;
  r jsonb;
begin
  if not public.is_admin_activo() then raise exception 'No autorizado.'; end if;
  if v_hasta < v_desde then raise exception 'La fecha final es anterior a la inicial.'; end if;
  if v_hasta - v_desde > 92 then raise exception 'El rango máximo es de 92 días.'; end if;
  t0 := (v_desde::timestamp) at time zone 'America/Managua';
  t1 := ((v_hasta + 1)::timestamp) at time zone 'America/Managua';

  with mapa as (   -- cuenta técnica de sucursal/bodega -> negocio central
    select s.auth_user_id_sucursal sub, s.auth_user_id_central central
    from sucursales s where s.es_central = false and s.auth_user_id_sucursal is not null and s.auth_user_id_central is not null
  ),
  excluir as (
    select auth_user_id from catalogo_suscripciones where es_independiente = true
    union select auth_user_id from cuentas_prueba
  ),
  cli as (
    select u.auth_user_id, u.nombre_negocio, u.nombre, u.apellido, u.estado_cuenta, u.plan, u.ultima_conexion
    from usuarios u
    where u.auth_user_id is not null
      and coalesce(u.email, '') !~* '@negocio360\.internal$'
      and not exists (select 1 from mapa m where m.sub = u.auth_user_id)
      and not exists (select 1 from excluir e where e.auth_user_id = u.auth_user_id)
  ),
  ev as (   -- cada registro hecho en el rango: (negocio, tipo, cuándo)
    select auth_user_id, case when estado = 'anulada' then 'ventas_anuladas' else 'ventas' end tipo, created_at from ventas where created_at >= t0 and created_at < t1
    union all select auth_user_id, 'compras', created_at from compras where created_at >= t0 and created_at < t1 and coalesce(estado, '') <> 'anulada'
    union all select auth_user_id, 'gastos', created_at from gastos where created_at >= t0 and created_at < t1 and coalesce(estado, '') <> 'cancelado'
    union all select auth_user_id, 'productos', created_at from productos where created_at >= t0 and created_at < t1
    union all select auth_user_id, 'clientes', created_at from clientes where created_at >= t0 and created_at < t1
    union all select auth_user_id, 'proformas', created_at from proformas where created_at >= t0 and created_at < t1
    union all select auth_user_id, 'abonos', created_at from creditos_pagos where created_at >= t0 and created_at < t1 and coalesce(estado, '') <> 'anulado'
    union all select auth_user_id, 'abonos', created_at from fiado_pagos where created_at >= t0 and created_at < t1
    union all select auth_user_id, 'cobros_agua', created_at from agua_cobros where created_at >= t0 and created_at < t1 and estado = 'aplicado'
    union all select auth_user_id, 'cierres_caja', created_at from cierres_caja where created_at >= t0 and created_at < t1
  ),
  evc as (
    select coalesce(m.central, e.auth_user_id) neg, e.tipo, e.created_at, (m.sub is not null) de_sucursal, e.auth_user_id cuenta
    from ev e left join mapa m on m.sub = e.auth_user_id
  ),
  bit as (  -- bitácora (auditoría): cambios hechos en pantallas, con quién y en qué módulo
    select coalesce(m.central, a.auth_user_id) neg, a.created_at, a.perfil_nombre,
           regexp_replace(coalesce(nullif(a.modulo, ''), a.tabla, 'otro'), '\.html$', '') modulo
    from auditoria_log a left join mapa m on m.sub = a.auth_user_id
    where a.created_at >= t0 and a.created_at < t1
  ),
  por_neg as (
    select neg,
      count(*) filter (where tipo = 'ventas') ventas,
      count(*) filter (where tipo = 'ventas_anuladas') ventas_anuladas,
      count(*) filter (where tipo = 'compras') compras,
      count(*) filter (where tipo = 'gastos') gastos,
      count(*) filter (where tipo = 'productos') productos,
      count(*) filter (where tipo = 'clientes') clientes,
      count(*) filter (where tipo = 'proformas') proformas,
      count(*) filter (where tipo = 'abonos') abonos,
      count(*) filter (where tipo = 'cobros_agua') cobros_agua,
      count(*) filter (where tipo = 'cierres_caja') cierres_caja,
      count(*) filter (where de_sucursal) de_sucursales,
      count(distinct cuenta) filter (where de_sucursal) sucursales_activas,
      max(created_at) ultimo,
      count(distinct (created_at at time zone 'America/Managua')::date) dias
    from evc group by neg
  ),
  bit_neg as (
    select neg, count(*) acciones, max(created_at) ultimo,
      count(distinct nullif(btrim(perfil_nombre), '')) personas,
      count(distinct (created_at at time zone 'America/Managua')::date) dias
    from bit group by neg
  ),
  bit_mod as (
    select neg, jsonb_object_agg(modulo, n) modulos from (
      select neg, modulo, count(*) n from bit group by neg, modulo
    ) x group by neg
  ),
  filas as (
    select c.*, p.ventas, p.ventas_anuladas, p.compras, p.gastos, p.productos, p.clientes, p.proformas, p.abonos,
      p.cobros_agua, p.cierres_caja, p.de_sucursales, p.sucursales_activas,
      b.acciones, b.personas, bm.modulos,
      greatest(p.ultimo, b.ultimo) ultimo,
      greatest(coalesce(p.dias, 0), coalesce(b.dias, 0)) dias
    from cli c
    left join por_neg p on p.neg = c.auth_user_id
    left join bit_neg b on b.neg = c.auth_user_id
    left join bit_mod bm on bm.neg = c.auth_user_id
  )
  select jsonb_build_object(
    'desde', v_desde, 'hasta', v_hasta, 'generado', now(),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', f.auth_user_id, 'negocio', f.nombre_negocio, 'nombre', btrim(coalesce(f.nombre, '') || ' ' || coalesce(f.apellido, '')),
        'estado', f.estado_cuenta, 'plan', f.plan, 'ultima_conexion', f.ultima_conexion,
        'ventas', coalesce(f.ventas, 0), 'ventas_anuladas', coalesce(f.ventas_anuladas, 0), 'compras', coalesce(f.compras, 0),
        'gastos', coalesce(f.gastos, 0), 'productos', coalesce(f.productos, 0), 'clientes', coalesce(f.clientes, 0),
        'proformas', coalesce(f.proformas, 0), 'abonos', coalesce(f.abonos, 0), 'cobros_agua', coalesce(f.cobros_agua, 0),
        'cierres_caja', coalesce(f.cierres_caja, 0), 'de_sucursales', coalesce(f.de_sucursales, 0),
        'sucursales_activas', coalesce(f.sucursales_activas, 0), 'acciones', coalesce(f.acciones, 0),
        'personas', coalesce(f.personas, 0), 'modulos', coalesce(f.modulos, '{}'::jsonb), 'ultimo', f.ultimo, 'dias', f.dias
      )) from filas f), '[]'::jsonb),
    'por_hora', (select jsonb_agg(jsonb_build_object('h', h, 'n', coalesce(n, 0)) order by h) from generate_series(0, 23) h
       left join (select extract(hour from created_at at time zone 'America/Managua')::int hh, count(*) n
                  from (select neg, created_at from evc union all select neg, created_at from bit) z
                  where neg in (select auth_user_id from cli) group by 1) q on q.hh = h),
    'por_dia', (select jsonb_agg(jsonb_build_object('d', d::date, 'negocios', coalesce(q.negocios, 0), 'n', coalesce(q.n, 0)) order by d)
       from generate_series(v_desde, v_hasta, interval '1 day') d
       left join (select (created_at at time zone 'America/Managua')::date dd, count(distinct neg) negocios, count(*) n
                  from (select neg, created_at from evc union all select neg, created_at from bit) z
                  where neg in (select auth_user_id from cli) group by 1) q on q.dd = d::date)
  ) into r;
  return r;
end $$;
revoke all on function public.admin_actividad_clientes(date, date) from public, anon;
grant execute on function public.admin_actividad_clientes(date, date) to authenticated;
