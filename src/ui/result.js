// Everything to the right of the page: the answer, the levels, the lab,
// where this hand sits among others, what would help, and how far to trust it.
import { ASKS, BOOKS, RULES, SIGNS } from '../model/rulebook.js';
import { reason, worthAsking } from '../model/reason.js';
import { readSignature } from '../engine/analyse.js';
import checks from '../model/checks.json';
import { $, $$, el, TONE } from './util.js';
import { GAUGES } from './overlay.js';
import { vials, openBalance } from './vials.js';
import { lab } from './lab.js';

export function showResult(ctx) {
  const { r, view, norms } = ctx;
  const out = $('#out');
  if (!ctx.obs) ctx.obs = { ...r.obs };
  const result = reason(ctx.obs, norms);
  ctx.result = result;
  const sure = result.traits.filter((t) => t.verdict === 'settled').sort((a, b) => Math.abs(b.at) - Math.abs(a.at));
  out.innerHTML = `
    ${r.check.level === 'thin' ? '<p class="small" style="margin-bottom:14px">A short sample. Twice as many words would steady this.</p>' : ''}
    <div class="words">${sure.map((t) => `<button data-id="${t.id}" style="--tone:${TONE[t.group]}">${t.at > 0 ? t.high : t.low}</button>`).join('') || '<h2>This page keeps its secrets.</h2>'}</div>
    <p class="small" style="margin-top:12px">${sure.length ? `What the handwriting books would say about ${ctx.sample ? 'this writer' : 'you'}. Tap one to see the ink on the scale.` : 'No trait has enough evidence on one side. Tap a level to see why.'}</p>
    <div class="vials">${vials(result)}</div>
    <section id="lab"></section>
    <section id="sit"><h2>${ctx.sample ? 'This hand' : 'You'}, among ${checks.photos} real pages.</h2><div class="rows"></div></section>
    <section id="more"><h2>What would tell us more.</h2><div class="asks"></div></section>
    <section id="proof"><h2>Should you believe it?</h2><div class="proof"></div></section>
    <section id="how">${method()}</section>
    <now-you-know>
      <p>Your hand is steady. Nine times in ten, a ruler alone can pick your second page out of a pile of 280.</p>
      <p>One stroke never decides anything. The books only trust signs that agree.</p>
      <p>Handwriting shows who wrote it far better than what they are like.</p>
    </now-you-know>`;
  const open = (id, jump) => {
    const btn = $(`.vials .vial[data-id="${id}"]`, out);
    const slot = btn.parentElement;
    const was = btn.getAttribute('aria-expanded') === 'true';
    $$('.balance', out).forEach((b) => b.remove());
    $$('.vials .vial', out).forEach((b) => b.setAttribute('aria-expanded', 'false'));
    // undo any evidence taken off the scale
    for (const t of result.traits) $(`.vials .vial[data-id="${t.id}"] .tube u`, out).style.left = `${50 + 44 * t.at}%`;
    if (was && !jump) {
      ctx.lay(null);
      view.look(null);
      return;
    }
    btn.setAttribute('aria-expanded', 'true');
    openBalance(slot, result.traits.find((t) => t.id === id), ctx);
    if (jump) btn.scrollIntoView({ block: innerWidth > 900 ? 'center' : 'start', behavior: 'smooth' });
  };
  $$('.words button', out).forEach((b) => b.addEventListener('click', () => open(b.dataset.id, true)));
  $$('.vials .vial', out).forEach((b) => b.addEventListener('click', () => open(b.dataset.id)));
  if (!lab($('#lab', out), r, view.ink, { obs: ctx.obs }, norms)) $('#lab', out).remove();
  sit($('#sit .rows', out), r, norms);
  asks($('#more', out), ctx, result);
  proof($('#proof .proof', out));
}

// ---------------------------------------------------- among other pages

const ROWS = [
  ['slant', 'Leans back', 'Leans right'], ['sizeMm', 'Small', 'Large'], ['wordGap', 'Words close', 'Words far apart'], ['joined', 'Separate letters', 'Joined up'],
  ['roundness', 'Angular', 'Round'], ['upper', 'Short tops', 'Tall tops'], ['lower', 'Short tails', 'Long tails'], ['sizeVar', 'Even', 'Jumpy'],
];

