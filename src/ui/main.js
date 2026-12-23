import raw from '../model/norms.json';
import { makeNorms } from '../model/reason.js';
import workerCode from 'worker:./worker.js';
import { $, $$, el, clamp, note } from './util.js';
import { setupPad } from './pad.js';
import { View } from './view.js';
import { GAUGES } from './overlay.js';
import { gaugeBar, showResult } from './result.js';
import letter from '../../samples/letter.jpg';
import list from '../../samples/list.jpg';
import psalm from '../../samples/psalm.jpg';
import letterS from '../../samples/letter-small.jpg';
import listS from '../../samples/list-small.jpg';
import psalmS from '../../samples/psalm-small.jpg';

const norms = makeNorms(raw);
const view = new View();
const MOST = 2600; // longest side that is read
const STEPS = { sheet: 'Finding the sheet', strokes: 'Tracing every stroke', weigh: 'Weighing the evidence' };

let worker;
let job = 0;
let ctx = null;

function ask(message, move) {
  if (!worker) worker = new Worker(URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' })));
  const id = ++job;
  return new Promise((done, fail) => {
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.id !== id) return;
      if (d.step) $('#working p').textContent = STEPS[d.step];
      else if (d.error) fail(new Error(d.error));
      else done(d.result);
    };
    worker.onerror = (e) => fail(new Error(e.message));
    worker.postMessage({ id, ...message }, move);
  });
}

async function read(canvas, opts = {}, pad = false, sample = false) {
  $('#start').hidden = true;
  $('#reading').hidden = false;
  $('#out').innerHTML = '';
  $('#gauges').replaceChildren();
  $('#tools').hidden = true;
  say('');
  $('#working p').textContent = 'Laying it flat';
  $('#working').hidden = false;
  scrollTo(0, 0);
  view.r = null;
  view.photo(canvas);
  document.body.classList.add('busy');
  const px = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const mine = job + 1;
  try {
    const r = await ask({ rgba: px.data.buffer, W: canvas.width, H: canvas.height, opts }, [px.data.buffer]);
    if (mine !== job) return;
    if (r.empty) return sorry('I could not find any handwriting there. Dark pen on plain paper, filling the photo, works best.');
    if (r.check.level === 'none') return sorry('That is too short to read. Give me at least three or four lines.');
    ctx = {
      r, view, norms, pad, sample, canvas, opts, obs: null, say, lay,
      redo() { const y = scrollY; showResult(ctx); scrollTo(0, y); note('Added to the scale.', 2600); },
    };
    gaugeBar(ctx);
    view.page(r, 1);
    $('#tools').hidden = false;
    $('#fix').hidden = pad;
    // no edges found: ask for them where the eye already is
    $('#fix').classList.toggle('want', !r.usable && !sample);
    $('#fix').textContent = r.usable || sample ? 'Fix corners' : 'Mark the corners';
    showResult(ctx);
    const first = GAUGES.find((g) => g.has(r));
    if (first) setTimeout(() => ctx && ctx.r === r && !view.gauge && lay(first.id), 1300);
  } catch (err) {
    console.error(err);
    sorry('Something went wrong with that picture. Another photo may work.');
  } finally {
    $('#working').hidden = true;
  }
}

function sorry(text) {
  home();
  note(text, 9000);
}

function home() {
  job++;
  ctx = null;
  view.gauge = null;
  $('#reading').hidden = true;
  $('#start').hidden = false;
  scrollTo(0, 0);
}

function say(text) {
  const c = $('#caption');
  c.textContent = text;
  c.hidden = !text;
}

function lay(id) {
  view.lay(id);
  const g = GAUGES.find((q) => q.id === id);
  $$('#gauges [data-gauge]').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.gauge === id);
    if (b.dataset.gauge === id && innerWidth <= 900) b.parentElement.scrollTo({ left: b.offsetLeft - 40, behavior: 'smooth' });
  });
  say(g ? g.say(ctx.r) : '');
}

