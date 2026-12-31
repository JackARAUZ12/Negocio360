-- ============================================================================
-- Pago separado al convertir una proforma en venta  +  Corregir la forma de pago de una venta
-- (pedido de All Plastic, 30-dic-2026; autorizado por Jack: cualquier usuario puede corregir, queda en Auditoría,
--  se permiten días anteriores con advertencia, cualquier venta).
--
-- SOLO AGREGA funciones nuevas. No cambia ninguna función, tabla ni dato existente.
--   _venta_partes_preparar          valida las partes y reparte lo que entró a Caja (neto de IVA) entre ellas
--   _venta_pago_motivo              por qué una venta NO se puede corregir (null = sí se puede)
--   venta_pago_estado               lectura: lo que hay hoy en Caja para esa venta (para mostrar en pantalla)
--   venta_corregir_pago             anula los ingresos de Caja de la venta y crea los nuevos, todo o nada
--   proforma_finalizar_conversion_partes  igual que proforma_finalizar_conversion pero con varios métodos
-- Todas: solo usuarios con sesión (authenticated), solo ven y tocan lo de su propia cuenta.
-- ============================================================================

-- 1) Valida y reparte ---------------------------------------------------------
create or replace function public._venta_partes_preparar(p_uid uuid, p_partes jsonb, p_base numeric, p_caja numeric)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_n int; i int; el jsonb; v_suma numeric := 0; v_asig numeric := 0; v_mc numeric; v_out jsonb := '[]'::jsonb;
  v_base_mon text; v_tasa numeric; v_monto numeric; v_hay_bancos boolean; v_necesita boolean;
  v_mid uuid; v_mnom text; v_banco_id uuid; v_banco_mon text; v_mmb numeric;
begin
  if p_partes is null or jsonb_typeof(p_partes) <> 'array' then
    raise exception 'Faltan las partes del pago.' using errcode = 'P0001';
  end if;
  v_n := jsonb_array_length(p_partes);
  if v_n < 1 or v_n > 8 then raise exception 'El pago debe tener entre 1 y 8 partes.' using errcode = 'P0001'; end if;
  if coalesce(p_base, 0) <= 0 or coalesce(p_caja, 0) <= 0 then
    raise exception 'La venta no tiene un monto que repartir.' using errcode = 'P0001';
  end if;
  select case when upper(coalesce(moneda, 'NIO')) = 'USD' then 'USD' else 'NIO' end, tasa_cambio_usd
    into v_base_mon, v_tasa from configuracion_empresa where auth_user_id = p_uid limit 1;
  v_base_mon := coalesce(v_base_mon, 'NIO');
  select exists (select 1 from bancos where auth_user_id = p_uid and activo) into v_hay_bancos;

  for i in 0 .. v_n - 1 loop
    el := p_partes -> i;
    v_monto := round(coalesce(nullif(el ->> 'monto', '')::numeric, 0), 2);
    if v_monto <= 0 then raise exception 'Cada parte debe tener un monto mayor a cero.' using errcode = 'P0001'; end if;
    v_suma := v_suma + v_monto;
  end loop;
  if abs(v_suma - p_base) >= 0.005 then
    raise exception 'Las partes suman % y el total a repartir es %: deben ser iguales.',
      to_char(v_suma, 'FM999999990.00'), to_char(p_base, 'FM999999990.00') using errcode = 'P0001';
  end if;

  for i in 0 .. v_n - 1 loop
    el := p_partes -> i;
    v_monto := round(coalesce(nullif(el ->> 'monto', '')::numeric, 0), 2);
    select id, nombre into v_mid, v_mnom from metodos_pago
     where id = nullif(el ->> 'metodo_id', '')::uuid and auth_user_id = p_uid;
    if v_mid is null then raise exception 'Método de pago no válido en la parte %.', i + 1 using errcode = 'P0001'; end if;
    v_necesita := v_mnom ~* '(tarjeta|transferencia)';
    v_banco_id := nullif(el ->> 'banco_id', '')::uuid; v_banco_mon := null;
    if v_banco_id is not null then
      select coalesce(nullif(moneda, ''), 'NIO') into v_banco_mon from bancos where id = v_banco_id and auth_user_id = p_uid and activo;
      if not found then raise exception 'Banco no válido en la parte %.', i + 1 using errcode = 'P0001'; end if;
      if not v_necesita then raise exception 'El banco solo se elige con tarjeta o transferencia (parte %).', i + 1 using errcode = 'P0001'; end if;
    elsif v_necesita and v_hay_bancos then
      raise exception 'Elige el banco de la parte de % (tienes bancos creados).', v_mnom using errcode = 'P0001';
    end if;

    v_mc := case when i = v_n - 1 then round(p_caja - v_asig, 2) else round(v_monto * p_caja / p_base, 2) end;
    if v_mc <= 0 then raise exception 'Una de las partes queda en cero al repartir lo que entró a Caja.' using errcode = 'P0001'; end if;
    v_asig := round(v_asig + v_mc, 2);

    v_mmb := null;
    if v_banco_id is not null and v_banco_mon <> v_base_mon then
      if coalesce(v_tasa, 0) <= 0 then raise exception 'Falta configurar la tasa de cambio para usar un banco en otra moneda.' using errcode = 'P0001'; end if;
      if v_base_mon = 'USD' and v_banco_mon = 'NIO' then v_mmb := round(v_mc * v_tasa, 2);
      elsif v_base_mon = 'NIO' and v_banco_mon = 'USD' then v_mmb := round(v_mc / v_tasa, 2);
      else raise exception 'Ese banco está en una moneda que no se puede convertir aquí.' using errcode = 'P0001'; end if;
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('metodo_id', v_mid, 'metodo_nombre', v_mnom, 'banco_id', v_banco_id,
                       'monto', v_monto, 'monto_caja', v_mc, 'monto_moneda_banco', v_mmb));
  end loop;
  return v_out;
