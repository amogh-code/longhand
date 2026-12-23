// Image basics. Everything works on flat typed arrays, so the same code runs
// in a browser worker and in Node for the tests.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function median(values) {
  const n = values.length;
  if (!n) return NaN;
  const a = Float64Array.from(values).sort();
  return n & 1 ? a[n >> 1] : (a[(n >> 1) - 1] + a[n >> 1]) / 2;
}

export function quantile(values, q) {
  const n = values.length;
  if (!n) return NaN;
  const a = Float64Array.from(values).sort();
  const p = clamp(q, 0, 1) * (n - 1);
  const i = Math.floor(p);
  return i + 1 < n ? a[i] + (p - i) * (a[i + 1] - a[i]) : a[i];
}

export const mean = (v) => {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i];
  return v.length ? s / v.length : NaN;
};

export function std(v) {
  if (v.length < 2) return 0;
  const m = mean(v);
  let s = 0;
  for (let i = 0; i < v.length; i++) s += (v[i] - m) ** 2;
  return Math.sqrt(s / (v.length - 1));
}

// Median absolute deviation, scaled to match a standard deviation.
export function mad(v) {
  if (v.length < 2) return 0;
  const m = median(v);
  return 1.4826 * median(Float64Array.from(v, (x) => Math.abs(x - m)));
}

export function weightedMedian(values, weights) {
  const idx = Array.from(values.keys()).sort((a, b) => values[a] - values[b]);
  let total = 0;
  for (const i of idx) total += weights[i];
  let run = 0;
  for (const i of idx) {
    run += weights[i];
    if (run >= total / 2) return values[i];
  }
  return NaN;
}

// ---------------------------------------------------------------- resampling

// Shrink an RGBA image by averaging whole pixels. Returns RGB floats 0..255.
export function shrinkRGBA(rgba, w, h, nw, nh) {
  const out = new Float32Array(nw * nh * 3);
  const sx = w / nw;
  const sy = h / nh;
  for (let y = 0; y < nh; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(h, Math.floor((y + 1) * sy)));
    for (let x = 0; x < nw; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(w, Math.floor((x + 1) * sx)));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let yy = y0; yy < y1; yy++) {
        let p = (yy * w + x0) * 4;
        for (let xx = x0; xx < x1; xx++, p += 4) {
          r += rgba[p];
          g += rgba[p + 1];
          b += rgba[p + 2];
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      const o = (y * nw + x) * 3;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
    }
  }
  return out;
}

// Shrink by a whole-number factor before warping, so that the bilinear warp
// never skips source pixels.
export function prefilter(rgba, w, h, factor) {
  const f = Math.max(1, Math.floor(factor));
  if (f === 1) {
    const out = new Uint8Array(w * h * 3);
    for (let i = 0, p = 0, o = 0; i < w * h; i++, p += 4, o += 3) {
      out[o] = rgba[p];
      out[o + 1] = rgba[p + 1];
      out[o + 2] = rgba[p + 2];
    }
    return { data: out, w, h, f };
  }
  const nw = Math.floor(w / f);
  const nh = Math.floor(h / f);
  const out = new Uint8Array(nw * nh * 3);
  const n = f * f;
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let yy = 0; yy < f; yy++) {
        let p = ((y * f + yy) * w + x * f) * 4;
        for (let xx = 0; xx < f; xx++, p += 4) {
          r += rgba[p];
          g += rgba[p + 1];
          b += rgba[p + 2];
        }
      }
      const o = (y * nw + x) * 3;
      out[o] = r / n + 0.5;
      out[o + 1] = g / n + 0.5;
      out[o + 2] = b / n + 0.5;
    }
  }
  return { data: out, w: nw, h: nh, f };
}

