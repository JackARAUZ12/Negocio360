-- Numeración de ventas en orden (10-dic-2026).
-- Antes: si un número apartado no se usaba, se RECICLABA en una venta posterior (de inmediato si
-- se liberó, o a las 6 h), y el historial quedaba desordenado (ej. V-000066 después de V-000068).
-- Ahora el número se pide al GUARDAR la venta (cambio en ventas.js) y aquí siempre se entrega el
-- siguiente consecutivo: las facturas quedan en el mismo orden en que se hicieron.
-- CANDADOS
--   - Mismo nombre, parámetros y permisos: ningún módulo cambia su forma de llamarla.
--   - Bloqueo por negocio (advisory lock): dos ventas al mismo tiempo nunca reciben el mismo número.
--   - Si por cualquier razón ya existe una venta con el siguiente número, lo salta (nunca repite).
--   - No toca ventas ni números ya usados. Respaldo de la versión anterior en
--     respaldo_funciones_20261202 ('generar_numero_venta (antes de 10-dic, reciclaba numeros)').
create or replace function public.generar_numero_venta(p_user_id uuid)
returns text language plpgsql security definer set search_path to 'public' as $function$
declare
  v_numero integer;
  v_guard int := 0;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then raise exception 'No autorizado'; end if;
  perform pg_advisory_xact_lock(hashtextextended('n360_numvta:' || p_user_id::text, 0));

  -- Limpieza de apartados viejos que ya tienen su venta (igual que antes)
  delete from public.ventas_numeros_reservados r
   where r.auth_user_id = p_user_id and r.reservado_at < now() - interval '1 day'
     and exists (select 1 from public.ventas v where v.auth_user_id = p_user_id and v.numero_venta = 'V-' || lpad(r.numero::text, 6, '0'));

  -- Siempre el siguiente consecutivo (sin reciclar números viejos)
  loop
    insert into public.ventas_numeracion(auth_user_id, ultimo_numero) values (p_user_id, 1)
      on conflict (auth_user_id) do update set ultimo_numero = ventas_numeracion.ultimo_numero + 1
      returning ultimo_numero into v_numero;
    exit when not exists (select 1 from public.ventas v where v.auth_user_id = p_user_id and v.numero_venta = 'V-' || lpad(v_numero::text, 6, '0'));
    v_guard := v_guard + 1;
    if v_guard > 1000 then raise exception 'No se pudo generar un número de venta libre'; end if;
  end loop;

  insert into public.ventas_numeros_reservados(auth_user_id, numero) values (p_user_id, v_numero)
    on conflict (auth_user_id, numero) do update set estado = 'reservado', reservado_at = now(), liberado_at = null;
  return 'V-' || lpad(v_numero::text, 6, '0');
end;
$function$;
