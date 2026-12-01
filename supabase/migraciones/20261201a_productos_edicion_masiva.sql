-- =====================================================================
-- Productos · Edición masiva de costos, precios y existencias
-- ---------------------------------------------------------------------
-- Pedido de ALL PLASTIC COMERCIAL: actualizar costos (fijos y por escala),
-- precios (fijos y por escala) y existencias de muchos productos a la vez,
-- sin editarlos uno por uno.
--
-- Candados:
--  * Todo o nada: si un solo producto falla, no se guarda ningún cambio.
--  * Solo productos de la cuenta que inició sesión (auth.uid()).
--  * Sin negativos ni montos absurdos (máx. 1,000,000,000).
--  * Un costo/precio por escala solo se cambia en SU escala (no se convierte
--    un producto de escala en fijo ni al revés: eso sigue en la ficha).
--  * La existencia usa la misma regla que stock_fijar: si alguien vendió
--    mientras se editaba, se aplica la diferencia escrita sobre lo real (la
--    venta no se pierde) y queda un movimiento "ajuste_manual" con motivo.
--  * El costo principal de un producto con escala de costos sigue siendo el
--    primer costo de la escala (igual que la ficha del producto).
--  * Queda registro de lo que había antes (productos_edicion_masiva_log) y
--    se puede deshacer la última edición masiva.
--  * No toca Caja, Ventas ni impuestos. La copia a otras cuentas del grupo
--    (sucursales/bodegas) la siguen haciendo los disparadores de siempre.
-- SOLO AGREGA: una tabla nueva y funciones nuevas.
-- =====================================================================

create table if not exists public.productos_edicion_masiva_log (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid not null references auth.users(id) on delete cascade,
  por           text,
  resumen       jsonb not null default '{}'::jsonb,
  antes         jsonb not null default '[]'::jsonb,
  despues       jsonb not null default '[]'::jsonb,
  deshecha_at   timestamptz,
  deshecha_por  text,
  created_at    timestamptz not null default now()
);
create index if not exists productos_edicion_masiva_log_usuario_idx on public.productos_edicion_masiva_log (auth_user_id, created_at desc);
alter table public.productos_edicion_masiva_log enable row level security;
create policy pem_log_ver on public.productos_edicion_masiva_log for select to authenticated using (auth_user_id = auth.uid());
revoke insert, update, delete on public.productos_edicion_masiva_log from anon, authenticated;

-- Error con datos (se lee en el EXCEPTION de la función pública).
create or replace function public._pem_error(p_motivo text, p_fila integer, p_nombre text)
returns void language plpgsql as $f$
begin
  raise exception using errcode = 'P0001', message = 'PEM:' || jsonb_build_object('motivo', p_motivo, 'fila', p_fila, 'producto', p_nombre)::text;
end $f$;

-- Núcleo: aplica la lista de cambios. Lanza error (y se deshace todo) ante cualquier problema.
create or replace function public._pem_aplicar(p_uid uuid, p_cambios jsonb, p_motivo jsonb, p_por text, p_nota_base text)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  c jsonb; e jsonb; i integer := 0; p record; v numeric; v_esp numeric; v_antes numeric; v_despues numeric;
  v_costo numeric; v_precio numeric; a jsonb; d jsonb; ea jsonb; ed jsonb; v_old numeric;
  n_costo integer := 0; n_precio integer := 0; n_stock integer := 0; n_prod integer := 0; tocado boolean;
  v_razon text := nullif(p_motivo ->> 'razon', ''); v_nota text := left(btrim(coalesce(p_motivo ->> 'nota', '')), 200);
  lista_antes jsonb := '[]'::jsonb; lista_despues jsonb := '[]'::jsonb; vistos uuid[] := '{}';
