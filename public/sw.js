// Ajar's service worker (row 121): pages always come from the network; when there is no network a page shows the
// saved offline page instead. Nothing else is cached, so prices, calendars and accounts are never stale.
const VERSION = 'ajar-offline-1';
const OFFLINE = '/offline';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.add(new Request(OFFLINE, { cache: 'reload' }))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => caches.open(VERSION).then((c) => c.match(OFFLINE)).then((r) => r || new Response('Offline', { status: 503 }))));
});
