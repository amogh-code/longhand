// Prints the whole reading of one page:  node tools/read.mjs photo.jpg [w,h of the paper in mm]
import fs from 'node:fs';
import { load } from './debug.mjs';
import { analyse } from '../src/engine/analyse.js';
import { because, makeNorms, reason, tipping, worthAsking } from '../src/model/reason.js';
import { ASKS } from '../src/model/rulebook.js';

const norms = makeNorms(JSON.parse(fs.readFileSync(new URL('../src/model/norms.json', import.meta.url))));
const [, , file, paper] = process.argv;
const im = await load(file);
const t0 = Date.now();
const r = analyse({ rgba: im.data, W: im.w, H: im.h, opts: paper ? { paper: { w: +paper.split(',')[0], h: +paper.split(',')[1] } } : {} }, norms);
const t1 = Date.now();
const out = reason(r.obs, norms);
console.log(r.check, 'measure ms', t1 - t0, 'reason ms', Date.now() - t1);
for (const t of out.traits) {
  const bar = '-'.repeat(21).split('');
  bar[Math.round(10 + 10 * t.at)] = '#';
  console.log(t.low.padStart(16), bar.join(''), t.high.padEnd(14), t.verdict.padEnd(8), t.at.toFixed(2), `[${t.lowest.toFixed(2)} ${t.highest.toFixed(2)}] stable ${t.stable.toFixed(2)} conflict ${t.conflict.toFixed(2)} fam ${t.winning}`, because(t).slice(0, 4).map((q) => `${q.side > 0 ? '+' : '-'}${q.signs.map((s) => s.label).join(' & ')} ${q.counted.toFixed(2)}`).join('; '));
}
console.log(worthAsking(out, r.obs, norms, ASKS).map((a) => `${a.ask} ${a.gain.toFixed(1)} -> ${a.helps.join(',')}`));
const top = out.traits.filter((t) => t.verdict === 'settled')[0];
if (top) console.log('tips', top.id, tipping(top, r.obs, norms));