begin
  if jsonb_typeof(p_cambios) is distinct from 'array' or jsonb_array_length(p_cambios) = 0 then perform public._pem_error('sin_cambios', null, null); end if;
  if jsonb_array_length(p_cambios) > 3000 then perform public._pem_error('muchos', null, null); end if;
  for c in select value from jsonb_array_elements(p_cambios) loop
    i := i + 1; tocado := false; a := '{}'::jsonb; d := '{}'::jsonb;
    if jsonb_typeof(c) is distinct from 'object' then perform public._pem_error('valor', i, null); end if;
    begin
      select * into p from public.productos where id = (c ->> 'id')::uuid and auth_user_id = p_uid for update;
    exception when invalid_text_representation then perform public._pem_error('producto', i, null); end;
    if not found then perform public._pem_error('producto', i, null); end if;
    if p.id = any(vistos) then perform public._pem_error('repetido', i, p.nombre); end if;
    vistos := vistos || p.id;
    a := jsonb_build_object('id', p.id, 'nombre', p.nombre); d := a;

    -- Costo fijo
    if c ? 'costo' and c ->> 'costo' is not null then
      begin v := round((c ->> 'costo')::numeric, 4); exception when others then perform public._pem_error('valor', i, p.nombre); end;
      if v < 0 or v > 1000000000 then perform public._pem_error('valor', i, p.nombre); end if;
      if coalesce(p.tipo_costo, 'fijo') = 'escala' then perform public._pem_error('costo_es_escala', i, p.nombre); end if;
      if v is distinct from coalesce(p.costo, 0) then
        update public.productos set costo = v where id = p.id;
        a := a || jsonb_build_object('costo', coalesce(p.costo, 0)); d := d || jsonb_build_object('costo', v);
        n_costo := n_costo + 1; tocado := true;
      end if;
    end if;

    -- Precio fijo
    if c ? 'precio' and c ->> 'precio' is not null then
      begin v := round((c ->> 'precio')::numeric, 4); exception when others then perform public._pem_error('valor', i, p.nombre); end;
      if v < 0 or v > 1000000000 then perform public._pem_error('valor', i, p.nombre); end if;
      if coalesce(p.tipo_precio, 'fijo') = 'escala' then perform public._pem_error('precio_es_escala', i, p.nombre); end if;
      if v is distinct from coalesce(p.precio, 0) then
        update public.productos set precio = v where id = p.id;
        a := a || jsonb_build_object('precio', coalesce(p.precio, 0)); d := d || jsonb_build_object('precio', v);
        n_precio := n_precio + 1; tocado := true;
      end if;
    end if;

    -- Escala de precios (solo los niveles existentes del producto)
    if jsonb_typeof(c -> 'escalas_precio') = 'array' and jsonb_array_length(c -> 'escalas_precio') > 0 then
      if coalesce(p.tipo_precio, 'fijo') <> 'escala' then perform public._pem_error('no_es_escala', i, p.nombre); end if;
      ea := '[]'::jsonb; ed := '[]'::jsonb;
      for e in select value from jsonb_array_elements(c -> 'escalas_precio') loop
        begin v := round((e ->> 'precio')::numeric, 4); exception when others then perform public._pem_error('valor', i, p.nombre); end;
        if v is null or v < 0 or v > 1000000000 then perform public._pem_error('valor', i, p.nombre); end if;
        begin
          select precio into v_old from public.precios_escala where id = (e ->> 'id')::uuid and producto_id = p.id and auth_user_id = p_uid for update;
        exception when invalid_text_representation then perform public._pem_error('escala', i, p.nombre); end;
        if not found then perform public._pem_error('escala', i, p.nombre); end if;
        if v is distinct from v_old then
          update public.precios_escala set precio = v where id = (e ->> 'id')::uuid;
          ea := ea || jsonb_build_array(jsonb_build_object('id', e ->> 'id', 'precio', v_old)); ed := ed || jsonb_build_array(jsonb_build_object('id', e ->> 'id', 'precio', v));
        end if;
      end loop;
      if jsonb_array_length(ed) > 0 then a := a || jsonb_build_object('escalas_precio', ea); d := d || jsonb_build_object('escalas_precio', ed); n_precio := n_precio + 1; tocado := true; end if;
    end if;

    -- Escala de costos (el costo principal = primer costo de la escala, como en la ficha)
    if jsonb_typeof(c -> 'escalas_costo') = 'array' and jsonb_array_length(c -> 'escalas_costo') > 0 then
      if coalesce(p.tipo_costo, 'fijo') <> 'escala' then perform public._pem_error('no_es_escala', i, p.nombre); end if;
      ea := '[]'::jsonb; ed := '[]'::jsonb;
      for e in select value from jsonb_array_elements(c -> 'escalas_costo') loop
        begin v := round((e ->> 'costo')::numeric, 4); exception when others then perform public._pem_error('valor', i, p.nombre); end;
        if v is null or v < 0 or v > 1000000000 then perform public._pem_error('valor', i, p.nombre); end if;
        begin
          select costo into v_old from public.costos_escala where id = (e ->> 'id')::uuid and producto_id = p.id and auth_user_id = p_uid for update;
        exception when invalid_text_representation then perform public._pem_error('escala', i, p.nombre); end;
        if not found then perform public._pem_error('escala', i, p.nombre); end if;
        if v is distinct from v_old then
          update public.costos_escala set costo = v where id = (e ->> 'id')::uuid;
          ea := ea || jsonb_build_array(jsonb_build_object('id', e ->> 'id', 'costo', v_old)); ed := ed || jsonb_build_array(jsonb_build_object('id', e ->> 'id', 'costo', v));
        end if;
      end loop;
      if jsonb_array_length(ed) > 0 then
        select costo into v_costo from public.costos_escala where producto_id = p.id order by orden, id limit 1;
        if v_costo is distinct from coalesce(p.costo, 0) then
          update public.productos set costo = coalesce(v_costo, 0) where id = p.id;
          a := a || jsonb_build_object('costo', coalesce(p.costo, 0)); d := d || jsonb_build_object('costo', coalesce(v_costo, 0));
        end if;
        a := a || jsonb_build_object('escalas_costo', ea); d := d || jsonb_build_object('escalas_costo', ed); n_costo := n_costo + 1; tocado := true;
      end if;
    end if;

    -- Existencia (misma regla que stock_fijar + movimiento con motivo)
    if c ? 'stock' and c ->> 'stock' is not null then
      if p.tipo is distinct from 'producto' then perform public._pem_error('no_es_producto', i, p.nombre); end if;
      begin v := round((c ->> 'stock')::numeric, 3); v_esp := nullif(c ->> 'stock_esperado', '')::numeric; exception when others then perform public._pem_error('valor', i, p.nombre); end;
      if v < 0 or v > 1000000000 then perform public._pem_error('valor', i, p.nombre); end if;
      v_antes := coalesce(p.stock_actual, 0);
      v_despues := case when v_esp is not null and abs(v_antes - v_esp) > 0.0005 then greatest(0, round(v_antes + (v - v_esp), 3)) else v end;
      if v_despues is distinct from v_antes then
        if v_razon is null or v_razon not in ('inventario_inicial','conteo_fisico','devolucion_cliente','traslado_recibido','error_anterior','otro','dano','vencimiento','robo','uso_interno')
        then perform public._pem_error('motivo', i, p.nombre); end if;
        if v_razon = 'otro' and v_nota = '' then perform public._pem_error('motivo_nota', i, p.nombre); end if;
        select costo into v_costo from public.productos where id = p.id;
        update public.productos set stock_actual = v_despues where id = p.id;
        insert into public.movimientos_inventario (auth_user_id, producto_id, tipo, razon, cantidad, stock_antes, stock_despues, nota, costo_unitario, costo_total, descuenta_caja)
        values (p_uid, p.id, 'ajuste_manual', v_razon, round(v_despues - v_antes, 3), v_antes, v_despues,
                left(coalesce(p_nota_base, 'Edición masiva') || case when v_nota <> '' then ' · ' || v_nota else '' end, 300),
                v_costo, round(abs(v_despues - v_antes) * coalesce(v_costo, 0), 2), false);
        a := a || jsonb_build_object('stock', v_antes); d := d || jsonb_build_object('stock', v_despues);
        n_stock := n_stock + 1; tocado := true;
      end if;
    end if;

    if tocado then
      n_prod := n_prod + 1; lista_antes := lista_antes || jsonb_build_array(a); lista_despues := lista_despues || jsonb_build_array(d);
    end if;
  end loop;
  return jsonb_build_object('productos', n_prod, 'costos', n_costo, 'precios', n_precio, 'stock', n_stock, 'antes', lista_antes, 'despues', lista_despues);
