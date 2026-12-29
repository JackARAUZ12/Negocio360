-- =====================================================================
-- PLAN BÁSICO (US$5) — 28-dic-2026
-- SOLO AGREGA. No cambia ninguna función, tabla ni dato existente.
-- El plan Básico usa los MISMOS datos del sistema completo (productos,
-- ventas, movimientos de Caja, perfiles); lo nuevo es:
--   1) basico_operaciones: candado anti-duplicado (doble clic / internet
--      que se cae y se reintenta) para dinero e inventario.
--   2) basico_cajas: apertura y cierre del día (arqueo) del plan Básico.
--   3) Funciones basico_* (cada una solo actúa sobre la cuenta en sesión).
--   4) Cuentas nuevas con plan 'basico' nacen con 2 usuarios (dueño + 1).
-- Las ventas se guardan con venta_registrar_atomica (la misma del
-- sistema completo, que ya no duplica gracias a clave_guardado).
-- =====================================================================

-- 1) Candado anti-duplicado ------------------------------------------------
create table if not exists public.basico_operaciones (
  auth_user_id uuid not null,
  clave uuid not null,
  tipo text not null,
  resultado jsonb,
  creado_en timestamptz not null default now(),
  primary key (auth_user_id, clave)
);
alter table public.basico_operaciones enable row level security;
revoke all on public.basico_operaciones from anon, authenticated;

-- 2) Caja del día ------------------------------------------------------------
create table if not exists public.basico_cajas (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,
  estado text not null default 'abierta' check (estado in ('abierta', 'cerrada')),
  abierta_en timestamptz not null default now(),
  abierta_por text,
  fondo_inicial numeric(14,2) not null default 0 check (fondo_inicial >= 0),
  cerrada_en timestamptz,
  cerrada_por text,
  efectivo_esperado numeric(14,2),
  efectivo_contado numeric(14,2),
  diferencia numeric(14,2),
  resumen jsonb,
  nota text
);
create unique index if not exists basico_cajas_una_abierta on public.basico_cajas(auth_user_id) where estado = 'abierta';
create index if not exists basico_cajas_cuenta_idx on public.basico_cajas(auth_user_id, abierta_en desc);
alter table public.basico_cajas enable row level security;
drop policy if exists basico_cajas_propias on public.basico_cajas;
create policy basico_cajas_propias on public.basico_cajas for select to authenticated using (auth_user_id = (select auth.uid()));
revoke insert, update, delete on public.basico_cajas from anon, authenticated;
grant select on public.basico_cajas to authenticated;

-- Utilidad: ¿este método de pago es efectivo? (sin método = efectivo)
create or replace function public._basico_es_efectivo(p_nombre text) returns boolean
language sql immutable as $$ select p_nombre is null or btrim(p_nombre) = '' or lower(p_nombre) like '%efectivo%' $$;

-- Utilidad: candado. Devuelve el resultado guardado si la clave ya se usó.
create or replace function public._basico_ya_hecho(p_uid uuid, p_clave uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select resultado from public.basico_operaciones where auth_user_id = p_uid and clave = p_clave
$$;
revoke all on function public._basico_es_efectivo(text), public._basico_ya_hecho(uuid, uuid) from public, anon, authenticated;

-- Resumen de la caja desde que se abrió (solo dinero en Caja, no bancos)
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
    'entradas',        round(coalesce(sum(monto) filter (where tipo_flujo = 'INGRESO' and tipo_movimiento <> 'VENTA' and ef), 0), 2),
    'salidas',         round(coalesce(sum(monto) filter (where tipo_flujo = 'EGRESO' and ef and coalesce(referencia_tipo, '') <> 'venta'), 0), 2),
    'anulaciones',     round(coalesce(sum(monto) filter (where tipo_flujo = 'EGRESO' and ef and referencia_tipo = 'venta'), 0), 2),
    'efectivo_neto',   round(coalesce(sum(case when tipo_flujo = 'INGRESO' then monto else -monto end) filter (where ef), 0), 2),
    'por_metodo', coalesce((select jsonb_agg(jsonb_build_object('metodo', x.metodo, 'total', x.t, 'n', x.n) order by x.t desc)
                             from (select metodo, round(sum(monto), 2) t, count(*) n from m
                                    where tipo_flujo = 'INGRESO' and tipo_movimiento = 'VENTA' group by metodo) x), '[]'::jsonb)
  ) into v from m;
  return v;
end $$;
revoke all on function public._basico_resumen_caja(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- Estado de la caja: la abierta (con su resumen) o la última cerrada
create or replace function public.basico_caja_estado()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); c public.basico_cajas; u public.basico_cajas; r jsonb;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  select * into c from public.basico_cajas where auth_user_id = v_uid and estado = 'abierta';
  select * into u from public.basico_cajas where auth_user_id = v_uid and estado = 'cerrada' order by cerrada_en desc limit 1;
  if c.id is null then
    return jsonb_build_object('abierta', false, 'ultima', case when u.id is null then null else to_jsonb(u) end);
  end if;
  r := public._basico_resumen_caja(v_uid, c.abierta_en);
  return jsonb_build_object('abierta', true, 'caja', to_jsonb(c), 'resumen', r,
    'efectivo_esperado', round(c.fondo_inicial + coalesce((r->>'efectivo_neto')::numeric, 0), 2),
    'ultima', case when u.id is null then null else to_jsonb(u) end);
