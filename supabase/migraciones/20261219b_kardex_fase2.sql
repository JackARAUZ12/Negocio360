-- ════════════════════════════════════════════════════════════════════
-- Módulo Kardex — Fase 2 (19-dic-2026): VALORIZADO
-- SOLO LECTURA. Solo se agregan/reemplazan funciones kardex_* (propias
-- del módulo). No se toca ninguna tabla ni función existente del sistema.
--
-- Costo promedio ponderado (NIC 2), movimiento por movimiento:
--   * Entradas con costo propio: compras (subtotal ÷ cantidad = costo neto
--     de descuento, sin IVA; regalía = 0) y producción (costo unitario de
--     la orden). Nuevo promedio = (valor + cantidad × costo) ÷ existencia.
--   * Existencia inicial: costo de la primera compra/producción; si no
--     hay, el costo del producto.
--   * Demás entradas (devoluciones, traslados recibidos, ajustes, anulación
--     de venta, diferencias) entran al costo promedio vigente.
--   * Salidas (ventas, traslados, mermas, ajustes) salen al costo promedio.
--   * Anulación de compra: sale al costo de esa compra (y el promedio se
--     recalcula).
--   * Valor final = valor inicial + valor de entradas − valor de salidas,
--     siempre exacto al centavo (el residuo de redondeo sale al llegar a 0).
-- ════════════════════════════════════════════════════════════════════

-- 1) Fuentes: el costo de cada compra pasa a ser el costo NETO por unidad
--    (subtotal ÷ cantidad) y la anulación de compra lleva su costo.
do $$
declare d text := pg_get_functiondef('public.kardex_fuentes(uuid,uuid)'::regprocedure);
begin
  if position('kx_costo_neto' in d) = 0 then
    d := replace(d, 'dc.cantidad, dc.stock_antes, dc.costo_unitario',
      'dc.cantidad, dc.stock_antes, /*kx_costo_neto*/ case when coalesce(dc.es_regalia, false) then 0 when coalesce(dc.subtotal, 0) > 0 and dc.cantidad > 0 then round(dc.subtotal / dc.cantidad, 6) else dc.costo_unitario end');
    d := replace(d, '-sum(dc.cantidad), null, null',
      '-sum(dc.cantidad), null, case when sum(dc.cantidad) > 0 and sum(coalesce(dc.subtotal, 0)) > 0 then round(sum(dc.subtotal) / sum(dc.cantidad), 6) end');
    if position('kx_costo_neto' in d) = 0 or position('round(sum(dc.subtotal) / sum(dc.cantidad), 6)' in d) = 0 then
      raise exception 'kardex_fuentes: no se pudo aplicar el costo neto';
    end if;
    execute d;
  end if;
end $$;

-- 2) Motor de cálculo (uso interno; sin acceso desde la app)
create or replace function public.kardex_calcular(p_uid uuid, p_producto uuid, p_desde date default null, p_hasta date default null,
                                                  p_detalle boolean default true)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  pr record; r record;
  v_tz constant text := 'America/Managua';
  v_ini timestamptz; v_fin timestamptz; v_hasta_hoy boolean;
  v_antes numeric := 0; v_primer_ctl numeric; v_inicial numeric; v_primera timestamptz;
  v_con_faltante uuid[] := '{}'; v_costo_ini numeric;
  q numeric := 0; val numeric := 0; cp numeric;                      -- existencia, valor, costo promedio
  q_i numeric; val_i numeric; cp_i numeric; v_en_periodo boolean := false;
  ent numeric := 0; sal numeric := 0; vent numeric := 0; vsal numeric := 0; v_ndif int := 0;
  v_n int := 0; v_max constant int := 20000; v_trunc boolean := false; v_filas jsonb[] := '{}'; v_tipos jsonb := '{}'::jsonb;
  k int; s_tipo text; s_x numeric; s_det text; s_costo numeric; s_final boolean; c numeric; vmov numeric; v_sal_fila numeric;
