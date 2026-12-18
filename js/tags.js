// Tag e raccolte: un tag è anche una "raccolta" (come una cartella, ma un elemento può
// stare in più raccolte). I tag vivono in it.tags e come #tag nel testo, come in Obsidian.
import { items, allTags, update } from './store.js';
import * as search from './search.js';

// Raccolta speciale per le foto importate a cui non hai ancora dato un tag.
export const PENDING = 'in-attesa';
export const tagLabel = t => (t === PENDING ? 'In attesa' : t);

export function normTag(t) {
  return (t || '').trim().replace(/^#+/, '').toLowerCase()
    .replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_\-/]/gu, '').replace(/^-+|-+$/g, '');
}

export function tagCounts() {
  const c = new Map();
  for (const it of items.values()) for (const t of allTags(it)) c.set(t, (c.get(t) || 0) + 1);
  return c;
}

// Tag ordinati per uso, filtrati per prefisso/sottostringa.
export function suggestTags(q = '', exclude = []) {
  const n = normTag(q);
  const ex = new Set(exclude);
  return [...tagCounts().entries()]
    .filter(([t]) => !ex.has(t) && (!n || t.includes(n)))
    .sort((a, b) => ((b[0].startsWith(n) ? 1 : 0) - (a[0].startsWith(n) ? 1 : 0)) || (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .map(([t, k]) => ({ tag: t, count: k }));
}

export async function addTag(list, tag) {
  const t = normTag(tag);
  if (!t) return 0;
  let n = 0;
  for (const it of list) {
    const cur = it.tags || [];
    // dare una raccolta vera toglie la foto da "In attesa"
    const leavesPending = t !== PENDING && cur.includes(PENDING);
    if (allTags(it).includes(t) && !leavesPending) continue;
    const next = [...new Set([...cur.filter(x => !(leavesPending && x === PENDING)), t])];
    await update(it, { tags: next });
    n++;
  }
  return n;
}

// (in modalità "u" il trattino fuori dalle parentesi quadre non va escapato)
const bodyTagRe = t => new RegExp(`(^|[\\s(])#${t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![\\p{L}\\p{N}_\\-/])`, 'giu');

export async function removeTag(list, tag) {
  const t = normTag(tag);
  let n = 0;
  for (const it of list) {
    if (!allTags(it).includes(t)) continue;
    const tags = (it.tags || []).filter(x => x.toLowerCase() !== t);
    const body = (it.body || '').replace(bodyTagRe(t), '$1').replace(/[ \t]+\n/g, '\n');
    await update(it, { tags, body });
    n++;
  }
  return n;
}

export async function renameTag(from, to) {
  const a = normTag(from), b = normTag(to);
  if (!a || !b || a === b) return 0;
  let n = 0;
  for (const it of [...items.values()]) {
    if (!allTags(it).includes(a)) continue;
    const tags = [...new Set((it.tags || []).map(x => (x.toLowerCase() === a ? b : x)))];
    const body = (it.body || '').replace(bodyTagRe(a), `$1#${b}`);
    if (!tags.includes(b) && !body.toLowerCase().includes('#' + b)) tags.push(b);
    await update(it, { tags, body });
    n++;
  }
  return n;
}

export function withTag(tag) {
  const t = normTag(tag);
  return [...items.values()].filter(it => allTags(it).includes(t));
}

// Foto che "somigliano" a quelle di una raccolta: media dei vettori delle foto già nella
// raccolta, poi le foto più vicine che non ci sono ancora.
export function suggestForTag(tag, k = 12) {
  const members = withTag(tag);
  const inSet = new Set(members.map(m => m.id));
  const photos = members.filter(m => m.type === 'photo');
  const cands = search.nearestToCentroid('img', photos.map(p => p.id), inSet, k);
  return cands.map(id => items.get(id)).filter(Boolean);
}
