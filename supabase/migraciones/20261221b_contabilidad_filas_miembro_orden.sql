-- 21-dic-2026: contabilidad_filas_miembro devolvía las filas SIN orden. El servidor
-- entrega máximo 1000 filas por consulta, así que una bodega/sucursal con más de
-- 1000 registros (ej. movimientos de inventario) llegaba incompleta a la
-- contabilidad del grupo. Ahora se ordena por id para que el cliente pueda leer
-- TODAS las páginas sin repetir ni saltar filas. Mismos permisos y mismas filas.
CREATE OR REPLACE FUNCTION public.contabilidad_filas_miembro(p_miembro uuid, p_tabla text)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión activa';
  end if;
  if p_tabla not in (
    'ventas','venta_detalles','venta_impuestos','creditos','creditos_pagos','fiado_pagos',
    'gastos','compras','cuentas_por_pagar','cuentas_por_pagar_pagos','retenciones_ir_pagos',
    'movimientos_impuestos','empleados_pagos','caja_chica_sesiones','movimientos_financieros',
    'movimientos_inventario','productos',
    -- 20-oct-2026: descuentos a créditos (historial) y devoluciones de venta de bodegas/sucursales
    'creditos_historial','devoluciones_venta',
    -- 05-nov-2026: Panel Microfinanciera (mora cobrada y faltantes/sobrantes de entregas)
    'mf_moras','mf_entregas'
  ) then
    raise exception 'Tabla no permitida para la contabilidad del grupo: %', p_tabla;
  end if;
  if not exists (
    select 1 from public.sucursales s
     where s.auth_user_id_central = auth.uid()
       and s.auth_user_id_sucursal = p_miembro
       and coalesce(s.es_central, false) = false
       and p_miembro <> auth.uid()
  ) then
    raise exception 'No autorizado: esa cuenta no es una bodega o sucursal de tu grupo';
  end if;
  return query execute format('select to_jsonb(t) from public.%I t where t.auth_user_id = $1 order by t.id', p_tabla) using p_miembro;
end;
$function$;
