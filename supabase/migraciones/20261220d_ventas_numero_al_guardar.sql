-- Numeración de ventas SIN SALTOS (aprobado por Jack el 2026-12-20).
-- El número de factura lo pone la base EN EL MOMENTO de guardar la venta, dentro de la misma operación:
-- si guardar falla, no se gasta ningún número. Las páginas ya no lo piden antes.
-- Todo es compatible con lo que ya existe: una venta que llega CON número (páginas viejas en caché, modo sin
-- internet) se guarda igual que siempre.
-- Respaldo de venta_registrar_atomica: respaldo_correcciones_20261015/numeracion_20261220/

-- 1) Identificador de cada intento de guardado: un reintento por corte de internet no duplica la venta
--    (antes eso se lograba con el número apartado de antemano).
alter table public.ventas add column if not exists clave_guardado uuid;
create unique index if not exists ventas_clave_guardado_uniq on public.ventas (auth_user_id, clave_guardado) where clave_guardado is not null;

-- 2) Siguiente número libre del negocio (misma lógica y mismo candado que generar_numero_venta).
--    Interna: solo la usa el trigger, nadie la puede llamar desde la página.
create or replace function public._ventas_siguiente_numero(p_uid uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_numero integer; v_guard int := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('n360_numvta:' || p_uid::text, 0));
  loop
    insert into public.ventas_numeracion(auth_user_id, ultimo_numero) values (p_uid, 1)
      on conflict (auth_user_id) do update set ultimo_numero = ventas_numeracion.ultimo_numero + 1
      returning ultimo_numero into v_numero;
    exit when not exists (select 1 from public.ventas v where v.auth_user_id = p_uid and v.numero_venta = 'V-' || lpad(v_numero::text, 6, '0'));
    v_guard := v_guard + 1;
    if v_guard > 1000 then raise exception 'No se pudo generar un número de venta libre'; end if;
  end loop;
  return 'V-' || lpad(v_numero::text, 6, '0');
end $$;
revoke all on function public._ventas_siguiente_numero(uuid) from public, anon, authenticated;

-- 3) Al guardar una venta sin número (o con el marcador "V-PEND-…"), se le asigna el siguiente en orden.
create or replace function public._ventas_numero_al_guardar()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.auth_user_id is not null and (new.numero_venta is null or btrim(new.numero_venta) = '' or new.numero_venta ~ '^V-PEND-') then
    new.numero_venta := public._ventas_siguiente_numero(new.auth_user_id);
  end if;
  return new;
end $$;
revoke all on function public._ventas_numero_al_guardar() from public, anon, authenticated;
drop trigger if exists trg_00_ventas_numero_al_guardar on public.ventas;
create trigger trg_00_ventas_numero_al_guardar before insert on public.ventas
  for each row execute function public._ventas_numero_al_guardar();

