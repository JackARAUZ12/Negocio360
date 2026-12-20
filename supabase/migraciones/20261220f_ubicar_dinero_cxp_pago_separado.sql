-- Contabilidad › Ubicación del dinero: un pago a proveedor SEPARADO se liga a TODAS sus partes (auditoría 2026-12-20).
-- Antes buscaba un solo movimiento de Caja con el monto exacto del pago; con pago separado no lo encontraba y la parte
-- pagada por banco quedaba contada en Caja General. Ajuste MÍNIMO por reemplazo de texto (el resto de la función queda
-- idéntico): antes del enlace de siempre, se ligan las partes que llevan "· <comprobante> · parte i de n"; el enlace de
-- siempre solo corre si el pago no tiene partes. Probado en la base real (transacción revertida): el pago separado deja
-- de salir como "sin movimiento de Caja" y su parte bancaria baja del banco; lo demás no cambia.
-- Para volver atrás: 20261220f_ubicar_dinero_cxp_pago_separado_REVERTIR.sql
do $m$
declare d text; n_ins int; n_wh int;
  ancla text := E'  insert into _cd_link0 select o.asiento_id, x.id from _cd_orig o\n    join cuentas_por_pagar_pagos p on p.id = o.referencia_id';
  parts text := E'  -- Pago separado (2026-12-20): el pago a proveedor se liga a TODAS sus partes ("· <comprobante> · parte i de n").\n  insert into _cd_link0 select o.asiento_id, m.id from _cd_orig o\n    join cuentas_por_pagar_pagos p on p.id = o.referencia_id and p.auth_user_id in (select uid from _cd_lugar)\n    join _cd_mf m on m.referencia_tipo = ''cuenta_por_pagar'' and m.referencia_id = p.cuenta_id and m.auth_user_id = p.auth_user_id\n                 and m.tipo_flujo = ''EGRESO'' and p.comprobante_numero is not null\n                 and position('' · '' || p.comprobante_numero || '' · parte '' in m.concepto) > 0\n   where o.referencia_tipo = ''pago_cxp'';\n';
  wh_old text := E'   where o.referencia_tipo = ''pago_cxp'';';
  wh_new text := E'   where o.referencia_tipo = ''pago_cxp'' and not exists (select 1 from _cd_link0 k where k.asiento_id = o.asiento_id);';
begin
  d := pg_get_functiondef('public.contabilidad_ubicar_dinero(boolean)'::regprocedure);
  if position('Pago separado (2026-12-20)' in d) > 0 then return; end if;   -- ya aplicado
  n_ins := (length(d) - length(replace(d, ancla, ''))) / length(ancla);
  n_wh := (length(d) - length(replace(d, wh_old, ''))) / length(wh_old);
  if n_ins <> 1 or n_wh <> 1 then raise exception 'contabilidad_ubicar_dinero cambió: no se aplicó (anclas % %)', n_ins, n_wh; end if;
  d := replace(d, ancla, parts || ancla);
  d := replace(d, wh_old, wh_new);
  execute d;
end $m$;
