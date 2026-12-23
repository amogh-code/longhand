// Draws what the engine sees, for checking by eye:
//   node tools/debug.mjs photo.jpg out.png
import sharp from 'sharp';
import { assign, measureInk } from '../src/engine/engine.js';

export async function load(file) {
  const { data, info } = await sharp(file).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), w: info.width, h: info.height };
}

export async function draw(m, out) {
  const { w, h } = m;
  const rgb = Buffer.alloc(w * h * 3, 255);
  const { owner } = assign(m.comps.labels, m.comps.list, m.lines, w, h);
  const pal = [[200, 30, 30], [20, 110, 200], [20, 140, 60], [190, 110, 0], [130, 40, 170], [0, 130, 140]];
  for (let i = 0; i < w * h; i++) {
    const v = 255 - Math.round(255 * Math.min(1, m.D[i] * 1.4));
    let c = [v, v, v];
    if (m.comps.labels[i]) c = owner[i] >= 0 ? pal[owner[i] % pal.length] : [0, 0, 0];
    rgb[i * 3] = c[0]; rgb[i * 3 + 1] = c[1]; rgb[i * 3 + 2] = c[2];
  }
  for (const l of m.lines) {
    for (let x = Math.max(0, Math.round(l.x0)); x < Math.min(w, l.x1); x++) {
      for (const [y, c] of [[l.zone.base(x), [255, 0, 180]], [l.zone.base(x) - l.zone.xh, [0, 170, 255]]]) {
        const yy = Math.round(y);
        if (yy >= 0 && yy < h) { const p = (yy * w + x) * 3; rgb[p] = c[0]; rgb[p + 1] = c[1]; rgb[p + 2] = c[2]; }
      }
    }
  }
  await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).resize({ width: 1500, withoutEnlargement: true }).jpeg({ quality: 82 }).toFile(out);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const t = Date.now();
  const im = await load(process.argv[2]);
  const t1 = Date.now();
  const m = measureInk(im.data, im.w, im.h);
  console.log({ size: [im.w, im.h], ms: Date.now() - t1, load: t1 - t, found: m.outline.found, sides: m.outline.sides, score: +m.outline.score.toFixed(2), paper: m.paper, tilt: +m.tilt.toFixed(1), work: [m.w, m.h], k2: +m.k2.toFixed(3), lines: m.lines.length, xh: m.lines.map((l) => Math.round(l.zone.xh)).join(' '), rules: m.page.across && { n: m.page.across.rules.length, lined: m.page.across.lined, gap: m.page.across.gap }, down: m.page.down && { n: m.page.down.rules.length, lined: m.page.down.lined }, noise: +m.noise.toFixed(3), ink: +m.ink.toFixed(3) });
  await draw(m, process.argv[3] || '/tmp/work/debug.jpg');
}
