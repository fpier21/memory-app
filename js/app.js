import * as db from './db.js';
import * as store from './store.js';
import { items } from './store.js';
import * as search from './search.js';
import * as ai from './ai.js';
import * as io from './io.js';
import { renderMarkdown, plain } from './render.js';
import { mountGraph } from './graph.js';
import * as tags from './tags.js';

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
    return `<a class="card photo${sel.ids.has(it.id) ? ' selected' : ''}" data-id="${it.id}" href="#/i/${it.id}">${whyBadge(why)}
      <img data-thumb="${esc(it.thumbKey || it.blobKey)}" alt="${esc(it.title)}" style="aspect-ratio:${it.width || 4}/${it.height || 3}">
      ${it.body ? `<div class="cap">${esc(plain(it.body, 80))}</div>` : ''}
    </a>`;
  }
  const tags = store.allTags(it).slice(0, 3);
  return `<a class="card note${sel.ids.has(it.id) ? ' selected' : ''}" data-id="${it.id}" href="#/i/${it.id}">${whyBadge(why)}
    ${it.pinned ? '<span class="pin" title="Fissata">●</span>' : ''}
    <h3>${esc(it.title)}</h3>
    <p>${esc(preview(it))}</p>
    ${tags.length ? `<div class="tags">${tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
  </a>`;
}


// ---------------- selezione multipla ----------------
// Tieni premuto su una foto o nota (o tocca "Seleziona") per sceglierne più di una,
// poi aggiungile a una raccolta, toglile o eliminale in un colpo solo.
const sel = { on: false, ids: new Set(), ctx: null };

function selBar() {
  let bar = $('#selbar');
  if (!sel.on) { bar?.remove(); document.body.classList.remove('selecting'); return; }
  document.body.classList.add('selecting');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'selbar';
    document.body.appendChild(bar);
  }
  const n = sel.ids.size;
  bar.innerHTML = `
    <button class="x" data-a="cancel" aria-label="Annulla">✕</button>
    <span class="n">${n ? (n === 1 ? '1 selezionata' : `${n} selezionate`) : 'Tocca per selezionare'}</span>
    <button data-a="all">Tutte</button>
    ${sel.ctx?.newTag ? `<button data-a="tagnew" class="primary" ${n ? '' : 'disabled'}>＋ In #${esc(sel.ctx.newTag)}</button>` : `<button data-a="tag" ${n ? '' : 'disabled'}>＋ Raccolta</button>`}
    ${sel.ctx?.tag ? `<button data-a="untag" ${n ? '' : 'disabled'}>Togli</button>` : ''}
    <button data-a="del" class="danger" ${n ? '' : 'disabled'}>Elimina</button>`;
  bar.onclick = async (e) => {
    const a = e.target.closest('button')?.dataset.a;
    if (!a) return;
    const chosen = [...sel.ids].map(id => items.get(id)).filter(Boolean);
    if (a === 'cancel') return endSelect();
    if (a === 'all') {
      view.querySelectorAll('.card[data-id]').forEach(c => { sel.ids.add(c.dataset.id); c.classList.add('selected'); });
      return selBar();
    }
    if (a === 'tag') {
      const t = await pickTag({ title: `Aggiungi ${chosen.length === 1 ? '1 elemento' : `${chosen.length} elementi`} a una raccolta` });
      if (!t) return;
      const k = await tags.addTag(chosen, t);
      toast(`${k ? k : 'Nessun'} element${k === 1 ? 'o aggiunto' : 'i aggiunti'} a #${tags.normTag(t)}`);
      endSelect();
    }
    if (a === 'tagnew') {
      const t = sel.ctx.newTag;
      await tags.addTag(chosen, t);
      endSelect();
      location.hash = '#/tag/' + encodeURIComponent(t);
      return;
    }
    if (a === 'untag') {
      const k = await tags.removeTag(chosen, sel.ctx.tag);
      toast(`${k} tolt${k === 1 ? 'o' : 'i'} da #${sel.ctx.tag}`);
      endSelect();
    }
    if (a === 'del') {
      if (!confirm(`Eliminare ${chosen.length === 1 ? 'questo elemento' : `questi ${chosen.length} elementi`}? Non si può annullare.`)) return;
      for (const it of chosen) await store.remove(it);
      toast(`${chosen.length} eliminat${chosen.length === 1 ? 'o' : 'i'}`);
      endSelect();
    }
  };
}

