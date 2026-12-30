-- ============================================================
-- Etapa 1 · Rubro Barbería / Salón / Spa
-- 1) El motor de rubros también enciende módulos opcionales (ej.: Agenda).
-- 2) Ficha "barberia".
-- 3) Comisión por servicio: al profesional que HIZO el servicio, solo de citas cobradas,
--    desde que el dueño la configura (nunca hacia atrás). Mismo sistema de comisiones.
-- 4) Propinas: entran a Caja como "otro ingreso" (NO venta) y salen al pagarlas al barbero.
-- Las cuentas que no tienen el rubro (todas las de hoy) no cambian en nada:
--   * comision_generar hace lo mismo que antes para beneficiarios por vendedor;
--   * _comision_activo da lo mismo que antes para quien no tiene rubros.
-- Respaldo previo en respaldo_funciones_20261229.
-- ============================================================

-- ---------- 1) módulos en las fichas ----------
alter table public.rubros_catalogo add column if not exists modulos text[] not null default '{}';

create or replace function public._rubro_mod_activo(p_meta jsonb, p_key text)
returns boolean language sql immutable as $$
  -- un módulo opcional está visible salvo que el dueño lo haya apagado (false explícito)
  select coalesce(p_meta->'modulosOpcionales'->>p_key, '') <> 'false';
$$;

