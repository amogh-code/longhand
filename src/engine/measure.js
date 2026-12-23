// Takes the clean ink and works out every number the rulebook asks for.
// Lengths are in letter heights (1 = height of the small letters) unless a
// name ends in Mm. Angles are in degrees.

import { apply, clamp, distanceSq, holes, mad, mean, median, quantile, robustLine, seeded, std } from './raster.js';
import { assign, findWords, gapThreshold, groupWords, linePieces } from './layout.js';
import { readPiece } from './strokes.js';
import { downstrokes, labelStrokes, peak, slantOf, slantWeight, upstrokes } from './slant.js';

const RAD = Math.PI / 180;

// A few marks caught between two full lines (a dash, a tail, a crossed-out
// letter) are not a line of their own.
function dropScraps(lines) {
  const reach = (l) => l.words.reduce((n, q) => n + q.b - q.a, 0);
  const full = lines.filter((l) => reach(l) > 10 * l.zone.xh);
  if (full.length < 4) return lines;
  const gap = median(full.slice(1).map((l, i) => middle(l) - middle(full[i])));
  return lines.filter((l) => {
    if (reach(l) > 10 * l.zone.xh) return true;
    const x = (l.words[0].a + l.words[l.words.length - 1].b) / 2;
    return full.every((f) => f === l || reach(f) < 3 * reach(l) || Math.abs(f.zone.base(x) - l.zone.base(x)) > 0.62 * gap);
  });
}
function middle(l) {
  return l.zone.base((l.words[0].a + l.words[l.words.length - 1].b) / 2);
}

export function measure(ink, opts = {}) {
  const { w, h, D } = ink;
  let lines = ink.lines;
  const { owner, splits } = assign(ink.comps.labels, ink.comps.list, lines, w, h);
  const pieces = linePieces(owner, w, h, lines.length);

  // ---- pen strokes, line by line
  lines.forEach((line, i) => {
    line.src = i;
    line.pieces = pieces[i].filter((p) => p.area > 2);
    for (const p of line.pieces) {
      p.read = readPiece(p, line, D, w);
      labelStrokes(p.read);
    }
  });
  lines = lines.filter((l) => l.pieces.length);
  const strokes = lines.flatMap((l) => l.pieces.flatMap((p) => p.read.strokes));
  const slant = slantOf(strokes) || { angle: 0, spread: 0, range: 0, n: 0 };
  const tan = Math.tan(clamp(slant.angle, -50, 60) * RAD);

  // ---- words
  const scans = lines.map((l) => findWords(l.pieces, l, w, tan));
  const written = scans.reduce((n, s, i) => n + s.blocks.reduce((k, b) => k + countLetters(b.parts.map((q) => q.p), b.b - b.a, 1, lines[i].zone.xh), 0), 0);
  const threshold = gapThreshold(scans.flatMap((s) => s.gaps), written, lines.length);
  lines.forEach((l, i) => {
    l.words = groupWords(scans[i], l, threshold);
    l.words.forEach((word, k) => {
      word.line = l;
      word.k = k;
      word.pieces = word.blocks.flatMap((b) => b.parts.map((q) => q.p));
      word.dots = word.marks.map((q) => q.p);
    });
    l.words = l.words.filter((q) => q.pieces.length);
  });
  // lines without real writing (a stray dash, a page number's shadow)
  lines = lines.filter((l) => l.words.length && l.words.some((q) => q.b - q.a > 0.5 * l.zone.xh));
  lines = dropScraps(lines);
  lines.forEach((l, i) => (l.i = i));
  const words = lines.flatMap((l) => l.words);
  const xhPx = lines.length ? weightedMid(lines.map((l) => l.zone.xh), lines.map((l) => l.zone.votes)) : ink.xhCoarse * ink.k2;

  const ctx = { ink, lines, words, slant, tan, threshold, xhPx, opts, D, w, h, splits };
  const m = {};
  const items = {}; // things to draw on the page
  scaleOf(ctx, m);
  slantFacts(ctx, m, items);
  sizeFacts(ctx, m, items);
  spaceFacts(ctx, m, items);
  zoneFacts(ctx, m, items);
  ovalFacts(ctx, m, items);
  dotFacts(ctx, m, items);
  barFacts(ctx, m, items);
  joinFacts(ctx, m, items);
  turnFacts(ctx, m, items);
  edgeFacts(ctx, m, items);
  baselineFacts(ctx, m, items);
  marginFacts(ctx, m, items);
  inkFacts(ctx, m, items);
  rhythmFacts(ctx, m);
  m.dotRate = m.letters.value > 60 ? { value: m.dotCount.value / m.letters.value, se: Math.sqrt(m.dotCount.value + 1) / m.letters.value, n: m.letters.value } : none();
  return { m, items, lines, words, ctx };
}

function weightedMid(v, wt) {
  const o = v.map((_, i) => i).sort((a, b) => v[a] - v[b]);
  const total = wt.reduce((a, b) => a + b, 0);
  let run = 0;
  for (const i of o) {
    run += wt[i];
    if (run >= total / 2) return v[i];
  }
  return median(v);
}

// Median with a standard error from resampling whole groups (words), since
// letters inside one word are not independent.
export function robust(groups, stat = median, rounds = 80) {
  const g = groups.filter((x) => x.length);
  const all = g.flat();
  if (!all.length) return { value: NaN, se: Infinity, n: 0 };
  const value = stat(all);
  if (g.length < 3) return { value, se: all.length > 1 ? std(all) / Math.sqrt(all.length) + 0.5 * mad(all) : Infinity, n: all.length };
  const rnd = seeded(all.length * 7919 + g.length);
  const v = [];
  for (let r = 0; r < rounds; r++) {
    const pick = [];
    for (let i = 0; i < g.length; i++) pick.push(...g[Math.floor(rnd() * g.length)]);
    if (pick.length) v.push(stat(pick));
  }
  return { value, se: Math.max(std(v), 1e-6), n: all.length };
}

const share = (flags) => (flags.length ? mean(flags.map((f) => (f ? 1 : 0))) : NaN);

// A share with a cautious error: small samples are pulled towards one half.
export function shareOf(flags) {
  const n = flags.length;
  const k = flags.filter(Boolean).length;
  const p = (k + 1) / (n + 2);
  return { value: n ? k / n : NaN, se: Math.sqrt((p * (1 - p)) / (n + 3)), n };
}

// ------------------------------------------------------------- real size