// Resample through a 3x3 matrix that maps output pixels to source pixels.
// Pixels that fall outside the source get value `outside` (or the nearest
// edge pixel when `outside` is null) and are flagged in `valid`.
export function warpRGB(src, m, nw, nh) {
  const { data, w, h, f } = src;
  const out = new Uint8Array(nw * nh * 3);
  const valid = new Uint8Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = m[6] * px + m[7] * py + m[8];
      const u = (m[0] * px + m[1] * py + m[2]) / d / f - 0.5;
      const v = (m[3] * px + m[4] * py + m[5]) / d / f - 0.5;
      const i = y * nw + x;
      if (u > -1 && v > -1 && u < w && v < h) valid[i] = 1;
      const cu = clamp(u, 0, w - 1.001);
      const cv = clamp(v, 0, h - 1.001);
      const x0 = cu | 0;
      const y0 = cv | 0;
      const fx = cu - x0;
      const fy = cv - y0;
      const p = (y0 * w + x0) * 3;
      const q = p + w * 3;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      const o = i * 3;
      out[o] = data[p] * w00 + data[p + 3] * w10 + data[q] * w01 + data[q + 3] * w11 + 0.5;
      out[o + 1] = data[p + 1] * w00 + data[p + 4] * w10 + data[q + 1] * w01 + data[q + 4] * w11 + 0.5;
      out[o + 2] = data[p + 2] * w00 + data[p + 5] * w10 + data[q + 2] * w01 + data[q + 5] * w11 + 0.5;
    }
  }
  return { data: out, valid, w: nw, h: nh };
}

// ------------------------------------------------------------------- filters

// Box blur along one axis with an arbitrary radius; edges use the pixels that
// exist. Three passes are close enough to a Gaussian for our purposes.
function boxPass(src, dst, w, h, r, horizontal) {
  if (horizontal) {
    for (let y = 0; y < h; y++) {
      const base = y * w;
      let sum = 0;
      let n = 0;
      for (let x = 0; x <= Math.min(r, w - 1); x++) {
        sum += src[base + x];
        n++;
      }
      for (let x = 0; x < w; x++) {
        dst[base + x] = sum / n;
        const add = x + r + 1;
        const drop = x - r;
        if (add < w) {
          sum += src[base + add];
          n++;
        }
        if (drop >= 0) {
          sum -= src[base + drop];
          n--;
        }
      }
    }
  } else {
    const sum = new Float64Array(w);
    let n = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) {
      const base = y * w;
      for (let x = 0; x < w; x++) sum[x] += src[base + x];
      n++;
    }
    for (let y = 0; y < h; y++) {
      const base = y * w;
      for (let x = 0; x < w; x++) dst[base + x] = sum[x] / n;
      const add = y + r + 1;
      const drop = y - r;
      if (add < h) {
        const b = add * w;
        for (let x = 0; x < w; x++) sum[x] += src[b + x];
        n++;
      }
      if (drop >= 0) {
        const b = drop * w;
        for (let x = 0; x < w; x++) sum[x] -= src[b + x];
        n--;
      }
    }
  }
}

export function gaussian(src, w, h, sx, sy) {
  let a = Float32Array.from(src);
  let b = new Float32Array(w * h);
  const radius = (s) => Math.max(0, Math.round((Math.sqrt(4 * s * s + 1) - 1) / 2));
  const rx = radius(sx);
  const ry = radius(sy);
  for (let i = 0; i < 3; i++) {
    if (rx > 0) {
      boxPass(a, b, w, h, rx, true);
      [a, b] = [b, a];
    }
    if (ry > 0) {
      boxPass(a, b, w, h, ry, false);
      [a, b] = [b, a];
    }
  }
  return a;
}

// Separable sliding-window maximum.
export function maxFilter(src, w, h, r) {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const q = new Int32Array(Math.max(w, h));
  for (let y = 0; y < h; y++) {
    const base = y * w;
    let head = 0;
    let tail = 0;
    for (let x = 0; x < w + r; x++) {
      if (x < w) {
        const v = src[base + x];
        while (tail > head && src[base + q[tail - 1]] <= v) tail--;
        q[tail++] = x;
      }
      const c = x - r;
      if (c >= 0) {
        while (q[head] < c - r) head++;
        tmp[base + c] = src[base + q[head]];
      }
    }
  }
  for (let x = 0; x < w; x++) {
    let head = 0;
    let tail = 0;
    for (let y = 0; y < h + r; y++) {
      if (y < h) {
        const v = tmp[y * w + x];
        while (tail > head && tmp[q[tail - 1] * w + x] <= v) tail--;
        q[tail++] = y;
      }
      const c = y - r;
      if (c >= 0) {
        while (q[head] < c - r) head++;
        out[c * w + x] = tmp[q[head] * w + x];
      }
    }
  }
  return out;
}

