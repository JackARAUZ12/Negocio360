-- =====================================================================
-- MOTOR DE PLANES + PLAN NEGOCIO (US$10)  ·  29-dic-2026
-- Reglas:
--   * El plan actual de los clientes ("premium" = Clásico) NO cambia:
--     plan_efectivo() devuelve "todo permitido, sin límites nuevos".
--   * Los candados solo actúan sobre cuentas con plan 'negocio'
--     (y lo que se agregue después al catálogo). Ninguna otra cuenta
--     pasa por ellos.
--   * Nada se borra: si una cuenta llega a un límite, solo no puede
--     crear uno más.
-- =====================================================================

-- 1) Catálogo de planes (lectura para todos; cambios solo administrador)
create table if not exists public.planes_catalogo (
  clave              text primary key,
  nombre             text not null,
  precio_mensual     numeric(10,2) not null default 0,
  orden              int not null default 0,
  limites            jsonb not null default '{}'::jsonb,       -- {"usuarios":3,"sucursales":0,"bodegas":1,"rubros":1,"negocios":0}
  precios_adicionales jsonb not null default '{}'::jsonb,      -- {"usuario":2,"bodega":5,...}
  modulos_excluidos  text[] not null default '{}',             -- llaves de modulos-registro.js que el plan no trae
  flags_excluidos    text[] not null default '{}',             -- interruptores de configuracion_empresa que no se pueden encender
  rubros_permitidos  text[] not null default '{}',             -- interruptores de rubro que cuentan contra limites.rubros
  descripcion        text,
  actualizado_en     timestamptz not null default now()
);
alter table public.planes_catalogo enable row level security;
drop policy if exists planes_catalogo_leer on public.planes_catalogo;
create policy planes_catalogo_leer on public.planes_catalogo for select to authenticated, anon using (true);
drop policy if exists planes_catalogo_admin on public.planes_catalogo;
create policy planes_catalogo_admin on public.planes_catalogo for all to authenticated using (public.is_admin_activo()) with check (public.is_admin_activo());

insert into public.planes_catalogo (clave, nombre, precio_mensual, orden, limites, precios_adicionales, modulos_excluidos, flags_excluidos, rubros_permitidos, descripcion) values
 ('premium', 'Clásico', 10, 90, '{}'::jsonb, '{}'::jsonb, '{}', '{}', '{}', 'Clientes actuales. Todo lo que ya tienen, sin límites nuevos, para siempre.'),
 ('basico', 'Base', 5, 10, '{"usuarios":2}'::jsonb, '{"usuario":1}'::jsonb, '{}', '{}', '{}', 'Sistema sencillo: vender, inventario, caja, fiado y reportes.'),
 ('negocio', 'Negocio', 10, 20,
   '{"usuarios":3,"sucursales":0,"bodegas":1,"rubros":1,"negocios":0}'::jsonb,
   '{"usuario":2,"bodega":5,"rubro":5,"catalogo360":3}'::jsonb,
   array['salarios','contabilidad','auditoria','asistente','activos','produccion','rutas','consulta_inventario','catalogo360','comisiones','puntos','recepcion','negocios_vinculados'],
   array['usa_modulo_comisiones','usa_puntos','usa_modulo_recepcion','usa_negocios_vinculados','usa_modulo_transporte','usa_modulo_mensajeria','usa_modulo_clinica','usa_modulo_microfinanciera'],
   array['usa_modulo_hotel','usa_modulo_restaurante','usa_modulo_farmacia','usa_modulo_veterinaria','usa_modulo_insumos','usa_modulo_agro','usa_modulo_agua','usa_modulo_taller','usa_modulo_panaderia'],
   'Negocio de un local: el Negocio360 completo para el día a día, con 3 usuarios, 1 bodega y 1 paquete de rubro.')
on conflict (clave) do nothing;

-- 2) Adicionales comprados por cada cuenta (solo el administrador los cambia)
create table if not exists public.cuenta_adicionales (
  auth_user_id    uuid not null,
  tipo            text not null check (tipo in ('usuario','sucursal','bodega','rubro','negocio','catalogo360','ia')),
  cantidad        int not null default 0 check (cantidad between 0 and 1000),
  actualizado_en  timestamptz not null default now(),
  actualizado_por text,
  primary key (auth_user_id, tipo)
);
alter table public.cuenta_adicionales enable row level security;
drop policy if exists cuenta_adicionales_leer on public.cuenta_adicionales;
create policy cuenta_adicionales_leer on public.cuenta_adicionales for select to authenticated using (auth_user_id = auth.uid() or public.is_admin_activo());
-- (sin políticas de escritura: solo por admin_plan_* con SECURITY DEFINER)

