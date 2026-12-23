// The blank sheet on the first screen: write on it, and the slant gauge
// follows the lean of your downstrokes while you do.
import { $, RAD, mid, spring } from './util.js';
import { protractor } from './protractor.js';

const WIDE = 2100; // pixels across an A4-wide sheet when it is read: 0.1 mm each

export function setupPad(read) {
  const pad = $('#pad');
  const canvas = $('canvas', pad);
  const hint = $('.hint', pad);
  const done = $('.done', pad);
  const gauge = $('#protractor');
  gauge.innerHTML = protractor(-58);
  const needle = $('.needle', gauge);
  let angle = -58;
  const swing = spring(-58, 24, (v) => { angle = v; needle.setAttribute('transform', `rotate(${angle.toFixed(2)} 160 160)`); });
  let strokes = [];
  let now = null;
  let W = 0;

  const size = () => {
    const w = canvas.clientWidth;
    if (!w) return;
    const d = Math.min(3, devicePixelRatio || 1);
    if (W) strokes = strokes.map((s) => s.map(([x, y]) => [(x * w) / W, (y * w) / W]));
    W = w;
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(canvas.clientHeight * d);
    const g = canvas.getContext('2d');
    g.scale(d, d);
    for (const s of strokes) ink(g, s, W * 0.0045);
  };

  function ink(g, s, width) {
    g.strokeStyle = '#17306b';
    g.fillStyle = '#17306b';
    g.lineWidth = width;
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    if (s.length < 3) {
      g.arc(s[0][0], s[0][1], width * 0.6, 0, 7);
      g.fill();
      return;
    }
    g.moveTo(...s[0]);
    for (let i = 1; i < s.length - 1; i++) g.quadraticCurveTo(...s[i], (s[i][0] + s[i + 1][0]) / 2, (s[i][1] + s[i + 1][1]) / 2);
    g.lineTo(...s[s.length - 1]);
    g.stroke();
  }

  const at = (e) => {
    // the sheet lies at an angle, so undo its turn
    const b = pad.getBoundingClientRect();
    const t = -2.2 * RAD;
    const x = e.clientX - (b.left + b.width / 2);
    const y = e.clientY - (b.top + b.height / 2);
    return [x * Math.cos(t) - y * Math.sin(t) + canvas.clientWidth / 2, x * Math.sin(t) + y * Math.cos(t) + canvas.clientHeight / 2];
  };

  function lean() {
    const v = [];
    for (const s of strokes) {
      let a = 0;
      for (let i = 1; i <= s.length; i++) {
        if (i < s.length && s[i][1] >= s[i - 1][1]) continue;
        const dy = s[i - 1][1] - s[a][1];
        const dx = s[i - 1][0] - s[a][0];
        if (dy > W * 0.016 && Math.abs(dx) < dy * 1.4) v.push(-Math.atan2(dx, dy) / RAD);
        a = i;
      }
    }
    if (v.length) swing.to(mid(v.slice(-24)));
  }

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    now = [at(e)];
    strokes.push(now);
    hint.hidden = true;
    done.hidden = false;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!now) return;
    const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const q of list.length ? list : [e]) {
      const p = at(q);
      const l = now[now.length - 1];
      if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.8) now.push(p);
    }
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, W, canvas.height);
    for (const s of strokes) ink(g, s, W * 0.0045);
    lean();
  });
  const stop = () => {
    if (now && now.length < 3) ink(canvas.getContext('2d'), now, W * 0.0045);
    now = null;
  };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  $('#wipe').addEventListener('click', () => {
    strokes = [];
    size();
    hint.hidden = false;
    done.hidden = true;
  });
  $('#readpad').addEventListener('click', () => {
    const k = WIDE / W;
    const c = document.createElement('canvas');
    c.width = WIDE;
    c.height = Math.round((WIDE * canvas.clientHeight) / W);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    for (const s of strokes) ink(g, s.map(([x, y]) => [x * k, y * k]), 7);
    read(c, { wholeSheet: true, mmPerPixel: 0.1, outline: { quad: [[0, 0], [c.width, 0], [c.width, c.height], [0, c.height]], sides: [null, null, null, null], found: false } });
  });
  new ResizeObserver(size).observe(canvas);
  toy(gauge);
}

// the gauge can be picked up, moved and thrown a little
function toy(node) {
  let x = 0;
  let y = 0;
  let from = null;
  node.addEventListener('pointerdown', (e) => {
    node.setPointerCapture(e.pointerId);
    from = [e.clientX - x, e.clientY - y];
  });
  node.addEventListener('pointermove', (e) => {
    if (!from) return;
    x = e.clientX - from[0];
    y = e.clientY - from[1];
    node.style.translate = `${x}px ${y}px`;
  });
  const drop = () => {
    if (!from) return;
    from = null;
    const x0 = x;
    const y0 = y;
    const b = node.getBoundingClientRect();
    const h = $('#start').getBoundingClientRect();
    // slide back when it was left outside the table
    const tx = x + Math.max(0, h.left - b.left + 8) - Math.max(0, b.right - h.right + 8);
    const ty = y + Math.max(0, h.top - b.top + 8) - Math.max(0, b.bottom - h.bottom + 8);
    if (tx === x && ty === y) return;
    spring(0, 1, (t) => { x = x0 + (tx - x0) * t; y = y0 + (ty - y0) * t; node.style.translate = `${x}px ${y}px`; });
  };
  node.addEventListener('pointerup', drop);
  node.addEventListener('pointercancel', drop);
}
