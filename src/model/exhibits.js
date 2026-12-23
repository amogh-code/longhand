// Picks the places on the page that show a measurement best, so every claim
// can point at the writer's own ink. Boxes are in level-page pixels.

const pad = (b, x, y = x) => ({ ...b, x0: b.x0 - x, x1: b.x1 + x, y0: b.y0 - y, y1: b.y1 + y });

function wordBox(w) {
  let y0 = Infinity;
  let y1 = -Infinity;
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const p of w.pieces) {
    if (p.y0 < y0) y0 = p.y0;
    if (p.y1 > y1) y1 = p.y1;
    if (p.x0 < x0) x0 = p.x0;
    if (p.x1 > x1) x1 = p.x1;
  }
  return { x0, y0, x1, y1 };
}

// spread the picks over the page
function choose(list, score, n = 4, far = 60) {
  const out = [];
  for (const q of list.slice().sort((a, b) => score(b) - score(a))) {
    if (out.length >= n) break;
    if (out.every((o) => Math.hypot(o.cx - q.cx, o.cy - q.cy) > far)) out.push(q);
  }
  return out;
}

export function exhibits(words, items, m, xh) {
  const box = words.map((w) => {
    const b = wordBox(w);
    return { ...b, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, w };
  });
  const near = (v, t, s) => Math.exp(-(((v - t) / s) ** 2));
  const goodWidth = (q) => near((q.x1 - q.x0) / xh, 4.5, 2.5);
  const out = {};
  const put = (keys, list, px = 0.35, py = 0.3) => {
    if (!list.length) return;
    for (const k of keys.split(' ')) out[k] = list.map((q) => { const b = pad(q, px * xh, py * xh); return [b.x0, b.y0, b.x1, b.y1].map(Math.round); });
  };
  const lean = (q) => (q.w.down ? Math.min(6, q.w.down.length) / 6 : 0) * goodWidth(q);
  const S = m.slant.value;
  put('slant upSlant', choose(box.filter((q) => q.w.lean !== undefined), (q) => lean(q) * near(q.w.lean, S, 9)));
  const withLean = box.filter((q) => q.w.lean !== undefined && q.w.down.length >= 3).sort((a, b) => a.w.lean - b.w.lean);
  if (withLean.length > 3) put('slantDrift', [withLean[1], withLean[withLean.length - 2]]);
  const high = box.filter((q) => q.w.height).sort((a, b) => a.w.height - b.w.height);
  if (high.length > 3) {
    const mid = high.slice(Math.floor(high.length * 0.35), Math.ceil(high.length * 0.65));
    put('sizeMm sizeVarEven letterWidth roundness topRound footRound garland zoneMiddle joined letterGap thread', choose(mid, goodWidth));
    put('sizeVar', [high[1], high[high.length - 2]]);
  }
  const byJoin = box.filter((q) => q.w.joined !== undefined);
  if (byJoin.length > 3) put('joined', choose(byJoin, (q) => goodWidth(q) * near(q.w.joined, m.joined.value, 0.25)));
  const at = (q, w, h) => ({ x0: q.x - w * xh, x1: q.x + w * xh, y0: q.y - h[0] * xh, y1: q.y + h[1] * xh, cx: q.x, cy: q.y });
  const G = items.gaps.map((g) => ({ x0: g.x0 - 1.6 * xh, x1: g.x1 + 1.6 * xh, y0: g.y - 1.6 * xh, y1: g.y + 0.5 * xh, cx: (g.x0 + g.x1) / 2, cy: g.y, g: g.g }));
  put('wordGap', choose(G, (q) => near(q.g, m.wordGap.value, 0.5)), 0, 0);
  if (G.length > 3) {
    const s = G.slice().sort((a, b) => a.g - b.g);
    put('wordGapVar', [s[Math.floor(s.length * 0.1)], s[Math.floor(s.length * 0.9)]], 0, 0);
  }
  const U = items.upper;
  const L = items.lower;
  const upBox = (q) => at(q, 0.9, [0.3, q.height + 1.3]);
  const lowBox = (q) => at(q, 1.1, [q.depth + 1.3, 0.35]);
  put('upper upperRetraced', choose(U.map((q) => ({ ...upBox(q), q })), (q) => near(q.q.height, m.upper.value, 0.3)), 0, 0);
  const share = (v) => (v && v.value > 0.4);
  put('upperLoop upperLoopWidth', choose(U.filter((q) => !!q.loop === (share(m.upperLoop) || U.filter((z) => z.loop).length > 2 && m.upperLoop.value > 0.15)).map((q) => ({ ...upBox(q), q })), (q) => q.q.height), 0, 0);
  put('lower', choose(L.map((q) => ({ ...lowBox(q), q })), (q) => near(q.q.depth, m.lower.value, 0.3)), 0, 0);
  put('lowerLoop lowerLoopWidth', choose(L.filter((q) => q.loop).map((q) => ({ ...lowBox(q), q })), (q) => q.q.depth), 0, 0);
  put('lowerStick', choose(L.filter((q) => q.exit === 'stick').map((q) => ({ ...lowBox(q), q })), (q) => q.q.depth), 0, 0);
  put('lowerLeft', choose(L.filter((q) => q.exit === 'left').map((q) => ({ ...lowBox(q), q })), (q) => q.q.depth), 0, 0);
  put('lowerRight', choose(L.filter((q) => q.exit === 'right').map((q) => ({ ...lowBox(q), q })), (q) => q.q.depth), 0, 0);
  const O = items.ovals.map((q) => ({ ...q, cx: (q.x0 + q.x1) / 2, cy: (q.y0 + q.y1) / 2 }));
  put('ovalOpen', choose(O.filter((q) => q.open === m.ovalOpen.value > 0.12), (q) => (q.gap || 0) + near((q.x1 - q.x0) / xh, 0.9, 0.4)), 0.45, 0.45);
  put('ovalShut', choose(O.filter((q) => !q.open), (q) => near((q.x1 - q.x0) / xh, 0.9, 0.4)), 0.45, 0.45);
  put('ovalWidth', choose(O.filter((q) => !q.open), (q) => q.x1 - q.x0), 0.45, 0.45);
  put('ovalKnot', choose(O.filter((q) => q.knot), () => 1), 0.45, 0.45);
  const D = items.dots.map((q) => ({ x0: Math.min(q.x, q.sx) - 0.9 * xh, x1: Math.max(q.x, q.sx) + 0.9 * xh, y0: q.y - 0.4 * xh, y1: q.sy + 1.3 * xh, cx: q.x, cy: q.y, q }));
  put('dotHeight dotRate', choose(D, (q) => near(q.q.gap, m.dotHeight.value, 0.25)), 0, 0);
  put('dotOffset', choose(D, (q) => near(q.q.dx, m.dotOffset.value, 0.15)), 0, 0);
  put('dotDash', choose(D.filter((q) => q.q.kind !== 'dot'), () => 1), 0, 0);
  put('dotRing', choose(D.filter((q) => q.q.kind === 'ring'), () => 1), 0, 0);
  const T = items.bars.map((q) => ({ x0: Math.min(q.x0, q.bx, q.sx) - 0.5 * xh, x1: Math.max(q.x1, q.bx, q.sx) + 0.5 * xh, y0: Math.min(q.sy, q.y0, q.y1) - 0.35 * xh, y1: q.by + 0.35 * xh, cx: q.sx, cy: q.sy, q }));
  const len = (q) => Math.hypot(q.q.x1 - q.q.x0, q.q.y1 - q.q.y0);
  put('barHeight barWeight barSide barSlope barBow', choose(T, (q) => near(q.q.height, m.barHeight.value, 0.12)), 0, 0);
  put('barLength', choose(T, len), 0, 0);
  put('barAbove', choose(T.filter((q) => q.q.height > 1), (q) => q.q.height), 0, 0);
  if (T.length > 3) {
    const s = T.slice().sort((a, b) => a.q.height - b.q.height);
    put('barVar', [s[0], s[s.length - 1]], 0, 0);
  }
  put('tail tailUp tailDown', choose(items.tails.map((q) => ({ x0: q.x0 - 2.2 * xh, x1: q.x + 0.5 * xh, y0: q.y - 1.6 * xh, y1: q.y + 1.2 * xh, cx: q.x, cy: q.y, q })), (q) => near(q.q.len, Math.max(0.3, m.tail.value), 0.3)), 0, 0);
  put('lead', choose(items.leads.map((q) => ({ x0: q.x - 0.5 * xh, x1: q.x + 2.6 * xh, y0: q.y - 1.7 * xh, y1: q.y + 0.6 * xh, cx: q.x, cy: q.y, q })), (q) => q.q.len), 0, 0);
  put('tangle', choose(items.tangles.map((q) => ({ x0: q.x - 1.8 * xh, x1: q.x + 1.8 * xh, y0: q.y - 1.6 * xh, y1: q.y + 1.6 * xh, cx: q.x, cy: q.y })), () => 1), 0, 0);
  put('nib darkness shading', choose(box, goodWidth));
  return out;
}
