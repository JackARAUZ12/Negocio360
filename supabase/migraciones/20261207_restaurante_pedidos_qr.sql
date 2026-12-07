-- =====================================================================
-- Restaurante · Pedidos por QR en la mesa (07-dic-2026) — SOLO AGREGA
--   * Cada mesa tiene un QR. El cliente lo escanea con su celular, ve el MENÚ PÚBLICO que el negocio eligió y pide.
--   * El pedido NO llega a cocina solo: queda "por confirmar" hasta que un mesero lo CONFIRMA (candado contra
--     pedidos de broma hechos desde fuera del local). Confirmar = crear/ampliar la comanda de la mesa y enviarla
--     a cocina (misma lógica de "Enviar a cocina": rondas, mesa ocupada). Rechazar = no pasa nada.
--   * Un pedido por confirmar NO toca comandas, cocina, inventario, caja ni contabilidad.
--   * Precios SIEMPRE del servidor. Límites de unidades y de pedidos pendientes por mesa. Sin duplicados (ref).
--   * Pedidos sin atender se vencen solos (por defecto 20 min).
--   * En vivo: se agregan al canal Realtime las tablas de mesas, comandas, platillos y pedidos QR.
-- No cambia ni borra datos existentes. Apagado por defecto (cada negocio lo enciende en su módulo "Pedidos por QR").
-- =====================================================================

-- ---------- 1) Columnas nuevas (nulas) ----------
alter table public.restaurante_mesas add column if not exists qr_token text;
create unique index if not exists restaurante_mesas_qr_token_uq on public.restaurante_mesas (qr_token) where qr_token is not null;
alter table public.restaurante_comanda_items add column if not exists qr_pedido_id uuid;
create index if not exists restaurante_comanda_items_qr_idx on public.restaurante_comanda_items (qr_pedido_id) where qr_pedido_id is not null;

-- ---------- 2) Configuración por negocio ----------
create table if not exists public.restaurante_qr_config (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  activo boolean not null default false,
  mensaje text check (mensaje is null or length(mensaje) <= 200),
  max_unidades integer not null default 40 check (max_unidades between 1 and 200),
  vence_min integer not null default 20 check (vence_min between 5 and 180),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.restaurante_qr_config enable row level security;
create policy restaurante_qr_config_own on public.restaurante_qr_config for all to authenticated
  using (auth_user_id = (select auth.uid())) with check (auth_user_id = (select auth.uid()));
revoke all on public.restaurante_qr_config from anon;

-- ---------- 3) Menú público (lista que el negocio ELIGE; nada se publica solo) ----------
create table if not exists public.restaurante_qr_menu (
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  producto_id uuid not null references public.productos(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (auth_user_id, producto_id)
);
alter table public.restaurante_qr_menu enable row level security;
create policy restaurante_qr_menu_own on public.restaurante_qr_menu for all to authenticated
  using (auth_user_id = (select auth.uid())) with check (auth_user_id = (select auth.uid()));
revoke all on public.restaurante_qr_menu from anon;

-- ---------- 4) Pedidos por confirmar ----------
create table if not exists public.restaurante_qr_pedidos (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  mesa_id uuid not null references public.restaurante_mesas(id) on delete cascade,
  ref text not null check (length(ref) between 8 and 80),
  estado text not null default 'por_confirmar' check (estado in ('por_confirmar', 'confirmado', 'rechazado', 'vencido')),
  items jsonb not null default '[]'::jsonb,
  unidades integer not null default 0,
  total numeric(14,2) not null default 0,
  cliente text,
  nota text,
  motivo text,
  comanda_id uuid references public.restaurante_comandas(id) on delete set null,
  resuelto_por text,
  resuelto_en timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists restaurante_qr_pedidos_ref_uq on public.restaurante_qr_pedidos (auth_user_id, ref);
create index if not exists restaurante_qr_pedidos_estado_idx on public.restaurante_qr_pedidos (auth_user_id, estado, created_at);
create index if not exists restaurante_qr_pedidos_mesa_idx on public.restaurante_qr_pedidos (mesa_id, created_at);
alter table public.restaurante_qr_pedidos enable row level security;
-- Solo lectura para el negocio (se escribe únicamente con las funciones de abajo).
create policy restaurante_qr_pedidos_ver on public.restaurante_qr_pedidos for select to authenticated using (auth_user_id = (select auth.uid()));
revoke all on public.restaurante_qr_pedidos from anon;
revoke insert, update, delete on public.restaurante_qr_pedidos from authenticated;

do $$ begin
  begin alter table public.restaurante_comanda_items add constraint restaurante_comanda_items_qr_fk
    foreign key (qr_pedido_id) references public.restaurante_qr_pedidos(id) on delete set null;
  exception when duplicate_object then null; end;
end $$;

-- ---------- 5) Ayudas internas ----------
-- Mesa + negocio a partir del código del QR (o nada). Solo si el negocio tiene el módulo y los pedidos QR encendidos.
create or replace function public._restaurante_qr_mesa(p_token text)
returns table (mesa_id uuid, auth_user_id uuid, numero text, motivo text)
language plpgsql stable security definer set search_path = public as $$
declare m record; v_cfg record; v_emp record;
begin
  if p_token is null or length(p_token) < 16 or length(p_token) > 80 then return query select null::uuid, null::uuid, null::text, 'qr'::text; return; end if;
  select id, restaurante_mesas.auth_user_id as uid, restaurante_mesas.numero as num, activo, estado into m from restaurante_mesas where qr_token = p_token;
  if m.id is null or not m.activo then return query select null::uuid, null::uuid, null::text, 'qr'::text; return; end if;
  select coalesce(usa_modulo_restaurante, false) as ok into v_emp from configuracion_empresa where configuracion_empresa.auth_user_id = m.uid;
  select c.activo into v_cfg from restaurante_qr_config c where c.auth_user_id = m.uid;
  if not coalesce(v_emp.ok, false) or not coalesce(v_cfg.activo, false) then return query select null::uuid, null::uuid, null::text, 'pausado'::text; return; end if;
  if m.estado = 'bloqueada' then return query select null::uuid, null::uuid, null::text, 'mesa'::text; return; end if;
  return query select m.id, m.uid, m.num, null::text;
