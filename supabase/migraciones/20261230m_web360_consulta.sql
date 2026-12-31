-- ============================================================
-- 20261230m · Web360: modo Consulta (agua potable, mensajería, transporte)
-- * Agua: el abonado ve su saldo con su código + últimos 4 números de su teléfono o cédula.
-- * Mensajería: número de envío + últimos 4 del teléfono → abre el rastreo que ya existe (rastreo.html).
-- * Transporte: la página muestra un formulario para cotizar flete por WhatsApp (sin datos guardados).
-- Solo LEE datos: no cambia cobros, cargos, envíos ni caja.
-- Candado: 5 intentos fallidos por código = 15 min de espera; 30 fallidos por negocio en 10 min = espera;
-- el mensaje es el mismo si el código no existe o si los números no coinciden.
-- Respaldos en respaldo_funciones_20261229.
-- ============================================================

create table if not exists public.web360_consultas (
  id bigserial primary key,
  auth_user_id uuid not null,
  tipo text not null,
  ref text not null,
  ok boolean not null,
  creado_en timestamptz not null default now()
);
create index if not exists web360_consultas_cuenta on public.web360_consultas(auth_user_id, creado_en desc);
create index if not exists web360_consultas_ref on public.web360_consultas(auth_user_id, tipo, ref, creado_en desc);
alter table public.web360_consultas enable row level security;
revoke all on public.web360_consultas from anon, authenticated;
revoke all on sequence public.web360_consultas_id_seq from anon, authenticated;

