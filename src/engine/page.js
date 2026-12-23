// From a photo to clean ink: find the sheet, straighten it, even out the
// light, take away ruled lines, and decide which pixels are ink.

import {
  apply,
  bilinear,
  clamp,
  components,
  gaussian,
  homography,
  maxFilter,
  median,
  polyfit,
  quantile,
  robustLine,
  shrinkRGBA,
} from './raster.js';

export const PAPERS = [
  { id: 'a4', name: 'A4', w: 210, h: 297 },
  { id: 'letter', name: 'US Letter', w: 215.9, h: 279.4 },
  { id: 'a5', name: 'A5', w: 148, h: 210 },
  { id: 'a6', name: 'A6', w: 105, h: 148 },
  { id: 'legal', name: 'US Legal', w: 215.9, h: 355.6 },
  { id: 'b5', name: 'B5', w: 176, h: 250 },
  { id: 'index', name: 'Index card 3 × 5 in', w: 76.2, h: 127 },
];

// -------------------------------------------------------------- the sheet

function hull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return half(p).concat(half(p.reverse()));
}

const polygonArea = (p) => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i];
    const [x1, y1] = p[(i + 1) % p.length];
    s += x0 * y1 - x1 * y0;
  }
  return Math.abs(s) / 2;
};

function intersect(l1, l2) {
  // lines as [nx, ny, c] with nx*x + ny*y = c
  const d = l1[0] * l2[1] - l1[1] * l2[0];
  if (Math.abs(d) < 1e-9) return null;
  return [(l1[2] * l2[1] - l1[1] * l2[2]) / d, (l1[0] * l2[2] - l1[2] * l2[0]) / d];
}

// Order corners top-left, top-right, bottom-right, bottom-left.
export function orderCorners(q) {
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
  const cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const s = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let best = 0;
  let bv = Infinity;
  for (let i = 0; i < 4; i++) {
    const v = s[i][0] - cx + (s[i][1] - cy);
    if (v < bv) {
      bv = v;
      best = i;
    }
  }
  return [0, 1, 2, 3].map((i) => s[(best + i) % 4]);
}

