/* ============================================================
   REPORTE DE PROFORMAS (21-dic-2026) — SOLO LECTURA
   Se usa en:
     · reportes.html → pestaña "Proformas" (usa el período de arriba)
     · proformas.html → botón "📈 Reporte" (trae su propio período)
   Muestra TODAS las proformas del período (lee por páginas: nunca se
   corta en 1000), con su detalle de productos, cliente, estado, venta
   en que se convirtió, quién la hizo, observaciones y motivo de pérdida.
   Filtros: mes, semana, estado, cliente y buscador. Exporta lo filtrado
   a Excel (con Año y Mes para filtrar) y PDF.
   No cambia ningún dato: el estado "Vencida" se calcula para mostrar
   (igual que la lista de Proformas), sin escribir nada.
   ============================================================ */
(function () {
  'use strict';
  if (window.N360ReporteProformas) return;

  const ESTADOS = {
    borrador:     { t: 'Borrador',     c: '#64748b', grupo: 'abierta' },
    pendiente:    { t: 'Pendiente',    c: '#d97706', grupo: 'abierta' },
    enviada:      { t: 'Enviada',      c: '#2563eb', grupo: 'abierta' },
    aprobada:     { t: 'Aprobada',     c: '#059669', grupo: 'abierta' },
    convertida:   { t: 'Convertida a venta', c: '#4f46e5', grupo: 'ganada' },
    pago_parcial: { t: 'Pago parcial / crédito', c: '#7c3aed', grupo: 'ganada' },
    rechazada:    { t: 'Rechazada',    c: '#dc2626', grupo: 'perdida' },
    vencida:      { t: 'Vencida',      c: '#b91c1c', grupo: 'perdida' },
  };
  const ORDEN_EST = Object.keys(ESTADOS);
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const pad = n => String(n).padStart(2, '0');
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const r3 = n => Math.round((Number(n) || 0) * 1000) / 1000;
  const f10 = x => (x ? String(x).slice(0, 10) : '');
  const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fechaCorta = x => { const s = f10(x); if (!s) return '—'; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
  const fechaHora = x => { if (!x) return ''; const d = new Date(x); return isNaN(d) ? '' : d.toLocaleString('es-NI', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  const textoMes = k => { if (!k) return ''; const [y, m] = k.split('-').map(Number); return `${MESES[m - 1]} ${y}`; };
  const mesCol = k => { if (!k) return ''; const m = Number(k.slice(5, 7)); return `${pad(m)} - ${MESES[m - 1]}`; };
  const FMS = () => window.N360FiltroMesSemana;
  const toast = (m, t) => { try { (window.showToast || console.log)(m, t); } catch (_) {} };

  const P = { ctx: null, host: null, datos: null, cargando: false, periodo: 'mes', desde: '', hasta: '',
    mes: '', semana: '', estado: '', cliente: '', q: '', abiertos: new Set(), limite: 100 };

  // Estado que se muestra (mismo criterio que la lista de Proformas; no se guarda nada)
  function estadoDe(p) {
    if (['convertida', 'rechazada', 'pago_parcial'].includes(p.estado)) return p.estado;
    if (p.fecha_vencimiento && f10(p.fecha_vencimiento) < hoyISO()) return 'vencida';
    return ESTADOS[p.estado] ? p.estado : (p.estado || 'pendiente');
  }

  /* ---------- Período propio (solo en proformas.html) ---------- */
  function rangoPropio() {
    const n = new Date(), y = n.getFullYear(), m = n.getMonth();
    switch (P.periodo) {
      case 'mesant': return { desde: iso(new Date(y, m - 1, 1)), hasta: iso(new Date(y, m, 0)) };
      case 'trimestre': return { desde: iso(new Date(y, Math.floor(m / 3) * 3, 1)), hasta: hoyISO() };
      case 'anio': return { desde: `${y}-01-01`, hasta: hoyISO() };
      case 'anioant': return { desde: `${y - 1}-01-01`, hasta: `${y - 1}-12-31` };
      case 'custom': return { desde: P.desde || hoyISO(), hasta: P.hasta || hoyISO() };
      default: return { desde: iso(new Date(y, m, 1)), hasta: hoyISO() };
    }
  }
  const rango = () => (P.ctx && typeof P.ctx.rango === 'function') ? P.ctx.rango() : rangoPropio();

  /* ---------- Lectura (todas las páginas) ---------- */
  async function leerTodo(construir, etiqueta) {
    if (window.N360Leer && typeof N360Leer.todo === 'function') {
      const r = await N360Leer.todo(construir, etiqueta);
      if (r.error) throw r.error;
      return r.data || [];
    }
    const out = [];
    for (let desde = 0; desde < 5000000; desde += 1000) {
      const { data, error } = await construir().order('id').range(desde, desde + 999);
      if (error) throw error;
      out.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return out;
  }
  async function porIds(ids, construir, etiqueta) {
    const out = [];
    for (let i = 0; i < ids.length; i += 150) out.push(...await leerTodo(() => construir(ids.slice(i, i + 150)), etiqueta));
    return out;
  }

  async function cargar() {
    const { sb, userId } = P.ctx;
    const { desde, hasta } = rango();
    const proformas = await leerTodo(() => sb.from('proformas').select('*').eq('auth_user_id', userId)
      .gte('fecha', desde).lte('fecha', hasta).order('fecha', { ascending: false }), 'proformas');
    const ids = proformas.map(p => p.id);
    const [dets, clientes, ventas] = await Promise.all([
      ids.length ? porIds(ids, ch => sb.from('proforma_detalles')
        .select('id,proforma_id,producto_nombre,producto_sku,tipo_item,cantidad,precio,descuento,subtotal,es_regalia,escala_nombre,unidad_pedida,cantidad_pedida')
        .eq('auth_user_id', userId).in('proforma_id', ch), 'detalle de proformas') : [],
      (() => { const c = [...new Set(proformas.map(p => p.cliente_id).filter(Boolean))];
        return c.length ? porIds(c, ch => sb.from('clientes').select('id,telefono,correo').eq('auth_user_id', userId).in('id', ch), 'clientes').catch(() => []) : []; })(),
      (() => { const v = [...new Set(proformas.map(p => p.venta_id).filter(Boolean))];
        return v.length ? porIds(v, ch => sb.from('ventas').select('id,numero_venta,fecha,total').eq('auth_user_id', userId).in('id', ch), 'ventas').catch(() => []) : []; })(),
    ]);
    const dPor = {}; dets.forEach(d => (dPor[d.proforma_id] = dPor[d.proforma_id] || []).push(d));
    const cPor = {}; clientes.forEach(c => { cPor[c.id] = c; });
    const vPor = {}; ventas.forEach(v => { vPor[v.id] = v; });
    proformas.forEach(p => {
      p._estado = estadoDe(p);
      p._grupo = (ESTADOS[p._estado] || {}).grupo || 'abierta';
      p._lineas = (dPor[p.id] || []).sort((a, b) => String(a.id).localeCompare(String(b.id)));
      p._cliente = String(p.cliente_nombre || '').trim() || 'Sin cliente';
      p._tel = (cPor[p.cliente_id] || {}).telefono || '';
      p._venta = vPor[p.venta_id] || null;
      p._dia = f10(p.fecha);
      p._unid = r3(p._lineas.reduce((s, l) => s + (String(l.tipo_item || '') === 'servicio' ? 0 : Number(l.cantidad) || 0), 0));
    });
    return { proformas, desde, hasta, generado: new Date().toISOString() };
  }

  /* ---------- Filtros y totales ---------- */
  function filtrar() {
    if (!P.datos) return [];
    const q = P.q.trim().toLowerCase(), fms = FMS();
    return P.datos.proformas.filter(p =>
      (!fms || fms.dentro(p._dia, P.mes, P.semana)) &&
      (!P.estado || (P.estado.startsWith('g:') ? p._grupo === P.estado.slice(2) : p._estado === P.estado)) &&
      (!P.cliente || p._cliente === P.cliente) &&
      (!q || [p.numero_proforma, p._cliente, p._tel, p.usuario_nombre, p.observaciones, p._venta && p._venta.numero_venta].join(' ').toLowerCase().includes(q) ||
        p._lineas.some(l => String(l.producto_nombre || '').toLowerCase().includes(q) || String(l.producto_sku || '').toLowerCase().includes(q))));
  }
  function totales(lista) {
    const t = { n: lista.length, total: 0, ganadas: 0, montoGanado: 0, abiertas: 0, montoAbierto: 0, perdidas: 0, montoPerdido: 0, unid: 0, desc: 0, imp: 0, sub: 0 };
    lista.forEach(p => {
      const tot = Number(p.total) || 0;
      t.total += tot; t.unid += p._unid; t.desc += Number(p.descuento) || 0; t.imp += Number(p.impuesto) || 0; t.sub += Number(p.subtotal) || 0;
      if (p._grupo === 'ganada') { t.ganadas++; t.montoGanado += tot; } else if (p._grupo === 'perdida') { t.perdidas++; t.montoPerdido += tot; } else { t.abiertas++; t.montoAbierto += tot; }
    });
    ['total', 'montoGanado', 'montoAbierto', 'montoPerdido', 'desc', 'imp', 'sub'].forEach(k => { t[k] = r2(t[k]); });
    t.unid = r3(t.unid);
    const cerradas = t.ganadas + t.perdidas;
    t.tasa = cerradas ? Math.round(t.ganadas / cerradas * 1000) / 10 : 0;          // de las ya decididas, cuántas se ganaron
    t.tasaTotal = t.n ? Math.round(t.ganadas / t.n * 1000) / 10 : 0;
    t.ticket = t.n ? r2(t.total / t.n) : 0;
    return t;
  }
  function agrupar(lista, clave) {
    const g = {};
    lista.forEach(p => { const k = clave(p); (g[k] = g[k] || []).push(p); });
    return g;
  }
  function porCliente(lista) {
    const g = agrupar(lista, p => p._cliente);
    return Object.keys(g).map(k => ({ cliente: k, tel: (g[k].find(p => p._tel) || {})._tel || '', t: totales(g[k]), ultima: g[k].map(p => p._dia).sort().pop() }))
      .sort((a, b) => b.t.total - a.t.total);
  }
  function porProducto(lista) {
    const g = {};
    lista.forEach(p => p._lineas.forEach(l => {
      const k = String(l.producto_nombre || '(sin nombre)');
      const x = g[k] || (g[k] = { producto: k, sku: l.producto_sku || '', cant: 0, monto: 0, profs: new Set(), ganadas: new Set(), cantGanada: 0 });
      x.cant = r3(x.cant + (Number(l.cantidad) || 0)); x.monto = r2(x.monto + (Number(l.subtotal) || 0)); x.profs.add(p.id);
      if (p._grupo === 'ganada') { x.ganadas.add(p.id); x.cantGanada = r3(x.cantGanada + (Number(l.cantidad) || 0)); }
    }));
    return Object.values(g).sort((a, b) => b.monto - a.monto);
  }

  /* ---------- Pantalla ---------- */
  const $ = id => document.getElementById(id);
  function estilos() {
    if ($('rpf-estilos')) return;
    const st = document.createElement('style'); st.id = 'rpf-estilos';
    st.textContent = `
.rpf{display:flex;flex-direction:column;gap:14px}
.rpf-barra{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.rpf-barra select,.rpf-barra input{width:auto;height:38px;border:1px solid var(--border,#d5dae3);border-radius:9px;padding:0 10px;background:var(--bg-card,var(--bg-surface,#fff));color:var(--text-primary,var(--text,#111));font-size:13px;min-width:140px;flex:0 1 auto;max-width:100%}
.rpf-barra select{padding-right:28px}
.rpf-barra input[type=search]{flex:1 1 220px;min-width:0}
.rpf-barra input[type=date]{min-width:0}
.rpf-btn{height:38px;border-radius:9px;border:1px solid var(--accent,#4f46e5);background:var(--accent,#4f46e5);color:#fff;font-weight:600;font-size:13px;padding:0 14px;cursor:pointer;white-space:nowrap}
.rpf-btn.sec{background:transparent;color:var(--accent,#4f46e5)}
.rpf-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
.rpf-kpi{border:1px solid var(--border,#e5e7eb);border-radius:12px;padding:10px 14px;background:var(--bg-card,var(--bg-surface,#fff));border-left:4px solid var(--c,#4f46e5)}
.rpf-kpi span{display:block;font-size:11.5px;color:var(--text-muted,#6b7280);text-transform:uppercase;letter-spacing:.3px}
.rpf-kpi b{display:block;font-size:19px;margin:3px 0 1px;color:var(--text-primary,var(--text,#111))}
.rpf-kpi small{font-size:12px;color:var(--text-muted,#6b7280)}
.rpf-res{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:12px}
.rpf-card{border:1px solid var(--border,#e5e7eb);border-radius:12px;background:var(--bg-card,var(--bg-surface,#fff));overflow:hidden}
.rpf-card h4{margin:0;padding:10px 14px;font-size:13.5px;border-bottom:1px solid var(--border,#e5e7eb)}
.rpf table{width:100%;border-collapse:collapse;font-size:12.5px}
.rpf th{font-size:11px;text-transform:uppercase;letter-spacing:.3px;color:var(--text-muted,#6b7280);text-align:left;padding:8px 10px;border-bottom:1px solid var(--border,#e5e7eb);white-space:nowrap}
.rpf td{padding:8px 10px;border-bottom:1px solid var(--border,#eef0f3);vertical-align:top}
.rpf .der{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.rpf-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.rpf-wrap table{min-width:0}
.rpf-est{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:600;color:#fff;background:var(--c);white-space:nowrap}
.rpf-fila{cursor:pointer}
.rpf-fila:hover{background:var(--bg-hover,rgba(79,70,229,.05))}
.rpf-fila .fl{display:inline-block;width:12px;transition:transform .15s}
.rpf-fila.ab .fl{transform:rotate(90deg)}
.rpf-det td{background:var(--bg-hover,rgba(0,0,0,.025));padding:8px 12px 14px}
.rpf-lin{display:grid;grid-template-columns:1fr auto auto auto;gap:4px 14px;font-size:12.5px;padding:5px 0;border-bottom:1px dashed var(--border,#e5e7eb)}
.rpf-lin span:not(:first-child){text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.rpf-meta{display:flex;flex-wrap:wrap;gap:4px 18px;font-size:12px;color:var(--text-muted,#6b7280);margin-top:8px}
.rpf-meta b{color:var(--text-primary,var(--text,#111));font-weight:600}
.rpf-mas{display:block;margin:12px auto;height:36px;padding:0 16px;border-radius:9px;border:1px solid var(--border,#d5dae3);background:transparent;color:inherit;cursor:pointer}
.rpf-vacio{text-align:center;padding:26px;color:var(--text-muted,#6b7280)}
.rpf-barra-est{display:flex;height:10px;border-radius:999px;overflow:hidden;background:var(--border,#eee)}
@media (max-width:640px){
  .rpf-barra select,.rpf-barra input,.rpf-barra .rpf-btn{flex:1 1 calc(50% - 8px);min-width:0}
  .rpf-barra input[type=search]{flex:1 1 100%}
  .rpf .m-oc{display:none}
  .rpf-lin{grid-template-columns:1fr auto auto}
  .rpf-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
  .rpf-lin .pu{display:none}
  .rpf td,.rpf th{padding:7px 7px}
}`;
    document.head.appendChild(st);
  }

  function montar(hostId, ctx) {
    P.ctx = ctx; P.host = $(hostId);
    if (!P.host) return;
    estilos();
    if (!P.host.dataset.rpf) {
      P.host.dataset.rpf = '1';
      const propio = typeof ctx.rango !== 'function';
      P.host.innerHTML = `
      <div class="rpf">
        <div class="rpf-barra">
          ${propio ? `<select id="rpf-periodo" aria-label="Período">
            <option value="mes">Este mes</option><option value="mesant">Mes anterior</option><option value="trimestre">Este trimestre</option>
            <option value="anio">Este año</option><option value="anioant">Año anterior</option><option value="custom">Personalizado…</option></select>
            <input type="date" id="rpf-desde" aria-label="Desde" style="display:none"><input type="date" id="rpf-hasta" aria-label="Hasta" style="display:none">` : ''}
          <select id="rpf-mes" aria-label="Mes"></select>
          <select id="rpf-semana" aria-label="Semana"></select>
          <select id="rpf-estado" aria-label="Estado"></select>
          <select id="rpf-cliente" aria-label="Cliente"></select>
          <input type="search" id="rpf-buscar" placeholder="Buscar N°, cliente, producto, vendedor…" autocomplete="off">
          <button type="button" class="rpf-btn sec" id="rpf-pdf">⬇ PDF</button>
          <button type="button" class="rpf-btn" id="rpf-excel">⬇ Excel</button>
        </div>
        <div id="rpf-periodo-txt" style="font-size:12.5px;color:var(--text-muted)"></div>
        <div id="rpf-cuerpo"><div class="rpf-vacio">Cargando proformas…</div></div>
      </div>`;
      if (propio) {
        $('rpf-periodo').value = P.periodo;
        $('rpf-periodo').addEventListener('change', e => { P.periodo = e.target.value; const c = P.periodo === 'custom'; $('rpf-desde').style.display = $('rpf-hasta').style.display = c ? '' : 'none';
          if (c) { const r = rangoPropio(); $('rpf-desde').value = P.desde || r.desde; $('rpf-hasta').value = P.hasta || r.hasta; P.desde = $('rpf-desde').value; P.hasta = $('rpf-hasta').value; } recargar(); });
        ['rpf-desde', 'rpf-hasta'].forEach(id => $(id).addEventListener('change', () => { P.desde = $('rpf-desde').value; P.hasta = $('rpf-hasta').value; if (P.desde && P.hasta) recargar(); }));
      }
      $('rpf-mes').addEventListener('change', e => { P.mes = e.target.value; P.semana = ''; P.limite = 100; pintar(); });
      $('rpf-semana').addEventListener('change', e => { P.semana = e.target.value; P.limite = 100; pintar(); });
      $('rpf-estado').addEventListener('change', e => { P.estado = e.target.value; P.limite = 100; pintar(); });
      $('rpf-cliente').addEventListener('change', e => { P.cliente = e.target.value; P.limite = 100; pintar(); });
      let t; $('rpf-buscar').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { P.q = e.target.value; P.limite = 100; pintar(); }, 220); });
      $('rpf-excel').addEventListener('click', () => exportarExcel());
      $('rpf-pdf').addEventListener('click', () => exportarPDF());
      $('rpf-cuerpo').addEventListener('click', e => {
        if (e.target.id === 'rpf-mas') { P.limite += 200; pintar(); return; }
        const tr = e.target.closest('tr.rpf-fila'); if (!tr) return;
        const id = tr.dataset.id; if (P.abiertos.has(id)) P.abiertos.delete(id); else P.abiertos.add(id);
        pintar();
      });
    }
    return recargar();
  }

  async function recargar() {
    if (!P.ctx) return;
    const cuerpo = $('rpf-cuerpo');
    if (cuerpo) cuerpo.innerHTML = '<div class="rpf-vacio">Cargando proformas…</div>';
    P.cargando = true;
    // Si se cambia el período rápido, solo vale la ÚLTIMA lectura (una anterior más lenta no la pisa).
    const turno = (P.turno = (P.turno || 0) + 1);
    try { const d = await cargar(); if (turno !== P.turno) return; P.datos = d; pintar(); }
    catch (e) {
      if (turno !== P.turno) return;
      console.error('N360ReporteProformas:', e);
      P.datos = null;
      if (cuerpo) cuerpo.innerHTML = '<div class="rpf-vacio">No se pudieron leer todas las proformas. Revisa tu conexión e intenta de nuevo.</div>';
    } finally { P.cargando = false; }
  }

  function periodoTxt() {
    if (!P.datos) return '';
    const r = FMS() ? FMS().rango(P.datos.desde, P.datos.hasta, P.mes, P.semana) : { desde: P.datos.desde, hasta: P.datos.hasta };
    const e = FMS() ? FMS().etiqueta(P.mes, P.semana) : '';
    const extra = [P.estado ? (P.estado.startsWith('g:') ? { 'g:abierta': 'En proceso', 'g:ganada': 'Ganadas', 'g:perdida': 'Perdidas' }[P.estado] : (ESTADOS[P.estado] || {}).t) : '', P.cliente].filter(Boolean).join(' · ');
    return `${fechaCorta(r.desde)} al ${fechaCorta(r.hasta)}${e ? ' (' + e + ')' : ''}${extra ? ' · ' + extra : ''}`;
  }

  function pintarFiltros() {
    const d = P.datos;
    if (FMS()) { const r = FMS().pintarSelects($('rpf-mes'), $('rpf-semana'), d.desde, d.hasta, P.mes, P.semana); P.mes = r.mes; P.semana = r.semana; }
    else { $('rpf-mes').style.display = $('rpf-semana').style.display = 'none'; }
    const cuenta = {}; d.proformas.forEach(p => { cuenta[p._estado] = (cuenta[p._estado] || 0) + 1; });
    $('rpf-estado').innerHTML = `<option value="">Todos los estados</option>
      <option value="g:abierta">⏳ En proceso (borrador, pendiente, enviada, aprobada)</option>
      <option value="g:ganada">✅ Ganadas (convertidas / pago parcial)</option>
      <option value="g:perdida">❌ Perdidas (rechazadas / vencidas)</option>` +
      ORDEN_EST.filter(k => cuenta[k]).map(k => `<option value="${k}">${ESTADOS[k].t} (${cuenta[k]})</option>`).join('');
    $('rpf-estado').value = P.estado;
    const clientes = [...new Set(d.proformas.map(p => p._cliente))].sort((a, b) => a.localeCompare(b, 'es'));
    if (P.cliente && !clientes.includes(P.cliente)) P.cliente = '';
    $('rpf-cliente').innerHTML = `<option value="">👥 Todos los clientes (${clientes.length})</option>` + clientes.map(c => `<option value="${escH(c)}">${escH(c)}</option>`).join('');
    $('rpf-cliente').value = P.cliente;
  }

  function pintar() {
    if (!P.datos || !$('rpf-cuerpo')) return;
    pintarFiltros();
    const fmt = P.ctx.fmt, vis = filtrar(), t = totales(vis);
    $('rpf-periodo-txt').textContent = `Período: ${periodoTxt()} · por fecha de la proforma`;
    const est = k => `<span class="rpf-est" style="--c:${(ESTADOS[k] || {}).c || '#64748b'}">${escH((ESTADOS[k] || {}).t || k)}</span>`;
    if (!P.datos.proformas.length) { $('rpf-cuerpo').innerHTML = '<div class="rpf-vacio">No hay proformas en este período.</div>'; return; }

    // Barra de estados
    const g = agrupar(vis, p => p._estado);
    const barra = vis.length ? ORDEN_EST.filter(k => g[k]).map(k => `<span title="${ESTADOS[k].t}: ${g[k].length}" style="flex:${g[k].length};background:${ESTADOS[k].c}"></span>`).join('') : '';
    const resEst = ORDEN_EST.filter(k => g[k]).map(k => { const x = totales(g[k]); return `<tr><td>${est(k)}</td><td class="der">${x.n}</td><td class="der">${t.n ? Math.round(x.n / t.n * 100) : 0}%</td><td class="der">${fmt(x.total)}</td></tr>`; }).join('');
    const meses = FMS() ? FMS().porMes(vis, '_dia') : [];
    const resMes = meses.map(m => { const x = totales(m.filas); return `<tr><td>${escH(m.t)}</td><td class="der">${x.n}</td><td class="der">${fmt(x.total)}</td><td class="der">${x.ganadas}</td><td class="der">${fmt(x.montoGanado)}</td><td class="der m-oc">${x.tasa}%</td></tr>`; }).join('');
    const cli = porCliente(vis).slice(0, 15).map(c => `<tr><td>${escH(c.cliente)}${c.tel ? `<div style="font-size:11px;color:var(--text-muted)">${escH(c.tel)}</div>` : ''}</td><td class="der">${c.t.n}</td><td class="der">${fmt(c.t.total)}</td><td class="der">${fmt(c.t.montoGanado)}</td><td class="der m-oc">${c.t.tasa}%</td></tr>`).join('');

    const listaVis = vis.slice(0, P.limite);
    const filas = listaVis.map(p => {
      const ab = P.abiertos.has(p.id);
      const cab = `<tr class="rpf-fila${ab ? ' ab' : ''}" data-id="${escH(p.id)}">
        <td><span class="fl">▸</span> <b>${escH(p.numero_proforma || '—')}</b><div style="font-size:11.5px;color:var(--text-muted)">${fechaCorta(p._dia)}</div></td>
        <td>${escH(p._cliente)}${p._tel ? `<div style="font-size:11px;color:var(--text-muted)">${escH(p._tel)}</div>` : ''}</td>
        <td>${est(p._estado)}</td>
        <td class="m-oc">${fechaCorta(p.fecha_vencimiento)}</td>
        <td class="m-oc">${p._venta ? escH(p._venta.numero_venta || '') : '—'}</td>
        <td class="der"><b>${fmt(p.total)}</b></td></tr>`;
      if (!ab) return cab;
      const lin = p._lineas.length ? p._lineas.map(l => `<div class="rpf-lin"><span>${escH(l.producto_nombre || '(sin nombre)')}${l.producto_sku ? ` <small style="color:var(--text-muted)">${escH(l.producto_sku)}</small>` : ''}${l.es_regalia ? ' <small>(regalía)</small>' : ''}</span>
          <span>× ${Number(l.cantidad || 0).toLocaleString('es-NI', { maximumFractionDigits: 3 })}</span><span class="pu">${fmt(l.precio)}</span><span>${fmt(l.subtotal)}</span></div>`).join('')
        : '<div style="font-size:12.5px;color:var(--text-muted)">Sin productos registrados</div>';
      const meta = [
        ['Subtotal', fmt(p.subtotal)], Number(p.descuento) ? ['Descuento', fmt(p.descuento)] : null, Number(p.impuesto) ? ['IVA', fmt(p.impuesto)] : null, ['Total', fmt(p.total)],
        ['Vence', fechaCorta(p.fecha_vencimiento)], p.usuario_nombre ? ['Hecha por', escH(p.usuario_nombre)] : null,
        p.enviada_at ? ['Enviada', fechaHora(p.enviada_at)] : null,
        p._venta ? ['Venta', `${escH(p._venta.numero_venta || '')} (${fechaCorta(p._venta.fecha)})`] : null,
        p.fecha_conversion ? ['Convertida', `${fechaHora(p.fecha_conversion)}${p.convertido_por ? ' por ' + escH(p.convertido_por) : ''}`] : null,
        p.fecha_pago_parcial ? ['Pago parcial', fechaHora(p.fecha_pago_parcial)] : null,
        p.motivo_perdida ? ['Motivo de pérdida', escH(p.motivo_perdida)] : null,
        p.observaciones ? ['Observaciones', escH(p.observaciones)] : null,
      ].filter(Boolean).map(([a, b]) => `<span>${a}: <b>${b}</b></span>`).join('');
      return cab + `<tr class="rpf-det"><td colspan="6">${lin}<div class="rpf-meta">${meta}</div></td></tr>`;
    }).join('');

    $('rpf-cuerpo').innerHTML = `
      <div class="rpf-kpis">
        <div class="rpf-kpi" style="--c:#4f46e5"><span>Proformas</span><b>${t.n.toLocaleString('es-NI')}</b><small>cotizado ${fmt(t.total)}</small></div>
        <div class="rpf-kpi" style="--c:#059669"><span>Ganadas</span><b>${t.ganadas.toLocaleString('es-NI')}</b><small>${fmt(t.montoGanado)}</small></div>
        <div class="rpf-kpi" style="--c:#2563eb"><span>Tasa de cierre</span><b>${t.tasa}%</b><small>de las ya decididas · ${t.tasaTotal}% del total</small></div>
        <div class="rpf-kpi" style="--c:#d97706"><span>En proceso</span><b>${t.abiertas.toLocaleString('es-NI')}</b><small>${fmt(t.montoAbierto)} por cerrar</small></div>
        <div class="rpf-kpi" style="--c:#dc2626"><span>Perdidas</span><b>${t.perdidas.toLocaleString('es-NI')}</b><small>${fmt(t.montoPerdido)} rechazadas / vencidas</small></div>
        <div class="rpf-kpi" style="--c:#64748b"><span>Promedio por proforma</span><b>${fmt(t.ticket)}</b><small>${t.unid.toLocaleString('es-NI', { maximumFractionDigits: 3 })} unidades cotizadas</small></div>
      </div>
      ${barra ? `<div class="rpf-barra-est" aria-hidden="true">${barra}</div>` : ''}
      ${vis.length ? `<div class="rpf-res">
        <div class="rpf-card"><h4>Por estado</h4><div class="rpf-wrap"><table><thead><tr><th>Estado</th><th class="der">Cant.</th><th class="der">%</th><th class="der">Monto</th></tr></thead><tbody>${resEst}</tbody></table></div></div>
        <div class="rpf-card"><h4>Por mes</h4><div class="rpf-wrap"><table><thead><tr><th>Mes</th><th class="der">Cant.</th><th class="der">Cotizado</th><th class="der">Ganadas</th><th class="der">Monto ganado</th><th class="der m-oc">Cierre</th></tr></thead><tbody>${resMes}</tbody></table></div></div>
        <div class="rpf-card"><h4>Clientes con más cotizado${porCliente(vis).length > 15 ? ' (15 primeros; todos en el Excel)' : ''}</h4><div class="rpf-wrap"><table><thead><tr><th>Cliente</th><th class="der">Prof.</th><th class="der">Cotizado</th><th class="der">Ganado</th><th class="der m-oc">Cierre</th></tr></thead><tbody>${cli}</tbody></table></div></div>
      </div>` : ''}
      <div class="rpf-card">
        <h4>Detalle de proformas (${vis.length.toLocaleString('es-NI')}) <small style="font-weight:400;color:var(--text-muted)">· toca una para ver sus productos</small></h4>
        <div class="rpf-wrap"><table>
          <thead><tr><th>Proforma</th><th>Cliente</th><th>Estado</th><th class="m-oc">Vence</th><th class="m-oc">Venta</th><th class="der">Total</th></tr></thead>
          <tbody>${filas || '<tr><td colspan="6" class="rpf-vacio">Ninguna proforma coincide con los filtros</td></tr>'}</tbody>
        </table></div>
        ${vis.length > listaVis.length ? `<button type="button" class="rpf-mas" id="rpf-mas">Mostrar más (${(vis.length - listaVis.length).toLocaleString('es-NI')} restantes)</button>` : ''}
      </div>`;
  }

  /* ---------- Exportar ---------- */
  function nombreArchivo(ext) {
    const r = FMS() ? FMS().rango(P.datos.desde, P.datos.hasta, P.mes, P.semana) : { desde: P.datos.desde, hasta: P.datos.hasta };
    return `proformas_${r.desde}_${r.hasta}.${ext}`;
  }
  const conv = n => { const c = P.ctx && P.ctx.conv; return r2(c ? c(Number(n) || 0) : Number(n) || 0); };
  const simbolo = () => (P.ctx && typeof P.ctx.sym === 'function' ? P.ctx.sym() : 'C$');
  const negocio = () => (P.ctx && typeof P.ctx.negocio === 'function' ? P.ctx.negocio() : '') || 'Mi negocio';
  const fechaExcel = s => { s = f10(s); if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };

  function cargarExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    return new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
      s.onload = () => window.ExcelJS ? ok(window.ExcelJS) : mal(new Error('ExcelJS no cargó'));
      s.onerror = () => mal(new Error('No se pudo descargar el generador de Excel'));
      document.head.appendChild(s);
    });
  }

  async function exportarExcel() {
    if (!P.datos) return toast('Primero carga el reporte.', 'error');
    let ExcelJS;
    try { ExcelJS = await cargarExcelJS(); } catch (e) { return toast('No se pudo preparar el Excel. Revisa tu conexión e intenta de nuevo.', 'error'); }
    const vis = filtrar(), t = totales(vis), S = simbolo();
    const wb = new ExcelJS.Workbook(); wb.creator = 'Negocio360'; wb.created = new Date();
    const MON = `"${S}" #,##0.00;[Red]-"${S}" #,##0.00`, NUM = '#,##0.###', FEC = 'dd/mm/yyyy', PCT = '0.0"%"';
    const C = { oscuro: 'FF1E293B', acento: 'FF4F46E5', suave: 'FFE0E7FF', gris: 'FFF8FAFC', borde: 'FFD1D5DB', blanco: 'FFFFFFFF', texto: 'FF0F172A', sub: 'FF64748B' };
    const borde = { top: { style: 'thin', color: { argb: C.borde } }, left: { style: 'thin', color: { argb: C.borde } }, bottom: { style: 'thin', color: { argb: C.borde } }, right: { style: 'thin', color: { argb: C.borde } } };
    const relleno = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
    const sub = `${negocio()}   ·   Período: ${periodoTxt()}   ·   Generado: ${fechaHora(P.datos.generado)}`;
    const fmtDe = f => f === 'mon' ? MON : f === 'num' ? NUM : f === 'fec' ? FEC : f === 'pct' ? PCT : f === 'ent' ? '0' : null;

    function hoja(nombre, tit, cols, filas, sumar) {
      const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }],
        pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 1, printTitlesRow: '4:4' },
        headerFooter: { oddFooter: '&L&8' + negocio() + '&R&8Página &P de &N' } });
      ws.columns = cols.map(c => ({ key: c.k, width: c.w }));
      const n = cols.length, ultima = ws.getColumn(n).letter;
      ws.mergeCells(`A1:${ultima}1`); ws.mergeCells(`A2:${ultima}2`);
      const t1 = ws.getCell('A1'); t1.value = tit; t1.font = { size: 16, bold: true, color: { argb: C.blanco } }; t1.fill = relleno(C.acento); t1.alignment = { vertical: 'middle', indent: 1 };
      ws.getRow(1).height = 30;
      const t2 = ws.getCell('A2'); t2.value = sub; t2.font = { size: 10, color: { argb: C.sub } }; t2.alignment = { indent: 1 };
      const enc = ws.getRow(4); enc.values = cols.map(c => c.t); enc.height = 24;
      enc.eachCell(c => { c.font = { bold: true, color: { argb: C.blanco }, size: 10.5 }; c.fill = relleno(C.oscuro); c.border = borde; c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; });
      filas.forEach((f, i) => {
        const r = ws.addRow(f);
        r.eachCell({ includeEmpty: true }, (c, ci) => {
          const col = cols[ci - 1]; if (!col) return;
          c.border = borde; c.font = { size: 10, color: { argb: C.texto } };
          const der = ['mon', 'num', 'pct', 'ent'].includes(col.f);
          c.alignment = { vertical: 'top', wrapText: !!col.wrap, horizontal: der ? 'right' : (col.f === 'fec' || col.centro) ? 'center' : 'left' };
          const z = fmtDe(col.f); if (z) c.numFmt = z;
          if (i % 2 === 1) c.fill = relleno(C.gris);
        });
      });
      if (filas.length) {
        ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + filas.length, column: n } };
        if (sumar && sumar.length) {
          ws.addRow([]);
          const r = ws.addRow(cols.map((c, i) => {
            if (i === 0) return 'TOTAL (lo visible al filtrar)';
            if (!sumar.includes(c.k)) return null;
            const L = ws.getColumn(i + 1).letter;
            return { formula: `SUBTOTAL(109,${L}5:${L}${4 + filas.length})`, result: filas.reduce((s, x) => s + (typeof x[i] === 'number' ? x[i] : 0), 0) };
          }));
          r.eachCell({ includeEmpty: true }, (c, ci) => {
            const col = cols[ci - 1]; if (!col) return;
            c.font = { bold: true, size: 10.5 }; c.fill = relleno(C.suave); c.border = { ...borde, top: { style: 'medium', color: { argb: C.acento } } };
            const z = fmtDe(col.f); if (z) c.numFmt = z;
            c.alignment = { horizontal: ['mon', 'num', 'ent'].includes(col.f) ? 'right' : 'left' };
          });
        }
      } else { const r = ws.addRow(['Sin proformas con estos filtros']); ws.mergeCells(`A${r.number}:${ultima}${r.number}`); r.getCell(1).font = { italic: true, color: { argb: C.sub } }; }
      return ws;
    }
    const anio = p => p._dia ? Number(p._dia.slice(0, 4)) : null;
    const mes = p => mesCol(p._dia.slice(0, 7));
    const estTxt = p => (ESTADOS[p._estado] || {}).t || p._estado;
    const grupoTxt = p => ({ abierta: 'En proceso', ganada: 'Ganada', perdida: 'Perdida' }[p._grupo] || '');
    const prodTxt = p => p._lineas.map(l => `${l.producto_nombre || 'Producto'} x${Number(l.cantidad || 0).toLocaleString('es-NI', { maximumFractionDigits: 3 })}`).join(', ');

    // 1) Proformas: una fila por proforma
    hoja('Proformas', 'Reporte de proformas', [
      { k: 'n', t: 'N° proforma', w: 14 }, { k: 'f', t: 'Fecha', w: 12, f: 'fec' }, { k: 'a', t: 'Año', w: 8, f: 'ent' }, { k: 'm', t: 'Mes', w: 14 },
      { k: 'v', t: 'Vence', w: 12, f: 'fec' }, { k: 'c', t: 'Cliente', w: 28, wrap: true }, { k: 'te', t: 'Teléfono', w: 14 },
      { k: 'e', t: 'Estado', w: 20 }, { k: 'g', t: 'Resultado', w: 12 }, { k: 'p', t: 'Productos', w: 46, wrap: true }, { k: 'u', t: 'Unidades', w: 10, f: 'num' },
      { k: 'st', t: 'Subtotal', w: 14, f: 'mon' }, { k: 'de', t: 'Descuento', w: 13, f: 'mon' }, { k: 'iv', t: 'IVA', w: 12, f: 'mon' }, { k: 'tt', t: 'Total', w: 15, f: 'mon' },
      { k: 've', t: 'Venta generada', w: 15 }, { k: 'fc', t: 'Fecha conversión', w: 18 }, { k: 'cp', t: 'Convertida por', w: 16 },
      { k: 'us', t: 'Hecha por', w: 16 }, { k: 'en', t: 'Enviada', w: 18 }, { k: 'mp', t: 'Motivo de pérdida', w: 28, wrap: true }, { k: 'ob', t: 'Observaciones', w: 34, wrap: true },
    ], vis.map(p => [p.numero_proforma || '', fechaExcel(p._dia), anio(p), mes(p), fechaExcel(p.fecha_vencimiento), p._cliente, p._tel, estTxt(p), grupoTxt(p), prodTxt(p), p._unid,
      conv(p.subtotal), conv(p.descuento), conv(p.impuesto), conv(p.total), p._venta ? p._venta.numero_venta || '' : '', fechaHora(p.fecha_conversion || p.fecha_pago_parcial), p.convertido_por || '',
      p.usuario_nombre || '', fechaHora(p.enviada_at), p.motivo_perdida || '', p.observaciones || '']), ['u', 'st', 'de', 'iv', 'tt']);

    // 2) Detalle: una fila por producto cotizado
    const det = [];
    vis.forEach(p => p._lineas.forEach(l => det.push([p.numero_proforma || '', fechaExcel(p._dia), anio(p), mes(p), p._cliente, estTxt(p), grupoTxt(p),
      l.producto_nombre || '(sin nombre)', l.producto_sku || '', l.tipo_item === 'servicio' ? 'Servicio' : l.combo_id ? 'Combo' : 'Producto',
      Number(l.cantidad) || 0, conv(l.precio), conv(l.descuento), conv(l.subtotal), l.es_regalia ? 'Sí' : ''])));
    hoja('Detalle', 'Detalle de productos cotizados', [
      { k: 'n', t: 'N° proforma', w: 14 }, { k: 'f', t: 'Fecha', w: 12, f: 'fec' }, { k: 'a', t: 'Año', w: 8, f: 'ent' }, { k: 'm', t: 'Mes', w: 14 },
      { k: 'c', t: 'Cliente', w: 28, wrap: true }, { k: 'e', t: 'Estado', w: 20 }, { k: 'g', t: 'Resultado', w: 12 },
      { k: 'p', t: 'Producto / servicio', w: 40, wrap: true }, { k: 's', t: 'Código', w: 14 }, { k: 'ti', t: 'Tipo', w: 10 },
      { k: 'q', t: 'Cantidad', w: 11, f: 'num' }, { k: 'pr', t: 'Precio unit.', w: 14, f: 'mon' }, { k: 'd', t: 'Descuento', w: 13, f: 'mon' }, { k: 'st', t: 'Subtotal', w: 15, f: 'mon' }, { k: 'r', t: 'Regalía', w: 9, centro: true },
    ], det, ['q', 'd', 'st']);

    // 3) Por estado, 4) Por mes, 5) Por cliente, 6) Productos
    const g = agrupar(vis, p => p._estado);
    hoja('Por estado', 'Proformas por estado', [{ k: 'e', t: 'Estado', w: 24 }, { k: 'n', t: 'Proformas', w: 12, f: 'ent' }, { k: 'p', t: '% del total', w: 12, f: 'pct' }, { k: 't', t: 'Monto', w: 16, f: 'mon' }],
      ORDEN_EST.filter(k => g[k]).map(k => { const x = totales(g[k]); return [ESTADOS[k].t, x.n, t.n ? Math.round(x.n / t.n * 1000) / 10 : 0, conv(x.total)]; }), ['n', 't']);
    const meses = FMS() ? FMS().porMes(vis, '_dia') : [];
    hoja('Por mes', 'Proformas por mes', [{ k: 'a', t: 'Año', w: 8, f: 'ent' }, { k: 'm', t: 'Mes', w: 14 }, { k: 'n', t: 'Proformas', w: 11, f: 'ent' }, { k: 't', t: 'Cotizado', w: 16, f: 'mon' },
      { k: 'g', t: 'Ganadas', w: 10, f: 'ent' }, { k: 'mg', t: 'Monto ganado', w: 16, f: 'mon' }, { k: 'ab', t: 'En proceso', w: 11, f: 'ent' }, { k: 'ma', t: 'Monto en proceso', w: 16, f: 'mon' },
      { k: 'pe', t: 'Perdidas', w: 10, f: 'ent' }, { k: 'mp', t: 'Monto perdido', w: 16, f: 'mon' }, { k: 'ts', t: 'Tasa de cierre', w: 12, f: 'pct' }],
      meses.map(m => { const x = totales(m.filas); return [Number(m.mes.slice(0, 4)) || null, mesCol(m.mes), x.n, conv(x.total), x.ganadas, conv(x.montoGanado), x.abiertas, conv(x.montoAbierto), x.perdidas, conv(x.montoPerdido), x.tasa]; }),
      ['n', 't', 'g', 'mg', 'ab', 'ma', 'pe', 'mp']);
    hoja('Por cliente', 'Proformas por cliente', [{ k: 'c', t: 'Cliente', w: 30, wrap: true }, { k: 'te', t: 'Teléfono', w: 14 }, { k: 'n', t: 'Proformas', w: 11, f: 'ent' }, { k: 't', t: 'Cotizado', w: 16, f: 'mon' },
      { k: 'g', t: 'Ganadas', w: 10, f: 'ent' }, { k: 'mg', t: 'Monto ganado', w: 16, f: 'mon' }, { k: 'pe', t: 'Perdidas', w: 10, f: 'ent' }, { k: 'ab', t: 'En proceso', w: 11, f: 'ent' },
      { k: 'ts', t: 'Tasa de cierre', w: 12, f: 'pct' }, { k: 'u', t: 'Última proforma', w: 14, f: 'fec' }],
      porCliente(vis).map(c => [c.cliente, c.tel, c.t.n, conv(c.t.total), c.t.ganadas, conv(c.t.montoGanado), c.t.perdidas, c.t.abiertas, c.t.tasa, fechaExcel(c.ultima)]), ['n', 't', 'g', 'mg', 'pe', 'ab']);
    hoja('Productos', 'Productos más cotizados', [{ k: 'p', t: 'Producto / servicio', w: 40, wrap: true }, { k: 's', t: 'Código', w: 14 }, { k: 'n', t: 'En proformas', w: 12, f: 'ent' },
      { k: 'q', t: 'Cantidad cotizada', w: 14, f: 'num' }, { k: 'm', t: 'Monto cotizado', w: 16, f: 'mon' }, { k: 'g', t: 'Proformas ganadas', w: 14, f: 'ent' }, { k: 'qg', t: 'Cantidad ganada', w: 14, f: 'num' }],
      porProducto(vis).map(x => [x.producto, x.sku, x.profs.size, x.cant, conv(x.monto), x.ganadas.size, x.cantGanada]), ['q', 'm', 'qg']);

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombreArchivo('xlsx');
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  function exportarPDF() {
    if (!P.datos) return toast('Primero carga el reporte.', 'error');
    if (!window.jspdf) return toast('No se pudo preparar el PDF. Recarga la página e intenta de nuevo.', 'error');
    const { jsPDF } = window.jspdf; const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
    if (typeof doc.autoTable !== 'function') return toast('No se pudo preparar el PDF. Recarga la página e intenta de nuevo.', 'error');
    const vis = filtrar(), t = totales(vis), W = doc.internal.pageSize.getWidth(), m = 36, S = simbolo();
    const money = n => `${S} ${conv(n).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    doc.setFillColor(79, 70, 229); doc.rect(0, 0, W, 64, 'F');
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text('Reporte de proformas', m, 28);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(`${negocio()}   ·   Período: ${periodoTxt()}   ·   Generado: ${fechaHora(P.datos.generado)}`, m, 47, { maxWidth: W - 2 * m });
    const tarjetas = [['Proformas', String(t.n), `cotizado ${money(t.total)}`], ['Ganadas', String(t.ganadas), money(t.montoGanado)],
      ['Tasa de cierre', `${t.tasa}%`, `${t.tasaTotal}% del total`], ['En proceso', String(t.abiertas), money(t.montoAbierto)], ['Perdidas', String(t.perdidas), money(t.montoPerdido)]];
    const ancho = (W - 2 * m - 4 * 8) / 5;
    tarjetas.forEach(([a, b, c], i) => {
      const x = m + i * (ancho + 8), y = 76;
      doc.setDrawColor(226, 232, 240); doc.setFillColor(248, 250, 252); doc.roundedRect(x, y, ancho, 48, 6, 6, 'FD');
      doc.setTextColor(100, 116, 139); doc.setFontSize(8); doc.text(a.toUpperCase(), x + 10, y + 15);
      doc.setTextColor(30, 41, 59); doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(b, x + 10, y + 31);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(100, 116, 139); doc.text(c, x + 10, y + 42, { maxWidth: ancho - 16 });
    });
    doc.setTextColor(0);
    let y = 138;
    const meses = FMS() ? FMS().porMes(vis, '_dia') : [];
    if (meses.length > 1) {
      doc.autoTable({ startY: y, margin: { left: m, right: m }, theme: 'grid', styles: { fontSize: 8.5, cellPadding: 4 }, headStyles: { fillColor: [30, 41, 59] },
        head: [['Mes', 'Proformas', 'Cotizado', 'Ganadas', 'Monto ganado', 'Perdidas', 'Tasa de cierre']],
        body: meses.map(g => { const x = totales(g.filas); return [g.t, String(x.n), money(x.total), String(x.ganadas), money(x.montoGanado), String(x.perdidas), x.tasa + '%']; }),
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } } });
      y = doc.lastAutoTable.finalY + 14;
    }
    doc.autoTable({ startY: y, margin: { left: m, right: m }, theme: 'striped', styles: { fontSize: 7.5, cellPadding: 3.5, overflow: 'linebreak' }, headStyles: { fillColor: [79, 70, 229] },
      head: [['Proforma', 'Fecha', 'Cliente', 'Estado', 'Productos', 'Venta', 'Hecha por', 'Total']],
      body: vis.map(p => [p.numero_proforma || '', fechaCorta(p._dia), p._cliente + (p._tel ? '\n' + p._tel : ''), (ESTADOS[p._estado] || {}).t || p._estado,
        p._lineas.map(l => `${l.producto_nombre || 'Producto'} x${Number(l.cantidad || 0).toLocaleString('es-NI', { maximumFractionDigits: 3 })}`).join(', ') + (p.motivo_perdida ? `\nMotivo: ${p.motivo_perdida}` : ''),
        p._venta ? p._venta.numero_venta || '' : '', p.usuario_nombre || '', money(p.total)]),
      foot: [[{ content: `Total (${t.n} proformas)`, colSpan: 7 }, money(t.total)]], footStyles: { fillColor: [224, 231, 255], textColor: 20, fontStyle: 'bold' },
      columnStyles: { 4: { cellWidth: 230 }, 7: { halign: 'right' } } });
    const n = doc.internal.getNumberOfPages();
    for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`Página ${i} de ${n}`, W - m, doc.internal.pageSize.getHeight() - 16, { align: 'right' }); }
    doc.save(nombreArchivo('pdf'));
  }

  window.N360ReporteProformas = { montar, recargar, excel: exportarExcel, pdf: exportarPDF, _estado: P, _totales: totales, _filtrar: filtrar };
})();
