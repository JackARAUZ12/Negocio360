-- Plan Base · unidades de medida: el texto del fiado conserva los decimales ("1.5 Queso", no "2 Queso").
-- Solo cambia el formato del texto descriptivo; montos, existencia y validaciones quedan iguales.
-- Respaldo previo de la función en respaldo_funciones_20261229.
insert into public.respaldo_funciones_20261229(nombre, definicion, guardado_en)
select 'basico_registrar_venta (antes de 20261229g)', pg_get_functiondef(p.oid), now()
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'basico_registrar_venta';

do $$
declare v_def text; v_nuevo text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'basico_registrar_venta';
  v_nuevo := replace(v_def, $x$trim(to_char((d->>'cantidad')::numeric, 'FM999G990D###'), '.')$x$,
                            $x$rtrim(to_char(round((d->>'cantidad')::numeric, 3), 'FM999G990D999'), '.')$x$);
  if v_nuevo = v_def then raise exception 'No se encontró el formato a corregir; no se cambió nada.'; end if;
  execute v_nuevo;
end $$;
