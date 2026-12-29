-- 20261229d · Plan Empresa (US$20): catálogo, límites, mensajes y Centro de Empresa
-- Solo afecta a cuentas con plan 'empresa' (nuevas, creadas con código Empresa).
-- Clásico (premium), Catálogo360, Base y Negocio siguen igual.
insert into public.respaldo_funciones_20261229 (nombre, definicion, guardado_en)
select '20261229d_antes:' || p.proname, pg_get_functiondef(p.oid), now()
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('_basico_limite_inicial', 'autorizar_cuenta_interna', 'admin_plan_adicional');

-- 1) El plan en el catálogo
insert into public.planes_catalogo (clave, nombre, precio_mensual, orden, limites, precios_adicionales, maximos_adicionales,
                                    modulos_excluidos, flags_excluidos, rubros_permitidos, descripcion) values
 ('empresa', 'Empresa', 20, 30,
   '{"usuarios":5,"sucursales":1,"bodegas":1,"rubros":2,"negocios":0}'::jsonb,
   '{"usuario":2,"sucursal":5,"bodega":5,"rubro":5,"negocio":8}'::jsonb,
   '{}'::jsonb, '{}', '{}',
   array['usa_modulo_hotel','usa_modulo_restaurante','usa_modulo_farmacia','usa_modulo_veterinaria','usa_modulo_insumos','usa_modulo_agro',
         'usa_modulo_agua','usa_modulo_taller','usa_modulo_panaderia','usa_modulo_transporte','usa_modulo_mensajeria','usa_modulo_clinica','usa_modulo_microfinanciera'],
   'Empresa con varias sucursales: todo Negocio360, Centro de Empresa, 5 usuarios, central + 1 sucursal + 1 bodega y 2 paquetes de rubro. Crece con adicionales.')
on conflict (clave) do nothing;

-- 2) Cuenta nueva Empresa: 5 usuarios; Mis Negocios cuenta la principal (1) + adicionales
create or replace function public._basico_limite_inicial()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_base int; v_ad int;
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
  if new.plan = 'empresa' and (tg_op = 'INSERT' or old.plan is distinct from 'empresa') then
    select coalesce((limites->>'usuarios')::int, 5) into v_base from public.planes_catalogo where clave = 'empresa';
    v_base := coalesce(v_base, 5);
    if tg_op = 'INSERT' or not public.is_admin_activo() or new.limite_perfiles is not distinct from old.limite_perfiles then
      new.limite_perfiles := greatest(v_base, case when tg_op = 'UPDATE' and public.is_admin_activo() then coalesce(old.limite_perfiles, 0) else 0 end);
    end if;
    select coalesce(sum(cantidad), 0) into v_ad from public.cuenta_adicionales where auth_user_id = new.auth_user_id and tipo = 'negocio';
    new.limite_negocios := 1 + coalesce(v_ad, 0);
  end if;
  return new;
end $$;

