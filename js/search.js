// Ricerca ibrida: testo (MiniSearch) + semantica (vettori), fuse con Reciprocal Rank Fusion.
import { MiniSearch } from '../vendor/libs.js';
import * as db from './db.js';
import { items, allTags } from './store.js';

const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

let ms = null;
function newIndex() {
  return new MiniSearch({
    idField: 'id',
    fields: ['title', 'body', 'tags', 'ocr'],
    storeFields: [],
    processTerm: t => { const x = norm(t); return x.length > 1 ? x : null; },
    searchOptions: { boost: { title: 3, tags: 2 }, prefix: true, fuzzy: 0.2, combineWith: 'AND' },
    // la pulizia automatica in sottofondo va in errore se l'indice cambia mentre lavora:
    // la si sostituisce con una ricostruzione completa ogni tanto (vedi upsert)
    autoVacuum: false,
  });
}

function doc(it) {
  return { id: it.id, title: it.title, body: it.body || '', tags: allTags(it).join(' '), ocr: it.ocr || '' };
}

export function rebuild() {
  ms = newIndex();
  ms.addAll([...items.values()].map(doc));
}

let rebuildT = null;
export function upsert(it) {
  if (!ms) return rebuild();
  if (ms.has(it.id)) ms.discard(it.id);
  ms.add(doc(it));
  if (ms.dirtCount > 300 && !rebuildT) rebuildT = setTimeout(() => { rebuildT = null; rebuild(); }, 2000);
}

export function drop(id) {
  if (ms && ms.has(id)) ms.discard(id);
}

// ---------- vettori ----------
// kind 'txt' = multilingual-e5 (note, descrizioni, OCR); kind 'img' = SigLIP 2 (contenuto della foto)
const vecs = { txt: new Map(), img: new Map() };
export const MODELS = { txt: 'e5s-v1', img: 'sig2b-v1' };

export async function loadVectors() {
  vecs.txt.clear(); vecs.img.clear();
  for (const v of await db.getAll('vecs')) {
    if (v.model !== MODELS[v.kind]) continue;
    vecs[v.kind].set(v.itemId, { v: v.v, src: v.src });
  }
}

export function hasVec(kind, itemId, src) {
  const e = vecs[kind].get(itemId);
  return !!e && (src === undefined || e.src === src);
}

export function vecCount(kind) { return vecs[kind].size; }

export async function setVec(kind, itemId, v, src) {
  const arr = v instanceof Float32Array ? v : Float32Array.from(v);
  vecs[kind].set(itemId, { v: arr, src });
  await db.put('vecs', { id: `${itemId}|${kind}`, itemId, kind, model: MODELS[kind], v: arr, src });
}

export async function dropVec(kind, itemId) {
  vecs[kind].delete(itemId);
  await db.del('vecs', `${itemId}|${kind}`);
}

export function forgetItem(id) { vecs.txt.delete(id); vecs.img.delete(id); drop(id); }

function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

function rank(kind, q, k = 40, exclude = null) {
  const out = [];
  for (const [id, e] of vecs[kind]) {
    if (id === exclude || !items.has(id)) continue;
    out.push([id, dot(q, e.v)]);
  }
  out.sort((a, b) => b[1] - a[1]);
  return k ? out.slice(0, k) : out;
}

// Tiene solo i risultati che spiccano davvero.
// I modelli danno sempre un punteggio a tutto: anche il "meno peggio" di cose scollegate
// arriverebbe in cima. Quindi un risultato deve superare una soglia assoluta e, quando
// ci sono abbastanza elementi, distinguersi dalla media (z-score).
function gate(all, { abs, z, rel, max = 30 }) {
  if (!all.length) return [];
  const n = all.length;
  const mean = all.reduce((a, [, s]) => a + s, 0) / n;
  const std = Math.sqrt(all.reduce((a, [, s]) => a + (s - mean) ** 2, 0) / n) || 1e-6;
  const best = all[0][1];
  return all.filter(([, s]) => s >= abs && s >= best - rel && (n < 20 || (s - mean) / std >= z)).slice(0, max);
}

// Soglie: multilingual-e5 dà ~0.75–0.82 anche a testi scollegati, ~0.84+ a quelli pertinenti;
// SigLIP 2 dà ~0–0.06 a immagini scollegate, ~0.10+ a quelle che corrispondono alla frase.
export const GATES = {
  txt: { abs: 0.83, z: 2.2, rel: 0.035 },
  img: { abs: 0.075, z: 2.0, rel: 0.045 },
};

// Restituisce [{item, score, why:Set}] ordinati.
// qv = { txt: Float32Array|null, img: Float32Array|null } (embedding della query, se i modelli sono pronti)
export function search(query, qv = {}, { type = null } = {}) {
  const lists = [];
  const why = new Map();
  const mark = (id, w) => { if (!why.has(id)) why.set(id, new Set()); why.get(id).add(w); };

  if (!ms) rebuild();
  let ft = ms.search(query);
  if (ft.length === 0 && /\s/.test(query.trim())) ft = ms.search(query, { combineWith: 'OR' });
  // le corrispondenze esatte contano di più
  lists.push({ w: 1.3, ids: ft.slice(0, 60).map(r => r.id) });
  ft.slice(0, 60).forEach(r => mark(r.id, 'parole'));

  if (qv.txt) {
    const keep = gate(rank('txt', qv.txt, 0), GATES.txt);
    lists.push({ w: 0.9, ids: keep.map(([id]) => id) });
    keep.forEach(([id]) => mark(id, 'significato'));
  }
  if (qv.img) {
    const keep = gate(rank('img', qv.img, 0), GATES.img);
    lists.push({ w: 1.0, ids: keep.map(([id]) => id) });
    keep.forEach(([id]) => mark(id, 'immagine'));
  }

  const score = new Map();
  for (const { w, ids } of lists) {
    ids.forEach((id, i) => score.set(id, (score.get(id) || 0) + w / (20 + i)));
  }
  const res = [...score.entries()]
    .map(([id, s]) => ({ item: items.get(id), score: s, why: why.get(id) }))
    .filter(r => r.item && (!type || r.item.type === type));
  res.sort((a, b) => b.score - a.score);
  return res.slice(0, 80);
}

// Per controllare a mano le soglie dalla console: punteggi grezzi di una query.
export function debugScores(qv, n = 10) {
  const out = {};
  for (const kind of ['txt', 'img']) {
    if (!qv[kind]) continue;
    const all = rank(kind, qv[kind], 0);
    out[kind] = all.slice(0, n).map(([id, s]) => [items.get(id)?.title, +s.toFixed(3)]);
  }
  return out;
}

// Elementi simili a uno dato.
export function similar(item, k = 8) {
  const score = new Map();
  const add = (kind, w) => {
    const e = vecs[kind].get(item.id);
    if (!e) return;
    // anche qui solo ciò che è davvero vicino
    const all = rank(kind, e.v, 0, item.id);
    const g = kind === 'txt' ? { abs: 0.86, z: 2.0, rel: 0.06, max: 12 } : { abs: 0.6, z: 2.0, rel: 0.15, max: 12 };
    gate(all, g).forEach(([id], i) => score.set(id, (score.get(id) || 0) + w / (10 + i)));
  };
  add('img', 1); add('txt', 1);
  return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([id]) => items.get(id)).filter(Boolean);
}
