// Separate pieces from the surface they lie on.
(root => {
  const { min, max, floor, sqrt, round } = Math;

  // Surface color as a smooth function of position, so light falling off across the table does not
  // make its far side look like a piece. Starts from the frame edge, then settles on everything
  // that agrees with it.
  const terms = (x, y) => [1, x, y, x * x, x * y, y * y];
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]];
      [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) {
        const f = A[r][i] / A[i][i];
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        for (let c = 0; c < 3; c++) b[r][c] -= f * b[i][c];
      }
    }
    for (let i = n - 1; i >= 0; i--)
      for (let c = 0; c < 3; c++) {
        for (let k = i + 1; k < n; k++) b[i][c] -= A[i][k] * b[k][c];
        b[i][c] /= A[i][i];
      }
    return b;
  }
  function surface({ width: w, height: h, data }) {
    const samples = [];
    const add = (x, y, edge) => {
      const i = (y * w + x) * 4;
      samples.push({ t: terms((2 * x) / w - 1, (2 * y) / h - 1), c: [data[i], data[i + 1], data[i + 2]], edge });
    };
    for (let k = 0; k < 160; k++) {
      const x = floor(((k + 0.5) * w) / 160);
      const y = floor(((k + 0.5) * h) / 160);
      (add(x, 1, true), add(x, h - 2, true), add(1, y, true), add(w - 2, y, true));
    }
    for (let j = 0; j < 44; j++)
      for (let i = 0; i < 44; i++) add(floor(((i + 0.5) * w) / 44), floor(((j + 0.5) * h) / 44), false);
    const median = v => v.sort((a, b) => a - b)[v.length >> 1];
    const edge = samples.filter(s => s.edge);
    let fit = Array.from({ length: 6 }, () => [0, 0, 0]);
    fit[0] = [0, 1, 2].map(k => median(edge.map(s => s.c[k])));
    const error = s => {
      let sum = 0;
      for (let c = 0; c < 3; c++) {
        let v = -s.c[c];
        for (let k = 0; k < 6; k++) v += fit[k][c] * s.t[k];
        sum += v * v;
      }
      return sqrt(sum);
    };
    let noise = 0;
    for (let pass = 0; pass < 14; pass++) {
      const use = pass < 6 ? edge : samples;
      noise = max(2, median(use.map(error)));
      const A = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) => (i === j ? 1e-3 : 0)));
      const b = Array.from({ length: 6 }, () => [0, 0, 0]);
      for (const s of use) {
        const weight = 1 / (1 + (error(s) / (2 * noise)) ** 4);
        for (let i = 0; i < 6; i++) {
          for (let j = 0; j < 6; j++) A[i][j] += weight * s.t[i] * s.t[j];
          for (let c = 0; c < 3; c++) b[i][c] += weight * s.t[i] * s.c[c];
        }
      }
      fit = solve(A, b);
    }
    // How the surface itself varies. Wood grain or fabric spreads along a few colors, so allowing
    // for that direction tolerates the pattern while other colors still stand out.
    const C = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0]
    ];
    let total = 0;
    for (const s of samples) {
      if (error(s) > noise * 4) continue;
      const d = [0, 1, 2].map(c => s.c[c] - fit.reduce((a, f, k) => a + f[c] * s.t[k], 0));
      total++;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j];
    }
    for (const row of C) for (let j = 0; j < 3; j++) row[j] /= total || 1;
    return { fit, noise, spread: C };
  }

  // Minimum (erode) or maximum (dilate) over a square, one axis at a time.
  function grow(mask, w, h, r, value) {
    let src = mask;
    for (const [step, lines, across, count] of [
      [1, h, w, w],
      [w, w, 1, h]
    ]) {
      const out = new Uint8Array(src.length);
      for (let l = 0; l < lines; l++) {
        const at = l * across;
        let hits = 0;
        for (let i = 0; i < min(r, count); i++) if (src[at + i * step] === value) hits++;
        for (let i = 0; i < count; i++) {
          if (i + r < count && src[at + (i + r) * step] === value) hits++;
          if (i - r - 1 >= 0 && src[at + (i - r - 1) * step] === value) hits--;
          out[at + i * step] = hits ? value : 1 - value;
        }
      }
      src = out;
    }
    return src;
  }

  // Left to right, then down. Pieces share a row when their centers differ by less than half a piece,
  // since nobody lays them out perfectly straight.
  function readingOrder(pieces) {
    const height = pieces.map(p => p.b - p.y).sort((a, b) => a - b)[pieces.length >> 1];
    const middle = p => (p.y + p.b) / 2;
    const rows = [];
    for (const p of pieces.slice().sort((a, b) => middle(a) - middle(b))) {
      const row = rows.at(-1);
      if (row && middle(p) - row.reduce((sum, q) => sum + middle(q), 0) / row.length < height * 0.5) row.push(p);
      else rows.push([p]);
    }
    return rows.flatMap(row => row.sort((a, b) => a.x + a.r - b.x - b.r));
  }

  // Returns {x, y, r, b, area, data} per piece: bounds plus RGBA pixels cut to its outline.
  function segment(im, separation, limit = 120) {
    const { width: w, height: h, data } = im;
    const N = w * h;
    const { fit, spread: C } = surface(im);
    // Inverse of separation^2 + (4.5 deviations)^2, as an ellipsoid in color space.
    const e = C.map((row, i) => row.map((v, j) => v * 20 + (i === j ? separation ** 2 : 0)));
    const m = [
      e[1][1] * e[2][2] - e[1][2] ** 2,
      e[0][2] * e[1][2] - e[0][1] * e[2][2],
      e[0][1] * e[1][2] - e[0][2] * e[1][1],
      e[0][0] * e[2][2] - e[0][2] ** 2,
      e[0][1] * e[0][2] - e[0][0] * e[1][2],
      e[0][0] * e[1][1] - e[0][1] ** 2
    ];
    const lim = e[0][0] * m[0] + e[0][1] * m[1] + e[0][2] * m[2];
    let solid = new Uint8Array(N);
    const tx = Array.from({ length: w }, (_, x) => (2 * x) / w - 1);
    for (let y = 0, i = 0; y < h; y++) {
      const v = (2 * y) / h - 1;
      const row = [0, 1, 2].map(c => [
        fit[0][c] + fit[2][c] * v + fit[5][c] * v * v,
        fit[1][c] + fit[4][c] * v,
        fit[3][c]
      ]);
      const [[r0, r1, r2], [g0, g1, g2], [b0, b1, b2]] = row;
      for (let x = 0; x < w; x++, i++) {
        const u = tx[x];
        const j = i * 4;
        const dr = data[j] - (r0 + (r1 + r2 * u) * u);
        const dg = data[j + 1] - (g0 + (g1 + g2 * u) * u);
        const db = data[j + 2] - (b0 + (b1 + b2 * u) * u);
        if (
          m[0] * dr * dr + m[3] * dg * dg + m[5] * db * db + 2 * (m[1] * dr * dg + m[2] * dr * db + m[4] * dg * db) >
          lim
        )
          solid[i] = 1;
      }
    }
    const queue = new Int32Array(N);
    // Fill holes: anything the frame edge cannot reach belongs to a piece.
    let head = 0;
    let end = 0;
    const open = new Uint8Array(N);
    const visit = i => {
      if (!open[i] && !solid[i]) {
        open[i] = 1;
        queue[end++] = i;
      }
    };
    for (let x = 0; x < w; x++) (visit(x), visit(N - 1 - x));
    for (let y = 0; y < h; y++) (visit(y * w), visit(y * w + w - 1));
    while (head < end) {
      const i = queue[head++];
      const x = i % w;
      if (x) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < N - w) visit(i + w);
    }
    for (let i = 0; i < N; i++) solid[i] = 1 - open[i];
    // Shave off wood grain, scratches and hairline bridges, then restore the true outline.
    const r = max(1, round(max(w, h) * 0.006));
    const core = grow(grow(solid, w, h, r, 0), w, h, r * 2, 1);
    for (let i = 0; i < N; i++) solid[i] &= core[i];
    const found = [];
    for (let seed = 0; seed < N; seed++) {
      if (!solid[seed]) continue;
      head = end = 0;
      queue[end++] = seed;
      solid[seed] = 0;
      const o = { x: w, y: h, r: 0, b: 0 };
      const grab = i => {
        if (solid[i]) {
          solid[i] = 0;
          queue[end++] = i;
        }
      };
      while (head < end) {
        const i = queue[head++];
        const x = i % w;
        const y = (i / w) | 0;
        if (x < o.x) o.x = x;
        if (y < o.y) o.y = y;
        if (x > o.r) o.r = x;
        if (y > o.b) o.b = y;
        if (x) grab(i - 1);
        if (x < w - 1) grab(i + 1);
        if (y) grab(i - w);
        if (y < h - 1) grab(i + w);
      }
      const W = o.r - o.x + 1;
      const H = o.b - o.y + 1;
      // Pieces are chunky. Streaks and shadows are thin or fill little of their bounds.
      if (
        end < max(220, N * 0.0008) ||
        min(W, H) < 16 ||
        max(W, H) > min(W, H) * 3.2 ||
        end < W * H * 0.3 ||
        end > N * 0.6
      )
        continue;
      const cut = new Uint8ClampedArray(W * H * 4);
      for (let k = 0; k < end; k++) {
        const j = queue[k];
        const t = 4 * ((((j / w) | 0) - o.y) * W + (j % w) - o.x);
        for (let c = 0; c < 3; c++) cut[t + c] = data[j * 4 + c];
        cut[t + 3] = 255;
      }
      found.push({ ...o, area: end, width: W, height: H, data: cut });
    }
    // Pieces of one puzzle are similar in size. Much smaller blobs are crumbs or marks.
    const sizes = found.map(p => p.area).sort((a, b) => b - a);
    const least = max((sizes[min(1, sizes.length - 1)] || 0) * 0.2, sizes[limit - 1] || 0);
    return readingOrder(found.filter(p => p.area >= least).slice(0, limit));
  }

  root.Vision = Object.assign(root.Vision || {}, { segment, surface, readingOrder });
})(globalThis);
