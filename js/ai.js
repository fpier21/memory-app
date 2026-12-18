// Lato pagina: parla con il worker dei modelli e indicizza in background.
import { items, getBlob, onChange, makeThumb } from './store.js';
import * as search from './search.js';
import * as db from './db.js';
import { toEnglish } from './dict-it-en.js';

let worker = null;
let seq = 0;
const pending = new Map();
const listeners = new Set();

export const state = {
  enabled: false,      // l'utente ha attivato la ricerca per significato (modelli scaricati)
  get ready() { return this.enabled; },
  queryReady: false,   // modelli per cercare caricati in memoria
  loaded: { txt: false, sigText: false, sigVision: false },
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

let lastUse = 0;
function call(cmd, data = {}) {
  lastUse = Date.now();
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
  // all'avvio non si carica nulla: solo se ci sono elementi nuovi da analizzare
  if (state.enabled) kick();
  kickOcr();
}

// Carica i pezzi richiesti (dalla cache del telefono, o da internet la prima volta).
let loadingCount = 0;
async function ensure(parts) {
  const need = Object.fromEntries(Object.entries(parts).filter(([k, v]) => v && !state.loaded[k]));
  if (!Object.keys(need).length) return;
  loadingCount++; state.loading = true; state.error = null; emit();
  try {
    const r = await call('load', need);
    for (const k of Object.keys(need)) state.loaded[k] = true;
    if (need.sigVision) state.device = r.device;
    state.queryReady = state.loaded.txt && state.loaded.sigText;
  } catch (e) {
    state.error = e.message;
    throw e;
  } finally {
    loadingCount--; state.loading = loadingCount > 0; emit();
  }
}

// Prima attivazione: scarica tutti i modelli, poi analizza.
export async function start() {
  if (state.loading) return;
  try {
    await ensure({ txt: true, sigText: true, sigVision: true });
    state.enabled = true;
    await db.setMeta('ai.enabled', true);
    emit();
    kick();
  } catch { /* errore già in state.error */ }
}

// Prepara la ricerca (chiamato quando si apre "Cerca").
export function warmup() {
  if (!state.enabled || state.queryReady) return Promise.resolve();
  return ensure({ txt: true, sigText: true }).catch(() => {});
}

// ---------- memoria ----------
// I modelli occupano centinaia di MB e la memoria del worker non si restringe da sola:
// l'unico modo di restituirla al telefono è chiudere il worker. Lo si fa quando l'app
// va in background (schermo bloccato, altra app) e dopo un po' che non si cerca nulla.
// Quando servono di nuovo, i modelli si ricaricano dalla cache in pochi secondi.
const IDLE_MS = 5 * 60_000;
function release(reason) {
  if (worker) {
    worker.terminate(); worker = null;
    for (const p of pending.values()) p.reject(Object.assign(new Error('interrotto'), { released: true }));
    pending.clear();
  }
  state.loaded = { txt: false, sigText: false, sigVision: false };
  state.queryReady = false;
  loadingCount = 0; state.loading = false;
  if (ocrWorker) { const w = ocrWorker; ocrWorker = null; ocrGen++; Promise.resolve(w).then(x => x?.terminate?.()).catch(() => { }); }
  console.info('memoria liberata:', reason);
  emit();
}

setInterval(() => {
  if (worker && !running && !state.loading && Date.now() - lastUse > IDLE_MS) release('inattività');
}, 15_000);

// In background: niente lavoro nuovo; se l'app resta nascosta più di 45 s (schermo
// bloccato a lungo, altra app) si libera la memoria. Una pausa breve non costa nulla.
let hiddenT = null;
let paused = false;
// Durante un import grande si ferma tutto il resto (analisi e OCR): si riprende alla fine.
let busy = false;
export function setBusy(on) {
  busy = on;
  if (!on) { if (state.enabled) kick(); kickOcr(); }
}
const HIDDEN_RELEASE_MS = 45_000;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    paused = true;
    clearTimeout(hiddenT);
    hiddenT = setTimeout(() => release('app in background'), HIDDEN_RELEASE_MS);
  } else {
    paused = false;
    clearTimeout(hiddenT);
    // riprende l'eventuale lavoro rimasto (carica solo ciò che serve)
    if (state.enabled) kick();
    kickOcr();
  }
});

