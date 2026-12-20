-- ════════════════════════════════════════════════════════════════════
-- Módulo Kardex — Fase 3 (19-dic-2026): KARDEX POR LOTE
-- SOLO LECTURA. Solo se agrega la función kardex_lotes.
--
-- Hallazgo: el sistema descuenta los lotes por vencimiento (FEFO:
-- descontar_lote_fefo / descontar_lote_venta) SIN dejar registro por lote.
-- Lo único documentado por lote es: su ingreso (cantidad_inicial, compra
-- de origen), las ventas que indican el lote (venta_detalles.lote_id) y
-- las devoluciones al proveedor (devoluciones_proveedor.lote_id).
-- Por eso, para cada lote:
--   otras salidas = inicial − vendido con lote − devuelto − existencia del lote
-- y se muestran como "Salidas por vencimiento (sin documento por lote)".
-- Así cada lote cuadra siempre con su existencia real, sin inventar nada.
-- La anulación de una venta NO repone el lote en el sistema: se muestra.
-- El consolidado de sucursales/bodegas se arma en la pantalla con
-- kardex_general de cada cuenta (permisos de kardex_puede_ver).
-- ════════════════════════════════════════════════════════════════════
create or replace function public.kardex_lotes(p_producto uuid, p_cuenta uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_uid uuid := coalesce(p_cuenta, auth.uid()); pr record; l record;
  v_hoy date := (now() at time zone 'America/Managua')::date;
  v_out jsonb[] := '{}'; v_movs jsonb; v_vend numeric; v_devs jsonb; v_dev numeric; v_otras numeric; v_suma numeric := 0;
  v_compra text; v_estado text;
begin
  if auth.uid() is null then raise exception 'Sin sesión activa'; end if;
  if not public.kardex_puede_ver(v_uid) then raise exception 'No autorizado'; end if;
  select p.id, p.nombre, p.tipo, coalesce(p.stock_actual, 0) stock_actual, p.costo into pr
    from public.productos p where p.id = p_producto and p.auth_user_id = v_uid;
  if not found then raise exception 'Producto no encontrado'; end if;
  if pr.tipo <> 'producto' then raise exception 'Es un servicio: no lleva inventario'; end if;

  for l in select * from public.producto_lotes x where x.auth_user_id = v_uid and x.producto_id = p_producto
            order by x.fecha_vencimiento nulls last, x.created_at loop
    select coalesce(jsonb_agg(jsonb_build_object(
             'f', v.created_at, 't', case when v.estado = 'anulada' then 'venta_anulada' else 'venta' end,
             'dt', 'venta', 'di', v.id, 'doc', coalesce(v.numero_venta, v.numero_factura),
             'det', nullif(trim(coalesce(v.cliente_nombre, '')), ''),
             's', round(vd.cantidad * case when coalesce(vd.presentacion_factor, 0) > 0 then vd.presentacion_factor else 1 end, 4))
             order by v.created_at), '[]'::jsonb),
           coalesce(sum(vd.cantidad * case when coalesce(vd.presentacion_factor, 0) > 0 then vd.presentacion_factor else 1 end), 0)
      into v_movs, v_vend
      from public.venta_detalles vd join public.ventas v on v.id = vd.venta_id and v.auth_user_id = v_uid
     where vd.lote_id = l.id and vd.auth_user_id = v_uid and coalesce(vd.cantidad, 0) > 0;
    select coalesce(jsonb_agg(jsonb_build_object('f', coalesce(d.fecha::timestamp at time zone 'America/Managua', d.created_at), 't', 'devolucion_proveedor',
             'det', nullif(trim(coalesce(d.proveedor_nombre, '') || coalesce(' · ' || nullif(d.motivo, ''), '')), ''), 's', d.cantidad) order by d.created_at), '[]'::jsonb),
           coalesce(sum(d.cantidad), 0)
      into v_devs, v_dev
      from public.devoluciones_proveedor d where d.lote_id = l.id and d.auth_user_id = v_uid;
    v_compra := null;
    if l.compra_id is not null then select c.numero into v_compra from public.compras c where c.id = l.compra_id and c.auth_user_id = v_uid; end if;
    v_otras := round(coalesce(l.cantidad_inicial, 0) - v_vend - v_dev - coalesce(l.cantidad_actual, 0), 4);
    v_estado := case when l.fecha_vencimiento is null then 'sin_fecha'
                     when l.fecha_vencimiento < v_hoy then 'vencido'
                     when l.fecha_vencimiento <= v_hoy + 30 then 'por_vencer' else 'vigente' end;
    if coalesce(l.activo, true) then v_suma := v_suma + coalesce(l.cantidad_actual, 0); end if;
    v_out := array_append(v_out, jsonb_build_object(
      'id', l.id, 'lote', l.numero_lote, 'vence', l.fecha_vencimiento, 'estado', v_estado, 'activo', coalesce(l.activo, true),
      'creado', l.created_at, 'compra', v_compra, 'compra_id', l.compra_id,
      'inicial', coalesce(l.cantidad_inicial, 0), 'vendido', round(v_vend, 4), 'devuelto', round(v_dev, 4), 'otras', v_otras,
      'actual', coalesce(l.cantidad_actual, 0), 'costo', l.costo_unitario,
      'valor', round(coalesce(l.cantidad_actual, 0) * coalesce(l.costo_unitario, pr.costo, 0), 2),
      'movs', (jsonb_build_array(jsonb_build_object('f', l.created_at, 't', 'entrada_lote', 'dt', case when v_compra is not null then 'compra' end,
                 'di', case when v_compra is not null then l.compra_id end, 'doc', v_compra, 'e', coalesce(l.cantidad_inicial, 0))) || v_movs || v_devs)));
  end loop;
  return jsonb_build_object('producto', jsonb_build_object('id', pr.id, 'nombre', pr.nombre, 'stock_actual', pr.stock_actual),
    'lotes', to_jsonb(v_out), 'suma_lotes', round(v_suma, 4), 'sin_lote', round(pr.stock_actual - v_suma, 4), 'generado', now());
end $$;

revoke all on function public.kardex_lotes(uuid, uuid) from public, anon;
grant execute on function public.kardex_lotes(uuid, uuid) to authenticated;
