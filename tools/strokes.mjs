// Draws traced strokes for one line of a page, enlarged, for checking by eye.
import sharp from 'sharp';
import { load } from './debug.mjs';
import { assign, linePieces, measureInk } from '../src/engine/engine.js';
import { readPiece } from '../src/engine/strokes.js';
const [, , file, out, pick] = process.argv;
const im = await load(file);
const m = measureInk(im.data, im.w, im.h);
const { owner } = assign(m.comps.labels, m.comps.list, m.lines, m.w, m.h);
const t0 = Date.now();
const pieces = linePieces(owner, m.w, m.h, m.lines.length);
const read = pieces.map((ps, i) => ps.map((p) => readPiece(p, m.lines[i], m.D, m.w)));
console.log('stroke reading ms', Date.now() - t0, 'pieces', pieces.flat().length);
const li = (pick || '1,2').split(',').map(Number);
const S = 3;
const y0 = Math.max(0, Math.round(m.lines[li[0]].zone.base(m.lines[li[0]].x0) - 95));
const y1 = Math.min(m.h, Math.round(m.lines[li[li.length - 1]].zone.base(m.lines[li[li.length - 1]].x0) + 70));
const x0 = Math.max(0, Math.round(Math.min(...li.map((i) => m.lines[i].x0))));
const x1 = Math.min(m.w, x0 + 640);
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${(x1 - x0) * S}" height="${(y1 - y0) * S}">`;
const X = (x) => ((x + 0.5 - x0) * S).toFixed(1);
const Y = (y) => ((y + 0.5 - y0) * S).toFixed(1);
for (const i of li) {
  const l = m.lines[i];
  svg += `<path d="M${X(x0)} ${Y(l.zone.base(x0))}L${X(x1)} ${Y(l.zone.base(x1))}M${X(x0)} ${Y(l.zone.base(x0) - l.zone.xh)}L${X(x1)} ${Y(l.zone.base(x1) - l.zone.xh)}" stroke="#f0a" stroke-width="1" fill="none"/>`;
  for (const r of read[i]) {
    for (const h of r.holes) svg += `<rect x="${X(h.x0)}" y="${Y(h.y0)}" width="${(h.x1 - h.x0) * S}" height="${(h.y1 - h.y0) * S}" fill="#fd0" fill-opacity=".3"/>`;
    for (const s of r.strokes) {
      const p = r.traces[s.t].p.slice(s.a, s.b + 1);
      const c = s.side < 0 ? '#d22' : '#27c';
      svg += `<path d="M${p.map((q) => `${X(q.x)} ${Y(q.y)}`).join('L')}" stroke="${c}" stroke-width="2.4" fill="none"/>`;
    }
    for (const q of r.turns) svg += `<circle cx="${X(q.x)}" cy="${Y(q.y)}" r="5" fill="${q.angle > 105 ? '#0a5' : q.angle > 45 ? '#f90' : '#c0f'}"/>`;
    for (const q of r.ends) svg += `<rect x="${Number(X(q.x)) - 4}" y="${Number(Y(q.y)) - 4}" width="8" height="8" fill="none" stroke="#000" stroke-width="1.5"/>`;
  }
}
svg += '</svg>';
const g = Buffer.alloc((x1 - x0) * (y1 - y0));
for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[(y - y0) * (x1 - x0) + x - x0] = 255 - 110 * Math.min(1, m.D[y * m.w + x] * 1.6);
const bg = await sharp(g, { raw: { width: x1 - x0, height: y1 - y0, channels: 1 } }).resize((x1 - x0) * S, (y1 - y0) * S, { kernel: 'nearest' }).png().toBuffer();
await sharp(bg).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 88 }).toFile(out);
