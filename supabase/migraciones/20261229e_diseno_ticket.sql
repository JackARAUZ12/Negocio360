-- 20261229e · Plantillas de ticket: diseño elegido por cada negocio.
-- Columna nueva y vacía (NULL = el ticket clásico de siempre). No cambia ninguna fila existente.
alter table public.configuracion_venta_rapida add column if not exists diseno_ticket jsonb;
alter table public.configuracion_venta_rapida drop constraint if exists configuracion_venta_rapida_diseno_ticket_chk;
alter table public.configuracion_venta_rapida add constraint configuracion_venta_rapida_diseno_ticket_chk
  check (diseno_ticket is null or (jsonb_typeof(diseno_ticket) = 'object' and pg_column_size(diseno_ticket) < 6000));
comment on column public.configuracion_venta_rapida.diseno_ticket is
  'Plantilla de ticket elegida (plantilla + opciones). NULL o plantilla "clasico" = ticket de siempre.';
