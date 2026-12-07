/* MENU-QR.JS — NEGOCIO360. Menú público de una mesa (sin sesión). Solo usa 3 funciones públicas:
   restaurante_qr_menu / restaurante_qr_pedir / restaurante_qr_estado. El precio y el nombre los pone el servidor. */
const SUPABASE_URL = 'https://zvlincmqmmoclqhykejv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_RY59EmL8V2zRkOQg7RUJAw_dw6yr69t';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TOKEN = new URLSearchParams(location.search).get('m') || '';
const M = { data: null, cant: {}, ref: null, timer: null, enviando: false };

const MOTIVOS = {
  qr: ['🔗', 'Este QR no es válido', 'Pide al mesero que te ayude o escanea de nuevo el QR de tu mesa.'],
  pausado: ['⏸️', 'Los pedidos por QR están pausados', 'Llama al mesero y con gusto te atiende.'],
  mesa: ['🪑', 'Esta mesa no está disponible', 'Llama al mesero para que te ayude.']
};
function moneda(n) { const s = (M.data && M.data.moneda) || 'C$'; return (s === 'NIO' ? 'C$' : s) + ' ' + Number(n || 0).toLocaleString('es-NI', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function vista(id) { ['v-carga', 'v-error', 'v-menu', 'v-seg'].forEach(v => $(v).classList.toggle('oculto', v !== id)); }
function error(motivo) { const m = MOTIVOS[motivo] || MOTIVOS.qr; $('e-ico').textContent = m[0]; $('e-t').textContent = m[1]; $('e-p').textContent = m[2]; vista('v-error'); }
function nuevaRef() { try { return 'q' + crypto.randomUUID().replace(/-/g, ''); } catch (_) { return 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); } }
function guardarRef(r) { try { localStorage.setItem('n360qr_' + TOKEN, JSON.stringify({ ref: r, t: Date.now() })); } catch (_) {} }
function leerRef() { try { const o = JSON.parse(localStorage.getItem('n360qr_' + TOKEN) || 'null'); return o && Date.now() - o.t < 6 * 3600e3 ? o.ref : null; } catch (_) { return null; } }
function borrarRef() { try { localStorage.removeItem('n360qr_' + TOKEN); } catch (_) {} }

async function iniciar() {
  if (!TOKEN) return error('qr');
  try {
    const { data, error: e } = await sb.rpc('restaurante_qr_menu', { p_token: TOKEN });
    if (e || !data) throw e || new Error('sin datos');
    if (!data.ok) return error(data.motivo);
    M.data = data;
    $('neg').textContent = data.negocio || 'Menú';
    $('mesa').textContent = 'Mesa ' + data.mesa;
    if (data.logo) { $('logo').src = data.logo; $('logo').classList.remove('oculto'); }
    if (data.mensaje) { $('aviso-msg').textContent = data.mensaje; $('aviso-msg').classList.remove('oculto'); }
    pintar(); vista('v-menu');
    const r = leerRef(); if (r) { M.ref = r; seguir(); }
  } catch (e) { console.error(e); $('e-ico').textContent = '📶'; $('e-t').textContent = 'No pudimos cargar el menú'; $('e-p').textContent = 'Revisa tu internet y vuelve a escanear.'; vista('v-error'); }
}

function pintar() {
  const cats = {};
  (M.data.productos || []).forEach(p => (cats[p.categoria] = cats[p.categoria] || []).push(p));
  $('lista').innerHTML = Object.keys(cats).map(c => `<div class="cat">${esc(c)}</div>` + cats[c].map(p => `<div class="prod">${p.imagen ? `<img src="${esc(p.imagen)}" alt="" loading="lazy">` : ''}
    <div class="inf"><div class="n">${esc(p.nombre)}</div>${p.descripcion ? `<div class="d">${esc(p.descripcion)}</div>` : ''}<div class="p">${moneda(p.precio)}</div></div>
    <div class="cant" data-id="${p.id}"></div></div>`).join('')).join('') || '<div class="centro"><p>Aún no hay platillos disponibles.</p></div>';
  (M.data.productos || []).forEach(p => pintarCant(p.id));
  resumen();
}
function pintarCant(id) {
  const el = document.querySelector('.cant[data-id="' + id + '"]'); if (!el) return;
  const n = M.cant[id] || 0;
  el.innerHTML = n ? `<button data-menos="${id}" aria-label="Quitar">−</button><span>${n}</span><button class="mas" data-mas="${id}" aria-label="Agregar">+</button>` : `<button class="mas" data-mas="${id}" aria-label="Agregar">+</button>`;
}
function totales() { let u = 0, t = 0; (M.data.productos || []).forEach(p => { const n = M.cant[p.id] || 0; u += n; t += n * Number(p.precio); }); return { u, t }; }
function resumen() { const { u, t } = totales(); const b = $('ver-pedido'); b.disabled = !u; b.textContent = u ? `Ver mi pedido · ${u} · ${moneda(t)}` : 'Elige tus platillos'; }

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !M.data) return;
  const max = Number(M.data.max_unidades) || 40;
  if (b.dataset.mas) { if (totales().u >= max) { alert('Máximo ' + max + ' platillos por pedido.'); return; } M.cant[b.dataset.mas] = Math.min(30, (M.cant[b.dataset.mas] || 0) + 1); pintarCant(b.dataset.mas); resumen(); }
  else if (b.dataset.menos) { const n = (M.cant[b.dataset.menos] || 0) - 1; if (n <= 0) delete M.cant[b.dataset.menos]; else M.cant[b.dataset.menos] = n; pintarCant(b.dataset.menos); resumen(); }
  else if (b.id === 'ver-pedido') abrirHoja();
  else if (b.id === 'h-volver') $('hoja').classList.add('oculto');
  else if (b.id === 'h-enviar') enviar();
  else if (b.id === 's-otro') { clearInterval(M.timer); borrarRef(); M.ref = null; M.cant = {}; pintar(); vista('v-menu'); }
});