create or replace function public._rubro_aplicar_cuenta(p_uid uuid, p_rubros text[], p_principal text, p_por text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_validos text[] := public._rubro_flags_validos();
  v_nuevos text[]; v_viejos text[]; r record; f text; v_actual jsonb; v_final jsonb; v_meta jsonb;
  v_on text[] := '{}'; v_off text[] := '{}'; v_rest text[] := '{}'; v_enc text[]; v_req text[];
  v_antes jsonb := '{}'; v_despues jsonb := '{}'; v_rub_antes jsonb; v_rub_despues jsonb; v_id bigint; v_sql text; k text;
begin
  perform pg_advisory_xact_lock(hashtext('n360_rubros:' || p_uid::text));
  select metadata into v_meta from configuracion_empresa where auth_user_id = p_uid;
  if not found then raise exception 'La cuenta no tiene configuración.' using errcode = 'P0001'; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_nuevos from unnest(coalesce(p_rubros, '{}')) x where x is not null and x <> 'general';
  if exists (select 1 from unnest(v_nuevos) x where not exists (select 1 from rubros_catalogo c where c.clave = x)) then
    raise exception 'Hay un rubro que no existe.' using errcode = 'P0001';
  end if;
  if p_principal is not null and p_principal <> 'general' and not (p_principal = any(v_nuevos)) then
    raise exception 'El rubro principal debe estar entre los rubros elegidos.' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(rubro order by rubro), '{}') into v_viejos from cuenta_rubros where auth_user_id = p_uid;
  select coalesce(jsonb_agg(jsonb_build_object('rubro', rubro, 'principal', principal, 'flags_encendidos', flags_encendidos) order by rubro), '[]') into v_rub_antes
    from cuenta_rubros where auth_user_id = p_uid;
  -- estado actual: interruptores + módulos ("mod:agenda")
  v_actual := public._rubro_flags_de(p_uid);
  for k in select distinct unnest(c.modulos) from rubros_catalogo c loop
    v_actual := v_actual || jsonb_build_object('mod:' || k, public._rubro_mod_activo(v_meta, k));
  end loop;
  select coalesce(array_agg(distinct fl), '{}') into v_rest from (
    select c.flag_principal fl from rubros_catalogo c where c.clave = any(v_nuevos) and c.flag_principal is not null
    union all
    select unnest(cr.flags_encendidos) from cuenta_rubros cr where cr.auth_user_id = p_uid and cr.rubro = any(v_nuevos)) z;
  for r in select cr.*, c.flag_principal from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro
            where cr.auth_user_id = p_uid and not (cr.rubro = any(v_nuevos)) loop
    foreach f in array (array_remove(array[r.flag_principal], null) || r.flags_encendidos) loop
      if (f = any(v_validos) or f like 'mod:%') and not (f = any(v_rest)) and coalesce((v_actual->>f)::boolean, false) and not (f = any(v_off)) then
        v_off := v_off || f;
      end if;
    end loop;
    delete from cuenta_rubros where auth_user_id = p_uid and rubro = r.rubro;
  end loop;
  for r in select * from rubros_catalogo c where c.clave = any(v_nuevos) and not (c.clave = any(v_viejos)) order by c.orden loop
    v_enc := '{}';
    v_req := r.flags || array(select 'mod:' || m from unnest(r.modulos) m);
    foreach f in array v_req loop
      if (f = any(v_validos) or f like 'mod:%') and (not coalesce((v_actual->>f)::boolean, false) or f = any(v_off)) then
        if not (f = any(v_on)) then v_on := v_on || f; end if;
        v_enc := v_enc || f;
      end if;
    end loop;
    insert into cuenta_rubros(auth_user_id, rubro, principal, flags_encendidos, creado_por) values (p_uid, r.clave, false, v_enc, p_por);
  end loop;
  if p_principal is not null then
    update cuenta_rubros set principal = false where auth_user_id = p_uid and principal and rubro <> p_principal;
    update cuenta_rubros set principal = true where auth_user_id = p_uid and rubro = p_principal and not principal;
  end if;
  if exists (select 1 from cuenta_rubros where auth_user_id = p_uid) and not exists (select 1 from cuenta_rubros where auth_user_id = p_uid and principal) then
    update cuenta_rubros set principal = true where auth_user_id = p_uid and rubro = (select cr.rubro from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro where cr.auth_user_id = p_uid order by c.orden limit 1);
  end if;
  v_off := array(select x from unnest(v_off) x where not (x = any(v_on)));
  v_on := array(select x from unnest(v_on) x where not coalesce((v_actual->>x)::boolean, false));
  if cardinality(v_on) + cardinality(v_off) > 0 then
    -- interruptores
    select 'update public.configuracion_empresa set ' || string_agg(format('%I = %s', x, b), ', ') || ' where auth_user_id = $1'
      into v_sql from (select unnest(v_on) x, 'true' b union all select unnest(v_off), 'false') s where x not like 'mod:%';
    if v_sql is not null then execute v_sql using p_uid; end if;
    -- módulos opcionales (metadata.modulosOpcionales), sin tocar el resto de metadata
    for k, f in select substr(x, 5), b from (select unnest(v_on) x, 'true' b union all select unnest(v_off), 'false') s where x like 'mod:%' loop
      update configuracion_empresa
         set metadata = jsonb_set(coalesce(metadata, '{}'::jsonb) || jsonb_build_object('modulosOpcionales', coalesce(metadata->'modulosOpcionales', '{}'::jsonb)),
                                  array['modulosOpcionales', k], to_jsonb(f::boolean))
       where auth_user_id = p_uid;
    end loop;
    select metadata into v_meta from configuracion_empresa where auth_user_id = p_uid;
    v_final := public._rubro_flags_de(p_uid);
    for k in select distinct unnest(c.modulos) from rubros_catalogo c loop
      v_final := v_final || jsonb_build_object('mod:' || k, public._rubro_mod_activo(v_meta, k));
    end loop;
    foreach f in array v_on loop
      if not coalesce((v_final->>f)::boolean, false) then
        raise exception 'Tu plan no permite encender %. No se cambió nada.', f using errcode = 'P0001';
      end if;
    end loop;
    foreach f in array (v_on || v_off) loop
      v_antes := v_antes || jsonb_build_object(f, coalesce((v_actual->>f)::boolean, false));
      v_despues := v_despues || jsonb_build_object(f, coalesce((v_final->>f)::boolean, false));
    end loop;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('rubro', rubro, 'principal', principal, 'flags_encendidos', flags_encendidos) order by rubro), '[]') into v_rub_despues
    from cuenta_rubros where auth_user_id = p_uid;
  if v_rub_antes is distinct from v_rub_despues or v_antes <> '{}'::jsonb then
    insert into rubros_bitacora(auth_user_id, rubros_antes, rubros_despues, flags_antes, flags_despues, hecho_por)
      values (p_uid, v_rub_antes, v_rub_despues, v_antes, v_despues, p_por) returning id into v_id;
  end if;
  return jsonb_build_object('ok', true, 'cuenta', p_uid, 'encendidos', to_jsonb(v_on), 'apagados', to_jsonb(v_off),
    'rubros', v_rub_despues, 'bitacora_id', v_id);