-- 3) Mensajes de límite: ofrecen el adicional con su precio cuando el plan lo vende
create or replace function public.autorizar_cuenta_interna(p_email text)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_mi_email text;
  v_tipo text;
  v_pe jsonb; v_lim int; v_usados int; v_nombre text;
  v_precio numeric; v_ad int; v_max int; v_fem boolean; v_sing text; v_plur text; v_es_emp boolean;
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
      v_precio := coalesce((v_pe->'precios_adicionales'->>v_tipo)::numeric, 0);
      v_ad     := coalesce((v_pe->'adicionales'->>v_tipo)::int, 0);
      v_max    := (v_pe->'maximos_adicionales'->>v_tipo)::int;
      v_fem    := v_tipo in ('sucursal', 'bodega');
      v_sing   := case v_tipo when 'sucursal' then 'sucursal' when 'bodega' then 'bodega' else 'negocio adicional' end;
      v_plur   := case v_tipo when 'sucursal' then 'sucursales' when 'bodega' then 'bodegas' else 'negocios adicionales' end;
      v_es_emp := (v_pe->>'plan') = 'empresa';
      return jsonb_build_object('ok', false, 'limite_plan', true,
        'mensaje', case
          when v_precio > 0 and v_ad < coalesce(v_max, 999) then
            case when v_lim = 0
              then 'Tu plan ' || (v_pe->>'nombre') || ' no incluye ' || v_plur || '. Puedes agregar ' || case when v_fem then 'una' else 'uno' end
                   || ' por US$' || trim(to_char(v_precio, 'FM999990.##'), '.') || ' al mes' || case when v_es_emp then '' else ', o pasarte al plan Empresa' end || '. Escríbenos por WhatsApp.'
              else 'Tu plan ' || (v_pe->>'nombre') || ' tiene ' || v_lim || ' ' || case when v_lim = 1 then v_sing else v_plur end || ' y ya '
                   || case when v_lim = 1 then (case when v_fem then 'la' else 'lo' end) else (case when v_fem then 'las' else 'los' end) end
                   || ' usas. Puedes agregar ' || case when v_fem then 'otra' else 'otro' end || ' por US$' || trim(to_char(v_precio, 'FM999990.##'), '.') || ' al mes. Escríbenos por WhatsApp.' end
          when v_lim > 0 then
            'Tu plan ' || (v_pe->>'nombre') || ' ya tiene el máximo de ' || v_lim || ' ' || case when v_lim = 1 then v_sing else v_plur end || '.'
            || case when v_es_emp then ' Escríbenos por WhatsApp para ampliarlo.' else ' Para tener más, escríbenos por WhatsApp y te pasamos al plan Empresa.' end
          else 'Tu plan ' || (v_pe->>'nombre') || ' no incluye ' || v_plur || '. Escríbenos por WhatsApp para pasarte al plan Empresa.' end);
    end if;
  end if;
  insert into public.registro_autorizaciones (email, auth_user_id_dueno, tipo, expira_en)
  values (v_email, v_uid, v_tipo, now() + interval '15 minutes')
  on conflict (email) do nothing;
  if not found then return jsonb_build_object('ok', false, 'mensaje', 'Ese correo interno ya se usó'); end if;
  return jsonb_build_object('ok', true);
end $function$;

-- 4) Adicional "negocio" en Empresa: también ajusta el límite que usa Mis Negocios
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
  -- (las sucursales/bodegas que el cliente está creando en este momento también cuentan)
  if p_tipo in ('sucursal','bodega','rubro','negocio') and p_cantidad < v_actual then
    if coalesce((c.limites->>(case p_tipo when 'sucursal' then 'sucursales' when 'bodega' then 'bodegas' when 'rubro' then 'rubros' else 'negocios' end))::int, 0) + p_cantidad
       < coalesce((v_uso->>(case p_tipo when 'sucursal' then 'sucursales' when 'bodega' then 'bodegas' when 'rubro' then 'rubros' else 'negocios' end))::int, 0)
         + (select count(*) from public.registro_autorizaciones r where r.auth_user_id_dueno = p_uid and r.tipo = p_tipo and r.usado_en is null and r.expira_en > now()) then
      raise exception 'La cuenta usa más de lo que quedaría. Pídele que desactive uno primero.';
    end if;
  end if;
  if p_tipo = 'usuario' then
    update public.usuarios set limite_perfiles = v_base + p_cantidad where auth_user_id = p_uid;
  else
    insert into public.cuenta_adicionales (auth_user_id, tipo, cantidad, actualizado_en, actualizado_por)
    values (p_uid, p_tipo, p_cantidad, now(), v_por)
    on conflict (auth_user_id, tipo) do update set cantidad = excluded.cantidad, actualizado_en = now(), actualizado_por = v_por;
    if p_tipo = 'negocio' and v_plan = 'empresa' then
      update public.usuarios set limite_negocios = 1 + p_cantidad where auth_user_id = p_uid;
    end if;
  end if;
  insert into public.cuenta_plan_historial (auth_user_id, cambio, detalle, por)
  values (p_uid, 'adicional', jsonb_build_object('tipo', p_tipo, 'antes', v_actual, 'ahora', p_cantidad), v_por);
  return public.plan_efectivo(p_uid);
end $$;

