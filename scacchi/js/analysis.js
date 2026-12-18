// Statistiche: aperture, albero delle posizioni, posizioni critiche, errori ricorrenti.

// Punteggio atteso dalla differenza Elo (formula standard).
export const expected = (g) => 1 / (1 + 10 ** ((g.op - g.me) / 400));

const blank = () => ({ n: 0, act: 0, exp: 0, w: 0, d: 0, l: 0 });
function add(st, g, e) {
  st.n++; st.act += g.res; st.exp += e;
  if (g.res === 1) st.w++; else if (g.res === 0) st.l++; else st.d++;
}
// Punti persi rispetto all'atteso (positivo = soffri).
export const deficit = (st) => st.exp - st.act;
export const turnOf = (key) => key.split(' ')[1];

export function filterGames(games, { color, speeds, months }) {
  const from = months ? Date.now() - months * 30.44 * 864e5 : 0;
  return games.filter(g => (!color || g.c === color) && (!speeds?.length || speeds.includes(g.sp)) && g.t >= from);
}

// Albero delle posizioni raggiunte nelle prime `maxPly` semimosse. Le trasposizioni confluiscono nella stessa posizione.
export function buildTree(games, maxPly) {
  const nodes = new Map();
  games.forEach((g, gi) => {
    const e = expected(g);
    const seen = new Set();
    const last = Math.min(maxPly, g.f.length - 1);
    for (let p = 0; p <= last; p++) {
      const key = g.f[p];
      if (seen.has(key)) continue;
      seen.add(key);
      let node = nodes.get(key);
      if (!node) nodes.set(key, node = { key, ply: p, ...blank(), gi: [], kids: new Map(), err: new Map(), evSum: 0, evN: 0, path: { gi, p } });
      add(node, g, e);
      node.gi.push(gi);
      if (g.ev && p > 0 && g.ev[p - 1] != null) {
        const v = Math.max(-1000, Math.min(1000, g.ev[p - 1]));
        node.evSum += g.c === 'w' ? v : -v; node.evN++;
      }
      if (p < last) {
        const san = g.s[p];
        let k = node.kids.get(san);
        if (!k) node.kids.set(san, k = { san, uci: g.u[p], to: g.f[p + 1], ...blank(), gi: [] });
        add(k, g, e);
        k.gi.push(gi);
      }
    }
    for (const x of g.er || []) {
      if (x.p >= maxPly) continue;
      const node = nodes.get(g.f[x.p]);
      if (!node) continue;
      const san = g.s[x.p];
      let m = node.err.get(san);
      if (!m) node.err.set(san, m = { san, uci: g.u[x.p], best: x.b, I: 0, M: 0, B: 0, gi: [] });
      m[x.j]++; m.gi.push(gi);
    }
  });
  return nodes;
}

// Una diramazione è "critica" quando le partite che la prendono vanno peggio della posizione da cui partono.
// badness ≈ punti persi in più rispetto alla media della posizione madre (con un po' di prudenza sui campioni piccoli).
export function criticalEdges(tree, minN, limit = 40) {
  const K = 3;
  const out = [];
  for (const node of tree.values()) {
    if (node.n < minN || node.kids.size < 1) continue;
    const rp = (node.act - node.exp) / node.n;
    for (const e of node.kids.values()) {
      if (e.n < minN || e.act >= e.exp) continue;
      const bad = e.n / (e.n + K) * (e.n * rp - (e.act - e.exp));
      if (bad > 0.25) out.push({ node, edge: e, bad });
    }
  }
  out.sort((a, b) => b.bad - a.bad);
  const seen = new Set(), res = [];
  for (const x of out) {
    if (seen.has(x.edge.to)) continue;
    seen.add(x.edge.to);
    res.push(x);
    if (res.length >= limit) break;
  }
  return res;
}

// Posizioni in cui hai sbagliato più volte (solo partite analizzate dal computer su Lichess).
export function recurringErrors(tree, limit = 30) {
  const out = [];
  for (const node of tree.values()) {
    for (const m of node.err.values()) {
      const weight = m.B * 3 + m.M * 2 + m.I;
      const count = m.B + m.M + m.I;
      if (count >= 2) out.push({ node, m, weight, count });
    }
  }
  out.sort((a, b) => b.weight - a.weight || b.count - a.count);
  return out.slice(0, limit);
}

// Aperture secondo i nomi di Lichess, raggruppate per famiglia ("Siciliana", "Difesa francese"...).
export function openingStats(games) {
  const fams = new Map();
  for (const g of games) {
    const fam = g.nm.split(':')[0].trim();
    let F = fams.get(fam);
    if (!F) fams.set(fam, F = { name: fam, ...blank(), vars: new Map(), games: [] });
    const e = expected(g);
    add(F, g, e);
    F.games.push(g);
    let V = F.vars.get(g.nm);
    if (!V) F.vars.set(g.nm, V = { name: g.nm, eco: g.eco, ...blank(), games: [] });
    add(V, g, e);
    V.games.push(g);
  }
  return [...fams.values()];
}

// Posizione tipica di un gruppo di partite: quella in cui Lichess riconosce l'apertura, la più frequente.
export function typicalPosition(games) {
  const count = new Map();
  for (const g of games) {
    const p = Math.min(g.opl || 0, g.f.length - 1);
    const k = g.f[p];
    const c = count.get(k) || { k, n: 0, g, p };
    c.n++; count.set(k, c);
  }
  let best = null;
  for (const c of count.values()) if (!best || c.n > best.n || (c.n === best.n && c.p > best.p)) best = c;
  return best;
}

export function mostCommon(arr) {
  const m = new Map(); let best, bn = 0;
  for (const x of arr) { const n = (m.get(x) || 0) + 1; m.set(x, n); if (n > bn) { bn = n; best = x; } }
  return best;
}

export function autoMinN(n) {
  return Math.max(4, Math.min(15, Math.round(n / 50)));
}