end $$;
revoke all on function public._rubro_aplicar_cuenta(uuid, text[], text, text) from public, anon, authenticated;

-- deshacer también restaura módulos
create or replace function public.rubro_deshacer(p_bitacora_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b record; v_sql text; r jsonb; k text; v text;
begin
  if not public.is_admin_activo() then raise exception 'Solo el administrador puede deshacer.' using errcode = 'P0001'; end if;
  select * into b from rubros_bitacora where id = p_bitacora_id for update;
  if b.id is null then raise exception 'No existe ese cambio.' using errcode = 'P0001'; end if;
  if b.deshecho_en is not null then return jsonb_build_object('ok', true, 'ya', true); end if;
  if exists (select 1 from rubros_bitacora where auth_user_id = b.auth_user_id and id > b.id and deshecho_en is null) then
    raise exception 'Hay cambios más nuevos en esta cuenta. Deshaz primero el más reciente.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('n360_rubros:' || b.auth_user_id::text));
  select 'update public.configuracion_empresa set ' || string_agg(format('%I = %s', e.k, e.v), ', ') || ' where auth_user_id = $1'
    into v_sql from jsonb_each_text(b.flags_antes) e(k, v) where e.k = any(public._rubro_flags_validos());
  if v_sql is not null then execute v_sql using b.auth_user_id; end if;
  for k, v in select substr(e.k, 5), e.v from jsonb_each_text(b.flags_antes) e(k, v) where e.k like 'mod:%' loop
    update configuracion_empresa
       set metadata = jsonb_set(coalesce(metadata, '{}'::jsonb) || jsonb_build_object('modulosOpcionales', coalesce(metadata->'modulosOpcionales', '{}'::jsonb)),
                                array['modulosOpcionales', k], to_jsonb(v::boolean))
     where auth_user_id = b.auth_user_id;
  end loop;
  delete from cuenta_rubros where auth_user_id = b.auth_user_id;
  for r in select * from jsonb_array_elements(b.rubros_antes) loop
    insert into cuenta_rubros(auth_user_id, rubro, principal, flags_encendidos, creado_por)
      values (b.auth_user_id, r->>'rubro', coalesce((r->>'principal')::boolean, false),
              coalesce(array(select jsonb_array_elements_text(r->'flags_encendidos')), '{}'), 'deshacer');
  end loop;
  update rubros_bitacora set deshecho_en = now() where id = b.id;
  return jsonb_build_object('ok', true, 'restaurados', b.flags_antes);
end $$;

-- ¿la cuenta tiene una función de rubro? (ej.: 'comision_servicio', 'propina')
create or replace function public._rubro_tiene_funcion(p_uid uuid, p_funcion text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro
                  where cr.auth_user_id = p_uid and c.activo and p_funcion = any(c.funciones)
                    and not exists (select 1 from cuenta_funciones_apagadas a where a.auth_user_id = p_uid and a.funcion = p_funcion));
$$;
revoke all on function public._rubro_tiene_funcion(uuid, text) from public, anon, authenticated;

-- ---------- 2) ficha Barbería ----------
insert into public.rubros_catalogo(clave, nombre, icono, descripcion, orden, planes, flag_principal, flags, modulos, funciones, web_modo, vocabulario, datos_arranque)
values ('barberia', 'Barbería / Salón / Spa', '💈', 'Citas por barbero o estilista, comisión por servicio, propinas y recordatorios por WhatsApp.', 5,
        array['negocio','empresa'], null, '{}', array['agenda'], array['comision_servicio','propina','recordatorio_whatsapp'], 'cita',
        '{"profesional":"Barbero","profesionales":"Barberos"}'::jsonb,
        '{"servicios":[{"nombre":"Corte de cabello","precio":150,"duracion":30},{"nombre":"Corte + barba","precio":200,"duracion":45},{"nombre":"Barba","precio":80,"duracion":20},{"nombre":"Cejas","precio":50,"duracion":10},{"nombre":"Corte de niño","precio":120,"duracion":30},{"nombre":"Lavado y peinado","precio":150,"duracion":30},{"nombre":"Tinte","precio":450,"duracion":60},{"nombre":"Manicure","precio":200,"duracion":45},{"nombre":"Pedicure","precio":250,"duracion":60}]}'::jsonb)
