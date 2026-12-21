-- Clientes: "total comprado" (total_compras) y "N° compras" (num_compras) siempre
-- calculados desde los datos reales:
--   total_compras = ventas completadas − lo devuelto de esas ventas (nunca < 0)
--   num_compras   = cantidad de ventas completadas
-- Antes eran un número acumulado que subía con cada venta pero NO bajaba al anular
-- ni al devolver (y algunas ventas no lo sumaban). Solo toca esas dos columnas
-- (no caja, bancos, inventario ni contabilidad).

create or replace function public._cliente_totales_calc(p_cliente uuid, out total numeric, out n integer)
language sql stable security definer set search_path to 'public' as $$
  select
    greatest(0,
      coalesce((select sum(v.total) from ventas v where v.cliente_id = p_cliente and v.estado = 'completada'), 0)
      - coalesce((select sum(d.total) from devoluciones_venta d join ventas v on v.id = d.venta_id
                  where v.cliente_id = p_cliente and v.estado = 'completada'), 0)),
    (select count(*)::int from ventas v where v.cliente_id = p_cliente and v.estado = 'completada');
$$;

-- Si la app (o cualquiera) escribe total_compras / num_compras, se reemplaza por el valor real.
create or replace function public._clientes_totales_reales() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare c record;
begin
  select * into c from public._cliente_totales_calc(new.id);
  new.total_compras := c.total; new.num_compras := c.n;
  return new;
end $$;

create or replace trigger trg_clientes_totales_reales before update on public.clientes
  for each row when (new.total_compras is distinct from old.total_compras or new.num_compras is distinct from old.num_compras)
  execute function public._clientes_totales_reales();

-- Recalcula un cliente (solo si cambió algo).
create or replace function public._cliente_totales_refrescar(p_cliente uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare c record;
begin
  if p_cliente is null then return; end if;
  select * into c from public._cliente_totales_calc(p_cliente);
  update public.clientes set total_compras = c.total, num_compras = c.n
   where id = p_cliente and (total_compras is distinct from c.total or num_compras is distinct from c.n);
end $$;

-- Venta nueva, anulada, borrada, o que cambió de total / cliente
create or replace function public._ventas_refrescar_cliente() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then perform public._cliente_totales_refrescar(new.cliente_id); end if;
  if tg_op in ('UPDATE', 'DELETE') and old.cliente_id is distinct from (case when tg_op = 'UPDATE' then new.cliente_id end) then
    perform public._cliente_totales_refrescar(old.cliente_id);
  end if;
  return null;
end $$;

create or replace trigger trg_ventas_refrescar_cliente after insert or delete or update of estado, total, cliente_id on public.ventas
  for each row execute function public._ventas_refrescar_cliente();

-- Devolución registrada (o borrada)
create or replace function public._devoluciones_refrescar_cliente() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare vid uuid := case when tg_op = 'DELETE' then old.venta_id else new.venta_id end;
begin
  perform public._cliente_totales_refrescar((select v.cliente_id from public.ventas v where v.id = vid));
  return null;
end $$;

create or replace trigger trg_devoluciones_refrescar_cliente after insert or delete on public.devoluciones_venta
  for each row execute function public._devoluciones_refrescar_cliente();

revoke all on function public._cliente_totales_calc(uuid) from public, anon, authenticated;
revoke all on function public._cliente_totales_refrescar(uuid) from public, anon, authenticated;

-- Corrección única de los clientes que hoy están mal
select public._cliente_totales_refrescar(c.id) from public.clientes c
 where exists (select 1 from public._cliente_totales_calc(c.id) x
               where x.total is distinct from coalesce(c.total_compras, 0) or x.n is distinct from coalesce(c.num_compras, 0));
