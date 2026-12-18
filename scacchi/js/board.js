// Scacchiere: miniature statiche (HTML leggero, molte per pagina) e scacchiera interattiva (chessground).
import { Chess, Chessground } from '../vendor/lib.js';

const ROLE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const FILES = 'abcdefgh';

export const fullFen = (key, ply = 0) => `${key} - 0 ${Math.floor(ply / 2) + 1}`;

function pieces(key) {
  const out = [];
  key.split(' ')[0].split('/').forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += +ch; continue; }
      out.push({ f, r: 7 - i, role: ROLE[ch.toLowerCase()], color: ch === ch.toUpperCase() ? 'white' : 'black' });
      f++;
    }
  });
  return out;
}

// Coordinate (0..8) del centro di una casa, già girate secondo il lato del giocatore.
function xy(sq, orient) {
  const f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
  return orient === 'w' ? [f + 0.5, 7 - r + 0.5] : [7 - f + 0.5, r + 0.5];
}

function arrowPolygon([x1, y1], [x2, y2], color, w = 0.21) {
  const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L, px = -uy, py = ux;
  const hl = Math.min(0.5, L * 0.55), hw = w * 2.6;
  const bx = x2 - ux * hl, by = y2 - uy * hl;
  const pts = [
    [x1 + px * w / 2, y1 + py * w / 2], [bx + px * w / 2, by + py * w / 2], [bx + px * hw / 2, by + py * hw / 2],
    [x2, y2], [bx - px * hw / 2, by - py * hw / 2], [bx - px * w / 2, by - py * w / 2], [x1 - px * w / 2, y1 - py * w / 2],
  ];
  return `<polygon points="${pts.map(p => p.map(v => v.toFixed(3)).join(',')).join(' ')}" fill="${color}" opacity=".82"/>`;
}

export const ARROW = { bad: '#d23a2e', good: '#3f8f1f', best: '#1f6fd1', neutral: '#e0a100' };

// arrows: [{uci, color}]
export function miniBoard(key, orient = 'w', arrows = []) {
  const pcs = pieces(key).map(p => {
    const x = orient === 'w' ? p.f : 7 - p.f, y = orient === 'w' ? 7 - p.r : p.r;
    return `<piece class="${p.role} ${p.color}" style="transform:translate(${x * 100}%,${y * 100}%)"></piece>`;
  }).join('');
  const svg = arrows.filter(a => a.uci && a.uci.length >= 4).map(a =>
    arrowPolygon(xy(a.uci.slice(0, 2), orient), xy(a.uci.slice(2, 4), orient), a.color, a.w)).join('');
  return `<div class="mini cg-wrap orientation-${orient === 'w' ? 'white' : 'black'}"><cg-container><cg-board>${pcs}</cg-board>` +
    (svg ? `<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">${svg}</svg>` : '') + `</cg-container></div>`;
}

// Le mosse di arrocco possono arrivare come "re prende torre" (e1h1): le porto alla forma standard (e1g1).
export function normUci(chess, uci) {
  if (!uci) return uci;
  const from = uci.slice(0, 2), to = uci.slice(2, 4);
  const p = chess.get(from);
  if (p?.type === 'k' && from[0] === 'e') {
    if (to === 'h1' || to === 'h8') return from + 'g' + to[1];
    if (to === 'a1' || to === 'a8') return from + 'c' + to[1];
  }
  return uci;
}

export function sanOf(key, uci, ply = 0) {
  try {
    const ch = new Chess(fullFen(key, ply));
    const u = normUci(ch, uci);
    return ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' }).san;
  } catch { return null; }
}

export function playMove(key, ply, from, to) {
  const ch = new Chess(fullFen(key, ply));
  const m = ch.move({ from, to, promotion: 'q' });
  return { san: m.san, uci: m.from + m.to + (m.promotion || ''), key: ch.fen().split(' ').slice(0, 3).join(' ') };
}

let current;
export function bigBoard(el, { key, ply, orient, lastUci, shapes, onMove }) {
  current?.destroy();
  const ch = new Chess(fullFen(key, ply));
  const dests = new Map();
  for (const m of ch.moves({ verbose: true })) {
    if (!dests.has(m.from)) dests.set(m.from, []);
    dests.get(m.from).push(m.to);
  }
  const turn = ch.turn() === 'w' ? 'white' : 'black';
  current = Chessground(el, {
    fen: key.split(' ')[0],
    orientation: orient === 'w' ? 'white' : 'black',
    turnColor: turn,
    check: ch.inCheck(),
    lastMove: lastUci ? [lastUci.slice(0, 2), lastUci.slice(2, 4)] : undefined,
    coordinates: true,
    movable: { free: false, color: turn, dests, showDests: true, events: { after: (o, d) => onMove(o, d) } },
    premovable: { enabled: false },
    drawable: { enabled: true, visible: true, autoShapes: shapes || [] },
    animation: { enabled: true, duration: 160 },
  });
  return current;
}

export function resizeBoards() {
  document.body.dispatchEvent(new Event('chessground.resize'));
}
