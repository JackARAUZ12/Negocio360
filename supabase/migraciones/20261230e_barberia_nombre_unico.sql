-- Barbería · comisión por servicio: el nombre del beneficiario no choca con otro igual (vendedor u otro barbero).
create or replace function public.barberia_comision_config(p_profesional_id uuid, p_base text, p_valor numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); p record; v_id uuid; v_nom text;
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._rubro_tiene_funcion(v_uid, 'comision_servicio') then raise exception 'Tu rubro no tiene comisión por servicio.' using errcode = 'P0001'; end if;
  select * into p from agenda_profesionales where id = p_profesional_id and auth_user_id = v_uid;
  if p.id is null then raise exception 'El profesional no existe.' using errcode = 'P0001'; end if;
  if p_base not in ('servicio', 'servicio_fijo', 'ninguna') then raise exception 'Tipo de comisión no válido.' using errcode = 'P0001'; end if;
  if p_base <> 'ninguna' and (p_valor is null or p_valor < 0 or (p_base = 'servicio' and p_valor > 100) or p_valor > 100000) then
    raise exception 'Escribe un valor válido (porcentaje de 0 a 100, o un monto).' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('n360_comision_prof:' || p_profesional_id::text));
  select id into v_id from comision_beneficiarios where profesional_id = p.id and auth_user_id = v_uid;
  -- el nombre de quien recibe comisión es único en la cuenta: si ya lo usa otro (un vendedor u otro barbero), se distingue
  v_nom := left(btrim(p.nombre), 120);
  if exists (select 1 from comision_beneficiarios where auth_user_id = v_uid and lower(btrim(nombre)) = lower(v_nom) and id is distinct from v_id) then
    v_nom := left(btrim(p.nombre), 100) || ' (agenda)';
    if exists (select 1 from comision_beneficiarios where auth_user_id = v_uid and lower(btrim(nombre)) = lower(v_nom) and id is distinct from v_id) then
      v_nom := left(btrim(p.nombre), 100) || ' (' || left(p.id::text, 6) || ')';
    end if;
  end if;
  if p_base = 'ninguna' then
    if v_id is not null then update comision_beneficiarios set activo = false, updated_at = now() where id = v_id; end if;
    return jsonb_build_object('ok', true, 'activo', false);
  end if;
  if v_id is null then
    insert into comision_beneficiarios(auth_user_id, nombre, base, valor, fecha_inicio, profesional_id, activo, notas)
    values (v_uid, v_nom, p_base, round(p_valor, 2), (now() at time zone 'America/Managua')::date, p.id, true, 'Comisión por servicio (agenda)')
    returning id into v_id;
  else
    -- cambiar el porcentaje no recalcula lo ya generado: aplica a los servicios nuevos
    update comision_beneficiarios set base = p_base, valor = round(p_valor, 2), nombre = v_nom, activo = true,
      fecha_inicio = case when activo then fecha_inicio else (now() at time zone 'America/Managua')::date end, updated_at = now()
     where id = v_id;
  end if;
  return jsonb_build_object('ok', true, 'beneficiario_id', v_id);
end $$;