function scaleOf(ctx, m) {
  const { ink } = ctx;
  const pxPerPage = ink.k2; // working pixels per page-frame pixel
  let mm = null;
  let rel = 0.35;
  let from = 'pen';
  if (ctx.opts.mmPerPixel) {
    mm = ctx.opts.mmPerPixel / pxPerPage;
    rel = 0.01;
    from = 'scan';
  } else if (ink.paper && ink.usable) {
    mm = ink.paper.w / (ink.PW * pxPerPage);
    rel = ink.paper.known ? 0.015 : 0.03;
    from = ink.paper.known ? 'paper' : 'paper-guess';
  } else if (ink.paper && ctx.opts.wholeSheet !== false && ink.paper.known) {
    mm = ink.paper.w / (ink.PW * pxPerPage);
    rel = 0.05;
    from = 'paper';
  } else if (ink.page.across && ink.page.across.lined) {
    // common notebooks: 7.1, 8 and 8.7 mm between lines; squares 5 mm
    const squares = ink.page.down && ink.page.down.lined;
    mm = (squares ? 5 : 7.9) / ink.page.across.gap;
    rel = squares ? 0.06 : 0.085;
    from = 'rules';
  } else if (ink.paper && ctx.opts.wholeSheet) {
    mm = ink.paper.w / (ink.PW * pxPerPage);
    rel = 0.05;
    from = 'paper-guess';
  }
  // pen lines of everyday ballpoints and gel pens are about 0.45 mm wide
  const r = [];
  for (const l of ctx.lines) for (const p of l.pieces) for (const s of p.read.strokes) r.push(2 * s.r - 0.6);
  const nib = r.length ? median(r) : 3;
  if (!mm) mm = 0.45 / Math.max(1, nib);
  ctx.mm = mm;
  m.scale = { value: mm, rel, from };
  ctx.nibPx = nib;
  m.nib = { value: nib / ctx.xhPx, se: 0.02, n: r.length };
  m.nibMm = { value: nib * mm, se: nib * mm * rel, n: r.length };
}

// ------------------------------------------------------------------ slant

function slantFacts(ctx, m, items) {
  const { words, slant } = ctx;
  const per = [];
  items.slant = [];
  for (const word of words) {
    const s = word.pieces.flatMap((p) => p.read.strokes);
    const d = downstrokes(s).filter((q) => Math.abs(q.lean - slant.angle) < 42);
    word.down = d;
    if (!d.length) continue;
    const wt = d.reduce((a, q) => a + slantWeight(q), 0);
    word.lean = d.reduce((a, q) => a + slantWeight(q) * q.lean, 0) / wt;
    word.leanWeight = wt;
    per.push(d.map((q) => ({ lean: q.lean, w: slantWeight(q) })));
    for (const q of d) items.slant.push({ x0: q.xb, y0: q.yb, x1: q.xt, y1: q.yt, lean: q.lean, rise: q.rise });
  }
  const est = robust(per, (v) => peak(v.map((q) => q.lean), v.map((q) => q.w)) ?? slant.angle, 40);
  m.slant = { value: slant.angle, se: Math.max(est.se, 0.5), n: slant.n };
  const all = per.flat();
  const lean = all.map((q) => q.lean);
  // how far single letters stray, middle 80 %
  m.slantRange = lean.length > 8 ? { ...robust(per, (v) => quantile(v.map((q) => q.lean), 0.9) - quantile(v.map((q) => q.lean), 0.1), 40), n: lean.length } : none();
  // drift between whole words is the steadier sign of a changing slant
  const wl = words.filter((q) => q.down && q.down.length >= 3);
  if (wl.length > 5) {
    const v = wl.map((q) => q.lean);
    const inner = median(wl.map((q) => std(q.down.map((s) => s.lean)) / Math.sqrt(q.down.length)));
    m.slantDrift = { value: Math.sqrt(Math.max(0, mad(v) ** 2 - inner ** 2)), se: mad(v) / Math.sqrt(2 * v.length), n: v.length };
  } else m.slantDrift = none();
  const up = words.map((q) => upstrokes(q.pieces.flatMap((p) => p.read.strokes)).map((s) => s.chord));
  const n = up.flat().length;
  m.upSlant = n >= 8 ? { ...robust(up, (v) => peak(v, v.map(() => 1), 8) ?? NaN, 40), n } : none();
  // share of letters in each of Amend & Ruiz's positions
  const pos = [0, 0, 0, 0, 0, 0, 0];
  for (const q of all) pos[slantPosition(q.lean) - 1] += q.w;
  const t = pos.reduce((a, b) => a + b, 0) || 1;
  m.slantPositions = { value: pos.map((v) => v / t), n: all.length };
}

// Amend & Ruiz's chart: one position per 15 degrees.
export function slantPosition(a) {
  if (a >= 0) return a < 7.5 ? 1 : a < 22.5 ? 2 : a < 37.5 ? 3 : 4;
  return a > -7.5 ? 1 : a > -22.5 ? 5 : a > -37.5 ? 6 : 7;
}

const none = () => ({ value: NaN, se: Infinity, n: 0 });

// ------------------------------------------------------------------- size

// Height of the small letters in one word, from the tops near the x-line and
// the feet near the baseline.
function wordHeights(word) {
  const xh = word.line.zone.xh;
  const tops = [];
  const feet = [];
  for (const p of word.pieces) {
    for (const t of p.read.turns) {
      const v = t.height;
      if (t.top && v > 0.5 && v < 1.5) tops.push(v);
      if (!t.top && v > -0.4 && v < 0.4) feet.push(v);
    }
    for (const s of p.read.strokes) {
      if (s.first || s.last) {
        if (s.hi > 0.5 && s.hi < 1.5 && s.rise > 0.4) tops.push(s.hi);
        if (s.lo > -0.4 && s.lo < 0.4 && s.rise > 0.4) feet.push(s.lo);
      }
    }
  }
  return { tops, feet, xh };
}

function sizeFacts(ctx, m) {
  const { words, lines } = ctx;
  const hs = [];
  for (const word of words) {
    const { tops, feet, xh } = wordHeights(word);
    word.tops = tops;
    word.feet = feet;
    if (tops.length >= 2 && feet.length >= 2) {
      word.height = (median(tops) - median(feet)) * xh;
      word.foot = median(feet);
      hs.push(word);
    }
  }
  const per = lines.map((l) => [l.zone.xh]);
  const px = robust(per, median, 60);
  px.value = ctx.xhPx;
  const mm = ctx.mm;
  m.size = { value: px.value, se: px.se, n: words.length };
  m.sizeMm = { value: px.value * mm, se: Math.hypot(px.se * mm, px.value * mm * m.scale.rel), n: words.length };
  if (hs.length > 5) {
    const v = hs.map((q) => q.height);
    const mid = median(v);
    const noise = median(hs.map((q) => Math.hypot(std(q.tops), std(q.feet)) / Math.sqrt(Math.min(q.tops.length, q.feet.length)))) * ctx.xhPx;
    m.sizeVar = { value: Math.sqrt(Math.max(0, mad(v) ** 2 - (0.6 * noise) ** 2)) / mid, se: mad(v) / mid / Math.sqrt(2 * v.length), n: v.length };
  } else m.sizeVar = none();
  // unevenness of letter tops inside words
  const inner = hs.filter((q) => q.tops.length >= 3).map((q) => std(q.tops));
  m.middleVar = inner.length > 4 ? { value: median(inner), se: mad(inner) / Math.sqrt(inner.length), n: inner.length } : none();
  // do words grow or shrink towards their end?
  const trend = hs
    .filter((q) => q.tops.length >= 5 && q.b - q.a > 3 * q.line.zone.xh)
    .map((q) => {
      const pts = [];
      for (const p of q.pieces) for (const t of p.read.turns) if (t.top && t.height > 0.5 && t.height < 1.5) pts.push([(t.x - q.a) / (q.b - q.a), t.height]);
      if (pts.length < 4) return NaN;
      return robustLine(pts.map((p) => p[0]), pts.map((p) => p[1]))[1];
    })
    .filter((v) => Number.isFinite(v));
  m.wordTaper = trend.length > 5 ? { value: median(trend), se: mad(trend) / Math.sqrt(trend.length), n: trend.length } : none();
}