function quadFromMask(mask, w, h) {
  const { labels, list } = components(mask, w, h);
  if (!list.length) return null;
  let best = null;
  for (const c of list) {
    const off = Math.hypot(c.cx - w / 2, c.cy - h / 2) / Math.hypot(w, h);
    const v = c.area * (1 - off);
    if (!best || v > best.v) best = { c, v };
  }
  const c = best.c;
  if (c.area < 0.12 * w * h) return null;
  const pts = [];
  const edge = [];
  for (let y = c.y0; y <= c.y1; y++) {
    let a = -1;
    let b = -1;
    for (let x = c.x0; x <= c.x1; x++) {
      if (labels[y * w + x] === c.id) {
        if (a < 0) a = x;
        b = x;
      }
    }
    if (a >= 0) pts.push([a, y], [b, y]);
  }
  for (let x = c.x0; x <= c.x1; x++) {
    let a = -1;
    let b = -1;
    for (let y = c.y0; y <= c.y1; y++) {
      if (labels[y * w + x] === c.id) {
        if (a < 0) a = y;
        b = y;
      }
    }
    if (a >= 0) edge.push([x, a], [x, b]);
  }
  const outline = pts.concat(edge);
  let hl = hull(outline);
  const hullArea = polygonArea(hl);
  while (hl.length > 4) {
    let k = -1;
    let bv = Infinity;
    for (let i = 0; i < hl.length; i++) {
      const a = hl[(i + hl.length - 1) % hl.length];
      const b = hl[i];
      const d = hl[(i + 1) % hl.length];
      const v = Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]));
      if (v < bv) {
        bv = v;
        k = i;
      }
    }
    hl = hl.filter((_, i) => i !== k);
  }
  if (hl.length < 4) return null;
  // refine every side with a robust line through nearby outline points
  const diag = Math.hypot(w, h);
  const lines = [];
  let residual = 0;
  for (let i = 0; i < 4; i++) {
    const a = hl[i];
    const b = hl[(i + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const near = [];
    for (const p of outline) {
      const t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
      const d = -(p[0] - a[0]) * uy + (p[1] - a[1]) * ux;
      if (t > 0.06 * len && t < 0.94 * len && Math.abs(d) < 0.035 * diag) near.push([t, d]);
    }
    let off = 0;
    let slope = 0;
    if (near.length > 8) {
      const step = Math.max(1, Math.floor(near.length / 160));
      const s = near.filter((_, k) => k % step === 0);
      [off, slope] = robustLine(s.map((p) => p[0]), s.map((p) => p[1]));
      residual += median(s.map((p) => Math.abs(p[1] - off - slope * p[0]))) / diag;
    }
    const p0 = [a[0] - uy * off, a[1] + ux * off];
    const e = [b[0] - uy * (off + slope * len), b[1] + ux * (off + slope * len)];
    const nx = -(e[1] - p0[1]);
    const ny = e[0] - p0[0];
    const nn = Math.hypot(nx, ny) || 1;
    lines.push([nx / nn, ny / nn, (nx * p0[0] + ny * p0[1]) / nn]);
  }
  const q = [];
  for (let i = 0; i < 4; i++) {
    const p = intersect(lines[(i + 3) % 4], lines[i]);
    if (!p) return null;
    q.push([clamp(p[0], -0.02 * w, 1.02 * w), clamp(p[1], -0.02 * h, 1.02 * h)]);
  }
  const quad = orderCorners(q);
  return { quad, residual: residual / 4, fill: c.area / Math.max(1, polygonArea(quad)), hullFill: c.area / hullArea, area: polygonArea(quad) / (w * h) };
}

function colourGroups(ch, n, k) {
  // start from evenly spaced brightness levels, so the result is repeatable
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = ch[0][i] + ch[1][i] + ch[2][i];
  const c = [];
  for (let j = 0; j < k; j++) {
    const t = quantile(L, (j + 0.5) / k);
    let bi = 0;
    let bd = Infinity;
    for (let i = 0; i < n; i += 7) {
      const d = Math.abs(L[i] - t);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    c.push([ch[0][bi], ch[1][bi], ch[2][bi]]);
  }
  const g = new Uint8Array(n);
  for (let it = 0; it < 14; it++) {
    const s = c.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let b = 0;
      let bd = Infinity;
      for (let j = 0; j < k; j++) {
        // hue differences count more than brightness, which shadows change
        const r = ch[0][i] - c[j][0];
        const gr = ch[1][i] - c[j][1];
        const bl = ch[2][i] - c[j][2];
        const l = (r + gr + bl) / 3;
        const d = l * l * 0.6 + 1.6 * ((r - l) ** 2 + (gr - l) ** 2 + (bl - l) ** 2);
        if (d < bd) {
          bd = d;
          b = j;
        }
      }
      g[i] = b;
      s[b][0] += ch[0][i];
      s[b][1] += ch[1][i];
      s[b][2] += ch[2][i];
      s[b][3]++;
    }
    s.forEach((q, j) => {
      if (q[3]) c[j] = [q[0] / q[3], q[1] / q[3], q[2] / q[3]];
    });
  }
  return g;
}

// Finds the outline of the sheet. Returns corners in source pixels, which
// sides are real paper edges (not just the end of the photo), and a score.
export function findPage(rgba, W, H) {
  const s = 360 / Math.max(W, H);
  const w = Math.max(8, Math.round(W * s));
  const h = Math.max(8, Math.round(H * s));
  const small = shrinkRGBA(rgba, W, H, w, h);
  const L = new Float32Array(w * h);
  const N = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = small[i * 3];
    const g = small[i * 3 + 1];
    const b = small[i * 3 + 2];
    L[i] = 0.3 * r + 0.59 * g + 0.11 * b;
    N[i] = L[i] - 0.7 * (Math.max(r, g, b) - Math.min(r, g, b));
  }
  const full = [
    [0, 0],
    [W, 0],
    [W, H],
    [0, H],
  ];
  const clean = (m) => gaussian(maxFilter(m, w, h, 3), w, h, 1.6, 1.6);
  const maps = [clean(L), clean(N)];
  const gx = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      gx[p] = Math.hypot(maps[0][p + 1] - maps[0][p - 1], maps[0][p + w] - maps[0][p - w]);
    }
  }
  const grad = maxFilter(gx, w, h, 2);
  let best = null;
  const smooth = [0, 1, 2].map((k) => {
    const c = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) c[i] = small[i * 3 + k];
    return clean(c);
  });
  const consider = (mask) => {
    let on = 0;
    for (let i = 0; i < w * h; i++) on += mask[i];
    if (on < 0.12 * w * h || on > 0.985 * w * h) return;
    const q = quadFromMask(mask, w, h);
    if (!q || q.area < 0.2 || q.fill < 0.9 || q.fill > 1.08 || q.residual > 0.012) return;
    const sides = [0, 1, 2, 3].map((i) => {
      const p0 = q.quad[i];
      const p1 = q.quad[(i + 1) % 4];
      const mx = (p0[0] + p1[0]) / 2;
      const my = (p0[1] + p1[1]) / 2;
      const gap = [my, w - mx, h - my, mx][i];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
      // outward normal of a clockwise outline
      const nx = (p1[1] - p0[1]) / len;
      const ny = -(p1[0] - p0[0]) / len;
      let e = 0;
      const jumps = [];
      for (let k = 1; k < 20; k++) {
        const x = p0[0] + ((p1[0] - p0[0]) * k) / 20;
        const y = p0[1] + ((p1[1] - p0[1]) * k) / 20;
        e += grad[clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1)];
        const xi = Math.round(x - nx * 7);
        const yi = Math.round(y - ny * 7);
        const xo = Math.round(x + nx * 7);
        const yo = Math.round(y + ny * 7);
        if (xi < 0 || yi < 0 || xo < 0 || yo < 0 || xi >= w || yi >= h || xo >= w || yo >= h) continue;
        const d = smooth.map((c) => c[yi * w + xi] - c[yo * w + xo]);
        jumps.push(Math.hypot(d[0], d[1], d[2]) / 1.73);
      }
      return { inner: gap > 0.018 * Math.max(w, h), edge: e / 19, jump: jumps.length > 5 ? median(jumps) : 0 };
    });
    const inner = sides.filter((x) => x.inner);
    if (!inner.length) return;
    // paper on both sides of an edge means a fold or a shadow, not an edge
    if (inner.some((x) => x.jump < 9)) return;
    const edge = inner.reduce((v, x) => v + Math.min(40, x.edge), 0) / inner.length;
    const jump = inner.reduce((v, x) => v + Math.min(40, x.jump), 0) / inner.length;
    const ang = [0, 1, 2, 3].map((i) => {
      const p0 = q.quad[(i + 3) % 4];
      const c = q.quad[i];
      const n = q.quad[(i + 1) % 4];
      const a1 = Math.atan2(p0[1] - c[1], p0[0] - c[0]);
      const a2 = Math.atan2(n[1] - c[1], n[0] - c[0]);
      let d = Math.abs(a1 - a2);
      if (d > Math.PI) d = 2 * Math.PI - d;
      return Math.abs((d * 180) / Math.PI - 90);
    });
    if (Math.max(...ang) > 28) return;
    const score = (0.55 * (edge / 40) + 0.45 * (jump / 40)) * (1 - 10 * q.residual) * Math.min(1, q.fill) * (0.7 + 0.075 * inner.length) * (0.75 + 0.25 * Math.min(1, q.area / 0.6));
    if (!best || score > best.score) best = { ...q, sides, score };
  };
  for (const m of maps) {
    const lo = quantile(m, 0.02);
    const hi = quantile(m, 0.95);
    if (hi - lo < 18) continue;
    for (const f of [0.3, 0.42, 0.54, 0.66, 0.78]) {
      const t = lo + f * (hi - lo);
      const mask = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) if (m[i] > t) mask[i] = 1;
      consider(mask);
    }
  }
  // groups of similar colour: finds a coloured note on a bright desk
  for (const k of [2, 3, 4]) {
    const g = colourGroups(smooth, w * h, k);
    const mid = new Float32Array(k);
    for (let y = h >> 2; y < h - (h >> 2); y++) for (let x = w >> 2; x < w - (w >> 2); x++) mid[g[y * w + x]]++;
    const order = Array.from(mid.keys()).sort((p0, p1) => mid[p1] - mid[p0]);
    for (const set of [[order[0]], [order[0], order[1]]]) {
      if (set.length >= k) continue;
      const mask = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) if (set.includes(g[i])) mask[i] = 1;
      consider(mask);
    }
  }
  if (!best || best.score < 0.22) {
    return { quad: full, sides: [false, false, false, false], score: 0, found: false };
  }
  return {
    quad: best.quad.map(([x, y]) => [clamp(x / s, 0, W), clamp(y / s, 0, H)]),
    sides: best.sides.map((x) => x.inner),
    score: best.score,
    found: true,
  };
}

