-- ============================================================
-- Etapa 0 · Motor de rubros (perfiles de rubro)
-- No cambia nada de ninguna cuenta: solo crea el catálogo de rubros,
-- el registro de rubros por cuenta y las funciones que los aplican.
-- Los 39 interruptores de configuracion_empresa siguen siendo lo que
-- leen las pantallas; el motor solo los enciende/apaga con reglas:
--   * agregar un rubro enciende sus interruptores y ANOTA cuáles encendió él;
--   * quitarlo apaga su módulo principal y solo lo que él mismo encendió,
--     y nunca algo que otro rubro elegido necesita;
--   * todo queda en una bitácora con el antes y el después (se puede deshacer);
--   * Clásico, Catálogo360 y Base no pasan por el motor.
-- ============================================================

create table if not exists public.rubros_catalogo (
  clave           text primary key check (clave ~ '^[a-z][a-z0-9_]{1,40}$'),
  nombre          text not null check (length(btrim(nombre)) between 2 and 60),
  icono           text not null default '🧩',
  descripcion     text not null default '',
  orden           int  not null default 100,
  activo          boolean not null default true,
  planes          text[] not null default array['negocio','empresa'],   -- planes que lo pueden usar
  flag_principal  text,                                                 -- módulo que lo identifica (se apaga al quitarlo)
  flags           text[] not null default '{}',                         -- interruptores que necesita encendidos
  funciones       text[] not null default '{}',                         -- funciones nuevas (desde la etapa 2)
  vocabulario     jsonb not null default '{}'::jsonb,
  menu            jsonb not null default '[]'::jsonb,
  inicio          jsonb not null default '[]'::jsonb,
  datos_arranque  jsonb not null default '{}'::jsonb,
  web_modo        text,
  choques         jsonb not null default '[]'::jsonb,
  actualizado_en  timestamptz not null default now(),
  actualizado_por text
);

create table if not exists public.cuenta_rubros (
  auth_user_id     uuid not null,
  rubro            text not null references public.rubros_catalogo(clave),
  principal        boolean not null default false,
  flags_encendidos text[] not null default '{}',   -- lo que el motor encendió por este rubro
  creado_en        timestamptz not null default now(),
  creado_por       text,
  primary key (auth_user_id, rubro)
);
create unique index if not exists cuenta_rubros_un_principal on public.cuenta_rubros(auth_user_id) where principal;

create table if not exists public.cuenta_funciones_apagadas (
  auth_user_id uuid not null,
  funcion      text not null,
  apagada_en   timestamptz not null default now(),
  primary key (auth_user_id, funcion)
);

create table if not exists public.rubros_bitacora (
  id            bigserial primary key,
  auth_user_id  uuid not null,
  rubros_antes  jsonb not null,
  rubros_despues jsonb not null,
  flags_antes   jsonb not null,     -- solo los interruptores que cambiaron
  flags_despues jsonb not null,
  hecho_por     text,
  hecho_en      timestamptz not null default now(),
  deshecho_en   timestamptz
);
create index if not exists rubros_bitacora_cuenta on public.rubros_bitacora(auth_user_id, id desc);

alter table public.rubros_catalogo enable row level security;
alter table public.cuenta_rubros enable row level security;
alter table public.cuenta_funciones_apagadas enable row level security;
alter table public.rubros_bitacora enable row level security;
-- Lectura: el catálogo lo ve cualquier usuario con sesión; lo de cada cuenta, solo esa cuenta. Escritura: solo por funciones.
drop policy if exists rubros_catalogo_leer on public.rubros_catalogo;
create policy rubros_catalogo_leer on public.rubros_catalogo for select to authenticated using (true);
drop policy if exists cuenta_rubros_leer on public.cuenta_rubros;
create policy cuenta_rubros_leer on public.cuenta_rubros for select to authenticated using (auth_user_id = auth.uid());
drop policy if exists cuenta_funciones_leer on public.cuenta_funciones_apagadas;
create policy cuenta_funciones_leer on public.cuenta_funciones_apagadas for select to authenticated using (auth_user_id = auth.uid());
revoke insert, update, delete on public.rubros_catalogo, public.cuenta_rubros, public.cuenta_funciones_apagadas, public.rubros_bitacora from anon, authenticated;
revoke all on public.rubros_bitacora from anon, authenticated;

