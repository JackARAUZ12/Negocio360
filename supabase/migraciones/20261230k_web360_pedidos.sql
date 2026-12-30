-- ============================================================
-- 20261230k · Web360: modo Pedido (restaurante, panadería, heladería)
-- La visita arma su pedido (para llevar o a domicilio) y lo envía. Queda en
-- web360_pedidos para que el dueño lo acepte, lo prepare y lo entregue.
-- NO toca ventas, caja ni inventario: el cobro se hace en Ventas como siempre
-- (botón "Cobrar en Ventas" que abre la venta con el pedido cargado).
-- Respaldos de las funciones cambiadas en respaldo_funciones_20261229.
-- ============================================================

create table if not exists public.web360_pedidos (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,
  numero int not null,
  token uuid not null default gen_random_uuid() unique,
  clave uuid not null,
  tipo text not null check (tipo in ('llevar', 'domicilio')),
  cliente text not null,
  telefono text not null,
  direccion text,
  referencia text,
  hora text,
  nota text,
  items jsonb not null,
  subtotal numeric(12,2) not null,
  envio numeric(12,2) not null default 0,
  total numeric(12,2) not null,
  estado text not null default 'por_confirmar' check (estado in ('por_confirmar','aceptado','listo','en_camino','entregado','rechazado','cancelado')),
  motivo text,
  atendido_por text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (auth_user_id, clave),
  unique (auth_user_id, numero)
);
create index if not exists web360_pedidos_cuenta_estado on public.web360_pedidos(auth_user_id, estado, creado_en desc);
create index if not exists web360_pedidos_cuenta_tel on public.web360_pedidos(auth_user_id, telefono);
alter table public.web360_pedidos enable row level security;
drop policy if exists web360_pedidos_ver_propios on public.web360_pedidos;
create policy web360_pedidos_ver_propios on public.web360_pedidos for select to authenticated using (auth_user_id = auth.uid());
revoke all on public.web360_pedidos from anon;
revoke insert, update, delete on public.web360_pedidos from authenticated;
grant select on public.web360_pedidos to authenticated;

