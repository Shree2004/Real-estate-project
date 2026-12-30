// Shows the team's alerts on this device, also while the panel is closed. Turned on and off in
// src/admin/alerts.ts. It does nothing else: no page and no request passes through it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const panels = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => new URL(c.url).pathname.startsWith('/admin'));

self.addEventListener('push', (e) => {
  let alert = {};
  try {
    alert = e.data.json();
  } catch {
    /* said without words */
  }
  e.waitUntil(
    Promise.all([
      self.registration.showNotification(alert.title || 'News in the admin panel', { body: alert.body, icon: '/icons/panel-192.png', badge: '/icons/badge-96.png', tag: alert.url, data: { url: alert.url } }),
      // A panel that is open looks at once.
      panels().then((open) => open.forEach((c) => c.postMessage({ news: true }))),
    ]),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/admin', self.location.origin);
  e.waitUntil(
    panels().then(async ([open]) => {
      if (!open) return self.clients.openWindow(url.href);
      await open.focus().catch(() => {});
      // Not loaded again: something may be typed there.
      open.postMessage({ go: url.pathname });
    }),
  );
});