-- 4) venta_registrar_atomica: acepta la venta sin número / con marcador "V-PEND-<clave>".
--    * Reconoce un reintento por clave_guardado (no duplica).
--    * Cambia el marcador por el número real en los conceptos/observaciones de Caja.
--    * Devuelve numero_venta.
--    Con un número normal hace exactamente lo mismo que antes.
CREATE OR REPLACE FUNCTION public.venta_registrar_atomica(p_venta jsonb, p_detalles jsonb, p_stock jsonb, p_caja jsonb, p_cliente_total numeric DEFAULT NULL::numeric, p_fiado jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_num text := nullif(trim(p_venta->>'numero_venta'), '');
  v_clave uuid := nullif(p_venta->>'clave_guardado', '')::uuid;
  v_al_guardar boolean;
  v_real text;
  v_id uuid; v_existente record; it jsonb; ci record; v_mov uuid; v_movs uuid[] := '{}'; v_avisos text[] := '{}';
  v_cant numeric; v_tipo text;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  v_al_guardar := v_num is null or v_num ~ '^V-PEND-';
  if v_al_guardar and v_clave is null then raise exception 'La venta no tiene número'; end if;
  if jsonb_typeof(p_detalles) <> 'array' or jsonb_array_length(p_detalles) = 0 then raise exception 'La venta no tiene productos'; end if;

  if v_al_guardar then
    -- Número al guardar: el reintento se reconoce por la clave del intento.
    perform pg_advisory_xact_lock(hashtext('n360_venta_clave:' || v_uid::text || ':' || v_clave::text));
    select v.id, v.numero_venta into v_existente from ventas v
     where v.auth_user_id = v_uid and v.clave_guardado = v_clave limit 1;
    if v_existente.id is not null then
      return jsonb_build_object('venta_id', v_existente.id, 'ya_existia', true, 'numero_venta', v_existente.numero_venta,
        'caja_ids', coalesce((select jsonb_agg(m.id order by m.created_at) from movimientos_financieros m
                               where m.auth_user_id = v_uid and m.referencia_tipo = 'venta' and m.referencia_id = v_existente.id and m.tipo_flujo = 'INGRESO'), '[]'::jsonb),
        'avisos', '[]'::jsonb);
    end if;
  else
    perform pg_advisory_xact_lock(hashtext('n360_venta:' || v_uid::text || ':' || v_num));
    select v.id, v.referencia_caja into v_existente from ventas v
     where v.auth_user_id = v_uid and v.numero_venta = v_num and v.estado = 'completada'
       and v.created_at > now() - interval '2 hours'
       and round(coalesce(v.total, 0), 2) = round(coalesce((p_venta->>'total')::numeric, 0), 2)
       and (select count(*) from venta_detalles d where d.venta_id = v.id) = jsonb_array_length(p_detalles)
     order by v.created_at desc limit 1;
    if v_existente.id is not null then
      return jsonb_build_object('venta_id', v_existente.id, 'ya_existia', true, 'numero_venta', v_num,
        'caja_ids', coalesce((select jsonb_agg(m.id order by m.created_at) from movimientos_financieros m
                               where m.auth_user_id = v_uid and m.referencia_tipo = 'venta' and m.referencia_id = v_existente.id and m.tipo_flujo = 'INGRESO'), '[]'::jsonb),
        'avisos', '[]'::jsonb);
    end if;
  end if;

  v_id := public._insertar_fila_jsonb('ventas', (p_venta - 'id' - 'created_at' - 'updated_at' - 'ganancia') || jsonb_build_object('auth_user_id', v_uid));
  select numero_venta into v_real from ventas where id = v_id;

  for it in select * from jsonb_array_elements(p_detalles) loop
    perform public._insertar_fila_jsonb('venta_detalles', (it - 'id' - 'created_at') || jsonb_build_object('auth_user_id', v_uid, 'venta_id', v_id));
  end loop;

  for it in select * from jsonb_array_elements(coalesce(p_stock, '[]'::jsonb)) loop
    v_tipo := it->>'tipo';
    v_cant := (it->>'cantidad')::numeric;
    if v_cant is null or v_cant <= 0 then continue; end if;
    if v_tipo in ('producto', 'componente') then
      -- Vender sin stock: se anota lo que NO se pudo descontar (para no devolverlo de más al anular)
      insert into venta_stock_faltante (auth_user_id, venta_id, producto_id, tipo, cantidad)
      select v_uid, v_id, p.id, 'producto', round(v_cant - greatest(coalesce(p.stock_actual, 0), 0), 3)
        from productos p where p.id = (it->>'producto_id')::uuid and p.auth_user_id = v_uid and p.tipo = 'producto'
         and v_tipo = 'producto' and round(v_cant - greatest(coalesce(p.stock_actual, 0), 0), 3) > 0 for update;
      update productos set stock_actual = greatest(0, coalesce(stock_actual, 0) - v_cant)
       where id = (it->>'producto_id')::uuid and auth_user_id = v_uid and tipo = 'producto';
    elsif v_tipo = 'combo' then
      for ci in select * from combo_items where combo_id = (it->>'combo_id')::uuid and auth_user_id = v_uid loop
        insert into venta_stock_faltante (auth_user_id, venta_id, producto_id, tipo, cantidad)
        select v_uid, v_id, p.id, 'combo', round(ci.cantidad * v_cant - greatest(coalesce(p.stock_actual, 0), 0), 3)
          from productos p where p.id = ci.producto_id and p.auth_user_id = v_uid and p.tipo = 'producto'
           and round(ci.cantidad * v_cant - greatest(coalesce(p.stock_actual, 0), 0), 3) > 0 for update;
        update productos set stock_actual = greatest(0, coalesce(stock_actual, 0) - ci.cantidad * v_cant)
         where id = ci.producto_id and auth_user_id = v_uid and tipo = 'producto';
      end loop;
    elsif v_tipo = 'remoto' then
      begin
        perform public.descontar_stock_remoto((it->>'sucursal_id')::uuid, it->>'nombre', v_cant);
      exception when others then
        v_avisos := v_avisos || ('Stock compartido de ' || coalesce(it->>'nombre', '') || ': ' || sqlerrm);
      end;
    end if;
  end loop;

  for it in select * from jsonb_array_elements(coalesce(p_caja, '[]'::jsonb)) loop
    if coalesce((it->>'monto')::numeric, 0) <= 0 then continue; end if;
    insert into movimientos_financieros (auth_user_id, tipo_flujo, tipo_movimiento, concepto, monto, saldo_anterior, saldo_resultante,
                                         metodo_pago_id, metodo_pago_nombre, banco_id, monto_moneda_banco, referencia_tipo, referencia_id,
                                         observaciones, fecha, estado)
    values (v_uid, 'INGRESO', 'VENTA',
            case when v_al_guardar and v_num is not null then public._offline_numero_en_texto(it->>'concepto', v_num, v_real) else it->>'concepto' end,
            round((it->>'monto')::numeric, 2), 0, 0,
            nullif(it->>'metodo_pago_id', '')::uuid, it->>'metodo_pago_nombre', nullif(it->>'banco_id', '')::uuid,
            nullif(it->>'monto_moneda_banco', '')::numeric, 'venta', v_id,
            nullif(case when v_al_guardar and v_num is not null then public._offline_numero_en_texto(it->>'observaciones', v_num, v_real) else it->>'observaciones' end, ''),
            coalesce(nullif(it->>'fecha', '')::date, (now() at time zone 'America/Managua')::date), 'completado')
    returning id into v_mov;
    v_movs := v_movs || v_mov;
  end loop;
  if array_length(v_movs, 1) > 0 then update ventas set referencia_caja = v_movs[array_length(v_movs, 1)] where id = v_id; end if;

  if p_cliente_total is not null and nullif(p_venta->>'cliente_id', '') is not null then
    update clientes set total_compras = coalesce(total_compras, 0) + p_cliente_total, num_compras = coalesce(num_compras, 0) + 1
     where id = (p_venta->>'cliente_id')::uuid and auth_user_id = v_uid;
  end if;

  if p_fiado is not null and jsonb_typeof(p_fiado) = 'object' then
    perform public._insertar_fila_jsonb('fiados', (p_fiado - 'id') || jsonb_build_object('auth_user_id', v_uid, 'venta_id', v_id));
  end if;

  return jsonb_build_object('venta_id', v_id, 'ya_existia', false, 'numero_venta', v_real, 'caja_ids', to_jsonb(v_movs), 'avisos', to_jsonb(v_avisos));
end $function$;