// True width:height ratio of a rectangle seen in perspective, assuming the
// camera's optical axis goes through the middle of the photo.
export function trueAspect(quad, W, H) {
  const [tl, tr, br, bl] = quad;
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const plain = (d(tl, tr) + d(bl, br)) / Math.max(1, d(tl, bl) + d(tr, br));
  const u0 = W / 2;
  const v0 = H / 2;
  const m = [tl, tr, bl, br].map(([x, y]) => [x - u0, y - v0, 1]);
  const [m1, m2, m3, m4] = m;
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  const n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 - 1];
  const n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 - 1];
  if (Math.abs(n2[2]) < 0.02 || Math.abs(n3[2]) < 0.02) return plain;
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  const size = Math.max(W, H);
  if (!(f2 > (0.4 * size) ** 2 && f2 < (4 * size) ** 2)) return plain;
  const r = Math.sqrt(((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / ((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2));
  return r > 0.2 && r < 5 && Math.abs(Math.log(r / plain)) < 0.35 ? r : plain;
}

export function matchPaper(aspect) {
  let best = null;
  for (const p of PAPERS) {
    for (const turned of [false, true]) {
      const r = turned ? p.h / p.w : p.w / p.h;
      const e = Math.abs(Math.log(aspect / r));
      if (!best || e < best.e - 0.004) best = { paper: p, turned, e, aspect: r };
    }
  }
  return best && best.e < 0.045 ? best : null;
}

export { homography, apply };

// ------------------------------------------------------------ even lighting

// Darkness of every pixel relative to the paper around it: 0 paper, 1 black.
export function flatten(rgb, valid, w, h, block) {
  const bw = Math.max(2, Math.ceil(w / block));
  const bh = Math.max(2, Math.ceil(h / block));
  const bg = [new Float32Array(bw * bh), new Float32Array(bw * bh), new Float32Array(bw * bh)];
  const hist = new Int32Array(256);
  const step = Math.max(1, Math.floor(block / 24));
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      hist.fill(0);
      let n = 0;
      const x0 = Math.max(0, Math.floor(bx * block - block * 0.25));
      const x1 = Math.min(w, Math.ceil((bx + 1.25) * block));
      const y0 = Math.max(0, Math.floor(by * block - block * 0.25));
      const y1 = Math.min(h, Math.ceil((by + 1.25) * block));
      for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step) {
          const i = y * w + x;
          if (valid && !valid[i]) continue;
          const p = i * 3;
          hist[(rgb[p] * 77 + rgb[p + 1] * 150 + rgb[p + 2] * 29) >> 8]++;
          n++;
        }
      }
      const k = by * bw + bx;
      if (n < 12) {
        bg[0][k] = bg[1][k] = bg[2][k] = -1;
        continue;
      }
      let run = 0;
      let lo = 0;
      let hi = 255;
      for (let v = 0; v < 256; v++) {
        const before = run;
        run += hist[v];
        if (before < 0.6 * n && run >= 0.6 * n) lo = v;
        if (before < 0.94 * n && run >= 0.94 * n) {
          hi = v;
          break;
        }
      }
      let r = 0;
      let g = 0;
      let b = 0;
      let m = 0;
      for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step) {
          const i = y * w + x;
          if (valid && !valid[i]) continue;
          const p = i * 3;
          const v = (rgb[p] * 77 + rgb[p + 1] * 150 + rgb[p + 2] * 29) >> 8;
          if (v >= lo && v <= hi) {
            r += rgb[p];
            g += rgb[p + 1];
            b += rgb[p + 2];
            m++;
          }
        }
      }
      bg[0][k] = r / m;
      bg[1][k] = g / m;
      bg[2][k] = b / m;
    }
  }
  const smooth = bg.map((c) => {
    const med = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const v = [];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const yy = y + dy;
            const xx = x + dx;
            if (yy >= 0 && xx >= 0 && yy < bh && xx < bw && c[yy * bw + xx] >= 0) v.push(c[yy * bw + xx]);
          }
        }
        med[y * bw + x] = v.length ? quantile(v, 0.6) : 220;
      }
    }
    return gaussian(med, bw, bh, 0.8, 0.8);
  });
  const D = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / block - 0.5;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (valid && !valid[i]) continue;
      const u = (x + 0.5) / block - 0.5;
      const p = i * 3;
      const r = rgb[p] / Math.max(12, bilinear(smooth[0], bw, bh, u, v));
      const g = rgb[p + 1] / Math.max(12, bilinear(smooth[1], bw, bh, u, v));
      const b = rgb[p + 2] / Math.max(12, bilinear(smooth[2], bw, bh, u, v));
      const d = 1 - (r + g + b) / 3;
      D[i] = d > 0 ? (d < 1 ? d : 1) : 0;
    }
  }
  return D;
}

