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
  return out.slice(0, k);
}

// Restituisce [{item, score, why:Set}] ordinati.
// qv = { txt: Float32Array|null, img: Float32Array|null } (embedding della query, se i modelli sono pronti)
export function search(query, qv = {}, { type = null } = {}) {
  const lists = [];
  const why = new Map();
  const mark = (id, w) => { if (!why.has(id)) why.set(id, new Set()); why.get(id).add(w); };

  if (!ms) rebuild();
  let ft = ms.search(query);
  if (ft.length === 0) ft = ms.search(query, { combineWith: 'OR' });
  lists.push({ w: 1.0, ids: ft.slice(0, 60).map(r => r.id) });
  ft.slice(0, 60).forEach(r => mark(r.id, 'testo'));

  if (qv.txt) {
    // e5 dà similarità alte anche per testi poco correlati: soglia relativa al migliore
    const r = rank('txt', qv.txt);
    const best = r[0]?.[1] ?? 0;
    const keep = r.filter(([, s]) => s > 0.80 || s >= best - 0.035).slice(0, 30);
    lists.push({ w: 0.9, ids: keep.map(([id]) => id) });
    keep.forEach(([id]) => mark(id, 'significato'));
  }
  if (qv.img) {
    const r = rank('img', qv.img);
    const best = r[0]?.[1] ?? 0;
    const keep = r.filter(([, s]) => s >= best - 0.04).slice(0, 30);
    lists.push({ w: 0.9, ids: keep.map(([id]) => id) });
    keep.forEach(([id]) => mark(id, 'immagine'));
  }

  const score = new Map();
  for (const { w, ids } of lists) {
    ids.forEach((id, i) => score.set(id, (score.get(id) || 0) + w / (60 + i)));
  }
  let res = [...score.entries()]
    .map(([id, s]) => ({ item: items.get(id), score: s, why: why.get(id) }))
    .filter(r => r.item && (!type || r.item.type === type));
  res.sort((a, b) => b.score - a.score);
  return res.slice(0, 80);
}

// Elementi simili a uno dato.
export function similar(item, k = 8) {
  const score = new Map();
  const add = (kind, w) => {
    const e = vecs[kind].get(item.id);
    if (!e) return;
    rank(kind, e.v, 20, item.id).forEach(([id], i) => score.set(id, (score.get(id) || 0) + w / (10 + i)));
  };
  add('img', 1); add('txt', 1);
  return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([id]) => items.get(id)).filter(Boolean);
}