on conflict (clave) do nothing;

-- ---------- 3) comisión por servicio ----------
alter table public.comision_beneficiarios add column if not exists profesional_id uuid references public.agenda_profesionales(id) on delete set null;
alter table public.comision_beneficiarios drop constraint if exists comision_beneficiarios_base_check;
alter table public.comision_beneficiarios add constraint comision_beneficiarios_base_check check (base = any (array['venta','ganancia','fijo','servicio','servicio_fijo']));
alter table public.comision_beneficiarios drop constraint if exists comision_beneficiarios_check;
alter table public.comision_beneficiarios add constraint comision_beneficiarios_check check ((base not in ('venta','ganancia','servicio')) or valor <= 100);
create unique index if not exists comision_benef_profesional_unico on public.comision_beneficiarios(profesional_id) where profesional_id is not null;
alter table public.comision_movimientos add column if not exists cita_servicio_id uuid;
alter table public.comision_movimientos drop constraint if exists comision_movimientos_origen_check;
alter table public.comision_movimientos add constraint comision_movimientos_origen_check check (origen = any (array['venta','manual','taller','servicio']));
create unique index if not exists comision_mov_servicio_unica on public.comision_movimientos(beneficiario_id, cita_servicio_id) where cita_servicio_id is not null;

create or replace function public._comision_activo(p_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select usa_modulo_comisiones from public.configuracion_empresa where auth_user_id = p_uid), false)
      or public._rubro_tiene_funcion(p_uid, 'comision_servicio');
$$;