end $$;
revoke all on function public._restaurante_qr_mesa(text) from public, anon, authenticated;

-- Los pedidos sin atender pasan a "vencido" (para que un pedido de broma no se quede esperando para siempre).
create or replace function public._restaurante_qr_vencer(p_uid uuid)
returns void language sql security definer set search_path = public as $$
  update restaurante_qr_pedidos p set estado = 'vencido', resuelto_en = now(), resuelto_por = 'Sistema (sin atender)'
   where p.auth_user_id = p_uid and p.estado = 'por_confirmar'
     and p.created_at < now() - make_interval(mins => coalesce((select c.vence_min from restaurante_qr_config c where c.auth_user_id = p_uid), 20))
$$;
revoke all on function public._restaurante_qr_vencer(uuid) from public, anon, authenticated;

-- ---------- 6) Funciones PÚBLICAS (el cliente en su celular; sin sesión) ----------
-- Menú de la mesa
create or replace function public.restaurante_qr_menu(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m record; v_cfg record; v_emp record;
begin
  select * into m from public._restaurante_qr_mesa(p_token);
  if m.mesa_id is null then return jsonb_build_object('ok', false, 'motivo', coalesce(m.motivo, 'qr')); end if;
  select nombre_comercial, logo_principal_url, moneda into v_emp from configuracion_empresa where auth_user_id = m.auth_user_id;
  select mensaje, max_unidades into v_cfg from restaurante_qr_config where auth_user_id = m.auth_user_id;
  return jsonb_build_object('ok', true, 'negocio', v_emp.nombre_comercial, 'logo', v_emp.logo_principal_url, 'moneda', coalesce(v_emp.moneda, 'C$'),
    'mesa', m.numero, 'mensaje', v_cfg.mensaje, 'max_unidades', v_cfg.max_unidades,
    'productos', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre, 'descripcion', left(p.descripcion, 200),
                              'categoria', coalesce(nullif(btrim(p.categoria), ''), 'Otros'), 'precio', p.precio, 'imagen', p.imagen_url)
                              order by coalesce(nullif(btrim(p.categoria), ''), 'Otros'), p.nombre)
                           from restaurante_qr_menu q join productos p on p.id = q.producto_id
                          where q.auth_user_id = m.auth_user_id and p.auth_user_id = m.auth_user_id and p.activo
                            and coalesce(p.es_materia_prima, false) = false and p.tipo in ('producto', 'servicio') and coalesce(p.precio, 0) > 0), '[]'::jsonb));
end $$;

