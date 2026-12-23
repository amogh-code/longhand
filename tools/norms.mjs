// Runs every measurement over a folder of real handwriting and keeps the
// numbers, to learn what is usual.
//   node tools/norms.mjs <folder> <out.json> [part] [parts] [mm per pixel]
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [, , folder, out, part = '0', parts = '1', mm] = process.argv;

async function one(file) {
  const { load } = await import('./debug.mjs');
  const { measureInk } = await import('../src/engine/engine.js');
  const { measure } = await import('../src/engine/measure.js');
  const im = await load(path.join(folder, file));
  const opts = mm ? { outline: { quad: [[0, 0], [im.w, 0], [im.w, im.h], [0, im.h]], sides: [false, false, false, false], found: false }, mmPerPixel: Number(mm) } : {};
  const ink = measureInk(im.data, im.w, im.h, opts);
  const { m } = measure(ink, opts);
  const slim = {};
  for (const [k, v] of Object.entries(m)) if (typeof v.value === 'number') slim[k] = { value: +v.value.toFixed(4), se: Number.isFinite(v.se) ? +v.se.toFixed(4) : null, n: v.n };
  return { file, m: slim, from: m.scale.from, usable: ink.usable };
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
  const files = fs.readdirSync(folder).filter((f) => f.endsWith('.jpg')).filter((_, i) => i % Number(parts) === Number(part));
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
  fs.writeFileSync(out, JSON.stringify(res));
  console.log(out, res.length, 'pages', res.filter((r) => r.error).length, 'errors', res.filter((r) => r.error).slice(0, 3).map((r) => r.error));
}
