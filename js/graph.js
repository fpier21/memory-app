// Grafo dei collegamenti, stile Obsidian: semplice simulazione di forze su canvas.
import { items, parseLinks, findByTitle } from './store.js';

export function mountGraph(canvas, onOpen) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const css = getComputedStyle(document.documentElement);
  const col = {
    note: css.getPropertyValue('--accent').trim() || '#b4552d',
    photo: css.getPropertyValue('--accent2').trim() || '#3c6e71',
    edge: css.getPropertyValue('--line').trim() || '#ccc',
    text: css.getPropertyValue('--ink').trim() || '#222',
  };

  // nodi: elementi con almeno un collegamento (o tutti, se pochi)
  const edges = [];
  const deg = new Map();
  for (const it of items.values()) {
    for (const l of parseLinks(it.body)) {
      const t = findByTitle(l.target);
      if (!t || t.id === it.id) continue;
      edges.push([it.id, t.id]);
      deg.set(it.id, (deg.get(it.id) || 0) + 1);
      deg.set(t.id, (deg.get(t.id) || 0) + 1);
    }
  }
  const showAll = items.size <= 60;
  const nodes = [...items.values()].filter(it => showAll || deg.has(it.id)).slice(0, 600).map((it, i) => {
    const a = i * 2.399963, r = 12 * Math.sqrt(i + 1);
    return { id: it.id, it, x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0, d: deg.get(it.id) || 0 };
  });
  const idx = new Map(nodes.map((n, i) => [n.id, i]));
  const E = edges.filter(([a, b]) => idx.has(a) && idx.has(b)).map(([a, b]) => [idx.get(a), idx.get(b)]);

  let W = 0, H = 0;
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    W = r.width; H = r.height;
    canvas.width = W * dpr; canvas.height = H * dpr;
    draw();
  };
  let cam = { x: 0, y: 0, k: 1 };

  let alpha = 1;
  function step() {
    const n = nodes.length;
    for (let i = 0; i < n; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < n; j++) {
        const b = nodes[j];
        let dx = a.x - b.x, dy = a.y - b.y;
        let d2 = dx * dx + dy * dy + 0.01;
        if (d2 > 90000) continue;
        const f = 900 / d2;
        dx *= f; dy *= f;
        a.vx += dx; a.vy += dy; b.vx -= dx; b.vy -= dy;
      }
      a.vx -= a.x * 0.004; a.vy -= a.y * 0.004;
    }
    for (const [i, j] of E) {
      const a = nodes[i], b = nodes[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - 70) * 0.02;
      const fx = dx / d * f, fy = dy / d * f;
      a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
    }
    for (const a of nodes) {
      if (a === drag) continue;
      a.x += a.vx * alpha; a.y += a.vy * alpha;
      a.vx *= 0.55; a.vy *= 0.55;
    }
    alpha = Math.max(0.02, alpha * 0.985);
  }

  const toScreen = (x, y) => [(x - cam.x) * cam.k + W / 2, (y - cam.y) * cam.k + H / 2];
  const toWorld = (x, y) => [(x - W / 2) / cam.k + cam.x, (y - H / 2) / cam.k + cam.y];
  const rad = n => 4 + Math.min(10, Math.sqrt(n.d) * 2.2);

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!nodes.length) {
      ctx.fillStyle = col.text; ctx.globalAlpha = 0.6;
      ctx.font = '15px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('Collega note e foto con [[titolo]] per vedere il grafo.', W / 2, H / 2);
      ctx.globalAlpha = 1;
      return;
    }
    ctx.strokeStyle = col.edge; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [i, j] of E) {
      const [x1, y1] = toScreen(nodes[i].x, nodes[i].y), [x2, y2] = toScreen(nodes[j].x, nodes[j].y);
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    const showLabels = cam.k > 0.7 || nodes.length < 40;
    ctx.font = '12px system-ui'; ctx.textAlign = 'center';
    for (const n of nodes) {
      const [x, y] = toScreen(n.x, n.y);
      if (x < -50 || y < -50 || x > W + 50 || y > H + 50) continue;
      const r = rad(n) * Math.max(0.6, Math.min(1.6, cam.k));
      ctx.fillStyle = n.it.type === 'photo' ? col.photo : col.note;
      ctx.beginPath();
      if (n.it.type === 'photo') ctx.rect(x - r, y - r, r * 2, r * 2); else ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (showLabels && (n.d > 1 || cam.k > 1.1)) {
        ctx.fillStyle = col.text; ctx.globalAlpha = 0.85;
        ctx.fillText(n.it.title.slice(0, 28), x, y + r + 13);
        ctx.globalAlpha = 1;
      }
    }
  }

  let raf = 0, ticks = 0, userMoved = false;
  const fit = () => {
    if (userMoved || !nodes.length || !W) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of nodes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
    cam.x = (x0 + x1) / 2; cam.y = (y0 + y1) / 2;
    cam.k = Math.max(0.2, Math.min(2, (W - 70) / (x1 - x0 + 1), (H - 90) / (y1 - y0 + 1)));
  };
  const loop = () => {
    for (let i = 0; i < 2; i++) step();
    fit();
    draw();
    if (++ticks < 400 || drag) raf = requestAnimationFrame(loop); else raf = 0;
  };
  const wake = () => { ticks = Math.min(ticks, 300); alpha = Math.max(alpha, 0.3); if (!raf) raf = requestAnimationFrame(loop); };

  // interazione: pan, pinch, tap, trascinamento nodi
  const ptrs = new Map();
  let drag = null, moved = false, start = null, pinch = null;
  const hit = (sx, sy) => {
    const [wx, wy] = toWorld(sx, sy);
    let best = null, bd = Infinity;
    for (const n of nodes) {
      const d = (n.x - wx) ** 2 + (n.y - wy) ** 2;
      const r = (rad(n) + 10) / cam.k;
      if (d < r * r && d < bd) { best = n; bd = d; }
    }
    return best;
  };
  const pos = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, pos(e));
    moved = false;
    if (ptrs.size === 1) {
      const [x, y] = pos(e);
      start = { x, y, cx: cam.x, cy: cam.y };
      drag = hit(x, y);
      if (drag) wake();
    } else if (ptrs.size === 2) {
      drag = null;
      const [a, b] = [...ptrs.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: cam.k };
    }
  });
  canvas.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, pos(e));
    if (ptrs.size === 2 && pinch) {
      const [a, b] = [...ptrs.values()];
      cam.k = Math.max(0.2, Math.min(4, pinch.k * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d));
      moved = true; userMoved = true; draw(); return;
    }
    const [x, y] = pos(e);
    if (Math.hypot(x - start.x, y - start.y) > 6) moved = true;
    if (drag) { const [wx, wy] = toWorld(x, y); drag.x = wx; drag.y = wy; drag.vx = drag.vy = 0; wake(); }
    else if (moved) { userMoved = true; cam.x = start.cx - (x - start.x) / cam.k; cam.y = start.cy - (y - start.y) / cam.k; draw(); }
  });
  const up = e => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (ptrs.size === 0) {
      if (!moved && drag) onOpen(drag.id);
      drag = null;
    }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => { e.preventDefault(); userMoved = true; cam.k = Math.max(0.2, Math.min(4, cam.k * (e.deltaY < 0 ? 1.1 : 0.9))); draw(); }, { passive: false });

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  raf = requestAnimationFrame(loop);
  return () => { cancelAnimationFrame(raf); ro.disconnect(); };
}
