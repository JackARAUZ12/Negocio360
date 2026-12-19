-- ════════════════════════════════════════════════════════════════════
-- Módulo Kardex — Fase 1 (19-dic-2026)
-- SOLO LECTURA: estas funciones nunca modifican stock ni ningún dato.
-- Solo AGREGAN funciones nuevas (kardex_*); no se toca nada existente.
--
-- Fuentes que se juntan (reglas completas en kardex/PLAN.md, sección
-- "Reglas de fuentes y deduplicación"):
--   venta    : venta_detalles (tipo_item='producto', de la MISMA cuenta) ×
--              presentacion_factor; combos → combo_items; promociones →
--              componentes_promo; productos "preparados al vender" →
--              venta_receta_consumos (el plato no descuenta).
--   sin_exist: venta_stock_faltante (lo vendido sin existencia que el
--              sistema NO pudo descontar) → vuelve como entrada.
--   anulacion: ventas anuladas → reverso de lo anterior (menos faltante),
--              salvo que ya exista un movimiento 'anulacion_venta'.
--   compra   : detalle_compras (cantidad ya en unidad de venta); compras
--              anuladas → salida en anulada_en (salvo mov 'anulacion_compra').
--   produc.  : orden_produccion_consumos (salida) y ordenes_produccion
--              completadas (entrada del producto terminado).
--   movim.   : todo movimientos_inventario excepto razon='venta' (son
--              reactivaciones manuales de ventas que ya se cuentan por
--              venta_detalles). Cantidad = stock_despues - stock_antes.
-- Puntos de control: los movimientos/compras/consumos guardan la
-- existencia "antes". Si el saldo reconstruido no coincide, se muestra
-- una línea "Diferencia sin documento" justo antes (nunca se esconde).
-- ════════════════════════════════════════════════════════════════════

