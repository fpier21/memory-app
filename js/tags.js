// Tag e raccolte. Una raccolta è un tag (come in Obsidian); un elemento può stare in più raccolte.
// Le sotto-raccolte usano la barra: "piante/kalanchoe" sta dentro "piante".
// "In attesa" non è un tag: sono semplicemente le foto che non hanno ancora una raccolta.
import { items, allTags, update } from './store.js';
import * as search from './search.js';
import { toEnglish } from './dict-it-en.js';

export const PENDING = 'in-attesa';

export function normTag(t) {
  return (t || '').trim().replace(/^#+/, '').toLowerCase()
    .split('/').map(p => p.trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_\-]/gu, '').replace(/^-+|-+$/g, ''))
    .filter(Boolean).join('/');
}

export const tagLabel = t => (t === PENDING ? 'In attesa' : t.split('/').join(' › '));
export const tagName = t => (t === PENDING ? 'In attesa' : t.split('/').pop());
export const parentOf = t => (t.includes('/') ? t.slice(0, t.lastIndexOf('/')) : null);

// tag "veri" di un elemento (senza il vecchio segnaposto "in-attesa")
export const realTags = it => allTags(it).filter(t => t !== PENDING);
export const isPending = it => it.type === 'photo' && realTags(it).length === 0;

// appartiene a una raccolta anche chi sta in una sua sotto-raccolta
const inTag = (it, t) => realTags(it).some(x => x === t || x.startsWith(t + '/'));

export function withTag(tag) {
  const t = normTag(tag);
  if (t === PENDING) return [...items.values()].filter(isPending);
  return [...items.values()].filter(it => inTag(it, t));
}

const prefixes = t => { const p = t.split('/'); return p.map((_, i) => p.slice(0, i + 1).join('/')); };

// Tutti i nomi di raccolta esistenti, compresi i "genitori" impliciti (piante/kalanchoe → piante).
export function allCollections() {
  const set = new Set();
  for (const it of items.values()) for (const t of realTags(it)) for (const p of prefixes(t)) set.add(p);
  return [...set];
}

export function tagCounts() {
  const c = new Map();
  for (const it of items.values()) {
    const seen = new Set();
    for (const t of realTags(it)) for (const p of prefixes(t)) seen.add(p);
    for (const t of seen) c.set(t, (c.get(t) || 0) + 1);
  }
  return c;
}

export const topLevel = () => allCollections().filter(t => !t.includes('/'));
export const childrenOf = tag => allCollections().filter(t => parentOf(t) === tag);

// Suggerimenti per la scelta di un tag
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
  if (!t || t === PENDING) return 0;
  let n = 0;
  for (const it of list) {
    const had = it.tags || [];
    const cur = had.filter(x => x !== PENDING);
    if (realTags(it).includes(t) && cur.length === had.length) continue;
    // se si aggiunge una sotto-raccolta, il genitore esplicito non serve più (è implicito)
    const next = [...new Set([...cur.filter(x => !t.startsWith(x + '/')), t])];
    await update(it, { tags: next });
    n++;
  }
  return n;
}

const rx = t => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
// #tag nel testo (in modalità "u" il trattino fuori dalle parentesi quadre non va escapato)
const bodyTagRe = (t, deep) => new RegExp(`(^|[\\s(])#${rx(t)}${deep ? '(?:/[\\p{L}\\p{N}_\\-/]*)?' : ''}(?![\\p{L}\\p{N}_\\-/])`, 'giu');

// Toglie un tag; con deep anche le sue sotto-raccolte.
export async function removeTag(list, tag, { deep = false } = {}) {
  const t = normTag(tag);
  let n = 0;
  for (const it of list) {
    const match = x => x.toLowerCase() === t || (deep && x.toLowerCase().startsWith(t + '/'));
    if (!allTags(it).some(match)) continue;
    const tags = (it.tags || []).filter(x => !match(x));
    const body = (it.body || '').replace(bodyTagRe(t, deep), '$1').replace(/[ \t]+\n/g, '\n');
    await update(it, { tags, body });
    n++;
  }
  return n;
}

// Rinomina una raccolta e tutte le sue sotto-raccolte.
export async function renameTag(from, to) {
  const a = normTag(from), b = normTag(to);
  if (!a || !b || a === b) return 0;
  const map = x => (x === a ? b : x.startsWith(a + '/') ? b + x.slice(a.length) : x);
  let n = 0;
  for (const it of [...items.values()]) {
    if (!allTags(it).some(x => x === a || x.startsWith(a + '/'))) continue;
    const tags = [...new Set((it.tags || []).map(x => map(x.toLowerCase())))];
    const body = (it.body || '').replace(bodyTagRe(a, true), (m, pre) => pre + '#' + map(m.slice(pre.length + 1).toLowerCase()));
    await update(it, { tags, body });
    n++;
  }
  return n;
}