-- modos listos: catálogo, cita y ahora pedido (los demás muestran catálogo)
create or replace function public._web360_modos(p_uid uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(nullif(array(
           select distinct case when c.web_modo in ('catalogo', 'cita', 'pedido') then c.web_modo else 'catalogo' end
           from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro
           where cr.auth_user_id = p_uid order by 1), '{}'), array['catalogo']);
$$;

-- ¿la página de este sitio recibe pedidos?
create or replace function public._web360_pedidos_activos(s public.web360_sitios)
returns boolean language sql stable security definer set search_path = public as $$
  select 'pedido' = any(public._web360_modos(s.auth_user_id))
     and coalesce((s.contenido->>'mostrar_pedidos')::boolean, true)
     and (coalesce((s.contenido->>'pedido_llevar')::boolean, true) or coalesce((s.contenido->>'pedido_domicilio')::boolean, false));
$$;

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

-- guardar: igual que antes + opciones de pedidos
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
  foreach k in array array['titulo','eslogan','sobre','horario','direccion','whatsapp','aviso','pedido_aviso'] loop
    if c ? k then v_out := v_out || jsonb_build_object(k, left(btrim(coalesce(c->>k, '')), case k when 'sobre' then 1200 when 'aviso' then 160 when 'horario' then 300 else 160 end)); end if;
  end loop;
  foreach k in array array['mapa','facebook','instagram','tiktok','portada','logo'] loop
    if c ? k then
      if not public._web360_url_ok(c->>k) then raise exception 'El enlace de % debe empezar con https://', k using errcode = 'P0001'; end if;
      v_out := v_out || jsonb_build_object(k, coalesce(c->>k, ''));
    end if;
  end loop;
  foreach k in array array['mostrar_catalogo','mostrar_precios','mostrar_reservas','mostrar_agotados','mostrar_pedidos','pedido_llevar','pedido_domicilio'] loop
    if c ? k then v_out := v_out || jsonb_build_object(k, coalesce((c->>k)::boolean, true)); end if;
  end loop;
  foreach k in array array['envio_costo','pedido_minimo'] loop
    if c ? k and coalesce(c->>k, '') <> '' then
      if c->>k !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then raise exception 'Revisa el monto de % (solo números, hasta 2 decimales).', replace(k, '_', ' ') using errcode = 'P0001'; end if;
      v_out := v_out || jsonb_build_object(k, round((c->>k)::numeric, 2));
    end if;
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

-- vista previa: igual que antes + limpia las opciones de pedidos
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
  foreach k in array array['mostrar_catalogo','mostrar_precios','mostrar_reservas','mostrar_agotados','mostrar_pedidos','pedido_llevar','pedido_domicilio'] loop
    if c ? k and jsonb_typeof(c->k) <> 'boolean' then c := c - k; end if;
  end loop;
  foreach k in array array['envio_costo','pedido_minimo'] loop
    if c ? k and coalesce(c->>k, '') !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then c := c - k; end if;
  end loop;
  s.auth_user_id := v_uid;
  s.slug := coalesce(nullif(lower(btrim(p->>'slug')), ''), 'mi-pagina');
  s.publicado := false;
  s.plantilla := coalesce(nullif(p->>'plantilla', ''), 'moderna');
  s.contenido := c;
  return public._web360_armar(s);
end $$;

-- ---------- la visita hace su pedido (sin sesión) ----------
create or replace function public.web360_pedir(p_slug text, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s web360_sitios; v_uid uuid; c jsonb; v_clave uuid; v_ya record; v_ocultos text[];
  v_nombre text := btrim(coalesce(p->>'nombre', '')); v_tel text := regexp_replace(coalesce(p->>'telefono', ''), '\D', '', 'g');
  v_tipo text := coalesce(p->>'tipo', ''); v_dir text := left(btrim(coalesce(p->>'direccion', '')), 300); v_ref text := left(btrim(coalesce(p->>'referencia', '')), 200);
  v_hora text := left(btrim(coalesce(p->>'hora', '')), 40); v_nota text := left(btrim(coalesce(p->>'nota', '')), 300);
  it record; pr record; v_lineas jsonb := '[]'; v_sub numeric := 0; v_env numeric := 0; v_n int := 0; v_num int; v_token uuid;
begin
  select * into s from web360_sitios where slug = lower(btrim(coalesce(p_slug, ''))) and publicado;
  if s.auth_user_id is null or not public._web360_permitido(s.auth_user_id) or not public._web360_pedidos_activos(s) then
    raise exception 'Este negocio no recibe pedidos en línea.' using errcode = 'P0001';
  end if;
  v_uid := s.auth_user_id; c := s.contenido;
  if coalesce(p->>'sitio_web', '') <> '' then raise exception 'No se pudo enviar el pedido.' using errcode = 'P0001'; end if;
  begin v_clave := nullif(p->>'clave', '')::uuid; exception when others then v_clave := null; end;
  if v_clave is null then raise exception 'Falta la clave del pedido.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('web360_pedido:' || v_uid::text));
  select token, numero, total, estado into v_ya from web360_pedidos where auth_user_id = v_uid and clave = v_clave;
  if v_ya.token is not null then return jsonb_build_object('ok', true, 'ya', true, 'token', v_ya.token, 'numero', v_ya.numero, 'total', v_ya.total, 'estado', v_ya.estado); end if;
  if c->'dias_cerrados' @> to_jsonb(extract(dow from public._web360_hoy())::int) then raise exception 'Hoy no estamos recibiendo pedidos. ¡Te esperamos otro día!' using errcode = 'P0001'; end if;
  if length(v_nombre) < 2 or length(v_nombre) > 80 then raise exception 'Escribe tu nombre.' using errcode = 'P0001'; end if;
  if length(v_tel) < 8 or length(v_tel) > 15 then raise exception 'Escribe tu número de WhatsApp (8 dígitos o con código de país).' using errcode = 'P0001'; end if;
  if v_tipo = 'llevar' and not coalesce((c->>'pedido_llevar')::boolean, true) then raise exception 'Este negocio no tiene pedidos para llevar.' using errcode = 'P0001'; end if;
  if v_tipo = 'domicilio' and not coalesce((c->>'pedido_domicilio')::boolean, false) then raise exception 'Este negocio no tiene entrega a domicilio.' using errcode = 'P0001'; end if;
  if v_tipo not in ('llevar', 'domicilio') then raise exception 'Elige si es para llevar o a domicilio.' using errcode = 'P0001'; end if;
  if v_tipo = 'domicilio' and length(v_dir) < 5 then raise exception 'Escribe la dirección de entrega.' using errcode = 'P0001'; end if;
  if v_tipo = 'llevar' then v_dir := null; v_ref := null; end if;
  if v_hora = '' then v_hora := 'Lo antes posible'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'Tu pedido está vacío.' using errcode = 'P0001'; end if;
  if jsonb_array_length(p->'items') > 60 then raise exception 'Máximo 60 productos distintos por pedido.' using errcode = 'P0001'; end if;
  v_ocultos := coalesce(array(select jsonb_array_elements_text(c->'ocultos')), '{}');
  for it in select lower(x->>'id') id, x->>'cantidad' cant from jsonb_array_elements(p->'items') x loop
    if coalesce(it.id, '') !~ '^[0-9a-f-]{36}$' or coalesce(it.cant, '') !~ '^[0-9]{1,3}$' or it.cant::int < 1 then
      raise exception 'Revisa las cantidades de tu pedido.' using errcode = 'P0001';
    end if;
    if v_lineas @> jsonb_build_array(jsonb_build_object('producto_id', it.id)) then raise exception 'Revisa tu pedido: hay productos repetidos.' using errcode = 'P0001'; end if;
    select id, nombre, precio, tipo, stock_actual into pr from productos
      where id = it.id::uuid and auth_user_id = v_uid and coalesce(activo, true) and not (id::text = any(v_ocultos));
    if pr.id is null or pr.precio is null then raise exception 'Algún producto ya no está disponible. Recarga la página.' using errcode = 'P0001'; end if;
    if pr.tipo = 'producto' and coalesce(pr.stock_actual, 0) <= 0 then raise exception '"%" se agotó. Quítalo de tu pedido, por favor.', pr.nombre using errcode = 'P0001'; end if;
    v_lineas := v_lineas || jsonb_build_array(jsonb_build_object('producto_id', pr.id, 'nombre', pr.nombre, 'cantidad', it.cant::int,
                  'precio', round(pr.precio, 2), 'total', round(pr.precio, 2) * it.cant::int));
    v_sub := v_sub + round(pr.precio, 2) * it.cant::int;
  end loop;
  if v_sub < coalesce((c->>'pedido_minimo')::numeric, 0) then
    raise exception 'El pedido mínimo es de C$ %.', to_char(coalesce((c->>'pedido_minimo')::numeric, 0), 'FM999G999D00') using errcode = 'P0001';
  end if;
  if v_tipo = 'domicilio' then v_env := coalesce((c->>'envio_costo')::numeric, 0); end if;
  select count(*) into v_n from web360_pedidos where auth_user_id = v_uid and telefono = v_tel and estado in ('por_confirmar', 'aceptado', 'listo', 'en_camino');
  if v_n >= 3 then raise exception 'Ya tienes 3 pedidos en curso con este negocio. Si necesitas algo más, escríbeles por WhatsApp.' using errcode = 'P0001'; end if;
  if (select count(*) from web360_pedidos where auth_user_id = v_uid and creado_en > now() - interval '1 hour') >= 40 then
    raise exception 'Hay muchos pedidos en este momento. Intenta en unos minutos.' using errcode = 'P0001';
  end if;
  select coalesce(max(numero), 0) + 1 into v_num from web360_pedidos where auth_user_id = v_uid;
  insert into web360_pedidos(auth_user_id, numero, clave, tipo, cliente, telefono, direccion, referencia, hora, nota, items, subtotal, envio, total)
  values (v_uid, v_num, v_clave, v_tipo, v_nombre, v_tel, nullif(v_dir, ''), nullif(v_ref, ''), v_hora, nullif(v_nota, ''), v_lineas, v_sub, v_env, v_sub + v_env)
  returning token into v_token;
  return jsonb_build_object('ok', true, 'token', v_token, 'numero', v_num, 'subtotal', v_sub, 'envio', v_env, 'total', v_sub + v_env, 'estado', 'por_confirmar');
end $$;

create or replace function public.web360_mi_pedido(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('slug', s.slug, 'negocio', coalesce(nullif(ce.nombre_comercial, ''), 'Mi negocio'),
           'whatsapp', coalesce(nullif(s.contenido->>'whatsapp', ''), ce.whatsapp, ce.telefono),
           'numero', w.numero, 'estado', w.estado, 'tipo', w.tipo, 'items', w.items, 'subtotal', w.subtotal, 'envio', w.envio, 'total', w.total,
           'hora', w.hora, 'direccion', w.direccion, 'motivo', w.motivo, 'creado_en', w.creado_en, 'puede_cancelar', w.estado = 'por_confirmar')
  from web360_pedidos w join web360_sitios s on s.auth_user_id = w.auth_user_id
  left join configuracion_empresa ce on ce.auth_user_id = w.auth_user_id
  where w.token = p_token;
$$;

create or replace function public.web360_cancelar_pedido(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w record;
begin
  select id, estado into w from web360_pedidos where token = p_token for update;
  if w.id is null then raise exception 'No encontramos ese pedido.' using errcode = 'P0001'; end if;
  if w.estado <> 'por_confirmar' then raise exception 'El negocio ya está preparando tu pedido. Para cambiarlo, escríbeles por WhatsApp.' using errcode = 'P0001'; end if;
  update web360_pedidos set estado = 'cancelado', motivo = 'Cancelado por el cliente', actualizado_en = now() where id = w.id;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- el dueño atiende sus pedidos ----------
create or replace function public.web360_pedido_estado(p_id uuid, p_estado text, p_motivo text default null, p_quien text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); w record; v_ok boolean;
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  select * into w from web360_pedidos where id = p_id and auth_user_id = v_uid for update;
  if w.id is null then raise exception 'No se encontró el pedido.' using errcode = 'P0001'; end if;
  v_ok := case w.estado
    when 'por_confirmar' then p_estado in ('aceptado', 'rechazado')
    when 'aceptado' then p_estado in ('listo', 'en_camino', 'entregado', 'cancelado')
    when 'listo' then p_estado in ('en_camino', 'entregado', 'cancelado')
    when 'en_camino' then p_estado in ('entregado', 'cancelado')
    else false end;
  if p_estado = 'en_camino' and w.tipo <> 'domicilio' then v_ok := false; end if;
  if not v_ok then
    raise exception 'Este pedido ya está "%"; no se puede pasar a "%". Recarga la lista.', replace(w.estado, '_', ' '), replace(p_estado, '_', ' ') using errcode = 'P0001';
  end if;
  update web360_pedidos set estado = p_estado, actualizado_en = now(),
    motivo = case when p_estado in ('rechazado', 'cancelado') then nullif(left(btrim(coalesce(p_motivo, '')), 200), '') else motivo end,
    atendido_por = coalesce(nullif(left(btrim(coalesce(p_quien, '')), 80), ''), atendido_por)
  where id = w.id;
  return jsonb_build_object('ok', true, 'estado', p_estado);
end $$;

-- mi sitio: igual que antes + pedidos por confirmar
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
    'pedidos_por_confirmar', (select count(*) from web360_pedidos where auth_user_id = v_uid and estado = 'por_confirmar'),
    'pedidos_en_curso', (select count(*) from web360_pedidos where auth_user_id = v_uid and estado in ('aceptado', 'listo', 'en_camino')));
end $$;

revoke all on function public._web360_pedidos_activos(public.web360_sitios) from public, anon, authenticated;
revoke all on function public._web360_armar(public.web360_sitios) from public, anon, authenticated;
revoke all on function public._web360_modos(uuid) from public, anon, authenticated;
revoke all on function public.web360_pedir(text, jsonb) from public;
grant execute on function public.web360_pedir(text, jsonb) to anon, authenticated;
revoke all on function public.web360_mi_pedido(uuid) from public;
grant execute on function public.web360_mi_pedido(uuid) to anon, authenticated;
revoke all on function public.web360_cancelar_pedido(uuid) from public;
grant execute on function public.web360_cancelar_pedido(uuid) to anon, authenticated;
revoke all on function public.web360_pedido_estado(uuid, text, text, text) from public, anon;
grant execute on function public.web360_pedido_estado(uuid, text, text, text) to authenticated;
revoke all on function public.web360_guardar(jsonb) from public, anon;
grant execute on function public.web360_guardar(jsonb) to authenticated;
revoke all on function public.web360_vista_previa(jsonb) from public, anon;
grant execute on function public.web360_vista_previa(jsonb) to authenticated;
revoke all on function public.web360_mi_sitio() from public, anon;
grant execute on function public.web360_mi_sitio() to authenticated;
