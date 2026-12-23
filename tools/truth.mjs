// Compares every measurement with pages whose answers are known.
//   node tools/truth.mjs <folder made by synth.py> [every nth] [name of one measurement to list]
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const folder = process.argv[2];
const RAD = Math.PI / 180;

function answers(t) {
  const f = t.font_facts;
  const [W, H] = t.paper;
  const MM = 300 / 25.4;
  const ends = t.lines.map((l) => l[l.length - 1].x1 / MM);
  const reach = ends.slice().sort((a, b) => a - b)[Math.floor(0.85 * (ends.length - 1))];
  const full = ends.filter((v) => v > reach - 0.16 * W).sort((a, b) => a - b);
  const lefts = t.lines.map((l) => l[0].x0 / MM).sort((a, b) => a - b);
  const tan = f.lean == null ? 0 : Math.tan(f.lean * RAD);
  return {
    slant: t.lean, sizeMm: t.xh_mm, lineSlope: t.slope_deg, wordGap: t.space, linePitch: t.pitch,
    marginLeft: lefts[lefts.length >> 1] / W, marginRight: 1 - full[full.length >> 1] / W,
    marginLeftDrift: t.n_lines >= 6 ? ((t.n_lines - 1) * t.drift_mm) / W : null,
    upper: t.asc, lower: t.desc, upperLoop: t.up_loop, lowerLoop: t.low_loop,
    ovalOpen: t.oval_closed == null ? null : 1 - t.oval_closed,
    dotCount: f.dot ? t.n_dots : null, dotHeight: f.dot ? f.dot.gap : null, dotOffset: f.dot ? f.dot.dx - f.dot.gap * tan : null,
    barCount: f.bar ? t.n_t : null, barHeight: f.bar ? f.bar.height : null, barLength: f.bar ? f.bar.len / f.bar.stem : null,
    letters: t.n_letters, sizeVar: t.size_jitter, wobble: t.wobble, lineBow: -t.bow, slantDrift: t.slant_jitter,
    wordCount: t.n_words, lineCount: t.n_lines,
  };
}

async function one(file) {
  const { load } = await import('./debug.mjs');
  const { measureInk } = await import('../src/engine/engine.js');
  const { measure } = await import('../src/engine/measure.js');
  const t = JSON.parse(fs.readFileSync(path.join(folder, file.replace('.jpg', '.json')), 'utf8'));
  const im = await load(path.join(folder, file));
  const t0 = Date.now();
  const photo = !!t.corners;
  const ink = measureInk(im.data, im.w, im.h, { paper: { w: t.paper[0], h: t.paper[1] }, wholeSheet: !photo });
  const { m } = measure(ink, { wholeSheet: !photo });
  const slim = {};
  for (const [k, v] of Object.entries(m)) slim[k] = { value: v.value, se: v.se, n: v.n };
  return { file, ms: Date.now() - t0, m: slim, a: answers(t), usable: ink.usable };
}

if (process.send) {
  process.on('message', async (f) => {
    try {
      process.send(await one(f));
    } catch (e) {
      process.send({ file: f, error: e.stack.split('\n').slice(0, 4).join(' | ') });
    }
  });
} else {
  const nth = Number(process.argv[3] || 1);
  const show = process.argv[4];
  const files = fs.readdirSync(folder).filter((f) => f.endsWith('.jpg')).filter((_, i) => i % nth === 0);
  const res = [];
  let next = 0;
  await new Promise((done) => {
    let live = 4;
    for (let k = 0; k < 4; k++) {
      const p = fork(process.argv[1], process.argv.slice(2));
      const feed = () => {
        if (next < files.length) p.send(files[next++]);
        else {
          p.kill();
          if (--live === 0) done();
        }
      };
      p.on('message', (r) => {
        res.push(r);
        feed();
      });
      feed();
    }
  });
  res.sort((a, b) => (a.file < b.file ? -1 : 1));
  const bad = res.filter((r) => r.error);
  for (const r of bad.slice(0, 5)) console.log(r.file, r.error);
  const ok = res.filter((r) => !r.error);
  const keys = Object.keys(ok[0].a);
  const mid = (v) => v.slice().sort((a, b) => a - b)[v.length >> 1];
  console.log(`pages ${ok.length}, errors ${bad.length}, ${(ok.reduce((s, r) => s + r.ms, 0) / ok.length / 1000).toFixed(1)} s/page`);
  console.log('measure'.padEnd(16), 'n'.padStart(4), 'med|err|'.padStart(9), 'p80|err|'.padStart(9), 'bias'.padStart(8), 'corr'.padStart(6), 'in2se'.padStart(6), 'truth range');
  for (const k of keys) {
    const rows = ok.filter((r) => r.a[k] != null && Number.isFinite(r.a[k]) && r.m[k] && Number.isFinite(r.m[k].value));
    if (!rows.length) continue;
    const e = rows.map((r) => r.m[k].value - r.a[k]);
    const abs = e.map(Math.abs).sort((a, b) => a - b);
    const x = rows.map((r) => r.a[k]);
    const y = rows.map((r) => r.m[k].value);
    const mx = x.reduce((a, b) => a + b, 0) / x.length;
    const my = y.reduce((a, b) => a + b, 0) / y.length;
    let xy = 0;
    let xx = 0;
    let yy = 0;
    x.forEach((v, i) => {
      xy += (v - mx) * (y[i] - my);
      xx += (v - mx) ** 2;
      yy += (y[i] - my) ** 2;
    });
    const inside = rows.filter((r) => Math.abs(r.m[k].value - r.a[k]) < 2 * r.m[k].se).length / rows.length;
    console.log(k.padEnd(16), String(rows.length).padStart(4), abs[abs.length >> 1].toFixed(3).padStart(9), abs[Math.floor(abs.length * 0.8)].toFixed(3).padStart(9), mid(e).toFixed(3).padStart(8), (xy / Math.sqrt(xx * yy || 1)).toFixed(2).padStart(6), `${Math.round(100 * inside)}%`.padStart(6), `${Math.min(...x).toFixed(2)} .. ${Math.max(...x).toFixed(2)}`);
  }
  if (show) {
    for (const r of ok) {
      if (!r.m[show]) continue;
      console.log(r.file.slice(0, 34).padEnd(34), 'true', r.a[show] == null ? '-' : r.a[show].toFixed(2), 'got', Number(r.m[show].value).toFixed(2), 'se', Number(r.m[show].se).toFixed(2), 'n', r.m[show].n);
    }
  }
  fs.writeFileSync('/tmp/work/truth.json', JSON.stringify(res));
}
