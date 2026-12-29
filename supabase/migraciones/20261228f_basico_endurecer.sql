-- Plan Base: endurecer (revisión de seguridad)
revoke all on function public._basico_limite_inicial() from public, anon, authenticated;
alter function public._basico_es_efectivo(text) set search_path = public;
