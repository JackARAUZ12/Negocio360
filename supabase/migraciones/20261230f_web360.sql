-- ============================================================
-- Web360 v1 · la página web de cada negocio (solo plan Empresa)
--   negocio360oficial.com/web/<slug>
-- * Datos en vivo del sistema (productos, servicios, barberos, horas libres).
-- * Modo según el rubro: catálogo (cotizar por WhatsApp) y/o reservar cita.
-- * Diseño (plantilla) intercambiable y temporada programada por fechas.
-- * Lo público solo se lee con funciones que devuelven lo publicado:
--   nunca costos, existencias exactas, clientes ni datos internos.
-- * Reservas con candados: sin doble reserva (bloqueo por cuenta y día),
--   límite por teléfono y por hora, campo trampa contra robots, idempotentes.
-- No cambia nada de ninguna cuenta existente.
-- ============================================================

create table if not exists public.web360_sitios (
  auth_user_id     uuid primary key,
  slug             text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$' and slug !~ '--'),
  publicado        boolean not null default false,
  plantilla        text not null default 'moderna' check (plantilla ~ '^[a-z0-9_]{2,30}$'),
  temporada        text check (temporada is null or temporada ~ '^[a-z0-9_]{2,30}$'),
  temporada_desde  date,
  temporada_hasta  date,
  contenido        jsonb not null default '{}'::jsonb,
  confirmar_auto   boolean not null default false,
  creado_en        timestamptz not null default now(),
  actualizado_en   timestamptz not null default now(),
  check ((temporada is null) or (temporada_desde is not null and temporada_hasta is not null and temporada_desde <= temporada_hasta))
);

create table if not exists public.web360_reservas (
  id           uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,
  cita_id      uuid not null references public.agenda_citas(id) on delete cascade,
  clave        uuid not null,
  token        uuid not null unique default gen_random_uuid(),
  telefono     text not null,
  creado_en    timestamptz not null default now(),
  unique (auth_user_id, clave)
);
create index if not exists web360_reservas_tel on public.web360_reservas(auth_user_id, telefono);
create index if not exists web360_reservas_hora on public.web360_reservas(auth_user_id, creado_en desc);

alter table public.web360_sitios enable row level security;
alter table public.web360_reservas enable row level security;
drop policy if exists web360_sitios_leer on public.web360_sitios;
create policy web360_sitios_leer on public.web360_sitios for select to authenticated using (auth_user_id = auth.uid());
drop policy if exists web360_reservas_leer on public.web360_reservas;
create policy web360_reservas_leer on public.web360_reservas for select to authenticated using (auth_user_id = auth.uid());
revoke insert, update, delete on public.web360_sitios, public.web360_reservas from anon, authenticated;
revoke select on public.web360_sitios, public.web360_reservas from anon;

-- ---------- ayudas ----------
create or replace function public._web360_permitido(p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select u.plan = 'empresa' from usuarios u where u.auth_user_id = public._plan_cuenta_central(p_uid)), false)
     and public._plan_cuenta_central(p_uid) = p_uid;
$$;

create or replace function public._web360_hoy()
returns date language sql stable as $$ select (now() at time zone 'America/Managua')::date $$;

create or replace function public._web360_plantilla_activa(s public.web360_sitios)
returns text language sql stable as $$
  select case when s.temporada is not null and public._web360_hoy() between s.temporada_desde and s.temporada_hasta then s.temporada else s.plantilla end;
$$;

