-- Compra al crédito desde el módulo Compras (27-dic-2026).
-- Guarda TODO en un solo paso (todo o nada): la compra (pendiente, método
-- "Crédito"), sus productos, la entrada al inventario con costo promedio,
-- los lotes, la cuenta por pagar con sus cuotas, el IVA como crédito fiscal
-- y las métricas del proveedor. Si algo falla no queda nada guardado y los
-- números (C-… y CXP-…) NO se consumen: no hay saltos de numeración.
-- Mismo resultado que hacía Cuentas por pagar → "Nueva compra" (que se
-- guardaba paso por paso desde la página). Nunca toca Caja.
-- SECURITY INVOKER: corre con los permisos (RLS) del usuario que la llama.

create or replace function public.compra_credito_registrar(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prov record;
  v_fecha date := coalesce(nullif(p->>'fecha','')::date, current_date);
  v_hoy date := coalesce(nullif(p->>'hoy','')::date, current_date);
  v_tipo text := coalesce(p->>'tipo_credito', 'fecha_fija');
  v_venc date := nullif(p->>'fecha_vencimiento','')::date;
  v_ncuotas int := nullif(p->>'num_cuotas','')::int;
  v_primera date := nullif(p->>'fecha_primera_cuota','')::date;
  v_frec text := coalesce(nullif(p->>'frecuencia',''), 'mensual');
  v_factura text := nullif(trim(coalesce(p->>'factura','')), '');
  v_obs text := nullif(trim(coalesce(p->>'observaciones','')), '');
  v_usuario text := coalesce(nullif(p->>'usuario_nombre',''), 'Usuario');
  v_iva_pct numeric := coalesce(nullif(p->>'iva_porcentaje','')::numeric, 0);
  v_orden uuid := nullif(p->>'orden_id','')::uuid;
  l jsonb;
  v_sub numeric := 0; v_desc numeric := 0; v_iva numeric := 0; v_total numeric;
  v_base numeric; v_cant numeric; v_costo numeric; v_ldesc numeric; v_liva numeric; v_lsub numeric;
  v_numero text; v_numero_cxp text;
  v_compra_id uuid; v_cuenta_id uuid;
  v_prod record; v_antes numeric; v_despues numeric; v_costo_nuevo numeric; v_promediar boolean;
  v_cuota numeric; v_acum numeric := 0; i int; v_fc date;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;

  -- ---- Validaciones (antes de tocar nada) ----
  select * into v_prov from proveedores where id = nullif(p->>'proveedor_id','')::uuid and auth_user_id = v_uid;
  if not found then raise exception 'Elige el proveedor: una compra al crédito siempre es con un proveedor.'; end if;
  if jsonb_typeof(p->'lineas') is distinct from 'array' or jsonb_array_length(p->'lineas') = 0 then
    raise exception 'Agrega al menos un producto.';
  end if;
  if v_tipo not in ('fecha_fija','cuotas') then raise exception 'Tipo de crédito no válido.'; end if;
  if v_frec not in ('semanal','quincenal','mensual') then raise exception 'Frecuencia no válida.'; end if;
  if v_tipo = 'fecha_fija' then
    if v_venc is null then raise exception 'Indica la fecha de vencimiento.'; end if;
    if v_venc < v_fecha then raise exception 'La fecha de vencimiento no puede ser anterior a la fecha de compra.'; end if;
  else
    if coalesce(v_ncuotas,0) < 1 or v_ncuotas > 360 then raise exception 'El número de cuotas debe estar entre 1 y 360.'; end if;
    if v_primera is null then raise exception 'Indica la fecha de la primera cuota.'; end if;
    if v_primera < v_fecha then raise exception 'La primera cuota no puede ser anterior a la fecha de compra.'; end if;
  end if;

  for l in select * from jsonb_array_elements(p->'lineas') loop
    v_cant := coalesce(nullif(l->>'cantidad','')::numeric, 0);
    v_base := coalesce(nullif(l->>'base','')::numeric, 0);
    v_ldesc := coalesce(nullif(l->>'descuento','')::numeric, 0);
    v_liva := coalesce(nullif(l->>'iva_monto','')::numeric, 0);
    v_lsub := coalesce(nullif(l->>'subtotal','')::numeric, 0);
    if v_cant <= 0 then raise exception 'Cantidad inválida en "%".', coalesce(l->>'producto_nombre','un producto'); end if;
    if v_base < 0 or v_ldesc < 0 or v_liva < 0 or v_ldesc > v_base + 0.005 then
      raise exception 'Revisa el costo o el descuento de "%".', coalesce(l->>'producto_nombre','un producto');
    end if;
    if abs((v_base - v_ldesc + v_liva) - v_lsub) > 0.01 then
      raise exception 'El subtotal de "%" no cuadra. Vuelve a abrir la compra.', coalesce(l->>'producto_nombre','un producto');
    end if;
    v_sub := v_sub + v_base; v_desc := v_desc + v_ldesc; v_iva := v_iva + v_liva;
  end loop;
  v_sub := round(v_sub, 2); v_desc := round(v_desc, 2); v_iva := round(v_iva, 2);
  v_total := v_sub - v_desc + v_iva;
  if v_total <= 0 then raise exception 'El total debe ser mayor a cero.'; end if;

  -- ---- Número de compra: mismo cálculo de siempre, con candado para que
  --      dos compras al mismo tiempo no tomen el mismo número ----
  perform pg_advisory_xact_lock(hashtextextended('compra_num:' || v_uid::text, 0));
  v_numero := public.siguiente_numero_compra(v_uid);

  insert into compras (auth_user_id, numero, proveedor_id, proveedor_nombre, fecha, subtotal, descuento_total,
                       iva_porcentaje, iva_monto, total, metodo_pago_id, metodo_pago_nombre, estado, observaciones, usuario_nombre)
  values (v_uid, v_numero, v_prov.id, v_prov.nombre, v_fecha, v_sub, v_desc,
          case when v_iva > 0 then v_iva_pct else 0 end, v_iva, v_total, null, 'Crédito', 'pendiente',
          case when v_factura is not null then 'Factura ' || v_factura || coalesce(' — ' || v_obs, '') else v_obs end,
          v_usuario)
  returning id into v_compra_id;

  -- ---- Productos: detalle + inventario + costo promedio + lote ----
  for l in select * from jsonb_array_elements(p->'lineas') loop
    v_cant := (l->>'cantidad')::numeric;
    v_costo := coalesce(nullif(l->>'costo_unitario','')::numeric, 0);
    select * into v_prod from productos where id = nullif(l->>'producto_id','')::uuid and auth_user_id = v_uid and tipo = 'producto' for update;
    if not found then raise exception 'El producto "%" ya no existe en tu inventario.', coalesce(l->>'producto_nombre',''); end if;
    v_antes := coalesce(v_prod.stock_actual, 0);
    v_despues := round(v_antes + v_cant, 3);
    -- Igual que Cuentas por pagar: el costo se promedia con lo que ya había
    -- (no en regalías, ni en productos con escala de costos).
    v_promediar := not coalesce((l->>'es_regalia')::boolean, false) and coalesce(v_prod.tipo_costo,'') <> 'escala' and v_costo > 0;
    v_costo_nuevo := case
      when not v_promediar then coalesce(v_prod.costo, 0)
      when v_despues > 0 then round((greatest(v_antes,0) * coalesce(v_prod.costo,0) + v_cant * v_costo) / (greatest(v_antes,0) + v_cant), 2)
      else round(v_costo, 2) end;
    update productos set stock_actual = v_despues, costo = v_costo_nuevo, updated_at = now() where id = v_prod.id;

    insert into detalle_compras (auth_user_id, compra_id, producto_id, producto_nombre, producto_sku, cantidad, costo_unitario,
                                 cantidad_comprada, unidad_compra_codigo, factor_compra,
                                 descuento, iva_porcentaje, iva_monto, subtotal, stock_antes, stock_despues, es_regalia,
                                 costo_antes, costo_despues)
    values (v_uid, v_compra_id, v_prod.id, v_prod.nombre, v_prod.sku, v_cant, v_costo,
            nullif(l->>'cantidad_comprada','')::numeric, nullif(l->>'unidad_compra_codigo',''), nullif(l->>'factor_compra','')::numeric,
            coalesce(nullif(l->>'descuento','')::numeric,0), coalesce(nullif(l->>'iva_porcentaje','')::numeric,0),
            coalesce(nullif(l->>'iva_monto','')::numeric,0), (l->>'subtotal')::numeric, v_antes, v_despues,
            coalesce((l->>'es_regalia')::boolean, false),
            case when v_costo_nuevo <> coalesce(v_prod.costo,0) then coalesce(v_prod.costo,0) end,
            case when v_costo_nuevo <> coalesce(v_prod.costo,0) then v_costo_nuevo end);

    if coalesce((p->>'maneja_lotes')::boolean, false) and nullif(l->>'lote_vencimiento','') is not null then
      insert into producto_lotes (auth_user_id, producto_id, numero_lote, fecha_vencimiento, cantidad_inicial, cantidad_actual, costo_unitario, compra_id)
      values (v_uid, v_prod.id, nullif(l->>'numero_lote',''), (l->>'lote_vencimiento')::date, v_cant, v_cant, v_costo, v_compra_id);
    end if;
  end loop;

  -- ---- Cuenta por pagar (el número se toma aquí: si algo falla, se revierte) ----
  v_numero_cxp := public.generar_numero_cxp(v_uid);
  if v_tipo = 'cuotas' then
    -- fecha de la última cuota (informativa), misma regla que el módulo
    v_venc := case v_frec
      when 'semanal' then v_primera + 7 * (v_ncuotas - 1)
      when 'quincenal' then v_primera + 15 * (v_ncuotas - 1)
      else (v_primera + make_interval(months => v_ncuotas - 1))::date end;
  end if;
  insert into cuentas_por_pagar (auth_user_id, numero, proveedor_id, proveedor_nombre, compra_id, tipo_credito, fecha_compra,
                                 fecha_vencimiento, num_cuotas, frecuencia, monto_total, monto_pagado, saldo_pendiente, estado,
                                 observaciones, usuario_nombre)
  values (v_uid, v_numero_cxp, v_prov.id, v_prov.nombre, v_compra_id, v_tipo, v_fecha,
          v_venc, case when v_tipo='cuotas' then v_ncuotas end, case when v_tipo='cuotas' then v_frec end,
          v_total, 0, v_total, 'pendiente', v_obs, v_usuario)
  returning id into v_cuenta_id;

  if v_tipo = 'cuotas' then
    v_cuota := floor(v_total / v_ncuotas * 100) / 100;
    for i in 0 .. v_ncuotas - 1 loop
      v_fc := case v_frec
        when 'semanal' then v_primera + 7 * i
        when 'quincenal' then v_primera + 15 * i
        else (v_primera + make_interval(months => i))::date end;
      if i = v_ncuotas - 1 then v_cuota := round(v_total - v_acum, 2); end if; -- la última absorbe el redondeo
      v_acum := round(v_acum + v_cuota, 2);
      insert into cuentas_por_pagar_cuotas (auth_user_id, cuenta_id, numero, fecha_vencimiento, monto_total, monto_pagado, saldo, estado)
      values (v_uid, v_cuenta_id, i + 1, v_fc, v_cuota, 0, v_cuota, 'pendiente');
    end loop;
  end if;

  -- ---- IVA como crédito fiscal (igual que Cuentas por pagar) ----
  if v_iva > 0 then
    insert into movimientos_impuestos (auth_user_id, tipo_movimiento, concepto, monto, saldo_anterior, saldo_resultante, fecha)
    values (v_uid, 'IVA_COMPRA', 'IVA pagado en compra ' || v_numero || ' (cuenta ' || v_numero_cxp || ')', v_iva, 0, 0, v_hoy);
  end if;

  -- ---- Métricas del proveedor ----
  update proveedores set ultima_compra = v_fecha,
         monto_acumulado = coalesce(monto_acumulado,0) + v_total,
         total_compras = coalesce(total_compras,0) + 1
   where id = v_prov.id and auth_user_id = v_uid;

  -- ---- Si venía de una Orden de Compra, queda convertida ----
  if v_orden is not null then
    update ordenes_compra set estado = 'convertida', compra_id = v_compra_id, updated_at = now()
     where id = v_orden and auth_user_id = v_uid;
  end if;

  return jsonb_build_object('compra_id', v_compra_id, 'numero', v_numero, 'cuenta_id', v_cuenta_id,
                            'cuenta_numero', v_numero_cxp, 'total', v_total);
end $$;

revoke all on function public.compra_credito_registrar(jsonb) from public, anon;
grant execute on function public.compra_credito_registrar(jsonb) to authenticated;
