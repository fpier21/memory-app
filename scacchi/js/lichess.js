// Tutto ciò che parla con lichess.org: accesso (OAuth PKCE), download delle partite, valutazioni del cloud.
import { Chess } from '../vendor/lib.js';

export const HOST = 'https://lichess.org';
const CLIENT_ID = 'fpier21-scacchi-aperture';
export const MAX_PLY = 32; // semimosse salvate per partita (16 mosse)

// ---------- accesso con l'account Lichess (OAuth 2 con PKCE, senza server) ----------

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomString = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
export const redirectUri = () => location.origin + location.pathname;

export async function login() {
  const verifier = randomString();
  const state = randomString();
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  localStorage.setItem('oauth', JSON.stringify({ verifier, state }));
  const p = new URLSearchParams({
    response_type: 'code', client_id: CLIENT_ID, redirect_uri: redirectUri(),
    code_challenge_method: 'S256', code_challenge: challenge, state,
  });
  location.href = `${HOST}/oauth?${p}`;
}

// Al ritorno da lichess.org/oauth: scambia il codice con un token. Restituisce null se non c'è nessun ritorno.
export async function handleCallback() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return null;
  history.replaceState(null, '', redirectUri() + location.hash);
  const saved = JSON.parse(localStorage.getItem('oauth') || 'null');
  localStorage.removeItem('oauth');
  if (q.get('error')) throw new Error(q.get('error') === 'access_denied' ? 'Accesso annullato.' : `Lichess ha risposto: ${q.get('error')}`);
  if (!saved || saved.state !== q.get('state')) throw new Error('Accesso non valido, riprova.');
  const r = await fetch(`${HOST}/api/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code', code: q.get('code'), code_verifier: saved.verifier,
      redirect_uri: redirectUri(), client_id: CLIENT_ID,
    }),
  });
  if (!r.ok) throw new Error(`Accesso non riuscito (${r.status}).`);
  const { access_token } = await r.json();
  const acc = await fetch(`${HOST}/api/account`, { headers: { Authorization: `Bearer ${access_token}` } });
  if (!acc.ok) throw new Error(`Non riesco a leggere l'account (${acc.status}).`);
  const { username } = await acc.json();
  return { token: access_token, username };
}

export function logout(token) {
  if (token) fetch(`${HOST}/api/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
}

// ---------- download delle partite (ndjson in streaming) ----------

export async function* streamGames({ username, token, since, max, perfs, rated, signal }) {
  const p = new URLSearchParams({
    moves: 'true', opening: 'true', evals: 'true', clocks: 'false', pgnInJson: 'false', finished: 'true',
  });
  if (max) p.set('max', String(max));
  if (since) p.set('since', String(since));
  if (perfs?.length) p.set('perfType', perfs.join(','));
  if (rated) p.set('rated', 'true');
  const headers = { Accept: 'application/x-ndjson' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let r;
  try {
    r = await fetch(`${HOST}/api/games/user/${encodeURIComponent(username)}?${p}`, { headers, signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('Non riesco a raggiungere Lichess: controlla la connessione.');
  }
  if (r.status === 401 && token) {
    const err = new Error('token'); err.code = 401; throw err;
  }
  if (r.status === 404) throw new Error(`L'utente “${username}” non esiste su Lichess.`);
  if (r.status === 429) throw new Error('Lichess chiede di rallentare: aspetta un minuto e riprova.');
  if (!r.ok) throw new Error(`Lichess ha risposto con un errore (${r.status}).`);
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield JSON.parse(line);
    }
  }
  if (buf.trim()) yield JSON.parse(buf);
}

// Chiave di una posizione: pezzi, tratto e arrocchi (senza en passant e contatori, così le trasposizioni coincidono).
export const posKey = (fen) => fen.split(' ').slice(0, 3).join(' ');
const SKIP = new Set(['created', 'started', 'aborted', 'noStart', 'unknownFinish']);

// Converte una partita di Lichess nel formato compatto salvato sul telefono.
export function toRecord(g, me) {
  if (g.variant !== 'standard' || SKIP.has(g.status)) return null;
  const W = g.players?.white, B = g.players?.black;
  const color = W?.user?.id === me ? 'w' : B?.user?.id === me ? 'b' : null;
  if (!color) return null;
  const mine = color === 'w' ? W : B, opp = color === 'w' ? B : W;
  if (!opp.user || opp.aiLevel || !mine.rating || !opp.rating) return null;
  const all = (g.moves || '').split(' ').filter(Boolean);
  if (all.length < 2) return null;

  const ch = new Chess();
  const s = [], u = [], f = [posKey(ch.fen())];
  for (let i = 0; i < Math.min(MAX_PLY, all.length); i++) {
    let m;
    try { m = ch.move(all[i]); } catch { break; }
    s.push(m.san); u.push(m.from + m.to + (m.promotion || '')); f.push(posKey(ch.fen()));
  }

  // Analisi del computer, se la partita è stata analizzata su Lichess.
  let ev = null; const er = [];
  if (Array.isArray(g.analysis) && g.analysis.length) {
    ev = [];
    for (let i = 0; i < Math.min(g.analysis.length, s.length); i++) {
      const a = g.analysis[i];
      ev.push(a.mate != null ? (a.mate > 0 ? 1000 : -1000) : (a.eval ?? null)); // dopo la semimossa i+1, dal punto di vista del Bianco
      const isMine = (i % 2 === 0) === (color === 'w');
      if (a.judgment && isMine) er.push({ p: i, j: a.judgment.name[0], b: a.best || null }); // I, M, B
    }
  }

  return {
    id: g.id, t: g.createdAt, sp: g.speed, r: g.rated ? 1 : 0, c: color,
    res: g.winner ? (g.winner === (color === 'w' ? 'white' : 'black') ? 1 : 0) : 0.5,
    me: mine.rating, op: opp.rating, on: opp.user.name, tit: opp.user.title || '',
    eco: g.opening?.eco || '', nm: g.opening?.name || 'Apertura sconosciuta', opl: g.opening?.ply || 0,
    n: all.length, s, u, f, ev, er,
  };
}

// ---------- valutazione dal cloud di Lichess ----------

const evalCache = new Map();
export async function cloudEval(fen) {
  if (evalCache.has(fen)) return evalCache.get(fen);
  const p = (async () => {
    const r = await fetch(`${HOST}/api/cloud-eval?${new URLSearchParams({ fen, multiPv: '1' })}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  })();
  evalCache.set(fen, p);
  p.catch(() => evalCache.delete(fen));
  return p;
}

export const gameUrl = (g, ply) => `${HOST}/${g.id}${g.c === 'b' ? '/black' : ''}${ply != null ? '#' + ply : ''}`;
export const analysisUrl = (fen, color) => `${HOST}/analysis/standard/${fen.replace(/ /g, '_')}?color=${color === 'b' ? 'black' : 'white'}`;
