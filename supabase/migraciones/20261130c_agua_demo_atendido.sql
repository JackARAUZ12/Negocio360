-- Demo "Agua Pozo Las Brisas" (30-nov-2026): se le agrega lo nuevo. SOLO toca la cuenta demo.
-- · Logo del negocio (sale en el ticket y la factura)
-- · "¿Quién atendió?" encendido, con 2 vendedores (Carlos Ruiz y María López) además del usuario Oficina
-- · Cobros de HOY atendidos por distintas personas (para ver la Auditoría por persona) y 1 factura anulada
-- Todo con las funciones del sistema (venta normal: Caja, IVA y reportes cuadran; la anulación revierte sola).

create or replace function public._agua_demo_pagar2(u uuid, p_ab uuid, p_cargos uuid[], p_monto numeric, p_fecha date, p_hora time,
                                                    p_metodo text, p_bco uuid, p_atendido text, p_vendedor uuid)
returns uuid language plpgsql security definer set search_path = public, extensions as $f$
declare res jsonb; v jsonb; mp record; v_num text; v_base numeric; v_iva numeric; v_prod uuid; v_venta uuid; v_det jsonb; v_ant numeric;
  v_ts timestamptz := (p_fecha + p_hora) at time zone 'America/Managua';
begin
  res := public.agua_preparar_cobro(p_ab, p_cargos, p_monto, 0, 'Oficina');
  v_base := (res->>'base')::numeric; v_iva := (res->>'iva')::numeric;
  select id into v_prod from public.productos where auth_user_id = u and nombre = 'Servicio de agua' and tipo = 'servicio' limit 1;
  select * into mp from public.metodos_pago where auth_user_id = u and nombre = p_metodo;
  v_num := public.generar_numero_venta(u);
  v_det := jsonb_build_object('producto_id', v_prod, 'producto_nombre', left(res->>'concepto', 240), 'producto_sku', null, 'tipo_item', 'servicio',
             'cantidad', 1, 'precio', v_base, 'costo', 0, 'descuento', 0, 'subtotal', v_base, 'ganancia', v_base);
  if v_iva > 0 then v_det := v_det || jsonb_build_object('iva_tarifa', (res->>'iva_pct')::numeric, 'iva_monto', v_iva); end if;
  v := public.venta_registrar_atomica(
    jsonb_build_object('numero_venta', v_num, 'cliente_id', (res->>'cliente_id')::uuid, 'cliente_nombre',
        (select trim(nombre || ' ' || coalesce(apellido, '')) from public.agua_abonados where id = p_ab), 'fecha', v_ts,
      'subtotal', v_base, 'descuento', 0, 'impuesto', v_iva, 'total', p_monto, 'costo_total', 0,
      'metodo_pago_id', mp.id, 'metodo_pago_nombre', mp.nombre, 'creado_por_nombre', 'Oficina', 'estado', 'completada',
      'observaciones', 'Abonado ' || (res->>'codigo'), 'iva_activo', v_iva > 0, 'iva_porcentaje', case when v_iva > 0 then (res->>'iva_pct')::numeric else 0 end,
      'atendido_por', p_atendido, 'vendedor_id', p_vendedor),
    jsonb_build_array(v_det), '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('concepto', 'Venta ' || v_num || case when v_iva > 0 then ' (neto de IVA)' else '' end,
      'monto', round(p_monto - v_iva, 2), 'metodo_pago_id', mp.id, 'metodo_pago_nombre', mp.nombre,
      'banco_id', case when mp.nombre = 'Transferencia' then p_bco end,
      'monto_moneda_banco', case when mp.nombre = 'Transferencia' then round(p_monto - v_iva, 2) end, 'fecha', p_fecha)),
    p_monto, null);
  v_venta := (v->>'venta_id')::uuid;
  if v_venta is null then raise exception 'Demo agua: la venta no se guardó: %', v; end if;
  if v_iva > 0 then
    select coalesce((select saldo_resultante from public.movimientos_impuestos where auth_user_id = u order by created_at desc limit 1), 0) into v_ant;
    insert into public.movimientos_impuestos(auth_user_id, tipo_movimiento, concepto, monto, saldo_anterior, saldo_resultante, referencia_venta_id, fecha)
    values (u, 'IVA_VENTA', 'IVA de venta ' || v_num, v_iva, v_ant, v_ant + v_iva, v_venta, p_fecha);
  end if;
  v := public.agua_confirmar_cobro((res->>'cobro_id')::uuid, v_venta);
  if not coalesce((v->>'ok')::boolean, false) then raise exception 'Demo agua: el pago no se aplicó: %', v; end if;
  update public.agua_cobros set created_at = v_ts, aplicado_en = v_ts where id = (res->>'cobro_id')::uuid;
  update public.agua_eventos set created_at = v_ts where auth_user_id = u and data->>'cobro_id' = res->>'cobro_id';
  return v_venta;
