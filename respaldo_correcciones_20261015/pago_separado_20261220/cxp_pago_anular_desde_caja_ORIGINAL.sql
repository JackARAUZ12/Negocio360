-- RESPALDO de la función tal como estaba en producción el 2026-12-20, antes del ajuste para pago separado.
-- Para volver atrás: ejecutar este archivo tal cual (el trigger trg_mf_cxp_pago_anulado no cambia).
CREATE OR REPLACE FUNCTION public.cxp_pago_anular_desde_caja()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c record; p record; cu record; n int;
  resto numeric; quitar numeric; hoy date := (now() at time zone 'America/Managua')::date;
  nuevo_saldo numeric; nuevo_pagado numeric; nuevo_estado text;
begin
  if new.estado <> 'anulado' or old.estado <> 'completado' or new.tipo_flujo <> 'EGRESO'
     or new.referencia_tipo is distinct from 'cuenta_por_pagar' or new.referencia_id is null then
    return null;
  end if;

  select * into c from public.cuentas_por_pagar
   where id = new.referencia_id and auth_user_id = new.auth_user_id for update;
  if not found or c.estado = 'anulado' then return null; end if;

  -- El pago de este egreso: misma cuenta, monto igual (o neto de retención), guardado cerca del egreso
  select count(*) into n from public.cuentas_por_pagar_pagos x
   where x.cuenta_id = c.id and x.auth_user_id = new.auth_user_id
     and (round(x.monto, 2) = round(new.monto, 2) or round(x.monto - coalesce(x.retencion_monto, 0), 2) = round(new.monto, 2))
     and x.created_at between new.created_at - interval '2 minutes' and new.created_at + interval '2 minutes';
  if n <> 1 then
    raise exception 'No se puede anular este pago desde Caja: no se pudo identificar con seguridad su pago en Cuentas por pagar (%). Avisa a soporte.', c.numero
      using errcode = 'P0001';
  end if;
  select * into p from public.cuentas_por_pagar_pagos x
   where x.cuenta_id = c.id and x.auth_user_id = new.auth_user_id
     and (round(x.monto, 2) = round(new.monto, 2) or round(x.monto - coalesce(x.retencion_monto, 0), 2) = round(new.monto, 2))
     and x.created_at between new.created_at - interval '2 minutes' and new.created_at + interval '2 minutes'
   for update;

  -- 1) La deuda vuelve a subir por el monto del pago
  nuevo_pagado := greatest(0, round(coalesce(c.monto_pagado, 0) - p.monto, 2));
  nuevo_saldo  := round(coalesce(c.saldo_pendiente, 0) + p.monto, 2);
  nuevo_estado := case when nuevo_saldo <= 0.01 then 'pagado'
                       when c.fecha_vencimiento is not null and c.fecha_vencimiento < hoy then 'vencido'
                       else 'pendiente' end;
  update public.cuentas_por_pagar
     set monto_pagado = nuevo_pagado, saldo_pendiente = nuevo_saldo, estado = nuevo_estado, updated_at = now()
   where id = c.id;

  -- 2) Cuotas: se devuelve lo pagado empezando por la cuota más reciente
  resto := p.monto;
  for cu in select * from public.cuentas_por_pagar_cuotas
             where cuenta_id = c.id and coalesce(monto_pagado, 0) > 0 order by numero desc for update loop
    exit when resto <= 0;
    quitar := least(resto, cu.monto_pagado);
    update public.cuentas_por_pagar_cuotas
       set monto_pagado = round(cu.monto_pagado - quitar, 2),
           saldo = round(cu.monto_total - (cu.monto_pagado - quitar), 2),
           estado = case when cu.monto_pagado - quitar <= 0.01 then 'pendiente' else 'parcial' end,
           updated_at = now()
     where id = cu.id;
    resto := round(resto - quitar, 2);
  end loop;

  -- 3) La compra deja de verse "completada" si la deuda ya no está pagada
  if c.compra_id is not null and nuevo_estado <> 'pagado' then
    update public.compras set estado = 'pendiente', updated_at = now()
     where id = c.compra_id and estado = 'completada';
  end if;

  -- 4) Asiento del pago y retención de IR pendiente
  update public.asientos_contables
     set estado = 'anulado', anulado_en = now(), anulado_motivo = 'Pago a proveedor anulado en Caja (anulado automáticamente)'
   where auth_user_id = new.auth_user_id and referencia_tipo = 'pago_cxp' and referencia_id = p.id
     and origen = 'automatico' and estado = 'registrado';
  update public.retenciones_ir set estado = 'anulada'
   where cxp_pago_id = p.id and auth_user_id = new.auth_user_id and estado = 'pendiente';

  -- 5) El pago pasa al historial de anulados
  insert into public.cuentas_por_pagar_pagos_anulados(id, auth_user_id, cuenta_id, monto, pago, movimiento_caja_id, motivo)
  values (p.id, p.auth_user_id, p.cuenta_id, p.monto, to_jsonb(p), new.id, coalesce(new.anulado_motivo, 'Anulado en Caja'));
  delete from public.cuentas_por_pagar_pagos where id = p.id;

  return null;
end;
$function$;
