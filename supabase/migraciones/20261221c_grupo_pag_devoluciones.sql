-- Reporte General / Unificado: deja leer las devoluciones de venta de TODAS las
-- cuentas del grupo (antes solo se restaban las de la cuenta que mira).
-- Solo lectura; mismo control de acceso que el resto de tablas.
CREATE OR REPLACE FUNCTION public.obtener_datos_grupo_pag(p_tabla text, p_unificado boolean, p_offset integer, p_limit integer)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_central uuid; v_grupo uuid; v_ids uuid[]; c uuid;
begin
  if auth.uid() is null then raise exception 'no autenticado'; end if;
  if p_tabla not in (
    'ventas','venta_detalles','productos','gastos','gastos_programados','compras','detalle_compras',
    'clientes','creditos','creditos_cuotas','cuentas_por_pagar','cuentas_por_pagar_cuotas',
    'empleados','empleados_pagos','proformas','proforma_detalles','combos',
    'movimientos_financieros','movimientos_impuestos','caja','movimientos_inventario',
    'impuestos','capital_negocio','precios_escala',
    'devoluciones_venta','devolucion_venta_detalles'
  ) then
    raise exception 'Tabla no permitida para el Reporte General: %', p_tabla;
  end if;
  v_central := public._grupo_central_de(auth.uid());
  if coalesce(p_unificado, false) then
    select m.grupo_id into v_grupo from public.grupos_unificados_miembros m where m.auth_user_id_central = v_central;
    if v_grupo is null then raise exception 'Esta cuenta no tiene reporte unificado'; end if;
    v_ids := array[]::uuid[];
    for c in select m.auth_user_id_central from public.grupos_unificados_miembros m where m.grupo_id = v_grupo loop
      v_ids := v_ids || public._grupo_ids_de_central(c);
    end loop;
  else
    v_ids := public._grupo_ids_de_central(v_central);
  end if;
  return query execute format(
    'select to_jsonb(t) from public.%I t where t.auth_user_id = any($1) order by t.id offset $2 limit $3', p_tabla
  ) using v_ids, greatest(coalesce(p_offset, 0), 0), least(greatest(coalesce(p_limit, 1000), 1), 1000);
end $function$;
