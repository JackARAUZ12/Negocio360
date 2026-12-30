-- 20261230h · Web360: search_path fijo en las funciones auxiliares (aviso del asesor de seguridad)
alter function public._web360_duracion(jsonb, uuid) set search_path = public;
alter function public._web360_hoy() set search_path = public;
alter function public._web360_plantilla_activa(public.web360_sitios) set search_path = public;
alter function public._web360_url_ok(text) set search_path = public;