export function bilinear(map, mw, mh, u, v) {
  const x = clamp(u, 0, mw - 1);
  const y = clamp(v, 0, mh - 1);
  const x0 = Math.min(mw - 1, x | 0);
  const y0 = Math.min(mh - 1, y | 0);
  const x1 = Math.min(mw - 1, x0 + 1);
  const y1 = Math.min(mh - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  return (
    (map[y0 * mw + x0] * (1 - fx) + map[y0 * mw + x1] * fx) * (1 - fy) +
    (map[y1 * mw + x0] * (1 - fx) + map[y1 * mw + x1] * fx) * fy
  );
}

// ------------------------------------------------------ connected components

// Labels 8-connected ink. Returns label image (0 = paper) and one record per
// component. Two-pass union-find on horizontal runs, which keeps it fast.
export function components(bin, w, h) {
  const labels = new Int32Array(w * h);
  const parent = [0];
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  for (let y = 0; y < h; y++) {
    const base = y * w;
    for (let x = 0; x < w; x++) {
      if (!bin[base + x]) continue;
      let l = 0;
      if (x > 0 && labels[base + x - 1]) l = labels[base + x - 1];
      if (y > 0) {
        const up = base - w;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const u = labels[up + xx];
          if (!u) continue;
          if (!l) l = u;
          else if (u !== l) {
            const a = find(l);
            const b = find(u);
            if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
          }
        }
      }
      if (!l) {
        l = parent.length;
        parent.push(l);
      }
      labels[base + x] = l;
    }
  }
  const remap = new Int32Array(parent.length);
  const list = [];
  for (let y = 0; y < h; y++) {
    const base = y * w;
    for (let x = 0; x < w; x++) {
      const l = labels[base + x];
      if (!l) continue;
      const root = find(l);
      let id = remap[root];
      if (!id) {
        id = list.length + 1;
        remap[root] = id;
        list.push({ id, x0: x, x1: x, y0: y, y1: y, area: 0, sx: 0, sy: 0 });
      }
      labels[base + x] = id;
      const c = list[id - 1];
      if (x < c.x0) c.x0 = x;
      if (x > c.x1) c.x1 = x;
      if (y > c.y1) c.y1 = y;
      c.area++;
      c.sx += x;
      c.sy += y;
    }
  }
  for (const c of list) {
    c.cx = c.sx / c.area;
    c.cy = c.sy / c.area;
    c.w = c.x1 - c.x0 + 1;
    c.h = c.y1 - c.y0 + 1;
  }
  return { labels, list };
}

// Holes: 4-connected paper regions that do not reach the border of the box.
// Works on a cut-out mask so each piece of writing can be handled alone.
export function holes(mask, w, h) {
  const lab = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const out = [];
  let next = 0;
  for (let s = 0; s < w * h; s++) {
    if (mask[s] || lab[s]) continue;
    next++;
    let top = 0;
    stack[top++] = s;
    lab[s] = next;
    let border = false;
    let area = 0;
    let x0 = w;
    let x1 = 0;
    let y0 = h;
    let y1 = 0;
    let sx = 0;
    let sy = 0;
    while (top) {
      const p = stack[--top];
      const x = p % w;
      const y = (p / w) | 0;
      area++;
      sx += x;
      sy += y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      if (x > 0 && !mask[p - 1] && !lab[p - 1]) {
        lab[p - 1] = next;
        stack[top++] = p - 1;
      }
      if (x < w - 1 && !mask[p + 1] && !lab[p + 1]) {
        lab[p + 1] = next;
        stack[top++] = p + 1;
      }
      if (y > 0 && !mask[p - w] && !lab[p - w]) {
        lab[p - w] = next;
        stack[top++] = p - w;
      }
      if (y < h - 1 && !mask[p + w] && !lab[p + w]) {
        lab[p + w] = next;
        stack[top++] = p + w;
      }
    }
    if (!border) {
      out.push({ label: next, area, x0, x1, y0, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, cx: sx / area, cy: sy / area });
    }
  }
  return { list: out, labels: lab };
}

// Exact squared distance to the nearest zero pixel (Felzenszwalb).
export function distanceSq(mask, w, h) {
  const INF = 1e9;
  const g = new Float32Array(w * h);
  for (let x = 0; x < w; x++) {
    let d = INF;
    for (let y = 0; y < h; y++) {
      d = mask[y * w + x] ? d + 1 : 0;
      g[y * w + x] = d;
    }
    d = INF;
    for (let y = h - 1; y >= 0; y--) {
      d = mask[y * w + x] ? d + 1 : 0;
      if (d < g[y * w + x]) g[y * w + x] = d;
    }
  }
  const out = new Float32Array(w * h);
  const v = new Int32Array(w);
  const z = new Float64Array(w + 1);
  const f = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    const base = y * w;
    for (let x = 0; x < w; x++) f[x] = Math.min(INF, g[base + x] * g[base + x]);
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < w; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < w; q++) {
      while (z[k + 1] < q) k++;
      out[base + q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  }
  return out;
}

