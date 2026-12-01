-- =====================================================================
-- Delivery · Modo de uso: "Completo" (con dinero) o "Solo seguimiento"
-- ---------------------------------------------------------------------
-- Solo seguimiento: el pedido lleva cliente, dirección, repartidor y
-- estado (y puede vincular una venta ya hecha en Ventas). No guarda costo,
-- cobro, anticipo ni saldo, y no crea movimientos de Caja. Lo que haya que
-- cobrar al entregar queda como nota (monto_nota).
-- SOLO AGREGA: columnas nuevas, funciones nuevas y disparadores nuevos.
--  * Cuenta sin modo elegido (null) = Completo, igual que hasta hoy.
--  * Cada pedido guarda el modo con que se creó (no cambia después).
--  * No deja pasar a "Solo seguimiento" con saldos por cobrar pendientes.
-- =====================================================================
alter table public.configuracion_empresa add column if not exists delivery_modo text check (delivery_modo is null or delivery_modo in ('completo', 'seguimiento'));
alter table public.delivery_pedidos add column if not exists modo text check (modo is null or modo in ('completo', 'seguimiento'));
alter table public.delivery_pedidos add column if not exists monto_nota numeric(14,2) check (monto_nota is null or monto_nota >= 0);

create or replace function public._delivery_modo(p_uid uuid) returns text language sql stable security definer set search_path to 'public' as $f$
  select coalesce((select delivery_modo from public.configuracion_empresa where auth_user_id = p_uid limit 1), 'completo');
$f$;

create or replace function public._delivery_pedido_modo_candado() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  if tg_op = 'INSERT' then new.modo := public._delivery_modo(new.auth_user_id); else new.modo := old.modo; end if;
  if new.modo = 'seguimiento' then
    if new.movimiento_costo_id is not null or new.movimiento_cobro_id is not null or new.movimiento_anticipo_id is not null or new.movimiento_saldo_id is not null then
      raise exception using errcode = 'P0001', message = 'Este pedido es de "Solo seguimiento": no mueve dinero en Caja.';
    end if;
    new.costo_envio := 0; new.cobro_envio := 0; new.monto_anticipo := 0; new.saldo_pendiente := 0;
  end if;
  return new;
end $f$;
create trigger trg_delivery_pedido_modo before insert or update on public.delivery_pedidos for each row execute function public._delivery_pedido_modo_candado();

-- Movimientos de Caja del costo/cobro de envío de Delivery: no se aceptan en "Solo seguimiento".
create or replace function public._delivery_caja_candado() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  if new.concepto like '% de envío — Delivery %' and public._delivery_modo(new.auth_user_id) = 'seguimiento' then
    raise exception using errcode = 'P0001', message = 'Delivery está en "Solo seguimiento": no registra costo ni cobro de envío en Caja.';
  end if;
  return new;
end $f$;
create trigger trg_delivery_caja_modo before insert on public.movimientos_financieros for each row execute function public._delivery_caja_candado();

create or replace function public.delivery_modo_cambiar(p_modo text, p_por text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_uid uuid := auth.uid(); n_saldo int; lista text;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'motivo', 'sesion'); end if;
  if p_modo not in ('completo', 'seguimiento') then return jsonb_build_object('ok', false, 'motivo', 'valor'); end if;
  if not exists (select 1 from public.configuracion_empresa where auth_user_id = v_uid) then return jsonb_build_object('ok', false, 'motivo', 'sin_config'); end if;
  if p_modo = 'seguimiento' and public._delivery_modo(v_uid) = 'completo' then
    select count(*), string_agg(numero, ', ' order by numero) into n_saldo, lista from (
      select numero from public.delivery_pedidos where auth_user_id = v_uid and coalesce(modo, 'completo') = 'completo'
        and coalesce(saldo_pendiente, 0) > 0 and coalesce(saldo_pagado, false) = false and coalesce(estado, '') not in ('cancelado', 'robado_perdido') limit 20) x;
    if n_saldo > 0 then return jsonb_build_object('ok', false, 'motivo', 'pendiente', 'saldos', n_saldo, 'pedidos', lista); end if;
  end if;
  update public.configuracion_empresa set delivery_modo = p_modo where auth_user_id = v_uid;
  insert into public.auditoria_log (auth_user_id, perfil_nombre, perfil_tipo, modulo, tabla, accion, resumen)
  values (v_uid, left(coalesce(nullif(btrim(p_por), ''), 'Admin'), 120), 'admin', 'delivery.html', 'configuracion_empresa', 'UPDATE',
          'Modo de Delivery: ' || case when p_modo = 'seguimiento' then 'Solo seguimiento' else 'Completo (con dinero)' end);
  return jsonb_build_object('ok', true, 'modo', p_modo);
end $f$;

revoke all on function public._delivery_modo(uuid) from public, anon, authenticated;
revoke all on function public._delivery_pedido_modo_candado() from public, anon, authenticated;
revoke all on function public._delivery_caja_candado() from public, anon, authenticated;
revoke all on function public.delivery_modo_cambiar(text, text) from public, anon;
grant execute on function public.delivery_modo_cambiar(text, text) to authenticated;
