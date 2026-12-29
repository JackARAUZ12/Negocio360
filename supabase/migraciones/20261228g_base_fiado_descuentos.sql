-- =====================================================================
-- NEGOCIO360 BASE (plan US$5) · Fiado, descuentos y resumen de caja (28-dic-2026)
-- SOLO AGREGA funciones nuevas para cuentas del plan Base. Usa las MISMAS tablas
-- del sistema completo (ventas, fiados, fiado_pagos, clientes, movimientos_financieros),
-- con el mismo formato, así todo queda conectado y los reportes cuadran.
-- No cambia ninguna función ni tabla del sistema completo.
-- =====================================================================

-- 1) Registrar venta del plan Base (normal, con descuento o FIADA), validada en el servidor.
--    - Un reintento (misma clave) devuelve la venta ya guardada: nunca duplica.
--    - El total tiene que cuadrar con los productos y, si no es fiado, con lo cobrado.
--    - Fiado: el servidor arma el fiado (no se confía en el navegador) y revisa el límite de crédito.
create or replace function public.basico_registrar_venta(p_venta jsonb, p_detalles jsonb, p_stock jsonb, p_caja jsonb, p_cliente_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_clave uuid; v_total numeric; v_lineas numeric; v_cobro numeric; c record; v_deuda numeric; v_fiado jsonb; v_desc text;
  v_hoy date := (now() at time zone 'America/Managua')::date;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  v_clave := nullif(p_venta->>'clave_guardado', '')::uuid;
  if v_clave is null then raise exception 'La venta no tiene clave de guardado'; end if;
  if jsonb_typeof(p_detalles) <> 'array' or jsonb_array_length(p_detalles) = 0 then raise exception 'La venta no tiene productos' using errcode = 'P0001'; end if;
  -- Reintento por corte de internet: se devuelve lo ya guardado, sin volver a validar ni a cobrar.
  if exists (select 1 from ventas where auth_user_id = v_uid and clave_guardado = v_clave) then
    return public.venta_registrar_atomica(p_venta, p_detalles, p_stock, p_caja, null, null);
  end if;
  v_total := round(coalesce((p_venta->>'total')::numeric, 0), 2);
  if v_total < 0 then raise exception 'El total no puede ser negativo.' using errcode = 'P0001'; end if;
  select round(coalesce(sum((d->>'subtotal')::numeric), 0), 2) into v_lineas from jsonb_array_elements(p_detalles) d;
  if abs(v_total - v_lineas) > 0.05 then raise exception 'El total (%) no cuadra con los productos (%). Intenta de nuevo.', v_total, v_lineas using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements(p_detalles) d where coalesce((d->>'precio')::numeric, 0) < 0 or coalesce((d->>'cantidad')::numeric, 0) <= 0 or coalesce((d->>'descuento')::numeric, 0) < 0) then
    raise exception 'Hay un precio, cantidad o descuento no válido.' using errcode = 'P0001';
  end if;

  if p_cliente_id is null then
    select round(coalesce(sum((x->>'monto')::numeric), 0), 2) into v_cobro from jsonb_array_elements(coalesce(p_caja, '[]'::jsonb)) x;
    if abs(v_total - v_cobro) > 0.05 then raise exception 'Lo cobrado (%) no cuadra con el total (%).', v_cobro, v_total using errcode = 'P0001'; end if;
    return public.venta_registrar_atomica(p_venta, p_detalles, p_stock, p_caja, null, null);
  end if;

  -- FIADO
  perform pg_advisory_xact_lock(hashtext('n360b_fiado:' || v_uid::text));
  select id, btrim(coalesce(nombre, '') || ' ' || coalesce(apellido, '')) nom, coalesce(limite_credito, 0) lim into c
    from clientes where id = p_cliente_id and auth_user_id = v_uid and coalesce(activo, true);
  if c.id is null then raise exception 'El cliente no existe o fue desactivado.' using errcode = 'P0001'; end if;
  if v_total <= 0 then raise exception 'Una venta fiada debe tener un total mayor que cero.' using errcode = 'P0001'; end if;
  select coalesce(sum(saldo), 0) into v_deuda from fiados where auth_user_id = v_uid and cliente_id = c.id and estado = 'pendiente';
  if c.lim > 0 and v_deuda + v_total > c.lim + 0.004 then
    raise exception 'No se puede fiar a %: debe % y con esta venta llegaría a %, pero su límite es %.', c.nom,
      to_char(v_deuda, 'FM999G999G990D00'), to_char(v_deuda + v_total, 'FM999G999G990D00'), to_char(c.lim, 'FM999G999G990D00') using errcode = 'P0001';
  end if;
  select left(string_agg(trim(to_char((d->>'cantidad')::numeric, 'FM999G990D###'), '.') || ' ' || (d->>'producto_nombre'), ', '), 200) into v_desc from jsonb_array_elements(p_detalles) d;
  v_fiado := jsonb_build_object('cliente_id', c.id, 'cliente_nombre', c.nom, 'tipo', 'productos', 'descripcion', v_desc,
    'monto_total', v_total, 'monto_pagado', 0, 'saldo', v_total, 'estado', 'pendiente',
    'fecha', coalesce(nullif(p_venta->>'fecha', '')::date, v_hoy), 'creado_por_nombre', left(p_venta->>'creado_por_nombre', 80));
  return public.venta_registrar_atomica(
    p_venta || jsonb_build_object('cliente_id', c.id, 'cliente_nombre', c.nom, 'metodo_pago', 'fiado', 'estado_pago', 'credito', 'categoria', 'fiado',
                                  'metodo_pago_id', null, 'metodo_pago_nombre', 'Fiado'),
    p_detalles, p_stock, '[]'::jsonb, v_total, v_fiado);
