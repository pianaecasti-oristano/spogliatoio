// Cache dell'app per aprirla veloce e anche con poca rete. Cambia VERSION a ogni aggiornamento.
const VERSION = 'spogliatoio-v36';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'vendor/supabase.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/logo.png', 'icons/icon-512.png', 'icons/logo-text.png', 'icons/splash-bg.jpg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: 'reload'}))))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // i dati Supabase vanno sempre in rete
  // rete prima (chiedendo sempre al server se il file è cambiato); se la rete sbaglia, è lenta o manca, la copia salvata
  e.respondWith((async () => {
    const net = fetch(e.request, {cache: 'no-cache'}).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return r;
    });
    net.catch(() => {});
    const old = () => caches.match(e.request, {ignoreSearch: true});
    try {
      const r = await Promise.race([net, new Promise(ok => setTimeout(ok, 6000))]);
      if (r && r.ok) return r;
      const c = await old(); if (c) return c;
      return r || await net;
    } catch {
      return (await old()) || (e.request.mode === 'navigate' && await caches.match('index.html')) || Response.error();
    }
  })());
});

// notifiche push (convocazioni, diretta, MVP...)
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { d = {title: 'Terzo Tempo', body: e.data ? e.data.text() : ''}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Terzo Tempo', {
    body: d.body || '', tag: d.tag, renotify: !!d.tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: {url: d.url || './'}
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url || './';
  e.waitUntil(clients.matchAll({type: 'window', includeUncontrolled: true}).then(ws => {
    const w = ws.find(x => x.url.startsWith(self.registration.scope));
    if (w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return clients.openWindow(url);
  }));
});
