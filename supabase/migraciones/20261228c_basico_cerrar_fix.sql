-- Plan Básico: el cierre usa todo lo registrado desde que se abrió la caja (sin corte por hora).
CREATE OR REPLACE FUNCTION public.basico_caja_cerrar(p_clave uuid, p_contado numeric, p_nota text DEFAULT NULL::text, p_quien text DEFAULT NULL::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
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
end $function$;
