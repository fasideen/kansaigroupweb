// Kansai Group auction notifications. This worker only shows notifications; it does not
// intercept or cache any page or request.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Kansai Group auction', {
    body: d.body || '',
    tag: d.tag || 'kansai-auction',
    renotify: true,
    icon: '/favicon.png',
    badge: '/favicon.png',
    vibrate: [200, 100, 200],
    requireInteraction: d.kind === 'open' || d.kind === 'last' || d.kind === 'won',
    data: { url: d.url || '/auctions.html' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/auctions.html';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if (c.url.split('#')[0] === url && 'focus' in c) return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
