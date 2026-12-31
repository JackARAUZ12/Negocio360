-- ============================================================
-- 20261230n · Aprobaciones del dueño (plan Empresa)
-- El dueño/administrador elige qué acciones de un empleado necesitan su visto bueno
-- (todo viene APAGADO: nada cambia hasta que él lo active).
-- Dos formas: el administrador escribe su código en esa caja, o el empleado pide y el
-- administrador aprueba desde la bandeja (también con su código: el servidor lo verifica).
-- Una aprobación sirve UNA sola vez y vence a los 30 minutos.
-- No toca ventas, caja ni inventario: solo registra quién autorizó qué.
-- ============================================================

create table if not exists public.aprob_config (
  auth_user_id uuid primary key,          -- cuenta central del grupo
  reglas jsonb not null default '{}'::jsonb,
  actualizado_en timestamptz not null default now(),
  actualizado_por text
);
alter table public.aprob_config enable row level security;
revoke all on public.aprob_config from anon, authenticated;

create table if not exists public.aprob_solicitudes (
  id uuid primary key default gen_random_uuid(),
  central uuid not null,
  auth_user_id uuid not null,             -- cuenta donde se pidió (central o sucursal)
  sucursal text,
  tipo text not null check (tipo in ('descuento', 'anular', 'fiado', 'salida_caja')),
  resumen text not null,
  detalle jsonb not null default '{}'::jsonb,
  monto numeric(14,2),
  pedido_por text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'cancelada', 'usada')),
  metodo text check (metodo in ('codigo', 'bandeja')),
  resuelto_por text,
  resuelto_perfil uuid,
  motivo text,
  ref text,
  creado_en timestamptz not null default now(),
  resuelto_en timestamptz,
  usado_en timestamptz
);
create index if not exists aprob_solicitudes_central on public.aprob_solicitudes(central, estado, creado_en desc);
create index if not exists aprob_solicitudes_cuenta on public.aprob_solicitudes(auth_user_id, creado_en desc);
alter table public.aprob_solicitudes enable row level security;
revoke all on public.aprob_solicitudes from anon, authenticated;

-- plan Empresa en la cuenta central del grupo
create or replace function public._aprob_permitido(p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select u.plan = 'empresa' from usuarios u where u.auth_user_id = public._plan_cuenta_central(p_uid)), false);
$$;

create or replace function public._aprob_nombre_cuenta(p_uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select nombre from sucursales where auth_user_id_sucursal = p_uid and coalesce(es_central, false) = false limit 1),
                  (select nombre_comercial from configuracion_empresa where auth_user_id = p_uid), 'Principal');
$$;

