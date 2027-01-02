-- =====================================================================
-- Productos · Activar / inactivar VARIOS a la vez
-- ---------------------------------------------------------------------
-- Pedido de ALL PLASTIC: pasar a inactivo (o volver a activar) muchos
-- productos juntos, sin entrar uno por uno.
-- Candados:
--  * Solo productos de la cuenta que inició sesión (auth.uid()).
--  * Todo o nada: si un solo producto no es de la cuenta (o no existe),
--    no se cambia ninguno.
--  * Solo cambia la columna "activo" (igual que el campo Estado de la ficha).
--    No borra nada: ventas, existencias, costos, precios e historial quedan igual.
--    No toca Caja, Ventas, Inventario ni impuestos. No copia a sucursales
--    (igual que cuando se cambia el estado en la ficha).
--  * Máximo 3,000 por vez. Queda anotado en la auditoría.
--  * Devuelve la lista de los que SÍ cambiaron, para poder deshacer
--    (volver a llamar con esos mismos y el estado contrario).
-- SOLO AGREGA una función nueva.
-- =====================================================================
create or replace function public.productos_estado_masivo(p_ids uuid[], p_activo boolean, p_por text default null, p_por_tipo text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare v_uid uuid := auth.uid(); v_ids uuid[]; v_propios int; v_cambiados uuid[];
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'motivo', 'sesion'); end if;
  if p_activo is null then return jsonb_build_object('ok', false, 'motivo', 'valor'); end if;
  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(coalesce(p_ids, '{}'::uuid[])) x where x is not null;
  if cardinality(v_ids) = 0 then return jsonb_build_object('ok', false, 'motivo', 'sin_cambios'); end if;
  if cardinality(v_ids) > 3000 then return jsonb_build_object('ok', false, 'motivo', 'muchos'); end if;

  -- todos deben ser de esta cuenta; si no, no se cambia ninguno
  select count(*) into v_propios from public.productos where auth_user_id = v_uid and id = any(v_ids);
  if v_propios <> cardinality(v_ids) then return jsonb_build_object('ok', false, 'motivo', 'producto'); end if;

  with c as (
    update public.productos set activo = p_activo
     where auth_user_id = v_uid and id = any(v_ids) and activo is distinct from p_activo
    returning id)
  select coalesce(array_agg(id), '{}') into v_cambiados from c;

  if cardinality(v_cambiados) > 0 then
    insert into public.auditoria_log (auth_user_id, perfil_nombre, perfil_tipo, modulo, tabla, accion, resumen)
    values (v_uid, left(coalesce(nullif(btrim(p_por), ''), 'Admin'), 120), case when p_por_tipo = 'restringido' then 'restringido' else 'admin' end,
            'productos.html', 'productos', 'UPDATE',
            case when p_activo then 'Volvió a activar ' else 'Pasó a inactivo ' end || cardinality(v_cambiados) || ' productos (varios a la vez)');
  end if;
  return jsonb_build_object('ok', true, 'cambiados', cardinality(v_cambiados), 'ids', to_jsonb(v_cambiados), 'ya_estaban', cardinality(v_ids) - cardinality(v_cambiados));
end $f$;

revoke all on function public.productos_estado_masivo(uuid[], boolean, text, text) from public, anon;
grant execute on function public.productos_estado_masivo(uuid[], boolean, text, text) to authenticated;
