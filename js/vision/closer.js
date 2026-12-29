// A closer look at pieces that features alone cannot place, such as dark fur. Once the scale of a
// photo is known, the piece is compared with every place and turn of the reference. The best few are
// then checked strand by strand, with contrast evened out so dark areas count as much as light ones.
(root => {
  const { min, max, floor, ceil, round, abs, hypot, sqrt, cos, sin, atan2, log, PI } = Math;
  const V = (root.Vision = root.Vision || {});
  // Detail kept: blur, wider blur to subtract, and the area over which contrast is evened out.
  const BANDS = { fine: [1, 2.6, 7], wide: [2, 5, 9], coarse: [4, 10, 14] };
  const STEP = 5; // reference pixels per cell of the search by relief
  const TINT = 6; // and of the search by color
  const UNIT = 32; // evened brightness is stored as whole numbers

  // Brightness with everything but detail of one size taken out. mask: which pixels belong.
  function even(gray, mask, w, h, [sharp, soft, area]) {
    const weight = mask && Float32Array.from(mask);
    const smooth = (values, sigma) => {
      if (!mask) return V.blur(values, w, h, sigma);
      const sum = V.blur(
        values.map((v, i) => v * weight[i]),
        w,
        h,
        sigma
      );
      const share = V.blur(weight, w, h, sigma);
      return sum.map((v, i) => (share[i] > 0.02 ? v / share[i] : 0));
    };
    const low = smooth(gray, soft);
    const detail = smooth(gray, sharp).map((v, i) => v - low[i]);
    const power = smooth(
      detail.map(v => v * v),
      area
    );
    return detail.map((v, i) => v / sqrt(power[i] + 1.5));
  }
  const bright = (r, g, b) => 0.35 * r + 0.5 * g + 0.15 * b;

  // The reference seen through one band. The coarse one is thinned out to one value per cell.
  function relief({ width: w, height: h, data }, band) {
    const gray = new Float32Array(w * h);
    for (let i = 0; i < gray.length; i++) gray[i] = bright(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    const values = even(gray, null, w, h, BANDS[band]);
    const step = band === 'coarse' ? STEP : 1;
    const W = floor(w / step);
    const H = floor(h / step);
    const d = new Int8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        d[y * W + x] = max(-127, min(127, round(values[(y * step + (step >> 1)) * w + x * step + (step >> 1)] * UNIT)));
    return { w: W, h: H, d };
  }

  // The piece at the scale of the reference: brightness and which pixels it covers.
  function scaled(sums, s) {
    const { w: pw, h: ph, W, table } = sums;
    const w = ceil(pw * s) + 2;
    const h = ceil(ph * s) + 2;
    const gray = new Float32Array(w * h);
    const mask = new Uint8Array(w * h);
    const r = max(0.5, 0.5 / s);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const px = (x + 0.5 - w / 2) / s + pw / 2;
        const py = (y + 0.5 - h / 2) / s + ph / 2;
        const x0 = max(0, round(px - r));
        const y0 = max(0, round(py - r));
        const x1 = min(pw, round(px + r));
        const y1 = min(ph, round(py + r));
        if (x1 <= x0 || y1 <= y0) continue;
        const [a, b, c, d] = [(y0 * W + x0) * 4, (y0 * W + x1) * 4, (y1 * W + x0) * 4, (y1 * W + x1) * 4];
        const n = table[d + 3] - table[b + 3] - table[c + 3] + table[a + 3];
        if (n < (x1 - x0) * (y1 - y0) * 0.95) continue;
        const mean = k => (table[d + k] - table[b + k] - table[c + k] + table[a + k]) / n;
        gray[y * w + x] = bright(mean(0), mean(1), mean(2));
        mask[y * w + x] = 1;
      }
    return { w, h, gray, mask };
  }

  // Points of the piece seen through one band, as x, y from its center and value. Leaves out the rim.
  function points({ w, h, gray, mask }, band) {
    const values = even(gray, mask, w, h, BANDS[band]);
    const list = [];
    for (let y = 2; y < h - 2; y++)
      for (let x = 2; x < w - 2; x++) {
        let covered = true;
        for (let v = -2; covered && v <= 2; v++)
          for (let u = -2; covered && u <= 2; u++) covered = mask[(y + v) * w + x + u] === 1;
        if (covered) list.push(x + 0.5 - w / 2, y + 0.5 - h / 2, values[y * w + x]);
      }
    return Float32Array.from(list);
  }

  // Correlation of a piece with one place. at: center x, y and a 2x2 matrix from piece to reference.
  function agreement(P, { w, h, d }, [X, Y, a, b, c, e], step) {
    let [n, sp, sq, pp, qq, pq] = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < P.length; i += 3 * step) {
      const x = X + a * P[i] + b * P[i + 1] - 0.5;
      const y = Y + c * P[i] + e * P[i + 1] - 0.5;
      if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) continue;
      const ix = x | 0;
      const iy = y | 0;
      const fx = x - ix;
      const fy = y - iy;
      const j = iy * w + ix;
      const q = (d[j] * (1 - fx) + d[j + 1] * fx) * (1 - fy) + (d[j + w] * (1 - fx) + d[j + w + 1] * fx) * fy;
      const p = P[i + 2];
      n++;
      sp += p;
      sq += q;
      pp += p * p;
      qq += q * q;
      pq += p * q;
    }
    if (n * 3 * step < P.length * 0.85) return -1;
    return (pq - (sp * sq) / n) / sqrt(max(1e-9, (pp - (sp * sp) / n) * (qq - (sq * sq) / n)));
  }

  // Shift, turn, resize and slightly skew towards the best agreement. The skew makes up for a photo
  // of the reference that is not perfectly straight.
  function climb(P, R, at, size, moves, step) {
    let best = agreement(P, R, at, step);
    const combine = ([x, y, a, b, c, d], dx, dy, [p, q, r, s]) => [
      x + dx,
      y + dy,
      p * a + q * c,
      p * b + q * d,
      r * a + s * c,
      r * b + s * d
    ];
    for (const move of moves) {
      const t = move / size;
      const tries = [move, -move].flatMap(e => {
        const k = e < 0 ? -t : t;
        return [
          [e, 0, [1, 0, 0, 1]],
          [0, e, [1, 0, 0, 1]],
          [0, 0, [cos(k), -sin(k), sin(k), cos(k)]],
          [0, 0, [1 + k, 0, 0, 1 + k]],
          [0, 0, [1 + k / 2, 0, 0, 1 - k / 2]],
          [0, 0, [1, k / 2, k / 2, 1]]
        ];
      });
      for (let round = 0, moved = true; moved && round < 8; round++) {
        moved = false;
        for (const [dx, dy, m] of tries) {
          const next = combine(at, dx, dy, m);
          const v = agreement(P, R, next, step);
          if (v > best + 1e-5) {
            best = v;
            at = next;
            moved = true;
          }
        }
      }
    }
    return { at, score: best };
  }

  // Prepares a piece for check(): how well does it fit at a pose, and where exactly?
  function checker(sums, reference, scale) {
    const piece = scaled(sums, scale);
    const wide = points(piece, 'wide');
    const fine = points(piece, 'fine');
    const size = (max(sums.w, sums.h) * scale) / 2;
    // Large joined parts have more points than it takes.
    const thin = max(1, round(wide.length / 3 / 6000));
    if (fine.length < 3 * 150) return () => null;
    return pose => {
      const k = pose.s / scale;
      const [co, si] = [cos(pose.a) * k, sin(pose.a) * k];
      const near = climb(wide, reference.wide, [pose.x, pose.y, co, -si, si, co], size, [3, 1.5, 0.75], 4 * thin);
      const {
        at: [x, y, a, b, c, d],
        score
      } = climb(fine, reference.fine, near.at, size, [1, 0.5, 0.25], 3 * thin);
      return {
        x,
        y,
        s: scale * sqrt(max(1e-9, a * d - b * c)),
        a: atan2(c - b, a + d),
        fine: score,
        points: fine.length / 3
      };
    };
  }

  // Best score and turn for every cell, from one template per turn.
  function peaks(score, turn, w, h, cell, turns, s, count) {
    const list = [];
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const j = y * w + x;
        const v = score[j];
        if (v < 0.2 || v < score[j - 1] || v < score[j + 1] || v < score[j - w] || v < score[j + w]) continue;
        list.push({ x: (x + 0.5) * cell, y: (y + 0.5) * cell, s, a: (turn[j] * 2 * PI) / turns, v });
      }
    return list.sort((a, b) => b.v - a.v).slice(0, count);
  }
  // Cells of a turned piece, thinned out for large joined parts, with their reach from the center.
  function trim(cells) {
    const step = ceil(cells.length / 300);
    const kept = cells.filter((_, i) => i % step === 0);
    const [us, vs] = [kept.map(c => c[0]), kept.map(c => c[1])];
    return { kept, x0: min(0, ...us), x1: max(0, ...us), y0: min(0, ...vs), y1: max(0, ...vs) };
  }

  function searchRelief(piece, { w, h, d }, s, count) {
    const TURNS = 72;
    const P = points(piece, 'coarse');
    const score = new Float32Array(w * h).fill(-1);
    const turn = new Uint8Array(w * h);
    for (let k = 0; k < TURNS; k++) {
      const co = cos((k * 2 * PI) / TURNS);
      const si = sin((k * 2 * PI) / TURNS);
      const found = new Map();
      for (let i = 0; i < P.length; i += 3) {
        const u = round((co * P[i] - si * P[i + 1]) / STEP);
        const v = round((si * P[i] + co * P[i + 1]) / STEP);
        const key = (v + 999) * 2000 + u + 999;
        let cell = found.get(key);
        if (!cell) found.set(key, (cell = [u, v, 0, 0]));
        cell[2] += P[i + 2];
        cell[3]++;
      }
      const { kept, x0, x1, y0, y1 } = trim([...found.values()].filter(c => c[3] >= STEP * STEP * 0.6));
      const n = kept.length;
      if (n < 20) continue;
      const mean = kept.reduce((sum, c) => sum + c[2] / c[3], 0) / n;
      const at = Int32Array.from(kept, c => c[1] * w + c[0]);
      const value = Float32Array.from(kept, c => c[2] / c[3] - mean);
      const pp = value.reduce((sum, v) => sum + v * v, 0);
      const least = n * 0.2 * UNIT * UNIT;
      for (let y = -y0; y < h - y1; y++)
        for (let x = -x0; x < w - x1; x++) {
          const o = y * w + x;
          let sum = 0;
          let qq = 0;
          let pq = 0;
          for (let i = 0; i < n; i++) {
            const q = d[o + at[i]];
            sum += q;
            qq += q * q;
            pq += value[i] * q;
          }
          const v = pq / sqrt(pp * max(qq - (sum * sum) / n, least));
          if (v > score[o]) {
            score[o] = v;
            turn[o] = k;
          }
        }
    }
    return peaks(score, turn, w, h, STEP, TURNS, s, count);
  }

  // The reference in color at half the size of its thumbnail.
  function tint(thumb) {
    const w = thumb.w >> 1;
    const h = thumb.h >> 1;
    const rgb = new Float32Array(w * h * 3);
    const line = thumb.w * 3;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w * 3; x++) {
        const i = y * 2 * line + floor(x / 3) * 6 + (x % 3);
        rgb[y * w * 3 + x] = (thumb.rgb[i] + thumb.rgb[i + 3] + thumb.rgb[i + line] + thumb.rgb[i + line + 3]) / 4;
      }
    return { w, h, rgb };
  }

  function searchColor(sums, { w, h, rgb }, s, count) {
    const TURNS = 60;
    const { w: pw, h: ph, W, table } = sums;
    const reach = ceil((hypot(pw, ph) * s) / 2 / TINT);
    const half = TINT / s / 2;
    const score = new Float32Array(w * h).fill(-1);
    const turn = new Uint8Array(w * h);
    for (let k = 0; k < TURNS; k++) {
      const co = cos((k * 2 * PI) / TURNS);
      const si = sin((k * 2 * PI) / TURNS);
      const cells = [];
      for (let v = -reach; v <= reach; v++)
        for (let u = -reach; u <= reach; u++) {
          const px = ((co * u + si * v) * TINT) / s + pw / 2;
          const py = ((co * v - si * u) * TINT) / s + ph / 2;
          const x0 = round(px - half);
          const y0 = round(py - half);
          const x1 = round(px + half);
          const y1 = round(py + half);
          if (x0 < 0 || y0 < 0 || x1 > pw || y1 > ph || x1 <= x0 || y1 <= y0) continue;
          const [a, b, c, d] = [(y0 * W + x0) * 4, (y0 * W + x1) * 4, (y1 * W + x0) * 4, (y1 * W + x1) * 4];
          const n = table[d + 3] - table[b + 3] - table[c + 3] + table[a + 3];
          if (n < (x1 - x0) * (y1 - y0) * 0.95) continue;
          cells.push([u, v, ...[0, 1, 2].map(i => (table[d + i] - table[b + i] - table[c + i] + table[a + i]) / n)]);
        }
      const { kept, x0, x1, y0, y1 } = trim(cells);
      const n = kept.length;
      if (n < 20) continue;
      const mean = [0, 1, 2].map(i => kept.reduce((sum, c) => sum + c[2 + i], 0) / n);
      const at = Int32Array.from(kept, c => (c[1] * w + c[0]) * 3);
      const value = Float32Array.from(kept.flatMap(c => mean.map((m, i) => c[2 + i] - m)));
      const pp = max(
        1e-9,
        value.reduce((sum, v) => sum + v * v, 0)
      );
      for (let y = -y0; y < h - y1; y++)
        for (let x = -x0; x < w - x1; x++) {
          const o = (y * w + x) * 3;
          let [r, g, b, qq, pq] = [0, 0, 0, 0, 0];
          for (let i = 0; i < n; i++) {
            const j = o + at[i];
            const R = rgb[j];
            const G = rgb[j + 1];
            const B = rgb[j + 2];
            r += R;
            g += G;
            b += B;
            qq += R * R + G * G + B * B;
            pq += value[i * 3] * R + value[i * 3 + 1] * G + value[i * 3 + 2] * B;
          }
          const v = pq / sqrt(pp * max(qq - (r * r + g * g + b * b) / n, n * 30));
          const j = y * w + x;
          if (v > score[j]) {
            score[j] = v;
            turn[j] = k;
          }
        }
    }
    return peaks(score, turn, w, h, TINT, TURNS, s, count);
  }

  // A place counts when it fits well and clearly better than anywhere else. Parallel lines, like the
  // pages of a book, fit equally well in several places.
  const FIT = 0.58;
  const LEAD = 0.12;
  function closer(im, reference, scale) {
    const sums = V.sums(im);
    const check = checker(sums, reference, scale);
    const checked = [];
    for (const search of [
      () => searchRelief(scaled(sums, scale), reference.coarse, scale, 200),
      () => searchColor(sums, (reference.tint ||= tint(reference.thumb)), scale, 200)
    ]) {
      for (const pose of search()) {
        const p = check(pose);
        if (p && abs(log(p.s / scale)) < 0.12) checked.push(p);
      }
      checked.sort((a, b) => b.fine - a.fine);
      const best = checked[0];
      if (!best || best.fine < FIT) continue;
      const apart = (max(im.width, im.height) * scale) / 5;
      const other = checked.find(p => hypot(p.x - best.x, p.y - best.y) > apart);
      if (!other || best.fine - other.fine >= LEAD) return best;
    }
    return null;
  }

  // The scale most pieces of a photo hint at, even when none of them is certain by itself: wrong
  // guesses scatter over all scales. looks: the best guess for each piece, with its fine score.
  function commonScale(looks) {
    const votes = looks
      .filter(p => p && p.fine > 0.35)
      .map(p => ({
        s: p.s,
        // A few pixels fit almost anywhere.
        weight: (p.fine - 0.35) * min(1, p.points / 1500)
      }));
    const near = (v, s) => abs(log(v.s / s)) < 0.08;
    let best = { weight: 0 };
    for (const { s } of votes) {
      const group = votes.filter(v => near(v, s));
      const weight = group.reduce((sum, v) => sum + v.weight, 0);
      if (weight > best.weight) best = { weight, group };
    }
    // Two good fits, or a few fair ones.
    if (best.weight < 0.5) return 0;
    const sorted = best.group.map(v => v.s).sort((a, b) => a - b);
    return sorted[sorted.length >> 1];
  }

  // Accept what features found, by their number and the colors, or by the details when the scale agrees
  // with the other pieces. Details also give the more exact position.
  function settle(found, scale) {
    const sure = V.accept(found, scale);
    const p = found?.exact;
    if (!p || p.fine < FIT) return sure;
    const fits = scale && abs(log(p.s / scale)) < 0.12 && found.n >= 2 && p.fine >= 0.66;
    return sure || fits ? { ...p, n: found.n, score: found.score } : null;
  }

  Object.assign(V, { relief, checker, closer, commonScale, settle });
})(globalThis);