begin
  select p.id, p.nombre, p.sku, p.codigo_barras, p.categoria, p.unidad_medida, p.unidad_codigo, p.permite_fraccion,
         coalesce(p.stock_actual, 0) stock_actual, p.stock_minimo, p.stock_maximo, p.costo, p.precio, p.activo, p.created_at, p.tipo
    into pr from public.productos p where p.id = p_producto and p.auth_user_id = p_uid;
  if not found then raise exception 'Producto no encontrado'; end if;
  if pr.tipo <> 'producto' then raise exception 'Es un servicio: no lleva inventario'; end if;

  v_ini := case when p_desde is null then '-infinity'::timestamptz else (p_desde::timestamp at time zone v_tz) end;
  v_fin := case when p_hasta is null then 'infinity'::timestamptz else ((p_hasta + 1)::timestamp at time zone v_tz) end;
  v_hasta_hoy := p_hasta is null or p_hasta >= (now() at time zone v_tz)::date;

  -- Primera pasada: existencia inicial, ventas con faltante registrado y costo de arranque
  for r in select f.* from public.kardex_fuentes(p_uid, p_producto) f
           order by f.fecha, f.orden, case when f.cantidad >= 0 then f.control_antes else -f.control_antes end nulls last, f.doc_id loop
    if v_primera is null then v_primera := r.fecha; end if;
    if r.tipo = 'sin_existencia' then v_con_faltante := array_append(v_con_faltante, r.doc_id); end if;
    if v_primer_ctl is null and r.control_antes is not null then v_primer_ctl := r.control_antes - v_antes; end if;
    if v_costo_ini is null and r.tipo in ('compra', 'produccion') and coalesce(r.costo, 0) > 0 then v_costo_ini := r.costo; end if;
    v_antes := v_antes + coalesce(r.cantidad, 0);
  end loop;
  v_inicial := greatest(round(coalesce(v_primer_ctl, pr.stock_actual - v_antes), 4), 0);
  v_costo_ini := coalesce(v_costo_ini, nullif(pr.costo, 0), 0);

  for r in
    select * from (
      select least(pr.created_at, coalesce(v_primera, pr.created_at)) fecha, 0 orden, 'inicial' tipo, null::text doc_tipo, null::uuid doc_id,
             null::text documento, 'Existencia con la que empezó el producto (no quedó documento)' detalle, null::text usuario,
             v_inicial cantidad, null::numeric control_antes, v_costo_ini costo
       where v_inicial <> 0
      union all
      select f.* from public.kardex_fuentes(p_uid, p_producto) f
      union all   -- marcador final: diferencia contra la existencia real
      select 'infinity'::timestamptz, 99, '__fin', null, null, null, null, null, 0, null, null where v_hasta_hoy
    ) t order by t.fecha, t.orden, case when t.cantidad >= 0 then t.control_antes else -t.control_antes end nulls last, t.doc_id
  loop
    if r.tipo <> '__fin' and r.fecha >= v_fin then exit; end if;
    if not v_en_periodo and (r.fecha >= v_ini or r.tipo = '__fin') then
      v_en_periodo := true; q_i := q; val_i := val; cp_i := cp;
    end if;
    for k in 1..3 loop
      s_final := false;
      if k = 1 then                                   -- punto de control / diferencia final
        if r.tipo = '__fin' then
          if abs(pr.stock_actual - q) <= 0.0005 then continue; end if;
          s_x := round(pr.stock_actual - q, 4); s_final := true;
          s_det := 'Diferencia entre los documentos y la existencia actual del producto';
        elsif r.control_antes is not null and abs(q - r.control_antes) > 0.0005 then
          s_x := round(r.control_antes - q, 4);
          s_det := 'La existencia guardada por el sistema no coincide con los documentos';
        else continue; end if;
        s_tipo := 'diferencia'; s_costo := null;
      elsif k = 2 then                                -- el movimiento
        if r.tipo = '__fin' then continue; end if;
        s_tipo := r.tipo; s_x := coalesce(r.cantidad, 0); s_det := r.detalle; s_costo := r.costo;
      else                                            -- venta sin existencia (el sistema deja en 0)
        if r.tipo <> 'venta' or q >= -0.0005 or r.doc_id = any(v_con_faltante) then continue; end if;
        s_tipo := 'sin_existencia_auto'; s_x := -q; s_costo := null;
        s_det := 'Se vendió más de lo que había: el sistema dejó la existencia en 0';
      end if;

      -- Valuación
      vmov := 0; c := null;
      if s_x > 0 then
        if s_tipo in ('compra', 'produccion', 'inicial') and s_costo is not null and s_costo >= 0 then c := s_costo;
        else c := coalesce(cp, nullif(s_costo, 0), nullif(pr.costo, 0), 0); end if;
        vmov := round(s_x * c, 2);
        q := q + s_x; val := val + vmov;
        cp := case when q > 0.0005 then val / q else c end;
      elsif s_x < 0 then
        c := coalesce(case when s_tipo = 'anulacion_compra' then s_costo end, cp, nullif(pr.costo, 0), 0);
        if s_tipo = 'anulacion_compra' and val - (-s_x) * c < 0 then c := coalesce(cp, c); end if;
        vmov := round(-s_x * c, 2);
        q := q + s_x; val := val - vmov;
        if abs(q) <= 0.0005 then vmov := vmov + val; val := 0;           -- el residuo de redondeo sale con el movimiento
        elsif q > 0 and s_tipo = 'anulacion_compra' then cp := val / q; end if;
      end if;

      -- Salida al período
      if r.fecha >= v_ini or s_final then
        if s_x > 0 then ent := ent + s_x; vent := vent + vmov; elsif s_x < 0 then sal := sal - s_x; vsal := vsal + vmov; end if;
        if s_tipo = 'diferencia' then v_ndif := v_ndif + 1; end if;
        v_tipos := jsonb_set(v_tipos, array[s_tipo], jsonb_build_object(
          'c', coalesce((v_tipos->s_tipo->>'c')::numeric, 0) + s_x,
          'v', coalesce((v_tipos->s_tipo->>'v')::numeric, 0) + case when s_x < 0 then -vmov else vmov end));
        if p_detalle then
          v_sal_fila := q;
          if v_n < v_max then
            v_filas := array_append(v_filas, jsonb_strip_nulls(jsonb_build_object(
              'f', case when s_final then now() else r.fecha end, 't', s_tipo,
              'dt', case when k = 1 then null else r.doc_tipo end, 'di', case when k = 1 then null else r.doc_id end,
              'doc', case when k = 1 then null else r.documento end, 'det', left(s_det, 300),
              'u', case when k = 2 then r.usuario end,
              'e', case when s_x > 0 then round(s_x, 4) else 0 end, 's', case when s_x < 0 then round(-s_x, 4) else 0 end,
              'sal', round(v_sal_fila, 4), 'cu', round(c, 4),
              've', case when s_x > 0 then vmov else 0 end, 'vs', case when s_x < 0 then vmov else 0 end,
              'cp', round(cp, 4), 'val', round(val, 2),
              'final', case when s_final then true end)));
          else v_trunc := true; end if;
        end if;
        v_n := v_n + 1;
      end if;
    end loop;
  end loop;
  if not v_en_periodo then q_i := q; val_i := val; cp_i := cp; end if;

  return jsonb_build_object(
    'producto', jsonb_build_object('id', pr.id, 'nombre', pr.nombre, 'sku', pr.sku, 'codigo_barras', pr.codigo_barras,
      'categoria', pr.categoria, 'unidad', coalesce(nullif(pr.unidad_codigo, ''), nullif(pr.unidad_medida, '')),
      'permite_fraccion', pr.permite_fraccion, 'stock_actual', pr.stock_actual, 'stock_minimo', pr.stock_minimo,
      'stock_maximo', pr.stock_maximo, 'costo', pr.costo, 'precio', pr.precio, 'activo', pr.activo, 'creado', pr.created_at,
      'es_servicio', false),
    'desde', p_desde, 'hasta', p_hasta,
    'saldo_inicial', round(q_i, 4), 'saldo_final', round(q, 4), 'entradas', round(ent, 4), 'salidas', round(sal, 4),
    'costo_inicial', round(cp_i, 4), 'costo_final', round(cp, 4),
    'valor_inicial', round(val_i, 2), 'valor_final', round(val, 2), 'valor_entradas', round(vent, 2), 'valor_salidas', round(vsal, 2),
    'diferencias', v_ndif, 'por_tipo', v_tipos,
    'total_filas', v_n, 'truncado', v_trunc, 'filas', case when p_detalle then to_jsonb(v_filas) else '[]'::jsonb end, 'generado', now());