-- ---------- Fichas: General + los rubros que ya existen (encienden EXACTAMENTE lo mismo que hoy) ----------
insert into public.rubros_catalogo(clave, nombre, icono, descripcion, orden, planes, flag_principal, flags, web_modo) values
 ('general',         'General',             '🏪', 'El sistema completo para cualquier negocio, sin herramientas especiales.', 0,  array['negocio','empresa'], null, '{}', 'catalogo'),
 ('restaurante',     'Restaurante',         '🍽️', 'Mesas, comandas y cocina.',                     10, array['negocio','empresa'], 'usa_modulo_restaurante', array['usa_modulo_restaurante'], 'pedido'),
 ('heladeria',       'Heladería',           '🍦', 'Restaurante con sabores y presentaciones de helado.', 11, array['negocio','empresa'], 'usa_modulo_heladeria', array['usa_modulo_restaurante','usa_modulo_heladeria'], 'pedido'),
 ('farmacia',        'Farmacia',            '💊', 'Lotes, vencimientos y recetas.',                20, array['negocio','empresa'], 'usa_modulo_farmacia', array['usa_modulo_farmacia','usa_farmacia_fase2','maneja_lotes_vencimiento'], 'catalogo'),
 ('hotel',           'Hotel',               '🛏️', 'Habitaciones, reservas y huéspedes.',           30, array['negocio','empresa'], 'usa_modulo_hotel', array['usa_modulo_hotel'], 'estadia'),
 ('taller',          'Taller mecánico',     '🔧', 'Órdenes, vehículos y presupuestos.',            40, array['negocio','empresa'], 'usa_modulo_taller', array['usa_modulo_taller'], 'catalogo'),
 ('veterinaria',     'Veterinaria',         '🐾', 'Mascotas, vacunas y agenda.',                   50, array['negocio','empresa'], 'usa_modulo_veterinaria', array['usa_modulo_veterinaria','maneja_lotes_vencimiento'], 'cita'),
 ('clinica',         'Clínica',             '🏥', 'Pacientes, expedientes y sala.',                60, array['empresa'],           'usa_modulo_clinica', array['usa_modulo_clinica','maneja_lotes_vencimiento'], 'cita'),
 ('panaderia',       'Panadería',           '🥖', 'Producción diaria y pedidos.',                  70, array['negocio','empresa'], 'usa_modulo_panaderia', array['usa_modulo_panaderia'], 'pedido'),
 ('agroservicio',    'Agroservicio',        '🌾', 'Lotes, presentaciones y fiado.',                80, array['negocio','empresa'], 'usa_modulo_agro', array['usa_modulo_agro','maneja_lotes_vencimiento','usa_modulo_fiados','maneja_presentaciones'], 'catalogo'),
 ('insumos_medicos', 'Insumos médicos',     '🩺', 'Lotes y vencimientos de insumos.',              90, array['negocio','empresa'], 'usa_modulo_insumos', array['usa_modulo_insumos','maneja_lotes_vencimiento'], 'catalogo'),
 ('transporte',      'Transporte de carga', '🚛', 'Flota, conductores, órdenes y fronteras.',      100, array['empresa'],          'usa_modulo_transporte', array['usa_modulo_transporte'], 'consulta'),
 ('mensajeria',      'Mensajería',          '📦', 'Envíos, repartidores y liquidaciones.',         110, array['empresa'],          'usa_modulo_mensajeria', array['usa_modulo_mensajeria'], 'consulta'),
 ('microfinanciera', 'Microfinanciera',     '💼', 'Préstamos, cobradores y cartera.',              120, array['empresa'],          'usa_modulo_microfinanciera', array['usa_modulo_microfinanciera'], null),
 ('agua_potable',    'Agua potable',        '💧', 'Abonados, lecturas y cobros.',                  130, array['negocio','empresa'], 'usa_modulo_agua', array['usa_modulo_agua'], 'consulta'),
 ('diseno',          'Diseño / Imprenta / Fotografía', '🎨', 'Trabajos por encargo, pruebas y entregas.', 140, array['negocio','empresa'], 'usa_modulo_diseno', array['usa_modulo_diseno'], 'catalogo')