function startSelect(firstId = null) {
  sel.on = true;
  if (firstId) sel.ids.add(firstId);
  view.querySelectorAll('.card[data-id]').forEach(c => c.classList.toggle('selected', sel.ids.has(c.dataset.id)));
  selBar();
}

function endSelect() {
  sel.on = false; sel.ids.clear();
  if (sel.ctx?.newTag) sel.ctx = null;
  view.querySelectorAll('.card.selected').forEach(c => c.classList.remove('selected'));
  selBar();
}

// tocco = apri (o seleziona, in modalità selezione); pressione lunga = inizia a selezionare
(() => {
  let timer = null, startXY = null, longFired = false;
  view.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('.card[data-id]');
    if (!c) return;
    longFired = false;
    startXY = [e.clientX, e.clientY];
    clearTimeout(timer);
    timer = setTimeout(() => {
      longFired = true;
      if (!sel.on) startSelect(c.dataset.id);
      else { sel.ids.add(c.dataset.id); c.classList.add('selected'); selBar(); }
      navigator.vibrate?.(15);
    }, 480);
  });
  const cancel = (e) => {
    if (!timer) return;
    if (e.type === 'pointermove' && startXY && Math.hypot(e.clientX - startXY[0], e.clientY - startXY[1]) < 10) return;
    clearTimeout(timer); timer = null;
  };
  view.addEventListener('pointermove', cancel);
  view.addEventListener('pointerup', cancel);
  view.addEventListener('pointercancel', cancel);
  view.addEventListener('contextmenu', (e) => { if (e.target.closest('.card[data-id]')) e.preventDefault(); });
  view.addEventListener('click', (e) => {
    const c = e.target.closest('.card[data-id]');
    if (!c) return;
    if (longFired) { e.preventDefault(); longFired = false; return; }
    if (!sel.on) return;
    e.preventDefault();
    const id = c.dataset.id;
    sel.ids.has(id) ? sel.ids.delete(id) : sel.ids.add(id);
    c.classList.toggle('selected', sel.ids.has(id));
    selBar();
  });
})();

// ---------------- scelta di un tag ----------------
function pickTag({ title = 'Scegli una raccolta', exclude = [] } = {}) {
  return sheet(`
    <h3>${esc(title)}</h3>
    <input type="text" class="tagq" placeholder="Nome della raccolta (es. quadri, viaggio-parigi)" autocomplete="off" autocapitalize="none" enterkeyhint="done">
    <div class="taglist"></div>`,
    (el) => {
      const q = $('.tagq', el), list = $('.taglist', el);
      const paint = () => {
        const v = tags.normTag(q.value);
        const sug = tags.suggestTags(q.value, exclude).slice(0, 30);
        list.innerHTML =
          (v && !sug.some(x => x.tag === v) ? `<button class="primary" data-v="${esc(v)}">＋ Crea “${esc(v)}”</button>` : '') +
          sug.map(x => `<button data-v="${esc(x.tag)}"><span>#${esc(x.tag)}</span><small>${x.count}</small></button>`).join('') +
          (!v && !sug.length ? '<p class="muted small">Scrivi il nome della prima raccolta.</p>' : '');
      };
      q.addEventListener('input', paint);
      q.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && tags.normTag(q.value)) { e.preventDefault(); list.querySelector('button')?.click(); }
      });
      paint();
      setTimeout(() => q.focus(), 120);
    });
}