create or replace function public.comision_generar(p_desde date default null, p_hasta date default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  v_uid uuid := auth.uid(); b record; v_desde date := coalesce(p_desde, current_date - 60); v_hasta date := coalesce(p_hasta, current_date);
  v_nuevas integer := 0; v_n integer; v_anul integer := 0;
begin
  if v_uid is null then raise exception 'no autenticado'; end if;
  if not public._comision_activo(v_uid) then return jsonb_build_object('ok', false, 'motivo', 'desactivado'); end if;
  if v_desde > v_hasta or v_hasta - v_desde > 400 then return jsonb_build_object('ok', false, 'motivo', 'fechas'); end if;
  perform pg_advisory_xact_lock(hashtext('n360_comision_gen:' || v_uid::text));
  -- (igual que siempre) por vendedor
  for b in select * from public.comision_beneficiarios where auth_user_id = v_uid and activo and vendedor_nombre is not null loop
    insert into public.comision_movimientos(auth_user_id, beneficiario_id, origen, venta_id, venta_numero, fecha, base_monto, porcentaje, monto)
    select v_uid, b.id, 'venta', v.id, v.numero_venta, public._n360_dia_venta(v.fecha),
           case b.base when 'venta' then greatest(round(coalesce(v.subtotal, 0) - coalesce(v.descuento, 0), 2), 0)
                       when 'ganancia' then greatest(round(coalesce(v.total, 0) - coalesce(v.impuesto, 0) - coalesce(v.costo_total, 0), 2), 0)
                       else 0 end,
           case when b.base = 'fijo' then 0 else b.valor end,
           case b.base when 'venta' then round(greatest(coalesce(v.subtotal, 0) - coalesce(v.descuento, 0), 0) * b.valor / 100, 2)
                       when 'ganancia' then round(greatest(coalesce(v.total, 0) - coalesce(v.impuesto, 0) - coalesce(v.costo_total, 0), 0) * b.valor / 100, 2)
                       else round(b.valor, 2) end
      from public.ventas v
     where v.auth_user_id = v_uid and v.estado = 'completada' and v.creado_por_nombre = b.vendedor_nombre
       and public._n360_dia_venta(v.fecha) between greatest(v_desde, b.fecha_inicio) and v_hasta
    on conflict (beneficiario_id, venta_id) where venta_id is not null do nothing;
    get diagnostics v_n = row_count; v_nuevas := v_nuevas + v_n;
  end loop;
  -- (nuevo) por servicio hecho: solo cuentas con el rubro, solo citas cobradas con venta completada.
  -- La base es el precio del servicio con el descuento general de la venta repartido en proporción.
  if public._rubro_tiene_funcion(v_uid, 'comision_servicio') then
    for b in select * from public.comision_beneficiarios where auth_user_id = v_uid and activo and profesional_id is not null and base in ('servicio', 'servicio_fijo') loop
      insert into public.comision_movimientos(auth_user_id, beneficiario_id, origen, venta_id, venta_numero, cita_servicio_id, fecha, base_monto, porcentaje, monto, nota)
      select v_uid, b.id, 'servicio', null, v.numero_venta, s.id, public._n360_dia_venta(v.fecha), x.base,
             case when b.base = 'servicio' then b.valor else 0 end,
             case when b.base = 'servicio' then round(x.base * b.valor / 100, 2) else round(b.valor, 2) end,
             left(s.servicio_nombre, 120)
        from public.agenda_citas_servicios s
        join public.agenda_citas c on c.id = s.cita_id and c.auth_user_id = v_uid and c.venta_id is not null
        join public.ventas v on v.id = c.venta_id and v.auth_user_id = v_uid and v.estado = 'completada'
        cross join lateral (select greatest(round(coalesce(s.precio, 0) *
               case when coalesce(v.subtotal, 0) > 0 then greatest(coalesce(v.subtotal, 0) - coalesce(v.descuento, 0), 0) / v.subtotal else 1 end, 2), 0) base) x
       where s.auth_user_id = v_uid and s.profesional_id = b.profesional_id and coalesce(s.precio, 0) > 0
         and public._n360_dia_venta(v.fecha) between greatest(v_desde, b.fecha_inicio) and v_hasta
      on conflict (beneficiario_id, cita_servicio_id) where cita_servicio_id is not null do nothing;
      get diagnostics v_n = row_count; v_nuevas := v_nuevas + v_n;
    end loop;
  end if;
  update public.comision_movimientos m set estado = 'anulada', nota = coalesce(m.nota, 'Venta anulada'), updated_at = now()
   where m.auth_user_id = v_uid and m.estado = 'pendiente' and m.origen = 'venta'
     and exists (select 1 from public.ventas v where v.id = m.venta_id and v.estado = 'anulada');
  get diagnostics v_anul = row_count;
  -- (nuevo) servicio cuya venta se anuló o cuya cita perdió la venta
  update public.comision_movimientos m set estado = 'anulada', nota = left(coalesce(m.nota, '') || ' · venta anulada', 300), updated_at = now()
   where m.auth_user_id = v_uid and m.estado = 'pendiente' and m.origen = 'servicio'
     and not exists (select 1 from public.agenda_citas_servicios s join public.agenda_citas c on c.id = s.cita_id
                       join public.ventas v on v.id = c.venta_id and v.estado = 'completada' where s.id = m.cita_servicio_id);
  get diagnostics v_n = row_count; v_anul := v_anul + v_n;
  return jsonb_build_object('ok', true, 'nuevas', v_nuevas, 'anuladas', v_anul);
end;
$function$;

-- Configurar la comisión de un profesional (dueño). Crea o actualiza su beneficiario.
create or replace function public.barberia_comision_config(p_profesional_id uuid, p_base text, p_valor numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); p record; v_id uuid;
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._rubro_tiene_funcion(v_uid, 'comision_servicio') then raise exception 'Tu rubro no tiene comisión por servicio.' using errcode = 'P0001'; end if;
  select * into p from agenda_profesionales where id = p_profesional_id and auth_user_id = v_uid;
  if p.id is null then raise exception 'El profesional no existe.' using errcode = 'P0001'; end if;
  if p_base not in ('servicio', 'servicio_fijo', 'ninguna') then raise exception 'Tipo de comisión no válido.' using errcode = 'P0001'; end if;
  if p_base <> 'ninguna' and (p_valor is null or p_valor < 0 or (p_base = 'servicio' and p_valor > 100) or p_valor > 100000) then
    raise exception 'Escribe un valor válido (porcentaje de 0 a 100, o un monto).' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('n360_comision_prof:' || p_profesional_id::text));
  select id into v_id from comision_beneficiarios where profesional_id = p.id and auth_user_id = v_uid;
  if p_base = 'ninguna' then
    if v_id is not null then update comision_beneficiarios set activo = false, updated_at = now() where id = v_id; end if;
    return jsonb_build_object('ok', true, 'activo', false);
  end if;
  if v_id is null then
    insert into comision_beneficiarios(auth_user_id, nombre, base, valor, fecha_inicio, profesional_id, activo, notas)
    values (v_uid, left(p.nombre, 120), p_base, round(p_valor, 2), (now() at time zone 'America/Managua')::date, p.id, true, 'Comisión por servicio (agenda)')
    returning id into v_id;
  else
    -- cambiar el porcentaje no recalcula lo ya generado: aplica a los servicios nuevos
    update comision_beneficiarios set base = p_base, valor = round(p_valor, 2), nombre = left(p.nombre, 120), activo = true,
      fecha_inicio = case when activo then fecha_inicio else (now() at time zone 'America/Managua')::date end, updated_at = now()
     where id = v_id;
  end if;
  return jsonb_build_object('ok', true, 'beneficiario_id', v_id);
