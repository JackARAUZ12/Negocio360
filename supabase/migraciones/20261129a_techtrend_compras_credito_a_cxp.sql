-- TechTrend Market (Maritza) — 29-nov-2026 (hora local 28-nov noche)
-- 8 compras de noviembre registradas en Compras con el método "Credito": el sistema las tomó como pagadas y sacó
-- el dinero de Caja General, pero la clienta confirmó que AÚN LAS DEBE:
--   República Móvil (todo se debe): C-000022, C-000025, C-000026, C-000027, C-000029, C-000030, C-000031  = US$965
--   Solís Comercial: C-000024 (A57, se paga mañana)                                                       = US$440
-- (C-000020 y C-000021 de Solís ya se pagaron: se dejan como están.)
-- Corrección SIN borrar ni modificar movimientos de Caja anteriores:
--   1) Cada compra pasa a Cuentas por pagar (una cuenta por compra, ligada a su compra, sin pagos).
--   2) Se registra un INGRESO de corrección a Caja General por el mismo monto (regresa lo que salió de más).
--   3) La compra queda "pendiente" (como toda compra a crédito) y sin enlace a su egreso anterior.
-- Inventario no cambia (los productos ya entraron). Respaldos: respaldo_techtrend_20261129_compras / _movs.
create table if not exists public.respaldo_techtrend_20261129_compras as
  select * from public.compras where auth_user_id = '37a36dc7-8951-4fac-81d5-ebb1239a2478'
     and numero in ('C-000022','C-000024','C-000025','C-000026','C-000027','C-000029','C-000030','C-000031');
create table if not exists public.respaldo_techtrend_20261129_movs as
  select * from public.movimientos_financieros where auth_user_id = '37a36dc7-8951-4fac-81d5-ebb1239a2478'
     and referencia_id in (select id from public.respaldo_techtrend_20261129_compras);
alter table public.respaldo_techtrend_20261129_compras enable row level security;
alter table public.respaldo_techtrend_20261129_movs enable row level security;

do $$
declare u uuid := '37a36dc7-8951-4fac-81d5-ebb1239a2478'; c record; m record; v_num text; v_cxp uuid; v_hoy date := (now() at time zone 'America/Managua')::date;
  v_venc date; n int := 0; v_total numeric := 0;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  for c in select * from compras where auth_user_id = u
             and numero in ('C-000022','C-000024','C-000025','C-000026','C-000027','C-000029','C-000030','C-000031')
             and estado = 'completada' and metodo_pago_nombre = 'Credito' order by numero for update loop
    select * into m from movimientos_financieros
     where auth_user_id = u and referencia_tipo = 'compra' and referencia_id = c.id and tipo_flujo = 'EGRESO' and estado = 'completado';
    if not found or round(m.monto, 2) <> round(c.total, 2) then raise exception 'Compra % sin su egreso de Caja esperado', c.numero; end if;
    if exists (select 1 from cuentas_por_pagar where compra_id = c.id and estado <> 'anulado') then raise exception 'Compra % ya tiene cuenta por pagar', c.numero; end if;
    v_venc := case when c.numero = 'C-000024' then date '2026-11-29' else c.fecha + 30 end;
    v_num := generar_numero_cxp(u);
    insert into cuentas_por_pagar (auth_user_id, numero, proveedor_id, proveedor_nombre, compra_id, tipo_credito, fecha_compra, fecha_vencimiento,
        clase_costo, monto_original, monto_total, monto_pagado, saldo_pendiente, estado, observaciones, usuario_nombre)
    values (u, v_num, c.proveedor_id, c.proveedor_nombre, c.id, 'fecha_fija', c.fecha, v_venc,
        'inventario', c.total, c.total, 0, c.total, 'pendiente',
        'Compra ' || c.numero || ' al crédito (estaba registrada en Compras con el método "Credito"; corregida el ' || to_char(v_hoy, 'DD/MM/YYYY') || ')', 'Maritza')
    returning id into v_cxp;
    insert into movimientos_financieros (auth_user_id, tipo_flujo, tipo_movimiento, concepto, monto, saldo_anterior, saldo_resultante,
        metodo_pago_id, metodo_pago_nombre, origen_caja, banco_id, referencia_tipo, referencia_id, observaciones, fecha, estado)
    values (u, 'INGRESO', 'COMPRA', 'Corrección: compra ' || c.numero || ' era a crédito (pasa a Cuentas por pagar ' || v_num || ') — regresa a Caja',
        c.total, 0, 0, m.metodo_pago_id, m.metodo_pago_nombre, m.origen_caja, m.banco_id, 'compra', c.id,
        'No se había pagado: el egreso del ' || to_char(c.fecha, 'DD/MM/YYYY') || ' se compensa con este ingreso. Se pagará desde Cuentas por pagar.', v_hoy, 'completado');
    update compras set estado = 'pendiente', movimiento_caja_id = null,
           observaciones = trim(coalesce(observaciones, '') || ' [Al crédito: cuenta ' || v_num || '. Corregida ' || to_char(v_hoy, 'DD/MM/YYYY') || ']')
     where id = c.id;
    n := n + 1; v_total := v_total + c.total;
  end loop;
  if n <> 8 or v_total <> 1405 then raise exception 'Se esperaban 8 compras por 1405 y se encontraron % por %', n, v_total; end if;
end $$;
