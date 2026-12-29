/* ============================================================
   BASICO-CONFIG.JS — Negocio360 Base · Configuración
   Impresora (de este equipo), ticket y logo (del negocio),
   apariencia (claro / noche / automático), negocio y usuarios.
   ============================================================ */
(function () {
  'use strict';
  const N = window.BN, B = window.B, P = window.BImp;
  const { sb, esc, toast, msgError, conBoton, leer, I } = N;
  const $ = N.$;

  function opciones(id, lista, actual) {
    return `<div class="opciones" id="${id}">${lista.map(([k, t, d, no]) => `<button type="button" class="opcion ${String(k) === String(actual) ? 'act' : ''}" data-k="${esc(k)}" ${no ? 'disabled style="opacity:.5"' : ''}><b>${esc(t)}</b>${d ? `<small>${esc(d)}</small>` : ''}</button>`).join('')}</div>`;
  }
  function sw(id, t, d, on) {
    return `<label class="interruptor"><span>${esc(t)}${d ? `<small>${esc(d)}</small>` : ''}</span><span class="sw"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></span></label>`;
  }

  async function config(main) {
    const dueno = N.esDueno();
    const c = P.config(), tk = P.ticketCfg(), tema = N.temaGuardado();
    const cx = P.CONEXIONES;
    main.innerHTML = `<div class="v-cab"><div><h1>Configuración</h1><p>Impresora, ticket, logo y apariencia.</p></div></div>
      <div class="cfg"><div class="grid" style="align-content:start">

        <section class="tj cfg-sec" id="s-imp">
          <h2>🖨️ Impresora <span class="sub">de este equipo</span></h2>
          <p style="color:var(--tx2);font-size:13.5px;margin-top:-6px">Cada computadora o teléfono guarda su propia impresora.</p>
          <div><div class="campo" style="margin-bottom:8px"><span>1. ¿Qué papel usa tu impresora?</span></div>
            ${opciones('o-formato', Object.entries(P.FORMATOS).map(([k, f]) => [k, f.t, f.d]), c.formato)}
            <label class="campo" id="c-ancho" style="margin-top:10px;${c.formato === 'otro' ? '' : 'display:none'}"><span>Ancho del papel (mm)</span><input class="inp num" id="i-ancho" type="number" min="40" max="120" value="${esc(c.ancho_mm)}"></label></div>
          <div><div class="campo" style="margin-bottom:8px"><span>2. ¿Cómo está conectada?</span></div>
            ${opciones('o-con', [
              ['sistema', cx.sistema.t, cx.sistema.d],
              ['bluetooth', cx.bluetooth.t, P.btDisponible() ? cx.bluetooth.d : 'No disponible en este navegador (usa Chrome en Android o PC).'],
              ['serial', cx.serial.t, P.serialDisponible() ? cx.serial.d : 'No disponible en este navegador (usa Chrome o Edge en PC).'],
              ['rawbt', cx.rawbt.t, cx.rawbt.d],
            ], c.conexion)}
            <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px">
              <span class="estado-imp" id="e-imp"><i></i><span></span></span>
              <button class="btn btn-sec btn-sm" type="button" id="b-conectar" hidden>Conectar impresora</button>
            </div>
            <div class="b-banda info" id="ayuda-con" style="margin:10px 0 0"></div></div>
          <div><div class="campo" style="margin-bottom:4px"><span>3. Opciones</span></div>
            ${sw('w-matricial', 'Impresora matricial (solo texto)', 'Para impresoras de cinta / agujas. Sin logo ni imágenes.', c.matricial)}
            ${sw('w-auto', 'Imprimir automáticamente al cobrar', 'Sin tener que tocar "Ticket".', c.auto)}
            ${sw('w-cortar', 'Cortar el papel al terminar', 'Si tu impresora tiene cortador.', c.cortar)}
            ${sw('w-cajon', 'Abrir la gaveta de dinero al cobrar', 'Si la gaveta está conectada a la impresora.', c.cajon)}
            ${sw('w-acentos', 'Imprimir tildes y ñ', 'Apágalo si salen símbolos raros en lugar de tildes.', c.acentos)}
            <div class="dos" style="margin-top:12px">
              <label class="campo"><span>Tamaño de letra</span><select class="inp" id="i-letra"><option value="pequena" ${c.letra === 'pequena' ? 'selected' : ''}>Pequeña</option><option value="normal" ${c.letra === 'normal' ? 'selected' : ''}>Normal</option><option value="grande" ${c.letra === 'grande' ? 'selected' : ''}>Grande</option></select></label>
              <label class="campo"><span>Copias por venta</span><select class="inp" id="i-copias">${[1, 2, 3].map(n => `<option ${Number(c.copias) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
            </div>
            <details style="margin-top:4px"><summary style="cursor:pointer;font-weight:600;font-size:14px;color:var(--tx2)">Opciones avanzadas</summary>
              <div class="dos" style="margin-top:12px">
                <label class="campo"><span>Letras por línea (0 = automático)</span><input class="inp num" id="i-cols" type="number" min="0" max="80" value="${esc(c.columnas || 0)}"><small>58 mm suele ser 32; 80 mm, 48.</small></label>
                <label class="campo"><span>Margen (mm)</span><input class="inp num" id="i-margen" type="number" min="0" max="10" value="${esc(c.margen)}"></label>
                <label class="campo"><span>Velocidad USB (baudios)</span><select class="inp" id="i-baud">${[9600, 19200, 38400, 57600, 115200].map(b => `<option ${Number(c.baudios) === b ? 'selected' : ''}>${b}</option>`).join('')}</select></label>
              </div></details>
          </div>
          <div class="grid g2"><button class="btn btn-pri" type="button" id="b-prueba">${I.impr}Imprimir prueba</button><button class="btn btn-sec" type="button" id="b-gaveta">💵 Abrir gaveta</button></div>
        </section>

        ${dueno ? `<section class="tj cfg-sec" id="s-ticket">
          <h2>🧾 Ticket y logo <span class="sub">del negocio</span></h2>
          <div class="logo-sel"><div class="lg" id="t-logo">${N.logoNegocio() ? `<img src="${esc(N.logoNegocio())}" alt="Logo">` : 'Sin logo'}</div>
            <div style="display:grid;gap:8px"><label class="btn btn-sec btn-sm">${I.camara}${N.logoNegocio() ? 'Cambiar logo' : 'Subir logo'}<input type="file" id="t-logo-in" accept="image/*,.heic,.heif" hidden></label>
            <button class="btn btn-ghost btn-sm" type="button" id="t-logo-quitar" ${N.logoNegocio() ? '' : 'hidden'}>Quitar logo</button>
            <small style="color:var(--tx3);font-size:12px">PNG o JPG. Se ve en el sistema y en tus tickets.</small></div></div>
          <label class="campo"><span>Título del ticket</span><input class="inp" id="t-titulo" maxlength="40" value="${esc(tk.titulo)}" placeholder="TICKET DE VENTA"></label>
          <label class="campo"><span>Texto arriba (opcional)</span><textarea class="inp" id="t-enc" rows="2" maxlength="200" placeholder="Ej.: Abierto de lunes a sábado, 7 a.m. a 8 p.m.">${esc(tk.encabezado)}</textarea></label>
          <label class="campo"><span>Mensaje al final</span><textarea class="inp" id="t-pie" rows="2" maxlength="200">${esc(tk.pie)}</textarea></label>
          <div>
            ${sw('t-mlogo', 'Mostrar el logo en el ticket', '', tk.logo)}
            ${sw('t-mruc', 'Mostrar el RUC', B.cfg.ruc ? 'RUC: ' + B.cfg.ruc : 'Escríbelo en "Mi negocio".', tk.ruc)}
            ${sw('t-mdir', 'Mostrar la dirección', '', tk.direccion)}
            ${sw('t-mtel', 'Mostrar el teléfono', '', tk.telefono)}
            ${sw('t-mven', 'Mostrar quién atendió', '', tk.vendedor)}
            ${sw('t-mmet', 'Mostrar la forma de pago', '', tk.metodo)}
          </div>
          <div class="err" id="t-err"></div>
          <button class="btn btn-pri" type="button" id="t-guardar">Guardar ticket</button>
        </section>` : ''}

        <section class="tj cfg-sec">
          <h2>🌓 Apariencia</h2>
          ${opciones('o-tema', [['light', '☀️ Claro', 'Fondo blanco'], ['dark', '🌙 Noche', 'Fondo oscuro, descansa la vista'], ['auto', '🔄 Automático', 'Igual que tu teléfono o computadora']], tema)}
        </section>

        ${dueno ? `<section class="tj cfg-sec"><h2>🏪 Negocio y usuarios</h2>
          <div class="grid g2"><button class="btn btn-sec" type="button" id="b-negocio">${I.negocio}Mi negocio</button><button class="btn btn-sec" type="button" id="b-usuarios">${I.usuarios}Usuarios y permisos</button></div></section>` : ''}
      </div>

      <aside class="tj cfg-sec" style="position:sticky;top:calc(var(--top-h) + 16px)">
        <h2>Vista previa del ticket</h2>
        <div class="vista-ticket" id="v-prev"></div>
        <small style="color:var(--tx3);font-size:12px">Así se verá aproximadamente. Usa "Imprimir prueba" para verlo en papel.</small>
      </aside></div>`;

    const cfg = () => P.config();
    const pintarPrevia = () => {
      const cc = cfg(), f = P.formatoDe(cc);
      const v = P.ejemplo(); v.prueba = false;
      $('v-prev').innerHTML = `<style>${P.cssTicket(cc)}</style><div class="papel" style="width:${f.rollo ? f.mm + 'mm' : '100%'};max-width:100%;${f.rollo ? '' : 'padding:20px'}">${P.htmlTicket(v, cc)}</div>`;
    };
    const pintarEstado = () => {
      const cc = cfg(), e = P.estado();
      const el = $('e-imp'); el.className = 'estado-imp' + (e.ok ? ' ok' : ''); el.querySelector('span').textContent = e.t;
      $('b-conectar').hidden = !(cc.conexion === 'bluetooth' || cc.conexion === 'serial');
      $('b-conectar').textContent = cc.conexion === 'bluetooth' ? 'Buscar impresora Bluetooth' : 'Elegir impresora USB';
      const ay = {
        sistema: 'Funciona con cualquier impresora que tu equipo ya tenga instalada. En el diálogo elige tu impresora y, la primera vez, revisa que el tamaño de papel sea el correcto. En iPhone usa AirPrint.',
        bluetooth: 'Enciende la impresora y el Bluetooth del teléfono, toca "Buscar impresora Bluetooth" y elígela de la lista. Si no aparece o no imprime, usa la app RawBT (Android) o "Impresora del equipo".',
        serial: 'Conecta el cable USB, toca "Elegir impresora USB" y selecciona el puerto. Si tu impresora se instaló con controlador en Windows, usa mejor "Impresora del equipo".',
        rawbt: 'Instala la app gratuita "RawBT" desde Play Store, configura ahí tu impresora (Bluetooth, USB o WiFi) y listo: cada ticket se enviará a RawBT.',
      };
      $('ayuda-con').textContent = ay[cc.conexion] || '';
    };
    const marcar = (id, k) => main.querySelectorAll('#' + id + ' .opcion').forEach(b => b.classList.toggle('act', b.dataset.k === String(k)));

    $('o-formato').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; P.guardarConfig({ formato: b.dataset.k }); marcar('o-formato', b.dataset.k); $('c-ancho').style.display = b.dataset.k === 'otro' ? '' : 'none'; pintarPrevia(); };
    $('o-con').onclick = e => { const b = e.target.closest('[data-k]'); if (!b || b.disabled) return; P.guardarConfig({ conexion: b.dataset.k }); marcar('o-con', b.dataset.k); pintarEstado(); };
    $('i-ancho').onchange = () => { P.guardarConfig({ ancho_mm: Math.max(40, Math.min(120, Number($('i-ancho').value) || 80)) }); pintarPrevia(); };
    [['w-matricial', 'matricial'], ['w-auto', 'auto'], ['w-cortar', 'cortar'], ['w-cajon', 'cajon'], ['w-acentos', 'acentos']].forEach(([id, k]) => { $(id).onchange = () => { P.guardarConfig({ [k]: $(id).checked }); pintarPrevia(); }; });
    $('i-letra').onchange = () => { P.guardarConfig({ letra: $('i-letra').value }); pintarPrevia(); };
    $('i-copias').onchange = () => P.guardarConfig({ copias: Number($('i-copias').value) || 1 });
    $('i-cols').onchange = () => P.guardarConfig({ columnas: Math.max(0, Math.min(80, Number($('i-cols').value) || 0)) });
    $('i-margen').onchange = () => { P.guardarConfig({ margen: Math.max(0, Math.min(10, Number($('i-margen').value) || 0)) }); };
    $('i-baud').onchange = () => P.guardarConfig({ baudios: Number($('i-baud').value) || 9600 });
    $('b-conectar').onclick = () => conBoton($('b-conectar'), async () => {
      try { const n = cfg().conexion === 'bluetooth' ? await P.conectarBluetooth() : await P.conectarSerial(); toast('Listo: ' + n, 'ok'); }
      catch (e) { if (e && e.name === 'NotFoundError') toast('No se eligió ninguna impresora.', 'av'); else toast(msgError(e), 'mal', 7000); }
      pintarEstado();
    }, 'Buscando…');
    $('b-prueba').onclick = () => conBoton($('b-prueba'), async () => { await P.prueba(); pintarEstado(); }, 'Imprimiendo…');
    $('b-gaveta').onclick = () => conBoton($('b-gaveta'), () => P.abrirCajon(), 'Abriendo…');
    $('o-tema').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; N.aplicarTema(b.dataset.k); marcar('o-tema', b.dataset.k); };
    if (dueno) {
      $('b-negocio').onclick = () => window.BVistas.miNegocio();
      $('b-usuarios').onclick = () => window.BVistas.usuarios();
      // vista previa en vivo del ticket mientras se escribe
      const tkForm = () => ({ titulo: $('t-titulo').value.trim() || 'TICKET DE VENTA', encabezado: $('t-enc').value.trim(), pie: $('t-pie').value.trim(), logo: $('t-mlogo').checked, ruc: $('t-mruc').checked, direccion: $('t-mdir').checked, telefono: $('t-mtel').checked, vendedor: $('t-mven').checked, metodo: $('t-mmet').checked });
      const previaTk = () => { const m = Object.assign({}, B.cfg.metadata || {}); const ant = B.cfg.metadata; B.cfg.metadata = Object.assign(m, { basico_ticket: tkForm() }); pintarPrevia(); B.cfg.metadata = ant; };
      ['t-titulo', 't-enc', 't-pie'].forEach(id => $(id).oninput = previaTk);
      ['t-mlogo', 't-mruc', 't-mdir', 't-mtel', 't-mven', 't-mmet'].forEach(id => $(id).onchange = previaTk);
      $('t-guardar').onclick = () => conBoton($('t-guardar'), async () => {
        $('t-err').textContent = '';
        try {
          // se lee la configuración actual para no borrar otros datos guardados en "metadata"
          const actual = await leer(sb.from('configuracion_empresa').select('metadata').eq('auth_user_id', B.uid).maybeSingle());
          const meta = Object.assign({}, (actual && actual.metadata) || {}, { basico_ticket: tkForm() });
          const d = await leer(sb.from('configuracion_empresa').update({ metadata: meta }).eq('auth_user_id', B.uid).select('*').maybeSingle());
          if (!d) throw new Error('Primero guarda los datos de tu negocio en "Mi negocio".');
          B.cfg = d; toast('Ticket guardado ✅', 'ok'); pintarPrevia();
        } catch (e) { $('t-err').textContent = msgError(e); }
      }, 'Guardando…');
      $('t-logo-in').onchange = async e => {
        const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
        if (f.size > 15 * 1024 * 1024) { toast('La imagen es muy pesada (máx. 15 MB).', 'mal'); return; }
        $('t-logo').innerHTML = '<div class="giro"></div>';
        try {
          const blob = await logoComprimido(f);
          const ruta = B.uid + '/logo/logo_' + Date.now() + (blob.type === 'image/png' ? '.png' : '.jpg');
          const up = await sb.storage.from('inventario_fotos').upload(ruta, blob, { contentType: blob.type, upsert: false, cacheControl: '31536000' });
          if (up.error) throw up.error;
          const url = sb.storage.from('inventario_fotos').getPublicUrl(ruta).data.publicUrl;
          const d = await leer(sb.from('configuracion_empresa').update({ logo_principal_url: url }).eq('auth_user_id', B.uid).select('*').maybeSingle());
          if (!d) throw new Error('Primero guarda los datos de tu negocio en "Mi negocio".');
          B.cfg = d; N.pintarMarco(); toast('Logo guardado ✅', 'ok'); config(main);
        } catch (err) { toast(msgError(err), 'mal'); config(main); }
      };
      $('t-logo-quitar').onclick = async () => {
        if (!(await N.confirmar('Quitar logo', '¿Quitar el logo del sistema y de los tickets?', 'Quitar', true))) return;
        try { const d = await leer(sb.from('configuracion_empresa').update({ logo_principal_url: null }).eq('auth_user_id', B.uid).select('*').maybeSingle()); if (d) B.cfg = d; N.pintarMarco(); toast('Logo quitado', 'ok'); config(main); }
        catch (e) { toast(msgError(e), 'mal'); }
      };
    }
    pintarPrevia(); pintarEstado();
  }

  async function logoComprimido(archivo) {
    let f = archivo;
    try { if (window.N360Heic && await window.N360Heic.esHeic(f)) f = await window.N360Heic.aJpeg(f); } catch (_) {}
    if (!/^image\//.test(f.type || '') && !/\.(png|jpe?g|webp|gif|heic|heif)$/i.test(f.name || '')) throw new Error('Elige una imagen (PNG o JPG).');
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('No se pudo leer la imagen.')); i.src = url; });
      const max = 600; let w = img.naturalWidth, h = img.naturalHeight;
      if (Math.max(w, h) > max) { const k = max / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h);
      return await new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('No se pudo preparar la imagen.')), 'image/png'));
    } finally { URL.revokeObjectURL(url); }
  }

  window.BVistas = window.BVistas || {};
  window.BVistas.config = config;
})();
