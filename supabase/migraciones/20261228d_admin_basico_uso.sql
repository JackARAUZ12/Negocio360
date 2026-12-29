-- Plan Básico: cuántos usuarios (perfiles activos) usa cada cuenta Básica.
-- Solo lectura y solo para administradores activos.
create or replace function public.admin_basico_uso()
returns table(auth_user_id uuid, en_uso integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin_activo() then raise exception 'No autorizado'; end if;
  return query
    select u.auth_user_id, coalesce((select count(*)::int from perfiles_acceso p where p.auth_user_id = u.auth_user_id and p.activo), 0)
    from usuarios u where u.plan = 'basico';
end $$;
revoke all on function public.admin_basico_uso() from public, anon;
grant execute on function public.admin_basico_uso() to authenticated;
