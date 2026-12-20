-- RESPALDO de la función tal como estaba en producción el 2026-12-20, antes del ajuste para pago separado.
-- Para volver atrás: ejecutar este archivo tal cual (el trigger trg_mf_salario_anulado no cambia).
CREATE OR REPLACE FUNCTION public.salario_anular_desde_caja()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  p record;
begin
  if new.estado <> 'anulado' or old.estado <> 'completado'
     or new.referencia_tipo is distinct from 'salario' or new.referencia_id is null then
    return null;
  end if;

  select * into p from public.empleados_pagos
   where id = new.referencia_id and auth_user_id = new.auth_user_id and estado = 'pagado'
   for update;
  if not found then return null; end if;

  -- Si ese pago todavía tiene otro egreso vivo, no se toca.
  if exists (select 1 from public.movimientos_financieros m
              where m.referencia_tipo = 'salario' and m.referencia_id = p.id
                and m.auth_user_id = new.auth_user_id and m.estado = 'completado' and m.id <> new.id) then
    return null;
  end if;

  update public.empleados_pagos
     set estado = 'anulado',
         observaciones = trim(both ' ' from coalesce(observaciones, '') || ' [Anulado desde Caja: ' || coalesce(new.anulado_motivo, 'sin motivo') || ']')
   where id = p.id;

  update public.empleados_adelantos
     set estado = 'pendiente', pago_id = null
   where pago_id = p.id and auth_user_id = new.auth_user_id and estado = 'descontado';

  update public.asientos_contables
     set estado = 'anulado', anulado_en = now(), anulado_motivo = 'Pago de salario anulado en Caja (anulado automáticamente)'
   where auth_user_id = new.auth_user_id and referencia_id = p.id and origen = 'automatico'
     and referencia_tipo in ('pago_salario', 'aporte_patronal') and estado = 'registrado';

  return null;
end;
$function$;