create table if not exists public.cuenta_plan_historial (
  id           uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,
  cambio       text not null,
  detalle      jsonb,
  por          text,
  en           timestamptz not null default now()
);
create index if not exists cuenta_plan_historial_uid on public.cuenta_plan_historial (auth_user_id, en desc);
alter table public.cuenta_plan_historial enable row level security;
drop policy if exists cuenta_plan_historial_admin on public.cuenta_plan_historial;
create policy cuenta_plan_historial_admin on public.cuenta_plan_historial for select to authenticated using (public.is_admin_activo());

-- 3) La cuenta "dueña" del plan: una sucursal o bodega usa el plan de su Central
create or replace function public._plan_cuenta_central(p_uid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select s.auth_user_id_central from public.sucursales s where s.auth_user_id_sucursal = p_uid and s.es_central = false limit 1), p_uid);
$$;
revoke all on function public._plan_cuenta_central(uuid) from public, anon, authenticated;

-- 4) Plan efectivo: plan + adicionales + uso. "premium" = todo permitido.
create or replace function public.plan_efectivo(p_uid uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := coalesce(p_uid, auth.uid()); v_central uuid; v_plan text; u record; c record;
  ad jsonb := '{}'::jsonb; lim jsonb := '{}'::jsonb; uso jsonb; v_excl text[]; v_total numeric; v_rub int := 0; f text; cfg jsonb;
begin
  if v_uid is null then return jsonb_build_object('plan', null, 'clasico', true); end if;
  if p_uid is not null and p_uid <> auth.uid() and not public.is_admin_activo() then raise exception 'No autorizado'; end if;
  v_central := public._plan_cuenta_central(v_uid);
  select plan, limite_perfiles, limite_negocios into u from public.usuarios where auth_user_id = v_central;
  v_plan := coalesce(u.plan, 'premium');
  select * into c from public.planes_catalogo where clave = v_plan;
  -- Clásico (y cualquier plan sin reglas): todo permitido, como siempre
  if v_plan in ('premium', 'catalogo360') or c.clave is null or (cardinality(c.modulos_excluidos) = 0 and cardinality(c.flags_excluidos) = 0 and c.limites = '{}'::jsonb) then
    return jsonb_build_object('plan', v_plan, 'nombre', coalesce(c.nombre, 'Clásico'), 'clasico', true, 'central', v_central,
      'excluidos', '[]'::jsonb, 'flags_excluidos', '[]'::jsonb, 'rubros_permitidos', '[]'::jsonb, 'limites', '{}'::jsonb);
  end if;
  select coalesce(jsonb_object_agg(tipo, cantidad), '{}'::jsonb) into ad from public.cuenta_adicionales where auth_user_id = v_central;
  lim := jsonb_build_object(
    'usuarios',   coalesce(u.limite_perfiles, (c.limites->>'usuarios')::int, 0),
    'sucursales', coalesce((c.limites->>'sucursales')::int, 0) + coalesce((ad->>'sucursal')::int, 0),
    'bodegas',    coalesce((c.limites->>'bodegas')::int, 0)    + coalesce((ad->>'bodega')::int, 0),
    'rubros',     coalesce((c.limites->>'rubros')::int, 0)     + coalesce((ad->>'rubro')::int, 0),
    'negocios',   coalesce((c.limites->>'negocios')::int, 0)   + coalesce((ad->>'negocio')::int, 0));
  v_excl := c.modulos_excluidos;
  if coalesce((ad->>'catalogo360')::int, 0) > 0 then v_excl := array_remove(v_excl, 'catalogo360'); end if;
  select to_jsonb(ce) into cfg from public.configuracion_empresa ce where ce.auth_user_id = v_central;
  foreach f in array c.rubros_permitidos loop
    if coalesce((cfg->>f)::boolean, false) then v_rub := v_rub + 1; end if;
  end loop;
  uso := jsonb_build_object(
    'usuarios',   (select count(*) from public.perfiles_acceso p where p.auth_user_id = v_central and p.activo),
    'sucursales', (select count(*) from public.sucursales s where s.auth_user_id_central = v_central and not s.es_central and s.tipo = 'sucursal' and s.activa),
    'bodegas',    (select count(*) from public.sucursales s where s.auth_user_id_central = v_central and not s.es_central and s.tipo = 'bodega' and s.activa),
    'rubros',     v_rub,
    'negocios',   (select count(*) from public.negocios_vinculados n where n.auth_user_id_principal = v_central and n.activo and not coalesce(n.es_principal, false)));
  v_total := c.precio_mensual
    + greatest(0, (lim->>'usuarios')::int - coalesce((c.limites->>'usuarios')::int, 0)) * coalesce((c.precios_adicionales->>'usuario')::numeric, 0)
    + coalesce((ad->>'sucursal')::int, 0) * coalesce((c.precios_adicionales->>'sucursal')::numeric, 0)
    + coalesce((ad->>'bodega')::int, 0)   * coalesce((c.precios_adicionales->>'bodega')::numeric, 0)
    + coalesce((ad->>'rubro')::int, 0)    * coalesce((c.precios_adicionales->>'rubro')::numeric, 0)
    + coalesce((ad->>'negocio')::int, 0)  * coalesce((c.precios_adicionales->>'negocio')::numeric, 0)
    + least(1, coalesce((ad->>'catalogo360')::int, 0)) * coalesce((c.precios_adicionales->>'catalogo360')::numeric, 0);
  return jsonb_build_object('plan', v_plan, 'nombre', c.nombre, 'clasico', false, 'central', v_central, 'precio_base', c.precio_mensual,
    'limites', lim, 'base', c.limites, 'adicionales', ad, 'precios_adicionales', c.precios_adicionales, 'uso', uso,
    'excluidos', to_jsonb(v_excl), 'flags_excluidos', to_jsonb(c.flags_excluidos), 'rubros_permitidos', to_jsonb(c.rubros_permitidos),
    'total_mensual', round(v_total, 2));
end $$;
revoke all on function public.plan_efectivo(uuid) from public, anon;
grant execute on function public.plan_efectivo(uuid) to authenticated;

-- 5) Usuarios: una cuenta Negocio nace con 3 usuarios (Base ya nace con 2)
create or replace function public._basico_limite_inicial()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_base int;
begin
  if new.plan = 'basico' and (tg_op = 'INSERT' or old.plan is distinct from 'basico') and not public.is_admin_activo() then
    new.limite_perfiles := 2;
  end if;
  if new.plan = 'negocio' and (tg_op = 'INSERT' or old.plan is distinct from 'negocio') then
    select coalesce((limites->>'usuarios')::int, 3) into v_base from public.planes_catalogo where clave = 'negocio';
    v_base := coalesce(v_base, 3);
    if tg_op = 'INSERT' or not public.is_admin_activo() or new.limite_perfiles is not distinct from old.limite_perfiles then
      new.limite_perfiles := greatest(v_base, case when tg_op = 'UPDATE' and public.is_admin_activo() then coalesce(old.limite_perfiles, 0) else 0 end);
    end if;
    new.limite_negocios := 0;
  end if;
  return new;
