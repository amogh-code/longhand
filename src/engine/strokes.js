// Turns ink into pen movement: centre lines, the strokes they are made of,
// turning points, loops and free ends. Coordinates are in the level frame.

import { clamp, distanceSq, holes, thin } from './raster.js';

// Centre-line graph of one piece of ink.
export function skeleton(piece, D, w) {
  const x0 = piece.x0 - 1;
  const y0 = piece.y0 - 1;
  const W = piece.w + 2;
  const H = piece.h + 2;
  const mask = new Uint8Array(W * H);
  for (const p of piece.px) mask[(((p / w) | 0) - y0) * W + (p % w) - x0] = 1;
  const dist = distanceSq(mask, W, H);
  const sk = thin(mask, W, H);
  const off = [-W, -W + 1, 1, W + 1, W, W - 1, -1, -W - 1];
  const kind = new Uint8Array(W * H); // 1 path, 2 junction
  const px = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      if (!sk[p]) continue;
      px.push(p);
      let turns = 0;
      let n = 0;
      for (let k = 0; k < 8; k++) {
        const a = sk[p + off[k]];
        const b = sk[p + off[(k + 1) & 7]];
        if (!a && b) turns++;
        n += a;
      }
      kind[p] = turns >= 3 || n >= 5 ? 2 : 1;
    }
  }
  // junction pixels that touch form one node
  const node = new Int32Array(W * H).fill(-1);
  const nodes = [];
  for (const s of px) {
    if (kind[s] !== 2 || node[s] >= 0) continue;
    const id = nodes.length;
    const stack = [s];
    node[s] = id;
    let sx = 0;
    let sy = 0;
    let n = 0;
    while (stack.length) {
      const p = stack.pop();
      sx += p % W;
      sy += (p / W) | 0;
      n++;
      for (const o of off) {
        if (kind[p + o] === 2 && node[p + o] < 0) {
          node[p + o] = id;
          stack.push(p + o);
        }
      }
    }
    nodes.push({ x: sx / n, y: sy / n, edges: [] });
  }
  const seen = new Uint8Array(W * H);
  const edges = [];
  const walk = (from, first) => {
    const path = [];
    let prev = -1;
    let p = first;
    let end = -1;
    for (;;) {
      seen[p] = 1;
      path.push(p);
      let next = -1;
      let hit = -1;
      // straight neighbours before diagonal ones
      for (const pass of [0, 1]) {
        for (let k = pass; k < 8; k += 2) {
          const q = p + off[k];
          if (!sk[q] || q === prev) continue;
          if (kind[q] === 2) {
            if (!(path.length === 1 && node[q] === from) && hit < 0) hit = node[q];
          } else if (!seen[q] && next < 0) next = q;
        }
      }
      if (hit >= 0 && (path.length > 1 || hit !== from)) {
        end = hit;
        break;
      }
      if (next < 0) break;
      prev = p;
      p = next;
    }
    return { path, end };
  };
  nodes.forEach((nd, id) => {
    for (const s of px) {
      if (kind[s] !== 2 || node[s] !== id) continue;
      for (const o of off) {
        const q = s + o;
        if (kind[q] === 1 && !seen[q]) {
          const { path, end } = walk(id, q);
          edges.push({ a: id, b: end, path });
        }
      }
    }
  });
  // strokes without any junction: open lines first, then plain rings
  const degree = (p) => off.reduce((n, o) => n + (sk[p + o] ? 1 : 0), 0);
  for (const pass of [0, 1]) {
    for (const s of px) {
      if (seen[s] || kind[s] === 2) continue;
      if (pass === 0 && degree(s) > 1) continue;
      const { path, end } = walk(-1, s);
      edges.push({ a: -1, b: end, path, ring: pass === 1 && path.length > 6 });
    }
  }
  const out = edges.map((e) => {
    const pts = e.path.map((p) => ({ x: (p % W) + x0, y: ((p / W) | 0) + y0, r: Math.sqrt(dist[p]), d: D[(((p / W) | 0) + y0) * w + (p % W) + x0] }));
    if (e.a >= 0) pts.unshift({ x: nodes[e.a].x + x0, y: nodes[e.a].y + y0, r: pts.length ? pts[0].r : 1, d: pts.length ? pts[0].d : 0 });
    if (e.b >= 0) pts.push({ x: nodes[e.b].x + x0, y: nodes[e.b].y + y0, r: pts[pts.length - 1].r, d: pts[pts.length - 1].d });
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return { a: e.a, b: e.b, pts, len, ring: !!e.ring };
  });
  return { nodes: nodes.map((n) => ({ x: n.x + x0, y: n.y + y0 })), edges: out, mask, x0, y0, W, H };
}