// Toglie il vecchio segnaposto "in-attesa" (ora "In attesa" = foto senza raccolta).
export async function migratePending() {
  for (const it of [...items.values()]) {
    if ((it.tags || []).includes(PENDING)) await update(it, { tags: it.tags.filter(x => x !== PENDING) });
  }
}

// Foto che "somigliano" a quelle di una raccolta (media dei vettori delle foto già dentro).
export function suggestForTag(tag, k = 12) {
  const members = withTag(tag);
  const inSet = new Set(members.map(m => m.id));
  const photos = members.filter(m => m.type === 'photo');
  return search.nearestToCentroid('img', photos.map(p => p.id), inSet, k).map(id => items.get(id)).filter(Boolean);
}

// ---------- ricerca tra le raccolte ----------
// I modelli piccoli non sanno che "natura" comprende "piante" (misurato: non lo distinguono
// da "musica"). Si usa quindi un piccolo vocabolario di categorie, più il dizionario
// italiano→inglese per i sinonimi (auto/macchina → car). Il vocabolario si può estendere.
const THESAURUS = `
natura: piante pianta fiori fiore alberi albero giardino orto bosco foresta montagna montagne mare lago fiume parco prato paesaggio paesaggi animali campagna escursioni trekking verde cielo tramonto alba spiaggia
piante: fiori pianta giardino orto succulente cactus kalanchoe orchidea basilico erbe semi vasi bonsai
animali: cane cani gatto gatti cucciolo uccelli pesci cavallo cavalli insetti farfalle zoo
cibo: ricette ricetta cucina piatti ristorante ristoranti pizza pasta dolci torte pane spesa colazione pranzo cena vino cocktail
arte: quadri quadro pittura dipinti mostra mostre museo musei scultura sculture fotografia disegno disegni architettura design
viaggi: viaggio vacanza vacanze gita gite città estero aereo voli hotel mare montagna weekend
casa: arredamento mobili cucina bagno camera giardino lavori ristrutturazione bollette trasloco
documenti: scontrini scontrino fatture fattura bollette ricevute contratti certificati carte passaporto patente tasse banca
soldi: spese spesa scontrini fatture bollette banca tasse budget acquisti
lavoro: ufficio riunioni progetti progetto colleghi clienti appunti presentazioni
famiglia: figli genitori nonni bambini parenti
persone: amici famiglia figli ritratti selfie
musica: concerti concerto dischi chitarra canzoni
sport: calcio corsa bici ciclismo sci scialpinismo nuoto palestra trekking arrampicata
libri: letture lettura citazioni romanzi poesia
mezzi: auto macchina moto bici treno aereo barca
salute: medico ospedale farmaci esami analisi
`;
const stem = w => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[aeiou]$/, '');
const RELATED = new Map();
for (const line of THESAURUS.trim().split('\n')) {
  const [head, rest] = line.split(':');
  RELATED.set(stem(head), new Set(rest.trim().split(/\s+/).map(stem)));
}

const words = s => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1);

// Raccolte pertinenti a una ricerca, dalla più alla meno pertinente.
export function searchCollections(query) {
  const qws = words(query);
  if (!qws.length) return [];
  const qStems = qws.map(stem);
  const related = new Set();
  for (const s of qStems) for (const r of RELATED.get(s) || []) related.add(r);
  // sinonimi attraverso l'inglese: "macchina" e "auto" diventano entrambe "car"
  const qEn = new Set(words(toEnglish(query) || ''));
  const out = [];
  for (const t of allCollections()) {
    const name = t.replace(/[/_-]/g, ' ');
    const tws = words(name), tStems = tws.map(stem);
    let score = 0;
    if (qws.every(q => tws.some(w => w.startsWith(q)))) score = 3;          // il nome inizia così
    else if (qStems.some(q => tStems.includes(q))) score = 2.5;             // stessa parola (singolare/plurale)
    else if (tStems.some(s => related.has(s))) score = 2;                   // categoria (natura → piante)
    else {
      const en = new Set(words(toEnglish(name) || ''));
      if ([...qEn].some(w => en.has(w))) score = 1.5;                        // sinonimi (auto ↔ macchina)
    }
    if (score) out.push({ tag: t, score: score - t.split('/').length * 0.01 });
  }
  return out.sort((a, b) => b.score - a.score).map(o => o.tag);
}
