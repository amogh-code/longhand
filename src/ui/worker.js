// Runs the engine away from the page, so nothing freezes.
import { analyse } from '../engine/analyse.js';
import { makeNorms } from '../model/reason.js';
import raw from '../model/norms.json';

const norms = makeNorms(raw);

self.onmessage = (e) => {
  const { id, rgba, W, H, opts } = e.data;
  try {
    const r = analyse({ rgba: new Uint8ClampedArray(rgba), W, H, opts }, norms, (step) => self.postMessage({ id, step }));
    self.postMessage({ id, result: r }, r.alpha ? [r.alpha.buffer] : []);
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
