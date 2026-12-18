import * as db from './db.js';
import * as store from './store.js';
import { items } from './store.js';
import * as search from './search.js';
import * as ai from './ai.js';
import * as io from './io.js';
import { renderMarkdown, plain } from './render.js';
import { mountGraph } from './graph.js';

const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = ts => ts ? new Date(ts).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const fmtDateTime = ts => ts ? new Date(ts).toLocaleString('it-IT', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const fmtBytes = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(0) + ' MB' : (b / 1e3).toFixed(0) + ' kB';

let cleanup = null;

// ---------------- toast ----------------
export function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------------- immagini lazy ----------------
const io_ = new IntersectionObserver(async (entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    io_.unobserve(e.target);
    const url = await store.blobURL(e.target.dataset.thumb);
    if (url) e.target.src = url; else e.target.classList.add('broken');
  }
}, { rootMargin: '400px' });

function hydrate(root) {
  root.querySelectorAll('img[data-thumb]:not([src])').forEach(img => io_.observe(img));
}

// ---------------- card ----------------
const WHY = { parole: 'parole', significato: 'significato', immagine: 'immagine' };
function whyBadge(why) {
  return why && why.size ? `<div class="why">${[...why].map(w => `<span class="w-${w}">${WHY[w] || w}</span>`).join('')}</div>` : '';
}

