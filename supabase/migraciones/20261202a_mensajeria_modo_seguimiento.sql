-- =====================================================================
-- Mensajería · Modo de uso: "Completo" (con dinero) o "Solo seguimiento"
-- ---------------------------------------------------------------------
-- En "Solo seguimiento" solo se registra el camino de cada envío; nada
-- entra a Ventas, Caja, Gastos ni impuestos. Los montos quedan como nota.
-- SOLO AGREGA: 2 columnas nuevas, funciones nuevas y disparadores nuevos.
-- No cambia ninguna función existente: los candados son disparadores que
-- se revisan antes de guardar.
--  * Cuenta sin modo elegido (null) = Completo, igual que hasta hoy.
--  * Cada envío guarda el modo con que se creó; un envío de seguimiento
--    nunca se cobra, cuadra, liquida ni paga (aunque luego se pase a Completo).
--  * En "Solo seguimiento" no se crean cuadres, abonos, liquidaciones ni pagos.
--  * No se puede pasar a "Solo seguimiento" con dinero pendiente.
-- =====================================================================
alter table public.mensajeria_config add column if not exists modo text check (modo is null or modo in ('completo', 'seguimiento'));
alter table public.mensajeria_envios add column if not exists modo text check (modo is null or modo in ('completo', 'seguimiento'));

create or replace function public._msj_modo(p_uid uuid) returns text language sql stable security definer set search_path to 'public' as $f$
  select coalesce((select modo from public.mensajeria_config where auth_user_id = p_uid), 'completo');
$f$;

-- Envío nuevo: guarda el modo de la cuenta. Envío de seguimiento: nunca registra cobro ni se liga a dinero.
create or replace function public._msj_envio_modo_candado() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  if tg_op = 'INSERT' then
    new.modo := public._msj_modo(new.auth_user_id);
  else
    new.modo := old.modo;   -- el modo de un envío no se cambia
  end if;
  if new.modo = 'seguimiento' then
    new.cobrado_cod := 0; new.cobrado_envio := 0; new.metodo_cobro := null;
    if new.tarifa_venta_id is not null or new.cuadre_id is not null or new.liquidacion_id is not null or new.pago_id is not null then
      raise exception using errcode = 'P0001', message = 'Este envío es de "Solo seguimiento": no se cobra, cuadra, liquida ni paga.';
    end if;
  end if;
  return new;
end $f$;
create trigger trg_msj_envio_modo before insert or update on public.mensajeria_envios for each row execute function public._msj_envio_modo_candado();

-- En "Solo seguimiento" no se crean cuadres/abonos, liquidaciones ni pagos a repartidores.
create or replace function public._msj_dinero_candado() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  if public._msj_modo(new.auth_user_id) = 'seguimiento' then
    raise exception using errcode = 'P0001', message = 'Mensajería está en "Solo seguimiento": no maneja dinero. Cámbialo a "Completo" en Ajustes.';
  end if;
  return new;
end $f$;
create trigger trg_msj_cuadre_modo before insert on public.mensajeria_cuadres for each row execute function public._msj_dinero_candado();
create trigger trg_msj_liquidacion_modo before insert on public.mensajeria_liquidaciones for each row execute function public._msj_dinero_candado();
create trigger trg_msj_pago_modo before insert on public.mensajeria_pagos for each row execute function public._msj_dinero_candado();

-- Cambiar el modo (con candados de dinero pendiente).
create or replace function public.msj_modo_cambiar(p_modo text, p_por text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_uid uuid := auth.uid(); v_actual text; n_cuadre int; n_calle int; n_liq int; n_deuda int; n_pago int;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'motivo', 'sesion'); end if;
  if p_modo not in ('completo', 'seguimiento') then return jsonb_build_object('ok', false, 'motivo', 'valor'); end if;
  if not public._msj_activo(v_uid) then return jsonb_build_object('ok', false, 'motivo', 'desactivado'); end if;
  perform pg_advisory_xact_lock(hashtext('msj_modo_' || v_uid::text));
  select modo into v_actual from public.mensajeria_config where auth_user_id = v_uid;
  if p_modo = 'seguimiento' and coalesce(v_actual, 'completo') = 'completo' then
    select count(*) into n_cuadre from public.mensajeria_envios where auth_user_id = v_uid and coalesce(modo, 'completo') = 'completo'
      and estado = 'entregado' and cuadre_id is null and (coalesce(cobrado_cod, 0) > 0 or coalesce(cobrado_envio, 0) > 0);
    select count(*) into n_calle from public.mensajeria_envios where auth_user_id = v_uid and coalesce(modo, 'completo') = 'completo'
      and estado in ('por_recoger', 'en_bodega', 'asignado', 'en_ruta', 'no_entregado') and (coalesce(monto_cobrar, 0) > 0 or envio_lo_paga = 'destinatario');
    select count(*) into n_liq from (select distinct comercio_id from public.mensajeria_envios where auth_user_id = v_uid and comercio_id is not null and liquidacion_id is null
      and coalesce(modo, 'completo') = 'completo') c where exists (select 1 from public._msj_liq_lista(v_uid, c.comercio_id));
    select count(*) into n_deuda from (select repartidor_id from public.mensajeria_cuadres where auth_user_id = v_uid group by repartidor_id having round(sum(diferencia), 2) <> 0) d;
    select count(*) into n_pago from public.mensajeria_envios e join public.mensajeria_repartidores r on r.id = e.repartidor_id
      where e.auth_user_id = v_uid and coalesce(e.modo, 'completo') = 'completo' and e.estado = 'entregado' and e.pago_id is null and coalesce(r.pago_tipo, 'ninguno') <> 'ninguno';
    if n_cuadre + n_calle + n_liq + n_deuda + n_pago > 0 then
      return jsonb_build_object('ok', false, 'motivo', 'pendiente', 'cuadre', n_cuadre, 'calle', n_calle, 'liquidar', n_liq, 'deuda', n_deuda, 'pagos', n_pago);
    end if;
  end if;
  insert into public.mensajeria_config (auth_user_id, modo) values (v_uid, p_modo)
    on conflict (auth_user_id) do update set modo = excluded.modo, updated_at = now();
  insert into public.auditoria_log (auth_user_id, perfil_nombre, perfil_tipo, modulo, tabla, accion, resumen)
  values (v_uid, left(coalesce(nullif(btrim(p_por), ''), 'Admin'), 120), 'admin', 'mensajeria.html', 'mensajeria_config', 'UPDATE',
          'Modo de Mensajería: ' || case when p_modo = 'seguimiento' then 'Solo seguimiento' else 'Completo (con dinero)' end);
  return jsonb_build_object('ok', true, 'modo', p_modo);
end $f$;

revoke all on function public._msj_modo(uuid) from public, anon, authenticated;
revoke all on function public._msj_envio_modo_candado() from public, anon, authenticated;
revoke all on function public._msj_dinero_candado() from public, anon, authenticated;
revoke all on function public.msj_modo_cambiar(text, text) from public, anon;
grant execute on function public.msj_modo_cambiar(text, text) to authenticated;
