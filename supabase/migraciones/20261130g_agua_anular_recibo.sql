-- Panel Agua: "Anular recibo" desde el panel (30-nov-2026).
-- NO inventa otra anulación: usa la MISMA de Ventas (venta_anular_atomica), en UNA sola operación:
-- Caja (egreso de reverso), IVA, reportes y, por el trigger trg_agua_revertir_por_venta, los meses del
-- abonado vuelven a quedar pendientes y se quita el saldo a favor que dejó ese pago.
-- Queda el registro: motivo, quién anuló (nombre elegido + usuario del sistema) y cuándo (anulada_en).
-- Candado: si el saldo a favor que dejó el recibo YA se usó en otro mes, no se anula (descuadraría al abonado).
create or replace function public.agua_anular_recibo(p_venta_id uuid, p_motivo text, p_quien text default null, p_usuario text default null, p_fecha date default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_uid uuid := public._agua_check();
  v record; k record; a record; r jsonb;
  v_mot text := left(nullif(regexp_replace(btrim(coalesce(p_motivo, '')), '\s+', ' ', 'g'), ''), 300);
  v_quien text := left(nullif(regexp_replace(btrim(coalesce(p_quien, '')), '\s+', ' ', 'g'), ''), 80);
  v_usr text := left(nullif(btrim(coalesce(p_usuario, '')), ''), 100);
  v_fecha date := coalesce(p_fecha, (now() at time zone 'America/Managua')::date);
begin
  if v_mot is null or length(v_mot) < 3 then raise exception 'Escribe por qué se anula el recibo (queda en el registro).'; end if;
  if v_quien is null then v_quien := coalesce(v_usr, 'Usuario'); end if;
  select * into v from ventas where id = p_venta_id and auth_user_id = v_uid for update;
  if not found then raise exception 'Recibo no encontrado'; end if;
  if v.estado = 'anulada' then return jsonb_build_object('ok', true, 'ya_anulada', true, 'numero', v.numero_venta); end if;
  select * into k from agua_cobros where venta_id = v.id and auth_user_id = v_uid and estado = 'aplicado' for update;
  if not found then raise exception 'Este recibo no es de un cobro de agua. Anúlalo desde Ventas.'; end if;
  -- Saldo a favor: si ya se consumió en otro mes, anular dejaría ese mes pagado con dinero devuelto.
  if k.a_favor > 0 then
    select * into a from agua_abonados where id = k.abonado_id for update;
    if coalesce(a.saldo_favor, 0) + 0.005 < k.a_favor then
      raise exception 'Este recibo dejó % a favor del abonado y ya se usó en otro mes (hoy le quedan % a favor). No se puede anular sin descuadrar su cuenta.',
        to_char(k.a_favor, 'FM999,999,990.00'), to_char(coalesce(a.saldo_favor, 0), 'FM999,999,990.00');
    end if;
  end if;
  -- La anulación de siempre (Caja, IVA, reportes; el trigger revierte los meses del abonado)
  r := public.venta_anular_atomica(v.id, true, v_fecha);
  if coalesce((r->>'ya_anulada')::boolean, false) then return jsonb_build_object('ok', true, 'ya_anulada', true, 'numero', v.numero_venta); end if;
  update ventas set anulado_motivo = v_mot, anulada_por = v_quien where id = v.id and auth_user_id = v_uid;
  -- La comisión del banco (si la hubo) no se devuelve: queda como gasto con su nota, igual que en Ventas.
  update gastos set observaciones = left(coalesce(nullif(observaciones, '') || ' · ', '') || 'Venta ' || coalesce(v.numero_venta, '') || ' anulada: comisión no reembolsable', 500)
   where auth_user_id = v_uid and venta_id = v.id and estado = 'activo' and coalesce(observaciones, '') not like '%comisión no reembolsable%';
  perform _agua_evento(v_uid, k.abonado_id, 'recibo_anulado',
    'Recibo ' || coalesce(v.numero_venta, '') || ' anulado (' || to_char(k.monto, 'FM999,999,990.00') || ') por ' || v_quien || ' — Motivo: ' || v_mot,
    jsonb_build_object('venta_id', v.id, 'motivo', v_mot, 'quien', v_quien), coalesce(v_usr, v_quien));
  return jsonb_build_object('ok', true, 'numero', v.numero_venta, 'monto', k.monto, 'a_favor', k.a_favor, 'anulacion', r);
end $$;
revoke all on function public.agua_anular_recibo(uuid, text, text, text, date) from public, anon;
grant execute on function public.agua_anular_recibo(uuid, text, text, text, date) to authenticated;
