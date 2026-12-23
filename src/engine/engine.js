// The measuring engine: photo in, numbers out. No learning, no network, no
// randomness that is not seeded.

import { apply, clamp, homography, matInv, matMul, median, prefilter, quantile, shrinkRGBA, warpRGB } from './raster.js';
import { binarize, cleanComponents, eraseRules, findPage, findRules, flatten, inkStrength, matchPaper, noiseLevel, refineRules, trueAspect, wipeBlobs } from './page.js';
import { roughScale, writingAngle } from './lines.js';
import { assign, findLines, findWords, gapThreshold, groupWords, linePieces } from './layout.js';

export const FINE_XH = 30; // working height of the small letters, in pixels

function rotation(deg, cx, cy) {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, -s, cx - c * cx + s * cy, s, c, cy - s * cx - c * cy, 0, 0, 1];
}

// One pass over the page at a given size. `toSource` maps page-frame pixels
// at this size to source pixels.
function inkPass(src, toSource, w, h, scaleHint, inside, before, ratio) {
  const warped = warpRGB(src, toSource, w, h);
  if (inside) maskOutside(warped.valid, w, h, inside);
  const block = clamp(Math.round(scaleHint ? scaleHint * 1.7 : Math.max(w, h) / 36), 18, 160);
  const D = flatten(warped.data, warped.valid, w, h, block);
  const noise = noiseLevel(D, warped.valid);
  const ink = inkStrength(D, w, h, noise);
  const gapHint = scaleHint ? scaleHint * 1.5 : Math.max(w, h) / 60;
  const across = before ? refineRules(before.across, D, w, h, ratio) : findRules(D, w, h, false, gapHint);
  const down = before ? refineRules(before.down, D, w, h, ratio) : findRules(D, w, h, true, gapHint);
  const removed = eraseRules(D, w, h, across, ink) + eraseRules(D, w, h, down, ink);
  const inkAfter = removed ? inkStrength(D, w, h, noise) : ink;
  return { D, noise, ink: Math.max(inkAfter, 0.12), across, down, removed, warped };
}

// Blanks everything outside the sheet (desk, hands, the next page).
function maskOutside(valid, w, h, poly) {
  for (let y = 0; y < h; y++) {
    let lo = -Infinity;
    let hi = Infinity;
    for (let i = 0; i < 4; i++) {
      const [x0, y0] = poly[i];
      const [x1, y1] = poly[(i + 1) % 4];
      // inside is to the right of every clockwise side: a*x + b >= 0
      const a = -(y1 - y0);
      const b = (x1 - x0) * (y + 0.5 - y0) + (y1 - y0) * x0;
      if (Math.abs(a) < 1e-9) {
        if (b < 0) hi = -Infinity;
      } else if (a > 0) lo = Math.max(lo, -b / a);
      else hi = Math.min(hi, -b / a);
    }
    for (let x = 0; x < w; x++) if (x + 0.5 < lo || x + 0.5 > hi) valid[y * w + x] = 0;
  }
}

// Tests whether a flat scrap of ink lies along a printed rule.
function ruleTest(p) {
  const f = p.across;
  if (!f) return null;
  return (c) => {
    const x = (c.x0 + c.x1) / 2;
    const y = (c.y0 + c.y1) / 2;
    for (const r of f.rules) if (Math.abs(f.pathAt(r, x) - y) < Math.max(4, 0.09 * (f.gap || 40))) return true;
    return false;
  };
}

export function prepare(rgba, W, H, opts = {}) {
  const outline = opts.outline || findPage(rgba, W, H);
  return outline;
}

