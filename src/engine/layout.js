// Puts every piece of ink on its line, splits pieces where two lines touch,
// and groups the pieces of a line into words.

import { clamp, gaussian, median, quantile } from './raster.js';
import { extremes, fitZones, tracePaths } from './lines.js';

// Runs the full line search. Returns lines ordered down the page.
export function findLines(bin, labels, list, w, h, s) {
  const paths = tracePaths(bin, w, h, s);
  if (!paths.length) return [];
  const { tops, bottoms } = extremes(labels, w, h);
  let lines = paths.map((p) => ({ x0: p.x0 - 0.3 * s, x1: p.x1 + 0.3 * s, mid: (x) => p.at(x), level: p.level, mass: p.mass }));
  for (const l of lines) l.zone = fitZones(l, tops, bottoms, s, null);
  lines = lines.filter((l) => l.zone);
  if (!lines.length) return [];
  // the page's own letter height, then a second look with that knowledge
  const xhs = lines.map((l) => l.zone.xh);
  const wts = lines.map((l) => l.zone.votes * l.zone.share);
  const page = weighted(xhs, wts);
  for (const l of lines) {
    const z = fitZones(l, tops, bottoms, s, { xh: page });
    if (z) l.zone = z;
  }
  return dropGhosts(lines, labels, list, w, page);
}

// Loops, tall letters and tails between two real lines can look like a line
// of their own. A real line is densely filled and owns most of its ink; a
// ghost is patchy and borrows ink from its neighbours.
function dropGhosts(lines, labels, list, w, page) {
  let maxId = 0;
  for (const c of list) maxId = Math.max(maxId, c.id);
  for (let guard = 0; guard < 60; guard++) {
    const share = lines.map(() => new Map());
    const cover = lines.map((l, i) => {
      let filled = 0;
      let cols = 0;
      for (let x = Math.max(0, Math.round(l.x0)); x < Math.min(w, l.x1); x += 2) {
        const b = l.zone.base(x);
        const y0 = Math.max(0, Math.round(b - 0.92 * l.zone.xh));
        const y1 = Math.round(b - 0.08 * l.zone.xh);
        let any = false;
        for (let y = y0; y <= y1; y++) {
          const id = labels[y * w + x];
          if (id) {
            any = true;
            share[i].set(id, (share[i].get(id) || 0) + 1);
          }
        }
        cols++;
        if (any) filled++;
      }
      return filled / Math.max(1, cols);
    });
    const top = new Float32Array(maxId + 1);
    for (const m of share) for (const [id, n] of m) if (n > top[id]) top[id] = n;
    const own = share.map((m) => {
      let mine = 0;
      let all = 0;
      for (const [id, n] of m) {
        all += n;
        if (n >= top[id]) mine += n;
      }
      return all ? mine / all : 0;
    });
    const typical = median(cover);
    let worst = -1;
    let bv = 0;
    lines.forEach((l, i) => {
      // closest neighbour that overlaps it sideways
      let near = Infinity;
      lines.forEach((q, j) => {
        if (i === j) return;
        const lo = Math.max(l.x0, q.x0);
        const hi = Math.min(l.x1, q.x1);
        if (hi - lo < 0.4 * (l.x1 - l.x0)) return;
        const xm = (lo + hi) / 2;
        near = Math.min(near, Math.abs(l.zone.base(xm) - q.zone.base(xm)) / page);
      });
      const patchy = clamp((typical - cover[i]) / typical, 0, 1);
      const borrowed = 1 - own[i];
      const close = near < 1.5 ? 1 : near < 2.6 ? 0.6 : near < 3.4 ? 0.25 : 0;
      const v = (0.9 * borrowed + 0.8 * patchy) * close + (cover[i] < 0.12 ? 1 : 0);
      if (v > 0.5 && v > bv) {
        bv = v;
        worst = i;
      }
    });
    if (worst < 0) break;
    lines = lines.filter((_, i) => i !== worst);
    if (!lines.length) break;
  }
  return lines;
}

function weighted(v, wt) {
  const o = v.map((_, i) => i).sort((a, b) => v[a] - v[b]);
  const total = wt.reduce((a, b) => a + b, 0);
  let run = 0;
  for (const i of o) {
    run += wt[i];
    if (run >= total / 2) return v[i];
  }
  return v[o[o.length - 1]];
}

