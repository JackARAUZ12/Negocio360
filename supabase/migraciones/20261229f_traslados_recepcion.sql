-- 20261229f · Traslados: confirmación de recibido + vista de la empresa (plan Empresa)
-- Solo AGREGA columnas vacías y funciones nuevas. No cambia cómo se mueve el stock
-- (trasladar_stock_lote y anular_traslado_inventario quedan intactas).
alter table public.traslados_inventario add column if not exists recibido_en timestamptz;
alter table public.traslados_inventario add column if not exists recibido_por text;
alter table public.traslados_inventario add column if not exists recibido_ok boolean;
alter table public.traslados_inventario add column if not exists recibido_nota text;
alter table public.traslados_inventario drop constraint if exists traslados_recibido_nota_chk;
alter table public.traslados_inventario add constraint traslados_recibido_nota_chk check (recibido_nota is null or length(recibido_nota) <= 300);

-- Nombre de una cuenta del grupo (central = nombre comercial; sucursal/bodega = su nombre)
create or replace function public._empresa_nombre_cuenta(p_central uuid, p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    case when p_id = p_central then null else (select s.nombre from sucursales s where s.auth_user_id_sucursal = p_id and s.auth_user_id_central = p_central limit 1) end,
    (select nullif(ce.nombre_comercial, '') from configuracion_empresa ce where ce.auth_user_id = p_id),
    (select nullif(u.nombre_negocio, '') from usuarios u where u.auth_user_id = p_id), 'Central');
$$;
revoke all on function public._empresa_nombre_cuenta(uuid, uuid) from public, anon, authenticated;

-- Confirmar que llegó (la cuenta que recibe, o la central de su grupo)
create or replace function public.confirmar_recepcion_traslado(p_id uuid, p_ok boolean, p_nota text default null, p_por text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); t record; v_central uuid; v_nota text := nullif(left(btrim(coalesce(p_nota, '')), 300), '');
begin
  if v_uid is null then raise exception 'Sin sesión'; end if;
  if p_ok is null then raise exception 'Indica si todo llegó bien'; end if;
  if p_ok = false and v_nota is null then return jsonb_build_object('ok', false, 'mensaje', 'Escribe qué faltó o qué llegó diferente.'); end if;
  select * into t from traslados_inventario where id = p_id for update;
  if t.id is null then return jsonb_build_object('ok', false, 'mensaje', 'Traslado no encontrado'); end if;
  v_central := public._grupo_central_de(t.auth_user_id);
  if not (t.auth_user_destino = v_uid or v_uid = v_central) then raise exception 'No autorizado'; end if;
  if t.estado <> 'completado' then return jsonb_build_object('ok', false, 'mensaje', 'Este traslado está anulado.'); end if;
  if t.recibido_en is not null then return jsonb_build_object('ok', true, 'ya', true, 'recibido_ok', t.recibido_ok); end if;   -- doble clic: no repite
  update traslados_inventario
     set recibido_en = now(), recibido_ok = p_ok, recibido_nota = v_nota,
         recibido_por = left(coalesce(nullif(btrim(p_por), ''), case when v_uid = t.auth_user_destino then 'Destino' else 'Dueño (Centro de Empresa)' end), 80)
   where id = p_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.confirmar_recepcion_traslado(uuid, boolean, text, text) from public, anon;
grant execute on function public.confirmar_recepcion_traslado(uuid, boolean, text, text) to authenticated;

-- Todos los traslados de la empresa (solo la cuenta central; solo lectura)
create or replace function public.empresa_traslados(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_central uuid; v_ids uuid[]; r jsonb;
begin
  if v_uid is null then raise exception 'Sin sesión'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then raise exception 'Fechas no válidas'; end if;
  v_central := public._grupo_central_de(v_uid);
  if v_central <> v_uid then return jsonb_build_object('ok', false, 'motivo', 'solo_central'); end if;
  v_ids := public._grupo_ids_de_central(v_central);
  select coalesce(jsonb_agg(x order by x->>'fecha' desc), '[]'::jsonb) into r from (
    select jsonb_build_object('id', t.id, 'numero', t.numero, 'fecha', t.fecha, 'estado', t.estado, 'nota', t.nota,
      'origen', public._empresa_nombre_cuenta(v_central, t.auth_user_id), 'origen_id', t.auth_user_id,
      'destino', coalesce(nullif(t.destino_nombre, ''), public._empresa_nombre_cuenta(v_central, t.auth_user_destino)), 'destino_id', t.auth_user_destino,
      'productos', t.total_productos, 'unidades', t.total_unidades, 'costo', t.total_costo, 'anulado_at', t.anulado_at,
      'recibido_en', t.recibido_en, 'recibido_ok', t.recibido_ok, 'recibido_por', t.recibido_por, 'recibido_nota', t.recibido_nota) x
    from traslados_inventario t
    where t.auth_user_id = any(v_ids) and t.fecha >= p_desde::timestamptz and t.fecha < (p_hasta + 1)::timestamptz
    order by t.fecha desc limit 500) q;
  return jsonb_build_object('ok', true, 'traslados', r);
end $$;
revoke all on function public.empresa_traslados(date, date) from public, anon;
grant execute on function public.empresa_traslados(date, date) to authenticated;

-- Productos de un traslado de la empresa (solo la central)
create or replace function public.empresa_traslado_items(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_central uuid; v_origen uuid; r jsonb;
begin
  if v_uid is null then raise exception 'Sin sesión'; end if;
  v_central := public._grupo_central_de(v_uid);
  if v_central <> v_uid then raise exception 'No autorizado'; end if;
  select auth_user_id into v_origen from traslados_inventario where id = p_id;
  if v_origen is null or not (v_origen = any(public._grupo_ids_de_central(v_central))) then raise exception 'No autorizado'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('nombre', i.nombre, 'tipo', i.tipo, 'cantidad', i.cantidad, 'costo', i.costo, 'creado_destino', i.creado_destino) order by i.nombre), '[]'::jsonb)
    into r from traslados_inventario_items i where i.traslado_id = p_id;
  return r;
end $$;
revoke all on function public.empresa_traslado_items(uuid) from public, anon;
grant execute on function public.empresa_traslado_items(uuid) to authenticated;
