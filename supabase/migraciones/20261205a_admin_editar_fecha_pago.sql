-- Panel administrador: editar la fecha de pago de un cliente (5-dic-2026).
-- 1) usuarios.dia_pago: día del mes en que le toca pagar (1-31). Vacío = el día de registro (como siempre).
--    Solo el administrador lo cambia (el candado de campos de usuarios lo protege para los demás).
-- 2) admin_corregir_pago(): corrige "Pagado hasta" (fecha_ultimo_pago) y/o el día de pago SIN registrar un
--    ingreso nuevo (el trigger de pagos se salta con una marca solo dentro de esta función).
--    "Marcar pagado" sigue igual: ese sí registra el ingreso como siempre.
alter table public.usuarios add column if not exists dia_pago smallint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'usuarios_dia_pago_chk') then
    alter table public.usuarios add constraint usuarios_dia_pago_chk check (dia_pago is null or dia_pago between 1 and 31);
  end if;
end $$;

-- Candado: un cliente no puede cambiar su propio día de pago
create or replace function public._proteger_campos_usuarios()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if auth.uid() is null or public.is_admin_activo() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'No autorizado.';
  end if;
  new.id                   := old.id;
  new.auth_user_id         := old.auth_user_id;
  new.email                := old.email;
  new.estado_cuenta        := old.estado_cuenta;
  new.plan                 := old.plan;
  new.fecha_vencimiento    := old.fecha_vencimiento;
  new.fecha_ultimo_pago    := old.fecha_ultimo_pago;
  new.ciclo_facturacion    := old.ciclo_facturacion;
  new.precio_personalizado := old.precio_personalizado;
  new.limite_perfiles      := old.limite_perfiles;
  new.limite_negocios      := old.limite_negocios;
  new.created_at           := old.created_at;
  new.dia_pago             := old.dia_pago;
  if public._es_cuenta_demo(old.auth_user_id) then
    new.multiusuario_activo := old.multiusuario_activo;
  end if;
  return new;
end $function$;

-- El registro automático de ingresos se salta SOLO cuando es una corrección del administrador
create or replace function public._fl_registrar_pago()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare v_pago uuid; v_monto numeric; a public.plataforma_atribuciones; f public.plataforma_freelancers;
begin
  if not public.is_admin_activo() then return new; end if;
  if coalesce(current_setting('n360.correccion_pago', true), '') = '1' then return new; end if;
  begin
    v_monto := coalesce(new.precio_personalizado, 10.00);
    insert into public.plataforma_pagos(auth_user_id, ciclo, monto, registrado_por)
    values (new.auth_user_id, new.fecha_ultimo_pago, v_monto, auth.email())
    on conflict (auth_user_id, ciclo) do nothing
    returning id into v_pago;
    if v_pago is null then return new; end if;
    select * into a from public.plataforma_atribuciones where auth_user_id = new.auth_user_id;
    if a.freelancer_id is null then return new; end if;
    select * into f from public.plataforma_freelancers where id = a.freelancer_id;
    if f.comision_activa and f.comision_pct is not null then
      insert into public.plataforma_freelancer_comisiones(freelancer_id, auth_user_id, pago_id, base, porcentaje, monto)
      values (f.id, new.auth_user_id, v_pago, v_monto, f.comision_pct, round(v_monto * f.comision_pct / 100, 2))
      on conflict (pago_id) do nothing;
      perform public._fl_log(f.id, 'comision_generada', 'pago', v_pago::text, 'ok', jsonb_build_object('base', v_monto, 'pct', f.comision_pct));
    end if;
  exception when others then
    raise warning 'plataforma_pagos: %', sqlerrm;
  end;
  return new;
end $function$;

create or replace function public.admin_corregir_pago(p_usuario_id uuid, p_fecha_ultimo_pago date, p_dia_pago integer, p_cambiar_fecha boolean default true)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare u record;
begin
  if not public.is_admin_activo() then raise exception 'Solo un administrador puede hacer esto.'; end if;
  if p_dia_pago is not null and (p_dia_pago < 1 or p_dia_pago > 31) then raise exception 'El día de pago debe ser de 1 a 31.'; end if;
  if p_fecha_ultimo_pago is not null and p_fecha_ultimo_pago > ((now() at time zone 'America/Managua')::date + interval '3 years') then
    raise exception 'La fecha de "Pagado hasta" es demasiado lejana.';
  end if;
  select * into u from usuarios where id = p_usuario_id for update;
  if not found then raise exception 'Cliente no encontrado'; end if;
  perform set_config('n360.correccion_pago', '1', true);
  update usuarios set dia_pago = p_dia_pago,
         fecha_ultimo_pago = case when p_cambiar_fecha then p_fecha_ultimo_pago else fecha_ultimo_pago end
   where id = p_usuario_id;
  perform set_config('n360.correccion_pago', '', true);
  return jsonb_build_object('ok', true, 'antes', jsonb_build_object('dia_pago', u.dia_pago, 'fecha_ultimo_pago', u.fecha_ultimo_pago),
                            'ahora', jsonb_build_object('dia_pago', p_dia_pago, 'fecha_ultimo_pago', case when p_cambiar_fecha then p_fecha_ultimo_pago else u.fecha_ultimo_pago end));
end $$;
revoke all on function public.admin_corregir_pago(uuid, date, integer, boolean) from public, anon;
grant execute on function public.admin_corregir_pago(uuid, date, integer, boolean) to authenticated;
