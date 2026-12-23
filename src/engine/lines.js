// Finds the lines of writing, and in every line the baseline and the height
// of the small letters. All later measurements hang on these two.

import { clamp, gaussian, median, polyfit, quantile, robustLine, weightedMedian } from './raster.js';

// Tilt of the writing in degrees (positive = the lines climb to the right).
// At the right angle the feet of the letters fall on common lines, and so do
// the tops of the small letters. s = letter scale.
export function writingAngle(labels, w, h, s, limit = 20) {
  const { tops, bottoms } = extremes(labels, w, h);
  if (tops.length + bottoms.length < 12) return { angle: 0, score: 0 };
  const diag = Math.ceil(Math.hypot(w, h));
  const bin = Math.max(1, 0.07 * s);
  const n = Math.ceil((2 * diag) / bin) + 4;
  const thinOut = (v) => {
    const step = Math.max(1, Math.floor(v.length / 6000));
    return v.filter((_, i) => i % step === 0).map((p) => ({ x: p.x, y: p.y, w: Math.sqrt(Math.min(p.len, 0.7 * s)) }));
  };
  const sets = [thinOut(bottoms), thinOut(tops)];
  const hist = new Float32Array(n);
  const score = (deg) => {
    const c = Math.cos((deg * Math.PI) / 180);
    const q = Math.sin((deg * Math.PI) / 180);
    let e = 0;
    sets.forEach((pts, k) => {
      hist.fill(0);
      for (const p of pts) {
        const v = (p.y * c + p.x * q + diag) / bin;
        const j = v | 0;
        const f = v - j;
        hist[j] += p.w * (1 - f);
        hist[j + 1] += p.w * f;
      }
      let t = 0;
      for (let i = 1; i < n - 1; i++) {
        const v = 0.5 * hist[i] + 0.25 * (hist[i - 1] + hist[i + 1]);
        t += v * v;
      }
      e += k ? 0.8 * t : t;
    });
    return e;
  };
  let best = 0;
  let bv = -1;
  for (let a = -limit; a <= limit; a += 0.5) {
    const v = score(a) * Math.exp(-0.5 * (a / 26) ** 2);
    if (v > bv) {
      bv = v;
      best = a;
    }
  }
  const mid = best;
  bv = -1;
  for (let a = mid - 0.7; a <= mid + 0.701; a += 0.1) {
    const v = score(a);
    if (v > bv) {
      bv = v;
      best = a;
    }
  }
  return { angle: best, score: bv };
}

// First guess of letter scale: typical height of the pieces of ink.
export function roughScale(list) {
  const c = list.filter((q) => q.h >= 5 && q.w >= 2);
  if (!c.length) return 20;
  const hs = c.map((q) => q.h);
  const ws = c.map((q) => Math.min(q.w, 4 * q.h));
  return weightedMedian(hs, ws);
}

