// Service worker: funzionamento offline, aggiornamenti e ricezione di "Condividi → Memoria".
import { put } from './js/db.js';

// VERSION cambia a ogni modifica dell'app (lo aggiorna dev/bump-version.py).
const VERSION = '0ef3f09b4f';
const SHELL = `memoria-shell-${VERSION}`;
// Le librerie pesanti hanno una cache a parte: cambia solo se cambiano loro.
const VENDOR = 'memoria-vendor-1';
const SHELL_FILES = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/db.js', './js/store.js', './js/search.js', './js/ai.js', './js/ai-worker.js',
  './js/io.js', './js/render.js', './js/graph.js',
  './vendor/libs.js', './vendor/ai.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png',
];
// Versioni vecchie, senza l'avviso di aggiornamento: per loro ci si aggiorna da soli.
const LEGACY = ['memoria-shell-v1', 'memoria-shell-v2'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    // cache: 'reload' = scarica davvero i file nuovi, ignorando la cache HTTP
    await c.addAll(SHELL_FILES.map(u => new Request(u, { cache: 'reload' })));
    const keys = await caches.keys();
    const hadOld = keys.some(k => k.startsWith('memoria-shell-') && k !== SHELL);
    // Prima installazione, o passaggio da una versione senza avviso: si attiva subito.
    // Altrimenti aspetta che l'utente tocchi "Aggiorna".
    if (!hadOld || keys.some(k => LEGACY.includes(k))) await self.skipWaiting();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith('memoria-') && k !== SHELL && k !== VENDOR) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // i modelli li gestisce transformers.js
  if (url.pathname.includes('/scacchi/')) return; // l'app scacchi ha il suo service worker

  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith(receiveShare(e.request));
    return;
  }
  if (e.request.method !== 'GET') return;

  // runtime IA e OCR: cache-first, scaricati solo quando servono
  if (url.pathname.includes('/vendor/ort/') || url.pathname.includes('/vendor/tesseract/')) {
    e.respondWith(caches.open(VENDOR).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }));
    return;
  }

  // app: sempre dalla versione installata (coerente e offline); le novità arrivano con un nuovo sw.js
  e.respondWith((async () => {
    const c = await caches.open(SHELL);
    const nav = e.request.mode === 'navigate';
    const hit = await c.match(nav ? './index.html' : e.request, { ignoreSearch: nav });
    if (hit) return hit;
    try {
      const r = await fetch(e.request);
      if (r.ok && r.type === 'basic') c.put(e.request, r.clone());
      return r;
    } catch {
      return new Response('Offline', { status: 503 });
    }
  })());
});

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll('media').filter(f => f && typeof f === 'object' && f.size > 0);
    await put('inbox', {
      ts: Date.now(),
      title: form.get('title') || '',
      text: form.get('text') || '',
      url: form.get('url') || '',
      files,
    });
  } catch (err) {
    console.error('share-target', err);
  }
  const target = new URL('./?shared=1', self.registration.scope).href;
  return Response.redirect(target, 303);
}