end $$;

-- 2) Por qué NO se puede corregir (null = se puede) ------------------------------
create or replace function public._venta_pago_motivo(p_uid uuid, p_venta_id uuid)
returns text
language plpgsql security definer set search_path = public
as $$
declare v record; n int;
begin
  select * into v from ventas where id = p_venta_id and auth_user_id = p_uid;
  if v.id is null then return 'No se encontró la venta.'; end if;
  if v.estado <> 'completada' then return 'Solo se puede corregir el pago de una venta completada.'; end if;
  if coalesce(v.metodo_pago, '') in ('credito', 'fiado') or coalesce(v.estado_pago, '') = 'credito'
     or exists (select 1 from creditos c where c.venta_id = v.id and c.auth_user_id = p_uid and c.estado <> 'cancelado') then
    return 'Las ventas a crédito o fiado se cobran desde Créditos o Fiados, no desde aquí.';
  end if;
  if exists (select 1 from devoluciones_venta d where d.venta_id = v.id and d.auth_user_id = p_uid and d.estado = 'registrada') then
    return 'Esta venta tiene devoluciones registradas. Por seguridad no se corrige su forma de pago.';
  end if;
  select count(*) into n from movimientos_financieros
   where auth_user_id = p_uid and referencia_tipo = 'venta' and referencia_id = v.id
     and tipo_flujo = 'INGRESO' and estado = 'completado' and monto > 0;
  if n = 0 then return 'Esta venta no tiene dinero registrado en Caja que se pueda corregir.'; end if;
  if exists (select 1 from movimientos_financieros
              where auth_user_id = p_uid and referencia_tipo = 'venta' and referencia_id = v.id and estado = 'completado'
                and (tipo_flujo <> 'INGRESO' or tipo_movimiento is distinct from 'VENTA')) then
    return 'Esta venta tiene otros movimientos de dinero (abonos, reversos o devoluciones). No se corrige desde aquí.';
  end if;
  if exists (select 1 from movimientos_financieros
              where auth_user_id = p_uid and referencia_tipo = 'venta' and referencia_id = v.id and estado = 'completado'
                and coalesce(conciliado, false)) then
    return 'Un pago de esta venta ya fue conciliado con el banco. Deshaz la conciliación y vuelve a intentar.';
  end if;
  return null;