end $f$;

-- Pública: guardar una edición masiva.
create or replace function public.productos_edicion_masiva(p_cambios jsonb, p_motivo jsonb default null, p_por text default null, p_por_tipo text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare v_uid uuid := auth.uid(); r jsonb; v_id uuid; v_err jsonb;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'motivo', 'sesion'); end if;
  begin
    r := public._pem_aplicar(v_uid, p_cambios, p_motivo, left(coalesce(nullif(btrim(p_por), ''), 'Admin'), 120), 'Edición masiva');
  exception when others then
    if sqlerrm like 'PEM:%' then v_err := substr(sqlerrm, 5)::jsonb; return jsonb_build_object('ok', false) || v_err; end if;
    raise;
  end;
  if (r ->> 'productos')::int = 0 then return jsonb_build_object('ok', true, 'productos', 0, 'costos', 0, 'precios', 0, 'stock', 0); end if;
  insert into public.productos_edicion_masiva_log (auth_user_id, por, resumen, antes, despues, created_at)
  values (v_uid, left(coalesce(nullif(btrim(p_por), ''), 'Admin'), 120),
          jsonb_build_object('productos', r -> 'productos', 'costos', r -> 'costos', 'precios', r -> 'precios', 'stock', r -> 'stock', 'motivo', p_motivo),
          r -> 'antes', r -> 'despues', clock_timestamp())
  returning id into v_id;
  insert into public.auditoria_log (auth_user_id, perfil_nombre, perfil_tipo, modulo, tabla, accion, resumen)
  values (v_uid, left(coalesce(nullif(btrim(p_por), ''), 'Admin'), 120), case when p_por_tipo = 'restringido' then 'restringido' else 'admin' end, 'productos.html', 'productos', 'UPDATE',
          'Edición masiva: ' || (r ->> 'productos') || ' productos (costos ' || (r ->> 'costos') || ', precios ' || (r ->> 'precios') || ', existencias ' || (r ->> 'stock') || ')');
  return jsonb_build_object('ok', true, 'id', v_id, 'productos', r -> 'productos', 'costos', r -> 'costos', 'precios', r -> 'precios', 'stock', r -> 'stock');
