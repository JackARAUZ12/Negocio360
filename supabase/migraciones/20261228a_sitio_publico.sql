-- Página pública (index.html) administrable desde el panel de administrador.
-- Aditiva: 2 tablas nuevas + 3 funciones nuevas. No toca ningún dato existente.
-- - sitio_publico: el contenido publicado (textos, planes, preguntas...) en un JSON.
--   Lectura pública (la página la ve cualquiera); NADIE escribe directo.
-- - sitio_publico_historial: copia de cada versión anterior, para poder volver atrás.
-- - Solo un administrador activo (is_admin_activo) puede publicar o restaurar.
-- - Candado de versión: si dos personas editan a la vez, el segundo no pisa al primero.

create table if not exists public.sitio_publico (
  id text primary key,
  contenido jsonb not null,
  version integer not null default 1,
  actualizado_en timestamptz not null default now(),
  actualizado_por text
);
alter table public.sitio_publico enable row level security;
drop policy if exists sitio_publico_lectura on public.sitio_publico;
create policy sitio_publico_lectura on public.sitio_publico for select to anon, authenticated using (true);
revoke insert, update, delete on public.sitio_publico from anon, authenticated;
grant select on public.sitio_publico to anon, authenticated;

create table if not exists public.sitio_publico_historial (
  id bigserial primary key,
  sitio_id text not null,
  version integer not null,
  contenido jsonb not null,
  guardado_en timestamptz not null default now(),
  guardado_por text
);
create index if not exists sitio_publico_historial_idx on public.sitio_publico_historial(sitio_id, id desc);
alter table public.sitio_publico_historial enable row level security;
revoke all on public.sitio_publico_historial from anon, authenticated;

-- Publicar una versión nueva. p_version_base = la versión que el editor tenía abierta (0 si nunca se publicó).
create or replace function public.sitio_publico_guardar(p_id text, p_contenido jsonb, p_version_base integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_actual public.sitio_publico%rowtype; v_quien text := auth.jwt() ->> 'email'; v_nueva integer;
begin
  if not public.is_admin_activo() then raise exception 'Solo un administrador puede publicar la página.'; end if;
  if coalesce(p_id,'') !~ '^[a-z0-9_-]{1,40}$' then raise exception 'Página no válida.'; end if;
  if p_contenido is null or jsonb_typeof(p_contenido) <> 'object' then raise exception 'Contenido no válido.'; end if;
  if octet_length(p_contenido::text) > 400000 then raise exception 'El contenido es demasiado grande.'; end if;

  select * into v_actual from public.sitio_publico where id = p_id for update;
  if found then
    if v_actual.version <> coalesce(p_version_base, -1) then
      raise exception 'CONFLICTO: alguien más publicó cambios (versión %). Recarga para no perder nada.', v_actual.version;
    end if;
    insert into public.sitio_publico_historial(sitio_id, version, contenido, guardado_en, guardado_por)
    values (p_id, v_actual.version, v_actual.contenido, v_actual.actualizado_en, v_actual.actualizado_por);
    v_nueva := v_actual.version + 1;
    update public.sitio_publico set contenido = p_contenido, version = v_nueva, actualizado_en = now(), actualizado_por = v_quien where id = p_id;
  else
    if coalesce(p_version_base, 0) <> 0 then
      raise exception 'CONFLICTO: la página no existe todavía. Recarga.';
    end if;
    v_nueva := 1;
    insert into public.sitio_publico(id, contenido, version, actualizado_en, actualizado_por) values (p_id, p_contenido, 1, now(), v_quien);
  end if;

  -- Se guardan las últimas 60 versiones
  delete from public.sitio_publico_historial h where h.sitio_id = p_id
    and h.id not in (select id from public.sitio_publico_historial where sitio_id = p_id order by id desc limit 60);

  return jsonb_build_object('ok', true, 'version', v_nueva, 'actualizado_en', now());
end $$;

-- Lista de versiones anteriores (sin el contenido, para que sea liviana).
create or replace function public.sitio_publico_historial_listar(p_id text)
returns table(id bigint, version integer, guardado_en timestamptz, guardado_por text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin_activo() then raise exception 'Solo un administrador.'; end if;
  return query select h.id, h.version, h.guardado_en, h.guardado_por from public.sitio_publico_historial h
    where h.sitio_id = p_id order by h.id desc limit 60;
end $$;

-- Contenido de una versión anterior (para cargarla en el editor y revisarla antes de publicarla).
create or replace function public.sitio_publico_historial_obtener(p_hist_id bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_admin_activo() then raise exception 'Solo un administrador.'; end if;
  select h.contenido into r from public.sitio_publico_historial h where h.id = p_hist_id;
  return r;
end $$;

revoke all on function public.sitio_publico_guardar(text, jsonb, integer), public.sitio_publico_historial_listar(text), public.sitio_publico_historial_obtener(bigint) from public, anon;
grant execute on function public.sitio_publico_guardar(text, jsonb, integer), public.sitio_publico_historial_listar(text), public.sitio_publico_historial_obtener(bigint) to authenticated;
