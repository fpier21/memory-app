// Modello dati in memoria + persistenza. Ogni elemento è una nota o una foto.
// Una foto ha anche titolo, descrizione (markdown) e tag: è la sua "scheda".
import * as db from './db.js';
import { exifr } from '../vendor/libs.js';

export const items = new Map();
const listeners = new Set();

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(kind, item) { for (const fn of listeners) { try { fn(kind, item); } catch (e) { console.error(e); } } }

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function loadAll() {
  const all = await db.getAll('items');
  items.clear();
  for (const it of all) items.set(it.id, it);
  return items;
}

// ---------- titoli, link, tag ----------

const LINK_RE = /(!?)\[\[([^\]\n]+?)\]\]/g;

export function linkTarget(raw) {
  return raw.split('|')[0].split('#')[0].trim();
}

export function parseLinks(body) {
  const out = [];
  if (!body) return out;
  for (const m of body.matchAll(LINK_RE)) out.push({ embed: m[1] === '!', target: linkTarget(m[2]) });
  return out;
}

const TAG_RE = /(^|[\s(])#([\p{L}\p{N}_\-/]*\p{L}[\p{L}\p{N}_\-/]*)/gu;

export function parseTags(body) {
  const out = new Set();
  if (!body) return [];
  // ignora blocchi di codice
  const clean = body.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
  for (const m of clean.matchAll(TAG_RE)) out.add(m[2].toLowerCase());
  return [...out];
}

export function allTags(it) {
  const s = new Set((it.tags || []).map(t => t.toLowerCase()));
  for (const t of parseTags(it.body)) s.add(t);
  return [...s];
}

export function findByTitle(title) {
  if (!title) return null;
  const t = title.trim().toLowerCase();
  for (const it of items.values()) if ((it.title || '').toLowerCase() === t) return it;
  // compatibilità Obsidian: [[foto.jpg]] può riferirsi al nome file originale
  for (const it of items.values()) if (it.type === 'photo' && (it.name || '').toLowerCase() === t) return it;
  return null;
}

export function uniqueTitle(base, excludeId = null) {
  base = (base || '').trim() || 'Senza titolo';
  base = base.replace(/[\[\]|#^\n]/g, ' ').replace(/\s+/g, ' ').trim();
  let title = base, n = 2;
  const taken = () => { const f = findByTitle(title); return f && f.id !== excludeId; };
  while (taken()) title = `${base} (${n++})`;
  return title;
}

export function backlinks(item) {
  const t = (item.title || '').toLowerCase();
  const name = (item.name || '').toLowerCase();
  const out = [];
  for (const it of items.values()) {
    if (it.id === item.id) continue;
    if (parseLinks(it.body).some(l => { const x = l.target.toLowerCase(); return x === t || (name && x === name); })) out.push(it);
  }
  return out;
}

export function outlinks(item) {
  const out = [];
  const seen = new Set();
  for (const l of parseLinks(item.body)) {
    const it = findByTitle(l.target);
    if (it && !seen.has(it.id) && it.id !== item.id) { seen.add(it.id); out.push(it); }
  }
  return out;
}

// ---------- CRUD ----------

export async function createNote({ title, body = '', tags = [], created, updated, source = 'app', pinned = false } = {}) {
  const now = Date.now();
  const it = {
    id: uid(), type: 'note',
    title: uniqueTitle(title || firstLine(body) || dateTitle(created || now)),
    body, tags, created: created || now, updated: updated || created || now, source, pinned,
  };
  items.set(it.id, it);
  await db.put('items', it);
  emit('add', it);
  return it;
}

function firstLine(body) {
  const l = (body || '').split('\n').map(s => s.replace(/^#+\s*/, '').trim()).find(Boolean);
  if (!l) return '';
  if (l.length <= 60) return l;
  const cut = l.slice(0, 60);
  const sp = cut.lastIndexOf(' ');
  return (sp > 30 ? cut.slice(0, sp) : cut).replace(/[\s,;:.\-–(]+$/, '') + '…';
}

export function dateTitle(ts) {
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
}

async function sha256(buf) {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function drawToJpeg(src, w, h) {
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d').drawImage(src, 0, 0, w, h);
    return c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
  }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(src, 0, 0, w, h);
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('toBlob vuoto'))), 'image/jpeg', 0.82));
}

const fit = (width, height, max) => {
  const k = Math.min(1, max / Math.max(width, height));
  return [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))];
};

