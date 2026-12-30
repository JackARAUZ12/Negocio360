/* ============================================================
   BASICO-IMPORTAR.JS — Negocio360 Base · importar productos desde Excel
   1) Descarga la plantilla (o usa tu propio Excel / CSV).
   2) Vista previa: qué se crea, qué se actualiza y qué tiene error, ANTES de guardar.
   3) Importa por partes con barra de avance. Cada producto nuevo lleva su id fijo
      desde la vista previa: si se corta el internet y se vuelve a intentar, NO se duplica.
   La existencia de productos que YA existen no se cambia aquí (se usa "Entró mercadería"),
   para no descuadrar el inventario.
   ============================================================ */
(function () {
  'use strict';
  const N = window.BN, B = window.B;
  const { sb, esc, r2, dinero, cant, uuid, toast, msgError, modal, conBoton, leerTodo } = N;
  const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
  const MAX = 5000;
  const COLS = [
    { k: 'nombre', t: 'Nombre', req: true, alias: ['nombre', 'producto', 'nombre del producto', 'descripcion', 'articulo', 'item'] },
    { k: 'precio', t: 'Precio de venta', req: true, alias: ['precio', 'precio de venta', 'precio venta', 'pvp', 'venta'] },
    { k: 'costo', t: 'Costo', alias: ['costo', 'precio de compra', 'compra', 'costo unitario'] },
    { k: 'stock', t: 'Existencia', alias: ['existencia', 'stock', 'cantidad', 'inventario', 'existencias', 'cant'] },
    { k: 'minimo', t: 'Mínimo', alias: ['minimo', 'stock minimo', 'existencia minima', 'min'] },
    { k: 'categoria', t: 'Categoría', alias: ['categoria', 'categoría', 'familia', 'grupo', 'departamento'] },
    { k: 'codigo', t: 'Código de barras', alias: ['codigo', 'codigo de barras', 'código', 'código de barras', 'sku', 'barras', 'ean', 'referencia'] },
    { k: 'tipo', t: 'Tipo (producto o servicio)', alias: ['tipo'] },
    // exacto: "Unidades" (que muchos usan para la existencia) NO se toma como unidad de medida
    { k: 'unidad', t: 'Unidad (unidad, libra, kilo, litro, metro…)', exacto: true, alias: ['unidad', 'unidad de medida', 'unidad medida', 'medida', 'um', 'u m', 'unidad de venta', 'unidad unidad libra kilo litro metro'] },
  ];
  // Palabras comunes que no están tal cual en el catálogo
  const SINON = { kilo: 'kilogramo', kilos: 'kilogramo', kgs: 'kilogramo', lbs: 'libra', libras: 'libra', und: 'unidad', unid: 'unidad', unidades: 'unidad', pieza: 'unidad', piezas: 'unidad', pza: 'unidad', pzas: 'unidad', cu: 'unidad',
    lt: 'litro', lts: 'litro', ltr: 'litro', mt: 'metro', mts: 'metro', gr: 'gramo', grs: 'gramo', gramos: 'gramo', galon: 'galon', gl: 'galon', onzas: 'onza', doc: 'docena', qq: 'quintal' };
  // Texto de la columna Unidad -> unidad del catálogo. '' = no se escribió; null = no se reconoce
  function unidadDeTexto(v) {
    const t = norm(v); if (!t) return '';
    const U = window.N360Unidades; if (!U) return null;
    const u = U.porCodigo(SINON[t.replace(/ /g, '')] || t) || U.porTexto(t) || U.porTexto(String(v).trim());
    return u && u.sistema !== false ? u : null;
  }
  const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  function numero(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    let s = String(v).trim().replace(/[^\d.,-]/g, '');
    if (!s) return NaN;
    if (s.includes('.') && s.includes(',')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (s.includes(',')) s = /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
    const n = Number(s); return isFinite(n) ? n : NaN;
  }
  const texto = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

  async function plantilla() {
    await N.cargarScript(XLSX_URL); const X = window.XLSX;
    const azul = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1E40AF' } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } };
    const filas = [COLS.map(c => c.t + (c.req ? ' *' : '')), ['Arroz 1 lb', 20, 15, 100, 20, 'Granos', '7441001234567', 'producto'], ['Gaseosa 500 ml', 22, 16, 48, 12, 'Bebidas', '', 'producto'], ['Queso seco', 80, 60, 25.5, 5, 'Lácteos', '', 'producto', 'libra'], ['Recarga telefónica', 50, '', '', '', 'Servicios', '', 'servicio']];
    filas[1].push('unidad'); filas[2].push('unidad'); filas[4].push('');
    const ws = X.utils.aoa_to_sheet(filas);
    COLS.forEach((c, i) => { const a = X.utils.encode_cell({ r: 0, c: i }); ws[a].s = azul; });
    ws['!cols'] = [{ wch: 30 }, { wch: 15 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 18 }, { wch: 22 }, { wch: 26 }];
    ws['!rows'] = [{ hpt: 30 }];
    const ins = X.utils.aoa_to_sheet([['Cómo llenar la plantilla'], [''], ['• Una fila por producto. Solo "Nombre" y "Precio de venta" son obligatorios.'], ['• Escribe los números sin letras (ej.: 20 o 20.50).'], ['• "Unidad": unidad, libra, kilo, gramo, onza, litro, galón, metro, yarda, vara, docena, caja, saco… Vacío = por unidad. Si es por libra, el precio, el costo y la existencia van en libras (ej.: 25.5).'], ['• "Existencia" es cuántos tienes hoy. Si el producto ya existe en el sistema, su existencia NO se cambia.'], ['• Si un producto ya existe (mismo código o mismo nombre), se actualiza su precio, costo, categoría, mínimo y unidad.'], ['• "Tipo": escribe "servicio" para cosas sin inventario (recargas, reparaciones). Vacío = producto.'], ['• Puedes borrar las filas de ejemplo.']]);
    ins['A1'].s = { font: { bold: true, sz: 14 } }; ins['!cols'] = [{ wch: 100 }];
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Productos'); X.utils.book_append_sheet(wb, ins, 'Instrucciones');
    X.writeFile(wb, 'Plantilla productos Negocio360.xlsx');
  }

  async function leerArchivo(f) {
    if (f.size > 15 * 1024 * 1024) throw new Error('El archivo es muy grande (máximo 15 MB).');
    if (!/\.(xlsx|xls|csv|ods)$/i.test(f.name)) throw new Error('Elige un archivo de Excel (.xlsx, .xls) o .csv.');
    await N.cargarScript(XLSX_URL); const X = window.XLSX;
    const buf = await f.arrayBuffer();
    const wb = X.read(buf, { type: 'array', cellDates: false, raw: false, codepage: 65001 });
    const ws = wb.Sheets[wb.SheetNames.find(n => norm(n) === 'productos') || wb.SheetNames[0]];
    const aoa = X.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
    // fila de títulos: la primera (de las 10 primeras) que tenga "nombre"/"producto" y "precio"
    let hi = aoa.slice(0, 10).findIndex(r => r.some(c => COLS[0].alias.includes(norm(c))) && r.some(c => COLS[1].alias.includes(norm(c)) || norm(c).startsWith('precio')));
    if (hi < 0) throw new Error('No encontré los títulos "Nombre" y "Precio" en el archivo. Usa la plantilla.');
    const cab = aoa[hi].map(c => norm(String(c).replace('*', '')));
    const pos = {};
    COLS.forEach(c => { let i = cab.findIndex(h => c.alias.includes(h)); if (i < 0 && !c.exacto) i = cab.findIndex(h => c.alias.some(a => h.startsWith(a))); if (i >= 0 && !Object.values(pos).includes(i)) pos[c.k] = i; });
    return aoa.slice(hi + 1).map((r, i) => ({ fila: hi + i + 2, r, pos })).filter(x => x.r.some(c => String(c).trim() !== ''));
  }

  function analizar(filas, existentes, actualizar) {
    const porCod = new Map(), porNom = new Map();
    existentes.forEach(p => { if (p.codigo_barras) porCod.set(p.codigo_barras.trim().toLowerCase(), p); if (p.sku) porCod.set(p.sku.trim().toLowerCase(), p); porNom.set(p.nombre.trim().toLowerCase(), p); });
    const vistosCod = new Set(), vistosNom = new Set();
    return filas.map(({ fila, r, pos }) => {
      const g = k => pos[k] != null ? r[pos[k]] : '';
      const o = { fila, nombre: texto(g('nombre'), 120), precio: numero(g('precio')), costo: numero(g('costo')), stock: numero(g('stock')), minimo: numero(g('minimo')),
        categoria: texto(g('categoria'), 60) || null, codigo: texto(g('codigo'), 60) || null, tipo: /servic/i.test(String(g('tipo'))) ? 'servicio' : 'producto', errores: [] };
      o.unidad = o.tipo === 'servicio' ? '' : unidadDeTexto(g('unidad'));
      if (o.unidad === null) { o.errores.push(`Unidad "${texto(g('unidad'), 20)}" no reconocida`); o.unidad = ''; }
      const fr = o.unidad && o.unidad.codigo !== 'unidad';
      ['stock', 'minimo'].forEach(k => { if (o[k] != null && isFinite(o[k])) o[k] = fr ? Math.round(o[k] * 1000) / 1000 : r2(o[k]); });
      if (typeof g('codigo') === 'number') o.codigo = String(Math.round(g('codigo')));   // códigos largos que Excel guarda como número
      if (!o.nombre) o.errores.push('Falta el nombre');
      if (o.precio == null) o.errores.push('Falta el precio');
      else if (!(o.precio >= 0)) o.errores.push('Precio no válido');
      ['costo', 'stock', 'minimo'].forEach(k => { if (o[k] != null && !(o[k] >= 0)) o.errores.push((k === 'stock' ? 'Existencia' : k === 'minimo' ? 'Mínimo' : 'Costo') + ' no válido'); });
      if (o.precio > 100000000) o.errores.push('Precio demasiado alto');
      const kc = o.codigo ? o.codigo.toLowerCase() : null, kn = o.nombre.toLowerCase();
      if (!o.errores.length) {
        if ((kc && vistosCod.has(kc)) || vistosNom.has(kn)) o.errores.push('Repetido en el archivo');
        if (kc) vistosCod.add(kc); vistosNom.add(kn);
      }
      const ex = (kc && porCod.get(kc)) || porNom.get(kn) || null;
      o.existente = ex; o.accion = o.errores.length ? 'error' : ex ? (actualizar ? 'actualizar' : 'saltar') : 'nuevo';
      if (o.accion === 'nuevo') o.id = uuid();
      return o;
    });
  }

  function importar(despues) {
    let filas = null, res = null, actualizar = true;
    const m = modal({
      titulo: 'Importar productos desde Excel', ancho: true,
      html: `<div class="imp-pasos"><div><i>1</i><span>Descarga la plantilla y llénala (o usa tu propio Excel).</span></div><div><i>2</i><span>Súbela aquí y revisa la vista previa.</span></div><div><i>3</i><span>Toca "Importar". ¡Listo!</span></div></div>
        <div class="grid g2" style="margin:12px 0"><button class="btn btn-sec" type="button" id="im-plant">⬇ Descargar plantilla</button>
          <label class="btn btn-pri">📂 Elegir archivo<input type="file" id="im-file" accept=".xlsx,.xls,.csv,.ods" hidden></label></div>
        <label class="interruptor"><span>Actualizar los productos que ya existen<small>Cambia precio, costo, categoría, mínimo y unidad. La existencia no se toca.</small></span><span class="sw"><input type="checkbox" id="im-act" checked><i></i></span></label>
        <div id="im-prev"></div><div class="err" id="im-err"></div>`,
      pie: `<button class="btn btn-sec" type="button" data-cerrar>Cerrar</button><button class="btn btn-ok" type="button" id="im-ok" disabled>Importar</button>`,
    });
    m.q('#im-plant').onclick = () => conBoton(m.q('#im-plant'), () => plantilla().catch(e => toast(msgError(e), 'mal')), 'Preparando…');
    let existentes = null;
    const pintar = () => {
      if (!filas) return;
      res = analizar(filas, existentes, actualizar);
      const n = k => res.filter(x => x.accion === k).length;
      m.q('#im-prev').innerHTML = `<div class="grid g4" style="margin:12px 0"><div class="kpi"><small>Filas</small><b class="num">${res.length}</b></div><div class="kpi"><small>Nuevos</small><b class="num" style="color:var(--ok)">${n('nuevo')}</b></div>
          <div class="kpi"><small>${actualizar ? 'Se actualizan' : 'Ya existen (se saltan)'}</small><b class="num">${n('actualizar') + n('saltar')}</b></div><div class="kpi"><small>Con error</small><b class="num" style="color:${n('error') ? 'var(--mal)' : 'inherit'}">${n('error')}</b></div></div>
        ${n('error') ? '<div class="b-banda av">Las filas con error no se importan. Corrígelas en tu Excel y vuelve a subirlo, o importa las demás.</div>' : ''}
        <div style="overflow:auto;max-height:340px;border:1px solid var(--borde);border-radius:12px"><table class="tabla"><thead><tr><th>Fila</th><th>Producto</th><th class="der">Precio</th><th class="der">Costo</th><th class="der">Existencia</th><th>Qué pasará</th></tr></thead><tbody>
          ${res.slice(0, 300).map(x => `<tr><td>${x.fila}</td><td><b>${esc(x.nombre || '—')}</b>${x.codigo ? `<br><small style="color:var(--tx3)">${esc(x.codigo)}</small>` : ''}</td><td class="der num">${x.precio >= 0 ? dinero(x.precio) : '—'}</td><td class="der num">${x.costo >= 0 ? dinero(x.costo) : '—'}</td><td class="der num">${x.tipo === 'servicio' ? 'servicio' : x.stock >= 0 ? cant(x.stock) + (x.unidad && x.unidad.codigo !== 'unidad' ? ' ' + esc(x.unidad.abreviatura) : '') : '0'}</td>
            <td>${x.accion === 'nuevo' ? '<span class="pill ok">Nuevo</span>' : x.accion === 'actualizar' ? '<span class="pill">Actualizar</span>' : x.accion === 'saltar' ? '<span class="pill">Ya existe</span>' : `<span class="pill mal">${esc(x.errores.join(', '))}</span>`}</td></tr>`).join('')}
        </tbody></table></div>${res.length > 300 ? `<small style="color:var(--tx3)">Se muestran 300 de ${res.length} filas.</small>` : ''}`;
      const ok = m.q('#im-ok'), total = n('nuevo') + n('actualizar');
      ok.disabled = !total; ok.textContent = total ? `Importar ${total} producto${total === 1 ? '' : 's'}` : 'Importar';
    };
    m.q('#im-act').onchange = () => { actualizar = m.q('#im-act').checked; pintar(); };
    m.q('#im-file').onchange = async e => {
      const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
      m.q('#im-err').textContent = ''; m.q('#im-prev').innerHTML = '<div class="giro" style="margin:20px auto"></div>';
      try {
        existentes = await leerTodo(() => sb.from('productos').select('id, nombre, codigo_barras, sku, tipo, activo, unidad_codigo').eq('auth_user_id', B.uid).eq('activo', true).order('id'));
        filas = await leerArchivo(f);
        if (!filas.length) throw new Error('El archivo no tiene productos.');
        if (filas.length > MAX) throw new Error(`El archivo tiene ${filas.length} filas. Máximo ${MAX} por vez: divídelo en partes.`);
        pintar();
      } catch (err) { filas = null; m.q('#im-prev').innerHTML = ''; m.q('#im-err').textContent = msgError(err); m.q('#im-ok').disabled = true; }
    };
    m.q('#im-ok').onclick = () => conBoton(m.q('#im-ok'), async () => {
      if (!res) return;
      if (!B.online) { m.q('#im-err').textContent = 'Sin internet. Espera a que vuelva.'; return; }
      const nuevos = res.filter(x => x.accion === 'nuevo' && !x.hecho), act = res.filter(x => x.accion === 'actualizar' && !x.hecho);
      const total = nuevos.length + act.length; let hechos = 0, fallas = [];
      m.q('#im-prev').insertAdjacentHTML('afterbegin', '<div class="barra-av"><i id="im-bar"></i></div><div id="im-txt" style="font-size:13px;color:var(--tx2);margin:6px 0 10px"></div>');
      const avance = () => { const pct = total ? Math.round(hechos / total * 100) : 100; m.q('#im-bar').style.width = pct + '%'; m.q('#im-txt').textContent = `Importando… ${hechos} de ${total}`; };
      avance();
      for (let i = 0; i < nuevos.length; i += 200) {
        const lote = nuevos.slice(i, i + 200);
        const filasIns = lote.map(x => ({ id: x.id, auth_user_id: B.uid, nombre: x.nombre, precio: r2(x.precio), costo: r2(x.costo || 0), stock_actual: x.tipo === 'servicio' ? 0 : (x.stock || 0),
          stock_minimo: x.minimo || 0, categoria: x.categoria, codigo_barras: x.codigo, tipo: x.tipo, activo: true, tipo_precio: 'fijo',
          // misma forma que el sistema Clásico; "por unidad" deja las columnas como siempre (vacías)
          ...(x.unidad && x.unidad.codigo !== 'unidad' ? { unidad_codigo: x.unidad.codigo, unidad_medida: x.unidad.nombre.toLowerCase(), permite_fraccion: !!x.unidad.fraccionable } : { unidad_codigo: null, unidad_medida: null, permite_fraccion: null }) }));
        let ok = false;
        for (let intento = 0; intento < 4 && !ok; intento++) {
          if (intento) await new Promise(r => setTimeout(r, 1200 * intento));
          const { error } = await sb.from('productos').upsert(filasIns, { onConflict: 'id', ignoreDuplicates: true });
          if (!error) ok = true; else if (!N.esErrorRed(error)) { fallas.push(`Filas ${lote[0].fila}–${lote[lote.length - 1].fila}: ${msgError(error)}`); break; }
        }
        if (ok) lote.forEach(x => { x.hecho = true; }); else if (!fallas.length) fallas.push('Se cortó el internet. Vuelve a tocar "Importar": lo que ya entró no se duplica.');
        hechos += lote.length; avance();
        if (!ok) break;
      }
      for (let i = 0; i < act.length && !fallas.length; i += 5) {
        await Promise.all(act.slice(i, i + 5).map(async x => {
          const cambios = { precio: r2(x.precio) };
          if (x.costo != null) cambios.costo = r2(x.costo);
          if (x.minimo != null) cambios.stock_minimo = x.minimo;
          // Unidad: solo si la fila la trae y es distinta de la que ya tiene
          if (x.unidad && x.existente.tipo === 'producto' && x.unidad.codigo !== (x.existente.unidad_codigo || 'unidad')) Object.assign(cambios, { unidad_codigo: x.unidad.codigo, unidad_medida: x.unidad.nombre.toLowerCase(), permite_fraccion: !!x.unidad.fraccionable });
          if (x.categoria) cambios.categoria = x.categoria;
          if (x.codigo && !x.existente.codigo_barras) cambios.codigo_barras = x.codigo;
          const { error } = await sb.from('productos').update(cambios).eq('id', x.existente.id).eq('auth_user_id', B.uid);
          if (error) fallas.push(`Fila ${x.fila} (${x.nombre}): ${msgError(error)}`); else x.hecho = true;
        }));
        hechos = nuevos.filter(x => x.hecho).length + act.filter(x => x.hecho).length; avance();
      }
      const listos = res.filter(x => x.hecho).length;
      m.q('#im-txt').textContent = fallas.length ? `Se importaron ${listos} de ${total}.` : `¡Listo! Se importaron ${listos} productos.`;
      if (fallas.length) m.q('#im-err').innerHTML = fallas.slice(0, 5).map(esc).join('<br>');
      else { toast(`✅ ${listos} productos importados`, 'ok', 5000); m.cerrar(); }
      if (listos && despues) despues();
    }, 'Importando…');
  }

  window.BImportar = { importar, plantilla, _analizar: analizar, _numero: numero };
})();