// ------------------------------------------------------------- ruled lines

// Looks for printed lines that run right across the sheet. Text never keeps
// more than 40 % of a long thin segment dark; a printed rule does. Segments
// may lean, and every candidate is followed across the page on its own, so
// rules that fan out or bend in a photo of a notebook are still found.
export function findRules(D, w, h, vertical, minGap) {
  const W = vertical ? h : w;
  const H = vertical ? w : h;
  const at = vertical ? (x, y) => D[x * w + y] : (x, y) => D[y * w + x];
  const strips = clamp(Math.round(W / 70), 8, 60);
  const sw = W / strips;
  const m0 = strips >> 1;
  const side = Math.max(4, Math.round(minGap * 0.1));
  const leans = [-10.5, -9, -7.5, -6, -4.5, -3, -1.5, 0, 1.5, 3, 4.5, 6, 7.5, 9, 10.5];
  const seeds = [];
  const sample = clamp(Math.round(sw / 3), 8, 26);
  const buf = new Float32Array(sample);
  for (const s of [m0, Math.round(strips * 0.24), Math.round(strips * 0.76)]) {
    const xc = (s + 0.5) * sw;
    const best = new Float32Array(H);
    const lean = new Float32Array(H);
    for (const t of leans) {
      const p = new Float32Array(H);
      for (let y = 0; y < H; y++) {
        for (let k = 0; k < sample; k++) {
          const dx = ((k + 0.5) / sample - 0.5) * sw;
          const yy = clamp(Math.round(y + (t / sw) * dx), 0, H - 1);
          buf[k] = at(clamp(Math.round(xc + dx), 0, W - 1), yy);
        }
        buf.sort();
        p[y] = buf[Math.floor(sample * 0.4)];
      }
      for (let y = side; y < H - side; y++) {
        const v = (p[y] - 0.5 * (p[y - side] + p[y + side])) * (1 - 0.006 * Math.abs(t));
        if (v > best[y]) {
          best[y] = v;
          lean[y] = t;
        }
      }
    }
    for (let y = 2; y < H - 2; y++) {
      if (best[y] > 0.02 && best[y] >= best[y - 1] && best[y] > best[y + 1] && best[y] >= best[y - 2] && best[y] >= best[y + 2]) {
        seeds.push({ s, y, v: best[y], slope: lean[y] });
      }
    }
  }
  if (!seeds.length) return null;
  seeds.sort((p, q) => q.v - p.v);
  const strong = seeds[Math.min(seeds.length - 1, Math.floor(seeds.length * 0.15))].v;
  let keep = [];
  for (const seed of seeds.slice(0, 260)) {
    if (seed.v < 0.22 * strong) continue;
    // already on a rule we have?
    if (keep.some((k) => Math.abs(k.path[seed.s] - seed.y) < Math.max(4, 0.3 * minGap))) continue;
    const t = trackRules(D, w, h, vertical, [{ ...seed }], strips, 0, false, minGap, null, seed.s);
    const r = t.rules[0];
    const votes = r.solid.reduce((q, v) => q + v, 0) / strips;
    if (votes < 0.42) continue;
    keep.push({ y: r.path[m0], v: seed.v, votes, path: r.path, slope: r.path[Math.min(strips - 1, m0 + 1)] - r.path[m0] });
  }
  // two walks that ended on the same rule count once
  keep.sort((p, q) => q.v * q.votes - p.v * p.votes);
  const single = [];
  for (const k of keep) if (!single.some((q) => Math.abs(q.y - k.y) < Math.max(5, minGap * 0.4))) single.push(k);
  keep = single.sort((p, q) => p.y - q.y);
  if (!keep.length) return null;
  // regular spacing? In a photo the gap may grow or shrink down the page, so
  // walk from rule to rule and let the expected gap follow along.
  let gap = 0;
  let lined = false;
  if (keep.length >= 4) {
    let best = null;
    for (let i = 0; i + 1 < keep.length; i++) {
      for (const div of [1, 2]) {
        const g0 = (keep[i + 1].y - keep[i].y) / div;
        if (g0 < minGap * 0.55) continue;
        const chain = [{ i, k: 0 }];
        for (const dir of [1, -1]) {
          let g = g0;
          let last = i;
          let k = 0;
          for (let j = i + dir; j >= 0 && j < keep.length; j += dir) {
            const d = Math.abs(keep[j].y - keep[last].y);
            const n = Math.round(d / g);
            if (n < 1) continue;
            if (n > 7) break;
            if (Math.abs(d / n - g) > (0.1 * g) / Math.sqrt(n) + 1) continue;
            k += dir * n;
            g += 0.35 * Math.min(1, n) * (d / n - g);
            chain.push({ i: j, k });
            last = j;
          }
        }
        const ks = chain.map((c) => c.k);
        const span = Math.max(...ks) - Math.min(...ks) + 1;
        const score = chain.length - 0.45 * (span - chain.length) + chain.reduce((v, c) => v + keep[c.i].votes, 0) * 0.3;
        if (!best || score > best.score) best = { chain, span, score };
      }
    }
    if (best && best.chain.length >= 4 && best.chain.length >= 0.55 * keep.length && best.chain.length >= 0.4 * best.span) {
      lined = true;
      const c = best.chain.sort((a, b) => a.k - b.k);
      const full = [];
      const steps = [];
      for (let q = 0; q < c.length; q++) {
        if (q) {
          const a = keep[c[q - 1].i];
          const b = keep[c[q].i];
          const n = c[q].k - c[q - 1].k;
          steps.push((b.y - a.y) / n);
          for (let t = 1; t < n; t++) {
            const f = t / n;
            full.push({ y: a.y + (b.y - a.y) * f, v: Math.min(a.v, b.v), votes: 0, guess: true, slope: a.slope + (b.slope - a.slope) * f });
          }
        }
        full.push(keep[c[q].i]);
      }
      gap = median(steps);
      keep.length = 0;
      keep.push(...full);
    }
  }
  const usable = keep.filter((k) => lined || k.votes >= 0.68);
  if (!usable.length) return null;
  return trackRules(D, w, h, vertical, usable, strips, gap, lined, minGap, null, m0);
}

