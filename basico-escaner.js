/* ============================================================
   BASICO-ESCANER.JS — Negocio360 Base · escanear códigos con la cámara
   Igual que en el sistema completo:
   1) BarcodeDetector (lector nativo de Chrome / Android), sin depender de internet.
   2) Si el navegador no lo tiene (iPhone, navegadores viejos): ZXing.
   Extra: botón "Capturar" (foto fija, el camino más seguro), zoom, linterna,
   sonido y vibración al leer, y modo continuo para vender varios seguidos.
   ============================================================ */
(function () {
  'use strict';
  const N = () => window.BN;
  const ZX = ['https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5', 'https://unpkg.com/@zxing/browser@0.1.5'];
  let st = null;

  function bip() {
    try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(), g = a.createGain(); o.frequency.value = 1650; g.gain.value = 0.08; o.connect(g); g.connect(a.destination); o.start(); setTimeout(() => { o.stop(); a.close(); }, 110); } catch (_) {}
    if (navigator.vibrate) navigator.vibrate(60);
  }
  async function zxing() {
    const ns = () => (typeof ZXingBrowser !== 'undefined' ? ZXingBrowser : (typeof ZXing !== 'undefined' ? ZXing : null));
    if (ns()) return ns();
    for (const u of ZX) { try { await N().cargarScript(u); if (ns()) return ns(); } catch (_) {} }
    return null;
  }
  function detener() {
    if (!st) return;
    st.vivo = false;
    if (st.raf) cancelAnimationFrame(st.raf);
    if (st.zx) { try { st.zx.reset ? st.zx.reset() : null; } catch (_) {} try { st.ctrl && st.ctrl.stop(); } catch (_) {} }
    if (st.stream) st.stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
    st = null;
  }

  /* abrir({ titulo, continuo, alLeer(codigo) -> (true = seguir escaneando) }) */
  function abrir(op) {
    op = op || {};
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.isSecureContext) { N().toast('Este navegador no permite usar la cámara aquí.', 'mal'); return; }
    detener();
    const m = N().modal({
      titulo: op.titulo || 'Escanear código', clase: 'esc-modal',
      html: `<div class="esc-video"><video playsinline muted autoplay></video><div class="esc-marco"><i></i></div><div class="esc-ultimo" hidden></div></div>
        <div class="esc-ctrl"><label class="esc-zoom" hidden>🔍<input type="range" min="1" max="1" step="0.1" value="1" aria-label="Zoom"></label>
          <button class="btn btn-sec btn-sm" type="button" data-luz hidden>🔦 Linterna</button></div>
        <p class="esc-ayuda">Pon el código dentro del recuadro. Si no lo lee solo, toca <b>Capturar</b>.</p><div class="err" data-err></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>${op.continuo ? 'Terminar' : 'Cancelar'}</button><button class="btn btn-pri" type="button" data-cap>📸 Capturar</button>`,
      alCerrar: detener,
    });
    const video = m.q('video'), err = m.q('[data-err]');
    st = { vivo: true, ultimo: '', ultimoT: 0, m };
    const leido = codigo => {
      if (!st || !st.vivo) return;
      codigo = String(codigo || '').trim(); if (!codigo) return;
      const ahora = Date.now();
      if (codigo === st.ultimo && ahora - st.ultimoT < 2000) return;   // el mismo código pegado a la cámara: no se repite
      st.ultimo = codigo; st.ultimoT = ahora;
      bip();
      let seguir = false;
      try { seguir = op.alLeer ? op.alLeer(codigo) : false; } catch (_) {}
      if (op.continuo && seguir !== false) { const u = m.q('.esc-ultimo'); u.hidden = false; u.textContent = '✓ ' + codigo; return; }
      m.cerrar();
    };
    m.q('[data-cap]').onclick = async () => {
      if (!st || !video.videoWidth) return;
      const cv = document.createElement('canvas'); cv.width = video.videoWidth; cv.height = video.videoHeight; cv.getContext('2d').drawImage(video, 0, 0);
      try {
        if ('BarcodeDetector' in window) { const d = new BarcodeDetector(); const r = await d.detect(cv); if (r && r[0]) return leido(r[0].rawValue); }
        const ns = await zxing();
        if (ns) { const rd = new ns.BrowserMultiFormatReader(); const r = await rd.decodeFromImageUrl(cv.toDataURL('image/png')); const t = r && (r.getText ? r.getText() : r.text); if (t) return leido(t); }
      } catch (_) {}
      err.textContent = 'No se encontró un código en la foto. Acércalo un poco y vuelve a intentar.';
      setTimeout(() => { if (err.isConnected) err.textContent = ''; }, 3500);
    };
    (async () => {
      try {
        if ('BarcodeDetector' in window) {
          let formatos = []; try { formatos = await BarcodeDetector.getSupportedFormats(); } catch (_) {}
          const det = formatos.length ? new BarcodeDetector({ formats: formatos }) : new BarcodeDetector();
          st.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
          if (!st) { return; }
          video.srcObject = st.stream; await video.play();
          extras(m, st.stream);
          const ciclo = async () => {
            if (!st || !st.vivo) return;
            try { const r = await det.detect(video); if (r && r[0] && r[0].rawValue) leido(r[0].rawValue); } catch (_) {}
            if (st && st.vivo) st.raf = requestAnimationFrame(ciclo);
          };
          st.raf = requestAnimationFrame(ciclo);
        } else {
          const ns = await zxing();
          if (!ns || !ns.BrowserMultiFormatReader) { err.textContent = 'No se pudo cargar el lector. Revisa tu internet e intenta de nuevo.'; return; }
          if (!st) return;
          st.zx = new ns.BrowserMultiFormatReader();
          st.ctrl = await st.zx.decodeFromConstraints({ video: { facingMode: 'environment' } }, video, r => { if (r) leido(r.getText ? r.getText() : r.text); });
          if (video.srcObject) extras(m, video.srcObject);
        }
      } catch (e) {
        err.textContent = e && e.name === 'NotAllowedError' ? 'No diste permiso para usar la cámara. Actívalo en la configuración del navegador para este sitio.' : 'No se pudo abrir la cámara. Revisa los permisos o que otra app no la esté usando.';
      }
    })();
  }
  function extras(m, stream) {
    try {
      const t = stream.getVideoTracks()[0]; const cap = t && t.getCapabilities ? t.getCapabilities() : null;
      if (cap && cap.zoom) { const w = m.q('.esc-zoom'), r = w.querySelector('input'); r.min = cap.zoom.min; r.max = cap.zoom.max; r.step = cap.zoom.step || 0.1; r.value = cap.zoom.min; w.hidden = false; r.oninput = () => t.applyConstraints({ advanced: [{ zoom: Number(r.value) }] }).catch(() => {}); }
      if (cap && cap.torch) { const b = m.q('[data-luz]'); let on = false; b.hidden = false; b.onclick = () => { on = !on; t.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); b.classList.toggle('btn-pri', on); }; }
    } catch (_) {}
  }
  const disponible = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.isSecureContext);
  window.BEscaner = { abrir, detener, disponible };
})();
