// Change your own handwriting and watch the levels move.
import { reason } from '../model/reason.js';
import { $, $$, RAD, TONE, clamp, el } from './util.js';
import { vial, moveVial, ghost } from './vials.js';

const DIALS = [
  { id: 'slant', name: 'Lean', m: ['slant', 'upSlant'], min: -35, max: 50, add: true },
  { id: 'size', name: 'Size', m: ['sizeMm'], min: 0.5, max: 2.2 },
  { id: 'gap', name: 'Space between words', m: ['wordGap'], min: 0.3, max: 2.4 },
  { id: 'up', name: 'Tall strokes', m: ['upper'], min: 0.2, max: 2.6 },
  { id: 'down', name: 'Tails', m: ['lower'], min: 0.2, max: 2.6 },
  { id: 'slope', name: 'Climb', m: ['lineSlope'], min: -7, max: 7, add: true },
];

// the line with the most to show
function pickLine(r) {
  let best = null;
  r.lines.forEach((l, i) => {
    const w = r.words.filter((q) => q.line === i).sort((a, b) => a.x0 - b.x0);
    const wide = w.reduce((a, q) => a + q.x1 - q.x0, 0) / r.xh;
    const score = Math.min(wide, 26) + (w.length > 2 ? 6 : 0) - (wide > 40 ? 8 : 0);
    if (w.length && (!best || score > best.score)) best = { score, w, l };
  });
  if (!best) return null;
  let keep = [];
  let sum = 0;
  for (const q of best.w) {
    if (sum > 24 * r.xh) break;
    keep.push(q);
    sum += q.x1 - q.x0 + r.xh * 2;
  }
  return keep;
}

export function lab(host, r, ink, base, norms) {
  const words = pickLine(r);
  const dials = DIALS.filter((d) => base.obs[d.m[0]] && Number.isFinite(base.obs[d.m[0]].value));
  if (!words || dials.length < 3) return false;
  const S0 = r.m.slant ? r.m.slant.value : 0;
  const slope0 = r.m.lineSlope ? r.m.lineSlope.value : 0;
  host.innerHTML = `<h2>Now change your handwriting.</h2><canvas height="10"></canvas><div class="dials"></div><div id="moved"></div>`;
  const canvas = $('canvas', host);
  const now = {};
  const box = $('.dials', host);
  for (const d of dials) {
    const v0 = d.add ? base.obs[d.m[0]].value : 1;
    now[d.id] = v0;
    d.v0 = v0;
    const scale = d.add ? [Math.min(d.min, v0 - 5), Math.max(d.max, v0 + 5)] : [Math.log(d.min), Math.log(d.max)];
    const label = el(`<label>${d.name}<input type="range" min="${scale[0]}" max="${scale[1]}" step="0.01" value="${d.add ? v0 : 0}"></label>`);
    d.input = $('input', label);
    d.input.addEventListener('input', () => {
      now[d.id] = d.add ? +d.input.value : Math.exp(+d.input.value);
      frame();
    });
    box.append(label);
  }
  const back = el('<button class="key light" data-touch style="justify-self:start;align-self:end">Back to yours</button>');
  back.addEventListener('click', () => {
    for (const d of dials) { now[d.id] = d.v0; d.input.value = d.add ? d.v0 : 0; }
    frame();
  });
  box.append(back);

  const plain = reason(base.obs, norms, { deep: false }).traits;
  const moved = $('#moved', host);
  const shown = ['express', 'space', 'aim', 'self', 'social', 'outlook', 'restless', 'giving'].map((id) => plain.find((t) => t.id === id)).slice(0, 6);
  moved.innerHTML = shown.map((t) => vial(t, ghost(t.at))).join('');
  const nodes = $$('.vial', moved);
  nodes.forEach((n) => { n.tabIndex = -1; n.style.cursor = 'default'; });

  function levels() {
    const obs = { ...base.obs };
    for (const d of dials) {
      const change = d.add ? now[d.id] - d.v0 : now[d.id];
      for (const k of d.m) if (obs[k]) obs[k] = { ...obs[k], value: d.add ? obs[k].value + change : obs[k].value * change };
    }
    const all = reason(obs, norms, { deep: false }).traits;
    nodes.forEach((n) => moveVial(n, all.find((t) => t.id === n.dataset.id)));
  }

  function paint() {
    const W = canvas.clientWidth;
    if (!W) return;
    const dpr = Math.min(3, devicePixelRatio || 1);
    const xh = r.xh;
    const wide = words[words.length - 1].x1 - words[0].x0;
    const k = Math.min((W * 0.86) / wide, 26 / xh) * now.size;
    const H = Math.max(170, Math.min(300, W * 0.4));
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.height = `${H}px`;
    }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.imageSmoothingQuality = 'high';
    const a = -(now.slope ?? slope0) * RAD;
    const t0 = Math.tan(S0 * RAD);
    const t1 = Math.tan(clamp(now.slant ?? S0, -70, 70) * RAD);
    let x = W * 0.05;
    const y = H * 0.56 - (Math.sin(a) * W) / 2;
    words.forEach((q, i) => {
      const Kx = k;
      const up = now.up ?? 1;
      const down = now.down ?? 1;
      const cut = [[q.y0, q.base - q.xh, up], [q.base - q.xh, q.base, 1], [q.base, q.y1, down]];
      // height above the baseline once a zone has been stretched
      const lift = (yy) => {
        const h = q.base - yy;
        return h > q.xh ? q.xh + (h - q.xh) * up : h < 0 ? h * down : h;
      };
      for (const [s0, s1, m] of cut) {
        const a0 = Math.max(q.y0, Math.floor(s0));
        const a1 = Math.min(q.y1 + 1, Math.ceil(s1) + 1);
        if (a1 - a0 < 1) continue;
        // x' = x - h·t0 + lift(h)·t1, straight inside one zone
        const h0 = q.base - a0;
        const L0 = lift(s0 + 0.001) + (a0 < s0 ? (s0 - a0) * m : 0);
        const shear = t0 - m * t1; // change of x per pixel further down
        const ex = -h0 * t0 + L0 * t1;
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.transform(Kx, 0, Kx * shear, Kx * m, Kx * ex, -Kx * L0);
        g.drawImage(ink, q.x0, a0, q.x1 - q.x0 + 1, a1 - a0, 0, 0, q.x1 - q.x0 + 1, a1 - a0);
        g.restore();
      }
      const next = words[i + 1];
      const gap = next ? Math.max(0.2 * xh, next.x0 - q.x1) * (now.gap ?? 1) : 0;
      const step = (q.x1 - q.x0 + gap) * k;
      x += step * Math.cos(a);
      yShift(step * Math.sin(a));
    });
    function yShift(v) { g.translate(0, v); }
  }

  let due = 0;
  const frame = () => {
    if (due) return;
    due = requestAnimationFrame(() => { due = 0; paint(); levels(); });
  };
  new ResizeObserver(() => paint()).observe(canvas.parentElement);
  paint();
  return true;
}
export const tone = TONE;
