// Push notifications (loaded by the generated service worker): shows the message even when the app is closed,
// and opens the right page when it is tapped.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'BN Kapital', {
    body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png',
    data: { url: d.url || '/' }, tag: d.url || 'bn-kapital', renotify: true
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;               // only ever opens this app
  e.waitUntil(caches.match('/__bn_play').then((m) => { if (m) url.searchParams.set('src', 'play'); }).catch(() => {}).then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    for (const w of wins) if ('focus' in w) { w.navigate(url.href).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url.href);
  })));
});
// The Play app (TWA) shares this worker with Chrome: once it has been opened, windows from notifications are Play windows
self.addEventListener('message', (e) => { if (e.data === 'bn_play') e.waitUntil(caches.open('bn-flags').then((c) => c.put('/__bn_play', new Response('1')))); });
