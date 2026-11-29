-- Respaldo (28-nov-2026) de la función ANTES del cambio de moneda por banco. Para volver atrás:
-- drop function public.registrar_transferencia_interna(uuid, numeric, text, uuid, text, uuid, text, text, boolean, date, numeric, numeric);
-- y ejecutar esto:
CREATE OR REPLACE FUNCTION public.registrar_transferencia_interna(p_transferencia_id uuid, p_monto numeric, p_sale_origen_caja text, p_sale_banco uuid, p_entra_origen_caja text, p_entra_banco uuid, p_concepto_sale text, p_concepto_entra text, p_es_reverso boolean, p_fecha date)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare v_uid uuid := auth.uid(); v_base numeric; v_t timestamptz; v_rev boolean := coalesce(p_es_reverso, false);
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'mensaje', 'Sin sesión activa'); end if;
  if coalesce(p_monto, 0) <= 0 then return jsonb_build_object('ok', false, 'mensaje', 'El monto debe ser mayor que 0'); end if;
  if p_transferencia_id is null or p_fecha is null then return jsonb_build_object('ok', false, 'mensaje', 'Datos incompletos'); end if;
  if p_sale_origen_caja is not distinct from p_entra_origen_caja and p_sale_banco is not distinct from p_entra_banco then
    return jsonb_build_object('ok', false, 'mensaje', 'El origen y el destino deben ser distintos'); end if;
  if (p_sale_origen_caja is not null and p_sale_origen_caja not in ('chica','general'))
     or (p_entra_origen_caja is not null and p_entra_origen_caja not in ('chica','general')) then
    return jsonb_build_object('ok', false, 'mensaje', 'Cuenta no válida'); end if;
  if p_sale_banco is not null and not exists (select 1 from bancos where id = p_sale_banco and auth_user_id = v_uid) then
    return jsonb_build_object('ok', false, 'mensaje', 'La cuenta de origen no es válida'); end if;
  if p_entra_banco is not null and not exists (select 1 from bancos where id = p_entra_banco and auth_user_id = v_uid) then
    return jsonb_build_object('ok', false, 'mensaje', 'La cuenta de destino no es válida'); end if;
  if v_rev then
    if not exists (select 1 from movimientos_financieros where auth_user_id = v_uid and transferencia_id = p_transferencia_id and es_reverso = false) then
      return jsonb_build_object('ok', false, 'mensaje', 'No se encontró la transferencia original'); end if;
  else
    if exists (select 1 from movimientos_financieros where transferencia_id = p_transferencia_id) then
      return jsonb_build_object('ok', false, 'mensaje', 'Esa transferencia ya existe'); end if;
  end if;
  select saldo_resultante into v_base from movimientos_financieros
   where auth_user_id = v_uid and estado = 'completado' order by created_at desc, id desc limit 1;
  v_base := coalesce(v_base, 0);
  v_t := clock_timestamp();
  insert into movimientos_financieros (auth_user_id, tipo_flujo, tipo_movimiento, concepto, monto, saldo_anterior, saldo_resultante,
      origen_caja, banco_id, estado, fecha, transferencia_id, referencia_tipo, es_reverso, created_at)
  values
    (v_uid, 'EGRESO',  'TRANSFERENCIA', p_concepto_sale,  p_monto, v_base, round(v_base - p_monto, 2),
      p_sale_origen_caja,  p_sale_banco,  'completado', p_fecha, p_transferencia_id, 'transferencia', v_rev, v_t),
    (v_uid, 'INGRESO', 'TRANSFERENCIA', p_concepto_entra, p_monto, round(v_base - p_monto, 2), round(v_base, 2),
      p_entra_origen_caja, p_entra_banco, 'completado', p_fecha, p_transferencia_id, 'transferencia', v_rev, v_t + interval '1 millisecond');
  return jsonb_build_object('ok', true);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'mensaje', 'Esta transferencia ya fue revertida');
end $function$;
grant execute on function public.registrar_transferencia_interna(uuid, numeric, text, uuid, text, uuid, text, text, boolean, date) to authenticated;