on conflict (clave) do nothing;

-- ---------- Ayudas ----------
-- Interruptores válidos: columnas booleanas usa_* / maneja_* de configuracion_empresa
create or replace function public._rubro_flags_validos()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(a.attname::text order by a.attname), '{}') from pg_attribute a
   where a.attrelid = 'public.configuracion_empresa'::regclass and a.attnum > 0 and not a.attisdropped
     and a.atttypid = 'boolean'::regtype and (a.attname like 'usa\_%' or a.attname like 'maneja\_%');
$$;

-- Lee los interruptores de una cuenta como jsonb {flag: bool}
create or replace function public._rubro_flags_de(p_uid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with v as (select public._rubro_flags_validos() l)
  select coalesce((select jsonb_object_agg(e.k, coalesce(e.v = 'true'::jsonb, false))
     from configuracion_empresa c, v, jsonb_each(to_jsonb(c)) e(k, v)
    where c.auth_user_id = p_uid and e.k = any(v.l)), '{}'::jsonb);
$$;

-- Núcleo: aplica la lista de rubros a UNA cuenta. Sin revisar plan (eso lo hace rubro_aplicar).
-- Devuelve {cambios:{flag:[antes,despues]}, rubros_antes, rubros_despues, bitacora_id}
create or replace function public._rubro_aplicar_cuenta(p_uid uuid, p_rubros text[], p_principal text, p_por text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_validos text[] := public._rubro_flags_validos();
  v_nuevos text[]; v_viejos text[]; r record; f text; v_actual jsonb; v_final jsonb;
  v_on text[] := '{}'; v_off text[] := '{}'; v_rest text[] := '{}'; v_enc text[];
  v_antes jsonb := '{}'; v_despues jsonb := '{}'; v_rub_antes jsonb; v_rub_despues jsonb; v_id bigint; v_sql text;
begin
  perform pg_advisory_xact_lock(hashtext('n360_rubros:' || p_uid::text));
  if not exists (select 1 from configuracion_empresa where auth_user_id = p_uid) then
    raise exception 'La cuenta no tiene configuración.' using errcode = 'P0001';
  end if;
  -- normaliza: sin repetidos, sin 'general' (General = sin rubros)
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
  v_actual := public._rubro_flags_de(p_uid);

  -- interruptores que NO se apagan: el módulo principal de cada rubro que queda o llega,
  -- y lo que encendió el motor por un rubro que se queda (nunca lo que el dueño tenía de antes)
  select coalesce(array_agg(distinct fl), '{}') into v_rest from (
    select c.flag_principal fl from rubros_catalogo c where c.clave = any(v_nuevos) and c.flag_principal is not null
    union all
    select unnest(cr.flags_encendidos) from cuenta_rubros cr where cr.auth_user_id = p_uid and cr.rubro = any(v_nuevos)) z;

  -- 1) rubros que se quitan: su módulo principal + lo que el motor encendió por ellos, si nadie más lo necesita
  for r in select cr.*, c.flag_principal from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro
            where cr.auth_user_id = p_uid and not (cr.rubro = any(v_nuevos)) loop
    foreach f in array (array_remove(array[r.flag_principal], null) || r.flags_encendidos) loop
      if f = any(v_validos) and not (f = any(v_rest)) and coalesce((v_actual->>f)::boolean, false) and not (f = any(v_off)) then
        v_off := v_off || f;
      end if;
    end loop;
    delete from cuenta_rubros where auth_user_id = p_uid and rubro = r.rubro;
  end loop;

  -- 2) rubros que se agregan: enciende lo que falte y anota qué encendió
  for r in select * from rubros_catalogo c where c.clave = any(v_nuevos) and not (c.clave = any(v_viejos)) order by c.orden loop
    v_enc := '{}';
    foreach f in array r.flags loop
      -- apagado, o a punto de apagarse por un rubro que sale: este rubro lo enciende y lo anota
      if f = any(v_validos) and (not coalesce((v_actual->>f)::boolean, false) or f = any(v_off)) then
        if not (f = any(v_on)) then v_on := v_on || f; end if;
        v_enc := v_enc || f;            -- cada rubro que lo pidió lo anota
      end if;
    end loop;
    insert into cuenta_rubros(auth_user_id, rubro, principal, flags_encendidos, creado_por) values (p_uid, r.clave, false, v_enc, p_por);
  end loop;

  -- 3) principal: el indicado; si no se indica, se conserva el que había; si no hay, el primero
  if p_principal is not null then
    update cuenta_rubros set principal = false where auth_user_id = p_uid and principal and rubro <> p_principal;
    update cuenta_rubros set principal = true where auth_user_id = p_uid and rubro = p_principal and not principal;
  end if;
  if exists (select 1 from cuenta_rubros where auth_user_id = p_uid) and not exists (select 1 from cuenta_rubros where auth_user_id = p_uid and principal) then
    update cuenta_rubros set principal = true where auth_user_id = p_uid and rubro = (select cr.rubro from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro where cr.auth_user_id = p_uid order by c.orden limit 1);
  end if;

  -- 4) escribe solo los interruptores que cambian
  v_off := array(select x from unnest(v_off) x where not (x = any(v_on)));
  v_on := array(select x from unnest(v_on) x where not coalesce((v_actual->>x)::boolean, false));   -- solo lo que de verdad cambia
  if cardinality(v_on) + cardinality(v_off) > 0 then
    v_sql := 'update public.configuracion_empresa set ' ||
      (select string_agg(format('%I = %s', x, b), ', ') from (select unnest(v_on) x, 'true' b union all select unnest(v_off), 'false') s) ||
      ' where auth_user_id = $1';
    execute v_sql using p_uid;
    v_final := public._rubro_flags_de(p_uid);
    -- el candado del plan pudo negarse a encender algo: entonces no se hace nada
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

