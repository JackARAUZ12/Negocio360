-- Dispositivos autorizados (OPCIONAL, apagado por defecto).
-- Permite limitar un perfil (no admin) a equipos concretos. Solo suma tablas/funciones
-- nuevas y una columna con valor false: sin activar, nada cambia para ningún cliente.
alter table public.usuarios add column if not exists dispositivos_habilitado boolean not null default false;

create table if not exists public.dispositivos_autorizados (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,           -- cuenta central del grupo
  nombre text not null,
  token_hash text not null,
  activo boolean not null default true,
  autorizado_por text,
  ultimo_uso timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists dispositivos_autorizados_token_uq on public.dispositivos_autorizados(token_hash);
create index if not exists dispositivos_autorizados_cta_idx on public.dispositivos_autorizados(auth_user_id);

create table if not exists public.perfil_dispositivos (
  perfil_id uuid not null references public.perfiles_acceso(id) on delete cascade,
  dispositivo_id uuid not null references public.dispositivos_autorizados(id) on delete cascade,
  auth_user_id uuid not null,
  primary key (perfil_id, dispositivo_id)
);
create index if not exists perfil_dispositivos_cta_idx on public.perfil_dispositivos(auth_user_id);

alter table public.dispositivos_autorizados enable row level security;
alter table public.perfil_dispositivos enable row level security;
-- Solo lectura propia (sin token_hash útil); toda escritura pasa por las funciones.
drop policy if exists disp_aut_sel on public.dispositivos_autorizados;
create policy disp_aut_sel on public.dispositivos_autorizados for select to authenticated using (auth_user_id = (select auth.uid()));
drop policy if exists perfil_disp_sel on public.perfil_dispositivos;
create policy perfil_disp_sel on public.perfil_dispositivos for select to authenticated using (auth_user_id = (select auth.uid()));
revoke all on public.dispositivos_autorizados, public.perfil_dispositivos from anon;
revoke insert, update, delete on public.dispositivos_autorizados, public.perfil_dispositivos from authenticated;
revoke select (token_hash) on public.dispositivos_autorizados from authenticated;

-- Estado para el equipo actual.
create or replace function public.dispositivos_estado(p_token text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_c uuid; v_dev uuid; v_map jsonb;
begin
  if auth.uid() is null then return jsonb_build_object('habilitado', false); end if;
  v_c := public._auth_id_central_del_grupo();
  if not coalesce((select dispositivos_habilitado from usuarios where auth_user_id = v_c), false) then
    return jsonb_build_object('habilitado', false);
  end if;
  if p_token is not null and length(p_token) between 20 and 200 then
    select id into v_dev from dispositivos_autorizados
     where auth_user_id = v_c and activo and token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
    if v_dev is not null then
      update dispositivos_autorizados set ultimo_uso = now()
       where id = v_dev and (ultimo_uso is null or ultimo_uso < now() - interval '10 minutes');
    end if;
  end if;
  select coalesce(jsonb_object_agg(x.perfil_id, x.ids), '{}'::jsonb) into v_map from (
    select pd.perfil_id, coalesce(jsonb_agg(pd.dispositivo_id) filter (where d.activo), '[]'::jsonb) ids
      from perfil_dispositivos pd join dispositivos_autorizados d on d.id = pd.dispositivo_id
     where pd.auth_user_id = v_c group by pd.perfil_id) x;
  return jsonb_build_object('habilitado', true, 'dispositivo_id', v_dev, 'restringidos', v_map);
end $$;

-- Autorizar ESTE equipo con el código de un administrador.
create or replace function public.dispositivos_autorizar(p_perfil_id uuid, p_pin text, p_nombre text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_c uuid; r jsonb; v_quien text; v_tok text; v_id uuid; v_nom text := left(btrim(coalesce(p_nombre,'')), 60);
begin
  if auth.uid() is null then raise exception 'Sin sesión activa'; end if;
  v_c := public._auth_id_central_del_grupo();
  if not coalesce((select dispositivos_habilitado from usuarios where auth_user_id = v_c), false) then
    return jsonb_build_object('ok', false, 'motivo', 'desactivado'); end if;
  select nombre into v_quien from perfiles_acceso where id = p_perfil_id and auth_user_id = v_c and tipo = 'admin' and activo;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'admin'); end if;
  r := public._admin_verificar(v_c, p_pin, p_perfil_id, 'autorizar dispositivo');
  if not coalesce((r ->> 'ok')::boolean, false) then return r; end if;
  if v_nom = '' then v_nom := 'Equipo'; end if;
  v_tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into dispositivos_autorizados (auth_user_id, nombre, token_hash, autorizado_por)
  values (v_c, v_nom, encode(extensions.digest(v_tok, 'sha256'), 'hex'), left(v_quien, 120)) returning id into v_id;
  return jsonb_build_object('ok', true, 'token', v_tok, 'id', v_id, 'nombre', v_nom);
end $$;

create or replace function public.dispositivos_listar()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c uuid;
begin
  if auth.uid() is null then return '[]'::jsonb; end if;
  v_c := public._auth_id_central_del_grupo();
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'nombre', d.nombre, 'activo', d.activo,
      'autorizado_por', d.autorizado_por, 'ultimo_uso', d.ultimo_uso, 'created_at', d.created_at,
      'perfiles', (select coalesce(jsonb_agg(pd.perfil_id), '[]'::jsonb) from perfil_dispositivos pd where pd.dispositivo_id = d.id))
      order by d.created_at) from dispositivos_autorizados d where d.auth_user_id = v_c), '[]'::jsonb);