create or replace function public._web360_modos(p_uid uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(nullif(array(select distinct c.web_modo from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro
                                where cr.auth_user_id = p_uid and c.web_modo is not null order by 1), '{}'), array['catalogo']);
$$;

create or replace function public._web360_url_ok(t text)
returns boolean language sql immutable as $$ select t is null or t = '' or (t ~ '^https://[^\s"<>]{3,400}$') $$;

-- duración de un servicio en la web (minutos)
create or replace function public._web360_duracion(p_contenido jsonb, p_producto uuid)
returns int language sql immutable as $$
  select greatest(5, least(480, coalesce(nullif(p_contenido->'duraciones'->>p_producto::text, '')::int, 30)));
$$;

-- ¿el profesional está libre de t a t+dur ese día?
create or replace function public._web360_libre(p_uid uuid, p_prof uuid, p_fecha date, p_ini time, p_dur int)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from agenda_citas_servicios x join agenda_citas c on c.id = x.cita_id
                      where x.auth_user_id = p_uid and c.fecha = p_fecha and x.profesional_id = p_prof
                        and c.estado not in ('cancelada', 'no_asistio')
                        and x.hora_inicio < p_ini + make_interval(mins => p_dur) and p_ini < x.hora_inicio + make_interval(mins => x.duracion_min))
     and not exists (select 1 from agenda_bloqueos b
                      where b.auth_user_id = p_uid and b.fecha = p_fecha and (b.profesional_id is null or b.profesional_id = p_prof)
                        and b.hora_inicio < p_ini + make_interval(mins => p_dur) and p_ini < b.hora_fin);
$$;

-- ---------- dueño ----------
create or replace function public.web360_mi_sitio()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); s web360_sitios; ce record;
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  select * into s from web360_sitios where auth_user_id = v_uid;
  select nombre_comercial, logo_principal_url, whatsapp, telefono, direccion into ce from configuracion_empresa where auth_user_id = v_uid;
  return jsonb_build_object(
    'permitido', public._web360_permitido(v_uid),
    'sitio', case when s.auth_user_id is null then null else to_jsonb(s) || jsonb_build_object('plantilla_activa', public._web360_plantilla_activa(s)) end,
    'negocio', jsonb_build_object('nombre', ce.nombre_comercial, 'logo', ce.logo_principal_url, 'whatsapp', ce.whatsapp, 'telefono', ce.telefono, 'direccion', ce.direccion),
    'modos', to_jsonb(public._web360_modos(v_uid)),
    'rubros', (select coalesce(jsonb_agg(cr.rubro order by cr.principal desc), '[]') from cuenta_rubros cr where cr.auth_user_id = v_uid),
    'reservas_por_confirmar', (select count(*) from web360_reservas w join agenda_citas c on c.id = w.cita_id
                                where w.auth_user_id = v_uid and c.estado = 'reservada' and c.fecha >= public._web360_hoy()));
end $$;

create or replace function public.web360_slug_libre(p_slug text)
returns boolean language sql stable security definer set search_path = public as $$
  select lower(btrim(p_slug)) ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$' and lower(btrim(p_slug)) !~ '--'
     and lower(btrim(p_slug)) not in ('admin','administrador','api','app','web','www','negocio360','soporte','login','ingresar','registro','demo','planes','precios','ayuda','blog','tienda','catalogo','agenda','cita','reservas','pagos','null','undefined','test','prueba')
     and not exists (select 1 from web360_sitios where slug = lower(btrim(p_slug)) and auth_user_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid));
$$;

