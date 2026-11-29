-- Sucursal nueva de una cuenta de AGUA también es de agua (30-nov-2026).
-- Cuando se crea la configuración de una sucursal (no bodega) cuya Central tiene el Panel Agua encendido,
-- la sucursal nace con el Panel Agua encendido, los mismos ajustes del cobro (agua_config) y el mismo tipo de negocio.
-- SOLO actúa al CREAR la fila de configuración de una sucursal de una Central de agua. No toca cuentas existentes,
-- ni sucursales de otras Centrales, ni bodegas. Los abonados, cobros y Caja de cada sucursal siguen siendo suyos.
create or replace function public._sucursal_hereda_agua()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare c record;
begin
  select ce.usa_modulo_agua, ce.agua_config, ce.tipo_negocio into c
    from sucursales s join configuracion_empresa ce on ce.auth_user_id = s.auth_user_id_central
   where s.auth_user_id_sucursal = new.auth_user_id and coalesce(s.es_central, false) = false
     and coalesce(s.tipo, 'sucursal') = 'sucursal'
   limit 1;
  if found and c.usa_modulo_agua is true then
    new.usa_modulo_agua := true;
    new.agua_config := coalesce(c.agua_config, '{}'::jsonb) || coalesce(new.agua_config, '{}'::jsonb);
    if new.tipo_negocio is null then new.tipo_negocio := c.tipo_negocio; end if;
  end if;
  return new;
exception when others then
  return new;   -- ante cualquier duda, la sucursal se crea igual que siempre
end $$;
drop trigger if exists trg_sucursal_hereda_agua on public.configuracion_empresa;
create trigger trg_sucursal_hereda_agua before insert on public.configuracion_empresa
  for each row execute function public._sucursal_hereda_agua();

-- La fila de configuración de la cuenta interna se crea al registrarla (antes de existir la sucursal), por eso
-- también se hereda al INSERTAR la sucursal: se enciende el Panel Agua en la configuración recién creada.
create or replace function public._sucursal_nueva_hereda_agua()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare c record;
begin
  if coalesce(new.es_central, false) or coalesce(new.tipo, 'sucursal') <> 'sucursal' or new.auth_user_id_sucursal is null then return new; end if;
  select usa_modulo_agua, agua_config, tipo_negocio into c from configuracion_empresa where auth_user_id = new.auth_user_id_central limit 1;
  if found and c.usa_modulo_agua is true then
    update configuracion_empresa
       set usa_modulo_agua = true,
           agua_config = coalesce(c.agua_config, '{}'::jsonb) || coalesce(agua_config, '{}'::jsonb),
           tipo_negocio = coalesce(tipo_negocio, c.tipo_negocio)
     where auth_user_id = new.auth_user_id_sucursal and usa_modulo_agua is not true;
  end if;
  return new;
exception when others then
  return new;   -- ante cualquier duda, la sucursal se crea igual que siempre
end $$;
drop trigger if exists trg_sucursal_nueva_hereda_agua on public.sucursales;
create trigger trg_sucursal_nueva_hereda_agua after insert on public.sucursales
  for each row execute function public._sucursal_nueva_hereda_agua();