end $$;

-- ---------- 4) propinas ----------
create table if not exists public.propinas (
  id              uuid primary key default gen_random_uuid(),
  auth_user_id    uuid not null,
  clave           uuid not null,
  cita_id         uuid not null references public.agenda_citas(id) on delete restrict,
  profesional_id  uuid not null references public.agenda_profesionales(id) on delete restrict,
  monto           numeric(12,2) not null check (monto > 0 and monto <= 100000),
  metodo_pago_id  uuid,
  metodo_pago_nombre text not null,
  fecha           date not null default ((now() at time zone 'America/Managua')::date),
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'pagada', 'anulada')),
  caja_mov_id     uuid,
  pago_caja_mov_id uuid,
  pagada_en       timestamptz,
  creado_por      text,
  created_at      timestamptz not null default now(),
  unique (auth_user_id, clave)
);
create index if not exists propinas_prof on public.propinas(auth_user_id, profesional_id, estado);
alter table public.propinas enable row level security;
drop policy if exists propinas_leer on public.propinas;
create policy propinas_leer on public.propinas for select to authenticated using (auth_user_id = auth.uid());
revoke insert, update, delete on public.propinas from anon, authenticated;

create or replace function public.propina_registrar(p_clave uuid, p_cita_id uuid, p_profesional_id uuid, p_monto numeric, p_metodo_pago_id uuid, p_metodo_nombre text, p_por text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); c record; pr record; v_id uuid; v_mov uuid; v_ya record; v_metodo text := left(nullif(btrim(coalesce(p_metodo_nombre, '')), ''), 80);
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._rubro_tiene_funcion(v_uid, 'propina') then raise exception 'Tu rubro no tiene propinas.' using errcode = 'P0001'; end if;
  if p_clave is null then raise exception 'Falta la clave de la operación' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('n360_propina:' || v_uid::text));
  select * into v_ya from propinas where auth_user_id = v_uid and clave = p_clave;
  if v_ya.id is not null then return jsonb_build_object('ok', true, 'ya', true, 'id', v_ya.id); end if;
  if p_monto is null or p_monto <= 0 or p_monto > 100000 then raise exception 'Escribe un monto válido.' using errcode = 'P0001'; end if;
  if v_metodo is null then raise exception 'Elige cómo pagó la propina.' using errcode = 'P0001'; end if;
  if p_metodo_pago_id is not null and not exists (select 1 from metodos_pago where id = p_metodo_pago_id and auth_user_id = v_uid) then
    raise exception 'Forma de pago no válida.' using errcode = 'P0001';
  end if;
  select ci.*, v.estado venta_estado into c from agenda_citas ci left join ventas v on v.id = ci.venta_id where ci.id = p_cita_id and ci.auth_user_id = v_uid;
  if c.id is null then raise exception 'La cita no existe.' using errcode = 'P0001'; end if;
  if c.venta_id is null or c.venta_estado is distinct from 'completada' then raise exception 'Primero cobra la cita; la propina se anota después del cobro.' using errcode = 'P0001'; end if;
  select * into pr from agenda_profesionales where id = p_profesional_id and auth_user_id = v_uid;
  if pr.id is null then raise exception 'El barbero no existe.' using errcode = 'P0001'; end if;
  insert into propinas(auth_user_id, clave, cita_id, profesional_id, monto, metodo_pago_id, metodo_pago_nombre, creado_por)
  values (v_uid, p_clave, c.id, pr.id, round(p_monto, 2), p_metodo_pago_id, v_metodo, left(coalesce(p_por, 'Usuario'), 120)) returning id into v_id;
  insert into movimientos_financieros(auth_user_id, tipo_flujo, tipo_movimiento, concepto, monto, saldo_anterior, saldo_resultante,
                                      metodo_pago_id, metodo_pago_nombre, referencia_tipo, referencia_id, observaciones, fecha, estado)
  values (v_uid, 'INGRESO', 'OTRO_INGRESO', left('Propina para ' || pr.nombre || coalesce(' · ' || nullif(c.cliente_nombre, ''), ''), 200), round(p_monto, 2), 0, 0,
          p_metodo_pago_id, v_metodo, 'propina', v_id, 'Propina: es del barbero, no es venta del negocio', (now() at time zone 'America/Managua')::date, 'completado')
  returning id into v_mov;
  update propinas set caja_mov_id = v_mov where id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'caja_mov_id', v_mov);
