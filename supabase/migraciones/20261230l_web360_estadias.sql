-- ============================================================
-- 20261230l · Web360: modo Estadía (hotel)
-- La visita elige fechas, personas y una opción de habitación, y pide su reserva.
-- Entra a Hotel → Reservaciones como "Pendiente" (o "Confirmada" si el dueño activa
-- confirmar solo), sin pago: no toca caja. La pantalla del hotel ya cuenta las
-- pendientes para los choques de fechas. Respaldos en respaldo_funciones_20261229.
-- ============================================================

create table if not exists public.web360_estadias (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,
  reservacion_id uuid not null unique references public.hotel_reservaciones(id) on delete cascade,
  clave uuid not null,
  token uuid not null default gen_random_uuid() unique,
  telefono text not null,
  creado_en timestamptz not null default now(),
  unique (auth_user_id, clave)
);
create index if not exists web360_estadias_cuenta on public.web360_estadias(auth_user_id, creado_en desc);
alter table public.web360_estadias enable row level security;
drop policy if exists web360_estadias_ver_propias on public.web360_estadias;
create policy web360_estadias_ver_propias on public.web360_estadias for select to authenticated using (auth_user_id = auth.uid());
revoke all on public.web360_estadias from anon;
revoke insert, update, delete on public.web360_estadias from authenticated;
grant select on public.web360_estadias to authenticated;