end $f$;
revoke all on function public._agua_demo_pagar2(uuid, uuid, uuid[], numeric, date, time, text, uuid, text, uuid) from public, anon, authenticated;

create or replace function public._agua_demo_actualizar_atendido() returns jsonb
language plpgsql security definer set search_path = public, extensions as $f$
declare u uuid := (select id from auth.users where email = 'demo-agua@negocio360oficial.com');
  bco uuid; r jsonb; vc uuid; vm uuid; x record; ab uuid; ids uuid[]; v uuid; v_anular uuid; hoy date := (now() at time zone 'America/Managua')::date; n int := 0;
begin
  if u is null then raise exception 'No existe la demo de Agua'; end if;
  if exists (select 1 from vendedores where auth_user_id = u) then raise exception 'La demo de Agua ya tiene esta actualización'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  update configuracion_empresa set comprobante_atendido = true, usa_vendedores = true,
         logo_principal_url = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMgAAADIBAMAAABfdrOtAAAAMFBMVEUAAAANdLgLS2/9/v4LcrYKTG0Nc7cNdLcLSW0LSW0PecELeM0EOnJXns2bxeIAAP9eD2E6AAAAEHRSTlMA/viqGRmkXKRa/goI3cQB7K7hEQAACVFJREFUeNrtm2tsU+cZx3+xzznGTWCxilaVqRVL0bYQoVrLGgiU9dBGkUBFcteGkYUOV2XNSkTliTbeiqpOmqYSVGkeG11xQTIrl65ZpzOVgsroZAlRLsPbaQstFbCm+zDBVK3WGrB8w/tgh9ixc+4HaVreD8m5+u//8zzv8z6X1zAzXB1C5CaASF+5CSArDtwEaT0WkM2+4zH7glfxz3edSW8gMNd1Jh2w3W0izYFAIBBxmUkhBoybfKnJrAGrgHTFXSbzAXKKSYs0OUs+AfA3n3TVp+wJBAKmjdikuIYiVt4y97iQLv/Pyy6CeCsaN+lZzCn+gX9WZsvFa+4x+daN12TXQITfTBzlg66BVMl23DWQpVXacQ2kffJwo+wSiFC9ugdd8sK9f6nWz2fuMOmoPtnujrgmfErFi8mugHhrP3aBKzr5Y7jW619xg0my9rSUdsFBCh/Vnl9Pn3SeiSc25cKoCzpZoU5diq84zkSoW6dysuMg3rowyPjyaFhc1+pzH8OexbB1XVPrJXjPmLPiak7UXzO8PBoFKTS6OO6wuL59ucHFS1edZdLQkowG3l4zgXadERsMvD0WfQoAmb2OimsoYusrWlgUq4xYdhDEO42GDXoWYyCvT3M9c9hBkFPT3SjJjoFMBtrWPIvH5mQadwxkqUZa5BhI+/S3DAXeHrOB9tQRdGhllJq19PWZI0yEAa27RdkRJjUZQwOeVxxg4jurfT8XcQBkY0bngS774vLdoveEvzdhl8lG3e+Z6bXLRJ+IASoe20Qg0yvbYiLMNuJ2/GtidkBWqIbWG525oi0uod1YpKCTRWiDeBcbA/EvsAGy0WAtO3O/dZ0YUzsA62NWmXhihkFGLYtrmfHK/4tWQQTDSaHOMuyxEDeajiW9Bgq0hjIxrSKux2h9S29styiutBkQrfqXBohgrksStARiYpbozBRB462wKZCsJSbmiGhp3mMpAm6oecXCPGn+yBwIY2PmmWRNYmjM+elBvCZ1kjloYT3RjOXNxffTM1k29cKZtNWkz3g19T9rlqexNqYH6Z6CEeTqvZofVbIAUhvMl4LAtaQWSF4xD1IrmznlcEGTSsyuTt6qgnJOJ81KA0d+Ne0sSLZeJYBWaOwP2hTXRJSn5f0zdufJF7pm6kB50DuFkSsgVue6KRDV4uYQiztw/vdACiHTn6XaZBI0YsIRmyCtRh6y4CBbtSZloyEmbTIpumTCaiPfpRWD/9KuCY9r9WoqY5MFkOM1ZwkTBmACpKnGWOQa1TQcD1oAKdaYfbns9Z7WmtVq262MJ4CilrQyqgWQwpM1p6uAPRZ9l0amdWKKfb33D62CAC/1WyngGCyoGaina+jkXXMyCVlLsc2BtFgCudpvCsRasQBTSaNkTVwcjzljppog103spvX3WQQpmChJFFSrrXL/ZePSOmc1JDI+U/yrLcddswwbceai5Z0F2Raj8pLOWY8gjcrLv9JGmJp90hjIi2PYaG3otP8MdjR1VsY/G2OyDls9LUOLil4/U2+NP2aESL/dPqMBKrqNWd1o5Zh9IgYiaF0q+h1m/bjrmM4XjbU7sGHp+vui5mT3/cGJxDQb1lohixed2Xp15kvnNebhazize1Cjy/zwLqfy+GyX3w6GwZ1ql7o/b7izb80rTm6Hu9TdoL8Vm7PT2bLHka6pabqfYzudrq28/YVao5hYYekuHC/gFH6xaDISjYkfxN/ClV83Nd97d3oUEB+afSaJIxvFxZCvwRbEHuBo1UQdmdIw62vQQasHWRvkxwD97QkGTyhrg8UtvJw+qeB/nlnl6Nj/PDB7CFh7GukbCi+nAZqiiL/axuAJRTcYXxgnpID/1CnYeQu5uBf+lXhKYWWc71eeiQP8fAtrT0Pu45CSiwNIsHob7PTpKl5MlPOZkboStAz7qp98lZaFANnJorOoAmRjeiACsAvEGL7OzmFqK6qTvKPD5ELFBI93hvkdJ6LRKBR5BzYvhh164ioh5bLgha+PMtp3oYZiNlQRtzTY8mVkj+rbwpvzSqEDB/DfzlBExTvEd1RBj8kqHsMLq/Ap1PRaBXzV+cp4GGQKUCQHsBJfhDQDcKjuxwOe+vzyVnLJBnudSxTUqi6ymAAYAB/IIKp8l5YErVAkF9YGEdMcDKMiA/6tW0eqKQ5Maj639TlIpicowcNIsvF8MiElflupmpfiSFUU1dZD8248Hgef8s0qwz9dlMnW/eqiMRMvTa0R9tU/LMZIFmtKtoOVIkEC8Ccq+xBkIyBHKG39KQIgUJyyyWfJz8hN+MhotDNCK/sof/0RfArkwxU7j2iLSyUXh1J61sJSSPn9HTe+bNJbnueyUjFhgCRC+RPEGIMRKKOuVKeqx9Owh5ELB8jdkxaAQ3hDReBI+X7NPDtENtQygk9ZjXS8r6+PJN6QGKyrInrqnEo0Gg0jZ8LsXvIToInc+duRFBVfNBqpqxa/PxyjQJBcKpX6IHSY3PnnEgxpgwhIg4ODKjvohVwCyITJQZE0g4ODw7UxQT4IicmtJzkyEXIJpKQ2yOc0AcPAkmFA2gQvAFKHmCAJxUnNA/BmGNg84dkl2BwG6YeK9noihhid+NvXU/iTQuV/+RJ95JXq5Ux8RD46Cn03NnyIj8iHTf5gd2bMjJlx04ZmfiKsvAD03DmG8Ey3NAY9bdv309PW9nd62i8Iz3RLY833Td61uNlyABBSZ2FT56L5wB2pRzewKJXaQNcp4dHO3UEKqQuUj6yC5Msb1rYjJN45B/C2yP34xdByBbxy6gfwOtnKka38ZFlkSPHGPt42BrDqaj6EuI8YlMSRbSpJtleObIEEvSSJfPh0EkBYJt7wsfknnk6SXZOXy0e2QLIP9qeLoV8vigCZN9SnID8wnITrkZ7dsqDMjgSvR3p2y7ZAhANzfQcLrx6N7C2vNx4lk1eKQKHrsP+s9wW1P13oOuw/a9m+m/aDLxAI3Ab86DZgXti3R3527or98rNzBZo3zpUCgUD5yGpHAuihGD6el58IXyqHIMJ9kbvhXXU9eDaMwbJzoXzv+g1jdrLffCoVlOL7kR9IdT8E8MbZHUDRvxdYnlq8rl2M7/uevDy1eJ3lGS/d2tHR/OFfm+Z89XLbJ6teg/6Or/17f2fbmcfbmtr+tuCuT+PtnSebhDuFuz59acZ5zoyZMTNmxv/1+C8MmIiirghLqgAAAABJRU5ErkJggg=='
   where auth_user_id = u;
  r := vendedor_guardar('{"nombre":"Carlos Ruiz","telefono":"8811-3001"}'::jsonb); vc := (r->>'id')::uuid;
  r := vendedor_guardar('{"nombre":"María López","telefono":"8811-3002"}'::jsonb); vm := (r->>'id')::uuid;
  if vc is null or vm is null then raise exception 'No se crearon los vendedores: %', r; end if;
  select id into bco from bancos where auth_user_id = u order by created_at limit 1;
  -- Cobros de hoy: (hora, código, qué se cobra, monto, método, quién atendió)
  for x in select * from (values
    ('08:10'::time, 'AB-0003', 'mes', 250.00, 'Efectivo', 'Oficina'),
    ('08:45'::time, 'AB-0014', 'mes', 690.00, 'Transferencia', 'María López'),
    ('09:20'::time, 'AB-0006', 'mes', 300.00, 'Efectivo', 'Carlos Ruiz'),
    ('10:05'::time, 'AB-0016', 'deuda', 250.00, 'Efectivo', 'Carlos Ruiz'),
    ('11:15'::time, 'AB-0015', 'mes', 517.50, 'Transferencia', 'María López'),
    ('13:40'::time, 'AB-0004', 'oct', 250.00, 'Efectivo', 'María López'),
    ('14:50'::time, 'AB-0007', 'mes', 125.00, 'Efectivo', 'Carlos Ruiz'),
    ('15:30'::time, 'AB-0016', 'deuda', 250.00, 'Efectivo', 'Oficina')
  ) t(hora, cod, que, monto, metodo, quien) loop
    select id into ab from agua_abonados where auth_user_id = u and codigo = x.cod;
    select array_agg(id) into ids from agua_cargos where abonado_id = ab and estado in ('pendiente', 'parcial')
      and case x.que when 'mes' then tipo = 'mensualidad' and periodo = '2026-11-01' when 'oct' then tipo = 'mensualidad' and periodo = '2026-10-01' else tipo = 'deuda_inicial' end;
    if ids is null then raise exception 'Sin cargo pendiente para % (%)', x.cod, x.que; end if;
    v := _agua_demo_pagar2(u, ab, ids, x.monto, hoy, x.hora, x.metodo, bco, x.quien,
                           case x.quien when 'Carlos Ruiz' then vc when 'María López' then vm end);
    n := n + 1;
    if x.hora = '10:05' then v_anular := v; end if;
  end loop;
  -- Una factura anulada en el día (con la anulación normal del sistema: devuelve Caja y el pago del abonado)
  r := venta_anular_atomica(v_anular, true, hoy);
  return jsonb_build_object('ok', true, 'cobros', n, 'anulada', v_anular, 'vendedores', jsonb_build_array(vc, vm));
end $f$;
revoke all on function public._agua_demo_actualizar_atendido() from public, anon, authenticated;

-- Se ejecutó una sola vez (migración 20261130d):
-- select public._agua_demo_actualizar_atendido();