// Forks joined by a very short bridge belong to one crossing: thinning two
// thick crossing strokes gives two forks instead of one cross.
function crossings(g, xh) {
  const root = g.nodes.map((_, i) => i);
  const find = (i) => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  const thick = g.nodes.map(() => 1);
  for (const e of g.edges) {
    if (e.a >= 0) thick[e.a] = Math.max(thick[e.a], e.pts[Math.min(1, e.pts.length - 1)].r);
    if (e.b >= 0) thick[e.b] = Math.max(thick[e.b], e.pts[Math.max(0, e.pts.length - 2)].r);
  }
  const touch = g.nodes.map(() => []);
  g.edges.forEach((e, i) => {
    if (e.a >= 0) touch[e.a].push({ i, start: true });
    if (e.b >= 0) touch[e.b].push({ i, start: false });
  });
  // a longer bridge counts too when both strokes run straight through it
  const straight = (e, self, r) => {
    const A = touch[e.a].filter((q) => q.i !== self);
    const B = touch[e.b].filter((q) => q.i !== self);
    if (A.length !== 2 || B.length !== 2) return false;
    const dir = (q) => direction(g.edges[q.i], q.start, r, 0.3 * xh);
    const [a0, a1, b0, b1] = [...A, ...B].map(dir);
    const on = (u, v) => -(u[0] * v[0] + u[1] * v[1]);
    return Math.max(Math.min(on(a0, b0), on(a1, b1)), Math.min(on(a0, b1), on(a1, b0))) > 0.8;
  };
  const bridge = g.edges.map((e, i) => {
    if (e.a < 0 || e.b < 0 || e.a === e.b) return false;
    const r = Math.max(thick[e.a], thick[e.b]);
    if (e.len >= Math.max(0.09 * xh, 1.7 * r + 1) && !(e.len < Math.min(3.4 * r + 2, 0.5 * xh) && straight(e, i, r))) return false;
    root[find(e.a)] = find(e.b);
    return true;
  });
  const at = new Map();
  const put = (n, q) => {
    const r = find(n);
    if (!at.has(r)) at.set(r, []);
    at.get(r).push(q);
  };
  g.edges.forEach((e, i) => {
    if (bridge[i]) return;
    if (e.a >= 0) put(e.a, { i, start: true, node: e.a });
    if (e.b >= 0) put(e.b, { i, start: false, node: e.b });
  });
  return { at, bridge, thick };
}

// Removes the short whiskers thinning leaves on thick strokes. A short arm
// with a partner on the far side of the crossing is a real crossing stroke.
function prune(g, xh) {
  for (let guard = 0; guard < 4; guard++) {
    const deg = new Int32Array(g.nodes.length);
    for (const e of g.edges) {
      if (e.a >= 0) deg[e.a]++;
      if (e.b >= 0) deg[e.b]++;
    }
    const { at, thick } = crossings(g, xh);
    const drop = new Set();
    for (const list of at.values()) {
      const skip = Math.max(...list.map((q) => thick[q.node]));
      const dirs = list.map((q) => direction(g.edges[q.i], q.start, skip, 0.3 * xh));
      list.forEach((q, k) => {
        const e = g.edges[q.i];
        if ((e.a < 0) === (e.b < 0) || deg[q.node] < 3) return;
        const r = thick[q.node];
        if (e.len > 1.55 * r + 2.4) return;
        const partner = e.len > 0.95 * r + 1.2 && dirs.some((d, j) => j !== k && -(d[0] * dirs[k][0] + d[1] * dirs[k][1]) > 0.86);
        if (!partner) drop.add(q.i);
      });
    }
    if (!drop.size) break;
    g.edges = g.edges.filter((_, i) => !drop.has(i));
  }
}