function card(it, why) {
  if (it.type === 'photo') {
    return `<a class="card photo" href="#/i/${it.id}">${whyBadge(why)}
      <img data-thumb="${esc(it.thumbKey || it.blobKey)}" alt="${esc(it.title)}" style="aspect-ratio:${it.width || 4}/${it.height || 3}">
      ${it.body ? `<div class="cap">${esc(plain(it.body, 80))}</div>` : ''}
    </a>`;
  }
  const tags = store.allTags(it).slice(0, 3);
  return `<a class="card note" href="#/i/${it.id}">${whyBadge(why)}
    ${it.pinned ? '<span class="pin" title="Fissata">●</span>' : ''}
    <h3>${esc(it.title)}</h3>
    <p>${esc(preview(it))}</p>
    ${tags.length ? `<div class="tags">${tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
  </a>`;
}

// Anteprima senza ripetere il titolo quando la nota inizia proprio con quello.
function preview(it) {
  let p = plain(it.body, 260);
  const t = (it.title || '').replace(/…$/, '');
  if (t && p.toLowerCase().startsWith(t.toLowerCase())) p = p.slice(t.length).replace(/^[\s,;:.\-–]+/, '');
  return p.slice(0, 220);
}

// Griglia a colonne con caricamento progressivo.
function grid(list, { empty = 'Niente da mostrare.', why = null } = {}) {
  const wrap = document.createElement('div');
  if (!list.length) { wrap.innerHTML = `<p class="empty">${empty}</p>`; return wrap; }
  wrap.className = 'grid';
  let i = 0;
  const sentinel = document.createElement('div');
  sentinel.className = 'sentinel';
  const more = () => {
    const chunk = list.slice(i, i + 40);
    i += chunk.length;
    sentinel.insertAdjacentHTML('beforebegin', chunk.map(it => card(it, why?.get(it.id))).join(''));
    hydrate(wrap);
    if (i >= list.length) obs.disconnect();
  };
  const obs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more(); }, { rootMargin: '800px' });
  wrap.appendChild(sentinel);
  more();
  obs.observe(sentinel);
  return wrap;
}

const sorted = (filter = () => true) => [...items.values()].filter(filter)
  .sort((a, b) => (b.pinned - a.pinned) || ((b.created || 0) - (a.created || 0)));

// ---------------- viste ----------------

function setTitle(t, sub = '') {
  $('#title').textContent = t;
  $('#subtitle').textContent = sub;
}

function viewHome(filter) {
  const kinds = { tutto: null, foto: 'photo', note: 'note' };
  const f = kinds[filter] !== undefined ? filter : 'tutto';
  const list = sorted(it => !kinds[f] || it.type === kinds[f]);
  const nP = [...items.values()].filter(i => i.type === 'photo').length;
  setTitle('Memoria', `${items.size - nP} note · ${nP} foto`);
  view.innerHTML = `
    <div class="chips">
      <a href="#/" class="${f === 'tutto' ? 'on' : ''}">Tutto</a>
      <a href="#/foto" class="${f === 'foto' ? 'on' : ''}">Foto</a>
      <a href="#/note" class="${f === 'note' ? 'on' : ''}">Note</a>
      ${topTags(8).map(([t, n]) => `<a href="#/tag/${encodeURIComponent(t)}">#${esc(t)} <small>${n}</small></a>`).join('')}
    </div>`;
  if (!items.size) {
    view.insertAdjacentHTML('beforeend', `<div class="welcome">
      <h2>Benvenuto</h2>
      <p>Qui raccogli foto e note, le colleghi tra loro e le ritrovi cercando con parole tue.</p>
      <ul>
        <li>Tocca <b>＋</b> per scrivere una nota o aggiungere foto.</li>
        <li>Da Galleria o da qualsiasi app: <b>Condividi → Memoria</b>.</li>
        <li>Hai note su Google Keep? Importale da <a href="#/altro">Altro</a>.</li>
      </ul></div>`);
    return;
  }
  view.appendChild(grid(list, { empty: f === 'foto' ? 'Nessuna foto ancora.' : 'Nessuna nota ancora.' }));
}

function topTags(n) {
  const c = new Map();
  for (const it of items.values()) for (const t of store.allTags(it)) c.set(t, (c.get(t) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

function viewTag(tag) {
  const list = sorted(it => store.allTags(it).includes(tag));
  setTitle('#' + tag, `${list.length} elementi`);
  view.innerHTML = `<div class="chips"><a href="#/">← Tutto</a></div>`;
  view.appendChild(grid(list));
}

let lastQuery = '';
function viewSearch(q) {
  setTitle('Cerca', '');
  view.innerHTML = `
    <form class="searchbar" autocomplete="off">
      <input type="search" name="q" placeholder="es. scontrino ristorante, tramonto al mare…" value="${esc(q ?? lastQuery)}" enterkeyhint="search">
    </form>
    <div class="chips filt">
      <button data-t="" class="on">Tutto</button><button data-t="photo">Foto</button><button data-t="note">Note</button>
    </div>
    <div class="aihint"></div>
    <div id="results"></div>`;
  const input = $('input', view);
  const hint = $('.aihint', view);
  let type = null;
  const updHint = () => {
    const s = ai.state;
    hint.innerHTML = !s.enabled
      ? (s.loading ? `<span class="dot busy"></span> Scarico i modelli…` : `<span class="dot"></span> Solo ricerca per parole. <a href="#/altro">Attiva la ricerca per significato</a>`)
      : !s.queryReady
        ? (s.error ? `<span class="dot"></span> Ricerca per significato non disponibile: ${esc(s.error)}` : `<span class="dot busy"></span> Preparo la ricerca per significato… intanto cerco per parole`)
        : (s.queue ? `<span class="dot busy"></span> Ricerca per significato attiva · sto analizzando ancora ${s.queue} elementi` : `<span class="dot ok"></span> Ricerca per significato attiva`);
  };
  updHint();
  let wasReady = ai.state.queryReady;
  const off = ai.onState(() => {
    updHint();
    if (ai.state.queryReady && !wasReady) { wasReady = true; run(); }
  });
  ai.warmup();
  let token = 0;
  const run = async () => {
    const query = input.value.trim();
    lastQuery = query;
    const out = $('#results', view);
    if (!query) { out.innerHTML = '<p class="empty">Scrivi cosa cerchi, anche con parole diverse da quelle nella nota.</p>'; return; }
    const my = ++token;
    out.replaceChildren(resultsGrid(search.search(query, {}, { type })));
    if (ai.state.queryReady) {
      const qv = await ai.queryVectors(query);
      if (my !== token) return;
      out.replaceChildren(resultsGrid(search.search(query, qv, { type })));
    }
  };
  let deb;
  input.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(run, 280); });
  $('form', view).addEventListener('submit', e => { e.preventDefault(); input.blur(); run(); });
  view.querySelectorAll('.filt button').forEach(b => b.addEventListener('click', () => {
    view.querySelectorAll('.filt button').forEach(x => x.classList.toggle('on', x === b));
    type = b.dataset.t || null; run();
  }));
  run();
  if (!q) setTimeout(() => input.focus(), 50);
  return () => off();
}

function resultsGrid(res) {
  const wrap = document.createElement('div');
  if (res.length) wrap.appendChild(grid(res.map(r => r.item), { why: new Map(res.map(r => [r.item.id, r.why])) }));
  if (res.weak?.length) {
    const h = document.createElement('h4');
    h.className = 'weak-h';
    h.textContent = res.length ? 'Foto che potrebbero corrispondere' : 'Nessun risultato sicuro · foto che potrebbero corrispondere';
    wrap.appendChild(h);
    wrap.appendChild(grid(res.weak));
  }
  if (!res.length && !res.weak?.length) wrap.innerHTML = '<p class="empty">Nessun risultato.</p>';
  return wrap;
}

// ---------- dettaglio ----------
function viewItem(id, { edit = false } = {}) {
  const it = items.get(id);
  if (!it) { view.innerHTML = '<p class="empty">Elemento non trovato.</p>'; setTitle('Memoria'); return; }
  setTitle(it.type === 'photo' ? 'Foto' : 'Nota', fmtDate(it.created));
  const isPhoto = it.type === 'photo';
  view.innerHTML = `
    <article class="detail ${isPhoto ? 'is-photo' : 'is-note'}">
      ${isPhoto ? `<div class="hero"><img id="heroimg" alt=""></div>` : ''}
      <input class="ttl" value="${esc(it.title)}" aria-label="Titolo" spellcheck="true">
      <div class="toolbar">
        <button class="mode">${edit ? 'Fine' : 'Modifica'}</button>
        ${isPhoto ? '<button class="link">Collega a nota</button>' : '<button class="pinbtn">' + (it.pinned ? 'Sblocca' : 'Fissa') + '</button>'}
        <button class="share">Condividi</button>
        <button class="del danger">Elimina</button>
      </div>
      <div class="editor ${edit ? 'on' : ''}">
        <textarea placeholder="${isPhoto ? 'Descrivi la foto, aggiungi #tag o [[collegamenti]]…' : 'Scrivi… usa [[ per collegare altre note o foto, # per i tag'}">${esc(it.body || '')}</textarea>
        <div class="suggest" hidden></div>
        <div class="hint">Markdown · <code>[[titolo]]</code> collega · <code>![[foto]]</code> incorpora · <code>#tag</code></div>
      </div>
      <div class="md ${edit ? '' : 'on'}"></div>
      ${isPhoto ? photoMeta(it) : ''}
      <section class="rel"></section>
    </article>`;
  const ttl = $('.ttl', view), ta = $('textarea', view), md = $('.md', view), ed = $('.editor', view);
  const modeBtn = $('.mode', view);

  if (isPhoto) {
    const im = $('#heroimg');
    im.addEventListener('error', () => {
      // l'originale non si apre: prova la miniatura, altrimenti spiega
      if (it.thumbKey && !im.dataset.fallback) { im.dataset.fallback = '1'; store.blobURL(it.thumbKey).then(u => { if (u) im.src = u; }); return; }
      $('.hero', view).innerHTML = `<div class="nothumb big">Non riesco a mostrare questa foto (${esc(it.mime)}).${it.thumbError ? `<br><small>${esc(it.thumbError)}</small>` : ''}</div>`;
    });
    store.blobURL(it.blobKey).then(u => { if (u) im.src = u; });
    $('.hero', view).addEventListener('click', () => openViewer(it));
  }

  const renderMd = () => {
    md.innerHTML = it.body?.trim() ? renderMarkdown(it.body) : `<p class="muted">${isPhoto ? 'Nessuna descrizione.' : 'Nota vuota.'} Tocca “Modifica”.</p>`;
    hydrate(md);
    // checkbox delle liste cliccabili
    md.querySelectorAll('input[type=checkbox]').forEach((cb, idx) => {
      cb.disabled = false;
      cb.addEventListener('change', () => toggleTask(it, idx, cb.checked));
    });
  };
  renderMd();

  let saveT;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(async () => {
      const patch = {};
      if (ta.value !== (it.body || '')) patch.body = ta.value;
      const t = ttl.value.trim();
      if (t && t !== it.title) patch.title = t;
      if (Object.keys(patch).length) {
        await store.update(it, patch);
        // il titolo può essere stato reso unico (es. "Nota (2)")
        if (patch.title && ttl.value.trim() === t && t !== it.title && document.activeElement !== ttl) ttl.value = it.title;
      }
    }, 500);
  };
  ta.addEventListener('input', () => { autoGrow(ta); save(); suggest(ta, $('.suggest', view)); });
  ttl.addEventListener('input', save);
  ttl.addEventListener('change', save);

  const setMode = (on) => {
    ed.classList.toggle('on', on); md.classList.toggle('on', !on);
    modeBtn.textContent = on ? 'Fine' : 'Modifica';
    if (on) { autoGrow(ta); ta.focus(); } else { clearTimeout(saveT); flush().then(renderMd); }
  };
  const flush = async () => {
    const patch = {};
    if (ta.value !== (it.body || '')) patch.body = ta.value;
    const t = ttl.value.trim();
    if (t && t !== it.title) patch.title = t;
    if (Object.keys(patch).length) await store.update(it, patch);
  };
  modeBtn.addEventListener('click', () => setMode(!ed.classList.contains('on')));
  if (edit) {
    autoGrow(ta);
    const untitled = it.title === store.dateTitle(it.created);
    setTimeout(() => (untitled && !it.body ? ttl : ta).focus(), 60);
  }

  $('.del', view).addEventListener('click', async () => {
    if (!confirm(`Eliminare “${it.title}”? Non si può annullare.`)) return;
    await store.remove(it);
    toast('Eliminato');
    history.back();
  });
  $('.share', view).addEventListener('click', () => shareItem(it));
  $('.pinbtn', view)?.addEventListener('click', async (e) => {
    await store.update(it, { pinned: !it.pinned });
    e.target.textContent = it.pinned ? 'Sblocca' : 'Fissa';
  });
  $('.link', view)?.addEventListener('click', () => linkPhotoToNote(it));
  $('.ocrtoggle', view)?.addEventListener('click', e => e.currentTarget.parentElement.classList.toggle('open'));

  renderRelations(it);
  let relT;
  const off = store.onChange(() => { clearTimeout(relT); relT = setTimeout(() => renderRelations(it), 300); });
  return async () => { off(); clearTimeout(relT); clearTimeout(saveT); if (items.has(it.id)) await flush(); };
}

function photoMeta(it) {
  const rows = [];
  if (it.takenAt) rows.push(['Scattata', fmtDateTime(it.takenAt)]);
  else rows.push(['Aggiunta', fmtDateTime(it.created)]);
  if (it.camera) rows.push(['Fotocamera', esc(it.camera)]);
  if (it.width) rows.push(['Dimensioni', `${it.width}×${it.height} · ${fmtBytes(it.size || 0)}`]);
  if (it.gps) rows.push(['Luogo', `<a href="https://www.openstreetmap.org/?mlat=${it.gps.lat}&mlon=${it.gps.lon}#map=16/${it.gps.lat}/${it.gps.lon}" target="_blank" rel="noopener">${it.gps.lat.toFixed(5)}, ${it.gps.lon.toFixed(5)}</a>`]);
  return `<dl class="meta">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
    ${it.ocr ? `<div class="ocr"><button class="ocrtoggle">Testo trovato nella foto</button><pre>${esc(it.ocr)}</pre></div>` : ''}`;
}

function renderRelations(it) {
  const sec = $('.rel', view);
  if (!sec) return;
  const back = store.backlinks(it);
  const out = store.outlinks(it).filter(x => !back.includes(x));
  const sim = search.similar(it, 8).filter(x => !back.includes(x) && !out.includes(x));
  const block = (title, list, note = '') => list.length ? `<h4>${title}</h4>${note}<div class="mini">${list.map(miniCard).join('')}</div>` : '';
  sec.innerHTML =
    block('Citato in', back) +
    block('Collegamenti', out) +
    block('Simili', sim, ai.state.ready ? '' : '') +
    (!back.length && !out.length && !sim.length ? '<p class="muted small">Nessun collegamento ancora.</p>' : '');
  hydrate(sec);
}

function miniCard(it) {
  if (it.type === 'photo') return `<a href="#/i/${it.id}" class="m photo"><img data-thumb="${esc(it.thumbKey || it.blobKey)}" alt=""><span>${esc(it.title)}</span></a>`;
  return `<a href="#/i/${it.id}" class="m note"><b>${esc(it.title)}</b><span>${esc(plain(it.body, 70))}</span></a>`;
}

async function toggleTask(it, idx, checked) {
  let n = -1;
  const body = (it.body || '').replace(/^(\s*[-*+]\s+\[)( |x|X)(\])/gm, (m, a, b, c) => (++n === idx ? a + (checked ? 'x' : ' ') + c : m));
  await store.update(it, { body });
}

function autoGrow(ta) { ta.style.height = 'auto'; ta.style.height = Math.max(180, ta.scrollHeight + 4) + 'px'; }

// Suggerimenti quando si scrive [[
function suggest(ta, box) {
  const before = ta.value.slice(0, ta.selectionStart);
  const m = before.match(/(!?)\[\[([^\]\n]*)$/);
  if (!m) { box.hidden = true; return; }
  const q = m[2].toLowerCase();
  const list = [...items.values()]
    .filter(i => (i.title || '').toLowerCase().includes(q))
    .sort((a, b) => ((a.title.toLowerCase().startsWith(q) ? 0 : 1) - (b.title.toLowerCase().startsWith(q) ? 0 : 1)) || (b.updated - a.updated))
    .slice(0, 6);
  const create = q && !list.some(i => i.title.toLowerCase() === q) ? `<button data-new="1">＋ Crea “${esc(m[2])}”</button>` : '';
  box.innerHTML = list.map(i => `<button data-t="${esc(i.title)}">${i.type === 'photo' ? '▣ ' : ''}${esc(i.title)}</button>`).join('') + create;
  box.hidden = !box.innerHTML;
  box.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    let title = b.dataset.t;
    if (b.dataset.new) { const n = await store.createNote({ title: m[2] }); title = n.title; }
    const start = ta.selectionStart - m[2].length;
    const after = ta.value.slice(ta.selectionStart).replace(/^\]\]/, '');
    ta.value = ta.value.slice(0, start) + title + ']]' + after;
    const pos = start + title.length + 2;
    ta.setSelectionRange(pos, pos);
    box.hidden = true;
    ta.focus();
    ta.dispatchEvent(new Event('input'));
  };
}

// Collega una foto a una nota (esistente o nuova) inserendo ![[foto]]
async function linkPhotoToNote(photo) {
  const notes = sorted(i => i.type === 'note');
  const pick = await sheet(`
    <h3>Collega a una nota</h3>
    <input type="search" class="pf" placeholder="Cerca nota…">
    <button class="primary" data-v="__new">＋ Nuova nota con questa foto</button>
    <div class="picklist">${notes.slice(0, 200).map(n => `<button data-v="${n.id}"><b>${esc(n.title)}</b><small>${esc(plain(n.body, 60))}</small></button>`).join('')}</div>`,
    (el) => {
      const f = $('.pf', el);
      f.addEventListener('input', () => {
        const q = f.value.toLowerCase();
        el.querySelectorAll('.picklist button').forEach(b => { b.hidden = !b.textContent.toLowerCase().includes(q); });
      });
    });
  if (!pick) return;
  const embed = `![[${photo.title}]]`;
  if (pick === '__new') {
    const n = await store.createNote({ title: '', body: `${embed}\n\n` });
    location.hash = `#/i/${n.id}/edit`;
  } else {
    const n = items.get(pick);
    await store.update(n, { body: (n.body || '').replace(/\s*$/, '') + `\n\n${embed}\n` });
    toast(`Collegata a “${n.title}”`);
  }
}

