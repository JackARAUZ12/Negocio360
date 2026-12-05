-- Panel admin → "Alertas al celular" (05-dic-2026).
-- Notificaciones al iPhone (panel agregado a la pantalla de inicio) y a la computadora (Chrome/Edge/Safari).
-- Qué avisa: mensajes de soporte, clientes que pasan a atrasados, resumen del día, descuadres de dinero
-- (Salud de los datos), errores repetidos y clientes nuevos.
-- CANDADOS
--   - Todo es del panel: NO toca datos de ningún negocio (solo LEE usuarios, chats, salud y errores).
--   - Tablas nuevas solo visibles para el administrador activo (RLS con is_admin_activo()).
--   - El generador solo lo corre el servidor (pg_cron); nadie más puede llamarlo.
--   - Cada alerta tiene una "clave" única: nunca se repite el mismo aviso.
--   - Al instalar se marca lo viejo como ya avisado (no llega una avalancha de alertas atrasadas).
--   - La clave secreta y la dirección de la función se guardan en Vault (no en el código).

create extension if not exists pg_net with schema extensions;

create table if not exists public.admin_push_suscripciones (
  id uuid primary key default gen_random_uuid(),
  admin_email text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  dispositivo text,
  activo boolean not null default true,
  fallos int not null default 0,
  ultimo_envio timestamptz,
  created_at timestamptz not null default now()
);
alter table public.admin_push_suscripciones enable row level security;
create policy aps_admin_all on public.admin_push_suscripciones for all to authenticated
  using ((select public.is_admin_activo())) with check ((select public.is_admin_activo()));

create table if not exists public.admin_alertas (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  clave text not null unique,
  titulo text not null,
  cuerpo text,
  url text,
  creado_en timestamptz not null default now(),
  enviada boolean not null default false,
  enviada_en timestamptz,
  resultado text,
  leida boolean not null default false
);
create index if not exists admin_alertas_pend_idx on public.admin_alertas (creado_en) where not enviada;
create index if not exists admin_alertas_fecha_idx on public.admin_alertas (creado_en desc);
alter table public.admin_alertas enable row level security;
create policy aa_admin_select on public.admin_alertas for select to authenticated using ((select public.is_admin_activo()));
create policy aa_admin_update on public.admin_alertas for update to authenticated using ((select public.is_admin_activo())) with check ((select public.is_admin_activo()));

create table if not exists public.admin_alertas_config (
  tipo text primary key,
  activo boolean not null default true,
  nombre text not null,
  descripcion text,
  orden int not null default 0
);
alter table public.admin_alertas_config enable row level security;
create policy aac_admin_select on public.admin_alertas_config for select to authenticated using ((select public.is_admin_activo()));
create policy aac_admin_update on public.admin_alertas_config for update to authenticated using ((select public.is_admin_activo())) with check ((select public.is_admin_activo()));
insert into public.admin_alertas_config (tipo, activo, nombre, descripcion, orden) values
  ('soporte', true, '💬 Mensajes de soporte', 'Cuando un cliente te escribe por Atención al Cliente.', 1),
  ('pago_atrasado', true, '🔴 Pago atrasado', 'Cuando un cliente pasa 2 días de su fecha de pago sin pagar.', 2),
  ('resumen_dia', true, '☀️ Resumen de la mañana', 'A las 7 a. m.: pagos que vencen hoy, atrasados y cuántos negocios trabajaron ayer.', 3),
  ('salud', true, '🧮 Dinero que no cuadra', 'Cuando la revisión de la noche encuentra un descuadre NUEVO en algún negocio.', 4),
  ('errores', true, '⚠️ Error repetido', 'Cuando el mismo error le sale a 3 o más negocios, o 20+ veces en el día.', 5),
  ('cliente_nuevo', true, '🎉 Cliente nuevo', 'Cuando alguien se registra en Negocio360.', 6),
  ('no_molestar', false, '🌙 No molestar de noche', 'De 10 p. m. a 6 a. m. no suena nada; los avisos llegan a las 6 a. m.', 99)
on conflict (tipo) do nothing;

create table if not exists public.admin_alertas_estado (clave text primary key, valor timestamptz);
alter table public.admin_alertas_estado enable row level security;   -- sin políticas: solo el servidor

-- Primer ciclo sin pagar de un cliente: MISMA lógica que getCicloAPagar() del panel (admin.js).
create or replace function public._admin_ciclo_a_pagar(p_creado timestamptz, p_dia_pago smallint, p_ultimo date, p_ciclo text, p_hoy date)
returns date language plpgsql immutable as $$
declare
  reg date := (p_creado at time zone 'America/Managua')::date;
  dia int := case when p_dia_pago between 1 and 31 then p_dia_pago else extract(day from reg)::int end;
  m date;