create or replace function public._web360_modos(p_uid uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(nullif(array(
           select distinct case when c.web_modo in ('catalogo', 'cita', 'pedido', 'estadia') then c.web_modo else 'catalogo' end
           from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro
           where cr.auth_user_id = p_uid order by 1), '{}'), array['catalogo']);
$$;

-- Habitaciones agrupadas en "opciones" iguales (tipo, capacidad, tarifa y comodidades).
-- No se ofrecen las inactivas ni las que están bloqueadas o en mantenimiento.
create or replace function public._web360_hab_grupos(p_uid uuid)
returns table(clave text, nombre text, capacidad int, tarifa numeric, comodidades text, total int)
language sql stable security definer set search_path = public as $$
  select left(md5(x.nombre || '|' || x.capacidad || '|' || x.tarifa_base || '|' || coalesce(x.comodidades, '')), 16), x.nombre, x.capacidad,
         round(x.tarifa_base, 2), x.comodidades, count(*)::int
  from (select case h.tipo when 'individual' then 'Individual' when 'doble' then 'Doble' when 'triple' then 'Triple' when 'suite' then 'Suite'
                 when 'familiar' then 'Familiar' when 'personalizado' then coalesce(nullif(btrim(h.tipo_personalizado), ''), 'Habitación') else initcap(h.tipo) end nombre,
               coalesce(h.capacidad, 1) capacidad, coalesce(h.tarifa_base, 0) tarifa_base, nullif(btrim(h.comodidades), '') comodidades
        from hotel_habitaciones h where h.auth_user_id = p_uid and coalesce(h.activo, true) and coalesce(h.estado, '') not in ('bloqueada', 'mantenimiento')) x
  group by x.nombre, x.capacidad, x.tarifa_base, x.comodidades;
$$;

-- habitaciones de una opción que están libres en esas fechas (mismo criterio que la pantalla del hotel)
create or replace function public._web360_hab_libres(p_uid uuid, p_clave text, p_entrada date, p_salida date)
returns setof uuid language sql stable security definer set search_path = public as $$
  select h.id from hotel_habitaciones h
  where h.auth_user_id = p_uid and coalesce(h.activo, true) and coalesce(h.estado, '') not in ('bloqueada', 'mantenimiento')
    and left(md5((case h.tipo when 'individual' then 'Individual' when 'doble' then 'Doble' when 'triple' then 'Triple' when 'suite' then 'Suite'
                 when 'familiar' then 'Familiar' when 'personalizado' then coalesce(nullif(btrim(h.tipo_personalizado), ''), 'Habitación') else initcap(h.tipo) end)
                 || '|' || coalesce(h.capacidad, 1) || '|' || coalesce(h.tarifa_base, 0) || '|' || coalesce(nullif(btrim(h.comodidades), ''), '')), 16) = p_clave
    and not exists (select 1 from hotel_reservaciones r where r.habitacion_id = h.id and r.estado in ('confirmada', 'pendiente')
                      and p_entrada < r.fecha_salida and p_salida > r.fecha_entrada)
  order by h.numero;
$$;

-- revisa sitio y fechas; devuelve el sitio
create or replace function public._web360_estadia_sitio(p_slug text, p_entrada date, p_salida date)
returns public.web360_sitios language plpgsql stable security definer set search_path = public as $$
declare s web360_sitios; v_n int;
begin
  select * into s from web360_sitios where slug = lower(btrim(coalesce(p_slug, ''))) and publicado;
  if s.auth_user_id is null or not public._web360_permitido(s.auth_user_id) or not ('estadia' = any(public._web360_modos(s.auth_user_id)))
     or not coalesce((s.contenido->>'mostrar_estadias')::boolean, true) then
    raise exception 'Este hotel no recibe reservas en línea.' using errcode = 'P0001';
  end if;
  if p_entrada is null or p_salida is null then raise exception 'Elige las fechas de llegada y salida.' using errcode = 'P0001'; end if;
  if p_entrada < public._web360_hoy() then raise exception 'La fecha de llegada ya pasó.' using errcode = 'P0001'; end if;
  if p_salida <= p_entrada then raise exception 'La salida debe ser después de la llegada.' using errcode = 'P0001'; end if;
  v_n := p_salida - p_entrada;
  if v_n > coalesce((s.contenido->>'estadia_noches_max')::int, 30) then
    raise exception 'Desde la página se pueden reservar hasta % noches. Para más, escríbenos por WhatsApp.', coalesce((s.contenido->>'estadia_noches_max')::int, 30) using errcode = 'P0001';
  end if;
  if p_entrada > public._web360_hoy() + coalesce((s.contenido->>'estadia_dias_max')::int, 180) then
    raise exception 'Todavía no recibimos reservas para esa fecha.' using errcode = 'P0001';
  end if;
  return s;
end $$;

create or replace function public.web360_estadia_disponible(p_slug text, p_entrada date, p_salida date, p_personas int)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s web360_sitios;
begin
  s := public._web360_estadia_sitio(p_slug, p_entrada, p_salida);
  return (select coalesce(jsonb_agg(jsonb_build_object('clave', g.clave,
            'libres', (select count(*) from public._web360_hab_libres(s.auth_user_id, g.clave, p_entrada, p_salida)))), '[]')
          from public._web360_hab_grupos(s.auth_user_id) g where g.capacidad >= greatest(1, coalesce(p_personas, 1)));
end $$;

create or replace function public.web360_reservar_estadia(p_slug text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s web360_sitios; v_uid uuid; v_clave uuid; v_ya record; v_ent date; v_sal date; v_pers int; v_op text := coalesce(p->>'opcion', '');
  v_nombre text := btrim(coalesce(p->>'nombre', '')); v_tel text := regexp_replace(coalesce(p->>'telefono', ''), '\D', '', 'g');
  v_nota text := left(btrim(coalesce(p->>'nota', '')), 300); g record; v_hab uuid; v_res uuid; v_token uuid; v_estado text;
begin
  begin v_ent := (p->>'entrada')::date; v_sal := (p->>'salida')::date; exception when others then v_ent := null; end;
  s := public._web360_estadia_sitio(p_slug, v_ent, v_sal);
  v_uid := s.auth_user_id;
  if coalesce(p->>'sitio_web', '') <> '' then raise exception 'No se pudo reservar.' using errcode = 'P0001'; end if;
  begin v_clave := nullif(p->>'clave', '')::uuid; exception when others then v_clave := null; end;
  if v_clave is null then raise exception 'Falta la clave de la reserva.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('web360_estadia:' || v_uid::text));
  select w.token, h.estado into v_ya from web360_estadias w join hotel_reservaciones h on h.id = w.reservacion_id where w.auth_user_id = v_uid and w.clave = v_clave;
  if v_ya.token is not null then return jsonb_build_object('ok', true, 'ya', true, 'token', v_ya.token, 'estado', v_ya.estado); end if;
  if length(v_nombre) < 2 or length(v_nombre) > 80 then raise exception 'Escribe tu nombre.' using errcode = 'P0001'; end if;
  if length(v_tel) < 8 or length(v_tel) > 15 then raise exception 'Escribe tu número de WhatsApp (8 dígitos o con código de país).' using errcode = 'P0001'; end if;
  if coalesce(p->>'personas', '') !~ '^[0-9]{1,2}$' or (p->>'personas')::int < 1 or (p->>'personas')::int > 20 then raise exception 'Indica cuántas personas (1 a 20).' using errcode = 'P0001'; end if;
  v_pers := (p->>'personas')::int;
  select * into g from public._web360_hab_grupos(v_uid) x where x.clave = v_op;
  if g.clave is null then raise exception 'Esa habitación ya no está disponible. Recarga la página.' using errcode = 'P0001'; end if;
  if g.capacidad < v_pers then raise exception 'Esa habitación es para máximo % personas.', g.capacidad using errcode = 'P0001'; end if;
  if (select count(*) from web360_estadias w join hotel_reservaciones h on h.id = w.reservacion_id
       where w.auth_user_id = v_uid and w.telefono = v_tel and h.estado in ('pendiente', 'confirmada') and h.fecha_salida >= public._web360_hoy()) >= 3 then
    raise exception 'Ya tienes 3 reservas pendientes con este hotel. Si necesitas otra, escríbenos por WhatsApp.' using errcode = 'P0001';
  end if;
  if (select count(*) from web360_estadias where auth_user_id = v_uid and creado_en > now() - interval '1 hour') >= 30 then
    raise exception 'Hay muchas reservas en este momento. Intenta en unos minutos.' using errcode = 'P0001';
  end if;
  select x into v_hab from public._web360_hab_libres(v_uid, v_op, v_ent, v_sal) x limit 1;
  if v_hab is null then raise exception 'Ya no quedan habitaciones de ese tipo para esas fechas. Elige otra opción o cambia las fechas.' using errcode = 'P0001'; end if;
  v_estado := case when s.confirmar_auto then 'confirmada' else 'pendiente' end;
  insert into hotel_reservaciones(auth_user_id, habitacion_id, cliente_nombre, cliente_telefono, fecha_entrada, fecha_salida, num_personas, tarifa_acordada, estado, notas, tipo_pago, tipo_registro)
  values (v_uid, v_hab, v_nombre, v_tel, v_ent, v_sal, v_pers, g.tarifa, v_estado,
          left('🌐 Reservada desde tu página web' || case when v_nota <> '' then E'\n' || v_nota else '' end, 500), 'sin_pago', 'reserva')
  returning id into v_res;
  insert into web360_estadias(auth_user_id, reservacion_id, clave, telefono) values (v_uid, v_res, v_clave, v_tel) returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token, 'estado', v_estado, 'opcion', g.nombre, 'entrada', v_ent, 'salida', v_sal,
    'noches', v_sal - v_ent, 'tarifa', g.tarifa, 'total', g.tarifa * (v_sal - v_ent));
end $$;

create or replace function public.web360_mi_estadia(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', s.slug, 'negocio', coalesce(nullif(ce.nombre_comercial, ''), 'Mi hotel'),
           'whatsapp', coalesce(nullif(s.contenido->>'whatsapp', ''), ce.whatsapp, ce.telefono),
           'estado', h.estado, 'cliente', h.cliente_nombre, 'entrada', h.fecha_entrada, 'salida', h.fecha_salida, 'noches', h.fecha_salida - h.fecha_entrada,
           'personas', h.num_personas, 'tarifa', h.tarifa_acordada, 'total', h.tarifa_acordada * (h.fecha_salida - h.fecha_entrada),
           'opcion', case hb.tipo when 'individual' then 'Individual' when 'doble' then 'Doble' when 'triple' then 'Triple' when 'suite' then 'Suite'
                      when 'familiar' then 'Familiar' when 'personalizado' then coalesce(nullif(btrim(hb.tipo_personalizado), ''), 'Habitación') else initcap(hb.tipo) end,
           'hora_entrada', coalesce(s.contenido->>'hora_entrada', ''), 'hora_salida', coalesce(s.contenido->>'hora_salida', ''),
           'puede_cancelar', h.estado = 'pendiente')
  from web360_estadias w join hotel_reservaciones h on h.id = w.reservacion_id
  join hotel_habitaciones hb on hb.id = h.habitacion_id
  join web360_sitios s on s.auth_user_id = w.auth_user_id
  left join configuracion_empresa ce on ce.auth_user_id = w.auth_user_id
  where w.token = p_token;
$$;

create or replace function public.web360_cancelar_estadia(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select h.id, h.estado into v from web360_estadias w join hotel_reservaciones h on h.id = w.reservacion_id where w.token = p_token for update of h;
  if v.id is null then raise exception 'No encontramos esa reserva.' using errcode = 'P0001'; end if;
  if v.estado <> 'pendiente' then raise exception 'Tu reserva ya fue confirmada por el hotel. Para cambiarla o cancelarla, escríbeles por WhatsApp.' using errcode = 'P0001'; end if;
  update hotel_reservaciones set estado = 'cancelada', updated_at = now(),
    notas = left(coalesce(notas, '') || E'\n❌ Cancelada por el huésped desde la página', 600) where id = v.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public._web360_armar(s public.web360_sitios)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ce record; v_modos text[]; c jsonb; v_ocultos text[]; r jsonb; v_ped boolean; v_precios boolean;
begin
  c := s.contenido;
  v_ocultos := coalesce(array(select jsonb_array_elements_text(c->'ocultos')), '{}');
  v_modos := public._web360_modos(s.auth_user_id);
  v_ped := public._web360_pedidos_activos(s);
  v_precios := v_ped or coalesce((c->>'mostrar_precios')::boolean, true);   -- para pedir hacen falta los precios
  select nombre_comercial, logo_principal_url, whatsapp, telefono, direccion, color_principal into ce from configuracion_empresa where auth_user_id = s.auth_user_id;
  r := jsonb_build_object(
    'slug', s.slug, 'plantilla', public._web360_plantilla_activa(s), 'plantilla_base', s.plantilla, 'contenido', c - 'ocultos' - 'duraciones', 'modos', to_jsonb(v_modos),
    'negocio', jsonb_build_object('nombre', coalesce(nullif(ce.nombre_comercial, ''), 'Mi negocio'), 'logo', coalesce(nullif(c->>'logo', ''), ce.logo_principal_url),
                                  'whatsapp', coalesce(nullif(c->>'whatsapp', ''), ce.whatsapp, ce.telefono), 'direccion', coalesce(nullif(c->>'direccion', ''), ce.direccion), 'color', ce.color_principal));
  if v_ped or ('catalogo' = any(v_modos) and coalesce((c->>'mostrar_catalogo')::boolean, true)) then
    r := r || jsonb_build_object('catalogo', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'nombre', p.nombre, 'categoria', nullif(btrim(p.categoria), ''), 'imagen', p.imagen_url, 'descripcion', left(p.descripcion, 300), 'tipo', p.tipo,
        'precio', case when v_precios then round(p.precio, 2) end,
        'agotado', p.tipo = 'producto' and coalesce(p.stock_actual, 0) <= 0) order by p.categoria nulls last, p.nombre), '[]')
      from (select * from productos where auth_user_id = s.auth_user_id and coalesce(activo, true) and not (id::text = any(v_ocultos))
              and (coalesce((c->>'mostrar_agotados')::boolean, true) or tipo <> 'producto' or coalesce(stock_actual, 0) > 0)
            order by categoria nulls last, nombre limit 400) p));
  end if;
  if v_ped then
    r := r || jsonb_build_object('pedido', jsonb_build_object(
      'llevar', coalesce((c->>'pedido_llevar')::boolean, true), 'domicilio', coalesce((c->>'pedido_domicilio')::boolean, false),
      'envio', coalesce((c->>'envio_costo')::numeric, 0), 'minimo', coalesce((c->>'pedido_minimo')::numeric, 0),
      'aviso', coalesce(c->>'pedido_aviso', ''), 'dias_cerrados', coalesce(c->'dias_cerrados', '[]'), 'hoy', public._web360_hoy()));
  end if;
  if 'estadia' = any(v_modos) and coalesce((c->>'mostrar_estadias')::boolean, true) then
    r := r || jsonb_build_object('estadia', jsonb_build_object(
      'opciones', (select coalesce(jsonb_agg(to_jsonb(g) order by g.tarifa, g.nombre), '[]') from public._web360_hab_grupos(s.auth_user_id) g),
      'noches_max', coalesce((c->>'estadia_noches_max')::int, 30), 'dias_max', coalesce((c->>'estadia_dias_max')::int, 180),
      'hora_entrada', coalesce(c->>'hora_entrada', ''), 'hora_salida', coalesce(c->>'hora_salida', ''), 'aviso', coalesce(c->>'estadia_aviso', ''),
      'hoy', public._web360_hoy()));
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
  foreach k in array array['titulo','eslogan','sobre','horario','direccion','whatsapp','aviso','pedido_aviso','estadia_aviso','hora_entrada','hora_salida'] loop
    if c ? k then v_out := v_out || jsonb_build_object(k, left(btrim(coalesce(c->>k, '')), case k when 'sobre' then 1200 when 'aviso' then 160 when 'horario' then 300 when 'hora_entrada' then 40 when 'hora_salida' then 40 else 160 end)); end if;
  end loop;
  foreach k in array array['mapa','facebook','instagram','tiktok','portada','logo'] loop
    if c ? k then
      if not public._web360_url_ok(c->>k) then raise exception 'El enlace de % debe empezar con https://', k using errcode = 'P0001'; end if;
      v_out := v_out || jsonb_build_object(k, coalesce(c->>k, ''));
    end if;
  end loop;
  foreach k in array array['mostrar_catalogo','mostrar_precios','mostrar_reservas','mostrar_agotados','mostrar_pedidos','pedido_llevar','pedido_domicilio','mostrar_estadias'] loop
    if c ? k then v_out := v_out || jsonb_build_object(k, coalesce((c->>k)::boolean, true)); end if;
  end loop;
  foreach k in array array['envio_costo','pedido_minimo'] loop
    if c ? k and coalesce(c->>k, '') <> '' then
      if c->>k !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then raise exception 'Revisa el monto de % (solo números, hasta 2 decimales).', replace(k, '_', ' ') using errcode = 'P0001'; end if;
      v_out := v_out || jsonb_build_object(k, round((c->>k)::numeric, 2));
    end if;
  end loop;
  if c ? 'estadia_noches_max' and coalesce(c->>'estadia_noches_max', '') ~ '^[0-9]{1,3}$' then v_out := v_out || jsonb_build_object('estadia_noches_max', greatest(1, least(60, (c->>'estadia_noches_max')::int))); end if;
  if c ? 'estadia_dias_max' and coalesce(c->>'estadia_dias_max', '') ~ '^[0-9]{1,3}$' then v_out := v_out || jsonb_build_object('estadia_dias_max', greatest(1, least(365, (c->>'estadia_dias_max')::int))); end if;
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