// Follows every rule from the middle of the sheet outwards, feeling for the
// printed line at the slope it has had so far. With `guide` (paths found at
// a smaller size) it only sharpens those paths.
export function trackRules(D, w, h, vertical, seeds, strips, gap, lined, minGap, guide, start) {
  const W = vertical ? h : w;
  const H = vertical ? w : h;
  const at = vertical ? (x, y) => D[x * w + y] : (x, y) => D[y * w + x];
  const sw = W / strips;
  const sample = clamp(Math.round(sw / 3), 8, 30);
  const line = new Float32Array(sample);
  const feel = (xc, y, m) => {
    let n = 0;
    for (let k = 0; k < sample; k++) {
      const dx = ((k + 0.5) / sample - 0.5) * sw;
      const xx = Math.round(xc + dx);
      const yy = Math.round(y + m * dx);
      if (xx < 0 || xx >= W || yy < 0 || yy >= H) continue;
      line[n++] = at(xx, yy);
    }
    if (n < sample * 0.6) return 0;
    const v = line.subarray(0, n).sort();
    return v[Math.floor(n * 0.4)];
  };
  const m0 = start === undefined ? strips >> 1 : start;
  const paths = seeds.map(() => new Float64Array(strips));
  const solid = seeds.map(() => new Uint8Array(strips));
  const level = seeds.map(() => new Float64Array(strips));
  const span = guide ? Math.max(2, Math.ceil(1.6 * guide.ratio)) : clamp(Math.round(0.09 * (gap || minGap)), 3, 9);
  const side = Math.max(4, Math.round(0.07 * (gap || minGap)));
  const look = (i, s, prev, slope, k) => {
    const xc = (s + 0.5) * sw;
    let bv = 0;
    let by = prev;
    let bl = 0;
    const turns = guide ? [-1.5, 0, 1.5] : [-4.5, -3, -1.5, 0, 1.5, 3, 4.5];
    for (let d = -span; d <= span; d++) {
      for (const t of turns) {
        const m = (slope + t) / sw;
        const mid = feel(xc, prev + d, m);
        if (mid < 0.012) continue;
        const v = mid - 0.5 * (feel(xc, prev + d - side, m) + feel(xc, prev + d + side, m));
        const u = v * (1 - 0.03 * Math.abs(d)) * (1 - 0.03 * Math.abs(t));
        if (u > bv) {
          bv = u;
          by = prev + d;
          bl = mid;
        }
      }
    }
    if (bv > Math.max(0.014, 0.28 * k.v)) {
      paths[i][s] = by;
      solid[i][s] = 1;
      level[i][s] = bl;
      return by - prev;
    }
    return null;
  };
  if (guide) {
    seeds.forEach((k, i) => {
      for (let s = 0; s < strips; s++) {
        const y = guide.path(i, (s + 0.5) * sw);
        const slope = guide.path(i, (s + 1) * sw) - guide.path(i, s * sw);
        if (look(i, s, y, slope, k) === null) paths[i][s] = y;
      }
    });
  } else {
    for (const dir of [1, -1]) {
      const slope = seeds.map((k) => (k.slope || 0) * dir);
      for (let s = m0; s >= 0 && s < strips; s += dir) {
        const moves = seeds.map((k, i) => {
          const prev = s === m0 ? k.y : paths[i][s - dir] + slope[i];
          return look(i, s, prev, slope[i] * dir, k);
        });
        seeds.forEach((k, i) => {
          if (moves[i] !== null) return;
          // hidden here: do what the neighbouring rules did
          let num = 0;
          let den = 0;
          for (let j = Math.max(0, i - 4); j <= Math.min(seeds.length - 1, i + 4); j++) {
            if (moves[j] === null) continue;
            const wt = 1 / (1 + Math.abs(i - j));
            num += wt * (moves[j] + slope[j]);
            den += wt;
          }
          paths[i][s] = s === m0 ? k.y : paths[i][s - dir] + (den ? num / den : slope[i]);
        });
        if (s !== m0) {
          seeds.forEach((k, i) => {
            slope[i] += 0.5 * (paths[i][s] - paths[i][s - dir] - slope[i]);
          });
        }
      }
    }
  }
  const rules = seeds.map((k, i) => {
    const path = new Float64Array(strips);
    const lev = new Float64Array(strips);
    const seen = [];
    for (let s = 0; s < strips; s++) if (solid[i][s]) seen.push(level[i][s]);
    const usual = seen.length ? median(seen) : k.v;
    for (let s = 0; s < strips; s++) {
      const xs = [];
      const ys = [];
      const ws = [];
      let num = 0.2 * usual;
      let den = 0.2;
      for (let t = Math.max(0, s - 2); t <= Math.min(strips - 1, s + 2); t++) {
        xs.push(t - s);
        ys.push(paths[i][t]);
        ws.push((solid[i][t] ? 1 : 0.15) / (1 + 0.6 * Math.abs(t - s)));
        if (solid[i][t]) {
          num += level[i][t] / (1 + Math.abs(t - s));
          den += 1 / (1 + Math.abs(t - s));
        }
      }
      path[s] = polyfit(xs, ys, ws, 1)[0];
      lev[s] = num / den;
    }
    return { y: k.y, v: k.v, level: usual, levels: lev, path, solid: solid[i], votes: k.votes, guess: !!k.guess };
  });
  const along = (arr, x) => {
    const t = clamp(x / sw - 0.5, -0.5, strips - 0.5);
    const i = clamp(Math.floor(t), 0, strips - 2);
    return arr[i] + (t - i) * (arr[i + 1] - arr[i]);
  };
  const real = rules.filter((r) => !r.guess);
  return {
    rules, lined, gap: lined ? gap : 0, vertical, strips, minGap,
    pathAt: (rule, x) => along(rule.path, x),
    levelAt: (rule, x) => along(rule.levels, x),
    level: median(real.map((r) => r.level)),
  };
}