function sit(host, r, norms) {
  for (const [k, lo, hi] of ROWS) {
    const v = r.obs[k];
    const n = norms[k];
    if (!v || !n) continue;
    const a = n.at(0.01);
    const b = n.at(0.99);
    const X = (x) => 6 + (588 * (Math.max(a, Math.min(b, x)) - a)) / (b - a);
    // one stroke for every fourth page of a hundred, placed at its real value
    let s = '';
    for (let q = 1; q < 100; q++) s += `<path d="M${X(n.at(q / 100)).toFixed(1)} 12V34"/>`;
    const rank = Math.round(100 * n.rank(v.value));
    host.append(el(`<div class="row"><div class="top"><span>${lo}</span><span>${hi}</span></div>
      <svg viewBox="0 0 600 46" preserveAspectRatio="none" role="img" aria-label="Further towards ${hi.toLowerCase()} than ${rank} of 100 pages"><g stroke="#8fa3ae" stroke-width="1.5">${s}</g><rect x="${(X(v.value) - 5).toFixed(1)}" y="2" width="10" height="42" fill="var(--m)" stroke="var(--ink)" stroke-width="1.500"/><title>Further towards ${hi.toLowerCase()} than ${rank} of 100 pages</title></svg></div>`));
  }
}

// ------------------------------------------------ what else would help

function asks(section, ctx, result) {
  const host = $('.asks', section);
  const list = worthAsking(result, ctx.obs, ctx.norms, ASKS).filter((a) => !(a.id === 'edges' && ctx.pad) && !(a.id === 'ridges' && (ctx.pad || ctx.obs.ridges)) && !(a.id === 'sign' && ctx.obs.signSize)).slice(0, 3);
  if (!list.length) return section.remove();
  for (const a of list) {
    const box = el(`<div class="ask"><p>${a.ask}</p><p>${a.how}</p></div>`);
    const set = (buttons) => {
      const row = el('<div class="set"></div>');
      for (const [text, act] of buttons) {
        const b = el(`<button data-touch>${text}</button>`);
        b.addEventListener('click', act);
        row.append(b);
      }
      box.append(row);
    };
    const ridges = (v) => () => {
      ctx.obs.ridges = { value: v, sd: 0.05, n: 40, quality: 1 };
      ctx.redo();
    };
    if (a.id === 'ridges') set([['Smooth', ridges(0)], ['A little', ridges(0.5)], ['Deep ridges', ridges(1)]]);
    if (a.id === 'edges') set([['Mark the corners', () => $('#fix').click()], ['New photo', () => $('#pick').click()]]);
    if (a.id === 'more' || a.id === 'plain') set([['New photo', () => $('#pick').click()]]);
    if (a.id === 'sign') {
      set([['Draw a box around it', () => {
        ctx.lay(null);
        ctx.say('Drag a box around your signature');
        if (innerWidth <= 900) $('#view').scrollIntoView();
        ctx.view.askBox((b) => {
          ctx.say('');
          const s = readSignature(ctx.r.words, b, ctx.r.xh);
          if (!s) return ctx.say('No words inside that box');
          ctx.obs.signSize = { value: s.signSize, sd: 0.08, n: 12, quality: 0.8 };
          if (s.signLean !== undefined) ctx.obs.signLean = { value: s.signLean, sd: 4, n: 12, quality: 0.8 };
          ctx.redo();
        });
      }]]);
    }
    host.append(box);
  }
}

// ------------------------------------------------- how far to trust it

