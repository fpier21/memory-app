// Service worker dell'app scacchi: rete prima (così è sempre aggiornata), cache se sei offline.
// Le richieste a lichess.org non passano di qui.
const CACHE = 'scacchi-v1';
const FILES = ['./', './index.html', './app.css', './manifest.webmanifest', './js/app.js', './js/db.js', './js/lichess.js',
  './js/analysis.js', './js/board.js', './vendor/lib.js', './vendor/board.css', './icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('scacchi-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  const nav = e.request.mode === 'navigate';
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok && r.type === 'basic') c.put(nav ? './index.html' : e.request, r.clone());
      return r;
    } catch {
      return (await c.match(nav ? './index.html' : e.request, { ignoreSearch: nav })) || new Response('Offline', { status: 503 });
    }
  })());
});