// options: outline {quad, sides, found}, wholeSheet (bool), paper {w,h} mm,
// debug (bool)
export function measureInk(rgba, W, H, opts = {}) {
  const outline = opts.outline || findPage(rgba, W, H);
  const real = outline.sides.filter(Boolean).length;
  // straighten only when enough true edges of the sheet are visible
  const usable = outline.found && (real >= 3 || opts.trustOutline);
  const quad = usable
    ? outline.quad
    : [
        [0, 0],
        [W, 0],
        [W, H],
        [0, H],
      ];
  let aspect = usable ? trueAspect(quad, W, H) : W / H;
  let paper = null;
  if (opts.paper) {
    const { w, h } = opts.paper;
    const r = aspect > 1 ? Math.max(w, h) / Math.min(w, h) : Math.min(w, h) / Math.max(w, h);
    if (usable) aspect = r;
    paper = aspect > 1 ? { w: Math.max(w, h), h: Math.min(w, h), known: true } : { w: Math.min(w, h), h: Math.max(w, h), known: true };
  } else if (usable || opts.wholeSheet) {
    const m = matchPaper(aspect);
    if (m) {
      if (usable) aspect = m.aspect;
      paper = m.turned ? { w: m.paper.h, h: m.paper.w, name: m.paper.name } : { w: m.paper.w, h: m.paper.h, name: m.paper.name };
    }
  }
  const area = usable ? Math.abs(quad.reduce((s, p, i) => s + p[0] * quad[(i + 1) % 4][1] - quad[(i + 1) % 4][0] * p[1], 0)) / 2 : W * H;
  // page frame in "natural" pixels: same area as the sheet in the photo
  const PH = Math.sqrt(area / aspect);
  const PW = PH * aspect;
  const corners = [
    [0, 0],
    [PW, 0],
    [PW, PH],
    [0, PH],
  ];
  const pageToSource = usable ? homography(corners, quad) : [1, 0, 0, 0, 1, 0, 0, 0, 1];

  // sheet outline in page frame, pulled in a little to skip edge shadows
  const inside = (k) => {
    if (!outline.found) return null;
    const pts = usable ? corners : outline.quad;
    const cx = pts.reduce((v, p) => v + p[0], 0) / 4;
    const cy = pts.reduce((v, p) => v + p[1], 0) / 4;
    const s = outline.sides;
    return pts.map(([x, y], i) => {
      const sides = [s[(i + 3) % 4], s[i]]; // the two sides meeting here
      const f = sides[0] || sides[1] ? 0.985 : 1;
      return [(cx + (x - cx) * f) * k, (cy + (y - cy) * f) * k];
    });
  };

  // ---- coarse look: how big and how tilted is the writing?
  const k1 = Math.min(1, 1500 / Math.max(PW, PH));
  const w1 = Math.max(16, Math.round(PW * k1));
  const h1 = Math.max(16, Math.round(PH * k1));
  const src1 = prefilter(rgba, W, H, 1 / k1);
  const m1 = matMul(pageToSource, [1 / k1, 0, 0, 0, 1 / k1, 0, 0, 0, 1]);
  const p1 = inkPass(src1, m1, w1, h1, 0, inside(k1));
  const flat1 = ruleTest(p1);
  let bin1 = binarize(p1.D, w1, h1, 16, p1.noise, p1.ink);
  let c1 = cleanComponents(bin1, w1, h1, 16, flat1);
  let s1 = roughScale(c1.list);
  bin1 = binarize(p1.D, w1, h1, s1, p1.noise, p1.ink);
  wipeBlobs(bin1, w1, h1, s1);
  c1 = cleanComponents(bin1, w1, h1, s1, flat1);
  s1 = roughScale(c1.list);
  const tilt = writingAngle(c1.labels, w1, h1, s1);
  // letter height at coarse size, from lines found after removing the tilt
  let xh1 = estimateHeight(c1, w1, h1, s1, tilt.angle);
  if (!xh1) xh1 = s1 * 0.7;

  // ---- fine pass, straight from the photo, at a fixed letter height
  let k2 = (FINE_XH / xh1) * k1;
  const maxPixels = opts.maxPixels || 13e6;
  k2 = Math.min(k2, 2.2, Math.sqrt(maxPixels / (PW * PH)));
  const w2 = Math.max(16, Math.round(PW * k2));
  const h2 = Math.max(16, Math.round(PH * k2));
  const src2 = prefilter(rgba, W, H, Math.max(1, 1 / k2));
  const m2 = matMul(pageToSource, [1 / k2, 0, 0, 0, 1 / k2, 0, 0, 0, 1]);
  const xh2 = (xh1 / k1) * k2;
  const p2 = inkPass(src2, m2, w2, h2, xh2, inside(k2), p1, k2 / k1);
  // turn the darkness map so the writing runs level
  const rot = rotation(-tilt.angle, w2 / 2, h2 / 2); // levelled -> page frame
  const { D, W: wl, H: hl, M } = turn(p2.D, w2, h2, rot);
  let bin = binarize(D, wl, hl, xh2 * 1.5, p2.noise, p2.ink);
  wipeBlobs(bin, wl, hl, xh2 * 1.3);
  const flat2 = ruleTest(p2);
  let comps = cleanComponents(bin, wl, hl, xh2 * 1.25, flat2 && ((c) => {
    const [x, y] = apply(M, (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2);
    return flat2({ x0: x, x1: x, y0: y, y1: y });
  }));
  let lines = findLines(bin, comps.labels, comps.list, wl, hl, xh2 * 1.45);
  return {
    outline, usable, paper, aspect, PW, PH, pageToSource, k1, k2,
    tilt: tilt.angle, xhCoarse: xh1 / k1, coarse: { ...p1, w: w1, h: h1, s: s1, tilt, bin: bin1, comps: c1 },
    page: p2, w: wl, h: hl, D, bin, comps, lines, levelToPage: M, pageW: w2, pageH: h2, noise: p2.noise, ink: p2.ink,
  };
}

// Rotates a map around the page centre, growing the canvas to fit.
function turn(D, w, h, rot) {
  const c = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ].map(([x, y]) => apply(matInv(rot), x, y));
  const x0 = Math.min(...c.map((p) => p[0]));
  const y0 = Math.min(...c.map((p) => p[1]));
  const x1 = Math.max(...c.map((p) => p[0]));
  const y1 = Math.max(...c.map((p) => p[1]));
  const W = Math.ceil(x1 - x0);
  const H = Math.ceil(y1 - y0);
  const M = matMul(rot, [1, 0, x0, 0, 1, y0, 0, 0, 1]);
  if (Math.abs(rot[1]) < 1e-4) return { D, W: w, H: h, M: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    let u = M[1] * (y + 0.5) + M[2] + M[0] * 0.5 - 0.5;
    let v = M[4] * (y + 0.5) + M[5] + M[3] * 0.5 - 0.5;
    for (let x = 0; x < W; x++, u += M[0], v += M[3]) {
      if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) continue;
      const a = u | 0;
      const b = v | 0;
      const fx = u - a;
      const fy = v - b;
      const p = b * w + a;
      out[y * W + x] = (D[p] * (1 - fx) + D[p + 1] * fx) * (1 - fy) + (D[p + w] * (1 - fx) + D[p + w + 1] * fx) * fy;
    }
  }
  return { D: out, W, H, M };
}

function estimateHeight(c, w, h, s, angle) {
  // level the coarse ink by moving columns: good enough for an estimate
  const t = Math.tan((angle * Math.PI) / 180);
  const pad = Math.ceil(Math.abs(t) * w) + 2;
  const H = h + pad;
  const labels = new Int32Array(w * H);
  const bin = new Uint8Array(w * H);
  const off = t > 0 ? 0 : pad;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const id = c.labels[y * w + x];
      if (!id) continue;
      const yy = Math.round(y + x * t + off);
      if (yy < 0 || yy >= H) continue;
      labels[yy * w + x] = id;
      bin[yy * w + x] = 1;
    }
  }
  const lines = findLines(bin, labels, c.list, w, H, s);
  if (!lines.length) return 0;
  const v = lines.map((l) => l.zone.xh);
  const wt = lines.map((l) => l.zone.votes * l.zone.share);
  const o = v.map((_, i) => i).sort((a, b) => v[a] - v[b]);
  const total = wt.reduce((a, b) => a + b, 0);
  let run = 0;
  for (const i of o) {
    run += wt[i];
    if (run >= total / 2) return v[i];
  }
  return median(v);
}

export { assign, findWords, gapThreshold, groupWords, linePieces, quantile, shrinkRGBA };
