// Eighteen spirit levels and the balance under each.
import { TRAITS, GROUPS, FAMILIES, RULES, SIGNS, BOOKS } from '../model/rulebook.js';
import { weigh, place, tipping } from '../model/reason.js';
import { $, $$, el, TONE } from './util.js';
import { gaugeFor } from './overlay.js';

const spot = (at) => 50 + 44 * Math.max(-1, Math.min(1, at));

export function vial(t, extra = '') {
  const side = t.at > 0 ? 'high' : 'low';
  const is = t.verdict === 'open' ? '' : side;
  const lo = spot(t.lowest ?? t.at);
  const hi = spot(t.highest ?? t.at);
  const word = t.verdict === 'open' ? `${t.low} or ${t.high}: the page does not say` : `${t[side]}${t.verdict === 'leaning' ? ', only leaning' : ''}`;
  return `<button class="vial ${t.verdict}" data-id="${t.id}" style="--tone:${TONE[t.group]}" aria-label="${word}. ${t.about}">
    <span class="ends"><b class="${is === 'low' ? 'is' : ''}">${t.low}</b><b class="${is === 'high' ? 'is' : ''}">${t.high}</b></span>
    <span class="tube" style="display:block"><i style="left:${lo}%;width:${hi - lo}%"></i>${extra}<u style="left:${spot(t.at)}%"></u></span></button>`;
}

export function moveVial(node, t) {
  $('u:not(.was)', node).style.left = `${spot(t.at)}%`;
  node.className = `vial ${t.verdict}`;
  const b = $$('.ends b', node);
  b[0].className = t.verdict !== 'open' && t.at < 0 ? 'is' : '';
  b[1].className = t.verdict !== 'open' && t.at > 0 ? 'is' : '';
}
export const ghost = (at) => `<u class="was" style="left:${spot(at)}%"></u>`;

export function vials(result) {
  return Object.entries(GROUPS).map(([g, name]) => `<h3>${name}</h3>${result.traits.filter((t) => t.group === g).map((t) => `<div class="slot">${vial(t)}</div>`).join('')}`).join('');
}

const pages = (src) => src.map(([b, p]) => `${BOOKS[b].short} p. ${p}`).join(', ');

// cuts a piece of the reader's own ink
export function crop(ink, [x0, y0, x1, y1], ratio = 1.9) {
  let w = x1 - x0;
  let h = y1 - y0;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  if (w / h < ratio) w = h * ratio;
  else h = w / ratio;
  const c = document.createElement('canvas');
  c.width = 260;
  c.height = Math.round(260 / ratio);
  c.getContext('2d').drawImage(ink, cx - w / 2, cy - h / 2, w, h, 0, 0, c.width, c.height);
  return c;
}

