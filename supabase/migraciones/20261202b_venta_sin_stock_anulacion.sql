-- Vender sin stock + anulación (2-dic-2026).
-- Problema: al vender SIN stock el inventario topa en 0 (no descuenta lo que no había), pero al ANULAR esa venta
-- se devolvía la cantidad COMPLETA -> el stock quedaba inflado con unidades que nunca se descontaron.
-- Arreglo: al vender se anota lo que NO se pudo descontar (venta_stock_faltante) y al anular se devuelve
-- solo lo que de verdad se descontó. Ventas anteriores a este cambio no tienen anotación: se anulan igual que antes.
-- Las funciones se parchean con reemplazos EXACTOS (si el texto no coincide, no se cambia nada y da error).
-- Respaldo de las definiciones anteriores: tabla respaldo_funciones_20261202.

create table if not exists public.respaldo_funciones_20261202 (nombre text primary key, definicion text, creado timestamptz default now());
alter table public.respaldo_funciones_20261202 enable row level security;
insert into public.respaldo_funciones_20261202 (nombre, definicion)
select 'venta_registrar_atomica', pg_get_functiondef('public.venta_registrar_atomica(jsonb,jsonb,jsonb,jsonb,numeric,jsonb)'::regprocedure)
on conflict (nombre) do nothing;
insert into public.respaldo_funciones_20261202 (nombre, definicion)
select 'venta_anular_atomica', pg_get_functiondef('public.venta_anular_atomica(uuid,boolean,date)'::regprocedure)
on conflict (nombre) do nothing;

create table if not exists public.venta_stock_faltante (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,
  venta_id uuid not null,
  producto_id uuid not null,
  tipo text not null,
  cantidad numeric not null check (cantidad > 0),
  created_at timestamptz not null default now()
);
create index if not exists venta_stock_faltante_venta_idx on public.venta_stock_faltante (venta_id);
alter table public.venta_stock_faltante enable row level security;
drop policy if exists venta_stock_faltante_select on public.venta_stock_faltante;
create policy venta_stock_faltante_select on public.venta_stock_faltante for select to authenticated using (auth_user_id = (select auth.uid()));

do $$
declare d text; n text;
  a1 text := E'      update productos set stock_actual = greatest(0, coalesce(stock_actual, 0) - v_cant)\n       where id = (it->>''producto_id'')::uuid and auth_user_id = v_uid and tipo = ''producto'';';
  a2 text := E'        update productos set stock_actual = greatest(0, coalesce(stock_actual, 0) - ci.cantidad * v_cant)\n         where id = ci.producto_id and auth_user_id = v_uid and tipo = ''producto'';';
  b1 text := E'  -- 3) Estado (la base revisa devoluciones';
begin
  -- VENTA: anotar lo que no se pudo descontar (antes de descontar, con la fila bloqueada)
  select definicion into d from respaldo_funciones_20261202 where nombre = 'venta_registrar_atomica';
  if strpos(d, a1) = 0 or strpos(d, a2) = 0 then raise exception 'venta_registrar_atomica cambió: no se parchea'; end if;
  n := replace(d, a1, E'      -- Vender sin stock: se anota lo que NO se pudo descontar (para no devolverlo de más al anular)\n'
    || E'      insert into venta_stock_faltante (auth_user_id, venta_id, producto_id, tipo, cantidad)\n'
    || E'      select v_uid, v_id, p.id, ''producto'', round(v_cant - greatest(coalesce(p.stock_actual, 0), 0), 3)\n'
    || E'        from productos p where p.id = (it->>''producto_id'')::uuid and p.auth_user_id = v_uid and p.tipo = ''producto''\n'
    || E'         and v_tipo = ''producto'' and round(v_cant - greatest(coalesce(p.stock_actual, 0), 0), 3) > 0 for update;\n' || a1);
  n := replace(n, a2, E'        insert into venta_stock_faltante (auth_user_id, venta_id, producto_id, tipo, cantidad)\n'
    || E'        select v_uid, v_id, p.id, ''combo'', round(ci.cantidad * v_cant - greatest(coalesce(p.stock_actual, 0), 0), 3)\n'
    || E'          from productos p where p.id = ci.producto_id and p.auth_user_id = v_uid and p.tipo = ''producto''\n'
    || E'           and round(ci.cantidad * v_cant - greatest(coalesce(p.stock_actual, 0), 0), 3) > 0 for update;\n' || a2);
  execute n;
  -- ANULACIÓN: devolver solo lo que de verdad se descontó
  select definicion into d from respaldo_funciones_20261202 where nombre = 'venta_anular_atomica';
  if strpos(d, b1) = 0 then raise exception 'venta_anular_atomica cambió: no se parchea'; end if;
  n := replace(d, b1, E'  -- 2b) Lo vendido SIN stock nunca se descontó: se quita de lo devuelto (ventas desde el 02/12/2026)\n'
    || E'  for f in select x.producto_id, sum(x.cantidad) as c from venta_stock_faltante x\n'
    || E'            where x.venta_id = v.id and x.auth_user_id = v_uid and x.tipo in (''producto'', ''combo'') group by x.producto_id loop\n'
    || E'    update productos set stock_actual = greatest(0, round(coalesce(stock_actual, 0) - f.c, 3))\n'
    || E'     where id = f.producto_id and auth_user_id = v_uid and tipo = ''producto'';\n'
    || E'  end loop;\n' || b1);
  execute n;
end $$;