end $$;
revoke all on function public.basico_registrar_venta(jsonb, jsonb, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.basico_registrar_venta(jsonb, jsonb, jsonb, jsonb, uuid) to authenticated;

-- 2) Abono de fiado en UNA sola operación: entra a Caja, se aplica a los fiados del más
--    antiguo al más nuevo y queda en fiado_pagos. Con clave: un doble clic o un reintento no duplica.
create or replace function public.basico_fiado_abonar(p_clave uuid, p_cliente_id uuid, p_monto numeric, p_metodo_id uuid default null,
  p_metodo_nombre text default 'Efectivo', p_quien text default null, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_prev jsonb; c record; v_deuda numeric; v_rest numeric; f record; v_apl numeric; v_nuevo numeric;
  v_pagos jsonb := '[]'::jsonb; v_met text; v_res jsonb; v_hoy date := (now() at time zone 'America/Managua')::date;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  perform pg_advisory_xact_lock(hashtext('n360b_fiado:' || v_uid::text));
  v_prev := public._basico_ya_hecho(v_uid, p_clave); if v_prev is not null then return v_prev; end if;
  select id, btrim(coalesce(nombre, '') || ' ' || coalesce(apellido, '')) nom into c from clientes where id = p_cliente_id and auth_user_id = v_uid;
  if c.id is null then raise exception 'El cliente no existe.' using errcode = 'P0001'; end if;
  v_met := left(coalesce(nullif(btrim(p_metodo_nombre), ''), 'Efectivo'), 60);
  if p_metodo_id is not null and not exists (select 1 from metodos_pago where id = p_metodo_id and auth_user_id = v_uid) then
    raise exception 'Forma de pago no válida.' using errcode = 'P0001';
  end if;
  if public._basico_es_efectivo(v_met) and not exists (select 1 from basico_cajas where auth_user_id = v_uid and estado = 'abierta') then
    raise exception 'Abre la caja para recibir abonos en efectivo.' using errcode = 'P0001';
  end if;
  select coalesce(sum(saldo), 0) into v_deuda from fiados where auth_user_id = v_uid and cliente_id = c.id and estado = 'pendiente';
  if v_deuda <= 0.004 then raise exception '% no tiene saldo pendiente.', c.nom using errcode = 'P0001'; end if;
  p_monto := round(coalesce(p_monto, 0), 2);
  if p_monto <= 0 or p_monto > 100000000 then raise exception 'Escribe un monto válido.' using errcode = 'P0001'; end if;
  if p_monto > v_deuda + 0.004 then
    raise exception 'El abono (%) es mayor que lo que debe (%).', to_char(p_monto, 'FM999G999G990D00'), to_char(v_deuda, 'FM999G999G990D00') using errcode = 'P0001';
  end if;
  v_rest := p_monto;
  for f in select * from fiados where auth_user_id = v_uid and cliente_id = c.id and estado = 'pendiente' and saldo > 0
           order by fecha, created_at, id for update loop
    exit when v_rest <= 0.004;
    v_apl := round(least(v_rest, f.saldo), 2);
    v_nuevo := round(f.saldo - v_apl, 2); if v_nuevo <= 0.004 then v_nuevo := 0; end if;
    insert into movimientos_financieros (auth_user_id, tipo_flujo, tipo_movimiento, concepto, monto, saldo_anterior, saldo_resultante,
                                         metodo_pago_id, metodo_pago_nombre, banco_id, referencia_tipo, referencia_id, observaciones, fecha, estado)
    values (v_uid, 'INGRESO', 'COBRO', left('Fiado cobrado — ' || c.nom, 200), v_apl, 0, 0, p_metodo_id, v_met, null, 'fiado', f.id,
            left(nullif(btrim(coalesce(p_nota, '')), ''), 200), v_hoy, 'completado');
    insert into fiado_pagos (auth_user_id, fiado_id, monto, metodo_pago_id, metodo_pago_nombre, saldo_anterior, saldo_nuevo)
    values (v_uid, f.id, v_apl, p_metodo_id, v_met, f.saldo, v_nuevo);
    update fiados set monto_pagado = round(coalesce(monto_pagado, 0) + v_apl, 2), saldo = v_nuevo,
           estado = case when v_nuevo = 0 then 'pagado' else 'pendiente' end,
           pagado_at = case when v_nuevo = 0 then now() else null end, updated_at = now()
     where id = f.id;
    v_pagos := v_pagos || jsonb_build_object('fiado_id', f.id, 'monto', v_apl, 'saldo', v_nuevo);
    v_rest := round(v_rest - v_apl, 2);
  end loop;
  v_res := jsonb_build_object('ok', true, 'cliente', c.nom, 'abonado', p_monto, 'deuda_antes', round(v_deuda, 2),
                              'deuda_ahora', round(v_deuda - p_monto, 2), 'metodo', v_met, 'pagos', v_pagos, 'fecha', now(), 'quien', left(p_quien, 80));
  insert into basico_operaciones (auth_user_id, clave, tipo, resultado) values (v_uid, p_clave, 'fiado_abonar', v_res);
  return v_res;
end $$;
revoke all on function public.basico_fiado_abonar(uuid, uuid, numeric, uuid, text, text, text) from public, anon;
grant execute on function public.basico_fiado_abonar(uuid, uuid, numeric, uuid, text, text, text) to authenticated;

-- 3) Lista de clientes con su deuda (sin límite de filas en el navegador)
create or replace function public.basico_fiado_clientes()
returns table(id uuid, nombre text, telefono text, whatsapp text, limite_credito numeric, notas text, activo boolean,
              deuda numeric, fiados_pendientes integer, debe_desde date, ultimo_abono timestamptz, ultimo_fiado date)
