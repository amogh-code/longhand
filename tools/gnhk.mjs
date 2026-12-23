// Scores line and word finding against the GNHK pages, where every word has a
// hand-drawn outline and a line number.
//   node tools/gnhk.mjs <folder> [every nth page] [offset]
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { apply, matInv, matMul, median } from '../src/engine/raster.js';

const folder = process.argv[2];

async function one(file) {
  const { load } = await import('./debug.mjs');
  const { assign, measureInk } = await import('../src/engine/engine.js');
  const { measure } = await import('../src/engine/measure.js');
  const im = await load(path.join(folder, file));
  const t0 = Date.now();
  const m = measureInk(im.data, im.w, im.h);
  const { owner } = assign(m.comps.labels, m.comps.list, m.lines, m.w, m.h);
  const r = measure(m, {});
  const tan = r.ctx.tan;
  const words = m.lines.map(() => []);
  for (const l of r.lines) words[l.src] = l.words;
  const wordAt = new Int32Array(m.w * m.h).fill(-1);
  const all = r.lines.flatMap((l) => l.words);
  all.forEach((q, i) => q.pieces.forEach((p) => p.px.forEach((k) => (wordAt[k] = i))));
  const thr = r.ctx.threshold;
  const ms = Date.now() - t0;
  // truth, moved into the level frame
  const toSrc = matMul(m.pageToSource, matMul([1 / m.k2, 0, 0, 0, 1 / m.k2, 0, 0, 0, 1], m.levelToPage));
  const inv = matInv(toSrc);
  const truth = JSON.parse(fs.readFileSync(path.join(folder, file.replace('.jpg', '.json')), 'utf8'))
    .filter((t) => t.type === 'H' && !/^%/.test(t.text) && t.text.length)
    .map((t) => {
      const q = t.polygon;
      const p = [[q.x0, q.y0], [q.x1, q.y1], [q.x2, q.y2], [q.x3, q.y3]].map(([x, y]) => apply(inv, x, y));
      return { text: t.text, line: t.line_idx, p, tan, x0: Math.min(...p.map((v) => v[0])), x1: Math.max(...p.map((v) => v[0])), y0: Math.min(...p.map((v) => v[1])), y1: Math.max(...p.map((v) => v[1])) };
    });
  const inside = (p, x, y) => {
    let s = 0;
    for (let i = 0; i < 4; i++) {
      const [x0, y0] = p[i];
      const [x1, y1] = p[(i + 1) % 4];
      const c = (x1 - x0) * (y - y0) - (y1 - y0) * (x - x0);
      if (c > 0) s |= 1;
      else if (c < 0) s |= 2;
    }
    return s !== 3;
  };
  let seen = 0;
  for (const t of truth) {
    const count = new Map();
    const byWord = new Map();
    let solid = 0;
    let ink = 0;
    for (let y = Math.max(0, Math.floor(t.y0)); y <= Math.min(m.h - 1, t.y1); y++) {
      for (let x = Math.max(0, Math.floor(t.x0)); x <= Math.min(m.w - 1, t.x1); x++) {
        const o = owner[y * m.w + x];
        if (o < 0 || !inside(t.p, x, y)) continue;
        ink++;
        count.set(o, (count.get(o) || 0) + 1);
        const q = wordAt[y * m.w + x];
        if (q >= 0) {
          solid++;
          byWord.set(q, (byWord.get(q) || 0) + 1);
        }
      }
    }
    t.owner = -1;
    let bv = 0;
    for (const [o, n] of count) if (n > bv) { bv = n; t.owner = o; }
    t.pure = ink ? bv / ink : 0;
    t.word = -1;
    let wv = 0;
    for (const [q, n] of byWord) if (n > wv) { wv = n; t.word = q; }
    t.kept = solid ? wv / solid : 1;
    if (t.owner >= 0) seen++;
  }
  // neighbours on the same true line should share a found line
  let adj = 0;
  let adjOk = 0;
  let brk = 0;
  let brkOk = 0;
  const byLine = new Map();
  for (const t of truth) {
    if (!byLine.has(t.line)) byLine.set(t.line, []);
    byLine.get(t.line).push(t);
  }
  const xh = median(m.lines.map((l) => l.zone.xh)) || 30;
  for (const ts of byLine.values()) {
    ts.sort((a, b) => a.x0 - b.x0);
    for (let i = 1; i < ts.length; i++) {
      const a = ts[i - 1];
      const b = ts[i];
      if (a.owner < 0 || b.owner < 0) continue;
      if (b.x0 - a.x1 > 12 * xh) continue;
      adj++;
      if (a.owner === b.owner) {
        adjOk++;
        // is there a word break between them?
        brk++;
        if (a.word >= 0 && b.word >= 0 && a.word !== b.word) brkOk++;
      }
    }
  }
  // words of different true lines sharing a found line, vertical mixing
  let mix = 0;
  let mixAll = 0;
  for (const a of truth) {
    for (const b of truth) {
      if (a.line >= b.line || a.owner < 0 || b.owner < 0) continue;
      const ov = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      if (ov < 0.3 * Math.min(a.x1 - a.x0, b.x1 - b.x0)) continue;
      mixAll++;
      if (a.owner === b.owner) mix++;
    }
  }
  // false breaks: a true word covered by several found words
  let whole = 0;
  let wholeAll = 0;
  for (const t of truth) {
    if (t.owner < 0 || t.text.length < 2) continue;
    wholeAll++;
    if (t.kept > 0.88) whole++;
  }
  return { file, ms, n: truth.length, seen, pure: truth.reduce((s, t) => s + t.pure, 0), adj, adjOk, brk, brkOk, mix, mixAll, whole, wholeAll, lines: m.lines.length, trueLines: byLine.size, xh, thr, tilt: m.tilt, k2: m.k2 };
}

