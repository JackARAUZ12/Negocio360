-- =====================================================================
-- PLAN BÁSICO · Tienda de ejemplo "Pulpería Doña Rosa" (28-dic-2026)
-- SOLO AGREGA una cuenta demo del plan Básico (US$5), compartida por todos.
-- Productos con foto, 14 días de ventas hechas con la MISMA función del sistema
-- (venta_registrar_atomica), cierres de caja de días anteriores y la caja de hoy abierta.
-- No toca ninguna otra cuenta.
-- =====================================================================
create or replace function public._basico_demo_crear() returns uuid
language plpgsql security definer set search_path = public, extensions as $f$
declare
  u uuid := gen_random_uuid(); correo text := 'demo-basico@negocio360oficial.com';
  base text := 'https://negocio360oficial.com/img/demo-basico/';
  p record; d integer; i integer; j integer; k integer := 0; ns integer; ni integer; n integer;
  v_hoy date := (now() at time zone 'America/Managua')::date;
  v_mp record; v_num text; v_det jsonb; v_stock jsonb; v_sub numeric; v_costo numeric; v_cant numeric; v_stk numeric;
  res jsonb; v_ef numeric; v_tot numeric; v_n integer; v_fondo numeric := 500; v_contado numeric; v_ab timestamptz; v_pm jsonb;
