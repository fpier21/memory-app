// Import (Google Keep, Markdown/Obsidian, file condivisi) ed export (vault compatibile Obsidian).
import { JSZip } from '../vendor/libs.js';
import * as store from './store.js';
import { items, addPhoto, createNote, update, getBlob } from './store.js';
import * as db from './db.js';

const IMG_EXT = /\.(jpe?g|png|gif|webp|bmp|avif|heic|heif)$/i;
const stem = p => p.split('/').pop().replace(/\.[^.]+$/, '').toLowerCase();
const base = p => p.split('/').pop();

export async function persist() {
  try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch { }
  return false;
}

// Su Android il file scelto può arrivare senza estensione o con un tipo generico:
// riconosciamo lo zip dai primi byte ("PK\x03\x04").
async function isZip(f) {
  if (/\.zip$/i.test(f.name || '') || /zip/i.test(f.type || '')) return true;
  try {
    const b = new Uint8Array(await f.slice(0, 4).arrayBuffer());
    return b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
  } catch { return false; }
}

function mimeOf(name) {
  const e = name.split('.').pop().toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif' }[e] || 'application/octet-stream';
}

// ---------------- Google Keep ----------------
// Accetta lo zip di Google Takeout oppure i file .json (+ immagini) selezionati a mano.
export async function importKeep(files, onProgress = () => { }) {
  await persist();
  const entries = []; // {path, getBlob, getText}
  for (const f of files) {
    if (await isZip(f)) {
      const zip = await JSZip.loadAsync(f);
      zip.forEach((path, e) => {
        if (e.dir) return;
        entries.push({ path, getBlob: () => e.async('blob'), getText: () => e.async('string') });
      });
    } else {
      entries.push({ path: f.name, getBlob: async () => f, getText: () => f.text() });
    }
  }
  let jsons = entries.filter(e => /\.json$/i.test(e.path) && /(^|\/)keep\//i.test(e.path));
  if (!jsons.length) jsons = entries.filter(e => /\.json$/i.test(e.path));
  const byBase = new Map(), byStem = new Map();
  for (const e of entries) { byBase.set(base(e.path).toLowerCase(), e); byStem.set(stem(e.path), e); }

  const already = new Set([...items.values()].map(i => i.keepId).filter(Boolean));
  const res = { notes: 0, photos: 0, skipped: 0, trashed: 0, errors: 0, other: 0 };
  let i = 0;
  for (const je of jsons) {
    i++;
    onProgress(i, jsons.length);
    let n;
    try { n = JSON.parse(await je.getText()); } catch { res.errors++; continue; }
    if (!n || (n.textContent === undefined && n.listContent === undefined && n.title === undefined)) continue;
    if (n.isTrashed) { res.trashed++; continue; }
    const keepId = 'keep:' + base(je.path);
    if (already.has(keepId)) { res.skipped++; continue; }

    const created = n.createdTimestampUsec ? Math.round(n.createdTimestampUsec / 1000) : (n.userEditedTimestampUsec ? Math.round(n.userEditedTimestampUsec / 1000) : Date.now());
    const updated = n.userEditedTimestampUsec ? Math.round(n.userEditedTimestampUsec / 1000) : created;
    const parts = [];
    if (n.textContent) parts.push(n.textContent.trim());
    if (Array.isArray(n.listContent) && n.listContent.length) {
      parts.push(n.listContent.map(l => `- [${l.isChecked ? 'x' : ' '}] ${(l.text || '').replace(/\n/g, ' ')}`).join('\n'));
    }
    if (Array.isArray(n.annotations)) {
      for (const a of n.annotations) if (a.url) parts.push(`[${a.title || a.url}](${a.url})`);
    }
    const tags = (n.labels || []).map(l => (l.name || '').trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean);
    if (n.isArchived) tags.push('archivio-keep');

    const title = (n.title || '').trim();
    const note = await createNote({ title, body: parts.join('\n\n'), tags, created, updated, source: 'keep', pinned: !!n.isPinned });
    note.keepId = keepId;

    const embeds = [];
    for (const att of n.attachments || []) {
      const p = att.filePath || '';
      const e = byBase.get(base(p).toLowerCase()) || byStem.get(stem(p));
      if (!e) continue;
      const mime = att.mimetype || mimeOf(e.path);
      if (!mime.startsWith('image/') && !IMG_EXT.test(e.path)) { res.other++; continue; }
      try {
        const blob = await e.getBlob();
        const file = new File([blob], base(e.path), { type: mime, lastModified: created });
        const { item: ph, duplicate } = await addPhoto(file, { title: `${note.title} – foto ${embeds.length + 1}`, created, source: 'keep', tags });
        if (!duplicate) res.photos++;
        embeds.push(`![[${ph.title}]]`);
      } catch (err) { console.error(err); res.errors++; }
    }
    const body = [parts.join('\n\n'), embeds.join('\n')].filter(Boolean).join('\n\n');
    note.updated = updated;
    await update(note, { body, keepId });
    note.updated = updated;
    await db.put('items', note);
    res.notes++;
  }
  return res;
}

// ---------------- Markdown / Obsidian ----------------
function parseFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  let key = null;
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (kv) { key = kv[1]; meta[key] = kv[2].trim(); continue; }
    const li = line.match(/^\s*-\s*(.+)$/);
    if (li && key) { if (!Array.isArray(meta[key])) meta[key] = meta[key] ? [meta[key]] : []; meta[key].push(li[1].trim()); }
  }
  return { meta, body: text.slice(m[0].length) };
}

