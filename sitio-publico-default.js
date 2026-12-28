/* ============================================================
   SITIO-PUBLICO-DEFAULT.JS — Negocio360
   Contenido de fábrica de la página pública (index.html).
   - La página muestra lo publicado desde el panel de administrador
     (tabla sitio_publico). Este archivo solo se usa si todavía no se
     ha publicado nada o si no hay conexión.
   - El panel de administrador lo usa como punto de partida y para
     "Restablecer contenido de fábrica".
   Formato de textos: *palabras* = resaltadas con el color de la marca;
   un salto de línea en el editor = salto de línea en la página.
   ============================================================ */
(function () {
  'use strict';
  window.N360_SITIO_DEFAULT = {
    esquema: 1,
    general: {
      marca: 'Negocio360',
      seo_titulo: 'Negocio360 — Controla tu negocio. Vende más. Gana más.',
      seo_descripcion: 'Sistema en la nube para ventas, inventario, caja, clientes, créditos y reportes. Para tiendas, distribuidoras, restaurantes, farmacias, clínicas, talleres y más. Planes desde US$5 al mes.',
      whatsapp: '50581294177',
      whatsapp_mensaje: 'Hola, quiero información sobre Negocio360',
      correo: 'soporte@negocio360.app',
      ubicacion: 'Managua, Nicaragua',
      boton_whatsapp_flotante: true,
      anuncio_activo: false,
      anuncio_texto: '🎉 Nuevo: catálogo digital Catálogo360 para vender por WhatsApp',
      anuncio_enlace: 'catalogo360-registro.html',
    },
    orden: ['hero', 'cifras', 'funciones', 'negocios', 'pasos', 'planes', 'demo', 'apps', 'testimonios', 'faq', 'cta'],
    secciones: {
      hero: {
        visible: true,
        insignia: 'Sistema todo en uno para tu negocio',
        titulo: 'Controla tu negocio.\nVende más. *Gana más.*',
        subtitulo: 'Ventas, inventario, caja, clientes, créditos y reportes en un solo lugar, desde la computadora o el celular. Sin instalar nada y con soporte por WhatsApp.',
        boton1_texto: 'Comenzar ahora',
        boton1_enlace: 'register.html',
        boton2_texto: 'Ver planes',
        boton2_enlace: '#planes',
        puntos: [
          { texto: 'Planes desde US$5 al mes' },
          { texto: 'Funciona en celular y computadora' },
          { texto: 'Sin contratos: cancela cuando quieras' },
        ],
        imagen: '',
      },
      cifras: {
        visible: true,
        items: [
          { valor: '50+', texto: 'módulos para tu negocio' },
          { valor: '13', texto: 'paquetes por tipo de negocio' },
          { valor: 'C$ y US$', texto: 'trabaja en córdobas o dólares' },
          { valor: '100%', texto: 'en la nube, sin instalar' },
        ],
      },
      funciones: {
        visible: true,
        menu: 'Funciones',
        etiqueta: 'Funciones',
        titulo: 'Todo lo que tu negocio necesita, *conectado*',
        subtitulo: 'Cada venta descuenta el inventario, entra a Caja y aparece en tus reportes al instante. Nada se lleva por separado.',
        items: [
          { icono: '💰', titulo: 'Ventas y punto de venta', texto: 'Vende en segundos con lector de código de barras, precios por mayoreo, combos, promociones y pagos mixtos. Ticket, comprobante carta o WhatsApp.' },
          { icono: '📦', titulo: 'Inventario al día', texto: 'Existencias en tiempo real, alertas de producto bajo, Kardex de cada producto, ajustes con motivo e importación desde Excel.' },
          { icono: '🏦', titulo: 'Caja y bancos', texto: 'Efectivo, BAC, BANPRO, LAFISE y más en un solo lugar. Cierre de caja con arqueo, caja chica y transferencias entre cuentas.' },
          { icono: '🧾', titulo: 'Créditos y cobranza', texto: 'Vende al crédito con cuotas, abonos con recibo, mora y estado de cuenta. También fiados y cuentas por pagar a proveedores.' },
          { icono: '📊', titulo: 'Reportes que sí sirven', texto: 'Cuánto vendiste, cuánto ganaste y en qué se fue el dinero, por día, mes o año. Exporta a Excel y PDF.' },
          { icono: '🤖', titulo: 'Asistente con IA', texto: 'Pregúntale a tu negocio en lenguaje normal: “¿cuánto vendí hoy?”, “¿qué producto deja más?” y recibe la respuesta con tus datos.' },
          { icono: '🏬', titulo: 'Sucursales y bodegas', texto: 'Cada sucursal con su inventario, caja y usuarios, traslados entre ellas y un reporte general de todo el grupo.' },
          { icono: '🔐', titulo: 'Usuarios y permisos', texto: 'Cada empleado con su código y solo los módulos que le asignes. Auditoría de quién hizo cada cosa y a qué hora.' },
          { icono: '📇', titulo: 'Catálogo360', texto: 'Tu catálogo digital con enlace y QR propios. Tus clientes ven fotos y precios y te piden directo por WhatsApp.' },
        ],
      },
      negocios: {
        visible: true,
        menu: 'Tipos de negocio',
        etiqueta: 'Para cada rubro',
        titulo: 'Hecho para *tu tipo de negocio*',
        subtitulo: 'Además del sistema completo, enciende el paquete de tu rubro y trabaja con pantallas pensadas para tu día a día.',
        items: [
          { icono: '🏪', nombre: 'Tiendas y distribuidoras', texto: 'Mayoreo y detalle, crédito y rutas de venta.' },
          { icono: '🍽️', nombre: 'Restaurantes y heladerías', texto: 'Mesas, comandas, cocina y menú por QR.' },
          { icono: '💊', nombre: 'Farmacias', texto: 'Lotes, vencimientos, recetas y controlados.' },
          { icono: '🩺', nombre: 'Clínicas', texto: 'Agenda, expediente, sala de espera y seguros.' },
          { icono: '🐾', nombre: 'Veterinarias', texto: 'Mascotas, vacunas, citas y hospitalización.' },
          { icono: '🔧', nombre: 'Talleres mecánicos', texto: 'Órdenes, presupuestos aprobados y entrega.' },
          { icono: '🚛', nombre: 'Transporte de carga', texto: 'Viajes, flota, conductores y fronteras.' },
          { icono: '🛵', nombre: 'Mensajería y delivery', texto: 'Guías, repartidores y cuadre de efectivo.' },
          { icono: '🛏️', nombre: 'Hoteles', texto: 'Habitaciones, reservas y housekeeping.' },
          { icono: '🌾', nombre: 'Agroservicios', texto: 'Productores, crédito a cosecha e IPSA.' },
          { icono: '💼', nombre: 'Microfinancieras', texto: 'Préstamos y ruta de cobro casa por casa.' },
          { icono: '💧', nombre: 'Venta de agua', texto: 'Abonados, mensualidades, mora y cortes.' },
          { icono: '🥖', nombre: 'Panaderías', texto: 'Plan de horneado y cierre con merma.' },
          { icono: '🧪', nombre: 'Insumos médicos', texto: 'Control por lote y vencimiento.' },
        ],
      },
      pasos: {
        visible: true,
        menu: 'Cómo funciona',
        etiqueta: 'Primeros pasos',
        titulo: 'Empieza *hoy mismo*',
        subtitulo: 'De cero a controlar tu negocio en menos de 10 minutos.',
        items: [
          { titulo: 'Regístrate', texto: 'Crea tu cuenta con el código de acceso que te enviamos por WhatsApp.' },
          { titulo: 'Configura tu negocio', texto: 'Sube tu logo y tus productos, o impórtalos desde Excel, con la guía paso a paso.' },
          { titulo: 'Empieza a vender', texto: 'Registra ventas, gastos y clientes desde el celular o la computadora.' },
          { titulo: 'Analiza y crece', texto: 'Mira tus reportes y pregúntale al asistente cómo va tu negocio.' },
        ],
      },
      planes: {
        visible: true,
        menu: 'Planes',
        etiqueta: 'Planes',
        titulo: 'Un plan para *cada etapa* de tu negocio',
        subtitulo: 'Precios claros, sin costos ocultos y sin permanencia. Cambia de plan cuando tu negocio crezca.',
        moneda: 'US$',
        nota: 'Precios en dólares, pago mensual. Puedes pagar en córdobas al tipo de cambio del día.',
        items: [
          {
            nombre: 'Básico', precio: '5', periodo: '/mes', destacado: false, insignia: '',
            descripcion: 'Para ordenar tu negocio desde el primer día.',
            incluye_titulo: 'Incluye:',
            caracteristicas: [
              { texto: 'Ventas y punto de venta (POS)', incluido: true },
              { texto: 'Inventario con alertas y Kardex', incluido: true },
              { texto: 'Clientes, fiados y cotizaciones', incluido: true },
              { texto: 'Compras, gastos y proveedores', incluido: true },
              { texto: 'Caja: efectivo y bancos', incluido: true },
              { texto: 'Reportes en Excel y PDF', incluido: true },
              { texto: 'Tickets, comprobantes y envío por WhatsApp', incluido: true },
              { texto: 'Códigos de barras y etiquetas de precio', incluido: true },
              { texto: 'Hasta 2 usuarios', incluido: true },
              { texto: 'Créditos y proformas', incluido: false },
              { texto: 'Sucursales y bodegas', incluido: false },
            ],
            boton_texto: 'Elegir Básico', boton_enlace: 'register.html',
          },
          {
            nombre: 'Profesional', precio: '10', periodo: '/mes', destacado: true, insignia: 'Más elegido',
            descripcion: 'Para el negocio que vende al crédito y tiene empleados.',
            incluye_titulo: 'Todo lo del Básico, más:',
            caracteristicas: [
              { texto: 'Créditos con cuotas, abonos y mora', incluido: true },
              { texto: 'Proformas convertibles a venta', incluido: true },
              { texto: 'Cuentas por pagar a proveedores', incluido: true },
              { texto: 'Salarios, comisiones y vendedores', incluido: true },
              { texto: 'Catálogo360: catálogo digital con QR', incluido: true },
              { texto: 'Agenda, estadísticas y auditoría', incluido: true },
              { texto: 'Puntos, certificados de regalo y delivery', incluido: true },
              { texto: '1 paquete de tu rubro (restaurante, farmacia, clínica, taller…)', incluido: true },
              { texto: 'Hasta 6 usuarios', incluido: true },
              { texto: 'Sucursales y bodegas', incluido: false },
            ],
            boton_texto: 'Elegir Profesional', boton_enlace: 'register.html',
          },
          {
            nombre: 'Empresarial', precio: '20', periodo: '/mes', destacado: false, insignia: '',
            descripcion: 'Para empresas con sucursales, bodegas o contador.',
            incluye_titulo: 'Todo lo del Profesional, más:',
            caracteristicas: [
              { texto: 'Sucursales y bodegas con traslados', incluido: true },
              { texto: 'Reporte general de todas tus sucursales', incluido: true },
              { texto: 'Contabilidad completa (partida doble)', incluido: true },
              { texto: 'Producción y costo real de fabricación', incluido: true },
              { texto: 'Asistente con inteligencia artificial', incluido: true },
              { texto: 'Todos los paquetes por tipo de negocio', incluido: true },
              { texto: 'Dispositivos autorizados', incluido: true },
              { texto: 'Usuarios y sucursales ilimitados', incluido: true },
              { texto: 'Soporte prioritario', incluido: true },
            ],
            boton_texto: 'Elegir Empresarial', boton_enlace: 'register.html',
          },
        ],
      },
      demo: {
        visible: false,
        menu: 'Demo',
        etiqueta: 'Demo',
        titulo: 'Míralo funcionar en *2 minutos*',
        subtitulo: 'Así se ve un día normal administrando tu negocio con Negocio360.',
        youtube: '',
      },
      apps: {
        visible: true,
        menu: 'Apps',
        etiqueta: 'Apps',
        titulo: 'Úsalo *donde estés*',
        subtitulo: 'En el navegador de cualquier equipo, o instala la app en tu celular Android o tu computadora con Windows.',
        items: [
          { icono: '📱', titulo: 'App para Android', texto: 'Administra ventas, inventario y clientes desde tu celular.', boton_texto: 'Descargar APK', enlace: 'https://github.com/JackARAUZ12/Negocio360/raw/main/app-debug.apk', nota: 'Activa “orígenes desconocidos” para instalarla.' },
          { icono: '💻', titulo: 'App para Windows', texto: 'Acceso directo en tu escritorio, sin abrir el navegador.', boton_texto: 'Descargar para Windows', enlace: 'https://github.com/JackARAUZ12/Negocio360/raw/main/Negocio360-Setup.exe', nota: 'Necesita internet, igual que la versión web.' },
        ],
      },
      testimonios: {
        visible: false,
        menu: 'Testimonios',
        etiqueta: 'Testimonios',
        titulo: 'Lo que dicen *nuestros clientes*',
        subtitulo: '',
        items: [],
      },
      faq: {
        visible: true,
        menu: 'Preguntas',
        etiqueta: 'Preguntas frecuentes',
        titulo: '¿Tienes *dudas*?',
        subtitulo: 'Si no encuentras tu respuesta, escríbenos por WhatsApp.',
        items: [
          { pregunta: '¿Necesito instalar algo?', respuesta: 'No. Negocio360 funciona en el navegador de cualquier computadora, tablet o celular. Si prefieres, puedes instalar la app para Android o Windows.' },
          { pregunta: '¿Qué diferencia hay entre los planes?', respuesta: 'Los tres incluyen ventas, inventario, caja, clientes y reportes. El Profesional suma créditos, proformas, salarios y un paquete de tu rubro. El Empresarial suma sucursales, contabilidad, producción, inteligencia artificial y todos los paquetes.' },
          { pregunta: '¿Puedo cambiar de plan después?', respuesta: 'Sí. Puedes subir o bajar de plan cuando quieras y tu información se mantiene igual.' },
          { pregunta: '¿Funciona con impresora de tickets y lector de código de barras?', respuesta: 'Sí. Imprime tickets de 58 y 80 mm, comprobantes tamaño carta y etiquetas, y lee códigos de barras para vender más rápido.' },
          { pregunta: '¿Mis datos están seguros?', respuesta: 'Sí. Cada negocio solo puede ver su propia información, protegida en la base de datos, y cada usuario entra con su propio código. Además puedes descargar toda tu información cuando quieras.' },
          { pregunta: '¿Puedo trabajar en dólares?', respuesta: 'Sí. Tu cuenta puede trabajar en córdobas o en dólares, y ver los montos en la otra moneda con tu tasa de cambio.' },
          { pregunta: '¿Puedo cancelar cuando quiera?', respuesta: 'Sí. No hay contratos ni permanencia: cancelas cuando quieras, sin penalización.' },
          { pregunta: '¿Cómo activo mi cuenta?', respuesta: 'Escríbenos por WhatsApp, te enviamos tu código de acceso y te ayudamos con los primeros pasos. Toma menos de 5 minutos.' },
        ],
      },
      cta: {
        visible: true,
        titulo: '¿Listo para llevar tu negocio al *siguiente nivel*?',
        subtitulo: 'Escríbenos y en minutos tienes tu cuenta lista para empezar a vender.',
        boton1_texto: 'Registrarme',
        boton1_enlace: 'register.html',
        mostrar_whatsapp: true,
        whatsapp_texto: 'Hablar por WhatsApp',
      },
    },
    pie: {
      descripcion: 'El sistema todo en uno para administrar y hacer crecer tu negocio.',
      columnas: [
        { titulo: 'Producto', enlaces: [
          { texto: 'Funciones', enlace: '#funciones' }, { texto: 'Planes', enlace: '#planes' },
          { texto: 'Tipos de negocio', enlace: '#negocios' }, { texto: 'Catálogo360', enlace: 'catalogo360-registro.html' } ] },
        { titulo: 'Ayuda', enlaces: [
          { texto: 'Preguntas frecuentes', enlace: '#faq' }, { texto: 'Hablar por WhatsApp', enlace: 'whatsapp' },
          { texto: 'Cómo eliminar tu cuenta', enlace: 'eliminar-cuenta.html' } ] },
        { titulo: 'Cuenta', enlaces: [
          { texto: 'Iniciar sesión', enlace: 'login.html' }, { texto: 'Registrarme', enlace: 'register.html' } ] },
      ],
      redes: [
        { red: 'Facebook', enlace: '' }, { red: 'Instagram', enlace: '' }, { red: 'TikTok', enlace: '' }, { red: 'YouTube', enlace: '' },
      ],
      legal: [
        { texto: 'Términos y condiciones', enlace: 'terminos.html' }, { texto: 'Privacidad', enlace: 'privacidad.html' },
      ],
      copyright: '© {año} Negocio360. Todos los derechos reservados.',
    },
  };
})();