end $$;

create or replace function public.basico_caja_abrir(p_clave uuid, p_fondo numeric, p_quien text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_prev jsonb; c public.basico_cajas;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  if p_fondo is null or p_fondo < 0 or p_fondo > 100000000 then raise exception 'El fondo inicial no es válido.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('n360b_caja:' || v_uid::text));
  v_prev := public._basico_ya_hecho(v_uid, p_clave); if v_prev is not null then return v_prev; end if;
  select * into c from public.basico_cajas where auth_user_id = v_uid and estado = 'abierta';
  if c.id is not null then return jsonb_build_object('ok', true, 'ya_abierta', true, 'caja_id', c.id); end if;
  insert into public.basico_cajas(auth_user_id, fondo_inicial, abierta_por) values (v_uid, round(p_fondo, 2), left(p_quien, 80)) returning * into c;
  insert into public.basico_operaciones(auth_user_id, clave, tipo, resultado) values (v_uid, p_clave, 'caja_abrir', jsonb_build_object('ok', true, 'caja_id', c.id));
  return jsonb_build_object('ok', true, 'caja_id', c.id);
end $$;

-- Entrada o salida de efectivo (no es venta). Queda en Caja como Otro ingreso / Otro egreso.
create or replace function public.basico_caja_movimiento(p_clave uuid, p_tipo text, p_concepto text, p_monto numeric, p_quien text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_prev jsonb; v_mp record; v_id uuid; v_est jsonb;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  if p_tipo not in ('entrada', 'salida') then raise exception 'Tipo no válido'; end if;
  if p_monto is null or p_monto <= 0 or p_monto > 100000000 then raise exception 'El monto debe ser mayor que cero.' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_concepto), '') = '' then raise exception 'Escribe el motivo.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('n360b_op:' || v_uid::text || ':' || p_clave::text));
  v_prev := public._basico_ya_hecho(v_uid, p_clave); if v_prev is not null then return v_prev; end if;
  if p_tipo = 'salida' then
    v_est := public.basico_caja_estado();
    if coalesce((v_est->>'abierta')::boolean, false) and round(p_monto, 2) > coalesce((v_est->>'efectivo_esperado')::numeric, 0) then
      raise exception 'No hay suficiente efectivo en Caja: hay %.', to_char(coalesce((v_est->>'efectivo_esperado')::numeric, 0), 'FM999,999,990.00') using errcode = 'P0001';
    end if;
  end if;
  select id, nombre into v_mp from public.metodos_pago where auth_user_id = v_uid and lower(nombre) like '%efectivo%' order by orden nulls last limit 1;
  insert into public.movimientos_financieros(auth_user_id, tipo_flujo, tipo_movimiento, concepto, monto, saldo_anterior, saldo_resultante,
                                             metodo_pago_id, metodo_pago_nombre, observaciones, fecha, estado)
  values (v_uid, case when p_tipo = 'entrada' then 'INGRESO' else 'EGRESO' end, case when p_tipo = 'entrada' then 'OTRO_INGRESO' else 'OTRO_EGRESO' end,
          left(btrim(p_concepto), 200), round(p_monto, 2), 0, 0, v_mp.id, coalesce(v_mp.nombre, 'Efectivo'),
          nullif(concat_ws(' · ', 'Plan Básico', nullif(left(p_quien, 80), '')), ''), (now() at time zone 'America/Managua')::date, 'completado')
  returning id into v_id;
  insert into public.basico_operaciones(auth_user_id, clave, tipo, resultado) values (v_uid, p_clave, 'caja_' || p_tipo, jsonb_build_object('ok', true, 'movimiento_id', v_id));
  return jsonb_build_object('ok', true, 'movimiento_id', v_id);
end $$;

