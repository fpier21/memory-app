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
// Accetta lo zip di Google Takeout (anche più zip insieme) oppure i file .json/.html + immagini.
// Legge il formato JSON; se manca, ripiega sulle pagine HTML che Takeout mette accanto.

async function readEntries(files, diag) {
  const entries = [];
  for (const f of files) {
    diag.files.push(`${f.name || '(senza nome)'} · ${f.type || 'tipo ?'} · ${Math.round((f.size || 0) / 1024)} kB`);
    if (await isZip(f)) {
      const zip = await JSZip.loadAsync(f);
      zip.forEach((path, e) => {
        if (e.dir) return;
        entries.push({ path, getBlob: () => e.async('blob'), getText: () => e.async('string') });
      });
    } else {
      entries.push({ path: f.name || '', getBlob: async () => f, getText: () => f.text() });
    }
  }
  return entries;
}

const usec = v => (v ? Math.round(Number(v) / 1000) : null);

function fromJson(n) {
  if (!n || typeof n !== 'object') return null;
  if (n.textContent === undefined && n.listContent === undefined && n.title === undefined && n.attachments === undefined) return null;
  return {
    title: n.title || '',
    text: n.textContent || '',
    list: Array.isArray(n.listContent) ? n.listContent.map(l => ({ text: l.text || '', checked: !!l.isChecked })) : [],
    links: (n.annotations || []).filter(a => a.url).map(a => ({ url: a.url, title: a.title || a.url })),
    labels: (n.labels || []).map(l => l.name || '').filter(Boolean),
    attachments: (n.attachments || []).map(a => ({ path: a.filePath || '', mime: a.mimetype || '' })),
    created: usec(n.createdTimestampUsec) || usec(n.userEditedTimestampUsec),
    updated: usec(n.userEditedTimestampUsec),
    trashed: !!n.isTrashed, archived: !!n.isArchived, pinned: !!n.isPinned,
  };
}

function textOfNode(el) {
  if (!el) return '';
  const c = el.cloneNode(true);
  c.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  c.querySelectorAll('p, div, li').forEach(b => b.append('\n'));
  return c.textContent.replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function dateFromName(path) {
  // es. 2026-08-12T23_20_42.512+02_00.html
  const m = base(path).match(/^(\d{4}-\d\d-\d\dT\d\d)_(\d\d)_(\d\d)(\.\d+)?([+-]\d\d)_(\d\d)/);
  return m ? Date.parse(`${m[1]}:${m[2]}:${m[3]}${m[4] || ''}${m[5]}:${m[6]}`) || null : null;
}

function fromHtml(html, path) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const note = doc.querySelector('.note');
  if (!note) return null;
  const content = note.querySelector('.content');
  const list = [...(content?.querySelectorAll('li.listitem') || [])].map(li => ({
    text: textOfNode(li.querySelector('.text')) || textOfNode(li).replace(/^[☐☑✓✔]\s*/, ''),
    checked: li.classList.contains('checked') || /[☑✓✔]/.test(li.querySelector('.bullet')?.textContent || ''),
  }));
  let text = '';
  if (content) {
    const c = content.cloneNode(true);
    c.querySelectorAll('ul.list').forEach(u => u.remove());
    text = textOfNode(c);
  }
  const when = dateFromName(path);
  return {
    title: textOfNode(note.querySelector('.title')),
    text, list,
    links: [...note.querySelectorAll('a.annotation, .chip.annotation a, a.chip')].filter(a => a.href && /^https?:/.test(a.getAttribute('href') || ''))
      .map(a => ({ url: a.getAttribute('href'), title: textOfNode(a.querySelector('.annotation-text')) || a.getAttribute('href') })),
    labels: [...note.querySelectorAll('.label-name')].map(x => x.textContent.trim()).filter(Boolean),
    attachments: [...note.querySelectorAll('.attachments img, .attachments a')].map(x => ({ path: x.getAttribute('src') || x.getAttribute('href') || '', mime: '' })).filter(a => a.path && !a.path.startsWith('data:')),
    created: when, updated: when,
    trashed: note.classList.contains('trashed'), archived: !!note.querySelector('.archived'), pinned: false,
  };
}