// Decides which line each component belongs to. Pieces that run through the
// small-letter band of two lines are cut at the quietest place between them.
export function assign(labels, list, lines, w, h) {
  const owner = new Int32Array(list.length + 1).fill(-1);
  let maxId = 0;
  for (const c of list) maxId = Math.max(maxId, c.id);
  const byId = new Array(maxId + 1);
  for (const c of list) byId[c.id] = c;
  const out = new Int16Array(w * h).fill(-1);
  const own = new Int32Array(maxId + 1).fill(-1);
  const n = lines.length;
  const band = (l, x) => {
    const b = l.zone.base(x);
    return [b - l.zone.xh, b];
  };
  const reach = (l, x) => x > l.x0 - 1.6 * l.zone.xh && x < l.x1 + 1.6 * l.zone.xh;
  const splits = [];
  for (const c of list) {
    const hits = [];
    for (let i = 0; i < n; i++) {
      const l = lines[i];
      const x = clamp(c.cx, l.x0, l.x1);
      if (!reach(l, c.cx) && !(c.x0 < l.x1 && c.x1 > l.x0)) continue;
      const [t, b] = band(l, x);
      if (c.y0 > b + 0.4 * l.zone.xh || c.y1 < t - 0.4 * l.zone.xh) continue;
      // ink of this piece inside the middle of the band
      let ink = 0;
      let cols = 0;
      for (let xx = Math.max(c.x0, Math.floor(l.x0 - l.zone.xh)); xx <= Math.min(c.x1, l.x1 + l.zone.xh); xx++) {
        const [t2, b2] = band(l, xx);
        const y0 = Math.max(c.y0, Math.round(t2 + 0.12 * l.zone.xh));
        const y1 = Math.min(c.y1, Math.round(b2 - 0.12 * l.zone.xh));
        let any = 0;
        for (let y = y0; y <= y1; y++) if (labels[y * w + xx] === c.id) any++;
        if (any) cols++;
        ink += any;
      }
      if (ink > 0) hits.push({ i, ink, cols });
    }
    if (hits.length === 1) own[c.id] = hits[0].i;
    else if (hits.length > 1) {
      hits.sort((a, b) => b.ink - a.ink);
      const real = hits.filter((k) => k.ink > 0.12 * hits[0].ink || k.cols > 0.7 * lines[k.i].zone.xh);
      if (real.length === 1) own[c.id] = real[0].i;
      else splits.push({ c, idx: real.map((k) => k.i).sort((a, b) => a - b) });
    } else {
      // dots, accents, commas and tails that broke off
      let best = -1;
      let bv = Infinity;
      for (let i = 0; i < n; i++) {
        const l = lines[i];
        const far = c.h > 0.5 * l.zone.xh ? 9 : 3;
        if (c.cx < l.x0 - far * l.zone.xh || c.cx > l.x1 + far * l.zone.xh) continue;
        const [t, b] = band(l, clamp(c.cx, l.x0, l.x1));
        let d;
        if (c.y1 <= t + 1) d = (t - c.y1) / l.zone.xh;
        else if (c.y0 >= b - 1) d = (1.25 * (c.y0 - b)) / l.zone.xh;
        else d = 0;
        const out2 = Math.max(0, l.x0 - c.cx, c.cx - l.x1) / l.zone.xh;
        d += (d === 0 ? 0.12 : 0.3) * out2;
        if (d < bv) {
          bv = d;
          best = i;
        }
      }
      if (bv < 2.1) own[c.id] = best;
    }
  }
  for (let i = 0; i < labels.length; i++) if (labels[i]) out[i] = own[labels[i]];
  for (const { c, idx } of splits) cut(labels, out, c, idx, lines, w);
  return { owner: out, splits: splits.length };
}