// Guo-Hall thinning to one-pixel centre lines. Input is a small mask with an
// empty one-pixel frame.
export function thin(mask, w, h) {
  const a = Uint8Array.from(mask);
  let ink = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) if (a[y * w + x]) ink.push(y * w + x);
  }
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 200) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      const drop = [];
      for (const p of ink) {
        if (!a[p]) continue;
        const p2 = a[p - w];
        const p3 = a[p - w + 1];
        const p4 = a[p + 1];
        const p5 = a[p + w + 1];
        const p6 = a[p + w];
        const p7 = a[p + w - 1];
        const p8 = a[p - 1];
        const p9 = a[p - w - 1];
        const c =
          (!p2 & (p3 | p4)) + (!p4 & (p5 | p6)) + (!p6 & (p7 | p8)) + (!p8 & (p9 | p2));
        if (c !== 1) continue;
        const n1 = (p9 | p2) + (p3 | p4) + (p5 | p6) + (p7 | p8);
        const n2 = (p2 | p3) + (p4 | p5) + (p6 | p7) + (p8 | p9);
        const n = Math.min(n1, n2);
        if (n < 2 || n > 3) continue;
        const m = pass === 0 ? (p6 | p7 | !p9) & p8 : (p2 | p3 | !p5) & p4;
        if (m) continue;
        drop.push(p);
      }
      if (drop.length) {
        changed = true;
        for (const p of drop) a[p] = 0;
      }
    }
    if (changed) ink = ink.filter((p) => a[p]);
  }
  return a;
}

// ------------------------------------------------------------ robust fitting

// Weighted least squares for y = a + b x (+ c x^2).
export function polyfit(xs, ys, ws, degree) {
  const n = degree + 1;
  const A = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (let i = 0; i < xs.length; i++) {
    const w = ws ? ws[i] : 1;
    const p = [1];
    for (let k = 1; k < n; k++) p.push(p[k - 1] * xs[i]);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) A[r][c] += w * p[r] * p[c];
      A[r][n] += w * p[r] * ys[i];
    }
  }
  for (let r = 0; r < n; r++) A[r][r] += 1e-9;
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[best][c])) best = r;
    [A[c], A[best]] = [A[best], A[c]];
    const d = A[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / d;
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  return Array.from({ length: n }, (_, i) => A[i][n] / (A[i][i] || 1e-12));
}

// Theil-Sen style line, safe with up to about 40 % outliers.
export function robustLine(xs, ys) {
  const n = xs.length;
  if (n < 2) return [n ? ys[0] : 0, 0];
  const slopes = [];
  const step = Math.max(1, Math.floor((n * (n - 1)) / 2 / 20000));
  let k = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (k++ % step) continue;
      const dx = xs[j] - xs[i];
      if (Math.abs(dx) > 1e-6) slopes.push((ys[j] - ys[i]) / dx);
    }
  }
  const b = slopes.length ? median(slopes) : 0;
  const a = median(ys.map((y, i) => y - b * xs[i]));
  return [a, b];
}

// ------------------------------------------------------------- 3x3 matrices

export function matMul(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return o;
}

export function matInv(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    A / det,
    (c * h - b * i) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    (c * d - a * f) / det,
    C / det,
    (b * g - a * h) / det,
    (a * e - b * d) / det,
  ];
}

export function apply(m, x, y) {
  const d = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / d, (m[3] * x + m[4] * y + m[5]) / d];
}

// Homography taking four points to four points.
export function homography(from, to) {
  const A = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i];
    const [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  const n = 8;
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[best][c])) best = r;
    [A[c], A[best]] = [A[best], A[c]];
    const d = A[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c] / d;
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
    }
  }
  const s = A.map((row, i) => row[n] / (row[i] || 1e-12));
  return [s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], 1];
}

// ------------------------------------------------------------------- random

// Small seeded generator: the same page always gives the same report.
export function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