// Scelta di una o più raccolte per foto appena importate. Senza scelta → "In attesa".
function pickTags({ title, subtitle = '' } = {}) {
  const chosen = new Set();
  return sheet(`
    <h3>${esc(title)}</h3>
    ${subtitle ? `<p class="small muted">${esc(subtitle)}</p>` : ''}
    <div class="chosen"></div>
    <input type="text" class="tagq" placeholder="Raccolta: scrivi o scegli (es. quadri)" autocomplete="off" autocapitalize="none" enterkeyhint="done">
    <div class="taglist"></div>
    <button class="primary" data-v="__done" disabled>Salva nelle raccolte</button>
    <button data-v="__pending">Lascia in attesa</button>`,
    (el) => {
      const q = $('.tagq', el), list = $('.taglist', el), box = $('.chosen', el), done = $('[data-v=__done]', el);
      const sync = () => {
        box.innerHTML = [...chosen].map(t => `<span class="tchip"><a>#${esc(t)}</a><button data-un="${esc(t)}">×</button></span>`).join('');
        done.disabled = !chosen.size;
        done.dataset.v = chosen.size ? '__done:' + [...chosen].join('|') : '__done';
        done.textContent = chosen.size ? `Salva in ${[...chosen].map(t => '#' + t).join(', ')}` : 'Salva nelle raccolte';
      };
      const paint = () => {
        const v = tags.normTag(q.value);
        const sug = tags.suggestTags(q.value, [...chosen, tags.PENDING]).slice(0, 20);
        list.innerHTML =
          (v && v !== tags.PENDING && !sug.some(x => x.tag === v) && !chosen.has(v) ? `<button class="add" data-add="${esc(v)}">＋ Nuova raccolta “${esc(v)}”</button>` : '') +
          sug.map(x => `<button class="add" data-add="${esc(x.tag)}"><span>#${esc(x.tag)}</span><small>${x.count}</small></button>`).join('');
      };
      el.addEventListener('click', (e) => {
        const a = e.target.closest('[data-add]'), u = e.target.closest('[data-un]');
        if (a) { e.stopPropagation(); chosen.add(a.dataset.add); q.value = ''; sync(); paint(); q.focus(); }
        if (u) { e.stopPropagation(); chosen.delete(u.dataset.un); sync(); paint(); }
      }, true);
      q.addEventListener('input', paint);
      q.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const v = tags.normTag(q.value);
        if (v && v !== tags.PENDING) { chosen.add(v); q.value = ''; sync(); paint(); }
        else if (chosen.size) done.click();
      });
      sync(); paint();
    }).then(v => (v && v.startsWith('__done:') ? v.slice(7).split('|') : []));
}

// Dopo un import: si chiede la raccolta; se non la si dà, le foto vanno "In attesa".
async function fileNewPhotos(newOnes) {
  if (!newOnes.length) return null;
  const n = newOnes.length;
  const chosen = await pickTags({
    title: n === 1 ? 'In quale raccolta la metto?' : `In quale raccolta metto queste ${n} foto?`,
    subtitle: 'Puoi sceglierne più di una. Se salti, restano in "In attesa" finché non le sistemi.',
  });
  if (chosen.length) {
    for (const t of chosen) await tags.addTag(newOnes, t);
    toast(`${n === 1 ? 'Foto salvata' : `${n} foto salvate`} in ${chosen.map(t => '#' + t).join(', ')}`);
    return chosen[0];
  }
  await tags.addTag(newOnes, tags.PENDING);
  toast(`${n === 1 ? 'Foto messa' : `${n} foto messe`} in attesa di una raccolta`);
  return tags.PENDING;
}

function askText(title, value = '') {
  return sheet(`
    <h3>${esc(title)}</h3>
    <input type="text" class="askq" value="${esc(value)}" autocomplete="off" autocapitalize="none" enterkeyhint="done">
    <button class="primary" data-v="__ok">Salva</button>`,
    (el) => {
      const q = $('.askq', el), ok = $('[data-v=__ok]', el);
      // il valore scritto viaggia nel data-v del pulsante
      const sync = () => { ok.dataset.v = q.value.trim() || ''; };
      q.addEventListener('input', sync);
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sync(); ok.click(); } });
      sync();
      setTimeout(() => { q.focus(); q.select(); }, 120);
    });
}