// Carries rules found on a small copy of the page over to a larger one.
export function refineRules(found, D, w, h, ratio) {
  if (!found) return null;
  const W = found.vertical ? h : w;
  const strips = clamp(Math.round(W / 70), found.strips, 80);
  const seeds = found.rules.map((r) => ({ y: r.y * ratio, v: r.v, votes: r.votes, guess: r.guess }));
  return trackRules(D, w, h, found.vertical, seeds, strips, found.gap * ratio, found.lined, found.minGap * ratio, {
    ratio,
    path: (i, x) => found.pathAt(found.rules[i], x / ratio) * ratio,
  });
}

// Erases printed rules but keeps pen strokes that cross or sit on them.
export function eraseRules(D, w, h, found, inkLevel) {
  if (!found) return 0;
  const { rules, pathAt, levelAt, vertical } = found;
  const W = vertical ? h : w;
  const H = vertical ? w : h;
  const idx = vertical ? (x, y) => x * w + y : (x, y) => y * w + x;
  let removed = 0;
  // thickness of the rules, from a few clean places
  const widths = [];
  for (const r of rules) {
    if (r.guess) continue;
    for (let x = 4; x < W; x += Math.max(7, Math.floor(W / 40))) {
      const c = Math.round(pathAt(r, x));
      if (c < 6 || c > H - 7) continue;
      const v = D[idx(x, c)];
      if (v < 0.5 * r.level || v > 2.2 * r.level) continue;
      let n = 1;
      for (let k = 1; k < 6 && D[idx(x, c + k)] > v / 2; k++) n++;
      for (let k = 1; k < 6 && D[idx(x, c - k)] > v / 2; k++) n++;
      if (n < 9) widths.push(n);
    }
  }
  const half = clamp((widths.length ? median(widths) : 2) / 2 + 1.1, 1.6, 5);
  for (const r of rules) {
    for (let x = 0; x < W; x++) {
      const c = pathAt(r, x);
      const level = Math.max(levelAt(r, x), 0.02);
      const keepAbove = level + 0.45 * Math.max(0.05, inkLevel - level);
      const clear = inkLevel > 1.5 * level;
      const y0 = Math.max(0, Math.round(c - half));
      const y1 = Math.min(H - 1, Math.round(c + half));
      if (y1 <= y0) continue;
      const t = clear ? Math.min(keepAbove, 0.6 * inkLevel) : 0.55 * inkLevel;
      let above = 0;
      let below = 0;
      for (let k = 1; k <= 2; k++) {
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          if (y0 - k >= 0 && D[idx(xx, y0 - k)] > t) above = 1;
          if (y1 + k < H && D[idx(xx, y1 + k)] > t) below = 1;
        }
      }
      if (above && below) continue;
      for (let y = y0; y <= y1; y++) {
        const i = idx(x, y);
        const v = D[i];
        const strongInk = clear && v > keepAbove;
        if (strongInk && (above || below || v > level + 0.7 * (inkLevel - level))) continue;
        D[i] = 0;
        removed++;
      }
    }
  }
  return removed;
}

