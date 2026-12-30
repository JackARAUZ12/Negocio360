-- Respaldo (solo lectura para el administrador) de 10 cuentas del plan clásico
-- sin conexión por más de 3 meses, ANTES de eliminarlas (autorizado por Jack, 2026-12-30).
create table if not exists public.respaldo_cuentas_eliminadas (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,
  tabla text not null,
  datos jsonb not null,
  respaldado_en timestamptz not null default now()
);
alter table public.respaldo_cuentas_eliminadas enable row level security;   -- sin políticas: nadie por la API
revoke all on public.respaldo_cuentas_eliminadas from anon, authenticated;

do $$
declare
  uids uuid[] := array[
    '2ee7d888-c36b-4d84-a3d2-66947ef65c0b','b52d40a4-157c-420e-bec5-53ae246ca7e5','0d0b6731-9a7c-4301-a3e9-050ae4a84b2b',
    'a26c6a47-ff77-4a56-95e6-2f6998750634','660ae0c3-c2c9-440d-9f06-de2f5f5f658d','9613d652-59be-405d-adc9-7b42983a3d60',
    '6dc79244-1a05-4557-8182-6683c4a03c1d','b74448d1-da60-4c60-8308-d6c95cd89bdd','e333aeac-d464-4671-8c4b-90a434c163fa',
    'a52760fb-696b-4ed8-9726-e2603788d6b9']::uuid[];
  r record;
begin
  if exists (select 1 from public.respaldo_cuentas_eliminadas) then return; end if;  -- idempotente
  for r in
    select c.table_name, c.column_name from information_schema.columns c
    join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name and t.table_type='BASE TABLE'
    where c.table_schema='public' and c.column_name in ('auth_user_id','created_by','owner_id','user_id')
      and c.table_name <> 'respaldo_cuentas_eliminadas' and c.data_type='uuid'
  loop
    execute format(
      'insert into public.respaldo_cuentas_eliminadas(auth_user_id,tabla,datos) select %I, %L, to_jsonb(x) from public.%I x where %I = any($1)',
      r.column_name, r.table_name, r.table_name, r.column_name) using uids;
  end loop;
  insert into public.respaldo_cuentas_eliminadas(auth_user_id,tabla,datos)
    select id, 'auth.users(email)', jsonb_build_object('email', email, 'created_at', created_at) from auth.users where id = any(uids);
end $$;
