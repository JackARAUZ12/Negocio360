-- 20261229b · Plan Negocio: sucursal extra US$8 al mes (máximo 2)
-- Solo afecta al plan 'negocio'. El plan Clásico (premium), Catálogo360 y Base no cambian.
-- Respaldo previo de las 3 funciones y de la fila del catálogo en respaldo_funciones_20261229.

insert into public.respaldo_funciones_20261229 (nombre, definicion, guardado_en)
select '20261229b_antes:' || p.proname, pg_get_functiondef(p.oid), now()
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('plan_efectivo', 'autorizar_cuenta_interna', 'admin_plan_adicional');
insert into public.respaldo_funciones_20261229 (nombre, definicion, guardado_en)
select '20261229b_antes:planes_catalogo', jsonb_agg(to_jsonb(pc))::text, now() from public.planes_catalogo pc;

alter table public.planes_catalogo add column if not exists maximos_adicionales jsonb not null default '{}'::jsonb;

update public.planes_catalogo
   set precios_adicionales = precios_adicionales || '{"sucursal": 8}'::jsonb,
       maximos_adicionales = maximos_adicionales || '{"sucursal": 2}'::jsonb,
       actualizado_en = now()
 where clave = 'negocio';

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
    'maximos_adicionales', coalesce(c.maximos_adicionales, '{}'::jsonb),
    'total_mensual', round(v_total, 2));
end $$;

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
        'mensaje', case
          when v_tipo = 'sucursal' and coalesce((v_pe->'precios_adicionales'->>'sucursal')::numeric, 0) > 0
               and coalesce((v_pe->'adicionales'->>'sucursal')::int, 0) < coalesce((v_pe->'maximos_adicionales'->>'sucursal')::int, 999)
            then case when v_lim = 0 then 'Tu plan ' || (v_pe->>'nombre') || ' no incluye sucursales. Puedes agregar una por US$' || (v_pe->'precios_adicionales'->>'sucursal') || ' al mes, o pasarte al plan Empresa. Escríbenos por WhatsApp.'
                 else 'Tu plan ' || (v_pe->>'nombre') || ' tiene ' || v_lim || case when v_lim = 1 then ' sucursal' else ' sucursales' end || ' y ya ' || case when v_lim = 1 then 'la usas' else 'las usas' end || '. Puedes agregar otra por US$' || (v_pe->'precios_adicionales'->>'sucursal') || ' al mes. Escríbenos por WhatsApp.' end
          when v_tipo = 'sucursal' and v_lim > 0
            then 'Tu plan ' || (v_pe->>'nombre') || ' ya tiene el máximo de ' || v_lim || case when v_lim = 1 then ' sucursal' else ' sucursales' end || '. Para tener más, escríbenos por WhatsApp y te pasamos al plan Empresa.'
          when v_lim = 0
            then 'Tu plan ' || (v_pe->>'nombre') || ' no incluye ' || v_nombre || '. Escríbenos por WhatsApp para pasarte al plan Empresa.'
          else 'Tu plan ' || (v_pe->>'nombre') || ' incluye ' || v_lim || ' ' || case when v_lim = 1 then rtrim(v_nombre, 's') else v_nombre end || ' y ya ' || case when v_lim = 1 then 'la usas' else 'las usas' end || '. Escríbenos por WhatsApp para agregar otra.' end);
    end if;
  end if;
  insert into public.registro_autorizaciones (email, auth_user_id_dueno, tipo, expira_en)
  values (v_email, v_uid, v_tipo, now() + interval '15 minutes')
  on conflict (email) do nothing;
  if not found then return jsonb_build_object('ok', false, 'mensaje', 'Ese correo interno ya se usó'); end if;
  return jsonb_build_object('ok', true);
end $function$;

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
  -- tope de adicionales del plan (solo al subir; bajar siempre se permite)
  if p_cantidad > v_actual and c.maximos_adicionales ? p_tipo and p_cantidad > (c.maximos_adicionales->>p_tipo)::int then
    raise exception 'El plan % permite como máximo % % extra. Para más, pásalo al plan Empresa.', c.nombre, c.maximos_adicionales->>p_tipo,
      case p_tipo when 'sucursal' then 'sucursales' when 'bodega' then 'bodegas' when 'rubro' then 'paquetes de rubro' when 'usuario' then 'usuarios' else p_tipo end;
  end if;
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