create or replace function public.web360_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_slug text := lower(btrim(coalesce(p->>'slug', ''))); c jsonb := coalesce(p->'contenido', '{}'::jsonb);
  v_out jsonb := '{}'::jsonb; k text; v_temp text := nullif(btrim(coalesce(p->>'temporada', '')), '');
  v_desde date := nullif(p->>'temporada_desde', '')::date; v_hasta date := nullif(p->>'temporada_hasta', '')::date; v_dur jsonb := '{}'::jsonb; e record;
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._web360_permitido(v_uid) then raise exception 'Tu página web (Web360) viene en el plan Empresa.' using errcode = 'P0001'; end if;
  if not public.web360_slug_libre(v_slug) then raise exception 'Esa dirección no está disponible. Usa solo letras, números y guiones (mín. 3).' using errcode = 'P0001'; end if;
  if coalesce(p->>'plantilla', '') !~ '^[a-z0-9_]{2,30}$' then raise exception 'Diseño no válido.' using errcode = 'P0001'; end if;
  if v_temp is not null then
    if v_temp !~ '^[a-z0-9_]{2,30}$' or v_desde is null or v_hasta is null or v_desde > v_hasta or v_hasta - v_desde > 120 then
      raise exception 'La temporada necesita un diseño y fechas (máximo 120 días).' using errcode = 'P0001';
    end if;
  else v_desde := null; v_hasta := null;
  end if;
  -- contenido: solo claves conocidas, con tamaños máximos
  foreach k in array array['titulo','eslogan','sobre','horario','direccion','whatsapp','aviso'] loop
    if c ? k then v_out := v_out || jsonb_build_object(k, left(btrim(coalesce(c->>k, '')), case k when 'sobre' then 1200 when 'aviso' then 160 when 'horario' then 300 else 160 end)); end if;
  end loop;
  foreach k in array array['mapa','facebook','instagram','tiktok','portada','logo'] loop
    if c ? k then
      if not public._web360_url_ok(c->>k) then raise exception 'El enlace de % debe empezar con https://', k using errcode = 'P0001'; end if;
      v_out := v_out || jsonb_build_object(k, coalesce(c->>k, ''));
    end if;
  end loop;
  foreach k in array array['mostrar_catalogo','mostrar_precios','mostrar_reservas','mostrar_agotados'] loop
    if c ? k then v_out := v_out || jsonb_build_object(k, coalesce((c->>k)::boolean, true)); end if;
  end loop;
  if c ? 'dias_cerrados' then
    v_out := v_out || jsonb_build_object('dias_cerrados', coalesce((select jsonb_agg(distinct (x)::int) from jsonb_array_elements_text(c->'dias_cerrados') x where x ~ '^[0-6]$'), '[]'));
  end if;
  if c ? 'dias_max' then v_out := v_out || jsonb_build_object('dias_max', greatest(1, least(60, coalesce((c->>'dias_max')::int, 30)))); end if;
  if c ? 'ocultos' then
    v_out := v_out || jsonb_build_object('ocultos', coalesce((select jsonb_agg(distinct x) from (select x from jsonb_array_elements_text(c->'ocultos') x
      where x ~ '^[0-9a-f-]{36}$' limit 3000) z), '[]'));
  end if;
  if c ? 'duraciones' and jsonb_typeof(c->'duraciones') = 'object' then
    for e in select key, value from jsonb_each_text(c->'duraciones') limit 1000 loop
      if e.key ~ '^[0-9a-f-]{36}$' and e.value ~ '^[0-9]{1,3}$' then v_dur := v_dur || jsonb_build_object(e.key, greatest(5, least(480, e.value::int))); end if;
    end loop;
    v_out := v_out || jsonb_build_object('duraciones', v_dur);
  end if;
  insert into web360_sitios(auth_user_id, slug, publicado, plantilla, temporada, temporada_desde, temporada_hasta, contenido, confirmar_auto)
  values (v_uid, v_slug, coalesce((p->>'publicado')::boolean, false), p->>'plantilla', v_temp, v_desde, v_hasta, v_out, coalesce((p->>'confirmar_auto')::boolean, false))
  on conflict (auth_user_id) do update set slug = excluded.slug, publicado = excluded.publicado, plantilla = excluded.plantilla,
    temporada = excluded.temporada, temporada_desde = excluded.temporada_desde, temporada_hasta = excluded.temporada_hasta,
    contenido = excluded.contenido, confirmar_auto = excluded.confirmar_auto, actualizado_en = now();
  return jsonb_build_object('ok', true, 'slug', v_slug);
exception when unique_violation then
  raise exception 'Esa dirección ya la usa otro negocio. Prueba con otra.' using errcode = 'P0001';
end $$;