export async function importKeep(files, onProgress = () => { }) {
  await persist();
  const diag = { files: [], entries: 0, json: 0, html: 0, images: 0, parseErrors: 0, sample: [], format: '', firstError: '' };
  const entries = await readEntries(files, diag);
  diag.entries = entries.length;
  diag.sample = entries.slice(0, 4).map(e => e.path);
  const isJson = e => /\.json$/i.test(e.path);
  const isHtml = e => /\.html?$/i.test(e.path);
  diag.json = entries.filter(isJson).length;
  diag.html = entries.filter(isHtml).length;
  diag.images = entries.filter(e => IMG_EXT.test(e.path)).length;

  const inKeep = e => /(^|\/)keep\//i.test(e.path);
  let sources = entries.filter(e => isJson(e) && inKeep(e));
  if (!sources.length) sources = entries.filter(e => isJson(e) && !/(^|\/)(labels|archive_browser)[^/]*$/i.test(e.path));
  diag.format = 'json';

  const byBase = new Map(), byStem = new Map();
  for (const e of entries) { byBase.set(base(e.path).toLowerCase(), e); byStem.set(stem(e.path), e); }
  const already = new Set([...items.values()].map(i => i.keepId).filter(Boolean));
  const res = { notes: 0, photos: 0, skipped: 0, trashed: 0, errors: 0, other: 0, diag };

  const parsed = [];
  for (const e of sources) {
    try {
      const txt = (await e.getText()).replace(/^\uFEFF/, '');
      const n = fromJson(JSON.parse(txt));
      if (n) parsed.push([e, n]);
    } catch (err) { diag.parseErrors++; diag.firstError ||= `${base(e.path)}: ${err.message}`; }
  }
  // niente JSON utilizzabile: si usano le pagine HTML
  if (!parsed.length) {
    let htmls = entries.filter(e => isHtml(e) && inKeep(e));
    if (!htmls.length) htmls = entries.filter(e => isHtml(e) && !/archive_browser/i.test(e.path));
    diag.format = htmls.length ? 'html' : 'nessuno';
    for (const e of htmls) {
      try {
        const n = fromHtml(await e.getText(), e.path);
        if (n) parsed.push([e, n]);
      } catch (err) { diag.parseErrors++; diag.firstError ||= `${base(e.path)}: ${err.message}`; }
    }
  }

  let i = 0;
  for (const [src, n] of parsed) {
    onProgress(++i, parsed.length);
    if (n.trashed) { res.trashed++; continue; }
    const keepId = 'keep:' + stem(src.path);
    if (already.has(keepId) || already.has('keep:' + base(src.path))) { res.skipped++; continue; }
    try {
      const created = n.created || Date.now();
      const updated = n.updated || created;
      const parts = [];
      if (n.text.trim()) parts.push(n.text.trim());
      if (n.list.length) parts.push(n.list.map(l => `- [${l.checked ? 'x' : ' '}] ${l.text.replace(/\n/g, ' ')}`).join('\n'));
      for (const a of n.links) parts.push(`[${a.title}](${a.url})`);
      const tags = n.labels.map(l => l.trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean);
      if (n.archived) tags.push('archivio-keep');

      const note = await createNote({ title: n.title.trim(), body: parts.join('\n\n'), tags, created, updated, source: 'keep', pinned: n.pinned });
      const embeds = [];
      for (const att of n.attachments) {
        const e = byBase.get(base(att.path).toLowerCase()) || byStem.get(stem(att.path));
        if (!e) continue;
        const mime = att.mime || mimeOf(e.path);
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
      await update(note, { body, keepId });
      note.updated = updated;
      await db.put('items', note);
      res.notes++;
    } catch (err) {
      console.error(err); res.errors++;
      diag.firstError ||= String(err.message || err);
    }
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

// Contenuti arrivati con "Condividi" da altre app. Ogni file è gestito a sé:
// se uno non va, gli altri vengono importati comunque.
export async function importShared(entry, onProgress = () => { }) {
  const created = [], errors = [];
  let dup = 0;
  const files = entry.files || [];
  for (const [i, f] of files.entries()) {
    onProgress(i + 1, files.length);
    try {
      if ((f.type || '').startsWith('image/') || IMG_EXT.test(f.name || '')) {
        const { item, duplicate } = await addPhoto(f, { source: 'share' });
        duplicate ? dup++ : created.push(item);
      } else if (/\.(md|txt)$/i.test(f.name || '') || (f.type || '').startsWith('text/')) {
        const body = await f.text();
        created.push(await createNote({ title: (f.name || '').replace(/\.[^.]+$/, ''), body, source: 'share' }));
      }
    } catch (e) {
      console.error('import condiviso', f.name, e);
      errors.push(`${f.name || 'file'}: ${e.message || e}`);
    }
    await new Promise(r => setTimeout(r, 0));
  }
  const text = [entry.text, entry.url && !(entry.text || '').includes(entry.url) ? entry.url : ''].filter(Boolean).join('\n\n').trim();
  if (text) {
    if (created.length === 1 && created[0].type === 'photo') {
      await update(created[0], { body: text });
    } else {
      created.push(await createNote({ title: entry.title || '', body: text, source: 'share' }));
    }
  }
  return { created, errors, dup };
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
