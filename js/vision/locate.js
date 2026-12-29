// Find where a cut-out piece sits in the reference.
// Descriptor matches only propose positions. Each proposal is then checked by comparing the colors
// of the whole piece with the reference underneath, which decides whether to accept it.
(root => {
  const { min, max, floor, ceil, hypot, sqrt, cos, sin, atan2, abs, log, PI } = Math;
  const CELL = 3; // reference pixels per comparison cell
  const V = (root.Vision = root.Vision || {});

  // Reference reduced to CELL x CELL averages, in color.
  function thumbnail({ width, height, data }) {
    const w = floor(width / CELL);
    const h = floor(height / CELL);
    const rgb = new Float32Array(w * h * 3);
    for (let y = 0; y < h * CELL; y++)
      for (let x = 0; x < w * CELL; x++) {
        const t = (floor(y / CELL) * w + floor(x / CELL)) * 3;
        const i = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) rgb[t + c] += data[i + c] / (CELL * CELL);
      }
    return { w, h, rgb, width, height };
  }

  // Summed-area tables give the average color of any box of the piece in constant time.
  function sums({ width: w, height: h, data }) {
    const W = w + 1;
    const table = new Float64Array(W * (h + 1) * 4);
    for (let y = 0; y < h; y++) {
      const row = [0, 0, 0, 0];
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const o = ((y + 1) * W + x + 1) * 4;
        const on = data[i + 3] >= 128 ? 1 : 0;
        for (let c = 0; c < 4; c++) {
          row[c] += on * (c < 3 ? data[i + c] : 1);
          table[o + c] = table[o - W * 4 + c] + row[c];
        }
      }
    }
    return { w, h, W, table };
  }

  // Correlation from -1 to 1 between the piece and the reference under a pose. Each color channel
  // is centered separately, so tinted or dim lighting does not matter.
  const picked = new Float32Array(6 * 6400);
  function similarity(piece, thumb, { x, y, s, a }) {
    const co = cos(a);
    const si = sin(a);
    const reach = (hypot(piece.w, piece.h) * s) / 2;
    const step = max(1, (2 * reach) / CELL / 70);
    const half = max(0.5, (CELL * step) / s / 2);
    const { W, table } = piece;
    const mean = [0, 0, 0, 0, 0, 0];
    let n = 0;
    let inside = 0;
    for (let v = (y - reach) / CELL; v <= (y + reach) / CELL; v += step)
      for (let u = (x - reach) / CELL; u <= (x + reach) / CELL; u += step) {
        const dx = u * CELL - x;
        const dy = v * CELL - y;
        const px = (co * dx + si * dy) / s + piece.w / 2;
        const py = (co * dy - si * dx) / s + piece.h / 2;
        const x0 = floor(px - half + 0.5);
        const y0 = floor(py - half + 0.5);
        const x1 = max(x0 + 1, floor(px + half + 0.5));
        const y1 = max(y0 + 1, floor(py + half + 0.5));
        if (x0 < 0 || y0 < 0 || x1 > piece.w || y1 > piece.h) continue;
        const A = (y0 * W + x0) * 4;
        const B = (y0 * W + x1) * 4;
        const C = (y1 * W + x0) * 4;
        const D = (y1 * W + x1) * 4;
        const area = (x1 - x0) * (y1 - y0);
        if (table[D + 3] - table[B + 3] - table[C + 3] + table[A + 3] < area * 0.98) continue;
        inside++;
        const tx = u - 0.5;
        const ty = v - 0.5;
        if (tx < 0 || ty < 0 || tx >= thumb.w - 1 || ty >= thumb.h - 1 || n >= 6400) continue;
        const ix = floor(tx);
        const iy = floor(ty);
        const fx = tx - ix;
        const fy = ty - iy;
        const t = (iy * thumb.w + ix) * 3;
        const q = t + thumb.w * 3;
        const k = n * 6;
        for (let c = 0; c < 3; c++) {
          mean[c] += picked[k + c] = (table[D + c] - table[B + c] - table[C + c] + table[A + c]) / area;
          mean[c + 3] += picked[k + c + 3] =
            (thumb.rgb[t + c] * (1 - fx) + thumb.rgb[t + c + 3] * fx) * (1 - fy) +
            (thumb.rgb[q + c] * (1 - fx) + thumb.rgb[q + c + 3] * fx) * fy;
        }
        n++;
      }
    if (n < 40 || n < inside * 0.85) return 0;
    for (let c = 0; c < 6; c++) mean[c] /= n;
    let pq = 0;
    let pp = 0;
    let qq = 0;
    for (let i = 0; i < n; i++)
      for (let c = 0; c < 3; c++) {
        const p = picked[i * 6 + c] - mean[c];
        const q = picked[i * 6 + c + 3] - mean[c + 3];
        pq += p * q;
        pp += p * p;
        qq += q * q;
      }
    // A featureless patch correlates with anything.
    if (pp < n * 60 || qq < n * 60) return 0;
    return pq / sqrt(pp * qq);
  }

  // Averaged down so the longer side fits. A close-up holds far more pixels than the reference has.
  function reduce(im, side) {
    const k = side / max(im.width, im.height);
    if (k >= 1) return { im, k: 1 };
    const w = max(1, Math.round(im.width * k));
    const h = max(1, Math.round(im.height * k));
    const sum = new Float32Array(w * h * 4);
    const count = new Uint32Array(w * h);
    for (let y = 0; y < im.height; y++) {
      const row = min(h - 1, floor((y * h) / im.height)) * w;
      for (let x = 0; x < im.width; x++) {
        const t = row + min(w - 1, floor((x * w) / im.width));
        const i = (y * im.width + x) * 4;
        count[t]++;
        if (im.data[i + 3] < 128) continue;
        for (let c = 0; c < 3; c++) sum[t * 4 + c] += im.data[i + c];
        sum[t * 4 + 3]++;
      }
    }
    const data = new Uint8ClampedArray(w * h * 4);
    for (let t = 0; t < w * h; t++) {
      const n = sum[t * 4 + 3];
      if (n * 2 < count[t] || !n) continue;
      for (let c = 0; c < 3; c++) data[t * 4 + c] = sum[t * 4 + c] / n;
      data[t * 4 + 3] = 255;
    }
    return { im: { width: w, height: h, data }, k };
  }

  // Features of the piece itself. Finer octaves often hold detail the reference photo cannot
  // resolve, so every octave gets its own share.
  function features(im) {
    const { width: w, height: h, data } = im;
    return V.sift(im, {
      upsample: max(w, h) < 140,
      cap: 260,
      contrast: 1.4,
      keep: (x, y) => data[(min(h - 1, Math.round(y)) * w + min(w - 1, Math.round(x))) * 4 + 3] >= 128
    });
  }

  // CPU search for the two closest reference features. gpu.js computes the same result.
  // Returns [reference index, squared distance, runner-up squared distance] per piece feature.
  function nearest(P, R) {
    const out = new Float32Array(P.n * 3);
    const a = P.desc;
    const b = R.desc;
    for (let i = 0; i < P.n; i++) {
      let first = 1 << 20;
      let second = 1 << 20;
      let best = -1;
      const p = i * 128;
      for (let j = 0; j < R.n; j++) {
        const q = j * 128;
        let sum = 0;
        for (let k = 0; k < 128 && sum < second; k += 32)
          for (let t = k; t < k + 32; t += 4) {
            const d = (a[p + t] - b[q + t]) | 0;
            const e = (a[p + t + 1] - b[q + t + 1]) | 0;
            const f = (a[p + t + 2] - b[q + t + 2]) | 0;
            const g = (a[p + t + 3] - b[q + t + 3]) | 0;
            sum = (sum + d * d + e * e + f * f + g * g) | 0;
          }
        if (sum < first) {
          second = first;
          first = sum;
          best = j;
        } else if (sum < second) second = sum;
      }
      out[i * 3] = best;
      out[i * 3 + 1] = first / 262144;
      out[i * 3 + 2] = second / 262144;
    }
    return out;
  }

  const wrap = a => a - 2 * PI * Math.round(a / (2 * PI));

  function refine(piece, thumb, pose, score) {
    const size = hypot(piece.w, piece.h) / 2;
    for (let step = 4; step >= 0.5; step /= 2) {
      let moved = true;
      for (let round = 0; moved && round < 6; round++) {
        moved = false;
        for (const [dx, dy, da, ds] of [
          [1, 0, 0, 0],
          [0, 1, 0, 0],
          [0, 0, 1, 0],
          [0, 0, 0, 1]
        ])
          for (const sign of [step, -step]) {
            const turn = sign / (size * pose.s);
            const next = {
              ...pose,
              x: pose.x + dx * sign,
              y: pose.y + dy * sign,
              a: pose.a + da * turn,
              s: pose.s * (1 + ds * turn)
            };
            const v = similarity(piece, thumb, next);
            if (v > score) {
              score = v;
              pose = next;
              moved = true;
              break;
            }
          }
      }
    }
    return { ...pose, score };
  }

  // scale: reference pixels per camera pixel, when other pieces in the same shot reveal it.
  function pose(im, P, R, pairs, thumb, scale) {
    const W = im.width;
    const H = im.height;
    const piece = sums(im);
    const area = piece.table[piece.table.length - 1];
    let list = [];
    for (let i = 0; i < P.n; i++) {
      const j = pairs[i * 3];
      if (j < 0) continue;
      const [px, py, ps, pt] = P.geo.subarray(i * 4, i * 4 + 4);
      const [qx, qy, qs, qt] = R.geo.subarray(j * 4, j * 4 + 4);
      const s = qs / ps;
      const a = wrap(qt - pt);
      const co = cos(a) * s;
      const si = sin(a) * s;
      const x = qx + co * (W / 2 - px) - si * (H / 2 - py);
      const y = qy + si * (W / 2 - px) + co * (H / 2 - py);
      // Up to 100000 pieces in the picture. Joined parts can cover much of it.
      const share = (area * s * s) / (thumb.width * thumb.height);
      if (share > 0.95 || share < 0.00001 || x < 0 || y < 0 || x > thumb.width || y > thumb.height) continue;
      if (scale && abs(log(s / scale)) > 0.3) continue;
      list.push({ x, y, s, a, share, px, py, qx, qy, ratio: pairs[i * 3 + 1] / max(1e-9, pairs[i * 3 + 2]) });
    }
    list.sort((a, b) => a.ratio - b.ratio);
    const fits = (h, m, near) => {
      if (cos(m.a - h.a) <= 0.8 || abs(log(m.s / h.s)) >= 0.45) return false;
      const co = cos(h.a) * h.s;
      const si = sin(h.a) * h.s;
      const x = h.x + co * (m.px - W / 2) - si * (m.py - H / 2) - m.qx;
      const y = h.y + si * (m.px - W / 2) + co * (m.py - H / 2) - m.qy;
      return hypot(x, y) < near;
    };
    const agree = (h, near) => {
      let n = 0;
      for (const m of list) if (fits(h, m, near)) n++;
      return n;
    };
    const near = max(4, sqrt(area) * 0.06);
    let tried = [];
    for (const h of list.slice(0, 400)) {
      const n = agree(h, max(3, near * h.s));
      // Covering that much of the picture takes many joined pieces, which have plenty of features.
      if (h.share > LARGE && n < 4) continue;
      tried.push({ ...h, n, first: similarity(piece, thumb, h) + 0.08 * min(4, n - 1) });
    }
    tried.sort((a, b) => b.first - a.first);
    const kept = [];
    for (const h of tried)
      if (kept.length < 10 && !kept.some(k => hypot(k.x - h.x, k.y - h.y) < 4 && abs(wrap(k.a - h.a)) < 0.1))
        kept.push(h);
    let best = null;
    const weigh = p => {
      const reach = max(3, near * p.s);
      const links = list.filter(m => fits(p, m, reach));
      p.n = links.length;
      p.share = (area * p.s * p.s) / (thumb.width * thumb.height);
      if (p.n >= PARTIAL) p.part = section(im, p, links, near * 1.5, thumb);
      p.rank = max(p.score, p.part || 0) + 0.03 * min(5, p.n);
      if (!best || p.rank > best.rank) best = p;
    };
    for (const h of kept) {
      weigh(refine(piece, thumb, { x: h.x, y: h.y, s: h.s, a: h.a }, similarity(piece, thumb, h)));
      // The colors of the whole would pull a partial match out of place. Go by its features instead.
      if (h.n < PARTIAL) continue;
      const tied = through(
        list.filter(m => fits(h, m, max(3, near * h.s))),
        W / 2,
        H / 2
      );
      weigh({ ...tied, score: similarity(piece, thumb, tied) });
    }
    if (!best) return null;
    // Links between piece and reference, as x, y, x, y. Looser than above: a tilted photo bends them.
    const links = list.filter(m => fits(best, m, 3 * max(3, near * best.s)));
    best.links = Float32Array.from(links.flatMap(m => [m.px, m.py, m.qx, m.qy]));
    return best;
  }

  // The pose that brings linked points together best. cx, cy: center of the piece.
  function through(links, cx, cy) {
    const mean = key => links.reduce((sum, m) => sum + m[key], 0) / links.length;
    const [px, py, qx, qy] = ['px', 'py', 'qx', 'qy'].map(mean);
    let [c, s, all] = [0, 0, 1e-9];
    for (const m of links) {
      const [x, y, u, v] = [m.px - px, m.py - py, m.qx - qx, m.qy - qy];
      c += x * u + y * v;
      s += x * v - y * u;
      all += x * x + y * y;
    }
    ((c /= all), (s /= all));
    return {
      x: qx + c * (cx - px) - s * (cy - py),
      y: qy + s * (cx - px) + c * (cy - py),
      s: hypot(c, s),
      a: atan2(s, c)
    };
  }

  // Similarity of only that section of a joined part where features agree. The rest may be another part
  // that touches it, or be put together wrong.
  function section({ width, height, data: all }, pose, links, reach, thumb) {
    const data = new Uint8ClampedArray(all.length);
    for (const { px, py } of links)
      for (let y = max(0, ceil(py - reach)); y < min(height, py + reach); y++) {
        const half = sqrt(max(0, reach * reach - (y - py) ** 2));
        const row = y * width;
        const from = (row + max(0, ceil(px - half))) * 4;
        const to = (row + min(width, ceil(px + half))) * 4;
        if (to > from) data.set(all.subarray(from, to), from);
      }
    return similarity(sums({ width, height, data }), thumb, pose);
  }

  const LARGE = 0.05; // of the picture
  const PARTIAL = 12; // agreeing features that settle a section of a joined part

  // More agreeing features allow a looser color match. A single feature is only trusted when other
  // pieces in the shot confirm the scale: plain pieces with one straight edge fit in many places.
  function accept(p, scale) {
    if (!p || (p.share > LARGE && p.n < 6)) return null;
    const known = scale && abs(log(p.s / scale)) < 0.12;
    const need =
      p.n >= 12
        ? 0.45
        : p.n >= 5
          ? 0.62
          : p.n === 4
            ? 0.68
            : p.n === 3
              ? 0.76
              : p.n === 2
                ? known
                  ? 0.82
                  : 0.88
                : p.n === 1 && known
                  ? 0.92
                  : 2;
    return p.score >= need || p.part >= 0.62 ? { x: p.x, y: p.y, s: p.s, a: p.a, n: p.n, score: p.score } : null;
  }

  // Pieces lie on one surface, so confident placements reveal the scale of the whole shot.
  function sharedScale(poses) {
    const sure = poses
      .filter(p => p && p.n >= 3)
      .map(p => p.s)
      .sort((a, b) => a - b);
    if (sure.length < 2) return 0;
    const mid = sure[sure.length >> 1];
    return sure.filter(s => abs(log(s / mid)) < 0.12).length > sure.length / 2 ? mid : 0;
  }

  Object.assign(V, { sharedScale, reduce, thumbnail, sums, similarity, features, nearest, pose, accept });
})(globalThis);