end $$;

-- 3) Lectura para la pantalla ----------------------------------------------------
create or replace function public.venta_pago_estado(p_venta_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid(); v record; v_motivo text; v_caja numeric; v_base numeric; v_cert numeric := 0;
  v_lineas jsonb; v_fecha date; v_hoy date := (now() at time zone 'America/Managua')::date; v_cierre boolean;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  v_motivo := public._venta_pago_motivo(v_uid, p_venta_id);
  if v_motivo is not null then return jsonb_build_object('ok', false, 'motivo', v_motivo); end if;
  select * into v from ventas where id = p_venta_id and auth_user_id = v_uid;
  if jsonb_typeof(v.certificados_aplicados) = 'array' then
    select coalesce(sum(round(coalesce(nullif(x ->> 'monto', '')::numeric, 0), 2)), 0) into v_cert from jsonb_array_elements(v.certificados_aplicados) x;
  end if;
  v_base := round(coalesce(v.total, 0) - coalesce(v.retencion_ir_monto, 0) - v_cert, 2);
  select round(sum(monto), 2), min(fecha),
         jsonb_agg(jsonb_build_object('metodo_id', metodo_pago_id, 'metodo', metodo_pago_nombre, 'banco_id', banco_id,
                   'banco', (select b.nombre from bancos b where b.id = m.banco_id), 'monto', monto) order by created_at, id)
    into v_caja, v_fecha, v_lineas
    from movimientos_financieros m
   where auth_user_id = v_uid and referencia_tipo = 'venta' and referencia_id = v.id
     and tipo_flujo = 'INGRESO' and estado = 'completado' and monto > 0;
  v_fecha := coalesce(v_fecha, v.fecha, v_hoy);
  select exists (select 1 from cierres_caja cc where cc.auth_user_id = v_uid
                  and ((cc.tipo is distinct from 'mensual' and cc.fecha = v_fecha)
                    or (cc.tipo = 'mensual' and cc.periodo_inicio is not null and v_fecha between cc.periodo_inicio and cc.periodo_fin)))
      or exists (select 1 from caja_chica_sesiones cs where cs.auth_user_id = v_uid and cs.fecha = v_fecha and cs.estado = 'cerrada')
    into v_cierre;
  return jsonb_build_object('ok', true, 'numero', v.numero_venta, 'total', v.total, 'base', v_base, 'caja', v_caja,
                            'fecha', v_fecha, 'dias_atras', (v_hoy - v_fecha), 'cierre', v_cierre,
                            'metodo', v.metodo_pago_nombre, 'lineas', coalesce(v_lineas, '[]'::jsonb));
end $$;

-- 4) Corregir la forma de pago ----------------------------------------------------
create or replace function public.venta_corregir_pago(p_venta_id uuid, p_partes jsonb, p_usuario text default null, p_perfil_tipo text default 'admin')
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid(); v record; v_motivo text; v_cert numeric := 0; v_base numeric; v_caja numeric;
  v_fecha date; v_origen text; v_partes jsonb; v_n int; i int; el jsonb; v_ids uuid[]; v_nuevo uuid; v_primero uuid;
  v_antes text; v_despues text; v_nombre_metodo text; v_conc text; v_efectivo boolean; v_ok_igual boolean;
  v_hoy date := (now() at time zone 'America/Managua')::date; v_cierre boolean; v_usuario text;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  -- Dos clics o dos pestañas: la venta queda bloqueada mientras se corrige (el segundo intento ve el resultado del primero).
  perform pg_advisory_xact_lock(hashtext('n360_venta_pago:' || p_venta_id::text));
  select * into v from ventas where id = p_venta_id and auth_user_id = v_uid for update;
  v_motivo := public._venta_pago_motivo(v_uid, p_venta_id);
  if v_motivo is not null then raise exception '%', v_motivo using errcode = 'P0001'; end if;

  if jsonb_typeof(v.certificados_aplicados) = 'array' then
    select coalesce(sum(round(coalesce(nullif(x ->> 'monto', '')::numeric, 0), 2)), 0) into v_cert from jsonb_array_elements(v.certificados_aplicados) x;
  end if;
  v_base := round(coalesce(v.total, 0) - coalesce(v.retencion_ir_monto, 0) - v_cert, 2);

  select round(sum(monto), 2), min(fecha) into v_caja, v_fecha from movimientos_financieros
   where auth_user_id = v_uid and referencia_tipo = 'venta' and referencia_id = v.id and tipo_flujo = 'INGRESO' and estado = 'completado' and monto > 0;
  if v_caja > v_base + 0.01 then
    raise exception 'El dinero registrado en Caja (%) es mayor que lo que se cobró (%). Avisa a soporte.',
      to_char(v_caja, 'FM999999990.00'), to_char(v_base, 'FM999999990.00') using errcode = 'P0001';
  end if;

  v_partes := public._venta_partes_preparar(v_uid, p_partes, v_base, v_caja);
  v_n := jsonb_array_length(v_partes);

  -- ¿Es exactamente lo mismo que ya está? (doble clic o reintento) -> no se toca nada.
  select count(*) = v_n and not exists (
           select 1 from (select lower(coalesce(m.metodo_pago_nombre, '')) mn, m.banco_id, round(m.monto, 2) mo
                            from movimientos_financieros m
                           where m.auth_user_id = v_uid and m.referencia_tipo = 'venta' and m.referencia_id = v.id
                             and m.tipo_flujo = 'INGRESO' and m.estado = 'completado' and m.monto > 0) o
           where not exists (select 1 from jsonb_array_elements(v_partes) p
                              where lower(p ->> 'metodo_nombre') = o.mn
                                and (p ->> 'banco_id')::uuid is not distinct from o.banco_id
                                and round((p ->> 'monto_caja')::numeric, 2) = o.mo))
    into v_ok_igual
    from movimientos_financieros m
   where m.auth_user_id = v_uid and m.referencia_tipo = 'venta' and m.referencia_id = v.id
     and m.tipo_flujo = 'INGRESO' and m.estado = 'completado' and m.monto > 0;
  if v_ok_igual then return jsonb_build_object('ok', true, 'sin_cambios', true); end if;

  -- Lo que había antes (para el rastro)
  select string_agg(coalesce(m.metodo_pago_nombre, '—') || coalesce(' (' || b.nombre || ')', '') || ' ' || to_char(m.monto, 'FM999999990.00'), ' + ' order by m.created_at, m.id),
         (array_agg(m.origen_caja order by m.created_at, m.id))[1]
    into v_antes, v_origen
    from movimientos_financieros m left join bancos b on b.id = m.banco_id
   where m.auth_user_id = v_uid and m.referencia_tipo = 'venta' and m.referencia_id = v.id
     and m.tipo_flujo = 'INGRESO' and m.estado = 'completado' and m.monto > 0;

  -- 1) Salen de la cuenta los ingresos anteriores (quedan guardados como anulados: nunca se borran)
  select array_agg(id) into v_ids from movimientos_financieros
   where auth_user_id = v_uid and referencia_tipo = 'venta' and referencia_id = v.id
     and tipo_flujo = 'INGRESO' and estado = 'completado' and monto > 0;
  update movimientos_financieros
     set estado = 'anulado', anulado_en = now(),
         anulado_motivo = 'Corrección de la forma de pago de la venta ' || coalesce(v.numero_venta, '')
   where id = any(v_ids) and auth_user_id = v_uid and estado = 'completado';

  -- 2) Entran los nuevos, en el mismo día de la venta
  v_usuario := coalesce(nullif(btrim(p_usuario), ''), 'Usuario');
  for i in 0 .. v_n - 1 loop
    el := v_partes -> i;
    v_efectivo := (el ->> 'banco_id') is null and (el ->> 'metodo_nombre') ~* 'efectivo';
    insert into movimientos_financieros (auth_user_id, tipo_flujo, tipo_movimiento, concepto, observaciones, monto, saldo_anterior, saldo_resultante,
                                         metodo_pago_id, metodo_pago_nombre, banco_id, monto_moneda_banco, referencia_tipo, referencia_id,
                                         origen_caja, fecha, estado)
    values (v_uid, 'INGRESO', 'VENTA',
            case when v_n = 1 then 'Venta ' || coalesce(v.numero_venta, '') || ' — ' || (el ->> 'metodo_nombre') || ' (forma de pago corregida)'
                 else 'Venta ' || coalesce(v.numero_venta, '') || ' — ' || (el ->> 'metodo_nombre') || ' (pago separado, corregido)' end,
            'Corregido por ' || v_usuario || '. Antes: ' || coalesce(v_antes, '—'),
            (el ->> 'monto_caja')::numeric, 0, 0, (el ->> 'metodo_id')::uuid, el ->> 'metodo_nombre', (el ->> 'banco_id')::uuid,
            (el ->> 'monto_moneda_banco')::numeric, 'venta', v.id,
            case when v_efectivo then v_origen else null end, v_fecha, 'completado')
    returning id into v_nuevo;
    if v_primero is null then v_primero := v_nuevo; end if;
  end loop;

  -- 3) La venta muestra el método real
  select case when v_n = 1 then v_partes -> 0 ->> 'metodo_nombre'
              else 'Pago separado (' || string_agg(p ->> 'metodo_nombre', ' + ') || ')' end
    into v_nombre_metodo from jsonb_array_elements(v_partes) p;
  update ventas set metodo_pago_id = case when v_n = 1 then (v_partes -> 0 ->> 'metodo_id')::uuid else null end,
                    metodo_pago_nombre = v_nombre_metodo, referencia_caja = v_primero, updated_at = now()
   where id = v.id and auth_user_id = v_uid;

  -- 4) Rastro en Auditoría
  select string_agg((p ->> 'metodo_nombre') || coalesce(' (' || (select b.nombre from bancos b where b.id = (p ->> 'banco_id')::uuid) || ')', '') || ' ' || to_char((p ->> 'monto_caja')::numeric, 'FM999999990.00'), ' + ')
    into v_despues from jsonb_array_elements(v_partes) p;
  insert into auditoria_log (auth_user_id, perfil_nombre, perfil_tipo, modulo, tabla, accion, resumen)
  values (v_uid, v_usuario, case when p_perfil_tipo = 'restringido' then 'restringido' else 'admin' end, 'ventas.html', 'ventas', 'UPDATE',
          left('Corrigió la forma de pago de la venta ' || coalesce(v.numero_venta, '') || ' (' || to_char(v_fecha, 'DD/MM/YYYY') || '): antes ' || coalesce(v_antes, '—') || ' → ahora ' || coalesce(v_despues, '—'), 500));

  select exists (select 1 from cierres_caja cc where cc.auth_user_id = v_uid
                  and ((cc.tipo is distinct from 'mensual' and cc.fecha = v_fecha)
                    or (cc.tipo = 'mensual' and cc.periodo_inicio is not null and v_fecha between cc.periodo_inicio and cc.periodo_fin)))
      or exists (select 1 from caja_chica_sesiones cs where cs.auth_user_id = v_uid and cs.fecha = v_fecha and cs.estado = 'cerrada')
    into v_cierre;
  return jsonb_build_object('ok', true, 'sin_cambios', false, 'partes', v_n, 'fecha', v_fecha, 'dias_atras', (v_hoy - v_fecha),
                            'cierre', v_cierre, 'antes', v_antes, 'despues', v_despues);