async function open(blob, sample = false, edges = null) {
  let pic;
  try {
    pic = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    const heic = /hei[cf]/i.test(`${blob.type} ${blob.name || ''}`);
    note(heic ? 'This browser cannot open HEIC photos. Send it as a JPEG, or take a screenshot of it.' : 'That file is not a picture I can open.', 9000);
    return;
  }
  const k = Math.min(1, MOST / Math.max(pic.width, pic.height));
  const c = document.createElement('canvas');
  c.width = Math.round(pic.width * k);
  c.height = Math.round(pic.height * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(pic, 0, 0, c.width, c.height);
  const opts = edges ? { outline: { quad: edges.map(([x, y]) => [x * c.width, y * c.height]), sides: [0, 1, 0, 1], found: true } } : {};
  read(c, opts, false, sample);
}

// ------------------------------------------------------------ first screen

// the last two carry their sheet edges, because a patterned table shows around them
const SAMPLES = [
  [letterS, letter, 'a thank-you letter'],
  [listS, list, 'a list in a notebook', [[0.166, 0.05], [0.9, 0.025], [0.918, 0.988], [0.186, 0.99]]],
  [psalmS, psalm, 'a verse on a card', [[0.142, 0.006], [0.872, 0.006], [0.938, 0.993], [0.107, 0.993]]],
];
setupPad((canvas, opts) => read(canvas, opts, true));
for (const [small, big, name, edges] of SAMPLES) {
  const b = el(`<button data-touch aria-label="Read ${name}"><img src="${small}" alt=""></button>`);
  b.addEventListener('click', async () => {
    // data: address to file, without a network call
    const bytes = Uint8Array.from(atob(big.split(',')[1]), (q) => q.charCodeAt(0));
    open(new Blob([bytes], { type: 'image/jpeg' }), true, edges);
  });
  $('#samples').append(b);
}
$('#pick').addEventListener('click', () => $('#file').click());
$('#shoot').addEventListener('click', () => $('#camera').click());
$('#shoot').hidden = !matchMedia('(pointer: coarse)').matches;
for (const id of ['#file', '#camera']) $(id).addEventListener('change', (e) => {
  if (e.target.files[0]) open(e.target.files[0]);
  e.target.value = '';
});
addEventListener('dragover', (e) => { e.preventDefault(); $('#pad').classList.add('over'); });
addEventListener('dragleave', () => $('#pad').classList.remove('over'));
addEventListener('drop', (e) => {
  e.preventDefault();
  $('#pad').classList.remove('over');
  if (e.dataTransfer.files[0]) open(e.dataTransfer.files[0]);
});
addEventListener('paste', (e) => {
  const f = [...e.clipboardData.files].find((q) => q.type.startsWith('image/'));
  if (f) open(f);
});

// ----------------------------------------------------------- page controls

$('#again').addEventListener('click', home);
$('#fit').addEventListener('click', () => view.look(null));
$('#fix').addEventListener('click', () => corners());

function corners() {
  const { canvas, r, sample } = ctx;
  const box = $('#corners');
  box.hidden = false;
  const show = $('canvas', box);
  const svg = $('svg', box);
  const stage = $('.stage', box);
  const k = Math.min((stage.clientWidth - 50) / canvas.width, (stage.clientHeight - 40) / canvas.height);
  show.width = Math.round(canvas.width * k);
  show.height = Math.round(canvas.height * k);
  show.getContext('2d').drawImage(canvas, 0, 0, show.width, show.height);
  const start = r.outline.found ? r.outline.quad : [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]].map(([x, y]) => [x * canvas.width, y * canvas.height]);
  const q = start.map(([x, y]) => [x * k, y * k]);
  const names = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
  svg.innerHTML = `<polygon fill="#ffd21f" fill-opacity=".4" stroke="#14202b" stroke-width="2"/>${names.map((n) => `<circle r="15" fill="#009fd0" stroke="#14202b" stroke-width="2" tabindex="0" role="button" aria-label="${n} corner, move with arrow keys" style="cursor:grab"/>`).join('')}`;
  const dots = $$('circle', svg);
  const draw = () => {
    $('polygon', svg).setAttribute('points', q.map((p) => p.join(',')).join(' '));
    dots.forEach((d, i) => { d.setAttribute('cx', q[i][0]); d.setAttribute('cy', q[i][1]); });
  };
  const put = (i, x, y) => { q[i] = [clamp(x, 0, show.width), clamp(y, 0, show.height)]; draw(); };
  dots.forEach((d, i) => {
    d.addEventListener('pointerdown', (e) => d.setPointerCapture(e.pointerId));
    d.addEventListener('pointermove', (e) => {
      if (!d.hasPointerCapture(e.pointerId)) return;
      const b = svg.getBoundingClientRect();
      put(i, e.clientX - b.left, e.clientY - b.top);
    });
    d.addEventListener('keydown', (e) => {
      const s = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key];
      if (s) { e.preventDefault(); put(i, q[i][0] + s[0], q[i][1] + s[1]); }
    });
  });
  draw();
  dots[0].focus();
  const close = () => { box.hidden = true; $('#fix').focus(); };
  box.onkeydown = (e) => e.key === 'Escape' && close();
  $('#nofix').onclick = close;
  $('#dofix').onclick = () => {
    close();
    const [w, h] = $('select', box).value.split(',').map(Number);
    const quad = q.map(([x, y]) => [x / k, y / k]);
    read(canvas, { ...(w ? { paper: { w, h } } : {}), wholeSheet: true, trustOutline: true, outline: { quad, sides: [1, 1, 1, 1], found: true } }, false, sample);
  };
}
