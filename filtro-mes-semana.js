/* ============================================================
   FILTRO POR MES Y SEMANA (21-dic-2026) — solo pantalla, solo lectura
   Dentro del período ya elegido (Hoy, Esta semana, Este mes, Este año,
   Personalizado…) permite quedarse con UN mes y, dentro del mes, con UNA
   semana (lunes a domingo). Lo usan el reporte de anulaciones y
   devoluciones (reportes.html) y el de devoluciones del Reporte General /
   Unificado (general.html). No lee ni escribe nada en la base.
   ============================================================ */
(function () {
  'use strict';
  if (window.N360FiltroMesSemana) return;
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const MES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fecha = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const f10 = x => (x ? String(x).slice(0, 10) : '');

  // Meses del período: [{ v: '2026-12', t: 'Diciembre 2026' }] (del más reciente al más antiguo)
  function meses(desde, hasta) {
    if (!desde || !hasta) return [];
    const out = [], ini = fecha(desde), fin = fecha(hasta);
    let y = fin.getFullYear(), m = fin.getMonth();
    while (y > ini.getFullYear() || (y === ini.getFullYear() && m >= ini.getMonth())) {
      out.push({ v: `${y}-${pad(m + 1)}`, t: `${MESES[m]} ${y}` });
      if (--m < 0) { m = 11; y--; }
      if (out.length > 240) break;
    }
    return out;
  }

  // Semanas (lunes a domingo) del mes elegido, recortadas al mes y al período.
  function semanas(mes, desde, hasta) {
    if (!mes) return [];
    const [y, m] = mes.split('-').map(Number);
    let ini = new Date(y, m - 1, 1, 12), fin = new Date(y, m, 0, 12);
    if (desde && fecha(desde) > ini) ini = fecha(desde);
    if (hasta && fecha(hasta) < fin) fin = fecha(hasta);
    const out = [];
    let a = new Date(ini);
    let n = 1;
    while (a <= fin) {
      const b = new Date(a); b.setDate(b.getDate() + (7 - ((a.getDay() + 6) % 7)) - 1);   // hasta el domingo
      const hastaS = b > fin ? new Date(fin) : b;
      out.push({ v: `${iso(a)}|${iso(hastaS)}`, t: `Semana ${n}: ${a.getDate()} ${MES_C[a.getMonth()]} – ${hastaS.getDate()} ${MES_C[hastaS.getMonth()]}` });
      a = new Date(hastaS); a.setDate(a.getDate() + 1); n++;
    }
    return out;
  }

  // ¿La fecha entra en el mes / semana elegidos? (vacío = todo)
  function dentro(f, mes, semana) {
    const s = f10(f); if (!s) return !mes && !semana;
    if (semana) { const [a, b] = semana.split('|'); return s >= a && s <= b; }
    if (mes) return s.slice(0, 7) === mes;
    return true;
  }

  // Rango efectivo (para títulos y nombres de archivo)
  function rango(desde, hasta, mes, semana) {
    if (semana) { const [a, b] = semana.split('|'); return { desde: a, hasta: b }; }
    if (mes) {
      const [y, m] = mes.split('-').map(Number);
      let a = `${mes}-01`, b = iso(new Date(y, m, 0, 12));
      if (desde && desde > a) a = desde; if (hasta && hasta < b) b = hasta;
      return { desde: a, hasta: b };
    }
    return { desde, hasta };
  }

  function etiqueta(mes, semana) {
    if (semana) { const s = semanas(mes).find(x => x.v === semana); return s ? s.t.replace(/^Semana \d+: /, 'Semana del ') : semana.replace('|', ' al '); }
    if (mes) { const [y, m] = mes.split('-').map(Number); return `${MESES[m - 1]} ${y}`; }
    return '';
  }

  // Resumen por mes: [{ mes: '2026-12', t: 'Diciembre 2026', filas: [...] }] en orden cronológico
  function porMes(filas, campoFecha) {
    const g = {};
    (filas || []).forEach(x => { const k = f10(x[campoFecha]).slice(0, 7) || 'sin-fecha'; (g[k] = g[k] || []).push(x); });
    return Object.keys(g).sort().map(k => ({ mes: k, t: k === 'sin-fecha' ? 'Sin fecha' : etiqueta(k, ''), filas: g[k] }));
  }

  // Llena los dos <select> y devuelve los valores válidos (si el mes/semana ya no está en el período, se limpia)
  function pintarSelects(selMes, selSem, desde, hasta, mes, semana) {
    const ms = meses(desde, hasta);
    if (mes && !ms.some(x => x.v === mes)) { mes = ''; semana = ''; }
    if (selMes) selMes.innerHTML = `<option value="">📅 Todos los meses${ms.length > 1 ? ` (${ms.length})` : ''}</option>` + ms.map(x => `<option value="${x.v}"${x.v === mes ? ' selected' : ''}>${x.t}</option>`).join('');
    const ss = semanas(mes, desde, hasta);
    if (semana && !ss.some(x => x.v === semana)) semana = '';
    if (selSem) {
      selSem.innerHTML = `<option value="">${mes ? 'Todas las semanas del mes' : 'Semana: elige un mes'}</option>` + ss.map(x => `<option value="${x.v}"${x.v === semana ? ' selected' : ''}>${x.t}</option>`).join('');
      selSem.disabled = !mes;
    }
    return { mes, semana };
  }

  window.N360FiltroMesSemana = { meses, semanas, dentro, rango, etiqueta, porMes, pintarSelects };
})();
