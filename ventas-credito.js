/* ============================================================
   VENTAS › CRÉDITO (Fase 2 de "Créditos desde Ventas")
   ------------------------------------------------------------
   • Botón "💳 Nuevo crédito" arriba en Ventas.
   • Opción "💳 A crédito" al elegir cómo paga el cliente: pasa el
     cliente y los productos del carrito al crédito.
   Los dos abren, sin salir de Ventas, el MISMO formulario de Créditos
   (creditos.html, igual que ya lo hace Proformas). No hay un cálculo
   aparte: el crédito y su venta (con su número V- en orden) los crea
   la función de siempre de Créditos. Si el módulo de Créditos está
   apagado, nada de esto aparece.
   ============================================================ */
(function () {
  'use strict';
  if (window.N360CreditoVentas) return;
  const $ = id => document.getElementById(id);
  let abiertoDesdeCarrito = false;

  // ¿Está activo el módulo de Créditos? El botón de arriba es un enlace a creditos.html: el guardián de
  // módulos lo oculta solo si el módulo está apagado. Lo mismo se revisa en el menú lateral.
  function disponible() {
    if (window.self !== window.top) return false;   // Ventas incrustada (cobro de Transporte, Clínica…): ellos ligan su venta
    const b = $('btn-nuevo-credito');
    if (b && (b.classList.contains('mg-oculto-modulo') || b.style.display === 'none')) return false;
    const n = document.querySelector('#sidebar [onclick*="creditos.html"], #sidebar a[href^="creditos.html"]');
    if (n) { const it = n.closest('.nav-item') || n; if (it.classList.contains('mg-oculto-modulo') || it.style.display === 'none') return false; }
    return true;
  }

  function asegurarVentana() {
    if ($('vc-modal-credito')) return;
    const d = document.createElement('div');
    d.id = 'vc-modal-credito';
    d.style.cssText = 'display:none;position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.6);flex-direction:column';
    d.innerHTML = `
      <div style="flex-shrink:0;padding:10px 14px;background:var(--bg-surface,#fff);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <strong style="font-size:14px">💳 Nuevo crédito</strong>
        <button class="btn-secondary" type="button" onclick="N360CreditoVentas.cerrar()">✕ Cerrar sin crear el crédito</button>
      </div>
      <iframe id="vc-iframe-credito" title="Nuevo crédito" src="about:blank" style="flex:1;width:100%;border:none;background:var(--bg-app,#f5f5f7)"></iframe>`;
    document.body.appendChild(d);
  }
  function abrirVentana(url) {
    asegurarVentana();
    $('vc-iframe-credito').src = url;
    $('vc-modal-credito').style.display = 'flex';
  }
  function cerrar() {
    const m = $('vc-modal-credito'); if (m) m.style.display = 'none';
    const f = $('vc-iframe-credito'); if (f) f.src = 'about:blank';
    abiertoDesdeCarrito = false;
  }

  // Botón de arriba: crédito nuevo en blanco (se eligen cliente y productos en el formulario).
  function abrir() {
    abiertoDesdeCarrito = false;
    abrirVentana('creditos.html?desde=ventas');
  }

  // Opción "A crédito" al cobrar: pasa el cliente y los productos del carrito.
  function desdeCarrito() {
    const carrito = (typeof S !== 'undefined' && S.carrito) || [];
    if (!carrito.length) { showToast('Agrega al menos un producto', 'error'); return; }
    if (carrito.some(i => i.esPromocion)) { showToast('Para pasar la venta a crédito, quita las promociones del carrito.', 'warning'); return; }
    if (S.certificado) { showToast('Una venta con certificado de regalo no se puede pasar a crédito. Quita el certificado primero.', 'warning'); return; }
    if (S.descGeneral) { showToast('Para pasar la venta a crédito, quita el descuento general (en el crédito se ajusta el precio de cada producto).', 'warning'); return; }
    const items = carrito.map(i => {
      const cant = Number(i.cantidad) || 1;
      const desc = Number(i.descuento) || 0;
      const precio = desc > 0 ? Math.round(((Number(i.precio) || 0) * cant - desc) / cant * 100) / 100 : Number(i.precio) || 0;
      return { producto_id: i.id, nombre: i.nombre, tipo_item: i.tipo === 'servicio' ? 'servicio' : 'producto', precio, costo: Number(i.costo) || 0, cantidad: cant,
        escala_id: i.escalaId || null, escala_nombre: i.escalaNombre || null, combo_id: i.esCombo ? i.id : null,
        origen_stock_id: i.origenStockId || null, origen_stock_nombre: i.origenStockNombre || null };
    });
    const payload = { clienteId: S.clienteId || null, items };
    const clave = 'n360_vc_' + Date.now();
    try { sessionStorage.setItem(clave, JSON.stringify(payload)); }
    catch (e) { showToast('No se pudo preparar el crédito. Intenta de nuevo.', 'error'); return; }
    abiertoDesdeCarrito = true;
    abrirVentana('creditos.html?desde=ventas&desde_venta_clave=' + encodeURIComponent(clave));
  }

  // Créditos avisa cuando el crédito (y su venta) ya quedaron guardados de verdad.
  window.addEventListener('message', async ev => {
    if (!ev.data || ev.data.tipo !== 'n360_credito_desde_ventas') return;
    if (ev.source && $('vc-iframe-credito') && ev.source !== $('vc-iframe-credito').contentWindow) return;
    const delCarrito = abiertoDesdeCarrito;
    cerrar();
    let numero = '';
    if (ev.data.ventaId) {
      try { const { data } = await sb.from('ventas').select('numero_venta').eq('id', ev.data.ventaId).eq('auth_user_id', S.userId).maybeSingle(); numero = data?.numero_venta || ''; } catch (_) {}
    }
    // La venta del carrito ya quedó registrada como venta a crédito: se cierra sin guardar otra.
    if (delCarrito) {
      try { S.carrito = []; } catch (_) {}
      try { if (typeof closeModal === 'function') closeModal('modal-venta'); } catch (_) {}
    }
    showToast(numero ? `✅ Crédito creado — venta ${numero} a crédito` : '✅ Crédito creado', 'success');
    try { await Promise.allSettled([typeof loadVentas === 'function' ? loadVentas() : null, typeof loadKPIs === 'function' ? loadKPIs() : null]); } catch (_) {}
  });

  // Botón "💳 Nuevo crédito" arriba, junto a "Venta con lector".
  function ponerBoton() {
    if ($('btn-nuevo-credito')) return;
    const ref = $('btn-venta-rapida') || $('btn-exportar-ventas');
    if (!ref) return;
    const a = document.createElement('a');
    a.className = 'btn-secondary'; a.id = 'btn-nuevo-credito';
    a.href = 'creditos.html?action=new';            // enlace: el guardián de módulos lo oculta si Créditos está apagado
    a.title = 'Vender a crédito: abre el formulario de Créditos sin salir de Ventas';
    a.innerHTML = '💳 Nuevo crédito';
    a.style.textDecoration = 'none';
    a.addEventListener('click', e => { e.preventDefault(); abrir(); });
    ref.insertAdjacentElement('beforebegin', a);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ponerBoton); else ponerBoton();
  // Llegó desde Créditos ("🛒 Crédito por venta"): abre el crédito nuevo apenas Ventas esté lista.
  try {
    if (new URLSearchParams(location.search).get('credito') === '1') {
      const esperar = (n) => { if (typeof S !== 'undefined' && S.userId && disponible()) abrir(); else if (n > 0) setTimeout(() => esperar(n - 1), 300); };
      setTimeout(() => esperar(30), 600);
    }
  } catch (_) {}

  window.N360CreditoVentas = { abrir, desdeCarrito, cerrar, disponible };
})();
