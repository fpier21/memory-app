// Ricerca ibrida: testo (MiniSearch) + semantica (vettori), fuse con Reciprocal Rank Fusion.
import { MiniSearch } from '../vendor/libs.js';
import * as db from './db.js';
import { items, allTags } from './store.js';
import { HUB, HUB_ALPHA } from './hub-siglip2.js';

const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Parole troppo comuni per dire qualcosa (italiano, inglese): non si indicizzano né si cercano.
const STOP = new Set(('a ad al allo alla ai agli alle anche c che chi ci col come con contro cui d da dal dallo dalla dai dagli dalle '
  + 'degli dei del dell della delle dello di dov dove e ed era essere fra gli ha hanno ho i il in io la le lei li lo loro lui ma me mi '
  + 'ne negli nei nel nell nella nelle nello noi non nostra nostro o per perche più piu poi qua quale quando quella quelle quelli quello '
  + 'questa queste questi questo se sei si sia sono su sua sue sugli sui sul sull sulla sulle sullo suo suoi ti tra tu tua tuo tutti '
  + 'tutto un una uno vi voi è e\' l the of and to in is it for on with as at by an be this that are was or from').split(/\s+/));

// Ricerca "quasi esatta": il prefisso aiuta mentre si scrive ("zucchin" → zucchine),
// un errore di battitura è tollerato solo nelle parole lunghe: con le parole corte
// ("gatto" → "fatto", "tatto") porterebbe risultati a caso.
const SEARCH = {
  boost: { title: 3, tags: 2 },
  prefix: term => term.length >= 3,
  fuzzy: term => (term.length >= 7 ? 1 : false),
  weights: { fuzzy: 0.3, prefix: 0.5 },
  combineWith: 'AND',
};

