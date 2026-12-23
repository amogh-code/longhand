// Draws the measured features of a few lines, enlarged, for checking by eye.
//   node tools/look.mjs photo.jpg out.jpg 1,2 [from letter heights] [paper w,h]
import sharp from 'sharp';
import { load } from './debug.mjs';
import { measureInk } from '../src/engine/engine.js';
import { measure } from '../src/engine/measure.js';

export async function look(file, out, pick = [1, 2], from = 0, S = 3, wide = 660) {
  const im = await load(file);
  const ink = measureInk(im.data, im.w, im.h);
  const r = measure(ink, {});
  const li = pick.filter((i) => i < r.lines.length);
  if (!li.length) li.push(0);
  const a = r.lines[li[0]];
  const b = r.lines[li[li.length - 1]];
  const x0 = Math.max(0, Math.round(Math.min(...li.map((i) => r.lines[i].words[0].a)) - 20 + from * a.zone.xh));
  const x1 = Math.min(ink.w, x0 + wide);
  const y0 = Math.max(0, Math.round(a.zone.base((x0 + x1) / 2) - 85));
  const y1 = Math.min(ink.h, Math.round(b.zone.base((x0 + x1) / 2) + 65));
  const X = (x) => ((x + 0.5 - x0) * S).toFixed(1);
  const Y = (y) => ((y + 0.5 - y0) * S).toFixed(1);
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${(x1 - x0) * S}" height="${(y1 - y0) * S}">`;
  for (const i of li) {
    const l = r.lines[i];
    svg += `<path d="M${X(x0)} ${Y(l.zone.base(x0))}L${X(x1)} ${Y(l.zone.base(x1))}M${X(x0)} ${Y(l.zone.base(x0) - l.zone.xh)}L${X(x1)} ${Y(l.zone.base(x1) - l.zone.xh)}" stroke="#f0a" stroke-width="1" fill="none"/>`;
    for (const w of l.words) {
      svg += `<path d="M${X(w.a)} ${Y(l.zone.base(w.a) + 14)}L${X(w.b)} ${Y(l.zone.base(w.b) + 14)}" stroke="#0a0" stroke-width="3"/>`;
      for (const p of w.pieces) for (const s of p.read.strokes) {
        const t = p.read.traces[s.t].p.slice(s.a, s.b + 1);
        svg += `<path d="M${t.map((q) => `${X(q.x)} ${Y(q.y)}`).join('L')}" stroke="${s.down > 0.25 ? '#d22' : s.down < -0.25 ? '#27c' : '#888'}" stroke-width="1.6" fill="none"/>`;
      }
      for (const p of w.pieces) for (const q of p.read.runs || []) svg += `<path d="M${X(q.x0)} ${Y(q.y0)}L${X(q.x1)} ${Y(q.y1)}" stroke="#a0f" stroke-width="1.4" stroke-dasharray="3 3"/>`;
    }
  }
  for (const q of r.items.bars) svg += `<path d="M${X(q.x0)} ${Y(q.y0)}L${X(q.x1)} ${Y(q.y1)}" stroke="#f80" stroke-width="4"/><circle cx="${X(q.sx)}" cy="${Y(q.sy)}" r="5" fill="none" stroke="#f80" stroke-width="2"/>`;
  for (const q of r.items.dots) svg += `<path d="M${X(q.x)} ${Y(q.y)}L${X(q.sx)} ${Y(q.sy)}" stroke="#0a8" stroke-width="2.5"/><circle cx="${X(q.x)}" cy="${Y(q.y)}" r="6" fill="none" stroke="#0a8" stroke-width="2"/>`;
  for (const q of r.items.ovals) svg += `<rect x="${X(q.x0)}" y="${Y(q.y0)}" width="${(q.x1 - q.x0) * S}" height="${(q.y1 - q.y0) * S}" fill="${q.open ? '#f00' : '#0af'}" fill-opacity=".22"/>`;
  for (const q of r.items.upper.concat(r.items.lower)) svg += `<circle cx="${X(q.x)}" cy="${Y(q.y)}" r="4" fill="${q.loop ? '#06f' : '#000'}"/>`;
  for (const q of r.items.leads) svg += `<circle cx="${X(q.x)}" cy="${Y(q.y)}" r="6" fill="#0c0" fill-opacity=".6"/>`;
  for (const q of r.items.tails) if (q.len > 0.3) svg += `<circle cx="${X(q.x)}" cy="${Y(q.y)}" r="6" fill="#c0c" fill-opacity=".6"/>`;
  svg += '</svg>';
  const g = Buffer.alloc((x1 - x0) * (y1 - y0));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[(y - y0) * (x1 - x0) + x - x0] = 255 - 95 * Math.min(1, ink.D[y * ink.w + x] * 1.6);
  const bg = await sharp(g, { raw: { width: x1 - x0, height: y1 - y0, channels: 1 } }).resize((x1 - x0) * S, (y1 - y0) * S, { kernel: 'nearest' }).png().toBuffer();
  await sharp(bg).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 88 }).toFile(out);
  return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , file, out, pick, from] = process.argv;
  const r = await look(file, out, (pick || '1,2').split(',').map(Number), Number(from || 0));
  for (const [k, v] of Object.entries(r.m)) if (typeof v.value === 'number') console.log(k.padEnd(18), v.value.toFixed(3), '±', Number(v.se).toFixed(3), 'n', v.n);
}