// Cuts one component between neighbouring lines with a cheapest-path seam.
function cut(labels, out, c, idx, lines, w) {
  const W = c.x1 - c.x0 + 1;
  const bounds = [];
  for (let k = 0; k + 1 < idx.length; k++) {
    const a = lines[idx[k]];
    const b = lines[idx[k + 1]];
    const xh = (a.zone.xh + b.zone.xh) / 2;
    const lo = new Int32Array(W);
    const hi = new Int32Array(W);
    let H = 0;
    for (let i = 0; i < W; i++) {
      const x = c.x0 + i;
      const top = a.zone.base(x) + 0.05 * xh;
      const bot = b.zone.base(x) - b.zone.xh - 0.05 * xh;
      lo[i] = Math.round(Math.min(top, (top + bot) / 2 - 1));
      hi[i] = Math.round(Math.max(bot, (top + bot) / 2 + 1));
      H = Math.max(H, hi[i] - lo[i] + 1);
    }
    const cost = new Float32Array(W * H).fill(1e6);
    const from = new Int16Array(W * H);
    for (let i = 0; i < W; i++) {
      const n = hi[i] - lo[i] + 1;
      for (let j = 0; j < n; j++) {
        const y = lo[i] + j;
        const ink = labels[y * w + c.x0 + i] === c.id ? 1 : 0;
        // nearer the upper line's tails is dearer: tails hang lower than
        // tall letters reach up
        const m = (j / Math.max(1, n - 1) - 0.56) * 2;
        const self = 9 * ink + 0.55 * m * m;
        if (i === 0) {
          cost[j] = self;
          continue;
        }
        let bv = Infinity;
        let bj = 0;
        for (let d = -2; d <= 2; d++) {
          const pj = y + d - lo[i - 1];
          if (pj < 0 || pj > hi[i - 1] - lo[i - 1]) continue;
          const v = cost[(i - 1) * H + pj] + 0.12 * Math.abs(d);
          if (v < bv) {
            bv = v;
            bj = pj;
          }
        }
        cost[i * H + j] = self + bv;
        from[i * H + j] = bj;
      }
    }
    const seam = new Float32Array(W);
    let j = 0;
    let bv = Infinity;
    for (let q = 0; q <= hi[W - 1] - lo[W - 1]; q++) {
      if (cost[(W - 1) * H + q] < bv) {
        bv = cost[(W - 1) * H + q];
        j = q;
      }
    }
    for (let i = W - 1; i >= 0; i--) {
      seam[i] = lo[i] + j;
      j = from[i * H + j];
    }
    bounds.push(seam);
  }
  for (let y = c.y0; y <= c.y1; y++) {
    for (let i = 0; i < W; i++) {
      const p = y * w + c.x0 + i;
      if (labels[p] !== c.id) continue;
      let k = 0;
      while (k < bounds.length && y > bounds[k][i]) k++;
      out[p] = idx[k];
    }
  }
}

// Collects the ink of one line as fresh pieces with their own masks.
export function linePieces(owner, w, h, count) {
  const seen = new Uint8Array(w * h);
  const pieces = Array.from({ length: count }, () => []);
  const stack = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || owner[s] < 0) continue;
    const l = owner[s];
    stack.length = 0;
    stack.push(s);
    seen[s] = 1;
    const px = [];
    let x0 = w;
    let x1 = 0;
    let y0 = h;
    let y1 = 0;
    while (stack.length) {
      const p = stack.pop();
      px.push(p);
      const x = p % w;
      const y = (p / w) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (!seen[q] && owner[q] === l) {
            seen[q] = 1;
            stack.push(q);
          }
        }
      }
    }
    pieces[l].push({ px, x0, x1, y0, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, area: px.length });
  }
  return pieces;
}

// Horizontal reach of a piece once the slant is taken out, measured in the
// band where letters actually stand next to each other. Also keeps the left
// and right edge at 16 heights, so gaps can be measured height by height.
const ROWS = 16; // from 13/12 of a letter height above the baseline to 2/12 below
function reach(piece, line, w, tan) {
  const xh = line.zone.xh;
  let a = Infinity;
  let b = -Infinity;
  let fa = Infinity;
  let fb = -Infinity;
  const lo = new Float32Array(ROWS).fill(Infinity);
  const hi = new Float32Array(ROWS).fill(-Infinity);
  for (const p of piece.px) {
    const x = p % w;
    const y = (p / w) | 0;
    const base = line.zone.base(x);
    const u = x + (y - base) * tan;
    if (u < fa) fa = u;
    if (u > fb) fb = u;
    const k = Math.round(((base - y) / xh) * 12) + 2;
    if (k >= 0 && k < ROWS) {
      if (u < lo[k]) lo[k] = u;
      if (u > hi[k]) hi[k] = u;
    }
    if (y < base - 1.15 * xh || y > base + 0.2 * xh) continue;
    if (u < a) a = u;
    if (u > b) b = u;
  }
  return a <= b ? { a, b, core: true, lo, hi } : { a: fa, b: fb, core: false, lo, hi };
}