language sql stable security definer set search_path = public as $$
  select c.id, btrim(coalesce(c.nombre, '') || ' ' || coalesce(c.apellido, '')), c.telefono, c.whatsapp, coalesce(c.limite_credito, 0), c.notas, coalesce(c.activo, true),
         coalesce(f.deuda, 0), coalesce(f.n, 0), f.desde, p.ultimo, f.ultimo
    from clientes c
    left join lateral (select round(sum(x.saldo) filter (where x.estado = 'pendiente'), 2) deuda, (count(*) filter (where x.estado = 'pendiente'))::int n,
                              min(x.fecha) filter (where x.estado = 'pendiente') desde, max(x.fecha) ultimo
                         from fiados x where x.auth_user_id = c.auth_user_id and x.cliente_id = c.id and x.estado <> 'eliminado') f on true
    left join lateral (select max(fp.created_at) ultimo from fiado_pagos fp join fiados x on x.id = fp.fiado_id
                        where fp.auth_user_id = c.auth_user_id and x.cliente_id = c.id) p on true
   where c.auth_user_id = auth.uid()
   order by coalesce(f.deuda, 0) desc, 2;
$$;
revoke all on function public.basico_fiado_clientes() from public, anon;
grant execute on function public.basico_fiado_clientes() to authenticated;

