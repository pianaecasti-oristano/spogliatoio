// L'app si è spostata su https://terzotempo.github.io/. Qui resta solo la ricezione delle notifiche già attive.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('spogliatoio-')).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// notifiche push (convocazioni, diretta, MVP...)
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { d = {title: 'Terzo Tempo', body: e.data ? e.data.text() : ''}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Terzo Tempo', {
    body: d.body || '', tag: d.tag, renotify: !!d.tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: {url: d.url || 'https://terzotempo.github.io/'}
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url || 'https://terzotempo.github.io/';
  e.waitUntil(clients.matchAll({type: 'window', includeUncontrolled: true}).then(ws => {
    const w = ws.find(x => x.url.startsWith(self.registration.scope));
    if (w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return clients.openWindow(url);
  }));
});