-- ---------- público (sin sesión) ----------
create or replace function public.web360_publico(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s web360_sitios; ce record; v_modos text[]; c jsonb; v_ocultos text[]; r jsonb;
begin
  select * into s from web360_sitios where slug = lower(btrim(coalesce(p_slug, ''))) and publicado;
  if s.auth_user_id is null or not public._web360_permitido(s.auth_user_id) then return null; end if;
  c := s.contenido;
  v_ocultos := coalesce(array(select jsonb_array_elements_text(c->'ocultos')), '{}');
  v_modos := public._web360_modos(s.auth_user_id);
  select nombre_comercial, logo_principal_url, whatsapp, telefono, direccion, color_principal into ce from configuracion_empresa where auth_user_id = s.auth_user_id;
  r := jsonb_build_object(
    'slug', s.slug, 'plantilla', public._web360_plantilla_activa(s), 'plantilla_base', s.plantilla, 'contenido', c - 'ocultos' - 'duraciones', 'modos', to_jsonb(v_modos),
    'negocio', jsonb_build_object('nombre', coalesce(nullif(ce.nombre_comercial, ''), 'Mi negocio'), 'logo', coalesce(nullif(c->>'logo', ''), ce.logo_principal_url),
                                  'whatsapp', coalesce(nullif(c->>'whatsapp', ''), ce.whatsapp, ce.telefono), 'direccion', coalesce(nullif(c->>'direccion', ''), ce.direccion), 'color', ce.color_principal));
  if 'catalogo' = any(v_modos) and coalesce((c->>'mostrar_catalogo')::boolean, true) then
    r := r || jsonb_build_object('catalogo', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'nombre', p.nombre, 'categoria', nullif(btrim(p.categoria), ''), 'imagen', p.imagen_url, 'descripcion', left(p.descripcion, 300), 'tipo', p.tipo,
        'precio', case when coalesce((c->>'mostrar_precios')::boolean, true) then round(p.precio, 2) end,
        'agotado', p.tipo = 'producto' and coalesce(p.stock_actual, 0) <= 0) order by p.categoria nulls last, p.nombre), '[]')
      from (select * from productos where auth_user_id = s.auth_user_id and coalesce(activo, true) and not (id::text = any(v_ocultos))
              and (coalesce((c->>'mostrar_agotados')::boolean, true) or tipo <> 'producto' or coalesce(stock_actual, 0) > 0)
            order by categoria nulls last, nombre limit 400) p));
  end if;
  if 'cita' = any(v_modos) and coalesce((c->>'mostrar_reservas')::boolean, true) then
    r := r || jsonb_build_object('cita', jsonb_build_object(
      'servicios', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre, 'precio', round(p.precio, 2), 'categoria', nullif(btrim(p.categoria), ''),
                      'duracion', public._web360_duracion(c, p.id), 'imagen', p.imagen_url) order by p.nombre), '[]')
                    from productos p where p.auth_user_id = s.auth_user_id and p.tipo = 'servicio' and coalesce(p.activo, true) and not (p.id::text = any(v_ocultos))),
      'profesionales', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombre, 'color', a.color, 'foto', a.foto_url, 'servicios', coalesce(to_jsonb(a.servicios), '[]')) order by a.orden, a.nombre), '[]')
                        from agenda_profesionales a where a.auth_user_id = s.auth_user_id and a.activo),
      'dias_cerrados', coalesce(c->'dias_cerrados', '[]'), 'dias_max', coalesce((c->>'dias_max')::int, 30), 'hoy', public._web360_hoy()));
  end if;
  return r;
end $$;

