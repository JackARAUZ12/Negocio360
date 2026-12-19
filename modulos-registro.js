/* ============================================================
   MODULOS-REGISTRO.JS — NEGOCIO360
   ------------------------------------------------------------
   ÚNICA fuente de verdad de todos los módulos del sistema. Se
   carga ANTES que perfiles-guard.js y modulos-guard.js (por eso
   va justo después del SDK de Supabase en el <head> de cada
   página) para que ambos lean de aquí en vez de tener cada uno
   su propia lista por separado.

   A partir de ahora, agregar un módulo nuevo a Negocio360 es UNA
   sola línea aquí:
     - El sistema de permisos por perfil (perfiles-guard.js) lo
       detecta solo.
     - El interruptor de "Editar módulos" en Configuración
       (modulos-guard.js) lo detecta solo, si no es obligatorio.
     - El registro de auditoría (auditoria-guard.js) ya audita
       cualquier módulo automáticamente, sin tocar nada aquí.
   Lo ÚNICO que sigue siendo manual es agregar el enlace visual
   en el <nav> de cada página (ícono + texto) y, si aplica, la
   tarjeta de acceso rápido del Dashboard — como cualquier
   cambio de diseño, eso no se puede inventar solo.

   Campos de cada módulo:
     key         identificador corto (usado por perfiles-guard)
     label       nombre visible
     icon        emoji (usado por modulos-guard y menús)
     obligatorio true = siempre disponible, nunca se puede
                 desactivar ni asignar/quitar por perfil
     soloAdmin   true = el módulo tiene su propio candado de
                 código de administrador (Configuración,
                 Auditoría) — por eso NO se ofrece como algo
                 asignable a perfiles restringidos: aunque se
                 marcara, el candado igual los bloquearía.
   ============================================================ */
'use strict';