// ---------------------------------------------------------------- the ink

export function noiseLevel(D, valid) {
  // Most of a page is bare paper, so a middle quantile of the darkness map
  // says how grainy the paper looks.
  const s = [];
  const step = Math.max(1, Math.floor(D.length / 60000));
  for (let i = 0; i < D.length; i += step) if (!valid || valid[i]) s.push(D[i]);
  if (s.length < 50) return 0.01;
  return Math.max(0.006, quantile(s, 0.62));
}

// Typical darkness of real pen strokes on this page.
export function inkStrength(D, w, h, noise) {
  const v = [];
  const step = Math.max(1, Math.floor((w * h) / 400000));
  const floor = Math.max(0.1, 5 * noise);
  for (let i = 0; i < w * h; i += step) if (D[i] > floor) v.push(D[i]);
  if (v.length < 40) return 0.4;
  return quantile(v, 0.75);
}

// Ink = darker than half of the local stroke darkness. Using half height
// keeps the measured stroke width the same for a faint and a dark pen.
export function binarize(D, w, h, scale, noise, ink = 0) {
  const r = Math.max(2, Math.round(scale * 0.18));
  const floor = Math.max(0.075, 4.2 * noise, 0.3 * ink);
  const peak = maxFilter(D, w, h, r);
  const num = new Float32Array(w * h);
  const den = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (peak[i] > floor) {
      num[i] = peak[i];
      den[i] = 1;
    }
  }
  const s = Math.max(4, scale * 1.6);
  const a = gaussian(num, w, h, s, s);
  const b = gaussian(den, w, h, s, s);
  const bin = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (D[i] <= floor * 0.8) continue;
    const local = b[i] > 1e-4 ? a[i] / b[i] : 1;
    if (D[i] > Math.max(floor, 0.46 * local)) bin[i] = 1;
  }
  return bin;
}