// Heading of an edge as it leaves a crossing. The first bit is skipped:
// thinning bends centre lines right where thick strokes meet.
function direction(e, atStart, skip, reach) {
  const p = atStart ? e.pts : e.pts.slice().reverse();
  let i = 0;
  let run = 0;
  const step = (j) => Math.hypot(p[j + 1].x - p[j].x, p[j + 1].y - p[j].y);
  const free = Math.max(0, e.len - reach);
  while (i + 1 < p.length && run < Math.min(skip, free)) run += step(i++);
  const from = i;
  run = 0;
  while (i + 1 < p.length && run < reach) run += step(i++);
  const a = from === i ? 0 : from;
  const dx = p[i].x - p[a].x;
  const dy = p[i].y - p[a].y;
  const n = Math.hypot(dx, dy) || 1;
  return [dx / n, dy / n];
}

// Joins edges through crossings where the pen most likely went straight on.
function traces(g, xh) {
  const { at, bridge, thick } = crossings(g, xh);
  const link = new Map(); // "edge:end" -> {i, start}
  const key = (q) => q.i * 2 + (q.start ? 0 : 1);
  const done = new Uint8Array(g.edges.length);
  for (const list of at.values()) {
    const skip = Math.max(...list.map((q) => thick[q.node]));
    const dirs = list.map((q) => direction(g.edges[q.i], q.start, skip, 0.3 * xh));
    const pairs = [];
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const dot = dirs[a][0] * dirs[b][0] + dirs[a][1] * dirs[b][1];
        pairs.push({ a, b, turn: Math.PI - Math.acos(clamp(dot, -1, 1)) });
      }
    }
    pairs.sort((p, q) => p.turn - q.turn);
    const used = new Set();
    for (const p of pairs) {
      if (used.has(p.a) || used.has(p.b)) continue;
      // in a two-way node always join; otherwise only near-straight runs
      if (list.length > 2 && p.turn > 1.05) continue;
      used.add(p.a);
      used.add(p.b);
      link.set(key(list[p.a]), list[p.b]);
      link.set(key(list[p.b]), list[p.a]);
    }
  }
  g.edges.forEach((e, i) => {
    if (bridge[i]) done[i] = 1;
  });
  const out = [];
  const follow = (i, start) => {
    // walk from the given end of edge i to a loose end
    let pts = [];
    let e = i;
    let s = start;
    let ring = false;
    for (;;) {
      done[e] = 1;
      const p = s ? g.edges[e].pts : g.edges[e].pts.slice().reverse();
      pts = pts.length ? pts.concat(p.slice(1)) : p.slice();
      const n = link.get(e * 2 + (s ? 1 : 0));
      if (!n) break;
      if (done[n.i]) {
        ring = n.i === i;
        break;
      }
      e = n.i;
      s = n.start;
    }
    return { pts, ring: ring || (g.edges[i].ring && e === i) };
  };
  g.edges.forEach((e, i) => {
    if (done[i]) return;
    const freeStart = !link.has(i * 2);
    const freeEnd = !link.has(i * 2 + 1);
    if (freeStart) out.push(follow(i, true));
    else if (freeEnd) out.push(follow(i, false));
  });
  g.edges.forEach((e, i) => {
    if (!done[i]) out.push(follow(i, true));
  });
  return out;
}

