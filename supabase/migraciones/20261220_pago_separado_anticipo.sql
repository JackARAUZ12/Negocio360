-- Pago separado en el anticipo de Proformas (SOLO AGREGA: no cambia nada existente).
-- Cobra el anticipo en varias partes (p. ej. efectivo + transferencia). Cada parte usa la
-- función de siempre (proforma_cobrar_anticipo): un certificado y una entrada a Caja por parte,
-- con su método y banco. Al convertir la proforma en venta se aplican todos (ya funciona así).
-- TODO O NADA: si una parte no se puede cobrar, se deshacen todas (bloque con excepción).
-- p = { partes: [{monto, metodo_pago_id, metodo_pago_nombre, banco_id}], creado_por }
create or replace function public.proforma_cobrar_anticipo_separado(p_proforma_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid(); v_partes jsonb := coalesce(p -> 'partes', '[]'::jsonb); v_parte jsonb;
  v_res jsonb; v_codigos jsonb := '[]'::jsonb; v_total numeric := 0; v_previo numeric; v_pf_total numeric;
begin
  if v_uid is null then raise exception 'no autenticado'; end if;
  if jsonb_typeof(v_partes) <> 'array' or jsonb_array_length(v_partes) < 2 then
    return jsonb_build_object('ok', false, 'motivo', 'partes');
  end if;
  for v_parte in select * from jsonb_array_elements(v_partes) loop
    if round(coalesce(nullif(v_parte ->> 'monto', '')::numeric, 0), 2) <= 0 then
      return jsonb_build_object('ok', false, 'motivo', 'monto');
    end if;
    v_total := v_total + round((v_parte ->> 'monto')::numeric, 2);
  end loop;
  -- Que la suma de las partes no pase del total (mismo cálculo que la función de siempre).
  select coalesce(sum(a.monto), 0) into v_previo
    from public.proforma_anticipos a join public.certificados_regalo c on c.id = a.certificado_id
   where a.proforma_id = p_proforma_id and a.auth_user_id = v_uid and c.estado <> 'anulado';
  select total into v_pf_total from public.proformas where id = p_proforma_id and auth_user_id = v_uid;
  if v_pf_total is not null and v_previo + v_total > v_pf_total then
    return jsonb_build_object('ok', false, 'motivo', 'excede', 'total', v_pf_total, 'ya_cobrado', v_previo);
  end if;
  v_total := 0;

  begin
    for v_parte in select * from jsonb_array_elements(v_partes) loop
      v_res := public.proforma_cobrar_anticipo(p_proforma_id, jsonb_build_object(
        'monto', v_parte -> 'monto', 'metodo_pago_id', v_parte -> 'metodo_pago_id',
        'metodo_pago_nombre', v_parte -> 'metodo_pago_nombre', 'banco_id', v_parte -> 'banco_id',
        'creado_por', p -> 'creado_por'));
      if not coalesce((v_res ->> 'ok')::boolean, false) then
        raise exception using errcode = 'P0001', message = 'n360_ps_falla', detail = v_res::text;
      end if;
      v_codigos := v_codigos || jsonb_build_array(v_res ->> 'codigo');
      v_total := v_total + (v_res ->> 'monto')::numeric;
    end loop;
  exception when sqlstate 'P0001' then
    -- Se deshizo todo lo de este bloque (ninguna parte quedó cobrada).
    if sqlerrm = 'n360_ps_falla' then
      declare v_det text; begin
        get stacked diagnostics v_det = pg_exception_detail;
        return (v_det::jsonb) || jsonb_build_object('ok', false);
      end;
    end if;
    raise;
  end;

  return jsonb_build_object('ok', true, 'codigos', v_codigos, 'monto', v_total, 'partes', jsonb_array_length(v_partes));
end;
$$;

revoke all on function public.proforma_cobrar_anticipo_separado(uuid, jsonb) from public, anon;
grant execute on function public.proforma_cobrar_anticipo_separado(uuid, jsonb) to authenticated;