-- Pública: aplica rubros a una cuenta Negocio/Empresa (y a sus sucursales). Admin o el dueño de esa cuenta.
create or replace function public.rubro_aplicar(p_uid uuid, p_rubros text[], p_principal text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_yo uuid := auth.uid(); v_admin boolean := public.is_admin_activo(); v_central uuid; v_plan text; pc record;
  v_lim int; v_ad int; v_n int; x text; v_por text; v_res jsonb; v_suc jsonb := '[]'; s record;
begin
  if v_yo is null then raise exception 'Sin sesión activa' using errcode = 'P0001'; end if;
  if p_uid is null then raise exception 'Falta la cuenta.' using errcode = 'P0001'; end if;
  v_central := public._plan_cuenta_central(p_uid);
  if v_central <> p_uid then raise exception 'Los rubros se eligen en la cuenta central; las sucursales los heredan.' using errcode = 'P0001'; end if;
  if not v_admin and v_yo <> p_uid then raise exception 'No tienes permiso para cambiar los rubros de esta cuenta.' using errcode = 'P0001'; end if;
  select plan into v_plan from usuarios where auth_user_id = p_uid;
  if v_plan is null or v_plan not in ('negocio', 'empresa') then
    raise exception 'Los rubros son para los planes Negocio y Empresa. Esta cuenta no cambia.' using errcode = 'P0001';
  end if;
  select * into pc from planes_catalogo where clave = v_plan;
  foreach x in array coalesce(p_rubros, '{}') loop
    if x <> 'general' and not exists (select 1 from rubros_catalogo c where c.clave = x and c.activo and v_plan = any(c.planes)) then
      raise exception 'El rubro % no está disponible en el plan %.', x, pc.nombre using errcode = 'P0001';
    end if;
  end loop;
  select count(distinct y) into v_n from unnest(coalesce(p_rubros, '{}')) y where y <> 'general';
  select coalesce(sum(cantidad), 0) into v_ad from cuenta_adicionales where auth_user_id = p_uid and tipo = 'rubro';
  v_lim := coalesce((pc.limites->>'rubros')::int, 0) + v_ad;
  if v_n > v_lim then
    raise exception 'Tu plan % incluye % rubro(s) y elegiste %. Puedes agregar otro por US$% al mes.', pc.nombre, v_lim, v_n,
      coalesce(pc.precios_adicionales->>'rubro', '5') using errcode = 'P0001';
  end if;
  v_por := case when v_admin then 'admin' else 'dueño' end;
  v_res := public._rubro_aplicar_cuenta(p_uid, p_rubros, p_principal, v_por);
  for s in select auth_user_id_sucursal u from sucursales where auth_user_id_central = p_uid and coalesce(es_central, false) = false and auth_user_id_sucursal is not null loop
    if exists (select 1 from configuracion_empresa where auth_user_id = s.u) then
      v_suc := v_suc || jsonb_build_array(public._rubro_aplicar_cuenta(s.u, p_rubros, p_principal, v_por || ' (central)'));
    end if;
  end loop;
  return v_res || jsonb_build_object('sucursales', v_suc);
end $$;

-- Deshacer el último cambio de rubros de una cuenta (solo admin). Restaura interruptores y rubros.
create or replace function public.rubro_deshacer(p_bitacora_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b record; f text; v_sql text; r jsonb;
begin
  if not public.is_admin_activo() then raise exception 'Solo el administrador puede deshacer.' using errcode = 'P0001'; end if;
  select * into b from rubros_bitacora where id = p_bitacora_id for update;
  if b.id is null then raise exception 'No existe ese cambio.' using errcode = 'P0001'; end if;
  if b.deshecho_en is not null then return jsonb_build_object('ok', true, 'ya', true); end if;
  if exists (select 1 from rubros_bitacora where auth_user_id = b.auth_user_id and id > b.id and deshecho_en is null) then
    raise exception 'Hay cambios más nuevos en esta cuenta. Deshaz primero el más reciente.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('n360_rubros:' || b.auth_user_id::text));
  if b.flags_antes <> '{}'::jsonb then
    select 'update public.configuracion_empresa set ' || string_agg(format('%I = %s', k, v), ', ') || ' where auth_user_id = $1'
      into v_sql from jsonb_each_text(b.flags_antes) e(k, v) where k = any(public._rubro_flags_validos());
    if v_sql is not null then execute v_sql using b.auth_user_id; end if;
  end if;
  delete from cuenta_rubros where auth_user_id = b.auth_user_id;
  for r in select * from jsonb_array_elements(b.rubros_antes) loop
    insert into cuenta_rubros(auth_user_id, rubro, principal, flags_encendidos, creado_por)
      values (b.auth_user_id, r->>'rubro', coalesce((r->>'principal')::boolean, false),
              coalesce(array(select jsonb_array_elements_text(r->'flags_encendidos')), '{}'), 'deshacer');
  end loop;
  update rubros_bitacora set deshecho_en = now() where id = b.id;
  return jsonb_build_object('ok', true, 'restaurados', b.flags_antes);
end $$;

-- Rubros que se deducen de los interruptores actuales (para ver y para la prueba de oro). No escribe nada.
create or replace function public.rubro_deducir(p_uid uuid)
returns text[] language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin_activo() and p_uid <> auth.uid() then
    raise exception 'Sin permiso' using errcode = 'P0001';
  end if;
  return (select coalesce(array_agg(c.clave order by c.orden), '{}') from rubros_catalogo c
           where c.flag_principal is not null and coalesce((public._rubro_flags_de(p_uid)->>c.flag_principal)::boolean, false));
end $$;

-- ---------- Panel de administración ----------
create or replace function public.admin_rubros_listar()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin_activo() then raise exception 'Solo administradores' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'rubros', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
                 'cuentas', (select count(*) from cuenta_rubros cr where cr.rubro = c.clave),
                 'cuentas_hoy', (select count(*) from configuracion_empresa ce where c.flag_principal is not null
                                   and coalesce((to_jsonb(ce)->>c.flag_principal)::boolean, false)))
               order by c.orden, c.clave), '[]') from rubros_catalogo c),
    'flags_validos', to_jsonb(public._rubro_flags_validos()),
    'planes', (select coalesce(jsonb_agg(jsonb_build_object('clave', clave, 'nombre', nombre) order by orden), '[]') from planes_catalogo where clave in ('negocio','empresa')),
    'bitacora', (select coalesce(jsonb_agg(to_jsonb(b) order by b.id desc), '[]') from (select * from rubros_bitacora order by id desc limit 50) b));