-- ¿Puede el usuario actual ver la cuenta p_cuenta? (la propia, o una
-- sucursal/bodega de su grupo si es la central)
create or replace function public.kardex_puede_ver(p_cuenta uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and (
    p_cuenta = auth.uid()
    or exists (select 1 from public.sucursales s
                where s.auth_user_id_central = auth.uid() and s.auth_user_id_sucursal = p_cuenta)
  );
$$;

-- Todas las líneas que movieron la existencia de UN producto (uso interno).
create or replace function public.kardex_fuentes(p_uid uuid, p_producto uuid)
returns table(fecha timestamptz, orden int, tipo text, doc_tipo text, doc_id uuid, documento text,
              detalle text, usuario text, cantidad numeric, control_antes numeric, costo numeric)
language sql stable security definer set search_path = public
as $$
  with v as (   -- ventas de la cuenta que tocan este producto (directo, combo, promo o receta)
    select distinct ve.* from public.ventas ve
     where ve.auth_user_id = p_uid and ve.id in (
       select vd.venta_id from public.venta_detalles vd
        where vd.auth_user_id = p_uid and vd.producto_id = p_producto and vd.tipo_item = 'producto'
       union all
       select vd.venta_id from public.venta_detalles vd
         join public.combo_items ci on ci.combo_id = vd.combo_id and ci.auth_user_id = p_uid and ci.producto_id = p_producto
        where vd.auth_user_id = p_uid and vd.combo_id is not null and vd.producto_id is null
       union all
       select k.venta_id from public.venta_receta_consumos k where k.auth_user_id = p_uid and k.producto_id = p_producto
       union all
       select vd.venta_id from public.venta_detalles vd
        where vd.auth_user_id = p_uid and vd.componentes_promo is not null
          and vd.componentes_promo @> jsonb_build_array(jsonb_build_object('producto_id', p_producto::text))
       union all
       select f.venta_id from public.venta_stock_faltante f where f.auth_user_id = p_uid and f.producto_id = p_producto)
  ),
  lin as (      -- cantidad (unidad base) que cada venta sacó de este producto
    select vd.venta_id, sum(q) q from (
      select vd.venta_id, vd.cantidad * case when coalesce(vd.presentacion_factor, 0) > 0 then vd.presentacion_factor else 1 end q
        from public.venta_detalles vd
       where vd.venta_id in (select id from v) and vd.auth_user_id = p_uid and vd.tipo_item = 'producto'
         and vd.producto_id = p_producto and coalesce(vd.cantidad, 0) > 0
         and not exists (select 1 from public.venta_receta_consumos k
                          where k.venta_detalle_id = vd.id and k.origen = 'receta')
      union all
      select vd.venta_id, ci.cantidad * vd.cantidad
        from public.venta_detalles vd
        join public.combo_items ci on ci.combo_id = vd.combo_id and ci.auth_user_id = p_uid and ci.producto_id = p_producto
       where vd.venta_id in (select id from v) and vd.auth_user_id = p_uid and vd.combo_id is not null
         and vd.producto_id is null and coalesce(vd.cantidad, 0) > 0
      union all
      select vd.venta_id, (e->>'cantidad')::numeric
        from public.venta_detalles vd, jsonb_array_elements(vd.componentes_promo) e
       where vd.venta_id in (select id from v) and vd.auth_user_id = p_uid
         and jsonb_typeof(vd.componentes_promo) = 'array' and e->>'producto_id' = p_producto::text
         and not exists (select 1 from public.venta_receta_consumos k where k.venta_detalle_id = vd.id)
    ) vd group by vd.venta_id
  ),
  rec as (select k.venta_id, sum(k.cantidad) q, sum(k.cantidad) filter (where k.devuelto) qdev
            from public.venta_receta_consumos k where k.auth_user_id = p_uid and k.producto_id = p_producto group by k.venta_id),
  fal as (select f.venta_id, sum(f.cantidad) q from public.venta_stock_faltante f
           where f.auth_user_id = p_uid and f.producto_id = p_producto and f.tipo in ('producto', 'combo') group by f.venta_id),
  anul_mov as (select distinct substring(m.nota from 'V-[0-9]+') num from public.movimientos_inventario m
                where m.auth_user_id = p_uid and m.producto_id = p_producto and m.razon = 'anulacion_venta'),
  anulc_mov as (select distinct substring(m.nota from 'C-[0-9]+') num from public.movimientos_inventario m
                where m.auth_user_id = p_uid and m.producto_id = p_producto and m.razon = 'anulacion_compra')
  -- 1) Ventas (salida)
  select v.created_at, 20, 'venta', 'venta', v.id, coalesce(v.numero_venta, v.numero_factura),
         nullif(trim(coalesce(v.cliente_nombre, '')), ''), coalesce(v.creado_por_nombre, v.atendido_por),
         -(coalesce(lin.q, 0) + coalesce(rec.q, 0)), null::numeric, null::numeric
    from v left join lin on lin.venta_id = v.id left join rec on rec.venta_id = v.id
   where coalesce(lin.q, 0) + coalesce(rec.q, 0) > 0
  union all
  -- 2) Lo vendido sin existencia que no se descontó (entrada compensatoria)
  select v.created_at, 21, 'sin_existencia', 'venta', v.id, coalesce(v.numero_venta, v.numero_factura),
         'Vendido sin existencia: esta parte no se descontó', null, fal.q, null, null
    from v join fal on fal.venta_id = v.id where fal.q > 0
  union all
  -- 3) Anulación de venta (entrada)
  select coalesce(v.anulada_en, v.updated_at), 22, 'anulacion_venta', 'venta', v.id, coalesce(v.numero_venta, v.numero_factura),
         nullif(trim(coalesce(v.anulado_motivo, '')), ''), v.anulada_por,
         coalesce(lin.q, 0) + coalesce(rec.qdev, 0) - coalesce(fal.q, 0), null, null
    from v left join lin on lin.venta_id = v.id left join rec on rec.venta_id = v.id left join fal on fal.venta_id = v.id
   where v.estado = 'anulada'
     and coalesce(lin.q, 0) + coalesce(rec.qdev, 0) - coalesce(fal.q, 0) <> 0
     and coalesce(v.numero_venta, '') not in (select num from anul_mov where num is not null)
  union all
  -- 4) Compras (entrada)
  select dc.created_at, 10, 'compra', 'compra', c.id, c.numero,
         nullif(trim(coalesce(c.proveedor_nombre, '')), ''), c.usuario_nombre,
         dc.cantidad, dc.stock_antes, dc.costo_unitario
    from public.detalle_compras dc join public.compras c on c.id = dc.compra_id and c.auth_user_id = p_uid
   where dc.auth_user_id = p_uid and dc.producto_id = p_producto and coalesce(dc.cantidad, 0) <> 0
  union all
  -- 5) Anulación de compra (salida)
  select coalesce(c.anulada_en, c.updated_at), 11, 'anulacion_compra', 'compra', c.id, c.numero,
         nullif(trim(coalesce(c.anulada_motivo, '')), ''), null, -sum(dc.cantidad), null, null
    from public.detalle_compras dc join public.compras c on c.id = dc.compra_id and c.auth_user_id = p_uid
   where dc.auth_user_id = p_uid and dc.producto_id = p_producto and c.estado = 'anulada'
     and coalesce(c.numero, '') not in (select num from anulc_mov where num is not null)
   group by c.id
  having sum(dc.cantidad) <> 0
  union all
  -- 6) Producción: consumo de materia prima (salida)
  select oc.created_at, 30, 'produccion_consumo', 'produccion', o.id, o.numero, 'Materia prima usada', o.usuario_nombre,
         -oc.cantidad_consumida, oc.stock_antes, oc.costo_unitario
    from public.orden_produccion_consumos oc join public.ordenes_produccion o on o.id = oc.orden_id
   where oc.auth_user_id = p_uid and oc.producto_id = p_producto and coalesce(oc.cantidad_consumida, 0) <> 0
  union all
  -- 7) Producción: producto terminado (entrada)
  select coalesce(o.fecha_completada, o.updated_at), 31, 'produccion', 'produccion', o.id, o.numero, 'Producto terminado', o.usuario_nombre,
         o.cantidad_producida, null, o.costo_unitario
    from public.ordenes_produccion o
   where o.auth_user_id = p_uid and o.producto_terminado_id = p_producto and o.estado = 'completada'
     and coalesce(o.tipo, 'normal') <> 'despiece' and coalesce(o.cantidad_producida, 0) > 0
  union all
  -- 8) Producción por despiece (entrada de cada salida que no es merma)
  select coalesce(o.fecha_completada, o.updated_at), 31, 'produccion', 'produccion', o.id, o.numero, 'Producto obtenido (despiece)', o.usuario_nombre,
         r.cantidad_obtenida, null, r.costo_unitario
    from public.orden_despiece_resultados r join public.ordenes_produccion o on o.id = r.orden_id
   where r.auth_user_id = p_uid and r.producto_id = p_producto and coalesce(r.cantidad_obtenida, 0) > 0
     and not exists (select 1 from public.receta_despiece_salidas ds
                      where ds.receta_id = o.receta_id and ds.producto_id = r.producto_id and ds.es_merma)
  union all
  -- 9) Todo lo demás: movimientos_inventario
  select m.created_at, 40, 'mov:' || coalesce(m.razon, m.tipo), 'movimiento', m.id,
         substring(m.nota from '(TR-[0-9]+|DEV-[0-9]+|V-[0-9]+|C-[0-9]+)'),
         m.nota, null,
         case when m.stock_antes is not null and m.stock_despues is not null then m.stock_despues - m.stock_antes
              when m.tipo in ('salida', 'merma') then -abs(m.cantidad)
              when m.tipo in ('entrada', 'devolucion_venta') then abs(m.cantidad)
              else m.cantidad end,
         m.stock_antes, m.costo_unitario
    from public.movimientos_inventario m
   where m.auth_user_id = p_uid and m.producto_id = p_producto and coalesce(m.razon, '') <> 'venta'
