/* ============================================================
   DEVOLUCIONES — Reporte General / Reporte Unificado (21-dic-2026)
   Pestaña "Devoluciones" de general.html (y general.html?unificado=1).
   - TODAS las devoluciones de venta (DEV-…) de todas las cuentas del
     grupo (en el unificado: todos los negocios, ej. ALL PLASTIC Comercial
     + Mayorista), con su detalle completo: negocio, venta original,
     cliente, productos, motivo, quién la registró y cómo se devolvió.
   - Por la fecha de la devolución, dentro del período de arriba (Hoy,
     Esta semana, Este mes, Este año, Personalizado) y, además, por mes y
     semana, por negocio y con buscador.
   - Lo que se ve es lo que se exporta (Excel y PDF): mismas filas, mismos
     totales.
   - SOLO LECTURA: usa la función devoluciones_grupo de la base (mismos
     permisos que el Reporte General). No cambia ningún dato.
   Usa de general.js: sb, sbReal, R, getDateRange, periodLabel, fmt, esc,
   sym, showToast, esUnificado; de reporte-grupo-shim.js: N360_UNIFICADO,
   nombreCuentaUnificada.
   ============================================================ */
(function () {
  'use strict';
  const D = { datos: null, mes: '', semana: '', cuenta: '', buscar: '', cargando: false };
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const suma = (arr, k) => r2(arr.reduce((s, x) => s + (Number(typeof k === 'function' ? k(x) : x[k]) || 0), 0));
  const f10 = x => (x ? String(x).slice(0, 10) : '');
  const $ = id => document.getElementById(id);
  const FMS = () => window.N360FiltroMesSemana;
  const num = n => Number(n || 0).toLocaleString('es-NI', { maximumFractionDigits: 3 });
  const fechaCorta = x => { if (!x) return '—'; const d = new Date(String(x).length <= 10 ? x + 'T12:00:00' : x); return isNaN(d) ? String(x).slice(0, 10) : d.toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' }); };
  const fechaHora = x => { if (!x) return '—'; const d = new Date(x); return isNaN(d) ? '—' : d.toLocaleString('es-NI', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  const unificado = () => typeof N360_UNIFICADO !== 'undefined' && N360_UNIFICADO;

  // Nombre de cada cuenta (negocio / sucursal / bodega)
  async function nombresCuentas() {
    const mapa = {};
    if (unificado() && R.unif && Array.isArray(R.unif.cuentas)) {
      R.unif.cuentas.forEach(c => { mapa[c.auth_user_id] = nombreCuentaUnificada(R.unif, c.auth_user_id); });
      return mapa;
    }
    try {
      const { data } = await sbReal.from('sucursales').select('auth_user_id_central, auth_user_id_sucursal, nombre, tipo')
        .or(`auth_user_id_central.eq.${R.userId},auth_user_id_sucursal.eq.${R.userId}`);
      (data || []).forEach(s => {
        mapa[s.auth_user_id_sucursal] = s.auth_user_id_sucursal === s.auth_user_id_central ? 'Principal' : `${s.tipo === 'bodega' ? 'Bodega' : 'Sucursal'}: ${s.nombre}`;
      });
    } catch (_) {}
    return mapa;
  }

  async function cargar() {
    const { from, to } = getDateRange();
    const { data, error } = await sb.rpc('devoluciones_grupo', { p_unificado: !!unificado(), p_desde: from, p_hasta: to });
    if (error) throw error;
    const nombres = await nombresCuentas();
    const devs = (Array.isArray(data) ? data : []).filter(d => !/anulad/i.test(d.estado || ''));
    devs.forEach(d => {
      d._venta = d.venta || {};
      d._productos = Array.isArray(d.productos) ? d.productos : [];
      d._negocio = nombres[d.auth_user_id] || (R.empresaConfig && (R.empresaConfig.nombre_comercial || R.empresaConfig.nombre_negocio)) || 'Cuenta';
      d._unidades = r2(d._productos.reduce((s, x) => s + (Number(x.cantidad) || 0), 0));
      d._esTotal = d._venta.total != null && Math.abs(Number(d._venta.total) - Number(d.total)) < 0.01;
      d._tipo = d.tipo_venta === 'credito' ? 'Venta al crédito' : d.tipo_venta === 'fiado' ? 'Fiado' : 'Contado';
      const formas = [];
      if (Number(d.monto_dinero) > 0) formas.push(`Dinero ${fmt(d.monto_dinero)}${d.metodo_pago_nombre ? ' (' + d.metodo_pago_nombre + ')' : ''}`);
      if (Number(d.monto_credito) > 0) formas.push(`Rebajado del crédito ${fmt(d.monto_credito)}`);
      if (Number(d.deuda_condonada) > 0) formas.push(`Deuda perdonada ${fmt(d.deuda_condonada)}`);
      d._como = formas.join(' · ') || '—';
    });
    D.datos = { devs, desde: from, hasta: to, generado: new Date(), cuentas: [...new Set(devs.map(d => d._negocio))].sort() };
  }

  function filtrar() {
    const q = D.buscar.trim().toLowerCase();
    const ok = (...c) => !q || c.some(x => String(x || '').toLowerCase().includes(q));
    return D.datos.devs.filter(d => (!FMS() || FMS().dentro(d.fecha, D.mes, D.semana)) && (!D.cuenta || d._negocio === D.cuenta)
      && ok(d.numero, d._negocio, d._venta.numero_venta, d._venta.cliente_nombre, d.motivo, d.usuario_nombre, ...d._productos.map(p => p.producto_nombre)));
  }

  function totales(dv) {
    return {
      n: dv.length, nTot: dv.filter(x => x._esTotal).length, total: suma(dv, 'total'), impuesto: suma(dv, 'impuesto'), neto: suma(dv, 'neto'),
      dinero: suma(dv, 'monto_dinero'), credito: suma(dv, 'monto_credito'), condonado: suma(dv, 'deuda_condonada'),
      costoReing: suma(dv, 'costo_reingresado'), costoNoReing: suma(dv, 'costo_no_reingresado'), unidades: suma(dv, '_unidades'),
      productos: dv.reduce((s, d) => s + d._productos.length, 0),
    };
  }
  function rangoVis() { return FMS() ? FMS().rango(D.datos.desde, D.datos.hasta, D.mes, D.semana) : { desde: D.datos.desde, hasta: D.datos.hasta }; }
  function periodoTxt() { const r = rangoVis(), e = FMS() ? FMS().etiqueta(D.mes, D.semana) : ''; return `${r.desde} al ${r.hasta}${e ? ' (' + e + ')' : ''}${D.cuenta ? ' · ' + D.cuenta : ''}`; }
  function titulo() { return unificado() ? `Devoluciones — Reporte Unificado${R.unif && R.unif.nombre ? ' · ' + R.unif.nombre : ''}` : 'Devoluciones — Reporte General'; }
  function negocioTitulo() { return unificado() && R.unif ? (R.unif.nombre || 'Todos los negocios') : ((R.empresaConfig && (R.empresaConfig.nombre_comercial || R.empresaConfig.nombre_negocio)) || 'Mi negocio'); }
  function porNegocio(dv) {
    const g = {}; dv.forEach(d => (g[d._negocio] = g[d._negocio] || []).push(d));
    return Object.keys(g).sort().map(k => ({ negocio: k, filas: g[k], t: totales(g[k]) }));
  }

  function pintarFiltros() {
    if (!D.datos) return;
    if (FMS()) { const v = FMS().pintarSelects($('dvg-mes'), $('dvg-semana'), D.datos.desde, D.datos.hasta, D.mes, D.semana); D.mes = v.mes; D.semana = v.semana; }
    const sc = $('dvg-cuenta');
    if (sc) {
      if (D.cuenta && !D.datos.cuentas.includes(D.cuenta)) D.cuenta = '';
      sc.innerHTML = `<option value="">🏪 Todos los negocios</option>` + D.datos.cuentas.map(c => `<option value="${esc(c)}"${c === D.cuenta ? ' selected' : ''}>${esc(c)}</option>`).join('');
      sc.style.display = D.datos.cuentas.length > 1 ? '' : 'none';
    }
  }

  function listaProductos(ps) {
    if (!ps.length) return '<span class="dvg-sub">—</span>';
    return ps.map(p => `<div class="dvg-prod-l"><span>${esc(p.producto_nombre || 'Producto')} <b>×${num(p.cantidad)}</b>${p.reingresa === false ? ' <span class="dvg-dan">dañado</span>' : ''}</span><span class="dvg-sub">${fmt(p.monto)}</span></div>`).join('');
  }

  function pintar() {
    const cont = $('dvg-contenido'); if (!cont || !D.datos) return;
    const vis = filtrar(), t = totales(vis);
    { const e = FMS() ? FMS().etiqueta(D.mes, D.semana) : ''; $('dvg-periodo') && ($('dvg-periodo').textContent = periodLabel() + (e ? ' · solo ' + e : '') + (D.cuenta ? ' · ' + D.cuenta : '')); }
    const kp = (lbl, val, sub, color) => `<div class="kpi-card"><div class="kpi-body"><div class="kpi-label">${lbl}</div><div class="kpi-value" style="${color ? 'color:' + color : ''}">${val}</div><div class="kpi-sub">${sub}</div></div></div>`;
    $('dvg-kpis').innerHTML =
      kp('Total devuelto', fmt(t.total), `${t.n} devolución${t.n !== 1 ? 'es' : ''} (${t.nTot} total${t.nTot !== 1 ? 'es' : ''}, ${t.n - t.nTot} parcial${t.n - t.nTot !== 1 ? 'es' : ''})`, '#b45309') +
      kp('Dinero devuelto', fmt(t.dinero), 'Salió de Caja / banco') +
      kp('Rebajado de créditos', fmt(t.credito), t.condonado ? `Deuda perdonada ${fmt(t.condonado)}` : 'De ventas al crédito / fiado') +
      kp('Productos devueltos', fmtNum(t.unidades) + ' u.', `Costo que volvió al inventario ${fmt(t.costoReing)}`);

    const filas = vis.map(d => `<tr>
        ${D.datos.cuentas.length > 1 || unificado() ? `<td class="dvg-neg">${esc(d._negocio)}</td>` : ''}
        <td><b>${esc(d.numero || '—')}</b><div class="dvg-sub">${fechaCorta(d.fecha)}</div></td>
        <td>${esc(d._venta.numero_venta || '—')}<div class="dvg-sub">${d._venta.fecha ? 'Vendida ' + fechaCorta(d._venta.fecha) : ''}</div><div class="dvg-sub">${esc(d._venta.cliente_nombre || 'Consumidor final')}</div></td>
        <td><span class="dvg-badge ${d._esTotal ? 'tot' : 'par'}">${d._esTotal ? 'Total' : 'Parcial'}</span><div class="dvg-sub">${d._tipo}</div></td>
        <td class="dvg-prod">${listaProductos(d._productos)}</td>
        <td class="dvg-motivo">${esc(d.motivo || '—')}<div class="dvg-sub">${esc(d.usuario_nombre || '')}${d.created_at ? ' · ' + fechaHora(d.created_at) : ''}</div></td>
        <td class="dvg-como">${esc(d._como)}</td>
        <td class="td-right td-money">${fmt(d.total)}<div class="dvg-sub">IVA ${fmt(d.impuesto)}</div></td></tr>`).join('');
    const conNeg = D.datos.cuentas.length > 1 || unificado();
    const nCols = conNeg ? 8 : 7;

    const resNeg = porNegocio(vis);
    const resMes = FMS() ? FMS().porMes(vis, 'fecha') : [];
    const tablaChica = (tit, enc, rows) => `<div class="panel-card dvg-mini"><div class="panel-header"><div class="panel-title">${tit}</div></div><div class="panel-body"><div class="table-wrap"><table>
        <thead><tr>${enc.map((h, i) => `<th${i ? ' class="td-right"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div></div></div>`;
    const resumenes = vis.length ? `<div class="dvg-resumenes">
        ${resNeg.length > 1 || unificado() ? tablaChica('🏪 Por negocio', ['Negocio', 'Devoluciones', 'Unidades', 'Dinero devuelto', 'Total'],
          resNeg.map(g => `<tr><td>${esc(g.negocio)}</td><td class="td-right">${g.t.n}</td><td class="td-right">${fmtNum(g.t.unidades)}</td><td class="td-right">${fmt(g.t.dinero)}</td><td class="td-right td-money">${fmt(g.t.total)}</td></tr>`).join('')
          + `<tr class="dvg-tot"><td>Total</td><td class="td-right">${t.n}</td><td class="td-right">${fmtNum(t.unidades)}</td><td class="td-right">${fmt(t.dinero)}</td><td class="td-right td-money">${fmt(t.total)}</td></tr>`) : ''}
        ${resMes.length > 1 ? tablaChica('📅 Por mes', ['Mes', 'Devoluciones', 'Unidades', 'Dinero devuelto', 'Total'],
          resMes.map(g => { const x = totales(g.filas); return `<tr><td>${g.t}</td><td class="td-right">${x.n}</td><td class="td-right">${fmtNum(x.unidades)}</td><td class="td-right">${fmt(x.dinero)}</td><td class="td-right td-money">${fmt(x.total)}</td></tr>`; }).join('')
          + `<tr class="dvg-tot"><td>Total</td><td class="td-right">${t.n}</td><td class="td-right">${fmtNum(t.unidades)}</td><td class="td-right">${fmt(t.dinero)}</td><td class="td-right td-money">${fmt(t.total)}</td></tr>`) : ''}
      </div>` : '';

    cont.innerHTML = resumenes + `<div class="panel-card"><div class="panel-header"><div><div class="panel-title">↩️ Todas las devoluciones</div><div class="panel-subtitle">Por la fecha de la devolución · ${vis.length} de ${D.datos.devs.length}</div></div></div>
      <div class="panel-body"><div class="table-wrap"><table class="dvg-tabla">
        <thead><tr>${conNeg ? '<th>Negocio</th>' : ''}<th>Devolución</th><th>Venta original / cliente</th><th>Tipo</th><th>Productos devueltos</th><th>Motivo / quién</th><th>Cómo se devolvió</th><th class="td-right">Total</th></tr></thead>
        <tbody>${filas || `<tr><td colspan="${nCols}" class="empty-cell">No hay devoluciones con estos filtros</td></tr>`}</tbody>
        ${vis.length ? `<tfoot><tr><td colspan="${nCols - 1}"><b>Total devoluciones (${t.n})</b> <span class="dvg-sub">· sin impuesto ${fmt(t.neto)} · impuesto ${fmt(t.impuesto)} · costo que volvió al inventario ${fmt(t.costoReing)}</span></td><td class="td-right td-money"><b>${fmt(t.total)}</b></td></tr></tfoot>` : ''}
      </table></div></div></div>`;
  }

  async function loadDevolucionesGrupoTab() {
    const cont = $('dvg-contenido'); if (!cont || D.cargando) return;
    D.cargando = true;
    $('dvg-periodo') && ($('dvg-periodo').textContent = periodLabel());
    cont.innerHTML = '<div class="section-loading"><div class="mini-spinner"></div><br>Leyendo todas las devoluciones' + (unificado() ? ' de todos los negocios' : '') + '…</div>';
    $('dvg-kpis').innerHTML = '';
    try { await cargar(); pintarFiltros(); pintar(); }
    catch (e) {
      console.error('devoluciones grupo:', e); D.datos = null;
      cont.innerHTML = '<div class="empty-cell" style="padding:30px;color:var(--danger)">No se pudieron leer las devoluciones. Para no mostrar números incompletos, el reporte no se muestra. Revisa tu conexión y vuelve a intentar.</div>';
    } finally { D.cargando = false; }
  }

  /* ---------- Exportar ---------- */
  function nombreArchivo(ext) { const r = rangoVis(); return `devoluciones_${unificado() ? 'unificado_' : 'general_'}${r.desde}_${r.hasta}.${ext}`; }
  const prodTxt = ps => ps.map(p => `${p.producto_nombre || 'Producto'} x${num(p.cantidad)}${p.reingresa === false ? ' (dañado)' : ''}`).join(', ');

  function exportarPDF() {
    if (!D.datos) return showToast('Primero carga el reporte.', 'error');
    if (!window.jspdf) return showToast('No se pudo preparar el PDF. Recarga la página e intenta de nuevo.', 'error');
    const { jsPDF } = window.jspdf; const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
    const vis = filtrar(), t = totales(vis), W = doc.internal.pageSize.getWidth(), m = 36;
    const money = n => `${sym()} ${Number(n || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const conNeg = D.datos.cuentas.length > 1 || unificado();
    doc.setFillColor(30, 41, 59); doc.rect(0, 0, W, 64, 'F');
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(titulo(), m, 28);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(`${negocioTitulo()}   ·   Período: ${periodoTxt()}   ·   Generado: ${fechaHora(D.datos.generado)}`, m, 47, { maxWidth: W - 2 * m });
    const tarjetas = [['Total devuelto', money(t.total), `${t.n} devolución(es)`, [180, 83, 9]], ['Dinero devuelto', money(t.dinero), 'salió de Caja / banco', [30, 41, 59]],
      ['Rebajado de créditos', money(t.credito), t.condonado ? `perdonado ${money(t.condonado)}` : 'crédito / fiado', [30, 41, 59]], ['Unidades devueltas', num(t.unidades), `costo reingresado ${money(t.costoReing)}`, [30, 41, 59]]];
    const anchoT = (W - 2 * m - 3 * 10) / 4;
    tarjetas.forEach(([lbl, val, sub, col], i) => {
      const x = m + i * (anchoT + 10), y = 78;
      doc.setDrawColor(226, 232, 240); doc.setFillColor(248, 250, 252); doc.roundedRect(x, y, anchoT, 50, 6, 6, 'FD');
      doc.setFillColor(col[0], col[1], col[2]); doc.rect(x, y + 6, 3, 38, 'F');
      doc.setTextColor(100, 116, 139); doc.setFontSize(8.5); doc.text(lbl.toUpperCase(), x + 12, y + 16);
      doc.setTextColor(col[0], col[1], col[2]); doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(val, x + 12, y + 33);
      doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 116, 139); doc.setFontSize(8); doc.text(sub, x + 12, y + 44);
    });
    doc.setTextColor(0);
    let y = 142;
    const resNeg = porNegocio(vis);
    if (conNeg && resNeg.length) {
      doc.autoTable({ startY: y, margin: { left: m, right: m }, theme: 'grid', styles: { fontSize: 8.5, cellPadding: 4 }, headStyles: { fillColor: [30, 41, 59] },
        head: [['Negocio', 'Devoluciones', 'Unidades', 'Dinero devuelto', 'Rebajado crédito', 'Total']],
        body: resNeg.map(g => [g.negocio, String(g.t.n), num(g.t.unidades), money(g.t.dinero), money(g.t.credito), money(g.t.total)]),
        foot: [['TOTAL', String(t.n), num(t.unidades), money(t.dinero), money(t.credito), money(t.total)]], footStyles: { fillColor: [226, 232, 240], textColor: 20, fontStyle: 'bold' },
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } } });
      y = doc.lastAutoTable.finalY + 16;
    }
    const resMes = FMS() ? FMS().porMes(vis, 'fecha') : [];
    if (resMes.length > 1) {
      doc.autoTable({ startY: y, margin: { left: m, right: m }, theme: 'grid', styles: { fontSize: 8.5, cellPadding: 4 }, headStyles: { fillColor: [30, 41, 59] },
        head: [['Mes', 'Devoluciones', 'Unidades', 'Dinero devuelto', 'Rebajado crédito', 'Total']],
        body: resMes.map(g => { const x = totales(g.filas); return [g.t, String(x.n), num(x.unidades), money(x.dinero), money(x.credito), money(x.total)]; }),
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } } });
      y = doc.lastAutoTable.finalY + 16;
    }
    const head = [...(conNeg ? ['Negocio'] : []), 'Devolución', 'Fecha', 'Venta / cliente', 'Tipo', 'Productos devueltos', 'Motivo / quién', 'Cómo se devolvió', 'Total'];
    const iTot = head.length - 1;
    doc.autoTable({ startY: y, margin: { left: m, right: m }, theme: 'striped', styles: { fontSize: 7.5, cellPadding: 3.5, overflow: 'linebreak' },
      headStyles: { fillColor: [180, 83, 9] }, head: [head],
      body: vis.map(d => [...(conNeg ? [d._negocio] : []), d.numero || '', f10(d.fecha), `${d._venta.numero_venta || ''}\n${d._venta.cliente_nombre || 'Consumidor final'}`,
        `${d._esTotal ? 'Total' : 'Parcial'}\n${d._tipo}`, prodTxt(d._productos), `${d.motivo || ''}${d.usuario_nombre ? '\n' + d.usuario_nombre : ''}`, d._como, money(d.total)]),
      foot: [[{ content: `Total devoluciones (${t.n})`, colSpan: iTot }, money(t.total)]],
      footStyles: { fillColor: [254, 243, 199], textColor: 20, fontStyle: 'bold' }, columnStyles: { [iTot]: { halign: 'right' } } });
    const n = doc.internal.getNumberOfPages();
    for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`Página ${i} de ${n}`, W - m, doc.internal.pageSize.getHeight() - 16, { align: 'right' }); }
    doc.save(nombreArchivo('pdf'));
  }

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
    if (!D.datos) return showToast('Primero carga el reporte.', 'error');
    let ExcelJS;
    try { ExcelJS = await cargarExcelJS(); } catch (e) { return showToast('No se pudo preparar el Excel. Revisa tu conexión e intenta de nuevo.', 'error'); }
    const vis = filtrar(), t = totales(vis);
    const wb = new ExcelJS.Workbook(); wb.creator = 'Negocio360'; wb.created = new Date();
    const MON = `"${sym()}" #,##0.00;[Red]-"${sym()}" #,##0.00`, NUM = '#,##0.###';
    const C = { oscuro: 'FF1E293B', ambar: 'FFB45309', ambarSuave: 'FFFEF3C7', gris: 'FFF8FAFC', borde: 'FFD1D5DB', blanco: 'FFFFFFFF', texto: 'FF0F172A', sub: 'FF64748B' };
    const borde = { top: { style: 'thin', color: { argb: C.borde } }, left: { style: 'thin', color: { argb: C.borde } }, bottom: { style: 'thin', color: { argb: C.borde } }, right: { style: 'thin', color: { argb: C.borde } } };
    const relleno = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
    const sub = `${negocioTitulo()}   ·   Período: ${periodoTxt()}   ·   Generado: ${fechaHora(D.datos.generado)}`;

    function hoja(nombre, color, colorSuave, tit, cols, filas, total) {
      const ws = wb.addWorksheet(nombre, {
        views: [{ state: 'frozen', ySplit: 4, showGridLines: false }],
        pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 1, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }, printTitlesRow: '4:4' },
        headerFooter: { oddFooter: '&L&8' + negocioTitulo() + '&R&8Página &P de &N' },
      });
      ws.columns = cols.map(c => ({ key: c.k, width: c.w }));
      const n = cols.length, ultima = ws.getColumn(n).letter;
      ws.mergeCells(`A1:${ultima}1`); ws.mergeCells(`A2:${ultima}2`);
      const t1 = ws.getCell('A1'); t1.value = tit; t1.font = { size: 16, bold: true, color: { argb: C.blanco } }; t1.fill = relleno(color); t1.alignment = { vertical: 'middle', indent: 1 };
      ws.getRow(1).height = 30;
      const t2 = ws.getCell('A2'); t2.value = sub; t2.font = { size: 10, color: { argb: C.sub } }; t2.alignment = { indent: 1 }; ws.getRow(2).height = 18;
      const enc = ws.getRow(4); enc.values = cols.map(c => c.t); enc.height = 22;
      enc.eachCell(c => { c.font = { bold: true, color: { argb: C.blanco }, size: 10.5 }; c.fill = relleno(C.oscuro); c.border = borde; c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; });
      filas.forEach((f, i) => {
        const r = ws.addRow(f);
        r.eachCell({ includeEmpty: true }, (c, ci) => {
          const col = cols[ci - 1]; if (!col) return;
          c.border = borde; c.font = { size: 10, color: { argb: C.texto } };
          c.alignment = { vertical: 'top', wrapText: !!col.wrap, horizontal: col.f === 'mon' || col.f === 'num' ? 'right' : col.centro ? 'center' : 'left' };
          if (col.f === 'mon') c.numFmt = MON; else if (col.f === 'num') c.numFmt = NUM;
          if (i % 2 === 1) c.fill = relleno(C.gris);
        });
      });
      if (filas.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + filas.length, column: n } };
      if (total) {
        const r = ws.addRow(total); r.height = 20;
        r.eachCell({ includeEmpty: true }, (c, ci) => {
          const col = cols[ci - 1]; if (!col) return;
          c.font = { bold: true, size: 10.5, color: { argb: C.texto } }; c.fill = relleno(colorSuave);
          c.border = { ...borde, top: { style: 'medium', color: { argb: color } } };
          c.alignment = { vertical: 'middle', horizontal: col.f === 'mon' || col.f === 'num' ? 'right' : 'left' };
          if (col.f === 'mon') c.numFmt = MON; else if (col.f === 'num') c.numFmt = NUM;
        });
      }
      if (!filas.length) { const r = ws.addRow(['Sin devoluciones con estos filtros']); ws.mergeCells(`A${r.number}:${ultima}${r.number}`); r.getCell(1).font = { italic: true, color: { argb: C.sub } }; }
      return ws;
    }

    // 1) DEVOLUCIONES: una fila por devolución, con TODO su detalle
    hoja('Devoluciones', C.ambar, C.ambarSuave, titulo(), [
      { k: 'n', t: 'Negocio', w: 26, wrap: true }, { k: 'd', t: 'Devolución', w: 13 }, { k: 'f', t: 'Fecha', w: 12, centro: true }, { k: 'm', t: 'Mes', w: 15 },
      { k: 'v', t: 'Venta original', w: 14 }, { k: 'fv', t: 'Fecha venta', w: 12, centro: true }, { k: 'c', t: 'Cliente', w: 24, wrap: true },
      { k: 'ti', t: 'Total / parcial', w: 11, centro: true }, { k: 'tv', t: 'Tipo de venta', w: 15 }, { k: 'p', t: 'Productos devueltos', w: 42, wrap: true },
      { k: 'u', t: 'Unid.', w: 9, f: 'num' }, { k: 'mo', t: 'Motivo', w: 30, wrap: true }, { k: 'q', t: 'Registró', w: 16 }, { k: 'h', t: 'Registrada el', w: 19, centro: true },
      { k: 'mp', t: 'Forma de devolución', w: 18 }, { k: 'di', t: 'Dinero devuelto', w: 15, f: 'mon' }, { k: 'cr', t: 'Rebajado crédito', w: 15, f: 'mon' }, { k: 'dc', t: 'Deuda perdonada', w: 15, f: 'mon' },
      { k: 'ne', t: 'Sin impuesto', w: 14, f: 'mon' }, { k: 'im', t: 'Impuesto', w: 12, f: 'mon' }, { k: 'co', t: 'Costo reingresado', w: 15, f: 'mon' }, { k: 'cn', t: 'Costo no reingresado', w: 16, f: 'mon' },
      { k: 'tt', t: 'Total', w: 14, f: 'mon' },
    ], vis.map(d => [d._negocio, d.numero || '', f10(d.fecha), FMS() ? FMS().etiqueta(f10(d.fecha).slice(0, 7), '') : '', d._venta.numero_venta || '', f10(d._venta.fecha), d._venta.cliente_nombre || 'Consumidor final',
      d._esTotal ? 'Total' : 'Parcial', d._tipo, prodTxt(d._productos), d._unidades, d.motivo || '', d.usuario_nombre || '', d.created_at ? fechaHora(d.created_at) : '',
      d.metodo_pago_nombre || '', r2(d.monto_dinero), r2(d.monto_credito), r2(d.deuda_condonada), r2(d.neto), r2(d.impuesto), r2(d.costo_reingresado), r2(d.costo_no_reingresado), r2(d.total)]),
      vis.length ? [`Total (${t.n})`, '', '', '', '', '', '', '', '', '', t.unidades, '', '', '', '', t.dinero, t.credito, t.condonado, t.neto, t.impuesto, t.costoReing, t.costoNoReing, t.total] : null);

    // 2) PRODUCTOS: una fila por producto devuelto
    const prods = [];
    vis.forEach(d => d._productos.forEach(p => prods.push([d._negocio, d.numero || '', f10(d.fecha), d._venta.numero_venta || '', d._venta.cliente_nombre || 'Consumidor final',
      p.producto_nombre || 'Producto', Number(p.cantidad) || 0, r2(p.monto), r2(p.costo_total), p.reingresa === false ? 'No (dañado)' : 'Sí'])));
    hoja('Productos', C.oscuro, 'FFE2E8F0', 'Productos devueltos', [
      { k: 'n', t: 'Negocio', w: 26, wrap: true }, { k: 'd', t: 'Devolución', w: 13 }, { k: 'f', t: 'Fecha', w: 12, centro: true }, { k: 'v', t: 'Venta original', w: 14 },
      { k: 'c', t: 'Cliente', w: 24, wrap: true }, { k: 'p', t: 'Producto', w: 40, wrap: true }, { k: 'u', t: 'Cantidad', w: 11, f: 'num' },
      { k: 'm', t: 'Monto', w: 14, f: 'mon' }, { k: 'co', t: 'Costo', w: 14, f: 'mon' }, { k: 'r', t: 'Volvió al inventario', w: 18, centro: true },
    ], prods, prods.length ? [`Total (${prods.length} líneas)`, '', '', '', '', '', r2(prods.reduce((s, x) => s + x[6], 0)), r2(prods.reduce((s, x) => s + x[7], 0)), r2(prods.reduce((s, x) => s + x[8], 0)), ''] : null);

    // 3) POR MES y 4) POR NEGOCIO
    const fila = (lbl, x) => [lbl, x.n, x.nTot, x.n - x.nTot, x.unidades, x.dinero, x.credito, x.condonado, x.impuesto, x.costoReing, x.total];
    const colsRes = first => [{ k: 'a', t: first, w: 28, wrap: true }, { k: 'n', t: 'Devoluciones', w: 13, f: 'num' }, { k: 'nt', t: 'Totales', w: 10, f: 'num' }, { k: 'np', t: 'Parciales', w: 10, f: 'num' },
      { k: 'u', t: 'Unidades', w: 11, f: 'num' }, { k: 'di', t: 'Dinero devuelto', w: 16, f: 'mon' }, { k: 'cr', t: 'Rebajado crédito', w: 16, f: 'mon' }, { k: 'dc', t: 'Deuda perdonada', w: 15, f: 'mon' },
      { k: 'im', t: 'Impuesto', w: 13, f: 'mon' }, { k: 'co', t: 'Costo reingresado', w: 16, f: 'mon' }, { k: 'tt', t: 'Total', w: 15, f: 'mon' }];
    const resMes = FMS() ? FMS().porMes(vis, 'fecha') : [];
    hoja('Por mes', C.oscuro, 'FFE2E8F0', 'Devoluciones por mes', colsRes('Mes'), resMes.map(g => fila(g.t, totales(g.filas))), resMes.length ? fila('TOTAL', t) : null);
    const resNeg = porNegocio(vis);
    hoja('Por negocio', C.oscuro, 'FFE2E8F0', 'Devoluciones por negocio', colsRes('Negocio'), resNeg.map(g => fila(g.negocio, g.t)), resNeg.length ? fila('TOTAL', t) : null);

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombreArchivo('xlsx');
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  window.N360DevolucionesGrupo = {
    cargar: loadDevolucionesGrupoTab,
    mes(v) { D.mes = v || ''; D.semana = ''; pintarFiltros(); pintar(); },
    semana(v) { D.semana = v || ''; pintarFiltros(); pintar(); },
    cuenta(v) { D.cuenta = v || ''; pintar(); },
    buscar(v) { D.buscar = v || ''; if (D.datos) pintar(); },
    pdf: exportarPDF, excel: exportarExcel,
    _estado: D,
  };
})();
