/* ============================================================
   BIENVENIDA-NEGOCIO360.JS  (v4 — "El dial 360")
   Pantalla de bienvenida animada (~8 s) que se muestra al ABRIR
   SESION, una sola vez -- no al navegar entre modulos.

   Se autoinyecta: basta con incluir este archivo en cualquier
   pagina. Todo (estilos, HTML y control) vive aqui.

   GUION (todo orquestado desde un solo reloj):
     0.0 s  Aparece el dial: 72 marcas, aros y el logotipo.
     0.7 s  Un radar barre el dial; el numero sube de 0 a 360 y
            va encendiendo las marcas a su paso.
     1.1 s  Se activan los 6 modulos del sistema alrededor del dial.
     3.4 s  Se completa la vuelta: el nombre queda "Negocio360".
     3.8 s  "Controla tu negocio" -> "Vende mas" -> "Gana mas".
     6.3 s  Saludo segun la hora y el mes en curso.
     7.4 s  Cierre con desvanecimiento suave que revela el sistema.

   REGLAS DE APARICION (iguales que siempre):
   - Solo en las pantallas de ENTRADA (dashboard, bodega,
     catalogo360, admin). Si se abre otro modulo directo, no aparece.
   - Una sola vez por sesion del navegador, POR USUARIO.
   - Nunca bloquea: hay cierre de seguridad a los 10 s, boton
     "Saltar" y tecla Esc. Si algo fallara, se quita y el sistema sigue.
   - Respeta "reducir animaciones": muestra la composicion final
     sin movimiento y se cierra enseguida.
   - z-index 100000: por ENCIMA del tutorial y del selector de
     perfiles (99999).
   TEMPORADAS: del 1 al 19 de octubre, tema "Octubre Rosa" (paleta
   rosa, logo rosa y lazo). Del 20 de octubre al 2 de noviembre, la
   escena de Halloween (ver escenaHalloween). Del 3 de noviembre al
   27 de diciembre, la escena navideña (ver escenaNavidad); del 28 de
   diciembre al 6 de enero, la de Año Nuevo (ver escenaAnioNuevo). El resto del
   año, la bienvenida normal.
   ============================================================ */
