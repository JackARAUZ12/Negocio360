/* ============================================================
   ATENDIDO-POR.JS — NEGOCIO360 · "¿Quién atendió?" en los comprobantes
   Solo actúa si el negocio activó "Mostrar quién atendió en el comprobante"
   (Configuración → Comprobantes). Apagado: no dibuja nada, no guarda nada
   y los comprobantes salen exactamente igual que siempre.
   El dato es solo un NOMBRE para el comprobante: no cambia montos, Caja ni inventario.
   Lista: los usuarios (perfiles) del negocio y, si usan Vendedores, también los vendedores.
   Siempre se puede elegir, aunque todos usen el mismo usuario para entrar.
   ============================================================ */
(function () {
  'use strict';
  if (window.N360Atendido) return;
  const KEY = 'n360_atendido_ultimo';
  const A = { activo: false, cargado: false, usaVend: false, usuarios: [], vendedores: [], promesa: null };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const limpio = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 80);

  function yo() {
    try { const p = JSON.parse(sessionStorage.getItem('n360_perfil_activo') || 'null'); if (p && p.nombre) return limpio(p.nombre); } catch (_) {}
    return '';
  }
  async function cargar(client, uid) {
    if (A.cargado) return A;
    if (A.promesa) return A.promesa;
    A.promesa = (async () => {
      try {
        if (!client || !uid) return A;
        const { data: cfg } = await client.from('configuracion_empresa').select('comprobante_atendido,usa_vendedores').eq('auth_user_id', uid).maybeSingle();
        A.activo = cfg?.comprobante_atendido === true; A.usaVend = cfg?.usa_vendedores === true;
        if (!A.activo) return A;
        const [pf, vd] = await Promise.all([
          client.rpc('listar_perfiles_del_grupo_v2').then(r => r, () => ({ data: [] })),
          A.usaVend ? client.from('vendedores').select('id,nombre').eq('auth_user_id', uid).eq('activo', true).order('nombre').then(r => r, () => ({ data: [] })) : Promise.resolve({ data: [] }),
        ]);
        const vistos = new Set();
        A.usuarios = [];
        [yo(), ...((pf && pf.data) || []).map(p => limpio(p.nombre))].forEach(n => { if (n && !vistos.has(n.toLowerCase())) { vistos.add(n.toLowerCase()); A.usuarios.push(n); } });
        if (!A.usuarios.length) A.usuarios.push('Admin');
        A.vendedores = ((vd && vd.data) || []).map(v => ({ id: v.id, nombre: limpio(v.nombre) })).filter(v => v.nombre);
      } catch (e) { console.warn('atendido-por:', e); A.activo = false; }
      finally { A.cargado = true; }
      return A;
    })();
    return A.promesa;
  }
  function ultimo() { try { return sessionStorage.getItem(KEY) || ''; } catch (_) { return ''; } }
  // Valor del <select>: "u:<nombre>" para un usuario, "v:<id>" para un vendedor.
  function valorPorDefecto() {
    const u = ultimo();
    if (u && (A.usuarios.some(n => 'u:' + n === u) || A.vendedores.some(v => 'v:' + v.id === u))) return u;
    const y = yo(); return 'u:' + (A.usuarios.find(n => n === y) || A.usuarios[0] || '');
  }
  function opciones(sel) {
    const s = sel || valorPorDefecto();
    const o = (val, txt) => `<option value="${esc(val)}"${val === s ? ' selected' : ''}>${esc(txt)}</option>`;
    let h = `<optgroup label="Usuarios">${A.usuarios.map(n => o('u:' + n, n)).join('')}</optgroup>`;
    if (A.vendedores.length) h += `<optgroup label="Vendedores">${A.vendedores.map(v => o('v:' + v.id, v.nombre)).join('')}</optgroup>`;
    return h;
  }
  // Bloque listo para poner en un formulario de cobro. clase/estilo opcionales para que combine con cada módulo.
  function bloque(id, op = {}) {
    if (!A.activo) return '';
    return `<div class="${op.clase || 'form-group'} n360-atendido" style="${op.estilo || 'margin-top:12px'}">
      <label for="${id}" style="font-weight:700">🧾 ¿Quién atendió? <span style="font-weight:400;opacity:.7">(sale en el comprobante)</span></label>
      <select id="${id}" class="${op.claseSelect || 'form-input'}" style="max-width:320px" onchange="N360Atendido._recordar(this.value)">${opciones(op.valor)}</select>
    </div>`;
  }
  function _recordar(v) { try { if (v) sessionStorage.setItem(KEY, v); } catch (_) {} }
  // Lee lo elegido: { nombre, vendedor_id }. Apagado o sin selector: {}.
  function leer(idOValor) {
    if (!A.activo) return {};
    let v = idOValor;
    const el = typeof idOValor === 'string' && !/^[uv]:/.test(idOValor) ? document.getElementById(idOValor) : null;
    if (el) v = el.value; else if (!/^[uv]:/.test(String(v || ''))) v = valorPorDefecto();
    if (String(v).startsWith('v:')) { const x = A.vendedores.find(y => 'v:' + y.id === v); return x ? { nombre: x.nombre, vendedor_id: x.id, valor: v } : {}; }
    const n = limpio(String(v).slice(2)); return n ? { nombre: n, valor: v } : {};
  }
  // Línea para el comprobante (HTML). Vacía si está apagado o no hay nombre.
  function linea(nombre, estilo) {
    const n = limpio(nombre); if (!A.activo || !n) return '';
    return `<div class="n360-atendido-linea" style="${estilo || ''}">Atendido por: ${esc(n)}</div>`;
  }
  function texto(nombre) { const n = limpio(nombre); return A.activo && n ? 'Atendido por: ' + n : ''; }
  window.N360Atendido = { cargar, bloque, leer, linea, texto, opciones, valorPorDefecto, activo: () => A.activo, estado: () => ({ ...A }), _recordar };
})();