-- 5) Centro de Empresa: resumen de toda la empresa (solo lectura, solo la cuenta central)
--    Mismas reglas que el Dashboard: ventas completadas sin IVA, menos devoluciones;
--    gastos activos; saldo = último movimiento completado; stock bajo igual que el Dashboard.
create or replace function public.empresa_centro(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_central uuid; v_ids uuid[]; v_cuentas jsonb; v_serie jsonb; v_recientes jsonb;
  v_ini timestamptz; v_fin timestamptz;
begin
  if v_uid is null then raise exception 'Sin sesión'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then raise exception 'Fechas no válidas'; end if;
  v_central := public._grupo_central_de(v_uid);
  if v_central <> v_uid then return jsonb_build_object('ok', false, 'motivo', 'solo_central'); end if;
  v_ids := public._grupo_ids_de_central(v_central);
  v_ini := p_desde::timestamptz;
  v_fin := (p_hasta::text || 'T23:59:59')::timestamptz;

  select coalesce(jsonb_agg(x order by x->>'orden', x->>'nombre'), '[]'::jsonb) into v_cuentas from (
    select jsonb_build_object(
      'id', a.id,
      'orden', case when a.id = v_central then '0' when s.tipo = 'bodega' then '2' else '1' end,
      'nombre', coalesce(case when a.id = v_central then null else s.nombre end,
                         (select nullif(ce.nombre_comercial, '') from configuracion_empresa ce where ce.auth_user_id = a.id),
                         (select nullif(u.nombre_negocio, '') from usuarios u where u.auth_user_id = a.id), 'Central'),
      'tipo', case when a.id = v_central then 'central' else coalesce(s.tipo, 'sucursal') end,
      'activa', coalesce(s.activa, true),
      'ventas_n', (select count(*) from ventas v where v.auth_user_id = a.id and v.estado = 'completada' and v.fecha >= v_ini and v.fecha <= v_fin),
      'ventas', coalesce((select sum(coalesce(v.total,0) - coalesce(v.impuesto,0)) from ventas v where v.auth_user_id = a.id and v.estado = 'completada' and v.fecha >= v_ini and v.fecha <= v_fin), 0),
      'costo', coalesce((select sum(coalesce(v.costo_total,0)) from ventas v where v.auth_user_id = a.id and v.estado = 'completada' and v.fecha >= v_ini and v.fecha <= v_fin), 0),
      'devoluciones', coalesce((select sum(coalesce(d.total,0) - coalesce(d.impuesto,0)) from devoluciones_venta d where d.auth_user_id = a.id and d.fecha >= p_desde and d.fecha <= p_hasta), 0),
      'costo_devuelto', coalesce((select sum(coalesce(d.costo_reingresado,0)) from devoluciones_venta d where d.auth_user_id = a.id and d.fecha >= p_desde and d.fecha <= p_hasta), 0),
      'gastos', coalesce((select sum(coalesce(g.monto,0)) from gastos g where g.auth_user_id = a.id and g.estado = 'activo' and g.fecha >= p_desde and g.fecha <= p_hasta), 0),
      'saldo', (select m.saldo_resultante from movimientos_financieros m where m.auth_user_id = a.id and m.estado = 'completado' order by m.created_at desc limit 1),
      'ultima_venta', (select max(v.created_at) from ventas v where v.auth_user_id = a.id and v.estado = 'completada'),
      'stock_bajo', (select count(*) from productos p where p.auth_user_id = a.id and p.tipo = 'producto'
                       and case when p.stock_minimo is not null then coalesce(p.stock_actual,0) <= coalesce(p.stock_minimo,0) else coalesce(p.stock_actual,0) < 5 end),
      'productos', (select count(*) from productos p where p.auth_user_id = a.id and p.tipo = 'producto')
    ) x
    from unnest(v_ids) as a(id)
    left join sucursales s on s.auth_user_id_sucursal = a.id and s.auth_user_id_central = v_central and a.id <> v_central
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object('fecha', f, 'cuentas', c) order by f), '[]'::jsonb) into v_serie from (
    select f, jsonb_object_agg(id, monto) c from (
      select v.fecha::date f, v.auth_user_id id, sum(coalesce(v.total,0) - coalesce(v.impuesto,0)) monto
        from ventas v where v.auth_user_id = any(v_ids) and v.estado = 'completada' and v.fecha >= v_ini and v.fecha <= v_fin
       group by 1, 2
    ) t group by f
  ) z;

  select coalesce(jsonb_agg(r order by r->>'created_at' desc), '[]'::jsonb) into v_recientes from (
    select jsonb_build_object('id', v.auth_user_id, 'numero', coalesce(v.numero_venta, v.numero_factura), 'total', v.total,
                              'cliente', v.cliente_nombre, 'created_at', v.created_at, 'por', coalesce(v.atendido_por, v.creado_por_nombre)) r
      from ventas v where v.auth_user_id = any(v_ids) and v.estado = 'completada'
     order by v.created_at desc limit 8
  ) w;

  return jsonb_build_object('ok', true, 'central', v_central, 'desde', p_desde, 'hasta', p_hasta,
    'cuentas', v_cuentas, 'serie', v_serie, 'recientes', v_recientes, 'generado', now());
end $$;
revoke all on function public.empresa_centro(date, date) from public, anon;
grant execute on function public.empresa_centro(date, date) to authenticated;