// ---------------------------------------------------------------- spacing

function spaceFacts(ctx, m, items) {
  const { lines, words, threshold } = ctx;
  const gaps = [];
  items.gaps = [];
  for (const l of lines) {
    const mine = [];
    for (let i = 1; i < l.words.length; i++) {
      const a = l.words[i - 1];
      const b = l.words[i];
      const g = (b.a - a.b) / l.zone.xh;
      // a jump of more than eight letter heights is a column or a tab
      if (g > 8) continue;
      mine.push(g);
      items.gaps.push({ x0: a.b, x1: b.a, y: l.zone.base((a.b + b.a) / 2), xh: l.zone.xh, g });
    }
    gaps.push(mine);
  }
  m.wordGap = robust(gaps);
  const g = gaps.flat();
  m.wordGapVar = g.length > 7 ? { value: mad(g) / median(g), se: mad(g) / median(g) / Math.sqrt(2 * g.length), n: g.length } : none();

  // width of letters: distance between neighbouring downstrokes of one letter
  const widths = words.map((q) => {
    const xh = q.line.zone.xh;
    const out = [];
    for (const p of q.pieces) {
      const d = p.read.strokes
        .filter((s) => s.down > -0.25 && s.rise > 0.5 && s.lo < 0.45 && s.hi > 0.6 && Math.abs(s.lean - ctx.slant.angle) < 28)
        .map((s) => ({ x: s.x + (s.y0 || 0), u: s.xb + (s.yb - q.line.zone.base(s.xb)) * ctx.tan }))
        .sort((a, b) => a.u - b.u);
      for (let i = 1; i < d.length; i++) {
        const v = (d[i].u - d[i - 1].u) / xh;
        if (v > 0.28 && v < 2.4) out.push(v);
      }
    }
    q.widths = out;
    return out;
  });
  m.letterWidth = widths.flat().length >= 8 ? robust(widths) : none();
  // clear space between separate letters inside words
  const inner = words.map((q) => {
    const out = [];
    for (let i = 1; i < q.blocks.length; i++) out.push((q.blocks[i].a - q.blocks[i - 1].b) / q.line.zone.xh);
    return out;
  });
  m.letterGap = inner.flat().length >= 6 ? robust(inner) : none();

  // room between lines, measured where both lines have writing
  const pitch = [];
  const tangle = [];
  items.tangles = [];
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1];
    const b = lines[i];
    const lo = Math.max(a.words[0].a, b.words[0].a);
    const hi = Math.min(a.words[a.words.length - 1].b, b.words[b.words.length - 1].b);
    if (hi - lo < 4 * ctx.xhPx) continue;
    const xm = (lo + hi) / 2;
    const p = (b.zone.base(xm) - a.zone.base(xm)) / ctx.xhPx;
    if (p < 0.8 || p > 14) continue;
    pitch.push(p);
    // tails of the upper line that reach into the small letters below
    let hit = 0;
    for (const q of a.pieces) {
      const x = (q.x0 + q.x1) / 2;
      if (x < lo || x > hi) continue;
      if (q.y1 > b.zone.base(x) - 1.05 * b.zone.xh) {
        hit++;
        items.tangles.push({ x, y: q.y1 });
      }
    }
    for (const q of b.pieces) {
      const x = (q.x0 + q.x1) / 2;
      if (x < lo || x > hi) continue;
      if (q.y0 < a.zone.base(x) + 0.02 * a.zone.xh && q.h > 1.2 * b.zone.xh) {
        hit++;
        items.tangles.push({ x, y: q.y0 });
      }
    }
    tangle.push(hit / Math.max(1, Math.min(a.words.length, b.words.length)));
  }
  // skip paragraph breaks when judging the usual distance
  if (pitch.length >= 2) {
    const mid = quantile(pitch, 0.4);
    const near = pitch.filter((p) => p < 1.55 * mid);
    m.linePitch = { value: median(near), se: Math.max(mad(near) / Math.sqrt(near.length), 0.03), n: near.length };
    m.linePitchVar = near.length > 3 ? { value: std(near) / mean(near), se: std(near) / mean(near) / Math.sqrt(2 * near.length), n: near.length } : none();
    m.tangle = { value: mean(tangle), se: std(tangle) / Math.sqrt(tangle.length) + 0.02, n: tangle.length };
  } else {
    m.linePitch = none();
    m.linePitchVar = none();
    m.tangle = none();
  }
}

// ------------------------------------------------- upper and lower zones

