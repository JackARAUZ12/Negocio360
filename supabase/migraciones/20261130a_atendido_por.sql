-- "¿Quién atendió?" en los comprobantes (30-nov-2026). SOLO AGREGA columnas vacías; nada cambia si la opción está apagada.
-- configuracion_empresa.comprobante_atendido: el negocio decide si se elige y se imprime quién atendió (apagado por defecto).
-- ventas.atendido_por / creditos_pagos.atendido_por: el nombre elegido (usuario o vendedor), solo para mostrar en el comprobante.
alter table public.configuracion_empresa add column if not exists comprobante_atendido boolean not null default false;
alter table public.ventas add column if not exists atendido_por text;
alter table public.creditos_pagos add column if not exists atendido_por text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ventas_atendido_por_chk') then
    alter table public.ventas add constraint ventas_atendido_por_chk check (atendido_por is null or length(atendido_por) between 1 and 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'creditos_pagos_atendido_por_chk') then
    alter table public.creditos_pagos add constraint creditos_pagos_atendido_por_chk check (atendido_por is null or length(atendido_por) between 1 and 80);
  end if;
end $$;

-- Para módulos cuya venta la crea el servidor (ej. Taller): guarda SOLO el nombre de quién atendió.
-- Solo con la opción encendida, solo ventas propias y completadas, y solo si aún no tenía nombre (no se reescribe).
create or replace function public.venta_atendido_guardar(p_venta_id uuid, p_nombre text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); v_n text := left(nullif(regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g'), ''), 80);
begin
  if v_uid is null then raise exception 'Sin sesión activa'; end if;
  if v_n is null then return jsonb_build_object('ok', false, 'motivo', 'nombre'); end if;
  if not coalesce((select comprobante_atendido from configuracion_empresa where auth_user_id = v_uid limit 1), false) then
    return jsonb_build_object('ok', false, 'motivo', 'desactivado'); end if;
  update ventas set atendido_por = v_n
   where id = p_venta_id and auth_user_id = v_uid and estado = 'completada' and atendido_por is null;
  return jsonb_build_object('ok', found);
end $$;
revoke all on function public.venta_atendido_guardar(uuid, text) from public, anon;
grant execute on function public.venta_atendido_guardar(uuid, text) to authenticated;