create or replace function public.basico_caja_cerrar(p_clave uuid, p_contado numeric, p_nota text default null, p_quien text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_prev jsonb; c public.basico_cajas; r jsonb; v_esp numeric; v_res jsonb;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  if p_contado is null or p_contado < 0 or p_contado > 100000000 then raise exception 'Escribe cuánto efectivo contaste.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('n360b_caja:' || v_uid::text));
  v_prev := public._basico_ya_hecho(v_uid, p_clave); if v_prev is not null then return v_prev; end if;
  select * into c from public.basico_cajas where auth_user_id = v_uid and estado = 'abierta' for update;
  if c.id is null then raise exception 'La caja no está abierta.' using errcode = 'P0001'; end if;
  r := public._basico_resumen_caja(v_uid, c.abierta_en);
  v_esp := round(c.fondo_inicial + coalesce((r->>'efectivo_neto')::numeric, 0), 2);
  update public.basico_cajas set estado = 'cerrada', cerrada_en = now(), cerrada_por = left(p_quien, 80), efectivo_esperado = v_esp,
         efectivo_contado = round(p_contado, 2), diferencia = round(p_contado - v_esp, 2), resumen = r, nota = left(nullif(btrim(p_nota), ''), 300)
   where id = c.id;
  v_res := jsonb_build_object('ok', true, 'caja_id', c.id, 'esperado', v_esp, 'contado', round(p_contado, 2), 'diferencia', round(p_contado - v_esp, 2), 'resumen', r, 'fondo', c.fondo_inicial);
  insert into public.basico_operaciones(auth_user_id, clave, tipo, resultado) values (v_uid, p_clave, 'caja_cerrar', v_res);
  return v_res;
end $$;

-- 3) Inventario: entrada de mercadería o corrección de existencia (queda en el historial del producto)
create or replace function public.basico_ajustar_existencia(p_clave uuid, p_producto_id uuid, p_modo text, p_cantidad numeric, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_prev jsonb; v_antes numeric; v_despues numeric; v_res jsonb; v_nombre text;
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  if p_clave is null then raise exception 'Falta la clave de la operación'; end if;
  if p_modo not in ('sumar', 'restar', 'fijar') then raise exception 'Modo no válido'; end if;
  if p_cantidad is null or p_cantidad < 0 or p_cantidad > 100000000 or (p_modo <> 'fijar' and p_cantidad = 0) then
    raise exception 'Escribe una cantidad válida.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('n360b_op:' || v_uid::text || ':' || p_clave::text));
  v_prev := public._basico_ya_hecho(v_uid, p_clave); if v_prev is not null then return v_prev; end if;
  select coalesce(stock_actual, 0), nombre into v_antes, v_nombre from public.productos
   where id = p_producto_id and auth_user_id = v_uid and tipo = 'producto' for update;
  if v_nombre is null then raise exception 'Producto no encontrado'; end if;
  v_despues := round(case p_modo when 'sumar' then v_antes + p_cantidad when 'restar' then v_antes - p_cantidad else p_cantidad end, 3);
  if v_despues < 0 then raise exception 'No puedes sacar más de lo que hay: hay %.', round(v_antes, 3) using errcode = 'P0001'; end if;
  update public.productos set stock_actual = v_despues, updated_at = now() where id = p_producto_id;
  if v_despues <> v_antes then
    insert into public.movimientos_inventario(auth_user_id, producto_id, tipo, razon, cantidad, stock_antes, stock_despues, nota)
    values (v_uid, p_producto_id,
            case p_modo when 'sumar' then 'entrada' when 'restar' then 'salida' else 'ajuste_manual' end,
            case p_modo when 'sumar' then 'compra' when 'restar' then 'merma' else 'conteo_fisico' end,
            case p_modo when 'fijar' then v_despues - v_antes else p_cantidad end,
            v_antes, v_despues, left(concat_ws(' — ', 'Plan Básico', nullif(btrim(p_motivo), '')), 300));
  end if;
  v_res := jsonb_build_object('ok', true, 'antes', v_antes, 'despues', v_despues);
  insert into public.basico_operaciones(auth_user_id, clave, tipo, resultado) values (v_uid, p_clave, 'inventario_' || p_modo, v_res);
  return v_res;
end $$;

-- Usuarios: cuántos permite la cuenta y cuántos tiene
create or replace function public.basico_usuarios_estado()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'plan', (select plan from public.usuarios where auth_user_id = auth.uid()),
    'limite', coalesce((select limite_perfiles from public.usuarios where auth_user_id = auth.uid()), 2),
    'activos', (select count(*) from public.perfiles_acceso where auth_user_id = auth.uid() and activo = true),
    'admin_con_codigo', exists (select 1 from public.perfiles_acceso p join public.perfiles_admin_secretos s on s.perfil_id = p.id
                                 where p.auth_user_id = auth.uid() and p.tipo = 'admin' and p.activo = true)
  )
$$;

revoke all on function public.basico_caja_estado(), public.basico_caja_abrir(uuid, numeric, text), public.basico_caja_movimiento(uuid, text, text, numeric, text),
  public.basico_caja_cerrar(uuid, numeric, text, text), public.basico_ajustar_existencia(uuid, uuid, text, numeric, text), public.basico_usuarios_estado() from public, anon;
grant execute on function public.basico_caja_estado(), public.basico_caja_abrir(uuid, numeric, text), public.basico_caja_movimiento(uuid, text, text, numeric, text),
  public.basico_caja_cerrar(uuid, numeric, text, text), public.basico_ajustar_existencia(uuid, uuid, text, numeric, text), public.basico_usuarios_estado() to authenticated;

-- 4) Cuenta nueva con plan Básico: 2 usuarios (dueño + 1). El administrador puede subirlo después.
create or replace function public._basico_limite_inicial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.plan = 'basico' and (tg_op = 'INSERT' or old.plan is distinct from 'basico') and not public.is_admin_activo() then
    new.limite_perfiles := 2;
  end if;
  return new;
end $$;
drop trigger if exists trg_basico_limite_inicial on public.usuarios;
create trigger trg_basico_limite_inicial before insert or update of plan on public.usuarios
  for each row execute function public._basico_limite_inicial();
