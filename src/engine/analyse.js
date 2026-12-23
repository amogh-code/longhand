// Photo in, reading out: runs the measuring engine, the observation step and
// the decision model, and packs what the page needs to draw.

import { apply, matInv, matMul, median } from './raster.js';
import { measureInk } from './engine.js';
import { measure } from './measure.js';
import { observe, sampleCheck } from '../model/observe.js';
import { exhibits } from '../model/exhibits.js';

const r1 = (v) => Math.round(v * 10) / 10;

export function analyse({ rgba, W, H, opts = {} }, norms, step = () => {}) {
  step('sheet');
  const ink = measureInk(rgba, W, H, opts);
  if (!ink.lines.length) return { empty: true, outline: ink.outline };
  step('strokes');
  const r = measure(ink, opts);
  if (!r.lines.length) return { empty: true, outline: ink.outline };
  step('weigh');
  const { m, items, lines, words, ctx } = r;
  const obs = observe(m, ink, norms);
  const check = sampleCheck(m, ink, lines);
  const { w, h, D, bin } = ink;

  // the ink alone, as an opacity map, with printed rules and shadows gone
  const alpha = new Uint8Array(w * h);
  const full = Math.max(0.16, 0.72 * ink.ink);
  const low = 0.35 * Math.max(ink.noise * 3, 0.05);
  const keep = near(bin, w, h, 2);
  for (let i = 0; i < alpha.length; i++) {
    if (!keep[i]) continue;
    const v = (D[i] - low) / (full - low);
    alpha[i] = v <= 0 ? 0 : v >= 1 ? 255 : 255 * v;
  }
  const toSource = matMul(ink.pageToSource, matMul([1 / ink.k2, 0, 0, 0, 1 / ink.k2, 0, 0, 0, 1], ink.levelToPage));
  const back = matInv(toSource);
  const sheet = (ink.outline.found ? ink.outline.quad : [[0, 0], [W, 0], [W, H], [0, H]]).map(([x, y]) => apply(back, x, y).map(r1));
  const slim = {};
  for (const [k, v] of Object.entries(m)) slim[k] = { value: v.value, se: v.se, n: v.n, ...(v.from ? { from: v.from, rel: v.rel } : {}) };
  const strokes = items.slant.map((s) => [s.x0, s.y0, s.x1, s.y1, s.lean].map(r1));
  return {
    w, h, alpha, tint: inkColour(rgba, W, H, toSource, bin, w, h), sheet, toSource, outline: ink.outline, usable: ink.usable, xh: ctx.xhPx, tilt: ink.tilt,
    m: slim, obs, check,
    lines: lines.map((l) => ({ x0: r1(l.words[0].a), x1: r1(l.words[l.words.length - 1].b), xh: r1(l.zone.xh), y: Array.from({ length: 9 }, (_, i) => r1(l.zone.base(l.words[0].a + ((l.words[l.words.length - 1].b - l.words[0].a) * i) / 8))) })),
    words: words.map((q) => wordShape(q)),
    items: { slant: strokes, upper: items.upper, lower: items.lower, ovals: items.ovals, dots: items.dots, bars: items.bars, gaps: items.gaps, tails: items.tails, leads: items.leads, margins: items.margins && { left: items.margins.left, right: items.margins.right }, tangles: items.tangles },
    exhibits: exhibits(words, items, m, ctx.xhPx),
    levelBack: matInv(ink.levelToPage),
    page: { w: ink.pageW, h: ink.pageH, lined: !!(ink.page.across && ink.page.across.lined) },
  };
}

function wordShape(q) {
  let y0 = Infinity;
  let y1 = -Infinity;
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const p of q.pieces.concat(q.dots)) {
    if (p.y0 < y0) y0 = p.y0;
    if (p.y1 > y1) y1 = p.y1;
    if (p.x0 < x0) x0 = p.x0;
    if (p.x1 > x1) x1 = p.x1;
  }
  const mid = (q.a + q.b) / 2;
  return { x0, y0, x1, y1, a: r1(q.a), b: r1(q.b), base: r1(q.line.zone.base(mid)), xh: r1(q.line.zone.xh), line: q.line.i, height: q.height ? r1(q.height) : null, lean: q.lean === undefined ? null : r1(q.lean), n: q.down ? q.down.length : 0 };
}

// pixels within r of ink, so soft stroke edges are kept
function near(bin, w, h, r) {
  const a = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -99;
    for (let x = 0; x < w; x++) {
      if (bin[y * w + x]) last = x;
      if (x - last <= r) a[y * w + x] = 1;
    }
    last = w + 99;
    for (let x = w - 1; x >= 0; x--) {
      if (bin[y * w + x]) last = x;
      if (last - x <= r) a[y * w + x] = 1;
    }
  }
  const b = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let last = -99;
    for (let y = 0; y < h; y++) {
      if (a[y * w + x]) last = y;
      if (y - last <= r) b[y * w + x] = 1;
    }
    last = h + 99;
    for (let y = h - 1; y >= 0; y--) {
      if (a[y * w + x]) last = y;
      if (last - y <= r) b[y * w + x] = 1;
    }
  }
  return b;
}

function inkColour(rgba, W, H, M, bin, w, h) {
  const c = [[], [], []];
  const step = Math.max(1, Math.floor((w * h) / 400000));
  for (let i = 0; i < bin.length; i += step) {
    if (!bin[i]) continue;
    const [x, y] = apply(M, i % w, (i / w) | 0).map(Math.round);
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const p = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) c[k].push(rgba[p + k]);
  }
  if (c[0].length < 20) return [20, 24, 40];
  // darker half of the ink pixels, then pushed to a clean pen colour
  const lum = c[0].map((v, i) => v + c[1][i] + c[2][i]);
  const cut = median(lum);
  const mid = c.map((v) => median(v.filter((_, i) => lum[i] <= cut)));
  const max = Math.max(...mid, 1);
  const k = Math.min(1, 105 / max);
  const avg = (mid[0] + mid[1] + mid[2]) / 3;
  return mid.map((v) => Math.round(Math.min(150, Math.max(0, (avg + (v - avg) * 1.7) * k))));
}

// Compares a marked signature with the rest of the text.
export function readSignature(words, box, xh, underlines = []) {
  const inside = words.filter((q) => (q.x0 + q.x1) / 2 > box.x0 && (q.x0 + q.x1) / 2 < box.x1 && (q.y0 + q.y1) / 2 > box.y0 && (q.y0 + q.y1) / 2 < box.y1);
  if (!inside.length) return null;
  const rest = words.filter((q) => !inside.includes(q));
  const tall = (list) => median(list.map((q) => q.y1 - q.y0));
  const size = tall(inside) / Math.max(1, tall(rest.filter((q) => q.x1 - q.x0 > 1.5 * xh)));
  const lean = (list) => {
    const v = list.filter((q) => q.lean !== null);
    const n = v.reduce((a, q) => a + q.n, 0);
    return n ? v.reduce((a, q) => a + q.n * q.lean, 0) / n : null;
  };
  const a = lean(inside);
  const b = lean(rest);
  const line = underlines.some((u) => u.x1 > box.x0 && u.x0 < box.x1 && u.y0 > box.y0 && u.y0 < box.y1 + xh);
  return { signSize: size, signLine: line ? 1 : 0, ...(a !== null && b !== null ? { signLean: a - b } : {}) };
}
