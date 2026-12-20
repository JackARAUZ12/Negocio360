-- Pago separado en Salarios: ajuste MÍNIMO a salario_anular_desde_caja (aprobado por Jack el 2026-12-20).
-- Solo cambia el caso de un movimiento que es "parte" de un pago separado (su concepto lleva "· parte i de n"):
-- al anular una parte desde Caja se anulan también las demás partes de ese pago y el pago completo
-- (así Salarios y Caja siempre cuadran; luego se vuelve a registrar el pago como fue de verdad).
-- Pagos de un solo método: idéntico a antes. Respaldo del original:
--   respaldo_correcciones_20261015/pago_separado_20261220/salario_anular_desde_caja_ORIGINAL.sql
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

  -- PAGO SEPARADO: anular una parte anula también las demás partes de ese mismo pago.
  -- Al anularse, cada una vuelve a pasar por esta función, y la última deja el pago anulado.
  if new.concepto ~ ' · parte [0-9]+ de [0-9]+' then
    update public.movimientos_financieros
       set estado = 'anulado', anulado_en = now(),
           anulado_motivo = coalesce(new.anulado_motivo, 'Anulado en Caja') || ' (junto con la otra parte del pago separado)'
     where referencia_tipo = 'salario' and referencia_id = p.id and auth_user_id = new.auth_user_id
       and estado = 'completado' and id <> new.id and tipo_flujo = 'EGRESO' and concepto ~ ' · parte [0-9]+ de [0-9]+';
    if not exists (select 1 from public.empleados_pagos where id = p.id and estado = 'pagado') then
      return null;   -- ya quedó anulado al anular las otras partes
    end if;
  end if;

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
