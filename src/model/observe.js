// Turns raw measurements into observations the rulebook may use: each with a
// value, an honest error and a quality. Things the photo cannot show are
// left out rather than guessed.

// Error found on pages whose true answers are known (68 % of errors fall
// inside), used as a floor under every estimate.
const FLOOR = {
  slant: 2, sizeMm: 0.15, lineSlope: 0.35, linePitch: 0.17, upper: 0.1, lower: 0.13, upperLoop: 0.05, lowerLoop: 0.04, ovalOpen: 0.13,
  dotHeight: 0.09, dotOffset: 0.03, barHeight: 0.045, barLength: 0.12, sizeVar: 0.045, wobble: 0.035, lineBow: 0.06, slantDrift: 1.2, wordGap: 0.12,
  marginLeft: 0.008, marginRight: 0.01, marginLeftDrift: 0.006,
};

export function sampleCheck(m, ink, lines) {
  const words = m.wordCount.value;
  const notes = [];
  let level = 'good';
  if (words < 12 || !lines.length) return { level: 'none', notes: ['few'] };
  if (words < 40) {
    level = 'thin';
    notes.push('short');
  }
  if (ink.k2 >= 2.1) notes.push('small-photo');
  if (m.capitals.value > 0.75) notes.push('capitals');
  if (ink.page.across && ink.page.across.lined) notes.push('lined');
  if (!ink.usable) notes.push('no-edges');
  return { level, notes };
}

export function observe(m, ink, norms, extra = {}) {
  const obs = {};
  const words = m.wordCount.value;
  const amount = Math.min(1, Math.sqrt(words / 90));
  const lined = !!(ink.page.across && ink.page.across.lined);
  const blurred = ink.k2 > 1.6 ? 0.8 : 1;
  for (const [k, v] of Object.entries(m)) {
    if (typeof v.value !== 'number' || !Number.isFinite(v.value) || !norms[k]) continue;
    // the same hand changes a little from page to page; a claim about the
    // writer has to survive that as well
    const sd = Math.hypot(Math.max(Number.isFinite(v.se) ? v.se : 0, FLOOR[k] || 0), 0.6 * (norms[k].same || 0));
    obs[k] = { value: v.value, sd, n: v.n, quality: amount * blurred };
  }
  const drop = (...ks) => ks.forEach((k) => delete obs[k]);
  const dim = (f, ...ks) => ks.forEach((k) => obs[k] && (obs[k].quality *= f));
  if (lined) {
    drop('linePitch', 'linePitchVar');
    dim(0.6, 'lineSlope', 'wobble', 'tangle', 'lineBow', 'lineSlopeVar');
  } else if (!ink.usable) dim(0.35, 'lineSlope');
  const from = m.scale.from;
  dim(from === 'pen' ? 0.35 : from === 'rules' ? 0.75 : from === 'paper-guess' ? 0.85 : 1, 'sizeMm', 'nibMm');
  if (m.capitals.value > 0.6) {
    // block capitals have no upper or lower zone and no joins to judge
    drop('upper', 'lower', 'upperLoop', 'upperLoopWidth', 'upperRetraced', 'lowerLoop', 'lowerLoopWidth', 'lowerStick', 'lowerLeft', 'lowerRight', 'zoneMiddle', 'barHeight', 'barAbove', 'barLength', 'topRound', 'footRound', 'garland', 'needle');
  }
  // too few examples of a letter: leave it out
  for (const [k, n] of Object.entries({ barHeight: 4, barLength: 4, barSlope: 4, barSide: 4, barWeight: 4, barBow: 5, barAbove: 5, barVar: 6, dotHeight: 4, dotOffset: 4, dotDash: 5, dotRing: 4, lowerLoop: 4, lowerStick: 4, ovalOpen: 6, ovalKnot: 6, lineBow: 3 })) {
    if (obs[k] && obs[k].n < n) delete obs[k];
  }
  if (extra.ridges !== undefined && extra.ridges !== null) obs.ridges = { value: extra.ridges, sd: 0.05, n: 40, quality: 1 };
  if (extra.sign) for (const [k, v] of Object.entries(extra.sign)) obs[k] = { value: v, sd: { signSize: 0.08, signLine: 0.1, signLean: 4 }[k], n: 12, quality: 0.8 };
  return obs;
}
