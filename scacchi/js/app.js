import { allGames, putGames, clearGames, kvGet, kvSet } from './db.js';
import { login, handleCallback, logout, streamGames, toRecord, posKey, cloudEval, gameUrl, analysisUrl } from './lichess.js';
import { filterGames, buildTree, criticalEdges, recurringErrors, openingStats, typicalPosition, mostCommon, autoMinN, deficit, turnOf } from './analysis.js';
import { miniBoard, bigBoard, sanOf, playMove, fullFen, resizeBoards, ARROW } from './board.js';
import { Chess } from '../vendor/lib.js';

const $ = (s, el = document) => el.querySelector(s);
const START = posKey(new Chess().fen());
const SPEEDS = [['ultraBullet', 'UltraBullet'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['classical', 'Classica'], ['correspondence', 'Corrispondenza']];
const SPEED_NAME = Object.fromEntries(SPEEDS);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (x, d = 1) => x.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x) => `${Math.round(x * 100)}%`;
const signed = (x, d = 1) => (x > 0 ? '+' : x < 0 ? '−' : '±') + num(Math.abs(x), d);
const enc = encodeURIComponent;
const date = (t) => new Date(t).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: '2-digit' });

// ---------------- stato ----------------

function load(k, d) { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

const S = {
  games: [],
  owner: null,
  auth: load('scacchi.auth', { token: null, username: null }),
  dl: load('scacchi.dl', { username: '', perfs: ['blitz', 'rapid', 'classical'], rated: true, months: 12, max: 2000 }),
  f: load('scacchi.f', { color: 'w', speeds: [], months: 0, depth: 12, minN: 0 }),
  busy: null,      // download in corso
  line: null,      // linea seguita nell'esploratore {sans, ucis, keys}
  cache: null,
  filtersOpen: false,
  sort: 'deficit',
};
const saveF = () => { save('scacchi.f', S.f); S.cache = null; };

function data() {
  const sig = JSON.stringify([S.f, S.games.length]);
  if (S.cache?.sig === sig) return S.cache;
  const games = filterGames(S.games, { color: S.f.color, speeds: S.f.speeds, months: S.f.months });
  const tree = buildTree(games, S.f.depth * 2);
  return S.cache = { sig, games, tree, minN: S.f.minN || autoMinN(games.length) };
}

// ---------------- pezzi di interfaccia ----------------

function wdl(st) {
  const n = st.n || 1;
  return `<div class="wdl" aria-label="${st.w} vinte, ${st.d} patte, ${st.l} perse"><i class="w" style="width:${st.w / n * 100}%"></i><i class="d" style="width:${st.d / n * 100}%"></i><i class="l" style="width:${st.l / n * 100}%"></i></div>`;
}
function scoreLine(st) {
  return `${st.n} ${st.n === 1 ? 'partita' : 'partite'} · ${pct(st.act / st.n)} <span class="mut">(atteso ${pct(st.exp / st.n)})</span>`;
}
function badge(st) {
  const d = -deficit(st);
  return `<span class="badge ${d < -0.25 ? 'neg' : d > 0.25 ? 'pos' : ''}">${signed(d)}</span>`;
}
function moveLabel(ply, san) {
  const n = Math.floor(ply / 2) + 1;
  return ply % 2 === 0 ? `${n}.${san}` : `${n}…${san}`;
}
function lineText(sans, hl = -1) {
  return sans.map((s, i) => {
    const t = i % 2 === 0 ? `${i / 2 + 1}.${s}` : s;
    return i === hl ? `<b>${esc(t)}</b>` : esc(t);
  }).join(' ') || 'posizione iniziale';
}
function pathOf(node, games) {
  const g = games[node.path.gi], p = node.path.p;
  return { sans: g.s.slice(0, p), ucis: g.u.slice(0, p), keys: g.f.slice(0, p + 1) };
}

function toolbar() {
  const f = S.f;
  const present = new Set(S.games.map(g => g.sp));
  const sp = f.speeds.length ? f.speeds.map(s => SPEED_NAME[s]).join(', ') : 'tutte le cadenze';
  const per = f.months ? `ultimi ${f.months} mesi` : 'tutto il periodo';
  const sel = (id, opts, v) => `<select id="${id}">${opts.map(([val, lab]) => `<option value="${val}"${val === v ? ' selected' : ''}>${lab}</option>`).join('')}</select>`;
  return `<div class="bar">
    <div class="seg" role="group" aria-label="Colore">
      <button data-act="color" data-v="w" aria-pressed="${f.color === 'w'}"><span class="dot wdot"></span>Bianco</button>
      <button data-act="color" data-v="b" aria-pressed="${f.color === 'b'}"><span class="dot bdot"></span>Nero</button>
    </div>
    <button class="ghost" data-act="filters" aria-expanded="${S.filtersOpen}">Filtri</button>
  </div>
  <p class="fsum">${esc(sp)} · ${per} · prime ${f.depth} mosse · min. ${data().minN} partite</p>
  <div class="fpanel" ${S.filtersOpen ? '' : 'hidden'}>
    <div class="chips">${SPEEDS.filter(([k]) => present.has(k)).map(([k, l]) => `<button class="chip" data-act="speed" data-v="${k}" aria-pressed="${f.speeds.includes(k)}">${l}</button>`).join('')}</div>
    <label>Periodo ${sel('f-months', [[0, 'Tutto'], [1, 'Ultimo mese'], [3, '3 mesi'], [6, '6 mesi'], [12, '12 mesi'], [24, '24 mesi']], f.months)}</label>
    <label>Profondità ${sel('f-depth', [[6, '6 mosse'], [8, '8 mosse'], [10, '10 mosse'], [12, '12 mosse'], [16, '16 mosse']], f.depth)}</label>
    <label>Minimo partite per posizione ${sel('f-minN', [[0, 'Automatico'], [2, '2'], [3, '3'], [5, '5'], [8, '8'], [12, '12'], [20, '20']], f.minN)}</label>
  </div>`;
}

function critCard(x, games, color) {
  const { node, edge } = x;
  const path = pathOf(node, games);
  const sans = [...path.sans, edge.san];
  const mine = turnOf(node.key) === color;
  const nm = mostCommon(edge.gi.map(i => games[i].nm));
  const href = mine ? `#pos/${enc(node.key)}/${enc(edge.san)}` : `#pos/${enc(edge.to)}`;
  return `<a class="card crit" href="${href}">
    ${miniBoard(edge.to, color, [{ uci: edge.uci, color: ARROW.bad }])}
    <div class="ct">
      <div class="kicker">${mine ? 'Quando giochi' : 'Quando l’avversario risponde'} <b>${esc(moveLabel(node.ply, edge.san))}</b></div>
      <div class="line">${lineText(sans, sans.length - 1)}</div>
      <div class="opn">${esc(nm)}</div>
      ${wdl(edge)}
      <div class="meta">${scoreLine(edge)} ${badge(edge)}</div>
    </div></a>`;
}

function errCard(x, games, color) {
  const { node, m } = x;
  const path = pathOf(node, games);
  const ch = new Chess(fullFen(node.key, node.ply));
  const bestSan = m.best ? sanOf(node.key, m.best, node.ply) : null;
  const bestUci = bestSan ? (() => { const mv = ch.move(bestSan); return mv.from + mv.to; })() : null;
  const parts = [m.B && `${m.B} ${m.B === 1 ? 'errore grave' : 'errori gravi'}`, m.M && `${m.M} ${m.M === 1 ? 'errore' : 'errori'}`, m.I && `${m.I} ${m.I === 1 ? 'imprecisione' : 'imprecisioni'}`].filter(Boolean);
  return `<a class="card crit" href="#pos/${enc(node.key)}/${enc(m.san)}">
    ${miniBoard(node.key, color, [{ uci: m.uci, color: ARROW.bad }, ...(bestUci ? [{ uci: bestUci, color: ARROW.good }] : [])])}
    <div class="ct">
      <div class="kicker">Hai giocato <b>${esc(moveLabel(node.ply, m.san))}</b> · ${parts.join(', ')}</div>
      <div class="line">${lineText(path.sans)}</div>
      ${bestSan ? `<div class="meta">Lichess suggeriva <b class="good">${esc(moveLabel(node.ply, bestSan))}</b></div>` : ''}
      <div class="opn">${esc(mostCommon(m.gi.map(i => games[i].nm)))}</div>
    </div></a>`;
}

function gameRows(list, plyOf) {
  return `<ul class="games">${list.map(g => {
    const r = g.res === 1 ? ['v', 'Vinta'] : g.res === 0 ? ['p', 'Persa'] : ['x', 'Patta'];
    return `<li><a href="${gameUrl(g, plyOf?.(g))}" target="_blank" rel="noopener">
      <span class="res ${r[0]}" title="${r[1]}">${r[0] === 'v' ? '1' : r[0] === 'p' ? '0' : '½'}</span>
      <span class="gn">${g.tit ? `<em>${esc(g.tit)}</em> ` : ''}${esc(g.on)} <span class="mut">${g.op}</span></span>
      <span class="mut gd">${SPEED_NAME[g.sp] || ''} · ${date(g.t)}</span></a></li>`;
  }).join('')}</ul>`;
}

const empty = (msg) => `<div class="empty"><p>${msg}</p><a class="btn" href="#partite">Scarica le partite</a></div>`;

// ---------------- viste ----------------

function viewHome() {
  const a = S.auth, d = S.dl;
  const w = S.games.filter(g => g.c === 'w'), b = S.games.filter(g => g.c === 'b');
  const sc = (arr) => arr.length ? pct(arr.reduce((s, g) => s + g.res, 0) / arr.length) : '–';
  const analyzed = S.games.filter(g => g.ev).length;
  const t = S.games.map(g => g.t);
  const sameSettings = S.games.length && S.owner === (a.token ? a.username : d.username).toLowerCase();
  return `
  <section class="hero">
    ${miniBoard('r1bqkbnr/pp1ppppp/2n5/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq', 'w', [{ uci: 'd2d4', color: ARROW.good }, { uci: 'f1b5', color: ARROW.neutral }, { uci: 'b1c3', color: ARROW.bad }])}
    <div>
      <h1>Le aperture dove perdi punti</h1>
      <p>Scarica le tue partite da Lichess: l’app trova le aperture e le posizioni in cui rendi meno di quanto prevede il tuo Elo. Tutto resta su questo telefono.</p>
    </div>
  </section>

  <section class="panel">
    <h2>Account Lichess</h2>
    ${a.token ? `<p>Collegato come <b>${esc(a.username)}</b>. <button class="link" data-act="logout">Esci</button></p>` : `
      <button class="btn" data-act="login">Accedi con Lichess</button>
      <p class="mut small">Con l’accesso il download delle tue partite è circa tre volte più veloce. L’app chiede solo di leggere il nome utente.</p>
      <div class="or">oppure</div>
      <label>Nome utente <input id="dl-user" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="es. DrNykterstein" value="${esc(d.username)}"></label>`}
  </section>

  <section class="panel">
    <h2>Quali partite</h2>
    <div class="chips">${SPEEDS.map(([k, l]) => `<button class="chip" data-act="perf" data-v="${k}" aria-pressed="${d.perfs.includes(k)}">${l}</button>`).join('')}</div>
    <div class="grid2">
      <label>Periodo <select id="dl-months">${[[1, 'Ultimo mese'], [3, '3 mesi'], [6, '6 mesi'], [12, '12 mesi'], [24, '24 mesi'], [0, 'Tutto']].map(([v, l]) => `<option value="${v}"${v === d.months ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Al massimo <select id="dl-max">${[[500, '500 partite'], [1000, '1000 partite'], [2000, '2000 partite'], [5000, '5000 partite'], [0, 'Tutte']].map(([v, l]) => `<option value="${v}"${v === d.max ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <label class="check"><input type="checkbox" id="dl-rated" ${d.rated ? 'checked' : ''}> Solo partite classificate</label>
    <div class="actions">
      ${S.busy ? `<button class="btn" data-act="stop">Interrompi</button>` : sameSettings
        ? `<button class="btn" data-act="update">Scarica le nuove</button><button class="ghost" data-act="full">Riscarica tutto</button>`
        : `<button class="btn" data-act="full">Scarica partite</button>`}
    </div>
    <div id="progress" class="progress" ${S.busy ? '' : 'hidden'}>${S.busy ? progressHtml() : ''}</div>
  </section>

  ${S.games.length ? `
  <section class="panel">
    <h2>Le tue partite${S.owner ? ` · ${esc(S.owner)}` : ''}</h2>
    <div class="stats">
      <div><b>${S.games.length}</b><span>partite</span></div>
      <div><b>${sc(w)}</b><span>col Bianco (${w.length})</span></div>
      <div><b>${sc(b)}</b><span>col Nero (${b.length})</span></div>
      <div><b>${analyzed}</b><span>analizzate</span></div>
    </div>
    <p class="mut small">Dal ${date(Math.min(...t))} al ${date(Math.max(...t))}.${analyzed ? '' : ' Le partite analizzate dal computer su Lichess mostrano anche gli errori ricorrenti.'}</p>
    <div class="actions"><a class="btn" href="#critiche">Posizioni critiche</a><a class="ghost" href="#aperture">Aperture</a></div>
    <p><button class="link danger" data-act="wipe">Cancella le partite salvate</button></p>
  </section>` : ''}
  <p class="foot mut small">“Atteso” è il risultato previsto dalla differenza Elo con l’avversario: i punti in rosso sono quelli persi rispetto a quella previsione.</p>`;
}

function viewOpenings() {
  if (!S.games.length) return empty('Non ci sono ancora partite.');
  const { games, minN } = data();
  if (!games.length) return toolbar() + `<p class="empty">Nessuna partita con questi filtri.</p>`;
  const all = { n: games.length, act: games.reduce((s, g) => s + g.res, 0), exp: 0 };
  const fams = openingStats(games);
  for (const F of fams) all.exp += F.exp;
  const key = S.sort === 'deficit' ? (x) => deficit(x) : (x) => x.n;
  fams.sort((a, b) => key(b) - key(a));
  const row = (x, href) => `<a class="row" href="${href}">
      <div class="rt"><span class="nm">${esc(x.name)}</span>${badge(x)}</div>
      ${wdl(x)}<div class="meta">${scoreLine(x)}</div></a>`;
  return toolbar() + `
    <p class="summary">Col ${S.f.color === 'w' ? 'Bianco' : 'Nero'}: <b>${scoreLine(all)}</b></p>
    <div class="seg small" role="group" aria-label="Ordina">
      <button data-act="sort" data-v="deficit" aria-pressed="${S.sort === 'deficit'}">Dove soffri</button>
      <button data-act="sort" data-v="n" aria-pressed="${S.sort === 'n'}">Più giocate</button>
    </div>
    <div class="list">${fams.map(F => {
      const vars = [...F.vars.values()].filter(v => v.name !== F.name || F.vars.size > 1).sort((a, b) => key(b) - key(a));
      return `<div class="fam">${row(F, `#apertura/${enc(F.name)}`)}
        ${vars.length > 1 && F.n >= minN ? `<details><summary>${vars.length} varianti</summary>${vars.map(v => row(v, `#apertura/${enc(F.name)}/${enc(v.name)}`)).join('')}</details>` : ''}</div>`;
    }).join('')}</div>`;
}

function viewOpening(fam, variant) {
  if (!S.games.length) return empty('Non ci sono ancora partite.');
  const { games } = data();
  const sub = games.filter(g => g.nm.split(':')[0].trim() === fam && (!variant || g.nm === variant));
  const head = `<a class="back" href="#aperture">← Aperture</a><h1 class="title">${esc(variant || fam)}</h1>`;
  if (!sub.length) return toolbar() + head + `<p class="empty">Nessuna partita in questa apertura col ${S.f.color === 'w' ? 'Bianco' : 'Nero'} e con questi filtri.</p>`;
  const st = openingStats(sub)[0];
  const tp = typicalPosition(sub);
  const tree = buildTree(sub, S.f.depth * 2);
  const minN = Math.max(2, Math.min(data().minN, Math.round(sub.length / 15)));
  const crit = criticalEdges(tree, minN, 12);
  const errs = recurringErrors(tree, 8);
  const vars = variant ? [] : [...st.vars.values()].sort((a, b) => deficit(b) - deficit(a));
  const statsOf = variant ? st.vars.get(variant) : st;
  return toolbar() + head + `
    <div class="ohead">
      <a href="#pos/${enc(tp.k)}" class="obrd">${miniBoard(tp.k, S.f.color, tp.p ? [{ uci: tp.g.u[tp.p - 1], color: ARROW.neutral }] : [])}</a>
      <div>${wdl(statsOf)}<p class="meta">${scoreLine(statsOf)} ${badge(statsOf)}</p>
      <p class="line">${lineText(tp.g.s.slice(0, tp.p))}</p>
      <a class="btn" href="#pos/${enc(tp.k)}">Esplora da qui</a></div>
    </div>
    <h2>Dove ti mettono in difficoltà</h2>
    ${crit.length ? `<div class="cards">${crit.map(x => critCard(x, sub, S.f.color)).join('')}</div>` : `<p class="mut">Nessuna diramazione con almeno ${minN} partite va peggio della media dell’apertura.</p>`}
    ${errs.length ? `<h2>Errori ricorrenti</h2><div class="cards">${errs.map(x => errCard(x, sub, S.f.color)).join('')}</div>` : ''}
    ${vars.length > 1 ? `<h2>Varianti</h2><div class="list">${vars.map(v => `<a class="row" href="#apertura/${enc(fam)}/${enc(v.name)}"><div class="rt"><span class="nm">${esc(v.name.replace(fam + ': ', ''))}</span>${badge(v)}</div>${wdl(v)}<div class="meta">${scoreLine(v)}</div></a>`).join('')}</div>` : ''}
    <h2>Ultime partite</h2>${gameRows([...sub].sort((a, b) => b.t - a.t).slice(0, 15), g => Math.min(g.opl || 0, g.f.length - 1))}`;
}

function viewCritical() {
  if (!S.games.length) return empty('Non ci sono ancora partite.');
  const { games, tree, minN } = data();
  if (!games.length) return toolbar() + `<p class="empty">Nessuna partita con questi filtri.</p>`;
  const crit = criticalEdges(tree, minN, 30);
  const errs = recurringErrors(tree, 20);
  const analyzed = games.filter(g => g.ev).length;
  return toolbar() + `
    <h2>Posizioni critiche</h2>
    <p class="mut small">Le mosse dopo cui i tuoi risultati crollano rispetto alla posizione precedente, ordinate per punti persi.</p>
    ${crit.length ? `<div class="cards">${crit.map(x => critCard(x, games, S.f.color)).join('')}</div>` : `<p class="empty">Nessuna posizione con almeno ${minN} partite va peggio della media. Prova ad abbassare il minimo nei filtri.</p>`}
    <h2>Errori ricorrenti</h2>
    ${errs.length ? `<p class="mut small">Mosse che il computer di Lichess ha segnato come errori almeno due volte, nelle ${analyzed} partite analizzate.</p><div class="cards">${errs.map(x => errCard(x, games, S.f.color)).join('')}</div>`
      : `<p class="mut small">${analyzed ? `Nelle ${analyzed} partite analizzate non ci sono errori d’apertura ripetuti.` : 'Nessuna di queste partite è stata analizzata dal computer. Su Lichess, apri una partita e tocca “Richiedi analisi del computer”: alla prossima sincronizzazione gli errori compariranno qui.'}</p>`}`;
}

function viewPosition(key, hlSan) {
  if (!S.games.length) return empty('Non ci sono ancora partite.');
  const { games, tree } = data();
  const color = S.f.color;
  const node = tree.get(key);

  // linea seguita fin qui
  let L = S.line;
  const at = L ? L.keys.lastIndexOf(key) : -1;
  if (at >= 0) L = { sans: L.sans.slice(0, at), ucis: L.ucis.slice(0, at), keys: L.keys.slice(0, at + 1) };
  else if (node) L = pathOf(node, games);
  else L = { sans: [], ucis: [], keys: [key], unknown: key !== START };
  S.line = L;
  const ply = node ? node.ply : L.sans.length;
  const myTurn = turnOf(key) === color;

  const kids = node ? [...node.kids.values()].sort((a, b) => b.n - a.n) : [];
  const errs = node ? [...node.err.values()] : [];
  const crumbs = L.unknown ? '<span class="mut">posizione raggiunta dall’esploratore</span>' : L.sans.map((s, i) => {
    const lab = i % 2 === 0 ? `${i / 2 + 1}.${s}` : s;
    return `<a href="#pos/${enc(L.keys[i + 1])}" class="${i === L.sans.length - 1 ? 'cur' : ''}">${esc(lab)}</a>`;
  }).join(' ');

  setTimeout(() => mountBoard(key, ply, L, kids, hlSan, node), 0);
  return toolbar() + `
    <div class="crumbs"><a href="#pos/${enc(START)}">Inizio</a> ${crumbs}</div>
    <div class="boardwrap"><div id="board" class="board"></div></div>
    <div class="nav">
      <button class="ghost" data-act="prev" ${L.sans.length ? '' : 'disabled'} aria-label="Mossa precedente">←</button>
      <a class="ghost" href="${analysisUrl(fullFen(key, ply), color)}" target="_blank" rel="noopener">Analizza su Lichess ↗</a>
    </div>
    <p id="engine" class="engine mut small">Valutazione del motore…</p>
    ${node ? `
      <div class="pstat">${wdl(node)}<p class="meta">In questa posizione: ${scoreLine(node)} ${badge(node)}</p>
      ${node.evN ? `<p class="mut small">Nelle ${node.evN} partite analizzate la valutazione qui era in media <b>${signed(node.evSum / node.evN / 100, 2)}</b> per te.</p>` : ''}</div>
      ${kids.length ? `<h2>${myTurn ? 'Le tue mosse' : 'Le risposte dei tuoi avversari'}</h2>
      <table class="moves"><thead><tr><th>Mossa</th><th>Partite</th><th class="wcol">Risultati</th><th>Punti</th><th>Δ</th></tr></thead><tbody>
      ${kids.map(k => `<tr class="${k.san === hlSan ? 'hl' : ''}" data-href="#pos/${enc(k.to)}" data-san="${esc(k.san)}" data-uci="${k.uci}">
        <td><a href="#pos/${enc(k.to)}">${esc(moveLabel(ply, k.san))}</a></td><td>${k.n}</td><td class="wcol">${wdl(k)}</td><td>${pct(k.act / k.n)}</td><td>${badge(k)}</td></tr>`).join('')}
      </tbody></table>` : '<p class="mut">Le tue partite si fermano qui (o oltre la profondità scelta nei filtri).</p>'}
      ${errs.length ? `<h2>Errori qui</h2><ul class="errs">${errs.map(m => {
        const best = m.best ? sanOf(key, m.best, ply) : null;
        return `<li><b class="bad">${esc(moveLabel(ply, m.san))}</b> segnata ${m.B + m.M + m.I} ${m.B + m.M + m.I === 1 ? 'volta' : 'volte'} come errore${best ? ` · meglio <b class="good">${esc(moveLabel(ply, best))}</b>` : ''}</li>`;
      }).join('')}</ul>` : ''}
      <h2>Partite passate da qui</h2>
      ${gameRows(node.gi.map(i => games[i]).sort((a, b) => b.t - a.t).slice(0, 15), g => g.f.indexOf(key))}
    ` : `<p class="empty">Non hai partite col ${color === 'w' ? 'Bianco' : 'Nero'} in questa posizione${S.f.speeds.length || S.f.months ? ' con questi filtri' : ''}. Muovi i pezzi per esplorare.</p>`}`;
}

function mountBoard(key, ply, L, kids, hlSan, node) {
  const el = $('#board');
  if (!el) return;
  const color = S.f.color;
  const total = node?.n || 1;
  const shapes = kids.slice(0, 6).map(k => {
    const d = (k.act - k.exp) / k.n;
    const brush = d < -0.08 ? 'red' : d > 0.08 ? 'green' : 'yellow';
    return { orig: k.uci.slice(0, 2), dest: k.uci.slice(2, 4), brush, modifiers: { lineWidth: Math.round(5 + 11 * (k.n / total) + (k.san === hlSan ? 4 : 0)) } };
  });
  const lastUci = L.ucis[L.ucis.length - 1];
  const cg = bigBoard(el, {
    key, ply, orient: color, lastUci, shapes,
    onMove: (from, to) => {
      const m = playMove(key, ply, from, to);
      S.line = { sans: [...L.sans, m.san], ucis: [...L.ucis, m.uci], keys: [...L.keys, m.key], unknown: L.unknown };
      location.hash = `#pos/${enc(m.key)}`;
    },
  });
  const token = location.hash;
  const fen = fullFen(key, ply);
  cloudEval(fen).then(res => {
    if (location.hash !== token) return;
    const out = $('#engine');
    const pv = res?.pvs?.[0];
    if (!pv) { out.textContent = 'Il cloud di Lichess non ha una valutazione per questa posizione.'; return; }
    const v = pv.mate != null ? `matto in ${Math.abs(pv.mate)}` : signed(pv.cp / 100, 2);
    const first = pv.moves?.split(' ')[0];
    const san = first && sanOf(key, first, ply);
    out.innerHTML = `Motore (cloud Lichess, profondità ${res.depth}): <b>${esc(v)}</b> per il Bianco${san ? ` · mossa migliore <b class="best">${esc(moveLabel(ply, san))}</b>` : ''}`;
    if (san) {
      const mv = new Chess(fen).move(san);
      cg.setAutoShapes([...shapes, { orig: mv.from, dest: mv.to, brush: 'blue', modifiers: { lineWidth: 7 } }]);
    }
  }).catch(() => { if (location.hash === token) $('#engine').textContent = 'Valutazione del motore non disponibile (sei offline?).'; });
}