end $$;

-- 6) Interruptores de módulos: una cuenta Negocio no puede encender lo que su plan no trae,
--    ni más paquetes de rubro de los que tiene. No toca a ninguna otra cuenta.
create or replace function public._plan_candado_config()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_central uuid; v_plan text; c record; f text; nuevo jsonb; viejo jsonb; v_lim int; v_n int := 0; ad int;
begin
  v_central := public._plan_cuenta_central(new.auth_user_id);
  select plan into v_plan from public.usuarios where auth_user_id = v_central;
  if v_plan is null or v_plan in ('premium', 'catalogo360', 'basico') then return new; end if;
  select * into c from public.planes_catalogo where clave = v_plan;
  if c.clave is null then return new; end if;
  nuevo := to_jsonb(new);
  viejo := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  -- módulos que el plan no trae: no se pueden encender (si ya estaban encendidos, se dejan como estaban)
  foreach f in array c.flags_excluidos loop
    if nuevo ? f and coalesce((nuevo->>f)::boolean, false) and not coalesce((viejo->>f)::boolean, false) then
      nuevo := jsonb_set(nuevo, array[f], 'false'::jsonb);
    end if;
  end loop;
  -- paquetes de rubro: como máximo los del plan + adicionales
  select coalesce(sum(cantidad), 0) into ad from public.cuenta_adicionales where auth_user_id = v_central and tipo = 'rubro';
  v_lim := coalesce((c.limites->>'rubros')::int, 0) + ad;
  foreach f in array c.rubros_permitidos loop
    if coalesce((viejo->>f)::boolean, false) and coalesce((nuevo->>f)::boolean, false) then v_n := v_n + 1; end if;
  end loop;
  foreach f in array c.rubros_permitidos loop
    if nuevo ? f and coalesce((nuevo->>f)::boolean, false) and not coalesce((viejo->>f)::boolean, false) then
      if v_n >= v_lim then nuevo := jsonb_set(nuevo, array[f], 'false'::jsonb); else v_n := v_n + 1; end if;
    end if;
  end loop;
  if nuevo is distinct from to_jsonb(new) then new := jsonb_populate_record(new, nuevo); end if;
  return new;