// Foglio modale semplice; risolve con data-v del pulsante scelto.
function sheet(html, setup) {
  return new Promise(resolve => {
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet" role="dialog">${html}<button class="ghost close" data-v="">Annulla</button></div>`;
    document.body.appendChild(bg);
    setup?.(bg);
    requestAnimationFrame(() => bg.classList.add('show'));
    const done = (v) => { bg.classList.remove('show'); setTimeout(() => bg.remove(), 200); resolve(v); };
    bg.addEventListener('click', e => {
      if (e.target === bg) return done(null);
      const b = e.target.closest('button[data-v]');
      if (b) done(b.dataset.v || null);
    });
  });
}

function openViewer(it) {
  const v = document.createElement('div');
  v.className = 'viewer';
  v.innerHTML = '<img alt=""><button class="x" aria-label="Chiudi">✕</button>';
  store.blobURL(it.blobKey).then(u => { $('img', v).src = u; });
  v.addEventListener('click', e => { if (e.target.classList.contains('x') || e.target === v) v.remove(); });
  document.body.appendChild(v);
}

async function shareItem(it) {
  try {
    if (it.type === 'photo') {
      const blob = await store.getBlob(it.blobKey);
      const file = new File([blob], it.name || 'foto.jpg', { type: it.mime });
      const data = { files: [file], title: it.title };
      if (it.body) data.text = it.body;
      if (navigator.canShare?.(data)) return await navigator.share(data);
      return download(blob, it.name || 'foto.jpg');
    }
    const text = `# ${it.title}\n\n${it.body || ''}`;
    if (navigator.share) return await navigator.share({ title: it.title, text });
    download(new Blob([text], { type: 'text/markdown' }), it.title + '.md');
  } catch (e) { if (e.name !== 'AbortError') toast('Condivisione non riuscita'); }
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ---------- Altro: AI, import, export, spazio ----------
function viewMore() {
  setTitle('Altro');
  view.innerHTML = `
    <section class="panel" id="p-ai">
      <h3>Ricerca per significato</h3>
      <p>Ti fa trovare foto e note descrivendole con parole tue (“la lavagna con lo schema”, “ricetta con le zucchine”). Tutto gira sul telefono: niente viene inviato a nessuno.</p>
      <div class="ai-status"></div>
    </section>
    <section class="panel">
      <h3>Testo nelle foto (OCR)</h3>
      <p>Legge il testo in screenshot, documenti e scontrini per poterlo cercare. Lavora in sottofondo mentre l'app è aperta.</p>
      <label class="switch"><input type="checkbox" id="ocr-on"> Attivo</label>
      <div class="ocr-status muted small"></div>
    </section>
    <section class="panel">
      <h3>Importa da Google Keep</h3>
      <ol class="small">
        <li>Apri <a href="https://takeout.google.com/" target="_blank" rel="noopener">Google Takeout</a>, tocca “Deseleziona tutto” e seleziona solo <b>Keep</b>.</li>
        <li>Crea l'esportazione (formato .zip) e scarica il file quando arriva la mail.</li>
        <li>Scegli qui lo zip: note, liste, etichette e immagini vengono importate.</li>
      </ol>
      <label class="btn primary">Scegli lo zip di Takeout<input type="file" id="keep" multiple hidden></label>
      <div class="imp-status small"></div>
    </section>
    <section class="panel">
      <h3>Importa file</h3>
      <p class="small">File Markdown o di testo, immagini, oppure lo zip di un vault Obsidian o di un backup di Memoria.</p>
      <label class="btn">Scegli file<input type="file" id="files" multiple hidden></label>
      <div class="imp2-status small"></div>
    </section>
    <section class="panel">
      <h3>Backup ed esporta</h3>
      <p class="small">Crea uno zip con tutte le note in Markdown e le foto: si apre anche come vault di Obsidian. Fallo ogni tanto, i dati vivono solo su questo telefono.</p>
      <button class="btn" id="export">Esporta tutto (.zip)</button>
      <div class="exp-status small"></div>
    </section>
    <section class="panel">
      <h3>Spazio</h3>
      <div class="storage small muted">…</div>
    </section>
    <p class="muted small center">Memoria · i tuoi dati restano su questo dispositivo</p>`;

  const st = $('.ai-status', view);
  const paint = () => {
    const s = ai.state;
    const prog = Object.values(s.progress);
    const loaded = prog.reduce((a, p) => a + p.loaded, 0), total = prog.reduce((a, p) => a + p.total, 0);
    if (s.enabled) {
      const dev = s.device ? ` · foto analizzate con ${s.device === 'webgpu' ? 'la GPU' : 'il processore'}` : '';
      st.innerHTML = `<p><span class="dot ok"></span> Attiva${dev}</p>
        <p class="small muted">${s.queue ? `Analizzo: ancora ${s.queue} elementi. Tieni l'app aperta, ricomincia da dove era rimasta.` : `Tutto analizzato · ${search.vecCount('img')} foto, ${search.vecCount('txt')} testi.`}</p>
        <p class="small muted">${s.loading ? 'Carico i modelli dalla memoria del telefono…' : `I modelli si caricano solo quando servono: per cercare${s.queue ? ' e per analizzare' : ''}.`}</p>
        ${s.error ? `<p class="err small">Ultimo errore: ${esc(s.error)}</p>` : ''}
        <button class="btn ghost" id="ai-off">Disattiva</button>`;
      $('#ai-off', st).onclick = () => ai.disable();
    } else if (s.loading) {
      const pct = total ? Math.round(loaded / total * 100) : 0;
      st.innerHTML = `<p><span class="dot busy"></span> Scarico e preparo i modelli… ${total ? `${fmtBytes(loaded)} di ${fmtBytes(total)}` : ''}</p><progress max="100" value="${pct}"></progress>
        <p class="small muted">Solo la prima volta. Poi funziona anche offline.</p>`;
    } else {
      st.innerHTML = `${s.error ? `<p class="err">Non è andata: ${esc(s.error)}</p>` : ''}
        <p class="small">Serve scaricare una volta circa <b>500–600 MB</b> di modelli: meglio col Wi-Fi. Poi funziona anche offline.</p>
        <button class="btn primary" id="ai-on">${s.error ? 'Riprova' : 'Scarica e attiva'}</button>`;
      $('#ai-on', st).onclick = () => { io.persist(); ai.start(); };
    }
    const o = $('.ocr-status', view);
    if (o) o.textContent = s.ocr.enabled ? (s.ocr.queue ? `Ancora ${s.ocr.queue} foto da leggere.` : 'Tutte le foto lette.') : '';
  };
  paint();
  const off = ai.onState(paint);

  const ocrOn = $('#ocr-on', view);
  ocrOn.checked = ai.state.ocr.enabled;
  ocrOn.onchange = () => ai.setOcr(ocrOn.checked);

  $('#keep', view).onchange = async (e) => {
    const out = $('.imp-status', view);
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    out.textContent = 'Importo…';
    try {
      const r = await io.importKeep(files, (i, n) => { out.textContent = `Importo… ${i}/${n}`; });
      out.innerHTML = `Fatto: <b>${r.notes}</b> note, <b>${r.photos}</b> foto.` +
        (r.skipped ? ` ${r.skipped} già presenti.` : '') + (r.trashed ? ` ${r.trashed} nel cestino ignorate.` : '') +
        (r.other ? ` ${r.other} allegati non immagine (es. audio) saltati.` : '') + (r.errors ? ` ${r.errors} errori.` : '');
      if (!r.notes && !r.skipped) {
        const d = r.diag;
        const onlyIndex = d.entries > 0 && d.sample.every(x => /archive_browser\.html$/i.test(x)) && d.entries <= 2;
        out.innerHTML += onlyIndex
          ? `<br><b>Questo zip contiene solo l'indice di Takeout, senza note.</b> Succede se Keep non era selezionato nell'esportazione, oppure se l'esportazione è divisa in più zip (…-001.zip, …-002.zip): scaricali tutti e selezionali insieme qui.`
          : `<br>Non ho trovato note di Keep in questo file. Serve lo zip di Takeout così com'è (non estratto).`;
        out.innerHTML += `
          <details class="diag" open><summary>Dettagli per capire il problema</summary><pre>${esc([
            'File: ' + d.files.join('; '),
            `Contenuto: ${d.entries} file (${d.json} .json, ${d.html} .html, ${d.images} immagini)`,
            'Esempi: ' + (d.sample.join(', ') || '—'),
            `Formato letto: ${d.format} · errori di lettura: ${d.parseErrors}`,
            d.firstError ? 'Primo errore: ' + d.firstError : '',
          ].filter(Boolean).join('\n'))}</pre></details>`;
      }
    } catch (err) { out.innerHTML = `Errore: ${esc(err.message)}<br><small class="muted">File: ${esc(files.map(f => `${f.name} (${f.type || 'tipo ?'}, ${Math.round(f.size / 1024)} kB)`).join(', '))}</small>`; }
  };
  $('#files', view).onchange = async (e) => {
    const out = $('.imp2-status', view);
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    out.textContent = 'Importo…';
    try {
      const r = await io.importFiles(files, (i, n) => { out.textContent = `Importo… ${i}/${n}`; });
      out.innerHTML = `Fatto: <b>${r.notes}</b> note, <b>${r.photos}</b> foto.` + (r.skipped ? ` ${r.skipped} già presenti.` : '') + (r.errors ? ` ${r.errors} errori.` : '');
    } catch (err) { out.textContent = 'Errore: ' + err.message; }
  };
  $('#export', view).onclick = async () => {
    const out = $('.exp-status', view);
    out.textContent = 'Preparo lo zip…';
    try {
      const blob = await io.exportZip((i, n) => { out.textContent = `Preparo lo zip… ${i}/${n}`; });
      const d = new Date();
      const name = `memoria-backup-${d.toISOString().slice(0, 10)}.zip`;
      download(blob, name);
      out.textContent = `Pronto: ${name} (${fmtBytes(blob.size)}), lo trovi nei Download.`;
      await db.setMeta('lastExport', Date.now());
    } catch (err) { out.textContent = 'Errore: ' + err.message; }
  };
  (async () => {
    const el = $('.storage', view);
    try {
      const e = await navigator.storage.estimate();
      const p = await navigator.storage.persisted?.();
      const last = await db.getMeta('lastExport');
      el.innerHTML = `Usati ${fmtBytes(e.usage || 0)} di ${fmtBytes(e.quota || 0)} disponibili.<br>` +
        (p ? 'Archivio protetto: il browser non lo cancellerà per fare spazio.' : 'Archivio non ancora protetto: installa l\'app sulla schermata Home per evitarlo.') +
        `<br>Ultimo backup: ${last ? fmtDateTime(last) : 'mai'}.`;
    } catch { el.textContent = 'Informazioni non disponibili.'; }
  })();
  return off;
}