end $$;

create or replace function public.propina_pagar(p_profesional_id uuid, p_ids uuid[], p_metodo_pago_id uuid, p_metodo_nombre text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); pr record; v_n int; v_total numeric; v_mov uuid; v_metodo text := left(nullif(btrim(coalesce(p_metodo_nombre, '')), ''), 80);
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._rubro_tiene_funcion(v_uid, 'propina') then raise exception 'Tu rubro no tiene propinas.' using errcode = 'P0001'; end if;
  if v_metodo is null then raise exception 'Elige de dónde sale el dinero.' using errcode = 'P0001'; end if;
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 500 then raise exception 'No hay propinas elegidas.' using errcode = 'P0001'; end if;
  select * into pr from agenda_profesionales where id = p_profesional_id and auth_user_id = v_uid;
  if pr.id is null then raise exception 'El barbero no existe.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('n360_propina_pago:' || pr.id::text));
  select count(*), coalesce(sum(monto), 0) into v_n, v_total from (select monto from propinas
    where id = any(p_ids) and auth_user_id = v_uid and profesional_id = pr.id and estado = 'pendiente' for update) s;
  if v_n <> (select count(distinct x) from unnest(p_ids) x) then raise exception 'Algunas propinas cambiaron. Recarga e intenta de nuevo.' using errcode = 'P0001'; end if;
  insert into movimientos_financieros(auth_user_id, tipo_flujo, tipo_movimiento, concepto, monto, saldo_anterior, saldo_resultante,
                                      metodo_pago_id, metodo_pago_nombre, referencia_tipo, referencia_id, observaciones, fecha, estado)
  values (v_uid, 'EGRESO', 'OTRO_EGRESO', left('Pago de propinas a ' || pr.nombre || ' (' || v_n || ')', 200), round(v_total, 2), 0, 0,
          p_metodo_pago_id, v_metodo, 'propina_pago', pr.id, 'Entrega de propinas al barbero', (now() at time zone 'America/Managua')::date, 'completado')
  returning id into v_mov;
  update propinas set estado = 'pagada', pago_caja_mov_id = v_mov, pagada_en = now() where id = any(p_ids) and auth_user_id = v_uid;
  return jsonb_build_object('ok', true, 'total', round(v_total, 2), 'cantidad', v_n, 'caja_mov_id', v_mov);
end $$;

create or replace function public.propina_anular(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); p record;
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  select * into p from propinas where id = p_id and auth_user_id = v_uid for update;
  if p.id is null then raise exception 'La propina no existe.' using errcode = 'P0001'; end if;
  if p.estado = 'anulada' then return jsonb_build_object('ok', true, 'ya', true); end if;
  if p.estado = 'pagada' then raise exception 'Esta propina ya se le pagó al barbero; no se puede anular.' using errcode = 'P0001'; end if;
  update movimientos_financieros set estado = 'anulado' where id = p.caja_mov_id and auth_user_id = v_uid;
  update propinas set estado = 'anulada' where id = p.id;
  return jsonb_build_object('ok', true);