// Wipes solid patches (shadows, smudges, a finger) that no pen could make.
export function wipeBlobs(bin, w, h, scale) {
  const q = Math.max(7, Math.round(0.62 * scale));
  const sum = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x < w; x++) {
      run += bin[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + run;
    }
  }
  const mark = new Uint8Array(w * h);
  let any = false;
  const need = 0.96 * q * q;
  for (let y = 0; y + q <= h; y += 2) {
    for (let x = 0; x + q <= w; x += 2) {
      const n = sum[(y + q) * (w + 1) + x + q] - sum[y * (w + 1) + x + q] - sum[(y + q) * (w + 1) + x] + sum[y * (w + 1) + x];
      if (n >= need) {
        mark[y * w + x] = 1;
        any = true;
      }
    }
  }
  if (!any) return 0;
  const pad = Math.max(2, Math.round(0.12 * scale));
  let wiped = 0;
  for (let y = 0; y + q <= h; y += 2) {
    for (let x = 0; x + q <= w; x += 2) {
      if (!mark[y * w + x]) continue;
      for (let yy = Math.max(0, y - pad); yy < Math.min(h, y + q + pad); yy++) {
        for (let xx = Math.max(0, x - pad); xx < Math.min(w, x + q + pad); xx++) {
          if (bin[yy * w + xx]) {
            bin[yy * w + xx] = 0;
            wiped++;
          }
        }
      }
    }
  }
  return wiped;
}

// Drop dust, and long straight lines and boxes that are not writing.
export function cleanComponents(bin, w, h, scale, onRule) {
  const { labels, list } = components(bin, w, h);
  const kill = new Uint8Array(list.length + 1);
  const underlines = [];
  const minArea = Math.max(4, (0.075 * scale) ** 2 * 1.6);
  for (const c of list) {
    const edge = c.x0 <= 1 || c.y0 <= 1 || c.x1 >= w - 2 || c.y1 >= h - 2;
    if (c.area < minArea) kill[c.id] = 1;
    else if (onRule && c.h <= Math.max(4, 0.26 * scale) && c.w > 1.3 * c.h && onRule(c)) kill[c.id] = 6;
    else if (edge && (c.h > 3.2 * scale || c.w > 9 * scale)) kill[c.id] = 2;
    else if (c.h > 9 * scale) kill[c.id] = 3;
    else if (c.w > 3.2 * scale && c.h < 0.42 * scale && c.area / c.w < 0.3 * scale) {
      kill[c.id] = 4;
      underlines.push(c);
    } else if (c.w > 6 * scale && c.h > 2.6 * scale && c.area / (c.w * c.h) < 0.055) kill[c.id] = 5;
  }
  // rows of printed dots
  const tiny = list.filter((c) => !kill[c.id] && c.w < 0.34 * scale && c.h < 0.34 * scale).sort((a, b) => a.cx - b.cx);
  if (tiny.length > 20) {
    for (let i = 0; i < tiny.length; i++) {
      let n = 0;
      for (const dir of [-1, 1]) {
        for (let j = i + dir; j >= 0 && j < tiny.length && Math.abs(tiny[j].cx - tiny[i].cx) < 2.6 * scale; j += dir) {
          if (Math.abs(tiny[j].cy - tiny[i].cy) < 0.16 * scale) n++;
        }
      }
      if (n >= 6) kill[tiny[i].id] = 7;
    }
  }
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] && kill[labels[i]]) {
      labels[i] = 0;
      bin[i] = 0;
    }
  }
  return { labels, list: list.filter((c) => !kill[c.id]), underlines };
}