create or replace function public._web360_modos(p_uid uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(nullif(array(
           select distinct case when c.web_modo in ('catalogo', 'cita', 'pedido', 'estadia', 'consulta') then c.web_modo else 'catalogo' end
           from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro
           where cr.auth_user_id = p_uid order by 1), '{}'), array['catalogo']);
$$;

-- ¿esta consulta está frenada? (devuelve el motivo o null)
create or replace function public._web360_consulta_freno(p_uid uuid, p_tipo text, p_ref text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when (select count(*) from web360_consultas where auth_user_id = p_uid and tipo = p_tipo and ref = p_ref and not ok and creado_en > now() - interval '15 minutes') >= 5
      then 'Demasiados intentos con ese número. Espera 15 minutos o escríbenos por WhatsApp.'
    when (select count(*) from web360_consultas where auth_user_id = p_uid and not ok and creado_en > now() - interval '10 minutes') >= 30
      then 'Hay demasiados intentos fallidos en este momento. Espera unos minutos o escríbenos por WhatsApp.'
    when (select count(*) from web360_consultas where auth_user_id = p_uid and creado_en > now() - interval '1 hour') >= 400
      then 'Hay muchas consultas en este momento. Intenta en unos minutos.'
  end;
$$;

-- revisa que la página tenga esa consulta encendida; devuelve el sitio
create or replace function public._web360_consulta_sitio(p_slug text, p_que text)
returns public.web360_sitios language plpgsql stable security definer set search_path = public as $$
declare s web360_sitios; d jsonb;
begin
  select * into s from web360_sitios where slug = lower(btrim(coalesce(p_slug, ''))) and publicado;
  if s.auth_user_id is null or not public._web360_permitido(s.auth_user_id) then raise exception 'Esta consulta no está disponible.' using errcode = 'P0001'; end if;
  d := public._web360_armar(s)->'consulta';
  if d is null or not coalesce((d->>p_que)::boolean, false) then raise exception 'Esta consulta no está disponible.' using errcode = 'P0001'; end if;
  return s;
end $$;

create or replace function public.web360_consultar_agua(p_slug text, p_codigo text, p_digitos text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s web360_sitios; v_uid uuid; v_cod text := upper(left(btrim(coalesce(p_codigo, '')), 30)); v_dig text := btrim(coalesce(p_digitos, ''));
  a record; v_freno text; v_tot numeric;
begin
  s := public._web360_consulta_sitio(p_slug, 'agua'); v_uid := s.auth_user_id;
  if v_cod = '' then raise exception 'Escribe tu código de abonado.' using errcode = 'P0001'; end if;
  if v_dig !~ '^[0-9]{4}$' then raise exception 'Escribe los últimos 4 números de tu teléfono.' using errcode = 'P0001'; end if;
  v_freno := public._web360_consulta_freno(v_uid, 'agua', v_cod);
  if v_freno is not null then return jsonb_build_object('ok', false, 'motivo', 'freno', 'mensaje', v_freno); end if;
  select * into a from agua_abonados where auth_user_id = v_uid and upper(btrim(codigo)) = v_cod
     and v_dig in (right(regexp_replace(coalesce(whatsapp, ''), '\D', '', 'g'), 4), right(regexp_replace(coalesce(telefono, ''), '\D', '', 'g'), 4),
                   right(regexp_replace(coalesce(cedula, ''), '\D', '', 'g'), 4))
     and length(v_dig) = 4
  limit 1;
  if a.id is null then
    insert into web360_consultas(auth_user_id, tipo, ref, ok) values (v_uid, 'agua', v_cod, false);
    return jsonb_build_object('ok', false, 'motivo', 'no_coincide', 'mensaje', 'No encontramos un recibo con esos datos. Revisa tu código y los 4 números, o escríbenos por WhatsApp.');
  end if;
  insert into web360_consultas(auth_user_id, tipo, ref, ok) values (v_uid, 'agua', v_cod, true);
  select coalesce(sum(greatest(monto - coalesce(pagado, 0), 0)), 0) into v_tot from agua_cargos where abonado_id = a.id and estado in ('pendiente', 'parcial');
  return jsonb_build_object('ok', true, 'nombre', split_part(btrim(coalesce(a.nombre, '')), ' ', 1), 'codigo', a.codigo, 'sector', a.sector, 'estado', a.estado,
    'cuota', a.cuota, 'saldo_favor', coalesce(a.saldo_favor, 0), 'total', v_tot,
    'pendientes', (select coalesce(jsonb_agg(jsonb_build_object('concepto', coalesce(nullif(btrim(g.concepto), ''), initcap(replace(g.tipo, '_', ' '))),
                     'periodo', g.periodo, 'vence', g.vence, 'monto', g.monto, 'pendiente', greatest(g.monto - coalesce(g.pagado, 0), 0)) order by g.periodo nulls first, g.created_at), '[]')
                   from agua_cargos g where g.abonado_id = a.id and g.estado in ('pendiente', 'parcial')),
    'ultimo_pago', (select jsonb_build_object('fecha', (b.created_at at time zone 'America/Managua')::date, 'monto', b.monto) from agua_cobros b
                    where b.abonado_id = a.id and b.estado = 'aplicado' order by b.created_at desc limit 1));
end $$;

create or replace function public.web360_rastrear_envio(p_slug text, p_numero text, p_digitos text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s web360_sitios; v_uid uuid; v_num text := upper(regexp_replace(left(btrim(coalesce(p_numero, '')), 30), '\s', '', 'g')); v_dig text := btrim(coalesce(p_digitos, ''));
  e record; v_freno text; v_numn text;
begin
  s := public._web360_consulta_sitio(p_slug, 'envios'); v_uid := s.auth_user_id;
  if v_num = '' then raise exception 'Escribe el número de tu envío.' using errcode = 'P0001'; end if;
  if v_dig !~ '^[0-9]{4}$' then raise exception 'Escribe los últimos 4 números del teléfono.' using errcode = 'P0001'; end if;
  v_numn := case when v_num ~ '^[0-9]{1,9}$' then (v_num::bigint)::text end;   -- "78" encuentra ENV-000078
  v_freno := public._web360_consulta_freno(v_uid, 'envio', v_num);
  if v_freno is not null then return jsonb_build_object('ok', false, 'motivo', 'freno', 'mensaje', v_freno); end if;
  select id, rastreo_token into e from mensajeria_envios
   where auth_user_id = v_uid
     and (upper(numero) = v_num or (v_numn is not null and numero ~ ('^[A-Za-z]+-0*' || v_numn || '$')))
     and v_dig in (right(regexp_replace(coalesce(destinatario_telefono, ''), '\D', '', 'g'), 4), right(regexp_replace(coalesce(remitente_telefono, ''), '\D', '', 'g'), 4))
     and rastreo_token is not null
   order by created_at desc limit 1;
  if e.id is null then
    insert into web360_consultas(auth_user_id, tipo, ref, ok) values (v_uid, 'envio', v_num, false);
    return jsonb_build_object('ok', false, 'motivo', 'no_coincide', 'mensaje', 'No encontramos un envío con esos datos. Revisa el número y los 4 dígitos, o escríbenos por WhatsApp.');
  end if;
  insert into web360_consultas(auth_user_id, tipo, ref, ok) values (v_uid, 'envio', v_num, true);
  return jsonb_build_object('ok', true, 'token', e.rastreo_token);
end $$;

create or replace function public._web360_armar(s public.web360_sitios)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ce record; v_modos text[]; c jsonb; v_ocultos text[]; r jsonb; v_ped boolean; v_precios boolean; v_agua boolean; v_env boolean; v_flete boolean;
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
  if 'consulta' = any(v_modos) then
    v_agua := coalesce((c->>'mostrar_consulta')::boolean, true) and exists (select 1 from cuenta_rubros where auth_user_id = s.auth_user_id and rubro = 'agua_potable')
              and coalesce((select usa_modulo_agua from configuracion_empresa where auth_user_id = s.auth_user_id), false);
    v_env := coalesce((c->>'mostrar_consulta')::boolean, true) and exists (select 1 from cuenta_rubros where auth_user_id = s.auth_user_id and rubro = 'mensajeria')
              and public._msj_activo(s.auth_user_id);
    v_flete := coalesce((c->>'mostrar_flete')::boolean, true) and exists (select 1 from cuenta_rubros where auth_user_id = s.auth_user_id and rubro = 'transporte');
    if v_agua or v_env or v_flete then
      r := r || jsonb_build_object('consulta', jsonb_build_object('agua', v_agua, 'envios', v_env, 'flete', v_flete, 'aviso', coalesce(c->>'consulta_aviso', '')));
    end if;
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
  foreach k in array array['titulo','eslogan','sobre','horario','direccion','whatsapp','aviso','pedido_aviso','estadia_aviso','hora_entrada','hora_salida','consulta_aviso'] loop
    if c ? k then v_out := v_out || jsonb_build_object(k, left(btrim(coalesce(c->>k, '')), case k when 'sobre' then 1200 when 'aviso' then 160 when 'horario' then 300 when 'hora_entrada' then 40 when 'hora_salida' then 40 else 160 end)); end if;
  end loop;
  foreach k in array array['mapa','facebook','instagram','tiktok','portada','logo'] loop
    if c ? k then
      if not public._web360_url_ok(c->>k) then raise exception 'El enlace de % debe empezar con https://', k using errcode = 'P0001'; end if;
      v_out := v_out || jsonb_build_object(k, coalesce(c->>k, ''));
    end if;
  end loop;
  foreach k in array array['mostrar_catalogo','mostrar_precios','mostrar_reservas','mostrar_agotados','mostrar_pedidos','pedido_llevar','pedido_domicilio','mostrar_estadias','mostrar_consulta','mostrar_flete'] loop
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
  foreach k in array array['mostrar_catalogo','mostrar_precios','mostrar_reservas','mostrar_agotados','mostrar_pedidos','pedido_llevar','pedido_domicilio','mostrar_estadias','mostrar_consulta','mostrar_flete'] loop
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

revoke all on function public._web360_consulta_freno(uuid, text, text) from public, anon, authenticated;
revoke all on function public._web360_consulta_sitio(text, text) from public, anon, authenticated;
revoke all on function public._web360_armar(public.web360_sitios) from public, anon, authenticated;
revoke all on function public._web360_modos(uuid) from public, anon, authenticated;
revoke all on function public.web360_consultar_agua(text, text, text) from public;
grant execute on function public.web360_consultar_agua(text, text, text) to anon, authenticated;
revoke all on function public.web360_rastrear_envio(text, text, text) from public;
grant execute on function public.web360_rastrear_envio(text, text, text) to anon, authenticated;
revoke all on function public.web360_guardar(jsonb) from public, anon;
grant execute on function public.web360_guardar(jsonb) to authenticated;
revoke all on function public.web360_vista_previa(jsonb) from public, anon;
grant execute on function public.web360_vista_previa(jsonb) to authenticated;