end $f$;

-- Pública: deshacer la ÚLTIMA edición masiva (vuelve costos, precios y existencias a como estaban;
-- si después se vendió, la existencia respeta esas ventas).
create or replace function public.productos_edicion_masiva_deshacer(p_id uuid, p_por text default null, p_por_tipo text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare v_uid uuid := auth.uid(); l record; v_ult uuid; cambios jsonb := '[]'::jsonb; a jsonb; dd jsonb; c jsonb; r jsonb; v_err jsonb;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'motivo', 'sesion'); end if;
  select * into l from public.productos_edicion_masiva_log where id = p_id and auth_user_id = v_uid for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if l.deshecha_at is not null then return jsonb_build_object('ok', false, 'motivo', 'ya_deshecha'); end if;
  select id into v_ult from public.productos_edicion_masiva_log where auth_user_id = v_uid and deshecha_at is null order by created_at desc limit 1;
  if v_ult is distinct from p_id then return jsonb_build_object('ok', false, 'motivo', 'no_es_la_ultima'); end if;
  for a in select value from jsonb_array_elements(l.antes) loop
    select value into dd from jsonb_array_elements(l.despues) where value ->> 'id' = a ->> 'id';
    c := jsonb_build_object('id', a ->> 'id');
    if a ? 'escalas_costo' then c := c || jsonb_build_object('escalas_costo', a -> 'escalas_costo');
    elsif a ? 'costo' then c := c || jsonb_build_object('costo', a -> 'costo'); end if;
    if a ? 'precio' then c := c || jsonb_build_object('precio', a -> 'precio'); end if;
    if a ? 'escalas_precio' then c := c || jsonb_build_object('escalas_precio', a -> 'escalas_precio'); end if;
    if a ? 'stock' then c := c || jsonb_build_object('stock', a -> 'stock', 'stock_esperado', dd -> 'stock'); end if;
    cambios := cambios || jsonb_build_array(c);
  end loop;
  begin
    r := public._pem_aplicar(v_uid, cambios, jsonb_build_object('razon', 'error_anterior', 'nota', 'Deshacer edición masiva'), p_por, 'Edición masiva deshecha');
  exception when others then
    if sqlerrm like 'PEM:%' then v_err := substr(sqlerrm, 5)::jsonb; return jsonb_build_object('ok', false) || v_err; end if;
    raise;
  end;
  update public.productos_edicion_masiva_log set deshecha_at = now(), deshecha_por = left(coalesce(nullif(btrim(p_por), ''), 'Admin'), 120) where id = p_id;
  insert into public.auditoria_log (auth_user_id, perfil_nombre, perfil_tipo, modulo, tabla, accion, resumen)
  values (v_uid, left(coalesce(nullif(btrim(p_por), ''), 'Admin'), 120), case when p_por_tipo = 'restringido' then 'restringido' else 'admin' end, 'productos.html', 'productos', 'UPDATE',
          'Edición masiva deshecha: ' || (r ->> 'productos') || ' productos vueltos a como estaban');
  return jsonb_build_object('ok', true, 'productos', r -> 'productos');
end $f$;

revoke all on function public._pem_error(text, integer, text) from public, anon, authenticated;
revoke all on function public._pem_aplicar(uuid, jsonb, jsonb, text, text) from public, anon, authenticated;
revoke all on function public.productos_edicion_masiva(jsonb, jsonb, text, text) from public, anon;
grant execute on function public.productos_edicion_masiva(jsonb, jsonb, text, text) to authenticated;
revoke all on function public.productos_edicion_masiva_deshacer(uuid, text, text) from public, anon;
grant execute on function public.productos_edicion_masiva_deshacer(uuid, text, text) to authenticated;