function tagRow(it) {
  const t = store.allTags(it);
  return `<div class="tagrow">${t.map(x => `<span class="tchip${x === tags.PENDING ? ' pend' : ''}"><a href="#/tag/${encodeURIComponent(x)}">${x === tags.PENDING ? 'In attesa' : '#' + esc(x)}</a><button data-rm="${esc(x)}" aria-label="Togli ${esc(x)}">×</button></span>`).join('')}<button class="tadd">＋ Raccolta</button></div>`;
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
    <div class="viewbar">
      <div class="seg" role="tablist">
        <a href="#/" class="${f === 'tutto' ? 'on' : ''}">Tutto</a>
        <a href="#/foto" class="${f === 'foto' ? 'on' : ''}">Foto</a>
        <a href="#/note" class="${f === 'note' ? 'on' : ''}">Note</a>
      </div>
      ${items.size ? '<button class="textbtn" data-a="sel">Seleziona</button>' : ''}
    </div>`;
  view.querySelector('[data-a=sel]')?.addEventListener('click', () => startSelect());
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
  const pend = tags.withTag(tags.PENDING).length;
  if (pend) view.insertAdjacentHTML('beforeend', `<a class="pending-banner" href="#/tag/${tags.PENDING}"><b>${pend} foto in attesa</b> di una raccolta · Sistemale →</a>`);
  view.appendChild(grid(list, { empty: f === 'foto' ? 'Nessuna foto ancora.' : 'Nessuna nota ancora.' }));
}


let tagFilter = '';
function viewTag(tag) {
  tag = tags.normTag(tag);
  const all = sorted(it => store.allTags(it).includes(tag));
  const nP = all.filter(i => i.type === 'photo').length;
  const list = all.filter(it => !tagFilter || it.type === tagFilter);
  setTitle(tag === tags.PENDING ? 'In attesa' : '#' + tag, [nP ? `${nP} foto` : '', all.length - nP ? `${all.length - nP} note` : ''].filter(Boolean).join(' · ') || 'vuota');
  sel.ctx = { tag };
  view.innerHTML = `
    <div class="viewbar">
      <div class="seg" role="tablist">
        <button data-t="" class="${!tagFilter ? 'on' : ''}">Tutto</button>
        <button data-t="photo" class="${tagFilter === 'photo' ? 'on' : ''}">Foto</button>
        <button data-t="note" class="${tagFilter === 'note' ? 'on' : ''}">Note</button>
      </div>
      <button class="textbtn" data-a="sel">Seleziona</button>
      ${tag === tags.PENDING ? '' : '<button class="iconbtn more" data-a="menu" aria-label="Altre azioni">⋯</button>'}
    </div>
    ${tag === tags.PENDING && all.length ? `<p class="pending-hint">Foto importate senza raccolta. Tieni premuto (o tocca <b>Seleziona</b>), scegli le foto e dai loro una raccolta: escono da qui da sole.</p>` : ''}`;
  view.querySelector('.viewbar').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.t !== undefined) { tagFilter = b.dataset.t; route(); return; }
    if (b.dataset.a === 'sel') startSelect();
    let a = b.dataset.a;
    if (a === 'menu') {
      a = await sheet(`<h3>#${esc(tag)}</h3>
        <button class="big" data-v="ren">✎ Rinomina raccolta</button>
        <button class="big danger" data-v="drop">Elimina raccolta<small>Foto e note restano, sparisce solo la raccolta</small></button>`);
    }
    if (a === 'ren') {
      const to = await askText('Rinomina raccolta', tag);
      if (to && tags.normTag(to) !== tag) { await tags.renameTag(tag, to); location.replace('#/tag/' + encodeURIComponent(tags.normTag(to))); }
    }
    if (a === 'drop') {
      if (!confirm(`Togliere #${tag} da ${all.length} element${all.length === 1 ? 'o' : 'i'}? Foto e note restano, sparisce solo la raccolta.`)) return;
      await tags.removeTag(all, tag); toast('Raccolta eliminata'); location.replace('#/raccolte');
    }
  });
  view.appendChild(grid(list, { empty: 'Nessun elemento in questa raccolta.' }));
  // foto che potrebbero stare in questa raccolta (in base a quelle che ci sono già)
  const sug = nP ? tags.suggestForTag(tag, 12) : [];
  if (sug.length) {
    const box = document.createElement('section');
    box.className = 'suggest-box';
    box.innerHTML = `<h4>Potrebbero stare in questa raccolta</h4>
      <div class="mini">${sug.map(it => `<div class="m photo sug" data-id="${it.id}"><a href="#/i/${it.id}"><img data-thumb="${esc(it.thumbKey || it.blobKey)}" alt=""></a><button data-add="${it.id}">＋ Aggiungi</button></div>`).join('')}</div>
      <button class="btn" data-addall="1">Aggiungi tutte (${sug.length})</button>`;
    box.addEventListener('click', async (e) => {
      const one = e.target.closest('[data-add]'), allB = e.target.closest('[data-addall]');
      if (one) { await tags.addTag([items.get(one.dataset.add)], tag); toast(`Aggiunta a #${tag}`); }
      if (allB) { await tags.addTag(sug, tag); toast(`${sug.length} foto aggiunte a #${tag}`); }
    });
    view.appendChild(box);
    hydrate(box);
  }
  return () => { sel.ctx = null; };
}