function zoneFacts(ctx, m, items) {
  const { words, tan } = ctx;
  const up = [];
  const down = [];
  items.upper = [];
  items.lower = [];
  for (const word of words) {
    const xh = word.line.zone.xh;
    const ups = [];
    const lows = [];
    for (const p of word.pieces) {
      const r = p.read;
      const pts = [];
      const foot = [];
      for (const t of r.turns) (t.top ? pts : foot).push({ x: t.x, y: t.y, v: t.height, angle: t.angle });
      for (const s of r.strokes) {
        if (s.first || s.last) {
          pts.push({ x: s.xt, y: s.yt, v: s.hi, end: true, s });
          foot.push({ x: s.xb, y: s.yb, v: s.lo, end: true, s });
        }
      }
      const pick = (list, test, better) => {
        const out = [];
        for (const q of list.filter(test).sort(better)) {
          const u = q.x + (q.y - word.line.zone.base(q.x)) * tan;
          if (!out.some((o) => Math.abs(o.u - u) < 0.42 * xh)) out.push({ ...q, u, p });
        }
        return out;
      };
      ups.push(...pick(pts, (q) => q.v > 1.38 && q.v < 6, (a, b) => b.v - a.v));
      lows.push(...pick(foot, (q) => q.v < -0.38 && q.v > -6, (a, b) => a.v - b.v));
    }
    // loops and stems
    for (const q of ups) {
      const hole = q.p.read.holes
        .filter((o) => o.top > 1.15 && o.mid > 0.92 && o.h > 0.22 && o.area > 0.03)
        .filter((o) => Math.abs(o.x + (o.y - word.line.zone.base(o.x)) * tan - q.u) < 0.75 * xh)
        .sort((a, b) => b.area - a.area)[0];
      q.loop = hole || null;
      q.height = q.v - 1;
      const stem = q.p.read.strokes.filter((s) => s.hi > 1.3 && s.lo < 0.8 && Math.abs(s.xt - q.x) < 0.6 * xh).sort((a, b) => b.rise - a.rise)[0];
      q.stem = stem || null;
      // a retraced loop shows as a stem clearly thicker than the pen
      q.thick = stem ? stem.r / (ctx.nibR || (ctx.nibR = penRadius(ctx))) : 1;
      items.upper.push({ x: q.x, y: q.y, height: q.height, loop: hole ? { x0: hole.x0, y0: hole.y0, x1: hole.x1, y1: hole.y1 } : null });
    }
    for (const q of lows) {
      const hole = q.p.read.holes
        .filter((o) => o.bottom < -0.2 && o.mid < 0.05 && o.h > 0.22 && o.area > 0.03)
        .filter((o) => Math.abs(o.x - q.x) < 1.1 * xh)
        .sort((a, b) => b.area - a.area)[0];
      q.loop = hole || null;
      q.depth = -q.v;
      // where does the pen go after the lowest point?
      q.exit = lowerExit(q, xh);
      items.lower.push({ x: q.x, y: q.y, depth: q.depth, exit: q.exit, loop: hole ? { x0: hole.x0, y0: hole.y0, x1: hole.x1, y1: hole.y1 } : null });
    }
    word.ups = ups;
    word.lows = lows;
    up.push(ups);
    down.push(lows);
  }
  const letters = estimateLetters(ctx);
  m.letters = { value: letters, se: letters * 0.08, n: words.length };
  const U = up.flat();
  const L = down.flat();
  const typical = (v) => quantile(v, 0.6);
  m.upper = U.length >= 4 ? robust(up.map((g) => g.map((q) => q.height)), typical) : none();
  m.lower = L.length >= 3 ? robust(down.map((g) => g.map((q) => q.depth)), typical) : none();
  m.upperRate = { value: U.length / Math.max(1, letters), n: U.length, se: 0.02 };
  m.lowerRate = { value: L.length / Math.max(1, letters), n: L.length, se: 0.02 };
  m.upperVar = U.length > 7 ? { value: mad(U.map((q) => q.height)) / Math.max(0.3, median(U.map((q) => q.height))), se: 0.08, n: U.length } : none();
  m.lowerVar = L.length > 6 ? { value: mad(L.map((q) => q.depth)) / Math.max(0.3, median(L.map((q) => q.depth))), se: 0.08, n: L.length } : none();
  // share of the whole height each zone takes
  if (m.upper.n && m.lower.n) {
    const t = m.upper.value + 1 + m.lower.value;
    const e = Math.hypot(m.upper.se, m.lower.se) / t;
    m.zoneUpper = { value: m.upper.value / t, se: e, n: U.length };
    m.zoneMiddle = { value: 1 / t, se: e, n: words.length };
    m.zoneLower = { value: m.lower.value / t, se: e, n: L.length };
  } else {
    m.zoneUpper = none();
    m.zoneMiddle = none();
    m.zoneLower = none();
  }
  const tall = U.filter((q) => q.stem && q.height > 0.5);
  m.upperLoop = tall.length >= 4 ? shareOf(tall.map((q) => !!q.loop)) : none();
  const loops = tall.filter((q) => q.loop).map((q) => q.loop.w / Math.max(0.2, q.loop.h));
  m.upperLoopWidth = loops.length >= 3 ? { value: median(loops), se: mad(loops) / Math.sqrt(loops.length) + 0.02, n: loops.length } : none();
  m.upperRetraced = tall.length >= 6 ? shareOf(tall.map((q) => !q.loop && q.thick > 1.42)) : none();
  const deep = L.filter((q) => q.depth > 0.5);
  m.lowerLoop = deep.length >= 3 ? shareOf(deep.map((q) => !!q.loop)) : none();
  const low = deep.filter((q) => q.loop).map((q) => q.loop.w / Math.max(0.2, q.loop.h));
  m.lowerLoopWidth = low.length >= 3 ? { value: median(low), se: mad(low) / Math.sqrt(low.length) + 0.02, n: low.length } : none();
  const open = deep.filter((q) => !q.loop);
  m.lowerLeft = deep.length >= 3 ? shareOf(deep.map((q) => !q.loop && q.exit === 'left')) : none();
  m.lowerRight = deep.length >= 3 ? shareOf(deep.map((q) => q.exit === 'right')) : none();
  m.lowerStick = deep.length >= 3 ? shareOf(open.map((q) => q.exit === 'stick')) : none();
  m.lowerStick.value = deep.length >= 3 ? open.filter((q) => q.exit === 'stick').length / deep.length : NaN;
}

function penRadius(ctx) {
  const r = [];
  for (const l of ctx.lines) for (const p of l.pieces) for (const s of p.read.strokes) r.push(s.r);
  return r.length ? median(r) : 2;
}

function lowerExit(q, xh) {
  // compare the lowest point with the free end that follows it
  const r = q.p.read;
  if (q.loop) return 'loop';
  let best = null;
  for (const e of r.ends) {
    const t = r.traces[e.t].p;
    // the end must belong to a trace that passes the lowest point
    let near = Infinity;
    let at = 0;
    for (let i = 0; i < t.length; i += 2) {
      const d = Math.hypot(t[i].x - q.x, t[i].y - q.y);
      if (d < near) {
        near = d;
        at = i;
      }
    }
    if (near > 0.25 * xh) continue;
    const run = Math.abs(e.i - at);
    if (!best || run < best.run) best = { run, dx: (e.x - q.x) / xh, dy: (q.y - e.y) / xh, e };
  }
  if (!best) return 'stick';
  if (best.dx < -0.3) return 'left';
  if (best.dx > 0.3) return 'right';
  return 'stick';
}

// Number of letters on the page, judged from how often the pen goes up and
// down. The weights were fitted on 61 pages whose text is known; on real
// photos the estimate is typically within 11 %.
export function countLetters(pieces, width, blocks, xh) {
  let strokes = 0;
  for (const p of pieces) for (const s of p.read.strokes) if (s.rise > 0.45 && s.hi > 0.55 && s.lo < 0.6) strokes++;
  return Math.max(0.6, 0.537 * strokes - (0.056 * width) / xh + 0.163 * blocks);
}

export function estimateLetters(ctx) {
  let n = 0;
  for (const q of ctx.words) {
    q.letters = Math.max(1, countLetters(q.pieces, q.b - q.a, q.blocks.length, q.line.zone.xh));
    n += q.letters;
  }
  return n;
}

// ------------------------------------------------------------------ ovals

function ovalFacts(ctx, m, items) {
  items.ovals = [];
  const closed = [];
  const open = [];
  const knots = [];
  const shape = [];
  for (const word of ctx.words) {
    const xh = word.line.zone.xh;
    for (const p of word.pieces) {
      const r = p.read;
      const mids = r.holes.filter((o) => o.mid > 0.18 && o.mid < 0.86 && o.h > 0.3 && o.h < 1.25 && o.w > 0.2 && o.w < 1.5 && o.top < 1.4 && o.bottom > -0.3);
      for (const o of mids) {
        // the eye of an e sits high and is small; an a, o or d fills the band
        const big = o.h > 0.5 && o.bottom < 0.36;
        if (!big) continue;
        closed.push(o);
        shape.push(o.w / o.h);
        const knot = r.holes.some((k) => k !== o && k.area < 0.35 * o.area && k.mid > o.mid && Math.abs(k.x - o.x) < 0.8 * o.w * xh && k.bottom > o.mid - 0.1 && k.top < 1.35);
        knots.push(knot);
        items.ovals.push({ x0: o.x0, y0: o.y0, x1: o.x1, y1: o.y1, open: false, knot });
      }
      for (const o of almostClosed(p, word.line, ctx.w)) {
        open.push(o);
        knots.push(false);
        items.ovals.push({ x0: o.x0, y0: o.y0, x1: o.x1, y1: o.y1, open: true });
      }
    }
  }
  const n = closed.length + open.length;
  m.ovalOpen = n >= 5 ? shareOf(closed.map(() => false).concat(open.map(() => true))) : none();
  m.ovalKnot = n >= 5 ? shareOf(knots) : none();
  m.ovalWidth = shape.length >= 4 ? { value: median(shape), se: mad(shape) / Math.sqrt(shape.length) + 0.01, n: shape.length } : none();
}

