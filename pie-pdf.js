/* =====================================================
   PIE-PDF.JS — Negocio360
   Texto al pie de los PDF, editable por cada negocio DESDE EL MÓDULO
   en el momento de descargar el PDF. Lo que escriba queda guardado
   (configuracion_empresa.pie_pdf) y es el predeterminado la próxima vez.
   Vacío = nombre del negocio.

   Uso (antes de armar el PDF):
     const pie = await N360PiePDF.confirmar({ sb, userId, cfg: empresaConfig, nombre: 'Mi negocio' });
     if (pie === null) return;            // el usuario canceló
     doc.text(pie + ' — Página 1 de 2', ...)
   Solo toca la columna pie_pdf; no cambia ningún otro dato.
===================================================== */
(function () {
  'use strict';
  if (window.N360PiePDF) return;

  var CLAVE_NO_PREGUNTAR = 'n360_pie_pdf_no_preguntar_';

  function limpio(x) { return String(x == null ? '' : x).trim().slice(0, 150); }
  function texto(cfg, nombre) {
    return limpio(cfg && cfg.pie_pdf) || limpio(nombre) || limpio(cfg && (cfg.nombre_comercial || cfg.nombre_negocio)) || 'Negocio360';
  }
  function noPreguntar(userId) { try { return localStorage.getItem(CLAVE_NO_PREGUNTAR + userId) === '1'; } catch (e) { return false; } }
  function setNoPreguntar(userId, v) { try { if (v) localStorage.setItem(CLAVE_NO_PREGUNTAR + userId, '1'); else localStorage.removeItem(CLAVE_NO_PREGUNTAR + userId); } catch (e) {} }

  async function guardar(sb, userId, valor) {
    var r = await sb.from('configuracion_empresa').update({ pie_pdf: valor || null }).eq('auth_user_id', userId);
    if (r && r.error) throw r.error;
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function estilos() {
    if (document.getElementById('n360-pie-pdf-css')) return;
    var st = document.createElement('style'); st.id = 'n360-pie-pdf-css';
    st.textContent = '' +
      '#n360-pie-pdf{position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:16px}' +
      '#n360-pie-pdf .pp-caja{background:var(--bg-surface,#fff);color:var(--text-primary,#111827);border-radius:14px;width:100%;max-width:440px;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,.25);font-family:inherit}' +
      '#n360-pie-pdf h3{margin:0 0 4px;font-size:16px}' +
      '#n360-pie-pdf p{margin:0 0 12px;font-size:12.5px;color:var(--text-muted,#6b7280);line-height:1.4}' +
      '#n360-pie-pdf input[type=text]{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:9px;border:1px solid var(--border,#d1d5db);font-size:14px;background:var(--bg-app,#fff);color:inherit}' +
      '#n360-pie-pdf .pp-vista{margin-top:10px;padding:8px 10px;border-top:1px dashed var(--border,#d1d5db);font-size:11.5px;color:var(--text-muted,#6b7280);text-align:center;word-break:break-word}' +
      '#n360-pie-pdf label.pp-chk{display:flex;gap:8px;align-items:center;font-size:12.5px;margin-top:12px;cursor:pointer}' +
      '#n360-pie-pdf label.pp-chk input{width:18px!important;height:18px!important;min-width:18px;flex:0 0 18px;margin:0!important;padding:0!important}' +
      '#n360-pie-pdf label.pp-chk span{flex:1;text-align:left}' +
      '#n360-pie-pdf .pp-btns{display:flex;gap:8px;justify-content:flex-end;margin-top:14px;flex-wrap:wrap}' +
      '#n360-pie-pdf button{padding:9px 14px;border-radius:9px;border:1px solid var(--border,#d1d5db);background:transparent;color:inherit;font-weight:600;cursor:pointer;font-size:13.5px}' +
      '#n360-pie-pdf button.pp-ok{background:var(--accent,#5a5af4);border-color:var(--accent,#5a5af4);color:#fff}' +
      '#n360-pie-pdf .pp-err{color:var(--danger,#dc2626);font-size:12px;margin-top:8px;display:none}' +
      '@media (max-width:480px){#n360-pie-pdf .pp-btns button{flex:1 1 auto}}';
    document.head.appendChild(st);
  }

  // Pregunta el texto del pie (prellenado con el guardado). Devuelve el texto a usar, o null si cancela.
  // opts: { sb, userId, cfg, nombre, siempre }  (siempre=true ignora "no volver a preguntar")
  function confirmar(opts) {
    opts = opts || {};
    var cfg = opts.cfg || {};
    var actual = texto(cfg, opts.nombre);
    if (!opts.sb || !opts.userId || (!opts.siempre && noPreguntar(opts.userId))) return Promise.resolve(actual);
    estilos();
    var viejo = document.getElementById('n360-pie-pdf'); if (viejo) viejo.remove();
    return new Promise(function (resolver) {
      var m = document.createElement('div'); m.id = 'n360-pie-pdf';
      m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'n360-pie-pdf-tit');
      m.innerHTML = '<div class="pp-caja">' +
        '<h3 id="n360-pie-pdf-tit">Texto al pie del PDF</h3>' +
        '<p>Sale abajo de cada página. Lo que escribas queda guardado para tus próximos PDF.</p>' +
        '<input type="text" id="n360-pie-pdf-txt" maxlength="150" value="' + esc(limpio(cfg.pie_pdf) || actual) + '" aria-label="Texto al pie del PDF">' +
        '<div class="pp-vista" id="n360-pie-pdf-vista"></div>' +
        '<label class="pp-chk"><input type="checkbox" id="n360-pie-pdf-no"><span>No volver a preguntar (se cambia en Configuración)</span></label>' +
        '<div class="pp-err" id="n360-pie-pdf-err">No se pudo guardar el texto; el PDF sale igual con lo que escribiste.</div>' +
        '<div class="pp-btns"><button type="button" id="n360-pie-pdf-cancelar">Cancelar</button><button type="button" class="pp-ok" id="n360-pie-pdf-ok">Descargar PDF</button></div>' +
        '</div>';
      document.body.appendChild(m);
      var inp = m.querySelector('#n360-pie-pdf-txt'), vista = m.querySelector('#n360-pie-pdf-vista');
      var pintar = function () { vista.textContent = (limpio(inp.value) || texto({}, opts.nombre || cfg.nombre_comercial || cfg.nombre_negocio)) + ' — Página 1 de 1'; };
      pintar(); inp.addEventListener('input', pintar);
      setTimeout(function () { try { inp.focus(); inp.select(); } catch (e) {} }, 30);
      var cerrar = function (v) { document.removeEventListener('keydown', tecla); m.remove(); resolver(v); };
      var tecla = function (e) { if (e.key === 'Escape') cerrar(null); else if (e.key === 'Enter' && document.activeElement === inp) ok(); };
      document.addEventListener('keydown', tecla);
      m.addEventListener('click', function (e) { if (e.target === m) cerrar(null); });
      m.querySelector('#n360-pie-pdf-cancelar').onclick = function () { cerrar(null); };
      var ok = async function () {
        var nuevo = limpio(inp.value);
        var nombre = limpio(opts.nombre || cfg.nombre_comercial || cfg.nombre_negocio);
        var guardarValor = (nuevo && nuevo !== nombre) ? nuevo : '';   // igual al nombre del negocio = predeterminado (vacío)
        if (m.querySelector('#n360-pie-pdf-no').checked) setNoPreguntar(opts.userId, true);
        if (guardarValor !== limpio(cfg.pie_pdf)) {
          try { await guardar(opts.sb, opts.userId, guardarValor); cfg.pie_pdf = guardarValor || null; }
          catch (e) { console.warn('pie_pdf:', e); m.querySelector('#n360-pie-pdf-err').style.display = 'block'; await new Promise(function (r) { setTimeout(r, 1200); }); }
        }
        cerrar(nuevo || texto({}, nombre));
      };
      m.querySelector('#n360-pie-pdf-ok').onclick = ok;
    });
  }

  window.N360PiePDF = { texto: texto, confirmar: confirmar, noPreguntar: noPreguntar, setNoPreguntar: setNoPreguntar };
})();