// ---------- raccolte (i tag come cartelle) ----------
function viewCollections() {
  setTitle('Raccolte', 'i tuoi tag, come cartelle');
  const counts = tags.tagCounts();
  const groups = [...counts.keys()].map(t => {
    const its = sorted(it => store.allTags(it).includes(t));
    const cover = its.find(i => i.type === 'photo');
    const last = Math.max(...its.map(i => i.updated || i.created || 0));
    return { t, its, cover, last, nP: its.filter(i => i.type === 'photo').length };
  }).sort((a, b) => (b.t === tags.PENDING) - (a.t === tags.PENDING) || b.last - a.last);
  const untagged = [...items.values()].filter(i => i.type === 'photo' && !store.allTags(i).length);
  view.innerHTML = `
    <div class="viewbar">
      <button class="pillbtn primary" data-a="new">＋ Nuova raccolta</button>
      <a class="textbtn" href="#/grafo">⁂ Grafo</a>
    </div>
    ${!groups.length ? `<div class="welcome"><h2>Nessuna raccolta</h2>
      <p>Una raccolta è un tag: aprila da una foto con <b>＋ Raccolta</b>, oppure tieni premuto su più foto per sceglierle insieme e aggiungerle tutte.</p>
      <p class="small muted">A differenza delle cartelle, una foto può stare in più raccolte.</p></div>` : ''}
    <div class="albums">
      ${groups.map(g => `<a class="album${g.t === tags.PENDING ? ' pending' : ''}" href="#/tag/${encodeURIComponent(g.t)}">
        <div class="cover">${g.cover ? `<img data-thumb="${esc(g.cover.thumbKey || g.cover.blobKey)}" alt="">` : `<span class="noteicon">✎</span>`}</div>
        <b>${esc(tags.tagLabel(g.t))}</b><small>${[g.nP ? `${g.nP} foto` : '', g.its.length - g.nP ? `${g.its.length - g.nP} note` : ''].filter(Boolean).join(' · ')}</small></a>`).join('')}
      ${untagged.length ? `<a class="album untagged" href="#/senza-raccolta">
        <div class="cover">${untagged[0] ? `<img data-thumb="${esc(untagged[0].thumbKey || untagged[0].blobKey)}" alt="">` : ''}</div>
        <b>Senza raccolta</b><small>${untagged.length} foto da sistemare</small></a>` : ''}
    </div>`;
  hydrate(view);
  view.querySelector('[data-a=new]').onclick = async () => {
    const t = await pickTag({ title: 'Nuova raccolta' });
    if (!t) return;
    toast('Ora scegli le foto da mettere nella raccolta');
    pendingNewTag = tags.normTag(t);
    location.hash = '#/foto';
  };
}

// Foto senza alcun tag: comode da sistemare a gruppi
function viewUntagged() {
  const list = sorted(i => i.type === 'photo' && !store.allTags(i).length);
  setTitle('Senza raccolta', `${list.length} foto`);
  view.innerHTML = `<div class="viewbar"><span></span><button class="textbtn" data-a="sel">Seleziona</button></div>`;
  view.querySelector('[data-a=sel]').onclick = () => startSelect();
  view.appendChild(grid(list, { empty: 'Tutte le foto sono in almeno una raccolta.' }));
}
let pendingNewTag = null;