// Even spacing plus light smoothing, so angles are not at the mercy of the
// pixel grid.
function resample(pts, step, sigma) {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = s[s.length - 1];
  const n = Math.max(2, Math.round(total / step) + 1);
  const raw = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = (total * i) / (n - 1);
    while (j + 2 < s.length && s[j + 1] < t) j++;
    const d = s[j + 1] - s[j] || 1;
    const f = clamp((t - s[j]) / d, 0, 1);
    const a = pts[j];
    const b = pts[Math.min(pts.length - 1, j + 1)];
    raw.push({ x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), r: a.r + f * (b.r - a.r), d: a.d + f * (b.d - a.d) });
  }
  const k = Math.max(1, Math.round((2 * sigma) / step));
  const w = [];
  for (let i = 0; i <= k; i++) w.push(Math.exp(-0.5 * ((i * step) / sigma) ** 2));
  return raw.map((p, i) => {
    let x = 0;
    let y = 0;
    let m = 0;
    // shrink the window at the ends so free ends stay where they are
    const q = Math.min(k, i, raw.length - 1 - i);
    for (let t = -q; t <= q; t++) {
      const v = w[Math.abs(t)];
      x += v * raw[i + t].x;
      y += v * raw[i + t].y;
      m += v;
    }
    return { x: x / m, y: y / m, r: p.r, d: p.d };
  });
}

// Splits a trace into up and down movements at its real turning points.
function splitStrokes(p, tol) {
  const cuts = [0];
  let hi = 0;
  let lo = 0;
  let dir = 0;
  for (let i = 1; i < p.length; i++) {
    if (dir >= 0 && p[i].y > p[hi].y) hi = i;
    if (dir <= 0 && p[i].y < p[lo].y) lo = i;
    if (dir === 0) {
      if (p[i].y - p[lo].y > tol) {
        dir = 1;
        if (lo > 0) cuts.push(lo);
        hi = i;
      } else if (p[hi].y - p[i].y > tol) {
        dir = -1;
        if (hi > 0) cuts.push(hi);
        lo = i;
      }
    } else if (dir > 0 && p[hi].y - p[i].y > tol) {
      cuts.push(hi);
      dir = -1;
      lo = i;
    } else if (dir < 0 && p[i].y - p[lo].y > tol) {
      cuts.push(lo);
      dir = 1;
      hi = i;
    }
  }
  cuts.push(p.length - 1);
  return cuts.filter((c, i) => i === 0 || c > cuts[i - 1]);
}

function fitLean(p, i0, i1) {
  // direction of the straight middle of a stroke, by principal axis
  const n = i1 - i0;
  const a = i0 + Math.round(n * 0.14);
  const b = i1 - Math.round(n * 0.14);
  let sx = 0;
  let sy = 0;
  let m = 0;
  for (let i = a; i <= b; i++) {
    sx += p[i].x;
    sy += p[i].y;
    m++;
  }
  sx /= m;
  sy /= m;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (let i = a; i <= b; i++) {
    const u = p[i].x - sx;
    const v = p[i].y - sy;
    xx += u * u;
    xy += u * v;
    yy += v * v;
  }
  const t = 0.5 * Math.atan2(2 * xy, xx - yy);
  let vx = Math.cos(t);
  let vy = Math.sin(t);
  if (vy > 0) {
    vx = -vx;
    vy = -vy;
  }
  let dev = 0;
  for (let i = a; i <= b; i++) dev = Math.max(dev, Math.abs(-(p[i].x - sx) * vy + (p[i].y - sy) * vx));
  const len = Math.hypot(p[b].x - p[a].x, p[b].y - p[a].y) || 1;
  // lean from vertical in degrees, positive to the right
  return { lean: (Math.atan2(vx, -vy) * 180) / Math.PI, bend: dev / len };
}