exception when others then
  -- Si algo fallara aquí, se deja pasar el guardado: nunca bloquear la configuración de nadie.
  raise warning '_plan_candado_config: %', sqlerrm;
  return new;
end $$;
revoke all on function public._plan_candado_config() from public, anon, authenticated;
drop trigger if exists trg_plan_candado_config on public.configuracion_empresa;
create trigger trg_plan_candado_config before insert or update on public.configuracion_empresa
  for each row execute function public._plan_candado_config();

-- 7) Crear sucursal / bodega / negocio: el servidor revisa el límite del plan
create or replace function public.autorizar_cuenta_interna(p_email text)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_mi_email text;
  v_tipo text;
  v_pe jsonb; v_lim int; v_usados int; v_nombre text;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'mensaje', 'Sin sesión activa'); end if;
  if v_email !~ '^(sucursal|bodega|negocio)-[0-9a-f]{8}@negocio360\.internal$' then
    return jsonb_build_object('ok', false, 'mensaje', 'Correo interno no válido');
  end if;
  select lower(email) into v_mi_email from auth.users where id = v_uid;
  if v_mi_email is null or v_mi_email like '%@negocio360.internal' then
    return jsonb_build_object('ok', false, 'mensaje', 'Solo la cuenta principal puede crear sucursales, bodegas o negocios');
  end if;
  if (select count(*) from public.registro_autorizaciones
       where auth_user_id_dueno = v_uid and creado_en > now() - interval '24 hours') >= 15 then
    return jsonb_build_object('ok', false, 'mensaje', 'Límite diario alcanzado. Intenta mañana o contacta a soporte.');
  end if;
  v_tipo := split_part(v_email, '-', 1);
  -- Límite del plan (solo planes con reglas; el plan Clásico no tiene límites nuevos)
  perform pg_advisory_xact_lock(hashtext('n360_plan_cuentas:' || v_uid::text));
  v_pe := public.plan_efectivo(v_uid);
  if coalesce((v_pe->>'clasico')::boolean, true) = false then
    v_lim := coalesce((v_pe->'limites'->>(case v_tipo when 'sucursal' then 'sucursales' when 'bodega' then 'bodegas' else 'negocios' end))::int, 0);
    v_usados := coalesce((v_pe->'uso'->>(case v_tipo when 'sucursal' then 'sucursales' when 'bodega' then 'bodegas' else 'negocios' end))::int, 0)
      + (select count(*) from public.registro_autorizaciones r where r.auth_user_id_dueno = v_uid and r.tipo = v_tipo and r.usado_en is null and r.expira_en > now());
    if v_usados >= v_lim then
      v_nombre := case v_tipo when 'sucursal' then 'sucursales' when 'bodega' then 'bodegas' else 'negocios adicionales' end;
      return jsonb_build_object('ok', false, 'limite_plan', true,
        'mensaje', case when v_lim = 0
          then 'Tu plan ' || (v_pe->>'nombre') || ' no incluye ' || v_nombre || '. Escríbenos por WhatsApp para pasarte al plan Empresa.'
          else 'Tu plan ' || (v_pe->>'nombre') || ' incluye ' || v_lim || ' ' || case when v_lim = 1 then rtrim(v_nombre, 's') else v_nombre end || ' y ya la usas. Escríbenos por WhatsApp para agregar otra.' end);
    end if;
  end if;
  insert into public.registro_autorizaciones (email, auth_user_id_dueno, tipo, expira_en)
  values (v_email, v_uid, v_tipo, now() + interval '15 minutes')
  on conflict (email) do nothing;
  if not found then return jsonb_build_object('ok', false, 'mensaje', 'Ese correo interno ya se usó'); end if;
  return jsonb_build_object('ok', true);
end $function$;