end $$;

-- Define en qué equipos puede usarse un perfil. Lista vacía = sin límite (cualquier equipo).
create or replace function public.dispositivos_asignar(p_perfil_id uuid, p_dispositivos uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c uuid; v_tipo text;
begin
  if auth.uid() is null then raise exception 'Sin sesión activa'; end if;
  v_c := public._auth_id_central_del_grupo();
  select tipo into v_tipo from perfiles_acceso where id = p_perfil_id and auth_user_id = v_c;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'perfil'); end if;
  if v_tipo = 'admin' then return jsonb_build_object('ok', false, 'motivo', 'admin'); end if;
  if exists (select 1 from unnest(coalesce(p_dispositivos, '{}')) u(i) where not exists
      (select 1 from dispositivos_autorizados d where d.id = u.i and d.auth_user_id = v_c)) then
    return jsonb_build_object('ok', false, 'motivo', 'dispositivo'); end if;
  delete from perfil_dispositivos where perfil_id = p_perfil_id and auth_user_id = v_c;
  insert into perfil_dispositivos (perfil_id, dispositivo_id, auth_user_id)
    select p_perfil_id, i, v_c from (select distinct unnest(coalesce(p_dispositivos, '{}')) i) s;
  return jsonb_build_object('ok', true);
end $$;

-- Quitar un equipo (deja de valer en segundos; los perfiles ligados solo a él quedan sin equipo hasta reasignarlos).
create or replace function public.dispositivos_revocar(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión activa'; end if;
  v_c := public._auth_id_central_del_grupo();
  update dispositivos_autorizados set activo = false where id = p_id and auth_user_id = v_c;
  return jsonb_build_object('ok', found);
end $$;

revoke all on function public.dispositivos_estado(text), public.dispositivos_autorizar(uuid,text,text),
  public.dispositivos_listar(), public.dispositivos_asignar(uuid,uuid[]), public.dispositivos_revocar(uuid) from public, anon;
grant execute on function public.dispositivos_estado(text), public.dispositivos_autorizar(uuid,text,text),
  public.dispositivos_listar(), public.dispositivos_asignar(uuid,uuid[]), public.dispositivos_revocar(uuid) to authenticated;