function proof(host) {
  const pts = checks.slant.map(([a, b]) => [Math.max(-32, Math.min(52, a)), Math.max(-32, Math.min(52, b))]);
  const X = (v) => 26 + ((v + 32) * 264) / 84;
  const Y = (v) => 274 - ((v + 32) * 264) / 84;
  const dots = pts.map(([a, b]) => `<circle cx="${X(a).toFixed(1)}" cy="${Y(b).toFixed(1)}" r="4.500" fill="var(--c)" fill-opacity=".75" stroke="#fff" stroke-width="1"><title>${Math.round(a)}° and ${Math.round(b)}°</title></circle>`).join('');
  host.append(el(`<div><svg viewBox="0 0 300 300" role="img" aria-label="Lean of ${pts.length} writers on two different pages. The dots hug the diagonal."><path d="M${X(-32)} ${Y(-32)}L${X(52)} ${Y(52)}" stroke="#b9c8d0" stroke-width="1.5"/><path d="M26 10V274H290" fill="none" stroke="var(--ink)" stroke-width="1.5"/>${dots}<text x="290" y="293" text-anchor="end" font-size="14">lean on page one</text><text x="16" y="12" text-anchor="end" font-size="14" transform="rotate(-90 16 12)">lean on page two</text></svg>
    <p>The ruler: yes. ${pts.length} people wrote two pages each, and it read the same hand twice.</p></div>`));
  // Tett & Palmer 1997: 119 predictions, 6 came true, 5 came out backwards
  let g = '';
  for (let i = 0; i < 119; i++) {
    const x = 20 + (i % 11) * 26;
    const y = 16 + Math.floor(i / 11) * 26;
    g += i < 6 ? `<circle cx="${x}" cy="${y}" r="10" fill="var(--g)" stroke="var(--ink)" stroke-width="1.5"/>` : i < 11 ? `<g><circle cx="${x}" cy="${y}" r="10" fill="var(--m)"/><path d="M${x - 5} ${y - 5}l10 10m0-10l-10 10" stroke="#fff" stroke-width="2.500"/></g>` : `<circle cx="${x}" cy="${y}" r="9" fill="none" stroke="#a9bac3" stroke-width="1.5"/>`;
  }
  host.append(el(`<div><svg viewBox="0 0 300 300" role="img" aria-label="119 predictions: 6 came true, 5 came out backwards, 108 showed nothing">${g}</svg>
    <p>The meaning: hardly. Scientists tested 119 such predictions. 6 came true, 5 came out backwards.</p></div>`));
}

function method() {
  const book = Object.values(BOOKS).map((b) => `<li>${b.full}</li>`).join('');
  return `<details><summary>How it measures</summary><p>The page is flattened, the ink is lifted off the paper, and every word is traced as thin pen paths. Then it is geometry: angles, heights, gaps, loops, dots and crossings. The same page always gives the same numbers. There is no AI in it.</p>
    <p>On pages with known answers the lean is right to about 1.5° and letter height to about 0.1 mm. In photos of real notes it finds 9 of 10 word breaks. Shown one page from each of ${checks.writers} writers and a second page to match, it picked the right writer first in ${checks.found} of ${checks.tries} tries (89% on writers it had never been tuned on). t-bars in photos are its weak spot: it misses some.</p></details>
  <details><summary>How it decides</summary><p>${Object.keys(SIGNS).length} signs feed ${RULES.length} rules, each with a page number in a book. Signs made by one movement of the hand share their weight, so nothing is counted twice. Then the whole page is measured again 240 times with its own error added. A trait is called settled only if two different kinds of evidence agree and at least 88% of those repeats land on the same side. Otherwise the level stays open.</p></details>
  <details><summary>What it leaves out on purpose</summary><p>The books also claim to see illness, crime, dishonesty and sexuality in handwriting. There is no good evidence for any of it and it can hurt people, so none of it is here. Please do not use this to hire, judge or diagnose anyone.</p></details>
  <details><summary>Sources</summary><ul>${book}
    <li><a href="https://cris.huji.ac.il/en/publications/the-predictive-validity-of-graphological-inferences-a-meta-analyt/">Neter &amp; Ben-Shakhar 1989</a>, 17 studies of graphologists: about as good as people without training</li>
    <li><a href="https://acnpsearch.tweb-dev.unibo.it/singlejournalindex/2420675">Tett &amp; Palmer 1997</a>, the 119 predictions above</li>
    <li><a href="https://doi.org/10.2466/PR0.105.F.1255-1268">Dazzi &amp; Pedrabissi 2009</a>, no link with a standard personality test</li>
    <li>Pages to compare with: <a href="https://github.com/GoodNotes/GNHK-dataset">GNHK</a> (Lee, Chung &amp; Lee 2021, CC BY 4.0, also the three sample pages) and the IAM Handwriting Database</li>
    <li>Lettering: Routed Gothic by Darren Embry, SIL Open Font License</li></ul></details>`;
}

export function gaugeBar(ctx) {
  const bar = $('#gauges');
  bar.replaceChildren();
  for (const g of GAUGES) {
    if (!g.has(ctx.r)) continue;
    const b = el(`<button data-gauge="${g.id}" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${g.icon}</svg>${g.name}</button>`);
    b.addEventListener('click', () => {
      const on = ctx.view.gauge === g.id;
      ctx.view.look(null);
      ctx.lay(on ? null : g.id);
    });
    bar.append(b);
  }
  if (ctx.pad) return;
  const b = el('<button data-photo aria-pressed="false">Photo</button>');
  b.addEventListener('click', () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', on);
    ctx.view.showPhoto(on);
  });
  bar.append(b);
}