function viewGraph() {
  setTitle('Grafo', 'note e foto collegate');
  view.innerHTML = '<div class="graphwrap"><canvas></canvas><div class="graphhint small muted">Trascina per spostarti · pizzica per lo zoom · tocca un nodo per aprirlo</div></div>';
  return mountGraph($('canvas', view), (id) => { location.hash = `#/i/${id}`; });
}

// ---------- aggiunta ----------
async function addMenu() {
  const v = await sheet(`
    <h3>Aggiungi</h3>
    <button class="primary big" data-v="note">✎ Nuova nota</button>
    <button class="big" data-v="gallery">▣ Foto dalla galleria</button>
    <button class="big" data-v="camera">◉ Scatta una foto</button>`);
  if (v === 'note') {
    const n = await store.createNote({ title: '' });
    location.hash = `#/i/${n.id}/edit`;
  } else if (v === 'gallery' || v === 'camera') {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    if (v === 'camera') inp.capture = 'environment'; else inp.multiple = true;
    inp.onchange = () => addFiles([...inp.files]);
    inp.click();
  }
}

async function addFiles(files) {
  if (!files.length) return;
  io.persist();
  let added = 0, dup = 0, last = null;
  for (const [i, f] of files.entries()) {
    if (files.length > 1) toast(`Aggiungo ${i + 1}/${files.length}…`, 10000);
    try {
      const { item, duplicate } = await store.addPhoto(f, { source: 'app' });
      duplicate ? dup++ : added++;
      last = item;
    } catch (e) { console.error(e); }
  }
  const msg = [];
  if (added) msg.push(added === 1 ? '1 foto aggiunta' : `${added} foto aggiunte`);
  if (dup) msg.push(dup === 1 ? (added ? '1 era già presente' : 'Questa foto c\'era già') : `${dup} erano già presenti`);
  toast(msg.join(', ') || 'Nessuna foto aggiunta');
  if (files.length === 1 && last) location.hash = `#/i/${last.id}`;
}

