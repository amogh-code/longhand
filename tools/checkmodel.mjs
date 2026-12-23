// How the decision model behaves on real pages: how often it takes a side,
// and whether two pages by the same writer get the same reading.
//   node tools/checkmodel.mjs <runs folder> <writer folder>
import fs from 'node:fs';
import path from 'node:path';
import { makeNorms, reason } from '../src/model/reason.js';
import { observe } from '../src/model/observe.js';

const [, , runs, writers] = process.argv;
const norms = makeNorms(JSON.parse(fs.readFileSync(new URL('../src/model/norms.json', import.meta.url))));
const read = (t) => fs.readdirSync(runs).filter((f) => t.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(path.join(runs, f)))).filter((r) => r.m && r.m.wordCount.value >= 15);
const go = (r, scan) => {
  const m = {};
  for (const [k, v] of Object.entries(r.m)) m[k] = { ...v, value: v.value === null ? NaN : v.value, se: v.se === null ? Infinity : v.se };
  m.scale = { ...m.scale, from: r.from };
  const o = observe(m, { k2: 1, usable: r.usable, page: {} }, norms);
  if (scan) for (const k of ['linePitch', 'linePitchVar', 'tangle', 'lineSlope', 'lineSlopeVar', 'marginLeft', 'marginLeftVar', 'marginLeftDrift', 'marginRight', 'marginTop', 'lineBow', 'wobble']) delete o[k];
  return reason(o, norms, { draws: 80 }).traits;
};
const photos = read(/^g[nt]\d\.json$/).map((r) => go(r));
const by = new Map();
for (const r of read(/^iam\d\.json$/)) {
  const id = JSON.parse(fs.readFileSync(path.join(writers, r.file.replace('.jpg', '.json')))).writer;
  if (!by.has(id)) by.set(id, []);
  by.get(id).push(go(r, true));
}
const two = [...by.values()].filter((v) => v.length > 1);
const pct = (a, b) => `${Math.round((100 * a) / Math.max(1, b))}%`.padStart(5);
console.log('trait'.padEnd(34), 'low  open  high  settled | same writer: corr  same side when settled');
let S = 0;
let ok = 0;
let all = 0;
photos[0].forEach((t, i) => {
  const v = photos.map((p) => p[i]);
  const x = two.map((p) => p[0][i].at);
  const y = two.map((p) => p[1][i].at);
  const mx = x.reduce((a, b) => a + b, 0) / x.length;
  const my = y.reduce((a, b) => a + b, 0) / y.length;
  let xy = 0;
  let xx = 0;
  let yy = 0;
  x.forEach((q, k) => { xy += (q - mx) * (y[k] - my); xx += (q - mx) ** 2; yy += (y[k] - my) ** 2; });
  const s = two.filter((p) => p[0][i].verdict === 'settled');
  const same = s.filter((p) => Math.sign(p[1][i].at) === Math.sign(p[0][i].at));
  ok += same.length;
  all += s.length;
  S += v.filter((q) => q.verdict === 'settled').length;
  console.log(`${t.low} / ${t.high}`.padEnd(34), pct(v.filter((q) => q.verdict !== 'open' && q.at < 0).length, v.length), pct(v.filter((q) => q.verdict === 'open').length, v.length), pct(v.filter((q) => q.verdict !== 'open' && q.at > 0).length, v.length), pct(v.filter((q) => q.verdict === 'settled').length, v.length), '|', (xy / Math.sqrt(xx * yy)).toFixed(2), pct(same.length, s.length), `(${s.length})`);
});
console.log({ pages: photos.length, settledPerPage: +(S / photos.length).toFixed(1), settledSameSide: `${ok}/${all}` });
if (process.argv[4] === 'zero') {
  // zero the balance on these pages and write it into the norms
  const file = new URL('../src/model/norms.json', import.meta.url);
  const raw = JSON.parse(fs.readFileSync(file));
  raw.zero = Object.fromEntries(photos[0].map((t, i) => [t.id, +(photos.reduce((s, p) => s + p[i].pro - p[i].con, 0) / photos.length).toFixed(3)]));
  fs.writeFileSync(file, JSON.stringify(raw));
  console.log(raw.zero);
}
