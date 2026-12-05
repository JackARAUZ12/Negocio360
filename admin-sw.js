/* ============================================================
   ADMIN-SW.JS — Service worker SOLO del panel de administración.
   Únicamente muestra las notificaciones (alertas) y abre el panel al
   tocarlas. NO guarda caché ni intercepta páginas: no cambia en nada
   cómo carga el sistema. Su alcance es solo /admin*.
   ============================================================ */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (_) { d = { title: 'Negocio360', body: event.data ? event.data.text() : '' }; }
  const titulo = d.title || 'Negocio360';
  event.waitUntil(self.registration.showNotification(titulo, {
    body: d.body || '',
    icon: 'admin-icono-180.png',
    badge: 'admin-icono-180.png',
    tag: d.tag || undefined,
    data: { url: d.url || 'admin.html' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || 'admin.html', self.registration.scope).href;
  event.waitUntil((async () => {
    const lista = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of lista) {
      if (c.url.includes('/admin')) {
        try { c.postMessage({ tipo: 'n360-ir', url }); } catch (_) {}
        return c.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});
