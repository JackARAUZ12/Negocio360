/* ============================================================
   TEMA-EMPRESA.JS — Identidad visual del plan Empresa (US$20)
   ------------------------------------------------------------
   Va en el <head> de cada módulo. Si la sesión guardada es de una
   cuenta del plan Empresa (marcada por modulos-guard la última vez
   que confirmó el plan), pinta el tema Empresa desde el primer
   instante, sin parpadeo. Es SOLO apariencia: agrega una clase al
   <html> y una hoja de estilos. No toca datos ni funciones.
   Cualquier otra cuenta (Clásico, Base, Negocio): no hace nada.
   ============================================================ */
(function () {
  'use strict';
  var CLAVE = 'n360_tema_empresa';
  var CSS_ID = 'n360-tema-empresa-css';
  var VERSION = '20261229a';

  function uidSesion() {
    try {
      var raw = localStorage.getItem('sb-zvlincmqmmoclqhykejv-auth-token');
      if (!raw) return null;
      var s = JSON.parse(raw);
      return (s && s.user && s.user.id) || (s && s.currentSession && s.currentSession.user && s.currentSession.user.id) || null;
    } catch (_) { return null; }
  }
  // Claves con que las páginas guardan el modo claro/oscuro (cada módulo usa la suya)
  var CLAVES_MODO = ['n360_theme', 'tema', 'n360e_tema'];
  function guardarModo(t) { try { CLAVES_MODO.forEach(function (k) { localStorage.setItem(k, t); }); } catch (_) {} }
  var vigilando = false;
  function aplicarModoGuardado() {
    // Empresa usa grafito (oscuro) de fábrica; si el usuario eligió claro, se respeta.
    // En cuentas Empresa todas las páginas comparten el mismo modo.
    try {
      var t = localStorage.getItem('n360_theme');
      if (t !== 'light' && t !== 'dark') t = localStorage.getItem('n360e_tema') === 'light' ? 'light' : 'dark';
      guardarModo(t);
      document.documentElement.setAttribute('data-theme', t);
      if (!vigilando && window.MutationObserver) {
        vigilando = true;
        new MutationObserver(function () {
          if (!document.documentElement.classList.contains('n360-empresa')) return;
          var v = document.documentElement.getAttribute('data-theme');
          if (v === 'light' || v === 'dark') guardarModo(v);
        }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      }
    } catch (_) {}
  }
  function activar() {
    var html = document.documentElement;
    if (html.classList.contains('n360-empresa')) return;
    html.classList.add('n360-empresa');
    aplicarModoGuardado();
    var cabeza = document.head || document.getElementsByTagName('head')[0];
    if (!cabeza) return;
    if (!document.getElementById(CSS_ID)) {
      var f = document.createElement('link'); f.rel = 'stylesheet';
      f.href = 'https://fonts.googleapis.com/css2?family=Sora:wght@600;700;800&family=Inter:wght@400;500;600;700;800&display=swap';
      f.id = CSS_ID + '-fuentes'; cabeza.appendChild(f);
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.id = CSS_ID; l.href = 'tema-empresa.css?v=' + VERSION;
      cabeza.appendChild(l);
    }
    try { var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', '#0b1016'); } catch (_) {}
  }
  function desactivar() {
    document.documentElement.classList.remove('n360-empresa');
    ['', '-fuentes'].forEach(function (s) { var e = document.getElementById(CSS_ID + s); if (e) e.remove(); });
  }

  // 1) Arranque inmediato (antes de dibujar la página)
  try {
    var uid = uidSesion();
    if (uid && localStorage.getItem(CLAVE) === uid) activar();
  } catch (_) {}

  // 2) modulos-guard confirma el plan real de la cuenta y llama aquí
  window.N360TemaEmpresa = {
    sincronizar: function (plan, uid) {
      if (!uid) return;
      try {
        if (plan === 'empresa') { localStorage.setItem(CLAVE, uid); activar(); }
        else if (localStorage.getItem(CLAVE)) { localStorage.removeItem(CLAVE); desactivar(); }
        else desactivar();
      } catch (_) {}
    },
    activo: function () { return document.documentElement.classList.contains('n360-empresa'); },
  };
})();
