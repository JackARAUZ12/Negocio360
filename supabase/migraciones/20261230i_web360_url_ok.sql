-- 20261230i · Web360: arreglo de _web360_url_ok
-- La versión de 20261230f usaba {3,400} y PostgreSQL solo admite repeticiones hasta 255:
-- cualquier enlace (Instagram, mapa, portada...) daba error al guardar. Mismo criterio, escrito bien.
-- Respaldo de la versión anterior en respaldo_funciones_20261229.
create or replace function public._web360_url_ok(t text)
returns boolean language sql immutable set search_path = public as $$
  select t is null or t = '' or (length(t) <= 408 and t ~ '^https://[^\s"<>]{3,}$')
$$;