// Dimensioni di un JPEG lette dall'intestazione, senza decodificare l'immagine.
export function jpegSize(buf) {
  try {
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o + 9 < v.byteLength) {
      if (v.getUint8(o) !== 0xFF) { o++; continue; }
      const m = v.getUint8(o + 1);
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
        return { height: v.getUint16(o + 5), width: v.getUint16(o + 7) };
      }
      o += 2 + v.getUint16(o + 2);
    }
  } catch { /* non è un JPEG valido */ }
  return null;
}

// Miniatura che non esaurisce la memoria: le foto dei telefoni arrivano a 50–200 MP
// (una decodifica completa occupa centinaia di MB). Quando si conoscono le dimensioni si
// chiede al browser di decodificare direttamente in piccolo; la decodifica completa è l'ultima risorsa.
// dims = { width, height } già orientate (opzionale).
export async function makeThumb(blob, max = 512, dims = null) {
  const errors = [];
  // 1) decodifica già ridotta, con le proporzioni giuste
  if (dims?.width && dims?.height) {
    try {
      const [w, h] = fit(dims.width, dims.height, max);
      const bmp = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
      const thumb = await drawToJpeg(bmp, bmp.width, bmp.height);
      bmp.close?.();
      return { thumb, width: dims.width, height: dims.height };
    } catch (e) { errors.push('ridotta: ' + (e?.message || e)); }
  }
  // 2) tramite <img>: Chrome decodifica alla dimensione che serve per disegnare
  if (typeof Image !== 'undefined') {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      const width = img.naturalWidth, height = img.naturalHeight;
      const [w, h] = fit(width, height, max);
      const thumb = await drawToJpeg(img, w, h);
      img.src = '';
      return { thumb, width, height };
    } catch (e) { errors.push('img: ' + (e?.message || e)); }
    finally { URL.revokeObjectURL(url); }
  }
  // 3) decodifica completa
  try {
    const bmp = await createImageBitmap(blob);
    const { width, height } = bmp;
    const [w, h] = fit(width, height, max);
    const thumb = await drawToJpeg(bmp, w, h);
    bmp.close?.();
    return { thumb, width, height };
  } catch (e) { errors.push('bitmap: ' + (e?.message || e)); }
  throw new Error(errors.join(' | '));
}

// Nomi senza significato (es. "1000154102", "IMG_20250814_194210"): meglio un titolo con la data.
export function isGenericName(name) {
  const st = stripExt(name || '');
  return /^\d{5,}$/.test(st) || /^(img|pxl|dsc|dcim|image|photo|foto|screenshot|scr|mvimg|wp)[_\- ]?\d/i.test(st) || /^[0-9a-f-]{20,}$/i.test(st);
}

const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
export function photoTitle(name, ts) {
  const d = new Date(ts || Date.now());
  const p = n => String(n).padStart(2, '0');
  const kind = /screenshot|^scr/i.test(name || '') ? 'Screenshot' : 'Foto';
  return `${kind} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}.${p(d.getMinutes())}`;
}

// Aggiunge una foto. Se esiste già (stesso contenuto) restituisce quella esistente.
export async function addPhoto(file, { title, created, body = '', tags = [], source = 'app', name } = {}) {
  const buf = await file.arrayBuffer();
  const hash = await sha256(buf);
  const dup = (await db.getAllByIndex('items', 'hash', hash))[0];
  if (dup) return { item: items.get(dup.id) || dup, duplicate: true };

  const fname = name || file.name || 'foto.jpg';
  let meta = {};
  try {
    meta = (await exifr.parse(buf, { gps: true, interop: false, ifd1: false })) || {};
  } catch { /* nessun EXIF */ }
  const taken = meta.DateTimeOriginal || meta.CreateDate;
  const takenAt = taken instanceof Date && !isNaN(taken) ? taken.getTime() : null;

  // si lavora sui byte già letti: rileggere il file del selettore Android a volte fallisce
  const original = new Blob([buf], { type: file.type || 'image/jpeg' });
  let dims = jpegSize(buf);
  if (dims && [5, 6, 7, 8].includes(meta.Orientation)) dims = { width: dims.height, height: dims.width };
  let thumb = null, width = null, height = null, thumbError = null;
  try { ({ thumb, width, height } = await makeThumb(original, 512, dims)); } catch (e) { thumbError = String(e.message || e).slice(0, 300); }
  // un file che nessun metodo riesce a leggere non è una foto utilizzabile (tranne HEIC: è una
  // foto vera che Chrome non sa mostrare, la si conserva per l'export)
  if (thumbError && !/hei[cf]/i.test(file.type || fname)) throw new Error('immagine illeggibile o danneggiata');

  const id = uid();
  const blobKey = 'o_' + id, thumbKey = thumb ? 't_' + id : null;
  const when = created || takenAt || file.lastModified || Date.now();
  const it = {
    id, type: 'photo',
    title: uniqueTitle(title || (isGenericName(fname) ? photoTitle(fname, when) : stripExt(fname))),
    name: fname, body, tags,
    created: when, updated: Date.now(), source,
    blobKey, thumbKey, mime: file.type || 'image/jpeg', size: file.size,
    width, height, takenAt,
    gps: (typeof meta.latitude === 'number' && typeof meta.longitude === 'number') ? { lat: meta.latitude, lon: meta.longitude } : null,
    camera: [meta.Make, meta.Model].filter(Boolean).join(' ') || null,
    hash, ocr: null, ocrDone: false, thumbError,
  };
  await db.put('blobs', { id: blobKey, blob: original });
  if (thumb) await db.put('blobs', { id: thumbKey, blob: thumb });
  items.set(id, it);
  await db.put('items', it);
  emit('add', it);
  return { item: it, duplicate: false };
}

