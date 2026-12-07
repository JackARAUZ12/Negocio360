/* =====================================================
   RESTAURANTE-QR.JS — NEGOCIO360
   Módulo para configurar los pedidos por QR en la mesa:
   encender/apagar, menú público, QR por mesa.
   Solo escribe en tablas nuevas (restaurante_qr_*) y en el código QR de cada mesa.
===================================================== */
const SUPABASE_URL = 'https://zvlincmqmmoclqhykejv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const Q = { userId: null, cfg: { activo: false, mensaje: '', max_unidades: 40, vence_min: 20 }, productos: [], elegidos: new Set(), mesas: [], moneda: 'C$' };
const $ = id => document.getElementById(id);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(msg, err) { const t = $('toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block'; clearTimeout(toast._t); toast._t = setTimeout(() => { t.style.display = 'none'; }, 3500); }
function dinero(n) { return Number(n || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

function urlMesa(token) {
  const base = location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, '');
  return base + 'menu-qr.html?m=' + encodeURIComponent(token);
}

async function init() {
  try {
    const { data: { user }, error } = await sb.auth.getUser();
    if (error || !user) { location.href = 'login.html'; return; }
    Q.userId = user.id;
    const { data: emp } = await sb.from('configuracion_empresa').select('usa_modulo_restaurante, moneda').eq('auth_user_id', user.id).maybeSingle();
    if (!emp || emp.usa_modulo_restaurante !== true) { location.href = 'dashboard.html'; return; }
    Q.moneda = emp.moneda || 'C$';
    await Promise.all([cargarConfig(), cargarProductos(), cargarMenu()]);
    pintarEstado(); pintarLista();
    await cargarMesas();
  } catch (e) { console.error('init restaurante-qr:', e); toast('No se pudo cargar. Recarga la página.', true); }
}

async function cargarConfig() {
  const { data } = await sb.from('restaurante_qr_config').select('*').eq('auth_user_id', Q.userId).maybeSingle();
  if (data) Q.cfg = { activo: !!data.activo, mensaje: data.mensaje || '', max_unidades: data.max_unidades, vence_min: data.vence_min };
  $('cfg-msg').value = Q.cfg.mensaje; $('cfg-max').value = Q.cfg.max_unidades; $('cfg-vence').value = Q.cfg.vence_min;
}
async function cargarProductos() {
  const { data, error } = await sb.from('productos').select('id,nombre,categoria,precio,tipo')
    .eq('auth_user_id', Q.userId).eq('activo', true).eq('es_materia_prima', false).in('tipo', ['producto', 'servicio']).gt('precio', 0).order('nombre').limit(3000);
  if (error) throw error;
  Q.productos = data || [];
}
async function cargarMenu() {
  const { data } = await sb.from('restaurante_qr_menu').select('producto_id').eq('auth_user_id', Q.userId).limit(5000);
  Q.elegidos = new Set((data || []).map(r => r.producto_id));
}
async function cargarMesas() {
  const { data, error } = await sb.rpc('restaurante_qr_mesas');
  if (error) { toast('No se pudieron cargar las mesas', true); return; }
  Q.mesas = data || [];
  pintarQrs();
}

function pintarEstado() {
  const on = Q.cfg.activo;
  $('sw').className = 'interruptor ' + (on ? 'on' : 'off');
  $('sw-t').textContent = on ? 'Encendido' : 'Apagado';
  $('sw-s').textContent = on ? 'Los clientes pueden pedir escaneando el QR de su mesa.' : 'Los clientes no pueden pedir por QR.';
  $('sw-b').textContent = on ? 'Apagar' : 'Encender';
  $('sw-b').className = on ? '' : 'pri';
}

async function guardarConfig(activo) {
  const max = Math.max(1, Math.min(200, parseInt($('cfg-max').value, 10) || 40));
  const vence = Math.max(5, Math.min(180, parseInt($('cfg-vence').value, 10) || 20));
  const fila = { auth_user_id: Q.userId, activo, mensaje: $('cfg-msg').value.trim().slice(0, 200) || null, max_unidades: max, vence_min: vence, updated_at: new Date().toISOString() };
  const { error } = await sb.from('restaurante_qr_config').upsert(fila, { onConflict: 'auth_user_id' });
  if (error) { toast('No se pudo guardar', true); return false; }
  Q.cfg = { activo, mensaje: fila.mensaje || '', max_unidades: max, vence_min: vence };
  pintarEstado(); return true;
}

function pintarLista() {
  const q = $('buscar').value.trim().toLowerCase();
  const cats = {};
  Q.productos.forEach(p => {
    if (q && !(p.nombre || '').toLowerCase().includes(q) && !(p.categoria || '').toLowerCase().includes(q)) return;
    const c = (p.categoria || '').trim() || 'Otros';
    (cats[c] = cats[c] || []).push(p);
  });
  const nombres = Object.keys(cats).sort((a, b) => a.localeCompare(b, 'es'));
  if (!nombres.length) { $('lista').innerHTML = '<div class="vacio">' + (Q.productos.length ? 'Nada coincide con la búsqueda.' : 'Aún no tienes platillos con precio. Créalos en Productos/Servicios.') + '</div>'; }
  else $('lista').innerHTML = nombres.map(c => `<div class="cat"><span>${esc(c)}</span><button data-cat="${esc(c)}">Marcar categoría</button></div>` +
    cats[c].map(p => `<label class="prod"><input type="checkbox" data-id="${p.id}" ${Q.elegidos.has(p.id) ? 'checked' : ''} /><span class="nom">${esc(p.nombre)}</span><span class="pre">${esc(Q.moneda)} ${dinero(p.precio)}</span></label>`).join('')).join('');
  $('contador').textContent = Q.elegidos.size + ' en el menú';
}

function pintarQrs() {
  const cont = $('qrs');
  if (!Q.mesas.length) { cont.innerHTML = '<div class="vacio">Primero crea tus mesas en «Mesas».</div>'; return; }
  cont.innerHTML = Q.mesas.map(m => `<div class="qr" data-mesa="${m.id}"><div class="img" data-token="${esc(m.token)}"></div><div class="mesa">Mesa ${esc(m.numero)}</div><div class="zona">${esc(m.zona || '')}</div>
    <div class="acc no-print"><button data-copiar="${m.id}">Copiar enlace</button><button data-cambiar="${m.id}" class="mal">Cambiar</button></div></div>`).join('');
  cont.querySelectorAll('.img').forEach(el => {
    try { const qr = qrcode(0, 'M'); qr.addData(urlMesa(el.dataset.token)); qr.make(); el.innerHTML = '<img alt="QR de la mesa" style="image-rendering:pixelated" src="' + qr.createDataURL(6, 2) + '">'; } catch (e) { el.textContent = 'QR no disponible'; }
  });
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'sw-b') {
    const nuevo = !Q.cfg.activo;
    if (nuevo && !Q.elegidos.size) { toast('Primero elige qué platillos mostrar en el menú (paso 2) y guarda.', true); return; }
    b.disabled = true; if (await guardarConfig(nuevo)) toast(nuevo ? 'Pedidos por QR encendidos' : 'Pedidos por QR apagados'); b.disabled = false;
  } else if (b.id === 'cfg-guardar') { b.disabled = true; if (await guardarConfig(Q.cfg.activo)) toast('Ajustes guardados'); b.disabled = false; }
  else if (b.id === 'sel-todo') { Q.productos.forEach(p => { const q = $('buscar').value.trim().toLowerCase(); if (!q || (p.nombre || '').toLowerCase().includes(q)) Q.elegidos.add(p.id); }); pintarLista(); }
  else if (b.id === 'sel-nada') { Q.elegidos.clear(); pintarLista(); }
  else if (b.dataset.cat !== undefined) { Q.productos.filter(p => ((p.categoria || '').trim() || 'Otros') === b.dataset.cat).forEach(p => Q.elegidos.add(p.id)); pintarLista(); }
  else if (b.id === 'menu-guardar') {
    b.disabled = true;
    const { data, error } = await sb.rpc('restaurante_qr_menu_guardar', { p_ids: [...Q.elegidos] });
    b.disabled = false;
    if (error || !data || !data.ok) { toast('No se pudo guardar el menú', true); return; }
    toast('Menú guardado: ' + data.total + ' platillos');
  }
  else if (b.id === 'imprimir') window.print();
  else if (b.dataset.copiar) {
    const m = Q.mesas.find(x => x.id === b.dataset.copiar); if (!m) return;
    try { await navigator.clipboard.writeText(urlMesa(m.token)); toast('Enlace copiado'); } catch (_) { prompt('Copia este enlace:', urlMesa(m.token)); }
  } else if (b.dataset.cambiar) {
    if (!confirm('Se creará un QR nuevo para esta mesa y el QR impreso actual dejará de funcionar. ¿Continuar?')) return;
    const { data, error } = await sb.rpc('restaurante_qr_regenerar', { p_mesa_id: b.dataset.cambiar });
    if (error || !data || !data.ok) { toast('No se pudo cambiar el QR', true); return; }
    await cargarMesas(); toast('QR nuevo listo: imprímelo y reemplaza el anterior');
  }
});
document.addEventListener('change', e => { const c = e.target; if (c.matches && c.matches('input[data-id]')) { c.checked ? Q.elegidos.add(c.dataset.id) : Q.elegidos.delete(c.dataset.id); $('contador').textContent = Q.elegidos.size + ' en el menú'; } });
document.addEventListener('input', e => { if (e.target.id === 'buscar') pintarLista(); });
document.addEventListener('DOMContentLoaded', init);
