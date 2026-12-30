-- Etapa 0 · Inscribir una cuenta existente en el motor de rubros SIN cambiar nada:
-- registra como rubros los módulos que ya tiene encendidos, con "flags_encendidos" vacío
-- (el motor no encendió nada). Así, quitar uno después solo apaga su módulo principal
-- y nunca lo que la cuenta ya tenía. Si la cuenta ya está inscrita, no hace nada.
create or replace function public._rubro_inscribir(p_uid uuid, p_por text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d text[]; v_rub jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('n360_rubros:' || p_uid::text));
  if exists (select 1 from cuenta_rubros where auth_user_id = p_uid) then
    return jsonb_build_object('ok', true, 'ya', true);
  end if;
  select coalesce(array_agg(c.clave order by c.orden), '{}') into d from rubros_catalogo c
   where c.flag_principal is not null and coalesce((public._rubro_flags_de(p_uid)->>c.flag_principal)::boolean, false);
  insert into cuenta_rubros(auth_user_id, rubro, principal, flags_encendidos, creado_por)
  select p_uid, x, x = d[1], '{}', p_por from unnest(d) x;
  select coalesce(jsonb_agg(jsonb_build_object('rubro', rubro, 'principal', principal, 'flags_encendidos', flags_encendidos) order by rubro), '[]') into v_rub
    from cuenta_rubros where auth_user_id = p_uid;
  if cardinality(d) > 0 then
    insert into rubros_bitacora(auth_user_id, rubros_antes, rubros_despues, flags_antes, flags_despues, hecho_por)
    values (p_uid, '[]', v_rub, '{}', '{}', p_por || ' (inscripción)');
  end if;
  return jsonb_build_object('ok', true, 'rubros', v_rub);
end $$;
revoke all on function public._rubro_inscribir(uuid, text) from public, anon, authenticated;

-- Inscripción manual por el administrador
create or replace function public.rubro_inscribir(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_plan text;
begin
  if not public.is_admin_activo() then raise exception 'Solo administradores' using errcode = 'P0001'; end if;
  select plan into v_plan from usuarios where auth_user_id = p_uid;
  if v_plan is null or v_plan not in ('negocio', 'empresa') then
    raise exception 'Solo cuentas Negocio o Empresa entran al motor de rubros.' using errcode = 'P0001';
  end if;
  return public._rubro_inscribir(p_uid, 'admin');
end $$;
revoke all on function public.rubro_inscribir(uuid) from public, anon;
grant execute on function public.rubro_inscribir(uuid) to authenticated;

-- rubro_aplicar inscribe primero (sin cambios) si la cuenta aún no estaba en el motor
create or replace function public.rubro_aplicar(p_uid uuid, p_rubros text[], p_principal text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_yo uuid := auth.uid(); v_admin boolean := public.is_admin_activo(); v_central uuid; v_plan text; pc record;
  v_lim int; v_ad int; v_n int; x text; v_por text; v_res jsonb; v_suc jsonb := '[]'; s record;
begin
  if v_yo is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if p_uid is null then raise exception 'Falta la cuenta.' using errcode = 'P0001'; end if;
  v_central := public._plan_cuenta_central(p_uid);
  if v_central <> p_uid then raise exception 'Los rubros se eligen en la cuenta central; las sucursales los heredan.' using errcode = 'P0001'; end if;
  if not v_admin and v_yo <> p_uid then raise exception 'No tienes permiso para cambiar los rubros de esta cuenta.' using errcode = 'P0001'; end if;
  select plan into v_plan from usuarios where auth_user_id = p_uid;
  if v_plan is null or v_plan not in ('negocio', 'empresa') then
    raise exception 'Los rubros son para los planes Negocio y Empresa. Esta cuenta no cambia.' using errcode = 'P0001';
  end if;
  select * into pc from planes_catalogo where clave = v_plan;
  foreach x in array coalesce(p_rubros, '{}') loop
    if x <> 'general' and not exists (select 1 from rubros_catalogo c where c.clave = x and c.activo and v_plan = any(c.planes)) then
      raise exception 'El rubro % no está disponible en el plan %.', x, pc.nombre using errcode = 'P0001';
    end if;
  end loop;
  select count(distinct y) into v_n from unnest(coalesce(p_rubros, '{}')) y where y <> 'general';
  select coalesce(sum(cantidad), 0) into v_ad from cuenta_adicionales where auth_user_id = p_uid and tipo = 'rubro';
  v_lim := coalesce((pc.limites->>'rubros')::int, 0) + v_ad;
  if v_n > v_lim then
    raise exception 'Tu plan % incluye % rubro(s) y elegiste %. Puedes agregar otro por US$% al mes.', pc.nombre, v_lim, v_n,
      coalesce(pc.precios_adicionales->>'rubro', '5') using errcode = 'P0001';
  end if;
  v_por := case when v_admin then 'admin' else 'dueño' end;
  perform public._rubro_inscribir(p_uid, v_por);   -- primero registra lo que ya tiene, sin cambiar nada
  v_res := public._rubro_aplicar_cuenta(p_uid, p_rubros, p_principal, v_por);
  for s in select auth_user_id_sucursal u from sucursales where auth_user_id_central = p_uid and coalesce(es_central, false) = false and auth_user_id_sucursal is not null loop
    if exists (select 1 from configuracion_empresa where auth_user_id = s.u) then
      perform public._rubro_inscribir(s.u, v_por || ' (central)');
      v_suc := v_suc || jsonb_build_array(public._rubro_aplicar_cuenta(s.u, p_rubros, p_principal, v_por || ' (central)'));
    end if;
  end loop;
  return v_res || jsonb_build_object('sucursales', v_suc);
end $$;

