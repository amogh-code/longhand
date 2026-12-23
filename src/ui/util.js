export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const mid = (list) => {
  const v = list.slice().sort((a, b) => a - b);
  return v.length ? v[v.length >> 1] : 0;
};

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export const calm = matchMedia('(prefers-reduced-motion: reduce)');

// moves with weight, using the spring every project shares
export function spring(from, to, onUpdate) {
  if (window.Amogh) return window.Amogh.spring({ from, to, onUpdate });
  onUpdate(to);
  return { to: onUpdate, stop() {} };
}

let timer;
export function note(text, ms = 5200) {
  const n = $('#note');
  n.textContent = text;
  n.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (n.hidden = true), ms);
}

export const TONE = { heart: 'var(--m)', people: 'var(--y)', mind: 'var(--c)', drive: 'var(--g)', self: 'var(--v)' };
export const RAD = Math.PI / 180;
