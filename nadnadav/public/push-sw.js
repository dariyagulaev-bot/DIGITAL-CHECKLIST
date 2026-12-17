/* Push handlers, imported into the generated service worker. Notification buttons on Android:
   "✓ בוצע" and "⏰ בעוד שעה" are sent straight to the server (signed), without opening the app. */
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const scope = self.registration.scope;
  event.waitUntil(self.registration.showNotification(data.title || 'נדנדב', {
    body: data.body || '',
    icon: new URL('icons/icon-192.png', scope).href,
    badge: new URL('icons/badge-96.png', scope).href,
    tag: data.tag || 'nadnadav',
    renotify: true,
    lang: 'he',
    dir: 'rtl',
    actions: (data.actions || []).slice(0, 2),
    data: { url: new URL(data.url || './', scope).href.replace(/\/#/, '/#'), act: data.act || null, path: data.url || '' }
  }));
});

self.addEventListener('notificationclick', event => {
  const n = event.notification;
  const d = n.data || {};
  n.close();
  if (event.action && d.act) {
    event.waitUntil(fetch(d.act.api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ t: d.act.t, m: d.act.m, sig: d.act.sig, due: d.act.due, action: event.action })
    }).catch(() => self.registration.showNotification('נדנדב', { body: 'אין חיבור. פתחו את האפליקציה כדי לסמן.', tag: 'act-fail' })));
    return;
  }
  const url = new URL(d.path || '', self.registration.scope).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) {
        await c.focus();
        try { await c.navigate(url); } catch { c.postMessage({ type: 'open', url }); }
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