begin
  if p_creado is null then return null; end if;
  if coalesce(p_ciclo, 'mensual') = 'unico' then
    return case when p_ultimo is null then reg else null end;
  end if;
  if p_ciclo = 'anual' then
    m := make_date(case when p_ultimo is null then extract(year from p_hoy)::int else extract(year from p_ultimo)::int + 1 end, extract(month from reg)::int, 1);
  else
    m := date_trunc('month', coalesce(p_ultimo, p_hoy))::date;
    if p_ultimo is not null then m := (m + interval '1 month')::date; end if;
  end if;
  return m + (least(dia, extract(day from (m + interval '1 month - 1 day'))::int) - 1);
end $$;

-- Genera las alertas (solo el servidor). p_silencioso = true: las deja como "ya avisadas" (instalación).
create or replace function public.admin_alertas_generar(p_silencioso boolean default false)
returns int language plpgsql security definer set search_path to 'public' as $$
declare
  v_hoy date := (now() at time zone 'America/Managua')::date;
  v_hora int := extract(hour from now() at time zone 'America/Managua')::int;
  v_n int := 0; v_k int;
  v_cursor timestamptz; v_max timestamptz;
  r record;
  act text[];
begin
  select coalesce(array_agg(tipo) filter (where activo), '{}') into act from admin_alertas_config;

  create temp table if not exists _aa_cli on commit drop as select null::uuid auth_user_id limit 0;
  truncate _aa_cli;
  insert into _aa_cli
    select u.auth_user_id from usuarios u
    where u.auth_user_id is not null and coalesce(u.email, '') !~* '@negocio360\.internal$'
      and not exists (select 1 from sucursales s where s.es_central = false and s.auth_user_id_sucursal = u.auth_user_id)
      and not exists (select 1 from catalogo_suscripciones c where c.es_independiente and c.auth_user_id = u.auth_user_id)
      and not exists (select 1 from cuentas_prueba p where p.auth_user_id = u.auth_user_id);

  -- 1) Mensajes de soporte (desde el último revisado)
  select valor into v_cursor from admin_alertas_estado where clave = 'soporte';
  if v_cursor is null then v_cursor := now(); insert into admin_alertas_estado values ('soporte', v_cursor) on conflict (clave) do update set valor = excluded.valor; end if;
  select max(created_at) into v_max from mensajes_chat where remitente = 'cliente' and created_at > v_cursor;
  if v_max is not null then
    if 'soporte' = any(act) then
      for r in
        select m.conversacion_id, count(*) n, max(m.created_at) ult,
          (array_agg(case when m.tipo = 'texto' then m.contenido else '📎 ' || coalesce(m.archivo_nombre, 'archivo') end order by m.created_at desc))[1] ultimo,
          coalesce(max(u.nombre_negocio), max(u.nombre), 'Un cliente') neg
        from mensajes_chat m left join usuarios u on u.auth_user_id = m.auth_user_id
        where m.remitente = 'cliente' and m.created_at > v_cursor and m.created_at <= v_max
        group by m.conversacion_id
      loop
        insert into admin_alertas (tipo, clave, titulo, cuerpo, url, enviada, enviada_en, resultado)
        values ('soporte', 'soporte:' || r.conversacion_id || ':' || extract(epoch from r.ult)::bigint,
          '💬 ' || r.neg || ' te escribió', left(coalesce(r.ultimo, ''), 140) || case when r.n > 1 then ' (+' || (r.n - 1) || ' mensajes)' else '' end,
          'admin.html#soporte', p_silencioso, case when p_silencioso then now() end, case when p_silencioso then 'instalación' end)
        on conflict (clave) do nothing;
        get diagnostics v_k = row_count; v_n := v_n + v_k;
      end loop;
    end if;
    update admin_alertas_estado set valor = v_max where clave = 'soporte';
  end if;

  -- 2) Pagos: clientes que pasan a atrasados (2+ días) — uno por cliente y por ciclo
  if 'pago_atrasado' = any(act) then
    for r in
      select u.auth_user_id, coalesce(u.nombre_negocio, u.nombre, 'Cliente') neg, coalesce(u.precio_personalizado, 10) precio, x.vence
      from usuarios u join _aa_cli c on c.auth_user_id = u.auth_user_id
      cross join lateral (select public._admin_ciclo_a_pagar(u.created_at, u.dia_pago, u.fecha_ultimo_pago, u.ciclo_facturacion, v_hoy) vence) x
      where u.plan = 'premium' and u.estado_cuenta = 'activa' and x.vence is not null and v_hoy - x.vence >= 2
    loop
      insert into admin_alertas (tipo, clave, titulo, cuerpo, url, enviada, enviada_en, resultado)
      values ('pago_atrasado', 'atraso:' || r.auth_user_id || ':' || r.vence,
        '🔴 Pago atrasado: ' || r.neg, 'Venció el ' || to_char(r.vence, 'DD/MM') || ' · $' || to_char(r.precio, 'FM999,990.00') || ' por ciclo. Toca para cobrarle por WhatsApp.',
        'admin.html#agenda-cobros', p_silencioso, case when p_silencioso then now() end, case when p_silencioso then 'instalación' end)
      on conflict (clave) do nothing;
      get diagnostics v_k = row_count; v_n := v_n + v_k;
    end loop;
  end if;

  -- 3) Resumen de la mañana (desde las 7 a. m. de Nicaragua, una vez al día)
  if 'resumen_dia' = any(act) and v_hora >= 7 then
    declare n_hoy int; m_hoy numeric; n_atr int; n_trab int; n_tot int;
    begin
      select count(*) filter (where x.vence = v_hoy), coalesce(sum(coalesce(u.precio_personalizado, 10)) filter (where x.vence = v_hoy), 0),
             count(*) filter (where x.vence is not null and (v_hoy - x.vence >= 2 or (u.estado_cuenta = 'suspendida' and v_hoy >= x.vence)))
        into n_hoy, m_hoy, n_atr
      from usuarios u join _aa_cli c on c.auth_user_id = u.auth_user_id
      cross join lateral (select public._admin_ciclo_a_pagar(u.created_at, u.dia_pago, u.fecha_ultimo_pago, u.ciclo_facturacion, v_hoy) vence) x
      where u.plan = 'premium' and u.estado_cuenta <> 'cancelada';
      select count(*) into n_tot from _aa_cli;
      select count(distinct coalesce(s.auth_user_id_central, z.auth_user_id)) into n_trab from (
        select auth_user_id from ventas where created_at >= ((v_hoy - 1)::timestamp at time zone 'America/Managua') and created_at < (v_hoy::timestamp at time zone 'America/Managua')
        union select auth_user_id from auditoria_log where created_at >= ((v_hoy - 1)::timestamp at time zone 'America/Managua') and created_at < (v_hoy::timestamp at time zone 'America/Managua')
      ) z left join sucursales s on s.es_central = false and s.auth_user_id_sucursal = z.auth_user_id
      where coalesce(s.auth_user_id_central, z.auth_user_id) in (select auth_user_id from _aa_cli);
      insert into admin_alertas (tipo, clave, titulo, cuerpo, url, enviada, enviada_en, resultado)
      values ('resumen_dia', 'resumen:' || v_hoy, '☀️ Buenos días — resumen de hoy',
        case when n_hoy > 0 then 'Hoy vencen ' || n_hoy || ' pago' || case when n_hoy > 1 then 's' else '' end || ' ($' || to_char(m_hoy, 'FM999,990.00') || ')' else 'Hoy no vence ningún pago' end
        || ' · Atrasados: ' || n_atr || ' · Ayer trabajaron ' || n_trab || ' de ' || n_tot || ' negocios.',
        'admin.html#agenda-cobros', p_silencioso, case when p_silencioso then now() end, case when p_silencioso then 'instalación' end)
      on conflict (clave) do nothing;
      get diagnostics v_k = row_count; v_n := v_n + v_k;
    end;
  end if;

  -- 4) Salud de los datos: descuadres de dinero NUEVOS en la última revisión
  if 'salud' = any(act) then
    for r in
      select c.id, count(distinct h.auth_user_id) negs, coalesce(sum(abs(h.monto)), 0) monto
      from admin_salud_corridas c join admin_salud_hallazgos h on h.corrida_id = c.id and h.nivel = 'rojo' and h.nuevo
      where c.creado_en > now() - interval '1 day'
        and c.id = (select id from admin_salud_corridas order by creado_en desc limit 1)
      group by c.id
    loop
      insert into admin_alertas (tipo, clave, titulo, cuerpo, url, enviada, enviada_en, resultado)
      values ('salud', 'salud:' || r.id, '🧮 Dinero que no cuadra en ' || r.negs || ' negocio' || case when r.negs > 1 then 's' else '' end,
        'La revisión encontró descuadres nuevos. Toca para ver el detalle en Salud de los datos.',
        'admin.html#salud-datos', p_silencioso, case when p_silencioso then now() end, case when p_silencioso then 'instalación' end)
      on conflict (clave) do nothing;
      get diagnostics v_k = row_count; v_n := v_n + v_k;
    end loop;
  end if;

  -- 5) Errores repetidos hoy (3+ negocios o 20+ veces)
  if 'errores' = any(act) then
    for r in
      select e.firma, count(distinct e.auth_user_id) negs, sum(e.veces) veces, max(e.mensaje) mensaje, max(e.pagina) pagina
      from errores_cliente e where e.dia = v_hoy and not e.resuelto
      group by e.firma having count(distinct e.auth_user_id) >= 3 or sum(e.veces) >= 20
    loop
      insert into admin_alertas (tipo, clave, titulo, cuerpo, url, enviada, enviada_en, resultado)
      values ('errores', 'error:' || r.firma || ':' || v_hoy, '⚠️ Error repetido en ' || r.negs || ' negocio' || case when r.negs > 1 then 's' else '' end || ' (' || r.veces || ' veces)',
        left(coalesce(r.mensaje, ''), 110) || case when r.pagina is not null then ' — ' || left(r.pagina, 40) else '' end,
        'admin.html#errores-vivo', p_silencioso, case when p_silencioso then now() end, case when p_silencioso then 'instalación' end)
      on conflict (clave) do nothing;
      get diagnostics v_k = row_count; v_n := v_n + v_k;
    end loop;
  end if;

  -- 6) Clientes nuevos (últimas 24 h)
  if 'cliente_nuevo' = any(act) then
    for r in
      select u.auth_user_id, coalesce(nullif(u.nombre_negocio, ''), 'Sin nombre de negocio') neg, btrim(coalesce(u.nombre, '') || ' ' || coalesce(u.apellido, '')) nom, u.plan
      from usuarios u join _aa_cli c on c.auth_user_id = u.auth_user_id
      where u.created_at > now() - interval '1 day'
    loop
      insert into admin_alertas (tipo, clave, titulo, cuerpo, url, enviada, enviada_en, resultado)
      values ('cliente_nuevo', 'nuevo:' || r.auth_user_id, '🎉 Cliente nuevo: ' || r.neg,
        coalesce(nullif(r.nom, ''), 'Alguien') || ' se registró' || case when r.plan = 'prueba' then ' (en prueba)' else '' end || '. Dale la bienvenida.',
        'admin.html#users', p_silencioso, case when p_silencioso then now() end, case when p_silencioso then 'instalación' end)
      on conflict (clave) do nothing;
      get diagnostics v_k = row_count; v_n := v_n + v_k;
    end loop;
  end if;

  -- Limpieza: el historial guarda 60 días
  delete from admin_alertas where creado_en < now() - interval '60 days';
  return v_n;
