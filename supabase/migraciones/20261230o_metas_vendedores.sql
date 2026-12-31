-- ============================================================
-- 20261230o · Metas mensuales por vendedor (plan Empresa)
-- Solo guarda la meta (C$) de cada vendedor por mes. El avance se calcula con
-- reporte_vendedores (mismos números del reporte: completadas menos devoluciones).
-- No toca ventas, caja ni inventario.
-- ============================================================
create table if not exists public.vendedor_metas (
  auth_user_id uuid not null,
  vendedor_id uuid not null references public.vendedores(id) on delete cascade,
  mes date not null check (extract(day from mes) = 1),
  meta numeric(14,2) not null check (meta >= 0),
  actualizado_en timestamptz not null default now(),
  primary key (auth_user_id, vendedor_id, mes)
);
alter table public.vendedor_metas enable row level security;
revoke all on public.vendedor_metas from anon, authenticated;

create or replace function public.metas_ver(p_mes date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_mes date := date_trunc('month', coalesce(p_mes, public._hoy_managua()))::date;
begin
  if auth.uid() is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._aprob_permitido(auth.uid()) then return jsonb_build_object('permitido', false); end if;
  return jsonb_build_object('permitido', true, 'mes', v_mes, 'hoy', public._hoy_managua(),
    'metas', coalesce((select jsonb_object_agg(vendedor_id, meta) from vendedor_metas where auth_user_id = auth.uid() and mes = v_mes), '{}'::jsonb));
end $$;

create or replace function public.metas_guardar(p_mes date, p_metas jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_mes date := date_trunc('month', p_mes)::date; e record; n int := 0;
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._aprob_permitido(v_uid) then raise exception 'Las metas vienen en el plan Empresa.' using errcode = 'P0001'; end if;
  if v_mes is null or v_mes < date_trunc('month', public._hoy_managua())::date - interval '12 months' or v_mes > date_trunc('month', public._hoy_managua())::date + interval '12 months' then
    raise exception 'Elige un mes válido.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_metas) is distinct from 'object' then raise exception 'Datos no válidos.' using errcode = 'P0001'; end if;
  for e in select key, value from jsonb_each_text(p_metas) limit 500 loop
    if e.key !~ '^[0-9a-f-]{36}$' or not exists (select 1 from vendedores where id = e.key::uuid and auth_user_id = v_uid) then
      raise exception 'Algún vendedor no es de esta cuenta. Recarga la pantalla.' using errcode = 'P0001';
    end if;
    if coalesce(e.value, '') = '' or e.value = '0' then
      delete from vendedor_metas where auth_user_id = v_uid and vendedor_id = e.key::uuid and mes = v_mes;
    elsif e.value ~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
      insert into vendedor_metas(auth_user_id, vendedor_id, mes, meta) values (v_uid, e.key::uuid, v_mes, round(e.value::numeric, 2))
      on conflict (auth_user_id, vendedor_id, mes) do update set meta = excluded.meta, actualizado_en = now();
      n := n + 1;
    else
      raise exception 'Revisa las metas: solo números (hasta 2 decimales).' using errcode = 'P0001';
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'guardadas', n, 'mes', v_mes);
end $$;

revoke all on function public.metas_ver(date) from public, anon;
grant execute on function public.metas_ver(date) to authenticated;
revoke all on function public.metas_guardar(date, jsonb) from public, anon;
grant execute on function public.metas_guardar(date, jsonb) to authenticated;
