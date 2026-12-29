// Puzzles are cut along a grid. Once enough pieces are placed, their spots reveal it, and a piece with
// hardly any detail has only a few hundred places and four turns left instead of millions.
(root => {
  const { min, max, floor, ceil, round, abs, hypot, sqrt, cos, sin, atan2, log, PI } = Math;
  const V = (root.Vision = root.Vision || {});
  const CELL = 3; // of the thumbnail

  // A cut-out piece without its knobs: the center of its body, the direction of its sides (up to
  // quarter turns) and its size, the square root of its area.
  function body({ width, height, data }) {
    let area = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]) area++;
    const f = max(1, floor(sqrt(area) / 70)); // no need for every pixel
    const pad = 20;
    const w = ceil(width / f) + 2 * pad;
    const h = ceil(height / f) + 2 * pad;
    const mask = new Float32Array(w * h);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (data[(y * width + x) * 4 + 3]) mask[(floor(y / f) + pad) * w + floor(x / f) + pad] += 1 / (f * f);
    const size = sqrt(area) / f;
    const soft = V.blur(mask, w, h, max(0.8, size * 0.03));
    let [re, im] = [0, 0];
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = soft[i + 1] - soft[i - 1];
        const gy = soft[i + w] - soft[i - w];
        const g = hypot(gx, gy);
        if (!g) continue;
        const a = 4 * atan2(gy, gx);
        re += g * cos(a);
        im += g * sin(a);
      }
    // Knobs fade away under a wide blur, the thick middle stays.
    const thick = V.blur(mask, w, h, max(1, size * 0.16));
    let [sum, cx, cy] = [1e-9, 0, 0];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = max(0, thick[y * w + x] - 0.75);
        sum += v;
        cx += v * (x - pad + 0.5) * f;
        cy += v * (y - pad + 0.5) * f;
      }
    return { cx: cx / sum, cy: cy / sum, turn: atan2(im, re) / 4, size: size * f, width, height };
  }

  // Where the body of a placed piece is in the reference.
  function spot(b, pose) {
    const c = cos(pose.a) * pose.s;
    const s = sin(pose.a) * pose.s;
    const [dx, dy] = [b.cx - b.width / 2, b.cy - b.height / 2];
    return { x: pose.x + c * dx - s * dy, y: pose.y + s * dx + c * dy };
  }
  const middle = list => list.slice().sort((a, b) => a - b)[list.length >> 1];

  // Learn the cut from placed pieces: {body, pose} each. size: of a loose piece in reference pixels.
  // grid: corner and steps {o, u, v}, or null when the spots do not lie on one.
  function cut(placed) {
    if (placed.length < 3) return null;
    // Joined parts are larger. At least a quarter of the pieces should be loose.
    const sizes = placed.map(p => p.body.size * p.pose.s);
    const one = sizes.slice().sort((a, b) => a - b)[sizes.length >> 2];
    const loose = placed.filter((_, i) => abs(log(sizes[i] / one)) < 0.2);
    const size = middle(loose.map(p => p.body.size * p.pose.s));
    const result = { size, count: loose.length, grid: null };
    if (loose.length < 12) return result;
    const at = loose.map(p => spot(p.body, p.pose));
    const steps = ['x', 'y'].map(key => {
      let best = { r: 0 };
      for (let step = size * 0.75; step < size * 1.3; step *= 1.0008) {
        let [re, im] = [0, 0];
        for (const p of at) {
          const a = (p[key] * 2 * PI) / step;
          re += cos(a);
          im += sin(a);
        }
        const r = hypot(re, im) / at.length;
        if (r > best.r) best = { r, step, start: (atan2(im, re) / (2 * PI)) * step };
      }
      return best;
    });
    // Would spots without any order line up as well as this?
    if (steps.some(s => s.r < 0.5 || at.length * s.r ** 2 < 7)) return result;
    let grid = { o: [steps[0].start, steps[1].start], u: [steps[0].step, 0], v: [0, steps[1].step] };
    // The photo of the reference is never perfectly straight, so let the grid lean and stretch a bit.
    for (let pass = 0; pass < 8; pass++) {
      const M = [
        [1e-6, 0, 0],
        [0, 1e-6, 0],
        [0, 0, 1e-6]
      ];
      const B = [
        [0, 0, 0],
        [0, 0, 0]
      ];
      for (const p of at) {
        const [i, j] = cell(grid, p).map(round);
        const n = node(grid, i, j);
        const w = 1 / (1 + (hypot(p.x - n.x, p.y - n.y) / (size * 0.1)) ** 4);
        const t = [1, i, j];
        for (let r = 0; r < 3; r++) {
          B[0][r] += w * t[r] * p.x;
          B[1][r] += w * t[r] * p.y;
          for (let c = 0; c < 3; c++) M[r][c] += w * t[r] * t[c];
        }
      }
      const X = solve(M, B[0]);
      const Y = solve(M, B[1]);
      if (!X || !Y) return result;
      const next = { o: [X[0], Y[0]], u: [X[1], Y[1]], v: [X[2], Y[2]] };
      if (abs(log(hypot(...next.u) / steps[0].step)) > 0.05 || abs(log(hypot(...next.v) / steps[1].step)) > 0.05)
        return result;
      grid = next;
    }
    return { ...result, grid };
  }
  const node = ({ o, u, v }, i, j) => ({ x: o[0] + i * u[0] + j * v[0], y: o[1] + i * u[1] + j * v[1] });
  function cell({ o, u, v }, p) {
    const [x, y] = [p.x - o[0], p.y - o[1]];
    const d = u[0] * v[1] - u[1] * v[0];
    return [(x * v[1] - y * v[0]) / d, (y * u[0] - x * u[1]) / d];
  }
  function solve(m, b) {
    const det = (a, b, c) =>
      a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    const d = det(...m);
    if (abs(d) < 1e-9) return null;
    return [0, 1, 2].map(k => det(...m.map((row, r) => row.map((v, c) => (c === k ? b[r] : v)))) / d);
  }

  // Colors of the piece every 3 reference pixels around the center of its body, as x, y, r, g, b.
  function swatches(sums, b, s) {
    const { w, h, W, table } = sums;
    const list = [];
    const near = max(1, round(1.5 / s));
    const rim = round(3 / s);
    const reach = CELL * ceil(b.size * s * 0.33);
    const box = (x, y, r, c) =>
      table[((y + r) * W + x + r) * 4 + c] -
      table[((y - r) * W + x + r) * 4 + c] -
      table[((y + r) * W + x - r) * 4 + c] +
      table[((y - r) * W + x - r) * 4 + c];
    for (let v = -reach; v <= reach; v += CELL)
      for (let u = -reach; u <= reach; u += CELL) {
        const x = round(b.cx + u / s);
        const y = round(b.cy + v / s);
        if (x < rim || y < rim || x + rim > w || y + rim > h || box(x, y, rim, 3) < 4 * rim * rim * 0.97) continue;
        const n = box(x, y, near, 3);
        list.push(u, v, box(x, y, near, 0) / n, box(x, y, near, 1) / n, box(x, y, near, 2) / n);
      }
    return Float32Array.from(list);
  }

  // Compare the colors at one spot. full: everything there is to know, or only the correlation.
  function compare(P, thumb, X, Y, a, full) {
    const { w, h, rgb } = thumb;
    const co = cos(a);
    const si = sin(a);
    const [sp, sq] = [
      [0, 0, 0],
      [0, 0, 0]
    ];
    let [n, pq, pp, qq] = [0, 0, 0, 0];
    for (let k = 0; k < P.length; k += 5) {
      const x = (X + co * P[k] - si * P[k + 1]) / CELL - 0.5;
      const y = (Y + si * P[k] + co * P[k + 1]) / CELL - 0.5;
      if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) continue;
      const ix = x | 0;
      const iy = y | 0;
      const [fx, fy] = [x - ix, y - iy];
      const j = (iy * w + ix) * 3;
      n++;
      for (let c = 0; c < 3; c++) {
        const top = rgb[j + c] * (1 - fx) + rgb[j + 3 + c] * fx;
        const low = rgb[j + w * 3 + c] * (1 - fx) + rgb[j + w * 3 + 3 + c] * fx;
        const q = top * (1 - fy) + low * fy;
        const p = P[k + 2 + c];
        sp[c] += p;
        sq[c] += q;
        pp += p * p;
        qq += q * q;
        pq += p * q;
      }
    }
    if (n * 5 < P.length * 0.93) return full ? null : -1;
    for (let c = 0; c < 3; c++) {
      pp -= (sp[c] * sp[c]) / n;
      qq -= (sq[c] * sq[c]) / n;
      pq -= (sp[c] * sq[c]) / n;
    }
    const r = pq / sqrt(max(pp, n * 20) * max(qq, n * 20));
    if (!full) return r;
    // What of the piece the reference leaves unexplained, and how the overall colors differ.
    const rest = max(0, pp - (pq * pq) / max(qq, n)) / n;
    const shift = sp.map((p, c) => log((sq[c] / n + 12) / (p / n + 12)));
    const bright = (shift[0] + shift[1] + shift[2]) / 3;
    return { r, rest, hue: shift.map(v => v - bright) };
  }

  // How likely is a spot? Fitted on pieces with known places, photographed under room light: weights
  // of correlation, unexplained rest, hue, distance from the grid, turn and fine detail.
  const WEIGHTS = { r: 2.6, rest: 4.4, hue: 0.15, off: 1.16, turn: 0.06, fine: 14.9 };
  const HUE = [-0.016, 0.049, -0.033];
  const colorScore = (c, size) =>
    WEIGHTS.r * c.r -
    WEIGHTS.rest * log(c.rest + 60) -
    WEIGHTS.hue *
      min(
        60,
        c.hue.reduce((sum, v, i) => sum + ((v - HUE[i]) / 0.08) ** 2, 0)
      ) -
    WEIGHTS.off * (c.off / (size * 0.16)) ** 2 -
    WEIGHTS.turn * (c.turn / 0.05) ** 2;

  // All spots of the grid a piece might take, best first.
  // known: {size, grid}. scale: reference pixels per pixel of the piece. taken: spots of other pieces.
  function slots(im, reference, known, scale, taken = []) {
    const { thumb } = reference;
    const { grid, size } = known;
    const sums = V.sums(im);
    const b = body(im);
    const P = swatches(sums, b, scale);
    if (P.length < 5 * 60) return [];
    const list = [];
    const corners = [
      [0, 0],
      [thumb.width, 0],
      [0, thumb.height],
      [thumb.width, thumb.height]
    ].map(([x, y]) => cell(grid, { x, y }));
    const [i0, j0] = [0, 1].map(k => floor(min(...corners.map(c => c[k]))));
    const [i1, j1] = [0, 1].map(k => ceil(max(...corners.map(c => c[k]))));
    const lean = atan2(grid.u[1], grid.u[0]);
    const step = size * 0.13;
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const { x: X, y: Y } = node(grid, i, j);
        const edge = size * 0.25;
        if (X < edge || Y < edge || X > thumb.width - edge || Y > thumb.height - edge) continue;
        if (taken.some(t => hypot(t.x - X, t.y - Y) < size * 0.4)) continue;
        for (let quarter = 0; quarter < 4; quarter++) {
          const A = lean - b.turn + (quarter * PI) / 2;
          let at = [X, Y, A];
          let best = -2;
          for (const dx of [-step, 0, step])
            for (const dy of [-step, 0, step]) {
              const v = compare(P, thumb, X + dx, Y + dy, A);
              if (v > best) ((best = v), (at = [X + dx, Y + dy, A]));
            }
          for (let d = step / 2; d >= 1; d /= 2)
            for (let round = 0, moved = true; moved && round < 4; round++) {
              moved = false;
              for (const [dx, dy, da] of [
                [d, 0, 0],
                [-d, 0, 0],
                [0, d, 0],
                [0, -d, 0],
                [0, 0, d / (size / 2)],
                [0, 0, -d / (size / 2)]
              ]) {
                const next = [at[0] + dx, at[1] + dy, at[2] + da];
                if (hypot(next[0] - X, next[1] - Y) > size * 0.36 || abs(next[2] - A) > 0.17) continue;
                const v = compare(P, thumb, ...next);
                if (v > best + 1e-6) ((best = v), (at = next), (moved = true));
              }
            }
          const c = compare(P, thumb, ...at, true);
          if (!c) continue;
          const [x, y, a] = at;
          Object.assign(c, { i, j, x, y, a, off: hypot(x - X, y - Y), turn: a - A });
          c.color = colorScore(c, size);
          list.push(c);
        }
      }
    // The details decide among the likely ones.
    const check = V.checker(sums, reference, scale);
    const [dx, dy] = [im.width / 2 - b.cx, im.height / 2 - b.cy];
    list.sort((a, b) => b.color - a.color);
    const top = list.slice(0, 150);
    for (const c of top) {
      const [co, si] = [cos(c.a) * scale, sin(c.a) * scale];
      const pose = { x: c.x + co * dx - si * dy, y: c.y + si * dx + co * dy, s: scale, a: c.a };
      const exact = check(pose);
      c.fine = exact ? exact.fine : 0;
      c.pose = exact && exact.fine > 0.4 && abs(log(exact.s / scale)) < 0.12 ? exact : pose;
      c.score = c.color + WEIGHTS.fine * c.fine;
    }
    return top.sort((a, b) => b.score - a.score);
  }

  // pose: the best spot if it is clearly better than any other, else null. spots: the likeliest few.
  // Pieces whose true place was taken away, or that were mirrored, preferred a wrong one by up to 3.1.
  const LEAD = 3.5;
  function slot(im, reference, known, scale, taken) {
    const list = slots(im, reference, known, scale, taken).filter(c => c.r > 0.4);
    const best = list[0];
    if (!best) return { pose: null, spots: [] };
    const other = list.find(c => hypot(c.x - best.x, c.y - best.y) > known.size / 3 || cos(c.a - best.a) < 0.9);
    const lead = other ? best.score - other.score : Infinity;
    const spots = [];
    for (const c of list)
      if (
        spots.length < 4 &&
        best.score - c.score < 5 &&
        spots.every(s => hypot(c.x - s.x, c.y - s.y) > known.size / 3)
      )
        spots.push({ x: c.pose.x, y: c.pose.y, s: c.pose.s, a: c.pose.a });
    const sure = lead >= LEAD && best.r >= 0.5 && best.fine >= 0.35;
    return { pose: sure ? { ...spots[0], score: best.r, fine: best.fine, lead } : null, spots };
  }

  Object.assign(V, { body, spot, cut, slots, slot });
})(globalThis);