-- Hacer el pedido (queda POR CONFIRMAR; no toca comandas ni cocina)
create or replace function public.restaurante_qr_pedir(p_token text, p_cliente text, p_nota text, p_items jsonb, p_ref text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m record; v_cfg record; v_ref text := left(nullif(btrim(coalesce(p_ref, '')), ''), 80); v_cli text := left(nullif(btrim(coalesce(p_cliente, '')), ''), 60);
  v_nota text := left(nullif(btrim(coalesce(p_nota, '')), ''), 200); x jsonb; p record; v_cant integer; v_total numeric := 0; v_uni integer := 0; v_lineas jsonb := '[]'::jsonb;
  v_prev record; v_pend integer; v_rec integer; v_id uuid; v_vistos uuid[] := '{}'; v_pid uuid;
begin
  select * into m from public._restaurante_qr_mesa(p_token);
  if m.mesa_id is null then return jsonb_build_object('ok', false, 'motivo', coalesce(m.motivo, 'qr')); end if;
  if v_ref is null or length(v_ref) < 8 then return jsonb_build_object('ok', false, 'motivo', 'datos'); end if;
  perform pg_advisory_xact_lock(hashtextextended('n360_qr:' || m.mesa_id::text, 0));
  -- Mismo pedido enviado dos veces (doble toque / se cortó la señal): se devuelve el que ya existe.
  select id, estado into v_prev from restaurante_qr_pedidos where auth_user_id = m.auth_user_id and ref = v_ref;
  if v_prev.id is not null then return jsonb_build_object('ok', true, 'repetido', true, 'estado', v_prev.estado); end if;
  select max_unidades into v_cfg from restaurante_qr_config where auth_user_id = m.auth_user_id;
  perform public._restaurante_qr_vencer(m.auth_user_id);
  select count(*) into v_pend from restaurante_qr_pedidos where mesa_id = m.mesa_id and estado = 'por_confirmar';
  if v_pend >= 2 then return jsonb_build_object('ok', false, 'motivo', 'pendientes'); end if;
  select count(*) into v_rec from restaurante_qr_pedidos where mesa_id = m.mesa_id and created_at > now() - interval '10 minutes';
  if v_rec >= 8 then return jsonb_build_object('ok', false, 'motivo', 'muchos'); end if;
  select count(*) into v_rec from restaurante_qr_pedidos where auth_user_id = m.auth_user_id and estado = 'por_confirmar';
  if v_rec >= 60 then return jsonb_build_object('ok', false, 'motivo', 'muchos'); end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 40 then
    return jsonb_build_object('ok', false, 'motivo', 'vacio'); end if;
  -- Revisar TODO antes de guardar; el precio y el nombre salen del servidor, nunca del celular.
  for x in select * from jsonb_array_elements(p_items) loop
    begin v_cant := (x ->> 'cantidad')::integer; v_pid := (x ->> 'producto_id')::uuid;
    exception when others then return jsonb_build_object('ok', false, 'motivo', 'datos'); end;
    if v_cant is null or v_cant < 1 or v_cant > 30 then return jsonb_build_object('ok', false, 'motivo', 'cantidad'); end if;
    if v_pid = any(v_vistos) then return jsonb_build_object('ok', false, 'motivo', 'datos'); end if;
    v_vistos := v_vistos || v_pid;
    select p2.id, p2.nombre, p2.precio into p from restaurante_qr_menu q join productos p2 on p2.id = q.producto_id
     where q.auth_user_id = m.auth_user_id and q.producto_id = v_pid and p2.auth_user_id = m.auth_user_id and p2.activo
       and coalesce(p2.es_materia_prima, false) = false and p2.tipo in ('producto', 'servicio') and coalesce(p2.precio, 0) > 0;
    if p.id is null then return jsonb_build_object('ok', false, 'motivo', 'producto'); end if;
    v_total := v_total + v_cant * p.precio; v_uni := v_uni + v_cant;
    v_lineas := v_lineas || jsonb_build_array(jsonb_build_object('producto_id', p.id, 'nombre', p.nombre, 'precio', p.precio, 'cantidad', v_cant,
                                 'nota', left(nullif(btrim(coalesce(x ->> 'nota', '')), ''), 120)));
  end loop;
  if v_uni > coalesce(v_cfg.max_unidades, 40) then return jsonb_build_object('ok', false, 'motivo', 'cantidad', 'max', coalesce(v_cfg.max_unidades, 40)); end if;
  insert into restaurante_qr_pedidos (auth_user_id, mesa_id, ref, items, unidades, total, cliente, nota)
  values (m.auth_user_id, m.mesa_id, v_ref, v_lineas, v_uni, round(v_total, 2), v_cli, v_nota) returning id into v_id;
  return jsonb_build_object('ok', true, 'estado', 'por_confirmar', 'total', round(v_total, 2), 'unidades', v_uni);
end $$;

-- Cómo va el pedido (para la pantalla del cliente)
create or replace function public.restaurante_qr_estado(p_token text, p_ref text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m record; pd record; v_vence integer; v_tot integer; v_listos integer;
begin
  select * into m from public._restaurante_qr_mesa(p_token);
  if m.mesa_id is null then return jsonb_build_object('ok', false, 'motivo', coalesce(m.motivo, 'qr')); end if;
  select * into pd from restaurante_qr_pedidos where auth_user_id = m.auth_user_id and mesa_id = m.mesa_id and ref = left(coalesce(p_ref, ''), 80);
  if pd.id is null then return jsonb_build_object('ok', true, 'estado', 'no_existe'); end if;
  select coalesce(vence_min, 20) into v_vence from restaurante_qr_config where auth_user_id = m.auth_user_id;
  if pd.estado = 'por_confirmar' then
    if pd.created_at < now() - make_interval(mins => coalesce(v_vence, 20)) then return jsonb_build_object('ok', true, 'estado', 'vencido'); end if;
    return jsonb_build_object('ok', true, 'estado', 'esperando');
  end if;
  if pd.estado = 'rechazado' then return jsonb_build_object('ok', true, 'estado', 'rechazado', 'motivo', pd.motivo); end if;
  if pd.estado = 'vencido' then return jsonb_build_object('ok', true, 'estado', 'vencido'); end if;
  select count(*) filter (where estado <> 'cancelado'), count(*) filter (where estado in ('listo', 'entregado')) into v_tot, v_listos
    from restaurante_comanda_items where qr_pedido_id = pd.id;
  return jsonb_build_object('ok', true, 'estado', case when v_tot = 0 then 'cancelado' when v_listos >= v_tot then 'listo' else 'preparando' end);
end $$;

-- ---------- 7) Funciones del PERSONAL (con sesión) ----------
-- Pedidos por confirmar de hoy (y vence los viejos)
create or replace function public.restaurante_qr_pendientes()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'no autenticado'; end if;
  perform public._restaurante_qr_vencer(v_uid);
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'mesa_id', p.mesa_id, 'mesa', m.numero, 'zona', m.zona, 'items', p.items, 'unidades', p.unidades,
                        'total', p.total, 'cliente', p.cliente, 'nota', p.nota, 'creado', p.created_at) order by p.created_at)
                     from restaurante_qr_pedidos p join restaurante_mesas m on m.id = p.mesa_id
                    where p.auth_user_id = v_uid and p.estado = 'por_confirmar'), '[]'::jsonb);