export async function disable() {
  state.enabled = false; state.queryReady = false;
  state.loaded = { txt: false, sigText: false, sigVision: false };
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
  if (!state.enabled) return {};
  await warmup();
  if (!state.queryReady) return {};
  // per le foto: italiano + traduzione col dizionario (il modello delle immagini capisce meglio l'inglese)
  const en = toEnglish(text);
  const imgTexts = en && en !== text.toLowerCase() ? [text, en] : [text];
  try { return await call('query', { text, imgTexts, txt: true, img: true }); } catch (e) { console.warn('ricerca per significato non riuscita:', e.message); return {}; }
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
  if (!state.enabled || running || paused || busy) return;
  running = true;
  (async () => {
    try {
      for (;;) {
        const list = todo();
        state.queue = list.length; emit();
        if (!list.length || !state.enabled || paused || busy) break;
        const [kind, it] = list[0];
        try {
          if (kind === 'img') {
            await ensure({ sigVision: true });
            const blob = await getBlob(it.thumbKey || it.blobKey);
            const v = await call('img', { blob });
            await search.setVec('img', it.id, v);
          } else {
            await ensure({ txt: true });
            const src = txtSource(it);
            const v = await call('txt', { text: [it.title, it.body, it.ocr].filter(Boolean).join('\n'), kind: 'passage' });
            await search.setVec('txt', it.id, v, src);
          }
        } catch (e) {
          if (e.released) break; // memoria liberata (app in background): si riprende dopo
          console.error('indicizzazione fallita', it.id, e);
          if (state.error) break; // modelli non disponibili: si riprova più tardi
          if (kind === 'img') { it.embedError = String(e?.message || e).slice(0, 300); await db.put('items', it); }
          else await search.setVec('txt', it.id, new Float32Array(384), txtSource(it)); // evita loop
        }
        await new Promise(r => setTimeout(r, 0));
      }
    } finally {
      running = false;
      state.queue = todo().length;
      // il modello delle immagini è il più pesante: si libera appena finito
      if (state.loaded.sigVision && !todo().some(([k]) => k === 'img')) {
        state.loaded.sigVision = false;
        call('unloadVision').catch(() => {});
      }
      emit();
    }
  })();
  kickOcr();
}

// ---------- OCR (testo dentro le foto) ----------
let ocrWorker = null;
let ocrGen = 0;
async function getOcr() {
  if (ocrWorker) return ocrWorker;
  const T = await import('../vendor/tesseract/tesseract.esm.min.js');
  const createWorker = T.createWorker || T.default.createWorker;
  const base = new URL('../vendor/tesseract/', import.meta.url).href;
  ocrWorker = createWorker('ita', 1, {
    workerPath: base + 'worker.min.js',
    corePath: base,
    langPath: base + 'lang',
    gzip: true,
    workerBlobURL: false,
  });
  return ocrWorker;
}

export function kickOcr() {
  if (!state.ocr.enabled || state.ocr.running || paused || busy) return;
  state.ocr.running = true;
  let didWork = false;
  (async () => {
    try {
      for (;;) {
        if (!state.ocr.enabled) break;
        const list = [...items.values()].filter(it => it.type === 'photo' && !it.ocrDone)
          .sort((a, b) => (b.created || 0) - (a.created || 0));
        state.ocr.queue = list.length; emit();
        if (!list.length) break;
        if (paused || busy) break;
        const it = list[0];
        didWork = true;
        const gen = ocrGen;
        try {
          const w = await getOcr();
          const original = await getBlob(it.blobKey);
          // le foto dei telefoni sono enormi: per leggere il testo bastano 2000 px, e si risparmia memoria
          let img = original;
          try { img = (await makeThumb(original, 2000)).thumb; } catch { /* si usa l'originale */ }
          const { data } = await w.recognize(img);
          const text = cleanOcr(data);
          it.ocr = text || null;
        } catch (e) {
          if (gen !== ocrGen) break; // worker chiuso per liberare memoria: si riprende dopo
          console.error('OCR fallito', it.id, e);
          it.ocr = null;
        }
        if (gen !== ocrGen) break;
        it.ocrDone = true;
        if (items.has(it.id)) {
          await db.put('items', it);
          search.upsert(it);
        }
        await new Promise(r => setTimeout(r, 50));
      }
    } finally {
      state.ocr.running = false;
      // finito: si chiude il worker dell'OCR per restituire la memoria
      if (!state.ocr.queue && ocrWorker) { const w = ocrWorker; ocrWorker = null; ocrGen++; Promise.resolve(w).then(x => x?.terminate?.()).catch(() => { }); }
      emit();
      // il testo trovato va analizzato: si riprende l'indicizzazione (in modo asincrono, mai ricorsivo)
      if (didWork && state.enabled) setTimeout(kick, 0);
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
  setTimeout(() => { if (state.enabled) kick(); kickOcr(); }, 300);
});
