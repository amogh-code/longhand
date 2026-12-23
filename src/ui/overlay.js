// Gauges drawn over the page, in the page's own pixels.
import { RAD } from './util.js';
import { protractor } from './protractor.js';

const M = '#e0147c';
const C = '#009fd0';
const Y = '#ffd21f';
const INK = '#14202b';
const f = (v) => v.toFixed(1);
const num = (v, d = 1) => (Math.abs(v) < 0.05 ? '0' : v.toFixed(d));

const along = (l) => l.y.map((y, i) => [l.x0 + ((l.x1 - l.x0) * i) / 8, y]);
const path = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join('');
const band = (l, up, down, fill) => {
  const p = along(l);
  return `<path d="${path(p.map(([x, y]) => [x, y - up]))}${path(p.map(([x, y]) => [x, y - down]).reverse()).replace('M', 'L')}Z" fill="${fill}"/>`;
};
const ok = (r, k) => r.m[k] && Number.isFinite(r.m[k].value);

export const GAUGES = [
  {
    id: 'slant', name: 'Lean', keys: 'slant upSlant slantDrift',
    icon: '<path d="M5 20h14M8 20L16 4" />',
    has: (r) => ok(r, 'slant') && r.items.slant.length > 3,
    say: (r) => { const v = r.m.slant.value; return Math.abs(v) < 1 ? 'Straight up' : `Leans ${Math.round(Math.abs(v))}° ${v > 0 ? 'right' : 'back'}`; },
    draw: (r) => {
      const col = (d) => (d > 7.5 ? M : d < -7.5 ? '#f2b800' : C);
const marks = r.items.slant.map(([x0, y0, x1, y1, d]) => {
        const ex = (x1 - x0) * 0.3;
        const ey = (y1 - y0) * 0.3;
        return `<path d="M${f(x0 - ex)} ${f(y0 - ey)}L${f(x1 + ex)} ${f(y1 + ey)}" stroke="${col(d)}" stroke-width="${f(r.xh * 0.34)}" stroke-linecap="round" opacity=".6"/>`;
      }).join('');
      // the gauge itself, standing on the baseline of the middle line
      const l = r.lines[Math.floor(r.lines.length * 0.62)];
      const w = r.xh * 24;
      return `${marks}${protractor(r.m.slant.value).replace('<svg ', `<svg x="${f((l.x0 + l.x1 - w) / 2)}" y="${f(l.y[4] - w / 2)}" width="${f(w)}" height="${f((w * 178) / 320)}" `)}`;
    },
  },
  {
    id: 'zones', name: 'Zones', keys: 'upper lower zoneUpper zoneMiddle zoneLower sizeMm sizeVar upperLoop lowerLoop',
    icon: '<path d="M3 5h18M3 11h18M3 17h18" />',
    has: (r) => ok(r, 'upper') || ok(r, 'lower'),
    say: (r) => `Middle letters ${num(r.m.sizeMm ? r.m.sizeMm.value : 0)} mm tall${r.m.scale && r.m.scale.from === 'pen' ? ', roughly' : ''}`,
    draw: (r) => r.lines.map((l) => {
      const u = ok(r, 'upper') ? r.m.upper.value * l.xh : 0;
      const d = ok(r, 'lower') ? r.m.lower.value * l.xh : 0;
      return band(l, l.xh + u, l.xh, 'rgba(224,20,124,.3)') + band(l, l.xh, 0, 'rgba(255,210,31,.6)') + band(l, 0, -d, 'rgba(0,159,208,.34)');
    }).join(''),
  },
  {
    id: 'gaps', name: 'Gaps', keys: 'wordGap wordGapVar letterGap',
    icon: '<path d="M4 5v14M20 5v14M8 12h8" />',
    has: (r) => r.items.gaps.length > 2,
    say: (r) => `${num(r.m.wordGap.value)} letters between words`,
    draw: (r) => r.items.gaps.map((g) => {
      const wide = g.g > r.m.wordGap.value * 1.35;
      const slim = g.g < r.m.wordGap.value * 0.65;
      return `<rect x="${f(g.x0)}" y="${f(g.y - g.xh)}" width="${f(Math.max(1, g.x1 - g.x0))}" height="${f(g.xh)}" fill="${wide ? M : slim ? C : Y}" opacity="${wide || slim ? 0.5 : 0.85}"/>`;
    }).join(''),
  },
  {
    id: 'lines', name: 'Baselines', keys: 'lineSlope wobble lineBow lineSlopeVar linePitch linePitchVar tangle',
    icon: '<path d="M3 15c4-3 6 1 9-1s5-4 9-3" />',
    has: (r) => r.lines.length > 0 && ok(r, 'lineSlope'),
    say: (r) => { const v = r.m.lineSlope.value; return Math.abs(v) < 0.3 ? 'Lines run level' : `Lines ${v > 0 ? 'climb' : 'sink'} ${num(Math.abs(v))}°`; },
    draw: (r) => {
      const t = Math.tan((r.m.lineSlope.value - levelTilt(r)) * RAD);
      return r.lines.map((l) => {
        const p = along(l);
        const y0 = p[0][1];
        const flat = [[l.x0, y0], [l.x1, y0 + (l.x1 - l.x0) * t]];
        return `<path d="${path(p)}${path(flat.slice().reverse()).replace('M', 'L')}Z" fill="${Y}" opacity=".6"/><path d="${path(flat)}" stroke="${INK}" stroke-width="1.5" stroke-dasharray="6 5" fill="none"/><path d="${path(p)}" stroke="${M}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
      }).join('');
    },
  },
  {
    id: 'loops', name: 'Loops', keys: 'upperLoop lowerLoop lowerStick lowerLeft lowerRight',
    icon: '<path d="M8 21C22 10 16 2 12 3S8 12 8 21" />',
    has: (r) => r.items.upper.length + r.items.lower.length > 4,
    say: (r) => { const all = r.items.upper.concat(r.items.lower); const n = all.filter((q) => q.loop).length; return n ? `${n} of ${all.length} tall and long strokes loop` : 'No loops, all plain strokes'; },
    draw: (r) => r.items.upper.map((q) => mark(q.x, q.y + (q.height * r.xh) / 2, q.height * r.xh, q.loop, M, r)).join('') + r.items.lower.map((q) => mark(q.x, q.y - (q.depth * r.xh) / 2, q.depth * r.xh, q.loop, C, r)).join(''),
  },
  {
    id: 'ovals', name: 'Ovals', keys: 'ovalOpen ovalKnot ovalWidth',
    icon: '<path d="M15 5a7.500 7.500 0 1 0 3 3" />',
    has: (r) => r.items.ovals.length > 5,
    say: (r) => `${r.items.ovals.filter((q) => q.open).length} of ${r.items.ovals.length} a and o left open`,
    draw: (r) => r.items.ovals.map((q) => {
      const cx = f((q.x0 + q.x1) / 2);
      const cy = f((q.y0 + q.y1) / 2);
      const rx = f((q.x1 - q.x0) / 2 + 3);
      const ry = f((q.y1 - q.y0) / 2 + 3);
      return q.open ? `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${M}" fill-opacity=".45" stroke="${M}" stroke-width="3"/>` : `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${C}" fill-opacity=".5"/>`;
    }).join(''),
  },
  {
    id: 'dots', name: 'i-dots', keys: 'dotHeight dotOffset dotRate dotDash dotRing',
    icon: '<path d="M12 20V10" /><circle cx="12" cy="5" r="1.500" />',
    has: (r) => r.items.dots.length > 3,
    say: (r) => `Dots float ${num(r.m.dotHeight.value)} letters up`,
    draw: (r) => r.items.dots.map((q) => `<path d="M${f(q.sx)} ${f(q.sy)}L${f(q.x)} ${f(q.y)}" stroke="${C}" stroke-width="5" opacity=".7"/><circle cx="${f(q.x)}" cy="${f(q.y)}" r="${f(r.xh * 0.42)}" fill="${M}" opacity=".5"/>`).join(''),
  },
  {
    id: 'bars', name: 't-bars', keys: 'barHeight barLength barSlope barSide barWeight barBow barAbove barVar',
    icon: '<path d="M12 4v16M6 9h12" />',
    has: (r) => r.items.bars.length > 3,
    say: (r) => `t-bars cross at ${Math.round(100 * r.m.barHeight.value)}% of the stem`,
    draw: (r) => r.items.bars.map((q) => `<path d="M${f(q.sx)} ${f(q.sy)}L${f(q.bx)} ${f(q.by)}" stroke="${C}" stroke-width="${f(r.xh * 0.36)}" opacity=".5" stroke-linecap="round"/><path d="M${f(q.x0)} ${f(q.y0)}L${f(q.x1)} ${f(q.y1)}" stroke="${M}" stroke-width="${f(r.xh * 0.26)}" opacity=".65" stroke-linecap="round"/>`).join(''),
  },
  {
    id: 'margins', name: 'Margins', keys: 'marginLeft marginRight marginTop marginBottom marginLeftDrift marginLeftVar marginRightVar',
    icon: '<path d="M5 3v18M19 3v18M9 8h6M9 12h6M9 16h6" />',
    has: (r) => r.lines.length > 3 && ok(r, 'marginLeft') && ok(r, 'marginRight'),
    say: (r) => `Left margin ${Math.round(100 * r.m.marginLeft.value)}%, right ${Math.round(100 * r.m.marginRight.value)}% of the sheet`,
    draw: (r) => {
      const [tl, tr, br, bl] = r.sheet;
      const at = (a, b, y) => a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1] || 1);
      return r.lines.map((l) => {
        const y = l.y[0];
        const y2 = l.y[8];
        const h = l.xh * 1.7;
        const a = at(tl, bl, y);
        const b = at(tr, br, y2);
        return `<rect x="${f(a)}" y="${f(y - h)}" width="${f(Math.max(0, l.x0 - a))}" height="${f(h * 1.2)}" fill="${M}" opacity=".42"/><rect x="${f(l.x1)}" y="${f(y2 - h)}" width="${f(Math.max(0, b - l.x1))}" height="${f(h * 1.2)}" fill="${C}" opacity=".42"/>`;
      }).join('');
    },
  },
];

function mark(x, y, h, loop, colour, r) {
  const w = r.xh * (loop ? 0.62 : 0.2);
  return `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(w)}" ry="${f(h / 2 + r.xh * 0.2)}" fill="${loop ? colour : Y}" opacity="${loop ? 0.45 : 0.95}"/>`;
}

// how far the level frame itself is turned from the sheet
function levelTilt(r) {
  const s = r.lines.map((l) => (Math.atan2(l.y[0] - l.y[8], l.x1 - l.x0) / RAD)).sort((a, b) => a - b);
  return s[s.length >> 1] || 0;
}

export const gaugeFor = (measure) => GAUGES.find((g) => g.keys.split(' ').includes(measure));