// Round letters that nearly close: thicken the ink a little and see whether
// a new enclosed space appears, with its mouth at the top.
function almostClosed(piece, line, w) {
  const xh = line.zone.xh;
  if (piece.h < 0.5 * xh || piece.w < 0.4 * xh) return [];
  const g = Math.max(1, Math.round(0.105 * xh));
  const x0 = piece.x0 - g - 2;
  const y0 = piece.y0 - g - 2;
  const W = piece.w + 2 * g + 4;
  const H = piece.h + 2 * g + 4;
  const free = new Uint8Array(W * H).fill(1);
  for (const p of piece.px) free[(((p / w) | 0) - y0) * W + (p % w) - x0] = 0;
  const d = distanceSq(free, W, H);
  const fat = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (d[i] <= g * g) fat[i] = 1;
  const now = holes(fat, W, H);
  const old = piece.read.holeMap;
  const out = [];
  for (const o of now.list) {
    if (o.area < (0.16 * xh) ** 2) continue;
    // was this space already closed before thickening?
    const px = Math.round(o.cx) + x0;
    const py = Math.round(o.cy) + y0;
    const ox = px - old.x0;
    const oy = py - old.y0;
    if (ox >= 0 && oy >= 0 && ox < old.W && oy < old.H) {
      const lab = old.labels[oy * old.W + ox];
      if (lab && piece.read.holes.some((q) => q.label === lab)) continue;
    }
    const base = line.zone.base(px);
    const full = { x0: o.x0 + x0 - g, x1: o.x1 + x0 + g, y0: o.y0 + y0 - g, y1: o.y1 + y0 + g };
    const top = (base - full.y0) / xh;
    const bottom = (base - full.y1) / xh;
    const hh = (full.y1 - full.y0) / xh;
    const ww = (full.x1 - full.x0) / xh;
    if (bottom > 0.36 || bottom < -0.35 || top > 1.4 || top < 0.62 || hh < 0.5 || ww < 0.34 || ww > 1.5) continue;
    // rays from the middle: which way is the gap?
    let sx = 0;
    let sy = 0;
    let miss = 0;
    for (let a = 0; a < 48; a++) {
      const c = Math.cos((a * Math.PI) / 24);
      const s = Math.sin((a * Math.PI) / 24);
      let hit = false;
      for (let t = 1; t < 1.1 * xh; t++) {
        const x = Math.round(o.cx + c * t);
        const y = Math.round(o.cy + s * t);
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        if (!free[y * W + x]) {
          hit = true;
          break;
        }
      }
      if (!hit) {
        sx += c;
        sy += s;
        miss++;
      }
    }
    if (!miss || miss > 13) continue;
    const up = -sy / Math.hypot(sx, sy);
    if (up > 0.45) out.push({ ...full, gap: miss / 48 });
  }
  return out;
}

// ----------------------------------------------------------------- i-dots

function dotFacts(ctx, m, items) {
  const { tan } = ctx;
  items.dots = [];
  const found = [];
  for (const word of ctx.words) {
    const line = word.line;
    const xh = line.zone.xh;
    const small = word.dots
      .map((p) => {
        const cx = (p.x0 + p.x1) / 2;
        const cy = (p.y0 + p.y1) / 2;
        const base = line.zone.base(cx);
        return { p, cx, cy, w: p.w / xh, h: p.h / xh, low: (base - p.y1) / xh, high: (base - p.y0) / xh };
      })
      .filter((q) => q.low > 0.82 && q.high < 4 && q.h < 0.68 && q.w < 1.05 && (q.w < 0.62 || q.h < 0.42));
    if (!small.length) continue;
    const stems = word.pieces
      .flatMap((p) => p.read.strokes)
      .filter((s) => s.hi > 0.55 && s.hi < 1.42 && s.rise > 0.4 && s.lo < 0.45 && s.down > -0.6)
      .map((s) => ({ s, x: s.xt, y: s.yt }));
    for (const q of small) {
      // quotation marks come in close pairs
      if (small.some((o) => o !== q && Math.abs(o.cx - q.cx) < 0.5 * xh && Math.abs(o.cy - q.cy) < 0.35 * xh)) continue;
      let best = null;
      for (const st of stems) {
        if (st.y < q.cy) continue;
        const dx = (q.cx - (st.x + (st.y - q.cy) * tan)) / xh;
        if (dx < -1.3 || dx > 1.9) continue;
        const cost = Math.abs(dx - 0.12) + (st.s.first || st.s.last ? 0 : 0.12);
        if (!best || cost < best.cost) best = { st, dx, cost };
      }
      if (!best) continue;
      const mask = q.p.read;
      const ring = mask.holes.length > 0;
      const slim = Math.max(q.w, q.h) / Math.max(0.05, Math.min(q.w, q.h));
      const kind = ring ? 'ring' : q.w > 0.3 && slim > 1.75 ? 'dash' : q.h > 0.34 && slim > 1.9 ? 'stroke' : 'dot';
      found.push({ word, x: q.cx, y: q.cy, dx: best.dx, gap: (best.st.y - q.cy) / xh, high: q.low, kind, stem: best.st });
      items.dots.push({ x: q.cx, y: q.cy, sx: best.st.x, sy: best.st.y, dx: best.dx, gap: (best.st.y - q.cy) / xh, kind });
    }
  }
  const by = (f) => group(found, f);
  m.dotCount = { value: found.length, n: found.length, se: Math.sqrt(found.length) * 0.3 + 0.5 };
  if (found.length >= 3) {
    m.dotHeight = robust(by((q) => q.gap));
    m.dotOffset = robust(by((q) => q.dx));
    m.dotSpread = { value: mad(found.map((q) => q.dx)) + mad(found.map((q) => q.gap)), se: 0.12, n: found.length };
    m.dotDash = shareOf(found.map((q) => q.kind === 'dash' || q.kind === 'stroke'));
    m.dotRing = shareOf(found.map((q) => q.kind === 'ring'));
  } else {
    m.dotHeight = none();
    m.dotOffset = none();
    m.dotSpread = none();
    m.dotDash = none();
    m.dotRing = none();
  }
}

function group(list, f) {
  const g = new Map();
  for (const q of list) {
    if (!g.has(q.word)) g.set(q.word, []);
    g.get(q.word).push(f(q));
  }
  return Array.from(g.values());
}

// ----------------------------------------------------------------- t-bars

