-- Texto al pie de los PDF, editable por cada negocio en Configuración → Datos de facturación.
-- Vacío (null) = se usa el nombre del negocio. Antes decía fijo "Generado por Negocio360".
alter table public.configuracion_empresa add column if not exists pie_pdf text;
alter table public.configuracion_empresa add constraint configuracion_empresa_pie_pdf_largo check (pie_pdf is null or char_length(pie_pdf) <= 150) not valid;
comment on column public.configuracion_empresa.pie_pdf is 'Texto al pie de los PDF y reportes (lo edita el cliente en Configuración). Vacío = nombre del negocio.';