// ---------------- download ----------------

function progressHtml() {
  const b = S.busy;
  const frac = b.max ? Math.min(1, b.seen / b.max) : null;
  return `<div class="pbar ${frac == null ? 'indet' : ''}"><i style="width:${frac == null ? 30 : frac * 100}%"></i></div>
    <p class="small">${b.seen ? `Ricevute ${b.seen} partite, ${b.kept} utili…` : 'Mi collego a Lichess…'} <span class="mut">${b.rate ? `${Math.round(b.rate)} al secondo` : ''}</span></p>`;
}
function showProgress() {
  const el = $('#progress');
  if (el) { el.hidden = false; el.innerHTML = progressHtml(); }
}

async function download(full) {
  readDlForm();
  const username = (S.auth.token ? S.auth.username : S.dl.username).trim();
  if (!username) { toast('Scrivi il tuo nome utente Lichess o accedi.'); $('#dl-user')?.focus(); return; }
  if (!S.dl.perfs.length) { toast('Scegli almeno una cadenza.'); return; }
  const me = username.toLowerCase();
  const sig = JSON.stringify({ me, perfs: [...S.dl.perfs].sort(), rated: S.dl.rated });
  const prevSig = await kvGet('dlsig');
  let since = 0, max = S.dl.max || undefined;
  const incremental = !full && S.games.length && prevSig === sig;
  if (incremental) {
    since = Math.max(...S.games.map(g => g.t)) + 1;
    max = undefined;
  } else {
    if (S.dl.months) since = Date.now() - S.dl.months * 30.44 * 864e5;
  }
  if (!location.hash) history.replaceState(null, '', '#partite');
  const ctrl = new AbortController();
  S.busy = { ctrl, seen: 0, kept: 0, max, t0: performance.now(), rate: 0 };
  render();
  const fresh = [];
  let batch = [];
  const flush = async () => { if (batch.length) { await putGames(batch); fresh.push(...batch); batch = []; } };
  const run = async (token) => {
    for await (const g of streamGames({ username, token, since, max, perfs: S.dl.perfs, rated: S.dl.rated, signal: ctrl.signal })) {
      S.busy.seen++;
      const rec = toRecord(g, me);
      if (rec) { batch.push(rec); S.busy.kept++; }
      if (batch.length >= 100) await flush();
      if (S.busy.seen % 10 === 0) {
        S.busy.rate = S.busy.seen / ((performance.now() - S.busy.t0) / 1000);
        showProgress();
      }
    }
  };
  try {
    if (!incremental) { await clearGames(); S.games = []; }
    await kvSet('owner', me); S.owner = me;
    try { await run(S.auth.token); }
    catch (e) {
      if (e.code !== 401) throw e;
      S.auth = { token: null, username: S.auth.username }; save('scacchi.auth', S.auth);
      S.dl.username = username; save('scacchi.dl', S.dl);
      await run(null);
    }
    await flush();
    await kvSet('dlsig', sig);
    toast(fresh.length ? `${fresh.length} partite ${incremental ? 'nuove' : 'salvate'}.` : incremental ? 'Nessuna partita nuova.' : 'Nessuna partita trovata con queste impostazioni.');
  } catch (e) {
    await flush().catch(() => {});
    if (e.name === 'AbortError') toast(`Interrotto: ${fresh.length} partite salvate.`);
    else toast(e.message || 'Qualcosa è andato storto.');
  } finally {
    const known = new Set(S.games.map(g => g.id));
    S.games.push(...fresh.filter(g => !known.has(g.id)));
    S.busy = null; S.cache = null;
    render();
  }
}