// Does the stroke start with a hook that opens to the right, as an f does?
function hooked(path, s, xh) {
  const up = path[s.a].y < path[s.b].y ? -1 : 1; // way to walk past the top
  let i = up < 0 ? s.a : s.b;
  const top = path[i];
  let run = 0;
  let far = 0;
  while (i + up >= 0 && i + up < path.length && run < 1.3 * xh) {
    run += Math.hypot(path[i + up].x - path[i].x, path[i + up].y - path[i].y);
    i += up;
    if (path[i].y > top.y + 0.9 * xh) break;
    far = Math.max(far, path[i].x - top.x);
  }
  return far > 0.24 * xh;
}

// Level runs along a trace: candidates for crossing strokes.
function levelRuns(read, xh) {
  if (read.runs) return read.runs;
  const out = [];
  read.traces.forEach((t, id) => {
    const p = t.p;
    let i = 0;
    const flat = (a) => {
      const b = Math.min(p.length - 1, a + 2);
      const q = Math.max(0, a - 2);
      const dx = Math.abs(p[b].x - p[q].x);
      const dy = Math.abs(p[b].y - p[q].y);
      return dy < 0.72 * dx;
    };
    while (i < p.length) {
      if (!flat(i)) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < p.length && flat(j + 1)) j++;
      const len = Math.hypot(p[j].x - p[i].x, p[j].y - p[i].y) / xh;
      if (len > 0.3) {
        const a = p[i].x < p[j].x ? i : j;
        const b = a === i ? j : i;
        let bow = 0;
        const L = Math.hypot(p[b].x - p[a].x, p[b].y - p[a].y) || 1;
        let r = 0;
        let d = 0;
        for (let k = i; k <= j; k++) {
          const v = ((p[k].x - p[a].x) * (p[b].y - p[a].y) - (p[k].y - p[a].y) * (p[b].x - p[a].x)) / L;
          if (Math.abs(v) > Math.abs(bow)) bow = v;
          r += p[k].r;
          d += p[k].d;
        }
        out.push({
          t: id, x0: p[a].x, y0: p[a].y, x1: p[b].x, y1: p[b].y, len,
          slope: (Math.atan2(p[a].y - p[b].y, p[b].x - p[a].x) * 180) / Math.PI,
          bow: bow / xh / Math.max(0.3, len), // + = arched, - = dished
          r: r / (j - i + 1), d: d / (j - i + 1),
          freeA: a === 0 || a === p.length - 1, freeB: b === 0 || b === p.length - 1,
        });
      }
      i = j + 1;
    }
  });
  read.runs = out;
  return out;
}

function barFacts(ctx, m, items) {
  items.bars = [];
  const found = [];
  let bare = 0;
  for (const word of ctx.words) {
    const line = word.line;
    const xh = line.zone.xh;
    const runs = [];
    for (const p of word.pieces.concat(word.dots)) for (const r of levelRuns(p.read, xh)) runs.push({ ...r, p });
    const stems = [];
    for (const p of word.pieces) {
      for (const s of p.read.strokes) {
        if (s.hi < 1.08 || s.hi > 4.5 || s.lo > 0.5 || s.lo < -0.45 || s.rise < 0.78 || s.bend > 0.2) continue;
        if (Math.abs(s.lean - ctx.slant.angle) > 32) continue;
        stems.push({ s, p });
      }
    }
    // a loop gives two strokes; keep one stem per place
    stems.sort((a, b) => b.s.rise - a.s.rise);
    const keep = [];
    for (const q of stems) if (!keep.some((o) => Math.abs(o.s.x - q.s.x) < 0.35 * xh)) keep.push(q);
    for (const { s, p } of keep) {
      const looped = p.read.holes.some((o) => o.mid > 1 && o.h > 0.35 && Math.abs(o.x - s.xt) < 0.6 * xh);
      // where the pen itself passes a given height
      const path = p.read.traces[s.t].p;
      const at = (y) => {
        let x = s.xt;
        let near = Infinity;
        for (let i = s.a; i <= s.b; i++) {
          const d = Math.abs(path[i].y - y);
          if (d < near) {
            near = d;
            x = path[i].x;
          }
        }
        return near > 1.5 * ctx.nibPx ? s.xt + (s.yt - y) * ctx.tan : x;
      };
      let best = null;
      for (const r of runs) {
        const ym = (r.y0 + r.y1) / 2;
        const level = (line.zone.base(s.x) - ym) / xh;
        if (level < 0.62 || level > s.hi + 0.6) continue;
        if (r.len > 4.5 || Math.abs(r.slope) > 36) continue;
        const xs = at(ym);
        const left = (xs - r.x0) / xh;
        const right = (r.x1 - xs) / xh;
        if (left < -0.4 || right < -0.4) continue; // clear miss on one side
        const crosses = left > 0.13 && right > 0.13;
        const afloat = level > s.hi + 0.05;
        const own = r.p === p;
        // on short stems only a clean crossing counts
        if (s.hi < 1.24 && !crosses) continue;
        // arches of h, b, k start on the stem and run right at letter height
        if (!crosses && !afloat && !(right > 0.45 && level > 1.12 && r.freeB && left > -0.12)) continue;
        if (looped && !crosses) continue;
        const cost = Math.abs(left - right) * 0.25 + (crosses ? 0 : 0.8) + (own ? 0 : 0.15) - 0.4 * Math.min(1.5, r.len) + (afloat ? 0.3 : 0) + (r.freeA || r.freeB ? 0 : 0.4);
        if (!best || cost < best.cost) best = { r, level, left, right, cost, afloat };
      }
      if (!best) {
        if (!looped && s.hi > 1.22 && s.hi < 2.4) bare++;
        continue;
      }
      // hooked top running into the bar: an f, not a t
      if (hooked(path, s, xh)) continue;
      const height = (best.level - s.lo) / Math.max(0.5, s.hi - s.lo);
      if (height < 0.36) continue;
      found.push({
        word, height, level: best.level, len: best.r.len, slope: best.r.slope, bow: best.r.bow,
        side: (best.right - best.left) / Math.max(0.3, best.r.len), weight: best.r.r / Math.max(0.5, s.r), dark: best.r.d / Math.max(0.05, s.d),
        rel: best.r.len / Math.max(0.6, s.hi - s.lo),
      });
      items.bars.push({ x0: best.r.x0, y0: best.r.y0, x1: best.r.x1, y1: best.r.y1, sx: s.xt, sy: s.yt, bx: s.xb, by: s.yb, height });
    }
  }
  m.barCount = { value: found.length, n: found.length, se: Math.sqrt(found.length) * 0.4 + 0.5 };
  const by = (f) => group(found, f);
  const keys = ['barHeight', 'barLength', 'barSlope', 'barSide', 'barWeight', 'barBow'];
  if (found.length >= 3) {
    m.barHeight = robust(by((q) => q.height));
    m.barLength = robust(by((q) => q.rel));
    m.barSlope = robust(by((q) => q.slope));
    m.barSide = robust(by((q) => q.side));
    m.barWeight = robust(by((q) => q.weight * Math.sqrt(q.dark)));
    m.barBow = robust(by((q) => q.bow));
    m.barAbove = shareOf(found.map((q) => q.height > 1.02));
    m.barVar = { value: mad(found.map((q) => q.height)), se: 0.03, n: found.length };
  } else {
    for (const k of keys) m[k] = none();
    m.barAbove = none();
    m.barVar = none();
  }
}