function listOf(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  return v.replace(/^\[|\]$/g, '').split(',').map(s => s.trim()).filter(Boolean);
}

// File .md/.txt, immagini, oppure uno zip (es. un vault Obsidian o un export di Memoria).
export async function importFiles(files, onProgress = () => { }) {
  await persist();
  const entries = [];
  for (const f of files) {
    if (await isZip(f)) {
      const zip = await JSZip.loadAsync(f);
      zip.forEach((path, e) => {
        if (e.dir || /(^|\/)\.(obsidian|trash)\//.test(path) || /(^|\/)\./.test(base(path))) return;
        entries.push({ path, getBlob: () => e.async('blob'), getText: () => e.async('string'), lastModified: e.date?.getTime() });
      });
    } else entries.push({ path: f.name, getBlob: async () => f, getText: () => f.text(), lastModified: f.lastModified, type: f.type });
  }
  const res = { notes: 0, photos: 0, skipped: 0, errors: 0 };
  // prima le immagini, così i link ![[foto.jpg]] nelle note trovano subito la foto
  const imgs = entries.filter(e => IMG_EXT.test(e.path) || (e.type || '').startsWith('image/'));
  const mds = entries.filter(e => /\.(md|markdown|txt)$/i.test(e.path));
  const schede = new Map(); // nome file immagine -> testo della scheda (export di Memoria)
  let i = 0; const tot = imgs.length + mds.length;
  for (const e of imgs) {
    onProgress(++i, tot);
    try {
      const blob = await e.getBlob();
      const file = new File([blob], base(e.path), { type: e.type || mimeOf(e.path), lastModified: e.lastModified || Date.now() });
      const { duplicate } = await addPhoto(file, { source: 'import' });
      duplicate ? res.skipped++ : res.photos++;
    } catch (err) { console.error(err); res.errors++; }
  }
  for (const e of mds) {
    onProgress(++i, tot);
    try {
      const text = await e.getText();
      const { meta, body } = parseFrontmatter(text);
      const title = stem(e.path) === 'readme' ? base(e.path) : base(e.path).replace(/\.(md|markdown|txt)$/i, '');
      const created = Date.parse(meta.created || meta.date || '') || e.lastModified || Date.now();
      const updated = Date.parse(meta.updated || '') || created;
      const tags = listOf(meta.tags).map(t => t.replace(/^#/, '').toLowerCase());
      if (meta.memoria === 'photo' && meta.file) { schede.set(meta.file.toLowerCase(), { title, body, tags, created }); continue; }
      if (store.findByTitle(title) && (store.findByTitle(title).body || '') === body.trim()) { res.skipped++; continue; }
      await createNote({ title, body: body.trim(), tags, created, updated, source: 'import' });
      res.notes++;
    } catch (err) { console.error(err); res.errors++; }
  }
  // schede delle foto (da un export di Memoria): ripristina titolo, descrizione e tag
  for (const [fname, s] of schede) {
    const ph = [...items.values()].find(it => it.type === 'photo' && (it.name || '').toLowerCase() === fname);
    if (!ph) continue;
    const desc = s.body.replace(/^!\[\[[^\]]+\]\]\s*/m, '').replace(/\n> \[!note\]- Testo nella foto[\s\S]*$/, '').trim();
    await update(ph, { title: s.title, body: desc, tags: s.tags, created: s.created });
  }
  return res;
}

// Contenuti arrivati con "Condividi" da altre app.
export async function importShared(entry) {
  const created = [];
  for (const f of entry.files || []) {
    if ((f.type || '').startsWith('image/') || IMG_EXT.test(f.name || '')) {
      const { item } = await addPhoto(f, { source: 'share' });
      created.push(item);
    } else if (/\.(md|txt)$/i.test(f.name || '') || (f.type || '').startsWith('text/')) {
      const body = await f.text();
      created.push(await createNote({ title: (f.name || '').replace(/\.[^.]+$/, ''), body, source: 'share' }));
    }
  }
  const text = [entry.text, entry.url && !(entry.text || '').includes(entry.url) ? entry.url : ''].filter(Boolean).join('\n\n').trim();
  if (text) {
    if (created.length === 1 && created[0].type === 'photo') {
      await update(created[0], { body: text });
    } else {
      created.push(await createNote({ title: entry.title || '', body: text, source: 'share' }));
    }
  }
  return created;
}

// ---------------- Export ----------------
const safe = s => (s || 'senza titolo').replace(/[\\/:*?"<>|#^\[\]]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || 'senza titolo';
const iso = ts => new Date(ts || Date.now()).toISOString();

export async function exportZip(onProgress = () => { }) {
  const zip = new JSZip();
  const root = zip.folder('Memoria');
  const usedNames = new Set();
  const uniq = (name) => {
    let n = name, k = 2;
    const dot = name.lastIndexOf('.');
    while (usedNames.has(n.toLowerCase())) n = dot > 0 ? `${name.slice(0, dot)} ${k++}${name.slice(dot)}` : `${name} ${k++}`;
    usedNames.add(n.toLowerCase());
    return n;
  };
  const all = [...items.values()];
  let i = 0;
  for (const it of all) {
    onProgress(++i, all.length);
    const tags = store.allTags(it);
    const fm = ['---', `created: ${iso(it.created)}`, `updated: ${iso(it.updated)}`];
    if (tags.length) fm.push('tags:', ...tags.map(t => `  - ${t}`));
    if (it.type === 'photo') {
      const blob = await getBlob(it.blobKey);
      const ext = (it.name || '').match(/\.[a-z0-9]+$/i)?.[0] || '.jpg';
      const fname = uniq(safe((it.name || it.title).replace(/\.[a-z0-9]+$/i, '')) + ext);
      if (blob) root.file('allegati/' + fname, blob);
      fm.push('memoria: photo', `file: ${fname}`);
      if (it.gps) fm.push(`location: "${it.gps.lat}, ${it.gps.lon}"`);
      fm.push('---');
      let md = `${fm.join('\n')}\n![[${fname}]]\n\n${it.body || ''}`;
      if (it.ocr) md += `\n\n> [!note]- Testo nella foto\n${it.ocr.split('\n').map(l => '> ' + l).join('\n')}\n`;
      root.file(uniq(safe(it.title) + '.md'), md);
    } else {
      fm.push('---');
      root.file(uniq(safe(it.title) + '.md'), `${fm.join('\n')}\n${it.body || ''}\n`);
    }
  }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}