let lastQuery = '';
function viewSearch(q) {
  setTitle('Cerca', '');
  view.innerHTML = `
    <form class="searchbar" autocomplete="off">
      <input type="search" name="q" placeholder="es. scontrino ristorante, tramonto al mare…" value="${esc(q ?? lastQuery)}" enterkeyhint="search">
    </form>
    <div class="viewbar">
      <div class="seg filt" role="tablist">
        <button data-t="" class="on">Tutto</button><button data-t="photo">Foto</button><button data-t="note">Note</button>
      </div>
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
      <div class="tagwrap">${tagRow(it)}</div>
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

  // tag della scheda: tocca × per togliere, ＋ per aggiungere
  const tagwrap = $('.tagwrap', view);
  tagwrap.addEventListener('click', async (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { await tags.removeTag([it], rm.dataset.rm); if (ta.value !== it.body) ta.value = it.body || ''; return; }
    if (e.target.closest('.tadd')) {
      const t = await pickTag({ title: 'Aggiungi a una raccolta', exclude: store.allTags(it) });
      if (t) await tags.addTag([it], t);
    }
  });

  renderRelations(it);
  let relT;
  const off = store.onChange((k, x) => {
    if (x && x.id === it.id) tagwrap.innerHTML = tagRow(it);
    clearTimeout(relT); relT = setTimeout(() => renderRelations(it), 300);
  });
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
    <button class="big" data-v="gallery">▣ Importa foto dalla galleria<small>Scegline quante vuoi; per un album intero vedi sotto</small></button>
    <button class="big" data-v="camera">◉ Scatta una foto</button>
    <p class="small muted">Album intero: nella Galleria apri l'album, <b>Seleziona tutto → Condividi → Memoria</b>.</p>`);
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
  const newOnes = [];
  for (const [i, f] of files.entries()) {
    if (files.length > 1) toast(`Aggiungo ${i + 1}/${files.length}…`, 10000);
    try {
      const { item, duplicate } = await store.addPhoto(f, { source: 'app' });
      duplicate ? dup++ : added++;
      if (!duplicate) newOnes.push(item);
      last = item;
    } catch (e) { console.error(e); }
  }
  const msg = [];
  if (added) msg.push(added === 1 ? '1 foto aggiunta' : `${added} foto aggiunte`);
  if (dup) msg.push(dup === 1 ? (added ? '1 era già presente' : 'Questa foto c\'era già') : `${dup} erano già presenti`);
  if (!newOnes.length) { toast(msg.join(', ') || 'Nessuna foto aggiunta'); if (last) location.hash = `#/i/${last.id}`; return; }
  if (dup) toast(msg.join(', '));
  const where = await fileNewPhotos(newOnes);
  if (newOnes.length === 1) location.hash = `#/i/${newOnes[0].id}`;
  else location.hash = '#/tag/' + encodeURIComponent(where);
}

// ---------- router ----------
async function route() {
  if (cleanup) { const c = cleanup; cleanup = null; try { await c(); } catch (e) { console.error(e); } }
  if (sel.on) endSelect();
  const h = decodeURIComponent(location.hash.slice(1) || '/');
  const parts = h.split('/').filter(Boolean);
  view.innerHTML = '';
  window.scrollTo(0, 0);
  document.querySelectorAll('nav a[data-r]').forEach(a => a.classList.toggle('on', a.dataset.r === (parts[0] || 'home') || (a.dataset.r === 'home' && ['foto', 'note'].includes(parts[0])) || (a.dataset.r === 'raccolte' && ['tag', 'senza-raccolta', 'grafo'].includes(parts[0]))));
  $('#back').hidden = !['i', 'tag', 'crea', 'senza-raccolta', 'grafo'].includes(parts[0]);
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
    case 'raccolte': r = viewCollections(); break;
    case 'senza-raccolta': r = viewUntagged(); break;
    case 'grafo': r = viewGraph(); break;
    case 'altro': r = viewMore(); break;
    default: r = viewHome('tutto');
  }
  cleanup = typeof r === 'function' ? r : null;
  // le liste si aggiornano da sole quando arrivano nuove foto o note
  // dopo "Nuova raccolta": si scelgono le foto da mettere dentro
  if (pendingNewTag && parts[0] === 'foto') {
    sel.ctx = { newTag: pendingNewTag };
    pendingNewTag = null;
    startSelect();
  }
  if ([undefined, 'foto', 'note', 'tag', 'raccolte', 'senza-raccolta'].includes(parts[0])) {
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
  else if (parts[0] === 'raccolte') viewCollections();
  else if (parts[0] === 'senza-raccolta') viewUntagged();
  else viewHome(parts[0] === 'foto' ? 'foto' : parts[0] === 'note' ? 'note' : 'tutto');
  if (sel.on) selBar();
}

// ---------- avvio ----------
async function handleShared() {
  const inbox = await db.takeInbox();
  if (!inbox.length) return;
  let created = [];
  for (const e of inbox) created = created.concat(await io.importShared(e));
  history.replaceState(null, '', location.pathname);
  const photos = created.filter(c => c.type === 'photo' && !store.allTags(c).length);
  let where = null;
  if (photos.length) { route(); where = await fileNewPhotos(photos); }
  if (created.length === 1) location.hash = `#/i/${created[0].id}`;
  else if (where) location.hash = '#/tag/' + encodeURIComponent(where);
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