-- reglas válidas (lo demás se descarta)
create or replace function public._aprob_limpiar(p jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare r jsonb := '{}'::jsonb; k text; o jsonb; v numeric;
begin
  foreach k in array array['descuento', 'anular', 'fiado', 'salida_caja'] loop
    o := coalesce(p->k, '{}'::jsonb);
    if jsonb_typeof(o) <> 'object' then o := '{}'::jsonb; end if;
    r := r || jsonb_build_object(k, jsonb_build_object('activo', coalesce((o->>'activo')::boolean, false)));
    if k = 'descuento' then
      v := case when coalesce(o->>'pct', '') ~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' then (o->>'pct')::numeric else 10 end;
      r := jsonb_set(r, array[k, 'pct'], to_jsonb(greatest(0, least(100, v))));
    elsif k in ('fiado', 'salida_caja') then
      v := case when coalesce(o->>'monto', '') ~ '^[0-9]{1,9}(\.[0-9]{1,2})?$' then (o->>'monto')::numeric else 0 end;
      r := jsonb_set(r, array[k, 'monto'], to_jsonb(round(v, 2)));
    end if;
  end loop;
  return r;
end $$;

-- lo que ve cualquier pantalla del grupo (para saber si debe pedir autorización)
create or replace function public.aprob_config_ver()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_central uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  v_central := public._auth_id_central_del_grupo();
  if not public._aprob_permitido(auth.uid()) then return jsonb_build_object('permitido', false); end if;
  return jsonb_build_object('permitido', true, 'es_central', v_central = auth.uid(),
    'reglas', public._aprob_limpiar(coalesce((select reglas from aprob_config where auth_user_id = v_central), '{}'::jsonb)));
end $$;

-- el administrador cambia las reglas (con su código)
create or replace function public.aprob_config_guardar(p_reglas jsonb, p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_central uuid; v jsonb; v_r jsonb;
begin
  if auth.uid() is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._aprob_permitido(auth.uid()) then raise exception 'Las aprobaciones vienen en el plan Empresa.' using errcode = 'P0001'; end if;
  v_central := public._auth_id_central_del_grupo();
  if v_central <> auth.uid() then raise exception 'Las reglas se cambian desde la cuenta principal.' using errcode = 'P0001'; end if;
  v := public._admin_verificar(v_central, p_pin, null, 'aprobaciones: cambiar reglas');
  if not coalesce((v->>'ok')::boolean, false) then return v; end if;
  v_r := public._aprob_limpiar(p_reglas);
  insert into aprob_config(auth_user_id, reglas, actualizado_por) values (v_central, v_r, v->>'nombre')
  on conflict (auth_user_id) do update set reglas = excluded.reglas, actualizado_en = now(), actualizado_por = excluded.actualizado_por;
  return jsonb_build_object('ok', true, 'reglas', v_r, 'por', v->>'nombre');
end $$;

-- validación común de una solicitud nueva
create or replace function public._aprob_validar(p_tipo text, p_resumen text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._aprob_permitido(auth.uid()) then raise exception 'Las aprobaciones vienen en el plan Empresa.' using errcode = 'P0001'; end if;
  if coalesce(p_tipo, '') not in ('descuento', 'anular', 'fiado', 'salida_caja') then raise exception 'Tipo de autorización no válido.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_resumen, ''))) < 3 then raise exception 'Falta el detalle de lo que se autoriza.' using errcode = 'P0001'; end if;
end $$;

-- el empleado pide autorización a distancia
create or replace function public.aprob_pedir(p_tipo text, p_resumen text, p_detalle jsonb, p_monto numeric, p_pedido_por text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_central uuid;
begin
  perform public._aprob_validar(p_tipo, p_resumen);
  v_central := public._auth_id_central_del_grupo();
  if (select count(*) from aprob_solicitudes where auth_user_id = auth.uid() and estado = 'pendiente' and creado_en > now() - interval '30 minutes') >= 10 then
    raise exception 'Ya hay 10 solicitudes esperando. Pide al administrador que las revise.' using errcode = 'P0001';
  end if;
  insert into aprob_solicitudes(central, auth_user_id, sucursal, tipo, resumen, detalle, monto, pedido_por, metodo)
  values (v_central, auth.uid(), public._aprob_nombre_cuenta(auth.uid()), p_tipo, left(btrim(p_resumen), 300),
          case when jsonb_typeof(p_detalle) = 'object' and length(p_detalle::text) < 4000 then p_detalle else '{}'::jsonb end,
          round(coalesce(p_monto, 0), 2), nullif(left(btrim(coalesce(p_pedido_por, '')), 80), ''), 'bandeja')
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- el empleado consulta cómo va su solicitud
create or replace function public.aprob_estado(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('estado', case when estado = 'pendiente' and creado_en < now() - interval '30 minutes' then 'vencida' else estado end,
           'resuelto_por', resuelto_por, 'motivo', motivo)
  from aprob_solicitudes where id = p_id and auth_user_id = auth.uid();
$$;

create or replace function public.aprob_cancelar(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  update aprob_solicitudes set estado = 'cancelada', resuelto_en = now() where id = p_id and auth_user_id = auth.uid() and estado = 'pendiente';
  return jsonb_build_object('ok', true);
end $$;

-- el administrador escribe su código en esa misma caja
create or replace function public.aprob_con_codigo(p_tipo text, p_resumen text, p_detalle jsonb, p_monto numeric, p_pedido_por text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_id uuid; v_central uuid;
begin
  perform public._aprob_validar(p_tipo, p_resumen);
  v_central := public._auth_id_central_del_grupo();
  v := public._admin_verificar(v_central, p_pin, null, 'aprobación: ' || p_tipo);
  if not coalesce((v->>'ok')::boolean, false) then return v; end if;
  insert into aprob_solicitudes(central, auth_user_id, sucursal, tipo, resumen, detalle, monto, pedido_por, estado, metodo, resuelto_por, resuelto_perfil, resuelto_en)
  values (v_central, auth.uid(), public._aprob_nombre_cuenta(auth.uid()), p_tipo, left(btrim(p_resumen), 300),
          case when jsonb_typeof(p_detalle) = 'object' and length(p_detalle::text) < 4000 then p_detalle else '{}'::jsonb end,
          round(coalesce(p_monto, 0), 2), nullif(left(btrim(coalesce(p_pedido_por, '')), 80), ''), 'aprobada', 'codigo', v->>'nombre', (v->>'perfil_id')::uuid, now())
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'por', v->>'nombre');
end $$;

-- usar una aprobación (una sola vez, máximo 30 minutos después de aprobada)
create or replace function public.aprob_usar(p_id uuid, p_ref text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select * into v from aprob_solicitudes where id = p_id and auth_user_id = auth.uid() for update;
  if v.id is null then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if v.estado <> 'aprobada' then return jsonb_build_object('ok', false, 'motivo', v.estado); end if;
  if v.resuelto_en < now() - interval '30 minutes' then return jsonb_build_object('ok', false, 'motivo', 'vencida'); end if;
  update aprob_solicitudes set estado = 'usada', usado_en = now(), ref = nullif(left(coalesce(p_ref, ''), 80), '') where id = v.id;
  return jsonb_build_object('ok', true, 'por', v.resuelto_por);
end $$;

-- bandeja del administrador (todo el grupo)
create or replace function public.aprob_bandeja(p_vista text default 'pendientes')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_central uuid;
begin
  if auth.uid() is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._aprob_permitido(auth.uid()) then return jsonb_build_object('permitido', false); end if;
  v_central := public._auth_id_central_del_grupo();
  return jsonb_build_object('permitido', true,
    'pendientes', (select count(*) from aprob_solicitudes where central = v_central and estado = 'pendiente' and creado_en > now() - interval '30 minutes'),
    'lista', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'tipo', tipo, 'resumen', resumen, 'detalle', detalle, 'monto', monto, 'pedido_por', pedido_por,
                 'sucursal', sucursal, 'estado', case when estado = 'pendiente' and creado_en < now() - interval '30 minutes' then 'vencida' else estado end,
                 'metodo', metodo, 'resuelto_por', resuelto_por, 'motivo', motivo, 'creado_en', creado_en, 'resuelto_en', resuelto_en) order by creado_en desc), '[]')
              from (select * from aprob_solicitudes where central = v_central
                      and (case when p_vista = 'pendientes' then estado = 'pendiente' and creado_en > now() - interval '30 minutes'
                                else creado_en > now() - interval '7 days' end)
                    order by creado_en desc limit 200) x));
end $$;

-- el administrador aprueba o rechaza desde la bandeja (con su código)
create or replace function public.aprob_resolver(p_id uuid, p_aprobar boolean, p_pin text, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_central uuid; v jsonb; s record;
begin
  if auth.uid() is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  v_central := public._auth_id_central_del_grupo();
  select * into s from aprob_solicitudes where id = p_id and central = v_central for update;
  if s.id is null then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if s.estado <> 'pendiente' or s.creado_en < now() - interval '30 minutes' then
    return jsonb_build_object('ok', false, 'motivo', 'ya_resuelta', 'estado', case when s.estado = 'pendiente' then 'vencida' else s.estado end);
  end if;
  v := public._admin_verificar(v_central, p_pin, null, 'aprobación: ' || s.tipo);
  if not coalesce((v->>'ok')::boolean, false) then return v; end if;
  update aprob_solicitudes set estado = case when p_aprobar then 'aprobada' else 'rechazada' end, resuelto_por = v->>'nombre',
    resuelto_perfil = (v->>'perfil_id')::uuid, resuelto_en = now(), motivo = nullif(left(btrim(coalesce(p_motivo, '')), 200), '')
  where id = s.id;
  return jsonb_build_object('ok', true, 'estado', case when p_aprobar then 'aprobada' else 'rechazada' end, 'por', v->>'nombre');
end $$;

revoke all on function public._aprob_permitido(uuid) from public, anon, authenticated;
revoke all on function public._aprob_nombre_cuenta(uuid) from public, anon, authenticated;
revoke all on function public._aprob_limpiar(jsonb) from public, anon, authenticated;
revoke all on function public._aprob_validar(text, text) from public, anon, authenticated;
revoke all on function public.aprob_config_ver() from public, anon;
grant execute on function public.aprob_config_ver() to authenticated;
revoke all on function public.aprob_config_guardar(jsonb, text) from public, anon;
grant execute on function public.aprob_config_guardar(jsonb, text) to authenticated;
revoke all on function public.aprob_pedir(text, text, jsonb, numeric, text) from public, anon;
grant execute on function public.aprob_pedir(text, text, jsonb, numeric, text) to authenticated;
revoke all on function public.aprob_estado(uuid) from public, anon;
grant execute on function public.aprob_estado(uuid) to authenticated;
revoke all on function public.aprob_cancelar(uuid) from public, anon;
grant execute on function public.aprob_cancelar(uuid) to authenticated;
revoke all on function public.aprob_con_codigo(text, text, jsonb, numeric, text, text) from public, anon;
grant execute on function public.aprob_con_codigo(text, text, jsonb, numeric, text, text) to authenticated;
revoke all on function public.aprob_usar(uuid, text) from public, anon;
grant execute on function public.aprob_usar(uuid, text) to authenticated;
revoke all on function public.aprob_bandeja(text) from public, anon;
grant execute on function public.aprob_bandeja(text) to authenticated;
revoke all on function public.aprob_resolver(uuid, boolean, text, text) from public, anon;
grant execute on function public.aprob_resolver(uuid, boolean, text, text) to authenticated;