end $$;

-- CONFIRMAR: crea o amplía la comanda de la mesa y la envía a cocina (misma lógica de "Enviar a cocina").
create or replace function public.restaurante_qr_confirmar(p_pedido_id uuid, p_quien text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); pd record; c record; mz record; x jsonb; p record; v_ronda integer; v_nueva boolean := false; v_com uuid; v_vence integer;
  v_quien text := left(nullif(btrim(coalesce(p_quien, '')), ''), 100);
begin
  if v_uid is null then raise exception 'no autenticado'; end if;
  if not exists (select 1 from configuracion_empresa where auth_user_id = v_uid and usa_modulo_restaurante) then
    return jsonb_build_object('ok', false, 'motivo', 'desactivado'); end if;
  select * into pd from restaurante_qr_pedidos where id = p_pedido_id and auth_user_id = v_uid for update;
  if pd.id is null then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if pd.estado = 'confirmado' then return jsonb_build_object('ok', true, 'ya', true, 'comanda_id', pd.comanda_id); end if;
  if pd.estado <> 'por_confirmar' then return jsonb_build_object('ok', false, 'motivo', pd.estado); end if;
  select coalesce(vence_min, 20) into v_vence from restaurante_qr_config where auth_user_id = v_uid;
  if pd.created_at < now() - make_interval(mins => coalesce(v_vence, 20)) then
    update restaurante_qr_pedidos set estado = 'vencido', resuelto_en = now(), resuelto_por = 'Sistema (sin atender)' where id = pd.id;
    return jsonb_build_object('ok', false, 'motivo', 'vencido');
  end if;
  select * into mz from restaurante_mesas where id = pd.mesa_id and auth_user_id = v_uid for update;
  if mz.id is null or not mz.activo then return jsonb_build_object('ok', false, 'motivo', 'mesa'); end if;
  -- Los platillos tienen que seguir existiendo y activos (si no, se rechaza el pedido y se avisa al cliente).
  for x in select * from jsonb_array_elements(pd.items) loop
    select id into p from productos where id = (x ->> 'producto_id')::uuid and auth_user_id = v_uid and activo;
    if p.id is null then return jsonb_build_object('ok', false, 'motivo', 'producto', 'nombre', x ->> 'nombre'); end if;
  end loop;
  -- Comanda abierta de la mesa (si no hay, se crea y la mesa pasa a ocupada).
  select * into c from restaurante_comandas where mesa_id = pd.mesa_id and auth_user_id = v_uid and estado in ('abierta', 'enviada', 'lista')
   order by created_at desc limit 1 for update;
  if c.id is null then
    insert into restaurante_comandas (auth_user_id, mesa_id, mesero_nombre, numero_comensales, estado, notas, ronda_actual)
    values (v_uid, pd.mesa_id, left('Pedido QR' || coalesce(' · ' || v_quien, ''), 120), 1, 'enviada',
            left('Pedido por QR' || coalesce(' de ' || pd.cliente, '') || coalesce(' — ' || pd.nota, ''), 300), 1)
    returning id into v_com;
    v_ronda := 1; v_nueva := true;
    update restaurante_mesas set estado = 'ocupada', en_este_estado_desde = now(), updated_at = now() where id = mz.id;
  else
    v_com := c.id;
    v_ronda := case when c.estado <> 'abierta' then coalesce(c.ronda_actual, 1) + 1 else 1 end;
    update restaurante_comandas set estado = 'enviada', ronda_actual = v_ronda, updated_at = now() where id = c.id;
    if mz.estado <> 'ocupada' then update restaurante_mesas set estado = 'ocupada', en_este_estado_desde = now(), updated_at = now() where id = mz.id; end if;
  end if;
  for x in select * from jsonb_array_elements(pd.items) loop
    insert into restaurante_comanda_items (auth_user_id, comanda_id, producto_id, nombre_producto, cantidad, precio_unitario, modificadores, estado, ronda, qr_pedido_id)
    values (v_uid, v_com, (x ->> 'producto_id')::uuid, x ->> 'nombre', (x ->> 'cantidad')::numeric, (x ->> 'precio')::numeric,
            nullif(x ->> 'nota', ''), 'en_preparacion', v_ronda, pd.id);
  end loop;
  update restaurante_qr_pedidos set estado = 'confirmado', comanda_id = v_com, resuelto_por = v_quien, resuelto_en = now() where id = pd.id;
  return jsonb_build_object('ok', true, 'comanda_id', v_com, 'ronda', v_ronda, 'nueva', v_nueva, 'mesa', mz.numero);