if (process.send) {
  process.on('message', async (f) => {
    try {
      process.send(await one(f));
    } catch (e) {
      process.send({ file: f, error: e.stack.split('\n').slice(0, 3).join(' | ') });
    }
  });
} else {
  const nth = Number(process.argv[3] || 4);
  const off = Number(process.argv[4] || 0);
  const files = fs.readdirSync(folder).filter((f) => f.endsWith('.jpg')).filter((_, i) => i % nth === off);
  const results = [];
  let next = 0;
  await new Promise((done) => {
    let live = 0;
    for (let k = 0; k < 4; k++) {
      const p = fork(process.argv[1], process.argv.slice(2));
      live++;
      const feed = () => {
        if (next < files.length) p.send(files[next++]);
        else {
          p.kill();
          if (--live === 0) done();
        }
      };
      p.on('message', (r) => {
        results.push(r);
        feed();
      });
      feed();
    }
  });
  const sum = (k) => results.reduce((s, r) => s + (r[k] || 0), 0);
  results.sort((a, b) => a.adjOk / (a.adj || 1) + a.seen / (a.n || 1) - b.adjOk / (b.adj || 1) - b.seen / (b.n || 1));
  for (const r of results.slice(0, 14)) console.log(r.error ? `${r.file} ERROR ${r.error}` : `${r.file} words ${r.n} seen ${(r.seen / r.n * 100).toFixed(0)}% same-line ${(r.adjOk / (r.adj || 1) * 100).toFixed(0)}% mix ${(r.mix / (r.mixAll || 1) * 100).toFixed(1)}% breaks ${(r.brkOk / (r.brk || 1) * 100).toFixed(0)}% whole ${(r.whole / (r.wholeAll || 1) * 100).toFixed(0)}% lines ${r.lines}/${r.trueLines} tilt ${r.tilt.toFixed(1)} thr ${r.thr.toFixed(2)} k ${r.k2.toFixed(2)} ${r.ms}ms`);
  console.log(`PAGES ${results.length} errors ${results.filter((r) => r.error).length} | words seen ${(100 * sum('seen') / sum('n')).toFixed(1)}% pure ${(100 * sum('pure') / sum('seen')).toFixed(1)}% | neighbours on one line ${(100 * sum('adjOk') / sum('adj')).toFixed(1)}% | lines mixed ${(100 * sum('mix') / sum('mixAll')).toFixed(2)}% | breaks found ${(100 * sum('brkOk') / sum('brk')).toFixed(1)}% | words kept whole ${(100 * sum('whole') / sum('wholeAll')).toFixed(1)}% | ${(sum('ms') / results.length / 1000).toFixed(1)} s/page`);
  fs.writeFileSync('/tmp/work/gnhk.json', JSON.stringify(results));
}
