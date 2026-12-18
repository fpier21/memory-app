// Lato pagina: parla con il worker dei modelli e indicizza in background.
import { items, getBlob, onChange } from './store.js';
import * as search from './search.js';
import * as db from './db.js';

let worker = null;
let seq = 0;
const pending = new Map();
const listeners = new Set();

export const state = {
  enabled: false,      // l'utente ha scaricato/attivato i modelli
  ready: false,        // modelli caricati in memoria
  loading: false,
  device: null,
  error: null,
  progress: {},        // file -> {loaded,total}
  queue: 0,            // elementi ancora da indicizzare
  ocr: { enabled: true, queue: 0, running: false },
};

export function onState(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { for (const fn of listeners) { try { fn(state); } catch (e) { console.error(e); } } }

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'progress') {
      state.progress[m.file + '|' + m.model] = { loaded: m.loaded, total: m.total };
      emit();
      return;
    }
    if (m.type === 'log') { console.warn(m.msg); return; }
    if (m.type === 'device') { state.device = m.device; emit(); return; }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    m.ok ? p.resolve(m.result) : p.reject(new Error(m.error));
  };
  worker.onerror = (e) => { state.error = e.message || 'errore nel worker'; emit(); };
  return worker;
}

function call(cmd, data = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, cmd, ...data });
  });
}

export async function init() {
  state.enabled = await db.getMeta('ai.enabled', false);
  state.ocr.enabled = await db.getMeta('ocr.enabled', true);
  emit();
  if (state.enabled) start().catch(() => {});
  else if (state.ocr.enabled) kickOcr();
}

// Scarica (la prima volta) e carica i modelli.
export async function start() {
  if (state.ready || state.loading) return;
  state.loading = true; state.error = null; emit();
  try {
    const r = await call('init', { txt: true, img: true });
    state.device = r.device;
    state.ready = true;
    state.enabled = true;
    await db.setMeta('ai.enabled', true);
  } catch (e) {
    state.error = e.message;
  } finally {
    state.loading = false; emit();
  }
  if (state.ready) kick();
}

export async function disable() {
  state.enabled = false; state.ready = false;
  await db.setMeta('ai.enabled', false);
  if (worker) { worker.terminate(); worker = null; }
  for (const p of pending.values()) p.reject(new Error('disattivato'));
  pending.clear();
  emit();
}

export async function setOcr(on) {
  state.ocr.enabled = on;
  await db.setMeta('ocr.enabled', on);
  emit();
  if (on) kickOcr();
}

export async function queryVectors(text) {
  if (!state.ready) return {};
  try { return await call('query', { text, txt: true, img: true }); } catch { return {}; }
}

// ---------- indicizzazione ----------

function txtSource(it) {
  // impronta del testo indicizzato: se cambia, va ricalcolato
  const t = [it.title, it.body, it.ocr].filter(Boolean).join('\n').slice(0, 2000);
  let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
  return t.length + ':' + h;
}

function todo() {
  const out = [];
  for (const it of items.values()) {
    if (it.type === 'photo' && !it.embedError && !search.hasVec('img', it.id)) out.push(['img', it]);
    const hasText = it.type === 'note' || (it.body && it.body.trim()) || (it.ocr && it.ocr.trim());
    if (hasText && !search.hasVec('txt', it.id, txtSource(it))) out.push(['txt', it]);
  }
  // prima le cose recenti
  out.sort((a, b) => (b[1].created || 0) - (a[1].created || 0));
  return out;
}

let running = false;
export function kick() {
  if (!state.ready || running) return;
  running = true;
  (async () => {
    try {
      for (;;) {
        const list = todo();
        state.queue = list.length; emit();
        if (!list.length || !state.ready) break;
        const [kind, it] = list[0];
        try {
          if (kind === 'img') {
            const blob = await getBlob(it.thumbKey || it.blobKey);
            const v = await call('img', { blob });
            await search.setVec('img', it.id, v);
          } else {
            const src = txtSource(it);
            const v = await call('txt', { text: [it.title, it.body, it.ocr].filter(Boolean).join('\n'), kind: 'passage' });
            await search.setVec('txt', it.id, v, src);
          }
        } catch (e) {
          console.error('indicizzazione fallita', it.id, e);
          if (kind === 'img') { it.embedError = String(e?.message || e).slice(0, 300); await db.put('items', it); }
          else await search.setVec('txt', it.id, new Float32Array(384), txtSource(it)); // evita loop
        }
        await new Promise(r => setTimeout(r, 0));
      }
    } finally {
      running = false;
      state.queue = todo().length; emit();
    }
  })();
  kickOcr();
}

// ---------- OCR (testo dentro le foto) ----------
let ocrWorker = null;
async function getOcr() {
  if (ocrWorker) return ocrWorker;
  const T = await import('../vendor/tesseract/tesseract.esm.min.js');
  const createWorker = T.createWorker || T.default.createWorker;
  const base = new URL('../vendor/tesseract/', import.meta.url).href;
  ocrWorker = await createWorker('ita', 1, {
    workerPath: base + 'worker.min.js',
    corePath: base,
    langPath: base + 'lang',
    gzip: true,
    workerBlobURL: false,
  });
  return ocrWorker;
}

export function kickOcr() {
  if (!state.ocr.enabled || state.ocr.running) return;
  state.ocr.running = true;
  (async () => {
    try {
      for (;;) {
        if (!state.ocr.enabled) break;
        const list = [...items.values()].filter(it => it.type === 'photo' && !it.ocrDone)
          .sort((a, b) => (b.created || 0) - (a.created || 0));
        state.ocr.queue = list.length; emit();
        if (!list.length) break;
        const it = list[0];
        try {
          const w = await getOcr();
          const blob = await getBlob(it.blobKey);
          const { data } = await w.recognize(blob);
          const text = cleanOcr(data);
          it.ocr = text || null;
        } catch (e) {
          console.error('OCR fallito', it.id, e);
          it.ocr = null;
        }
        it.ocrDone = true;
        if (items.has(it.id)) {
          await db.put('items', it);
          search.upsert(it);
        }
        await new Promise(r => setTimeout(r, 50));
      }
    } finally {
      state.ocr.running = false; emit();
      if (state.ready) kick();
    }
  })();
}

function cleanOcr(data) {
  if (!data || !data.text) return '';
  if ((data.confidence ?? 0) < 55) return '';
  const words = data.text.split(/\s+/).filter(w => /[\p{L}\p{N}]{2,}/u.test(w));
  if (words.length < 3) return '';
  return data.text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

onChange((kind) => {
  if (kind === 'remove') return;
  if (state.ready) setTimeout(kick, 300);
  else if (state.ocr.enabled) setTimeout(kickOcr, 300);
});