create or replace function public.web360_vista_previa(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); s web360_sitios; k text; c jsonb := coalesce(p->'contenido', '{}'::jsonb);
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._web360_permitido(v_uid) then raise exception 'Tu página web (Web360) viene en el plan Empresa.' using errcode = 'P0001'; end if;
  if jsonb_typeof(c) <> 'object' or length(c::text) > 60000 then raise exception 'Borrador no válido.' using errcode = 'P0001'; end if;
  if jsonb_typeof(c->'ocultos') is distinct from 'array' then c := c - 'ocultos'; end if;
  if jsonb_typeof(c->'dias_cerrados') is distinct from 'array' then c := c - 'dias_cerrados'; end if;
  if coalesce(c->>'dias_max', '30') !~ '^[0-9]{1,2}$' then c := c - 'dias_max'; end if;
  if jsonb_typeof(c->'duraciones') is distinct from 'object' then c := c - 'duraciones'; end if;
  if (select count(*) from jsonb_each_text(coalesce(c->'duraciones', '{}')) e where e.value !~ '^[0-9]{1,3}$') > 0 then c := c - 'duraciones'; end if;
  if (select count(*) from jsonb_array_elements_text(coalesce(c->'ocultos', '[]')) x where x !~ '^[0-9a-f-]{36}$') > 0 then c := c - 'ocultos'; end if;
  if (select count(*) from jsonb_array_elements_text(coalesce(c->'dias_cerrados', '[]')) x where x !~ '^[0-6]$') > 0 then c := c - 'dias_cerrados'; end if;
  foreach k in array array['mostrar_catalogo','mostrar_precios','mostrar_reservas','mostrar_agotados','mostrar_pedidos','pedido_llevar','pedido_domicilio','mostrar_estadias'] loop
    if c ? k and jsonb_typeof(c->k) <> 'boolean' then c := c - k; end if;
  end loop;
  foreach k in array array['envio_costo','pedido_minimo'] loop
    if c ? k and coalesce(c->>k, '') !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then c := c - k; end if;
  end loop;
  foreach k in array array['estadia_noches_max','estadia_dias_max'] loop
    if c ? k and coalesce(c->>k, '') !~ '^[0-9]{1,3}$' then c := c - k; end if;
  end loop;
  if (c->>'estadia_noches_max')::int not between 1 and 60 then c := c - 'estadia_noches_max'; end if;
  if (c->>'estadia_dias_max')::int not between 1 and 365 then c := c - 'estadia_dias_max'; end if;
  s.auth_user_id := v_uid;
  s.slug := coalesce(nullif(lower(btrim(p->>'slug')), ''), 'mi-pagina');
  s.publicado := false;
  s.plantilla := coalesce(nullif(p->>'plantilla', ''), 'moderna');
  s.contenido := c;
  return public._web360_armar(s);
