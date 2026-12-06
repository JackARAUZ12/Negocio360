/* =====================================================================
   HEIC-CONVERTIR.JS — Negocio360 (06-dic-2026)
   ---------------------------------------------------------------------
   Muchos teléfonos (Samsung y otros Android, y iPhone) guardan las fotos
   en formato HEIC/HEIF. El navegador de Android no sabe abrir ese
   formato, y por eso salía "No se pudo procesar esa imagen".
   Este ayudante:
     - Detecta si la foto es HEIC (por tipo, por nombre o por su firma interna).
     - SOLO en ese caso descarga el convertidor (no pesa nada si no se usa)
       y la convierte a JPG dentro del teléfono (la foto no sale a ningún lado).
   CANDADOS: no cambia nada si la foto ya es JPG/PNG/WebP; si el
   convertidor no carga (sin internet), devuelve un error claro.
   ===================================================================== */
(function () {
  if (window.N360Heic) return;
  const URLS = [
    'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js',
    'https://unpkg.com/heic2any@0.0.4/dist/heic2any.min.js',
  ];
  let carga = null;

  function cargar() {
    if (window.heic2any) return Promise.resolve(window.heic2any);
    if (carga) return carga;
    carga = new Promise((resolve, reject) => {
      let i = 0;
      const intentar = () => {
        if (i >= URLS.length) { carga = null; reject(new Error('No se pudo cargar el convertidor de fotos HEIC. Revisa tu conexión a internet e intenta otra vez.')); return; }
        const s = document.createElement('script');
        s.src = URLS[i++]; s.async = true;
        s.onload = () => (window.heic2any ? resolve(window.heic2any) : intentar());
        s.onerror = () => { s.remove(); intentar(); };
        document.head.appendChild(s);
      };
      intentar();
    });
    return carga;
  }

  async function esHeic(archivo) {
    if (!archivo) return false;
    if (/image\/hei[cf]/i.test(archivo.type || '')) return true;
    if (/\.(heic|heif)$/i.test(archivo.name || '')) return true;
    try {   // firma interna: bytes 4-12 = "ftypheic", "ftypmif1"...
      const b = new Uint8Array(await archivo.slice(4, 12).arrayBuffer());
      return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)/.test(String.fromCharCode.apply(null, b));
    } catch (_) { return false; }
  }

  // Convierte HEIC → JPG (Blob). Si el archivo trae varias imágenes, usa la primera.
  async function aJpeg(archivo) {
    const h = await cargar();
    const r = await h({ blob: archivo, toType: 'image/jpeg', quality: 0.85 });
    return Array.isArray(r) ? r[0] : r;
  }

  window.N360Heic = { esHeic, aJpeg, cargar };
})();