// How far apart two neighbours look: the narrowest and the average distance
// between their facing edges, blended.
function facing(p, q, xh) {
  let least = Infinity;
  let sum = 0;
  let n = 0;
  for (let k = 0; k < ROWS; k++) {
    let h = -Infinity;
    let l = Infinity;
    for (let d = Math.max(0, k - 2); d <= Math.min(ROWS - 1, k + 2); d++) {
      if (p.hi[d] > h) h = p.hi[d];
      if (q.lo[d] < l) l = q.lo[d];
    }
    if (h === -Infinity || l === Infinity) continue;
    const v = (l - h) / xh;
    least = Math.min(least, v);
    sum += v;
    n++;
  }
  if (!n) return Math.max(0.02, (q.a - p.b) / xh);
  return clamp(least, 0.05, 8) ** 0.4 * clamp(sum / n, 0.05, 8) ** 0.6;
}

// Finds the separate blocks of ink along a line and the gaps between them.
export function findWords(pieces, line, w, tan) {
  const xh = line.zone.xh;
  const items = pieces
    .map((p) => {
      const r = reach(p, line, w, tan);
      const yb = line.zone.base((p.x0 + p.x1) / 2);
      const isDot = !r.core || (p.w < 0.75 * xh && p.h < 0.62 * xh && (p.y1 < yb - 0.8 * xh || p.y0 > yb - 0.42 * xh));
      return { p, ...r, core: r.core && !isDot };
    })
    .sort((q, r) => q.a - r.a);
  const blocks = [];
  for (const q of items) {
    if (!q.core) continue;
    const last = blocks[blocks.length - 1];
    if (last && q.a <= last.b + 0.02 * xh) {
      last.b = Math.max(last.b, q.b);
      for (let k = 0; k < ROWS; k++) {
        last.lo[k] = Math.min(last.lo[k], q.lo[k]);
        last.hi[k] = Math.max(last.hi[k], q.hi[k]);
      }
      last.parts.push(q);
    } else blocks.push({ a: q.a, b: q.b, lo: q.lo.slice(), hi: q.hi.slice(), parts: [q], before: 0 });
  }
  const gaps = [];
  for (let i = 1; i < blocks.length; i++) {
    blocks[i].before = facing(blocks[i - 1], blocks[i], xh);
    gaps.push(blocks[i].before);
  }
  return { items, blocks, gaps };
}

// Splits all gaps of the page into letter gaps and word gaps. Two things
// decide: where the gaps fall into two clear groups, and how many word gaps
// a text with this many letters should have. Settings come from 69 real
// pages with hand-marked words.
export function gapThreshold(gaps, letters, lines) {
  const g = gaps.map((v) => Math.log(clamp(v, 0.05, 6))).sort((a, b) => a - b);
  const n = g.length;
  if (n < 5) return 0.95;
  const expected = Math.max(1, letters / 4.6 - lines);
  const mean = g.reduce((a, b) => a + b, 0) / n;
  const spread = g.reduce((a, b) => a + (b - mean) ** 2, 0) / n + 1e-6;
  const total = mean * n;
  let sum = 0;
  let best = { v: -1, t: 0 };
  for (let i = 0; i <= n; i++) {
    let t;
    let split = 0.02;
    if (i > 0) sum += g[i - 1];
    if (i === 0) t = g[0] - 0.05;
    else if (i === n) t = g[n - 1] + 0.05;
    else {
      if (g[i] - g[i - 1] < 1e-6) continue;
      t = (g[i] + g[i - 1]) / 2;
      split = ((i / n) * (1 - i / n) * ((total - sum) / (n - i) - sum / i) ** 2) / spread;
    }
    const count = Math.log((n - i + 1) / (expected + 1));
    const v = (split + 0.05) * Math.exp(-0.5 * count ** 2) * Math.exp(-0.5 * ((t - 0.26) / 2) ** 2);
    if (v > best.v) best = { v, t };
  }
  return clamp(Math.exp(best.t), 0.3, 3.2);
}

export function groupWords(scan, line, threshold) {
  const xh = line.zone.xh;
  const words = [];
  for (const b of scan.blocks) {
    const last = words[words.length - 1];
    if (last && b.before < threshold) {
      last.b = b.b;
      last.blocks.push(b);
    } else words.push({ a: b.a, b: b.b, blocks: [b], marks: [], before: b.before });
  }
  for (const q of scan.items) {
    if (q.core) continue;
    const c = (q.a + q.b) / 2;
    let best = null;
    let bv = Infinity;
    for (const word of words) {
      const d = c < word.a ? word.a - c : c > word.b ? c - word.b : 0;
      if (d < bv) {
        bv = d;
        best = word;
      }
    }
    if (best && bv < 1.6 * xh) best.marks.push(q);
  }
  return words;
}

export { median, quantile, gaussian };
