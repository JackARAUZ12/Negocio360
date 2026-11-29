-- Transferencias entre cuentas propias respetando la MONEDA de cada banco (30-nov-2026).
-- Antes: el monto siempre se tomaba en la moneda del negocio. En un negocio en dólares, pasar C$18,500 de un banco
-- en córdobas a otro en córdobas se guardaba como US$18,500.
-- Ahora (opcional, compatible): p_monto_banco_sale / p_monto_banco_entra = monto EN LA MONEDA DEL BANCO de cada lado
-- (se guarda en monto_moneda_banco, igual que hacen Ventas y Compras). p_monto sigue siendo el monto en la moneda del
-- negocio (Caja total no cambia: las dos patas llevan el mismo p_monto).
-- La reversión copia sola el monto en moneda de banco de la transferencia original (devuelve exactamente lo mismo).
-- Quien llama con los 10 parámetros de siempre funciona igual que antes.
drop function if exists public.registrar_transferencia_interna(uuid, numeric, text, uuid, text, uuid, text, text, boolean, date);
create or replace function public.registrar_transferencia_interna(
  p_transferencia_id uuid, p_monto numeric, p_sale_origen_caja text, p_sale_banco uuid, p_entra_origen_caja text, p_entra_banco uuid,
  p_concepto_sale text, p_concepto_entra text, p_es_reverso boolean, p_fecha date,
  p_monto_banco_sale numeric default null, p_monto_banco_entra numeric default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_uid uuid := auth.uid(); v_base numeric; v_t timestamptz; v_rev boolean := coalesce(p_es_reverso, false);
  v_mon_neg text; v_mb_sale numeric := null; v_mb_entra numeric := null; v_mon_sale text; v_mon_entra text;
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
    -- Se devuelve exactamente lo que se movió: sale del banco que recibió y entra al que envió, con sus mismos montos
    select m.monto_moneda_banco into v_mb_sale from movimientos_financieros m
     where m.auth_user_id = v_uid and m.transferencia_id = p_transferencia_id and m.es_reverso = false and m.tipo_flujo = 'INGRESO' limit 1;
    select m.monto_moneda_banco into v_mb_entra from movimientos_financieros m
     where m.auth_user_id = v_uid and m.transferencia_id = p_transferencia_id and m.es_reverso = false and m.tipo_flujo = 'EGRESO' limit 1;
  else
    if exists (select 1 from movimientos_financieros where transferencia_id = p_transferencia_id) then
      return jsonb_build_object('ok', false, 'mensaje', 'Esa transferencia ya existe'); end if;
    -- Monto en moneda del banco: solo para un banco cuya moneda es distinta a la del negocio
    select case when c.moneda = 'USD' then 'USD' else 'NIO' end into v_mon_neg from configuracion_empresa c where c.auth_user_id = v_uid limit 1;
    v_mon_neg := coalesce(v_mon_neg, 'NIO');
    if p_monto_banco_sale is not null then
      select coalesce(moneda, 'NIO') into v_mon_sale from bancos where id = p_sale_banco;
      if p_sale_banco is null or v_mon_sale = v_mon_neg or p_monto_banco_sale <= 0 then
        return jsonb_build_object('ok', false, 'mensaje', 'Monto de la cuenta de origen no válido'); end if;
      v_mb_sale := round(p_monto_banco_sale, 2);
    end if;
    if p_monto_banco_entra is not null then
      select coalesce(moneda, 'NIO') into v_mon_entra from bancos where id = p_entra_banco;
      if p_entra_banco is null or v_mon_entra = v_mon_neg or p_monto_banco_entra <= 0 then
        return jsonb_build_object('ok', false, 'mensaje', 'Monto de la cuenta de destino no válido'); end if;
      v_mb_entra := round(p_monto_banco_entra, 2);
    end if;
  end if;

  select saldo_resultante into v_base from movimientos_financieros
   where auth_user_id = v_uid and estado = 'completado' order by created_at desc, id desc limit 1;
  v_base := coalesce(v_base, 0);
  v_t := clock_timestamp();

  insert into movimientos_financieros (auth_user_id, tipo_flujo, tipo_movimiento, concepto, monto, monto_moneda_banco, saldo_anterior, saldo_resultante,
      origen_caja, banco_id, estado, fecha, transferencia_id, referencia_tipo, es_reverso, created_at)
  values
    (v_uid, 'EGRESO',  'TRANSFERENCIA', p_concepto_sale,  p_monto, v_mb_sale,  v_base, round(v_base - p_monto, 2),
      p_sale_origen_caja,  p_sale_banco,  'completado', p_fecha, p_transferencia_id, 'transferencia', v_rev, v_t),
    (v_uid, 'INGRESO', 'TRANSFERENCIA', p_concepto_entra, p_monto, v_mb_entra, round(v_base - p_monto, 2), round(v_base, 2),
      p_entra_origen_caja, p_entra_banco, 'completado', p_fecha, p_transferencia_id, 'transferencia', v_rev, v_t + interval '1 millisecond');
  return jsonb_build_object('ok', true);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'mensaje', 'Esta transferencia ya fue revertida');
end $function$;
revoke all on function public.registrar_transferencia_interna(uuid, numeric, text, uuid, text, uuid, text, text, boolean, date, numeric, numeric) from public, anon;
grant execute on function public.registrar_transferencia_interna(uuid, numeric, text, uuid, text, uuid, text, text, boolean, date, numeric, numeric) to authenticated;