end $$;

-- RECHAZAR: no pasa nada en comandas ni cocina.
create or replace function public.restaurante_qr_rechazar(p_pedido_id uuid, p_motivo text default null, p_quien text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); pd record;
begin
  if v_uid is null then raise exception 'no autenticado'; end if;
  select * into pd from restaurante_qr_pedidos where id = p_pedido_id and auth_user_id = v_uid for update;
  if pd.id is null then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if pd.estado = 'rechazado' then return jsonb_build_object('ok', true, 'ya', true); end if;
  if pd.estado <> 'por_confirmar' then return jsonb_build_object('ok', false, 'motivo', pd.estado); end if;
  update restaurante_qr_pedidos set estado = 'rechazado', motivo = left(nullif(btrim(coalesce(p_motivo, '')), ''), 200),
         resuelto_por = left(nullif(btrim(coalesce(p_quien, '')), ''), 100), resuelto_en = now() where id = pd.id;
  return jsonb_build_object('ok', true);
end $$;

-- Mesas con su código QR (crea el código si falta). No incluye la mesa "Autoservicio".
create or replace function public.restaurante_qr_mesas()
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'no autenticado'; end if;
  if not exists (select 1 from configuracion_empresa where auth_user_id = v_uid and usa_modulo_restaurante) then return '[]'::jsonb; end if;
  update restaurante_mesas set qr_token = replace(gen_random_uuid()::text, '-', '') where auth_user_id = v_uid and activo and qr_token is null and numero <> 'Autoservicio';
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'numero', numero, 'zona', coalesce(nullif(zona_personalizada, ''), zona), 'token', qr_token) order by numero)
                     from restaurante_mesas where auth_user_id = v_uid and activo and numero <> 'Autoservicio' and qr_token is not null), '[]'::jsonb);