(function () {
  /* ============================================================
     "SALTAR SIEMPRE" (31 dic 2026)
     Junto al botón "Saltar" de cualquier escena aparece "Saltar siempre".
     Guarda en ESTE dispositivo (localStorage) que ya no se quiere ver la
     animación. Se vuelve a activar en Configuración → "Animación de bienvenida".
     No llama al servidor ni toca nada del negocio.
     ============================================================ */
  var CLAVE_APAGADA = 'n360_bienvenida_apagada';

  function avisoSaltarSiempre() {
    try {
      var t = document.createElement('div');
      t.id = 'n360-siempre-aviso';
      t.setAttribute('role', 'status');
      t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:100001;max-width:min(92vw,440px);' +
        'background:#0d1428;color:#fff;font:500 14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;padding:12px 18px;border-radius:12px;' +
        'box-shadow:0 10px 30px rgba(0,0,0,.25);text-align:center;transition:opacity .4s';
      t.textContent = 'Listo: ya no verás la animación en este dispositivo. Puedes volver a activarla en Configuración.';
      document.body.appendChild(t);
      setTimeout(function () { t.style.opacity = '0'; }, 4200);
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 4800);
    } catch (_) {}
  }

  function ponerSaltarSiempre() {
    try {
      var el = document.getElementById('n360-welcome');
      if (!el || document.getElementById('n360SaltarSiempre')) return;
      var skip = el.querySelector('button[id$="Skip"]');
      if (!skip) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.id = 'n360SaltarSiempre';
      b.className = skip.className + ' n360-siempre';
      b.textContent = 'Saltar siempre';
      b.title = 'No mostrar más esta animación en este dispositivo';
      skip.parentNode.insertBefore(b, skip.nextSibling);
      var ubicar = function () {
        try {
          var cs = getComputedStyle(skip);
          b.style.top = (skip.offsetTop + skip.offsetHeight + 8) + 'px';
          b.style.right = cs.right;
          b.style.fontSize = '12px';
        } catch (_) {}
      };
      ubicar();
      if (window.requestAnimationFrame) requestAnimationFrame(ubicar);
      b.addEventListener('click', function () {
        try { localStorage.setItem(CLAVE_APAGADA, '1'); } catch (_) {}
        avisoSaltarSiempre();
        skip.click();
      });
    } catch (_) { /* si algo falla, queda solo el "Saltar" de siempre */ }
  }

  /* ============================================================
     TEMPORADA HALLOWEEN (20 oct – 2 nov): "La noche de Negocio360"
     Escena propia (~8 s), con las MISMAS reglas que la bienvenida
     normal: solo en pantallas de entrada, una vez por sesion y por
     usuario, boton "Saltar", tecla Esc, cierre de seguridad a los
     10 s, respeta "reducir animaciones" y, si algo falla, se quita
     sola sin tocar el sistema. No guarda nada ni llama al servidor.
     GUION:
       0.0 s  Noche: estrellas, niebla y la luna llena que sube.
       0.6 s  Murcielagos salen de la luna.
       1.2 s  RAYO: destello, relampago y temblor de pantalla.
       1.7 s  Sube la calabaza; a los 2.4 s se enciende su vela.
       2.8 s  Fantasmas, arana bajando y telarana que se dibuja.
       3.0 s  "Negocio360" (logo con sombrero de bruja).
       3.5 s  "¡Feliz Halloween!" con letras que gotean.
       4.4 s  "Controla tu negocio" -> "Vende mas" -> "Gana mas".
       5.0 s  Segundo relampago (suave) y otra bandada.
       6.6 s  Saludo segun la hora.
       7.7 s  La vela se apaga, humo y se revela el sistema.
     Prueba en cualquier fecha: agregar ?bienvenida=halloween a la URL.
     ============================================================ */
  function esHalloween() {
    try {
      var q = (location.search || '').toLowerCase();
      if (q.indexOf('bienvenida=halloween') !== -1) return true;
      if (q.indexOf('bienvenida=normal') !== -1) return false;
      var d = new Date(), m = d.getMonth(), dia = d.getDate();
      return (m === 9 && dia >= 20) || (m === 10 && dia <= 2);
    } catch (_) { return false; }
  }

  function escenaHalloween(REDUCIDO) {
    var T = { luna: 100, bats1: 600, rayo: 1250, calabaza: 1700, vela: 2400, fantasmas: 2800, arana: 3000, marca: 3000,
              titulo: 3500, fraseA: 4400, rayo2: 5000, bats2: 4300, fraseB: 5200, fraseC: 6000, saludo: 6600,
              salir: 7700, quitar: 8700, seguridad: 10000 };

    try {   // letra de Halloween (si no carga, queda una letra gruesa del sistema)
      if (!document.getElementById('n360-hw-font')) {
        var lf = document.createElement('link'); lf.id = 'n360-hw-font'; lf.rel = 'stylesheet';
        lf.href = 'https://fonts.googleapis.com/css2?family=Creepster&display=swap'; document.head.appendChild(lf);
      }
    } catch (_) {}

    var style = document.createElement('style');
    style.id = 'n360-welcome-style';
    style.textContent = `
#n360-welcome.hw { position: fixed; inset: 0; z-index: 100000; overflow: hidden; color: #fff; font-family: inherit;
  --P: min(38vmin, 340px); --M: min(36vmin, 330px); --or: #ff7a18; --or2: #ffb347; --mor: #8b3dff; --verde: #7CFF6B;
  background: radial-gradient(ellipse 70% 60% at 72% 16%, #42206b 0%, #1d0c35 38%, #0b0518 70%, #030108 100%);
  opacity: 1; transition: opacity .9s ease, transform 1s ease, filter .9s ease; }
#n360-welcome.hw * , #n360-welcome.hw *::before, #n360-welcome.hw *::after { box-sizing: border-box; }
#n360-welcome.hw.hw-exit { opacity: 0; transform: scale(1.06); filter: blur(6px) brightness(.4); pointer-events: none; }
.hw-shake { animation: hw-shake .55s cubic-bezier(.36,.07,.19,.97); }
@keyframes hw-shake { 10%,90% { transform: translate(-2px,1px) } 20%,80% { transform: translate(4px,-2px) } 30%,50%,70% { transform: translate(-7px,3px) } 40%,60% { transform: translate(7px,-3px) } }
.hw-world { position: absolute; inset: 0; }
.hw-cam { position: absolute; inset: 0; transform: scale(1.0); transition: transform 9s cubic-bezier(.25,.1,.25,1); }
#n360-welcome.hw-on .hw-cam { transform: scale(1.07); }
.hw-vig { position: absolute; inset: 0; z-index: 8; pointer-events: none; background: radial-gradient(ellipse at 50% 48%, transparent 48%, rgba(0,0,0,.7) 100%); }
.hw-grain { position: absolute; inset: -50%; z-index: 9; pointer-events: none; opacity: .07; mix-blend-mode: overlay; animation: hw-grain .5s steps(4) infinite;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E"); }
@keyframes hw-grain { 0% { transform: translate(0,0) } 25% { transform: translate(-3%,2%) } 50% { transform: translate(2%,-3%) } 75% { transform: translate(-2%,-1%) } 100% { transform: translate(1%,3%) } }
canvas.hw-cv { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
canvas.hw-sky { z-index: 0; } canvas.hw-fx { z-index: 6; }

/* Luna */
.hw-moon { position: absolute; z-index: 1; right: 9%; top: 6%; width: var(--M); aspect-ratio: 1; border-radius: 50%;
  background: radial-gradient(circle at 38% 34%, #fffbea 0%, #ffe9a8 34%, #f6c56a 66%, #d98a2b 100%);
  box-shadow: 0 0 60px 18px rgba(255,200,110,.45), 0 0 180px 70px rgba(255,140,40,.22), inset -18px -14px 40px rgba(140,70,10,.35);
  opacity: 0; transform: translateY(45%) scale(.9); transition: opacity 1.6s ease, transform 2.2s cubic-bezier(.2,.8,.2,1); }
.hw-moon::before { content: ''; position: absolute; inset: 0; border-radius: 50%; opacity: .55;
  background: radial-gradient(circle at 30% 60%, rgba(170,100,30,.45) 0 8%, transparent 9%), radial-gradient(circle at 62% 30%, rgba(170,100,30,.4) 0 6%, transparent 7%),
    radial-gradient(circle at 70% 66%, rgba(170,100,30,.35) 0 10%, transparent 11%), radial-gradient(circle at 46% 46%, rgba(170,100,30,.25) 0 4%, transparent 5%), radial-gradient(circle at 22% 32%, rgba(170,100,30,.3) 0 3.5%, transparent 4.5%); }
#n360-welcome.hw-on .hw-moon { opacity: 1; transform: none; }
.hw-cloud { position: absolute; z-index: 2; height: calc(var(--M) * .28); width: calc(var(--M) * 1.25); border-radius: 50%; filter: blur(14px);
  background: radial-gradient(ellipse at 50% 60%, rgba(20,8,38,.92), rgba(20,8,38,0) 70%); opacity: 0; transition: opacity 2s ease .6s; }
#n360-welcome.hw-on .hw-cloud { opacity: 1; }
.hw-c1 { top: calc(6% + var(--M) * .45); right: -30%; animation: hw-cloud 9s linear infinite; }
.hw-c2 { top: calc(6% + var(--M) * .12); right: -45%; animation: hw-cloud 13s linear infinite -4s; transform: scale(.8); }
@keyframes hw-cloud { from { translate: 0 0; } to { translate: -150vw 0; } }

/* Niebla */
.hw-fog { position: absolute; z-index: 4; left: -50%; width: 200%; height: 34vh; bottom: -6vh; pointer-events: none; opacity: 0; transition: opacity 2.4s ease;
  background: radial-gradient(ellipse 22% 60% at 15% 70%, rgba(190,160,255,.22), transparent 70%), radial-gradient(ellipse 20% 55% at 45% 75%, rgba(190,160,255,.18), transparent 70%),
    radial-gradient(ellipse 24% 60% at 75% 70%, rgba(190,160,255,.2), transparent 70%), radial-gradient(ellipse 20% 50% at 95% 80%, rgba(190,160,255,.16), transparent 70%); filter: blur(6px); }
#n360-welcome.hw-on .hw-fog { opacity: 1; }
.hw-f1 { animation: hw-fog 16s linear infinite; } .hw-f2 { bottom: -12vh; animation: hw-fog 22s linear infinite reverse; opacity: .8; }
@keyframes hw-fog { from { transform: translateX(0) } to { transform: translateX(-25%) } }

/* Paisaje (casa embrujada, arboles, tumbas) */
.hw-land { position: absolute; z-index: 3; left: 0; right: 0; bottom: 0; height: 40vh; width: 100%; transform: translateY(35%); opacity: 0;
  transition: transform 1.8s cubic-bezier(.2,.8,.2,1) .2s, opacity 1.2s ease .2s; }
#n360-welcome.hw-on .hw-land { transform: none; opacity: 1; }
.hw-win { fill: #ffb540; animation: hw-win 2.6s steps(1) infinite; filter: drop-shadow(0 0 6px #ff9a1f); }
.hw-win.b { animation-delay: -1.1s; } .hw-win.c { animation-delay: -2s; animation-duration: 3.4s; }
@keyframes hw-win { 0%,100% { opacity: 1 } 47% { opacity: .35 } 52% { opacity: 1 } 80% { opacity: .7 } }

/* Rayo */
.hw-flash { position: absolute; inset: 0; z-index: 9; background: #e9e4ff; opacity: 0; pointer-events: none; mix-blend-mode: screen; }
.hw-flash.go { animation: hw-flash .9s ease-out; }
.hw-flash.soft { animation: hw-flash2 .6s ease-out; }
@keyframes hw-flash { 0% { opacity: 0 } 6% { opacity: .95 } 14% { opacity: .1 } 22% { opacity: .75 } 40% { opacity: .05 } 100% { opacity: 0 } }
@keyframes hw-flash2 { 0% { opacity: 0 } 10% { opacity: .45 } 30% { opacity: .05 } 45% { opacity: .3 } 100% { opacity: 0 } }
.hw-bolt { position: absolute; z-index: 8; left: 14%; top: 0; width: min(26vmin, 220px); height: 62vh; opacity: 0; pointer-events: none; filter: drop-shadow(0 0 10px #c9b8ff) drop-shadow(0 0 30px #8b6cff); }
.hw-bolt path { fill: none; stroke: #fff; stroke-width: 3.2; stroke-linejoin: bevel; stroke-dasharray: 900; stroke-dashoffset: 900; }
.hw-bolt.go { animation: hw-bolt .9s ease-out; } .hw-bolt.go path { animation: hw-boltd .18s linear forwards; }
@keyframes hw-bolt { 0% { opacity: 1 } 60% { opacity: 1 } 100% { opacity: 0 } }
@keyframes hw-boltd { to { stroke-dashoffset: 0 } }

/* Murcielagos, fantasmas, arana */
.hw-bat { position: absolute; z-index: 5; left: 0; top: 0; width: 64px; height: 32px; margin: -16px 0 0 -32px; pointer-events: none; opacity: 0; will-change: transform; }
.hw-bat svg { width: 100%; height: 100%; display: block; animation: hw-flap .16s ease-in-out infinite alternate; transform-origin: 50% 40%; filter: drop-shadow(0 0 2px rgba(200,170,255,.9)) drop-shadow(0 0 8px rgba(140,90,255,.55)); }
@keyframes hw-flap { from { transform: scaleY(1) } to { transform: scaleY(.3) } }
.hw-ghost { position: absolute; z-index: 5; width: min(15vmin, 120px); opacity: 0; pointer-events: none; filter: drop-shadow(0 0 18px rgba(200,190,255,.65)); }
.hw-ghost svg { width: 100%; display: block; }
.hw-g1 { left: 6%; bottom: 18%; } .hw-g2 { right: 7%; bottom: 30%; width: min(11vmin, 90px); }
#n360-welcome.hw-ghosts .hw-g1 { animation: hw-ghost1 5.5s ease-in-out forwards; }
#n360-welcome.hw-ghosts .hw-g2 { animation: hw-ghost2 5.5s ease-in-out .35s forwards; }
@keyframes hw-ghost1 { 0% { opacity: 0; transform: translate(-30px,60px) } 20% { opacity: .78 } 50% { transform: translate(30px,-40px) rotate(6deg) } 100% { opacity: .7; transform: translate(70px,-110px) rotate(-4deg) } }
@keyframes hw-ghost2 { 0% { opacity: 0; transform: translate(30px,60px) scaleX(-1) } 20% { opacity: .7 } 50% { transform: translate(-30px,-30px) scaleX(-1) rotate(-6deg) } 100% { opacity: .65; transform: translate(-60px,-100px) scaleX(-1) } }
.hw-web { position: absolute; z-index: 5; left: -2px; top: -2px; width: min(28vmin, 230px); opacity: .55; pointer-events: none; }
.hw-web path, .hw-web line { fill: none; stroke: rgba(230,225,255,.75); stroke-width: 1.2; stroke-dasharray: 400; stroke-dashoffset: 400; }
#n360-welcome.hw-spider .hw-web path, #n360-welcome.hw-spider .hw-web line { animation: hw-draw 1.8s ease forwards; }
@keyframes hw-draw { to { stroke-dashoffset: 0 } }
.hw-spi { position: absolute; z-index: 6; left: 22%; top: 0; width: 54px; pointer-events: none; transform: translateY(-60px); }
.hw-spi i { position: absolute; left: 50%; bottom: 92%; width: 1.5px; height: 100vh; background: rgba(230,225,255,.7); box-shadow: 0 0 4px rgba(200,180,255,.8); }
.hw-spi svg { width: 100%; display: block; filter: drop-shadow(0 0 3px rgba(210,190,255,.95)) drop-shadow(0 0 10px rgba(160,120,255,.7)); }

/* Centro: calabaza */
.hw-main { position: relative; z-index: 7; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 0 18px 4vh; }
.hw-pk { position: relative; width: var(--P); aspect-ratio: 200/180; flex: none; opacity: 0; transform: translateY(70px) scale(.5); }
#n360-welcome.hw-pk-on .hw-pk { animation: hw-rise 1s cubic-bezier(.2,1.5,.35,1) forwards; }
@keyframes hw-rise { 0% { opacity: 0; transform: translateY(70px) scale(.5) } 60% { opacity: 1 } 100% { opacity: 1; transform: none } }
.hw-pk svg { position: relative; width: 100%; height: 100%; display: block; overflow: visible; z-index: 1; }
.hw-pk::before { content: ''; position: absolute; inset: -55%; border-radius: 50%; z-index: 0; opacity: 0; pointer-events: none;
  background: radial-gradient(circle, rgba(255,140,30,.55) 0%, rgba(255,90,0,.25) 30%, transparent 62%); transition: opacity .6s ease; }
.hw-pk::after { content: ''; position: absolute; inset: -95%; z-index: 0; opacity: 0; pointer-events: none; border-radius: 50%;
  background: repeating-conic-gradient(from 0deg, rgba(255,170,60,.14) 0deg 6deg, transparent 6deg 18deg);
  -webkit-mask: radial-gradient(circle, #000 18%, transparent 62%); mask: radial-gradient(circle, #000 18%, transparent 62%); transition: opacity 1s ease; animation: hw-rays 22s linear infinite; }
@keyframes hw-rays { to { transform: rotate(360deg) } }
#n360-welcome.hw-lit .hw-pk::before { opacity: 1; animation: hw-glow 1.6s ease-in-out infinite; }
#n360-welcome.hw-lit .hw-pk::after { opacity: 1; }
@keyframes hw-glow { 0%,100% { transform: scale(1); opacity: .9 } 50% { transform: scale(1.08); opacity: 1 } }
.hw-face { opacity: 0; transition: opacity .25s ease; }
#n360-welcome.hw-lit .hw-face { opacity: 1; animation: hw-flicker 1.1s infinite; }
@keyframes hw-flicker { 0%,100% { opacity: 1 } 12% { opacity: .82 } 20% { opacity: 1 } 46% { opacity: .9 } 52% { opacity: .7 } 58% { opacity: 1 } 80% { opacity: .88 } }
#n360-welcome.hw-lit .hw-pk svg { filter: drop-shadow(0 0 22px rgba(255,120,20,.55)); }
#n360-welcome.hw-out .hw-face { animation: none; opacity: 0; transition: opacity .35s ease; }
#n360-welcome.hw-out .hw-pk::before, #n360-welcome.hw-out .hw-pk::after { opacity: 0; animation: none; transition: opacity .4s ease; }
.hw-smoke { position: absolute; left: 50%; top: 18%; width: 30%; aspect-ratio: 1; margin-left: -15%; border-radius: 50%; z-index: 2; pointer-events: none; opacity: 0;
  background: radial-gradient(circle, rgba(220,215,240,.55), transparent 65%); filter: blur(6px); }
#n360-welcome.hw-out .hw-smoke { animation: hw-smoke 1.1s ease-out forwards; }
@keyframes hw-smoke { 0% { opacity: .9; transform: translateY(0) scale(.6) } 100% { opacity: 0; transform: translateY(-120%) scale(2.4) } }

/* Marca y textos */
.hw-brand { position: relative; display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: 2.2vh; }
.hw-logo { position: relative; width: clamp(42px, 7.5vmin, 76px); aspect-ratio: 1; opacity: 0; transform: scale(.4) rotate(-25deg); transition: opacity .6s ease, transform .9s cubic-bezier(.2,1.4,.3,1); }
.hw-logo img { width: 100%; height: 100%; object-fit: contain; display: block; filter: drop-shadow(0 0 10px rgba(139,61,255,.7)); }
.hw-hat { position: absolute; left: 4%; top: -70%; width: 96%; transform: rotate(-14deg); filter: drop-shadow(0 4px 6px rgba(0,0,0,.6)); }
#n360-welcome.hw-brand-on .hw-logo { opacity: 1; transform: none; }
.hw-name { font-size: clamp(34px, 7vmin, 72px); font-weight: 800; letter-spacing: -.035em; line-height: 1; display: flex; }
.hw-l { display: inline-block; opacity: 0; transform: translateY(.5em) rotate(8deg); filter: blur(6px); transition: opacity .5s ease, transform .7s cubic-bezier(.2,1.3,.3,1), filter .5s ease;
  text-shadow: 0 0 18px rgba(139,61,255,.75), 0 0 2px #fff; }
.hw-l.n { background: linear-gradient(180deg, #fff 0%, var(--or2) 50%, var(--or) 100%); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; text-shadow: none; filter: drop-shadow(0 0 12px rgba(255,120,20,.7)); }
.hw-l.on { opacity: 1; transform: none; filter: none; }
.hw-l.n.on { filter: drop-shadow(0 0 12px rgba(255,120,20,.7)); }
.hw-title { position: relative; margin: 1.6vh 0 0; font-family: 'Creepster', 'Impact', 'Arial Black', sans-serif; font-weight: 400; letter-spacing: .04em;
  font-size: clamp(40px, 10.5vmin, 116px); line-height: 1.05; color: var(--or); text-shadow: 0 0 22px rgba(255,110,10,.75), 0 4px 0 #5c1d00, 0 0 60px rgba(255,80,0,.45);
  opacity: 0; transform: scale(1.6); filter: blur(10px); }
#n360-welcome.hw-title-on .hw-title { animation: hw-slam .7s cubic-bezier(.2,1.4,.3,1) forwards, hw-breathe 2.2s ease-in-out .7s infinite; }
@keyframes hw-breathe { 0%,100% { text-shadow: 0 0 22px rgba(255,110,10,.75), 0 4px 0 #5c1d00, 0 0 60px rgba(255,80,0,.45) } 50% { text-shadow: 0 0 34px rgba(255,140,30,.95), 0 4px 0 #5c1d00, 0 0 110px rgba(255,90,0,.7) } }
@keyframes hw-slam { 0% { opacity: 0; transform: scale(1.6); filter: blur(10px) } 60% { opacity: 1; filter: blur(0) } 100% { opacity: 1; transform: none; filter: none } }
.hw-drip { position: absolute; top: 78%; width: .14em; border-radius: 0 0 .1em .1em; background: linear-gradient(180deg, var(--or), #c94a00); height: 0; box-shadow: 0 0 8px rgba(255,110,10,.6); }
.hw-drip::after { content: ''; position: absolute; left: 50%; bottom: -.12em; width: .2em; height: .2em; margin-left: -.1em; border-radius: 50%; background: #e05a00; }
#n360-welcome.hw-title-on .hw-drip { animation: hw-drip 2.6s cubic-bezier(.5,0,.6,1) forwards; }
@keyframes hw-drip { 0% { height: 0 } 100% { height: var(--h) } }
.hw-say { position: relative; width: min(760px, 92vw); height: clamp(34px, 5.6vh, 56px); margin-top: 3.4vh; }
.hw-say p { position: absolute; left: 0; right: 0; top: 0; margin: 0; font-size: clamp(20px, 4vmin, 40px); font-weight: 800; letter-spacing: -.02em; color: #f3e9ff;
  text-shadow: 0 0 16px rgba(139,61,255,.8); opacity: 0; transform: translateY(14px) scale(.96); filter: blur(4px); transition: opacity .35s ease, transform .5s cubic-bezier(.2,1.2,.3,1), filter .35s ease; }
.hw-say p.in { opacity: 1; transform: none; filter: none; }
.hw-say p.out { opacity: 0; transform: translateY(-12px); filter: blur(4px); }
.hw-say p.fin { color: var(--or2); text-shadow: 0 0 18px rgba(255,120,20,.85); }
.hw-greet { margin: .8vh 0 0; min-height: 22px; font-size: clamp(14px, 2vmin, 19px); font-weight: 600; color: rgba(243,233,255,.78); opacity: 0; transform: translateY(8px); transition: opacity .7s ease, transform .7s ease; }
.hw-greet.on { opacity: 1; transform: none; }

/* Progreso tipo "candy corn" y saltar */
.hw-foot { position: absolute; left: 0; right: 0; bottom: 0; z-index: 10; padding: 0 22px 16px; display: flex; align-items: center; gap: 12px; }
.hw-bar { flex: 1; height: 5px; border-radius: 5px; background: rgba(255,255,255,.1); overflow: hidden; }
.hw-fill { height: 100%; width: 0; border-radius: 5px; box-shadow: 0 0 14px rgba(255,120,20,.8);
  background: repeating-linear-gradient(115deg, #ff7a18 0 14px, #ffd166 14px 26px, #fff6e0 26px 34px); background-size: 200% 100%; animation: hw-candy 1s linear infinite; }
@keyframes hw-candy { to { background-position: -68px 0 } }
.hw-pct { font-size: 12px; font-weight: 700; color: rgba(255,214,160,.85); font-variant-numeric: tabular-nums; min-width: 3.2ch; text-align: right; }
.hw-skip { position: absolute; top: 20px; right: 20px; z-index: 11; padding: 8px 16px; border-radius: 999px; border: 1px solid rgba(255,170,90,.35);
  background: rgba(20,8,38,.55); color: rgba(255,230,200,.9); font-size: 12.5px; font-weight: 700; font-family: inherit; cursor: pointer; opacity: 0;
  transition: opacity .5s ease 1s, background .2s; backdrop-filter: blur(4px); }
#n360-welcome.hw-on .hw-skip { opacity: 1; }
.hw-skip:hover { background: rgba(255,122,24,.25); color: #fff; }
.hw-skip:focus-visible { outline: 2px solid var(--or2); outline-offset: 3px; }
@media (max-width: 560px) { .hw-moon { right: -6%; top: 4%; } .hw-g2 { display: none; } .hw-g1 { bottom: 5%; left: 3%; } .hw-bolt { left: 4%; } .hw-skip { top: 14px; right: 14px; } .hw-spi { left: 14%; } }
@media (max-height: 560px) { #n360-welcome.hw { --P: min(24vmin, 180px); } .hw-land { height: 30vh; } }
/* Reducir animaciones: composicion final fija */
#n360-welcome.hw-quieto *, #n360-welcome.hw-quieto *::before, #n360-welcome.hw-quieto *::after { animation: none !important; transition: none !important; }
#n360-welcome.hw-quieto .hw-pk, #n360-welcome.hw-quieto .hw-moon, #n360-welcome.hw-quieto .hw-land, #n360-welcome.hw-quieto .hw-logo,
#n360-welcome.hw-quieto .hw-l, #n360-welcome.hw-quieto .hw-title, #n360-welcome.hw-quieto .hw-greet, #n360-welcome.hw-quieto .hw-skip,
#n360-welcome.hw-quieto .hw-face, #n360-welcome.hw-quieto .hw-fog { opacity: 1; transform: none; filter: none; }
#n360-welcome.hw-quieto .hw-pk::before { opacity: 1; }
#n360-welcome.hw-quieto .hw-drip { height: var(--h); }
`;
    document.head.appendChild(style);

    /* ---------- Marcado ---------- */
    var BAT = '<svg viewBox="0 0 64 32" aria-hidden="true"><path fill="#0a0612" d="M32 9c1.6-3 2.4-4.6 2.6-6.4 1 1.8 1.4 3.4 1.2 5.2 4-3.6 9.6-6 16.4-5.8-3 1.6-4.6 3.6-5 6.2 4.4-1.4 9.4-.8 14.8 2.2-4.4.4-7.6 2.4-9.4 6-3-1.6-6.4-1.6-9.6.6-.4-3-2.6-4.6-5.6-4.6-1.8 1.6-3.4 4.4-5.4 8.6-2-4.2-3.6-7-5.4-8.6-3 0-5.2 1.6-5.6 4.6-3.2-2.2-6.6-2.2-9.6-.6-1.8-3.6-5-5.6-9.4-6 5.4-3 10.4-3.6 14.8-2.2-.4-2.6-2-4.6-5-6.2 6.8-.2 12.4 2.2 16.4 5.8-.2-1.8.2-3.4 1.2-5.2.2 1.8 1 3.4 2.6 6.4z"/><circle cx="30" cy="11" r=".9" fill="#ff6a00"/><circle cx="34" cy="11" r=".9" fill="#ff6a00"/></svg>';
    var GHOST = '<svg viewBox="0 0 100 120" aria-hidden="true"><defs><linearGradient id="hwGg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#d9d2ff" stop-opacity=".55"/></linearGradient></defs><path fill="url(#hwGg)" d="M50 4C26 4 12 22 12 48v62l10-10 10 12 9-11 9 11 9-11 9 11 10-12 10 10V48C88 22 74 4 50 4z"/><ellipse cx="38" cy="46" rx="6" ry="9" fill="#1b0f2e"/><ellipse cx="62" cy="46" rx="6" ry="9" fill="#1b0f2e"/><ellipse cx="50" cy="70" rx="7" ry="9" fill="#1b0f2e"/></svg>';
    var SPIDER = '<svg viewBox="0 0 40 40" aria-hidden="true"><g stroke="#0a0612" stroke-width="2.2" fill="none" stroke-linecap="round"><path d="M14 18 4 10M14 21 2 20M14 24 4 32M15 26 8 38M26 18 36 10M26 21 38 20M26 24 36 32M25 26 32 38"/></g><ellipse cx="20" cy="24" rx="8" ry="9" fill="#0a0612"/><circle cx="20" cy="14" r="5.5" fill="#0a0612"/><circle cx="18" cy="13" r="1.1" fill="#ff3b3b"/><circle cx="22" cy="13" r="1.1" fill="#ff3b3b"/></svg>';
    var WEB = '<svg viewBox="0 0 200 200" aria-hidden="true"><line x1="0" y1="0" x2="200" y2="0"/><line x1="0" y1="0" x2="190" y2="70"/><line x1="0" y1="0" x2="150" y2="150"/><line x1="0" y1="0" x2="70" y2="190"/><line x1="0" y1="0" x2="0" y2="200"/>' +
      [40, 80, 120, 160].map(function (r) { return '<path d="M' + r + ' 0 Q' + (r * .92) + ' ' + (r * .2) + ' ' + (r * .94) + ' ' + (r * .34) + ' Q' + (r * .78) + ' ' + (r * .55) + ' ' + (r * .71) + ' ' + (r * .71) + ' Q' + (r * .5) + ' ' + (r * .8) + ' ' + (r * .34) + ' ' + (r * .94) + ' Q' + (r * .2) + ' ' + (r * .92) + ' 0 ' + r + '"/>'; }).join('') + '</svg>';
    var HAT = '<svg viewBox="0 0 100 70" aria-hidden="true"><path d="M30 52 C38 30 46 10 70 2 C62 14 60 30 64 52 Z" fill="#1a0b2e" stroke="#8b3dff" stroke-width="1.5"/><path d="M28 46 h38 v8 h-38z" fill="#ff7a18"/><ellipse cx="48" cy="56" rx="46" ry="9" fill="#1a0b2e" stroke="#8b3dff" stroke-width="1.5"/><rect x="42" y="45.5" width="9" height="9" rx="1.5" fill="none" stroke="#ffd166" stroke-width="2"/></svg>';
    var PUMPKIN = '<svg viewBox="0 0 200 180" aria-hidden="true"><defs>' +
      '<radialGradient id="hwP1" cx="45%" cy="38%" r="70%"><stop offset="0" stop-color="#ffb14a"/><stop offset=".55" stop-color="#f57a12"/><stop offset="1" stop-color="#a83e00"/></radialGradient>' +
      '<radialGradient id="hwP2" cx="50%" cy="40%" r="70%"><stop offset="0" stop-color="#ff9a2e"/><stop offset="1" stop-color="#b84800"/></radialGradient>' +
      '<radialGradient id="hwFire" cx="50%" cy="55%" r="60%"><stop offset="0" stop-color="#fffbe0"/><stop offset=".35" stop-color="#ffe066"/><stop offset=".75" stop-color="#ffa21f"/><stop offset="1" stop-color="#ff5a00"/></radialGradient>' +
      '<linearGradient id="hwStem" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7a8f3a"/><stop offset="1" stop-color="#3d4a14"/></linearGradient></defs>' +
      '<path d="M96 30 C94 18 98 8 110 2 C112 8 106 14 108 30 Z" fill="url(#hwStem)"/>' +
      '<path d="M108 14 C122 4 136 8 140 18 C130 14 122 16 114 22" fill="none" stroke="#5c6e22" stroke-width="3" stroke-linecap="round"/>' +
      '<ellipse cx="52" cy="100" rx="44" ry="66" fill="url(#hwP2)"/><ellipse cx="148" cy="100" rx="44" ry="66" fill="url(#hwP2)"/>' +
      '<ellipse cx="74" cy="100" rx="42" ry="72" fill="url(#hwP1)"/><ellipse cx="126" cy="100" rx="42" ry="72" fill="url(#hwP1)"/>' +
      '<ellipse cx="100" cy="100" rx="38" ry="76" fill="url(#hwP1)"/>' +
      '<path d="M100 28 C94 60 94 140 100 174 M74 30 C62 64 62 136 74 170 M126 30 C138 64 138 136 126 170" fill="none" stroke="rgba(120,45,0,.35)" stroke-width="2.4"/>' +
      '<g class="hw-face">' +
        '<path d="M52 78 L80 72 L70 100 Z" fill="url(#hwFire)"/><path d="M148 78 L120 72 L130 100 Z" fill="url(#hwFire)"/>' +
        '<path d="M100 98 L91 114 L109 114 Z" fill="url(#hwFire)"/>' +
        '<path d="M44 122 Q100 168 156 122 L146 124 L138 136 L128 128 L118 142 L108 132 L100 146 L92 132 L82 142 L72 128 L62 136 L54 124 Z" fill="url(#hwFire)"/>' +
      '</g>' +
      '<g class="hw-face" opacity=".55"><path d="M52 78 L80 72 L70 100 Z M148 78 L120 72 L130 100 Z" fill="none" stroke="#fff3c4" stroke-width="1.2"/></g>' +
      '</svg>';
    var LAND = '<svg class="hw-land" viewBox="0 0 1600 420" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' +
      '<path fill="#14081f" d="M0 250 Q200 190 380 230 T760 220 T1180 200 T1600 230 V420 H0Z"/>' +
      // casa embrujada
      '<g fill="#0b0414"><path d="M170 300 V170 L240 110 L310 170 V300Z"/><path d="M230 112 V60 h20 v62Z"/><path d="M290 210 V130 L330 95 L370 130 V300 H290Z"/><path d="M322 98 L330 40 L338 98Z"/>' +
      '<path d="M120 300 V220 L160 190 L200 220 V300Z"/></g>' +
      '<rect class="hw-win" x="205" y="190" width="18" height="26" rx="2"/><rect class="hw-win b" x="255" y="190" width="18" height="26" rx="2"/><rect class="hw-win c" x="320" y="150" width="20" height="28" rx="10"/>' +
      '<rect class="hw-win b" x="150" y="235" width="14" height="18" rx="2"/><rect class="hw-win" x="232" y="250" width="16" height="50" rx="2" style="fill:#ff8a1f"/>' +
      // arbol muerto
      '<path fill="#0b0414" d="M1290 330 C1296 270 1288 220 1300 170 C1270 150 1250 120 1238 92 C1262 112 1282 128 1300 140 C1300 110 1292 84 1300 52 C1310 86 1312 112 1310 140 C1330 110 1352 96 1380 90 C1352 110 1334 132 1320 160 C1340 160 1372 150 1400 132 C1372 166 1340 180 1318 186 C1314 236 1320 284 1328 330 Z"/>' +
      // tumbas y cerca
      '<g fill="#0e0618"><path d="M560 330 V286 a26 26 0 0 1 52 0 V330Z"/><path d="M660 330 V296 a20 20 0 0 1 40 0 V330Z"/><path d="M980 330 V280 h12 v-16 h12 v16 h12 v50Z"/><path d="M1060 330 V294 a22 22 0 0 1 44 0 V330Z"/></g>' +
      '<g stroke="#0e0618" stroke-width="7"><path d="M720 300 H940"/><path d="M730 330 V286 M760 330 V282 M790 330 V286 M820 330 V282 M850 330 V286 M880 330 V282 M910 330 V286"/></g>' +
      '<path fill="#090311" d="M0 330 Q400 300 800 320 T1600 310 V420 H0Z"/>' +
      '</svg>';
    var BOLT = '<svg class="hw-bolt" viewBox="0 0 120 400" aria-hidden="true"><path d="M70 0 L52 92 L74 96 L40 190 L66 194 L22 312 L48 316 L18 400"/><path d="M52 92 L28 140 M40 190 L70 236" style="stroke-width:1.6"/></svg>';
    var letras = 'Negocio'.split('').map(function (c) { return '<span class="hw-l">' + c + '</span>'; }).join('') +
                 '360'.split('').map(function (c) { return '<span class="hw-l n">' + c + '</span>'; }).join('');
    var drips = [[8, 22], [23, 34], [41, 18], [57, 40], [72, 26], [88, 30]].map(function (d) { return '<i class="hw-drip" style="left:' + d[0] + '%;--h:' + (d[1] / 60).toFixed(2) + 'em"></i>'; }).join('');
    var bats = ''; for (var b = 0; b < 12; b++) bats += '<div class="hw-bat" data-b="' + b + '">' + BAT + '</div>';

    var cont = document.createElement('div');
    cont.innerHTML =
      '<div id="n360-welcome" class="hw" role="dialog" aria-modal="true" aria-label="Bienvenido a Negocio360">' +
        '<div class="hw-world"><div class="hw-cam">' +
          '<canvas class="hw-cv hw-sky"></canvas>' +
          '<div class="hw-moon"></div><div class="hw-cloud hw-c1"></div><div class="hw-cloud hw-c2"></div>' +
          LAND + '<div class="hw-fog hw-f1"></div><div class="hw-fog hw-f2"></div>' +
          '<div class="hw-web">' + WEB + '</div><div class="hw-spi"><i></i>' + SPIDER + '</div>' +
          '<div class="hw-ghost hw-g1">' + GHOST + '</div><div class="hw-ghost hw-g2">' + GHOST + '</div>' + bats +
          BOLT +
          '<div class="hw-main">' +
            '<div class="hw-pk">' + PUMPKIN + '<div class="hw-smoke"></div></div>' +
            '<div class="hw-brand"><div class="hw-logo"><img src="negocio360-isotipo.png" alt=""><div class="hw-hat">' + HAT + '</div></div><h1 class="hw-name" aria-label="Negocio360" style="margin:0">' + letras + '</h1></div>' +
            '<div class="hw-title" aria-hidden="true">¡Feliz Halloween!' + drips + '</div>' +
            '<div class="hw-say" aria-hidden="true"><p>Controla tu negocio</p><p>Vende más</p><p class="fin">Gana más 🎃</p></div>' +
            '<p class="hw-greet" id="hwGreet"></p>' +
          '</div>' +
          '<canvas class="hw-cv hw-fx"></canvas>' +
        '</div><div class="hw-vig"></div><div class="hw-grain"></div></div>' +
        '<div class="hw-flash"></div>' +
        '<div class="hw-foot"><div class="hw-bar"><div class="hw-fill" id="hwFill"></div></div><span class="hw-pct" id="hwPct">0%</span></div>' +
        '<button type="button" class="hw-skip" id="hwSkip">Saltar</button>' +
      '</div>';
    var el = cont.firstElementChild;
    document.body.appendChild(el);

    /* ---------- Control ---------- */
    var $ = function (s) { return el.querySelector(s); };
    var timers = [], raf = 0, cerrada = false, t0 = 0;
    var world = $('.hw-world'), flash = $('.hw-flash'), bolt = $('.hw-bolt'), fillEl = $('#hwFill'), pctEl = $('#hwPct'), greet = $('#hwGreet');
    var frases = Array.prototype.slice.call(el.querySelectorAll('.hw-say p'));
    var spi = $('.hw-spi'), pk = $('.hw-pk');
    var batEls = Array.prototype.slice.call(el.querySelectorAll('.hw-bat'));
    function agenda(ms, fn) { timers.push(setTimeout(function () { if (!cerrada) { try { fn(); } catch (e) { /* un paso no rompe el resto */ } } }, ms)); }
    function mostrarFrase(i) { frases.forEach(function (p, j) { if (j === i) { p.classList.remove('out'); p.classList.add('in'); } else if (p.classList.contains('in')) { p.classList.remove('in'); p.classList.add('out'); } }); }
    (function () { var h = new Date().getHours(); greet.textContent = (h < 12 ? 'Buenos días' : (h < 19 ? 'Buenas tardes' : 'Buenas noches')) + ' · ¡Que tengas una noche de muchas ventas!'; })();

    function quitar() {
      if (el.parentNode) el.parentNode.removeChild(el);
      var s = document.getElementById('n360-welcome-style'); if (s && s.parentNode) s.parentNode.removeChild(s);
    }
    function cerrar(rapido) {
      if (cerrada) return;
      cerrada = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf);
      document.removeEventListener('keydown', alTeclado);
      el.classList.add('hw-exit'); setTimeout(quitar, rapido ? 600 : 1000);
    }
    function alTeclado(ev) { if (ev.key === 'Escape') cerrar(true); }
    $('#hwSkip').addEventListener('click', function () { cerrar(true); });
    document.addEventListener('keydown', alTeclado);
    setTimeout(function () { if (!cerrada) { cerrada = true; quitar(); } }, T.seguridad);   // cierre de seguridad

    if (REDUCIDO) {
      el.classList.add('hw-on', 'hw-quieto', 'hw-pk-on', 'hw-lit', 'hw-brand-on', 'hw-title-on');
      el.querySelectorAll('.hw-l').forEach(function (l) { l.classList.add('on'); });
      frases[2].classList.add('in'); greet.classList.add('on'); fillEl.style.width = '100%'; pctEl.textContent = '100%';
      setTimeout(function () { cerrar(true); }, 2200);
      return;
    }

    /* Cielo (estrellas) y efectos (chispas de la vela, polvo de luna) en canvas */
    var sky = $('canvas.hw-sky'), fx = $('canvas.hw-fx'), cs = null, cf = null, W = 0, H = 0, ST = [], EM = [], DUST = [];
    try {
      var dpr = Math.min(window.devicePixelRatio || 1, 2); W = el.clientWidth; H = el.clientHeight;
      [sky, fx].forEach(function (c) { c.width = W * dpr; c.height = H * dpr; });
      cs = sky.getContext('2d'); cf = fx.getContext('2d');
      cs && cs.setTransform(dpr, 0, 0, dpr, 0, 0); cf && cf.setTransform(dpr, 0, 0, dpr, 0, 0);
      var nS = Math.max(60, Math.min(170, Math.floor(W * H / 9000)));
      for (var i = 0; i < nS; i++) ST.push({ x: Math.random() * W, y: Math.random() * H * .7, r: Math.random() * 1.2 + .3, f: Math.random() * 6.28, s: .6 + Math.random() * 2.2 });
      for (var k = 0; k < 40; k++) DUST.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .25, vy: -(.1 + Math.random() * .25), r: Math.random() * 1.6 + .4, a: Math.random() * .5 + .15 });
    } catch (e) { cs = cf = null; }
    var stars = 0, embersOn = false, emAcc = 0;
    function centroCalabaza() { var r = pk.getBoundingClientRect(), b = el.getBoundingClientRect(); return { x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height * .58, w: r.width }; }

    /* Murcielagos: cada uno sigue una curva con su propio tiempo */
    var VUELOS = [];
    function bandada(t, desdeLuna, n, ini) {
      var moon = $('.hw-moon').getBoundingClientRect(), b = el.getBoundingClientRect();
      var mx = moon.left - b.left + moon.width / 2, my = moon.top - b.top + moon.height / 2;
      for (var i = 0; i < n; i++) {
        var be = batEls[(ini + i) % batEls.length];
        var dir = Math.random() < .5 ? -1 : 1;
        var x0 = desdeLuna ? mx + (Math.random() - .5) * 40 : (dir > 0 ? -60 : W + 60), y0 = desdeLuna ? my + (Math.random() - .5) * 30 : H * (.12 + Math.random() * .35);
        var x1 = desdeLuna ? (Math.random() < .6 ? -80 : W + 80) * 1 : (dir > 0 ? W + 80 : -80), y1 = desdeLuna ? H * (.05 + Math.random() * .5) : y0 + (Math.random() - .5) * H * .3;
        VUELOS.push({ el: be, t: t + i * 110, d: 2300 + Math.random() * 1400, x0: x0, y0: y0, x1: x1, y1: y1, amp: 30 + Math.random() * 60, fr: 2 + Math.random() * 3, s0: desdeLuna ? .2 : .7, s1: .9 + Math.random() * .7 });
      }
    }

    function cuadro(now) {
      if (cerrada) return;
      var t = now - t0;
      // estrellas
      if (cs) {
        stars = Math.min(1, t / 1400); cs.clearRect(0, 0, W, H);
        for (var i = 0; i < ST.length; i++) { var s = ST[i]; var a = stars * (.35 + .65 * (.5 + .5 * Math.sin(s.f + t / 1000 * s.s))); cs.fillStyle = 'rgba(255,245,230,' + a.toFixed(3) + ')'; cs.beginPath(); cs.arc(s.x, s.y, s.r, 0, 6.2832); cs.fill(); }
      }
      // chispas y polvo
      if (cf) {
        cf.clearRect(0, 0, W, H);
        for (var d = 0; d < DUST.length; d++) { var q = DUST[d]; q.x += q.vx; q.y += q.vy; if (q.y < -10) { q.y = H + 10; q.x = Math.random() * W; } cf.fillStyle = 'rgba(200,170,255,' + (q.a * stars).toFixed(3) + ')'; cf.beginPath(); cf.arc(q.x, q.y, q.r, 0, 6.2832); cf.fill(); }
        if (embersOn) {
          emAcc += 1; if (emAcc % 2 === 0 && EM.length < 90) { var c = centroCalabaza(); EM.push({ x: c.x + (Math.random() - .5) * c.w * .45, y: c.y, vx: (Math.random() - .5) * .9, vy: -(1.2 + Math.random() * 2.2), life: 1, r: 1 + Math.random() * 2.2 }); }
        }
        for (var e = EM.length - 1; e >= 0; e--) {
          var m = EM[e]; m.x += m.vx + Math.sin((t + e * 90) / 260) * .35; m.y += m.vy; m.vy *= .992; m.life -= .012;
          if (m.life <= 0) { EM.splice(e, 1); continue; }
          var gr = cf.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r * 4); gr.addColorStop(0, 'rgba(255,240,180,' + m.life.toFixed(3) + ')'); gr.addColorStop(.35, 'rgba(255,150,40,' + (m.life * .8).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(255,80,0,0)');
          cf.fillStyle = gr; cf.beginPath(); cf.arc(m.x, m.y, m.r * 4, 0, 6.2832); cf.fill();
        }
      }
      // murcielagos
      for (var v = 0; v < VUELOS.length; v++) {
        var f = VUELOS[v], k = (t - f.t) / f.d;
        if (k < 0 || k > 1) { if (k > 1) f.el.style.opacity = 0; continue; }
        var ee = k * k * (3 - 2 * k), x = f.x0 + (f.x1 - f.x0) * ee, y = f.y0 + (f.y1 - f.y0) * ee + Math.sin(k * Math.PI * f.fr) * f.amp, sc = f.s0 + (f.s1 - f.s0) * Math.min(1, k * 2.2);
        f.el.style.opacity = Math.min(1, k * 6, (1 - k) * 6);
        f.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + sc.toFixed(2) + ') scaleX(' + (f.x1 < f.x0 ? -1 : 1) + ')';
      }
      // arana bajando y columpiandose
      if (t > T.arana) { var ka = Math.min(1, (t - T.arana) / 1600), ea = 1 - Math.pow(1 - ka, 3); spi.style.transform = 'translateY(' + (-60 + ea * H * .26).toFixed(1) + 'px) rotate(' + (Math.sin(t / 420) * 6).toFixed(2) + 'deg)'; }
      // progreso
      var g = Math.min(1, t / T.salir), gp = 1 - Math.pow(1 - g, 1.6); fillEl.style.width = (gp * 100).toFixed(1) + '%'; pctEl.textContent = Math.round(gp * 100) + '%';
      raf = requestAnimationFrame(cuadro);
    }

    function rayo(fuerte) {
      flash.classList.remove('go', 'soft'); void flash.offsetWidth; flash.classList.add(fuerte ? 'go' : 'soft');
      if (fuerte) {
        bolt.classList.remove('go'); void bolt.offsetWidth; bolt.classList.add('go');
        world.classList.remove('hw-shake'); void world.offsetWidth; world.classList.add('hw-shake');
      }
    }

    t0 = performance.now();
    raf = requestAnimationFrame(cuadro);
    requestAnimationFrame(function () { el.classList.add('hw-on'); });
    agenda(T.bats1, function () { bandada(performance.now() - t0, true, 7, 0); });
    agenda(T.rayo, function () { rayo(true); });
    agenda(T.calabaza, function () { el.classList.add('hw-pk-on'); });
    agenda(T.vela, function () { el.classList.add('hw-lit'); embersOn = true; });
    agenda(T.fantasmas, function () { el.classList.add('hw-ghosts'); });
    agenda(T.arana, function () { el.classList.add('hw-spider'); });
    agenda(T.marca, function () { el.classList.add('hw-brand-on'); el.querySelectorAll('.hw-l').forEach(function (l, i) { l.style.transitionDelay = (i * 55) + 'ms'; l.classList.add('on'); }); });
    agenda(T.titulo, function () { el.classList.add('hw-title-on'); });
    agenda(T.bats2, function () { bandada(performance.now() - t0, false, 5, 7); });
    agenda(T.fraseA, function () { mostrarFrase(0); });
    agenda(T.rayo2, function () { rayo(false); });
    agenda(T.fraseB, function () { mostrarFrase(1); });
    agenda(T.fraseC, function () { mostrarFrase(2); });
    agenda(T.saludo, function () { greet.classList.add('on'); });
    agenda(T.salir - 500, function () { el.classList.add('hw-out'); embersOn = false; });
    agenda(T.salir, function () { cerrar(false); });
  }

  /* ============================================================
     TEMPORADA AÑO NUEVO (28 dic – 6 ene): "Medianoche en Negocio360"
     Escena nocturna (~8.2 s). MISMAS reglas que las demas: solo en
     pantallas de entrada, una vez por sesion y por usuario, boton
     "Saltar", tecla Esc, cierre de seguridad, respeta "reducir
     animaciones" y, si algo falla, se quita sola sin tocar el sistema.
     No guarda nada ni llama al servidor.
     GUION:
       0.0 s  Cielo de medianoche con estrellas; se dibuja el reloj-dial
              (60 marcas) y una aguja dorada empieza a girar.
       0.5 s  Cuenta regresiva 3 · 2 · 1 en el centro del dial.
       2.45 s ¡Medianoche! Onda dorada, el logo estalla en su lugar,
              confeti y cohetes que suben y explotan.
       2.9 s  "¡Feliz Año Nuevo!" escrito a mano; 3.5 s el año cambia
              (el ultimo digito rueda de 6 a 7).
       4.3 s  "Controla tu negocio" -> "Vende mas" -> "Gana mas".
       8.2 s  Cierre suave que revela el sistema.
     Prueba en cualquier fecha: agregar ?bienvenida=anonuevo a la URL.
     ============================================================ */
  function esAnioNuevo() {
    try {
      var q = (location.search || '').toLowerCase();
      if (q.indexOf('bienvenida=anonuevo') !== -1) return true;
      if (/bienvenida=(normal|halloween|dial|navidad|verano)/.test(q)) return false;
      var d = new Date(), m = d.getMonth(), dia = d.getDate();
      return (m === 11 && dia >= 28) || (m === 0 && dia <= 6);
    } catch (_) { return false; }
  }

  function escenaAnioNuevo(REDUCIDO) {
    var T = { dial: 100, c3: 500, c2: 1150, c1: 1800, bang: 2450, titulo: 2900, anio: 3500, rodar: 4000, fraseA: 4300, fraseB: 5100, fraseC: 5900, saludo: 6300, salir: 8200, seguridad: 10500 };
    var LOGO = 'negocio360-isotipo.png';
    try {   // tipografias (si no cargan, quedan una cursiva y una serif del sistema)
      if (!document.getElementById('n360-an-font')) {
        var lf = document.createElement('link'); lf.id = 'n360-an-font'; lf.rel = 'stylesheet';
        lf.href = 'https://fonts.googleapis.com/css2?family=Great+Vibes&family=Cinzel:wght@600;700&display=swap'; document.head.appendChild(lf);
      }
    } catch (_) { /* sin letra especial */ }

    var hoy = new Date(), mes = hoy.getMonth();
    var ANIO = mes === 11 ? hoy.getFullYear() + 1 : hoy.getFullYear();
    try { var mm = (location.search || '').match(/anio=(\d{4})/i); if (mm) ANIO = +mm[1]; } catch (_) {}
    var base = String(ANIO).slice(0, 3), dNuevo = String(ANIO).slice(3), dViejo = String((ANIO - 1) % 10);

    var style = document.createElement('style');
    style.id = 'n360-welcome-style';
    style.textContent = `
#n360-welcome.an { position: fixed; inset: 0; z-index: 100000; overflow: hidden; color: #fff; font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif;
  --L: min(32vh, 50vw, 250px); --D: calc(var(--L) * 1.62); --Y: 35vh; --oro: #e9c978; --oro2: #b98a2e;
  background: radial-gradient(120% 90% at 50% 38%, #14245a 0%, #0a1238 42%, #050819 100%); opacity: 0; transition: opacity .6s ease; -webkit-tap-highlight-color: transparent; }
#n360-welcome.an.an-on { opacity: 1; }
#n360-welcome.an.an-exit { opacity: 0; transition: opacity .9s ease; pointer-events: none; }
.an-cv { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
.an-aurora { position: absolute; left: 50%; top: var(--Y); width: calc(var(--D) * 2.4); height: calc(var(--D) * 2.4); transform: translate(-50%, -50%); border-radius: 50%; pointer-events: none;
  background: radial-gradient(closest-side, rgba(47,111,255,.34), rgba(47,111,255,.10) 55%, transparent 75%); opacity: 0; transition: opacity 1.2s ease; }
#n360-welcome.an-dial .an-aurora { opacity: 1; }
#n360-welcome.an-bang .an-aurora { background: radial-gradient(closest-side, rgba(233,201,120,.34), rgba(47,111,255,.14) 55%, transparent 75%); }
.an-stage { position: absolute; left: 50%; top: var(--Y); width: var(--D); height: var(--D); transform: translate(-50%, -50%); }
.an-dial { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.an-dial .tk { stroke: rgba(210,222,255,.55); stroke-width: 1.2; stroke-linecap: round; opacity: 0; }
.an-dial .tk.big { stroke: rgba(233,201,120,.9); stroke-width: 2.2; }
#n360-welcome.an-dial .an-dial .tk { opacity: 1; transition: opacity .4s ease var(--d); }
#n360-welcome.an-bang .an-dial .tk { stroke: #fff2c4; animation: an-tk 1.1s ease-out both; animation-delay: var(--e); }
@keyframes an-tk { 0% { opacity: 1; stroke-width: 3.4; filter: drop-shadow(0 0 4px #ffe29a); } 100% { opacity: 1; stroke-width: 1.2; filter: none; } }
.an-dial .ring { fill: none; stroke: rgba(233,201,120,.55); stroke-width: 1.4; stroke-dasharray: 1; stroke-dashoffset: 1; }
#n360-welcome.an-dial .an-dial .ring { stroke-dashoffset: 0; transition: stroke-dashoffset 1.6s cubic-bezier(.3,.6,.2,1); }
.an-dial .arc { fill: none; stroke: url(#anGrad); stroke-width: 4; stroke-linecap: round; stroke-dasharray: 1; stroke-dashoffset: 1; filter: drop-shadow(0 0 5px rgba(233,201,120,.9)); }
#n360-welcome.an-cuenta .an-dial .arc { stroke-dashoffset: 0; transition: stroke-dashoffset 2.35s linear; }
#n360-welcome.an-bang .an-dial .arc { opacity: 0; transition: opacity .5s ease; }
.an-hand { position: absolute; left: 50%; top: 50%; width: 0; height: 0; opacity: 0; }
.an-hand i { position: absolute; left: -1px; bottom: 0; width: 2px; height: calc(var(--D) * .46); border-radius: 2px; background: linear-gradient(to top, rgba(233,201,120,0), #ffe9a8); transform-origin: 50% 100%; }
.an-hand i::after { content: ''; position: absolute; left: -3px; top: -4px; width: 8px; height: 8px; border-radius: 50%; background: #fff6d6; box-shadow: 0 0 12px 3px rgba(255,226,150,.9); }
#n360-welcome.an-cuenta .an-hand { opacity: 1; }
#n360-welcome.an-cuenta .an-hand i { animation: an-gira 2.35s linear both; }
#n360-welcome.an-bang .an-hand { opacity: 0; transition: opacity .3s ease; }
@keyframes an-gira { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
.an-count { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; }
.an-count b { position: absolute; font: 700 calc(var(--L) * .78)/1 'Cinzel', Georgia, serif; color: #fff4cf; opacity: 0; transform: scale(.55); text-shadow: 0 0 28px rgba(233,201,120,.75), 0 0 6px rgba(255,255,255,.6); }
.an-count b.on { animation: an-num 0.62s cubic-bezier(.2,.8,.25,1) both; }
@keyframes an-num { 0% { opacity: 0; transform: scale(1.7); filter: blur(8px); } 35% { opacity: 1; transform: scale(1); filter: blur(0); } 78% { opacity: 1; transform: scale(.96); } 100% { opacity: 0; transform: scale(.7); filter: blur(3px); } }
.an-logo { position: absolute; left: 50%; top: 50%; width: var(--L); height: var(--L); transform: translate(-50%, -50%) scale(.2); opacity: 0; }
.an-logo .med { position: absolute; inset: -17%; border-radius: 50%; background: radial-gradient(circle at 35% 28%, #ffffff 0%, #f1f5ff 55%, #d5e0fb 100%); box-shadow: 0 0 0 2px rgba(233,201,120,.95), 0 0 0 6px rgba(233,201,120,.22), 0 14px 50px rgba(0,0,0,.45), 0 0 70px 6px rgba(233,201,120,.35); }
.an-logo img { position: relative; width: 100%; height: 100%; display: block; filter: drop-shadow(0 6px 12px rgba(20,60,160,.28)); }
#n360-welcome.an-bang .an-logo { animation: an-logo .9s cubic-bezier(.2,1.25,.3,1) both; }
@keyframes an-logo { 0% { opacity: 0; transform: translate(-50%, -50%) scale(.2) rotate(-90deg); } 60% { opacity: 1; } 100% { opacity: 1; transform: translate(-50%, -50%) scale(1) rotate(0); } }
.an-shock { position: absolute; left: 50%; top: 50%; width: var(--D); height: var(--D); margin: calc(var(--D) / -2) 0 0 calc(var(--D) / -2); border-radius: 50%; border: 3px solid rgba(255,235,170,.95); opacity: 0; pointer-events: none; }
#n360-welcome.an-bang .an-shock { animation: an-shock 1.3s cubic-bezier(.15,.7,.25,1) both; }
#n360-welcome.an-bang .an-shock.b { animation-delay: .18s; border-color: rgba(120,165,255,.8); }
@keyframes an-shock { 0% { opacity: .95; transform: scale(.15); } 100% { opacity: 0; transform: scale(2.7); } }
.an-flash { position: absolute; inset: 0; background: radial-gradient(circle at 50% var(--Y), rgba(255,244,200,.9), rgba(255,244,200,0) 55%); opacity: 0; pointer-events: none; }
#n360-welcome.an-bang .an-flash { animation: an-flash .9s ease-out both; }
@keyframes an-flash { 0% { opacity: .95; } 100% { opacity: 0; } }
.an-lower { position: absolute; left: 0; right: 0; top: calc(var(--Y) + var(--D) / 2 + 1.2vh); text-align: center; padding: 0 16px; }
.an-name { margin: 0; font-weight: 800; letter-spacing: -.01em; font-size: clamp(22px, 4.6vh, 36px); line-height: 1.1; color: #fff; opacity: 0; transform: translateY(8px); transition: opacity .6s ease, transform .6s ease; }
.an-name .n { color: var(--oro); }
#n360-welcome.an-titulo .an-name { opacity: .95; transform: none; }
.an-title { font-family: 'Great Vibes', 'Snell Roundhand', 'Brush Script MT', cursive; font-size: clamp(32px, min(8.4vh, 13.2vw), 84px); line-height: 1.12; margin: .22em 0 0; padding: 0 .1em; white-space: nowrap;
  background: linear-gradient(100deg, #b98a2e 0%, #ffe9a8 30%, #fff8dc 48%, #e9c978 66%, #b98a2e 100%); background-size: 220% 100%; background-position: 100% 0;
  -webkit-background-clip: text; background-clip: text; color: transparent; -webkit-text-fill-color: transparent; filter: drop-shadow(0 4px 16px rgba(233,201,120,.35));
  clip-path: inset(-20% 100% -20% 0); }
#n360-welcome.an-titulo .an-title { clip-path: inset(-20% -2% -20% 0); transition: clip-path 1.1s cubic-bezier(.3,.6,.2,1); animation: an-shim 2.6s ease-in-out 1.1s 2; }
@keyframes an-shim { 0%, 100% { background-position: 100% 0; } 50% { background-position: 0 0; } }
.an-year { display: inline-flex; align-items: center; justify-content: center; gap: .06em; font: 700 clamp(34px, 7.4vh, 66px)/1 'Cinzel', Georgia, serif; letter-spacing: .12em; margin: .12em 0 0;
  color: #fff4cf; opacity: 0; transform: translateY(14px) scale(.94); text-shadow: 0 0 22px rgba(233,201,120,.55); }
#n360-welcome.an-anio .an-year { opacity: 1; transform: none; transition: opacity .7s ease, transform .7s cubic-bezier(.2,.9,.3,1); }
.an-year .odo { display: inline-block; height: 1em; overflow: hidden; vertical-align: top; }
.an-year .odo span { display: block; height: 1em; line-height: 1; }
.an-year .odo .col { display: block; transition: transform .8s cubic-bezier(.5,0,.15,1); }
#n360-welcome.an-rueda .an-year .odo .col { transform: translateY(-1em); }
.an-say { position: relative; height: 30px; margin-top: 1.1vh; }
.an-say p { position: absolute; left: 0; right: 0; margin: 0; font-size: clamp(15px, 2.6vh, 20px); font-weight: 600; letter-spacing: .02em; color: rgba(220,230,255,.92); opacity: 0; transform: translateY(8px); transition: opacity .45s ease, transform .45s ease; }
.an-say p.in { opacity: 1; transform: none; } .an-say p.out { opacity: 0; transform: translateY(-8px); }
.an-say p.fin { color: var(--oro); font-weight: 800; }
.an-greet { margin: 1.2vh 0 0; min-height: 18px; font-size: clamp(12px, 2vh, 15px); color: rgba(200,214,255,.8); opacity: 0; transition: opacity .6s ease; }
.an-greet.on { opacity: 1; }
.an-bar { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgba(255,255,255,.08); }
.an-fill { height: 100%; width: 0; background: linear-gradient(90deg, #2f6fe0, #e9c978); transition: width .2s linear; }
.an-skip { position: absolute; top: 14px; right: 18px; z-index: 5; background: rgba(255,255,255,.1); color: #dbe6ff; border: 1px solid rgba(255,255,255,.22); border-radius: 999px; padding: 7px 16px; font: 600 13px/1 inherit; cursor: pointer; backdrop-filter: blur(6px); }
.an-skip:hover { background: rgba(255,255,255,.2); } .an-skip:focus-visible { outline: 2px solid var(--oro); outline-offset: 2px; }
@media (max-width: 560px) { .an-skip { right: 12px; top: 10px; } }
@media (max-height: 520px) {
  #n360-welcome.an { --L: min(30vh, 130px); --Y: 36vh; }
  .an-name { font-size: clamp(18px, 6vh, 26px); } .an-title { font-size: clamp(28px, 10vh, 52px); } .an-year { font-size: clamp(26px, 9vh, 44px); }
  .an-say { height: 22px; margin-top: 0; } .an-say p { font-size: 14px; } .an-greet { font-size: 11px; min-height: 13px; }
}
#n360-welcome.an-quieto, #n360-welcome.an-quieto * { transition: none !important; animation: none !important; }
`;
    document.head.appendChild(style);

    /* ---- Reloj-dial: 60 marcas, anillo y arco dorado ---- */
    var C = 100, marcas = '', i;
    for (i = 0; i < 60; i++) {
      var a = i / 60 * Math.PI * 2 - Math.PI / 2, big = i % 5 === 0, r1 = big ? 86 : 90, r2 = 97;
      marcas += '<line class="tk' + (big ? ' big' : '') + '" style="--d:' + (i * 12) + 'ms;--e:' + (i * 14) + 'ms" x1="' + (C + Math.cos(a) * r1).toFixed(2) + '" y1="' + (C + Math.sin(a) * r1).toFixed(2) + '" x2="' + (C + Math.cos(a) * r2).toFixed(2) + '" y2="' + (C + Math.sin(a) * r2).toFixed(2) + '"/>';
    }
    var DIAL = '<svg class="an-dial" viewBox="0 0 200 200" aria-hidden="true"><defs><linearGradient id="anGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b98a2e"/><stop offset=".5" stop-color="#ffe9a8"/><stop offset="1" stop-color="#e9c978"/></linearGradient></defs>' +
      '<circle class="ring" cx="100" cy="100" r="98.5" pathLength="1" transform="rotate(-90 100 100)"/>' + marcas +
      '<circle class="arc" cx="100" cy="100" r="80" pathLength="1" transform="rotate(-90 100 100)"/></svg>';
    var letras = 'Negocio'.split('').map(function (c) { return '<span>' + c + '</span>'; }).join('') + '<span class="n">360</span>';
    var cont = document.createElement('div');
    cont.innerHTML =
      '<div id="n360-welcome" class="an" role="dialog" aria-modal="true" aria-label="Feliz Año Nuevo desde Negocio360">' +
        '<canvas class="an-cv" aria-hidden="true"></canvas>' +
        '<div class="an-aurora"></div><div class="an-flash"></div>' +
        '<div class="an-stage" aria-hidden="true">' + DIAL +
          '<div class="an-hand"><i></i></div>' +
          '<div class="an-count"><b>3</b><b>2</b><b>1</b></div>' +
          '<div class="an-shock"></div><div class="an-shock b"></div>' +
          '<div class="an-logo"><div class="med"></div><img src="' + LOGO + '" alt=""></div>' +
        '</div>' +
        '<div class="an-lower">' +
          '<h1 class="an-name" aria-label="Negocio360">' + letras + '</h1>' +
          '<div class="an-title" aria-hidden="true">¡Feliz Año Nuevo!</div>' +
          '<div class="an-year" aria-hidden="true"><span>' + base + '</span><span class="odo"><span class="col"><span>' + dViejo + '</span><span>' + dNuevo + '</span></span></span></div>' +
          '<div class="an-say" aria-hidden="true"><p>Controla tu negocio</p><p>Vende más</p><p class="fin">Gana más</p></div>' +
          '<p class="an-greet" id="anGreet"></p>' +
        '</div>' +
        '<div class="an-bar"><div class="an-fill" id="anFill"></div></div>' +
        '<button type="button" class="an-skip" id="anSkip">Saltar</button>' +
      '</div>';
    var el = cont.firstElementChild;
    document.body.appendChild(el);

    /* ---------- Control ---------- */
    var $ = function (s) { return el.querySelector(s); };
    var timers = [], raf = 0, cerrada = false, t0 = 0, tUlt = 0;
    var cv = $('.an-cv'), ctx = cv.getContext('2d'), fillEl = $('#anFill'), greet = $('#anGreet');
    var frases = Array.prototype.slice.call(el.querySelectorAll('.an-say p'));
    var nums = Array.prototype.slice.call(el.querySelectorAll('.an-count b'));
    var imgs = el.querySelectorAll('img');
    for (var ii = 0; ii < imgs.length; ii++) imgs[ii].onerror = function () { this.style.visibility = 'hidden'; };   // sin logo: no queda un icono roto
    function agenda(ms, fn) { timers.push(setTimeout(function () { if (!cerrada) { try { fn(); } catch (e) { /* un paso no rompe el resto */ } } }, ms)); }
    function mostrarFrase(k) {   // la anterior sale primero: nunca se montan
      var habia = false;
      frases.forEach(function (p, j) { if (j !== k && p.classList.contains('in')) { p.classList.remove('in'); p.classList.add('out'); habia = true; } });
      timers.push(setTimeout(function () { if (!cerrada) { frases[k].classList.remove('out'); frases[k].classList.add('in'); } }, habia ? 360 : 0));
    }
    (function () {
      var h = hoy.getHours();
      greet.textContent = (h < 12 ? 'Buenos días' : (h < 19 ? 'Buenas tardes' : 'Buenas noches')) + ' · ¡Que ' + ANIO + ' sea tu mejor año de ventas!';
    })();

    function quitar() {
      try { window.removeEventListener('resize', ajusta); } catch (_) {}
      if (el.parentNode) el.parentNode.removeChild(el);
      var s = document.getElementById('n360-welcome-style'); if (s && s.parentNode) s.parentNode.removeChild(s);
    }
    function cerrar(rapido) {
      if (cerrada) return;
      cerrada = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf);
      document.removeEventListener('keydown', alTeclado);
      el.classList.add('an-exit'); setTimeout(quitar, rapido ? 600 : 1000);
    }
    function alTeclado(ev) { if (ev.key === 'Escape') cerrar(true); }
    $('#anSkip').addEventListener('click', function () { cerrar(true); });
    document.addEventListener('keydown', alTeclado);
    setTimeout(function () { if (!cerrada) { cerrada = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf); document.removeEventListener('keydown', alTeclado); quitar(); } }, T.seguridad);   // cierre de seguridad

    if (REDUCIDO) {
      el.classList.add('an-on', 'an-quieto', 'an-dial', 'an-bang', 'an-titulo', 'an-anio', 'an-rueda');
      frases[2].classList.add('in', 'fin'); greet.classList.add('on'); fillEl.style.width = '100%';
      var lg = $('.an-logo'); lg.style.opacity = 1; lg.style.transform = 'translate(-50%,-50%)';
      setTimeout(function () { cerrar(true); }, 1800);
      return;
    }

    /* ---------- Cielo: estrellas, cohetes, fuegos y confeti (un solo canvas) ---------- */
    var W = 0, H = 0, dpr = 1, estrellas = [], parts = [], cohetes = [], tiras = [], movil = false;
    var COLS = [['#ffe9a8', '#e9c978', '#fff6d6'], ['#9cc0ff', '#4f86ff', '#dbe8ff'], ['#ffffff', '#cfe0ff', '#ffe9a8'], ['#ffd27a', '#ff9f5a', '#fff0c8']];
    function ajusta() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = el.clientWidth || window.innerWidth; H = el.clientHeight || window.innerHeight; movil = W < 640;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(130, W * H / 9000)); estrellas = [];
      for (var k = 0; k < n; k++) estrellas.push({ x: Math.random() * W, y: Math.random() * H * .8, r: Math.random() * 1.3 + .3, f: Math.random() * 6.28, v: .8 + Math.random() * 1.8 });
    }
    window.addEventListener('resize', ajusta); ajusta();
    function explota(x, y, escala) {
      var pal = COLS[(Math.random() * COLS.length) | 0], n = Math.round((movil ? 56 : 96) * escala), sp = Math.max(2.6, Math.min(W, H * 1.5) / (movil ? 105 : 140)) * (.8 + escala * .3);
      for (var k = 0; k < n; k++) {
        var a = k / n * 6.2832 + Math.random() * .2, v = sp * (.45 + Math.random() * .75);
        parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vida: 0, max: 66 + Math.random() * 36, col: pal[(Math.random() * 3) | 0], tam: 1.5 + Math.random() * 1.7, px: x, py: y });
      }
      parts.push({ x: x, y: y, vx: 0, vy: 0, vida: 0, max: 14, col: '#fff', tam: 9, px: x, py: y, destello: true });
    }
    function lanza(xf, yf, ms, escala) {   // cohete: sube y explota
      cohetes.push({ x: W * xf + (Math.random() - .5) * 20, y0: H, x1: W * xf, y1: H * yf, t: performance.now(), dur: ms, esc: escala || 1, px: 0, py: H });
    }
    function confeti(n) {
      var pal = ['#e9c978', '#ffe9a8', '#4f86ff', '#ffffff', '#9cc0ff', '#ffb84d'];
      for (var k = 0; k < n; k++) tiras.push({ x: W * .5 + (Math.random() - .5) * W * .25, y: H * .33, vx: (Math.random() - .5) * 9, vy: -3 - Math.random() * 7, w: 4 + Math.random() * 5, h: 8 + Math.random() * 8, r: Math.random() * 6.28, vr: (Math.random() - .5) * .35, col: pal[(Math.random() * pal.length) | 0], f: Math.random() * 6.28 });
    }
    function cuadro(now) {
      raf = requestAnimationFrame(cuadro);
      var dt = Math.min(2.2, (now - (tUlt || now)) / 16.67); tUlt = now;
      var t = now - t0, k;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      for (k = 0; k < estrellas.length; k++) { var s = estrellas[k], al = .35 + .65 * Math.abs(Math.sin(s.f + t * .001 * s.v)); ctx.fillStyle = 'rgba(220,232,255,' + al.toFixed(2) + ')'; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.2832); ctx.fill(); }
      ctx.globalCompositeOperation = 'lighter';
      for (k = cohetes.length - 1; k >= 0; k--) {
        var c = cohetes[k], u = Math.min(1, (now - c.t) / c.dur), e = 1 - Math.pow(1 - u, 2.2);
        var cx = c.x + (c.x1 - c.x) * e, cy = c.y0 + (c.y1 - c.y0) * e;
        ctx.strokeStyle = 'rgba(255,230,160,.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(c.px || cx, c.py || cy); ctx.lineTo(cx, cy); ctx.stroke();
        ctx.fillStyle = '#fff7d8'; ctx.beginPath(); ctx.arc(cx, cy, 2.2, 0, 6.2832); ctx.fill();
        c.px = cx; c.py = cy;
        if (u >= 1) { explota(cx, cy, c.esc); cohetes.splice(k, 1); }
      }
      for (k = parts.length - 1; k >= 0; k--) {
        var p = parts[k]; p.vida += dt;
        if (p.vida >= p.max) { parts.splice(k, 1); continue; }
        var f = 1 - p.vida / p.max;
        if (p.destello) { var rr = 14 + (1 - f) * 34, gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr); gr.addColorStop(0, 'rgba(255,240,190,' + (f * .95).toFixed(2) + ')'); gr.addColorStop(1, 'rgba(255,200,110,0)'); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, 6.2832); ctx.fill(); continue; }
        p.px = p.x; p.py = p.y; p.vx *= Math.pow(.985, dt); p.vy = p.vy * Math.pow(.985, dt) + .045 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.strokeStyle = p.col; ctx.globalAlpha = Math.max(0, f); ctx.lineWidth = p.tam; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.tam * .9, 0, 6.2832); ctx.fill();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      for (k = tiras.length - 1; k >= 0; k--) {
        var q = tiras[k]; q.vy += .16 * dt; q.vx *= Math.pow(.992, dt); q.x += q.vx * dt; q.y += q.vy * dt * .55 + Math.sin(q.f += .08 * dt) * .6; q.r += q.vr * dt;
        if (q.y > H + 20) { tiras.splice(k, 1); continue; }
        ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.r); ctx.fillStyle = q.col; ctx.globalAlpha = .92; ctx.fillRect(-q.w / 2, -q.h / 2, q.w, q.h * Math.abs(Math.cos(q.f))); ctx.restore();
      }
      ctx.globalAlpha = 1;
      fillEl.style.width = Math.min(100, t / T.salir * 100).toFixed(1) + '%';
    }

    t0 = performance.now(); raf = requestAnimationFrame(cuadro);
    requestAnimationFrame(function () { el.classList.add('an-on'); });
    agenda(T.dial, function () { el.classList.add('an-dial'); });
    agenda(T.c3 - 120, function () { el.classList.add('an-cuenta'); });
    agenda(T.c3, function () { nums[0].classList.add('on'); });
    agenda(T.c2, function () { nums[1].classList.add('on'); });
    agenda(T.c1, function () { nums[2].classList.add('on'); });
    agenda(T.c1 + 150, function () { lanza(.22, .26, 650, .9); lanza(.78, .3, 700, .9); });
    agenda(T.bang, function () { el.classList.add('an-bang'); confeti(movil ? 70 : 120); lanza(.5, .16, 700, 1.25); });
    agenda(T.bang + 500, function () { lanza(.15, .2, 760, 1); lanza(.86, .22, 760, 1); });
    agenda(T.titulo, function () { el.classList.add('an-titulo'); });
    agenda(T.anio, function () { el.classList.add('an-anio'); lanza(.3, .14, 800, 1.1); });
    agenda(T.rodar, function () { el.classList.add('an-rueda'); });
    agenda(T.fraseA, function () { mostrarFrase(0); lanza(.7, .12, 800, 1.1); });
    agenda(T.fraseB, function () { mostrarFrase(1); lanza(.2, .2, 800, 1); });
    agenda(T.fraseC, function () { mostrarFrase(2); lanza(.82, .16, 800, 1); lanza(.4, .12, 850, 1.2); });
    agenda(T.saludo, function () { greet.classList.add('on'); });
    agenda(T.salir - 500, function () { lanza(.5, .22, 600, 1.3); });
    agenda(T.salir, function () { cerrar(false); });
  }

  /* ============================================================
     VERANO 2027 (1 – 31 ene): "Amanecer de verano"
     Escena (~8.2 s) con las MISMAS reglas que las demas: solo en
     pantallas de entrada, una vez por sesion y por usuario, boton
     "Saltar" (+ "Saltar siempre"), tecla Esc, cierre de seguridad a
     los 10.5 s, respeta "reducir animaciones" y, si algo falla, se
     quita sola sin tocar el sistema. No guarda nada ni llama al servidor.
     GUION:
       0.0 s  Cielo de madrugada que se aclara a dorado; mar con olas,
              hojas de palmera que entran por las esquinas, gaviotas.
       0.15 s El sol sale del horizonte (1.5 s) y empieza a girar su
              corona de rayos; destellos del sol sobre el agua.
       1.5 s  El logo aparece dentro del sol: aro de luz y chispas.
       2.3 s  "Negocio360"; 2.7 s "Feliz" escrito a mano;
       3.0 s  "2027" sube numero por numero con degradado de atardecer;
       3.9 s  destello que barre el año.
       4.3 s  "Controla tu negocio" -> "Vende mas" -> "Gana mas".
       8.2 s  Cierre suave que revela el sistema.
     Prueba en cualquier fecha: agregar ?bienvenida=verano a la URL
     (y &anio=2028 para otro año).
     ============================================================ */
  function esVerano() {
    try {
      var q = (location.search || '').toLowerCase();
      if (q.indexOf('bienvenida=verano') !== -1) return true;
      if (/bienvenida=(normal|halloween|dial|navidad|anonuevo)/.test(q)) return false;
      return new Date().getMonth() === 0;          // todo enero
    } catch (_) { return false; }
  }

  function escenaVerano(REDUCIDO) {
    var T = { cielo: 60, sol: 150, rayos: 1100, logo: 1500, nombre: 2300, feliz: 2700, anio: 3000, brillo: 3900, fraseA: 4300, fraseB: 5100, fraseC: 5900, saludo: 6300, salir: 8200, seguridad: 10500 };
    var LOGO = 'negocio360-isotipo.png';
    try {
      if (!document.getElementById('n360-vr-font')) {
        var lf = document.createElement('link'); lf.id = 'n360-vr-font'; lf.rel = 'stylesheet';
        lf.href = 'https://fonts.googleapis.com/css2?family=Great+Vibes&family=Sora:wght@700;800&display=swap'; document.head.appendChild(lf);
      }
    } catch (_) { /* sin letra especial */ }

    var hoy = new Date(), ANIO = hoy.getFullYear();
    try { var mm = (location.search || '').match(/anio=(\d{4})/i); if (mm) ANIO = +mm[1]; } catch (_) {}

    var style = document.createElement('style');
    style.id = 'n360-welcome-style';
    style.textContent = `
#n360-welcome.vr { position: fixed; inset: 0; z-index: 100000; overflow: hidden; color: #fff; font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif;
  --L: min(25vh, 42vw, 205px); --D: calc(var(--L) * 1.75); --Y: 32vh; --HZ: calc(var(--Y) + var(--D) * .34);
  --oro: #ffd27a; --coral: #ff7a59;
  background: linear-gradient(180deg, #061a3d 0%, #0c3a72 34%, #2a6fb0 var(--HZ), #0b4f7e var(--HZ), #06304f 100%);
  opacity: 0; transition: opacity .6s ease; -webkit-tap-highlight-color: transparent; }
#n360-welcome.vr.vr-on { opacity: 1; }
#n360-welcome.vr.vr-exit { opacity: 0; transition: opacity .9s ease; pointer-events: none; }
/* amanecer: una capa cálida que aparece encima del cielo frío */
.vr-alba { position: absolute; left: 0; right: 0; top: 0; height: var(--HZ); pointer-events: none; opacity: 0; transition: opacity 2.2s ease;
  background: linear-gradient(180deg, #0f4b8c 0%, #3f8fd0 38%, #ffb27a 78%, #ffd9a0 100%); }
#n360-welcome.vr-cielo .vr-alba { opacity: 1; }
.vr-halo { position: absolute; left: 50%; top: var(--Y); width: calc(var(--D) * 3.2); height: calc(var(--D) * 2.2); transform: translate(-50%, -50%); border-radius: 50%; pointer-events: none;
  background: radial-gradient(closest-side, rgba(255,214,140,.55), rgba(255,160,90,.18) 55%, transparent 78%); opacity: 0; transition: opacity 1.6s ease .4s; }
#n360-welcome.vr-sol .vr-halo { opacity: 1; }
/* mar */
.vr-mar { position: absolute; left: 0; right: 0; top: var(--HZ); bottom: 0; pointer-events: none;
  background: linear-gradient(180deg, rgba(255,190,120,.42) 0%, rgba(30,120,170,.0) 22%), linear-gradient(180deg, #0f6a9c 0%, #0a4a75 45%, #062f4d 100%); }
.vr-hz { position: absolute; left: 0; right: 0; top: var(--HZ); height: 1px; background: linear-gradient(90deg, transparent, rgba(255,236,196,.95) 30%, #fff 50%, rgba(255,236,196,.95) 70%, transparent); box-shadow: 0 0 12px 2px rgba(255,214,150,.55); opacity: 0; transition: opacity 1s ease .3s; pointer-events: none; }
#n360-welcome.vr-cielo .vr-hz { opacity: 1; }
.vr-olas { position: absolute; left: 0; right: 0; bottom: 0; height: 16vh; pointer-events: none; }
.vr-olas svg { position: absolute; left: 0; bottom: 0; width: 200%; height: 100%; }
.vr-olas .o1 { animation: vr-ola 9s linear infinite; opacity: .5; }
.vr-olas .o2 { animation: vr-ola 13s linear infinite reverse; opacity: .35; bottom: -1.5vh; }
.vr-olas .o3 { animation: vr-ola 7s linear infinite; opacity: .9; bottom: -5vh; }
@keyframes vr-ola { from { transform: translateX(0); } to { transform: translateX(-50%); } }
.vr-cv { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
/* palmeras (siluetas en las esquinas) */
.vr-palma { position: absolute; top: -2px; width: min(46vw, 44vh, 380px); height: min(46vw, 44vh, 380px); pointer-events: none; opacity: 0; transition: opacity 1.2s ease, transform 1.6s cubic-bezier(.2,.8,.2,1); }
.vr-palma.iz { left: -2px; transform: translate(-14%, -14%) rotate(-6deg); }
.vr-palma.de { right: -2px; transform: translate(14%, -14%) scaleX(-1) rotate(-6deg); }
#n360-welcome.vr-cielo .vr-palma { opacity: 1; }
#n360-welcome.vr-cielo .vr-palma.iz { transform: none; }
#n360-welcome.vr-cielo .vr-palma.de { transform: scaleX(-1); }
.vr-palma svg { width: 100%; height: 100%; overflow: visible; }
.vr-palma g { transform-origin: 0 0; animation: vr-mece 5.5s ease-in-out infinite; }
.vr-palma.de g { animation-duration: 6.3s; animation-delay: -1.4s; }
@keyframes vr-mece { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(2.6deg); } }
/* sol */
.vr-stage { position: absolute; left: 50%; top: var(--Y); width: var(--D); height: var(--D); transform: translate(-50%, -50%); }
.vr-solbox { position: absolute; left: calc(var(--D) * -.8); right: calc(var(--D) * -.8); top: calc(var(--D) * -.6); height: calc(var(--D) * 1.44); overflow: hidden; pointer-events: none; }   /* corta justo en el horizonte */
.vr-solbox .in { position: absolute; left: 50%; top: calc(var(--D) * .6); width: var(--D); height: var(--D); margin-left: calc(var(--D) / -2); }
.vr-sun { position: absolute; left: 50%; top: 50%; width: 94%; height: 94%; margin: -47% 0 0 -47%; border-radius: 50%; transform: translateY(95%);
  background: radial-gradient(circle at 50% 42%, #fffaf0 0%, #fff0c4 30%, #ffd36b 62%, #ff9f45 100%);
  box-shadow: 0 0 60px 18px rgba(255,200,110,.55), 0 0 160px 50px rgba(255,150,80,.28); }
#n360-welcome.vr-sol .vr-sun { transform: translateY(0); transition: transform 1.5s cubic-bezier(.22,.7,.2,1); }
.vr-rayos { position: absolute; left: 50%; top: 50%; width: 190%; height: 190%; margin: -95% 0 0 -95%; border-radius: 50%; opacity: 0; pointer-events: none;
  background: repeating-conic-gradient(from 0deg, rgba(255,236,180,.30) 0deg 5deg, rgba(255,236,180,0) 5deg 15deg);
  -webkit-mask: radial-gradient(closest-side, transparent 40%, #000 46%, rgba(0,0,0,.55) 70%, transparent 100%); mask: radial-gradient(closest-side, transparent 40%, #000 46%, rgba(0,0,0,.55) 70%, transparent 100%); }
#n360-welcome.vr-rayos-on .vr-rayos { opacity: 1; transition: opacity 1.4s ease; animation: vr-gira 40s linear infinite; }
@keyframes vr-gira { to { transform: rotate(360deg); } }
/* logo */
.vr-logo { position: absolute; left: 50%; top: 50%; width: var(--L); height: var(--L); transform: translate(-50%, -50%) scale(.3); opacity: 0; }
.vr-logo .med { position: absolute; inset: -9%; border-radius: 50%; background: radial-gradient(circle at 35% 28%, #ffffff 0%, #fffaf0 55%, #ffe8c2 100%);
  box-shadow: 0 0 0 2px rgba(255,214,140,.95), 0 0 0 7px rgba(255,214,140,.25), 0 16px 44px rgba(120,50,0,.35), 0 0 80px 10px rgba(255,200,120,.45); }
.vr-logo img { position: relative; width: 100%; height: 100%; display: block; filter: drop-shadow(0 6px 12px rgba(20,60,160,.25)); }
#n360-welcome.vr-logo-on .vr-logo { animation: vr-logo 1s cubic-bezier(.2,1.3,.3,1) both; }
@keyframes vr-logo { 0% { opacity: 0; transform: translate(-50%, -50%) scale(.3) rotate(-40deg); } 55% { opacity: 1; } 100% { opacity: 1; transform: translate(-50%, -50%) scale(1) rotate(0); } }
.vr-aro { position: absolute; left: 50%; top: 50%; width: var(--D); height: var(--D); margin: calc(var(--D) / -2) 0 0 calc(var(--D) / -2); border-radius: 50%; border: 3px solid rgba(255,240,200,.95); opacity: 0; pointer-events: none; }
#n360-welcome.vr-logo-on .vr-aro { animation: vr-aro 1.3s cubic-bezier(.15,.7,.25,1) both; }
#n360-welcome.vr-logo-on .vr-aro.b { animation-delay: .2s; border-color: rgba(255,150,100,.75); }
@keyframes vr-aro { 0% { opacity: .95; transform: scale(.2); } 100% { opacity: 0; transform: scale(2.6); } }
/* textos */
.vr-lower { position: absolute; left: 0; right: 0; top: calc(var(--HZ) + 3.2vh); text-align: center; padding: 0 16px; }
.vr-name { margin: 0; font-weight: 800; letter-spacing: -.01em; font-size: clamp(18px, 3.4vh, 26px); line-height: 1.1; color: rgba(255,255,255,.95); opacity: 0; transform: translateY(8px); transition: opacity .6s ease, transform .6s ease; text-shadow: 0 2px 14px rgba(0,30,60,.5); }
.vr-name .n { color: var(--oro); }
#n360-welcome.vr-nombre .vr-name { opacity: 1; transform: none; }
.vr-titulo { display: flex; align-items: baseline; justify-content: center; gap: .18em; margin: .35vh 0 0; line-height: 1; white-space: nowrap; }
.vr-feliz { font-family: 'Great Vibes', 'Snell Roundhand', 'Brush Script MT', cursive; font-size: clamp(40px, min(9.5vh, 15vw), 92px); line-height: 1.15; padding: 0 .08em;
  color: #fff6e2; text-shadow: 0 4px 18px rgba(255,170,90,.55); clip-path: inset(-25% 100% -25% 0); }
#n360-welcome.vr-feliz-on .vr-feliz { clip-path: inset(-25% -4% -25% 0); transition: clip-path 1s cubic-bezier(.3,.6,.2,1); }
.vr-anio { position: relative; display: inline-flex; font: 800 clamp(44px, min(10.5vh, 17vw), 104px)/1 'Sora', 'Inter', system-ui, sans-serif; letter-spacing: -.02em; }
.vr-anio b { display: inline-block; font-weight: 800; opacity: 0; transform: translateY(.45em);
  background: linear-gradient(180deg, #fff3c9 0%, #ffd27a 38%, #ff9f45 70%, #ff6f5b 100%); -webkit-background-clip: text; background-clip: text; color: transparent; -webkit-text-fill-color: transparent;
  filter: drop-shadow(0 6px 18px rgba(255,120,70,.35)); }
#n360-welcome.vr-anio-on .vr-anio b { animation: vr-dig .7s cubic-bezier(.2,.9,.25,1) both; animation-delay: var(--d); }
@keyframes vr-dig { 0% { opacity: 0; transform: translateY(.45em); } 100% { opacity: 1; transform: none; } }
.vr-anio i { position: absolute; top: -10%; bottom: -10%; left: -30%; width: 22%; background: linear-gradient(100deg, transparent, rgba(255,255,255,.85), transparent); transform: skewX(-18deg); opacity: 0; mix-blend-mode: overlay; pointer-events: none; }
#n360-welcome.vr-brillo .vr-anio i { animation: vr-barre 1.1s ease-in-out both; }
@keyframes vr-barre { 0% { left: -30%; opacity: 0; } 20% { opacity: 1; } 100% { left: 120%; opacity: 0; } }
.vr-say { position: relative; height: 30px; margin-top: 1.4vh; }
.vr-say p { position: absolute; left: 0; right: 0; margin: 0; font-size: clamp(15px, 2.5vh, 20px); font-weight: 600; letter-spacing: .02em; color: rgba(235,245,255,.95); opacity: 0; transform: translateY(8px); transition: opacity .45s ease, transform .45s ease; text-shadow: 0 2px 12px rgba(0,30,60,.5); }
.vr-say p.in { opacity: 1; transform: none; } .vr-say p.out { opacity: 0; transform: translateY(-8px); }
.vr-say p.fin { color: var(--oro); font-weight: 800; }
.vr-greet { margin: 1.1vh 0 0; min-height: 18px; font-size: clamp(12px, 1.9vh, 15px); color: rgba(210,232,250,.85); opacity: 0; transition: opacity .6s ease; }
.vr-greet.on { opacity: 1; }
.vr-bar { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgba(255,255,255,.1); z-index: 3; }
.vr-fill { height: 100%; width: 0; background: linear-gradient(90deg, #35b6d8, #ffd27a, #ff7a59); transition: width .2s linear; }
.vr-skip { position: absolute; top: 14px; right: 18px; z-index: 5; background: rgba(6,30,60,.28); color: #fff; border: 1px solid rgba(255,255,255,.35); border-radius: 999px; padding: 7px 16px; font: 600 13px/1 inherit; cursor: pointer; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.vr-skip:hover { background: rgba(6,30,60,.45); } .vr-skip:focus-visible { outline: 2px solid var(--oro); outline-offset: 2px; }
@media (max-width: 560px) { .vr-skip { right: 12px; top: 10px; } }
@media (max-height: 520px) {
  #n360-welcome.vr { --L: min(26vh, 120px); --Y: 29vh; }
  .vr-name { font-size: clamp(15px, 5vh, 20px); } .vr-feliz { font-size: clamp(30px, 11vh, 56px); } .vr-anio { font-size: clamp(32px, 12vh, 62px); }
  .vr-say { height: 22px; margin-top: 0; } .vr-say p { font-size: 14px; } .vr-greet { font-size: 11px; min-height: 13px; }
  .vr-olas { height: 12vh; }
}
#n360-welcome.vr-quieto, #n360-welcome.vr-quieto * { transition: none !important; animation: none !important; }
#n360-welcome.vr-quieto .vr-anio b { opacity: 1; transform: none; }
`;
    document.head.appendChild(style);

    /* ---- Palmera: hojas que salen de una corona fuera de pantalla ---- */
    function hoja(ang, largo, caida) {   // una hoja de palma: nervio curvo + foliolos
      var a = ang * Math.PI / 180, x0 = 0, y0 = 0;
      var x2 = Math.cos(a) * largo, y2 = Math.sin(a) * largo;
      var cxp = Math.cos(a) * largo * .55 - Math.sin(a) * caida, cyp = Math.sin(a) * largo * .55 + Math.cos(a) * caida;
      var d = 'M0 0 Q' + cxp.toFixed(1) + ' ' + cyp.toFixed(1) + ' ' + x2.toFixed(1) + ' ' + y2.toFixed(1);
      var hojitas = '', n = 22;
      for (var k = 2; k < n; k++) {
        var t = k / n, mt = 1 - t;
        var px = mt * mt * x0 + 2 * mt * t * cxp + t * t * x2, py = mt * mt * y0 + 2 * mt * t * cyp + t * t * y2;
        var tx = 2 * mt * (cxp - x0) + 2 * t * (x2 - cxp), ty = 2 * mt * (cyp - y0) + 2 * t * (y2 - cyp), tl = Math.hypot(tx, ty) || 1;
        tx /= tl; ty /= tl;
        var L = largo * .34 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 4;
        for (var s = -1; s <= 1; s += 2) {
          var rot = s * 0.95, dx = tx * Math.cos(rot) - ty * Math.sin(rot), dy = tx * Math.sin(rot) + ty * Math.cos(rot);
          dy += .55;   // los foliolos caen
          var dl = Math.hypot(dx, dy); dx /= dl; dy /= dl;
          hojitas += 'M' + px.toFixed(1) + ' ' + py.toFixed(1) + ' l' + (dx * L).toFixed(1) + ' ' + (dy * L).toFixed(1);
        }
      }
      return '<path d="' + d + '" stroke-width="3.2"/><path d="' + hojitas + '" stroke-width="2.4"/>';
    }
    var PALMA = '<svg viewBox="0 0 300 300" aria-hidden="true"><g fill="none" stroke="#042238" stroke-linecap="round" stroke-opacity=".78">' +
      hoja(8, 260, 60) + hoja(28, 250, 58) + hoja(50, 235, 52) + hoja(72, 215, 44) + hoja(-8, 210, 66) + '</g></svg>';

    /* ---- Olas: tres capas (cada SVG mide 2 pantallas para el bucle) ---- */
    function ola(cls, color, amp) {
      var d = 'M0 40', w = 200;
      for (var k = 0; k <= 8; k++) d += ' Q' + (k * 25 + 12.5) + ' ' + (40 + (k % 2 ? -amp : amp)) + ' ' + ((k + 1) * 25) + ' 40';
      return '<svg class="' + cls + '" viewBox="0 0 ' + w + ' 100" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + ' L' + (w + 25) + ' 100 L0 100 Z" fill="' + color + '"/></svg>';
    }
    var digitos = String(ANIO).split('').map(function (c, k) { return '<b style="--d:' + (k * 120) + 'ms">' + c + '</b>'; }).join('');
    var letras = 'Negocio'.split('').map(function (c) { return '<span>' + c + '</span>'; }).join('') + '<span class="n">360</span>';
    var cont = document.createElement('div');
    cont.innerHTML =
      '<div id="n360-welcome" class="vr" role="dialog" aria-modal="true" aria-label="Feliz ' + ANIO + ' desde Negocio360">' +
        '<div class="vr-alba"></div><div class="vr-halo"></div>' +
        '<div class="vr-mar"></div><div class="vr-hz"></div>' +
        '<canvas class="vr-cv" aria-hidden="true"></canvas>' +
        '<div class="vr-olas" aria-hidden="true">' + ola('o2', '#0b5f8f', 9) + ola('o1', '#137fb0', 12) + ola('o3', '#0a3f63', 8) + '</div>' +
        '<div class="vr-palma iz" aria-hidden="true">' + PALMA + '</div><div class="vr-palma de" aria-hidden="true">' + PALMA + '</div>' +
        '<div class="vr-stage" aria-hidden="true">' +
          '<div class="vr-solbox"><div class="in"><div class="vr-rayos"></div><div class="vr-sun"></div></div></div>' +
          '<div class="vr-aro"></div><div class="vr-aro b"></div>' +
          '<div class="vr-logo"><div class="med"></div><img src="' + LOGO + '" alt=""></div>' +
        '</div>' +
        '<div class="vr-lower">' +
          '<h1 class="vr-name" aria-label="Negocio360">' + letras + '</h1>' +
          '<div class="vr-titulo" aria-label="Feliz ' + ANIO + '"><span class="vr-feliz" aria-hidden="true">Feliz</span><span class="vr-anio" aria-hidden="true">' + digitos + '<i></i></span></div>' +
          '<div class="vr-say" aria-hidden="true"><p>Controla tu negocio</p><p>Vende más</p><p class="fin">Gana más</p></div>' +
          '<p class="vr-greet" id="vrGreet"></p>' +
        '</div>' +
        '<div class="vr-bar"><div class="vr-fill" id="vrFill"></div></div>' +
        '<button type="button" class="vr-skip" id="vrSkip">Saltar</button>' +
      '</div>';
    var el = cont.firstElementChild;
    document.body.appendChild(el);

    /* ---------- Control ---------- */
    var $ = function (s) { return el.querySelector(s); };
    var timers = [], raf = 0, cerrada = false, t0 = 0, tUlt = 0;
    var cv = $('.vr-cv'), ctx = cv.getContext('2d'), fillEl = $('#vrFill'), greet = $('#vrGreet');
    var frases = Array.prototype.slice.call(el.querySelectorAll('.vr-say p'));
    var imgs = el.querySelectorAll('img');
    for (var ii = 0; ii < imgs.length; ii++) imgs[ii].onerror = function () { this.style.visibility = 'hidden'; };
    function agenda(ms, fn) { timers.push(setTimeout(function () { if (!cerrada) { try { fn(); } catch (e) { /* un paso no rompe el resto */ } } }, ms)); }
    function mostrarFrase(k) {
      var habia = false;
      frases.forEach(function (p, j) { if (j !== k && p.classList.contains('in')) { p.classList.remove('in'); p.classList.add('out'); habia = true; } });
      timers.push(setTimeout(function () { if (!cerrada) { frases[k].classList.remove('out'); frases[k].classList.add('in'); } }, habia ? 360 : 0));
    }
    (function () {
      var h = hoy.getHours();
      greet.textContent = (h < 12 ? 'Buenos días' : (h < 19 ? 'Buenas tardes' : 'Buenas noches')) + ' · ¡Que ' + ANIO + ' sea tu mejor año!';
    })();

    function quitar() {
      try { window.removeEventListener('resize', ajusta); } catch (_) {}
      if (el.parentNode) el.parentNode.removeChild(el);
      var s = document.getElementById('n360-welcome-style'); if (s && s.parentNode) s.parentNode.removeChild(s);
    }
    function cerrar(rapido) {
      if (cerrada) return;
      cerrada = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf);
      document.removeEventListener('keydown', alTeclado);
      el.classList.add('vr-exit'); setTimeout(quitar, rapido ? 600 : 1000);
    }
    function alTeclado(ev) { if (ev.key === 'Escape') cerrar(true); }
    $('#vrSkip').addEventListener('click', function () { cerrar(true); });
    document.addEventListener('keydown', alTeclado);
    setTimeout(function () { if (!cerrada) { cerrada = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf); document.removeEventListener('keydown', alTeclado); quitar(); } }, T.seguridad);

    if (REDUCIDO) {
      el.classList.add('vr-on', 'vr-quieto', 'vr-cielo', 'vr-sol', 'vr-rayos-on', 'vr-logo-on', 'vr-nombre', 'vr-feliz-on', 'vr-anio-on');
      frases[2].classList.add('in'); greet.classList.add('on'); fillEl.style.width = '100%';
      var lg = $('.vr-logo'); lg.style.opacity = 1; lg.style.transform = 'translate(-50%,-50%)';
      setTimeout(function () { cerrar(true); }, 1800);
      return;
    }

    /* ---------- Canvas: destellos en el agua, luz flotante, gaviotas y chispas ---------- */
    var W = 0, H = 0, dpr = 1, HZ = 0, SX = 0, brillos = [], luces = [], aves = [], chispas = [], movil = false;
    function ajusta() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = el.clientWidth || window.innerWidth; H = el.clientHeight || window.innerHeight; movil = W < 640;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var hz = $('.vr-hz'); HZ = hz ? hz.getBoundingClientRect().top : H * .55; SX = W / 2;
      brillos = []; var n = movil ? 90 : 160, k;
      for (k = 0; k < n; k++) {
        var prof = Math.pow(Math.random(), 1.6);                    // mas juntos cerca del horizonte
        var y = HZ + 3 + prof * (H - HZ) * .95, ancho = 8 + prof * Math.min(W * .34, 260);
        brillos.push({ x: SX + (Math.random() - .5) * 2 * ancho, y: y, l: 3 + prof * 22, f: Math.random() * 6.28, v: 1 + Math.random() * 2.2, a: .35 + Math.random() * .6 });
      }
      luces = []; var nl = movil ? 14 : 26;
      for (k = 0; k < nl; k++) luces.push({ x: Math.random() * W, y: Math.random() * HZ, r: 1.5 + Math.random() * 4, vy: .12 + Math.random() * .3, vx: (Math.random() - .5) * .15, f: Math.random() * 6.28 });
      aves = [{ x: -W * .1, y: HZ * .34, v: W / 700, s: 1, f: 0 }, { x: -W * .2, y: HZ * .42, v: W / 800, s: .8, f: 1.6 }, { x: -W * .16, y: HZ * .28, v: W / 760, s: .65, f: 3.1 }];
    }
    window.addEventListener('resize', ajusta); ajusta();
    function chisporroteo() {
      var st = $('.vr-stage').getBoundingClientRect(), cx = st.left + st.width / 2, cy = st.top + st.height / 2, n = movil ? 46 : 80;
      var pal = ['#fff3c9', '#ffd27a', '#ffb347', '#ffffff', '#ff8a5b'];
      for (var k = 0; k < n; k++) {
        var a = k / n * 6.2832 + Math.random() * .25, v = (movil ? 3.2 : 4.4) * (.5 + Math.random() * .8);
        chispas.push({ x: cx, y: cy, px: cx, py: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vida: 0, max: 50 + Math.random() * 30, col: pal[(Math.random() * pal.length) | 0], tam: 1.3 + Math.random() * 1.6 });
      }
    }
    function cuadro(now) {
      raf = requestAnimationFrame(cuadro);
      var dt = Math.min(2.2, (now - (tUlt || now)) / 16.67); tUlt = now;
      var t = now - t0, k, sol = Math.min(1, Math.max(0, (t - T.sol) / 1600));
      ctx.clearRect(0, 0, W, H);
      // luz flotante (polvo dorado en el aire)
      ctx.globalCompositeOperation = 'lighter';
      for (k = 0; k < luces.length; k++) {
        var L = luces[k]; L.y -= L.vy * dt; L.x += L.vx * dt; if (L.y < -10) { L.y = HZ; L.x = Math.random() * W; }
        var al = (.18 + .22 * Math.abs(Math.sin(L.f + t * .0012))) * sol, g = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r * 3);
        g.addColorStop(0, 'rgba(255,226,170,' + al.toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,200,120,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(L.x, L.y, L.r * 3, 0, 6.2832); ctx.fill();
      }
      // camino de sol sobre el mar
      ctx.lineCap = 'round';
      for (k = 0; k < brillos.length; k++) {
        var b = brillos[k], a = b.a * (.25 + .75 * Math.max(0, Math.sin(b.f + t * .0025 * b.v))) * sol;
        if (a < .03) continue;
        ctx.strokeStyle = 'rgba(255,236,196,' + a.toFixed(3) + ')'; ctx.lineWidth = 1.2 + (b.y - HZ) / (H - HZ) * 1.8;
        ctx.beginPath(); ctx.moveTo(b.x - b.l / 2, b.y); ctx.lineTo(b.x + b.l / 2, b.y); ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
      // gaviotas a lo lejos
      ctx.strokeStyle = 'rgba(12,40,70,.55)'; ctx.lineWidth = 1.6;
      for (k = 0; k < aves.length; k++) {
        var v = aves[k]; v.x += v.v * dt; v.f += .16 * dt; if (v.x > W * 1.1) v.x = -W * .1;
        var e = 9 * v.s * (movil ? .8 : 1), al2 = Math.sin(v.f) * 4 * v.s;
        ctx.beginPath(); ctx.moveTo(v.x - e, v.y - al2); ctx.quadraticCurveTo(v.x - e * .45, v.y - e * .45 - al2 * .3, v.x, v.y); ctx.quadraticCurveTo(v.x + e * .45, v.y - e * .45 - al2 * .3, v.x + e, v.y - al2); ctx.stroke();
      }
      // chispas del logo
      ctx.globalCompositeOperation = 'lighter';
      for (k = chispas.length - 1; k >= 0; k--) {
        var p = chispas[k]; p.vida += dt; if (p.vida >= p.max) { chispas.splice(k, 1); continue; }
        var f = 1 - p.vida / p.max; p.px = p.x; p.py = p.y; p.vx *= Math.pow(.975, dt); p.vy = p.vy * Math.pow(.975, dt) + .03 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.strokeStyle = p.col; ctx.globalAlpha = Math.max(0, f); ctx.lineWidth = p.tam;
        ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      fillEl.style.width = Math.min(100, t / T.salir * 100).toFixed(1) + '%';
    }

    t0 = performance.now(); raf = requestAnimationFrame(cuadro);
    requestAnimationFrame(function () { el.classList.add('vr-on'); });
    agenda(T.cielo, function () { el.classList.add('vr-cielo'); });
    agenda(T.sol, function () { el.classList.add('vr-sol'); });
    agenda(T.rayos, function () { el.classList.add('vr-rayos-on'); });
    agenda(T.logo, function () { el.classList.add('vr-logo-on'); chisporroteo(); });
    agenda(T.nombre, function () { el.classList.add('vr-nombre'); });
    agenda(T.feliz, function () { el.classList.add('vr-feliz-on'); });
    agenda(T.anio, function () { el.classList.add('vr-anio-on'); });
    agenda(T.brillo, function () { el.classList.add('vr-brillo'); });
    agenda(T.fraseA, function () { mostrarFrase(0); });
    agenda(T.fraseB, function () { mostrarFrase(1); });
    agenda(T.fraseC, function () { mostrarFrase(2); });
    agenda(T.saludo, function () { greet.classList.add('on'); });
    agenda(T.salir, function () { cerrar(false); });
  }

  /* ============================================================
     TEMPORADA NAVIDEÑA (3 nov – 6 ene): "Corona de Negocio360"
     Escena clara y elegante (~7.9 s) donde el LOGO es el protagonista.
     MISMAS reglas que las demas: solo en pantallas de entrada, una vez
     por sesion y por usuario, boton "Saltar", tecla Esc, cierre de
     seguridad a los 10 s, respeta "reducir animaciones" y, si algo
     falla, se quita sola sin tocar el sistema. No guarda nada ni
     llama al servidor.
     GUION:
       0.0 s  Fondo blanco-hielo con nieve, copos de cristal y luces
              suaves; paisaje nevado con pinos. Los focos de la
              guirnalda de arriba se encienden del centro hacia afuera.
       0.45 s Las 4 piezas del logo llegan girando y encajan (1.4 s):
              onda dorada y chispas.
       1.5 s  Se dibuja el aro dorado; 1.85 s crece la corona de pino.
       2.3 s  Destello que barre el logo.
       2.7 s  "Negocio360"; 3.0 s bayas, esferitas y lazo rojo.
       3.2 s  "¡Feliz Navidad!" escrito a mano.
       3.9 s  "Controla tu negocio" -> "Vende mas" -> "Gana mas".
       7.9 s  Cierre suave que revela el sistema.
     Del 1 al 6 de enero dice "¡Feliz Año Nuevo!".
     Prueba en cualquier fecha: agregar ?bienvenida=navidad a la URL.
     ============================================================ */
  function esNavidad() {
    try {
      var q = (location.search || '').toLowerCase();
      if (q.indexOf('bienvenida=navidad') !== -1) return true;
      if (/bienvenida=(normal|halloween|dial|verano)/.test(q)) return false;
      var d = new Date(), m = d.getMonth(), dia = d.getDate();
      return (m === 10 && dia >= 3) || m === 11 || (m === 0 && dia <= 6);
    } catch (_) { return false; }
  }

  function escenaNavidad(REDUCIDO) {
    var T = { luces: 200, piezas: 450, lock: 1400, aro: 1500, corona: 1850, bayas: 2850, lazo: 3000, brillo: 2300,
              nombre: 2700, titulo: 3200, fraseA: 3900, fraseB: 4700, fraseC: 5500, saludo: 5900, salir: 7900, seguridad: 10000 };
    var LOGO = 'negocio360-isotipo.png';

    try {   // letra manuscrita (si no carga, queda una cursiva del sistema)
      if (!document.getElementById('n360-nv-font')) {
        var lf = document.createElement('link'); lf.id = 'n360-nv-font'; lf.rel = 'stylesheet';
        lf.href = 'https://fonts.googleapis.com/css2?family=Great+Vibes&display=swap'; document.head.appendChild(lf);
      }
    } catch (_) { /* sin letra especial */ }

    var hoy = new Date(), ENERO = hoy.getMonth() === 0;
    var TITULO = ENERO ? '¡Feliz Año Nuevo!' : '¡Feliz Navidad!';

    function rnd(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    var R = rnd(1225);

    /* ---- Corona navideña (SVG) alrededor del logo: hojas, bayas, esferitas y lazo ---- */
    function corona() {
      var s = '<svg class="nv-cor" viewBox="0 0 200 200" aria-hidden="true">' +
        '<defs><linearGradient id="nvOro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3d38a"/><stop offset=".5" stop-color="#c99a3b"/><stop offset="1" stop-color="#e9c171"/></linearGradient>' +
        '<radialGradient id="nvBaya" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#ff6b78"/><stop offset=".55" stop-color="#d0283a"/><stop offset="1" stop-color="#8e1424"/></radialGradient>' +
        '<radialGradient id="nvBola" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#fff3cf"/><stop offset=".5" stop-color="#e2b65a"/><stop offset="1" stop-color="#a87a22"/></radialGradient></defs>' +
        '<circle class="nv-aro2" cx="100" cy="100" r="75"/><circle class="nv-aro" cx="100" cy="100" r="71"/>';
      var VERDES = ['#1d6b44', '#2a8455', '#145236', '#3a9a63'], N = 64, i, th, x, y, d, rr, dx, dy, ang;
      for (i = 0; i < N; i++) {
        th = i / N * Math.PI * 2;                                   // 0 = abajo; crece por ambos lados hacia arriba
        rr = 85 + (i % 2 ? 4.5 : -4.5) + (R() - .5) * 2;
        x = 100 + rr * Math.sin(th); y = 100 + rr * Math.cos(th);
        d = Math.min(th, Math.PI * 2 - th) / Math.PI;
        if (th < Math.PI) { dx = Math.cos(th); dy = -Math.sin(th); } else { dx = -Math.cos(th); dy = Math.sin(th); }
        ang = Math.atan2(dy, dx) * 180 / Math.PI + (i % 2 ? 32 : -32) + (R() - .5) * 14;
        var L = 15 + R() * 4;
        s += '<g transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + ang.toFixed(1) + ')"><path class="nv-hoja" style="--d:' + (d * 1.05).toFixed(2) + 's" fill="' + VERDES[i % 4] + '" d="M0 0 C' + (L * .3).toFixed(1) + ' -4.2 ' + (L * .75).toFixed(1) + ' -3.6 ' + L.toFixed(1) + ' 0 C' + (L * .75).toFixed(1) + ' 3.6 ' + (L * .3).toFixed(1) + ' 4.2 0 0Z"/>' +
             '<path class="nv-hoja" style="--d:' + (d * 1.05).toFixed(2) + 's" fill="none" stroke="rgba(255,255,255,.28)" stroke-width=".7" d="M1 0 L' + (L - 2).toFixed(1) + ' 0"/></g>';
      }
      var SPOTS = [40, 75, 110, 145, 180, 215, 250, 285, 320];   // grados desde abajo (sin tapar el lazo)
      SPOTS.forEach(function (g, k) {
        var t2 = g * Math.PI / 180, cx = 100 + 88 * Math.sin(t2), cy = 100 + 88 * Math.cos(t2), dd = (Math.min(t2, Math.PI * 2 - t2) / Math.PI * .5).toFixed(2);
        if (k % 3 === 1) {
          s += '<circle class="nv-baya" style="--d:' + dd + 's" cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="5" fill="url(#nvBola)"/>';
        } else {
          [[0, -2.6], [-2.6, 2], [2.8, 1.8]].forEach(function (o) {
            s += '<circle class="nv-baya" style="--d:' + dd + 's" cx="' + (cx + o[0]).toFixed(1) + '" cy="' + (cy + o[1]).toFixed(1) + '" r="3.1" fill="url(#nvBaya)"/>';
          });
        }
      });
      s += '<g class="nv-lazo"><path fill="#b81d2c" d="M100 184 C88 172 74 172 76 182 C78 192 92 190 100 184Z"/><path fill="#b81d2c" d="M100 184 C112 172 126 172 124 182 C122 192 108 190 100 184Z"/>' +
        '<path fill="#9b1522" d="M98 185 L88 199 L93 198 L95 202 L100 187Z"/><path fill="#9b1522" d="M102 185 L112 199 L107 198 L105 202 L100 187Z"/>' +
        '<path fill="rgba(255,255,255,.3)" d="M80 178 C84 175 90 176 95 181 C89 179 84 178 80 178Z"/><rect x="96" y="180" width="8" height="8" rx="2.5" fill="#d32b3c"/></g>';
      return s + '</svg>';
    }

    var style = document.createElement('style');
    style.id = 'n360-welcome-style';
    style.textContent = `
#n360-welcome.nv { --L: min(320px, 50vmin, 40vh); --Y: 39vh; --navy: #0b1f4d; --blue: #1f6bff; --red: #b81d2c; --gold: #c99a3b; --ease: cubic-bezier(.16,1,.3,1);
  position: fixed; inset: 0; z-index: 100000; overflow: hidden; color: var(--navy);
  background: radial-gradient(ellipse 70% 60% at 50% 38%, #ffffff 0%, #f4f8ff 45%, #e3edfa 100%);
  font-family: "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  opacity: 0; transition: opacity .6s ease; -webkit-tap-highlight-color: transparent; }
#n360-welcome.nv.nv-on { opacity: 1; }
#n360-welcome.nv.nv-exit { opacity: 0; transform: scale(1.04); filter: blur(5px); pointer-events: none; transition: opacity .9s ease, transform 1s ease, filter .9s ease; }
.nv-cv { position: absolute; inset: 0; width: 100%; height: 100%; display: block; z-index: 1; pointer-events: none; }

/* Guirnalda de focos arriba */
.nv-guir { position: absolute; left: 0; top: 0; width: 100%; height: 13vh; min-height: 70px; z-index: 2; overflow: visible; pointer-events: none; }
.nv-guir .cable { fill: none; stroke: #1f5a3c; stroke-width: 2.2; stroke-linecap: round; }
.nv-guir .cable2 { fill: none; stroke: #2f7d52; stroke-width: 1; stroke-dasharray: 3 4; opacity: .7; }
.nv-foco .halo { opacity: 0; transition: opacity .5s ease; }
.nv-foco .vid { fill: #d7deea; transition: fill .35s ease; }
.nv-foco.on .halo { opacity: .55; animation: nv-titila 2.6s ease-in-out infinite; animation-delay: var(--t, 0s); }
.nv-foco.on .vid { fill: var(--c); }

/* Paisaje nevado abajo */
.nv-pais { position: absolute; left: 0; right: 0; bottom: 0; height: 17vh; min-height: 70px; z-index: 2; pointer-events: none; opacity: 0; transform: translateY(20px); transition: opacity 1.2s ease, transform 1.6s var(--ease); }
#n360-welcome.nv-on .nv-pais { opacity: 1; transform: none; }
.nv-pais svg { width: 100%; height: 100%; display: block; overflow: visible; }

/* Emblema: corona + logo */
.nv-emb { position: absolute; z-index: 3; left: 50%; top: var(--Y); width: var(--L); height: var(--L); transform: translate(-50%, -50%); }
.nv-flota { position: absolute; inset: 0; }
#n360-welcome.nv-lock .nv-flota { animation: nv-flota 5s ease-in-out .6s infinite; }
.nv-rayos { position: absolute; inset: -42%; border-radius: 50%; opacity: 0; transition: opacity 1.6s ease;
  background: repeating-conic-gradient(from 0deg, rgba(201,154,59,0) 0deg 7deg, rgba(201,154,59,.13) 10deg, rgba(201,154,59,0) 13deg 22deg);
  -webkit-mask: radial-gradient(circle, #000 22%, transparent 70%); mask: radial-gradient(circle, #000 22%, transparent 70%); animation: nv-gira 30s linear infinite; }
.nv-luz { position: absolute; inset: -20%; border-radius: 50%; background: radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(255,255,255,.75) 38%, rgba(255,246,225,.0) 70%); opacity: 0; transition: opacity 1.2s ease; }
#n360-welcome.nv-lock .nv-rayos, #n360-welcome.nv-lock .nv-luz { opacity: 1; }
.nv-cor { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; filter: drop-shadow(0 6px 10px rgba(11,31,77,.14)); }
.nv-aro { fill: none; stroke: url(#nvOro); stroke-width: 1.8; stroke-linecap: round; stroke-dasharray: 446.2; stroke-dashoffset: 446.2; transform: rotate(90deg); transform-origin: 100px 100px; transition: stroke-dashoffset 1.1s cubic-bezier(.65,0,.35,1); }
.nv-aro2 { fill: none; stroke: #c99a3b; stroke-width: .6; stroke-dasharray: 1.2 4; opacity: 0; transition: opacity 1s ease .6s; }
#n360-welcome.nv-aro-on .nv-aro { stroke-dashoffset: 0; }
#n360-welcome.nv-aro-on .nv-aro2 { opacity: .55; }
.nv-hoja { transform-box: fill-box; transform-origin: center; transform: scale(0) rotate(-40deg); opacity: 0; transition: transform .55s cubic-bezier(.34,1.56,.64,1), opacity .3s ease; transition-delay: var(--d); }
#n360-welcome.nv-cor-on .nv-hoja { transform: none; opacity: 1; }
.nv-baya { transform-box: fill-box; transform-origin: center; transform: scale(0); transition: transform .45s cubic-bezier(.34,1.8,.64,1); transition-delay: var(--d); }
#n360-welcome.nv-bayas .nv-baya { transform: none; }
.nv-lazo { transform-box: fill-box; transform-origin: 50% 20%; transform: scale(0) rotate(-20deg); transition: transform .7s cubic-bezier(.34,1.7,.64,1); }
#n360-welcome.nv-lazo-on .nv-lazo { transform: none; }

/* Logo armado por piezas */
.nv-logo { position: absolute; left: 22%; top: 22%; width: 56%; height: 56%; }
.nv-pz, .nv-entero { position: absolute; inset: 0; }
.nv-pz img, .nv-entero img { width: 100%; height: 100%; display: block; object-fit: contain; }
.nv-pz { opacity: 0; filter: blur(8px); transition: transform .9s var(--ease), opacity .45s ease, filter .7s ease; }
.nv-pz.q0 { clip-path: inset(0 49.6% 49.6% 0); transform: translate(-38vw, -26vh) rotate(-140deg) scale(1.6); }
.nv-pz.q1 { clip-path: inset(0 0 49.6% 49.6%); transform: translate(38vw, -22vh) rotate(120deg) scale(1.6); }
.nv-pz.q2 { clip-path: inset(49.6% 49.6% 0 0); transform: translate(-34vw, 30vh) rotate(110deg) scale(1.6); }
.nv-pz.q3 { clip-path: inset(49.6% 0 0 49.6%); transform: translate(36vw, 28vh) rotate(-130deg) scale(1.6); }
.nv-pz.go { opacity: 1; transform: none; filter: none; }
.nv-entero { opacity: 0; filter: drop-shadow(0 10px 18px rgba(31,107,255,.28)); }
#n360-welcome.nv-lock .nv-entero { opacity: 1; animation: nv-pop .6s cubic-bezier(.34,1.56,.64,1) both; }
#n360-welcome.nv-lock .nv-pz { opacity: 0; transition: none; }
.nv-brillo { position: absolute; inset: 0; pointer-events: none;
  -webkit-mask: url(${LOGO}) center / contain no-repeat; mask: url(${LOGO}) center / contain no-repeat;
  background: linear-gradient(115deg, rgba(255,255,255,0) 38%, rgba(255,255,255,.95) 50%, rgba(255,255,255,0) 62%) no-repeat; background-size: 250% 100%; background-position: 130% 0; opacity: 0; }
#n360-welcome.nv-brilla .nv-brillo { opacity: 1; animation: nv-barre 1.2s ease both; }
.nv-onda { position: absolute; inset: 14%; border-radius: 50%; border: 2px solid rgba(201,154,59,.7); opacity: 0; pointer-events: none; }
#n360-welcome.nv-lock .nv-onda { animation: nv-onda 1.3s cubic-bezier(.2,.7,.3,1) both; }
#n360-welcome.nv-lock .nv-onda.b { animation-delay: .22s; border-color: rgba(31,107,255,.35); }
.nv-glint { position: absolute; width: 16px; height: 16px; margin: -8px 0 0 -8px; opacity: 0; transform: scale(0); }
.nv-glint svg { width: 100%; height: 100%; display: block; }
#n360-welcome.nv-glints .nv-glint { animation: nv-glint 2.4s ease-in-out infinite; animation-delay: var(--t); }

/* Textos */
.nv-lower { position: absolute; left: 0; right: 0; top: calc(var(--Y) + var(--L) / 2 + 2.6vh); z-index: 4; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 0 16px; pointer-events: none; }
.nv-name { margin: 0; font-size: clamp(34px, 6.4vmin, 66px); font-weight: 800; letter-spacing: -.035em; line-height: 1.05; display: flex; justify-content: center; color: var(--navy); }
.nv-l { display: inline-block; opacity: 0; transform: translateY(.45em); filter: blur(6px); transition: opacity .55s ease, transform .8s var(--ease), filter .55s ease; }
.nv-l.n { color: var(--blue); }
.nv-l.on { opacity: 1; transform: none; filter: none; }
.nv-title { font-family: "Great Vibes", "Brush Script MT", "Segoe Script", cursive; font-size: clamp(32px, 5.8vmin, 60px); line-height: 1.2; margin-top: .2vh; padding: 0 .35em;
  color: var(--red); clip-path: inset(0 100% 0 0); transition: clip-path 1.3s cubic-bezier(.65,0,.35,1); }
#n360-welcome.nv-tit .nv-title { clip-path: inset(0 0 0 0); }
.nv-say { position: relative; width: min(760px, 92vw); height: clamp(26px, 4.2vh, 42px); margin-top: .6vh; }
.nv-say p { position: absolute; left: 0; right: 0; top: 0; margin: 0; font-size: clamp(16px, 2.6vmin, 26px); font-weight: 700; letter-spacing: -.01em; color: #1b2c55;
  opacity: 0; transform: translateY(12px); filter: blur(5px); transition: opacity .5s ease, transform .6s var(--ease), filter .5s ease; }
.nv-say p.in { opacity: 1; transform: none; filter: none; }
.nv-say p.out { opacity: 0; transform: translateY(-10px); filter: blur(4px); }
.nv-say p.fin { color: var(--blue); }
.nv-greet { margin: .3vh 0 0; min-height: 20px; font-size: clamp(13px, 1.8vmin, 17px); font-weight: 600; color: #5b6b8f; opacity: 0; transform: translateY(8px); transition: opacity .7s ease, transform .7s ease; }
.nv-greet.on { opacity: 1; transform: none; }

/* Barra y Saltar */
.nv-foot { position: absolute; left: 0; right: 0; bottom: 0; z-index: 10; padding: 0 22px 14px; display: flex; align-items: center; gap: 12px; }
.nv-bar { flex: 1; height: 4px; border-radius: 4px; background: rgba(11,31,77,.08); overflow: hidden; }
.nv-fill { height: 100%; width: 0; border-radius: 4px; background: linear-gradient(90deg, #c62835, #c99a3b 50%, #1f7a4d); }
.nv-pct { font-size: 12px; font-weight: 700; color: #5b6b8f; font-variant-numeric: tabular-nums; min-width: 3.2ch; text-align: right; }
.nv-skip { position: absolute; top: max(calc(13vh + 8px), 78px); right: 20px; z-index: 11; padding: 8px 16px; border-radius: 999px; border: 1px solid rgba(11,31,77,.14);
  background: rgba(255,255,255,.75); color: var(--navy); font-size: 13px; font-weight: 600; line-height: 1; font-family: inherit; cursor: pointer; opacity: 0;
  box-shadow: 0 4px 14px rgba(11,31,77,.08); transition: opacity .6s ease .4s, background .2s ease; -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
#n360-welcome.nv-on .nv-skip { opacity: 1; }
.nv-skip:hover { background: #fff; }
.nv-skip:focus-visible { outline: 2px solid var(--blue); outline-offset: 3px; }

@keyframes nv-gira { to { transform: rotate(360deg); } }
@keyframes nv-titila { 0%, 100% { opacity: .55; } 50% { opacity: .2; } }
@keyframes nv-flota { 0%, 100% { transform: translateY(0) rotate(0deg); } 50% { transform: translateY(-6px) rotate(.6deg); } }
@keyframes nv-pop { 0% { transform: scale(1.08); } 100% { transform: scale(1); } }
@keyframes nv-barre { from { background-position: 130% 0; } to { background-position: -30% 0; } }
@keyframes nv-onda { 0% { opacity: .9; transform: scale(.85); } 100% { opacity: 0; transform: scale(1.9); } }
@keyframes nv-glint { 0%, 100% { opacity: 0; transform: scale(0) rotate(0deg); } 45% { opacity: 1; transform: scale(1) rotate(45deg); } 70% { opacity: 0; transform: scale(.2) rotate(90deg); } }

@media (max-width: 560px) { .nv-skip { right: 14px; } .nv-foot { padding: 0 16px 12px; } }
@media (max-height: 520px) {
  #n360-welcome.nv { --L: min(36vh, 150px); --Y: 37vh; }
  .nv-lower { top: calc(var(--Y) + var(--L) / 2 + 1.5vh); }
  .nv-name { font-size: clamp(24px, 8vh, 40px); } .nv-title { font-size: clamp(22px, 7.5vh, 38px); }
  .nv-say { height: 22px; margin-top: 0; } .nv-say p { font-size: 15px; } .nv-greet { font-size: 12px; min-height: 14px; }
  .nv-pais { height: 13vh; }
}
#n360-welcome.nv-quieto, #n360-welcome.nv-quieto * { transition: none !important; animation: none !important; }
#n360-welcome.nv-quieto .nv-glint { opacity: 0; }
`;
    document.head.appendChild(style);

    var GLINTS = [[8, 30, '0s'], [92, 22, '.5s'], [96, 70, '1.1s'], [4, 78, '1.6s'], [50, -4, '.8s'], [74, 96, '1.9s'], [24, 98, '1.3s']];
    var glintSvg = '<svg viewBox="0 0 20 20"><path fill="#d4a443" d="M10 0 C11 7 13 9 20 10 C13 11 11 13 10 20 C9 13 7 11 0 10 C7 9 9 7 10 0Z"/></svg>';
    var letras = 'Negocio'.split('').map(function (c) { return '<span class="nv-l">' + c + '</span>'; }).join('') +
                 '360'.split('').map(function (c) { return '<span class="nv-l n">' + c + '</span>'; }).join('');
    var PAIS = '<svg viewBox="0 0 1440 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' +
      '<path fill="#d6e3f4" d="M0 120 C180 70 330 90 470 110 C640 135 760 60 930 70 C1100 80 1240 120 1440 95 L1440 220 L0 220Z"/>' +
      [[90, 104, 1], [150, 92, .8], [205, 98, 1.1], [1080, 84, .9], [1140, 92, 1.2], [1205, 100, .85], [1320, 98, 1], [760, 74, .8], [820, 70, 1]].map(function (t) {
        var x = t[0], y = t[1], k = t[2];
        var P = function (dx, dy) { return (x + dx * k).toFixed(1) + ' ' + (y + dy * k).toFixed(1); };
        return '<path fill="#b4c8e4" d="M' + P(0, -60) + ' L' + P(9, -42) + ' L' + P(4, -42) + ' L' + P(14, -26) + ' L' + P(7, -26) + ' L' + P(19, -8) + ' L' + P(-19, -8) + ' L' + P(-7, -26) + ' L' + P(-14, -26) + ' L' + P(-4, -42) + ' L' + P(-9, -42) + 'Z"/>' +
               '<rect fill="#a6bcdc" x="' + (x - 2.5 * k).toFixed(1) + '" y="' + (y - 8 * k).toFixed(1) + '" width="' + (5 * k).toFixed(1) + '" height="' + (9 * k).toFixed(1) + '"/>';
      }).join('') +
      '<path fill="#e9f0fa" d="M0 150 C220 115 420 160 640 145 C860 130 1000 110 1200 130 C1320 142 1390 138 1440 132 L1440 220 L0 220Z"/>' +
      '<path fill="#fbfdff" d="M0 185 C260 160 520 190 760 178 C1000 166 1220 172 1440 168 L1440 220 L0 220Z"/></svg>';
    var cont = document.createElement('div');
    cont.innerHTML =
      '<div id="n360-welcome" class="nv" role="dialog" aria-modal="true" aria-label="Bienvenido a Negocio360">' +
        '<canvas class="nv-cv" aria-hidden="true"></canvas>' +
        '<div class="nv-pais">' + PAIS + '</div>' +
        '<svg class="nv-guir" aria-hidden="true"></svg>' +
        '<div class="nv-emb" aria-hidden="true"><div class="nv-flota">' +
          '<div class="nv-rayos"></div><div class="nv-luz"></div>' + corona() +
          '<div class="nv-logo"><div class="nv-onda"></div><div class="nv-onda b"></div>' +
            [0, 1, 2, 3].map(function (q) { return '<div class="nv-pz q' + q + '"><img src="' + LOGO + '" alt=""></div>'; }).join('') +
            '<div class="nv-entero"><img src="' + LOGO + '" alt=""></div><div class="nv-brillo"></div></div>' +
          GLINTS.map(function (g) { return '<div class="nv-glint" style="left:' + g[0] + '%;top:' + g[1] + '%;--t:' + g[2] + '">' + glintSvg + '</div>'; }).join('') +
        '</div></div>' +
        '<div class="nv-lower">' +
          '<h1 class="nv-name" aria-label="Negocio360">' + letras + '</h1>' +
          '<div class="nv-title" aria-hidden="true">' + TITULO + '</div>' +
          '<div class="nv-say" aria-hidden="true"><p>Controla tu negocio</p><p>Vende más</p><p class="fin">Gana más</p></div>' +
          '<p class="nv-greet" id="nvGreet"></p>' +
        '</div>' +
        '<div class="nv-foot"><div class="nv-bar"><div class="nv-fill" id="nvFill"></div></div><span class="nv-pct" id="nvPct">0%</span></div>' +
        '<button type="button" class="nv-skip" id="nvSkip">Saltar</button>' +
      '</div>';
    var el = cont.firstElementChild;
    document.body.appendChild(el);

    /* ---------- Control ---------- */
    var $ = function (s) { return el.querySelector(s); };
    var timers = [], raf = 0, cerrada = false, t0 = 0, tUlt = 0, tt = 0;
    var fillEl = $('#nvFill'), pctEl = $('#nvPct'), greet = $('#nvGreet'), guir = $('.nv-guir'), logoEl = $('.nv-logo');
    var frases = Array.prototype.slice.call(el.querySelectorAll('.nv-say p'));
    var piezas = Array.prototype.slice.call(el.querySelectorAll('.nv-pz'));
    var imgs = el.querySelectorAll('img');
    for (var ii = 0; ii < imgs.length; ii++) imgs[ii].onerror = function () { this.style.visibility = 'hidden'; };   // sin logo: no queda un icono roto
    function agenda(ms, fn) { timers.push(setTimeout(function () { if (!cerrada) { try { fn(); } catch (e) { /* un paso no rompe el resto */ } } }, ms)); }
    function mostrarFrase(i) {   // la anterior sale primero: nunca se montan
      var habia = false;
      frases.forEach(function (p, j) { if (j !== i && p.classList.contains('in')) { p.classList.remove('in'); p.classList.add('out'); habia = true; } });
      timers.push(setTimeout(function () { if (!cerrada) { frases[i].classList.remove('out'); frases[i].classList.add('in'); } }, habia ? 360 : 0));
    }
    (function () {
      var h = hoy.getHours(), m = hoy.getMonth(), d = hoy.getDate();
      var extra = ENERO ? '¡Próspero ' + hoy.getFullYear() + '!' : (m === 11 && d >= 26 ? '¡Próspero Año Nuevo!' : '¡Felices fiestas!');
      greet.textContent = (h < 12 ? 'Buenos días' : (h < 19 ? 'Buenas tardes' : 'Buenas noches')) + ' · ' + extra;
    })();

    function quitar() {
      try { window.removeEventListener('resize', alCambiar); } catch (_) {}
      if (el.parentNode) el.parentNode.removeChild(el);
      var s = document.getElementById('n360-welcome-style'); if (s && s.parentNode) s.parentNode.removeChild(s);
    }
    function cerrar(rapido) {
      if (cerrada) return;
      cerrada = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf);
      document.removeEventListener('keydown', alTeclado);
      el.classList.add('nv-exit'); setTimeout(quitar, rapido ? 600 : 1000);
    }
    function alTeclado(ev) { if (ev.key === 'Escape') cerrar(true); }
    $('#nvSkip').addEventListener('click', function () { cerrar(true); });
    document.addEventListener('keydown', alTeclado);
    setTimeout(function () { if (!cerrada) { cerrada = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf); document.removeEventListener('keydown', alTeclado); quitar(); } }, T.seguridad);   // cierre de seguridad

    /* ---------- Guirnalda de focos (se arma segun el ancho) ---------- */
    var focos = [], encendidos = false;
    function armaGuirnalda() {
      var W = el.clientWidth || window.innerWidth, Hh = guir.getBoundingClientRect().height || 90;
      var tramos = W > 900 ? 3 : 2, ancho = W / tramos, sag = Math.min(Hh * .55, 60), y0 = 4, s = '', i, k;
      var COL = ['#d0283a', '#e3b04b', '#1f8a55', '#2f6fe0', '#d0283a', '#e3b04b'];
      var n = Math.max(5, Math.min(11, Math.round(ancho / 62))), idx = 0;
      guir.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh);
      s += '<defs><filter id="nvDif" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="4"/></filter></defs>';
      for (k = 0; k < tramos; k++) {
        var x0 = k * ancho, x1 = x0 + ancho, cx = (x0 + x1) / 2;
        s += '<path class="cable" d="M' + x0 + ' ' + y0 + ' Q' + cx + ' ' + (y0 + 2 * sag) + ' ' + x1 + ' ' + y0 + '"/>';
        s += '<path class="cable2" d="M' + x0 + ' ' + (y0 + 2) + ' Q' + cx + ' ' + (y0 + 2 * sag + 2) + ' ' + x1 + ' ' + (y0 + 2) + '"/>';
        for (i = 1; i < n; i++) {
          var u = i / n, x = (1 - u) * (1 - u) * x0 + 2 * u * (1 - u) * cx + u * u * x1, y = y0 + 4 * u * (1 - u) * sag, c = COL[idx % COL.length];
          s += '<g class="nv-foco" data-x="' + x.toFixed(0) + '" style="--c:' + c + ';--t:' + ((idx % 5) * .45).toFixed(2) + 's" transform="translate(' + x.toFixed(1) + ' ' + (y + 2).toFixed(1) + ')">' +
               '<circle class="halo" cx="0" cy="9" r="11" fill="' + c + '" filter="url(#nvDif)"/>' +
               '<rect x="-2.6" y="0" width="5.2" height="4.2" rx="1" fill="#8f7a4a"/>' +
               '<ellipse class="vid" cx="0" cy="9.6" rx="3.9" ry="5.8"/>' +
               '<ellipse cx="-1.2" cy="7.6" rx="1" ry="1.9" fill="rgba(255,255,255,.65)"/></g>';
          idx++;
        }
      }
      for (k = 0; k <= tramos; k++) {   // moños rojos en los ganchos
        var bx = Math.min(W - 8, Math.max(8, k * ancho));
        s += '<g transform="translate(' + bx + ' ' + (y0 + 2) + ')"><path fill="#b81d2c" d="M0 0 C-6 -7 -14 -6 -13 0 C-12 6 -5 5 0 0Z M0 0 C6 -7 14 -6 13 0 C12 6 5 5 0 0Z"/>' +
             '<path fill="#9b1522" d="M-1 1 L-6 12 L-2 10 L0 13 L1 2Z M1 1 L6 12 L2 10 L0 13 L-1 2Z"/><circle r="2.6" fill="#d32b3c"/></g>';
      }
      guir.innerHTML = s;
      focos = Array.prototype.slice.call(guir.querySelectorAll('.nv-foco'));
      if (encendidos) focos.forEach(function (f) { f.classList.add('on'); });
    }
    function enciendeFocos(rapido) {
      var W = el.clientWidth || window.innerWidth;
      encendidos = true;
      focos.forEach(function (f) {
        var dist = Math.abs(Number(f.getAttribute('data-x')) - W / 2) / (W / 2);
        if (rapido) f.classList.add('on'); else agenda(T.luces + dist * 1100, function () { f.classList.add('on'); });
      });
    }

    /* ---------- Fondo (canvas): destellos suaves, copos de nieve y chispas doradas ---------- */
    var cv = $('canvas.nv-cv'), ctx = null, W = 0, H = 0, DPR = 1, dibujar = true;
    var BOKEH = [], COPOS = [], CRISTALES = [], CHISPAS = [];
    function medir() {
      W = el.clientWidth || window.innerWidth; H = el.clientHeight || window.innerHeight;
      DPR = Math.min(window.devicePixelRatio || 1, 1.5);
      cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR); ctx = cv.getContext('2d');
      if (!BOKEH.length) {
        var TB = ['255,214,140', '255,255,255', '190,214,250', '255,200,190', '210,236,220'];
        for (var i = 0; i < 22; i++) BOKEH.push({ x: R(), y: R(), r: 14 + R() * 46, a: .18 + R() * .25, c: TB[i % TB.length], f: R() * 6.28, v: .004 + R() * .008 });
        var n = Math.max(55, Math.min(120, Math.floor(W * H / 12000)));
        for (var k = 0; k < n; k++) COPOS.push({ x: R(), y: R(), r: .8 + R() * 2.2, v: .025 + R() * .045, f: R() * 6.28 });
        for (var j = 0; j < 12; j++) CRISTALES.push({ x: R(), y: R(), r: 6 + R() * 9, v: .02 + R() * .03, f: R() * 6.28, rot: R() * 6.28, vr: (R() - .5) * .6 });
      }
    }
    var cambiarT = 0;
    function alCambiar() { clearTimeout(cambiarT); cambiarT = setTimeout(function () { if (!cerrada) { try { medir(); armaGuirnalda(); } catch (_) {} } }, 120); }
    function cristal(x, y, r, rot, a) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = a;
      ctx.strokeStyle = '#9db8de'; ctx.lineWidth = Math.max(1, r * .12); ctx.lineCap = 'round'; ctx.beginPath();
      for (var i = 0; i < 6; i++) {
        var an = i * Math.PI / 3, cx = Math.cos(an), sy = Math.sin(an);
        ctx.moveTo(0, 0); ctx.lineTo(cx * r, sy * r);
        var m = r * .55, b = r * .28;
        ctx.moveTo(cx * m, sy * m); ctx.lineTo(cx * m + Math.cos(an + .7) * b, sy * m + Math.sin(an + .7) * b);
        ctx.moveTo(cx * m, sy * m); ctx.lineTo(cx * m + Math.cos(an - .7) * b, sy * m + Math.sin(an - .7) * b);
      }
      ctx.stroke(); ctx.restore();
    }
    function estallido() {
      var r = logoEl.getBoundingClientRect(), b = el.getBoundingClientRect(), cx = r.left - b.left + r.width / 2, cy = r.top - b.top + r.height / 2, k = Math.min(W, H) / 700;
      var C = ['#d4a443', '#e9c171', '#c99a3b', '#d0283a', '#1f8a55'];
      for (var i = 0; i < 56; i++) {
        var a = i / 56 * 6.2832 + R() * .1, sp = (130 + R() * 170) * k;
        CHISPAS.push({ x: cx + Math.cos(a) * r.width * .45, y: cy + Math.sin(a) * r.width * .45, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: .9 + R() * .7, c: C[i % 5], s: 1.4 + R() * 2 });
      }
    }
    function pinta(dt, quieto) {
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, H);
      var i, s, x, y, m = Math.min(W, H) / 800, fade = quieto ? 1 : Math.min(1, tt / 800);
      for (i = 0; i < BOKEH.length; i++) {
        s = BOKEH[i]; if (!quieto) s.y -= s.v * dt * .6; if (s.y < -.1) s.y = 1.1;
        x = s.x * W; y = s.y * H; var rr = s.r * Math.max(.7, m);
        var g = ctx.createRadialGradient(x, y, 0, x, y, rr);
        g.addColorStop(0, 'rgba(' + s.c + ',' + (s.a * fade * (.75 + .25 * Math.sin(tt * .0013 + s.f))).toFixed(3) + ')'); g.addColorStop(1, 'rgba(' + s.c + ',0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rr, 0, 6.2832); ctx.fill();
      }
      for (i = 0; i < COPOS.length; i++) {
        s = COPOS[i];
        if (!quieto) { s.y += s.v * dt * (.6 + s.r * .25); if (s.y > 1.02) { s.y = -.02; s.x = R(); } }
        x = s.x * W + Math.sin(tt * .0011 + s.f) * 12 * s.r; y = s.y * H;
        ctx.globalAlpha = (.35 + s.r * .15) * fade; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, s.r + .6, 0, 6.2832); ctx.fill();
        ctx.fillStyle = '#a9c0e2'; ctx.globalAlpha = .55 * fade; ctx.beginPath(); ctx.arc(x, y, s.r * .55, 0, 6.2832); ctx.fill();
      }
      for (i = 0; i < CRISTALES.length; i++) {
        s = CRISTALES[i];
        if (!quieto) { s.y += s.v * dt; s.rot += s.vr * dt; if (s.y > 1.05) { s.y = -.05; s.x = R(); } }
        cristal(s.x * W + Math.sin(tt * .0009 + s.f) * 18, s.y * H, s.r * Math.max(.75, m), s.rot, .55 * fade);
      }
      for (i = CHISPAS.length - 1; i >= 0; i--) {
        var p = CHISPAS[i]; p.life += dt; if (p.life >= p.max) { CHISPAS.splice(i, 1); continue; }
        p.vx *= .955; p.vy = p.vy * .955 + 30 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.globalAlpha = 1 - p.life / p.max; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, 6.2832); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    function cuadro(now) {
      if (cerrada) return;
      tt = now - t0;
      var dt = (now - tUlt) / 1000; if (!(dt > 0) || dt > .05) dt = .016; tUlt = now;
      if (dibujar) { try { pinta(dt, false); } catch (e) { dibujar = false; } }   // si el fondo falla, sigue el resto
      var g = Math.min(1, tt / T.salir), gp = 1 - Math.pow(1 - g, 1.6);
      fillEl.style.width = (gp * 100).toFixed(1) + '%'; pctEl.textContent = Math.round(gp * 100) + '%';
      raf = requestAnimationFrame(cuadro);
    }

    try { medir(); window.addEventListener('resize', alCambiar); } catch (e) { dibujar = false; }
    try { armaGuirnalda(); } catch (_) {}

    if (REDUCIDO) {
      el.classList.add('nv-on', 'nv-quieto', 'nv-lock', 'nv-aro-on', 'nv-cor-on', 'nv-bayas', 'nv-lazo-on', 'nv-tit');
      try { enciendeFocos(true); tt = 0; pinta(0, true); } catch (_) {}
      el.querySelectorAll('.nv-l').forEach(function (l) { l.classList.add('on'); });
      frases[2].classList.add('in'); greet.classList.add('on'); fillEl.style.width = '100%'; pctEl.textContent = '100%';
      setTimeout(function () { cerrar(true); }, 2400);
      return;
    }

    t0 = performance.now(); tUlt = t0;
    raf = requestAnimationFrame(cuadro);
    requestAnimationFrame(function () { el.classList.add('nv-on'); });
    enciendeFocos(false);
    piezas.forEach(function (p, i) { agenda(T.piezas + i * 110, function () { p.classList.add('go'); }); });
    agenda(T.lock, function () { el.classList.add('nv-lock'); estallido(); });
    agenda(T.aro, function () { el.classList.add('nv-aro-on'); });
    agenda(T.corona, function () { el.classList.add('nv-cor-on'); });
    agenda(T.brillo, function () { el.classList.add('nv-brilla'); });
    agenda(T.bayas, function () { el.classList.add('nv-bayas'); });
    agenda(T.lazo, function () { el.classList.add('nv-lazo-on', 'nv-glints'); });
    agenda(T.nombre, function () { el.querySelectorAll('.nv-l').forEach(function (l, i) { l.style.transitionDelay = (i * 50) + 'ms'; l.classList.add('on'); }); });
    agenda(T.titulo, function () { el.classList.add('nv-tit'); });
    agenda(T.fraseA, function () { mostrarFrase(0); });
    agenda(T.fraseB, function () { mostrarFrase(1); });
    agenda(T.fraseC, function () { mostrarFrase(2); });
    agenda(T.saludo, function () { greet.classList.add('on'); });
    agenda(T.salir, function () { cerrar(false); });
  }

  /* ============================================================
     ESCENA BLANCA "Apertura" (normal, todo el año salvo Halloween y
     Octubre Rosa): fondo blanco, estilo apertura de cine (~7.4 s).
     MISMAS reglas que siempre: solo en pantallas de entrada, una vez
     por sesion y usuario, boton "Saltar", tecla Esc, cierre de
     seguridad a los 10 s, respeta "reducir animaciones" y, si algo
     falla, se quita sola. No guarda nada ni llama al servidor.
     GUION:
       0.0 s  Blanco limpio, luz suave y particulas de polvo en el aire.
       0.3 s  Un haz de luz horizontal cruza la pantalla.
       0.7 s  Las 4 piezas del logotipo vuelan y encajan en el centro.
       1.7 s  Onda de choque, destello que barre el logo y se dibuja
              el aro de 360 grados; sombra de suelo bajo el logo.
       2.3 s  El nombre se abre desde el logo; "360" cuenta de 000 a 360.
       3.9 s  Titulos: "Controla tu negocio" / "Vende más" / "Gana más".
       6.0 s  Saludo segun la hora y el mes en curso.
       6.9 s  Cierre con desvanecimiento suave que revela el sistema.
     ============================================================ */
  function escenaBlanca(REDUCIDO) {
    var T = { haz: 300, piezas: 700, lock: 1750, nombre: 2300, cuentaIni: 2500, cuentaFin: 3700,
              fraseA: 4000, fraseB: 4900, fraseC: 5700, saludo: 6300, salir: 7200, seguridad: 10000 };
    var LOGO = 'negocio360-isotipo.png';
    var style = document.createElement('style');
    style.id = 'n360-welcome-style';
    style.textContent = `
#n360-welcome { --navy: #06215f; --blue: #1f6bff; --sky: #8db8ff; --ink: #0b1b3f; --mute: #5b6b8f; --ease: cubic-bezier(.16,1,.3,1);
  position: fixed; inset: 0; z-index: 100000; overflow: hidden; display: flex; align-items: center; justify-content: center;
  font-family: "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--ink);
  background: radial-gradient(ellipse 85% 75% at 50% 45%, #ffffff 0%, #ffffff 60%, #f4f7fd 100%); transition: opacity .8s ease; }
#n360-welcome.nb-exit { opacity: 0; pointer-events: none; }
#n360-welcome *, #n360-welcome *::before, #n360-welcome *::after { box-sizing: border-box; }
.nb-grain { position: absolute; inset: 0; pointer-events: none; opacity: .05; mix-blend-mode: multiply;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .9 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>"); }
.nb-leak { position: absolute; width: 70vmax; height: 70vmax; border-radius: 50%; pointer-events: none; opacity: 0; transition: opacity 2.4s ease;
  background: radial-gradient(circle, rgba(31,107,255,.08) 0%, rgba(31,107,255,0) 62%); }
.nb-leak.a { left: -22vmax; top: -30vmax; } .nb-leak.b { right: -26vmax; bottom: -34vmax; background: radial-gradient(circle, rgba(141,184,255,.12) 0%, rgba(141,184,255,0) 62%); }
#n360-welcome.nb-on .nb-leak { opacity: 1; }
#n360-welcome.nb-on .nb-leak.a { animation: nb-drift 9s ease-in-out infinite alternate; }
#n360-welcome.nb-on .nb-leak.b { animation: nb-drift 11s ease-in-out infinite alternate-reverse; }
@keyframes nb-drift { from { transform: translate3d(0,0,0); } to { transform: translate3d(3vmax,2vmax,0); } }
canvas.nb-dust { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 1.6s ease; }
#n360-welcome.nb-on canvas.nb-dust { opacity: 1; }
.nb-vig { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at 50% 48%, transparent 62%, rgba(14,34,84,.045) 100%); }
/* haz de luz horizontal (anamorfico) */
.nb-streak { position: absolute; left: 0; right: 0; top: 50%; height: 2px; margin-top: -1px; pointer-events: none; opacity: 0; transform: scaleX(0);
  background: linear-gradient(90deg, transparent 0%, rgba(31,107,255,.0) 8%, rgba(31,107,255,.55) 50%, rgba(31,107,255,0) 92%, transparent 100%); }
.nb-streak::after { content: ''; position: absolute; left: 20%; right: 20%; top: -9px; height: 20px; background: radial-gradient(ellipse at center, rgba(141,184,255,.35), transparent 70%); }
#n360-welcome.nb-haz .nb-streak { animation: nb-haz 1.5s cubic-bezier(.3,.1,.2,1) forwards; }
@keyframes nb-haz { 0% { opacity: 0; transform: scaleX(0); } 25% { opacity: 1; } 70% { opacity: 1; transform: scaleX(1); } 100% { opacity: 0; transform: scaleX(1.15); } }
/* camara: empuje lento hacia adelante */
.nb-cam { position: relative; z-index: 2; display: flex; flex-direction: column; align-items: center; padding: 0 20px; will-change: transform; }
#n360-welcome.nb-on .nb-cam { animation: nb-push 7.6s cubic-bezier(.25,.1,.25,1) forwards; }
@keyframes nb-push { from { transform: scale(.965); } to { transform: scale(1.045); } }
.nb-lockup { display: flex; align-items: center; justify-content: center; position: relative; }
.nb-mark { position: relative; width: var(--M); height: var(--M); flex: none; }
#n360-welcome { --M: clamp(92px, 15vmin, 150px); }
.nb-floor { position: absolute; left: 50%; bottom: -26%; width: 92%; height: 16%; margin-left: -46%; border-radius: 50%; opacity: 0; transform: scale(.4);
  background: radial-gradient(ellipse at center, rgba(6,33,95,.30), rgba(6,33,95,0) 70%); transition: opacity 1s ease, transform 1.2s var(--ease); }
#n360-welcome.nb-lock .nb-floor { opacity: 1; transform: scale(1); }
.nb-piece { position: absolute; inset: 0; opacity: 0; will-change: transform, opacity;
  transition: transform 1.15s var(--ease), opacity .5s ease; }
.nb-piece img, .nb-whole img { width: 100%; height: 100%; display: block; object-fit: contain; }
.nb-piece.q0 { clip-path: inset(0 49.6% 49.6% 0); transform: translate(-70px,-60px) rotate(-22deg) scale(1.35); }
.nb-piece.q1 { clip-path: inset(0 0 49.6% 49.6%); transform: translate(70px,-60px) rotate(22deg) scale(1.35); }
.nb-piece.q2 { clip-path: inset(49.6% 49.6% 0 0); transform: translate(-70px,60px) rotate(22deg) scale(1.35); }
.nb-piece.q3 { clip-path: inset(49.6% 0 0 49.6%); transform: translate(70px,60px) rotate(-22deg) scale(1.35); }
.nb-piece.go { opacity: 1; transform: none; }
.nb-whole { position: absolute; inset: 0; opacity: 0; }
#n360-welcome.nb-lock .nb-whole { opacity: 1; } #n360-welcome.nb-lock .nb-piece { opacity: 0; transition: none; }
/* destello que barre el logo (solo donde hay logo, usando su silueta) */
.nb-sheen { position: absolute; inset: 0; opacity: 0; pointer-events: none;
  -webkit-mask: url(__LOGO__) center / contain no-repeat; mask: url(__LOGO__) center / contain no-repeat;
  background: linear-gradient(105deg, transparent 38%, rgba(255,255,255,.95) 50%, transparent 62%) -160% 0 / 260% 100% no-repeat; }
#n360-welcome.nb-lock .nb-sheen { animation: nb-sheen 1.3s cubic-bezier(.4,.1,.2,1) .1s forwards; }
@keyframes nb-sheen { 0% { opacity: 1; background-position: -160% 0; } 100% { opacity: 1; background-position: 160% 0; } }
.nb-shock { position: absolute; left: 50%; top: 50%; width: 100%; height: 100%; margin: -50% 0 0 -50%; border-radius: 50%; border: 1.5px solid rgba(31,107,255,.5); opacity: 0; pointer-events: none; }
#n360-welcome.nb-lock .nb-shock { animation: nb-shock 1.3s cubic-bezier(.15,.7,.2,1) forwards; }
@keyframes nb-shock { 0% { opacity: .85; transform: scale(.9); } 100% { opacity: 0; transform: scale(3.1); } }
.nb-ring { position: absolute; left: -17%; top: -17%; width: 134%; height: 134%; pointer-events: none; transform: rotate(-90deg); overflow: visible; }
.nb-ring circle { fill: none; stroke: var(--blue); stroke-width: 1.4; stroke-linecap: round; stroke-dasharray: 1; stroke-dashoffset: 1; opacity: .8; }
#n360-welcome.nb-lock .nb-ring circle { animation: nb-ring 1.6s cubic-bezier(.5,0,.15,1) .15s forwards; }
@keyframes nb-ring { to { stroke-dashoffset: 0; } }
/* nombre: se abre desde el logo */
.nb-word { display: flex; align-items: baseline; overflow: hidden; max-width: 0; opacity: 0; white-space: nowrap; padding: .1em 0;
  font-size: calc(var(--M) * .62); font-weight: 800; letter-spacing: -.04em; line-height: 1.1; color: var(--navy);
  transition: max-width 1.25s var(--ease), margin-left 1.25s var(--ease), opacity .5s ease; }
#n360-welcome.nb-nombre .nb-word { max-width: 9.2em; margin-left: calc(var(--M) * .22); opacity: 1; }
.nb-word .ch { display: inline-block; transform: translateX(-.6em); opacity: 0; transition: transform .9s var(--ease), opacity .6s ease; }
#n360-welcome.nb-nombre .nb-word .ch { transform: none; opacity: 1; }
.nb-num { display: inline-block; min-width: 3ch; margin-left: .05em; font-variant-numeric: tabular-nums; color: var(--blue); text-align: left; }
.nb-num i { font-style: normal; opacity: .32; }
/* titulos tipo cine */
.nb-say { position: relative; height: 3.2em; width: min(680px, 92vw); margin-top: clamp(18px, 4vh, 36px); font-size: clamp(15px, 2.1vw, 20px); }
.nb-say p { position: absolute; inset: 0; margin: 0; display: flex; align-items: flex-start; justify-content: center; text-align: center;
  font-weight: 300; letter-spacing: .5em; color: var(--ink); opacity: 0; transform: translateY(6px); text-transform: none;
  transition: opacity .7s ease, letter-spacing 1.6s cubic-bezier(.2,.7,.2,1), transform .9s var(--ease); }
.nb-say p.in { opacity: 1; letter-spacing: .16em; transform: none; }
.nb-say p.out { opacity: 0; letter-spacing: .09em; transform: translateY(-6px); transition: opacity .45s ease, letter-spacing .6s ease, transform .5s ease; }
.nb-say p.fin { font-weight: 600; background: linear-gradient(92deg, var(--navy), var(--blue)); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
.nb-greet { margin: 0; min-height: 22px; font-size: 14px; font-weight: 500; color: var(--mute); opacity: 0; transform: translateY(8px); transition: opacity .8s ease, transform .8s ease; }
.nb-greet.on { opacity: 1; transform: none; }
.nb-foot { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: rgba(6,33,95,.06); z-index: 3; }
.nb-fill { height: 100%; width: 0; background: linear-gradient(90deg, var(--navy), var(--blue)); }
.nb-skip { position: absolute; top: 20px; right: 20px; z-index: 5; padding: 8px 16px; border-radius: 999px; border: 1px solid rgba(6,33,95,.16);
  background: rgba(255,255,255,.7); color: var(--mute); font-size: 12.5px; font-weight: 600; font-family: inherit; cursor: pointer;
  opacity: 0; transition: opacity .5s ease 1s, background .2s, color .2s, border-color .2s; }
#n360-welcome.nb-on .nb-skip { opacity: 1; }
.nb-skip:hover { background: #fff; color: var(--navy); border-color: rgba(6,33,95,.32); }
.nb-skip:focus-visible { outline: 2px solid var(--blue); outline-offset: 3px; }
@media (max-width: 560px) { #n360-welcome { --M: clamp(70px, 20vmin, 96px); } .nb-lockup { flex-direction: column; } #n360-welcome.nb-nombre .nb-word { margin-left: 0; margin-top: calc(var(--M) * .16); }
  .nb-word { max-width: 0; } #n360-welcome.nb-nombre .nb-word { max-width: 9.2em; } .nb-say p { letter-spacing: .3em; } .nb-say p.in { letter-spacing: .1em; } .nb-skip { top: 14px; right: 14px; } }
/* Reducir animaciones: composicion final fija */
#n360-welcome.nb-quieto *, #n360-welcome.nb-quieto *::before, #n360-welcome.nb-quieto *::after { animation: none !important; transition: none !important; }
#n360-welcome.nb-quieto .nb-whole { opacity: 1; } #n360-welcome.nb-quieto .nb-piece { opacity: 0; }
#n360-welcome.nb-quieto .nb-word { max-width: 9.2em; opacity: 1; margin-left: calc(var(--M) * .22); } #n360-welcome.nb-quieto .nb-word .ch { opacity: 1; transform: none; }
#n360-welcome.nb-quieto .nb-greet, #n360-welcome.nb-quieto .nb-skip, #n360-welcome.nb-quieto .nb-floor { opacity: 1; transform: none; }
#n360-welcome.nb-quieto .nb-ring circle { stroke-dashoffset: 0; } #n360-welcome.nb-quieto .nb-sheen, #n360-welcome.nb-quieto .nb-shock, #n360-welcome.nb-quieto .nb-streak { display: none; }
`;
    style.textContent = style.textContent.split('__LOGO__').join(LOGO);
    document.head.appendChild(style);

    var letras = 'Negocio'.split('').map(function (c, i) { return '<span class="ch" style="transition-delay:' + (i * 55) + 'ms">' + c + '</span>'; }).join('');
    var piezas = [0, 1, 2, 3].map(function (q) { return '<div class="nb-piece q' + q + '"><img src="' + LOGO + '" alt="" /></div>'; }).join('');
    var cont = document.createElement('div');
    cont.innerHTML =
      '<div id="n360-welcome" role="dialog" aria-modal="true" aria-label="Bienvenido a Negocio360">' +
        '<span class="nb-leak a"></span><span class="nb-leak b"></span><canvas class="nb-dust"></canvas><div class="nb-grain"></div><div class="nb-vig"></div>' +
        '<div class="nb-streak"></div>' +
        '<div class="nb-cam">' +
          '<div class="nb-lockup">' +
            '<div class="nb-mark">' +
              '<span class="nb-floor"></span>' + piezas +
              '<div class="nb-whole"><img src="' + LOGO + '" alt="" /></div><span class="nb-sheen"></span><span class="nb-shock"></span>' +
              '<svg class="nb-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="49" pathLength="1"/></svg>' +
            '</div>' +
            '<h1 class="nb-word" aria-label="Negocio360" style="margin-top:0;margin-bottom:0">' + letras + '<span class="nb-num" id="nbNum"><i>00</i>0</span></h1>' +
          '</div>' +
          '<div class="nb-say" aria-hidden="true"><p>Controla tu negocio</p><p>Vende más</p><p class="fin">Gana más</p></div>' +
          '<p class="nb-greet" id="nbGreet"></p>' +
        '</div>' +
        '<div class="nb-foot"><div class="nb-fill" id="nbFill"></div></div>' +
        '<button type="button" class="nb-skip" id="nbSkip">Saltar</button>' +
      '</div>';
    var el = cont.firstElementChild;
    document.body.appendChild(el);

    var timers = [], raf = 0, cerrada = false, t0 = 0;
    var $ = function (s) { return el.querySelector(s); };
    var numEl = $('#nbNum'), fillEl = $('#nbFill'), greet = $('#nbGreet');
    var frases = Array.prototype.slice.call(el.querySelectorAll('.nb-say p'));
    var piezasEl = Array.prototype.slice.call(el.querySelectorAll('.nb-piece'));
    function agenda(ms, fn) { timers.push(setTimeout(function () { if (!cerrada) { try { fn(); } catch (e) { /* un paso no rompe el resto */ } } }, ms)); }
    function pintaNumero(v) {
      var s = String(Math.max(0, Math.min(360, Math.round(v))));
      var ceros = 3 - s.length;
      numEl.innerHTML = (ceros > 0 ? '<i>' + '0'.repeat(ceros) + '</i>' : '') + s;
    }
    function saludo() {
      var h = new Date().getHours();
      var s = h < 12 ? 'Buenos días' : (h < 19 ? 'Buenas tardes' : 'Buenas noches');
      var f = '';
      try { f = new Date().toLocaleDateString('es-NI', { month: 'long', year: 'numeric' }); } catch (_) {}
      greet.textContent = f ? s + '. Bienvenido a ' + f + '.' : s + '.';
    }
    function mostrarFrase(i) {
      frases.forEach(function (p, j) {
        if (j !== i && p.classList.contains('in')) { p.classList.remove('in'); p.classList.add('out'); }
      });
      agenda(i === 0 ? 0 : 380, function () { frases[i].classList.remove('out'); frases[i].classList.add('in'); });   // la anterior sale primero: nunca se montan
    }

    /* Polvo en el aire (canvas): pocas particulas suaves, se pausa al cerrar */
    var cv = $('canvas.nb-dust'), ctx = null, W = 0, H = 0, P = [];
    function iniciaPolvo() {
      try {
        ctx = cv.getContext('2d'); if (!ctx) return;
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = el.clientWidth; H = el.clientHeight;
        cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var n = Math.max(22, Math.min(46, Math.floor(W * H / 30000)));
        for (var i = 0; i < n; i++) P.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .12, vy: -(Math.random() * .22 + .05), r: Math.random() * 1.8 + .6, a: Math.random() * .35 + .12, f: Math.random() * 6.28 });
      } catch (e) { ctx = null; }
    }
    function dibujaPolvo(t) {
      if (!ctx) return;
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < P.length; i++) {
        var p = P[i]; p.x += p.vx + Math.sin(t / 1800 + p.f) * .05; p.y += p.vy;
        if (p.y < -4) { p.y = H + 4; p.x = Math.random() * W; }
        ctx.fillStyle = 'rgba(31,107,255,' + (p.a * (.6 + .4 * Math.sin(t / 900 + p.f))).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
      }
    }
    /* Un solo reloj: cuenta 0->360, progreso y polvo */
    function cuadro(now) {
      if (cerrada) return;
      var t = now - t0;
      var p = Math.max(0, Math.min(1, (t - T.cuentaIni) / (T.cuentaFin - T.cuentaIni)));
      if (t >= T.cuentaIni) pintaNumero((1 - Math.pow(1 - p, 3)) * 360);
      fillEl.style.width = (Math.min(1, t / T.salir) * 100).toFixed(1) + '%';
      dibujaPolvo(now);
      raf = requestAnimationFrame(cuadro);
    }
    function quitar() {
      if (el.parentNode) el.parentNode.removeChild(el);
      var s = document.getElementById('n360-welcome-style'); if (s && s.parentNode) s.parentNode.removeChild(s);
    }
    function cerrar(rapido) {
      if (cerrada) return;
      cerrada = true;
      timers.forEach(clearTimeout); cancelAnimationFrame(raf);
      document.removeEventListener('keydown', alTeclado);
      el.classList.add('nb-exit');
      setTimeout(quitar, rapido ? 500 : 900);
    }
    function alTeclado(ev) { if (ev.key === 'Escape') cerrar(true); }

    $('#nbSkip').addEventListener('click', function () { cerrar(true); });
    document.addEventListener('keydown', alTeclado);
    setTimeout(function () { if (!cerrada) { cerrada = true; quitar(); } }, T.seguridad);   // cierre de seguridad
    saludo();
    var imgs = el.querySelectorAll('img');
    for (var k = 0; k < imgs.length; k++) imgs[k].onerror = function () { this.style.visibility = 'hidden'; };   // sin logo: no queda un icono roto

    if (REDUCIDO) {
      el.classList.add('nb-on', 'nb-quieto', 'nb-lock', 'nb-nombre');
      pintaNumero(360); frases[2].classList.add('in', 'fin'); greet.classList.add('on');
      fillEl.style.width = '100%';
      setTimeout(function () { cerrar(true); }, 1800);
      return;
    }
    iniciaPolvo();
    t0 = performance.now();
    raf = requestAnimationFrame(cuadro);
    requestAnimationFrame(function () { el.classList.add('nb-on'); });
    agenda(T.haz, function () { el.classList.add('nb-haz'); });
    piezasEl.forEach(function (p, i) { agenda(T.piezas + i * 110, function () { p.classList.add('go'); }); });
    agenda(T.lock, function () { el.classList.add('nb-lock'); });
    agenda(T.nombre, function () { el.classList.add('nb-nombre'); });
    agenda(T.fraseA, function () { mostrarFrase(0); });
    agenda(T.fraseB, function () { mostrarFrase(1); });
    agenda(T.fraseC, function () { mostrarFrase(2); });
    agenda(T.saludo, function () { greet.classList.add('on'); });
    agenda(T.salir, function () { cerrar(false); });
  }

  try {
    // 1. Solo en las pantallas de ENTRADA al sistema.
    var archivo = (location.pathname.split('/').pop() || 'dashboard.html').toLowerCase();
    var esEntrada = ['dashboard.html', 'bodega.html', 'catalogo360.html', 'admin.html']
      .some(function (p) { return archivo.indexOf(p.replace('.html', '')) === 0; });
    if (!esEntrada) return;

    // 1b. La persona eligió "Saltar siempre" (o la apagó en Configuración) en ESTE dispositivo.
    //     Para verla igual una vez de prueba: ?bienvenida=… en la URL.
    try {
      if (localStorage.getItem(CLAVE_APAGADA) === '1' && (location.search || '').toLowerCase().indexOf('bienvenida=') === -1) return;
    } catch (_) { /* si no se puede leer, se muestra como siempre */ }

    // 2. Ya se vio en esta sesion: no se repite al navegar (clave POR usuario).
    var clave = 'n360_welcome_visto';
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('-auth-token') !== -1) {
          var tok = JSON.parse(localStorage.getItem(k));
          var uid = tok && tok.user && tok.user.id;
          if (uid) { clave = 'n360_welcome_visto_' + uid; break; }
        }
      }
    } catch (_) { /* clave generica */ }
    try {
      if (sessionStorage.getItem(clave) === '1') return;
      sessionStorage.setItem(clave, '1');
    } catch (_) { /* si sessionStorage falla, simplemente se muestra */ }

    var ROSA = false;
    try { ROSA = new Date().getMonth() === 9; } catch (_) {}      // octubre = mes 9
    var REDUCIDO = false;
    try { REDUCIDO = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) {}

    // Temporada navideña (3 nov – 6 ene): escena propia, mismas reglas.
    // Año Nuevo (28 dic – 6 ene): escena propia de medianoche, mismas reglas.
    // Verano (1 – 31 ene): "Feliz <año>" con amanecer de playa. Va antes que Año Nuevo y Navidad.
    if (esVerano()) { escenaVerano(REDUCIDO); ponerSaltarSiempre(); return; }
    if (esAnioNuevo()) { escenaAnioNuevo(REDUCIDO); ponerSaltarSiempre(); return; }

    if (esNavidad()) { escenaNavidad(REDUCIDO); ponerSaltarSiempre(); return; }

    // Temporada de Halloween (20 oct – 2 nov): escena propia, mismas reglas.
    if (esHalloween()) { escenaHalloween(REDUCIDO); ponerSaltarSiempre(); return; }

    // Resto del año (fuera de Halloween y Octubre Rosa): escena blanca de apertura.
    // Para ver la anterior (dial azul): agregar ?bienvenida=dial a la URL.
    var verDial = false; try { verDial = (location.search || '').toLowerCase().indexOf('bienvenida=dial') !== -1; } catch (_) {}
    if (!ROSA && !verDial) { escenaBlanca(REDUCIDO); ponerSaltarSiempre(); return; }
    setTimeout(ponerSaltarSiempre, 0);   // escena del dial / Octubre Rosa (se arma más abajo)

    /* ---------------- Tiempos (ms) ---------------- */
    var T = {
      logo: 150, causa: 1500, cuentaIni: 800, cuentaFin: 3500, letras: 450, modulos: 1100, modPaso: 260,
      fraseA: 3900, fraseB: 4750, fraseC: 5600, saludo: 6450, salir: 7600, quitar: 8550, seguridad: 10000
    };

    /* ---------------- Estilos ---------------- */
    var style = document.createElement('style');
    style.id = 'n360-welcome-style';
    style.textContent = `
#n360-welcome {
  --bg0: #060a18; --bg1: #0d1738; --glow: rgba(37,99,235,.34);
  --a1: #7fb0ff; --a2: #2563eb; --line: rgba(127,176,255,.34); --beam: rgba(96,150,255,.5);
  --soft: rgba(255,255,255,.64); --S: min(400px, 62vw, 45vh);
  position: fixed; inset: 0; z-index: 100000; overflow: hidden; color: #fff; font-family: inherit;
  display: flex; align-items: center; justify-content: center;
  background:
    radial-gradient(ellipse 62% 52% at 50% 44%, var(--glow) 0%, transparent 72%),
    radial-gradient(ellipse at 50% 40%, var(--bg1) 0%, var(--bg0) 62%, #02030a 100%);
  clip-path: circle(150% at 50% 50%);
  transition: clip-path .85s cubic-bezier(.65,0,.3,1), opacity .35s ease .6s;
}
#n360-welcome.nw-rosa {
  --bg0: #14050f; --bg1: #331027; --glow: rgba(236,72,153,.36);
  --a1: #ffb3d9; --a2: #ec4899; --line: rgba(255,160,210,.38); --beam: rgba(255,120,185,.52);
  --soft: rgba(255,232,243,.7);
}
#n360-welcome.nw-exit { opacity: 0; pointer-events: none; transition: opacity .8s ease !important; }
#n360-welcome *, #n360-welcome *::before, #n360-welcome *::after { box-sizing: border-box; }

#n360-welcome canvas.nw-net { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 1.4s ease .2s; }
#n360-welcome.nw-on canvas.nw-net { opacity: .85; }

/* Vineta: oscurece los bordes para dar profundidad */
.nw-vig { position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(ellipse at 50% 46%, transparent 52%, rgba(0,0,0,.55) 100%); }

/* Ondas tipo sonar que salen del centro */
.nw-sonar { position: absolute; inset: 19.5%; border-radius: 50%; border: 1px solid var(--line); opacity: 0; pointer-events: none; }
#n360-welcome.nw-on .nw-sonar { animation: nw-sonar 3.6s cubic-bezier(.2,.6,.3,1) infinite; }
#n360-welcome.nw-on .nw-sonar:nth-of-type(2) { animation-delay: 1.2s; }
#n360-welcome.nw-on .nw-sonar:nth-of-type(3) { animation-delay: 2.4s; }
@keyframes nw-sonar { 0% { opacity: .5; transform: scale(.55); } 100% { opacity: 0; transform: scale(2.3); } }

.nw-main { position: relative; z-index: 2; display: flex; flex-direction: column; align-items: center; text-align: center;
  padding: 0 20px; transition: opacity .45s ease, transform .6s cubic-bezier(.5,0,.3,1); }
#n360-welcome.nw-exit .nw-main { transform: scale(1.03); transition: transform .8s ease; }

/* ---------- Dial ---------- */
.nw-stage { position: relative; width: var(--S); height: var(--S); flex: none; }
.nw-sweep { position: absolute; inset: 19%; border-radius: 50%; opacity: 0; transition: opacity .6s ease;
  background: conic-gradient(from 0deg, transparent 0deg, transparent 250deg, var(--beam) 360deg);
  -webkit-mask: radial-gradient(circle, transparent 0 27%, #000 28% 100%); mask: radial-gradient(circle, transparent 0 27%, #000 28% 100%); }
#n360-welcome.nw-count .nw-sweep { opacity: 1; }
#n360-welcome.nw-lock .nw-sweep { opacity: 0; transition-duration: .9s; }
.nw-svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.nw-ring { fill: none; stroke: var(--line); stroke-width: 1; opacity: 0; transition: opacity .8s ease .1s; }
.nw-ring-dash { fill: none; stroke: var(--line); stroke-width: 1; stroke-dasharray: 2 7; opacity: 0; transform-origin: 200px 200px;
  transition: opacity 1s ease .3s; animation: nw-spin 48s linear infinite; }
#n360-welcome.nw-on .nw-ring, #n360-welcome.nw-on .nw-ring-dash { opacity: 1; }
@keyframes nw-spin { to { transform: rotate(360deg); } }
.nw-tick { stroke: rgba(255,255,255,.16); stroke-width: 1.4; stroke-linecap: round; transition: stroke .25s ease, stroke-width .25s ease; }
.nw-tick.nw-big { stroke: rgba(255,255,255,.3); stroke-width: 2; }
.nw-tick.nw-lit { stroke: var(--a1); }
.nw-tick.nw-big.nw-lit { stroke: #fff; }
.nw-burst { fill: none; stroke: var(--a1); stroke-width: 2; opacity: 0; transform-origin: 200px 200px; }
#n360-welcome.nw-lock .nw-burst { animation: nw-burst 1.1s cubic-bezier(.2,.7,.3,1) forwards; }
@keyframes nw-burst { 0% { opacity: .9; transform: scale(.92); } 100% { opacity: 0; transform: scale(1.35); } }
.nw-link { stroke: var(--line); stroke-width: 1; stroke-dasharray: 40; stroke-dashoffset: 40; opacity: 0; transition: stroke-dashoffset .5s ease, opacity .3s ease; }
.nw-link.on { stroke-dashoffset: 0; opacity: 1; }

.nw-logo { position: absolute; left: 50%; top: 50%; width: 29%; aspect-ratio: 1; margin: -14.5% 0 0 -14.5%; z-index: 3; }
.nw-logo::before { content: ''; position: absolute; inset: -38%; border-radius: 50%; pointer-events: none; opacity: 0;
  background: radial-gradient(circle, var(--glow) 0%, var(--glow) 14%, transparent 62%); transition: opacity 1.1s ease; }
#n360-welcome.nw-on .nw-logo::before { opacity: 1; }
#n360-welcome.nw-lock .nw-logo::before { animation: nw-halo 1.2s ease-out; }
@keyframes nw-halo { 0% { opacity: 1; transform: scale(1); } 35% { opacity: 1; transform: scale(1.18); } 100% { opacity: 1; transform: scale(1); } }
.nw-logo img { position: relative; width: 100%; height: 100%; object-fit: contain; display: block; background: transparent;
  opacity: 0; transform: scale(.55) rotate(-18deg);
  transition: opacity .9s ease, transform 1.1s cubic-bezier(.18,.9,.28,1.2); }
#n360-welcome.nw-on .nw-logo img { opacity: 1; transform: scale(1) rotate(0); }
#n360-welcome.nw-lock .nw-logo img { animation: nw-pulse 1.2s ease-out; }
@keyframes nw-pulse { 0% { transform: scale(1); } 35% { transform: scale(1.06); } 100% { transform: scale(1); } }
/* Marcador de inicio del dial: flecha (o lazo en Octubre Rosa) */
.nw-pin { position: absolute; left: 50%; top: 1.6%; width: 6%; margin-left: -3%; z-index: 4; opacity: 0; transition: opacity .6s ease .5s; }
#n360-welcome.nw-on .nw-pin { opacity: 1; }
.nw-pin svg { width: 100%; display: block; }
.nw-rosa .nw-pin { width: 11%; margin-left: -5.5%; top: -1%; animation: nw-bob 2.4s ease-in-out infinite; }
@keyframes nw-bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-3px) } }
.nw-pin-flecha { display: block; } .nw-pin-lazo { display: none; }
.nw-rosa .nw-pin-flecha { display: none; } .nw-rosa .nw-pin-lazo { display: block; }

/* ---------- Modulos alrededor del dial ---------- */
.nw-chip { position: absolute; z-index: 4; width: 11.5%; aspect-ratio: 1; margin: -5.75% 0 0 -5.75%;
  display: flex; align-items: center; justify-content: center; border-radius: 50%;
  background: rgba(255,255,255,.07); border: 1px solid var(--line);
  opacity: 0; transform: scale(.4); transition: opacity .45s ease, transform .6s cubic-bezier(.2,.9,.3,1.35), box-shadow .5s ease; }
.nw-chip.on { opacity: 1; transform: scale(1); box-shadow: 0 0 0 0 var(--a2); animation: nw-chip-glow 1.2s ease-out; }
@keyframes nw-chip-glow { 0% { box-shadow: 0 0 0 0 var(--a2); } 100% { box-shadow: 0 0 0 14px rgba(255,255,255,0); } }
.nw-chip svg { width: 52%; height: 52%; fill: none; stroke: var(--a1); stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.nw-chip span { position: absolute; font-size: 12px; font-weight: 600; color: var(--soft); white-space: nowrap; letter-spacing: .1px; }
.nw-chip[data-lado="r"] span { left: calc(100% + 9px); top: 50%; transform: translateY(-50%); }
.nw-chip[data-lado="l"] span { right: calc(100% + 9px); top: 50%; transform: translateY(-50%); }

/* ---------- Marca ---------- */
.nw-brand { margin: 22px 0 0; font-size: clamp(34px, 6.4vw, 54px); font-weight: 800; letter-spacing: -.035em; line-height: 1.05; color: #fff;
  display: flex; align-items: baseline; justify-content: center; }
.nw-l { display: inline-block; opacity: 0; transform: translateY(.55em); 
  transition: opacity .5s ease, transform .6s cubic-bezier(.2,.85,.3,1.1); }
.nw-l.on { opacity: 1; transform: none; }
.nw-num { display: inline-block; min-width: 3ch; text-align: left; font-variant-numeric: tabular-nums; margin-left: .04em;
  background: linear-gradient(180deg, #fff 0%, var(--a1) 55%, var(--a2) 100%); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
  opacity: 0; transition: opacity .5s ease; }
#n360-welcome.nw-count .nw-num { opacity: 1; }
.nw-num i { font-style: normal; opacity: .28; }
#n360-welcome.nw-lock .nw-num { animation: nw-num-pop .7s cubic-bezier(.2,.9,.3,1.4); }
@keyframes nw-num-pop { 0% { transform: scale(1); } 40% { transform: scale(1.12); } 100% { transform: scale(1); } }
.nw-rule { width: 0; height: 1px; margin: 16px auto 0; background: linear-gradient(90deg, transparent, var(--a1), transparent); transition: width 1s cubic-bezier(.3,0,.2,1); }
#n360-welcome.nw-lock .nw-rule { width: min(240px, 60vw); }

/* ---------- Frases ---------- */
.nw-say { position: relative; width: min(560px, 92vw); height: 48px; margin-top: 14px; }
.nw-say p { position: absolute; left: 0; right: 0; top: 0; margin: 0; font-size: clamp(22px, 3.8vw, 32px); font-weight: 700; letter-spacing: -.02em; line-height: 1.2;
  opacity: 0; transform: translateY(14px); clip-path: inset(0 100% 0 0); transition: opacity .1s linear, transform .55s cubic-bezier(.2,.8,.3,1), clip-path .6s cubic-bezier(.3,0,.1,1); }
.nw-say p.in { opacity: 1; transform: none; clip-path: inset(-10% -2% -10% 0); }
.nw-say p.out { opacity: 0; transform: translateY(-12px); clip-path: inset(-10% -2% -10% 0); transition: opacity .35s ease, transform .4s ease; }
.nw-say p.fin { background: linear-gradient(92deg, #fff 0%, var(--a1) 100%); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }

.nw-greet { margin: 6px 0 0; min-height: 22px; font-size: 15px; font-weight: 500; color: var(--soft); opacity: 0; transform: translateY(8px);
  transition: opacity .7s ease, transform .7s ease; }
.nw-greet.on { opacity: 1; transform: none; }
.nw-cause { display: none; align-items: center; justify-content: center; gap: 8px; margin: 10px 0 0; font-size: 15px; font-weight: 700; color: var(--a1);
  opacity: 0; transform: translateY(8px); transition: opacity .7s ease .25s, transform .7s ease .25s; }
.nw-rosa .nw-cause { display: flex; }
.nw-cause.on { opacity: 1; transform: none; }
.nw-cause span { text-wrap: balance; }
.nw-cause svg { width: 18px; height: 18px; flex: none; }

/* ---------- Progreso y control ---------- */
.nw-foot { position: absolute; left: 0; right: 0; bottom: 0; z-index: 3; padding: 0 22px 16px; display: flex; align-items: center; gap: 12px; }
.nw-bar { flex: 1; height: 3px; border-radius: 3px; background: rgba(255,255,255,.1); overflow: hidden; }
.nw-bar-fill { height: 100%; width: 0; border-radius: 3px; background: linear-gradient(90deg, var(--a2), var(--a1)); box-shadow: 0 0 12px var(--a2); }
.nw-pct { font-size: 12px; font-weight: 600; color: var(--soft); font-variant-numeric: tabular-nums; min-width: 3.2ch; text-align: right; }
.nw-skip { position: absolute; top: 20px; right: 20px; z-index: 5; padding: 8px 16px; border-radius: 999px; border: 1px solid rgba(255,255,255,.2);
  background: rgba(255,255,255,.07); color: rgba(255,255,255,.82); font-size: 12.5px; font-weight: 600; font-family: inherit; cursor: pointer;
  opacity: 0; transition: opacity .5s ease 1s, background .2s, border-color .2s; }
#n360-welcome.nw-on .nw-skip { opacity: 1; }
.nw-skip:hover { background: rgba(255,255,255,.16); border-color: rgba(255,255,255,.4); color: #fff; }
.nw-skip:focus-visible { outline: 2px solid var(--a1); outline-offset: 3px; }

@media (max-width: 520px) {
  #n360-welcome { --S: min(330px, 78vw, 42vh); }
  .nw-chip span { display: none; }
  .nw-skip { top: 14px; right: 14px; }
  .nw-greet { font-size: 14px; } .nw-cause { font-size: 12.5px; padding: 0 8px; }
}
@media (max-height: 560px) { #n360-welcome { --S: min(300px, 40vw, 40vh); } .nw-brand { margin-top: 10px; } }

/* Reducir animaciones: composicion final fija, sin movimiento */
#n360-welcome.nw-quieto *, #n360-welcome.nw-quieto *::before, #n360-welcome.nw-quieto *::after { animation: none !important; transition: none !important; }
#n360-welcome.nw-quieto .nw-l, #n360-welcome.nw-quieto .nw-num, #n360-welcome.nw-quieto .nw-chip, #n360-welcome.nw-quieto .nw-greet,
#n360-welcome.nw-quieto .nw-cause, #n360-welcome.nw-quieto .nw-logo img, #n360-welcome.nw-quieto .nw-skip { opacity: 1; transform: none; filter: none; }
#n360-welcome.nw-quieto .nw-logo::before { opacity: 1; }
#n360-welcome.nw-quieto .nw-link { stroke-dashoffset: 0; opacity: 1; }
#n360-welcome.nw-quieto .nw-sonar, #n360-welcome.nw-quieto .nw-sweep { display: none; }
`;

    /* ---------------- Marcado ---------------- */
    var LOGO = ROSA ? 'negocio360-isotipo-rosa.png' : 'negocio360-isotipo.png';
    style.textContent = style.textContent.split('__LOGO__').join(LOGO);
    document.head.appendChild(style);

    var MODULOS = [
      { n: 'Ventas', ang: -60, lado: 'r', ic: '<path d="M6 8h12l1 12H5L6 8z"/><path d="M9 8a3 3 0 0 1 6 0"/>' },
      { n: 'Inventario', ang: 0, lado: 'r', ic: '<path d="M3 8l9-5 9 5v8l-9 5-9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/>' },
      { n: 'Caja', ang: 60, lado: 'r', ic: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/>' },
      { n: 'Contabilidad', ang: 120, lado: 'l', ic: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2M12 11h2M8 15h2M12 15h2"/>' },
      { n: 'Clientes', ang: 180, lado: 'l', ic: '<path d="M16 20v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1"/><circle cx="10" cy="8" r="3.5"/><path d="M20 20v-1a3 3 0 0 0-2-2.8M16 4.4a3.5 3.5 0 0 1 0 6.2"/>' },
      { n: 'Reportes', ang: 240, lado: 'l', ic: '<path d="M5 20v-9M12 20V5M19 20v-6"/>' }
    ];
    var RAD_C = 43;           // % del escenario donde viven los modulos
    var chips = '', links = '';
    MODULOS.forEach(function (m, idx) {
      var a = m.ang * Math.PI / 180;
      var x = 50 + RAD_C * Math.cos(a), y = 50 + RAD_C * Math.sin(a);
      chips += '<div class="nw-chip" data-i="' + idx + '" data-lado="' + m.lado + '" style="left:' + x.toFixed(2) + '%;top:' + y.toFixed(2) + '%">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true">' + m.ic + '</svg><span>' + m.n + '</span></div>';
      // enlace del aro del dial (r=122 de 400) hasta el modulo (r=43% = 172)
      var x1 = 200 + 126 * Math.cos(a), y1 = 200 + 126 * Math.sin(a), x2 = 200 + 154 * Math.cos(a), y2 = 200 + 154 * Math.sin(a);
      links += '<line class="nw-link" data-i="' + idx + '" x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '"/>';
    });
    var ticks = '';
    for (var t = 0; t < 72; t++) {
      var g = t * 5 * Math.PI / 180 - Math.PI / 2, grande = t % 6 === 0, r1 = grande ? 98 : 103, r2 = 111;
      ticks += '<line class="nw-tick' + (grande ? ' nw-big' : '') + '" x1="' + (200 + r1 * Math.cos(g)).toFixed(1) + '" y1="' + (200 + r1 * Math.sin(g)).toFixed(1) +
        '" x2="' + (200 + r2 * Math.cos(g)).toFixed(1) + '" y2="' + (200 + r2 * Math.sin(g)).toFixed(1) + '"/>';
    }
    var letras = 'Negocio'.split('').map(function (c) { return '<span class="nw-l">' + c + '</span>'; }).join('');
    var lazo = '<svg viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M32 30C14 14 22 3 32 3s18 11 0 27" stroke="#ff4fa3" stroke-width="8"/><path d="M32 30C27 42 22 51 15 60" stroke="#ff4fa3" stroke-width="9"/><path d="M32 30C37 42 42 51 49 60" stroke="#ff4fa3" stroke-width="9"/><path d="M32 30C14 14 22 3 32 3s18 11 0 27" stroke="#ffd0e6" stroke-width="2" opacity=".6"/></svg>';
    var flecha = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22 3 5h18z" fill="currentColor" style="color:var(--a1)"/></svg>';

    var cont = document.createElement('div');
    cont.innerHTML =
      '<div id="n360-welcome" class="' + (ROSA ? 'nw-rosa' : '') + '" role="dialog" aria-modal="true" aria-label="Bienvenido a Negocio360">' +
        '<canvas class="nw-net"></canvas><div class="nw-vig"></div>' +
        '<div class="nw-main">' +
          '<div class="nw-stage">' +
            '<span class="nw-sonar"></span><span class="nw-sonar"></span><span class="nw-sonar"></span>' +
            '<div class="nw-sweep"></div>' +
            '<svg class="nw-svg" viewBox="0 0 400 400" aria-hidden="true">' +
              '<circle class="nw-ring" cx="200" cy="200" r="122"/><circle class="nw-ring-dash" cx="200" cy="200" r="134"/>' +
              '<g class="nw-ticks">' + ticks + '</g><circle class="nw-burst" cx="200" cy="200" r="122"/>' + links +
            '</svg>' +
            '<div class="nw-pin"><span class="nw-pin-flecha">' + flecha + '</span><span class="nw-pin-lazo">' + lazo + '</span></div>' +
            '<div class="nw-logo"><img src="' + LOGO + '" alt="" /></div>' + chips +
          '</div>' +
          '<h1 class="nw-brand" aria-label="Negocio360">' + letras + '<span class="nw-num" id="nwNum"><i>00</i>0</span></h1>' +
          '<div class="nw-rule"></div>' +
          '<div class="nw-say" aria-hidden="true"><p>Controla tu negocio</p><p>Vende más</p><p class="fin">Gana más</p></div>' +
          '<p class="nw-greet" id="nwGreet"></p>' +
          '<p class="nw-cause">' + lazo + '<span>Octubre Rosa: mes de la lucha contra el cáncer de mama</span></p>' +
        '</div>' +
        '<div class="nw-foot"><div class="nw-bar"><div class="nw-bar-fill" id="nwFill"></div></div><span class="nw-pct" id="nwPct">0%</span></div>' +
        '<button type="button" class="nw-skip" id="nwSkip">Saltar</button>' +
      '</div>';
    var el = cont.firstElementChild;
    document.body.appendChild(el);

    // Si el logo rosa no carga, se usa el original (nunca queda un hueco)
    var img = el.querySelector('.nw-logo img');
    if (img) img.onerror = function () { img.onerror = null; img.src = 'negocio360-isotipo.png'; };

    /* ---------------- Control ---------------- */
    var timers = [], raf = 0, cerrada = false, t0 = 0, lastLit = 0, lockHecho = false;
    var $ = function (s) { return el.querySelector(s); };
    var tickEls = Array.prototype.slice.call(el.querySelectorAll('.nw-tick'));
    var numEl = $('#nwNum'), fillEl = $('#nwFill'), pctEl = $('#nwPct'), sweepEl = $('.nw-sweep');
    var frases = Array.prototype.slice.call(el.querySelectorAll('.nw-say p'));
    var greet = $('#nwGreet'), cause = $('.nw-cause');

    function agenda(ms, fn) { timers.push(setTimeout(function () { if (!cerrada) { try { fn(); } catch (e) { /* un paso no rompe el resto */ } } }, ms)); }
    function pintaNumero(v) {
      var s = String(Math.max(0, Math.min(360, Math.round(v))));
      var ceros = 3 - s.length;
      numEl.innerHTML = (ceros > 0 ? '<i>' + '0'.repeat(ceros) + '</i>' : '') + s;
    }
    function saludo() {
      var h = new Date().getHours();
      var s = h < 12 ? 'Buenos días' : (h < 19 ? 'Buenas tardes' : 'Buenas noches');
      var f = '';
      try { f = new Date().toLocaleDateString('es-NI', { month: 'long', year: 'numeric' }); } catch (_) {}
      greet.textContent = ROSA ? s + '.' : (f ? s + '. Bienvenido a ' + f + '.' : s + '.');
    }
    function mostrarFrase(i) {
      frases.forEach(function (p, j) {
        if (j === i) { p.classList.remove('out'); p.classList.add('in'); }
        else if (p.classList.contains('in')) { p.classList.remove('in'); p.classList.add('out'); }
      });
    }
    function estadoFinal() {           // composicion completa (reducir animaciones / saltar a mitad)
      pintaNumero(360);
      tickEls.forEach(function (t) { t.classList.add('nw-lit'); });
      el.querySelectorAll('.nw-l').forEach(function (l) { l.classList.add('on'); });
    }

    /* Red de particulas (canvas): ligera, se pausa al cerrar */
    var cv = $('canvas.nw-net'), ctx = null, W = 0, H = 0, P = [];
    function iniciaRed() {
      try {
        ctx = cv.getContext('2d'); if (!ctx) return;
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = el.clientWidth; H = el.clientHeight;
        cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var n = Math.max(26, Math.min(64, Math.floor(W * H / 24000)));
        P = [];
        for (var i = 0; i < n; i++) P.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - .5) * .22, vy: (Math.random() - .5) * .22, r: Math.random() * 1.3 + .5 });
      } catch (e) { ctx = null; }
    }
    function dibujaRed() {
      if (!ctx) return;
      ctx.clearRect(0, 0, W, H);
      var col = ROSA ? '255,160,210' : '127,176,255', lim = Math.min(130, W / 4);
      for (var i = 0; i < P.length; i++) {
        var a = P[i]; a.x += a.vx; a.y += a.vy;
        if (a.x < 0 || a.x > W) a.vx *= -1; if (a.y < 0 || a.y > H) a.vy *= -1;
        ctx.fillStyle = 'rgba(' + col + ',.7)'; ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, 6.2832); ctx.fill();
        for (var j = i + 1; j < P.length; j++) {
          var b = P[j], dx = a.x - b.x, dy = a.y - b.y, d = Math.sqrt(dx * dx + dy * dy);
          if (d < lim) { ctx.strokeStyle = 'rgba(' + col + ',' + ((1 - d / lim) * .22).toFixed(3) + ')'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
        }
      }
    }

    /* Un solo reloj: numero, radar, marcas, red y barra de progreso */
    function cuadro(now) {
      if (cerrada) return;
      var t = now - t0;
      var p = Math.max(0, Math.min(1, (t - T.cuentaIni) / (T.cuentaFin - T.cuentaIni)));
      var e = 1 - Math.pow(1 - p, 3), ang = e * 360;
      if (t >= T.cuentaIni) {
        pintaNumero(ang);
        sweepEl.style.transform = 'rotate(' + ang.toFixed(1) + 'deg)';
        var lit = Math.floor(e * 72);
        while (lastLit < lit && lastLit < tickEls.length) { tickEls[lastLit].classList.add('nw-lit'); lastLit++; }
      }
      var g = Math.min(1, t / T.salir), gp = 1 - Math.pow(1 - g, 1.6);
      fillEl.style.width = (gp * 100).toFixed(1) + '%'; pctEl.textContent = Math.round(gp * 100) + '%';
      dibujaRed();
      raf = requestAnimationFrame(cuadro);
    }

    function quitar() {
      if (el.parentNode) el.parentNode.removeChild(el);
      var s = document.getElementById('n360-welcome-style'); if (s && s.parentNode) s.parentNode.removeChild(s);
    }
    function cerrar(rapido) {
      if (cerrada) return;
      cerrada = true;
      timers.forEach(clearTimeout); cancelAnimationFrame(raf);
      document.removeEventListener('keydown', alTeclado);
      el.classList.add('nw-exit');
      setTimeout(quitar, rapido ? 500 : 900);
    }
    function alTeclado(ev) { if (ev.key === 'Escape') cerrar(true); }

    /* ---------------- Guion ---------------- */
    $('#nwSkip').addEventListener('click', function () { cerrar(true); });
    document.addEventListener('keydown', alTeclado);
    setTimeout(function () { if (!cerrada) { cerrada = true; quitar(); } }, T.seguridad);   // cierre de seguridad
    saludo();

    if (REDUCIDO) {
      el.classList.add('nw-on', 'nw-quieto', 'nw-lock');
      estadoFinal(); frases[2].classList.add('in'); frases[2].style.clipPath = 'none';
      greet.classList.add('on'); cause.classList.add('on');
      el.querySelectorAll('.nw-link').forEach(function (l) { l.classList.add('on'); });
      el.querySelectorAll('.nw-chip').forEach(function (c) { c.classList.add('on'); });
      fillEl.style.width = '100%'; pctEl.textContent = '100%';
      setTimeout(function () { cerrar(true); }, 1800);
      return;
    }

    iniciaRed();
    t0 = performance.now();
    raf = requestAnimationFrame(cuadro);
    requestAnimationFrame(function () { el.classList.add('nw-on'); });

    agenda(T.letras, function () {
      el.querySelectorAll('.nw-l').forEach(function (l, i) { l.style.transitionDelay = (i * 60) + 'ms'; l.classList.add('on'); });
    });
    agenda(T.cuentaIni, function () { el.classList.add('nw-count'); });
    MODULOS.forEach(function (m, i) {
      agenda(T.modulos + i * T.modPaso, function () {
        el.querySelector('.nw-link[data-i="' + i + '"]').classList.add('on');
        el.querySelector('.nw-chip[data-i="' + i + '"]').classList.add('on');
      });
    });
    agenda(T.cuentaFin, function () { lockHecho = true; el.classList.add('nw-lock'); pintaNumero(360); });
    agenda(T.fraseA, function () { mostrarFrase(0); });
    agenda(T.fraseB, function () { mostrarFrase(1); });
    agenda(T.fraseC, function () { mostrarFrase(2); });
    agenda(T.causa, function () { cause.classList.add('on'); });
    agenda(T.saludo, function () { greet.classList.add('on'); });
    agenda(T.salir, function () { cerrar(false); });
  } catch (e) {
    try { var w = document.getElementById('n360-welcome'); if (w && w.parentNode) w.parentNode.removeChild(w); } catch (_) {}
  }
})();
