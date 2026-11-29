-- Panel Agua: la factura lleva UNA LÍNEA POR MES (29-nov-2026). Ej. al pagar 2 meses:
--   Pago de marzo 2026 · Agua DV-22 ....... 200.00
--   Pago de abril 2026 · Agua DV-22 ....... 200.00
-- agua_preparar_cobro devuelve además 'lineas' [{concepto, base, iva, monto}]. La suma de las bases es EXACTAMENTE
-- la 'base' de siempre, así que total, IVA, Caja y lo que se aplica a cada mes NO cambian. Solo cambia cómo se ve.
-- Sin 'lineas' (página vieja en caché) Ventas arma una sola línea como antes. Respaldo: respaldo_correcciones_20261015/agua_concepto_recibo/
CREATE OR REPLACE FUNCTION public.agua_preparar_cobro(p_abonado_id uuid, p_cargo_ids uuid[], p_monto numeric, p_meses_adelanto integer DEFAULT 0, p_usuario text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_uid uuid := public._agua_check(); cfg jsonb := public._agua_cfg(v_uid); a record; c record; v_rest numeric; v_apl numeric; v_aplic jsonb := '[]'::jsonb;
  v_base numeric := 0; v_iva numeric := 0; v_pend numeric; v_ids uuid[] := coalesce(p_cargo_ids, array[]::uuid[]); v_per date; v_k int; v_id uuid;
  v_conceptos text[] := array[]::text[]; v_cobro uuid; v_iva_pct numeric; v_creados uuid[] := array[]::uuid[]; k record; v_con int; v_sin int; v_meses text[] := array[]::text[]; v_pago text; v_lineas jsonb := '[]'::jsonb; v_liva numeric; v_ab text;
begin
  select * into a from agua_abonados where id = p_abonado_id and auth_user_id = v_uid for update;
  if not found then raise exception 'Abonado no encontrado'; end if;
  for k in select id from agua_cobros where abonado_id = a.id and estado = 'pendiente' loop perform public._agua_abandonar(k.id); end loop;
  if coalesce(p_meses_adelanto, 0) < 0 or coalesce(p_meses_adelanto, 0) > 24 then raise exception 'Meses por adelantado: de 0 a 24'; end if;
  if coalesce(p_meses_adelanto, 0) > 0 then
    if a.cuota <= 0 then raise exception 'El abonado no tiene cuota para cobrar meses por adelantado'; end if;
    select coalesce(max(periodo), (date_trunc('month', current_date) - interval '1 month')::date) into v_per
      from agua_cargos where abonado_id = a.id and tipo = 'mensualidad' and estado <> 'anulado';
    for v_k in 1..p_meses_adelanto loop
      v_per := (v_per + interval '1 month')::date;
      v_iva := case when a.cobra_iva then round(a.cuota * (cfg->>'iva_pct')::numeric / 100, 2) else 0 end;
      insert into agua_cargos (auth_user_id, abonado_id, tipo, periodo, concepto, base, iva, monto, vence)
      values (v_uid, a.id, 'mensualidad', v_per, 'Agua ' || _agua_mes_txt(v_per), a.cuota, v_iva, a.cuota + v_iva, v_per + (a.dia_cobro - 1))
      returning id into v_id;
      v_ids := v_ids || v_id; v_creados := v_creados || v_id;
    end loop;
    v_iva := 0;
  end if;
  if coalesce(array_length(v_ids, 1), 0) = 0 then raise exception 'Elige qué meses o cargos se pagan'; end if;
  select count(*) filter (where iva > 0), count(*) filter (where iva = 0) into v_con, v_sin
    from agua_cargos where id = any(v_ids) and abonado_id = a.id and estado in ('pendiente','parcial');
  if v_con > 0 and v_sin > 0 then raise exception 'Cobra por separado lo que lleva IVA y lo que no lleva IVA'; end if;
  select coalesce(sum(monto - pagado), 0) into v_pend from agua_cargos where id = any(v_ids) and abonado_id = a.id and estado in ('pendiente','parcial');
  if round(coalesce(p_monto, 0), 2) <= 0 then raise exception 'El monto a cobrar debe ser mayor que 0'; end if;
  if round(p_monto, 2) > round(v_pend, 2) + 0.01 then raise exception 'El monto (%) es más de lo que se debe en lo elegido (%)', round(p_monto, 2), round(v_pend, 2); end if;
  v_rest := round(p_monto, 2);
  for c in select * from agua_cargos where id = any(v_ids) and abonado_id = a.id and estado in ('pendiente','parcial')
             order by case tipo when 'deuda_inicial' then 0 else 1 end, vence, periodo nulls first, created_at for update loop
    exit when v_rest <= 0;
    v_apl := least(v_rest, round(c.monto - c.pagado, 2));
    continue when v_apl <= 0;
    v_aplic := v_aplic || jsonb_build_array(jsonb_build_object('cargo_id', c.id, 'monto', v_apl));
    -- Una línea por mes/cargo en la factura. Su base = lo aplicado menos su IVA (la suma da exactamente la base del cobro).
    v_liva := round(v_apl * c.iva / c.monto, 2);
    v_ab := case when v_apl < round(c.monto - c.pagado, 2) then ' (abono)' else '' end;
    v_lineas := v_lineas || jsonb_build_array(jsonb_build_object(
      'concepto', case when c.tipo = 'mensualidad' and c.periodo is not null then 'Pago de ' || public._agua_mes_largo(c.periodo) else c.concepto end || v_ab || ' · Agua ' || a.codigo,
      'base', round(v_apl - v_liva, 2), 'iva', v_liva, 'monto', v_apl));
    -- En el recibo, la mensualidad se lee "Pago de noviembre 2026" (el cargo guarda su nombre de siempre)
    if c.tipo = 'mensualidad' and c.periodo is not null then
      v_meses := v_meses || (public._agua_mes_largo(c.periodo) || case when v_apl < round(c.monto - c.pagado, 2) then ' (abono)' else '' end);
    else
      v_conceptos := v_conceptos || (c.concepto || case when v_apl < round(c.monto - c.pagado, 2) then ' (abono)' else '' end);
    end if;
    v_iva := v_iva + round(v_apl * c.iva / c.monto, 2);
    v_rest := round(v_rest - v_apl, 2);
  end loop;
  if array_length(v_meses, 1) > 0 then
    v_pago := 'Pago de ' || case when array_length(v_meses, 1) = 1 then v_meses[1]
      else array_to_string(v_meses[1:array_length(v_meses, 1) - 1], ', ') || ' y ' || v_meses[array_length(v_meses, 1)] end;
    v_conceptos := array[v_pago] || v_conceptos;
  end if;
  v_base := round(p_monto - v_iva, 2);
  v_iva_pct := case when v_iva > 0 then (cfg->>'iva_pct')::numeric else 0 end;
  insert into agua_cobros (auth_user_id, abonado_id, monto, aplicaciones, usuario, cargos_creados)
  values (v_uid, a.id, round(p_monto, 2), v_aplic, nullif(trim(coalesce(p_usuario, '')), ''), v_creados) returning id into v_cobro;
  return jsonb_build_object('ok', true, 'cobro_id', v_cobro, 'monto', round(p_monto, 2), 'base', v_base, 'iva', round(v_iva, 2), 'iva_pct', v_iva_pct,
                            'cliente_id', a.cliente_id, 'codigo', a.codigo, 'lineas', v_lineas,
                            'concepto', 'Agua ' || a.codigo || ': ' || array_to_string(v_conceptos, ', '));
end $function$
;