let ms = null;
function newIndex() {
  return new MiniSearch({
    idField: 'id',
    fields: ['title', 'body', 'tags', 'ocr'],
    storeFields: [],
    processTerm: t => { const x = norm(t).replace(/^[\p{P}]+|[\p{P}]+$/gu, ''); return x.length > 1 && !STOP.has(x) ? x : null; },
    searchOptions: SEARCH,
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

// Per le foto il punteggio è corretto per le immagini "hub" (vedi hub-siglip2.js):
// s' = s − α·(somiglianza dell'immagine a frasi generiche). Il punteggio grezzo resta in [2].
function rank(kind, q, k = 40, exclude = null) {
  const out = [];
  const hubQ = kind === 'img' && q.length === HUB.length;
  const store = vecs[kind === 'imgimg' ? 'img' : kind];
  for (const [id, e] of store) {
    if (id === exclude || !items.has(id)) continue;
    const raw = dot(q, e.v);
    out.push([id, hubQ ? raw - HUB_ALPHA * dot(HUB, e.v) : raw, raw]);
  }
  out.sort((a, b) => b[1] - a[1]);
  return k ? out.slice(0, k) : out;
}

// Tiene solo i risultati che spiccano davvero.
// I modelli danno sempre un punteggio a tutto: anche il "meno peggio" di cose scollegate
// arriverebbe in cima. Un risultato deve quindi distinguersi dalla media degli altri
// (z-score) e superare una soglia minima; con pochi elementi, dove la media non dice
// molto, vale una soglia assoluta più alta.
function gate(all, { z, minAbs, smallAbs, rel, max = 30 }) {
  if (!all.length) return [];
  const n = all.length;
  const mean = all.reduce((a, [, s]) => a + s, 0) / n;
  const std = Math.sqrt(all.reduce((a, [, s]) => a + (s - mean) ** 2, 0) / n) || 1e-6;
  const best = all[0][1];
  return all.filter(([, s, raw = s]) => s >= best - rel && (n < 20 ? raw >= smallAbs : (raw >= minAbs && (s - mean) / std >= z))).slice(0, max);
}

// Soglie misurate con i modelli veri (dicembre 2026) su 249 note reali e 29 foto di prova:
// - multilingual-e5: i testi pertinenti stanno a z ≥ 3.1, quelli scollegati arrivano fino a z ≈ 2.9
// - SigLIP 2: le foto giuste stanno a z 2.4–4, quelle sbagliate in genere sotto 2.3
export const GATES = {
  txt: { z: 3.0, minAbs: 0.80, smallAbs: 0.85, rel: 0.05 },
  img: { z: 2.4, minAbs: 0.075, smallAbs: 0.09, rel: 0.03 },
};

// Restituisce [{item, score, why:Set}] ordinati.
// qv = { txt: Float32Array|null, img: Float32Array|null } (embedding della query, se i modelli sono pronti)
export function search(query, qv = {}, { type = null } = {}) {
  const lists = [];
  const why = new Map();
  const mark = (id, w) => { if (!why.has(id)) why.set(id, new Set()); why.get(id).add(w); };

  if (!ms) rebuild();
  let ft = ms.search(query);
  if (ft.length === 0 && /\s/.test(query.trim())) {
    // nessun elemento con tutte le parole: si accettano quelli con le parole più importanti,
    // ma solo se il punteggio è vicino al migliore
    ft = ms.search(query, { combineWith: 'OR' });
    const top = ft[0]?.score || 0;
    ft = ft.filter(r => r.score >= top * 0.6);
  }
  // le corrispondenze esatte contano di più
  lists.push({ w: 1.3, ids: ft.slice(0, 60).map(r => r.id) });
  ft.slice(0, 60).forEach(r => mark(r.id, 'parole'));

  if (qv.txt) {
    const keep = gate(rank('txt', qv.txt, 0), GATES.txt);
    lists.push({ w: 0.9, ids: keep.map(([id]) => id) });
    keep.forEach(([id]) => mark(id, 'significato'));
  }
  let weak = [];
  if (qv.img) {
    const all = rank('img', qv.img, 0);
    const keep = gate(all, GATES.img);
    lists.push({ w: 1.0, ids: keep.map(([id]) => id) });
    keep.forEach(([id]) => mark(id, 'immagine'));
    // Foto "forse": prime in classifica ma senza un distacco netto. Con le parole singole
    // (es. "mondrian", "quadro") il modello spesso indovina ma con poco margine: le si mostra
    // a parte, così non si perdono e non inquinano i risultati sicuri.
    weak = weakMatches(all, new Set(keep.map(([id]) => id)));
  }

  const score = new Map();
  for (const { w, ids } of lists) {
    ids.forEach((id, i) => score.set(id, (score.get(id) || 0) + w / (20 + i)));
  }
  const res = [...score.entries()]
    .map(([id, s]) => ({ item: items.get(id), score: s, why: why.get(id) }))
    .filter(r => r.item && (!type || r.item.type === type));
  res.sort((a, b) => b.score - a.score);
  const out = res.slice(0, 80);
  const shown = new Set(out.map(r => r.item.id));
  out.weak = weak.filter(id => !shown.has(id)).map(id => items.get(id))
    .filter(it => it && (!type || it.type === type));
  return out;
}

function weakMatches(all, exclude) {
  if (!all.length) return [];
  const n = all.length;
  const mean = all.reduce((a, [, s]) => a + s, 0) / n;
  const std = Math.sqrt(all.reduce((a, [, s]) => a + (s - mean) ** 2, 0) / n) || 1e-6;
  return all.slice(0, 4)
    .filter(([id, s, raw = s]) => !exclude.has(id) && raw >= 0.065 && (n < 20 || (s - mean) / std >= 1.8))
    .map(([id]) => id);
}

// Elementi vicini alla "media" di un gruppo (per suggerire foto da aggiungere a una raccolta).
export function nearestToCentroid(kind, ids, exclude, k = 12) {
  const vs = ids.map(id => vecs[kind].get(id)?.v).filter(Boolean);
  if (!vs.length) return [];
  const c = new Float32Array(vs[0].length);
  for (const v of vs) for (let i = 0; i < c.length; i++) c[i] += v[i];
  let n = 0; for (const x of c) n += x * x; n = Math.sqrt(n) || 1;
  for (let i = 0; i < c.length; i++) c[i] /= n;
  const all = [];
  for (const [id, e] of vecs[kind]) if (!exclude.has(id) && items.has(id)) all.push([id, dot(c, e.v)]);
  if (!all.length) return [];
  all.sort((a, b) => b[1] - a[1]);
  const mean = all.reduce((a, [, s]) => a + s, 0) / all.length;
  const std = Math.sqrt(all.reduce((a, [, s]) => a + (s - mean) ** 2, 0) / all.length) || 1e-6;
  return all.filter(([, s]) => all.length < 10 ? s >= 0.6 : (s - mean) / std >= 1.2).slice(0, k).map(([id]) => id);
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
    const all = rank(kind === 'img' ? 'imgimg' : kind, e.v, 0, item.id);
    const g = kind === 'txt' ? { z: 3.0, minAbs: 0.80, smallAbs: 0.88, rel: 0.08, max: 12 } : { z: 2.5, minAbs: 0.5, smallAbs: 0.75, rel: 0.2, max: 12 };
    gate(all, g).forEach(([id], i) => score.set(id, (score.get(id) || 0) + w / (10 + i)));
  };
  add('img', 1); add('txt', 1);
  return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([id]) => items.get(id)).filter(Boolean);
}
