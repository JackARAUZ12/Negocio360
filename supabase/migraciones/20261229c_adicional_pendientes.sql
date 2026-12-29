-- 20261229c · admin_plan_adicional: al bajar un adicional, cuenta también las altas en curso (15 min)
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
  end if;
  insert into public.cuenta_plan_historial (auth_user_id, cambio, detalle, por)
  values (p_uid, 'adicional', jsonb_build_object('tipo', p_tipo, 'antes', v_actual, 'ahora', p_cantidad), v_por);
  return public.plan_efectivo(p_uid);
end $$;
