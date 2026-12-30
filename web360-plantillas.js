/* ============================================================
   WEB360-PLANTILLAS.JS — diseños de la página web de cada negocio
   Cada diseño es solo "estilo": colores, letras, portada, adornos y
   una cinta de temporada. El mismo motor (web360-publico.js) los dibuja.
   grupo: 'base' (todo el año) | 'temporada'
   rubros: para qué negocios se recomienda ('todos' = cualquiera)
   fechas: [mesDesde, diaDesde, mesHasta, diaHasta] para sugerirlo
   ============================================================ */
(function () {
  'use strict';
  const F = {
    inter: 'Inter:wght@400;500;600;700;800',
    poppins: 'Poppins:wght@400;500;600;700;800',
    playfair: 'Playfair+Display:wght@600;700;800',
    bebas: 'Bebas+Neue',
    montserrat: 'Montserrat:wght@400;500;600;700;800',
    dm: 'DM+Serif+Display',
    fredoka: 'Fredoka:wght@400;500;600;700',
  };
  const P = {
    // ---------- todo el año ----------
    moderna: { nombre: 'Moderna', grupo: 'base', rubros: ['todos'], fuentes: [F.inter, F.poppins], titulo: 'Poppins', cuerpo: 'Inter',
      c: { fondo: '#f8fafc', sup: '#ffffff', texto: '#0f172a', suave: '#64748b', acento: '#4f46e5', acento2: '#06b6d4', borde: '#e2e8f0', heroA: '#4f46e5', heroB: '#06b6d4', heroTexto: '#ffffff' }, radio: 18, hero: 'degradado' },
    urbana: { nombre: 'Urbana', grupo: 'base', rubros: ['barberia'], fuentes: [F.bebas, F.inter], titulo: 'Bebas Neue', cuerpo: 'Inter', tituloMayus: true,
      c: { fondo: '#0b0b0c', sup: '#17171a', texto: '#f5f5f4', suave: '#a8a29e', acento: '#d4a24c', acento2: '#b91c1c', borde: '#2a2a2e', heroA: '#0b0b0c', heroB: '#262626', heroTexto: '#f5f5f4' }, radio: 6, hero: 'rayas' },
    elegante: { nombre: 'Elegante', grupo: 'base', rubros: ['barberia', 'todos'], fuentes: [F.playfair, F.inter], titulo: 'Playfair Display', cuerpo: 'Inter',
      c: { fondo: '#faf7f2', sup: '#ffffff', texto: '#1c1917', suave: '#78716c', acento: '#a16207', acento2: '#1c1917', borde: '#e7e0d4', heroA: '#1c1917', heroB: '#44403c', heroTexto: '#faf7f2' }, radio: 4, hero: 'clasico' },
    glam: { nombre: 'Glam', grupo: 'base', rubros: ['barberia'], fuentes: [F.playfair, F.poppins], titulo: 'Playfair Display', cuerpo: 'Poppins',
      c: { fondo: '#fff7f9', sup: '#ffffff', texto: '#3b0a1e', suave: '#9d6b7c', acento: '#db2777', acento2: '#f59e0b', borde: '#fbd5e2', heroA: '#f9a8d4', heroB: '#fde68a', heroTexto: '#3b0a1e' }, radio: 22, hero: 'degradado' },
    fresca: { nombre: 'Fresca', grupo: 'base', rubros: ['farmacia', 'veterinaria', 'clinica', 'todos'], fuentes: [F.poppins, F.inter], titulo: 'Poppins', cuerpo: 'Inter',
      c: { fondo: '#f0fdfa', sup: '#ffffff', texto: '#042f2e', suave: '#4b7c78', acento: '#0d9488', acento2: '#22c55e', borde: '#ccfbf1', heroA: '#14b8a6', heroB: '#a7f3d0', heroTexto: '#042f2e' }, radio: 20, hero: 'ondas' },
    vibrante: { nombre: 'Vibrante', grupo: 'base', rubros: ['todos'], fuentes: [F.montserrat], titulo: 'Montserrat', cuerpo: 'Montserrat',
      c: { fondo: '#faf5ff', sup: '#ffffff', texto: '#1e1b4b', suave: '#6b7280', acento: '#9333ea', acento2: '#ec4899', borde: '#ede9fe', heroA: '#7c3aed', heroB: '#ec4899', heroTexto: '#ffffff' }, radio: 24, hero: 'degradado' },
    minimal: { nombre: 'Minimal', grupo: 'base', rubros: ['todos'], fuentes: [F.inter], titulo: 'Inter', cuerpo: 'Inter',
      c: { fondo: '#ffffff', sup: '#ffffff', texto: '#111111', suave: '#6b6b6b', acento: '#111111', acento2: '#111111', borde: '#e5e5e5', heroA: '#ffffff', heroB: '#f4f4f4', heroTexto: '#111111' }, radio: 0, hero: 'plano' },
    natural: { nombre: 'Natural', grupo: 'base', rubros: ['agroservicio', 'panaderia', 'todos'], fuentes: [F.dm, F.inter], titulo: 'DM Serif Display', cuerpo: 'Inter',
      c: { fondo: '#f7f5ef', sup: '#ffffff', texto: '#1f2a1c', suave: '#6b7262', acento: '#4d7c0f', acento2: '#a16207', borde: '#e3dfd2', heroA: '#365314', heroB: '#65a30d', heroTexto: '#f7f5ef' }, radio: 14, hero: 'ondas' },
    sabor: { nombre: 'Sabor', grupo: 'base', rubros: ['restaurante', 'heladeria', 'panaderia'], fuentes: [F.fredoka, F.inter], titulo: 'Fredoka', cuerpo: 'Inter',
      c: { fondo: '#fff8f1', sup: '#ffffff', texto: '#3b1d0b', suave: '#8a6a55', acento: '#ea580c', acento2: '#dc2626', borde: '#fde3cc', heroA: '#ea580c', heroB: '#facc15', heroTexto: '#ffffff' }, radio: 22, hero: 'degradado' },
    // ---------- temporadas ----------
    anonuevo: { nombre: 'Año Nuevo', grupo: 'temporada', rubros: ['todos'], fechas: [12, 26, 1, 10], fuentes: [F.playfair, F.inter], titulo: 'Playfair Display', cuerpo: 'Inter', deco: 'confeti', cinta: '✨ ¡Feliz Año Nuevo! Gracias por preferirnos',
      c: { fondo: '#0a0a0f', sup: '#15151d', texto: '#f8f5ec', suave: '#b5ad99', acento: '#e3b341', acento2: '#f8f5ec', borde: '#2a2a36', heroA: '#0a0a0f', heroB: '#3a2f12', heroTexto: '#f8f5ec' }, radio: 10, hero: 'clasico' },
    sanvalentin: { nombre: 'San Valentín', grupo: 'temporada', rubros: ['todos'], fechas: [2, 1, 2, 15], fuentes: [F.playfair, F.poppins], titulo: 'Playfair Display', cuerpo: 'Poppins', deco: 'corazones', cinta: '💘 Mes del amor y la amistad',
      c: { fondo: '#fff1f3', sup: '#ffffff', texto: '#4c0519', suave: '#9f5068', acento: '#e11d48', acento2: '#fb7185', borde: '#fecdd3', heroA: '#e11d48', heroB: '#fb7185', heroTexto: '#ffffff' }, radio: 22, hero: 'degradado' },
    clases: { nombre: 'Regreso a clases', grupo: 'temporada', rubros: ['todos'], fechas: [1, 10, 2, 20], fuentes: [F.fredoka, F.inter], titulo: 'Fredoka', cuerpo: 'Inter', deco: 'lapices', cinta: '🎒 ¡Listos para el regreso a clases!',
      c: { fondo: '#f5f9ff', sup: '#ffffff', texto: '#172554', suave: '#5b6b8c', acento: '#2563eb', acento2: '#f59e0b', borde: '#dbe7ff', heroA: '#2563eb', heroB: '#f59e0b', heroTexto: '#ffffff' }, radio: 18, hero: 'cuaderno' },
    verano: { nombre: 'Verano', grupo: 'temporada', rubros: ['todos'], fechas: [3, 20, 5, 10], fuentes: [F.fredoka, F.inter], titulo: 'Fredoka', cuerpo: 'Inter', deco: 'burbujas', cinta: '☀️ ¡Disfruta el verano con nosotros!',
      c: { fondo: '#fffbeb', sup: '#ffffff', texto: '#422006', suave: '#8a6d3b', acento: '#0891b2', acento2: '#f59e0b', borde: '#fde68a', heroA: '#06b6d4', heroB: '#fbbf24', heroTexto: '#ffffff' }, radio: 24, hero: 'ondas' },
    madres: { nombre: 'Día de las Madres', grupo: 'temporada', rubros: ['todos'], fechas: [5, 15, 5, 31], fuentes: [F.playfair, F.poppins], titulo: 'Playfair Display', cuerpo: 'Poppins', deco: 'flores', cinta: '💐 ¡Feliz Día de las Madres! (30 de mayo)',
      c: { fondo: '#fdf4ff', sup: '#ffffff', texto: '#4a044e', suave: '#94608f', acento: '#c026d3', acento2: '#f472b6', borde: '#f5d0fe', heroA: '#c026d3', heroB: '#f9a8d4', heroTexto: '#ffffff' }, radio: 24, hero: 'degradado' },
    patrias: { nombre: 'Fiestas Patrias', grupo: 'temporada', rubros: ['todos'], fechas: [9, 1, 9, 20], fuentes: [F.montserrat], titulo: 'Montserrat', cuerpo: 'Montserrat', deco: 'banderas', cinta: '🇳🇮 ¡Felices Fiestas Patrias!',
      c: { fondo: '#f5f9ff', sup: '#ffffff', texto: '#0b2a5b', suave: '#56709a', acento: '#0b5fbd', acento2: '#0b5fbd', borde: '#d6e4fb', heroA: '#0b5fbd', heroB: '#4f8fe0', heroTexto: '#ffffff' }, radio: 14, hero: 'bandera' },
    halloween: { nombre: 'Halloween', grupo: 'temporada', rubros: ['todos'], fechas: [10, 15, 10, 31], fuentes: [F.fredoka, F.inter], titulo: 'Fredoka', cuerpo: 'Inter', deco: 'murcielagos', cinta: '🎃 Ofertas de miedo este Halloween',
      c: { fondo: '#120b1c', sup: '#1f1530', texto: '#fdf4e7', suave: '#c4b1d6', acento: '#f97316', acento2: '#a855f7', borde: '#33244a', heroA: '#120b1c', heroB: '#4c1d95', heroTexto: '#fdf4e7' }, radio: 16, hero: 'degradado' },
    blackfriday: { nombre: 'Black Friday', grupo: 'temporada', rubros: ['todos'], fechas: [11, 15, 11, 30], fuentes: [F.bebas, F.inter], titulo: 'Bebas Neue', cuerpo: 'Inter', tituloMayus: true, cinta: '🔥 BLACK FRIDAY · Precios especiales',
      c: { fondo: '#000000', sup: '#111111', texto: '#ffffff', suave: '#a3a3a3', acento: '#facc15', acento2: '#ef4444', borde: '#262626', heroA: '#000000', heroB: '#1c1917', heroTexto: '#ffffff' }, radio: 4, hero: 'rayas' },
    purisima: { nombre: 'Purísima / Gritería', grupo: 'temporada', rubros: ['todos'], fechas: [11, 28, 12, 9], fuentes: [F.playfair, F.inter], titulo: 'Playfair Display', cuerpo: 'Inter', deco: 'estrellas', cinta: '🙏 ¿Quién causa tanta alegría? ¡La Concepción de María!',
      c: { fondo: '#f4f8ff', sup: '#ffffff', texto: '#0c2340', suave: '#5a7192', acento: '#1d5fb8', acento2: '#e0b84f', borde: '#d8e5f8', heroA: '#1d5fb8', heroB: '#8fb8ec', heroTexto: '#ffffff' }, radio: 18, hero: 'clasico' },
    navidad: { nombre: 'Navidad', grupo: 'temporada', rubros: ['todos'], fechas: [12, 1, 12, 31], fuentes: [F.playfair, F.poppins], titulo: 'Playfair Display', cuerpo: 'Poppins', deco: 'nieve', cinta: '🎄 ¡Felices fiestas! Te esperamos',
      c: { fondo: '#fbf7f2', sup: '#ffffff', texto: '#1f2a1c', suave: '#6b6f5e', acento: '#b91c1c', acento2: '#15803d', borde: '#eadfd2', heroA: '#7f1d1d', heroB: '#15803d', heroTexto: '#fffaf0' }, radio: 16, hero: 'degradado' },
  };
  Object.keys(P).forEach(k => { P[k].clave = k; });

  // ¿está la fecha (hoy) dentro de la ventana sugerida del diseño?
  function enFecha(t, d) {
    if (!t.fechas) return false;
    const [m1, d1, m2, d2] = t.fechas, v = (d.getMonth() + 1) * 100 + d.getDate(), a = m1 * 100 + d1, b = m2 * 100 + d2;
    return a <= b ? (v >= a && v <= b) : (v >= a || v <= b);
  }
  // siguiente fecha (YYYY-MM-DD) de inicio/fin sugerida para programar la temporada
  function rangoSugerido(t, hoy) {
    if (!t.fechas) return null;
    const [m1, d1, m2, d2] = t.fechas; let y = hoy.getFullYear();
    let ini = new Date(y, m1 - 1, d1), fin = new Date(m1 <= m2 ? y : y + 1, m2 - 1, d2);
    if (fin < hoy) { ini = new Date(y + 1, m1 - 1, d1); fin = new Date(m1 <= m2 ? y + 1 : y + 2, m2 - 1, d2); }
    if (ini < hoy && fin >= hoy) ini = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    const f = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    return [f(ini), f(fin)];
  }
  window.Web360Plantillas = { lista: P, obtener: k => P[k] || P.moderna, enFecha, rangoSugerido };
})();