-- 8) Administrador: ver cuentas por plan y cambiar adicionales
create or replace function public.admin_plan_cuentas(p_plan text)
returns table(auth_user_id uuid, nombre text, email text, telefono text, estado_cuenta text, created_at timestamptz, plan_info jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin_activo() then raise exception 'No autorizado'; end if;
  return query
    select u.auth_user_id, coalesce(nullif(u.nombre_negocio, ''), btrim(coalesce(u.nombre, '') || ' ' || coalesce(u.apellido, ''))), u.email, u.telefono, u.estado_cuenta, u.created_at,
           public.plan_efectivo(u.auth_user_id)
      from public.usuarios u where u.plan = p_plan order by u.created_at desc;
end $$;
revoke all on function public.admin_plan_cuentas(text) from public, anon;
grant execute on function public.admin_plan_cuentas(text) to authenticated;

create or replace function public.admin_plan_adicional(p_uid uuid, p_tipo text, p_cantidad int, p_esperado int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan text; c record; v_actual int; v_base int; v_uso jsonb; v_pe jsonb; v_por text := auth.jwt() ->> 'email';
begin
  if not public.is_admin_activo() then raise exception 'No autorizado'; end if;
  if p_cantidad is null or p_cantidad < 0 or p_cantidad > 200 then raise exception 'Cantidad no válida'; end if;
  select plan into v_plan from public.usuarios where auth_user_id = p_uid for update;
  if v_plan is null then raise exception 'Cuenta no encontrada'; end if;
  select * into c from public.planes_catalogo where clave = v_plan;
  if c.clave is null or v_plan = 'premium' then raise exception 'Esta cuenta no usa adicionales'; end if;
  if p_tipo = 'usuario' then
    v_base := coalesce((c.limites->>'usuarios')::int, 0);
    select coalesce(limite_perfiles, v_base) - v_base into v_actual from public.usuarios where auth_user_id = p_uid;
  else
    if p_tipo not in ('sucursal','bodega','rubro','negocio','catalogo360','ia') then raise exception 'Adicional no válido'; end if;
    select coalesce(cantidad, 0) into v_actual from public.cuenta_adicionales where auth_user_id = p_uid and tipo = p_tipo;
    v_actual := coalesce(v_actual, 0);
  end if;
  if p_esperado is not null and p_esperado <> v_actual then raise exception 'La cuenta cambió mientras tanto. Recarga e intenta de nuevo.'; end if;
  -- no bajar por debajo de lo que la cuenta ya usa
  v_pe := public.plan_efectivo(p_uid); v_uso := v_pe->'uso';
  if p_tipo = 'usuario' and v_base + p_cantidad < coalesce((v_uso->>'usuarios')::int, 0) then
    raise exception 'La cuenta usa % usuarios. Pídele que quite uno primero.', v_uso->>'usuarios';
  end if;
  if p_tipo in ('sucursal','bodega','rubro','negocio') and p_cantidad < v_actual then
    if coalesce((c.limites->>(case p_tipo when 'sucursal' then 'sucursales' when 'bodega' then 'bodegas' when 'rubro' then 'rubros' else 'negocios' end))::int, 0) + p_cantidad
       < coalesce((v_uso->>(case p_tipo when 'sucursal' then 'sucursales' when 'bodega' then 'bodegas' when 'rubro' then 'rubros' else 'negocios' end))::int, 0) then
      raise exception 'La cuenta usa más de lo que quedaría. Pídele que desactive uno primero.';
    end if;
  end if;
  if p_tipo = 'usuario' then
    update public.usuarios set limite_perfiles = v_base + p_cantidad where auth_user_id = p_uid;
  else
    insert into public.cuenta_adicionales (auth_user_id, tipo, cantidad, actualizado_en, actualizado_por)
    values (p_uid, p_tipo, p_cantidad, now(), v_por)
    on conflict (auth_user_id, tipo) do update set cantidad = excluded.cantidad, actualizado_en = now(), actualizado_por = v_por;
  end if;
  insert into public.cuenta_plan_historial (auth_user_id, cambio, detalle, por)
  values (p_uid, 'adicional', jsonb_build_object('tipo', p_tipo, 'antes', v_actual, 'ahora', p_cantidad), v_por);
  return public.plan_efectivo(p_uid);
end $$;
revoke all on function public.admin_plan_adicional(uuid, text, int, int) from public, anon;
grant execute on function public.admin_plan_adicional(uuid, text, int, int) to authenticated;
