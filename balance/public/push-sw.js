/* Push handlers, imported into the generated service worker (vite-plugin-pwa importScripts). */
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'BALANCE';
  const url = new URL(data.url || './', self.registration.scope).href;
  // iOS requires every push to show a notification.
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: new URL('icons/icon-192.png', self.registration.scope).href,
    badge: new URL('icons/icon-192.png', self.registration.scope).href,
    tag: data.tag || 'balance',
    lang: 'he',
    dir: 'rtl',
    data: { url }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) {
        await c.focus();
        if ('navigate' in c) { try { await c.navigate(url); } catch { c.postMessage({ type: 'open', url }); } }
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