end $$;
revoke all on function public.admin_alertas_generar(boolean) from public, anon, authenticated;
revoke all on function public._admin_ciclo_a_pagar(timestamptz, smallint, date, text, date) from public, anon, authenticated;

-- Llama a la función de envío (solo si hay algo pendiente). URL y clave salen de Vault.
create or replace function public._admin_alertas_disparar()
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_url text; v_sec text;
begin
  if not exists (select 1 from admin_alertas where not enviada) then return; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'alertas_funcion_url';
  select decrypted_secret into v_sec from vault.decrypted_secrets where name = 'alertas_secreto';
  if v_url is null or v_sec is null then return; end if;
  perform net.http_post(url := v_url, body := '{"accion":"enviar"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-alertas-secreto', v_sec), timeout_milliseconds := 25000);
end $$;
revoke all on function public._admin_alertas_disparar() from public, anon, authenticated;

-- Botón "Enviar prueba" del panel (solo administrador): crea la alerta y la dispara de una vez.
create or replace function public.admin_alerta_prueba()
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_dev int;
begin
  if not public.is_admin_activo() then raise exception 'No autorizado.'; end if;
  select count(*) into v_dev from admin_push_suscripciones where activo;
  insert into admin_alertas (tipo, clave, titulo, cuerpo, url)
  values ('prueba', 'prueba:' || gen_random_uuid(), '✅ ¡Las alertas funcionan!', 'Así te van a llegar los avisos de Negocio360.', 'admin.html#alertas');
  perform public._admin_alertas_disparar();
  return jsonb_build_object('ok', true, 'dispositivos', v_dev);
end $$;
revoke all on function public.admin_alerta_prueba() from public, anon;
grant execute on function public.admin_alerta_prueba() to authenticated;

-- Instalación: lo que ya pasó queda como "ya avisado" (sin avalancha)
select public.admin_alertas_generar(true);

-- Cada 5 minutos: generar y enviar
select cron.schedule('admin-alertas-push', '*/5 * * * *', $c$select public.admin_alertas_generar(); select public._admin_alertas_disparar();$c$);