export function openBalance(slot, t, ctx) {
  const { view, obs, norms, r } = ctx;
  const parts = t.parts.filter((q) => q.counted > 0.06).slice(0, 9);
  const off = new Set();
  const box = el(`<div class="balance" style="--tone:${TONE[t.group]}">
    <svg class="beam" viewBox="0 0 600 96" aria-hidden="true"><path d="M300 34L286 92H314Z" fill="${'var(--ink)'}"/><g class="arm"><path d="M70 34H530" stroke="var(--ink)" stroke-width="5" stroke-linecap="round"/><path d="M70 34L36 74H104ZM530 34L496 74H564Z" fill="none" stroke="var(--ink)" stroke-width="1.5"/><path d="M30 74H110M490 74H570" stroke="var(--tone)" stroke-width="9"/></g><circle cx="300" cy="34" r="6" fill="#fff" stroke="var(--ink)" stroke-width="2.500"/></svg>
    <p class="why"></p><div class="pans"><div class="pan"></div><div class="pan"></div></div><p class="tip"></p></div>`);
  const pans = $$('.pan', box);
  const why = $('.why', box);
  const total = parts.reduce((a, q) => Math.max(a, q.counted), 0.4);
  const left = parts.filter((q) => q.side < 0).length;
  const wide = (n) => Math.max(1, Math.min(2.2, n / Math.max(1, parts.length - n)));
  $('.pans', box).style.gridTemplateColumns = `${wide(left)}fr ${wide(parts.length - left)}fr`;
  if (!parts.length) why.textContent = 'Nothing on this page speaks for either side.';
  const used = {};
  let first = null;
  for (const q of parts) {
    const rule = RULES[q.rule];
    const sign = SIGNS[rule.when[0]];
    const b = el(`<button class="bit" style="--w:${Math.round(92 + (76 * q.counted) / total)}px"><span>${sign.label}</span></button>`);
    const boxes = r.exhibits[sign.m];
    if (boxes && boxes.length) b.prepend(crop(view.ink, boxes[(used[sign.family] = (used[sign.family] ?? -1) + 1) % boxes.length]));
    b.addEventListener('click', () => {
      $$('.bit', box).forEach((o) => o.classList.toggle('on', o === b));
      const gauge = gaugeFor(sign.m);
      ctx.lay(gauge && gauge.has(r) ? gauge.id : null);
      view.look(boxes);
      why.innerHTML = `${rule.why}.<span>${rule.when.map((w) => SIGNS[w].label).join(' and ')}. ${pages(rule.src)}. <button class="off" style="text-decoration:underline">${off.has(q) ? 'Put it back' : 'Take it off the scale'}</button></span>`;
      $('.off', why).addEventListener('click', (e) => {
        if (off.has(q)) off.delete(q);
        else off.add(q);
        b.style.opacity = off.has(q) ? 0.35 : 1;
        e.target.textContent = off.has(q) ? 'Put it back' : 'Take it off the scale';
        tilt();
      });
    });
    pans[q.side > 0 ? 1 : 0].append(b);
    if (!first && q.side === Math.sign(t.at) && boxes) first = b;
  }
  function tilt() {
    const at = place(weigh(t.parts.filter((q) => !off.has(q)).map((q) => ({ ...q }))), t.zero);
    $('.arm', box).style.transform = `rotate(${(at * 9).toFixed(2)}deg)`;
    $('.tube u', slot).style.left = `${spot(at)}%`;
  }
  slot.append(box);
  requestAnimationFrame(() => requestAnimationFrame(tilt));
  if (t.verdict !== 'open') {
    const turn = tipping(t, obs, norms);
    if (turn) $('.tip', box).textContent = `It would tip the other way ${tipWords(turn)}.`;
  }
  if (first && innerWidth > 900) first.click();
}

const UNIT = {
  slant: (v) => (Math.abs(v) < 2 ? 'if your letters stood upright' : `if your letters leaned ${Math.round(Math.abs(v))}° ${v > 0 ? 'right' : 'back'}`),
  sizeMm: (v) => `if small letters were ${v.toFixed(1)} mm tall`,
  wordGap: (v) => `with ${v.toFixed(1)} letters between words`,
  lineSlope: (v) => (Math.abs(v) < 0.3 ? 'if your lines ran level' : `if your lines ${v > 0 ? 'climbed' : 'sank'} ${Math.abs(v).toFixed(1)}°`),
  ovalOpen: (v) => `with ${Math.round(v * 100)}% of a and o open`,
  barHeight: (v) => `with t-bars at ${Math.round(v * 100)}% of the stem`,
  joined: (v) => `with ${Math.round(v * 100)}% of letters joined`,
};
function tipWords(q) {
  if (UNIT[q.m]) return UNIT[q.m](q.to);
  const s = Object.values(SIGNS).find((k) => k.m === q.m);
  return `with ${q.to > q.from ? 'more' : 'less'} of this: ${FAMILIES[s.family].toLowerCase()}`;
}
export const traitById = (result, id) => result.traits.find((t) => t.id === id) || TRAITS.find((t) => t.id === id);