end $$;

-- Resumen por profesional para el panel de la barbería
create or replace function public.barberia_resumen(p_desde date, p_hasta date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if not public._rubro_tiene_funcion(v_uid, 'comision_servicio') and not public._rubro_tiene_funcion(v_uid, 'propina') then
    raise exception 'Tu rubro no tiene este panel.' using errcode = 'P0001';
  end if;
  return jsonb_build_object('profesionales', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'nombre', p.nombre, 'color', p.color, 'activo', p.activo,
      'base', b.base, 'valor', b.valor, 'comision_activa', coalesce(b.activo, false), 'beneficiario_id', b.id,
      'servicios', (select count(*) from agenda_citas_servicios s join agenda_citas c on c.id = s.cita_id join ventas v on v.id = c.venta_id and v.estado = 'completada'
                     where s.auth_user_id = v_uid and s.profesional_id = p.id and public._n360_dia_venta(v.fecha) between p_desde and p_hasta),
      'vendido', (select coalesce(sum(s.precio), 0) from agenda_citas_servicios s join agenda_citas c on c.id = s.cita_id join ventas v on v.id = c.venta_id and v.estado = 'completada'
                     where s.auth_user_id = v_uid and s.profesional_id = p.id and public._n360_dia_venta(v.fecha) between p_desde and p_hasta),
      'comision_pendiente', (select coalesce(sum(m.monto), 0) from comision_movimientos m where m.beneficiario_id = b.id and m.estado = 'pendiente'),
      'comision_ids', (select coalesce(jsonb_agg(m.id), '[]') from comision_movimientos m where m.beneficiario_id = b.id and m.estado = 'pendiente'),
      'propinas_pendiente', (select coalesce(sum(t.monto), 0) from propinas t where t.auth_user_id = v_uid and t.profesional_id = p.id and t.estado = 'pendiente'),
      'propina_ids', (select coalesce(jsonb_agg(t.id), '[]') from propinas t where t.auth_user_id = v_uid and t.profesional_id = p.id and t.estado = 'pendiente')
    ) order by p.orden, p.nombre), '[]')
    from agenda_profesionales p left join comision_beneficiarios b on b.profesional_id = p.id and b.auth_user_id = v_uid
    where p.auth_user_id = v_uid));
end $$;

-- Lo que la pantalla necesita saber del rubro de la cuenta (para acomodar menú, inicio y funciones)
create or replace function public.rubro_mi_perfil()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return null; end if;
  return (select jsonb_build_object(
    'rubros', coalesce(jsonb_agg(jsonb_build_object('clave', c.clave, 'nombre', c.nombre, 'icono', c.icono, 'principal', cr.principal,
                         'vocabulario', c.vocabulario, 'web_modo', c.web_modo, 'datos_arranque', c.datos_arranque) order by cr.principal desc, c.orden), '[]'),
    'funciones', coalesce((select jsonb_agg(distinct f) from cuenta_rubros cr2 join rubros_catalogo c2 on c2.clave = cr2.rubro, unnest(c2.funciones) f
                           where cr2.auth_user_id = v_uid and c2.activo and not exists (select 1 from cuenta_funciones_apagadas a where a.auth_user_id = v_uid and a.funcion = f)), '[]'))
    from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro where cr.auth_user_id = v_uid);
end $$;

revoke all on function public.barberia_comision_config(uuid, text, numeric), public.propina_registrar(uuid, uuid, uuid, numeric, uuid, text, text),
  public.propina_pagar(uuid, uuid[], uuid, text), public.propina_anular(uuid), public.barberia_resumen(date, date), public.rubro_mi_perfil() from public, anon;
grant execute on function public.barberia_comision_config(uuid, text, numeric), public.propina_registrar(uuid, uuid, uuid, numeric, uuid, text, text),
  public.propina_pagar(uuid, uuid[], uuid, text), public.propina_anular(uuid), public.barberia_resumen(date, date), public.rubro_mi_perfil() to authenticated;
