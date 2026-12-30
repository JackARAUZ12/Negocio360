-- ============================================================
-- 20261230g · Web360: vista previa para el dueño
-- * _web360_armar(sitio): arma los datos de la página (lo mismo que ve el público).
-- * web360_publico(slug): igual que antes, ahora usa _web360_armar (mismo resultado).
-- * web360_vista_previa(borrador): el dueño ve su página con cambios SIN guardar.
--   Solo lee datos de su propia cuenta; no escribe nada.
-- ============================================================
create or replace function public._web360_armar(s public.web360_sitios)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ce record; v_modos text[]; c jsonb; v_ocultos text[]; r jsonb;
begin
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

create or replace function public.web360_publico(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s web360_sitios;
begin
  select * into s from web360_sitios where slug = lower(btrim(coalesce(p_slug, ''))) and publicado;
  if s.auth_user_id is null or not public._web360_permitido(s.auth_user_id) then return null; end if;
  return public._web360_armar(s);
end $$;

create or replace function public.web360_vista_previa(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); s web360_sitios; k text; c jsonb := coalesce(p->'contenido', '{}'::jsonb);
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._web360_permitido(v_uid) then raise exception 'Tu página web (Web360) viene en el plan Empresa.' using errcode = 'P0001'; end if;
  if jsonb_typeof(c) <> 'object' or length(c::text) > 60000 then raise exception 'Borrador no válido.' using errcode = 'P0001'; end if;
  -- valores que _web360_armar convierte: si vienen mal, se descartan (no rompen la vista)
  if jsonb_typeof(c->'ocultos') is distinct from 'array' then c := c - 'ocultos'; end if;
  if jsonb_typeof(c->'dias_cerrados') is distinct from 'array' then c := c - 'dias_cerrados'; end if;
  if coalesce(c->>'dias_max', '30') !~ '^[0-9]{1,2}$' then c := c - 'dias_max'; end if;
  if jsonb_typeof(c->'duraciones') is distinct from 'object' then c := c - 'duraciones'; end if;
  if (select count(*) from jsonb_each_text(coalesce(c->'duraciones', '{}')) e where e.value !~ '^[0-9]{1,3}$') > 0 then c := c - 'duraciones'; end if;
  if (select count(*) from jsonb_array_elements_text(coalesce(c->'ocultos', '[]')) x where x !~ '^[0-9a-f-]{36}$') > 0 then c := c - 'ocultos'; end if;
  if (select count(*) from jsonb_array_elements_text(coalesce(c->'dias_cerrados', '[]')) x where x !~ '^[0-6]$') > 0 then c := c - 'dias_cerrados'; end if;
  foreach k in array array['mostrar_catalogo','mostrar_precios','mostrar_reservas','mostrar_agotados'] loop
    if c ? k and jsonb_typeof(c->k) <> 'boolean' then c := c - k; end if;
  end loop;
  s.auth_user_id := v_uid;
  s.slug := coalesce(nullif(lower(btrim(p->>'slug')), ''), 'mi-pagina');
  s.publicado := false;
  s.plantilla := coalesce(nullif(p->>'plantilla', ''), 'moderna');
  s.contenido := c;
  return public._web360_armar(s);
end $$;

revoke all on function public._web360_armar(public.web360_sitios) from public, anon, authenticated;
revoke all on function public.web360_vista_previa(jsonb) from public, anon;
grant execute on function public.web360_vista_previa(jsonb) to authenticated;
revoke all on function public.web360_publico(text) from public;
grant execute on function public.web360_publico(text) to anon, authenticated;
