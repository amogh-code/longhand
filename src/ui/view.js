// The page on the table: photo, clean ink, gauges, and moving around on it.
import { $, clamp } from './util.js';
import { GAUGES } from './overlay.js';
import { matInv } from '../engine/raster.js';

const NS = 'http://www.w3.org/2000/svg';

export class View {
  constructor() {
    this.box = $('#view');
    this.world = $('#world');
    this.s = 1;
    this.x = 0;
    this.y = 0;
    this.points = new Map();
    this.box.addEventListener('pointerdown', (e) => this.down(e));
    this.box.addEventListener('pointermove', (e) => this.move(e));
    for (const k of ['pointerup', 'pointercancel']) this.box.addEventListener(k, (e) => this.up(e));
    this.box.addEventListener('wheel', (e) => {
      if (!this.size) return;
      e.preventDefault();
      const q = this.local(e);
      this.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), q.x, q.y);
    }, { passive: false });
    this.box.addEventListener('keydown', (e) => {
      if (e.target !== this.box) return;
      const step = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
      if (step) { this.x += step[0]; this.y += step[1]; } else if (e.key === '+' || e.key === '=') this.zoom(1.25);
      else if (e.key === '-') this.zoom(0.8);
      else return;
      e.preventDefault();
      this.place(true);
    });
    addEventListener('resize', () => this.home && this.fit(this.home, false));
  }

  local(e) {
    const r = this.box.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  down(e) {
    if (e.target.closest('button')) return;
    this.box.setPointerCapture(e.pointerId);
    this.points.set(e.pointerId, this.local(e));
    if (this.boxing) this.start = this.toPage(this.local(e));
  }

  move(e) {
    const was = this.points.get(e.pointerId);
    if (!was) return;
    const now = this.local(e);
    if (this.boxing) return this.stretch(this.toPage(now));
    if (this.points.size === 1) {
      this.x += now.x - was.x;
      this.y += now.y - was.y;
      this.place();
    } else {
      const other = [...this.points.entries()].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(was.x - other.x, was.y - other.y);
      this.zoom(Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, before), other.x, other.y);
    }
    this.points.set(e.pointerId, now);
  }

  up(e) {
    if (!this.points.delete(e.pointerId) || !this.boxing || !this.rubber) return;
    const done = this.boxing;
    const b = this.rubber;
    this.askBox(null);
    if (b.x1 - b.x0 > 20 && b.y1 - b.y0 > 10) done(b);
  }

  toPage(q) { return { x: (q.x - this.x) / this.s, y: (q.y - this.y) / this.s }; }

  // lets the reader draw one box on the page
  askBox(done) {
    this.boxing = done;
    this.rubber = null;
    this.box.classList.toggle('boxing', !!done);
    if (done) this.fit(this.home);
    if (this.spot) this.spot.innerHTML = '';
  }

  stretch(q) {
    this.rubber = { x0: Math.min(q.x, this.start.x), y0: Math.min(q.y, this.start.y), x1: Math.max(q.x, this.start.x), y1: Math.max(q.y, this.start.y) };
    this.rings([[this.rubber.x0, this.rubber.y0, this.rubber.x1, this.rubber.y1]]);
  }

  zoom(k, cx = this.box.clientWidth / 2, cy = this.box.clientHeight / 2) {
    const s = clamp(this.s * k, 0.05, 6);
    this.x = cx - ((cx - this.x) * s) / this.s;
    this.y = cy - ((cy - this.y) * s) / this.s;
    this.s = s;
    this.place();
  }

  place(glide = false) {
    this.world.classList.toggle('glide', glide);
    this.world.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.s})`;
  }

  fit([x0, y0, x1, y1], glide = true, most = 6) {
    const W = this.box.clientWidth;
    const H = this.box.clientHeight;
    const small = innerWidth <= 900;
    const top = $('#gauges').offsetHeight + (small ? 16 : 30);
    const low = small ? 54 : 126;
    this.s = Math.min((W - 36) / (x1 - x0), (H - top - low) / (y1 - y0), most);
    this.x = W / 2 - ((x0 + x1) / 2) * this.s;
    this.y = top + (H - top - low) / 2 - ((y0 + y1) / 2) * this.s;
    this.place(glide);
  }

  // a plain photo, before it has been read
  photo(canvas) {
    this.pic = canvas;
    canvas.className = 'photo';
    canvas.style.cssText = '';
    this.world.replaceChildren(canvas);
    this.size = [canvas.width, canvas.height];
    this.home = [0, 0, canvas.width, canvas.height];
    this.fit(this.home, false);
  }

  // the page once it has been read
  page(r, ratio) {
    this.r = r;
    const ink = document.createElement('canvas');
    ink.width = r.w;
    ink.height = r.h;
    const g = ink.getContext('2d');
    const d = g.createImageData(r.w, r.h);
    for (let i = 0; i < r.alpha.length; i++) {
      d.data[4 * i] = r.tint[0];
      d.data[4 * i + 1] = r.tint[1];
      d.data[4 * i + 2] = r.tint[2];
      d.data[4 * i + 3] = r.alpha[i];
    }
    g.putImageData(d, 0, 0);
    this.ink = ink;
    const sheet = document.createElementNS(NS, 'svg');
    sheet.setAttribute('width', r.w);
    sheet.setAttribute('height', r.h);
    sheet.style.overflow = 'visible';
    const pts = r.sheet.map((q) => q.join(',')).join(' ');
    sheet.innerHTML = `<polygon points="${pts}" fill="#dbe5ea" transform="translate(${r.xh * 0.35} ${r.xh * 0.45})"/><polygon points="${pts}" fill="#fff"/>`;
    this.marks = document.createElementNS(NS, 'svg');
    this.spot = document.createElementNS(NS, 'svg');
    for (const s of [this.marks, this.spot]) {
      s.setAttribute('class', 'marks');
      s.setAttribute('width', r.w);
      s.setAttribute('height', r.h);
    }
    // lay the photo exactly under the ink
    const m = matInv(r.toSource);
    const k = 1 / ratio;
    this.pic.style.transform = `matrix3d(${m[0] * k},${m[3] * k},0,${m[6] * k},${m[1] * k},${m[4] * k},0,${m[7] * k},0,0,1,0,${m[2]},${m[5]},0,${m[8]})`;
    this.world.replaceChildren(sheet, this.pic, ink, this.marks, this.spot);
    const xs = r.sheet.map((q) => q[0]);
    const ys = r.sheet.map((q) => q[1]);
    this.home = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    this.fit(this.home, false);
    requestAnimationFrame(() => requestAnimationFrame(() => this.showPhoto(false)));
  }

  showPhoto(on) {
    this.pic.style.opacity = on ? 1 : 0;
    this.ink.style.opacity = on ? 0 : 1;
  }

  lay(id) {
    this.gauge = id;
    const g = GAUGES.find((q) => q.id === id);
    this.marks.innerHTML = g ? `<g>${g.draw(this.r)}</g>` : '';
  }

  rings(boxes) {
    const w = 3 / this.s;
    this.spot.innerHTML = boxes.map(([x0, y0, x1, y1]) => `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="#ffd21f" fill-opacity=".55" stroke="#14202b" stroke-width="${w}"/>`).join('');
  }

  // glide to some places and mark them
  look(boxes) {
    if (!boxes || !boxes.length) {
      this.spot.innerHTML = '';
      this.fit(this.home);
      return;
    }
    const pad = this.r.xh * 3;
    const b = [Math.min(...boxes.map((q) => q[0])) - pad, Math.min(...boxes.map((q) => q[1])) - pad, Math.max(...boxes.map((q) => q[2])) + pad, Math.max(...boxes.map((q) => q[3])) + pad];
    this.fit(b, true, 1.6);
    this.rings(boxes);
  }
}
