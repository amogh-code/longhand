// Turns the raw runs of norms.mjs into src/model/norms.json: what is usual
// on real pages, and how well two pages by the same writer agree.
//   node tools/makenorms.mjs <folder with gn*.json gt*.json iam*.json> <folder with writer ids>
import fs from 'node:fs';
import path from 'node:path';

const [, , runs, writers] = process.argv;
const read = (test) => fs.readdirSync(runs).filter((f) => test.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(path.join(runs, f)))).filter((r) => r.m && r.m.wordCount && r.m.wordCount.value >= 15);
const photos = read(/^g[nt]\d\.json$/);
const scans = read(/^iam\d\.json$/);
const value = (r, k) => (r.m[k] && r.m[k].value !== null && Number.isFinite(r.m[k].value) ? r.m[k].value : null);
const keys = [...new Set([...photos, ...scans].flatMap((r) => Object.keys(r.m)))];
const layout = new Set(['linePitch', 'linePitchVar', 'tangle', 'lineSlope', 'lineSlopeVar', 'marginLeft', 'marginRight', 'marginTop', 'marginBottom', 'marginLeftVar', 'marginLeftDrift', 'marginRightVar', 'lineBow', 'wobble']);
// agreement that the scans cannot tell us: cropped lines have no layout
const given = { lineSlope: 0.75, marginLeft: 0.8, marginRight: 0.7, marginTop: 0.6, marginLeftDrift: 0.6, marginLeftVar: 0.5, linePitch: 0.7, linePitchVar: 0.4, tangle: 0.6, lineSlopeVar: 0.4, lineBow: 0.4 };
const skip = new Set(['letters', 'lineCount', 'wordCount', 'dotCount', 'barCount', 'size', 'scale', 'capitals']);

const pairs = new Map();
for (const r of scans) {
  const id = JSON.parse(fs.readFileSync(path.join(writers, r.file.replace('.jpg', '.json')))).writer;
  if (!pairs.has(id)) pairs.set(id, []);
  pairs.get(id).push(r);
}
const two = [...pairs.values()].filter((v) => v.length > 1);
const out = {};
for (const k of keys) {
  if (skip.has(k)) continue;
  const from = k === 'sizeMm' || k === 'nibMm' ? scans : layout.has(k) ? photos : [...photos, ...scans];
  const v = from.map((r) => value(r, k)).filter((x) => x !== null).sort((a, b) => a - b);
  if (v.length < 60) continue;
  const at = (q) => v[Math.min(v.length - 1, Math.max(0, Math.round(q * (v.length - 1))))];
  const q = Array.from({ length: 41 }, (_, i) => +at(i / 40).toFixed(4));
  const lo = at(0.02);
  const hi = at(0.98);
  const cut = (x) => Math.min(hi, Math.max(lo, x));
  const ab = two.map((t) => [value(t[0], k), value(t[1], k)]).filter((p) => p[0] !== null && p[1] !== null).map((p) => p.map(cut));
  let rel;
  let same;
  if (ab.length > 30) {
    const within = ab.reduce((s, p) => s + (p[0] - p[1]) ** 2, 0) / ab.length / 2;
    const all = ab.flat();
    const mean = all.reduce((a, b) => a + b, 0) / all.length;
    const total = all.reduce((s, x) => s + (x - mean) ** 2, 0) / (all.length - 1);
    rel = total > 0 ? Math.max(0, 1 - within / total) : 0;
    same = Math.sqrt(within);
  }
  out[k] = { q, n: v.length, rel: +(given[k] ?? rel ?? 0.5).toFixed(2), ...(same !== undefined && !(k in given) ? { same: +same.toFixed(4) } : {}) };
}
fs.writeFileSync(new URL('../src/model/norms.json', import.meta.url), JSON.stringify(out));

// Can the numbers find the same writer's other page among all the others?
const use = Object.keys(out).filter((k) => !layout.has(k) && k !== 'nibMm' && k !== 'nib' && k !== 'darkness' && out[k].rel > 0.5);
const z = (r) => use.map((k) => {
  const x = value(r, k);
  return x === null ? null : (Math.min(out[k].q[40], Math.max(out[k].q[0], x)) - out[k].q[20]) / (out[k].same || 1);
});
const Z = scans.map(z);
let hit = 0;
let five = 0;
let tries = 0;
const order = [...pairs.values()].flat();
for (const t of two) {
  const i = scans.indexOf(t[0]);
  const d = scans.map((r, j) => {
    if (i === j) return Infinity;
    let s = 0;
    let n = 0;
    use.forEach((_, q) => {
      if (Z[i][q] === null || Z[j][q] === null) return;
      s += Math.min(9, (Z[i][q] - Z[j][q]) ** 2);
      n++;
    });
    return s / n;
  });
  const rank = d.map((v, j) => [v, j]).sort((a, b) => a[0] - b[0]).findIndex(([, j]) => scans[j] === t[1]);
  tries++;
  if (rank === 0) hit++;
  if (rank < 5) five++;
}
void order;
// real pairs for the picture of agreement
const pick = (k) => two.map((t) => [value(t[0], k), value(t[1], k)]).filter((p) => p[0] !== null && p[1] !== null).map((p) => p.map((x) => +x.toFixed(2)));
fs.writeFileSync(new URL('../src/model/checks.json', import.meta.url), JSON.stringify({ photos: photos.length, scans: scans.length, writers: pairs.size, repeat: two.length, found: hit, foundFive: five, tries, slant: pick('slant'), size: pick('sizeMm'), upper: pick('zoneUpper') }));
console.log({ photos: photos.length, scans: scans.length, writers: pairs.size, twoPages: two.length, firstGuess: `${hit}/${tries}`, inFive: `${five}/${tries}`, measures: use.length });