// -------------------------------------------------- joined or separate

function joinFacts(ctx, m) {
  const { words } = ctx;
  const rows = words.filter((q) => q.letters >= 2.2);
  const per = rows.map((q) => {
    const pieces = q.pieces.filter((p) => p.w > 0.18 * q.line.zone.xh || p.h > 0.5 * q.line.zone.xh).length;
    q.joined = clamp(1 - (pieces - 1) / Math.max(1, q.letters - 1), 0, 1);
    return [q.joined];
  });
  m.joined = rows.length >= 4 ? robust(per, mean) : none();
  const run = words.flatMap((q) => q.pieces.map((p) => p.w / q.line.zone.xh)).filter((v) => v > 0.3);
  m.runLength = run.length >= 6 ? { value: mean(run), se: std(run) / Math.sqrt(run.length), n: run.length } : none();
}

// ---------------------------------------------- round, pointed, looped-over

function turnFacts(ctx, m, items) {
  const tops = [];
  const feet = [];
  items.turns = [];
  for (const word of ctx.words) {
    const xh = word.line.zone.xh;
    for (const p of word.pieces) {
      const r = p.read;
      for (const t of r.turns) {
        const middle = t.top ? t.height > 0.55 && t.height < 1.32 : t.height > -0.32 && t.height < 0.42;
        if (!middle) continue;
        // turns that belong to a closed round letter say nothing about joins
        const yin = t.y + (t.top ? 0.22 : -0.22) * xh;
        const hx = Math.round(t.x) - r.holeMap.x0;
        const hy = Math.round(yin) - r.holeMap.y0;
        let inside = false;
        if (hx >= 0 && hy >= 0 && hx < r.holeMap.W && hy < r.holeMap.H) {
          const lab = r.holeMap.labels[hy * r.holeMap.W + hx];
          inside = lab > 0 && r.holes.some((q) => q.label === lab);
        }
        if (inside) continue;
        (t.top ? tops : feet).push({ word, a: t.angle });
        items.turns.push({ x: t.x, y: t.y, top: t.top, angle: t.angle });
      }
    }
  }
  const round = (q) => clamp((q.a - 62) / 56, 0, 1);
  m.topRound = tops.length >= 8 ? { ...robust(group(tops, round), mean), n: tops.length } : none();
  m.footRound = feet.length >= 8 ? { ...robust(group(feet, round), mean), n: feet.length } : none();
  m.needle = tops.length >= 8 ? shareOf(tops.map((q) => q.a < 34)) : none();
  if (m.topRound.n && m.footRound.n) {
    m.roundness = { value: (m.topRound.value + m.footRound.value) / 2, se: Math.hypot(m.topRound.se, m.footRound.se) / 2, n: tops.length + feet.length };
    m.garland = { value: m.footRound.value - m.topRound.value, se: Math.hypot(m.topRound.se, m.footRound.se), n: tops.length + feet.length };
  } else {
    m.roundness = none();
    m.garland = none();
  }
  // thread: words that flatten out so the pen hardly rises any more
  const flat = ctx.words
    .filter((q) => q.b - q.a > 2.6 * q.line.zone.xh)
    .map((q) => {
      const xh = q.line.zone.xh;
      const s = q.pieces.flatMap((p) => p.read.strokes);
      const tail = s.filter((k) => k.x > q.b - 1.6 * xh && k.x < q.b + xh);
      if (!tail.length) return false;
      return Math.max(...tail.map((k) => k.rise)) < 0.42;
    });
  m.thread = flat.length >= 6 ? shareOf(flat) : none();
}

// ------------------------------------------- first and last strokes of words

function edgeFacts(ctx, m, items) {
  const lead = [];
  const tail = [];
  items.leads = [];
  items.tails = [];
  for (const word of ctx.words) {
    const line = word.line;
    const xh = line.zone.xh;
    if (word.b - word.a < 1.2 * xh || word.letters < 2) continue;
    const ends = [];
    for (const p of word.pieces) for (const e of p.read.ends) ends.push({ ...e, p, h: (line.zone.base(e.x) - e.y) / xh });
    const downs = word.pieces.flatMap((p) => p.read.strokes).filter((s) => s.rise > 0.5 && s.down > -0.3 && s.hi > 0.6 && s.lo < 0.5);
    if (!downs.length || !ends.length) continue;
    const firstX = Math.min(...downs.map((s) => Math.min(s.xt, s.xb)));
    const last = downs.reduce((a, s) => (Math.max(s.xb, s.xt) > Math.max(a.xb, a.xt) ? s : a));
    const lastX = Math.max(last.xb, last.xt);
    const e0 = ends.reduce((a, e) => (e.x < a.x ? e : a));
    const e1 = ends.reduce((a, e) => (e.x > a.x ? e : a));
    const inLen = (firstX - e0.x) / xh;
    const has = inLen > 0.3 && e0.h < 0.62;
    lead.push(has);
    if (has) items.leads.push({ x: e0.x, y: e0.y, len: inLen });
    const outLen = Math.max(0, (e1.x - lastX) / xh);
    tail.push({ len: outLen, end: e1.h, word });
    items.tails.push({ x0: lastX, x: e1.x, y: e1.y, len: outLen });
  }
  m.lead = lead.length >= 5 ? shareOf(lead) : none();
  if (tail.length >= 5) {
    m.tail = robust(group(tail, (q) => q.len));
    const long = tail.filter((q) => q.len > 0.3);
    m.tailUp = long.length >= 4 ? shareOf(long.map((q) => q.end > 0.62)) : none();
    m.tailDown = shareOf(tail.map((q) => q.end < -0.3));
  } else {
    m.tail = none();
    m.tailUp = none();
    m.tailDown = none();
  }
}

// --------------------------------------------------------------- baselines