end $$;

create or replace function public.admin_rubro_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_clave text := lower(btrim(p->>'clave')); v_flags text[]; v_planes text[]; v_fp text; v_validos text[] := public._rubro_flags_validos(); x text; v_mail text;
begin
  if not public.is_admin_activo() then raise exception 'Solo administradores' using errcode = 'P0001'; end if;
  if v_clave is null or v_clave !~ '^[a-z][a-z0-9_]{1,40}$' then raise exception 'La clave debe ser en minúsculas, sin espacios (ej.: barberia).' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p->>'nombre', ''))) < 2 then raise exception 'Escribe el nombre del rubro.' using errcode = 'P0001'; end if;
  v_flags := coalesce(array(select distinct jsonb_array_elements_text(coalesce(p->'flags', '[]'))), '{}');
  v_planes := coalesce(array(select distinct jsonb_array_elements_text(coalesce(p->'planes', '[]'))), '{}');
  v_fp := nullif(btrim(coalesce(p->>'flag_principal', '')), '');
  foreach x in array v_flags loop
    if not (x = any(v_validos)) then raise exception 'El interruptor % no existe.', x using errcode = 'P0001'; end if;
  end loop;
  if v_fp is not null and not (v_fp = any(v_flags)) then raise exception 'El módulo principal debe estar entre los interruptores del rubro.' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(v_planes) y where y not in ('negocio','empresa')) then raise exception 'Plan no válido.' using errcode = 'P0001'; end if;
  if v_clave = 'general' and (cardinality(v_flags) > 0 or v_fp is not null) then raise exception 'General no enciende interruptores: es el sistema tal como está.' using errcode = 'P0001'; end if;
  v_mail := coalesce(auth.jwt()->>'email', 'admin');
  insert into rubros_catalogo(clave, nombre, icono, descripcion, orden, activo, planes, flag_principal, flags, web_modo, actualizado_en, actualizado_por)
  values (v_clave, btrim(p->>'nombre'), coalesce(nullif(btrim(p->>'icono'), ''), '🧩'), left(coalesce(p->>'descripcion', ''), 300),
          coalesce((p->>'orden')::int, 100), coalesce((p->>'activo')::boolean, true), v_planes, v_fp, v_flags, nullif(p->>'web_modo', ''), now(), v_mail)
  on conflict (clave) do update set nombre = excluded.nombre, icono = excluded.icono, descripcion = excluded.descripcion, orden = excluded.orden,
    activo = excluded.activo, planes = excluded.planes, flag_principal = excluded.flag_principal, flags = excluded.flags,
    web_modo = excluded.web_modo, actualizado_en = now(), actualizado_por = v_mail;
  return jsonb_build_object('ok', true, 'clave', v_clave);
end $$;

revoke all on function public._rubro_flags_validos(), public._rubro_flags_de(uuid), public._rubro_aplicar_cuenta(uuid, text[], text, text) from public, anon, authenticated;
revoke all on function public.rubro_aplicar(uuid, text[], text), public.rubro_deshacer(bigint), public.rubro_deducir(uuid),
  public.admin_rubros_listar(), public.admin_rubro_guardar(jsonb) from public, anon;
grant execute on function public.rubro_aplicar(uuid, text[], text), public.rubro_deshacer(bigint), public.rubro_deducir(uuid),
  public.admin_rubros_listar(), public.admin_rubro_guardar(jsonb) to authenticated;