end $$;

-- Cambiar el código de UNA mesa (el QR impreso anterior deja de funcionar).
create or replace function public.restaurante_qr_regenerar(p_mesa_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_tok text := replace(gen_random_uuid()::text, '-', '');
begin
  if v_uid is null then raise exception 'no autenticado'; end if;
  update restaurante_mesas set qr_token = v_tok, updated_at = now() where id = p_mesa_id and auth_user_id = v_uid and numero <> 'Autoservicio';
  if not found then return jsonb_build_object('ok', false, 'motivo', 'mesa'); end if;
  return jsonb_build_object('ok', true, 'token', v_tok);
end $$;

-- Guardar el menú público (reemplaza la lista; solo productos propios y vendibles).
create or replace function public.restaurante_qr_menu_guardar(p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_n integer;
begin
  if v_uid is null then raise exception 'no autenticado'; end if;
  if not exists (select 1 from configuracion_empresa where auth_user_id = v_uid and usa_modulo_restaurante) then return jsonb_build_object('ok', false, 'motivo', 'desactivado'); end if;
  if coalesce(array_length(p_ids, 1), 0) > 1500 then return jsonb_build_object('ok', false, 'motivo', 'muchos'); end if;
  delete from restaurante_qr_menu where auth_user_id = v_uid and not (producto_id = any(coalesce(p_ids, '{}'::uuid[])));
  insert into restaurante_qr_menu (auth_user_id, producto_id)
  select v_uid, p.id from productos p where p.auth_user_id = v_uid and p.id = any(coalesce(p_ids, '{}'::uuid[])) and p.activo
     and coalesce(p.es_materia_prima, false) = false and p.tipo in ('producto', 'servicio') and coalesce(p.precio, 0) > 0
  on conflict do nothing;
  select count(*) into v_n from restaurante_qr_menu where auth_user_id = v_uid;
  return jsonb_build_object('ok', true, 'total', v_n);
end $$;

-- ---------- 8) Permisos ----------
revoke all on function public.restaurante_qr_menu(text) from public;
revoke all on function public.restaurante_qr_pedir(text, text, text, jsonb, text) from public;
revoke all on function public.restaurante_qr_estado(text, text) from public;
grant execute on function public.restaurante_qr_menu(text) to anon, authenticated;
grant execute on function public.restaurante_qr_pedir(text, text, text, jsonb, text) to anon, authenticated;
grant execute on function public.restaurante_qr_estado(text, text) to anon, authenticated;

revoke all on function public.restaurante_qr_pendientes() from public, anon;
revoke all on function public.restaurante_qr_confirmar(uuid, text) from public, anon;
revoke all on function public.restaurante_qr_rechazar(uuid, text, text) from public, anon;
revoke all on function public.restaurante_qr_mesas() from public, anon;
revoke all on function public.restaurante_qr_regenerar(uuid) from public, anon;
revoke all on function public.restaurante_qr_menu_guardar(uuid[]) from public, anon;
grant execute on function public.restaurante_qr_pendientes() to authenticated;
grant execute on function public.restaurante_qr_confirmar(uuid, text) to authenticated;
grant execute on function public.restaurante_qr_rechazar(uuid, text, text) to authenticated;
grant execute on function public.restaurante_qr_mesas() to authenticated;
grant execute on function public.restaurante_qr_regenerar(uuid) to authenticated;
grant execute on function public.restaurante_qr_menu_guardar(uuid[]) to authenticated;

-- ---------- 9) En vivo (Realtime): mesas, comandas, platillos y pedidos QR ----------
do $$
declare t text;
begin
  foreach t in array array['restaurante_qr_pedidos', 'restaurante_mesas', 'restaurante_comandas', 'restaurante_comanda_items'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- DESHACER (si algo fallara): drop table public.restaurante_qr_pedidos, public.restaurante_qr_menu, public.restaurante_qr_config cascade;
--   drop function public.restaurante_qr_* ; alter table public.restaurante_mesas drop column qr_token;
--   alter table public.restaurante_comanda_items drop column qr_pedido_id;