end $$;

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
                                where w.auth_user_id = v_uid and c.estado = 'reservada' and c.fecha >= public._web360_hoy()),
    'estadias_por_confirmar', (select count(*) from web360_estadias w join hotel_reservaciones h on h.id = w.reservacion_id
                                where w.auth_user_id = v_uid and h.estado = 'pendiente' and h.fecha_salida >= public._web360_hoy()),
    'pedidos_por_confirmar', (select count(*) from web360_pedidos where auth_user_id = v_uid and estado = 'por_confirmar'),
    'pedidos_en_curso', (select count(*) from web360_pedidos where auth_user_id = v_uid and estado in ('aceptado', 'listo', 'en_camino')));
end $$;

revoke all on function public._web360_hab_grupos(uuid) from public, anon, authenticated;
revoke all on function public._web360_hab_libres(uuid, text, date, date) from public, anon, authenticated;
revoke all on function public._web360_estadia_sitio(text, date, date) from public, anon, authenticated;
revoke all on function public._web360_armar(public.web360_sitios) from public, anon, authenticated;
revoke all on function public._web360_modos(uuid) from public, anon, authenticated;
revoke all on function public.web360_estadia_disponible(text, date, date, int) from public;
grant execute on function public.web360_estadia_disponible(text, date, date, int) to anon, authenticated;
revoke all on function public.web360_reservar_estadia(text, jsonb) from public;
grant execute on function public.web360_reservar_estadia(text, jsonb) to anon, authenticated;
revoke all on function public.web360_mi_estadia(uuid) from public;
grant execute on function public.web360_mi_estadia(uuid) to anon, authenticated;
revoke all on function public.web360_cancelar_estadia(uuid) from public;
grant execute on function public.web360_cancelar_estadia(uuid) to anon, authenticated;
revoke all on function public.web360_guardar(jsonb) from public, anon;
grant execute on function public.web360_guardar(jsonb) to authenticated;
revoke all on function public.web360_vista_previa(jsonb) from public, anon;
grant execute on function public.web360_vista_previa(jsonb) to authenticated;
revoke all on function public.web360_mi_sitio() from public, anon;
grant execute on function public.web360_mi_sitio() to authenticated;
