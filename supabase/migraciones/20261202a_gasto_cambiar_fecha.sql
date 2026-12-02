-- Gastos: cambiar la FECHA de un gasto que NO movió dinero (2-dic-2026). Ej.: merma de noviembre registrada en diciembre.
-- Candados (todo en el servidor, todo o nada):
--   * Solo gastos activos propios, sin movimiento de Caja/banco (movimiento_financiero_id nulo y ningún
--     movimiento que lo referencie), sin método de pago, sin venta ligada (comisiones) y no programados.
--     Los gastos pagados NO cambian de fecha: ese dinero salió un día real y moverlo descuadraría la Caja.
--   * Nunca fecha futura; como máximo los 2 meses anteriores (mismo límite que al registrar una merma).
--   * Motivo obligatorio. El asiento contable del gasto se mueve a la misma fecha (si existe).
--   * Queda la nota en el gasto: fecha anterior, nueva, quién y motivo. No cambia ningún monto.
create or replace function public.gasto_cambiar_fecha(p_gasto_id uuid, p_fecha date, p_motivo text, p_usuario text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_uid uuid := auth.uid(); g record; v_hoy date := (now() at time zone 'America/Managua')::date; v_n int; v_asi int := 0;
  v_mot text := left(nullif(regexp_replace(btrim(coalesce(p_motivo, '')), '\s+', ' ', 'g'), ''), 200);
  v_usr text := left(nullif(btrim(coalesce(p_usuario, '')), ''), 80);
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  if p_fecha is null then raise exception 'Elige la nueva fecha.'; end if;
  if v_mot is null or length(v_mot) < 3 then raise exception 'Escribe por qué cambias la fecha (queda en el registro).'; end if;
  if p_fecha > v_hoy then raise exception 'La fecha no puede ser futura.'; end if;
  if p_fecha < (date_trunc('month', v_hoy) - interval '2 months')::date then raise exception 'La fecha es muy antigua: solo se permite hasta los 2 meses anteriores.'; end if;
  select * into g from gastos where id = p_gasto_id and auth_user_id = v_uid for update;
  if not found then raise exception 'Gasto no encontrado'; end if;
  if g.estado <> 'activo' then raise exception 'Este gasto está cancelado.'; end if;
  if g.fecha = p_fecha then return jsonb_build_object('ok', true, 'sin_cambio', true); end if;
  select count(*) into v_n from movimientos_financieros where auth_user_id = v_uid and referencia_id = g.id;
  if g.movimiento_financiero_id is not null or v_n > 0 or g.metodo_pago_id is not null or nullif(btrim(coalesce(g.metodo_pago_nombre, '')), '') is not null
     or g.venta_id is not null or g.gasto_programado_id is not null then
    raise exception 'Este gasto sacó dinero de Caja o del banco: su fecha no se cambia (descuadraría la Caja de ese día). Para corregirlo, cancélalo y regístralo de nuevo.';
  end if;
  update gastos set fecha = p_fecha,
         observaciones = left(coalesce(nullif(observaciones, '') || ' · ', '') ||
           'Fecha cambiada del ' || to_char(g.fecha, 'DD/MM/YYYY') || ' al ' || to_char(p_fecha, 'DD/MM/YYYY') ||
           coalesce(' por ' || v_usr, '') || ' — ' || v_mot, 500)
   where id = g.id and auth_user_id = v_uid;
  update asientos_contables set fecha = p_fecha
   where auth_user_id = v_uid and referencia_tipo = 'gasto' and referencia_id = g.id and estado <> 'anulado';
  get diagnostics v_asi = row_count;
  return jsonb_build_object('ok', true, 'antes', g.fecha, 'ahora', p_fecha, 'asientos', v_asi);
end $$;
revoke all on function public.gasto_cambiar_fecha(uuid, date, text, text) from public, anon;
grant execute on function public.gasto_cambiar_fecha(uuid, date, text, text) to authenticated;