end $$;

-- 3) Tarjeta Kardex de un producto (ahora valorizada). Misma firma que la Fase 1.
create or replace function public.kardex_producto(p_producto uuid, p_desde date default null, p_hasta date default null,
                                                  p_cuenta uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_uid uuid := coalesce(p_cuenta, auth.uid());
begin
  if auth.uid() is null then raise exception 'Sin sesión activa'; end if;
  if not public.kardex_puede_ver(v_uid) then raise exception 'No autorizado'; end if;
  return public.kardex_calcular(v_uid, p_producto, p_desde, p_hasta, true);
end $$;

-- 4) Kardex general valorizado (todos los productos, por páginas para no
--    pasar el tiempo límite). Orden: nombre. Máximo 100 por llamada.
create or replace function public.kardex_general(p_desde date default null, p_hasta date default null, p_cuenta uuid default null,
                                                 p_desde_fila int default 0, p_cantidad int default 50)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_uid uuid := coalesce(p_cuenta, auth.uid()); p record; j jsonb; v_out jsonb[] := '{}'; v_total int;
begin
  if auth.uid() is null then raise exception 'Sin sesión activa'; end if;
  if not public.kardex_puede_ver(v_uid) then raise exception 'No autorizado'; end if;
  select count(*) into v_total from public.productos where auth_user_id = v_uid and tipo = 'producto';
  for p in select id from public.productos where auth_user_id = v_uid and tipo = 'producto'
            order by lower(nombre), id offset greatest(coalesce(p_desde_fila, 0), 0) limit least(greatest(coalesce(p_cantidad, 50), 1), 100) loop
    j := public.kardex_calcular(v_uid, p.id, p_desde, p_hasta, false);
    v_out := array_append(v_out, jsonb_build_object(
      'id', p.id, 'nombre', j->'producto'->>'nombre', 'sku', j->'producto'->>'sku', 'categoria', j->'producto'->>'categoria',
      'unidad', j->'producto'->>'unidad', 'activo', j->'producto'->'activo', 'costo_producto', j->'producto'->'costo',
      'ini', j->'saldo_inicial', 'ent', j->'entradas', 'sal', j->'salidas', 'fin', j->'saldo_final',
      'vini', j->'valor_inicial', 'vent', j->'valor_entradas', 'vsal', j->'valor_salidas', 'vfin', j->'valor_final',
      'cp', j->'costo_final', 'dif', j->'diferencias', 'mov', j->'total_filas'));
  end loop;
  return jsonb_build_object('total', v_total, 'desde_fila', greatest(coalesce(p_desde_fila, 0), 0), 'filas', to_jsonb(v_out));
end $$;

revoke all on function public.kardex_calcular(uuid, uuid, date, date, boolean) from public, anon, authenticated;
revoke all on function public.kardex_general(date, date, uuid, int, int) from public, anon;
grant execute on function public.kardex_general(date, date, uuid, int, int) to authenticated;
