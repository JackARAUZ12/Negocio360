/* ============================================================
   BASICO-VISTAS.JS — Negocio360 Básico (plan US$5)
   Pantallas: Inicio, Vender (punto de venta), Inventario, Caja,
   Reportes, Mi negocio, Usuarios y el Tutorial de inicio.
   ============================================================ */
(function () {
  'use strict';
  const N = window.BN, B = window.B;
  const { sb, esc, r2, dinero, cant, hoyISO, fechaCorta, horaCorta, iniciales, colorDe, fotoHtml, uuid, I, toast, msgError, modal, confirmar, conBoton, rpcSegura, leer, leerTodo, esDueno } = N;
  const $ = N.$;
  const LS_PEND = () => 'n360b_venta_pendiente_' + B.uid;

  /* ---------- ayudas de cada pantalla ---------- */
  const AYUDA = {
    inicio: { ico: '🏠', t: 'Tu resumen del día', p: ['Aquí ves cuánto vendiste hoy y cuánto hay en Caja.', 'Abajo aparecen los productos que se están acabando.', 'Sigue la lista "Primeros pasos" si recién empiezas.'] },
    vender: { ico: '🛒', t: 'Cómo vender', p: ['Toca un producto para agregarlo (o búscalo, o pásalo por el lector de códigos).', 'Cambia la cantidad con − y +.', 'Toca "Cobrar", elige cómo paga y escribe con cuánto paga: el sistema te dice el vuelto.', 'Al terminar puedes imprimir el ticket o enviarlo por WhatsApp.'] },
    inventario: { ico: '📦', t: 'Tus productos', p: ['Toca "Nuevo producto" para agregar uno, con su foto.', 'Toca un producto para ver su existencia y registrar la mercadería que entró.', 'Los que están por acabarse se marcan en naranja; los agotados, en rojo.'] },
    caja: { ico: '💵', t: 'Tu caja del día', p: ['Al empezar el día, abre la caja con el efectivo que tienes para dar vuelto.', 'Si sacas o metes dinero que no es venta, regístralo como Salida o Entrada.', 'Al terminar, cierra la caja: cuenta el efectivo y el sistema te dice si cuadra.'] },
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
    const dueno = esDueno();
    main.innerHTML = `${tip('inicio')}
      <div class="v-cab"><div><h1>¡Hola, ${esc(B.actor ? B.actor.nombre : 'Dueño')}! 👋</h1><p>${new Date().toLocaleDateString('es-NI', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
        <div class="v-acc"><a class="btn btn-pri btn-lg" href="#vender">${I.vender}Vender</a></div></div>
      <div id="i-caja"></div>
      <div class="grid g4" id="i-kpis" style="margin-bottom:14px">${'<div class="kpi"><small>…</small><b>…</b></div>'.repeat(dueno ? 4 : 2)}</div>
      <div class="grid g2 solo-movil-1">
        <div class="grid" style="align-content:start">
          ${dueno ? '<div class="tj"><h2>Ventas de los últimos 7 días</h2><div id="i-graf"></div></div>' : ''}
          <div class="tj"><h2>Últimas ventas <a href="#reportes" ${dueno ? '' : 'class="oculto"'}>Ver todas</a></h2><div class="lista" id="i-ventas"></div></div>
        </div>
        <div class="grid" style="align-content:start">
          ${dueno ? '<div class="tj checklist" id="i-pasos-tj"><h2>Primeros pasos</h2><div class="lista" id="i-pasos"></div></div>' : ''}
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
      $('i-kpis').innerHTML = (dueno ? `
        <div class="kpi ac"><small>Ventas de hoy</small><b class="num">${dinero(totHoy)}</b><em>${deHoy.length} venta${deHoy.length === 1 ? '' : 's'}</em></div>
        <div class="kpi"><small>Ganancia de hoy</small><b class="num">${dinero(ganHoy)}</b><em>ventas menos costo</em></div>
        <div class="kpi"><small>Efectivo en caja</small><b class="num">${efectivo == null ? '—' : dinero(efectivo)}</b><em>${efectivo == null ? 'caja cerrada' : 'debe haber'}</em></div>
        <div class="kpi"><small>Productos</small><b class="num">${prods.length}</b><em>${prods.filter(p => p.tipo === 'producto' && Number(p.stock_actual) <= 0).length} agotados</em></div>`
        : `<div class="kpi ac"><small>Ventas de hoy</small><b class="num">${dinero(totHoy)}</b><em>${deHoy.length} ventas</em></div>
           <div class="kpi"><small>Efectivo en caja</small><b class="num">${efectivo == null ? '—' : dinero(efectivo)}</b><em>${efectivo == null ? 'caja cerrada' : 'debe haber'}</em></div>`);
      $('i-kpis').className = 'grid ' + (dueno ? 'g4' : 'g2');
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
      $('i-bajo').innerHTML = bajos.map(p => `<div class="fila">${fotoHtml(p)}<div class="t"><b>${esc(p.nombre)}</b><small>Mínimo: ${cant(p.stock_minimo || 0)}</small></div><span class="pill ${Number(p.stock_actual) <= 0 ? 'mal' : 'av'}">${Number(p.stock_actual) <= 0 ? 'Agotado' : 'Quedan ' + cant(p.stock_actual)}</span></div>`).join('')
        || '<div class="vacio"><b>✅</b>Todo tu inventario está bien.</div>';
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
  const V = { carrito: [], cat: '', q: '', clave: null, caja: null, guardando: false };
  function pendiente() { try { return JSON.parse(localStorage.getItem(LS_PEND()) || 'null'); } catch (_) { return null; } }
  function guardarPendiente(p) { try { if (p) localStorage.setItem(LS_PEND(), JSON.stringify(p)); else localStorage.removeItem(LS_PEND()); } catch (_) {} }

  async function vender(main) {
    main.classList.add('con-barra');
    main.innerHTML = `${tip('vender')}<div id="v-avisos"></div>
      <div class="pos">
        <div class="pos-izq">
          <div class="pos-buscar"><input class="inp" id="v-q" type="search" placeholder="Buscar producto o escanear código…" autocomplete="off" enterkeyhint="search" aria-label="Buscar producto"></div>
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
      const exacto = B.productos.find(p => (p.codigo_barras && p.codigo_barras.toLowerCase() === t) || (p.sku && p.sku.toLowerCase() === t));
      const lista = filtrados();
      const p = exacto || (lista.length === 1 ? lista[0] : null);
      if (p) { agregar(p.id); q.value = ''; V.q = ''; pintarProductos(); }
      else if (!lista.length) toast('No se encontró ese producto', 'av');
    };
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
    if (V.caja && !V.caja.abierta) h += `<div class="b-banda av">🔒 <span><b>La caja está cerrada.</b> Ábrela para poder cobrar.</span><button class="btn btn-sm btn-pri" type="button" id="v-abrir">Abrir caja</button></div>`;
    el.innerHTML = h;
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
    if (!B.productos.length) { el.innerHTML = `<div class="vacio" style="grid-column:1/-1"><b>📦</b>Aún no tienes productos.<br><br>${esDueno() ? '<a class="btn btn-pri" href="#inventario">Agregar productos</a>' : 'Pídele al dueño que agregue productos.'}</div>`; return; }
    if (!lista.length) { el.innerHTML = '<div class="vacio" style="grid-column:1/-1"><b>🔎</b>No hay productos con esa búsqueda.</div>'; return; }
    el.innerHTML = lista.slice(0, 300).map(p => {
      const enC = V.carrito.find(x => x.id === p.id);
      const esProd = p.tipo === 'producto', stk = Number(p.stock_actual) || 0;
      const agot = esProd && stk <= 0;
      return `<button class="prod${agot ? ' agotado' : ''}" type="button" data-id="${esc(p.id)}" ${agot ? 'aria-disabled="true"' : ''}>
        ${fotoHtml(p, 'pf')}
        ${esProd ? `<span class="stk pill ${agot ? 'mal' : (Number(p.stock_minimo) > 0 && stk <= Number(p.stock_minimo) ? 'av' : '')}">${agot ? 'Agotado' : cant(stk)}</span>` : ''}
        ${enC ? `<span class="cnt">${cant(enC.cantidad)}</span>` : ''}
        <div class="pi"><b>${esc(p.nombre)}</b><strong class="num">${dinero(p.precio)}</strong></div></button>`;
    }).join('');
    el.onclick = e => { const b = e.target.closest('[data-id]'); if (b) agregar(b.dataset.id); };
  }
  function agregar(id) {
    if (pendiente()) { toast('Primero espera a que se confirme la venta pendiente.', 'av'); return; }
    const p = B.productos.find(x => x.id === id); if (!p) return;
    const it = V.carrito.find(x => x.id === id);
    const actual = it ? it.cantidad : 0;
    if (p.tipo === 'producto' && actual + 1 > (Number(p.stock_actual) || 0)) { toast(Number(p.stock_actual) > 0 ? `Solo hay ${cant(p.stock_actual)} de ${p.nombre}` : `${p.nombre} está agotado`, 'av'); return; }
    if (it) it.cantidad += 1; else V.carrito.push({ id: p.id, nombre: p.nombre, precio: Number(p.precio) || 0, costo: Number(p.costo) || 0, cantidad: 1, tipo: p.tipo, sku: p.sku || null });
    if (navigator.vibrate) navigator.vibrate(12);
    pintarProductos(); pintarCarrito();
  }
  function totalCarrito() { return r2(V.carrito.reduce((a, it) => a + r2(it.cantidad * it.precio), 0)); }
  function pintarCarrito() {
    const el = $('v-carrito'); if (!el) return;
    const n = V.carrito.reduce((a, it) => a + Number(it.cantidad), 0), tot = totalCarrito();
    const cajaCerrada = V.caja && !V.caja.abierta;
    el.innerHTML = `<div class="carrito-cab"><b>Venta actual</b>${V.carrito.length ? '<button class="btn btn-sm btn-ghost" type="button" id="v-vaciar">Vaciar</button>' : ''}<button class="b-icono solo-movil" type="button" id="v-cerrar-car" aria-label="Cerrar" style="${window.matchMedia('(min-width:1024px)').matches ? 'display:none' : ''}">${I.x}</button></div>
      <div class="carrito-items">${V.carrito.map(it => `
        <div class="ci" data-id="${esc(it.id)}"><div class="t"><b>${esc(it.nombre)}</b><small class="num">${dinero(it.precio)} c/u</small></div>
          <div class="cant"><button type="button" data-m="-1" aria-label="Quitar uno">−</button><input type="number" inputmode="decimal" min="0" step="any" value="${it.cantidad}" aria-label="Cantidad"><button type="button" data-m="1" aria-label="Agregar uno">+</button></div>
          <span class="sub num">${dinero(r2(it.cantidad * it.precio))}</span></div>`).join('') || '<div class="vacio"><b>🛒</b>Toca un producto para agregarlo.</div>'}</div>
      <div class="carrito-pie"><div class="total-fila"><span>Total (${cant(n)} artículo${n === 1 ? '' : 's'})</span><b class="num">${dinero(tot)}</b></div>
        <button class="btn btn-pri btn-lg btn-blq" type="button" id="v-cobrar" ${!V.carrito.length || !B.online || cajaCerrada || pendiente() ? 'disabled' : ''}>${!B.online ? 'Sin internet: no se puede cobrar' : cajaCerrada ? 'Abre la caja para cobrar' : 'Cobrar ' + dinero(tot)}</button></div>`;
    const bar = $('v-barra');
    if (bar) bar.innerHTML = V.carrito.length ? `<button class="btn btn-pri" type="button" id="v-ver-car"><span>🛒 Ver venta (${cant(n)})</span><b class="num">${dinero(tot)}</b></button>` : '';
    const vb = $('v-ver-car'); if (vb) vb.onclick = () => abrirCarritoMovil(true);
    const cc = $('v-cerrar-car'); if (cc) cc.onclick = () => abrirCarritoMovil(false);
    const vac = $('v-vaciar'); if (vac) vac.onclick = async () => { if (await confirmar('Vaciar venta', '¿Quitar todos los productos de esta venta?', 'Vaciar', true)) { V.carrito = []; pintarCarrito(); pintarProductos(); abrirCarritoMovil(false); } };
    const cob = $('v-cobrar'); if (cob) cob.onclick = () => cobrar();
    el.querySelectorAll('.ci').forEach(row => {
      const id = row.dataset.id, it = V.carrito.find(x => x.id === id), p = B.productos.find(x => x.id === id);
      row.querySelectorAll('[data-m]').forEach(b => b.onclick = () => cambiarCant(it, p, r2(it.cantidad + Number(b.dataset.m))));
      const inp = row.querySelector('input');
      inp.onchange = () => cambiarCant(it, p, Number(String(inp.value).replace(',', '.')));
    });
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

  function cobrar() {
    if (V.guardando || !V.carrito.length) return;
    if (!B.online) { toast('Sin internet: espera a que vuelva para cobrar.', 'mal'); return; }
    const tot = totalCarrito();
    const metodos = B.metodos.length ? B.metodos : [{ id: null, nombre: 'Efectivo' }];
    let met = metodos.find(m => /efectivo/i.test(m.nombre)) || metodos[0];
    const icoM = n => /efectivo/i.test(n) ? '💵' : /tarjeta/i.test(n) ? '💳' : /transfer/i.test(n) ? '🏦' : /paypal/i.test(n) ? '🅿️' : '🧾';
    const billetes = B.cfg.moneda === 'USD' ? [1, 5, 10, 20, 50, 100] : [50, 100, 200, 500, 1000];
    const m = modal({
      titulo: 'Cobrar',
      html: `<div style="text-align:center;margin-bottom:16px"><div style="color:var(--tx2);font-weight:600;font-size:14px">Total a cobrar</div><div style="font:800 40px var(--fh)" class="num">${dinero(tot)}</div></div>
        <div class="campo"><span>¿Cómo paga?</span><div class="metodos">${metodos.slice(0, 6).map(x => `<button type="button" class="metodo ${x === met ? 'act' : ''}" data-m="${esc(x.id || '')}"><span>${icoM(x.nombre)}</span>${esc(x.nombre)}</button>`).join('')}</div></div>
        <div id="c-ef">
          <label class="campo"><span>¿Con cuánto paga?</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp grande num" id="c-rec" type="text" inputmode="decimal" placeholder="${r2(tot)}" autocomplete="off" autofocus></div></label>
          <div class="billetes" style="margin-bottom:12px"><button type="button" data-b="exacto">Exacto</button>${billetes.filter(b => b >= tot * 0.2).slice(0, 5).map(b => `<button type="button" data-b="${b}">${N.simbolo()}${b}</button>`).join('')}</div>
          <div class="vuelto" id="c-vuelto"><span>Vuelto</span><b class="num">${dinero(0)}</b></div>
        </div><div class="err" id="c-err" style="margin-top:10px"></div>`,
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
    const pintarMet = () => { m.qa('.metodo').forEach(b => b.classList.toggle('act', (b.dataset.m || '') === (met.id || ''))); m.q('#c-ef').style.display = esEf() ? '' : 'none'; };
    m.qa('.metodo').forEach(b => b.onclick = () => { met = metodos.find(x => (x.id || '') === b.dataset.m) || met; pintarMet(); });
    rec.oninput = pintarVuelto;
    m.qa('[data-b]').forEach(b => b.onclick = () => { rec.value = b.dataset.b === 'exacto' ? String(r2(tot)) : b.dataset.b; pintarVuelto(); });
    rec.onkeydown = e => { if (e.key === 'Enter') m.q('#c-ok').click(); };
    pintarMet();
    m.q('#c-ok').onclick = () => {
      const recibido = esEf() ? leerRec() : null;
      if (esEf() && recibido != null && recibido < tot - 0.004) { m.q('#c-err').textContent = 'El monto recibido es menor que el total.'; return; }
      conBoton(m.q('#c-ok'), () => guardarVenta(m, met, recibido), 'Guardando…');
    };
  }

  async function guardarVenta(m, met, recibido) {
    if (V.guardando) return;
    V.guardando = true;
    const tot = totalCarrito();
    const costo = r2(V.carrito.reduce((a, it) => a + r2(it.cantidad * it.costo), 0));
    if (!V.clave) V.clave = uuid();
    const num = 'V-PEND-' + V.clave;
    const vuelto = recibido != null ? r2(recibido - tot) : null;
    const quien = B.actor ? B.actor.nombre : 'Dueño';
    const args = {
      p_venta: {
        numero_venta: num, clave_guardado: V.clave, cliente_id: null, cliente_nombre: 'Consumidor Final', fecha: hoyISO(),
        subtotal: tot, descuento: 0, impuesto: 0, total: tot, costo_total: costo, metodo_pago_id: met.id || null, metodo_pago_nombre: met.nombre,
        creado_por_nombre: quien, estado: 'completada', categoria: 'venta_rapida', iva_activo: false, iva_porcentaje: 0,
        observaciones: ['Plan Básico', recibido != null ? `Recibido ${N.simbolo()}${r2(recibido)} · Vuelto ${N.simbolo()}${vuelto}` : ''].filter(Boolean).join(' · '),
      },
      p_detalles: V.carrito.map(it => ({ producto_id: it.id, producto_nombre: it.nombre, producto_sku: it.sku, tipo_item: it.tipo, cantidad: it.cantidad, precio: it.precio, costo: it.costo, descuento: 0, subtotal: r2(it.cantidad * it.precio), ganancia: r2(it.cantidad * (it.precio - it.costo)), vendido_sin_stock: false, es_regalia: false })),
      p_stock: V.carrito.filter(it => it.tipo === 'producto').map(it => ({ tipo: 'producto', producto_id: it.id, cantidad: it.cantidad })),
      p_caja: [{ concepto: 'Venta ' + num, monto: tot, metodo_pago_id: met.id || null, metodo_pago_nombre: met.nombre, fecha: hoyISO() }],
      p_cliente_total: null, p_fiado: null,
    };
    const items = V.carrito.map(it => ({ ...it }));
    // Se anota ANTES de enviar: si se cae el internet o se cierra la pestaña, la venta no se pierde
    // y se confirma después con la MISMA clave (el servidor nunca la duplica).
    guardarPendiente({ clave: V.clave, args, total: tot, items, metodo: met.nombre, recibido, vuelto, ts: Date.now() });
    try {
      const data = await rpcSegura('venta_registrar_atomica', args, 5);
      guardarPendiente(null);
      ventaHecha(data, items, tot, met.nombre, recibido, vuelto, m);
    } catch (e) {
      if (N.esErrorRed(e)) {
        m.cerrar();
        modal({ titulo: 'Venta pendiente de confirmar', html: `<div class="recibo"><div style="font-size:48px">📡</div><h3>Se cayó el internet</h3><p style="color:var(--tx2)">La venta de <b>${dinero(tot)}</b> quedó guardada en este equipo y <b>se confirmará sola</b> cuando vuelva la conexión.<br><br><b>No la vuelvas a cobrar.</b></p></div>`, pie: '<button class="btn btn-pri btn-blq" type="button" data-cerrar>Entendido</button>' });
        V.carrito = []; pintarCarrito(); pintarProductos(); pintarAvisosVender(); abrirCarritoMovil(false);
      } else {
        guardarPendiente(null);
        m.q('#c-err').textContent = msgError(e);
      }
    } finally { V.guardando = false; }
  }
  function ventaHecha(data, items, tot, metodo, recibido, vuelto, m) {
    V.clave = null; V.carrito = [];
    items.forEach(it => { const p = B.productos.find(x => x.id === it.id); if (p && p.tipo === 'producto') p.stock_actual = Math.max(0, (Number(p.stock_actual) || 0) - it.cantidad); });
    if (m) m.cerrar();
    abrirCarritoMovil(false);
    pintarCarrito(); pintarProductos(); pintarAvisosVender();
    const numero = data && data.numero_venta || '';
    const v = { numero, total: tot, metodo, recibido, vuelto, items, fecha: new Date() };
    const r = modal({
      titulo: '', html: `<div class="recibo"><div class="check">${I.check}</div><h3>¡Venta registrada!</h3><div style="color:var(--tx2);font-weight:600">${esc(numero)} · ${esc(metodo)}</div><div class="monto num">${dinero(tot)}</div>
        ${vuelto != null && vuelto > 0 ? `<div class="vuelto" style="width:100%"><span>Entrega de vuelto</span><b class="num">${dinero(vuelto)}</b></div>` : ''}</div>`,
      pie: `<button class="btn btn-sec" type="button" id="r-imp">${I.impr}Ticket</button><button class="btn btn-sec" type="button" id="r-wa">${I.wa}WhatsApp</button><button class="btn btn-pri" type="button" data-cerrar>Nueva venta</button>`,
      alCerrar: () => { const q = $('v-q'); if (q && window.matchMedia('(min-width:1024px)').matches) q.focus(); },
    });
    r.q('#r-imp').onclick = () => imprimirTicket(v);
    r.q('#r-wa').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(textoTicket(v)), '_blank', 'noopener');
  }
  async function reintentarPendiente(manual) {
    const p = pendiente(); if (!p || V.reintentando) { if (manual && !p) pintarAvisosVender(); return; }
    V.reintentando = true;
    try {
      const data = await rpcSegura('venta_registrar_atomica', p.args, manual ? 3 : 2);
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
    v.items.forEach(it => l.push(`${cant(it.cantidad)} x ${it.nombre} — ${dinero(r2(it.cantidad * it.precio))}`));
    l.push('', `TOTAL: ${dinero(v.total)}`, `Pago: ${v.metodo}`);
    if (v.recibido != null) l.push(`Recibido: ${dinero(v.recibido)} · Vuelto: ${dinero(v.vuelto || 0)}`);
    l.push('', '¡Gracias por su compra!');
    return l.join('\n');
  }
  function imprimirTicket(v) {
    const w = window.open('', '_blank', 'width=380,height=640');
    if (!w) { toast('Permite las ventanas emergentes para imprimir el ticket.', 'av'); return; }
    const filas = v.items.map(it => `<tr><td>${cant(it.cantidad)} x ${esc(it.nombre)}</td><td style="text-align:right">${esc(dinero(r2(it.cantidad * it.precio)))}</td></tr>`).join('');
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(v.numero)}</title><style>
      @page{margin:4mm}body{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;width:72mm;margin:0 auto;color:#000}
      h1{font-size:15px;text-align:center;margin:4px 0}p{margin:2px 0;text-align:center}table{width:100%;border-collapse:collapse;margin:8px 0}
      td{padding:2px 0;vertical-align:top}hr{border:0;border-top:1px dashed #000;margin:6px 0}.t{font-size:15px;font-weight:700}</style></head><body>
      <h1>${esc(B.cfg.nombre_comercial || 'Mi negocio')}</h1>${B.cfg.telefono ? `<p>Tel. ${esc(B.cfg.telefono)}</p>` : ''}${B.cfg.direccion ? `<p>${esc(B.cfg.direccion)}</p>` : ''}
      <hr><p>${esc(v.numero)}</p><p>${esc(v.fecha.toLocaleString('es-NI', { dateStyle: 'short', timeStyle: 'short' }))}</p><hr>
      <table>${filas}</table><hr>
      <table><tr><td class="t">TOTAL</td><td class="t" style="text-align:right">${esc(dinero(v.total))}</td></tr>
      <tr><td>Pago</td><td style="text-align:right">${esc(v.metodo)}</td></tr>
      ${v.recibido != null ? `<tr><td>Recibido</td><td style="text-align:right">${esc(dinero(v.recibido))}</td></tr><tr><td>Vuelto</td><td style="text-align:right">${esc(dinero(v.vuelto || 0))}</td></tr>` : ''}</table>
      <hr><p>¡Gracias por su compra!</p><script>window.onload=function(){setTimeout(function(){window.print();},250)}<\/script></body></html>`);
    w.document.close();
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
          <button class="btn btn-pri btn-lg btn-blq" type="button" id="k-abrir">Abrir caja</button>
          ${u ? `<div class="tj"><h2>Último cierre</h2>${resumenCierre(u)}</div>` : ''}</div>
          <div class="tj"><h2>Cierres anteriores</h2><div class="lista" id="k-hist"></div></div></div>`;
        $('k-abrir').onclick = () => abrirCaja(() => caja(main));
      } else {
        const r = est.resumen || {}, cj = est.caja;
        const otros = (r.por_metodo || []).filter(x => !/efectivo/i.test(x.metodo));
        c.innerHTML = `<div class="grid g2 solo-movil-1"><div class="grid" style="align-content:start">
          <div class="caja-grande"><small>Efectivo que debe haber en la gaveta</small><b class="num">${dinero(est.efectivo_esperado)}</b><span style="opacity:.9;font-size:13.5px">Abierta${cj.abierta_por ? ' por ' + esc(cj.abierta_por) : ''} a las ${horaCorta(cj.abierta_en)}</span></div>
          <div class="grid g2"><button class="btn btn-sec btn-lg" type="button" id="k-ent">＋ Entrada</button><button class="btn btn-sec btn-lg" type="button" id="k-sal">－ Salida</button></div>
          <button class="btn btn-pri btn-lg btn-blq" type="button" id="k-cerrar">Cerrar caja (cuadrar)</button>
          <div class="tj desglose"><h2>Cómo se calcula</h2><div class="lista">
            <div class="fila"><div class="t"><b>Efectivo inicial</b></div><span class="m num">${dinero(cj.fondo_inicial)}</span></div>
            <div class="fila"><div class="t"><b>Ventas en efectivo</b><small>${r.ventas_n || 0} venta(s) en total hoy</small></div><span class="m mas num">+ ${dinero(r.ventas_efectivo)}</span></div>
            <div class="fila"><div class="t"><b>Entradas de dinero</b></div><span class="m mas num">+ ${dinero(r.entradas)}</span></div>
            <div class="fila"><div class="t"><b>Salidas de dinero</b></div><span class="m menos num">− ${dinero(r.salidas)}</span></div>
            ${Number(r.anulaciones) ? `<div class="fila"><div class="t"><b>Ventas anuladas</b></div><span class="m menos num">− ${dinero(r.anulaciones)}</span></div>` : ''}
            <div class="fila"><div class="t"><b>= Debe haber</b></div><span class="m num" style="font-size:17px">${dinero(est.efectivo_esperado)}</span></div></div></div>
          ${otros.length ? `<div class="tj"><h2>Cobrado por otros medios (no está en la gaveta)</h2><div class="lista">${otros.map(o => `<div class="fila"><div class="t"><b>${esc(o.metodo)}</b><small>${o.n} venta(s)</small></div><span class="m num">${dinero(o.total)}</span></div>`).join('')}</div></div>` : ''}
          </div>
          <div class="grid" style="align-content:start"><div class="tj"><h2>Movimientos de hoy</h2><div class="lista" id="k-movs"><div class="giro" style="margin:16px auto"></div></div></div>
          <div class="tj"><h2>Cierres anteriores</h2><div class="lista" id="k-hist"></div></div></div></div>`;
        $('k-ent').onclick = () => movimientoCaja('entrada', () => caja(main));
        $('k-sal').onclick = () => movimientoCaja('salida', () => caja(main));
        $('k-cerrar').onclick = () => cerrarCaja(est, () => caja(main));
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
        el.onclick = e => { const b = e.target.closest('[data-h]'); if (!b) return; const x = h.find(y => y.id === b.dataset.h); modal({ titulo: 'Cierre del ' + fechaCorta(x.cerrada_en), html: resumenCierre(x), pie: '<button class="btn btn-pri btn-blq" type="button" data-cerrar>Listo</button>' }); };
      }).catch(() => {});
    } catch (e) { $('k-cuerpo').innerHTML = `<div class="b-banda mal">${esc(msgError(e))}</div>`; }
  }
  function resumenCierre(x) {
    const r = x.resumen || {}, d = Number(x.diferencia) || 0;
    return `<div class="dif ${Math.abs(d) < 0.01 ? 'cuadra' : d < 0 ? 'falta' : 'sobra'}">${Math.abs(d) < 0.01 ? '✅ La caja cuadró' : d < 0 ? '⚠️ Faltó dinero' : 'ℹ️ Sobró dinero'}<b class="num">${Math.abs(d) < 0.01 ? dinero(0) : dinero(Math.abs(d))}</b></div>
      <div class="lista" style="margin-top:10px">
        <div class="fila"><div class="t"><b>Efectivo inicial</b></div><span class="m num">${dinero(x.fondo_inicial)}</span></div>
        <div class="fila"><div class="t"><b>Ventas del turno</b><small>${r.ventas_n || 0} ventas</small></div><span class="m num">${dinero(r.ventas_total)}</span></div>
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
        modal({ titulo: 'Caja cerrada', html: resumenCierre({ diferencia: r.diferencia, fondo_inicial: r.fondo, efectivo_esperado: r.esperado, efectivo_contado: r.contado, resumen: r.resumen, nota: m.q('#z-nota').value.trim() }) + `<p style="color:var(--tx2);font-size:13.5px;margin-top:12px">${Number(r.diferencia) < -0.004 ? 'Revisa si faltó registrar una salida de dinero o si se dio vuelto de más.' : Number(r.diferencia) > 0.004 ? 'Puede que faltara registrar una venta o una entrada de dinero.' : '¡Excelente! Todo está en orden.'}</p>`, pie: '<button class="btn btn-pri btn-blq" type="button" data-cerrar>Listo</button>', alCerrar: despues });
      } catch (e) { m.q('#z-err').textContent = msgError(e); }
    }, 'Cerrando…');
  }

  /* ============================================================
     INVENTARIO
     ============================================================ */
  const INV = { q: '', filtro: 'todos' };
  async function inventario(main) {
    const dueno = esDueno();
    main.innerHTML = `${tip('inventario')}<div class="v-cab"><div><h1>Inventario</h1><p id="n-resumen">Tus productos y cuánto hay de cada uno.</p></div>
      ${dueno ? `<div class="v-acc"><button class="btn btn-pri btn-lg" type="button" id="n-nuevo">${I.mas}Nuevo producto</button></div>` : ''}</div>
      <div class="pos-buscar" style="position:static"><input class="inp" id="n-q" type="search" placeholder="Buscar por nombre o código…" autocomplete="off" aria-label="Buscar"></div>
      <div class="chips" id="n-filtros"></div>
      <div class="inv-lista" id="n-lista"><div class="giro" style="margin:30px auto"></div></div>`;
    if (dueno) $('n-nuevo').onclick = () => formProducto(null, () => inventario(main));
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
      if (dueno) {
        const valor = ps.filter(p => p.tipo === 'producto').reduce((a, p) => a + Math.max(0, Number(p.stock_actual) || 0) * (Number(p.costo) || 0), 0);
        $('n-resumen').textContent = `${ps.length} productos · Tu inventario vale ${dinero(valor)} (al costo)`;
      }
      const t = INV.q.trim().toLowerCase();
      const lista = ps.filter(p => (INV.filtro === 'todos' || (INV.filtro === 'bajo' ? bajo(p) : agot(p))) && (!t || p.nombre.toLowerCase().includes(t) || (p.codigo_barras || '').toLowerCase().includes(t) || (p.sku || '').toLowerCase().includes(t)));
      $('n-lista').innerHTML = lista.map(p => `<button class="inv-fila" type="button" data-id="${esc(p.id)}">${fotoHtml(p)}<div class="t" style="flex:1;min-width:0"><b style="display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.nombre)}</b><small style="color:var(--tx3);font-size:12.5px">${dinero(p.precio)}${p.categoria ? ' · ' + esc(p.categoria) : ''}</small></div>
        <div class="stk">${p.tipo === 'producto' ? `<b class="num" style="color:${agot(p) ? 'var(--mal)' : bajo(p) ? 'var(--av)' : 'inherit'}">${cant(p.stock_actual)}</b><small>${agot(p) ? 'agotado' : 'en existencia'}</small>` : '<small>servicio</small>'}</div></button>`).join('')
        || `<div class="vacio"><b>📦</b>${ps.length ? 'No hay productos aquí.' : 'Aún no tienes productos.'}${!ps.length && dueno ? '<br><br><button class="btn btn-pri" type="button" id="n-nuevo2">Agregar mi primer producto</button>' : ''}</div>`;
      const n2 = $('n-nuevo2'); if (n2) n2.onclick = () => formProducto(null, () => inventario(main));
      $('n-lista').onclick = e => { const b = e.target.closest('[data-id]'); if (b) detalleProducto(b.dataset.id, () => inventario(main)); };
    }
  }
  function detalleProducto(id, despues) {
    const p = B.productos.find(x => x.id === id); if (!p) return;
    const dueno = esDueno(), esProd = p.tipo === 'producto';
    const gan = Number(p.precio) - Number(p.costo);
    const m = modal({
      titulo: p.nombre, ancho: false,
      html: `<div style="display:flex;gap:14px;align-items:center;margin-bottom:14px">${fotoHtml(p, 'foto', 'width:92px;height:92px;border-radius:18px;font-size:30px')}<div>
          <div style="font:800 26px var(--fh)" class="num">${dinero(p.precio)}</div>
          ${dueno ? `<div style="color:var(--tx2);font-size:13.5px">Costo ${dinero(p.costo)} · Ganas ${dinero(gan)} por unidad</div>` : ''}
          ${p.codigo_barras ? `<div style="color:var(--tx3);font-size:12.5px">Código: ${esc(p.codigo_barras)}</div>` : ''}</div></div>
        ${esProd ? `<div class="kpi" style="margin-bottom:12px"><small>Existencia actual</small><b class="num">${cant(p.stock_actual)}</b><em>${Number(p.stock_minimo) > 0 ? 'Te avisamos cuando queden ' + cant(p.stock_minimo) : 'Sin aviso de mínimo'}</em></div>` : '<p style="color:var(--tx2)">Es un servicio: no lleva existencia.</p>'}
        ${dueno && esProd ? `<div class="grid g2" style="margin-bottom:10px"><button class="btn btn-ok" type="button" data-aj="sumar">＋ Entró mercadería</button><button class="btn btn-sec" type="button" data-aj="restar">－ Se dañó / salió</button></div>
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
      m.qa('[data-aj]').forEach(b => b.onclick = () => { m.cerrar(); ajustarExistencia(p, b.dataset.aj, despues); });
    }
    if (esProd) leer(sb.from('movimientos_inventario').select('tipo, razon, cantidad, stock_antes, stock_despues, nota, created_at').eq('auth_user_id', B.uid).eq('producto_id', p.id).order('created_at', { ascending: false }).limit(10))
      .then(ms => { const el = m.q('#d-hist'); if (el) el.innerHTML = ms.map(x => `<div class="fila"><div class="t"><b>${x.tipo === 'entrada' ? 'Entró mercadería' : x.tipo === 'salida' ? 'Salida' : 'Corrección'}${x.nota ? '' : ''}</b><small>${fechaCorta(x.created_at)} ${horaCorta(x.created_at)} · de ${cant(x.stock_antes)} a ${cant(x.stock_despues)}</small></div></div>`).join('') || '<div style="font-size:13px;color:var(--tx3)">Sin ajustes. Las ventas descuentan la existencia solas.</div>'; })
      .catch(() => { const el = m.q('#d-hist-tj'); if (el) el.remove(); });
    else { const el = m.q('#d-hist-tj'); if (el) el.remove(); }
  }
  function ajustarExistencia(p, modo, despues) {
    const tit = { sumar: 'Entró mercadería', restar: 'Salida de producto', fijar: 'Corregir existencia' }[modo];
    const txt = { sumar: '¿Cuántas unidades entraron?', restar: '¿Cuántas unidades salieron? (dañadas, vencidas, regaladas…)', fijar: 'Cuenta lo que hay en físico y escríbelo aquí.' }[modo];
    const m = modal({
      titulo: tit,
      html: `<div style="display:flex;gap:12px;align-items:center;margin-bottom:14px">${fotoHtml(p)}<div><b>${esc(p.nombre)}</b><div style="color:var(--tx2);font-size:13.5px">Hay ahora: <b class="num">${cant(p.stock_actual)}</b></div></div></div>
        <label class="campo"><span>${esc(txt)}</span><input class="inp grande num" id="j-cant" type="text" inputmode="decimal" placeholder="0" autofocus></label>
        <label class="campo"><span>Nota (opcional)</span><input class="inp" id="j-nota" type="text" maxlength="150" placeholder="${modo === 'sumar' ? 'Ej.: pedido del proveedor' : 'Ej.: se venció'}"></label>
        <div class="b-banda info" id="j-prev" style="margin:0">El nuevo total será: <b class="num" id="j-nuevo">${cant(p.stock_actual)}</b></div><div class="err" id="j-err" style="margin-top:8px"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="j-ok">Guardar</button>`,
    });
    const clave = uuid();
    const val = () => Number(String(m.q('#j-cant').value).replace(',', '.'));
    m.q('#j-cant').oninput = () => { const v = val() || 0, a = Number(p.stock_actual) || 0; m.q('#j-nuevo').textContent = cant(modo === 'sumar' ? a + v : modo === 'restar' ? a - v : v); };
    m.q('#j-ok').onclick = () => conBoton(m.q('#j-ok'), async () => {
      const v = val(), raw = String(m.q('#j-cant').value).trim();
      if (raw === '' || !(v >= 0) || (modo !== 'fijar' && v === 0)) { m.q('#j-err').textContent = 'Escribe una cantidad válida.'; return; }
      try {
        const r = await rpcSegura('basico_ajustar_existencia', { p_clave: clave, p_producto_id: p.id, p_modo: modo, p_cantidad: v, p_motivo: m.q('#j-nota').value.trim() || null });
        p.stock_actual = r.despues; m.cerrar(); toast(`Listo: ahora hay ${cant(r.despues)}`, 'ok'); despues && despues();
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

  function formProducto(p, despues) {
    const nuevo = !p, esServ = p && p.tipo === 'servicio';
    const cats = [...new Set(B.productos.map(x => x.categoria).filter(Boolean))].sort();
    let fotoBlob = null, fotoUrl = p ? p.imagen_url || '' : '', quitarFoto = false;
    const m = modal({
      titulo: nuevo ? 'Nuevo producto' : 'Editar producto', ancho: true,
      html: `<div class="foto-sel" style="margin-bottom:16px"><div id="f-prev">${fotoHtml(p || { nombre: '?' }, 'foto')}</div><div class="acc">
          <label class="btn btn-sec btn-sm">${I.camara}Tomar o elegir foto<input type="file" accept="image/*,.heic,.heif" id="f-foto" hidden></label>
          <button class="btn btn-ghost btn-sm" type="button" id="f-quitar" ${fotoUrl ? '' : 'hidden'}>Quitar foto</button><small style="color:var(--tx3)">Opcional. Ayuda a encontrarlo rápido al vender.</small></div></div>
        <label class="campo"><span>Nombre del producto *</span><input class="inp" id="f-nombre" maxlength="120" value="${esc(p ? p.nombre : '')}" placeholder="Ej.: Arroz 1 lb" autofocus></label>
        <div class="dos"><label class="campo"><span>Precio de venta *</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp num" id="f-precio" inputmode="decimal" value="${p ? esc(p.precio) : ''}" placeholder="0.00"></div></label>
          <label class="campo"><span>Lo compro a (costo)</span><div class="inp-pre"><i>${N.simbolo()}</i><input class="inp num" id="f-costo" inputmode="decimal" value="${p ? esc(p.costo || '') : ''}" placeholder="0.00"></div></label></div>
        <div class="b-banda info" id="f-gan" style="margin-top:-4px">Escribe el precio y el costo para ver cuánto ganas.</div>
        <label class="campo" style="grid-template-columns:auto 1fr;align-items:center;gap:10px;display:${nuevo ? 'grid' : 'none'}"><input type="checkbox" id="f-serv" ${esServ ? 'checked' : ''} style="width:20px;height:20px"><span style="font-weight:500">Es un servicio (no lleva existencia, ej.: recarga, reparación)</span></label>
        <div class="dos" id="f-stock-campos">${nuevo ? `<label class="campo"><span>¿Cuántos tienes ahora?</span><input class="inp num" id="f-stock" inputmode="decimal" placeholder="0"></label>` : ''}
          <label class="campo"><span>Avisarme cuando queden</span><input class="inp num" id="f-min" inputmode="decimal" value="${p ? esc(p.stock_minimo || '') : ''}" placeholder="Ej.: 5"></label></div>
        <div class="dos"><label class="campo"><span>Categoría</span><input class="inp" id="f-cat" list="f-cats" maxlength="60" value="${esc(p ? p.categoria || '' : '')}" placeholder="Ej.: Bebidas"><datalist id="f-cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
          <label class="campo"><span>Código de barras</span><input class="inp" id="f-cod" maxlength="60" value="${esc(p ? p.codigo_barras || '' : '')}" placeholder="Escanéalo o escríbelo"></label></div>
        ${!nuevo && p.tipo === 'producto' ? '<small style="color:var(--tx3)">Para cambiar la existencia usa "Entró mercadería" o "Corregir" en el producto.</small>' : ''}
        <div class="err" id="f-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="f-ok">${nuevo ? 'Guardar producto' : 'Guardar cambios'}</button>`,
    });
    const num = s => { const v = String(s || '').trim().replace(/[^\d.,-]/g, '').replace(',', '.'); return v === '' ? null : Number(v); };
    const pintarGan = () => {
      const pr = num(m.q('#f-precio').value), co = num(m.q('#f-costo').value), el = m.q('#f-gan');
      if (pr == null) { el.className = 'b-banda info'; el.textContent = 'Escribe el precio y el costo para ver cuánto ganas.'; return; }
      if (co == null) { el.className = 'b-banda info'; el.textContent = 'Si pones el costo, te decimos cuánto ganas por cada venta.'; return; }
      const g = r2(pr - co);
      el.className = 'b-banda ' + (g < 0 ? 'mal' : 'ok');
      el.innerHTML = g < 0 ? `⚠️ Estás vendiendo <b>por debajo del costo</b>: pierdes ${dinero(-g)} en cada uno.` : `Ganas <b>${dinero(g)}</b> por cada uno${pr > 0 ? ` (${Math.round(g / pr * 100)}%)` : ''}.`;
    };
    m.q('#f-precio').oninput = pintarGan; m.q('#f-costo').oninput = pintarGan; pintarGan();
    const serv = m.q('#f-serv'); const ponerServ = () => { m.q('#f-stock-campos').style.display = serv.checked ? 'none' : ''; }; serv.onchange = ponerServ; ponerServ();
    m.q('#f-foto').onchange = async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      m.q('#f-prev').innerHTML = '<div class="foto" style="width:86px;height:86px;border-radius:18px"><div class="giro"></div></div>';
      try { fotoBlob = await comprimirFoto(f); quitarFoto = false; const u = URL.createObjectURL(fotoBlob); m.q('#f-prev').innerHTML = `<div class="foto" style="width:86px;height:86px;border-radius:18px"><img src="${u}" alt=""></div>`; m.q('#f-quitar').hidden = false; }
      catch (err) { toast(msgError(err), 'mal'); m.q('#f-prev').innerHTML = fotoHtml(p || { nombre: '?' }, 'foto'); }
    };
    m.q('#f-quitar').onclick = () => { fotoBlob = null; quitarFoto = true; m.q('#f-prev').innerHTML = fotoHtml({ nombre: m.q('#f-nombre').value || '?' }, 'foto'); m.q('#f-quitar').hidden = true; };
    const idNuevo = uuid();   // mismo id en cada intento: un doble clic nunca crea dos productos
    m.q('#f-ok').onclick = () => conBoton(m.q('#f-ok'), async () => {
      const err = m.q('#f-err'); err.textContent = '';
      const nombre = m.q('#f-nombre').value.trim(), precio = num(m.q('#f-precio').value), costo = num(m.q('#f-costo').value);
      const stock = nuevo && !serv.checked ? (num(m.q('#f-stock').value) || 0) : null, minimo = num(m.q('#f-min').value);
      if (!nombre) { err.textContent = 'Escribe el nombre del producto.'; return; }
      if (precio == null || precio < 0) { err.textContent = 'Escribe el precio de venta.'; return; }
      if ((costo != null && costo < 0) || (stock != null && stock < 0) || (minimo != null && minimo < 0)) { err.textContent = 'Los números no pueden ser negativos.'; return; }
      const dup = B.productos.find(x => x.id !== (p && p.id) && x.nombre.trim().toLowerCase() === nombre.toLowerCase());
      if (dup && !(await confirmar('Nombre repetido', `Ya tienes un producto llamado <b>${esc(dup.nombre)}</b>. ¿Guardar otro con el mismo nombre?`, 'Sí, guardar'))) return;
      const cod = m.q('#f-cod').value.trim();
      if (cod) { const dc = B.productos.find(x => x.id !== (p && p.id) && (x.codigo_barras || '') === cod); if (dc) { err.textContent = `Ese código ya lo tiene "${dc.nombre}".`; return; } }
      try {
        if (fotoBlob) fotoUrl = await subirFoto(fotoBlob, 'productos');
        const fila = { nombre, precio: r2(precio), costo: r2(costo || 0), stock_minimo: minimo || 0, categoria: m.q('#f-cat').value.trim() || null, codigo_barras: cod || null, imagen_url: quitarFoto ? null : (fotoUrl || null) };
        if (nuevo) {
          const ins = { id: idNuevo, auth_user_id: B.uid, tipo: serv.checked ? 'servicio' : 'producto', activo: true, stock_actual: serv.checked ? 0 : r2(stock || 0), tipo_precio: 'fijo', ...fila };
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
    if (!esDueno()) { N.ir('inicio'); return; }
    main.innerHTML = `${tip('reportes')}<div class="v-cab"><div><h1>Reportes</h1><p id="r-sub"></p></div><div class="v-acc"><button class="btn btn-sec" type="button" id="r-csv">⬇ Excel</button><button class="btn btn-sec" type="button" id="r-pdf">${I.impr}Imprimir / PDF</button></div></div>
      <div class="chips" id="r-per"></div><div id="r-rango" class="dos oculto" style="max-width:420px;margin-bottom:10px"><input class="inp" type="date" id="r-d"><input class="inp" type="date" id="r-h"></div>
      <div id="r-cuerpo"><div class="giro" style="margin:30px auto"></div></div>`;
    const pers = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['mespasado', 'Mes pasado'], ['rango', 'Elegir fechas']];
    const pintarPer = () => { $('r-per').innerHTML = pers.map(([k, t]) => `<button class="chip ${REP.per === k ? 'act' : ''}" type="button" data-p="${k}">${t}</button>`).join(''); $('r-rango').classList.toggle('oculto', REP.per !== 'rango'); };
    pintarPer();
    $('r-per').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; REP.per = b.dataset.p; if (REP.per === 'rango') { const [a, z] = rango('mes'); REP.desde = REP.desde || a; REP.hasta = REP.hasta || z; $('r-d').value = REP.desde; $('r-h').value = REP.hasta; } pintarPer(); cargar(); };
    $('r-d').onchange = () => { REP.desde = $('r-d').value; cargar(); }; $('r-h').onchange = () => { REP.hasta = $('r-h').value; cargar(); };
    let datos = null;
    $('r-csv').onclick = () => datos && exportarCsv(datos);
    $('r-pdf').onclick = () => datos && imprimirReporte(datos);
    async function cargar() {
      const [d, h] = rango(REP.per);
      $('r-sub').textContent = d === h ? new Date(d + 'T12:00:00').toLocaleDateString('es-NI', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : `Del ${new Date(d + 'T12:00:00').toLocaleDateString('es-NI', { day: 'numeric', month: 'short' })} al ${new Date(h + 'T12:00:00').toLocaleDateString('es-NI', { day: 'numeric', month: 'short', year: 'numeric' })}`;
      const c = $('r-cuerpo'); c.innerHTML = '<div class="giro" style="margin:30px auto"></div>';
      try {
        const hSig = new Date(new Date(h + 'T12:00:00').getTime() + 864e5).toISOString().slice(0, 10);
        const ventas = await leerTodo(() => sb.from('ventas').select('id, numero_venta, fecha, created_at, total, costo_total, estado, metodo_pago_nombre, creado_por_nombre').eq('auth_user_id', B.uid).gte('fecha', d).lt('fecha', hSig).order('created_at', { ascending: false }).order('id'));
        const vig = ventas.filter(v => v.estado !== 'anulada');
        let det = [];
        const ids = vig.map(v => v.id);
        for (let i = 0; i < ids.length; i += 100) det = det.concat(await leer(sb.from('venta_detalles').select('venta_id, producto_id, producto_nombre, cantidad, subtotal, ganancia').in('venta_id', ids.slice(i, i + 100))));
        datos = { d, h, ventas, vig, det };
        if (main.dataset.v !== 'reportes') return;
        pintarReporte(c, datos);
      } catch (e) { c.innerHTML = `<div class="b-banda mal">${esc(msgError(e))}</div>`; }
    }
    cargar();
    function pintarReporte(c, x) {
      const tot = x.vig.reduce((a, v) => a + Number(v.total || 0), 0), cos = x.vig.reduce((a, v) => a + Number(v.costo_total || 0), 0);
      const gan = tot - cos, n = x.vig.length, anul = x.ventas.length - n;
      const dias = []; { let a = new Date(x.d + 'T12:00:00'); const z = new Date(x.h + 'T12:00:00'); let k = 0; while (a <= z && k < 62) { const iso = a.toISOString().slice(0, 10); dias.push({ iso, et: x.d === x.h ? '' : (dias.length < 8 ? a.toLocaleDateString('es-NI', { weekday: 'short' }).replace('.', '') : String(a.getDate())), v: 0 }); a = new Date(a.getTime() + 864e5); k++; } }
      x.vig.forEach(v => { const dd = dias.find(y => y.iso === String(v.fecha).slice(0, 10)); if (dd) dd.v += Number(v.total || 0); });
      const porProd = {}; x.det.forEach(l => { const k = l.producto_nombre || 'Producto'; porProd[k] = porProd[k] || { n: k, c: 0, t: 0, g: 0 }; porProd[k].c += Number(l.cantidad || 0); porProd[k].t += Number(l.subtotal || 0); porProd[k].g += Number(l.ganancia || 0); });
      const top = Object.values(porProd).sort((a, b) => b.t - a.t).slice(0, 8); const maxT = Math.max(1, ...top.map(t => t.t));
      const porMet = {}; x.vig.forEach(v => { const k = v.metodo_pago_nombre || 'Efectivo'; porMet[k] = (porMet[k] || 0) + Number(v.total || 0); });
      const mets = Object.entries(porMet).sort((a, b) => b[1] - a[1]);
      c.innerHTML = `<div class="grid g4" style="margin-bottom:14px">
          <div class="kpi ac"><small>Vendiste</small><b class="num">${dinero(tot)}</b><em>${n} venta${n === 1 ? '' : 's'}</em></div>
          <div class="kpi"><small>Ganaste</small><b class="num" style="color:${gan < 0 ? 'var(--mal)' : 'var(--ok)'}">${dinero(gan)}</b><em>${tot > 0 ? Math.round(gan / tot * 100) + '% de lo vendido' : '—'}</em></div>
          <div class="kpi"><small>Venta promedio</small><b class="num">${dinero(n ? tot / n : 0)}</b><em>por cliente</em></div>
          <div class="kpi"><small>Anuladas</small><b class="num">${anul}</b><em>no cuentan en los totales</em></div></div>
        <div class="grid g2 solo-movil-1">
          <div class="grid" style="align-content:start">${dias.length > 1 ? `<div class="tj"><h2>Ventas por día</h2>${barras(dias.map(dd => ({ et: dd.et, v: dd.v, hoy: dd.iso === hoyISO() })))}</div>` : ''}
            <div class="tj"><h2>Lo que más se vende</h2><div class="rank">${top.map(t => `<div><div class="lin"><span><b>${esc(t.n)}</b> · ${cant(t.c)} und.</span><b class="num">${dinero(t.t)}</b></div><div class="bar"><i style="width:${Math.round(t.t / maxT * 100)}%"></i></div></div>`).join('') || '<div class="vacio">Sin ventas en este período.</div>'}</div></div>
            <div class="tj"><h2>Cómo te pagaron</h2><div class="lista">${mets.map(([k, v]) => `<div class="fila"><div class="t"><b>${esc(k)}</b></div><span class="m num">${dinero(v)}</span></div>`).join('') || '<div class="vacio">—</div>'}</div></div></div>
          <div class="tj" style="align-self:start"><h2>Ventas (${x.ventas.length})</h2><div style="overflow-x:auto"><table class="tabla"><thead><tr><th>Venta</th><th>Hora</th><th class="der">Total</th></tr></thead><tbody>
            ${x.ventas.slice(0, 300).map(v => `<tr class="${v.estado === 'anulada' ? 'anulada' : ''}" data-v="${esc(v.id)}" style="cursor:pointer"><td><b>${esc(v.numero_venta)}</b><br><small style="color:var(--tx3)">${esc(v.metodo_pago_nombre || '')}${v.creado_por_nombre ? ' · ' + esc(v.creado_por_nombre) : ''}</small></td><td>${fechaCorta(v.created_at)}<br><small style="color:var(--tx3)">${horaCorta(v.created_at)}</small></td><td class="der num"><b>${dinero(v.total)}</b></td></tr>`).join('') || '<tr><td colspan="3"><div class="vacio">Sin ventas en este período.</div></td></tr>'}
          </tbody></table></div></div></div>`;
      c.querySelector('tbody').onclick = e => { const tr = e.target.closest('[data-v]'); if (tr) detalleVenta(x.ventas.find(v => v.id === tr.dataset.v), cargar); };
    }
  }
  async function detalleVenta(v, despues) {
    const m = modal({ titulo: v.numero_venta, html: '<div class="giro" style="margin:20px auto"></div>' });
    try {
      const det = await leer(sb.from('venta_detalles').select('producto_nombre, cantidad, precio, subtotal').eq('venta_id', v.id));
      const anulada = v.estado === 'anulada';
      m.q('.modal-cuerpo').innerHTML = `${anulada ? '<div class="b-banda mal">Esta venta está anulada.</div>' : ''}
        <div style="color:var(--tx2);font-size:13.5px;margin-bottom:8px">${new Date(v.created_at).toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' })} · ${esc(v.metodo_pago_nombre || '')}${v.creado_por_nombre ? ' · ' + esc(v.creado_por_nombre) : ''}</div>
        <div class="lista">${det.map(l => `<div class="fila"><div class="t"><b>${esc(l.producto_nombre)}</b><small>${cant(l.cantidad)} × ${dinero(l.precio)}</small></div><span class="m num">${dinero(l.subtotal)}</span></div>`).join('')}
        <div class="fila"><div class="t"><b>Total</b></div><span class="m num" style="font-size:18px">${dinero(v.total)}</span></div></div>
        <div class="grid g2" style="margin-top:14px"><button class="btn btn-sec" type="button" id="dv-imp">${I.impr}Ticket</button>${anulada ? '' : '<button class="btn btn-ghost" type="button" id="dv-anular" style="color:var(--mal)">Anular venta</button>'}</div>`;
      m.q('#dv-imp').onclick = () => imprimirTicket({ numero: v.numero_venta, total: Number(v.total), metodo: v.metodo_pago_nombre || '', recibido: null, vuelto: null, items: det.map(l => ({ nombre: l.producto_nombre, cantidad: Number(l.cantidad), precio: Number(l.precio) })), fecha: new Date(v.created_at) });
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
  function exportarCsv(x) {
    const filas = [['Venta', 'Fecha', 'Hora', 'Estado', 'Forma de pago', 'Vendedor', 'Total', 'Costo', 'Ganancia']];
    x.ventas.forEach(v => filas.push([v.numero_venta, String(v.fecha).slice(0, 10), horaCorta(v.created_at), v.estado === 'anulada' ? 'Anulada' : 'Completada', v.metodo_pago_nombre || '', v.creado_por_nombre || '', r2(v.total), r2(v.costo_total), v.estado === 'anulada' ? 0 : r2(Number(v.total) - Number(v.costo_total))]));
    const csv = '\ufeff' + filas.map(f => f.map(c => { const s = String(c == null ? '' : c); return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `ventas_${x.d}_${x.h}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function imprimirReporte(x) {
    const tot = x.vig.reduce((a, v) => a + Number(v.total || 0), 0), cos = x.vig.reduce((a, v) => a + Number(v.costo_total || 0), 0);
    const w = window.open('', '_blank'); if (!w) { toast('Permite las ventanas emergentes para imprimir.', 'av'); return; }
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Reporte ${x.d} a ${x.h}</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}h1{font-size:20px;margin:0}p{color:#555}table{width:100%;border-collapse:collapse;margin-top:16px;font-size:13px}th,td{border-bottom:1px solid #ddd;padding:6px;text-align:left}td.d,th.d{text-align:right}.k{display:flex;gap:24px;margin-top:14px}.k div{border:1px solid #ddd;border-radius:10px;padding:10px 14px}.k b{display:block;font-size:18px}</style></head><body>
      <h1>${esc(B.cfg.nombre_comercial || 'Mi negocio')} — Reporte de ventas</h1><p>Del ${esc(x.d)} al ${esc(x.h)}</p>
      <div class="k"><div>Vendido<b>${esc(dinero(tot))}</b></div><div>Ganancia<b>${esc(dinero(tot - cos))}</b></div><div>Ventas<b>${x.vig.length}</b></div></div>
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
        <small style="color:var(--tx3)">El nombre, el teléfono y la dirección salen en el ticket.</small><div class="err" id="g-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cancelar</button><button class="btn btn-pri" type="button" id="g-ok">Guardar</button>`,
    });
    m.q('#g-ok').onclick = () => conBoton(m.q('#g-ok'), async () => {
      const nom = m.q('#g-nom').value.trim();
      if (!nom) { m.q('#g-err').textContent = 'Escribe el nombre de tu negocio.'; return; }
      const fila = { auth_user_id: B.uid, nombre_comercial: nom, moneda: m.q('#g-mon').value, telefono: m.q('#g-tel').value.trim() || null, direccion: m.q('#g-dir').value.trim() || null, onboarding_completado: true, onboarding_step: 5 };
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
          ${emps.map(e => `<div class="fila"><span class="b-av" style="background:${colorDe(e.nombre)}">${esc(iniciales(e.nombre))}</span><div class="t"><b>${esc(e.nombre)}</b><small>Empleado · vende, ve el inventario y usa la caja</small></div><button class="btn btn-sm btn-ghost" type="button" data-del="${esc(e.id)}" style="color:var(--mal)">Quitar</button></div>`).join('')}
        </div>
        ${lleno ? `<div class="b-banda av" style="margin-top:14px">👥 <span>Llegaste al límite de tu plan. <b>Cada usuario extra cuesta US$1 al mes.</b></span></div>
          <a class="btn btn-ok btn-blq" style="margin-top:6px" target="_blank" rel="noopener" href="https://wa.me/50581294177?text=${encodeURIComponent('Hola, quiero agregar un usuario más a mi cuenta Negocio360 Básico (' + B.email + ')')}">${I.wa}Pedir usuario extra por WhatsApp</a>`
          : `<button class="btn btn-pri btn-blq" type="button" id="u-nuevo" style="margin-top:14px">${I.mas}Agregar empleado</button>`}
        <p style="color:var(--tx3);font-size:12.5px;margin-top:12px">Cada persona entra con su propio código de 4 números. Los empleados no ven ganancias, reportes ni pueden anular ventas.</p>`;
      const bc = m.q('#u-cod'); if (bc) bc.onclick = () => ponerCodigoDueno(d, pintar);
      const bn = m.q('#u-nuevo'); if (bn) bn.onclick = () => { if (!est.admin_con_codigo) { toast('Primero ponle un código al Dueño, para que un empleado no pueda entrar como dueño.', 'av', 6000); ponerCodigoDueno(d, () => { pintar().then(() => nuevoEmpleado(pintar)); }); } else nuevoEmpleado(pintar); };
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
      pedirCodigoNuevo('Código de ' + nom, `${esc(nom)} usará este código para entrar.`, async pin => {
        if (!creado) {
          const { data, error } = await sb.rpc('crear_perfil_grupo', { p_nombre: nom, p_tipo: 'restringido', p_modulos: ['ventas', 'caja', 'inventario'] });
          if (error) throw error;
          creado = Array.isArray(data) ? data[0] : data;
        }
        const hash = await N.sha256('n360:' + creado.id + ':' + pin);
        const { error: e2 } = await sb.rpc('actualizar_codigo_perfil_grupo', { p_id: creado.id, p_hash: hash });
        if (e2) throw e2;
        toast(`${nom} ya puede entrar con su código ✅`, 'ok', 5000);
        despues && despues();
      });
    };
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
        if (paso === 0) cuerpo.innerHTML = puntos + `<div class="wiz-hero"><div class="em">👋</div><h3>¡Bienvenido a Negocio360 Básico!</h3><p>Todo lo que necesitas para controlar tu negocio, fácil y rápido.</p></div>
          <div class="wiz-lista"><div><span>🛒</span><b>Vender</b> — cobra en segundos y da el vuelto exacto.</div><div><span>📦</span><b>Inventario</b> — tus productos con foto y cuánto queda.</div><div><span>💵</span><b>Caja</b> — abre y cierra el día sabiendo si cuadra.</div><div><span>📊</span><b>Reportes</b> — cuánto vendes y cuánto ganas.</div></div>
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
          <div class="wiz-lista"><div><span>💡</span>Empieza con los que más vendes. Los demás los agregas con calma.</div><div><span>📷</span>La foto es opcional, pero te ayuda a encontrarlos rápido al vender.</div></div>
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
        <a class="btn btn-sec btn-blq" style="margin-top:12px" target="_blank" rel="noopener" href="https://wa.me/50581294177?text=${encodeURIComponent('Hola, necesito ayuda con Negocio360 Básico')}">${I.wa}Escribir a soporte</a>`,
        pie: '<button class="btn btn-pri btn-blq" type="button" data-cerrar>Entendido</button>' });
    },
  };

  window.BVistas = { inicio, vender, inventario, caja, reportes, miNegocio, usuarios };
  window.BTutorial = BTutorial;
})();
