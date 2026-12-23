// node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import { analyse } from '../src/engine/analyse.js';
import { makeNorms, presence, reason, tipping, worthAsking } from '../src/model/reason.js';
import { ASKS, BOOKS, FAMILIES, RULES, SIGNS, TRAITS } from '../src/model/rulebook.js';

const norms = makeNorms(JSON.parse(fs.readFileSync('src/model/norms.json')));
async function load(file) {
  const { data, info } = await sharp(file).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { rgba: new Uint8ClampedArray(data), W: info.width, H: info.height };
}
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: read ${a}, true ${b}`);

// Pages set in handwriting typefaces, so the truth is known. Limits are the
// worst cases of a larger set (median errors are in the README).
for (const f of fs.readdirSync('test/pages').filter((q) => q.endsWith('.jpg'))) {
  test(`measures a page with known answers: ${f}`, async () => {
    const t = JSON.parse(fs.readFileSync(`test/pages/${f.replace('.jpg', '.json')}`));
    const r = analyse({ ...(await load(`test/pages/${f}`)), opts: { wholeSheet: true, paper: { w: t.paper[0], h: t.paper[1] } } }, norms);
    near(r.m.slant.value, t.lean, 4, 'lean');
    near(r.m.sizeMm.value, t.xh_mm, 0.4, 'letter height');
    near(r.m.lineSlope.value, t.slope_deg, 0.4, 'line slope');
    near(r.m.lineCount.value, t.n_lines, 1, 'lines');
    near(r.m.wordCount.value / t.n_words, 1, 0.05, 'words');
    near(r.m.upper.value, t.asc, 0.25, 'tall strokes');
  });
}

let letter;
test('reads a real photo, the same way twice', async () => {
  const im = await load('samples/letter.jpg');
  letter = analyse(im, norms);
  const again = analyse(im, norms);
  assert.deepEqual(letter.m, again.m);
  assert.deepEqual(reason(letter.obs, norms), reason(again.obs, norms));
  near(letter.m.slant.value, 32, 3, 'lean');
  near(letter.m.lineCount.value, 11, 0, 'lines');
});

test('finds nothing on an empty page', () => {
  const W = 900;
  const H = 1200;
  assert.equal(analyse({ rgba: new Uint8ClampedArray(W * H * 4).fill(236), W, H }, norms).empty, true);
});

test('every rule names real signs, traits and a page in a book', () => {
  const ids = new Set(TRAITS.map((t) => t.id));
  for (const r of RULES) {
    assert.ok(r.src.length && r.src.every(([b, p]) => BOOKS[b] && p > 0));
    assert.ok(r.when.every((s) => SIGNS[s]), r.when.join());
    assert.ok(Object.keys(r.says).every((t) => ids.has(t)));
  }
  for (const s of Object.values(SIGNS)) assert.ok(FAMILIES[s.family]);
});

test('a sign fades in with uncertainty instead of jumping', () => {
  const at = (value, sd) => presence(SIGNS.slantFarRight, { slant: { value, sd } }, norms);
  assert.ok(at(30, 1) > 0.95 && at(0, 1) < 0.01);
  near(at(22.5, 1), 0.5, 0.02, 'on the border');
  assert.ok(at(30, 15) < at(30, 1));
});

test('leaning further right makes a page more expressive, never less', () => {
  let last = -2;
  for (const v of [-20, 0, 15, 30]) {
    const obs = { ...letter.obs, slant: { ...letter.obs.slant, value: v }, upSlant: { ...letter.obs.upSlant, value: v + 20 } };
    const now = reason(obs, norms, { deep: false }).traits.find((t) => t.id === 'express').at;
    assert.ok(now >= last - 1e-9, `${v}: ${now} after ${last}`);
    last = now;
  }
});

test('nothing is settled by one kind of evidence alone', () => {
  const only = reason({ slant: letter.obs.slant, upSlant: letter.obs.upSlant }, norms);
  assert.ok(only.traits.every((t) => t.verdict !== 'settled'));
  assert.ok(reason({}, norms).traits.every((t) => t.verdict === 'open'));
});

test('tipping point really tips, and asks are ranked', () => {
  const r = reason(letter.obs, norms);
  const t = r.traits.find((q) => q.id === 'express');
  const q = tipping(t, letter.obs, norms);
  const after = reason({ ...letter.obs, [q.m]: { ...letter.obs[q.m], value: q.to } }, norms, { deep: false }).traits.find((k) => k.id === 'express');
  assert.notEqual(Math.sign(after.at), Math.sign(t.at));
  const a = worthAsking(r, letter.obs, norms, ASKS);
  assert.ok(a.length && a.every((k, i) => !i || k.gain <= a[i - 1].gain));
});

test('the built page is one file that sends nothing anywhere', () => {
  const page = fs.readFileSync('docs/index.html', 'utf8');
  assert.ok(/Built by/.test(page) && page.includes('Amogh Sai Krishnan'));
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|<script[^>]+src=/.test(page.replace(/data:[^"')]+/g, '')));
});
