/* ============================================================
   BASICO-VISTAS.JS — Negocio360 Base (plan US$5)
   Pantallas: Inicio, Vender (punto de venta), Inventario, Caja,
   Reportes, Mi negocio, Usuarios y el Tutorial de inicio.
   ============================================================ */
(function () {
  'use strict';
  const N = window.BN, B = window.B;
  const puede = x => N.puede(x);
  const { sb, esc, r2, dinero, cant, cantU, porU, rq, nombreU, leerCant, unidadDe, esPorUnidad, seFracciona, hoyISO, fechaCorta, horaCorta, iniciales, colorDe, fotoHtml, uuid, I, toast, msgError, modal, confirmar, conBoton, rpcSegura, leer, leerTodo, esDueno } = N;
  const $ = N.$;
  const LS_PEND = () => 'n360b_venta_pendiente_' + B.uid;
  // Abreviatura de la unidad de un producto para ventas y reportes ('' = se vende por unidad)
  const abDe = id => { const p = (B.productos || []).find(x => x.id === id); return p && !esPorUnidad(p) ? unidadDe(p).abreviatura : ''; };
  const conAb = (n, ab) => ab ? `${cant(n)} ${ab}` : cant(n);

  /* ---------- ayudas de cada pantalla ---------- */
  const AYUDA = {
    inicio: { ico: '🏠', t: 'Tu resumen del día', p: ['Aquí ves cuánto vendiste hoy y cuánto hay en Caja.', 'Abajo aparecen los productos que se están acabando.', 'Sigue la lista "Primeros pasos" si recién empiezas.'] },
    vender: { ico: '🛒', t: 'Cómo vender', p: ['Toca un producto para agregarlo (o búscalo, o pásalo por el lector de códigos).', 'Cambia la cantidad con − y +. Si es por libra, kilo o metro, escribe cuánto lleva o por cuánto dinero.', 'Toca "Cobrar", elige cómo paga y escribe con cuánto paga: el sistema te dice el vuelto.', 'Al terminar puedes imprimir el ticket o enviarlo por WhatsApp.'] },
    inventario: { ico: '📦', t: 'Tus productos', p: ['Toca "Nuevo producto" para agregar uno, con su foto.', 'Toca un producto para ver su existencia y registrar la mercadería que entró.', 'Los que están por acabarse se marcan en naranja; los agotados, en rojo.'] },
    caja: { ico: '💵', t: 'Tu caja del día', p: ['Al empezar el día, abre la caja con el efectivo que tienes para dar vuelto.', 'Si sacas o metes dinero que no es venta, regístralo como Salida o Entrada.', 'Al terminar, cierra la caja: cuenta el efectivo y el sistema te dice si cuadra.'] },
    fiado: { ico: '📒', t: 'Cómo funciona el fiado', p: ['Agrega a tu cliente con su teléfono y, si quieres, un límite de crédito.', 'Para fiar: en Vender, al cobrar, elige "Fiado" y el cliente. O toca "Fiar" dentro del cliente.', 'Cuando te pague, abre el cliente y toca "Recibir abono": el dinero entra a la caja y su deuda baja.', 'Con "Recordar por WhatsApp" le mandas su saldo con un toque.'] },
    config: { ico: '⚙️', t: 'Configuración', p: ['Elige el papel y cómo está conectada tu impresora, y toca "Imprimir prueba".', 'Sube tu logo y escribe los textos del ticket.', 'Cambia entre modo claro, noche o automático.'] },
    reportes: { ico: '📊', t: 'Tus números', p: ['Elige el período: hoy, esta semana, este mes…', 'Ves cuánto vendiste, cuánto ganaste y qué se vende más.', 'Si una venta estuvo mal, ábrela y anúlala: el dinero y el inventario se devuelven solos.'] },
  };
  function tip(vista) {
    let visto = false; try { visto = localStorage.getItem('n360b_tip_' + vista) === '1'; } catch (_) {}
    if (visto) return '';
    const a = AYUDA[vista]; if (!a) return '';
    return `<div class="tip" data-tip="${vista}"><span class="ico">${a.ico}</span><div><b>${esc(a.t)}</b><ol>${a.p.map(x => `<li>${esc(x)}</li>`).join('')}</ol></div><button class="cerrar" type="button" aria-label="Entendido" data-cerrar-tip>✕</button></div>`;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-cerrar-tip]'); if (!b) return;
    const t = b.closest('[data-tip]'); try { localStorage.setItem('n360b_tip_' + t.dataset.tip, '1'); } catch (_) {}
    t.remove();
  });

  /* ============================================================
     INICIO
     ============================================================ */
  async function inicio(main) {
    const dueno = esDueno(), verCostos = puede('ver.costos');
    main.innerHTML = `${tip('inicio')}
      <div class="v-cab"><div><h1>¡Hola, ${esc(B.actor ? B.actor.nombre : 'Dueño')}! 👋</h1><p>${new Date().toLocaleDateString('es-NI', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
        <div class="v-acc"><a class="btn btn-pri btn-lg" href="#vender">${I.vender}Vender</a></div></div>
      <div id="i-caja"></div>
      <div class="grid g4" id="i-kpis" style="margin-bottom:14px">${'<div class="kpi"><small>…</small><b>…</b></div>'.repeat(verCostos ? 4 : 2)}</div>
      <div class="grid g2 solo-movil-1">
        <div class="grid" style="align-content:start">
          ${dueno ? '<div class="tj"><h2>Ventas de los últimos 7 días</h2><div id="i-graf"></div></div>' : ''}
          <div class="tj"><h2>Últimas ventas <a href="#reportes" ${puede('reportes') ? '' : 'class="oculto"'}>Ver todas</a></h2><div class="lista" id="i-ventas"></div></div>
        </div>
        <div class="grid" style="align-content:start">
          ${dueno ? '<div class="tj checklist" id="i-pasos-tj"><h2>Primeros pasos</h2><div class="lista" id="i-pasos"></div></div>' : ''}
          ${puede('fiado') ? '<div class="tj"><h2>Te deben <a href="#fiado">Fiado</a></h2><div class="lista" id="i-deben"></div></div>' : ''}
          <div class="tj"><h2>Por acabarse <a href="#inventario">Inventario</a></h2><div class="lista" id="i-bajo"></div></div>
        </div>
      </div>`;
    const hoy = hoyISO();
    const hace7 = new Date(Date.now() - 6 * 864e5); const desde7 = new Date(hace7.getTime() - hace7.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    try {
      const [ventas, caja, prods] = await Promise.all([
        leerTodo(() => sb.from('ventas').select('id, numero_venta, fecha, created_at, total, costo_total, estado, metodo_pago_nombre, creado_por_nombre').eq('auth_user_id', B.uid).gte('fecha', desde7).order('created_at', { ascending: false }).order('id')),
        sb.rpc('basico_caja_estado').then(r => { if (r.error) throw r.error; return r.data; }),
        N.cargarProductos(),
      ]);
      if (main.dataset.v !== 'inicio') return;
      const vig = ventas.filter(v => v.estado !== 'anulada');
      const deHoy = vig.filter(v => String(v.fecha).slice(0, 10) === hoy);
      const totHoy = deHoy.reduce((a, v) => a + Number(v.total || 0), 0);
      const ganHoy = deHoy.reduce((a, v) => a + Number(v.total || 0) - Number(v.costo_total || 0), 0);
      // caja
      $('i-caja').innerHTML = caja && caja.abierta
        ? `<div class="b-banda ok">💵 <span>Caja abierta${caja.caja && caja.caja.abierta_por ? ' por ' + esc(caja.caja.abierta_por) : ''} desde las ${horaCorta(caja.caja.abierta_en)}</span><a class="btn btn-sm btn-sec" href="#caja">Ver caja</a></div>`
        : `<div class="b-banda av">🔒 <span><b>La caja está cerrada.</b> Ábrela para empezar a vender.</span><a class="btn btn-sm btn-pri" href="#caja">Abrir caja</a></div>`;
      const efectivo = caja && caja.abierta ? caja.efectivo_esperado : null;
      $('i-kpis').innerHTML = (verCostos ? `
        <div class="kpi ac"><span class="ki">🛒</span><small>Ventas de hoy</small><b class="num">${dinero(totHoy)}</b><em>${deHoy.length} venta${deHoy.length === 1 ? '' : 's'}</em></div>
        <div class="kpi"><span class="ki">📈</span><small>Ganancia de hoy</small><b class="num">${dinero(ganHoy)}</b><em>ventas menos costo</em></div>
        <div class="kpi"><span class="ki">💵</span><small>Efectivo en caja</small><b class="num">${efectivo == null ? '—' : dinero(efectivo)}</b><em>${efectivo == null ? 'caja cerrada' : 'debe haber'}</em></div>
        <div class="kpi"><span class="ki">📦</span><small>Productos</small><b class="num">${prods.length}</b><em>${prods.filter(p => p.tipo === 'producto' && Number(p.stock_actual) <= 0).length} agotados</em></div>`
        : `<div class="kpi ac"><span class="ki">🛒</span><small>Ventas de hoy</small><b class="num">${dinero(totHoy)}</b><em>${deHoy.length} ventas</em></div>
           <div class="kpi"><span class="ki">💵</span><small>Efectivo en caja</small><b class="num">${efectivo == null ? '—' : dinero(efectivo)}</b><em>${efectivo == null ? 'caja cerrada' : 'debe haber'}</em></div>`);
      $('i-kpis').className = 'grid ' + (verCostos ? 'g4' : 'g2');
      // gráfico
      if (dueno) {
        const dias = [];
        for (let i = 6; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5); const iso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); dias.push({ iso, et: d.toLocaleDateString('es-NI', { weekday: 'short' }).replace('.', ''), t: 0 }); }
        vig.forEach(v => { const d = dias.find(x => x.iso === String(v.fecha).slice(0, 10)); if (d) d.t += Number(v.total || 0); });
        $('i-graf').innerHTML = barras(dias.map(d => ({ et: d.et, v: d.t, hoy: d.iso === hoy })));
      }
      // últimas ventas
      $('i-ventas').innerHTML = ventas.slice(0, 6).map(v => `<div class="fila"><div class="t"><b>${esc(v.numero_venta || 'Venta')}</b><small>${horaCorta(v.created_at)} · ${fechaCorta(v.created_at)} · ${esc(v.metodo_pago_nombre || '')}${v.estado === 'anulada' ? ' · <span class="pill mal">Anulada</span>' : ''}</small></div><span class="m num">${dinero(v.total)}</span></div>`).join('')
        || '<div class="vacio"><b>🧾</b>Todavía no hay ventas.<br><a href="#vender">Haz tu primera venta</a></div>';
      // por acabarse
      const bajos = prods.filter(p => p.tipo === 'producto' && Number(p.stock_actual) <= Math.max(Number(p.stock_minimo) || 0, 0) + 0.0001 || (p.tipo === 'producto' && Number(p.stock_minimo) > 0 && Number(p.stock_actual) <= Number(p.stock_minimo)))
        .sort((a, b) => Number(a.stock_actual) - Number(b.stock_actual)).slice(0, 8);
      $('i-bajo').innerHTML = bajos.map(p => `<div class="fila">${fotoHtml(p)}<div class="t"><b>${esc(p.nombre)}</b><small>Mínimo: ${cantU(p.stock_minimo || 0, p)}</small></div><span class="pill ${Number(p.stock_actual) <= 0 ? 'mal' : 'av'}">${Number(p.stock_actual) <= 0 ? 'Agotado' : 'Quedan ' + cantU(p.stock_actual, p)}</span></div>`).join('')
        || '<div class="vacio"><b>✅</b>Todo tu inventario está bien.</div>';
      if (puede('fiado')) sb.rpc('basico_fiado_clientes').then(({ data }) => {
        const el = $('i-deben'); if (!el) return;
        const d = (data || []).filter(c => Number(c.deuda) > 0.004);
        const tot = d.reduce((a, c) => a + Number(c.deuda), 0);
        el.innerHTML = d.length ? `<div class="fila"><div class="t"><b>Total por cobrar</b><small>${d.length} cliente${d.length === 1 ? '' : 's'}</small></div><span class="m num" style="color:var(--mal)">${dinero(tot)}</span></div>` +
          d.slice(0, 4).map(c => `<div class="fila"><span class="b-av" style="background:${colorDe(c.nombre)}">${esc(iniciales(c.nombre))}</span><div class="t"><b>${esc(c.nombre)}</b></div><span class="m num">${dinero(c.deuda)}</span></div>`).join('')
          : '<div class="vacio"><b>🎉</b>Nadie te debe.</div>';
      }).catch(() => {});
      // primeros pasos
      if (dueno) {
        let cerroAlguna = !!(caja && caja.ultima);
        const pasos = [
          { ok: !!B.cfg.nombre_comercial, t: 'Pon el nombre de tu negocio', a: 'negocio' },
          { ok: prods.length > 0, t: 'Agrega tus productos (con foto)', h: '#inventario' },
          { ok: !!(caja && (caja.abierta || caja.ultima)), t: 'Abre la caja del día', h: '#caja' },
          { ok: ventas.length > 0, t: 'Haz tu primera venta', h: '#vender' },
          { ok: cerroAlguna, t: 'Cierra la caja al terminar el día', h: '#caja' },
        ];
        const hechos = pasos.filter(p => p.ok).length;
        if (hechos === pasos.length) { $('i-pasos-tj').remove(); }
        else $('i-pasos').innerHTML = `<div style="font-size:13px;color:var(--tx2);margin-bottom:6px">${hechos} de ${pasos.length} listos</div>` + pasos.map(p => `
          <div class="fila ${p.ok ? 'hecho' : ''}">${p.ok ? '<span class="hecho">✓</span>' : '<span class="pend"></span>'}<div class="t"><b>${esc(p.t)}</b></div>${p.ok ? '' : (p.a ? `<button class="btn btn-sm btn-sec" type="button" data-paso="${p.a}">Hacer</button>` : `<a class="btn btn-sm btn-sec" href="${p.h}">Ir</a>`)}</div>`).join('');
        const bp = main.querySelector('[data-paso="negocio"]'); if (bp) bp.onclick = () => miNegocio();
      }
    } catch (e) {
      $('i-kpis').innerHTML = `<div class="b-banda mal" style="grid-column:1/-1">${esc(msgError(e))}</div>`;
    }
  }
  function barras(datos) {
    const max = Math.max(1, ...datos.map(d => d.v));
    return `<div class="barras">${datos.map(d => `<div class="bar${d.hoy ? ' hoy' : ''}" title="${esc(d.et)}: ${esc(dinero(d.v))}"><span>${d.v ? esc(abreviar(d.v)) : ''}</span><i style="height:${Math.max(2, Math.round(d.v / max * 100))}%"></i><small>${esc(d.et)}</small></div>`).join('')}</div>`;
  }
  function abreviar(v) { v = Number(v) || 0; if (v >= 1e6) return (v / 1e6).toFixed(1).replace('.0', '') + 'M'; if (v >= 1e4) return Math.round(v / 1e3) + 'k'; if (v >= 1e3) return (v / 1e3).toFixed(1).replace('.0', '') + 'k'; return String(Math.round(v)); }

  /* ============================================================
     VENDER (punto de venta)
     ============================================================ */
  const V = { carrito: [], cat: '', q: '', clave: null, caja: null, guardando: false, desc: null, cliente: null };
  // Totales con descuentos: subtotal (precios de la venta), descuento general y total
  function totales() {
    const sub = r2(V.carrito.reduce((a, it) => a + r2(it.cantidad * it.precio), 0));
    let d = 0;
    if (V.desc && sub > 0) d = V.desc.modo === 'porcentaje' ? r2(sub * Math.min(100, Math.max(0, V.desc.valor)) / 100) : r2(Math.min(sub, Math.max(0, V.desc.valor)));
    return { sub, desc: d, total: r2(sub - d) };
  }
  function buscarPorCodigo(t) {
    t = String(t || '').trim().toLowerCase(); if (!t) return null;
    return B.productos.find(p => (p.codigo_barras && p.codigo_barras.trim().toLowerCase() === t) || (p.sku && p.sku.trim().toLowerCase() === t)) || null;
  }
  function pendiente() { try { return JSON.parse(localStorage.getItem(LS_PEND()) || 'null'); } catch (_) { return null; } }
  function guardarPendiente(p) { try { if (p) localStorage.setItem(LS_PEND(), JSON.stringify(p)); else localStorage.removeItem(LS_PEND()); } catch (_) {} }

  async function vender(main) {
    main.classList.add('con-barra');
    main.innerHTML = `${tip('vender')}<div id="v-avisos"></div>
      <div class="pos">
        <div class="pos-izq">
          <div class="pos-buscar"><input class="inp" id="v-q" type="search" placeholder="Buscar producto o escanear código…" autocomplete="off" enterkeyhint="search" aria-label="Buscar producto">
            ${window.BEscaner && BEscaner.disponible() ? `<button class="btn btn-sec btn-escanear" type="button" id="v-esc" title="Escanear con la cámara" aria-label="Escanear con la cámara">${I.escaner}<span>Escanear</span></button>` : ''}</div>
          <div id="v-cliente-banda"></div>
          <div class="chips" id="v-cats"></div>
          <div class="pos-grid" id="v-grid"><div class="vacio" style="grid-column:1/-1"><div class="giro" style="margin:20px auto"></div></div></div>
        </div>
        <aside class="tj carrito" id="v-carrito" aria-label="Carrito"></aside>
      </div>
      <div class="pos-movil-bar" id="v-barra"></div>
      <div class="velo" id="v-velo"></div>`;
    $('v-velo').onclick = () => abrirCarritoMovil(false);
    const q = $('v-q');
    q.value = V.q;
    q.oninput = () => { V.q = q.value; pintarProductos(); };
    q.onkeydown = e => {
      if (e.key !== 'Enter') return;
      const t = q.value.trim().toLowerCase(); if (!t) return;
      const exacto = buscarPorCodigo(t);
      const lista = filtrados();
      const p = exacto || (lista.length === 1 ? lista[0] : null);
      if (p) { agregar(p.id); q.value = ''; V.q = ''; pintarProductos(); }
      else if (!lista.length) toast('No se encontró ese producto', 'av');
    };
    const be = $('v-esc');
    if (be) be.onclick = () => BEscaner.abrir({ titulo: 'Escanear para vender', continuo: true, alLeer: codigo => {
      const p = buscarPorCodigo(codigo);
      if (!p) { toast(`No hay ningún producto con el código ${codigo}`, 'av'); return true; }
      const antes = (V.carrito.find(x => x.id === p.id) || { cantidad: 0 }).cantidad;
      agregar(p.id);
      const ahora = (V.carrito.find(x => x.id === p.id) || { cantidad: 0 }).cantidad;
      if (ahora > antes) toast(`+1 ${p.nombre} · Total ${dinero(totales().total)}`, 'ok', 1600);
      return true;
    } });
    pintarCarrito();
    try {
      const [prods, caja] = await Promise.all([N.cargarProductos(), sb.rpc('basico_caja_estado').then(r => r.error ? null : r.data)]);
      V.caja = caja;
      if (main.dataset.v !== 'vender') return;
      // ajusta el carrito a lo que hay ahora
      V.carrito = V.carrito.filter(it => prods.some(p => p.id === it.id));
      pintarCats(); pintarProductos(); pintarCarrito(); pintarAvisosVender();
      if (window.matchMedia('(min-width:1024px)').matches) setTimeout(() => q.focus(), 50);
    } catch (e) { $('v-grid').innerHTML = `<div class="b-banda mal" style="grid-column:1/-1">${esc(msgError(e))}</div>`; }
    reintentarPendiente();
  }
  function pintarAvisosVender() {
    const el = $('v-avisos'); if (!el) return;
    const p = pendiente();
    let h = '';
    if (p) h += `<div class="b-banda av">⏳ <span><b>Hay una venta de ${dinero(p.total)} esperando confirmación.</b> Se confirmará sola cuando haya internet. No la vuelvas a cobrar.</span><button class="btn btn-sm btn-sec" type="button" id="v-reint">Confirmar ahora</button></div>`;
    if (V.caja && !V.caja.abierta) h += puede('caja.abrir') ? `<div class="b-banda av">🔒 <span><b>La caja está cerrada.</b> Ábrela para poder cobrar.</span><button class="btn btn-sm btn-pri" type="button" id="v-abrir">Abrir caja</button></div>`
      : `<div class="b-banda av">🔒 <span><b>La caja está cerrada.</b> Pídele al dueño o encargado que la abra para poder cobrar.</span></div>`;
    el.innerHTML = h;
    const cb = $('v-cliente-banda');
    if (cb) {
      cb.innerHTML = V.cliente ? `<div class="b-banda info">📒 <span>Esta venta se fiará a <b>${esc(V.cliente.nombre)}</b>${V.cliente.deuda > 0 ? ` (ya debe ${dinero(V.cliente.deuda)})` : ''}.</span><button class="btn btn-sm btn-sec" type="button" id="v-quitar-cli">Quitar</button></div>` : '';
      const qc = $('v-quitar-cli'); if (qc) qc.onclick = () => { V.cliente = null; pintarAvisosVender(); };
    }
    const r = $('v-reint'); if (r) r.onclick = () => conBoton(r, () => reintentarPendiente(true));
    const a = $('v-abrir'); if (a) a.onclick = () => abrirCaja(() => { sb.rpc('basico_caja_estado').then(x => { V.caja = x.data; pintarAvisosVender(); pintarCarrito(); }); });
  }
  function filtrados() {
    const t = V.q.trim().toLowerCase();
    return B.productos.filter(p => (!V.cat || (p.categoria || 'Otros') === V.cat) &&
      (!t || p.nombre.toLowerCase().includes(t) || (p.codigo_barras || '').toLowerCase().includes(t) || (p.sku || '').toLowerCase().includes(t)));
  }
  function pintarCats() {
    const cats = [...new Set(B.productos.map(p => p.categoria || 'Otros'))].sort((a, b) => a.localeCompare(b));
    const el = $('v-cats'); if (!el) return;
    if (cats.length < 2) { el.innerHTML = ''; return; }
    el.innerHTML = `<button class="chip ${!V.cat ? 'act' : ''}" type="button" data-c="">Todos</button>` + cats.map(c => `<button class="chip ${V.cat === c ? 'act' : ''}" type="button" data-c="${esc(c)}">${esc(c)}</button>`).join('');
    el.onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; V.cat = b.dataset.c; pintarCats(); pintarProductos(); };
  }
  function pintarProductos() {
    const el = $('v-grid'); if (!el) return;
    const lista = filtrados();
    if (!B.productos.length) { el.innerHTML = `<div class="vacio" style="grid-column:1/-1"><b>📦</b>Aún no tienes productos.<br><br>${puede('inv.editar') ? '<a class="btn btn-pri" href="#inventario">Agregar productos</a>' : 'Pídele al dueño que agregue productos.'}</div>`; return; }
    if (!lista.length) { el.innerHTML = '<div class="vacio" style="grid-column:1/-1"><b>🔎</b>No hay productos con esa búsqueda.</div>'; return; }
    el.innerHTML = lista.slice(0, 300).map(p => {
      const enC = V.carrito.find(x => x.id === p.id);
      const esProd = p.tipo === 'producto', stk = Number(p.stock_actual) || 0;
      const agot = esProd && stk <= 0;
      return `<button class="prod${agot ? ' agotado' : ''}" type="button" data-id="${esc(p.id)}" ${agot ? 'aria-disabled="true"' : ''}>
        ${fotoHtml(p, 'pf')}
        ${esProd ? `<span class="stk pill ${agot ? 'mal' : (Number(p.stock_minimo) > 0 && stk <= Number(p.stock_minimo) ? 'av' : '')}">${agot ? 'Agotado' : cantU(stk, p)}</span>` : ''}
        ${enC ? `<span class="cnt">${cant(enC.cantidad)}</span>` : ''}
        <div class="pi"><b>${esc(p.nombre)}</b><strong class="num">${dinero(p.precio)}${porU(p) ? `<small class="por-u">${esc(porU(p))}</small>` : ''}</strong></div></button>`;
    }).join('');
    el.onclick = e => { const b = e.target.closest('[data-id]'); if (b) agregar(b.dataset.id); };
  }
  function agregar(id) {
    if (pendiente()) { toast('Primero espera a que se confirme la venta pendiente.', 'av'); return; }
    const p = B.productos.find(x => x.id === id); if (!p) return;
    const it = V.carrito.find(x => x.id === id);
    // Por libra, litro, metro…: se pregunta cuánto lleva (o por cuánto dinero)
    if (seFracciona(p)) {
      if (!it && p.tipo === 'producto' && !(Number(p.stock_actual) > 0)) { toast(`${p.nombre} está agotado`, 'av'); return; }
      pedirCantidad(p); return;
    }
    const actual = it ? it.cantidad : 0;
    if (p.tipo === 'producto' && actual + 1 > (Number(p.stock_actual) || 0)) { toast(Number(p.stock_actual) > 0 ? `Solo hay ${cant(p.stock_actual)} de ${p.nombre}` : `${p.nombre} está agotado`, 'av'); return; }
    if (it) it.cantidad += 1; else V.carrito.push({ id: p.id, nombre: p.nombre, precio: Number(p.precio) || 0, lista: Number(p.precio) || 0, costo: Number(p.costo) || 0, cantidad: 1, tipo: p.tipo, sku: p.sku || null, ab: esPorUnidad(p) ? '' : unidadDe(p).abreviatura, fr: false });
    if (navigator.vibrate) navigator.vibrate(12);
    pintarProductos(); pintarCarrito();
  }
  // Teclado de cantidad para productos por peso / medida: "1.5 lb" o "C$ 50 de queso"
  function pedirCantidad(p) {
    const u = unidadDe(p), ab = u.abreviatura, pl = nombreU(p, true), precio = Number(p.precio) || 0;
    const it = V.carrito.find(x => x.id === p.id);
    const esProd = p.tipo === 'producto', hay = Number(p.stock_actual) || 0;
    const prEf = it ? it.precio : precio;   // respeta un precio especial ya puesto
    let modo = 'cant';
    const rapCant = [['¼', 0.25], ['½', 0.5], ['¾', 0.75], ['1', 1], ['2', 2], ['5', 5]];
    const rapMonto = [10, 20, 50, 100, 200, 500];
    const m = modal({
      titulo: p.nombre,
      html: `<div class="kp-cab">${fotoHtml(p)}<div><b class="num">${dinero(prEf)} <small>por ${esc(nombreU(p))}</small></b>${esProd ? `<small>Hay ${esc(cantU(hay, p))}</small>` : ''}</div></div>
        <div class="kp-modos" role="tablist"><button type="button" class="act" data-kmodo="cant" role="tab">⚖️ Cantidad (${esc(ab)})</button><button type="button" data-kmodo="monto" role="tab" ${prEf > 0 ? '' : 'disabled'}>💵 Por monto (${N.simbolo()})</button></div>
        <label class="campo" style="margin-bottom:8px"><span id="kp-lbl">¿Cuántas ${esc(pl)} lleva?</span><div class="inp-pre"><i id="kp-pre">${esc(ab)}</i><input class="inp grande num" id="kp-v" type="text" inputmode="decimal" autocomplete="off" placeholder="0" value="${it ? esc(String(it.cantidad)) : ''}" aria-label="Cantidad"></div></label>
        <div class="kp-rap" id="kp-rap"></div>
        <div class="kp-res" id="kp-res" aria-live="polite"></div><div class="err" id="kp-err"></div>`,
      pie: `${it ? '<button class="btn btn-ghost" type="button" id="kp-quitar" style="color:var(--mal)">Quitar</button>' : ''}<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="kp-ok">${it ? 'Actualizar' : 'Agregar'}</button>`,
    });
    const inp = m.q('#kp-v');
    // Cantidad que corresponde a un monto: la de 3 decimales que más se acerca al dinero pedido
    const deMonto = mon => { const base = Math.round(mon / prEf * 1000) / 1000; let mejor = base; [base - 0.001, base + 0.001].forEach(q => { if (q > 0 && Math.abs(r2(q * prEf) - mon) < Math.abs(r2(mejor * prEf) - mon)) mejor = Math.round(q * 1000) / 1000; }); return mejor; };
    const calc = () => { const v = leerCant(inp.value); if (!(v > 0)) return null; return modo === 'monto' ? { q: deMonto(v), pedido: r2(v) } : { q: rq(v, p) }; };
    const pintarRap = () => {
      m.q('#kp-rap').innerHTML = (modo === 'cant' ? rapCant.map(([t, v]) => `<button type="button" data-rv="${v}">${t}<small>${esc(ab)}</small></button>`) : rapMonto.map(v => `<button type="button" data-rv="${v}"><small>${N.simbolo()}</small>${v}</button>`)).join('');
    };
    const pintar = () => {
      const r = calc(), res = m.q('#kp-res'); m.q('#kp-err').textContent = '';
      if (!r || !(r.q > 0)) { res.innerHTML = modo === 'monto' ? `Escribe cuánto dinero quiere el cliente y te digo cuánto darle.` : `Escribe la cantidad. Puedes usar decimales o fracciones: 1.5 · 1/2 · 1 1/4`; res.className = 'kp-res'; return; }
      const sub = r2(r.q * prEf), falta = esProd && r.q > hay + 0.0005;
      res.className = 'kp-res ' + (falta ? 'mal' : 'ok');
      res.innerHTML = falta ? `⚠️ Solo hay <b>${esc(cantU(hay, p))}</b>.`
        : `<span><b class="num">${esc(cant(r.q))} ${esc(ab)}</b> × ${dinero(prEf)}</span><b class="num kp-total">${dinero(sub)}</b>${r.pedido != null && Math.abs(sub - r.pedido) >= 0.005 ? `<small>Lo más cercano a ${dinero(r.pedido)} con la balanza (3 decimales).</small>` : ''}`;
    };
    const ponerModo = md => {
      const r = calc(); modo = md;
      m.qa('[data-kmodo]').forEach(b => b.classList.toggle('act', b.dataset.kmodo === md));
      m.q('#kp-lbl').textContent = md === 'monto' ? '¿Cuánto dinero quiere?' : `¿Cuántas ${pl} lleva?`;
      m.q('#kp-pre').textContent = md === 'monto' ? N.simbolo() : ab;
      // conserva lo escrito convirtiéndolo: 1.5 lb ⇄ C$ 120
      if (r && r.q > 0) inp.value = md === 'monto' ? String(r2(r.q * prEf)) : String(r.q); 
      pintarRap(); pintar(); inp.focus();
    };
    m.qa('[data-kmodo]').forEach(b => b.onclick = () => { if (!b.disabled) ponerModo(b.dataset.kmodo); });
    m.q('#kp-rap').onclick = e => { const b = e.target.closest('[data-rv]'); if (!b) return; inp.value = b.dataset.rv; pintar(); inp.focus(); };
    inp.oninput = pintar;
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); m.q('#kp-ok').click(); } };
    const qb = m.q('#kp-quitar'); if (qb) qb.onclick = () => { V.carrito = V.carrito.filter(x => x !== it); m.cerrar(); pintarCarrito(); pintarProductos(); if (!V.carrito.length) abrirCarritoMovil(false); };
    m.q('#kp-ok').onclick = () => {
      if (pendiente()) { m.q('#kp-err').textContent = 'Primero espera a que se confirme la venta pendiente.'; return; }
      const r = calc();
      if (!r || !(r.q > 0)) { m.q('#kp-err').textContent = modo === 'monto' ? 'Escribe el monto.' : 'Escribe una cantidad válida.'; inp.focus(); return; }
      if (r.q > 100000) { m.q('#kp-err').textContent = 'La cantidad es demasiado grande.'; return; }
      if (esProd && r.q > hay + 0.0005) { m.q('#kp-err').textContent = `Solo hay ${cantU(hay, p)} de ${p.nombre}.`; return; }
      if (it) it.cantidad = r.q;
      else V.carrito.push({ id: p.id, nombre: p.nombre, precio, lista: precio, costo: Number(p.costo) || 0, cantidad: r.q, tipo: p.tipo, sku: p.sku || null, ab, fr: true });
      if (navigator.vibrate) navigator.vibrate(12);
      m.cerrar(); pintarProductos(); pintarCarrito();
    };
    pintarRap(); pintar();
    setTimeout(() => { try { inp.focus(); inp.select(); } catch (_) {} }, 60);
  }
  function totalCarrito() { return totales().total; }
  function pintarCarrito() {
    const el = $('v-carrito'); if (!el) return;
    const n = V.carrito.reduce((a, it) => a + (it.fr ? 1 : Number(it.cantidad)), 0), T = totales(), tot = T.total;
    const cajaCerrada = V.caja && !V.caja.abierta;
    el.innerHTML = `<div class="carrito-cab"><b>Venta actual</b>${V.carrito.length ? '<button class="btn btn-sm btn-ghost" type="button" id="v-vaciar">Vaciar</button>' : ''}<button class="b-icono solo-movil" type="button" id="v-cerrar-car" aria-label="Cerrar" style="${window.matchMedia('(min-width:1024px)').matches ? 'display:none' : ''}">${I.x}</button></div>
      <div class="carrito-items">${V.carrito.map(it => `
        <div class="ci" data-id="${esc(it.id)}"><div class="t"><b>${esc(it.nombre)}</b>${puede('vender.descuento')
          ? `<button type="button" class="ci-precio num" data-precio title="Cambiar precio">${dinero(it.precio)} ${it.ab ? '/' + esc(it.ab) : 'c/u'} ✎</button>` : `<small class="num">${dinero(it.precio)} ${it.ab ? '/' + esc(it.ab) : 'c/u'}</small>`}${it.precio !== it.lista ? `<small class="ci-esp">Precio especial (antes ${dinero(it.lista)})</small>` : ''}</div>
          ${it.fr ? `<div class="cant cant-u"><button type="button" class="kp-abrir num" data-kp aria-label="Cambiar cantidad">${esc(cant(it.cantidad))} ${esc(it.ab)} ✎</button><button type="button" data-quitar aria-label="Quitar ${esc(it.nombre)}">✕</button></div>`
            : `<div class="cant"><button type="button" data-m="-1" aria-label="Quitar uno">−</button><input type="number" inputmode="decimal" min="0" step="any" value="${it.cantidad}" aria-label="Cantidad"><button type="button" data-m="1" aria-label="Agregar uno">+</button></div>`}
          <span class="sub num">${dinero(r2(it.cantidad * it.precio))}</span></div>`).join('') || '<div class="vacio"><b>🛒</b>Toca un producto para agregarlo.</div>'}</div>
      <div class="carrito-pie">${V.carrito.length && (T.desc > 0 || puede('vender.descuento')) ? `<div class="sub-fila"><span>Subtotal</span><span class="num">${dinero(T.sub)}</span></div>` : ''}
        ${T.desc > 0 ? `<div class="sub-fila desc"><span>Descuento${V.desc.modo === 'porcentaje' ? ' ' + V.desc.valor + '%' : ''}${V.desc.motivo ? ' · ' + esc(V.desc.motivo) : ''} <button type="button" class="lnk" id="v-quitar-desc">Quitar</button></span><span class="num">− ${dinero(T.desc)}</span></div>` : ''}
        ${V.carrito.length && puede('vender.descuento') && !T.desc ? `<button type="button" class="lnk" id="v-desc" style="margin:2px 0 6px">🏷️ Hacer un descuento</button>` : ''}
        <div class="total-fila"><span>Total (${cant(n)} artículo${n === 1 ? '' : 's'})</span><b class="num">${dinero(tot)}</b></div>
        <button class="btn btn-pri btn-lg btn-blq" type="button" id="v-cobrar" ${!V.carrito.length || !B.online || cajaCerrada || pendiente() ? 'disabled' : ''}>${!B.online ? 'Sin internet: no se puede cobrar' : cajaCerrada ? 'Abre la caja para cobrar' : 'Cobrar ' + dinero(tot)}</button></div>`;
    const bar = $('v-barra');
    if (bar) bar.innerHTML = V.carrito.length ? `<button class="btn btn-pri" type="button" id="v-ver-car"><span>🛒 Ver venta (${cant(n)})</span><b class="num">${dinero(tot)}</b></button>` : '';
    const vb = $('v-ver-car'); if (vb) vb.onclick = () => abrirCarritoMovil(true);
    const cc = $('v-cerrar-car'); if (cc) cc.onclick = () => abrirCarritoMovil(false);
    const vac = $('v-vaciar'); if (vac) vac.onclick = async () => { if (await confirmar('Vaciar venta', '¿Quitar todos los productos de esta venta?', 'Vaciar', true)) { V.carrito = []; V.desc = null; pintarCarrito(); pintarProductos(); abrirCarritoMovil(false); } };
    const cob = $('v-cobrar'); if (cob) cob.onclick = () => cobrar();
    const bd = $('v-desc'); if (bd) bd.onclick = () => pedirDescuento();
    const qd = $('v-quitar-desc'); if (qd) qd.onclick = () => { V.desc = null; pintarCarrito(); };
    el.querySelectorAll('.ci').forEach(row => {
      const id = row.dataset.id, it = V.carrito.find(x => x.id === id), p = B.productos.find(x => x.id === id);
      row.querySelectorAll('[data-m]').forEach(b => b.onclick = () => cambiarCant(it, p, r2(it.cantidad + Number(b.dataset.m))));
      const inp = row.querySelector('input');
      if (inp) inp.onchange = () => cambiarCant(it, p, Number(String(inp.value).replace(',', '.')));
      const kp = row.querySelector('[data-kp]'); if (kp) kp.onclick = () => { if (p) pedirCantidad(p); else toast('Este producto ya no está en el inventario. Quítalo de la venta.', 'av'); };
      const qx = row.querySelector('[data-quitar]'); if (qx) qx.onclick = () => cambiarCant(it, p, 0);
      const bp = row.querySelector('[data-precio]'); if (bp) bp.onclick = () => precioEspecial(it);
    });
  }
  // Precio especial para un producto de esta venta (no cambia el precio del inventario)
  function precioEspecial(it) {
    const verCostos = puede('ver.costos');
    const m = modal({
      titulo: 'Precio especial',
      html: `<p style="color:var(--tx2);font-size:14px;margin-bottom:12px"><b>${esc(it.nombre)}</b> · precio normal ${dinero(it.lista)}${verCostos ? ` · costo ${dinero(it.costo)}` : ''}</p>
        <label class="campo"><span>Precio para esta venta (cada uno)</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp grande num" id="pe-v" inputmode="decimal" value="${it.precio}" autofocus></div><small>Solo cambia en esta venta. El precio del inventario no cambia.</small></label>
        <div class="b-banda av" id="pe-av" hidden></div><div class="err" id="pe-err"></div>`,
      pie: `${it.precio !== it.lista ? '<button class="btn btn-ghost" type="button" id="pe-norm">Volver al normal</button>' : ''}<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="pe-ok">Aplicar</button>`,
    });
    const val = () => { const v = String(m.q('#pe-v').value).replace(/[^\d.,]/g, '').replace(',', '.'); return v === '' ? NaN : Number(v); };
    m.q('#pe-v').oninput = () => { const v = val(), av = m.q('#pe-av'); av.hidden = !(verCostos && v >= 0 && v < it.costo); av.textContent = `⚠️ Es menor que el costo: pierdes ${dinero(r2(it.costo - v))} en cada uno.`; };
    m.q('#pe-v').onkeydown = e => { if (e.key === 'Enter') m.q('#pe-ok').click(); };
    m.q('#pe-ok').onclick = () => { const v = val(); if (!(v >= 0) || v > 100000000) { m.q('#pe-err').textContent = 'Escribe un precio válido.'; return; } it.precio = r2(v); m.cerrar(); pintarCarrito(); };
    const pn = m.q('#pe-norm'); if (pn) pn.onclick = () => { it.precio = it.lista; m.cerrar(); pintarCarrito(); };
  }
  // Descuento a toda la venta (monto o porcentaje)
  function pedirDescuento() {
    const T = totales();
    let modo = 'monto';
    const m = modal({
      titulo: 'Descuento a la venta',
      html: `<p style="color:var(--tx2);font-size:14px;margin-bottom:12px">Subtotal: <b class="num">${dinero(T.sub)}</b></p>
        <div class="opciones" style="grid-template-columns:1fr 1fr;margin-bottom:12px"><button type="button" class="opcion act" data-modo="monto"><b>${N.simbolo()} Monto</b><small>Ej.: ${N.simbolo()}10 menos</small></button><button type="button" class="opcion" data-modo="porcentaje"><b>% Porcentaje</b><small>Ej.: 10% menos</small></button></div>
        <label class="campo"><span id="ds-lbl">¿Cuánto descontar?</span><input class="inp grande num" id="ds-v" inputmode="decimal" placeholder="0" autofocus></label>
        <label class="campo"><span>Motivo (opcional)</span><input class="inp" id="ds-mot" maxlength="80" placeholder="Ej.: cliente frecuente"></label>
        <div class="b-banda info" id="ds-prev" style="margin:0">Total con descuento: <b class="num">${dinero(T.sub)}</b></div><div class="err" id="ds-err" style="margin-top:8px"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="ds-ok">Aplicar descuento</button>`,
    });
    const val = () => { const v = String(m.q('#ds-v').value).replace(/[^\d.,]/g, '').replace(',', '.'); return v === '' ? NaN : Number(v); };
    const calc = () => { const v = val(); if (!(v > 0)) return 0; return modo === 'porcentaje' ? r2(T.sub * Math.min(v, 100) / 100) : r2(Math.min(v, T.sub)); };
    const prev = () => { m.q('#ds-prev').innerHTML = `Descuento: <b class="num">${dinero(calc())}</b> · Total: <b class="num">${dinero(r2(T.sub - calc()))}</b>`; };
    m.qa('[data-modo]').forEach(b => b.onclick = () => { modo = b.dataset.modo; m.qa('[data-modo]').forEach(x => x.classList.toggle('act', x === b)); m.q('#ds-lbl').textContent = modo === 'porcentaje' ? '¿Qué porcentaje?' : '¿Cuánto descontar?'; prev(); });
    m.q('#ds-v').oninput = prev;
    m.q('#ds-ok').onclick = () => {
      const v = val();
      if (!(v > 0)) { m.q('#ds-err').textContent = 'Escribe el descuento.'; return; }
      if (modo === 'porcentaje' && v > 100) { m.q('#ds-err').textContent = 'El porcentaje no puede pasar de 100.'; return; }
      if (modo === 'monto' && v > T.sub) { m.q('#ds-err').textContent = 'El descuento no puede ser mayor que el subtotal.'; return; }
      V.desc = { modo, valor: r2(v), motivo: m.q('#ds-mot').value.trim().slice(0, 80) };
      m.cerrar(); pintarCarrito();
    };
  }
  function cambiarCant(it, p, n) {
    if (!it) return;
    if (!(n > 0)) { V.carrito = V.carrito.filter(x => x !== it); }
    else if (p && p.tipo === 'producto' && n > (Number(p.stock_actual) || 0)) { toast(`Solo hay ${cant(p.stock_actual)} de ${p.nombre}`, 'av'); it.cantidad = Math.max(1, Math.min(it.cantidad, Number(p.stock_actual) || 0)); }
    else it.cantidad = r2(n);
    pintarCarrito(); pintarProductos();
    if (!V.carrito.length) abrirCarritoMovil(false);
  }
  function abrirCarritoMovil(ab) {
    const c = $('v-carrito'), v = $('v-velo'); if (!c) return;
    c.classList.toggle('abierto', !!ab); v.classList.toggle('vis', !!ab);
    document.body.style.overflow = ab ? 'hidden' : '';
  }
  window.addEventListener('n360b-red', () => { if (B.vista === 'vender') { pintarCarrito(); } });
  window.addEventListener('n360b-online', () => reintentarPendiente());

  // Clientes para fiar (con su deuda), en caché corta
  let _clis = null, _clisT = 0;
  async function clientesFiado(forzar) {
    if (!forzar && _clis && Date.now() - _clisT < 30000) return _clis;
    _clis = await leer(sb.rpc('basico_fiado_clientes')); _clisT = Date.now(); return _clis;
  }
  function cobrar() {
    if (V.guardando || !V.carrito.length) return;
    if (!B.online) { toast('Sin internet: espera a que vuelva para cobrar.', 'mal'); return; }
    const T = totales(), tot = T.total;
    const metodos = B.metodos.length ? B.metodos : [{ id: null, nombre: 'Efectivo' }];
    const FIADO = { id: '__fiado', nombre: 'Fiado' };
    const conFiado = puede('fiado') && tot > 0;
    let met = V.cliente && conFiado ? FIADO : (metodos.find(m => /efectivo/i.test(m.nombre)) || metodos[0]);
    let cli = V.cliente && conFiado ? V.cliente : null;
    const icoM = n => /efectivo/i.test(n) ? '💵' : /tarjeta/i.test(n) ? '💳' : /transfer/i.test(n) ? '🏦' : /paypal/i.test(n) ? '🅿️' : n === 'Fiado' ? '📒' : '🧾';
    const billetes = B.cfg.moneda === 'USD' ? [1, 5, 10, 20, 50, 100] : [50, 100, 200, 500, 1000];
    const lista = metodos.slice(0, 5).concat(conFiado ? [FIADO] : []);
    const m = modal({
      titulo: 'Cobrar',
      html: `<div style="text-align:center;margin-bottom:16px"><div style="color:var(--tx2);font-weight:600;font-size:14px">Total a cobrar</div><div style="font:800 40px var(--fh)" class="num">${dinero(tot)}</div>
          ${T.desc > 0 ? `<div style="color:var(--ok);font-weight:600;font-size:13px">Incluye descuento de ${dinero(T.desc)}</div>` : ''}</div>
        <div class="campo"><span>¿Cómo paga?</span><div class="metodos">${lista.map(x => `<button type="button" class="metodo ${x === met ? 'act' : ''}" data-m="${esc(x.id || '')}"><span>${icoM(x.nombre)}</span>${esc(x.nombre)}</button>`).join('')}</div></div>
        <div id="c-ef">
          <label class="campo"><span>¿Con cuánto paga?</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp grande num" id="c-rec" type="text" inputmode="decimal" placeholder="${r2(tot)}" autocomplete="off" autofocus></div></label>
          <div class="billetes" style="margin-bottom:12px"><button type="button" data-b="exacto">Exacto</button>${billetes.filter(b => b >= tot * 0.2).slice(0, 5).map(b => `<button type="button" data-b="${b}">${N.simbolo()}${b}</button>`).join('')}</div>
          <div class="vuelto" id="c-vuelto"><span>Vuelto</span><b class="num">${dinero(0)}</b></div>
        </div>
        <div id="c-fiado" hidden>
          <div class="campo"><span>¿A quién se le fía?</span>
            <div class="cli-sel" id="c-cli-sel"></div>
            <input class="inp" id="c-cli-q" type="search" placeholder="Buscar cliente…" autocomplete="off">
            <div class="cli-lista" id="c-cli-lista"><div class="giro" style="margin:10px auto"></div></div>
            ${puede('fiado.clientes') ? '<button class="btn btn-sec btn-sm" type="button" id="c-cli-nuevo" style="justify-self:start">＋ Nuevo cliente</button>' : ''}
          </div>
          <div class="b-banda info" style="margin:0">La venta queda como deuda del cliente. No entra dinero a la caja hasta que abone.</div>
        </div>
        <div class="err" id="c-err" style="margin-top:10px"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Volver</button><button class="btn btn-ok btn-lg" type="button" id="c-ok">${I.check}Confirmar venta</button>`,
    });
    const rec = m.q('#c-rec');
    const leerRec = () => { const v = String(rec.value).replace(/[^\d.,]/g, '').replace(',', '.'); return v === '' ? null : Number(v); };
    const pintarVuelto = () => {
      const r = leerRec(), vu = m.q('#c-vuelto');
      if (r == null) { vu.className = 'vuelto'; vu.innerHTML = `<span>Vuelto</span><b class="num">${dinero(0)}</b>`; return; }
      const d = r2(r - tot);
      vu.className = 'vuelto' + (d < 0 ? ' falta' : '');
      vu.innerHTML = d < 0 ? `<span>Faltan</span><b class="num">${dinero(-d)}</b>` : `<span>Vuelto</span><b class="num">${dinero(d)}</b>`;
    };
    const esEf = () => /efectivo/i.test(met.nombre);
    const esFiado = () => met === FIADO;
    const pintarCli = () => {
      const sel = m.q('#c-cli-sel');
      if (!cli) { sel.innerHTML = '<small style="color:var(--tx3)">Elige un cliente de la lista.</small>'; return; }
      const nueva = r2((cli.deuda || 0) + tot), pasa = cli.limite > 0 && nueva > cli.limite + 0.004;
      sel.innerHTML = `<div class="cli-elegido ${pasa ? 'mal' : ''}"><span class="b-av" style="background:${colorDe(cli.nombre)}">${esc(iniciales(cli.nombre))}</span><div><b>${esc(cli.nombre)}</b><small>Debe ${dinero(cli.deuda || 0)} · con esta venta: ${dinero(nueva)}${cli.limite > 0 ? ` · límite ${dinero(cli.limite)}` : ''}</small></div></div>
        ${pasa ? `<div class="err">Pasaría su límite de crédito. Cobra un abono primero${puede('fiado.clientes') ? ' o sube su límite en Fiado' : ''}.</div>` : ''}`;
    };
    const pintarLista = async (forzar) => {
      const el = m.q('#c-cli-lista'); if (!el) return;
      try {
        const cs = (await clientesFiado(forzar)).filter(c => c.activo);
        const t = m.q('#c-cli-q').value.trim().toLowerCase();
        const f = cs.filter(c => !t || c.nombre.toLowerCase().includes(t) || (c.telefono || '').includes(t)).slice(0, 40);
        el.innerHTML = f.map(c => `<button type="button" class="cli-op ${cli && cli.id === c.id ? 'act' : ''}" data-c="${esc(c.id)}"><span>${esc(c.nombre)}</span><small class="num">${Number(c.deuda) > 0 ? 'Debe ' + dinero(c.deuda) : 'Sin deuda'}</small></button>`).join('')
          || `<div style="color:var(--tx3);font-size:13px;padding:8px">${cs.length ? 'Nadie con ese nombre.' : 'Todavía no tienes clientes.'}</div>`;
        el.onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; const c = cs.find(x => x.id === b.dataset.c); cli = { id: c.id, nombre: c.nombre, deuda: Number(c.deuda) || 0, limite: Number(c.limite_credito) || 0 }; pintarCli(); pintarLista(); };
      } catch (e) { el.innerHTML = `<div class="err">${esc(msgError(e))}</div>`; }
    };
    const pintarMet = () => {
      m.qa('.metodo').forEach(b => b.classList.toggle('act', (b.dataset.m || '') === (met.id || '')));
      m.q('#c-ef').style.display = esEf() ? '' : 'none';
      m.q('#c-fiado').hidden = !esFiado();
      if (esFiado()) { pintarCli(); pintarLista(); }
    };
    m.qa('.metodo').forEach(b => b.onclick = () => { met = lista.find(x => (x.id || '') === b.dataset.m) || met; pintarMet(); });
    rec.oninput = pintarVuelto;
    m.q('#c-cli-q').oninput = () => pintarLista();
    const bn = m.q('#c-cli-nuevo'); if (bn) bn.onclick = () => window.BFiado.formCliente(null, c => { _clis = null; cli = { id: c.id, nombre: c.nombre, deuda: 0, limite: Number(c.limite_credito) || 0 }; pintarCli(); pintarLista(true); });
    m.qa('[data-b]').forEach(b => b.onclick = () => { rec.value = b.dataset.b === 'exacto' ? String(r2(tot)) : b.dataset.b; pintarVuelto(); });
    rec.onkeydown = e => { if (e.key === 'Enter') m.q('#c-ok').click(); };
    pintarMet();
    m.q('#c-ok').onclick = () => {
      m.q('#c-err').textContent = '';
      if (esFiado()) {
        if (!cli) { m.q('#c-err').textContent = 'Elige a qué cliente se le fía.'; return; }
        if (cli.limite > 0 && r2(cli.deuda + tot) > cli.limite + 0.004) { m.q('#c-err').textContent = 'Pasaría su límite de crédito.'; return; }
        conBoton(m.q('#c-ok'), () => guardarVenta(m, { id: null, nombre: 'Fiado' }, null, cli), 'Guardando…');
        return;
      }
      const recibido = esEf() ? leerRec() : null;
      if (esEf() && recibido != null && recibido < tot - 0.004) { m.q('#c-err').textContent = 'El monto recibido es menor que el total.'; return; }
      conBoton(m.q('#c-ok'), () => guardarVenta(m, met, recibido, null), 'Guardando…');
    };
  }

  async function guardarVenta(m, met, recibido, cli) {
    if (V.guardando) return;
    V.guardando = true;
    const T = totales(), tot = T.total;
    const costo = r2(V.carrito.reduce((a, it) => a + r2(it.cantidad * it.costo), 0));
    if (!V.clave) V.clave = uuid();
    const num = 'V-PEND-' + V.clave;
    const vuelto = recibido != null ? r2(recibido - tot) : null;
    const quien = B.actor ? B.actor.nombre : 'Dueño';
    // El descuento general se reparte entre los productos (proporcional): así cada línea y su ganancia cuadran con el total
    const bases = V.carrito.map(it => r2(it.cantidad * it.precio));
    let resto = T.desc;
    const descL = bases.map((b, i) => { if (i === bases.length - 1) return r2(resto); const d = T.sub > 0 ? r2(T.desc * b / T.sub) : 0; resto = r2(resto - d); return d; });
    const especiales = V.carrito.filter(it => it.precio !== it.lista).map(it => `${it.nombre}: ${N.simbolo()}${it.precio} (normal ${N.simbolo()}${it.lista})`);
    const venta = {
      numero_venta: num, clave_guardado: V.clave, cliente_id: null, cliente_nombre: 'Consumidor Final', fecha: hoyISO(),
      subtotal: T.sub, descuento: T.desc, impuesto: 0, total: tot, costo_total: costo, metodo_pago_id: met.id || null, metodo_pago_nombre: met.nombre,
      creado_por_nombre: quien, estado: 'completada', categoria: 'venta_rapida', iva_activo: false, iva_porcentaje: 0,
      observaciones: ['Plan Base', recibido != null ? `Recibido ${N.simbolo()}${r2(recibido)} · Vuelto ${N.simbolo()}${vuelto}` : '', especiales.length ? 'Precio especial: ' + especiales.join('; ') : ''].filter(Boolean).join(' · ').slice(0, 900),
    };
    if (T.desc > 0) Object.assign(venta, { descuento_general: T.desc, descuento_general_modo: V.desc.modo, descuento_general_valor: V.desc.valor, descuento_general_motivo: V.desc.motivo || null });
    const args = {
      p_venta: venta,
      p_detalles: V.carrito.map((it, i) => ({ producto_id: it.id, producto_nombre: it.nombre, producto_sku: it.sku, tipo_item: it.tipo, cantidad: it.cantidad, precio: it.precio, costo: it.costo, descuento: descL[i], subtotal: r2(bases[i] - descL[i]), ganancia: r2(bases[i] - descL[i] - it.cantidad * it.costo), vendido_sin_stock: false, es_regalia: false })),
      p_stock: V.carrito.filter(it => it.tipo === 'producto').map(it => ({ tipo: 'producto', producto_id: it.id, cantidad: it.cantidad })),
      p_caja: cli ? [] : [{ concepto: 'Venta ' + num, monto: tot, metodo_pago_id: met.id || null, metodo_pago_nombre: met.nombre, fecha: hoyISO() }],
      p_cliente_id: cli ? cli.id : null,
    };
    const items = V.carrito.map(it => ({ ...it }));
    const extra = { sub: T.sub, desc: T.desc, cliente: cli ? cli.nombre : null, deudaAhora: cli ? r2((cli.deuda || 0) + tot) : null };
    // Se anota ANTES de enviar: si se cae el internet o se cierra la pestaña, la venta no se pierde
    // y se confirma después con la MISMA clave (el servidor nunca la duplica).
    guardarPendiente({ rpc: 'basico_registrar_venta', clave: V.clave, args, total: tot, items, metodo: met.nombre, recibido, vuelto, extra, ts: Date.now() });
    try {
      const data = await rpcSegura('basico_registrar_venta', args, 5);
      guardarPendiente(null);
      _clis = null;
      ventaHecha(data, items, tot, met.nombre, recibido, vuelto, m, extra);
    } catch (e) {
      if (N.esErrorRed(e)) {
        m.cerrar();
        modal({ titulo: 'Venta pendiente de confirmar', html: `<div class="recibo"><div style="font-size:48px">📡</div><h3>Se cayó el internet</h3><p style="color:var(--tx2)">La venta de <b>${dinero(tot)}</b> quedó guardada en este equipo y <b>se confirmará sola</b> cuando vuelva la conexión.<br><br><b>No la vuelvas a cobrar.</b></p></div>`, pie: '<button class="btn btn-pri btn-blq" type="button" data-cerrar>Entendido</button>' });
        V.carrito = []; V.desc = null; V.cliente = null; pintarCarrito(); pintarProductos(); pintarAvisosVender(); abrirCarritoMovil(false);
      } else {
        guardarPendiente(null);
        m.q('#c-err').textContent = msgError(e);
      }
    } finally { V.guardando = false; }
  }
  function ventaHecha(data, items, tot, metodo, recibido, vuelto, m, extra) {
    extra = extra || {};
    V.clave = null; V.carrito = []; V.desc = null; V.cliente = null;
    items.forEach(it => { const p = B.productos.find(x => x.id === it.id); if (p && p.tipo === 'producto') p.stock_actual = Math.max(0, Math.round(((Number(p.stock_actual) || 0) - it.cantidad) * 1000) / 1000); });
    if (m) m.cerrar();
    abrirCarritoMovil(false);
    pintarCarrito(); pintarProductos(); pintarAvisosVender();
    const numero = data && data.numero_venta || '';
    const v = { numero, total: tot, metodo, recibido, vuelto, items, fecha: new Date(), vendedor: B.actor ? B.actor.nombre : 'Dueño', subtotal: extra.sub, descuento: extra.desc, cliente: extra.cliente, deudaAhora: extra.deudaAhora };
    const r = modal({
      titulo: '', html: `<div class="recibo"><div class="check">${I.check}</div><h3>¡Venta registrada!</h3><div style="color:var(--tx2);font-weight:600">${esc(numero)} · ${esc(metodo)}</div><div class="monto num">${dinero(tot)}</div>
        ${extra.desc > 0 ? `<div style="color:var(--ok);font-weight:600;font-size:13.5px">Con descuento de ${dinero(extra.desc)}</div>` : ''}
        ${extra.cliente ? `<div class="b-banda info" style="width:100%;margin:6px 0 0">📒 <span>Fiado a <b>${esc(extra.cliente)}</b>. Ahora debe <b class="num">${dinero(extra.deudaAhora)}</b>.</span></div>` : ''}
        ${vuelto != null && vuelto > 0 ? `<div class="vuelto" style="width:100%"><span>Entrega de vuelto</span><b class="num">${dinero(vuelto)}</b></div>` : ''}</div>`,
      pie: `<button class="btn btn-sec" type="button" id="r-imp">${I.impr}Ticket</button><button class="btn btn-sec" type="button" id="r-wa">${I.wa}WhatsApp</button><button class="btn btn-pri" type="button" data-cerrar>Nueva venta</button>`,
      alCerrar: () => { const q = $('v-q'); if (q && window.matchMedia('(min-width:1024px)').matches) q.focus(); },
    });
    r.q('#r-imp').onclick = () => conBoton(r.q('#r-imp'), () => imprimirTicket(v), 'Imprimiendo…');
    if (window.BImp && window.BImp.config().auto) setTimeout(() => imprimirTicket(v, true), 250);
    r.q('#r-wa').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(textoTicket(v)), '_blank', 'noopener');
  }
  async function reintentarPendiente(manual) {
    const p = pendiente(); if (!p || V.reintentando) { if (manual && !p) pintarAvisosVender(); return; }
    V.reintentando = true;
    try {
      const data = await rpcSegura(p.rpc || 'venta_registrar_atomica', p.args, manual ? 3 : 2);
      guardarPendiente(null);
      if (V.clave === p.clave) V.clave = null;
      (p.items || []).forEach(it => { const x = B.productos.find(y => y.id === it.id); if (x && x.tipo === 'producto' && !(data && data.ya_existia)) x.stock_actual = Math.max(0, (Number(x.stock_actual) || 0) - it.cantidad); });
      toast(`✅ La venta pendiente quedó confirmada: ${data && data.numero_venta || ''} · ${dinero(p.total)}`, 'ok', 6000);
      if (B.vista === 'vender') { pintarAvisosVender(); pintarCarrito(); N.cargarProductos().then(() => pintarProductos()).catch(() => {}); }
    } catch (e) {
      if (!N.esErrorRed(e)) {
        guardarPendiente(null);
        toast('La venta pendiente no se pudo confirmar: ' + msgError(e) + '. Revisa e intenta cobrarla de nuevo.', 'mal', 9000);
        if (B.vista === 'vender') pintarAvisosVender();
      } else if (manual) toast('Todavía no hay internet. Se confirmará sola cuando vuelva.', 'av');
    } finally { V.reintentando = false; }
  }
  window.addEventListener('n360b-listo', () => { if (pendiente()) reintentarPendiente(); });

  function textoTicket(v) {
    const l = [B.cfg.nombre_comercial || 'Mi negocio', `${v.numero} · ${v.fecha.toLocaleString('es-NI', { dateStyle: 'short', timeStyle: 'short' })}`, ''];
    v.items.forEach(it => l.push(`${conAb(it.cantidad, it.ab)} x ${it.nombre} — ${dinero(r2(it.cantidad * it.precio))}`));
    if (v.descuento > 0) l.push('', `Subtotal: ${dinero(v.subtotal)}`, `Descuento: -${dinero(v.descuento)}`);
    l.push('', `TOTAL: ${dinero(v.total)}`, `Pago: ${v.metodo}`);
    if (v.cliente) l.push(`Cliente: ${v.cliente}`, `Saldo pendiente: ${dinero(v.deudaAhora)}`);
    if (v.recibido != null) l.push(`Recibido: ${dinero(v.recibido)} · Vuelto: ${dinero(v.vuelto || 0)}`);
    l.push('', '¡Gracias por su compra!');
    return l.join('\n');
  }
  // Ticket: usa la impresora configurada en "Configuración" (cualquier tipo de impresora)
  function imprimirTicket(v, auto) {
    if (!window.BImp) { toast('No se pudo cargar la impresión. Recarga la página.', 'mal'); return; }
    return window.BImp.imprimirVenta(Object.assign({ vendedor: B.actor ? B.actor.nombre : 'Dueño' }, v), { gesto: !auto, sinCajon: !auto });
  }

  /* ============================================================
     CAJA
     ============================================================ */
  function abrirCaja(despues) {
    const ult = V.caja && V.caja.ultima;
    const m = modal({
      titulo: 'Abrir caja',
      html: `<p style="color:var(--tx2);font-size:14.5px;margin-bottom:14px">¿Con cuánto efectivo empiezas el día? Es el dinero que tienes en la gaveta para dar vuelto.</p>
        <label class="campo"><span>Efectivo inicial</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp grande num" id="a-fondo" type="text" inputmode="decimal" placeholder="0.00" autofocus></div>
        ${ult && ult.efectivo_contado != null ? `<small>En el último cierre contaste ${dinero(ult.efectivo_contado)}.</small>` : '<small>Si no tienes, deja 0.</small>'}</label><div class="err" id="a-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="a-ok">Abrir caja</button>`,
    });
    const clave = uuid();
    m.q('#a-fondo').onkeydown = e => { if (e.key === 'Enter') m.q('#a-ok').click(); };
    m.q('#a-ok').onclick = () => conBoton(m.q('#a-ok'), async () => {
      const v = Number(String(m.q('#a-fondo').value || '0').replace(/[^\d.,]/g, '').replace(',', '.'));
      if (!(v >= 0)) { m.q('#a-err').textContent = 'Escribe un monto válido.'; return; }
      try { await rpcSegura('basico_caja_abrir', { p_clave: clave, p_fondo: r2(v), p_quien: B.actor ? B.actor.nombre : 'Dueño' }); m.cerrar(); toast('Caja abierta. ¡Buenas ventas! 💪', 'ok'); if (despues) despues(); }
      catch (e) { m.q('#a-err').textContent = msgError(e); }
    }, 'Abriendo…');
  }
  async function caja(main) {
    main.innerHTML = `${tip('caja')}<div class="v-cab"><div><h1>Caja</h1><p>El dinero de tu negocio, día a día.</p></div></div><div id="k-cuerpo"><div class="vacio"><div class="giro" style="margin:30px auto"></div></div></div>`;
    try {
      const est = await leer(sb.rpc('basico_caja_estado'));
      V.caja = est;
      if (main.dataset.v !== 'caja') return;
      const c = $('k-cuerpo');
      if (!est.abierta) {
        const u = est.ultima;
        c.innerHTML = `<div class="grid g2 solo-movil-1"><div class="grid" style="align-content:start">
          <div class="caja-grande cerrada"><small>Estado de la caja</small><b>Cerrada 🔒</b><span style="opacity:.9;font-size:14px">Ábrela para empezar a vender hoy.</span></div>
          ${puede('caja.abrir') ? '<button class="btn btn-pri btn-lg btn-blq" type="button" id="k-abrir">Abrir caja</button>' : '<div class="b-banda av">Pídele al dueño o encargado que abra la caja.</div>'}
          ${u ? `<div class="tj"><h2>Último cierre</h2>${resumenCierre(u)}</div>` : ''}</div>
          <div class="tj"><h2>Cierres anteriores</h2><div class="lista" id="k-hist"></div></div></div>`;
        if ($('k-abrir')) $('k-abrir').onclick = () => abrirCaja(() => caja(main));
      } else {
        const r = est.resumen || {}, cj = est.caja;
        const otros = (r.por_metodo || []).filter(x => !/efectivo/i.test(x.metodo));
        c.innerHTML = `<div class="grid g2 solo-movil-1"><div class="grid" style="align-content:start">
          <div class="caja-grande"><small>Efectivo que debe haber en la gaveta</small><b class="num">${dinero(est.efectivo_esperado)}</b><span style="opacity:.9;font-size:13.5px">Abierta${cj.abierta_por ? ' por ' + esc(cj.abierta_por) : ''} a las ${horaCorta(cj.abierta_en)}</span></div>
          ${puede('caja.mov') ? `<div class="grid g2"><button class="btn btn-sec btn-lg" type="button" id="k-ent">＋ Entrada</button><button class="btn btn-sec btn-lg" type="button" id="k-sal">－ Salida</button></div>` : ''}
          ${puede('caja.abrir') ? '<button class="btn btn-pri btn-lg btn-blq" type="button" id="k-cerrar">Cerrar caja (cuadrar)</button>' : ''}
          <div class="tj desglose"><h2>Cómo se calcula</h2><div class="lista">
            <div class="fila"><div class="t"><b>Efectivo inicial</b></div><span class="m num">${dinero(cj.fondo_inicial)}</span></div>
            <div class="fila"><div class="t"><b>Ventas en efectivo</b><small>${r.ventas_n || 0} venta(s) en total hoy</small></div><span class="m mas num">+ ${dinero(r.ventas_efectivo)}</span></div>
            ${Number(r.abonos_efectivo) ? `<div class="fila"><div class="t"><b>Abonos de fiado en efectivo</b></div><span class="m mas num">+ ${dinero(r.abonos_efectivo)}</span></div>` : ''}
            <div class="fila"><div class="t"><b>Entradas de dinero</b></div><span class="m mas num">+ ${dinero(r.entradas)}</span></div>
            <div class="fila"><div class="t"><b>Salidas de dinero</b></div><span class="m menos num">− ${dinero(r.salidas)}</span></div>
            ${Number(r.anulaciones) ? `<div class="fila"><div class="t"><b>Ventas anuladas</b></div><span class="m menos num">− ${dinero(r.anulaciones)}</span></div>` : ''}
            <div class="fila"><div class="t"><b>= Debe haber</b></div><span class="m num" style="font-size:17px">${dinero(est.efectivo_esperado)}</span></div></div></div>
          ${otros.length ? `<div class="tj"><h2>Cobrado por otros medios (no está en la gaveta)</h2><div class="lista">${otros.map(o => `<div class="fila"><div class="t"><b>${esc(o.metodo)}</b><small>${o.n} venta(s)</small></div><span class="m num">${dinero(o.total)}</span></div>`).join('')}</div></div>` : ''}
          </div>
          <div class="grid" style="align-content:start"><div class="tj"><h2>Movimientos de hoy</h2><div class="lista" id="k-movs"><div class="giro" style="margin:16px auto"></div></div></div>
          <div class="tj"><h2>Cierres anteriores</h2><div class="lista" id="k-hist"></div></div></div></div>`;
        if ($('k-ent')) { $('k-ent').onclick = () => movimientoCaja('entrada', () => caja(main)); $('k-sal').onclick = () => movimientoCaja('salida', () => caja(main)); }
        if ($('k-cerrar')) $('k-cerrar').onclick = () => cerrarCaja(est, () => caja(main));
        leer(sb.from('movimientos_financieros').select('id, tipo_flujo, tipo_movimiento, concepto, monto, metodo_pago_nombre, created_at, referencia_tipo').eq('auth_user_id', B.uid).eq('estado', 'completado').is('banco_id', null).gte('created_at', cj.abierta_en).order('created_at', { ascending: false }).limit(80))
          .then(ms => {
            const el = $('k-movs'); if (!el) return;
            el.innerHTML = ms.map(x => `<div class="fila"><div class="t"><b>${esc(String(x.concepto || '').replace(/^Venta /, 'Venta '))}</b><small>${horaCorta(x.created_at)} · ${esc(x.metodo_pago_nombre || 'Efectivo')}</small></div><span class="m num" style="color:${x.tipo_flujo === 'INGRESO' ? 'var(--ok)' : 'var(--mal)'}">${x.tipo_flujo === 'INGRESO' ? '+' : '−'} ${dinero(x.monto)}</span></div>`).join('') || '<div class="vacio">Todavía no hay movimientos.</div>';
          }).catch(e => { const el = $('k-movs'); if (el) el.innerHTML = `<div class="b-banda mal">${esc(msgError(e))}</div>`; });
      }
      leer(sb.from('basico_cajas').select('*').eq('auth_user_id', B.uid).eq('estado', 'cerrada').order('cerrada_en', { ascending: false }).limit(15)).then(h => {
        const el = $('k-hist'); if (!el) return;
        el.innerHTML = h.map(x => {
          const d = Number(x.diferencia) || 0;
          return `<button class="fila" type="button" data-h="${esc(x.id)}" style="width:100%;text-align:left"><div class="t"><b>${fechaCorta(x.cerrada_en)} · ${horaCorta(x.abierta_en)} a ${horaCorta(x.cerrada_en)}</b><small>Contado ${dinero(x.efectivo_contado)} · ${esc(x.cerrada_por || '')}</small></div><span class="pill ${Math.abs(d) < 0.01 ? 'ok' : d < 0 ? 'mal' : 'av'}">${Math.abs(d) < 0.01 ? 'Cuadró' : (d < 0 ? 'Faltó ' : 'Sobró ') + dinero(Math.abs(d))}</span></button>`;
        }).join('') || '<div class="vacio">Aún no has cerrado ninguna caja.</div>';
        el.onclick = e => { const b = e.target.closest('[data-h]'); if (!b) return; const x = h.find(y => y.id === b.dataset.h); const hm = modal({ titulo: 'Cierre del ' + fechaCorta(x.cerrada_en), html: resumenCierre(x), pie: `<button class="btn btn-sec" type="button" id="h-wa">${I.wa}WhatsApp</button><button class="btn btn-pri" type="button" data-cerrar>Listo</button>` }); hm.q('#h-wa').onclick = () => enviarCierreWhatsApp(x); };
      }).catch(() => {});
    } catch (e) { $('k-cuerpo').innerHTML = `<div class="b-banda mal">${esc(msgError(e))}</div>`; }
  }
  // Resumen del cierre de caja por WhatsApp (al número del dueño guardado en "Mi negocio")
  function textoCierre(x) {
    const r = x.resumen || {}, d = Number(x.diferencia) || 0;
    const l = [`*Cierre de caja — ${B.cfg.nombre_comercial || 'Mi negocio'}*`, `📅 ${new Date(x.cerrada_en || Date.now()).toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' })}${x.cerrada_por ? ' · cerró ' + x.cerrada_por : ''}`, '',
      `🛒 Ventas: ${dinero(r.ventas_total || 0)} (${r.ventas_n || 0})`];
    (r.por_metodo || []).forEach(p => l.push(`   • ${p.metodo}: ${dinero(p.total)}`));
    if (Number(r.abonos_total)) l.push(`📒 Abonos de fiado: ${dinero(r.abonos_total)}`);
    if (Number(r.entradas)) l.push(`➕ Entradas: ${dinero(r.entradas)}`);
    if (Number(r.salidas)) l.push(`➖ Salidas: ${dinero(r.salidas)}`);
    l.push('', `💵 Efectivo inicial: ${dinero(x.fondo_inicial)}`, `💵 Debía haber: ${dinero(x.efectivo_esperado)}`, `💵 Se contó: ${dinero(x.efectivo_contado)}`,
      Math.abs(d) < 0.01 ? '✅ *La caja cuadró*' : d < 0 ? `⚠️ *Faltó ${dinero(-d)}*` : `ℹ️ *Sobró ${dinero(d)}*`);
    if (x.nota) l.push('', `📝 ${x.nota}`);
    return l.join('\n');
  }
  function enviarCierreWhatsApp(x) {
    let n = String(B.cfg.whatsapp || '').replace(/\D/g, ''); if (n.length === 8) n = '505' + n;
    window.open(`https://wa.me/${n.length >= 10 ? n : ''}?text=${encodeURIComponent(textoCierre(x))}`, '_blank', 'noopener');
  }
  function resumenCierre(x) {
    const r = x.resumen || {}, d = Number(x.diferencia) || 0;
    return `<div class="dif ${Math.abs(d) < 0.01 ? 'cuadra' : d < 0 ? 'falta' : 'sobra'}">${Math.abs(d) < 0.01 ? '✅ La caja cuadró' : d < 0 ? '⚠️ Faltó dinero' : 'ℹ️ Sobró dinero'}<b class="num">${Math.abs(d) < 0.01 ? dinero(0) : dinero(Math.abs(d))}</b></div>
      <div class="lista" style="margin-top:10px">
        <div class="fila"><div class="t"><b>Efectivo inicial</b></div><span class="m num">${dinero(x.fondo_inicial)}</span></div>
        <div class="fila"><div class="t"><b>Ventas del turno</b><small>${r.ventas_n || 0} ventas</small></div><span class="m num">${dinero(r.ventas_total)}</span></div>
        ${Number(r.abonos_total) ? `<div class="fila"><div class="t"><b>Abonos de fiado</b></div><span class="m num">${dinero(r.abonos_total)}</span></div>` : ''}
        ${Number(r.salidas) ? `<div class="fila"><div class="t"><b>Salidas de dinero</b></div><span class="m num">− ${dinero(r.salidas)}</span></div>` : ''}
        <div class="fila"><div class="t"><b>Debía haber</b></div><span class="m num">${dinero(x.efectivo_esperado)}</span></div>
        <div class="fila"><div class="t"><b>Se contó</b></div><span class="m num">${dinero(x.efectivo_contado)}</span></div>
        ${x.nota ? `<div class="fila"><div class="t"><b>Nota</b><small>${esc(x.nota)}</small></div></div>` : ''}</div>`;
  }
  function movimientoCaja(tipo, despues) {
    const ej = tipo === 'entrada' ? 'Ej.: Me prestaron cambio, puse dinero de mi bolsa' : 'Ej.: Pagué el agua, compré bolsas, pago a un ayudante';
    const m = modal({
      titulo: tipo === 'entrada' ? 'Entrada de dinero' : 'Salida de dinero',
      html: `<p style="color:var(--tx2);font-size:14px;margin-bottom:14px">${tipo === 'entrada' ? 'Dinero que metes a la gaveta y que NO es una venta.' : 'Dinero que sacas de la gaveta y que NO es para dar vuelto.'}</p>
        <label class="campo"><span>Monto</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp grande num" id="m-monto" type="text" inputmode="decimal" placeholder="0.00" autofocus></div></label>
        <label class="campo"><span>¿Para qué?</span><input class="inp" id="m-motivo" type="text" maxlength="150" placeholder="${esc(ej)}"></label><div class="err" id="m-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn ${tipo === 'entrada' ? 'btn-ok' : 'btn-mal'}" type="button" id="m-ok">Registrar ${tipo}</button>`,
    });
    const clave = uuid();
    m.q('#m-ok').onclick = () => conBoton(m.q('#m-ok'), async () => {
      const v = Number(String(m.q('#m-monto').value).replace(/[^\d.,]/g, '').replace(',', '.'));
      const mot = m.q('#m-motivo').value.trim();
      if (!(v > 0)) { m.q('#m-err').textContent = 'Escribe el monto.'; return; }
      if (!mot) { m.q('#m-err').textContent = 'Escribe para qué es.'; return; }
      try { await rpcSegura('basico_caja_movimiento', { p_clave: clave, p_tipo: tipo, p_concepto: mot, p_monto: r2(v), p_quien: B.actor ? B.actor.nombre : 'Dueño' }); m.cerrar(); toast(tipo === 'entrada' ? 'Entrada registrada' : 'Salida registrada', 'ok'); despues && despues(); }
      catch (e) { m.q('#m-err').textContent = msgError(e); }
    }, 'Guardando…');
  }
  function cerrarCaja(est, despues) {
    const m = modal({
      titulo: 'Cerrar caja',
      html: `<div class="pasos-dia" style="margin-bottom:14px"><div><i>1</i><span>Saca todo el efectivo de la gaveta y cuéntalo.</span></div><div><i>2</i><span>Escribe aquí cuánto contaste.</span></div><div><i>3</i><span>El sistema te dice si cuadra.</span></div></div>
        <label class="campo"><span>¿Cuánto efectivo contaste?</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp grande num" id="z-cont" type="text" inputmode="decimal" placeholder="0.00" autofocus></div></label>
        <label class="campo"><span>Nota (opcional)</span><input class="inp" id="z-nota" type="text" maxlength="250" placeholder="Ej.: dejé C$500 para mañana"></label><div class="err" id="z-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="z-ok">Cerrar caja</button>`,
    });
    const clave = uuid();
    m.q('#z-ok').onclick = () => conBoton(m.q('#z-ok'), async () => {
      const raw = String(m.q('#z-cont').value).trim();
      const v = Number(raw.replace(/[^\d.,]/g, '').replace(',', '.'));
      if (raw === '' || !(v >= 0)) { m.q('#z-err').textContent = 'Escribe cuánto contaste (0 si no hay).'; return; }
      try {
        const r = await rpcSegura('basico_caja_cerrar', { p_clave: clave, p_contado: r2(v), p_nota: m.q('#z-nota').value.trim() || null, p_quien: B.actor ? B.actor.nombre : 'Dueño' });
        m.cerrar();
        const cierre = { diferencia: r.diferencia, fondo_inicial: r.fondo, efectivo_esperado: r.esperado, efectivo_contado: r.contado, resumen: r.resumen, nota: m.q('#z-nota').value.trim(), cerrada_por: B.actor ? B.actor.nombre : 'Dueño', cerrada_en: new Date().toISOString() };
        const rm = modal({ titulo: 'Caja cerrada', html: resumenCierre(cierre) + `<p style="color:var(--tx2);font-size:13.5px;margin-top:12px">${Number(r.diferencia) < -0.004 ? 'Revisa si faltó registrar una salida de dinero o si se dio vuelto de más.' : Number(r.diferencia) > 0.004 ? 'Puede que faltara registrar una venta o una entrada de dinero.' : '¡Excelente! Todo está en orden.'}</p>`,
          pie: `<button class="btn btn-ok" type="button" id="z-wa">${I.wa}Enviar resumen por WhatsApp</button><button class="btn btn-pri" type="button" data-cerrar>Listo</button>`, alCerrar: despues });
        rm.q('#z-wa').onclick = () => enviarCierreWhatsApp(cierre);
      } catch (e) { m.q('#z-err').textContent = msgError(e); }
    }, 'Cerrando…');
  }

  /* ============================================================
     INVENTARIO
     ============================================================ */
  const INV = { q: '', filtro: 'todos', orden: 'nombre', asc: true };
  async function inventario(main) {
    const dueno = puede('inv.editar'), verCostos = puede('ver.costos');
    main.innerHTML = `${tip('inventario')}<div class="v-cab"><div><h1>Inventario</h1><p id="n-resumen">Tus productos y cuánto hay de cada uno.</p></div>
      ${dueno ? `<div class="v-acc"><button class="btn btn-sec btn-lg" type="button" id="n-imp">${I.excel}Importar Excel</button><button class="btn btn-pri btn-lg" type="button" id="n-nuevo">${I.mas}Nuevo producto</button></div>` : ''}</div>
      <div class="pos-buscar" style="position:static"><input class="inp" id="n-q" type="search" placeholder="Buscar por nombre o código…" autocomplete="off" aria-label="Buscar">
        ${window.BEscaner && BEscaner.disponible() ? `<button class="btn btn-sec btn-escanear" type="button" id="n-esc" title="Buscar con la cámara" aria-label="Buscar con la cámara">${I.escaner}<span>Escanear</span></button>` : ''}</div>
      <div class="chips" id="n-filtros"></div>
      <div class="inv-lista" id="n-lista"><div class="giro" style="margin:30px auto"></div></div>
      <div class="inv-tabla" id="n-tabla"></div>`;
    if (dueno) { $('n-nuevo').onclick = () => formProducto(null, () => inventario(main)); $('n-imp').onclick = () => window.BImportar.importar(() => inventario(main)); }
    const ne = $('n-esc');
    if (ne) ne.onclick = () => BEscaner.abrir({ titulo: 'Buscar producto', alLeer: codigo => {
      const p = buscarPorCodigo(codigo);
      if (p) { detalleProducto(p.id, () => inventario(main)); return false; }
      if (dueno) { toast(`El código ${codigo} no existe. Créalo ahora.`, 'av', 4000); formProducto(null, () => inventario(main), codigo); }
      else toast(`No hay ningún producto con el código ${codigo}`, 'av');
      return false;
    } });
    const q = $('n-q'); q.value = INV.q; q.oninput = () => { INV.q = q.value; pintarInv(); };
    try { await N.cargarProductos(); if (main.dataset.v === 'inventario') pintarInv(); }
    catch (e) { $('n-lista').innerHTML = `<div class="b-banda mal">${esc(msgError(e))}</div>`; }
    function pintarInv() {
      const ps = B.productos;
      const bajo = p => p.tipo === 'producto' && Number(p.stock_minimo) > 0 && Number(p.stock_actual) > 0 && Number(p.stock_actual) <= Number(p.stock_minimo);
      const agot = p => p.tipo === 'producto' && Number(p.stock_actual) <= 0;
      const nB = ps.filter(bajo).length, nA = ps.filter(agot).length;
      $('n-filtros').innerHTML = [['todos', `Todos (${ps.length})`], ['bajo', `Por acabarse (${nB})`], ['agotado', `Agotados (${nA})`]].map(([k, t]) => `<button class="chip ${INV.filtro === k ? 'act' : ''}" type="button" data-f="${k}">${t}</button>`).join('');
      $('n-filtros').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { INV.filtro = b.dataset.f; pintarInv(); } };
      if (verCostos) {
        const valor = ps.filter(p => p.tipo === 'producto').reduce((a, p) => a + Math.max(0, Number(p.stock_actual) || 0) * (Number(p.costo) || 0), 0);
        $('n-resumen').textContent = `${ps.length} productos · Tu inventario vale ${dinero(valor)} (al costo)`;
      }
      const t = INV.q.trim().toLowerCase();
      const lista = ps.filter(p => (INV.filtro === 'todos' || (INV.filtro === 'bajo' ? bajo(p) : agot(p))) && (!t || p.nombre.toLowerCase().includes(t) || (p.codigo_barras || '').toLowerCase().includes(t) || (p.sku || '').toLowerCase().includes(t)));
      const val = (p, k) => k === 'nombre' ? p.nombre.toLowerCase() : k === 'categoria' ? (p.categoria || '').toLowerCase() : k === 'valor' ? Math.max(0, Number(p.stock_actual) || 0) * (Number(p.costo) || 0) : k === 'stock' ? (p.tipo === 'producto' ? Number(p.stock_actual) || 0 : Infinity) : Number(p[k]) || 0;
      lista.sort((a, b) => { const x = val(a, INV.orden), y = val(b, INV.orden); return (x > y ? 1 : x < y ? -1 : 0) * (INV.asc ? 1 : -1); });
      const col = (k, t, der) => `<th data-o="${k}" class="${der ? 'der' : ''}">${t}${INV.orden === k ? (INV.asc ? ' ▲' : ' ▼') : ''}</th>`;
      $('n-tabla').innerHTML = lista.length ? `<table><thead><tr>${col('nombre', 'Producto')}${col('categoria', 'Categoría')}${col('precio', 'Precio', 1)}${verCostos ? col('costo', 'Costo', 1) + '<th class="der">Ganancia</th>' : ''}${col('stock', 'Existencia', 1)}${verCostos ? col('valor', 'Valor (costo)', 1) : ''}<th>Estado</th></tr></thead><tbody>
        ${lista.map(p => { const g = Number(p.precio) - Number(p.costo || 0); return `<tr data-id="${esc(p.id)}"><td><div class="pn">${fotoHtml(p)}<div style="min-width:0"><b>${esc(p.nombre)}</b><small>${esc(p.codigo_barras || p.sku || '')}</small></div></div></td>
          <td>${esc(p.categoria || '—')}</td><td class="der num"><b>${dinero(p.precio)}</b>${porU(p) ? `<small class="por-u">${esc(porU(p))}</small>` : ''}</td>
          ${verCostos ? `<td class="der num">${dinero(p.costo || 0)}</td><td class="der num" style="color:${g < 0 ? 'var(--mal)' : 'var(--ok)'}">${dinero(g)}</td>` : ''}
          <td class="der num"><b>${p.tipo === 'producto' ? cantU(p.stock_actual, p) : '—'}</b></td>
          ${verCostos ? `<td class="der num">${p.tipo === 'producto' ? dinero(Math.max(0, Number(p.stock_actual) || 0) * (Number(p.costo) || 0)) : '—'}</td>` : ''}
          <td>${p.tipo !== 'producto' ? '<span class="pill">Servicio</span>' : agot(p) ? '<span class="pill mal">Agotado</span>' : bajo(p) ? '<span class="pill av">Por acabarse</span>' : '<span class="pill ok">Bien</span>'}</td></tr>`; }).join('')}
        </tbody></table>` : `<div class="vacio"><b>📦</b>${ps.length ? 'No hay productos aquí.' : 'Aún no tienes productos.'}</div>`;
      $('n-tabla').onclick = e => {
        const th = e.target.closest('[data-o]'); if (th) { if (INV.orden === th.dataset.o) INV.asc = !INV.asc; else { INV.orden = th.dataset.o; INV.asc = th.dataset.o === 'nombre' || th.dataset.o === 'categoria'; } pintarInv(); return; }
        const tr = e.target.closest('tr[data-id]'); if (tr) detalleProducto(tr.dataset.id, () => inventario(main));
      };
      $('n-lista').innerHTML = lista.map(p => `<button class="inv-fila" type="button" data-id="${esc(p.id)}">${fotoHtml(p)}<div class="t" style="flex:1;min-width:0"><b style="display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.nombre)}</b><small style="color:var(--tx3);font-size:12.5px">${dinero(p.precio)}${p.categoria ? ' · ' + esc(p.categoria) : ''}</small></div>
        <div class="stk">${p.tipo === 'producto' ? `<b class="num" style="color:${agot(p) ? 'var(--mal)' : bajo(p) ? 'var(--av)' : 'inherit'}">${cantU(p.stock_actual, p)}</b><small>${agot(p) ? 'agotado' : 'en existencia'}</small>` : '<small>servicio</small>'}</div></button>`).join('')
        || `<div class="vacio"><b>📦</b>${ps.length ? 'No hay productos aquí.' : 'Aún no tienes productos.'}${!ps.length && dueno ? '<br><br><button class="btn btn-pri" type="button" id="n-nuevo2">Agregar mi primer producto</button>' : ''}</div>`;
      const n2 = $('n-nuevo2'); if (n2) n2.onclick = () => formProducto(null, () => inventario(main));
      $('n-lista').onclick = e => { const b = e.target.closest('[data-id]'); if (b) detalleProducto(b.dataset.id, () => inventario(main)); };
    }
  }
  function detalleProducto(id, despues) {
    const p = B.productos.find(x => x.id === id); if (!p) return;
    const dueno = puede('inv.editar'), ajusta = puede('inv.ajustar'), verCostos = puede('ver.costos'), esProd = p.tipo === 'producto';
    const gan = Number(p.precio) - Number(p.costo);
    const m = modal({
      titulo: p.nombre, ancho: false,
      html: `<div style="display:flex;gap:14px;align-items:center;margin-bottom:14px">${fotoHtml(p, 'foto', 'width:92px;height:92px;border-radius:18px;font-size:30px')}<div>
          <div style="font:800 26px var(--fh)" class="num">${dinero(p.precio)}${porU(p) ? `<small style="font-size:15px;color:var(--tx2)"> por ${esc(nombreU(p))}</small>` : ''}</div>
          ${verCostos ? `<div style="color:var(--tx2);font-size:13.5px">Costo ${dinero(p.costo)} · Ganas ${dinero(gan)} por ${esc(nombreU(p))}</div>` : ''}
          ${p.codigo_barras ? `<div style="color:var(--tx3);font-size:12.5px">Código: ${esc(p.codigo_barras)}</div>` : ''}</div></div>
        ${esProd ? `<div class="kpi" style="margin-bottom:12px"><small>Existencia actual</small><b class="num">${cantU(p.stock_actual, p)}</b><em>${Number(p.stock_minimo) > 0 ? 'Te avisamos cuando queden ' + cantU(p.stock_minimo, p) : 'Sin aviso de mínimo'}</em></div>` : '<p style="color:var(--tx2)">Es un servicio: no lleva existencia.</p>'}
        ${ajusta && esProd ? `<div class="grid g2" style="margin-bottom:10px"><button class="btn btn-ok" type="button" data-aj="sumar">＋ Entró mercadería</button><button class="btn btn-sec" type="button" data-aj="restar">－ Se dañó / salió</button></div>
          <button class="btn btn-sec btn-blq" type="button" data-aj="fijar" style="margin-bottom:10px">Corregir: conté y hay…</button>` : ''}
        ${dueno ? `<div class="grid g2"><button class="btn btn-sec" type="button" id="d-editar">Editar</button><button class="btn btn-ghost" type="button" id="d-baja" style="color:var(--mal)">Quitar producto</button></div>` : ''}
        <div class="tj" style="margin-top:14px;padding:12px" id="d-hist-tj"><h2 style="margin-bottom:6px">Historial de existencia</h2><div class="lista" id="d-hist"><div class="giro" style="margin:10px auto"></div></div></div>`,
    });
    if (dueno) {
      m.q('#d-editar').onclick = () => { m.cerrar(); formProducto(p, despues); };
      m.q('#d-baja').onclick = async () => {
        if (!(await confirmar('Quitar producto', `¿Quitar <b>${esc(p.nombre)}</b> de tu inventario? Sus ventas pasadas se conservan.`, 'Quitar', true))) return;
        try { await leer(sb.from('productos').update({ activo: false }).eq('id', p.id).eq('auth_user_id', B.uid).select('id')); m.cerrar(); toast('Producto quitado', 'ok'); despues && despues(); }
        catch (e) { toast(msgError(e), 'mal'); }
      };
    }
    m.qa('[data-aj]').forEach(b => b.onclick = () => { m.cerrar(); ajustarExistencia(p, b.dataset.aj, despues); });
    if (esProd) leer(sb.from('movimientos_inventario').select('tipo, razon, cantidad, stock_antes, stock_despues, nota, created_at').eq('auth_user_id', B.uid).eq('producto_id', p.id).order('created_at', { ascending: false }).limit(10))
      .then(ms => { const el = m.q('#d-hist'); if (el) el.innerHTML = ms.map(x => `<div class="fila"><div class="t"><b>${x.tipo === 'entrada' ? 'Entró mercadería' : x.tipo === 'salida' ? 'Salida' : 'Corrección'}${x.nota ? '' : ''}</b><small>${fechaCorta(x.created_at)} ${horaCorta(x.created_at)} · de ${cantU(x.stock_antes, p)} a ${cantU(x.stock_despues, p)}</small></div></div>`).join('') || '<div style="font-size:13px;color:var(--tx3)">Sin ajustes. Las ventas descuentan la existencia solas.</div>'; })
      .catch(() => { const el = m.q('#d-hist-tj'); if (el) el.remove(); });
    else { const el = m.q('#d-hist-tj'); if (el) el.remove(); }
  }
  function ajustarExistencia(p, modo, despues) {
    const tit = { sumar: 'Entró mercadería', restar: 'Salida de producto', fijar: 'Corregir existencia' }[modo];
    const pu = esPorUnidad(p), pl = nombreU(p, true);
    const txt = pu ? { sumar: '¿Cuántas unidades entraron?', restar: '¿Cuántas unidades salieron? (dañadas, vencidas, regaladas…)', fijar: 'Cuenta lo que hay en físico y escríbelo aquí.' }[modo]
      : { sumar: `¿Cuánto entró? (en ${pl})`, restar: `¿Cuánto salió? (en ${pl}: dañado, vencido, regalado…)`, fijar: `Mide o pesa lo que hay y escríbelo aquí (en ${pl}).` }[modo];
    const m = modal({
      titulo: tit,
      html: `<div style="display:flex;gap:12px;align-items:center;margin-bottom:14px">${fotoHtml(p)}<div><b>${esc(p.nombre)}</b><div style="color:var(--tx2);font-size:13.5px">Hay ahora: <b class="num">${cantU(p.stock_actual, p)}</b></div></div></div>
        <label class="campo"><span>${esc(txt)}</span>${pu ? '' : '<div class="inp-pre">'}<input class="inp grande num" id="j-cant" type="text" inputmode="decimal" placeholder="0" autofocus>${pu ? '' : `<i style="left:auto;right:14px">${esc(unidadDe(p).abreviatura)}</i></div>`}</label>
        <label class="campo"><span>Nota (opcional)</span><input class="inp" id="j-nota" type="text" maxlength="150" placeholder="${modo === 'sumar' ? 'Ej.: pedido del proveedor' : 'Ej.: se venció'}"></label>
        <div class="b-banda info" id="j-prev" style="margin:0">El nuevo total será: <b class="num" id="j-nuevo">${cantU(p.stock_actual, p)}</b></div><div class="err" id="j-err" style="margin-top:8px"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="j-ok">Guardar</button>`,
    });
    const clave = uuid();
    const val = () => pu ? Number(String(m.q('#j-cant').value).replace(',', '.')) : rq(leerCant(m.q('#j-cant').value), p);
    m.q('#j-cant').oninput = () => { const v = val() || 0, a = Number(p.stock_actual) || 0; m.q('#j-nuevo').textContent = cantU(Math.round((modo === 'sumar' ? a + v : modo === 'restar' ? a - v : v) * 1000) / 1000, p); };
    m.q('#j-ok').onclick = () => conBoton(m.q('#j-ok'), async () => {
      const v = val(), raw = String(m.q('#j-cant').value).trim();
      if (raw === '' || !(v >= 0) || (modo !== 'fijar' && v === 0)) { m.q('#j-err').textContent = 'Escribe una cantidad válida.'; return; }
      try {
        const r = await rpcSegura('basico_ajustar_existencia', { p_clave: clave, p_producto_id: p.id, p_modo: modo, p_cantidad: v, p_motivo: m.q('#j-nota').value.trim() || null });
        p.stock_actual = r.despues; m.cerrar(); toast(`Listo: ahora hay ${cantU(r.despues, p)}`, 'ok'); despues && despues();
      } catch (e) { m.q('#j-err').textContent = msgError(e); }
    }, 'Guardando…');
  }

  async function comprimirFoto(archivo) {
    let f = archivo;
    try { if (window.N360Heic && await window.N360Heic.esHeic(f)) f = await window.N360Heic.aJpeg(f); } catch (_) {}
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('No se pudo leer la foto. Prueba con otra.')); i.src = url; });
      const max = 900; let w = img.naturalWidth, h = img.naturalHeight;
      if (Math.max(w, h) > max) { const k = max / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      const blob = await new Promise(res => cv.toBlob(b => res(b), 'image/webp', 0.82));
      if (blob && blob.type === 'image/webp') return blob;
      return await new Promise(res => cv.toBlob(b => res(b), 'image/jpeg', 0.85));
    } finally { URL.revokeObjectURL(url); }
  }
  async function subirFoto(blob, carpeta) {
    const ext = blob.type === 'image/jpeg' ? '.jpg' : '.webp';
    const ruta = B.uid + '/' + (carpeta || 'productos') + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + ext;
    const { error } = await sb.storage.from('inventario_fotos').upload(ruta, blob, { contentType: blob.type, upsert: false, cacheControl: '31536000' });
    if (error) throw error;
    return sb.storage.from('inventario_fotos').getPublicUrl(ruta).data.publicUrl;
  }

  function formProducto(p, despues, codigoInicial) {
    const nuevo = !p, esServ = p && p.tipo === 'servicio', verCostos = puede('ver.costos');
    const cats = [...new Set(B.productos.map(x => x.categoria).filter(Boolean))].sort();
    let fotoBlob = null, fotoUrl = p ? p.imagen_url || '' : '', quitarFoto = false;
    // Unidad de medida: mismo catálogo y mismas columnas que el sistema Clásico
    const CAT = window.N360Unidades ? window.N360Unidades.sistema() : [];
    const uIni = unidadDe(p);
    let uSel = uIni.codigo;
    const RAPIDAS = [['unidad', 'Por unidad', '🔢'], ['libra', 'Por libra', '⚖️'], ['kilogramo', 'Por kilo', '⚖️'], ['litro', 'Por litro', '🧴'], ['metro', 'Por metro', '📏']].filter(r => r[0] === 'unidad' || CAT.some(u => u.codigo === r[0]));
    const TIPOS = (window.N360Unidades && window.N360Unidades.TIPOS) || {};
    const optsOtra = Object.keys(TIPOS).map(t => `<optgroup label="${esc(TIPOS[t])}">${CAT.filter(u => u.tipo === t).map(u => `<option value="${esc(u.codigo)}">${esc(u.nombre)} (${esc(u.abreviatura)})</option>`).join('')}</optgroup>`).join('');
    const htmlUnidad = CAT.length ? `<div class="campo" id="f-uni-campo"><span>¿Cómo lo vendes?</span>
          <div class="uni-chips" id="f-uni" role="radiogroup" aria-label="Unidad de venta">${RAPIDAS.map(([c, t, ico]) => `<button type="button" class="uni-chip" data-u="${c}" role="radio">${ico} ${t}</button>`).join('')}<button type="button" class="uni-chip" data-u="__otra" role="radio" id="f-uni-otra-b">➕ Otra</button></div>
          <select class="inp" id="f-uni-otra" aria-label="Otra unidad" hidden><option value="">Elige la unidad…</option>${optsOtra}</select>
          <small id="f-uni-ayuda" style="color:var(--tx3)"></small></div>
        <div class="b-banda av" id="f-uni-av" hidden></div>` : '';
    const m = modal({
      titulo: nuevo ? 'Nuevo producto' : 'Editar producto', ancho: true,
      html: `<div class="foto-sel" style="margin-bottom:16px"><div id="f-prev">${fotoHtml(p || { nombre: '?' }, 'foto')}</div><div class="acc">
          <label class="btn btn-sec btn-sm">${I.camara}Tomar o elegir foto<input type="file" accept="image/*,.heic,.heif" id="f-foto" hidden></label>
          <button class="btn btn-ghost btn-sm" type="button" id="f-quitar" ${fotoUrl ? '' : 'hidden'}>Quitar foto</button><small style="color:var(--tx3)">Opcional. Ayuda a encontrarlo rápido al vender.</small></div></div>
        <label class="campo"><span>Nombre del producto *</span><input class="inp" id="f-nombre" maxlength="120" value="${esc(p ? p.nombre : '')}" placeholder="Ej.: Arroz 1 lb" autofocus></label>
        ${htmlUnidad}
        <div class="dos"><label class="campo"><span id="f-precio-lbl">Precio de venta *</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp num" id="f-precio" inputmode="decimal" value="${p ? esc(p.precio) : ''}" placeholder="0.00"></div></label>
          <label class="campo" ${verCostos ? '' : 'hidden'}><span id="f-costo-lbl">Lo compro a (costo)</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp num" id="f-costo" inputmode="decimal" value="${p ? esc(p.costo || '') : ''}" placeholder="0.00"></div></label></div>
        <div class="b-banda info" id="f-gan" style="margin-top:-4px;${verCostos ? '' : 'display:none!important'}">Escribe el precio y el costo para ver cuánto ganas.</div>
        <label class="campo" style="grid-template-columns:auto 1fr;align-items:center;gap:10px;display:${nuevo ? 'grid' : 'none'}"><input type="checkbox" id="f-serv" ${esServ ? 'checked' : ''} style="width:20px;height:20px"><span style="font-weight:500">Es un servicio (no lleva existencia, ej.: recarga, reparación)</span></label>
        <div class="dos" id="f-stock-campos">${nuevo ? `<label class="campo"><span id="f-stock-lbl">¿Cuántos tienes ahora?</span><input class="inp num" id="f-stock" inputmode="decimal" placeholder="0"></label>` : ''}
          <label class="campo"><span id="f-min-lbl">Avisarme cuando queden</span><input class="inp num" id="f-min" inputmode="decimal" value="${p ? esc(p.stock_minimo || '') : ''}" placeholder="Ej.: 5"></label></div>
        <div class="dos"><label class="campo"><span>Categoría</span><input class="inp" id="f-cat" list="f-cats" maxlength="60" value="${esc(p ? p.categoria || '' : '')}" placeholder="Ej.: Bebidas"><datalist id="f-cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
          <label class="campo"><span>Código de barras</span><div class="inp-btn"><input class="inp" id="f-cod" maxlength="60" value="${esc(p ? p.codigo_barras || '' : (codigoInicial || ''))}" placeholder="Escanéalo o escríbelo">${window.BEscaner && BEscaner.disponible() ? `<button class="btn btn-sec" type="button" id="f-esc" aria-label="Escanear código">${I.escaner}</button>` : ''}</div></label></div>
        ${!nuevo && p.tipo === 'producto' ? '<small style="color:var(--tx3)">Para cambiar la existencia usa "Entró mercadería" o "Corregir" en el producto.</small>' : ''}
        <div class="err" id="f-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="f-ok">${nuevo ? 'Guardar producto' : 'Guardar cambios'}</button>`,
    });
    const num = s => { const v = String(s || '').trim().replace(/[^\d.,-]/g, '').replace(',', '.'); return v === '' ? null : Number(v); };
    const uObj = () => (window.N360Unidades && window.N360Unidades.porCodigo(uSel)) || unidadDe(null);
    const pintarUnidad = () => {
      if (!m.q('#f-uni')) return;
      const u = uObj(), esRap = RAPIDAS.some(r => r[0] === uSel), pu = u.codigo === 'unidad';
      m.qa('[data-u]').forEach(b => { const on = b.dataset.u === uSel || (b.dataset.u === '__otra' && !esRap); b.classList.toggle('act', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); });
      m.q('#f-uni-otra-b').textContent = esRap ? '➕ Otra' : `📐 ${u.nombre} ▾`;
      const sel = m.q('#f-uni-otra'); if (!esRap) { sel.hidden = false; sel.value = uSel; }
      const nom = u.nombre.toLowerCase(), pl = u.plural.toLowerCase();
      m.q('#f-uni-ayuda').textContent = pu ? 'Se vende por pieza: al tocarlo en Vender se suma 1.'
        : u.fraccionable ? `Al vender escribes cuánto lleva (ej.: 1.5 ${u.abreviatura}) o por cuánto dinero (ej.: ${N.simbolo()} 50).`
        : `Se vende por ${nom} completa(o): al tocarlo en Vender se suma 1 ${u.abreviatura}.`;
      m.q('#f-precio-lbl').textContent = pu ? 'Precio de venta *' : `Precio por ${nom} *`;
      m.q('#f-costo-lbl').textContent = pu ? 'Lo compro a (costo)' : `Costo por ${nom}`;
      const sl = m.q('#f-stock-lbl'); if (sl) sl.textContent = pu ? '¿Cuántos tienes ahora?' : `¿Cuánto tienes ahora? (en ${pl})`;
      m.q('#f-min-lbl').textContent = pu ? 'Avisarme cuando queden' : `Avisarme cuando queden (${u.abreviatura})`;
      const av = m.q('#f-uni-av'), stk = p ? Number(p.stock_actual) || 0 : 0;
      av.hidden = !(p && p.tipo === 'producto' && uSel !== uIni.codigo && stk !== 0);
      if (!av.hidden) av.innerHTML = `Tu existencia actual es <b>${esc(cant(stk))}</b>: pasará a leerse como <b>${esc(pu ? cant(stk) : cant(stk) + ' ' + u.abreviatura)}</b>. Si no es correcto, después usa “Corregir: conté y hay…”.`;
      pintarGan();
    };
    if (m.q('#f-uni')) {
      m.q('#f-uni').onclick = e => { const b = e.target.closest('[data-u]'); if (!b) return; if (b.dataset.u === '__otra') { const sel = m.q('#f-uni-otra'); sel.hidden = false; try { sel.focus(); if (sel.showPicker) sel.showPicker(); } catch (_) {} if (!RAPIDAS.some(r => r[0] === uSel)) return; return; } uSel = b.dataset.u; m.q('#f-uni-otra').hidden = true; pintarUnidad(); };
      m.q('#f-uni-otra').onchange = e => { if (e.target.value) { uSel = e.target.value; pintarUnidad(); } };
    }
    const pintarGan = () => {
      const pr = num(m.q('#f-precio').value), co = num(m.q('#f-costo').value), el = m.q('#f-gan');
      if (pr == null) { el.className = 'b-banda info'; el.textContent = 'Escribe el precio y el costo para ver cuánto ganas.'; return; }
      if (co == null) { el.className = 'b-banda info'; el.textContent = 'Si pones el costo, te decimos cuánto ganas por cada venta.'; return; }
      const g = r2(pr - co);
      el.className = 'b-banda ' + (g < 0 ? 'mal' : 'ok');
            const cada = (() => { const u = uObj(); return u.codigo === 'unidad' || (m.q('#f-serv') && m.q('#f-serv').checked) ? 'cada uno' : `cada ${u.nombre.toLowerCase()}`; })();
      el.innerHTML = g < 0 ? `⚠️ Estás vendiendo <b>por debajo del costo</b>: pierdes ${dinero(-g)} en ${cada}.` : `Ganas <b>${dinero(g)}</b> por ${cada}${pr > 0 ? ` (${Math.round(g / pr * 100)}%)` : ''}.`;
    };
    m.q('#f-precio').oninput = pintarGan; m.q('#f-costo').oninput = pintarGan;
    const serv = m.q('#f-serv'); const ponerServ = () => { m.q('#f-stock-campos').style.display = serv.checked ? 'none' : ''; const uc = m.q('#f-uni-campo'); if (uc) uc.style.display = serv.checked ? 'none' : ''; if (serv.checked) { const av = m.q('#f-uni-av'); if (av) av.hidden = true; } else pintarUnidad(); pintarGan(); }; serv.onchange = ponerServ;
    if (esServ) { const uc = m.q('#f-uni-campo'); if (uc) uc.remove(); const av = m.q('#f-uni-av'); if (av) av.remove(); }
    ponerServ();
    m.q('#f-foto').onchange = async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      m.q('#f-prev').innerHTML = '<div class="foto" style="width:86px;height:86px;border-radius:18px"><div class="giro"></div></div>';
      try { fotoBlob = await comprimirFoto(f); quitarFoto = false; const u = URL.createObjectURL(fotoBlob); m.q('#f-prev').innerHTML = `<div class="foto" style="width:86px;height:86px;border-radius:18px"><img src="${u}" alt=""></div>`; m.q('#f-quitar').hidden = false; }
      catch (err) { toast(msgError(err), 'mal'); m.q('#f-prev').innerHTML = fotoHtml(p || { nombre: '?' }, 'foto'); }
    };
    m.q('#f-quitar').onclick = () => { fotoBlob = null; quitarFoto = true; m.q('#f-prev').innerHTML = fotoHtml({ nombre: m.q('#f-nombre').value || '?' }, 'foto'); m.q('#f-quitar').hidden = true; };
    const fe = m.q('#f-esc'); if (fe) fe.onclick = () => BEscaner.abrir({ titulo: 'Escanear código del producto', alLeer: c => { m.q('#f-cod').value = c; return false; } });
    const idNuevo = uuid();   // mismo id en cada intento: un doble clic nunca crea dos productos
    m.q('#f-ok').onclick = () => conBoton(m.q('#f-ok'), async () => {
      const err = m.q('#f-err'); err.textContent = '';
      const nombre = m.q('#f-nombre').value.trim(), precio = num(m.q('#f-precio').value), costo = num(m.q('#f-costo').value);
      const uG = uObj(), conUni = !serv.checked && !esServ && !!m.q('#f-uni');
      const redU = v => v == null ? v : (conUni && uG.codigo !== 'unidad' ? Math.round(v * 1000) / 1000 : v);
      const stockTxt = nuevo && !serv.checked ? m.q('#f-stock').value : '';
      const stock = nuevo && !serv.checked ? (redU(conUni && uG.codigo !== 'unidad' && String(stockTxt).trim() ? leerCant(stockTxt) : num(stockTxt)) || 0) : null, minimo = redU(num(m.q('#f-min').value));
      if (stock != null && !isFinite(stock)) { err.textContent = 'Escribe una existencia válida (ej.: 12 o 12.5).'; return; }
      if (!nombre) { err.textContent = 'Escribe el nombre del producto.'; return; }
      if (precio == null || precio < 0) { err.textContent = 'Escribe el precio de venta.'; return; }
      if ((costo != null && costo < 0) || (stock != null && stock < 0) || (minimo != null && minimo < 0)) { err.textContent = 'Los números no pueden ser negativos.'; return; }
      const dup = B.productos.find(x => x.id !== (p && p.id) && x.nombre.trim().toLowerCase() === nombre.toLowerCase());
      if (dup && !(await confirmar('Nombre repetido', `Ya tienes un producto llamado <b>${esc(dup.nombre)}</b>. ¿Guardar otro con el mismo nombre?`, 'Sí, guardar'))) return;
      const cod = m.q('#f-cod').value.trim();
      if (cod) { const dc = B.productos.find(x => x.id !== (p && p.id) && (x.codigo_barras || '') === cod); if (dc) { err.textContent = `Ese código ya lo tiene "${dc.nombre}".`; return; } }
      try {
        if (fotoBlob) fotoUrl = await subirFoto(fotoBlob, 'productos');
        const fila = { nombre, precio: r2(precio), costo: verCostos ? r2(costo || 0) : r2(p ? Number(p.costo) || 0 : 0), stock_minimo: minimo || 0, categoria: m.q('#f-cat').value.trim() || null, codigo_barras: cod || null, imagen_url: quitarFoto ? null : (fotoUrl || null) };
        // Unidad: solo se escribe si es nueva o si cambió (un producto que sigue "por unidad" no se toca)
        if (conUni && (nuevo ? uG.codigo !== 'unidad' : uG.codigo !== uIni.codigo)) Object.assign(fila, { unidad_codigo: uG.codigo, unidad_medida: uG.nombre.toLowerCase(), permite_fraccion: !!uG.fraccionable });
        if (nuevo) {
          const ins = { id: idNuevo, auth_user_id: B.uid, tipo: serv.checked ? 'servicio' : 'producto', activo: true, stock_actual: serv.checked ? 0 : (conUni && uG.codigo !== 'unidad' ? stock || 0 : r2(stock || 0)), tipo_precio: 'fijo', ...fila };
          const { error } = await sb.from('productos').insert(ins);
          if (error && !(error.code === '23505' && /productos_pkey/.test(error.message || ''))) throw error;
          toast('Producto guardado ✅', 'ok');
        } else {
          await leer(sb.from('productos').update(fila).eq('id', p.id).eq('auth_user_id', B.uid).select('id'));
          toast('Cambios guardados', 'ok');
        }
        m.cerrar(); despues && despues();
      } catch (e) { err.textContent = msgError(e); }
    }, 'Guardando…');
  }

  /* ============================================================
     REPORTES
     ============================================================ */
  const REP = { per: 'hoy', desde: null, hasta: null };
  function rango(per) {
    const d = new Date(), iso = x => new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const hoy = iso(d);
    if (per === 'hoy') return [hoy, hoy];
    if (per === 'ayer') { const a = iso(new Date(Date.now() - 864e5)); return [a, a]; }
    if (per === 'semana') { const dw = (d.getDay() + 6) % 7; return [iso(new Date(Date.now() - dw * 864e5)), hoy]; }
    if (per === 'mes') return [hoy.slice(0, 8) + '01', hoy];
    if (per === 'mespasado') { const p = new Date(d.getFullYear(), d.getMonth() - 1, 1), u = new Date(d.getFullYear(), d.getMonth(), 0); return [iso(p), iso(u)]; }
    return [REP.desde || hoy, REP.hasta || hoy];
  }
  async function reportes(main) {
    if (!puede('reportes')) { N.ir('inicio'); return; }
    const verCostos = puede('ver.costos'), exporta = puede('rep.exportar');
    main.innerHTML = `${tip('reportes')}<div class="v-cab"><div><h1>Reportes</h1><p id="r-sub"></p></div>
      ${exporta ? `<div class="v-acc"><button class="btn btn-ok" type="button" id="r-xls">${I.excel}Descargar Excel</button><button class="btn btn-sec" type="button" id="r-pdf">${I.impr}Imprimir / PDF</button></div>` : ''}</div>
      <div class="chips" id="r-per"></div><div id="r-rango" class="dos oculto" style="max-width:420px;margin-bottom:10px"><input class="inp" type="date" id="r-d" aria-label="Desde"><input class="inp" type="date" id="r-h" aria-label="Hasta"></div>
      <div id="r-cuerpo"><div class="giro" style="margin:30px auto"></div></div>`;
    const pers = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['mespasado', 'Mes pasado'], ['rango', 'Elegir fechas']];
    const pintarPer = () => { $('r-per').innerHTML = pers.map(([k, t]) => `<button class="chip ${REP.per === k ? 'act' : ''}" type="button" data-p="${k}">${t}</button>`).join(''); $('r-rango').classList.toggle('oculto', REP.per !== 'rango'); };
    pintarPer();
    $('r-per').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; REP.per = b.dataset.p; if (REP.per === 'rango') { const [a, z] = rango('mes'); REP.desde = REP.desde || a; REP.hasta = REP.hasta || z; $('r-d').value = REP.desde; $('r-h').value = REP.hasta; } pintarPer(); cargar(); };
    $('r-d').onchange = () => { REP.desde = $('r-d').value; if (REP.hasta && REP.desde > REP.hasta) { REP.hasta = REP.desde; $('r-h').value = REP.hasta; } cargar(); };
    $('r-h').onchange = () => { REP.hasta = $('r-h').value; if (REP.desde && REP.hasta < REP.desde) { REP.desde = REP.hasta; $('r-d').value = REP.desde; } cargar(); };
    let datos = null, pedido = 0, mostrar = 100;
    if (exporta) {
      $('r-xls').onclick = () => datos && conBoton($('r-xls'), () => exportarExcel(datos, verCostos), 'Preparando…');
      $('r-pdf').onclick = () => datos && imprimirReporte(datos, verCostos);
    }
    async function cargar() {
      const yo = ++pedido; mostrar = 100;
      const [d, h] = rango(REP.per);
      $('r-sub').textContent = d === h ? new Date(d + 'T12:00:00').toLocaleDateString('es-NI', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : `Del ${new Date(d + 'T12:00:00').toLocaleDateString('es-NI', { day: 'numeric', month: 'short' })} al ${new Date(h + 'T12:00:00').toLocaleDateString('es-NI', { day: 'numeric', month: 'short', year: 'numeric' })}`;
      const c = $('r-cuerpo'); c.innerHTML = '<div class="giro" style="margin:30px auto"></div>';
      try {
        const hSig = new Date(new Date(h + 'T12:00:00').getTime() + 864e5).toISOString().slice(0, 10);
        // Se lee TODO el período, de 1000 en 1000 (sin límite de filas)
        const ventas = await leerTodo(() => sb.from('ventas').select('id, numero_venta, fecha, created_at, total, costo_total, estado, metodo_pago_nombre, creado_por_nombre').eq('auth_user_id', B.uid).gte('fecha', d).lt('fecha', hSig).order('created_at', { ascending: false }).order('id'));
        const ids = ventas.map(v => v.id);
        let det = [];
        for (let i = 0; i < ids.length; i += 100) {
          const trozo = ids.slice(i, i + 100);
          det = det.concat(await leerTodo(() => sb.from('venta_detalles').select('id, venta_id, producto_id, producto_nombre, cantidad, precio, costo, subtotal, ganancia').in('venta_id', trozo).order('id')));
        }
        if (yo !== pedido || main.dataset.v !== 'reportes') return;
        const anuladas = new Set(ventas.filter(v => v.estado === 'anulada').map(v => v.id));
        datos = { d, h, ventas, vig: ventas.filter(v => v.estado !== 'anulada'), det, detVig: det.filter(l => !anuladas.has(l.venta_id)) };
        pintarReporte(c, datos);
      } catch (e) { if (yo === pedido) c.innerHTML = `<div class="b-banda mal">No se pudo leer el reporte completo: ${esc(msgError(e))} <button class="btn btn-sm btn-sec" type="button" id="r-rein">Reintentar</button></div>`; const b = $('r-rein'); if (b) b.onclick = cargar; datos = null; }
    }
    cargar();
    function pintarReporte(c, x) {
      const tot = x.vig.reduce((a, v) => a + Number(v.total || 0), 0), cos = x.vig.reduce((a, v) => a + Number(v.costo_total || 0), 0);
      const gan = tot - cos, n = x.vig.length, anul = x.ventas.length - n;
      const dias = []; { let a = new Date(x.d + 'T12:00:00'); const z = new Date(x.h + 'T12:00:00'); let k = 0; while (a <= z && k < 62) { const iso = a.toISOString().slice(0, 10); dias.push({ iso, et: x.d === x.h ? '' : (dias.length < 8 ? a.toLocaleDateString('es-NI', { weekday: 'short' }).replace('.', '') : String(a.getDate())), v: 0 }); a = new Date(a.getTime() + 864e5); k++; } }
      x.vig.forEach(v => { const dd = dias.find(y => y.iso === String(v.fecha).slice(0, 10)); if (dd) dd.v += Number(v.total || 0); });
      const top = resumenProductos(x.detVig).slice(0, 8); const maxT = Math.max(1, ...top.map(t => t.t));
      const mets = resumenMetodos(x.vig);
      const filas = () => x.ventas.slice(0, mostrar).map(v => `<tr class="${v.estado === 'anulada' ? 'anulada' : ''}" data-v="${esc(v.id)}" style="cursor:pointer">
          <td><b>${esc(v.numero_venta)}</b><br><small style="color:var(--tx3)" class="solo-movil-txt">${esc(v.metodo_pago_nombre || '')}${v.creado_por_nombre ? ' · ' + esc(v.creado_por_nombre) : ''}</small></td>
          <td>${fechaCorta(v.created_at)}<br><small style="color:var(--tx3)">${horaCorta(v.created_at)}</small></td>
          <td class="solo-pc">${esc(v.metodo_pago_nombre || '')}</td><td class="solo-pc">${esc(v.creado_por_nombre || '')}</td>
          ${verCostos ? `<td class="der num solo-pc">${v.estado === 'anulada' ? '—' : dinero(Number(v.total) - Number(v.costo_total || 0))}</td>` : ''}
          <td class="der num"><b>${dinero(v.total)}</b></td></tr>`).join('');
      c.innerHTML = `<div class="grid g4" style="margin-bottom:18px">
          <div class="kpi ac"><span class="ki">🛒</span><small>Vendiste</small><b class="num">${dinero(tot)}</b><em>${n} venta${n === 1 ? '' : 's'}</em></div>
          ${verCostos ? `<div class="kpi"><span class="ki">📈</span><small>Ganaste</small><b class="num" style="color:${gan < 0 ? 'var(--mal)' : 'var(--ok)'}">${dinero(gan)}</b><em>${tot > 0 ? Math.round(gan / tot * 100) + '% de lo vendido' : '—'}</em></div>` : ''}
          <div class="kpi"><span class="ki">🧾</span><small>Venta promedio</small><b class="num">${dinero(n ? tot / n : 0)}</b><em>por cliente</em></div>
          <div class="kpi"><span class="ki">↩️</span><small>Anuladas</small><b class="num">${anul}</b><em>no cuentan en los totales</em></div></div>
        <div class="grid rep-grid">
          <div class="grid" style="align-content:start">${dias.length > 1 ? `<div class="tj"><h2>Ventas por día</h2>${barras(dias.map(dd => ({ et: dd.et, v: dd.v, hoy: dd.iso === hoyISO() })))}</div>` : ''}
            <div class="tj"><h2>Lo que más se vende</h2><div class="rank">${top.map(t => `<div><div class="lin"><span><b>${esc(t.n)}</b> · ${t.ab ? esc(conAb(t.c, t.ab)) : cant(t.c) + ' und.'}</span><b class="num">${dinero(t.t)}</b></div><div class="bar"><i style="width:${Math.round(t.t / maxT * 100)}%"></i></div></div>`).join('') || '<div class="vacio">Sin ventas en este período.</div>'}</div></div>
            <div class="tj"><h2>Cómo te pagaron</h2><div class="lista">${mets.map(m => `<div class="fila"><div class="t"><b>${esc(m.k)}</b><small>${m.n} venta${m.n === 1 ? '' : 's'}</small></div><span class="m num">${dinero(m.t)}</span></div>`).join('') || '<div class="vacio">—</div>'}</div></div></div>
          <div class="tj" style="align-self:start"><h2>Ventas (${x.ventas.length})</h2><div style="overflow-x:auto"><table class="tabla"><thead><tr><th>Venta</th><th>Fecha</th><th class="solo-pc">Pago</th><th class="solo-pc">Atendió</th>${verCostos ? '<th class="der solo-pc">Ganancia</th>' : ''}<th class="der">Total</th></tr></thead><tbody id="r-filas">
            ${filas() || `<tr><td colspan="6"><div class="vacio">Sin ventas en este período.</div></td></tr>`}
          </tbody></table></div>${x.ventas.length > mostrar ? `<button class="btn btn-sec btn-blq" type="button" id="r-mas" style="margin-top:10px">Ver más ventas (${x.ventas.length - mostrar} más)</button>` : ''}</div></div>`;
      c.querySelector('#r-filas').onclick = e => { const tr = e.target.closest('[data-v]'); if (tr) detalleVenta(x.ventas.find(v => v.id === tr.dataset.v), cargar); };
      const mas = $('r-mas'); if (mas) mas.onclick = () => { mostrar += 200; pintarReporte(c, x); };
    }
  }
  function resumenProductos(det) {
    const m = {}; det.forEach(l => { const k = l.producto_nombre || 'Producto'; m[k] = m[k] || { n: k, c: 0, t: 0, g: 0, ab: abDe(l.producto_id) }; m[k].c += Number(l.cantidad || 0); m[k].t += Number(l.subtotal || 0); m[k].g += Number(l.ganancia || 0); });
    return Object.values(m).sort((a, b) => b.t - a.t);
  }
  function resumenMetodos(vig) {
    const m = {}; vig.forEach(v => { const k = v.metodo_pago_nombre || 'Efectivo'; m[k] = m[k] || { k, t: 0, n: 0 }; m[k].t += Number(v.total || 0); m[k].n++; });
    return Object.values(m).sort((a, b) => b.t - a.t);
  }
  async function detalleVenta(v, despues) {
    const m = modal({ titulo: v.numero_venta, html: '<div class="giro" style="margin:20px auto"></div>' });
    try {
      const det = await leer(sb.from('venta_detalles').select('producto_id, producto_nombre, cantidad, precio, subtotal').eq('venta_id', v.id));
      const anulada = v.estado === 'anulada';
      m.q('.modal-cuerpo').innerHTML = `${anulada ? '<div class="b-banda mal">Esta venta está anulada.</div>' : ''}
        <div style="color:var(--tx2);font-size:13.5px;margin-bottom:8px">${new Date(v.created_at).toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' })} · ${esc(v.metodo_pago_nombre || '')}${v.creado_por_nombre ? ' · ' + esc(v.creado_por_nombre) : ''}</div>
        <div class="lista">${det.map(l => `<div class="fila"><div class="t"><b>${esc(l.producto_nombre)}</b><small>${esc(conAb(l.cantidad, abDe(l.producto_id)))} × ${dinero(l.precio)}</small></div><span class="m num">${dinero(l.subtotal)}</span></div>`).join('')}
        <div class="fila"><div class="t"><b>Total</b></div><span class="m num" style="font-size:18px">${dinero(v.total)}</span></div></div>
        <div class="grid g2" style="margin-top:14px"><button class="btn btn-sec" type="button" id="dv-imp">${I.impr}Ticket</button>${anulada || !puede('rep.anular') ? '' : '<button class="btn btn-ghost" type="button" id="dv-anular" style="color:var(--mal)">Anular venta</button>'}</div>`;
      m.q('#dv-imp').onclick = () => imprimirTicket({ vendedor: v.creado_por_nombre || '', numero: v.numero_venta, total: Number(v.total), metodo: v.metodo_pago_nombre || '', recibido: null, vuelto: null, items: det.map(l => ({ nombre: l.producto_nombre, cantidad: Number(l.cantidad), precio: Number(l.precio), ab: abDe(l.producto_id) })), fecha: new Date(v.created_at) });
      const an = m.q('#dv-anular');
      if (an) an.onclick = async () => {
        if (!(await confirmar('Anular venta', `¿Anular <b>${esc(v.numero_venta)}</b> de ${dinero(v.total)}? Los productos vuelven al inventario y el dinero sale de Caja. No se puede deshacer.`, 'Sí, anular', true))) return;
        conBoton(an, async () => {
          try { const { error } = await sb.rpc('venta_anular_atomica', { p_venta_id: v.id }); if (error) throw error; m.cerrar(); toast('Venta anulada', 'ok'); despues && despues(); }
          catch (e) { toast(msgError(e), 'mal'); }
        }, 'Anulando…');
      };
    } catch (e) { m.q('.modal-cuerpo').innerHTML = `<div class="b-banda mal">${esc(msgError(e))}</div>`; }
  }
  /* ---------- Excel profesional (.xlsx) ---------- */
  const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
  async function exportarExcel(x, verCostos) {
    await N.cargarScript(XLSX_URL);
    const X = window.XLSX; if (!X || !X.utils) throw new Error('No se pudo preparar el Excel. Intenta de nuevo.');
    // inventario actual (completo)
    let inv = [];
    try { inv = await leerTodo(() => sb.from('productos').select('nombre, categoria, codigo_barras, sku, tipo, precio, costo, stock_actual, stock_minimo, unidad_codigo, unidad_medida, permite_fraccion').eq('auth_user_id', B.uid).eq('activo', true).order('nombre').order('id')); } catch (_) { inv = B.productos || []; }
    const neg = B.cfg.nombre_comercial || 'Mi negocio', sim = N.simbolo();
    const FMT = `"${sim}" #,##0.00;[Red]-"${sim}" #,##0.00`, FCANT = '#,##0.###', FPCT = '0.0%';
    const AZUL = '1E40AF', BORDE = { style: 'thin', color: { rgb: 'D5DCE8' } };
    const bordes = { top: BORDE, bottom: BORDE, left: BORDE, right: BORDE };
    const st = {
      tit: { font: { bold: true, sz: 16, color: { rgb: '0D1526' } } },
      sub: { font: { sz: 10.5, color: { rgb: '5B6478' } } },
      cab: { font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 11 }, fill: { fgColor: { rgb: AZUL } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: bordes },
      txt: { border: bordes, alignment: { vertical: 'center' } },
      zeb: { border: bordes, fill: { fgColor: { rgb: 'F4F7FC' } }, alignment: { vertical: 'center' } },
      tot: { font: { bold: true }, fill: { fgColor: { rgb: 'E3EBFA' } }, border: { top: { style: 'medium', color: { rgb: AZUL } }, bottom: BORDE, left: BORDE, right: BORDE } },
      kl: { font: { bold: true, color: { rgb: '4B5570' } }, border: bordes, fill: { fgColor: { rgb: 'F4F7FC' } } },
      kv: { font: { bold: true, sz: 13 }, border: bordes },
      anul: { font: { color: { rgb: 'B91C1C' }, italic: true }, border: bordes },
    };
    const texto = v => (v == null ? '' : String(v)).slice(0, 32000);
    // Hoja con título, subtítulo, tabla con encabezado fijo, filtro y fila de totales
    function hoja(titulo, columnas, filas, opciones) {
      opciones = opciones || {};
      const ws = {}, R0 = 3; let maxC = columnas.length;
      const put = (r, c, v, t, s, z) => { ws[X.utils.encode_cell({ r, c })] = { v, t, s, z }; };
      put(0, 0, titulo, 's', st.tit);
      put(1, 0, `${neg} · Del ${fmtF(x.d)} al ${fmtF(x.h)} · Generado el ${new Date().toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' })}`, 's', st.sub);
      columnas.forEach((col, c) => put(R0, c, col.t, 's', st.cab));
      filas.forEach((f, i) => {
        const base = f._anulada ? st.anul : (i % 2 ? st.zeb : st.txt);
        columnas.forEach((col, c) => {
          let v = typeof col.v === 'function' ? col.v(f) : f[col.v];
          if (col.tipo === 'n' || col.tipo === 'm' || col.tipo === 'c' || col.tipo === 'p') { v = v == null || v === '' ? null : Number(v); if (v == null || !isFinite(v)) { put(R0 + 1 + i, c, '', 's', base); return; } put(R0 + 1 + i, c, col.tipo === 'c' ? Math.round(v * 1000) / 1000 : Math.round(v * 100) / 100, 'n', Object.assign({}, base, { alignment: { horizontal: 'right' } }), col.tipo === 'm' ? FMT : col.tipo === 'p' ? FPCT : FCANT); }
          else if (col.tipo === 'd') put(R0 + 1 + i, c, v ? new Date(v + (String(v).length === 10 ? 'T12:00:00' : '')) : '', v ? 'd' : 's', Object.assign({}, base, { alignment: { horizontal: 'center' } }), 'dd/mm/yyyy');
          else put(R0 + 1 + i, c, texto(v), 's', base);
        });
      });
      let ult = R0 + filas.length;
      if (opciones.totales && filas.length) {
        ult++;
        columnas.forEach((col, c) => {
          const letra = X.utils.encode_col(c);
          if (c === 0) put(ult, c, 'TOTAL', 's', st.tot);
          else if (col.suma) ws[X.utils.encode_cell({ r: ult, c })] = { t: 'n', f: `SUBTOTAL(9,${letra}${R0 + 2}:${letra}${R0 + 1 + filas.length})`, v: filas.reduce((a, f) => a + (Number(typeof col.v === 'function' ? col.v(f) : f[col.v]) || 0), 0), s: Object.assign({}, st.tot, { alignment: { horizontal: 'right' } }), z: col.tipo === 'm' ? FMT : FCANT };
          else put(ult, c, '', 's', st.tot);
        });
      }
      if (!filas.length) put(R0 + 1, 0, 'Sin datos en este período', 's', st.sub);
      ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(ult, R0 + 1), c: maxC - 1 } });
      ws['!cols'] = columnas.map(col => ({ wch: col.w || 14 }));
      ws['!rows'] = [{ hpt: 24 }, { hpt: 16 }, { hpt: 8 }, { hpt: 30 }];
      ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(0, maxC - 1) } }, { s: { r: 1, c: 0 }, e: { r: 1, c: Math.max(0, maxC - 1) } }];
      if (filas.length) ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: R0, c: 0 }, e: { r: R0 + filas.length, c: maxC - 1 } }) };
      ws['!views'] = [{ state: 'frozen', ySplit: R0 + 1, xSplit: 0, topLeftCell: X.utils.encode_cell({ r: R0 + 1, c: 0 }) }];
      ws['!freeze'] = { xSplit: 0, ySplit: R0 + 1 };
      ws['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1 };
      return ws;
    }
    const tot = x.vig.reduce((a, v) => a + Number(v.total || 0), 0), cos = x.vig.reduce((a, v) => a + Number(v.costo_total || 0), 0), n = x.vig.length;
    const wb = X.utils.book_new();

    // 1) Resumen
    const rs = {}; const put = (r, c, v, t, s, z) => { rs[X.utils.encode_cell({ r, c })] = { v, t, s, z }; };
    put(0, 0, 'Reporte de ventas', 's', st.tit);
    put(1, 0, `${neg} · Del ${fmtF(x.d)} al ${fmtF(x.h)}`, 's', st.sub);
    const kpis = [['Total vendido', tot, FMT], ['Número de ventas', n, '0'], ['Venta promedio', n ? tot / n : 0, FMT]];
    if (verCostos) kpis.push(['Costo de lo vendido', cos, FMT], ['Ganancia', tot - cos, FMT], ['Margen de ganancia', tot ? (tot - cos) / tot : 0, FPCT]);
    kpis.push(['Ventas anuladas (no suman)', x.ventas.length - n, '0']);
    let r = 3; put(r, 0, 'Indicador', 's', st.cab); put(r, 1, 'Valor', 's', st.cab); r++;
    kpis.forEach(([k, v, z]) => { put(r, 0, k, 's', st.kl); put(r, 1, Math.round(v * 10000) / 10000, 'n', st.kv, z); r++; });
    r++; put(r, 0, 'Forma de pago', 's', st.cab); put(r, 1, 'Total', 's', st.cab); put(r, 2, 'Ventas', 's', st.cab); r++;
    resumenMetodos(x.vig).forEach((m, i) => { put(r, 0, m.k, 's', i % 2 ? st.zeb : st.txt); put(r, 1, m.t, 'n', i % 2 ? st.zeb : st.txt, FMT); put(r, 2, m.n, 'n', i % 2 ? st.zeb : st.txt, '0'); r++; });
    r++; put(r, 0, 'Generado por Negocio360 Base el ' + new Date().toLocaleString('es-NI', { dateStyle: 'long', timeStyle: 'short' }), 's', st.sub);
    rs['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: 2 } }); rs['!cols'] = [{ wch: 32 }, { wch: 20 }, { wch: 12 }];
    rs['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 2 } }];
    X.utils.book_append_sheet(wb, rs, 'Resumen');

    // 2) Ventas
    const colV = [{ t: 'Nº de venta', v: 'numero_venta', w: 14 }, { t: 'Fecha', v: f => String(f.fecha).slice(0, 10), tipo: 'd', w: 12 }, { t: 'Hora', v: f => horaCorta(f.created_at), w: 10 }, { t: 'Estado', v: f => f.estado === 'anulada' ? 'Anulada' : 'Completada', w: 12 }, { t: 'Forma de pago', v: 'metodo_pago_nombre', w: 16 }, { t: 'Atendió', v: 'creado_por_nombre', w: 16 },
      { t: 'Total', v: f => f.estado === 'anulada' ? 0 : f.total, tipo: 'm', suma: true, w: 15 }];
    if (verCostos) colV.push({ t: 'Costo', v: f => f.estado === 'anulada' ? 0 : f.costo_total, tipo: 'm', suma: true, w: 15 }, { t: 'Ganancia', v: f => f.estado === 'anulada' ? 0 : Number(f.total) - Number(f.costo_total || 0), tipo: 'm', suma: true, w: 15 });
    X.utils.book_append_sheet(wb, hoja('Ventas', colV, x.ventas.slice().reverse().map(v => Object.assign({ _anulada: v.estado === 'anulada' }, v)), { totales: true }), 'Ventas');

    // 3) Detalle de productos vendidos
    const numDe = {}; x.ventas.forEach(v => { numDe[v.id] = v; });
    const hayU = x.detVig.some(l => abDe(l.producto_id));   // con libras y unidades mezcladas, no se suma la columna Cantidad
    const colD = [{ t: 'Nº de venta', v: f => (numDe[f.venta_id] || {}).numero_venta, w: 14 }, { t: 'Fecha', v: f => String((numDe[f.venta_id] || {}).fecha || '').slice(0, 10), tipo: 'd', w: 12 }, { t: 'Producto', v: 'producto_nombre', w: 34 }, { t: 'Cantidad', v: 'cantidad', tipo: 'c', suma: !hayU, w: 11 }, { t: 'Unidad', v: f => abDe(f.producto_id) || 'u', w: 8 }, { t: 'Precio', v: 'precio', tipo: 'm', w: 14 }, { t: 'Importe', v: 'subtotal', tipo: 'm', suma: true, w: 15 }];
    if (verCostos) colD.push({ t: 'Costo unit.', v: 'costo', tipo: 'm', w: 14 }, { t: 'Ganancia', v: 'ganancia', tipo: 'm', suma: true, w: 14 });
    const detOrd = x.detVig.slice().sort((a, b) => String((numDe[a.venta_id] || {}).numero_venta).localeCompare(String((numDe[b.venta_id] || {}).numero_venta)));
    X.utils.book_append_sheet(wb, hoja('Detalle de productos vendidos', colD, detOrd, { totales: true }), 'Detalle');

    // 4) Productos más vendidos
    const prods = resumenProductos(x.detVig);
    const colP = [{ t: 'Producto', v: 'n', w: 34 }, { t: hayU ? 'Cantidad' : 'Unidades', v: 'c', tipo: 'c', suma: !hayU, w: 12 }, ...(hayU ? [{ t: 'Unidad', v: f => f.ab || 'u', w: 8 }] : []), { t: 'Vendido', v: 't', tipo: 'm', suma: true, w: 15 }, { t: '% de las ventas', v: f => tot ? f.t / tot : 0, tipo: 'p', w: 14 }];
    if (verCostos) colP.push({ t: 'Ganancia', v: 'g', tipo: 'm', suma: true, w: 15 });
    X.utils.book_append_sheet(wb, hoja('Productos más vendidos', colP, prods, { totales: true }), 'Más vendidos');

    // 5) Ventas por día
    const porDia = {}; x.vig.forEach(v => { const k = String(v.fecha).slice(0, 10); porDia[k] = porDia[k] || { f: k, n: 0, t: 0, g: 0 }; porDia[k].n++; porDia[k].t += Number(v.total || 0); porDia[k].g += Number(v.total || 0) - Number(v.costo_total || 0); });
    const colDia = [{ t: 'Fecha', v: 'f', tipo: 'd', w: 13 }, { t: 'Día', v: f => new Date(f.f + 'T12:00:00').toLocaleDateString('es-NI', { weekday: 'long' }), w: 12 }, { t: 'Ventas', v: 'n', tipo: 'c', suma: true, w: 10 }, { t: 'Vendido', v: 't', tipo: 'm', suma: true, w: 15 }];
    if (verCostos) colDia.push({ t: 'Ganancia', v: 'g', tipo: 'm', suma: true, w: 15 });
    X.utils.book_append_sheet(wb, hoja('Ventas por día', colDia, Object.values(porDia).sort((a, b) => a.f.localeCompare(b.f)), { totales: true }), 'Por día');

    // 6) Inventario actual
    const colI = [{ t: 'Producto', v: 'nombre', w: 34 }, { t: 'Categoría', v: 'categoria', w: 16 }, { t: 'Código', v: f => f.codigo_barras || f.sku || '', w: 16 }, { t: 'Tipo', v: f => f.tipo === 'servicio' ? 'Servicio' : 'Producto', w: 10 }, { t: 'Existencia', v: f => f.tipo === 'servicio' ? null : f.stock_actual, tipo: 'c', w: 11 }, { t: 'Unidad', v: f => f.tipo === 'servicio' ? '' : unidadDe(f).abreviatura, w: 8 }, { t: 'Mínimo', v: f => f.tipo === 'servicio' ? null : f.stock_minimo, tipo: 'c', w: 9 }, { t: 'Precio', v: 'precio', tipo: 'm', w: 14 }];
    if (verCostos) colI.push({ t: 'Costo', v: 'costo', tipo: 'm', w: 14 }, { t: 'Valor del inventario (costo)', v: f => f.tipo === 'servicio' ? null : Math.max(0, Number(f.stock_actual) || 0) * (Number(f.costo) || 0), tipo: 'm', suma: true, w: 18 });
    colI.push({ t: 'Estado', v: f => f.tipo === 'servicio' ? '' : Number(f.stock_actual) <= 0 ? 'Agotado' : (Number(f.stock_minimo) > 0 && Number(f.stock_actual) <= Number(f.stock_minimo) ? 'Por acabarse' : 'Bien'), w: 13 });
    const wsI = hoja('Inventario actual', colI, inv, { totales: verCostos });
    X.utils.book_append_sheet(wb, wsI, 'Inventario');

    wb.Props = { Title: 'Reporte de ventas', Author: neg, CreatedDate: new Date() };
    const nombre = `Reporte ${neg} ${x.d}${x.d !== x.h ? ' a ' + x.h : ''}`.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 90) + '.xlsx';
    let datosXls = X.write(wb, { type: 'array', bookType: 'xlsx', compression: true, cellStyles: true });
    try { datosXls = fijarEncabezados(X, datosXls, wb.SheetNames.map(n => n === 'Resumen' ? 0 : 4)); } catch (_) { /* si falla, se descarga igual, solo sin encabezado fijo */ }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([datosXls], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = nombre; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('Excel descargado ✅', 'ok');
  }
  // Deja fijas las filas de título y encabezado al bajar en Excel (la librería no lo hace sola)
  function fijarEncabezados(X, datos, filasFijas) {
    const zip = X.CFB.read(new Uint8Array(datos), { type: 'array' });
    const dec = new TextDecoder(), enc = new TextEncoder();
    filasFijas.forEach((n, i) => {
      if (!n) return;
      const k = zip.FullPaths.findIndex(p => p.endsWith('xl/worksheets/sheet' + (i + 1) + '.xml'));
      if (k < 0) return;
      const f = zip.FileIndex[k]; let xml = dec.decode(f.content);
      const nuevo = xml.replace('<sheetView workbookViewId="0"/>', `<sheetView workbookViewId="0"><pane ySplit="${n}" topLeftCell="A${n + 1}" activePane="bottomLeft" state="frozen"/></sheetView>`);
      if (nuevo !== xml) { f.content = enc.encode(nuevo); f.size = f.content.length; }
    });
    return X.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true });
  }
  function fmtF(iso) { return new Date(iso + 'T12:00:00').toLocaleDateString('es-NI', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
  function imprimirReporte(x, verCostos) {
    const tot = x.vig.reduce((a, v) => a + Number(v.total || 0), 0), cos = x.vig.reduce((a, v) => a + Number(v.costo_total || 0), 0);
    const w = window.open('', '_blank'); if (!w) { toast('Permite las ventanas emergentes para imprimir.', 'av'); return; }
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Reporte ${x.d} a ${x.h}</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}h1{font-size:20px;margin:0}p{color:#555}table{width:100%;border-collapse:collapse;margin-top:16px;font-size:13px}th,td{border-bottom:1px solid #ddd;padding:6px;text-align:left}td.d,th.d{text-align:right}.k{display:flex;gap:24px;margin-top:14px}.k div{border:1px solid #ddd;border-radius:10px;padding:10px 14px}.k b{display:block;font-size:18px}</style></head><body>
      ${N.logoNegocio() ? `<img src="${esc(N.logoNegocio())}" style="max-height:56px;max-width:180px;object-fit:contain;margin-bottom:8px" alt="">` : ''}<h1>${esc(B.cfg.nombre_comercial || 'Mi negocio')} — Reporte de ventas</h1><p>Del ${esc(x.d)} al ${esc(x.h)}</p>
      <div class="k"><div>Vendido<b>${esc(dinero(tot))}</b></div>${verCostos ? `<div>Ganancia<b>${esc(dinero(tot - cos))}</b></div>` : ''}<div>Ventas<b>${x.vig.length}</b></div></div>
      <table><thead><tr><th>Venta</th><th>Fecha</th><th>Pago</th><th>Estado</th><th class="d">Total</th></tr></thead><tbody>
      ${x.ventas.map(v => `<tr><td>${esc(v.numero_venta)}</td><td>${esc(new Date(v.created_at).toLocaleString('es-NI', { dateStyle: 'short', timeStyle: 'short' }))}</td><td>${esc(v.metodo_pago_nombre || '')}</td><td>${v.estado === 'anulada' ? 'Anulada' : 'Completada'}</td><td class="d">${esc(dinero(v.total))}</td></tr>`).join('')}
      </tbody></table><script>window.onload=function(){window.print()}<\/script></body></html>`);
    w.document.close();
  }

  /* ============================================================
     MI NEGOCIO y USUARIOS
     ============================================================ */
  function miNegocio(primeraVez) {
    const c = B.cfg;
    const m = modal({
      titulo: 'Mi negocio',
      html: `<label class="campo"><span>Nombre del negocio *</span><input class="inp" id="g-nom" maxlength="80" value="${esc(c.nombre_comercial || '')}" placeholder="Ej.: Pulpería La Bendición" autofocus></label>
        <label class="campo"><span>Moneda</span><select class="inp" id="g-mon"><option value="NIO" ${c.moneda !== 'USD' ? 'selected' : ''}>Córdobas (C$)</option><option value="USD" ${c.moneda === 'USD' ? 'selected' : ''}>Dólares ($)</option></select><small>Cámbiala solo al empezar, antes de vender.</small></label>
        <div class="dos"><label class="campo"><span>Teléfono</span><input class="inp" id="g-tel" maxlength="30" inputmode="tel" value="${esc(c.telefono || '')}"></label>
        <label class="campo"><span>Dirección</span><input class="inp" id="g-dir" maxlength="150" value="${esc(c.direccion || '')}"></label></div>
        <div class="dos"><label class="campo"><span>RUC (opcional)</span><input class="inp" id="g-ruc" maxlength="30" value="${esc(c.ruc || '')}" autocomplete="off"></label>
        <label class="campo"><span>Tu WhatsApp (para recibir cierres)</span><input class="inp" id="g-wa" maxlength="20" inputmode="tel" value="${esc(c.whatsapp || '')}" placeholder="Ej.: 8888 8888"></label></div>
        <small style="color:var(--tx3)">El nombre, el teléfono y la dirección salen en el ticket.</small><div class="err" id="g-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="g-ok">Guardar</button>`,
    });
    m.q('#g-ok').onclick = () => conBoton(m.q('#g-ok'), async () => {
      const nom = m.q('#g-nom').value.trim();
      if (!nom) { m.q('#g-err').textContent = 'Escribe el nombre de tu negocio.'; return; }
      const fila = { auth_user_id: B.uid, nombre_comercial: nom, moneda: m.q('#g-mon').value, telefono: m.q('#g-tel').value.trim() || null, direccion: m.q('#g-dir').value.trim() || null, ruc: m.q('#g-ruc').value.trim() || null, whatsapp: m.q('#g-wa').value.trim() || null, onboarding_completado: true, onboarding_step: 5 };
      if (!c.auth_user_id) Object.assign(fila, { pais: 'NI', zona_horaria: 'America/Managua', tipo_negocio: 'retail' });
      try {
        const d = await leer(sb.from('configuracion_empresa').upsert(fila, { onConflict: 'auth_user_id' }).select('*').maybeSingle());
        B.cfg = d || Object.assign(B.cfg, fila);
        try { await sb.from('usuarios').update({ onboarding_completado: true }).eq('auth_user_id', B.uid); } catch (_) {}
        N.pintarMarco(); m.cerrar(); toast('Datos guardados', 'ok');
        if (B.vista === 'inicio' && !primeraVez) N.ir('inicio');
      } catch (e) { m.q('#g-err').textContent = msgError(e); }
    }, 'Guardando…');
    return m;
  }

  async function usuarios() {
    const m = modal({ titulo: 'Usuarios', html: '<div class="giro" style="margin:20px auto"></div>' });
    const pintar = async () => {
      await N.cargarPerfiles();
      let est = { limite: 2, activos: 1, admin_con_codigo: false };
      try { est = await leer(sb.rpc('basico_usuarios_estado')) || est; } catch (_) {}
      const d = N.dueno(), emps = N.empleados(), limite = Number(est.limite) || 2, usados = B.perfiles.length;
      const lleno = usados >= limite;
      m.q('.modal-cuerpo').innerHTML = `<div class="b-banda info" style="margin-bottom:14px">Tu plan incluye <b>${limite} usuario${limite === 1 ? '' : 's'}</b>: estás usando ${usados}.</div>
        <div class="lista">
          <div class="fila"><span class="b-av" style="background:${colorDe('Dueño')}">D</span><div class="t"><b>Dueño (tú)</b><small>Acceso completo · ${est.admin_con_codigo ? 'con código ✅' : 'sin código'}</small></div>${est.admin_con_codigo ? '' : '<button class="btn btn-sm btn-sec" type="button" id="u-cod">Poner código</button>'}</div>
          ${emps.map(e => `<div class="fila"><span class="b-av" style="background:${colorDe(e.nombre)}">${esc(iniciales(e.nombre))}</span><div class="t"><b>${esc(e.nombre)}</b><small>${esc(resumenPermisos(e))}</small></div><button class="btn btn-sm btn-sec" type="button" data-perm="${esc(e.id)}">Permisos</button><button class="btn btn-sm btn-ghost" type="button" data-del="${esc(e.id)}" style="color:var(--mal)">Quitar</button></div>`).join('')}
        </div>
        ${lleno ? `<div class="b-banda av" style="margin-top:14px">👥 <span>Llegaste al límite de tu plan. <b>Cada usuario extra cuesta US$1 al mes.</b></span></div>
          <a class="btn btn-ok btn-blq" style="margin-top:6px" target="_blank" rel="noopener" href="https://wa.me/50581294177?text=${encodeURIComponent('Hola, quiero agregar un usuario más a mi cuenta Negocio360 Base (' + B.email + ')')}">${I.wa}Pedir usuario extra por WhatsApp</a>`
          : `<button class="btn btn-pri btn-blq" type="button" id="u-nuevo" style="margin-top:14px">${I.mas}Agregar empleado</button>`}
        <p style="color:var(--tx3);font-size:12.5px;margin-top:12px">Cada persona entra con su propio código de 4 números. Toca "Permisos" para elegir qué puede ver y hacer cada empleado.</p>`;
      const bc = m.q('#u-cod'); if (bc) bc.onclick = () => ponerCodigoDueno(d, pintar);
      const bn = m.q('#u-nuevo'); if (bn) bn.onclick = () => { if (!est.admin_con_codigo) { toast('Primero ponle un código al Dueño, para que un empleado no pueda entrar como dueño.', 'av', 6000); ponerCodigoDueno(d, () => { pintar().then(() => nuevoEmpleado(pintar)); }); } else nuevoEmpleado(pintar); };
      m.qa('[data-perm]').forEach(b => b.onclick = () => {
        const e = emps.find(x => x.id === b.dataset.perm);
        editorPermisos(e.nombre, [...(N.permisosDe(e) || [])], async perms => {
          const { error } = await sb.rpc('editar_perfil_grupo', { p_id: e.id, p_nombre: e.nombre, p_modulos: ['b2', ...perms] });
          if (error) throw error;
          toast(`Permisos de ${e.nombre} guardados ✅`, 'ok'); pintar();
        });
      });
      m.qa('[data-del]').forEach(b => b.onclick = async () => {
        const e = emps.find(x => x.id === b.dataset.del);
        if (!(await confirmar('Quitar empleado', `¿Quitar a <b>${esc(e.nombre)}</b>? Ya no podrá entrar. Sus ventas se conservan.`, 'Quitar', true))) return;
        try { const { error } = await sb.rpc('eliminar_perfil_grupo', { p_id: e.id }); if (error) throw error; toast('Empleado quitado', 'ok'); pintar(); }
        catch (err) { toast(msgError(err), 'mal'); }
      });
    };
    pintar();
  }
  function pedirCodigoNuevo(titulo, texto, cb) {
    const m = modal({
      titulo, html: `<p style="color:var(--tx2);font-size:14px;margin-bottom:14px">${texto}</p>
        <label class="campo"><span>Código (4 números)</span><input class="inp grande num" id="c-1" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" autofocus></label>
        <label class="campo"><span>Repite el código</span><input class="inp grande num" id="c-2" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password"></label><div class="err" id="c-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="c-ok">Guardar</button>`,
    });
    m.q('#c-ok').onclick = () => conBoton(m.q('#c-ok'), async () => {
      const a = m.q('#c-1').value.trim(), b = m.q('#c-2').value.trim();
      if (!/^\d{4}$/.test(a)) { m.q('#c-err').textContent = 'El código debe tener 4 números.'; return; }
      if (a !== b) { m.q('#c-err').textContent = 'Los códigos no coinciden.'; return; }
      try { await cb(a); m.cerrar(); } catch (e) { m.q('#c-err').textContent = msgError(e); }
    }, 'Guardando…');
    return m;
  }
  function ponerCodigoDueno(d, despues) {
    pedirCodigoNuevo('Código del Dueño', 'Con este código entras como dueño. Que no lo sepan tus empleados.', async pin => {
      const { data, error } = await sb.rpc('admin_definir_codigo', { p_perfil_id: d.id, p_pin: pin, p_modo: 'inicial' });
      if (error) throw error;
      if (!data || !data.ok) throw new Error(data && data.motivo === 'codigo_en_uso' ? 'Ese código ya está en uso. Elige otro.' : data && data.motivo === 'ya_tiene_codigo' ? 'El dueño ya tiene código.' : 'No se pudo guardar el código.');
      toast('Código del dueño guardado ✅', 'ok');
      despues && despues();
    });
  }
  function nuevoEmpleado(despues) {
    const m = modal({
      titulo: 'Agregar empleado', html: `<label class="campo"><span>Nombre del empleado</span><input class="inp" id="e-nom" maxlength="40" placeholder="Ej.: María" autofocus></label><div class="err" id="e-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="e-ok">Siguiente</button>`,
    });
    m.q('#e-ok').onclick = () => {
      const nom = m.q('#e-nom').value.trim();
      if (!nom) { m.q('#e-err').textContent = 'Escribe el nombre.'; return; }
      if (B.perfiles.some(p => p.nombre.trim().toLowerCase() === nom.toLowerCase())) { m.q('#e-err').textContent = 'Ya hay alguien con ese nombre.'; return; }
      m.cerrar();
      let creado = null;
      editorPermisos(nom, N.PRESETS.vendedor.p.slice(), async perms => {
      pedirCodigoNuevo('Código de ' + nom, `${esc(nom)} usará este código para entrar.`, async pin => {
        if (!creado) {
          const { data, error } = await sb.rpc('crear_perfil_grupo', { p_nombre: nom, p_tipo: 'restringido', p_modulos: ['b2', ...perms] });
          if (error) throw error;
          creado = Array.isArray(data) ? data[0] : data;
        }
        const hash = await N.sha256('n360:' + creado.id + ':' + pin);
        const { error: e2 } = await sb.rpc('actualizar_codigo_perfil_grupo', { p_id: creado.id, p_hash: hash });
        if (e2) throw e2;
        toast(`${nom} ya puede entrar con su código ✅`, 'ok', 5000);
        despues && despues();
      });
      }, 'Siguiente');
    };
  }
  function resumenPermisos(e) {
    const s = N.permisosDe(e) || new Set();
    const mods = [['vender', 'Vende'], ['inventario', 'inventario'], ['caja', 'caja'], ['reportes', 'reportes']].filter(([k]) => s.has(k)).map(([, t]) => t);
    return 'Empleado · ' + (mods.length ? mods.join(', ') : 'sin acceso') + (s.has('ver.costos') ? ' · ve ganancias' : '');
  }
  // Editor de permisos: el dueño elige qué módulos y qué acciones tiene cada empleado
  function editorPermisos(nombre, actuales, guardar, textoBoton) {
    const sel = new Set(actuales);
    const padre = k => k.includes('.') && k !== 'ver.costos' ? { inv: 'inventario', caja: 'caja', rep: 'reportes' }[k.split('.')[0]] : null;
    const m = modal({
      titulo: 'Permisos de ' + nombre, ancho: true,
      html: `<p style="color:var(--tx2);font-size:14px;margin-bottom:10px">Usa una plantilla rápida o marca uno por uno.</p>
        <div class="presets">${Object.entries(N.PRESETS).map(([k, p]) => `<button type="button" class="opcion" data-pre="${k}"><b>${esc(p.t)}</b><small>${esc(p.d)}</small></button>`).join('')}</div>
        ${N.PERMISOS.map(g => `<div class="perm-grupo"><h4><span>${g.ico}</span>${esc(g.g)}</h4>${g.items.map(([k, t]) => `<label class="interruptor"><span>${esc(t)}</span><span class="sw"><input type="checkbox" data-k="${k}"><i></i></span></label>`).join('')}</div>`).join('')}
        <div class="b-banda info" style="margin:6px 0 0">El Inicio siempre está disponible. El dueño siempre tiene acceso a todo.</div><div class="err" id="pe-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="pe-ok">${esc(textoBoton || 'Guardar permisos')}</button>`,
    });
    const pintar = () => {
      m.qa('[data-k]').forEach(i => { i.checked = sel.has(i.dataset.k); });
      m.qa('[data-pre]').forEach(b => { const p = N.PRESETS[b.dataset.pre].p; b.classList.toggle('act', p.length === sel.size && p.every(x => sel.has(x))); });
    };
    m.qa('[data-k]').forEach(i => i.onchange = () => {
      const k = i.dataset.k;
      if (i.checked) { sel.add(k); const pd = padre(k); if (pd) sel.add(pd); }
      else { sel.delete(k); [...sel].forEach(x => { if (padre(x) === k) sel.delete(x); }); }
      pintar();
    });
    m.qa('[data-pre]').forEach(b => b.onclick = () => { sel.clear(); N.PRESETS[b.dataset.pre].p.forEach(x => sel.add(x)); pintar(); });
    m.q('#pe-ok').onclick = () => conBoton(m.q('#pe-ok'), async () => {
      if (!['vender', 'inventario', 'caja', 'reportes'].some(x => sel.has(x))) { m.q('#pe-err').textContent = 'Marca al menos un módulo (Vender, Inventario, Caja o Reportes).'; return; }
      const validos = new Set(N.PERMISOS.flatMap(g => g.items.map(x => x[0])));
      const lista = [...sel].filter(x => validos.has(x));
      try { await guardar(lista); m.cerrar(); } catch (e) { m.q('#pe-err').textContent = msgError(e); }
    }, 'Guardando…');
    pintar();
  }

  /* ============================================================
     TUTORIAL DE INICIO
     ============================================================ */
  const BTutorial = {
    bienvenida(forzar) {
      if (!esDueno()) return;
      let paso = 0;
      const total = 4;
      const m = modal({ titulo: '', clase: 'wiz', sinCerrar: !forzar && !B.cfg.nombre_comercial, html: '' });
      const pintar = () => {
        const puntos = `<div class="wiz-pasos">${Array.from({ length: total }, (_, i) => `<i class="${i <= paso ? 'act' : ''}"></i>`).join('')}</div>`;
        const cuerpo = m.q('.modal-cuerpo');
        if (paso === 0) cuerpo.innerHTML = puntos + `<div class="wiz-hero"><div class="em">👋</div><h3>¡Bienvenido a Negocio360 Base!</h3><p>Todo lo que necesitas para controlar tu negocio, fácil y rápido.</p></div>
          <div class="wiz-lista"><div><span>🛒</span><b>Vender</b> — cobra en segundos y da el vuelto exacto.</div><div><span>📦</span><b>Inventario</b> — tus productos con foto y cuánto queda.</div><div><span>💵</span><b>Caja</b> — abre y cierra el día sabiendo si cuadra.</div><div><span>📒</span><b>Fiado</b> — anota lo que te deben y cobra los abonos.</div><div><span>📊</span><b>Reportes</b> — cuánto vendes y cuánto ganas.</div></div>
          <button class="btn btn-pri btn-lg btn-blq" type="button" data-sig style="margin-top:16px">Empezar</button>`;
        if (paso === 1) {
          cuerpo.innerHTML = puntos + `<div class="wiz-hero"><div class="em">🏪</div><h3>Tu negocio</h3><p>Sale en tus tickets.</p></div>
            <label class="campo"><span>Nombre del negocio</span><input class="inp" id="w-nom" maxlength="80" value="${esc(B.cfg.nombre_comercial || '')}" placeholder="Ej.: Pulpería La Bendición"></label>
            <label class="campo"><span>¿En qué moneda vendes?</span><select class="inp" id="w-mon"><option value="NIO" ${B.cfg.moneda !== 'USD' ? 'selected' : ''}>Córdobas (C$)</option><option value="USD" ${B.cfg.moneda === 'USD' ? 'selected' : ''}>Dólares ($)</option></select></label>
            <div class="err" id="w-err"></div><button class="btn btn-pri btn-lg btn-blq" type="button" id="w-ok">Guardar y seguir</button>`;
          setTimeout(() => { const i = m.q('#w-nom'); if (i) i.focus(); }, 60);
          m.q('#w-ok').onclick = () => conBoton(m.q('#w-ok'), async () => {
            const nom = m.q('#w-nom').value.trim();
            if (!nom) { m.q('#w-err').textContent = 'Escribe el nombre de tu negocio.'; return; }
            const fila = { auth_user_id: B.uid, nombre_comercial: nom, moneda: m.q('#w-mon').value, onboarding_completado: true, onboarding_step: 5 };
            if (!B.cfg.auth_user_id) Object.assign(fila, { pais: 'NI', zona_horaria: 'America/Managua', tipo_negocio: 'retail' });
            try {
              const d = await leer(sb.from('configuracion_empresa').upsert(fila, { onConflict: 'auth_user_id' }).select('*').maybeSingle());
              B.cfg = d || Object.assign(B.cfg, fila);
              try { await sb.from('usuarios').update({ onboarding_completado: true }).eq('auth_user_id', B.uid); } catch (_) {}
              N.pintarMarco(); paso = 2; pintar();
            } catch (e) { m.q('#w-err').textContent = msgError(e); }
          }, 'Guardando…');
        }
        if (paso === 2) cuerpo.innerHTML = puntos + `<div class="wiz-hero"><div class="em">📦</div><h3>Agrega tus productos</h3><p>Ponles nombre, precio, cuántos tienes y una foto (puedes tomarla con el celular).</p></div>
          <div class="wiz-lista"><div><span>💡</span>Empieza con los que más vendes. Los demás los agregas con calma.</div><div><span>📥</span>¿Tienes muchos? En Inventario toca <b>"Importar Excel"</b> y súbelos todos de una vez.</div><div><span>📷</span>Con la cámara del celular puedes <b>escanear el código de barras</b> al vender.</div></div>
          <div class="grid g2" style="margin-top:16px"><button class="btn btn-sec btn-lg" type="button" data-sig>Lo hago después</button><button class="btn btn-pri btn-lg" type="button" id="w-prod">Agregar ahora</button></div>`;
        if (paso === 3) cuerpo.innerHTML = puntos + `<div class="wiz-hero"><div class="em">☀️</div><h3>Así es tu día</h3><p>Siempre los mismos 3 pasos.</p></div>
          <div class="pasos-dia"><div><i>1</i><span><b>Al abrir:</b> ve a <b>Caja</b> y ábrela con el efectivo que tienes para dar vuelto.</span></div><div><i>2</i><span><b>Durante el día:</b> vende desde <b>Vender</b>. Todo se descuenta y se suma solo.</span></div><div><i>3</i><span><b>Al cerrar:</b> cuenta el efectivo y <b>cierra la caja</b>. El sistema te dice si cuadra.</span></div></div>
          <p style="color:var(--tx3);font-size:13px;margin-top:12px">¿Dudas? Toca el botón <b>?</b> de arriba en cualquier pantalla. Este tutorial está en el menú de tu nombre.</p>
          <button class="btn btn-pri btn-lg btn-blq" type="button" id="w-fin" style="margin-top:14px">¡Listo, a vender!</button>`;
        const s = m.q('[data-sig]'); if (s) s.onclick = () => { paso++; pintar(); };
        const pr = m.q('#w-prod'); if (pr) pr.onclick = () => { m.cerrar(); N.ir('inventario'); setTimeout(() => formProducto(null, () => { N.ir('inventario'); setTimeout(() => BTutorial.dia(), 400); }), 300); };
        const fin = m.q('#w-fin'); if (fin) fin.onclick = () => { try { localStorage.setItem('n360b_tutorial_' + B.uid, '1'); } catch (_) {} m.cerrar(); N.ir(N.esDueno() ? 'caja' : 'vender'); };
      };
      pintar();
    },
    dia() {
      const m = modal({ titulo: 'Así es tu día', html: `<div class="pasos-dia"><div><i>1</i><span><b>Al abrir:</b> abre la <b>Caja</b>.</span></div><div><i>2</i><span><b>Durante el día:</b> vende desde <b>Vender</b>.</span></div><div><i>3</i><span><b>Al cerrar:</b> cuenta el efectivo y <b>cierra la caja</b>.</span></div></div>`, pie: '<button class="btn btn-pri btn-blq" type="button" data-cerrar>Entendido</button>' });
      return m;
    },
    ayuda(vista) {
      const a = AYUDA[vista] || AYUDA.inicio;
      modal({ titulo: a.ico + ' ' + a.t, html: `<ol style="padding-left:20px;display:grid;gap:8px;font-size:15px;color:var(--tx2)">${a.p.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
        <div class="tj" style="margin-top:16px;padding:14px"><b style="font-size:14px">Tu día en 3 pasos</b><div class="pasos-dia" style="margin-top:8px;font-size:14px"><div><i>1</i><span>Abre la caja</span></div><div><i>2</i><span>Vende</span></div><div><i>3</i><span>Cierra la caja</span></div></div></div>
        <a class="btn btn-sec btn-blq" style="margin-top:12px" target="_blank" rel="noopener" href="https://wa.me/50581294177?text=${encodeURIComponent('Hola, necesito ayuda con Negocio360 Base')}">${I.wa}Escribir a soporte</a>`,
        pie: '<button class="btn btn-pri btn-blq" type="button" data-cerrar>Entendido</button>' });
    },
  };

  window.BVistas = { inicio, vender, inventario, caja, reportes, miNegocio, usuarios,
    _fiarA(c) { V.cliente = c; N.ir('vender'); setTimeout(() => toast(`Agrega los productos y cobra: se fiará a ${c.nombre}.`, 'ok', 4000), 300); } };
  window.BTutorial = BTutorial;
})();