function readDlForm() {
  const u = $('#dl-user'), m = $('#dl-months'), x = $('#dl-max'), r = $('#dl-rated');
  if (u) S.dl.username = u.value.trim();
  if (m) S.dl.months = +m.value;
  if (x) S.dl.max = +x.value;
  if (r) S.dl.rated = r.checked;
  save('scacchi.dl', S.dl);
}

// ---------------- router ed eventi ----------------

const TITLES = { partite: 'Partite', aperture: 'Aperture', critiche: 'Posizioni critiche', pos: 'Esplora', apertura: 'Apertura' };

function render() {
  const [r, a, b] = location.hash.slice(1).split('/').map(decodeURIComponent);
  const route = r || (S.games.length ? 'critiche' : 'partite');
  let html;
  switch (route) {
    case 'aperture': html = viewOpenings(); break;
    case 'apertura': html = viewOpening(a, b); break;
    case 'critiche': html = viewCritical(); break;
    case 'pos': html = viewPosition(a || START, b); break;
    default: html = viewHome();
  }
  $('#view').innerHTML = html;
  $('#who').textContent = S.owner || S.auth.username || '';
  document.title = `${TITLES[route] || 'Partite'} · Aperture Lichess`;
  const nav = route === 'apertura' ? 'aperture' : route === 'pos' ? 'pos' : TITLES[route] ? route : 'partite';
  document.querySelectorAll('nav.bottom a').forEach(el => el.setAttribute('aria-current', el.dataset.r === nav ? 'page' : 'false'));
  $('nav.bottom a[data-r="pos"]').href = `#pos/${enc(START)}`;
}