-- 4) Estado de cuenta de un cliente: lo que se le fió y lo que abonó, en orden
create or replace function public.basico_fiado_estado_cuenta(p_cliente_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'cargos', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'fecha', f.fecha, 'creado', f.created_at, 'monto', f.monto_total, 'saldo', f.saldo, 'estado', f.estado,
                                                          'descripcion', f.descripcion, 'venta', v.numero_venta, 'venta_id', f.venta_id, 'quien', f.creado_por_nombre) order by f.created_at)
                         from fiados f left join ventas v on v.id = f.venta_id
                        where f.auth_user_id = auth.uid() and f.cliente_id = p_cliente_id and f.estado <> 'eliminado'), '[]'::jsonb),
    'abonos', coalesce((select jsonb_agg(jsonb_build_object('id', fp.id, 'fecha', fp.created_at, 'monto', fp.monto, 'metodo', fp.metodo_pago_nombre, 'fiado_id', fp.fiado_id) order by fp.created_at)
                         from fiado_pagos fp join fiados f on f.id = fp.fiado_id
                        where fp.auth_user_id = auth.uid() and f.cliente_id = p_cliente_id), '[]'::jsonb));
$$;
revoke all on function public.basico_fiado_estado_cuenta(uuid) from public, anon;
grant execute on function public.basico_fiado_estado_cuenta(uuid) to authenticated;

-- 5) Resumen de caja: los abonos de fiado se muestran aparte (antes contaban como "entradas").
--    El efectivo esperado NO cambia: es la misma suma de siempre.
create or replace function public._basico_resumen_caja(p_uid uuid, p_desde timestamptz, p_hasta timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  with m as (
    select tipo_flujo, tipo_movimiento, referencia_tipo, monto, public._basico_es_efectivo(metodo_pago_nombre) ef,
           coalesce(nullif(btrim(metodo_pago_nombre), ''), 'Efectivo') metodo
      from public.movimientos_financieros
     where auth_user_id = p_uid and estado = 'completado' and banco_id is null
       and created_at >= p_desde and (p_hasta is null or created_at <= p_hasta)
  )
  select jsonb_build_object(
    'ventas_efectivo', round(coalesce(sum(monto) filter (where tipo_flujo = 'INGRESO' and tipo_movimiento = 'VENTA' and ef), 0), 2),
    'ventas_total',    round(coalesce(sum(monto) filter (where tipo_flujo = 'INGRESO' and tipo_movimiento = 'VENTA'), 0), 2),
    'ventas_n',        count(*) filter (where tipo_flujo = 'INGRESO' and tipo_movimiento = 'VENTA'),
    'abonos_efectivo', round(coalesce(sum(monto) filter (where tipo_flujo = 'INGRESO' and referencia_tipo = 'fiado' and ef), 0), 2),
    'abonos_total',    round(coalesce(sum(monto) filter (where tipo_flujo = 'INGRESO' and referencia_tipo = 'fiado'), 0), 2),
    'entradas',        round(coalesce(sum(monto) filter (where tipo_flujo = 'INGRESO' and tipo_movimiento <> 'VENTA' and coalesce(referencia_tipo, '') <> 'fiado' and ef), 0), 2),
    'salidas',         round(coalesce(sum(monto) filter (where tipo_flujo = 'EGRESO' and ef and coalesce(referencia_tipo, '') <> 'venta'), 0), 2),
    'anulaciones',     round(coalesce(sum(monto) filter (where tipo_flujo = 'EGRESO' and ef and referencia_tipo = 'venta'), 0), 2),
    'efectivo_neto',   round(coalesce(sum(case when tipo_flujo = 'INGRESO' then monto else -monto end) filter (where ef), 0), 2),
    'por_metodo', coalesce((select jsonb_agg(jsonb_build_object('metodo', x.metodo, 'total', x.t, 'n', x.n) order by x.t desc)
                             from (select metodo, round(sum(monto), 2) t, count(*) n from m
                                    where tipo_flujo = 'INGRESO' and (tipo_movimiento = 'VENTA' or referencia_tipo = 'fiado') group by metodo) x), '[]'::jsonb)
  ) into v from m;
  return v;
end $$;