-- horas libres de un día para una duración (y opcionalmente un profesional)
create or replace function public.web360_disponibilidad(p_slug text, p_fecha date, p_duracion int, p_profesional uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s web360_sitios; cfg record; t time; v_fin time; v_paso int; v_res jsonb := '[]'::jsonb; v_libres jsonb; a record; v_min_hoy time;
begin
  select * into s from web360_sitios where slug = lower(btrim(coalesce(p_slug, ''))) and publicado;
  if s.auth_user_id is null or not public._web360_permitido(s.auth_user_id) or not ('cita' = any(public._web360_modos(s.auth_user_id))) then return '[]'::jsonb; end if;
  if p_fecha is null or p_fecha < public._web360_hoy() or p_fecha > public._web360_hoy() + coalesce((s.contenido->>'dias_max')::int, 30) then return '[]'::jsonb; end if;
  if s.contenido->'dias_cerrados' @> to_jsonb(extract(dow from p_fecha)::int) then return '[]'::jsonb; end if;
  if p_duracion is null or p_duracion < 5 or p_duracion > 480 then return '[]'::jsonb; end if;
  select coalesce((select hora_inicio from agenda_configuracion where auth_user_id = s.auth_user_id), '08:00')::time hi,
         coalesce((select hora_fin from agenda_configuracion where auth_user_id = s.auth_user_id), '18:00')::time hf,
         greatest(5, coalesce((select intervalo_min from agenda_configuracion where auth_user_id = s.auth_user_id), 30)) iv into cfg;
  v_paso := greatest(10, least(60, cfg.iv));
  v_min_hoy := case when p_fecha = public._web360_hoy() then ((now() at time zone 'America/Managua') + interval '30 minutes')::time else '00:00'::time end;
  if p_fecha = public._web360_hoy() and (now() at time zone 'America/Managua')::time > '23:00' then return '[]'::jsonb; end if;
  t := cfg.hi;
  while t + make_interval(mins => p_duracion) <= cfg.hf and t >= cfg.hi loop
    if t >= v_min_hoy then
      select coalesce(jsonb_agg(a2.id order by a2.orden, a2.nombre), '[]') into v_libres from agenda_profesionales a2
       where a2.auth_user_id = s.auth_user_id and a2.activo and (p_profesional is null or a2.id = p_profesional)
         and public._web360_libre(s.auth_user_id, a2.id, p_fecha, t, p_duracion);
      if jsonb_array_length(v_libres) > 0 then v_res := v_res || jsonb_build_array(jsonb_build_object('hora', to_char(t, 'HH24:MI'), 'profesionales', v_libres)); end if;
    end if;
    exit when t + make_interval(mins => v_paso) <= t;   -- pasó la medianoche
    t := t + make_interval(mins => v_paso);
  end loop;
  return v_res;
end $$;

create or replace function public.web360_reservar(p_slug text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s web360_sitios; v_uid uuid; v_clave uuid := nullif(p->>'clave', '')::uuid; v_ya record; v_nombre text := btrim(coalesce(p->>'nombre', ''));
  v_tel text := regexp_replace(coalesce(p->>'telefono', ''), '\D', '', 'g'); v_nota text := left(btrim(coalesce(p->>'nota', '')), 300);
  v_fecha date := nullif(p->>'fecha', '')::date; v_hora time; v_prof uuid := nullif(p->>'profesional_id', '')::uuid; v_ids uuid[];
  v_dur int := 0; srv record; a record; v_elegido uuid; v_cita uuid; v_t time; v_ord int := 0; v_token uuid; v_estado text; v_prof_nom text;
begin
  select * into s from web360_sitios where slug = lower(btrim(coalesce(p_slug, ''))) and publicado;
  if s.auth_user_id is null or not public._web360_permitido(s.auth_user_id) or not ('cita' = any(public._web360_modos(s.auth_user_id)))
     or not coalesce((s.contenido->>'mostrar_reservas')::boolean, true) then
    raise exception 'Este negocio no recibe reservas en línea.' using errcode = 'P0001';
  end if;
  v_uid := s.auth_user_id;
  if coalesce(p->>'sitio_web', '') <> '' then raise exception 'No se pudo reservar.' using errcode = 'P0001'; end if;   -- campo trampa: solo lo llenan robots
  if v_clave is null then raise exception 'Falta la clave de la reserva.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('web360_reserva:' || v_uid::text || ':' || coalesce(v_fecha::text, '')));
  select w.token, c.fecha into v_ya from web360_reservas w join agenda_citas c on c.id = w.cita_id where w.auth_user_id = v_uid and w.clave = v_clave;
  if v_ya.token is not null then return jsonb_build_object('ok', true, 'ya', true, 'token', v_ya.token); end if;
  if length(v_nombre) < 2 or length(v_nombre) > 80 then raise exception 'Escribe tu nombre.' using errcode = 'P0001'; end if;
  if length(v_tel) < 8 or length(v_tel) > 15 then raise exception 'Escribe tu número de WhatsApp (8 dígitos o con código de país).' using errcode = 'P0001'; end if;
  if v_fecha is null or v_fecha < public._web360_hoy() or v_fecha > public._web360_hoy() + coalesce((s.contenido->>'dias_max')::int, 30) then
    raise exception 'Elige un día válido.' using errcode = 'P0001';
  end if;
  if s.contenido->'dias_cerrados' @> to_jsonb(extract(dow from v_fecha)::int) then raise exception 'Ese día el negocio no atiende.' using errcode = 'P0001'; end if;
  begin v_hora := (p->>'hora')::time; exception when others then v_hora := null; end;
  if v_hora is null then raise exception 'Elige una hora.' using errcode = 'P0001'; end if;
  if v_fecha = public._web360_hoy() and v_hora < ((now() at time zone 'America/Managua') + interval '30 minutes')::time then
    raise exception 'Esa hora ya pasó o está muy cerca. Elige otra.' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct x::uuid), '{}') into v_ids from jsonb_array_elements_text(coalesce(p->'servicios', '[]')) x where x ~ '^[0-9a-f-]{36}$';
  if cardinality(v_ids) = 0 or cardinality(v_ids) > 5 then raise exception 'Elige de 1 a 5 servicios.' using errcode = 'P0001'; end if;
  if (select count(*) from productos where id = any(v_ids) and auth_user_id = v_uid and tipo = 'servicio' and coalesce(activo, true)
        and not (id::text = any(coalesce(array(select jsonb_array_elements_text(s.contenido->'ocultos')), '{}')))) <> cardinality(v_ids) then
    raise exception 'Algún servicio ya no está disponible. Recarga la página.' using errcode = 'P0001';
  end if;
  select sum(public._web360_duracion(s.contenido, id)) into v_dur from productos where id = any(v_ids);
  -- candados contra abuso
  if (select count(*) from web360_reservas w join agenda_citas c on c.id = w.cita_id
       where w.auth_user_id = v_uid and w.telefono = v_tel and c.estado in ('reservada', 'confirmada') and c.fecha >= public._web360_hoy()) >= 3 then
    raise exception 'Ya tienes 3 citas pendientes con este negocio. Si necesitas otra, escríbeles por WhatsApp.' using errcode = 'P0001';
  end if;
  if (select count(*) from web360_reservas where auth_user_id = v_uid and creado_en > now() - interval '1 hour') >= 60 then
    raise exception 'Hay muchas reservas en este momento. Intenta en unos minutos.' using errcode = 'P0001';
  end if;
  -- profesional: el elegido, o el primero libre que haga todos los servicios
  for a in select * from agenda_profesionales where auth_user_id = v_uid and activo and (v_prof is null or id = v_prof) order by orden, nombre loop
    if (coalesce(cardinality(a.servicios), 0) = 0 or v_ids <@ a.servicios) and public._web360_libre(v_uid, a.id, v_fecha, v_hora, v_dur) then
      v_elegido := a.id; v_prof_nom := a.nombre; exit;
    end if;
  end loop;
  if v_elegido is null then raise exception 'Esa hora acaba de ocuparse. Elige otra, por favor.' using errcode = 'P0001'; end if;
  v_estado := case when s.confirmar_auto then 'confirmada' else 'reservada' end;
  insert into agenda_citas(auth_user_id, fecha, cliente_nombre, cliente_telefono, estado, notas, creado_por)
  values (v_uid, v_fecha, v_nombre, v_tel, v_estado, left('🌐 Reservada desde tu página web' || case when v_nota <> '' then E'\n' || v_nota else '' end, 500), 'Página web')
  returning id into v_cita;
  v_t := v_hora;
  for srv in select p2.id, p2.nombre, p2.precio, public._web360_duracion(s.contenido, p2.id) d from productos p2 where p2.id = any(v_ids) order by array_position(v_ids, p2.id) loop
    insert into agenda_citas_servicios(auth_user_id, cita_id, profesional_id, producto_id, servicio_nombre, precio, hora_inicio, duracion_min, orden)
    values (v_uid, v_cita, v_elegido, srv.id, srv.nombre, round(coalesce(srv.precio, 0), 2), v_t, srv.d, v_ord);
    v_t := v_t + make_interval(mins => srv.d); v_ord := v_ord + 1;
  end loop;
  insert into web360_reservas(auth_user_id, cita_id, clave, telefono) values (v_uid, v_cita, v_clave, v_tel) returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token, 'estado', v_estado, 'profesional', v_prof_nom, 'fecha', v_fecha, 'hora', to_char(v_hora, 'HH24:MI'));