end $$;

-- 5) Convertir proforma en venta con varios métodos --------------------------------
create or replace function public.proforma_finalizar_conversion_partes(p_venta_id uuid, p_proforma_id uuid, p_partes jsonb, p_convertido_por text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid(); v record; pf record; v_caja numeric; v_partes jsonb; v_n int; i int; el jsonb; v_primero uuid; v_nuevo uuid; v_nombre text;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  perform pg_advisory_xact_lock(hashtext('n360_conv_proforma:' || p_proforma_id::text));
  select * into v from ventas where id = p_venta_id and auth_user_id = v_uid for update;
  select * into pf from proformas where id = p_proforma_id and auth_user_id = v_uid for update;
  if v.id is null or pf.id is null then raise exception 'No se encontró la venta o la proforma'; end if;
  if v.proforma_id is distinct from pf.id then raise exception 'Esa venta no es de esa proforma'; end if;
  -- Ya convertida (reintento o doble clic): no se registra nada otra vez; responde igual que la función de siempre.
  if pf.estado = 'convertida' then
    return public.proforma_finalizar_conversion(p_venta_id, p_proforma_id, null, null, null, p_convertido_por);
  end if;
  if v.estado <> 'completada' then raise exception 'La venta no está activa'; end if;
  if v.certificados_aplicados is not null and jsonb_typeof(v.certificados_aplicados) = 'array' and jsonb_array_length(v.certificados_aplicados) > 0 then
    raise exception 'El pago separado no está disponible cuando la proforma tiene un anticipo aplicado.' using errcode = 'P0001';
  end if;

  v_caja := round(coalesce(pf.total, 0) - coalesce(pf.impuesto, 0), 2);
  -- Si ya hay ingreso de caja de esta venta (reintento a medias), no se duplica: la función de siempre lo respeta.
  if not exists (select 1 from movimientos_financieros m where m.auth_user_id = v_uid and m.referencia_tipo = 'venta' and m.referencia_id = v.id
                    and m.tipo_flujo = 'INGRESO' and m.estado = 'completado') then
    v_partes := public._venta_partes_preparar(v_uid, p_partes, round(coalesce(pf.total, 0), 2), v_caja);
    v_n := jsonb_array_length(v_partes);
    if v_n < 2 then raise exception 'El pago separado necesita al menos 2 partes.' using errcode = 'P0001'; end if;
    for i in 0 .. v_n - 1 loop
      el := v_partes -> i;
      insert into movimientos_financieros (auth_user_id, tipo_flujo, tipo_movimiento, concepto, monto, saldo_anterior, saldo_resultante,
                                           metodo_pago_id, metodo_pago_nombre, banco_id, monto_moneda_banco, referencia_tipo, referencia_id, fecha, estado)
      values (v_uid, 'INGRESO', 'VENTA',
              'Venta ' || coalesce(v.numero_venta, '') || ' — ' || (el ->> 'metodo_nombre') || ' (pago separado, desde proforma ' || coalesce(pf.numero_proforma, '') || ')',
              (el ->> 'monto_caja')::numeric, 0, 0, (el ->> 'metodo_id')::uuid, el ->> 'metodo_nombre', (el ->> 'banco_id')::uuid,
              (el ->> 'monto_moneda_banco')::numeric, 'venta', v.id, (now() at time zone 'America/Managua')::date, 'completado')
      returning id into v_nuevo;
      if v_primero is null then v_primero := v_nuevo; end if;
    end loop;
    select 'Pago separado (' || string_agg(p ->> 'metodo_nombre', ' + ') || ')' into v_nombre from jsonb_array_elements(v_partes) p;
    update ventas set metodo_pago_id = null, metodo_pago_nombre = v_nombre, referencia_caja = v_primero, updated_at = now()
     where id = v.id and auth_user_id = v_uid;
  end if;

  -- Inventario, IVA, historial del cliente y marcar la proforma: lo hace la función de siempre (no se toca).
  return public.proforma_finalizar_conversion(p_venta_id, p_proforma_id, null, null, null, p_convertido_por);
end $$;

revoke all on function public._venta_partes_preparar(uuid, jsonb, numeric, numeric) from public, anon, authenticated;
revoke all on function public._venta_pago_motivo(uuid, uuid) from public, anon, authenticated;
revoke all on function public.venta_pago_estado(uuid) from public, anon;
revoke all on function public.venta_corregir_pago(uuid, jsonb, text, text) from public, anon;
revoke all on function public.proforma_finalizar_conversion_partes(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.venta_pago_estado(uuid) to authenticated;
grant execute on function public.venta_corregir_pago(uuid, jsonb, text, text) to authenticated;
grant execute on function public.proforma_finalizar_conversion_partes(uuid, uuid, jsonb, text) to authenticated;
