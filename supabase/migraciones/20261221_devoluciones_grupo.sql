-- Reporte de devoluciones del Reporte General / Unificado (21-dic-2026).
-- SOLO LECTURA y SOLO AGREGA una función nueva; no cambia nada existente.
-- Entrega TODAS las devoluciones de venta (con sus productos, la venta original y la cuenta)
-- de las cuentas del grupo de quien consulta, entre dos fechas (por la fecha de la devolución).
-- Permisos: exactamente los mismos que obtener_datos_grupo_pag:
--   p_unificado = false → la Central y sus sucursales/bodegas.
--   p_unificado = true  → todos los negocios del grupo unificado (ej. ALL PLASTIC Comercial + Mayorista).
create or replace function public.devoluciones_grupo(p_unificado boolean, p_desde date, p_hasta date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare v_central uuid; v_grupo uuid; v_ids uuid[]; c uuid; r jsonb;
begin
  if auth.uid() is null then raise exception 'no autenticado'; end if;
  if p_desde is null or p_hasta is null then raise exception 'Faltan las fechas del período'; end if;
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

  select coalesce(jsonb_agg(x order by x->>'fecha' desc, x->>'numero' desc), '[]'::jsonb) into r
  from (
    select jsonb_build_object(
      'id', d.id, 'auth_user_id', d.auth_user_id, 'numero', d.numero, 'venta_id', d.venta_id, 'fecha', d.fecha,
      'motivo', d.motivo, 'tipo_venta', d.tipo_venta, 'total', d.total, 'impuesto', d.impuesto, 'neto', d.neto,
      'costo_reingresado', d.costo_reingresado, 'costo_no_reingresado', d.costo_no_reingresado,
      'monto_credito', d.monto_credito, 'deuda_condonada', d.deuda_condonada, 'monto_dinero', d.monto_dinero,
      'metodo_pago_nombre', d.metodo_pago_nombre, 'usuario_nombre', d.usuario_nombre, 'estado', d.estado, 'created_at', d.created_at,
      'venta', (select jsonb_build_object('numero_venta', v.numero_venta, 'fecha', v.fecha, 'cliente_nombre', v.cliente_nombre, 'total', v.total)
                  from public.ventas v where v.id = d.venta_id and v.auth_user_id = d.auth_user_id),
      'productos', coalesce((select jsonb_agg(jsonb_build_object('producto_nombre', p.producto_nombre, 'cantidad', p.cantidad, 'monto', p.monto,
                                     'costo_total', p.costo_total, 'reingresa', p.reingresa) order by p.created_at, p.id)
                               from public.devolucion_venta_detalles p where p.devolucion_id = d.id and p.auth_user_id = d.auth_user_id), '[]'::jsonb)
    ) x
    from public.devoluciones_venta d
    where d.auth_user_id = any(v_ids) and d.fecha between p_desde and p_hasta
  ) s;
  return r;
end $$;

revoke all on function public.devoluciones_grupo(boolean, date, date) from public, anon;
grant execute on function public.devoluciones_grupo(boolean, date, date) to authenticated;