begin
  if exists (select 1 from auth.users where email = correo) then raise exception 'La demo Básico ya existe.'; end if;
  perform set_config('n360.alta_directa', 'on', true);
  insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token, phone_change, phone_change_token, is_sso_user, is_anonymous)
  values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', correo, extensions.crypt('DemoBasico#2026', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('sub', u, 'plan', 'basico', 'email', correo, 'nombre', 'Demo', 'apellido', 'Doña Rosa', 'email_verified', true, 'nombre_negocio', 'Pulpería Doña Rosa', 'phone_verified', false),
    now() - interval '15 days', now(), '', '', '', '', '', '', '', '', false, false);
  insert into auth.identities(provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (u::text, u, jsonb_build_object('sub', u, 'email', correo, 'email_verified', false, 'phone_verified', false), 'email', now(), now(), now());
  perform set_config('n360.alta_directa', '', true);

  insert into public.cuentas_prueba(auth_user_id, etiqueta, tipo, rubro, nota, orden)
  values (u, 'Demo Plan Básico (US$5)', 'demo_publica', 'basico', 'Tienda de ejemplo del plan Básico: vender, inventario con fotos, caja y reportes. 14 días de ventas.', 30);
  update public.usuarios set nombre = 'Demo', apellido = 'Doña Rosa', nombre_negocio = 'Pulpería Doña Rosa', plan = 'basico', limite_perfiles = 2, estado_cuenta = 'activa',
         onboarding_completado = true where auth_user_id = u;
  insert into public.configuracion_empresa(auth_user_id, nombre_comercial, tipo_negocio, pais, ciudad, zona_horaria, moneda, onboarding_completado, onboarding_step, direccion, telefono)
  values (u, 'Pulpería Doña Rosa', 'retail', 'NI', 'Managua', 'America/Managua', 'NIO', true, 5, 'Barrio San Judas, de la farmacia 2 c. al lago', '2250-1234')
  on conflict (auth_user_id) do update set nombre_comercial = excluded.nombre_comercial, onboarding_completado = true, onboarding_step = 5,
    direccion = excluded.direccion, telefono = excluded.telefono, moneda = 'NIO';

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  insert into public.metodos_pago(auth_user_id, nombre, activo, es_default, orden)
  select u, m.n, true, m.o = 1, m.o from (values ('Efectivo', 1), ('Transferencia', 2), ('Tarjeta', 3)) m(n, o)
   where not exists (select 1 from public.metodos_pago x where x.auth_user_id = u and lower(x.nombre) = lower(m.n));

  insert into public.productos(auth_user_id, tipo, nombre, categoria, sku, costo, precio, stock_actual, stock_minimo, activo, imagen_url)
  select u, case when t.serv then 'servicio' else 'producto' end, t.nombre, t.cat, upper(t.slug), t.costo, t.precio, case when t.serv then 0 else t.stock + 40 end, t.minimo, true, base || t.slug || '.webp'
  from (values
    ('Arroz 1 lb','Granos','arroz',15,20,120,20,false),
    ('Frijoles rojos 1 lb','Granos','frijoles',28,35,80,15,false),
    ('Huevo (unidad)','Granos','huevos',5.5,7,150,30,false),
    ('Pan simple bolsa','Abarrotes','pan',30,40,18,6,false),
    ('Café molido 115 g','Abarrotes','cafe',38,48,30,8,false),
    ('Sal 1 lb','Abarrotes','sal',7,10,40,10,false),
    ('Leche entera 1 L','Lácteos','leche',34,42,24,8,false),
    ('Queso seco ½ lb','Lácteos','queso',38,50,4,6,false),
    ('Gaseosa 500 ml','Bebidas','gaseosa',16,22,60,12,false),
    ('Agua purificada 600 ml','Bebidas','agua',10,15,48,12,false),
    ('Jugo de naranja 200 ml','Bebidas','jugo',11,15,36,10,false),
    ('Banano (unidad)','Frutas y verduras','banano',2,4,60,15,false),
    ('Tomate (libra)','Frutas y verduras','tomate',18,25,20,5,false),
    ('Cebolla (libra)','Frutas y verduras','cebolla',20,28,0,5,false),
    ('Chocolate barra','Dulces y snacks','chocolate',14,20,40,10,false),
    ('Galletas paquete','Dulces y snacks','galletas',12,17,45,10,false),
    ('Caramelo (unidad)','Dulces y snacks','caramelos',0.7,1,300,50,false),
    ('Churritos bolsita','Dulces y snacks','churritos',6,10,80,20,false),
    ('Jabón de baño','Higiene','jabon',15,22,30,8,false),
    ('Papel higiénico 4 rollos','Higiene','papel',42,55,20,6,false),
    ('Pasta dental 75 ml','Higiene','pasta',32,45,15,5,false),
    ('Pilas AA (par)','Varios','pilas',22,35,20,5,false),
    ('Recarga telefónica','Servicios','recarga',0,50,0,0,true)
  ) t(nombre, cat, slug, costo, precio, stock, minimo, serv);
  select count(*) into n from public.productos where auth_user_id = u;

  -- 13 días anteriores + hoy. Antes de las ventas de hoy se abre la caja de hoy.
  for d in reverse 13 .. 0 loop
    if d = 0 then
      v_ab := clock_timestamp();
      insert into public.basico_cajas(auth_user_id, estado, abierta_en, abierta_por, fondo_inicial) values (u, 'abierta', v_ab, 'Dueño', v_fondo);
    end if;
    ns := case when d = 0 then 5 else 7 + (d % 4) + case when extract(dow from v_hoy - d) in (0, 6) then 4 else 0 end end;
    v_ef := 0; v_tot := 0; v_n := 0; v_pm := '{}'::jsonb;
    for i in 1 .. ns loop
      k := k + 1;
      select * into v_mp from public.metodos_pago where auth_user_id = u and nombre = case when k % 6 = 0 then 'Transferencia' when k % 7 = 0 then 'Tarjeta' else 'Efectivo' end;
      v_det := '[]'::jsonb; v_stock := '[]'::jsonb; v_sub := 0; v_costo := 0;
      ni := 1 + (k % 4);
      for j in 1 .. ni loop
        select id, nombre, sku, tipo, coalesce(costo, 0) as costo, precio into p from public.productos
         where auth_user_id = u order by sku offset ((k * 7 + j * 11) % n) limit 1;
        continue when p.id is null;
        v_cant := case when p.precio <= 2 then 3 + ((k + j) % 5) when p.precio <= 20 then 1 + ((k + j) % 3) else 1 end;
        if p.tipo = 'producto' then
          select stock_actual into v_stk from public.productos where id = p.id;
          if v_stk < v_cant + coalesce((select sum((x ->> 'cantidad')::numeric) from jsonb_array_elements(v_stock) x where (x ->> 'producto_id')::uuid = p.id), 0) then continue; end if;
        end if;
        v_det := v_det || jsonb_build_array(jsonb_build_object('producto_id', p.id, 'producto_nombre', p.nombre, 'producto_sku', p.sku, 'tipo_item', p.tipo,
          'cantidad', v_cant, 'precio', p.precio, 'costo', p.costo, 'descuento', 0, 'subtotal', round(v_cant * p.precio, 2),
          'ganancia', round(v_cant * (p.precio - p.costo), 2), 'vendido_sin_stock', false, 'es_regalia', false));
        if p.tipo = 'producto' then v_stock := v_stock || jsonb_build_array(jsonb_build_object('tipo', 'producto', 'producto_id', p.id, 'cantidad', v_cant)); end if;
        v_sub := v_sub + round(v_cant * p.precio, 2); v_costo := v_costo + v_cant * p.costo;
      end loop;
      continue when jsonb_array_length(v_det) = 0 or v_sub <= 0;
      v_num := public.generar_numero_venta(u);
      res := public.venta_registrar_atomica(
        jsonb_build_object('numero_venta', v_num, 'cliente_id', null, 'cliente_nombre', 'Consumidor Final', 'fecha', v_hoy - d,
          'subtotal', round(v_sub, 2), 'descuento', 0, 'impuesto', 0, 'total', round(v_sub, 2), 'costo_total', round(v_costo, 2),
          'metodo_pago_id', v_mp.id, 'metodo_pago_nombre', v_mp.nombre, 'creado_por_nombre', 'Dueño', 'estado', 'completada',
          'categoria', 'venta_rapida', 'observaciones', 'Plan Básico', 'iva_activo', false, 'iva_porcentaje', 0),
        v_det, v_stock,
        jsonb_build_array(jsonb_build_object('concepto', 'Venta ' || v_num, 'monto', round(v_sub, 2), 'metodo_pago_id', v_mp.id, 'metodo_pago_nombre', v_mp.nombre,
          'banco_id', null, 'fecha', v_hoy - d)),
        null, null);
      v_tot := v_tot + round(v_sub, 2); v_n := v_n + 1;
      if v_mp.nombre = 'Efectivo' then v_ef := v_ef + round(v_sub, 2); end if;
      v_pm := jsonb_set(v_pm, array[v_mp.nombre], to_jsonb(coalesce((v_pm ->> v_mp.nombre)::numeric, 0) + round(v_sub, 2)));
    end loop;
    -- Cierre de caja de los días anteriores (solo el registro del cierre; los movimientos ya los hizo la venta)
    if d > 0 then
      v_contado := v_fondo + v_ef + case when d % 5 = 0 then -10 when d % 7 = 0 then 5 else 0 end;
      insert into public.basico_cajas(auth_user_id, estado, abierta_en, abierta_por, fondo_inicial, cerrada_en, cerrada_por, efectivo_esperado, efectivo_contado, diferencia, resumen, nota)
      values (u, 'cerrada', ((v_hoy - d) + time '07:00') at time zone 'America/Managua', 'Dueño', v_fondo, ((v_hoy - d) + time '19:30') at time zone 'America/Managua', 'Dueño',
        v_fondo + v_ef, v_contado, v_contado - (v_fondo + v_ef),
        jsonb_build_object('ventas_efectivo', v_ef, 'ventas_total', v_tot, 'ventas_n', v_n, 'entradas', 0, 'salidas', 0, 'anulaciones', 0, 'efectivo_neto', v_ef,
          'por_metodo', (select coalesce(jsonb_agg(jsonb_build_object('metodo', key, 'total', value::numeric, 'n', null)), '[]'::jsonb) from jsonb_each_text(v_pm))),
        case when d % 5 = 0 then 'Di vuelto de más' else null end);
    end if;
  end loop;
  -- La existencia queda como la tienda de ejemplo (el +40 inicial cubrió las ventas)
  update public.productos x set stock_actual = t.stock
    from (values ('arroz',120), ('frijoles',80), ('huevos',150), ('pan',18), ('cafe',30), ('sal',40), ('leche',24), ('queso',4), ('gaseosa',60), ('agua',48), ('jugo',36), ('banano',60), ('tomate',20), ('cebolla',0), ('chocolate',40), ('galletas',45), ('caramelos',300), ('churritos',80), ('jabon',30), ('papel',20), ('pasta',15), ('pilas',20)) t(slug, stock)
   where x.auth_user_id = u and x.sku = upper(t.slug) and x.tipo = 'producto' and x.stock_actual > t.stock;
  return u;
end $f$;
revoke all on function public._basico_demo_crear() from public, anon, authenticated;

select public._basico_demo_crear();
