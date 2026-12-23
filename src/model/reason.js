// The decision model. Takes measurements with their uncertainty, applies the
// rulebook, and weighs the evidence for and against every trait.

import { FAMILIES, RULES, SIGNS, TRAITS } from './rulebook.js';
import { seeded } from '../engine/raster.js';

// ---------------------------------------------------------------- helpers

// Normal distribution function.
export function phi(x) {
  const t = 1 / (1 + 0.3275911 * (Math.abs(x) / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp((-x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

export function makeNorms(raw) {
  const n = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'zero') {
      n.zero = v;
      continue;
    }
    const q = v.q;
    const last = q.length - 1;
    n[k] = {
      ...v,
      at: (p) => {
        const x = p * last;
        const i = Math.min(last - 1, Math.floor(x));
        return q[i] + (x - i) * (q[i + 1] - q[i]);
      },
      rank: (x) => {
        if (x <= q[0]) return 0;
        if (x >= q[last]) return 1;
        let i = 0;
        while (q[i + 1] < x) i++;
        let j = i;
        while (j + 1 < last && q[j + 1] === q[i + 1]) j++;
        const f = q[i + 1] > q[i] ? (x - q[i]) / (q[i + 1] - q[i]) : 0.5;
        return (i + f + (j - i) / 2) / last;
      },
      spread: Math.max(1e-6, (q[Math.round(last * 0.84)] - q[Math.round(last * 0.16)]) / 2),
    };
  }
  return n;
}

const limit = (v, norm) => (v && typeof v === 'object' ? norm && norm.at(v.p) : v);

// How present is a sign, from 0 to 1, averaged over what the true value
// could be? Measurement error and page-to-page change of the same writer
// both blur the answer.
export function presence(sign, obs, norms) {
  const o = obs[sign.m];
  if (!o || !Number.isFinite(o.value)) return null;
  const norm = norms[sign.m];
  const lo = sign.min === undefined ? null : limit(sign.min, norm);
  const hi = sign.max === undefined ? null : limit(sign.max, norm);
  if ((sign.min !== undefined && !Number.isFinite(lo)) || (sign.max !== undefined && !Number.isFinite(hi))) return null;
  const soft = sign.soft ?? 0.22 * (norm ? norm.spread : 1);
  const s = Math.hypot(soft, o.sd ?? o.se ?? 0) || 1e-6;
  let v = 1;
  if (lo !== null) v = phi((o.value - lo) / s);
  if (hi !== null) v -= lo !== null ? phi((o.value - hi) / s) : phi((o.value - hi) / s);
  return Math.max(0, Math.min(1, v));
}

// How far we trust one measurement: how well two pages by the same person
// agree on it, how much of it the page contains, and hard limits (pressure
// can be seen, never felt).
function trust(sign, obs, norms) {
  const o = obs[sign.m];
  const rel = norms[sign.m] && norms[sign.m].rel !== undefined ? norms[sign.m].rel : 0.85;
  const n = o.n === undefined ? 1 : Math.min(1, Math.sqrt((o.n + 1) / 12));
  return Math.min(sign.max_w ?? 1, (0.35 + 0.65 * Math.max(0, rel)) * (o.quality ?? 1) * Math.max(0.35, n));
}

// ------------------------------------------------------------- weighing up

const SHARE = [1, 0.5, 0.25, 0.12]; // later signs of one family add less

export function weigh(parts) {
  // parts: [{family, side, c}] -> totals for both sides
  const by = {};
  for (const q of parts) (by[`${q.family}|${q.side}`] ||= []).push(q);
  let pro = 0;
  let con = 0;
  for (const list of Object.values(by)) {
    list.sort((a, b) => b.c - a.c);
    list.forEach((q, i) => {
      q.counted = q.c * (SHARE[i] ?? 0.06);
      if (q.side > 0) pro += q.counted;
      else con += q.counted;
    });
  }
  return { pro, con };
}

const CALM = 1.6; // evidence that stands for "nothing special"

// Like any balance this one is zeroed first: the rules as a whole lean a
// little to one side on ordinary pages, and that much is taken off.
export const place = ({ pro, con }, zero = 0) => (pro - con - zero) / (pro + con + Math.abs(zero) + CALM);

function collect(obs, norms, skip) {
  const has = {};
  const sure = {};
  for (const [id, s] of Object.entries(SIGNS)) {
    has[id] = presence(s, obs, norms);
    if (has[id] !== null) sure[id] = trust(s, obs, norms);
  }
  const out = Object.fromEntries(TRAITS.map((t) => [t.id, []]));
  RULES.forEach((r, k) => {
    let a = 1;
    let q = 1;
    for (const id of r.when) {
      if (has[id] === null || has[id] === undefined) return;
      a = Math.min(a, has[id]);
      q = Math.min(q, sure[id]);
    }
    const family = SIGNS[r.when[0]].family;
    if (skip === family || a < 0.04) return;
    const books = new Set(r.src.map((s) => s[0])).size;
    for (const [trait, w] of Object.entries(r.says)) {
      const c = a * q * Math.abs(w) * (1 + 0.2 * (books - 1));
      if (c > 0.03) out[trait].push({ rule: k, family, side: Math.sign(w), c, presence: a, trust: q, weight: Math.abs(w) });
    }
  });
  return { out, has };
}

// Mixes a normal sample from two uniform ones.
const gauss = (rnd) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

export function reason(obs, norms, { draws = 240, deep = true } = {}) {
  const zero = (id) => (norms.zero ? norms.zero[id] || 0 : 0);
  const { out, has } = collect(obs, norms);
  const traits = TRAITS.map((t) => {
    const parts = out[t.id];
    const sum = weigh(parts);
    const total = sum.pro + sum.con;
    const families = new Set(parts.filter((q) => q.counted > 0.25).map((q) => q.family));
    const winning = new Set(parts.filter((q) => q.counted > 0.25 && q.side === Math.sign(place(sum, zero(t.id)))).map((q) => q.family));
    const conflict = total ? (2 * Math.min(sum.pro, sum.con)) / total : 0;
    return { ...t, parts: parts.sort((a, b) => b.counted - a.counted), ...sum, zero: zero(t.id), total, at: place(sum, zero(t.id)), conflict, families: families.size, winning: winning.size };
  });
  if (deep) {
    // measure the page again in thought: shake every number by its error and
    // see how often each trait still falls on the same side
    const rnd = seeded(20260 + Math.round(1000 * (obs.slant?.value || 0)));
    const keep = traits.map(() => []);
    const noisy = {};
    const slim = {};
    for (const [k, v] of Object.entries(obs)) slim[k] = { ...v, sd: 0 };
    for (let d = 0; d < draws; d++) {
      for (const [k, v] of Object.entries(obs)) noisy[k] = Number.isFinite(v.value) ? { ...slim[k], value: v.value + (v.sd ?? v.se ?? 0) * gauss(rnd) } : v;
      const r = collect(noisy, norms).out;
      traits.forEach((t, i) => keep[i].push(place(weigh(r[t.id]), t.zero)));
    }
    traits.forEach((t, i) => {
      const v = keep[i].sort((a, b) => a - b);
      t.lowest = v[Math.floor(0.05 * v.length)];
      t.highest = v[Math.floor(0.95 * v.length)];
      const same = v.filter((x) => Math.sign(x) === Math.sign(t.at)).length / v.length;
      t.stable = t.at === 0 ? 0 : same;
    });
    // take one family of evidence away at a time
    const without = {};
    for (const f of Object.keys(FAMILIES)) if (traits.some((t) => t.parts.some((q) => q.family === f))) without[f] = collect(obs, norms, f).out;
    for (const t of traits) {
      t.leans = Object.entries(without)
        .map(([f, r]) => ({ family: f, at: place(weigh(r[t.id]), t.zero) }))
        .map((q) => ({ ...q, shift: t.at - q.at, flips: Math.sign(q.at) !== Math.sign(t.at) || Math.abs(q.at) < 0.08 }))
        .filter((q) => Math.abs(q.shift) > 0.02)
        .sort((a, b) => Math.abs(b.shift) - Math.abs(a.shift));
    }
  }
  for (const t of traits) t.verdict = verdict(t);
  return { traits, signs: has };
}

// settled: several kinds of evidence agree and re-measuring would not change
// it. leaning: a direction, not a conclusion. open: the page does not say.
function verdict(t) {
  const size = Math.abs(t.at);
  const stable = t.stable ?? 1;
  if (size >= 0.25 && t.winning >= 2 && stable >= 0.88 && t.conflict < 0.8) return 'settled';
  if (size >= 0.13 && stable >= 0.7 && t.total > 0.7) return 'leaning';
  return 'open';
}

// The nearest change in one measurement that would tip a trait to the other
// side, searched over what real pages show.
export function tipping(trait, obs, norms) {
  const t = trait.parts.filter((q) => q.side === Math.sign(trait.at)).slice(0, 4);
  let best = null;
  const seen = new Set();
  for (const q of t) {
    const m = SIGNS[RULES[q.rule].when[0]].m;
    if (seen.has(m) || !norms[m]) continue;
    seen.add(m);
    const now = obs[m].value;
    const from = norms[m].rank(now);
    for (let k = 0; k <= 40; k++) {
      const v = norms[m].at(k / 40);
      const r = collect({ ...obs, [m]: { ...obs[m], value: v } }, norms).out;
      const at = place(weigh(r[trait.id]), trait.zero);
      if (Math.sign(at) !== Math.sign(trait.at)) {
        const move = Math.abs(k / 40 - from);
        if (!best || move < best.move) best = { m, from: now, to: v, move, at };
      }
    }
  }
  return best;
}

// Which extra piece of information would settle most? For every question we
// could still ask, add up how much weight the rules behind it could bring to
// traits that are still open.
export function worthAsking(result, obs, norms, asks) {
  return asks
    .map((a) => {
      let gain = 0;
      const helps = new Set();
      for (const m of a.measures) {
        const o = obs[m];
        const known = o && Number.isFinite(o.value) ? Math.min(1, Math.sqrt((o.n ?? 12) / 14)) * (o.quality ?? 1) : 0;
        if (known > 0.95) continue;
        const top = {};
        for (const r of RULES) {
          if (SIGNS[r.when[0]].m !== m) continue;
          for (const [t, w] of Object.entries(r.says)) top[t] = Math.max(top[t] || 0, Math.abs(w));
        }
        for (const [t, w] of Object.entries(top)) {
          const trait = result.traits.find((q) => q.id === t);
          const need = trait.verdict === 'settled' ? 0.15 : trait.verdict === 'leaning' ? 0.6 : 1;
          gain += (1 - known) * w * need;
          if (w >= 1 && need > 0.5) helps.add(trait.id);
        }
      }
      return { ...a, gain, helps: [...helps] };
    })
    .filter((a) => a.gain > 0.6)
    .sort((a, b) => b.gain - a.gain);
}

// Everything the report needs to say why: the rules that fired, strongest
// first, with their signs.
export function because(trait) {
  return trait.parts.map((q) => ({ ...q, ...RULES[q.rule], signs: RULES[q.rule].when.map((id) => ({ id, ...SIGNS[id] })) }));
}
