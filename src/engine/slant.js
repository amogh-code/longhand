// Lean of the writing. Amend & Ruiz measure the downstroke, Baggett measures
// the upstroke; the engine keeps both, because connected writing leans
// further on the way up than on the way down.

import { clamp, mad, quantile } from './raster.js';

// Marks strokes as down or up. On paper there is no clock, but neighbouring
// strokes of one trace alternate, and the pen has to travel to the right on
// its way up, so the steeper partner is the downstroke.
export function labelStrokes(read) {
  const byTrace = new Map();
  for (const s of read.strokes) {
    s.down = 0;
    if (!byTrace.has(s.t)) byTrace.set(s.t, []);
    byTrace.get(s.t).push(s);
  }
  for (const list of byTrace.values()) {
    list.sort((a, b) => a.a - b.a);
    for (let i = 0; i + 1 < list.length; i++) {
      const p = list[i];
      const q = list[i + 1];
      if (q.a !== p.b) continue;
      const d = p.lean - q.lean;
      if (Math.abs(d) < 6) continue;
      const v = clamp(Math.abs(d) / 20, 0.3, 1);
      if (d < 0) {
        p.down += v;
        q.down -= v;
      } else {
        p.down -= v;
        q.down += v;
      }
    }
  }
}

const usable = (s) => s.rise >= 0.52 && s.bend < 0.17 && Math.abs(s.lean) < 64 && s.hi < 4 && s.hi > 0.45 && s.lo < 1.5;

// Weighted centre of the main peak of a set of angles.
export function peak(angles, weights, width = 6) {
  if (!angles.length) return null;
  let best = 0;
  let bv = -1;
  for (let c = -60; c <= 66; c += 0.5) {
    let v = 0;
    for (let i = 0; i < angles.length; i++) {
      const u = (angles[i] - c) / width;
      if (u > -3 && u < 3) v += weights[i] * Math.exp(-0.5 * u * u);
    }
    if (v > bv) {
      bv = v;
      best = c;
    }
  }
  // settle on the mean of what lies close to the peak
  let c = best;
  for (let it = 0; it < 6; it++) {
    let n = 0;
    let m = 0;
    for (let i = 0; i < angles.length; i++) {
      const u = (angles[i] - c) / (1.9 * width);
      if (Math.abs(u) >= 1) continue;
      const w = weights[i] * (1 - u * u) ** 2;
      n += w * angles[i];
      m += w;
    }
    if (!m) break;
    c = n / m;
  }
  return c;
}

export function downstrokes(strokes) {
  return strokes.filter((s) => usable(s) && s.down > -0.25);
}

export function upstrokes(strokes) {
  return strokes.filter((s) => usable(s) && s.down < -0.25 && s.lo > -0.4 && s.lo < 0.4 && s.hi > 0.65);
}

const weight = (s) => Math.min(s.rise, 2.4) * (1 - s.bend / 0.17) ** 0.5 * (s.down > 0.25 ? 1 : 0.8);

export function slantOf(strokes) {
  const d = downstrokes(strokes);
  if (d.length < 3) return null;
  const a = d.map((s) => s.lean);
  const w = d.map(weight);
  const angle = peak(a, w);
  // spread of single letters around the peak, long tails trimmed
  const near = a.filter((v) => Math.abs(v - angle) < 40);
  const spread = near.length > 5 ? (quantile(near, 0.9) - quantile(near, 0.1)) / 2.563 : mad(near);
  return { angle, spread, n: d.length, range: near.length > 5 ? quantile(near, 0.9) - quantile(near, 0.1) : 0 };
}

export { weight as slantWeight };
