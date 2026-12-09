/* =====================================================================
   CONTRASTE-ACENTO.JS — Negocio360 (09-dic-2026)
   ---------------------------------------------------------------------
   En Personalización cada negocio elige su "color principal". Los módulos
   lo usan como fondo de botones activos, pestañas, etc. con LETRA BLANCA.
   Si el color elegido es muy claro (blanco, durazno, amarillo pálido…),
   esa letra blanca no se ve (caso Multideco: color principal #ffffff).

   Este ayudante vigila el color principal que aplica cada módulo y, SOLO
   si no se puede leer letra blanca encima, lo oscurece lo justo (mismo
   tono) para que se lea. Colores normales no se tocan.

   CANDADOS
     - Solo cambia cómo se VE (variables CSS de la página). No guarda nada
       ni cambia la configuración del cliente.
     - Si el color ya se lee bien, no hace nada.
   ===================================================================== */
(function () {
  if (window.__n360ContrasteAcento) return;
  window.__n360ContrasteAcento = true;
  const root = document.documentElement;
  // Solo se corrige si la letra blanca casi no se ve (contraste < 3: blanco, durazno, amarillo pálido…).
  // En ese caso se oscurece hasta 4 (se lee bien en botones). El morado normal del sistema (4.5) no se toca.
  const MIN_ACTUAR = 3, META = 4;

  function aRgb(c) {
    c = String(c || '').trim();
    let m = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (m) {
      let h = m[1]; if (h.length === 3) h = h.split('').map(x => x + x).join('');
      return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16));
    }
    m = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
    return m ? [+m[1], +m[2], +m[3]] : null;
  }
  function lum(rgb) {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  const contrasteBlanco = rgb => 1.05 / (lum(rgb) + 0.05);
  const hex = rgb => '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

  // Oscurece en pasos (mismo tono) hasta que la letra blanca se lea
  function legible(rgb) {
    let c = rgb.slice(), i = 0;
    while (contrasteBlanco(c) < META && i++ < 60) c = c.map(v => v * 0.95);
    return c;
  }

  let aplicando = false;
  function revisar() {
    if (aplicando) return;
    const val = root.style.getPropertyValue('--accent');
    if (!val) return;
    const rgb = aRgb(val);
    if (!rgb || contrasteBlanco(rgb) >= MIN_ACTUAR) return;
    const nuevo = hex(legible(rgb));
    aplicando = true;
    try {
      root.dataset.acentoOriginal = val.trim();
      root.style.setProperty('--accent', nuevo);
      root.style.setProperty('--accent-soft', nuevo + '22');
      root.style.setProperty('--border-focus', nuevo);
    } finally { aplicando = false; }
  }

  try {
    new MutationObserver(revisar).observe(root, { attributes: true, attributeFilter: ['style'] });
  } catch (_) {}
  revisar();
  window.N360ContrasteAcento = { revisar, contrasteBlanco: c => { const r = aRgb(c); return r ? contrasteBlanco(r) : null; } };
})();
