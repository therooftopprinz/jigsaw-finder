// SIFT keypoints: Gaussian scale space, DoG extrema and rotation-aligned 4 x 4 x 8 histograms.
// Pure functions over {width, height, data}: shared by the page, the workers and the Node tests.
(root => {
  const { PI, sqrt, exp, atan2, floor, ceil, round, abs, min, max } = Math;
  const SIZE = 128;

  function blur(src, w, h, sigma) {
    const r = ceil(3 * sigma);
    const kernel = new Float32Array(r + 1);
    let sum = 0;
    for (let i = 0; i <= r; i++) sum += (kernel[i] = exp((-i * i) / (2 * sigma * sigma))) * (i ? 2 : 1);
    for (let i = 0; i <= r; i++) kernel[i] /= sum;
    const mid = new Float32Array(src.length);
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        let t = src[i] * kernel[0];
        if (x >= r && x < w - r) for (let j = 1; j <= r; j++) t += kernel[j] * (src[i - j] + src[i + j]);
        else for (let j = 1; j <= r; j++) t += kernel[j] * (src[i - min(x, j)] + src[i + min(w - 1 - x, j)]);
        mid[i] = t;
      }
    }
    // Accumulate whole rows, which is far kinder to the cache than walking columns.
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) out[row + x] = mid[row + x] * kernel[0];
      for (let j = 1; j <= r; j++) {
        const up = max(0, y - j) * w;
        const down = min(h - 1, y + j) * w;
        const k = kernel[j];
        for (let x = 0; x < w; x++) out[row + x] += k * (mid[up + x] + mid[down + x]);
      }
    }
    return out;
  }

  // Luminance. Transparent pixels take the average of nearby opaque ones, so a cut-out piece
  // does not gain strong false features along its silhouette.
  function luminance({ width: w, height: h, data }) {
    const gray = new Float32Array(w * h);
    let holes = false;
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
      gray[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
      if (data[j + 3] < 128) holes = true;
    }
    if (!holes) return gray;
    const weight = new Float32Array(w * h);
    const value = new Float32Array(w * h);
    let total = 0;
    let count = 0;
    for (let i = 0; i < gray.length; i++)
      if (data[i * 4 + 3] >= 128) {
        weight[i] = 1;
        value[i] = gray[i];
        total += gray[i];
        count++;
      }
    const mean = count ? total / count : 0;
    const spread = max(2, max(w, h) * 0.03);
    const near = blur(value, w, h, spread);
    const part = blur(weight, w, h, spread);
    for (let i = 0; i < gray.length; i++) if (!weight[i]) gray[i] = (near[i] + mean * 0.01) / (part[i] + 0.01);
    return gray;
  }

  function double(src, w, h) {
    const W = w * 2;
    const H = h * 2;
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const v = min(h - 1, y / 2);
      const y0 = floor(v);
      const y1 = min(h - 1, y0 + 1);
      const f = v - y0;
      for (let x = 0; x < W; x++) {
        const u = min(w - 1, x / 2);
        const x0 = floor(u);
        const x1 = min(w - 1, x0 + 1);
        const g = u - x0;
        out[y * W + x] =
          (src[y0 * w + x0] * (1 - g) + src[y0 * w + x1] * g) * (1 - f) +
          (src[y1 * w + x0] * (1 - g) + src[y1 * w + x1] * g) * f;
      }
    }
    return out;
  }

  function extrema(dog, w, h, level, contrast, sigma, found) {
    const d = dog[level];
    for (let y = 6; y < h - 6; y++)
      next: for (let x = 6; x < w - 6; x++) {
        const p = y * w + x;
        const v = d[p];
        if (abs(v) < contrast) continue;
        for (let k = level - 1; k <= level + 1; k++) {
          const e = dog[k];
          for (let j = p - w; j <= p + w; j += w)
            for (let t = j - 1; t <= j + 1; t++)
              if ((k !== level || t !== p) && (v > 0 ? e[t] >= v : e[t] <= v)) continue next;
        }
        const xx = d[p + 1] + d[p - 1] - 2 * v;
        const yy = d[p + w] + d[p - w] - 2 * v;
        const xy = (d[p + w + 1] + d[p - w - 1] - d[p - w + 1] - d[p + w - 1]) / 4;
        if ((xx + yy) ** 2 >= 12.1 * (xx * yy - xy * xy)) continue;
        found.push({ x, y, s: sigma, level, strength: abs(v) });
      }
  }

  function orientation(a, w, h, x, y, s) {
    let hist = new Float32Array(36);
    const r = round(4.5 * s);
    for (let j = max(-r, 1 - y); j <= min(r, h - 2 - y); j++)
      for (let i = max(-r, 1 - x); i <= min(r, w - 2 - x); i++) {
        if (i * i + j * j > r * r) continue;
        const p = (y + j) * w + x + i;
        const u = a[p + 1] - a[p - 1];
        const v = a[p + w] - a[p - w];
        hist[(round((atan2(v, u) * 18) / PI) + 36) % 36] += sqrt(u * u + v * v) * exp(-(i * i + j * j) / (4.5 * s * s));
      }
    for (let t = 0; t < 3; t++) hist = hist.map((z, i) => (hist[(i + 35) % 36] + 2 * z + hist[(i + 1) % 36]) / 4);
    let m = 0;
    for (let i = 1; i < 36; i++) if (hist[i] > hist[m]) m = i;
    const b = hist[(m + 35) % 36];
    const c = hist[(m + 1) % 36];
    return ((m + (0.5 * (b - c)) / (b + c - 2 * hist[m] || 1)) * PI) / 18;
  }

  function describe(a, w, h, x, y, s, theta) {
    const co = Math.cos(theta) / (3 * s);
    const si = Math.sin(theta) / (3 * s);
    const desc = new Float32Array(SIZE);
    const r = ceil(10.61 * s);
    for (let j = max(1 - y, -r); j <= min(h - y - 2, r); j++)
      for (let i = max(1 - x, -r); i <= min(w - x - 2, r); i++) {
        let X = i * co + j * si;
        let Y = j * co - i * si;
        if (abs(X) >= 2.5 || abs(Y) >= 2.5) continue;
        const p = (y + j) * w + x + i;
        const u = a[p + 1] - a[p - 1];
        const v = a[p + w] - a[p - w];
        const o = ((atan2(v, u) - theta) * 4) / PI + 16;
        const mag = sqrt(u * u + v * v) * exp(-(X * X + Y * Y) / 8);
        const O = floor(o);
        X += 1.5;
        Y += 1.5;
        for (let y0 = floor(Y); y0 <= Y + 1; y0++)
          for (let x0 = floor(X); x0 <= X + 1; x0++) {
            if (x0 < 0 || y0 < 0 || x0 > 3 || y0 > 3) continue;
            const k = (4 * y0 + x0) * 8;
            const q = mag * (1 - abs(X - x0)) * (1 - abs(Y - y0));
            desc[k + (O % 8)] += q * (1 - o + O);
            desc[k + ((O + 1) % 8)] += q * (o - O);
          }
      }
    let sum = 0;
    for (let i = 0; i < SIZE; i++) sum += desc[i] * desc[i];
    const cap = 0.2 * sqrt(sum);
    if (!cap) return null;
    sum = 0;
    for (let i = 0; i < SIZE; i++) sum += (desc[i] = min(cap, desc[i])) ** 2;
    const norm = sqrt(sum);
    for (let i = 0; i < SIZE; i++) desc[i] /= norm;
    return desc;
  }

  // Features are packed so they can move between threads and onto the GPU without conversion:
  // desc holds 128 bytes per keypoint and geo holds x, y, scale and angle.
  function pack(keys) {
    const desc = new Uint8Array(keys.length * SIZE);
    const geo = new Float32Array(keys.length * 4);
    keys.forEach((k, i) => {
      for (let j = 0; j < SIZE; j++) desc[i * SIZE + j] = min(255, k.d[j] * 512 + 0.5);
      geo.set([k.x, k.y, k.s, k.theta], i * 4);
    });
    return { n: keys.length, desc, geo };
  }

  function join(list) {
    const n = list.reduce((a, f) => a + f.n, 0);
    const desc = new Uint8Array(n * SIZE);
    const geo = new Float32Array(n * 4);
    let at = 0;
    for (const f of list) {
      desc.set(f.desc, at * SIZE);
      geo.set(f.geo, at * 4);
      at += f.n;
    }
    return { n, desc, geo };
  }

  // cap: strongest keypoints kept in the first octave, shrinking with each later one.
  // upsample: start one octave finer, to find details only a couple of pixels wide.
  // keep(x, y): optional filter in image coordinates.
  function sift(im, { cap = 3200, contrast = 2.1, upsample = false, octaves = 5, keep } = {}) {
    let w = im.width;
    let h = im.height;
    const K = 2 ** (1 / 3);
    let base = luminance(im);
    let factor = 1;
    if (upsample) {
      base = blur(double(base, w, h), w * 2, h * 2, 1.25);
      w *= 2;
      h *= 2;
      factor = 0.5;
    } else base = blur(base, w, h, 1.52);
    const keys = [];
    for (let octave = 0; octave < octaves && min(w, h) >= 16; octave++, factor *= 2) {
      const g = [base];
      const dog = [];
      for (let i = 1; i <= 5; i++) {
        const a = blur(g[i - 1], w, h, 1.6 * K ** (i - 1) * sqrt(K * K - 1));
        const b = new Float32Array(w * h);
        for (let j = 0; j < b.length; j++) b[j] = a[j] - g[i - 1][j];
        dog.push(b);
        g.push(a);
      }
      let found = [];
      for (let l = 1; l <= 3; l++) extrema(dog, w, h, l, contrast, 1.6 * K ** l, found);
      if (keep) found = found.filter(k => keep(k.x * factor, k.y * factor));
      found.sort((a, b) => b.strength - a.strength);
      for (const { x, y, s, level } of found.slice(0, max(40, ceil(cap / 2 ** octave)))) {
        const theta = orientation(g[level], w, h, x, y, s);
        const d = describe(g[level], w, h, x, y, s, theta);
        if (d) keys.push({ x: x * factor, y: y * factor, s: s * factor, theta, d });
      }
      const W = w >> 1;
      const H = h >> 1;
      const half = new Float32Array(W * H);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) half[j * W + i] = g[3][j * 2 * w + i * 2];
      base = half;
      w = W;
      h = H;
    }
    return pack(keys);
  }

  // Reference features, tile by tile: the per-tile cap keeps quiet areas represented instead of
  // spending everything on the busiest part of the picture, and tiles can run on separate workers.
  const TILE = 320;
  const MARGIN = 56;
  function tiles(w, h) {
    const nx = max(1, round(w / TILE));
    const ny = max(1, round(h / TILE));
    const list = [];
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const core = {
          x0: floor((i * w) / nx),
          y0: floor((j * h) / ny),
          x1: floor(((i + 1) * w) / nx),
          y1: floor(((j + 1) * h) / ny)
        };
        const x = max(0, core.x0 - MARGIN);
        const y = max(0, core.y0 - MARGIN);
        list.push({ x, y, w: min(w, core.x1 + MARGIN) - x, h: min(h, core.y1 + MARGIN) - y, core });
      }
    return list;
  }

  function crop(im, x, y, w, h) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let j = 0; j < h; j++)
      data.set(im.data.subarray(((y + j) * im.width + x) * 4, ((y + j) * im.width + x + w) * 4), j * w * 4);
    return { width: w, height: h, data };
  }

  function siftTile(im, tile) {
    const { x0, y0, x1, y1 } = tile.core;
    const f = sift(im, {
      upsample: true,
      octaves: 4,
      cap: 700,
      contrast: 1.4,
      keep: (x, y) => x + tile.x >= x0 && x + tile.x < x1 && y + tile.y >= y0 && y + tile.y < y1
    });
    for (let i = 0; i < f.n; i++) {
      f.geo[i * 4] += tile.x;
      f.geo[i * 4 + 1] += tile.y;
    }
    return f;
  }

  root.Vision = Object.assign(root.Vision || {}, { sift, siftTile, tiles, crop, join, blur, SIZE });
})(globalThis);