end $$;

create or replace function public.web360_mi_cita(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare w web360_reservas; c record; s web360_sitios; v_ini time;
begin
  select * into w from web360_reservas where token = p_token;
  if w.id is null then return null; end if;
  select * into c from agenda_citas where id = w.cita_id;
  select * into s from web360_sitios where auth_user_id = w.auth_user_id;
  select min(hora_inicio) into v_ini from agenda_citas_servicios where cita_id = c.id;
  return jsonb_build_object('estado', c.estado, 'fecha', c.fecha, 'hora', to_char(v_ini, 'HH24:MI'), 'cliente', c.cliente_nombre, 'slug', s.slug,
    'negocio', (select coalesce(nullif(nombre_comercial, ''), 'el negocio') from configuracion_empresa where auth_user_id = w.auth_user_id),
    'whatsapp', (select coalesce(nullif(s.contenido->>'whatsapp', ''), whatsapp, telefono) from configuracion_empresa where auth_user_id = w.auth_user_id),
    'servicios', (select coalesce(jsonb_agg(x.servicio_nombre order by x.orden), '[]') from agenda_citas_servicios x where x.cita_id = c.id),
    'profesional', (select a.nombre from agenda_citas_servicios x join agenda_profesionales a on a.id = x.profesional_id where x.cita_id = c.id order by x.orden limit 1),
    'puede_cancelar', c.estado in ('reservada', 'confirmada') and c.venta_id is null
                      and (c.fecha > public._web360_hoy() or (c.fecha = public._web360_hoy() and v_ini > (now() at time zone 'America/Managua')::time)));
end $$;

create or replace function public.web360_cancelar(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w web360_reservas; v jsonb;
begin
  select * into w from web360_reservas where token = p_token;
  if w.id is null then raise exception 'No encontramos esa cita.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('web360_cita:' || w.cita_id::text));
  v := public.web360_mi_cita(p_token);
  if v->>'estado' = 'cancelada' then return jsonb_build_object('ok', true, 'ya', true); end if;
  if not coalesce((v->>'puede_cancelar')::boolean, false) then raise exception 'Esta cita ya no se puede cancelar desde aquí. Escríbele al negocio.' using errcode = 'P0001'; end if;
  update agenda_citas set estado = 'cancelada', notas = left(coalesce(notas, '') || E'\n❌ Cancelada por el cliente desde la página web', 500), updated_at = now()
   where id = w.cita_id and estado in ('reservada', 'confirmada') and venta_id is null;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public._web360_permitido(uuid), public._web360_modos(uuid), public._web360_libre(uuid, uuid, date, time, int) from public, anon, authenticated;
revoke all on function public.web360_mi_sitio(), public.web360_guardar(jsonb) from public, anon;
grant execute on function public.web360_mi_sitio(), public.web360_guardar(jsonb) to authenticated;
revoke all on function public.web360_slug_libre(text), public.web360_publico(text), public.web360_disponibilidad(text, date, int, uuid),
  public.web360_reservar(text, jsonb), public.web360_mi_cita(uuid), public.web360_cancelar(uuid) from public;
grant execute on function public.web360_slug_libre(text), public.web360_publico(text), public.web360_disponibilidad(text, date, int, uuid),
  public.web360_reservar(text, jsonb), public.web360_mi_cita(uuid), public.web360_cancelar(uuid) to anon, authenticated;