// Follows each line of writing from left to right as a chain of density
// peaks. s = letter scale. Returns the middle path of every line.
export function tracePaths(bin, w, h, s) {
  const G = gaussian(bin, w, h, 1.5 * s, 0.26 * s);
  const dx = Math.max(2, Math.round(0.6 * s));
  const cols = Math.max(1, Math.floor(w / dx));
  const values = [];
  const nodes = [];
  for (let k = 0; k < cols; k++) {
    const x = Math.min(w - 1, Math.round((k + 0.5) * dx));
    const col = [];
    for (let y = 1; y < h - 1; y++) {
      const v = G[y * w + x];
      if (v > 0.025 && v >= G[(y - 1) * w + x] && v > G[(y + 1) * w + x]) col.push({ k, x, y, v });
    }
    nodes.push(col);
    for (const n of col) values.push(n.v);
  }
  if (!values.length) return [];
  const strong = quantile(values, 0.7);
  for (let k = 0; k < cols; k++) {
    nodes[k] = nodes[k].filter(
      (n) => n.v > 0.22 * strong && !nodes[k].some((m) => m !== n && Math.abs(m.y - n.y) < 0.75 * s && m.v > 1.7 * n.v),
    );
  }
  // chains of mutual nearest neighbours
  const chains = [];
  let open = [];
  for (let k = 0; k < cols; k++) {
    const used = new Set();
    const next = [];
    const pairs = [];
    for (const c of open) {
      const last = c[c.length - 1];
      nodes[k].forEach((n, j) => {
        const d = Math.abs(n.y - last.y);
        if (d < 0.38 * s) pairs.push({ c, n, j, d: d + 0.25 * s * Math.abs(Math.log(n.v / last.v)) });
      });
    }
    pairs.sort((a, b) => a.d - b.d);
    const done = new Set();
    for (const p of pairs) {
      if (done.has(p.c) || used.has(p.j)) continue;
      done.add(p.c);
      used.add(p.j);
      p.c.push(p.n);
      next.push(p.c);
    }
    nodes[k].forEach((n, j) => {
      if (!used.has(j)) {
        const c = [n];
        chains.push(c);
        next.push(c);
      }
    });
    open = next;
  }
  let tracks = chains.filter((c) => c.length >= 2).map((c) => makeTrack(c, s));
  // join pieces of the same line across gaps between words
  const reach = 14 * s;
  for (let guard = 0; guard < 4000; guard++) {
    let best = null;
    for (const a of tracks) {
      for (const b of tracks) {
        if (a === b) continue;
        const gap = b.x0 - a.x1;
        if (gap < -0.8 * s || gap > reach) continue;
        const xm = (a.x1 + b.x0) / 2;
        const ya = a.end(xm);
        const yb = b.start(xm);
        const off = Math.abs(ya - yb);
        const near = Math.abs(a.y1 - b.y0);
        if (off > 0.62 * s && near > 0.5 * s) continue;
        const cost = Math.max(0, gap) / s + 7 * (Math.min(off, near) / s) + 2 * (Math.max(off, near) / s);
        if (cost < 14 && (!best || cost < best.cost)) best = { a, b, cost };
      }
    }
    if (!best) break;
    tracks = tracks.filter((t) => t !== best.a && t !== best.b);
    tracks.push(makeTrack(best.a.nodes.concat(best.b.nodes), s));
  }
  // drop ghosts: weak tracks made by loops hanging between two real lines
  tracks.sort((a, b) => b.mass - a.mass);
  const typical = median(tracks.slice(0, Math.max(1, Math.ceil(tracks.length / 2))).map((t) => t.level));
  const kept = [];
  for (const t of tracks) {
    if (t.level < 0.34 * typical && t.nodes.length < 40) {
      const covered = kept.filter((q) => q.x0 < t.x1 && q.x1 > t.x0 && Math.abs(q.at((t.x0 + t.x1) / 2) - t.at((t.x0 + t.x1) / 2)) < 1.9 * s);
      if (covered.length) continue;
    }
    const twin = kept.find((q) => {
      const lo = Math.max(q.x0, t.x0);
      const hi = Math.min(q.x1, t.x1);
      if (hi - lo < 0.5 * (t.x1 - t.x0)) return false;
      const xm = (lo + hi) / 2;
      return Math.abs(q.at(xm) - t.at(xm)) < 0.8 * s && q.mass > 1.5 * t.mass;
    });
    if (twin) continue;
    kept.push(t);
  }
  return kept.sort((a, b) => a.at((a.x0 + a.x1) / 2) - b.at((b.x0 + b.x1) / 2));
}

function makeTrack(nodes, s) {
  const n = nodes.slice().sort((a, b) => a.x - b.x);
  const x0 = n[0].x;
  const x1 = n[n.length - 1].x;
  const local = (part) => {
    if (part.length < 4) return [median(part.map((p) => p.y)), 0, part[0].x];
    const xs = part.map((p) => p.x - part[0].x);
    const ys = part.map((p) => p.y);
    const [a, b] = robustLine(xs, ys);
    const span = xs[xs.length - 1];
    return [a, clamp(b, -0.25, 0.25) * clamp(span / (6 * s), 0, 1), part[0].x];
  };
  const m = Math.max(4, Math.round((9 * s) / Math.max(1, (x1 - x0) / Math.max(1, n.length - 1))));
  const head = local(n.slice(0, m));
  const tail = local(n.slice(-m));
  const level = median(n.map((p) => p.v));
  return {
    nodes: n,
    x0,
    x1,
    y0: n[0].y,
    y1: n[n.length - 1].y,
    level,
    mass: n.reduce((v, p) => v + p.v, 0),
    start: (x) => head[0] + head[1] * (x - head[2]),
    end: (x) => tail[0] + tail[1] * (x - tail[2]),
    at(x) {
      if (x <= x0) return this.start(Math.max(x, x0 - 6 * s));
      if (x >= x1) return this.end(Math.min(x, x1 + 6 * s));
      let lo = 0;
      let hi = n.length - 1;
      while (hi - lo > 1) {
        const mid2 = (lo + hi) >> 1;
        if (n[mid2].x <= x) lo = mid2;
        else hi = mid2;
      }
      const f = (x - n[lo].x) / Math.max(1, n[hi].x - n[lo].x);
      return n[lo].y + f * (n[hi].y - n[lo].y);
    },
  };
}

// Local tops and bottoms of the ink: horizontal runs with nothing above, or
// nothing below. Bottoms of letters pile up on the baseline and tops on the
// upper edge of the small letters.
export function extremes(labels, w, h) {
  const tops = [];
  const bottoms = [];
  for (let y = 1; y < h - 1; y++) {
    const base = y * w;
    let x = 1;
    while (x < w - 1) {
      const id = labels[base + x];
      if (!id) {
        x++;
        continue;
      }
      let e = x;
      while (e + 1 < w - 1 && labels[base + e + 1] === id) e++;
      let up = false;
      let down = false;
      for (let q = x - 1; q <= e + 1; q++) {
        if (labels[base - w + q]) up = true;
        if (labels[base + w + q]) down = true;
      }
      const len = e - x + 1;
      if (!up) tops.push({ x: (x + e) / 2, y, len, id });
      if (!down) bottoms.push({ x: (x + e) / 2, y: y + 1, len, id });
      x = e + 1;
    }
  }
  return { tops, bottoms };
}