function stripExt(n) { return n.replace(/\.[a-z0-9]{2,5}$/i, ''); }

// Sistema le foto aggiunte con versioni precedenti: miniature mancanti e titoli numerici.
export async function repairPhotos() {
  let fixed = 0;
  for (const it of [...items.values()]) {
    if (it.type !== 'photo') continue;
    let dirty = false;
    if ('unsupported' in it) { delete it.unsupported; dirty = true; }
    if (!it.thumbKey) {
      const original = await getBlob(it.blobKey);
      if (original) {
        try {
          const { thumb, width, height } = await makeThumb(original);
          it.thumbKey = 't_' + it.id;
          await db.put('blobs', { id: it.thumbKey, blob: thumb });
          if (width) { it.width = width; it.height = height; }
          it.thumbError = null;
          dirty = true;
        } catch (e) { it.thumbError = String(e.message || e).slice(0, 300); dirty = true; }
      }
    }
    if (dirty) { await db.put('items', it); emit('update', it); fixed++; }
    if (it.title === stripExt(it.name || '') && isGenericName(it.name)) {
      await update(it, { title: photoTitle(it.name, it.takenAt || it.created) });
      fixed++;
    }
  }
  return fixed;
}

export async function update(item, patch) {
  const oldTitle = item.title;
  if (patch.title !== undefined && patch.title !== oldTitle) {
    patch.title = uniqueTitle(patch.title, item.id);
  }
  Object.assign(item, patch, { updated: Date.now() });
  await db.put('items', item);
  emit('update', item);
  if (patch.title !== undefined && patch.title !== oldTitle) await renameLinks(oldTitle, item.title);
  return item;
}

// Quando un titolo cambia, aggiorna i [[link]] nelle altre schede (come Obsidian).
async function renameLinks(oldTitle, newTitle) {
  const o = oldTitle.toLowerCase();
  for (const it of items.values()) {
    if (!it.body || !it.body.includes('[[')) continue;
    let changed = false;
    const body = it.body.replace(LINK_RE, (m, bang, inner) => {
      const parts = inner.split('|');
      const head = parts[0];
      const [target, ...hash] = head.split('#');
      if (target.trim().toLowerCase() !== o) return m;
      changed = true;
      const rebuilt = [newTitle, ...hash].join('#') + (parts.length > 1 ? '|' + parts.slice(1).join('|') : '');
      return `${bang}[[${rebuilt}]]`;
    });
    if (changed) {
      it.body = body;
      await db.put('items', it);
      emit('update', it);
    }
  }
}

export async function remove(item) {
  await db.deleteItem(item);
  items.delete(item.id);
  emit('remove', item);
}

const urlCache = new Map();
export async function blobURL(key) {
  if (!key) return null;
  if (urlCache.has(key)) return urlCache.get(key);
  const r = await db.get('blobs', key);
  if (!r) return null;
  const u = URL.createObjectURL(r.blob);
  urlCache.set(key, u);
  return u;
}

export async function getBlob(key) {
  const r = key ? await db.get('blobs', key) : null;
  return r ? r.blob : null;
}

// Testo usato per la ricerca e per gli embedding di testo.
export function textOf(it) {
  return [it.title, it.body, it.ocr].filter(Boolean).join('\n');
}
