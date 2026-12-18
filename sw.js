// Service worker: funzionamento offline + ricezione di "Condividi → Memoria".
import { put } from './js/db.js';

const VERSION = 'v1';
const SHELL = `memoria-shell-${VERSION}`;
const VENDOR = `memoria-vendor-${VERSION}`;
const SHELL_FILES = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/db.js', './js/store.js', './js/search.js', './js/ai.js', './js/ai-worker.js',
  './js/io.js', './js/render.js', './js/graph.js',
  './vendor/libs.js', './vendor/ai.js',
  './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('memoria-') && k !== SHELL && k !== VENDOR) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // modelli ecc.: li gestisce transformers.js

  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith(receiveShare(e.request));
    return;
  }
  if (e.request.method !== 'GET') return;

  // librerie pesanti (runtime AI, OCR): cache-first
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

  // app: risponde subito dalla cache e si aggiorna in sottofondo
  e.respondWith((async () => {
    const c = await caches.open(SHELL);
    const req = e.request.mode === 'navigate' ? './index.html' : e.request;
    const hit = await c.match(req, { ignoreSearch: e.request.mode === 'navigate' });
    const net = fetch(e.request).then(r => {
      if (r.ok && r.type === 'basic') c.put(e.request.mode === 'navigate' ? './index.html' : e.request, r.clone());
      return r;
    }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || new Response('Offline', { status: 503 });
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