$$;

revoke all on function public.kardex_fuentes(uuid, uuid) from public, anon, authenticated;
revoke all on function public.kardex_puede_ver(uuid) from public, anon;
grant execute on function public.kardex_puede_ver(uuid) to authenticated;

-- ════════════════════════════════════════════════════════════════════
-- Tarjeta Kardex de un producto (unidades) para un período.
-- p_desde / p_hasta: fechas locales (America/Managua). p_cuenta: null =
-- la propia; o una sucursal/bodega del grupo (solo la central).
-- Devuelve jsonb: producto, saldo_inicial, filas del período (con saldo
-- corrido), totales y la diferencia contra la existencia real.
-- Reglas de saldo:
--   * Existencia inicial: se calcula hacia atrás desde el primer punto de
--     control (o desde la existencia actual si no hay ninguno). Si es
--     distinta de 0 aparece como "Existencia inicial sin documento".
--   * Punto de control (stock_antes guardado por el sistema): si el saldo
--     no coincide, se muestra "Diferencia sin documento" por la diferencia.
--   * Ventas sin registro en venta_stock_faltante (antes del 03-dic-2026
--     o hechas por otras vías): el sistema dejaba la existencia en 0
--     cuando se vendía más de lo que había; se muestra como "Se vendió
--     más de lo que había: el sistema dejó la existencia en 0".
--   * Al final, si el período llega a hoy, se compara con stock_actual.
-- ════════════════════════════════════════════════════════════════════
create or replace function public.kardex_producto(p_producto uuid, p_desde date default null, p_hasta date default null,
                                                  p_cuenta uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_uid uuid := coalesce(p_cuenta, auth.uid());
  pr record; r record;
  v_tz constant text := 'America/Managua';
  v_ini timestamptz; v_fin timestamptz;
  v_total numeric := 0; v_antes_ctl numeric := 0; v_primer_ctl numeric; v_inicial numeric;
  v_saldo numeric; v_saldo_ini_periodo numeric; v_n int := 0; v_max constant int := 20000;
  v_filas jsonb[] := '{}'; v_ent numeric := 0; v_sal numeric := 0; v_dif numeric;
  v_hasta_hoy boolean; v_trunc boolean := false; v_primera timestamptz; v_extra numeric;
  v_tipos jsonb := '{}'::jsonb; v_con_faltante uuid[] := '{}';
begin
  if auth.uid() is null then raise exception 'Sin sesión activa'; end if;
  if not public.kardex_puede_ver(v_uid) then raise exception 'No autorizado'; end if;
  select p.id, p.nombre, p.sku, p.codigo_barras, p.categoria, p.unidad_medida, p.unidad_codigo, p.permite_fraccion,
         coalesce(p.stock_actual, 0) stock_actual, p.stock_minimo, p.stock_maximo, p.costo, p.precio, p.activo, p.created_at, p.tipo
    into pr from public.productos p where p.id = p_producto and p.auth_user_id = v_uid;
  if not found then raise exception 'Producto no encontrado'; end if;
  if pr.tipo <> 'producto' then raise exception 'Es un servicio: no lleva inventario'; end if;

  v_ini := case when p_desde is null then '-infinity'::timestamptz else (p_desde::timestamp at time zone v_tz) end;
  v_fin := case when p_hasta is null then 'infinity'::timestamptz else ((p_hasta + 1)::timestamp at time zone v_tz) end;
  v_hasta_hoy := p_hasta is null or p_hasta >= (now() at time zone v_tz)::date;

  -- Existencia inicial (antes del primer documento)
  for r in select f.cantidad, f.control_antes, f.fecha, f.tipo, f.doc_id from public.kardex_fuentes(v_uid, p_producto) f
           order by f.fecha, f.orden, case when f.cantidad >= 0 then f.control_antes else -f.control_antes end nulls last, f.doc_id loop
    if v_primera is null then v_primera := r.fecha; end if;
    if r.tipo = 'sin_existencia' then v_con_faltante := array_append(v_con_faltante, r.doc_id); end if;
    if v_primer_ctl is null and r.control_antes is not null then v_primer_ctl := r.control_antes - v_antes_ctl; end if;
    v_antes_ctl := v_antes_ctl + coalesce(r.cantidad, 0);
  end loop;
  v_total := v_antes_ctl;
  v_inicial := round(coalesce(v_primer_ctl, pr.stock_actual - v_total), 4);
  if v_inicial < 0 then v_inicial := 0; end if;
  v_saldo := 0;

  -- Recorrido en orden con saldo corrido
  for r in
    select * from (
      select least(pr.created_at, coalesce(v_primera, pr.created_at)) fecha, 0 orden, 'inicial' tipo, null::text doc_tipo, null::uuid doc_id,
             null::text documento, 'Existencia con la que empezó el producto (no quedó documento)' detalle, null::text usuario,
             v_inicial cantidad, null::numeric control_antes, null::numeric costo
       where v_inicial <> 0
      union all
      select f.* from public.kardex_fuentes(v_uid, p_producto) f
    ) t order by t.fecha, t.orden, case when t.cantidad >= 0 then t.control_antes else -t.control_antes end nulls last, t.doc_id
  loop
    if r.fecha >= v_ini and v_saldo_ini_periodo is null then v_saldo_ini_periodo := v_saldo; end if;
    if r.fecha >= v_fin then exit; end if;
    -- punto de control
    if r.control_antes is not null and abs(v_saldo - r.control_antes) > 0.0005 then
      v_dif := round(r.control_antes - v_saldo, 4);
      if r.fecha >= v_ini and r.fecha < v_fin then
        if v_n < v_max then
          v_filas := array_append(v_filas, jsonb_build_object('f', r.fecha, 't', 'diferencia', 'det',
            'La existencia guardada por el sistema no coincide con los documentos', 'e', greatest(v_dif, 0), 's', greatest(-v_dif, 0),
            'sal', round(r.control_antes, 4)));
        else v_trunc := true; end if;
        v_n := v_n + 1;
        if v_dif > 0 then v_ent := v_ent + v_dif; else v_sal := v_sal - v_dif; end if;
        v_tipos := jsonb_set(v_tipos, array['diferencia'], to_jsonb(coalesce((v_tipos->>'diferencia')::numeric, 0) + v_dif));
      end if;
      v_saldo := r.control_antes;
    end if;
    v_saldo := v_saldo + coalesce(r.cantidad, 0);
    v_extra := 0;
    if r.tipo = 'venta' and v_saldo < -0.0005 and not (r.doc_id = any(v_con_faltante)) then
      v_extra := -v_saldo; v_saldo := 0;
    end if;
    if r.fecha >= v_ini then
      if v_n < v_max then
        v_filas := array_append(v_filas, jsonb_strip_nulls(jsonb_build_object('f', r.fecha, 't', r.tipo, 'dt', r.doc_tipo, 'di', r.doc_id,
          'doc', r.documento, 'det', left(r.detalle, 300), 'u', r.usuario,
          'e', case when r.cantidad > 0 then round(r.cantidad, 4) else 0 end,
          's', case when r.cantidad < 0 then round(-r.cantidad, 4) else 0 end,
          'sal', round(v_saldo - v_extra, 4))));
      else v_trunc := true; end if;
      v_n := v_n + 1;
      if r.cantidad > 0 then v_ent := v_ent + r.cantidad; else v_sal := v_sal - r.cantidad; end if;
      v_tipos := jsonb_set(v_tipos, array[r.tipo], to_jsonb(coalesce((v_tipos->>r.tipo)::numeric, 0) + coalesce(r.cantidad, 0)));
      if v_extra > 0 then
        if v_n < v_max then
          v_filas := array_append(v_filas, jsonb_build_object('f', r.fecha, 't', 'sin_existencia_auto', 'dt', r.doc_tipo, 'di', r.doc_id,
            'doc', r.documento, 'det', 'Se vendió más de lo que había: el sistema dejó la existencia en 0', 'e', round(v_extra, 4), 's', 0,
            'sal', round(v_saldo, 4)));
        else v_trunc := true; end if;
        v_n := v_n + 1;
        v_ent := v_ent + v_extra;
        v_tipos := jsonb_set(v_tipos, array['sin_existencia'], to_jsonb(coalesce((v_tipos->>'sin_existencia')::numeric, 0) + v_extra));
      end if;
    end if;
  end loop;
  if v_saldo_ini_periodo is null then v_saldo_ini_periodo := v_saldo; end if;

  -- Diferencia final contra la existencia real (solo si el período llega a hoy)
  if v_hasta_hoy and abs(pr.stock_actual - v_saldo) > 0.0005 then
    v_dif := round(pr.stock_actual - v_saldo, 4);
    v_filas := array_append(v_filas, jsonb_build_object('f', now(), 't', 'diferencia', 'det',
      'Diferencia entre los documentos y la existencia actual del producto', 'e', greatest(v_dif, 0), 's', greatest(-v_dif, 0),
      'sal', round(pr.stock_actual, 4), 'final', true));
    v_n := v_n + 1;
    if v_dif > 0 then v_ent := v_ent + v_dif; else v_sal := v_sal - v_dif; end if;
    v_tipos := jsonb_set(v_tipos, array['diferencia'], to_jsonb(coalesce((v_tipos->>'diferencia')::numeric, 0) + v_dif));
    v_saldo := pr.stock_actual;
  end if;

  return jsonb_build_object(
    'producto', jsonb_build_object('id', pr.id, 'nombre', pr.nombre, 'sku', pr.sku, 'codigo_barras', pr.codigo_barras,
      'categoria', pr.categoria, 'unidad', coalesce(nullif(pr.unidad_codigo, ''), nullif(pr.unidad_medida, '')),
      'permite_fraccion', pr.permite_fraccion, 'stock_actual', pr.stock_actual, 'stock_minimo', pr.stock_minimo,
      'stock_maximo', pr.stock_maximo, 'costo', pr.costo, 'precio', pr.precio, 'activo', pr.activo, 'creado', pr.created_at,
      'es_servicio', pr.tipo <> 'producto'),
    'desde', p_desde, 'hasta', p_hasta, 'saldo_inicial', round(v_saldo_ini_periodo, 4), 'saldo_final', round(v_saldo, 4),
    'entradas', round(v_ent, 4), 'salidas', round(v_sal, 4), 'por_tipo', v_tipos,
    'total_filas', v_n, 'truncado', v_trunc, 'filas', to_jsonb(v_filas), 'generado', now());
end $$;

-- Buscador de productos (nombre, SKU o código de barras)
create or replace function public.kardex_buscar(p_texto text default '', p_cuenta uuid default null, p_limite int default 30)
returns table(id uuid, nombre text, sku text, codigo_barras text, categoria text, unidad text, stock_actual numeric, activo boolean)
language plpgsql stable security definer set search_path = public
as $$
declare v_uid uuid := coalesce(p_cuenta, auth.uid()); v_t text := lower(trim(coalesce(p_texto, ''))); v_l text;
begin
  v_l := replace(replace(replace(v_t, '\', '\\'), '%', '\%'), '_', '\_');
  if auth.uid() is null then raise exception 'Sin sesión activa'; end if;
  if not public.kardex_puede_ver(v_uid) then raise exception 'No autorizado'; end if;
  return query
    select p.id, p.nombre, p.sku, p.codigo_barras, p.categoria, coalesce(nullif(p.unidad_codigo, ''), nullif(p.unidad_medida, '')),
           coalesce(p.stock_actual, 0), coalesce(p.activo, true)
      from public.productos p
     where p.auth_user_id = v_uid and p.tipo = 'producto'
       and (v_t = '' or lower(p.nombre) like '%' || v_l || '%' or lower(coalesce(p.sku, '')) = v_t
            or lower(coalesce(p.codigo_barras, '')) = v_t or lower(coalesce(p.sku, '')) like v_l || '%')
     order by (lower(coalesce(p.codigo_barras, '')) = v_t or lower(coalesce(p.sku, '')) = v_t) desc,
              (lower(p.nombre) like v_l || '%') desc, coalesce(p.activo, true) desc, p.nombre
     limit least(greatest(coalesce(p_limite, 30), 1), 100);
end $$;

-- Detalle de un documento (venta, compra, producción o movimiento) para la ventana del Kardex
create or replace function public.kardex_documento(p_tipo text, p_id uuid, p_cuenta uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_uid uuid := coalesce(p_cuenta, auth.uid()); j jsonb;
begin
  if auth.uid() is null then raise exception 'Sin sesión activa'; end if;
  if not public.kardex_puede_ver(v_uid) then raise exception 'No autorizado'; end if;
  if p_tipo = 'venta' then
    select jsonb_build_object('tipo', 'venta', 'numero', coalesce(v.numero_venta, v.numero_factura), 'fecha', v.created_at,
             'estado', v.estado, 'cliente', v.cliente_nombre, 'usuario', coalesce(v.creado_por_nombre, v.atendido_por),
             'metodo', coalesce(v.metodo_pago_nombre, v.metodo_pago), 'total', v.total, 'anulada_en', v.anulada_en,
             'motivo', v.anulado_motivo,
             'lineas', coalesce((select jsonb_agg(jsonb_build_object('nombre', d.producto_nombre, 'cantidad', d.cantidad,
                         'unidad', coalesce(d.presentacion_nombre, d.unidad_pedida), 'precio', d.precio, 'subtotal', d.subtotal) order by d.created_at)
                         from public.venta_detalles d where d.venta_id = v.id and d.auth_user_id = v_uid), '[]'::jsonb))
      into j from public.ventas v where v.id = p_id and v.auth_user_id = v_uid;
  elsif p_tipo = 'compra' then
    select jsonb_build_object('tipo', 'compra', 'numero', c.numero, 'fecha', c.created_at, 'fecha_doc', c.fecha, 'estado', c.estado,
             'proveedor', c.proveedor_nombre, 'usuario', c.usuario_nombre, 'metodo', c.metodo_pago_nombre, 'total', c.total,
             'anulada_en', c.anulada_en, 'motivo', c.anulada_motivo,
             'lineas', coalesce((select jsonb_agg(jsonb_build_object('nombre', d.producto_nombre, 'cantidad', d.cantidad,
                         'precio', d.costo_unitario, 'subtotal', d.subtotal) order by d.created_at)
                         from public.detalle_compras d where d.compra_id = c.id and d.auth_user_id = v_uid), '[]'::jsonb))
      into j from public.compras c where c.id = p_id and c.auth_user_id = v_uid;
  elsif p_tipo = 'produccion' then
    select jsonb_build_object('tipo', 'produccion', 'numero', o.numero, 'fecha', coalesce(o.fecha_completada, o.created_at), 'estado', o.estado,
             'usuario', o.usuario_nombre, 'producido', o.cantidad_producida, 'terminado', (select nombre from public.productos where id = o.producto_terminado_id),
             'lineas', coalesce((select jsonb_agg(jsonb_build_object('nombre', k.producto_nombre, 'cantidad', k.cantidad_consumida) order by k.created_at)
                         from public.orden_produccion_consumos k where k.orden_id = o.id and k.auth_user_id = v_uid), '[]'::jsonb))
      into j from public.ordenes_produccion o where o.id = p_id and o.auth_user_id = v_uid;
  elsif p_tipo = 'movimiento' then
    select jsonb_build_object('tipo', 'movimiento', 'fecha', m.created_at, 'clase', m.tipo, 'razon', m.razon, 'nota', m.nota,
             'cantidad', m.cantidad, 'antes', m.stock_antes, 'despues', m.stock_despues,
             'producto', (select nombre from public.productos where id = m.producto_id))
      into j from public.movimientos_inventario m where m.id = p_id and m.auth_user_id = v_uid;
  else
    raise exception 'Tipo de documento no válido';
  end if;
  if j is null then raise exception 'Documento no encontrado'; end if;
  return j;
end $$;

-- Cuentas que el usuario puede consultar (la propia y, si es central, sus sucursales/bodegas)
create or replace function public.kardex_cuentas()
returns table(cuenta uuid, nombre text, tipo text, propia boolean)
language sql stable security definer set search_path = public
as $$
  select auth.uid(), coalesce((select c.nombre_comercial from public.configuracion_empresa c where c.auth_user_id = auth.uid() limit 1), 'Mi negocio'),
         'propia', true
   where auth.uid() is not null
  union all
  select s.auth_user_id_sucursal, s.nombre, coalesce(s.tipo, 'sucursal'), false
    from public.sucursales s
   where auth.uid() is not null and s.auth_user_id_central = auth.uid() and s.auth_user_id_sucursal is not null
     and s.auth_user_id_sucursal <> auth.uid() and coalesce(s.activa, true)
$$;

revoke all on function public.kardex_producto(uuid, date, date, uuid) from public, anon;
revoke all on function public.kardex_buscar(text, uuid, int) from public, anon;
revoke all on function public.kardex_documento(text, uuid, uuid) from public, anon;
revoke all on function public.kardex_cuentas() from public, anon;
grant execute on function public.kardex_producto(uuid, date, date, uuid) to authenticated;
grant execute on function public.kardex_buscar(text, uuid, int) to authenticated;
grant execute on function public.kardex_documento(text, uuid, uuid) to authenticated;
grant execute on function public.kardex_cuentas() to authenticated;