function baselineFacts(ctx, m, items) {
  const { ink, lines } = ctx;
  items.baselines = [];
  const slopes = [];
  const bows = [];
  const wob = [];
  const jumps = [];
  for (const l of lines) {
    const ws = l.words.filter((q) => q.foot !== undefined);
    const a = l.words[0].a;
    const b = l.words[l.words.length - 1].b;
    const span = (b - a) / l.zone.xh;
    items.baselines.push({ x0: a, x1: b, y0: l.zone.base(a), y1: l.zone.base(b), ym: l.zone.base((a + b) / 2) });
    if (span < 7) continue;
    // slope from the ends of the fitted baseline, in the page's own frame
    const p0 = apply(ink.levelToPage, a, l.zone.base(a));
    const p1 = apply(ink.levelToPage, b, l.zone.base(b));
    let ref = 0;
    if (ink.page.across && ink.page.across.lined) ref = ruleSlope(ink.page.across, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
    l.slope = (Math.atan2(p0[1] - p1[1], p1[0] - p0[0]) * 180) / Math.PI - ref;
    slopes.push({ v: l.slope, w: Math.min(span, 40) });
    if (span > 14) bows.push({ v: ((l.zone.base(a) + l.zone.base(b)) / 2 - l.zone.base((a + b) / 2)) / l.zone.xh, w: span });
    if (ws.length > 2) {
      const off = ws.map((q) => q.foot);
      wob.push(...off.map((v) => v - median(off)));
      for (let i = 1; i < ws.length; i++) jumps.push(ws[i].foot - ws[i - 1].foot);
    }
  }
  const ruled = !!(ink.page.across && ink.page.across.lined);
  ctx.ruled = ruled;
  // how sure are we which way is level?
  const trust = ruled ? 0.35 : ink.usable ? 0.3 : ctx.opts.wholeSheet ? 0.8 : 2.2;
  if (slopes.length) {
    const v = slopes.map((s) => s.v);
    m.lineSlope = { value: weightedMid(v, slopes.map((s) => s.w)), se: Math.hypot(trust, slopes.length > 2 ? mad(v) / Math.sqrt(slopes.length) : 0.8), n: slopes.length, ruled };
    m.lineSlopeVar = slopes.length > 3 ? { value: std(v), se: std(v) / Math.sqrt(2 * v.length), n: v.length } : none();
  } else {
    m.lineSlope = none();
    m.lineSlopeVar = none();
  }
  // + = middle of the line higher than its ends (arched)
  m.lineBow = bows.length > 1 ? { value: weightedMid(bows.map((q) => q.v), bows.map((q) => q.w)), se: mad(bows.map((q) => q.v)) / Math.sqrt(bows.length) + 0.03, n: bows.length } : none();
  m.wobble = wob.length > 8 ? { value: std(wob), se: std(wob) / Math.sqrt(2 * wob.length), n: wob.length } : none();
  m.wordStep = jumps.length > 8 ? { value: median(jumps), se: mad(jumps) / Math.sqrt(jumps.length), n: jumps.length } : none();
}

function ruleSlope(f, x, y) {
  let best = null;
  for (const r of f.rules) {
    const d = Math.abs(f.pathAt(r, x) - y);
    if (!best || d < best.d) best = { d, r };
  }
  if (!best) return 0;
  const k = Math.max(20, f.gap);
  return (Math.atan2(f.pathAt(best.r, x - k) - f.pathAt(best.r, x + k), 2 * k) * 180) / Math.PI;
}

// ----------------------------------------------------------------- margins

function marginFacts(ctx, m, items) {
  const { ink, lines } = ctx;
  const names = ['marginLeft', 'marginRight', 'marginTop', 'marginBottom', 'marginLeftDrift', 'marginLeftVar', 'marginRightVar'];
  for (const k of names) m[k] = none();
  const see = ctx.opts.wholeSheet || ink.usable;
  items.margins = null;
  const rows = lines.map((l) => {
    const a = l.words[0].a;
    const b = l.words[l.words.length - 1].b;
    const p = apply(ink.levelToPage, a, l.zone.base(a));
    const q = apply(ink.levelToPage, b, l.zone.base(b));
    return { l: p[0], r: q[0], y: (p[1] + q[1]) / 2, l0: p, r0: q };
  });
  if (!rows.length) return;
  const W = ink.pageW;
  const H = ink.pageH;
  const left = quantile(rows.map((r) => r.l), 0.5);
  const wide = rows.filter((r) => r.l < left + 0.12 * W);
  const L = robustLine(wide.map((r) => r.y / H), wide.map((r) => r.l / W));
  // full lines only: the last line of a paragraph says nothing about the
  // right margin
  const reach = quantile(rows.map((r) => r.r), 0.85);
  const fullRows = rows.filter((r) => r.r > reach - 0.16 * W);
  items.margins = { left: wide.map((r) => r.l0), right: fullRows.map((r) => r.r0) };
  if (wide.length >= 4) {
    const res = wide.map((r) => r.l / W - L[0] - (L[1] * r.y) / H);
    const top = Math.min(...wide.map((r) => r.y));
    const bot = Math.max(...wide.map((r) => r.y));
    m.marginLeftVar = { value: mad(res) * (W / ctx.xhPx), se: 0.1, n: wide.length };
    if (bot - top > 0.18 * H) m.marginLeftDrift = { value: L[1] * ((bot - top) / H), se: Math.max(0.006, (1.2 * mad(res)) / Math.sqrt(wide.length)), n: wide.length };
  }
  if (fullRows.length >= 4) m.marginRightVar = { value: std(fullRows.map((r) => r.r)) / ctx.xhPx, se: 0.3, n: fullRows.length };
  if (!see) return;
  const e = ink.usable ? 0.012 : 0.03;
  m.marginLeft = { value: median(wide.map((r) => r.l)) / W, se: e, n: wide.length };
  m.marginRight = { value: 1 - median(fullRows.map((r) => r.r)) / W, se: e, n: fullRows.length };
  const first = lines[0];
  const lastLine = lines[lines.length - 1];
  const t = apply(ink.levelToPage, (first.x0 + first.x1) / 2, first.zone.base((first.x0 + first.x1) / 2) - 1.6 * first.zone.xh);
  const b = apply(ink.levelToPage, (lastLine.x0 + lastLine.x1) / 2, lastLine.zone.base((lastLine.x0 + lastLine.x1) / 2));
  m.marginTop = { value: t[1] / H, se: e, n: 1 };
  m.marginBottom = { value: 1 - b[1] / H, se: e, n: 1 };
}

// -------------------------------------------------------- ink and pressure

function inkFacts(ctx, m) {
  const dark = [];
  const thick = [];
  const per = [];
  for (const q of ctx.words) {
    const mine = [];
    for (const p of q.pieces) {
      for (const s of p.read.strokes) {
        if (s.rise < 0.35) continue;
        mine.push(s.d);
        dark.push(s.d);
        thick.push(s.r);
      }
    }
    if (mine.length) per.push(mine);
  }
  m.darkness = dark.length > 10 ? robust(per) : none();
  const wordly = per.filter((v) => v.length > 2).map((v) => median(v));
  m.darkVar = wordly.length > 6 ? { value: mad(wordly) / median(wordly), se: 0.02, n: wordly.length } : none();
  // shading: how much the line swells and thins
  m.shading = thick.length > 20 ? { value: (quantile(thick, 0.85) - quantile(thick, 0.15)) / median(thick), se: 0.03, n: thick.length } : none();
  const down = [];
  const up = [];
  for (const q of ctx.words) for (const p of q.pieces) for (const s of p.read.strokes) if (s.rise > 0.5) (s.down > 0.2 ? down : s.down < -0.2 ? up : []).push(s.r * Math.sqrt(s.d));
  m.stress = down.length > 10 && up.length > 10 ? { value: median(down) / median(up), se: 0.03, n: down.length + up.length } : none();
}

// ------------------------------------------------------- evenness, summary

function rhythmFacts(ctx, m) {
  // how much varies, each part measured against what is usual
  m.lineCount = { value: ctx.lines.length, n: ctx.lines.length, se: 0 };
  m.wordCount = { value: ctx.words.length, n: ctx.words.length, se: 0 };
  // capitals only? then letter-shape rules do not apply
  const tall = ctx.words.filter((q) => q.ups && q.ups.length).length / Math.max(1, ctx.words.length);
  const low = ctx.words.filter((q) => q.lows && q.lows.length).length / Math.max(1, ctx.words.length);
  m.capitals = { value: clamp(1 - (tall + low) / 0.45, 0, 1), se: 0.1, n: ctx.words.length };
}

export { share };