(function () {
  const MODULOS = {
    // ---- Obligatorios (siempre visibles, nunca se desactivan) ----
    'dashboard.html':        { key: 'dashboard',        label: 'Dashboard',           icon: '🏠', obligatorio: true },
    'ventas.html':           { key: 'ventas',           label: 'Ventas',              icon: '💰', obligatorio: true },
    'clientes.html':         { key: 'clientes',         label: 'Clientes',            icon: '👥', obligatorio: true },
    'productos.html':        { key: 'productos',        label: 'Productos/Servicios', icon: '📦', obligatorio: true },
    'compras.html':          { key: 'compras',          label: 'Compras',             icon: '🛒', obligatorio: true },
    'gastos.html':           { key: 'gastos',           label: 'Gastos',              icon: '💸', obligatorio: true },
    'caja.html':             { key: 'caja',             label: 'Caja / Pagos',        icon: '🏦', obligatorio: true },
    'reportes.html':         { key: 'reportes',         label: 'Reportes',            icon: '📊', obligatorio: true },
    'chat.html':             { key: 'chat',             label: 'Chat con Negocio360', icon: '💬', obligatorio: true },
    'configuracion.html':    { key: 'configuracion',    label: 'Configuración',       icon: '⚙️', obligatorio: true, soloAdmin: true },

    // ---- Opcionales (se pueden activar/desactivar desde Configuración) ----
    'creditos.html':         { key: 'creditos',         label: 'Créditos',            icon: '🧾', obligatorio: false,
                               desc: 'Ventas y préstamos a crédito, cuotas y cobros.' },
    'estadisticas.html':     { key: 'estadisticas',     label: 'Estadísticas',        icon: '📈', obligatorio: false,
                               desc: 'Gráficas y tendencias adicionales del negocio.' },
    'notificaciones.html':   { key: 'notificaciones',   label: 'Notificaciones',      icon: '🔔', obligatorio: false,
                               desc: 'Centro de avisos y alertas del sistema.' },
    'impuestos.html':        { key: 'impuestos',        label: 'Impuestos',           icon: '🧮', obligatorio: false,
                               desc: 'Catálogo de impuestos aplicados a ventas y créditos.' },
    'cuentas-por-pagar.html':{ key: 'cuentas_por_pagar',label: 'Cuentas por Pagar',   icon: '📇', obligatorio: false,
                               desc: 'Compras a crédito a proveedores y sus pagos.' },
    'salarios.html':         { key: 'salarios',         label: 'Salarios',            icon: '🧑‍💼', obligatorio: false,
                               desc: 'Empleados, pagos, adelantos y bonificaciones.' },
    'comisiones.html':       { key: 'comisiones',       label: 'Comisiones',          icon: '💵', obligatorio: false, flagPropio: 'usa_modulo_comisiones',
                               desc: 'Comisión por cada venta de tus vendedores, aparte de Salarios: se calcula sola, se paga junta y sale de Caja.' },
    'auditoria.html':        { key: 'auditoria',        label: 'Auditoría',           icon: '🕵️', obligatorio: false, soloAdmin: true,
                               desc: 'Registro de movimientos por usuario, con fecha y hora. Requiere código de administrador.' },
    'personalizacion.html':  { key: 'personalizacion',  label: 'Personalización',     icon: '🎨', obligatorio: false,
                               desc: 'Colores, logo y tema visual del negocio.' },
    'proformas.html':        { key: 'proformas',        label: 'Proformas',           icon: '📄', obligatorio: false,
                               desc: 'Cotizaciones para clientes, convertibles a venta con un clic.' },
    'codigos-barras.html':   { key: 'codigos_barras',    label: 'Códigos de Barras',   icon: '📊', obligatorio: false,
                               desc: 'Crear, administrar e imprimir códigos de barras (Code 128), de forma independiente.' },
    'sucursales.html':       { key: 'sucursales',        label: 'Sucursales',          icon: '🏬', obligatorio: false,
                               desc: 'Entrar a las sucursales permitidas. Crear, configurar y eliminar sigue siendo exclusivo de la Central.' },
    // Kardex (19-dic-2026): activo para TODA cuenta (se puede apagar en "Editar módulos"), con permiso propio por usuario.
    // Solo consulta: no cambia existencias ni ningún dato. En el menú va justo debajo de Productos (modulos-guard.js).
    'kardex.html':             { key: 'kardex',             label: 'Kardex',              icon: '📒', obligatorio: false,
                               desc: 'Historial de entradas y salidas de cada producto (ventas, compras, devoluciones, traslados, producción y ajustes) con el saldo después de cada movimiento. Solo consulta.' },
    'consulta-inventario.html': { key: 'consulta_inventario', label: 'Consulta/Inventario', icon: '🔎', obligatorio: false,
                               desc: 'Busca cualquier producto o servicio (por nombre/SKU o escaneando su código) y ve cómo está repartido entre todas tus sucursales y bodegas.' },
    'rutas.html':              { key: 'rutas',              label: 'Rutas',               icon: '🗺️', obligatorio: false,
                               desc: 'Ubica a tus clientes en el mapa y arma rutas de cobro o venta en ruta, conectadas con Créditos y Ventas.' },
    'delivery.html':           { key: 'delivery',           label: 'Delivery',            icon: '🛵', obligatorio: false,
                               desc: 'Pedidos de entrega individuales, con repartidor propio o servicio externo — para negocios donde cada entrega es su propio caso, no una ronda planificada.' },
    'activos.html':            { key: 'activos',            label: 'Activos Fijos',       icon: '🏭', obligatorio: false,
                               desc: 'Vehículos, herramientas, maquinaria y todo lo que el negocio posee para operar (no para vender) — con depreciación automática según la ley nicaragüense y asientos contables generados solos.' },
    'agenda.html':             { key: 'agenda',             label: 'Agenda',              icon: '📅', obligatorio: false,
                               desc: 'Todo lo que tiene fecha en tu negocio en un solo lugar — cuotas de crédito por vencer, cuentas por pagar, gastos programados, garantías de activos — más tus propias citas y recordatorios.' },
    'asistente.html':          { key: 'asistente',          label: 'Asistente IA',        icon: '🤖', obligatorio: false,
                               desc: 'Pregúntale a tu negocio en lenguaje normal — ventas, gastos, salarios, caja, stock, clientes — y recibe la respuesta al instante, con tus datos reales.' },
    'catalogo360.html':        { key: 'catalogo360',        label: 'Catálogo360',         icon: '📇', obligatorio: false,
                               desc: 'Crea un catálogo digital profesional con tus productos, publícalo con un enlace y QR propios, y compártelo en WhatsApp, Instagram o Facebook.' },
    'produccion.html':         { key: 'produccion',         label: 'Producción',          icon: '🏭', obligatorio: false,
                               desc: 'Para negocios que fabrican lo que venden — recetas de fabricación, órdenes de producción, y el costo real de lo que produces, calculado desde la materia prima que de verdad se consumió.' },
    'servicio.html':           { key: 'servicio',           label: 'Servicio Postventa',  icon: '🛠️', obligatorio: false,
                               desc: 'Qué pasa después de la venta — reclamos, reparaciones, garantías y cambios, con seguimiento de estado y vigencia de garantía calculada sola.' },
    'contabilidad.html':       { key: 'contabilidad',       label: 'Contabilidad',        icon: '📒', obligatorio: false,
                               desc: 'Catálogo de cuentas y asientos contables con partida doble real (Debe = Haber siempre). Libro Mayor y Balance de Comprobación.' },

    // ---- Hotel (secundario -- apagado por defecto para TODA cuenta,
    // solo se enciende con el interruptor dedicado "Módulo de Hotel"
    // en Configuración, nunca desde el listado genérico de arriba) ----
    'hotel-habitaciones.html': { key: 'hotel_habitaciones', label: 'Hotel · Habitaciones', icon: '🛏️', obligatorio: false, flagPropio: 'usa_modulo_hotel',
                               desc: 'Habitaciones, precios y estados en tiempo real.' },
    'hotel-reservaciones.html':{ key: 'hotel_reservaciones', label: 'Hotel · Reservaciones', icon: '📅', obligatorio: false, flagPropio: 'usa_modulo_hotel',
                               desc: 'Reservas por habitación, sin cruces de fecha, con anticipo y bloqueo manual.' },
    'hotel-mapa.html':         { key: 'hotel_mapa',         label: 'Hotel · Mapa',        icon: '🗺️', obligatorio: false, flagPropio: 'usa_modulo_hotel',
                               desc: 'Vista de calendario de todas las habitaciones y reservaciones, de un vistazo.' },
    'hotel-housekeeping.html': { key: 'hotel_housekeeping', label: 'Hotel · Housekeeping', icon: '🧹', obligatorio: false, flagPropio: 'usa_modulo_hotel',
                               desc: 'Habitaciones pendientes de limpieza o mantenimiento, con alerta por tiempo.' },
    'hotel-huespedes.html':    { key: 'hotel_huespedes',    label: 'Hotel · Huéspedes',   icon: '🧳', obligatorio: false, flagPropio: 'usa_modulo_hotel',
                               desc: 'Historial de estadías por huésped, conectado con Clientes.' },

    // ---- Restaurante (secundario -- mismo criterio que Hotel) ----
    'restaurante-mesas.html':    { key: 'restaurante_mesas',    label: 'Restaurante · Mesas',    icon: '🍽️', obligatorio: false, flagPropio: 'usa_modulo_restaurante', etiquetaHeladeria: 'Heladería · Mesas',
                               desc: 'Mesas, zonas y estados en tiempo real.' },
    'restaurante-comandas.html': { key: 'restaurante_comandas', label: 'Restaurante · Comandas', icon: '📝', obligatorio: false, flagPropio: 'usa_modulo_restaurante', etiquetaHeladeria: 'Heladería · Comandas',
                               desc: 'Toma pedidos por mesa, envíalos a cocina, cobra y cierra la cuenta.' },
    'restaurante-cocina.html':   { key: 'restaurante_cocina',   label: 'Restaurante · Cocina',   icon: '🍳', obligatorio: false, flagPropio: 'usa_modulo_restaurante', etiquetaHeladeria: 'Heladería · Barra', iconoHeladeria: '🍨',
                               desc: 'Pantalla de cocina en tiempo real -- platillos por preparar y listos para servir.' },
    'restaurante-pedidos.html':  { key: 'restaurante_pedidos',  label: 'Restaurante · Pedidos de clientes', icon: '📲', obligatorio: false, flagPropio: 'usa_modulo_restaurante', etiquetaHeladeria: 'Heladería · Pedidos de clientes',
                               desc: 'Pantalla de autoservicio: los clientes piden solos desde un dispositivo del local autorizado por el administrador, y el pedido llega directo a cocina (o a la barra).' },

    'restaurante-qr.html':       { key: 'restaurante_qr',       label: 'Restaurante · Pedidos por QR', icon: '📱', obligatorio: false, flagPropio: 'usa_modulo_restaurante', etiquetaHeladeria: 'Heladería · Pedidos por QR',
                               desc: 'Un QR en cada mesa: el cliente ve tu menú en su celular y pide. Cada pedido llega "por confirmar" y el mesero lo aprueba antes de que pase a cocina.' },

    // ---- Mis Negocios (secundario -- mismo criterio, aunque no es un
    // rubro de negocio sino una funcion de cuenta) ----
    'negocios-vinculados.html': { key: 'negocios_vinculados', label: 'Mis Negocios',      icon: '🏢', obligatorio: false, flagPropio: 'usa_negocios_vinculados',
                               desc: 'Varios negocios bajo el mismo correo y contraseña, cada uno completamente independiente.' },

    // ---- Farmacia (secundario -- mismo criterio que Hotel/Restaurante) ----
    'lotes.html':        { key: 'farmacia_lotes',        label: 'Farmacia · Lotes',        icon: '📦', obligatorio: false, flagPropio: 'usa_modulo_farmacia',
                               flagsAlternos: ['usa_modulo_veterinaria', 'usa_modulo_insumos', 'usa_modulo_clinica', 'usa_modulo_agro'], etiquetasPorFlag: { usa_modulo_veterinaria: 'Veterinaria · Lotes', usa_modulo_insumos: 'Insumos · Lotes', usa_modulo_clinica: 'Clínica · Lotes', usa_modulo_agro: 'Agroservicio · Lotes' },
                               desc: 'Todos los lotes de todos los productos en un solo lugar, con búsqueda y edición.' },
    'vencimientos.html': { key: 'farmacia_vencimientos', label: 'Farmacia · Vencimientos', icon: '⏰', obligatorio: false, flagPropio: 'usa_modulo_farmacia',
                               flagsAlternos: ['usa_modulo_veterinaria', 'usa_modulo_insumos', 'usa_modulo_clinica', 'usa_modulo_agro'], etiquetasPorFlag: { usa_modulo_veterinaria: 'Veterinaria · Vencimientos', usa_modulo_insumos: 'Insumos · Vencimientos', usa_modulo_clinica: 'Clínica · Vencimientos', usa_modulo_agro: 'Agroservicio · Vencimientos' },
                               desc: 'Todo lo que vence pronto o ya venció, ordenado por urgencia.' },
    'sustancias-controladas.html': { key: 'farmacia_sustancias', label: 'Farmacia · Control de Sustancias', icon: '🔒', obligatorio: false, flagPropio: 'usa_modulo_farmacia',
                               desc: 'Registro de venta de medicamentos controlados -- quien compro que, y cuando.' },
    'recetas.html': { key: 'farmacia_recetas', label: 'Farmacia · Recetas', icon: '📝', obligatorio: false, flagPropio: 'usa_farmacia_fase2',
                               desc: 'Recetas medicas -- paciente, medico y medicamentos recetados.' },
    'vet-agenda.html': { key: 'vet_agenda', label: 'Veterinaria · Agenda', icon: '📅', obligatorio: false, flagPropio: 'usa_modulo_veterinaria',
                       desc: 'Citas por día y por veterinario, con aviso al dueño por WhatsApp.' },
    'vet-estancias.html': { key: 'vet_estancias', label: 'Veterinaria · En el local', icon: '🏥', obligatorio: false, flagPropio: 'usa_modulo_veterinaria',
                       desc: 'Hospitalización, pensión y baño: quién está hoy, su evolución y su cuenta.' },
    'mascotas.html': { key: 'vet_mascotas', label: 'Veterinaria · Mascotas', icon: '🐾', obligatorio: false, flagPropio: 'usa_modulo_veterinaria',
                       desc: 'Fichas de mascotas, historia clínica y carnet de vacunación.' },
    'vet-recordatorios.html': { key: 'vet_recordatorios', label: 'Veterinaria · Recordatorios', icon: '💉', obligatorio: false, flagPropio: 'usa_modulo_veterinaria',
                       desc: 'Refuerzos de vacunas por vencer, con aviso al dueño por WhatsApp.' },
    'puntos.html': { key: 'puntos', label: 'Puntos · Programa de puntos', icon: '🎁', obligatorio: false, flagPropio: 'usa_puntos',
                               desc: 'Tus clientes acumulan puntos por sus compras y los canjean por recompensas.' },
    'rotacion.html': { key: 'farmacia_rotacion', label: 'Farmacia · Rotación y Margen', icon: '📊', obligatorio: false, flagPropio: 'usa_farmacia_fase2',
                               flagsAlternos: ['usa_modulo_insumos', 'usa_modulo_agro'], etiquetasPorFlag: { usa_modulo_insumos: 'Insumos · Rotación y Margen', usa_modulo_agro: 'Agroservicio · Rotación y Margen' },
                               desc: 'Que se vende mas, que se vende menos, y cuanto deja de ganancia cada producto.' },

    // ---- Clínica (secundario: apagado para toda cuenta hasta encender "Módulo de Clínica" en Configuración) ----
    // El Panel es la entrada única de Clínica en el menú: las demás pantallas se abren DENTRO del panel
    // ("enPanel"), pero conservan su propia llave para los permisos por usuario.
    'clinica-panel.html': { key: 'clinica_panel', label: 'Clínica · Panel', icon: '🏥', obligatorio: false, flagPropio: 'usa_modulo_clinica',
                       desc: 'Toda la clínica en un solo lugar: el ciclo del paciente de hoy (agendar, sala, consulta, cobro y control), lo que falta preparar y lo pendiente.' },
    'clinica-pacientes.html': { key: 'clinica_pacientes', label: 'Clínica · Pacientes', icon: '🩺', obligatorio: false, flagPropio: 'usa_modulo_clinica', enPanel: 'clinica-panel.html',
                       desc: 'Pacientes y expediente clínico (antecedentes, alergias, consultas firmadas): solo lo abren los médicos con su código de usuario.' },
    'clinica-sala.html': { key: 'clinica_sala', label: 'Clínica · Sala de espera', icon: '🪑', obligatorio: false, flagPropio: 'usa_modulo_clinica', enPanel: 'clinica-panel.html',
                       desc: 'Las citas de hoy de la Agenda: turnos por llegada, llamar al paciente, pantalla para la sala, recordatorios por WhatsApp y cobro.' },
    'clinica-hospital.html': { key: 'clinica_hospital', label: 'Clínica · Observación y hospitalización', icon: '🛏️', obligatorio: false, flagPropio: 'usa_modulo_clinica', enPanel: 'clinica-panel.html',
                       desc: 'Pacientes en observación o internados: cama, médico, notas de evolución con candado, cuenta por día y medicamentos, alta y cobro.' },
    'clinica-seguros.html': { key: 'clinica_seguros', label: 'Clínica · Seguros y convenios', icon: '🛡️', obligatorio: false, flagPropio: 'usa_modulo_clinica', enPanel: 'clinica-panel.html',
                       desc: 'Aseguradoras y empresas con su cobertura: el paciente paga su parte y lo cubierto se factura a la aseguradora por Ventas.' },
    'clinica-reportes.html': { key: 'clinica_reportes', label: 'Clínica · Reportes y honorarios', icon: '📊', obligatorio: false, flagPropio: 'usa_modulo_clinica', enPanel: 'clinica-panel.html',
                       desc: 'Atendidos, inasistencias, ingresos por médico y servicio, diagnósticos frecuentes y honorarios pagados por Salarios.' },
    'clinica-equipo.html': { key: 'clinica_equipo', label: 'Clínica · Médicos y seguridad', icon: '👩‍⚕️', obligatorio: false, flagPropio: 'usa_modulo_clinica', enPanel: 'clinica-panel.html',
                       desc: 'Qué usuarios del sistema son médicos (su columna en la Agenda y honorarios), consultorios, especialidades y bitácora de accesos.' },

    // ---- Transporte de carga (secundario -- mismo criterio que Hotel/Restaurante) ----
    // El Panel es la entrada única de Transporte en el menú: las demás pantallas se abren DENTRO del panel
    // ("enPanel"), pero conservan su propia llave para los permisos por usuario.
    'transporte.html': { key: 'transporte', label: 'Transporte · Panel', icon: '🚛', obligatorio: false, flagPropio: 'usa_modulo_transporte',
                       desc: 'Todo el transporte en un solo lugar y en orden: orden, despacho, viaje, entrega, cobro (aquí mismo, conectado con Ventas y Caja) y pago al conductor.' },
    // Vendedores: quién vendió (aunque no tenga usuario) y reporte por vendedor. Apagado por defecto.
    'vendedores.html': { key: 'vendedores', label: 'Vendedores', icon: '🧑‍💼', obligatorio: false, flagPropio: 'usa_vendedores',
                       desc: 'Elige quién vendió en cada venta, aunque no tenga usuario en el sistema, y mira cuánto vendió y ganó cada uno. Es solo un dato: no cambia montos, Caja ni inventario.' },
    // Panel Microfinanciera (Nivel 1): vender al crédito, ruta de cobro, cobrar con recibo. Apagado por defecto.
    'microfinanciera.html': { key: 'microfinanciera', label: 'Microfinanciera · Panel', icon: '💼', obligatorio: false, flagPropio: 'usa_modulo_microfinanciera',
                       desc: 'Para quien vende o presta al crédito y cobra de casa en casa: vender al crédito (productos o efectivo), la ruta de cobro del día, cobrar con recibo y la tarjeta de cada cliente. Usa Créditos, Caja e Inventario de siempre.' },
    // Agroservicio: panel único (productores, crédito a cosecha, restringidos e IPSA, vencimientos). Apagado por defecto.
    'agroservicio.html': { key: 'agroservicio', label: 'Agroservicio · Panel', icon: '🌾', obligatorio: false, flagPropio: 'usa_modulo_agro',
                       desc: 'Todo el agroservicio en un solo lugar: productores con su finca, cultivos y límite de crédito, cobros de cosecha, venta de productos restringidos con cédula y receta (bitácora para IPSA) y vencimientos. Usa Ventas, Fiados, Caja e Inventario de siempre.' },
    // Agua (venta de agua de pozo por mensualidad, 29-nov-2026): abonados con código, cobro del mes, cartera, arreglos, cortes. Apagado por defecto.
    'agua.html': { key: 'agua', label: 'Agua · Panel', icon: '💧', obligatorio: false, flagPropio: 'usa_modulo_agua',
                       desc: 'Venta de agua por mensualidad: abonados con código, cobro del mes en un clic, cartera (al día, por vencer, atrasados, parciales, en arreglo, cortados), arreglos de pago, mora, cortes y reconexión. Cobra con Ventas y Caja de siempre.' },
    // Panadería: plan de horneado (usa Producción), cierre del día con merma. Apagado por defecto.
    'panaderia.html': { key: 'panaderia', label: 'Panadería · Panel', icon: '🥖', obligatorio: false, flagPropio: 'usa_modulo_panaderia',
                       desc: 'Qué hornear hoy y cuánto (según la vitrina y lo que se vende), los ingredientes que se van a usar, y el cierre del día con lo que sobró, se botó o faltó. Usa tus recetas de Producción; no toca Caja.' },
    // Taller mecánico (vehículos terrestres): el Panel es la entrada única; las partes se abren dentro de él.
    'taller.html': { key: 'taller', label: 'Taller mecánico · Panel', icon: '🔧', obligatorio: false, flagPropio: 'usa_modulo_taller',
                       desc: 'Todo el taller en un solo lugar: recepción, diagnóstico, presupuesto aprobado línea por línea, reparación, control de calidad y entrega con cobro.' },
    'taller-vehiculos.html': { key: 'taller_vehiculos', label: 'Taller · Vehículos y flotas', icon: '🚗', obligatorio: false, flagPropio: 'usa_modulo_taller', enPanel: 'taller.html',
                       desc: 'Autos, camionetas, motos, camiones, buses y pesados con placa, VIN, kilometraje y dueño.' },
    'taller-ordenes.html': { key: 'taller_ordenes', label: 'Taller · Órdenes y presupuestos', icon: '📋', obligatorio: false, flagPropio: 'usa_modulo_taller', enPanel: 'taller.html',
                       desc: 'Tablero por estado, presupuesto por líneas con aprobación del cliente, repuestos del inventario y entrega con cobro.' },
    'flota.html': { key: 'transporte_flota', label: 'Transporte · Flota', icon: '🚛', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Tus cabezales, camiones, furgones y plataformas con fotos, documentos con vencimiento y estado.' },
    'conductores.html': { key: 'transporte_conductores', label: 'Transporte · Conductores', icon: '🧑‍✈️', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Conductores y ayudantes con documentos, licencias y disponibilidad.' },

    'transporte-rutas.html': { key: 'transporte_rutas', label: 'Transporte · Rutas y tarifas', icon: '🗺️', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Tus rutas habituales con distancia, fronteras y tarifas por viaje, km o tonelada.' },
    'transporte-ordenes.html': { key: 'transporte_ordenes', label: 'Transporte · Órdenes', icon: '📋', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Órdenes de transporte con tablero de despacho, costos del viaje y rentabilidad.' },

    'transporte-liquidaciones.html': { key: 'transporte_liquidaciones', label: 'Transporte · Liquidación de conductores', icon: '💵', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Pago a conductores y ayudantes por viaje, km o comisión, con anticipos y descuentos.' },

    'transporte-subcontratistas.html': { key: 'transporte_subcontratistas', label: 'Transporte · Subcontratistas', icon: '🤝', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Transportistas externos: subcontrata viajes y paga de contado o a crédito (Cuentas por Pagar).' },

    'transporte-portal.html': { key: 'transporte_portal', label: 'Transporte · Portal de clientes', icon: '👥', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Tus clientes ven el seguimiento de sus viajes con enlace privado, PIN y código QR (solo lectura).' },

    'transporte-facturacion.html': { key: 'transporte_facturacion', label: 'Transporte · Facturación y cobranza', icon: '🧾', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Convierte los viajes entregados en venta (contado o crédito) y da seguimiento al cobro.' },

    'transporte-fronteras.html': { key: 'transporte_fronteras', label: 'Transporte · Fronteras y documentos', icon: '🛂', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Cruces de frontera, trámites aduaneros, carta de porte y documentos de cada orden.' },

    'transporte-mantenimiento.html': { key: 'transporte_mantenimiento', label: 'Transporte · Mantenimiento y llantas', icon: '🔧', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Servicios preventivos por km o fecha, órdenes de trabajo del taller y control de llantas.' },

    'transporte-entregas.html': { key: 'transporte_entregas', label: 'Transporte · Entregas e incidencias', icon: '📦', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Prueba de entrega con firma, y registro y seguimiento de incidencias y reclamos de cada viaje.' },

    'transporte-reportes.html': { key: 'transporte_reportes', label: 'Transporte · Reportes e indicadores', icon: '📈', obligatorio: false, flagPropio: 'usa_modulo_transporte', enPanel: 'transporte.html',
                       desc: 'Viajes, ingresos, costos, utilidad, cumplimiento, mantenimiento e incidencias por cliente, ruta, unidad y conductor.' },

    // ---- Mensajería / empresa de delivery: el Panel es la entrada única; las partes se abren dentro de él ----
    'mensajeria.html': { key: 'mensajeria', label: 'Mensajería · Panel', icon: '🛵', obligatorio: false, flagPropio: 'usa_modulo_mensajeria',
                       desc: 'Toda la empresa de delivery en un solo lugar y en orden: recibir el envío, despachar, entregar con foto y cuadrar el efectivo de cada repartidor.' },
    'mensajeria-envios.html': { key: 'mensajeria_envios', label: 'Mensajería · Envíos', icon: '📦', obligatorio: false, flagPropio: 'usa_modulo_mensajeria', enPanel: 'mensajeria.html',
                       desc: 'Guías de envío: quién manda, a quién va, dirección, cuánto cobrar contra entrega y la tarifa por zona calculada sola.' },
    'mensajeria-despacho.html': { key: 'mensajeria_despacho', label: 'Mensajería · Despacho', icon: '🗂️', obligatorio: false, flagPropio: 'usa_modulo_mensajeria', enPanel: 'mensajeria.html',
                       desc: 'Tablero por estado: asigna envíos a repartidores (uno o varios a la vez) y sigue cada entrega.' },
    'mensajeria-repartidor.html': { key: 'mensajeria_repartidor', label: 'Mensajería · Mis entregas', icon: '🛵', obligatorio: false, flagPropio: 'usa_modulo_mensajeria', enPanel: 'mensajeria.html',
                       desc: 'La pantalla del repartidor en su celular: sus entregas, Waze o Google Maps, llamar o WhatsApp, y marcar entregado con foto.' },
    'mensajeria-cuadre.html': { key: 'mensajeria_cuadre', label: 'Mensajería · Cuadre de repartidores', icon: '💵', obligatorio: false, flagPropio: 'usa_modulo_mensajeria', enPanel: 'mensajeria.html',
                       desc: 'Cuánto efectivo debe entregar cada repartidor, cuánto entregó y la diferencia (faltantes y abonos).' },
    'mensajeria-liquidaciones.html': { key: 'mensajeria_liquidaciones', label: 'Mensajería · Liquidar comercios', icon: '🤝', obligatorio: false, flagPropio: 'usa_modulo_mensajeria', enPanel: 'mensajeria.html',
                       desc: 'A cada comercio: lo cobrado a su nombre menos tus tarifas (que entran a Ventas y Caja), con estado de cuenta.' },
    'mensajeria-pagos.html': { key: 'mensajeria_pagos', label: 'Mensajería · Pago a repartidores', icon: '💼', obligatorio: false, flagPropio: 'usa_modulo_mensajeria', enPanel: 'mensajeria.html',
                       desc: 'Lo que ganó cada repartidor por entrega o porcentaje, con descuento de su deuda. Queda como gasto.' },
    'mensajeria-reportes.html': { key: 'mensajeria_reportes', label: 'Mensajería · Reportes', icon: '📊', obligatorio: false, flagPropio: 'usa_modulo_mensajeria', enPanel: 'mensajeria.html',
                       desc: 'Entregas, porcentaje a la primera, tiempos, tarifas y detalle por repartidor, zona y comercio, con Excel.' },
    'mensajeria-ajustes.html': { key: 'mensajeria_ajustes', label: 'Mensajería · Zonas, tarifas y repartidores', icon: '🗺️', obligatorio: false, flagPropio: 'usa_modulo_mensajeria', enPanel: 'mensajeria.html',
                       desc: 'Zonas con su tarifa, precios especiales por comercio, recargos, tope de efectivo y tus repartidores.' },

    // ---- Diseño (secundario: herramientas para diseñadores; interruptor propio) ----
    'diseno-marca-agua.html': { key: 'diseno_marca_agua', label: 'Diseño · Marca de agua', icon: '💧', obligatorio: false, flagPropio: 'usa_modulo_diseno',
                       desc: 'Pon tu logo o tu texto como marca de agua a tus fotos (hasta 50 por tanda) y descárgalas. Las fotos no se guardan en el sistema.' },

    // ---- Fiados (secundario: cuaderno de deudas tipo pulpería) ----
    'fiados.html': { key: 'fiados', label: 'Fiados', icon: '📒', obligatorio: false, flagPropio: 'usa_modulo_fiados',
                       desc: 'Anota quién te debe, cobra pagos o abonos y lleva el control, conectado con Clientes, Inventario, Ventas y Caja.' },

    // ---- Cotizaciones (secundario: apagado por defecto, interruptor propio en Configuración) ----
    'cotizaciones.html': { key: 'cotizaciones', label: 'Cotizaciones', icon: '🗒️', obligatorio: false, flagPropio: 'usa_modulo_cotizaciones',
                       desc: 'Cotizaciones con productos y precios para tus clientes (PDF o WhatsApp). No crean ventas ni créditos, no tocan Caja ni inventario.' },

    // ---- Certificados de regalo (secundario: apagado por defecto, interruptor propio en Configuración) ----
    'certificados.html': { key: 'certificados', label: 'Certificados de regalo', icon: '🎁', obligatorio: false, flagPropio: 'usa_modulo_certificados',
                       desc: 'Certificados de regalo (gift cards) de monto libre: cobrados por adelantado, como venta o de cortesía. Se usan en Ventas con su código.' },

    // ---- Recepción (Turnos) (general opcional: apagado por defecto, interruptor propio en Configuración; no aplica a clínicas) ----
    'recepcion.html': { key: 'recepcion', label: 'Recepción (Turnos)', icon: '🛎️', obligatorio: false, flagPropio: 'usa_modulo_recepcion',
                       desc: 'Turnos tipo banco: da turnos, llama al siguiente y la pantalla del televisor los anuncia con voz. Kiosko "Tome su turno" y seguimiento por QR. No toca ventas, caja ni inventario.' },

    // ---- Calculadora costo-precio (herramienta aislada: no guarda ni cambia datos) ----
    'calculadora-precio.html': { key: 'calculadora_precio', label: 'Calculadora costo-precio', icon: '🧮', obligatorio: false,
                       desc: 'Escribe el costo de un producto y te sugiere a qué precio venderlo para ganar y ser competitivo. Solo calcula: no guarda nada.' },

    // ---- Etiquetas de precio (herramienta aislada: solo LEE Productos/Servicios, no guarda ni cambia datos) ----
    'etiquetas-precio.html': { key: 'etiquetas_precio', label: 'Etiquetas de precio', icon: '🏷️', obligatorio: false,
                       desc: 'Crea etiquetas de precio para tus productos (o escritas a mano) y descárgalas en PDF para imprimir en hoja, rollo de etiquetas o impresora de tickets. Solo lee: no cambia precios ni inventario.' },
  };

  window.NEGOCIO360_MODULOS = MODULOS;
  // Un panel (p. ej. Clínica) se puede abrir si el usuario tiene el panel o cualquiera de las pantallas que van dentro.
  window.NEGOCIO360_PANEL_PERMITIDO = function (archivo, permitidos) {
    const m = MODULOS[archivo]; if (!m || !permitidos) return false;
    if (permitidos.has(m.key)) return true;
    return Object.entries(MODULOS).some(([, h]) => h.enPanel === archivo && permitidos.has(h.key));
  };
})();