// ---------- router ----------
async function route() {
  if (cleanup) { const c = cleanup; cleanup = null; try { await c(); } catch (e) { console.error(e); } }
  const h = decodeURIComponent(location.hash.slice(1) || '/');
  const parts = h.split('/').filter(Boolean);
  view.innerHTML = '';
  window.scrollTo(0, 0);
  document.querySelectorAll('nav a[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === (parts[0] || 'home') || (a.dataset.r === 'home' && ['foto', 'note', 'tag'].includes(parts[0]))));
  $('#back').hidden = !['i', 'tag', 'crea'].includes(parts[0]);
  let r;
  switch (parts[0]) {
    case undefined: r = viewHome('tutto'); break;
    case 'foto': r = viewHome('foto'); break;
    case 'note': r = viewHome('note'); break;
    case 'tag': r = viewTag(parts[1]); break;
    case 'cerca': r = viewSearch(parts[1]); break;
    case 'i': r = viewItem(parts[1], { edit: parts[2] === 'edit' }); break;
    case 'crea': {
      const ex = store.findByTitle(parts[1]);
      const n = ex || await store.createNote({ title: parts[1] });
      location.replace(`#/i/${n.id}${ex ? '' : '/edit'}`);
      return;
    }
    case 'grafo': r = viewGraph(); break;
    case 'altro': r = viewMore(); break;
    default: r = viewHome('tutto');
  }
  cleanup = typeof r === 'function' ? r : null;
  // le liste si aggiornano da sole quando arrivano nuove foto o note
  if ([undefined, 'foto', 'note', 'tag'].includes(parts[0])) {
    let t;
    const off = store.onChange(() => {
      clearTimeout(t);
      t = setTimeout(() => { const y = window.scrollY; rerender(parts); window.scrollTo(0, y); }, 250);
    });
    const prev = cleanup;
    cleanup = () => { clearTimeout(t); off(); prev?.(); };
  }
}

function rerender(parts) {
  view.innerHTML = '';
  if (parts[0] === 'tag') viewTag(parts[1]);
  else viewHome(parts[0] === 'foto' ? 'foto' : parts[0] === 'note' ? 'note' : 'tutto');
}

// ---------- avvio ----------
async function handleShared() {
  const inbox = await db.takeInbox();
  if (!inbox.length) return;
  let created = [];
  for (const e of inbox) created = created.concat(await io.importShared(e));
  history.replaceState(null, '', location.pathname);
  if (created.length === 1) location.hash = `#/i/${created[0].id}`;
  else { toast(`${created.length} elementi aggiunti`); location.hash = '#/'; }
}

// ---------- aggiornamenti ----------
// Quando è pronta una nuova versione compare un avviso; toccando "Aggiorna" la si usa subito.
function setupUpdates(reg) {
  let reloading = false;
  const show = (worker) => {
    if (!worker || !navigator.serviceWorker.controller || $('#update')) return;
    const bar = document.createElement('div');
    bar.id = 'update';
    bar.innerHTML = '<span>Nuova versione disponibile</span><button>Aggiorna</button>';
    $('button', bar).addEventListener('click', async () => {
      $('button', bar).disabled = true;
      $('button', bar).textContent = 'Aggiorno…';
      reloading = true;
      // salva quello che si sta scrivendo prima di ricaricare
      if (cleanup) { const c = cleanup; cleanup = null; try { await c(); } catch (e) { console.error(e); } }
      worker.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(() => location.reload(), 4000); // per sicurezza
    });
    document.body.appendChild(bar);
    requestAnimationFrame(() => bar.classList.add('show'));
  };
  const watch = (worker) => {
    if (!worker) return;
    // mostra l'avviso solo se la nuova versione resta davvero in attesa
    const maybe = () => setTimeout(() => { if (reg.waiting === worker) show(worker); }, 800);
    if (worker.state === 'installed') maybe();
    else worker.addEventListener('statechange', () => { if (worker.state === 'installed') maybe(); });
  };
  watch(reg.waiting);
  watch(reg.installing);
  reg.addEventListener('updatefound', () => watch(reg.installing));
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) location.reload(); });
  // un'app installata resta aperta a lungo: controlla gli aggiornamenti quando torna in primo piano
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - last > 60_000) { last = Date.now(); reg.update().catch(() => {}); }
  });
}

// per le prove dalla console: await memoria.scores('tramonto')
window.memoria = { scores: async (q) => search.debugScores(await ai.queryVectors(q), 15) };

async function boot() {
  await store.loadAll();
  search.rebuild();
  await search.loadVectors();
  store.onChange((kind, it) => {
    if (kind === 'remove') search.forgetItem(it.id); else search.upsert(it);
  });
  $('#back').addEventListener('click', () => history.length > 1 ? history.back() : (location.hash = '#/'));
  $('#add').addEventListener('click', addMenu);
  window.addEventListener('hashchange', route);
  if ('serviceWorker' in navigator) {
    try { setupUpdates(await navigator.serviceWorker.register('./sw.js', { type: 'module', updateViaCache: 'none' })); } catch (e) { console.warn('SW', e); }
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data === 'shared') handleShared(); });
  }
  await handleShared();
  route();
  store.repairPhotos().catch(e => console.error('riparazione foto', e));
  ai.init();
  // incolla un'immagine dagli appunti
  window.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    if (files.length && !e.target.closest('textarea,input')) addFiles(files);
  });
}

boot().catch(e => { view.innerHTML = `<p class="err">Errore di avvio: ${esc(e.message)}</p>`; console.error(e); });