let lastRoute = '';
addEventListener('hashchange', () => {
  const r = location.hash.split('/')[0];
  render();
  if (r !== '#pos' || lastRoute !== '#pos') scrollTo(0, 0);
  lastRoute = r;
});
addEventListener('resize', resizeBoards);

document.addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-href]');
  if (row && !e.target.closest('a')) { location.hash = row.dataset.href; return; }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const v = el.dataset.v;
  switch (el.dataset.act) {
    case 'color': S.f.color = v; saveF(); S.line = null; render(); break;
    case 'filters': S.filtersOpen = !S.filtersOpen; render(); break;
    case 'speed': S.f.speeds = S.f.speeds.includes(v) ? S.f.speeds.filter(x => x !== v) : [...S.f.speeds, v]; saveF(); render(); break;
    case 'sort': S.sort = v; render(); break;
    case 'perf': readDlForm(); S.dl.perfs = S.dl.perfs.includes(v) ? S.dl.perfs.filter(x => x !== v) : [...S.dl.perfs, v]; save('scacchi.dl', S.dl); render(); break;
    case 'login': readDlForm(); login(); break;
    case 'logout': logout(S.auth.token); S.auth = { token: null, username: null }; save('scacchi.auth', S.auth); render(); break;
    case 'full': download(true); break;
    case 'update': download(false); break;
    case 'stop': S.busy?.ctrl.abort(); break;
    case 'prev': { const L = S.line; if (L?.keys.length > 1) location.hash = `#pos/${enc(L.keys[L.keys.length - 2])}`; break; }
    case 'wipe': confirmWipe(el); break;
  }
});

document.addEventListener('change', (e) => {
  const id = e.target.id;
  if (id.startsWith('f-')) { S.f[id.slice(2)] = +e.target.value; saveF(); render(); }
  else if (id.startsWith('dl-')) readDlForm();
});

async function confirmWipe(el) {
  if (el.dataset.sure !== '1') { el.dataset.sure = '1'; el.textContent = 'Tocca di nuovo per cancellare tutto'; return; }
  await clearGames(); await kvSet('dlsig', null); await kvSet('owner', null);
  S.games = []; S.owner = null; S.cache = null; S.line = null;
  toast('Partite cancellate.'); render();
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 4000);
}

// ---------------- avvio ----------------

(async () => {
  try {
    const res = await handleCallback();
    if (res) { S.auth = res; save('scacchi.auth', S.auth); toast(`Collegato come ${res.username}.`); location.hash = '#partite'; }
  } catch (e) { toast(e.message); }
  try {
    S.games = await allGames();
    S.owner = await kvGet('owner') || null;
  } catch (e) { toast('Non riesco ad aprire l’archivio locale del browser.'); }
  render();
})();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
