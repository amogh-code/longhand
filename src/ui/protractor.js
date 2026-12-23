// The slant gauge: a clear half circle with the seven positions of Amend and
// Ruiz, one every 15 degrees, and a needle.
import { RAD } from './util.js';

const R = 150;
const spot = (deg, r) => [160 + r * Math.sin(deg * RAD), 160 - r * Math.cos(deg * RAD)];

function wedge(a, b, r0, r1, fill) {
  const [x0, y0] = spot(a, r1);
  const [x1, y1] = spot(b, r1);
  const [x2, y2] = spot(b, r0);
  const [x3, y3] = spot(a, r0);
  return `<path d="M${x0} ${y0}A${r1} ${r1} 0 0 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 0 0 ${x3} ${y3}Z" fill="${fill}"/>`;
}

export function protractor(needle = 0) {
  let s = `<svg viewBox="0 0 320 178" role="img" aria-label="Slant gauge">`;
  s += `<path d="M${160 - R} 160A${R} ${R} 0 0 1 ${160 + R} 160V176H${160 - R}Z" fill="#009fd0" fill-opacity=".34"/>`;
  s += wedge(-7.5, 7.5, 62, 118, 'rgba(0,159,208,.42)');
  s += wedge(7.5, 37.5, 62, 118, 'rgba(224,20,124,.32)');
  s += wedge(-37.5, -7.5, 62, 118, 'rgba(255,210,31,.62)');
  for (let d = -90; d <= 90; d += 2.5) {
    const big = d % 15 === 0;
    const [x0, y0] = spot(d, R - 1);
    const [x1, y1] = spot(d, R - (big ? 17 : d % 5 === 0 ? 11 : 7));
    s += `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}" stroke="#14202b" stroke-width="${big ? 1.6 : 0.9}"/>`;
    if (big && Math.abs(d) <= 60) {
      const [tx, ty] = spot(d, R - 25);
      s += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="11" fill="#14202b" transform="rotate(${d} ${tx.toFixed(1)} ${ty.toFixed(1)})">${Math.abs(d)}</text>`;
    }
  }
  s += `<path d="M${160 - R} 160H${160 + R}" stroke="#14202b" stroke-width="1.2"/>`;
  s += `<g class="needle" transform="rotate(${needle} 160 160)"><path d="M160 160V16" stroke="#14202b" stroke-width="3"/><circle cx="160" cy="160" r="7" fill="#14202b"/></g>`;
  return `${s}</svg>`;
}