// Everything the later measurements need to know about one piece of ink.
export function readPiece(piece, line, D, w) {
  const xh = line.zone.xh;
  const base = line.zone.base;
  const g = skeleton(piece, D, w);
  prune(g, xh);
  const step = Math.max(0.8, 0.045 * xh);
  const sigma = 0.055 * xh;
  const out = { traces: [], strokes: [], turns: [], ends: [], holes: [], graph: g };
  for (const t of traces(g, xh)) {
    if (t.pts.length < 2) continue;
    const p = resample(t.pts, step, sigma);
    const id = out.traces.length;
    out.traces.push({ p, ring: t.ring });
    if (!t.ring) out.ends.push({ t: id, i: 0, x: p[0].x, y: p[0].y }, { t: id, i: p.length - 1, x: p[p.length - 1].x, y: p[p.length - 1].y });
    const cuts = splitStrokes(p, 0.16 * xh);
    const mine = [];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const a = cuts[k];
      const b = cuts[k + 1];
      const rise = Math.abs(p[b].y - p[a].y);
      if (b - a < 4) continue;
      let r = 0;
      let d = 0;
      let len = 0;
      for (let i = a; i <= b; i++) {
        r += p[i].r;
        d += p[i].d;
        if (i > a) len += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
      }
      const n = b - a + 1;
      const up = p[b].y < p[a].y;
      const top = up ? p[b] : p[a];
      const bot = up ? p[a] : p[b];
      const { lean, bend } = fitLean(p, a, b);
      const yb = base((top.x + bot.x) / 2);
      mine.push({
        t: id, a, b, k: mine.length, rise: rise / xh, len: len / xh, lean, bend,
        chord: (Math.atan2(top.x - bot.x, bot.y - top.y) * 180) / Math.PI,
        x: (top.x + bot.x) / 2, xt: top.x, yt: top.y, xb: bot.x, yb: bot.y,
        hi: (yb - top.y) / xh, lo: (yb - bot.y) / xh, // heights above the baseline, in letter heights
        r: r / n, d: d / n, first: k === 0, last: k + 2 === cuts.length, side: up ? 1 : -1,
      });
    }
    out.strokes.push(...mine);
    // turning points between two strokes of the same trace
    for (let k = 1; k + 1 < cuts.length; k++) {
      const i = cuts[k];
      const reach = Math.max(2, Math.round((0.24 * xh) / step));
      const a = Math.max(cuts[k - 1], i - reach);
      const b = Math.min(cuts[k + 1], i + reach);
      if (i - a < 2 || b - i < 2) continue;
      const v1 = [p[a].x - p[i].x, p[a].y - p[i].y];
      const v2 = [p[b].x - p[i].x, p[b].y - p[i].y];
      const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1);
      const isTop = p[i].y < (p[a].y + p[b].y) / 2;
      out.turns.push({
        t: id, i, x: p[i].x, y: p[i].y, top: isTop,
        angle: (Math.acos(clamp(cos, -1, 1)) * 180) / Math.PI,
        height: (base(p[i].x) - p[i].y) / xh,
        spread: Math.abs(p[b].x - p[a].x) / xh,
      });
    }
  }
  const hs = holes(g.mask, g.W, g.H);
  const dust = (0.07 * xh) ** 2;
  for (const q of hs.list) {
    if (q.area < dust) continue;
    const cx = q.cx + g.x0;
    const yb = base(cx);
    out.holes.push({
      x: cx, y: q.cy + g.y0, x0: q.x0 + g.x0, x1: q.x1 + g.x0, y0: q.y0 + g.y0, y1: q.y1 + g.y0,
      area: q.area / xh ** 2, w: q.w / xh, h: q.h / xh, label: q.label,
      top: (yb - (q.y0 + g.y0)) / xh, bottom: (yb - (q.y1 + g.y0)) / xh, mid: (yb - (q.cy + g.y0)) / xh,
    });
  }
  out.holeMap = { labels: hs.labels, W: g.W, H: g.H, x0: g.x0, y0: g.y0 };
  return out;
}
