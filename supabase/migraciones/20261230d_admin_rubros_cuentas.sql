-- Panel admin · Rubros: además de las fichas, la lista de cuentas Negocio/Empresa con sus rubros.
create or replace function public.admin_rubros_listar()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin_activo() then raise exception 'Solo administradores' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'rubros', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
                 'cuentas', (select count(*) from cuenta_rubros cr where cr.rubro = c.clave),
                 'cuentas_hoy', (select count(*) from configuracion_empresa ce where c.flag_principal is not null
                                   and coalesce((to_jsonb(ce)->>c.flag_principal)::boolean, false)))
               order by c.orden, c.clave), '[]') from rubros_catalogo c),
    'flags_validos', to_jsonb(public._rubro_flags_validos()),
    'planes', (select coalesce(jsonb_agg(jsonb_build_object('clave', clave, 'nombre', nombre) order by orden), '[]') from planes_catalogo where clave in ('negocio','empresa')),
    'cuentas', (select coalesce(jsonb_agg(jsonb_build_object(
                   'auth_user_id', u.auth_user_id, 'plan', u.plan,
                   'nombre', coalesce(nullif(ce.nombre_comercial, ''), u.nombre, u.email, u.auth_user_id::text),
                   'rubros', (select coalesce(jsonb_agg(jsonb_build_object('rubro', cr.rubro, 'principal', cr.principal) order by cr.principal desc, cr.rubro), '[]')
                                from cuenta_rubros cr where cr.auth_user_id = u.auth_user_id),
                   'deducidos', to_jsonb(public.rubro_deducir(u.auth_user_id)))
                 order by coalesce(nullif(ce.nombre_comercial, ''), u.nombre, u.email)), '[]')
                from usuarios u left join configuracion_empresa ce on ce.auth_user_id = u.auth_user_id
               where u.plan in ('negocio', 'empresa') and public._plan_cuenta_central(u.auth_user_id) = u.auth_user_id),
    'bitacora', (select coalesce(jsonb_agg(to_jsonb(b) order by b.id desc), '[]') from (select * from rubros_bitacora order by id desc limit 50) b));
end $$;
