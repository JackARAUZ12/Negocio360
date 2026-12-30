-- 20261230j · Web360: mientras los modos pedido / estadía / consulta / inscripción no estén hechos,
-- esos rubros muestran su página en modo Catálogo (antes la página salía casi vacía).
-- Respaldo de la versión anterior en respaldo_funciones_20261229.
create or replace function public._web360_modos(p_uid uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(nullif(array(
           select distinct case when c.web_modo in ('catalogo', 'cita') then c.web_modo else 'catalogo' end
           from cuenta_rubros cr join rubros_catalogo c on c.clave = cr.rubro
           where cr.auth_user_id = p_uid order by 1), '{}'), array['catalogo']);
$$;
