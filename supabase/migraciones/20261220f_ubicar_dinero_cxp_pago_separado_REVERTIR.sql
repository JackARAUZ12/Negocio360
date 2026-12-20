-- Deja contabilidad_ubicar_dinero exactamente como estaba antes de 20261220f (quita el enlace de pagos separados).
do $m$
declare d text;
  parts text := E'  -- Pago separado (2026-12-20): el pago a proveedor se liga a TODAS sus partes ("· <comprobante> · parte i de n").\n  insert into _cd_link0 select o.asiento_id, m.id from _cd_orig o\n    join cuentas_por_pagar_pagos p on p.id = o.referencia_id and p.auth_user_id in (select uid from _cd_lugar)\n    join _cd_mf m on m.referencia_tipo = ''cuenta_por_pagar'' and m.referencia_id = p.cuenta_id and m.auth_user_id = p.auth_user_id\n                 and m.tipo_flujo = ''EGRESO'' and p.comprobante_numero is not null\n                 and position('' · '' || p.comprobante_numero || '' · parte '' in m.concepto) > 0\n   where o.referencia_tipo = ''pago_cxp'';\n';
  wh_old text := E'   where o.referencia_tipo = ''pago_cxp'';';
  wh_new text := E'   where o.referencia_tipo = ''pago_cxp'' and not exists (select 1 from _cd_link0 k where k.asiento_id = o.asiento_id);';
begin
  d := pg_get_functiondef('public.contabilidad_ubicar_dinero(boolean)'::regprocedure);
  d := replace(replace(d, parts, ''), wh_new, wh_old);
  execute d;
end $m$;