function abrirHoja() {
  const { t } = totales();
  $('h-lineas').innerHTML = (M.data.productos || []).filter(p => M.cant[p.id]).map(p => `<div class="lin"><span>${M.cant[p.id]} × ${esc(p.nombre)}</span><b>${moneda(M.cant[p.id] * p.precio)}</b></div>`).join('');
  $('h-total').textContent = moneda(t); $('h-err').classList.add('oculto'); $('hoja').classList.remove('oculto');
}
const TXT_ERR = { pendientes: 'Ya tienes pedidos esperando confirmación. Espera a que el mesero los atienda.', muchos: 'Se enviaron muchos pedidos seguidos. Llama al mesero.', cantidad: 'Hay demasiadas unidades en el pedido.', producto: 'Algún platillo ya no está disponible. Recarga el menú.', vacio: 'Elige al menos un platillo.', datos: 'No pudimos leer el pedido. Recarga la página.', qr: 'Este QR ya no es válido.', pausado: 'Los pedidos por QR están pausados.', mesa: 'Esta mesa no está disponible.' };

async function enviar() {
  if (M.enviando) return;
  const items = (M.data.productos || []).filter(p => M.cant[p.id]).map(p => ({ producto_id: p.id, cantidad: M.cant[p.id] }));
  if (!items.length) return;
  if (!M.ref) { M.ref = nuevaRef(); guardarRef(M.ref); }   // la misma ref en cada reintento: no se duplica el pedido
  M.enviando = true; $('h-enviar').disabled = true; $('h-enviar').textContent = 'Enviando…'; $('h-err').classList.add('oculto');
  try {
    const { data, error: e } = await sb.rpc('restaurante_qr_pedir', { p_token: TOKEN, p_cliente: $('h-nom').value, p_nota: $('h-nota').value, p_items: items, p_ref: M.ref });
    if (e || !data) throw e || new Error('sin respuesta');
    if (!data.ok) { borrarRef(); M.ref = null; $('h-err').textContent = TXT_ERR[data.motivo] || 'No se pudo enviar el pedido.'; $('h-err').classList.remove('oculto'); return; }
    $('hoja').classList.add('oculto'); M.cant = {}; seguir();
  } catch (err) { $('h-err').textContent = 'Sin conexión. Intenta de nuevo: no se duplicará tu pedido.'; $('h-err').classList.remove('oculto'); }
  finally { M.enviando = false; $('h-enviar').disabled = false; $('h-enviar').textContent = 'Enviar pedido'; }
}

const PASOS = ['Enviado', 'Confirmado por el mesero', 'En preparación', 'Listo'];
function pintarSeg(est, motivo) {
  const idx = { esperando: 0, preparando: 2, listo: 3 }[est];
  const fin = ['rechazado', 'vencido', 'cancelado', 'no_existe'].includes(est);
  $('s-ico').textContent = { esperando: '🕒', preparando: '👨‍🍳', listo: '✅', rechazado: '🙁', vencido: '⌛', cancelado: '🙁', no_existe: '🔎' }[est] || '🕒';
  $('s-t').textContent = { esperando: 'Esperando confirmación', preparando: 'Tu pedido se está preparando', listo: '¡Tu pedido está listo!', rechazado: 'No pudimos tomar tu pedido', vencido: 'Tu pedido no fue atendido', cancelado: 'Tu pedido fue cancelado', no_existe: 'No encontramos tu pedido' }[est] || '';
  $('s-p').textContent = { esperando: 'Un mesero lo revisará en un momento.', preparando: 'Ya llegó a la cocina.', listo: 'Te lo llevan a la mesa. El pago se hace al final con el mesero.', rechazado: motivo || 'Llama al mesero para que te ayude.', vencido: 'Pasó mucho tiempo sin respuesta. Llama al mesero o vuelve a pedir.', cancelado: 'Consulta con el mesero.', no_existe: 'Puedes volver a pedir.' }[est] || '';
  $('s-pasos').innerHTML = fin ? '' : PASOS.map((p, i) => `<div class="${i < idx ? 'hecho' : i === idx ? 'on' : ''}">${i < idx ? '✓ ' : ''}${p}</div>`).join('');
  $('s-otro').textContent = fin ? 'Volver al menú' : 'Pedir algo más';
}
async function consultar() {
  try {
    const { data } = await sb.rpc('restaurante_qr_estado', { p_token: TOKEN, p_ref: M.ref });
    if (!data) return;
    if (!data.ok) { clearInterval(M.timer); return error(data.motivo); }
    pintarSeg(data.estado, data.motivo);
    if (['rechazado', 'vencido', 'cancelado', 'no_existe'].includes(data.estado)) { clearInterval(M.timer); borrarRef(); }
  } catch (_) {}
}
function seguir() { vista('v-seg'); pintarSeg('esperando'); consultar(); clearInterval(M.timer); M.timer = setInterval(consultar, 5000); }

document.addEventListener('DOMContentLoaded', iniciar);