// Fits baseline and small-letter height for one line. Bottoms and tops vote
// together, so tails and tall letters, which end at many different heights,
// cannot pull the answer away.
export function fitZones(line, tops, bottoms, s, prior) {
  const near = (p) => Math.abs(p.y - line.mid(p.x)) < 2.4 * s && p.x >= line.x0 - s && p.x <= line.x1 + s;
  const T = tops.filter(near);
  const B = bottoms.filter(near);
  if (T.length < 2 || B.length < 2) return null;
  const sig = Math.max(0.9, 0.085 * s);
  let poly = [0, 0, 0]; // relative to mid path, replaced below
  const relT = T.map((p) => p.y - line.mid(p.x));
  const relB = B.map((p) => p.y - line.mid(p.x));
  const wt = (p) => Math.sqrt(Math.min(p.len, 0.7 * s));
  const n = Math.ceil(5.2 * s) + 1;
  const off = 2.6 * s;
  const hist = (rel, pts) => {
    const v = new Float32Array(n);
    rel.forEach((r, i) => {
      const j = Math.round(r + off);
      if (j >= 0 && j < n) v[j] += wt(pts[i]);
    });
    return gaussian(v, n, 1, sig, 0);
  };
  const hT = hist(relT, T);
  const hB = hist(relB, B);
  const sumT = hT.reduce((a, b) => a + b, 0) || 1;
  const sumB = hB.reduce((a, b) => a + b, 0) || 1;
  let best = null;
  const hMin = prior ? 0.55 * prior.xh : 0.3 * s;
  const hMax = prior ? 1.7 * prior.xh : 1.75 * s;
  for (let b = 0; b < n; b++) {
    const yb = b - off;
    if (yb < -0.25 * s || yb > 1.5 * s) continue;
    for (let xh = Math.max(3, Math.floor(hMin)); xh <= hMax; xh++) {
      const t = b - xh;
      if (t < 0) break;
      const yt = yb - xh;
      if (yt > 0.25 * s || yt < -1.6 * s) continue;
      let v = hB[b] / sumB + 0.9 * (hT[t] / sumT);
      // the traced path runs through the middle of the small letters
      const c = (yb + yt) / 2;
      v *= Math.exp(-0.5 * (c / (0.42 * s)) ** 2);
      if (prior) v *= Math.exp(-0.5 * (Math.log(xh / prior.xh) / 0.2) ** 2);
      if (!best || v > best.v) best = { v, yb, xh };
    }
  }
  if (!best) return null;
  let { yb, xh } = best;
  const width = Math.max(1, line.x1 - line.x0);
  const cx = (line.x0 + line.x1) / 2;
  const u = (x) => (x - cx) / width;
  let base = (x) => line.mid(x) + yb;
  // sharpen with a curve through the inliers
  for (let it = 0; it < 5; it++) {
    const tol = (it < 2 ? 0.26 : 0.17) * xh;
    const bx = [];
    const by = [];
    const bw = [];
    B.forEach((p) => {
      const r = p.y - base(p.x);
      if (Math.abs(r) < tol) {
        bx.push(u(p.x));
        by.push(p.y);
        bw.push(wt(p) * (1 - (r / tol) ** 2) ** 2);
      }
    });
    T.forEach((p) => {
      const r = p.y + xh - base(p.x);
      if (Math.abs(r) < tol) {
        bx.push(u(p.x));
        by.push(p.y + xh);
        bw.push(0.6 * wt(p) * (1 - (r / tol) ** 2) ** 2);
      }
    });
    if (bx.length < 4) break;
    const deg = width > 12 * s && bx.length > 24 ? 2 : width > 2.2 * s && bx.length > 7 ? 1 : 0;
    poly = polyfit(bx, by, bw, deg);
    const p = poly;
    base = (x) => {
      const t = clamp(u(x), -0.62, 0.62);
      return p[0] + (p[1] || 0) * t + (p[2] || 0) * t * t;
    };
    const hs = [];
    const hw = [];
    T.forEach((q) => {
      const r = base(q.x) - q.y;
      if (r > 0.6 * xh && r < 1.45 * xh) {
        hs.push(r);
        hw.push(wt(q) * Math.exp(-0.5 * ((r - xh) / (0.16 * xh)) ** 2));
      }
    });
    if (hs.length > 3) {
      let num = 0;
      let den = 0;
      for (let i = 0; i < hs.length; i++) {
        num += hs[i] * hw[i];
        den += hw[i];
      }
      if (den > 0) xh = 0.5 * xh + (0.5 * num) / den;
    }
  }
  const onBase = B.filter((p) => Math.abs(p.y - base(p.x)) < 0.17 * xh);
  const onTop = T.filter((p) => Math.abs(base(p.x) - xh - p.y) < 0.17 * xh);
  return { base, xh, poly: { p: poly.slice(), cx, width }, votes: onBase.length + onTop.length, share: (onBase.length + onTop.length) / (B.length + T.length) };
}
