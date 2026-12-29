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

  // Blur a small grid of values, leaving out what lies beyond its edges.
  const KERNEL = [1, 0.8825, 0.6065, 0.3247, 0.1353]; // two cells of standard deviation
  function blur(src, w, h) {
    let from = src;
    for (const [step, lines, across, count] of [
      [1, h, w, w],
      [w, w, 1, h]
    ]) {
      const out = new Float32Array(src.length);
      for (let l = 0; l < lines; l++)
        for (let i = 0; i < count; i++) {
          let sum = 0,
            weight = 0;
          for (let d = max(-4, -i); d <= 4 && i + d < count; d++) {
            const k = KERNEL[d < 0 ? -d : d];
            sum += k * from[l * across + (i + d) * step];
            weight += k;
          }
          out[l * across + i * step] = sum / weight;
        }
      from = out;
    }
    return from;
  }

  // Cholesky factor of a covariance. distance() uses it to measure in standard deviations.
  function whiten(C) {
    const n = C.length;
    const G = C.map(r => r.slice());
    for (let i = 0; i < n; i++)
      for (let j = 0; j <= i; j++) {
        let v = C[i][j];
        for (let k = 0; k < j; k++) v -= G[i][k] * G[j][k];
        G[i][j] = i === j ? sqrt(max(v, 1e-9)) : v / G[j][j];
      }
    return G;
  }
  // Squared distance for a factor from whiten().
  function distance(G, d) {
    let sum = 0;
    for (let i = 0; i < d.length; i++) {
      for (let k = 0; k < i; k++) d[i] -= G[i][k] * d[k];
      d[i] /= G[i][i];
      sum += d[i] * d[i];
    }
    return sum;
  }

  // Which pixels are not the surface. Single pixels do not tell: pale fur on a gray table has plenty of
  // table-colored ones. The average color and the texture around a pixel do, measured against how much
  // both vary over the surface itself.
  function stand(im, separation) {
    const { width: w, height: h, data } = im;
    const N = w * h;
    const { fit, spread } = surface(im);
    // Colors the surface can have: its own variation, which for wood grain or fabric runs along a few
    // colors, plus the separation asked for.
    const q = whiten(spread.map((row, i) => row.map((v, j) => v * 20 + (i === j ? separation ** 2 : 0))));
    const [q0, q1, q2, q3, q4, q5] = [q[0][0], q[1][0], q[1][1], q[2][0], q[2][1], q[2][2]];
    const colored = (r, g, b) => {
      const d0 = r / q0;
      const d1 = (g - q1 * d0) / q2;
      const d2 = (b - q3 * d0 - q4 * d1) / q5;
      return d0 * d0 + d1 * d1 + d2 * d2 < 1;
    };
    const strict = sqrt(separation / 29);
    // Lightness, red against green and blue against yellow, relative to the surface at that spot.
    const parts = [0, 1, 2].map(() => new Float32Array(N));
    const [L, A, B] = parts;
    const K = max(1, round(max(w, h) * 0.002)); // pixels per grid cell
    const gw = Math.ceil(w / K);
    const gh = Math.ceil(h / K);
    const cells = Array.from({ length: 6 }, () => new Float32Array(gw * gh)); // L, A, B, L^2, table-like, count
    for (let y = 0, i = 0; y < h; y++) {
      const v = (2 * y) / h - 1;
      const [[r0, r1, r2], [g0, g1, g2], [b0, b1, b2]] = [0, 1, 2].map(c => [
        fit[0][c] + fit[2][c] * v + fit[5][c] * v * v,
        fit[1][c] + fit[4][c] * v,
        fit[3][c]
      ]);
      const line = floor(y / K) * gw;
      for (let x = 0; x < w; x++, i++) {
        const u = (2 * x) / w - 1;
        const r = data[i * 4] - (r0 + (r1 + r2 * u) * u);
        const g = data[i * 4 + 1] - (g0 + (g1 + g2 * u) * u);
        const b = data[i * 4 + 2] - (b0 + (b1 + b2 * u) * u);
        const l = (L[i] = (r + g + b) / 3);
        const a = (A[i] = r - g);
        const c = (B[i] = b - (r + g) / 2);
        const t = line + floor(x / K);
        cells[0][t] += l;
        cells[1][t] += a;
        cells[2][t] += c;
        cells[3][t] += l * l;
        if (colored(r, g, b)) cells[4][t]++;
        cells[5][t]++;
      }
    }
    const M = gw * gh;
    for (let t = 0; t < M; t++) for (let c = 0; c < 5; c++) cells[c][t] /= cells[5][t];
    const [l, a, b, square, like] = cells.slice(0, 5).map(c => blur(c, gw, gh));
    const texture = square.map((v, t) => Math.log(sqrt(max(0, v - l[t] * l[t])) + 1));
    const F = [l, a, b, texture];
    // Learn the surface from everything that has its colors, then narrow down to what agrees.
    const floors = [2.5, 1.2, 1.2, 0.12];
    let table = like.map(v => (v > 0.9 ? 1 : 0));
    if (table.reduce((n, v) => n + v, 0) < M * 0.03) table = like.map(v => (v > 0.6 ? 1 : 0));
    const far = new Float32Array(M);
    const d = [0, 0, 0, 0];
    for (let pass = 0; pass < 5; pass++) {
      let n = 0;
      const mean = [0, 0, 0, 0];
      const C = mean.map(() => [0, 0, 0, 0]);
      for (let t = 0; t < M; t++) if (table[t]) (n++, F.forEach((f, c) => (mean[c] += f[t])));
      if (!n) break;
      for (let c = 0; c < 4; c++) mean[c] /= n;
      for (let t = 0; t < M; t++) {
        if (!table[t]) continue;
        for (let c = 0; c < 4; c++) d[c] = F[c][t] - mean[c];
        for (let i = 0; i < 4; i++) for (let j = 0; j <= i; j++) C[i][j] += d[i] * d[j];
      }
      for (let i = 0; i < 4; i++) for (let j = 0; j <= i; j++) C[i][j] = C[i][j] / n + (i === j ? floors[i] ** 2 : 0);
      const G = whiten(C);
      for (let t = 0; t < M; t++) {
        for (let c = 0; c < 4; c++) d[c] = F[c][t] - mean[c];
        far[t] = sqrt(distance(G, d));
        table[t] = far[t] < 4 ? 1 : 0;
      }
    }
    // Doubtful cells count when certain ones surround them: the palest patches of a piece. In the gap
    // between two pieces there are certain cells on two sides only.
    const level = LEVEL * strict;
    const doubtful = [];
    for (let t = 0; t < M; t++) if (far[t] <= level && far[t] > level * DOUBT) doubtful.push(t);
    const inside = doubtful.filter(t => {
      const x = t % gw;
      const y = (t - x) / gw;
      let sides = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          for (let k = 1; (dx || dy) && k <= REACH; k++) {
            const u = x + dx * k;
            const v = y + dy * k;
            if (u < 0 || v < 0 || u >= gw || v >= gh) break;
            if (far[v * gw + u] > level) {
              sides++;
              break;
            }
          }
      return sides >= 6;
    });
    for (const t of inside) far[t] = level * 1.01;
    // Back to full size.
    const solid = new Uint8Array(N);
    for (let y = 0, i = 0; y < h; y++) {
      const v = min(gh - 1, max(0, (y + 0.5) / K - 0.5));
      const y0 = min(gh - 2, floor(v)) * gw;
      const fy = v - y0 / gw;
      for (let x = 0; x < w; x++, i++) {
        const u = min(gw - 1, max(0, (x + 0.5) / K - 0.5));
        const x0 = min(gw - 2, floor(u));
        const fx = u - x0;
        const t = y0 + x0;
        const value =
          (far[t] * (1 - fx) + far[t + 1] * fx) * (1 - fy) + (far[t + gw] * (1 - fx) + far[t + gw + 1] * fx) * fy;
        if (value > level) solid[i] = 1;
      }
    }
    peel(solid, parts, w, h, K, strict, i => {
      const a = A[i],
        c = B[i];
      // Back from lightness and color differences to red, green and blue.
      const b = L[i] + (c * 2) / 3;
      const g = (L[i] * 3 - b - a) / 2;
      return colored(g + a, g, b);
    });
    return solid;
  }
  const LEVEL = 5; // standard deviations
  const DOUBT = 0.62;
  const REACH = 14; // cells

  // The blur makes regions reach past the true outline. Take off surface-colored pixels from the outside in.
  function peel(solid, parts, w, h, K, strict, alike) {
    const N = w * h;
    // Smoothed a little, against camera noise.
    const d = [0, 0, 0];
    const look = i => {
      const x = i % w;
      const l = x ? i - 1 : i,
        r = x < w - 1 ? i + 1 : i,
        u = i >= w ? i - w : i,
        b = i < N - w ? i + w : i;
      for (let c = 0; c < 3; c++) {
        const p = parts[c];
        d[c] = (p[i] * 2 + p[l] + p[r] + p[u] + p[b]) / 6 - mean[c];
      }
    };
    const mean = [0, 0, 0];
    const C = mean.map(() => [0, 0, 0]);
    let n = 0;
    for (let i = 0; i < N; i += 7) if (!solid[i]) (n++, parts.forEach((p, c) => (mean[c] += p[i])));
    if (!n) return;
    for (let c = 0; c < 3; c++) mean[c] /= n;
    for (let i = 0; i < N; i += 7) {
      if (solid[i]) continue;
      look(i);
      for (let a = 0; a < 3; a++) for (let b = 0; b <= a; b++) C[a][b] += d[a] * d[b];
    }
    for (let a = 0; a < 3; a++) for (let b = 0; b <= a; b++) C[a][b] = C[a][b] / n + (a === b ? (a ? 2 : 4) : 0);
    const G = whiten(C);
    const limit = (3.2 * strict) ** 2;
    // Take off matching pixels, at most `depth` deep.
    const strip = (depth, matches) => {
      let rim = [];
      for (let i = 0; i < N; i++) {
        if (!solid[i]) continue;
        const x = i % w;
        if (
          (x && !solid[i - 1]) ||
          (x < w - 1 && !solid[i + 1]) ||
          (i >= w && !solid[i - w]) ||
          (i < N - w && !solid[i + w])
        )
          rim.push(i);
      }
      // 2 marks pixels already looked at.
      for (const i of rim) solid[i] = 2;
      for (let step = 0; step < depth && rim.length; step++) {
        const next = [];
        for (const i of rim) {
          if (!matches(i)) continue;
          solid[i] = 0;
          const x = i % w;
          for (const j of [x ? i - 1 : i, x < w - 1 ? i + 1 : i, i >= w ? i - w : i, i < N - w ? i + w : i])
            if (solid[j] === 1) {
              solid[j] = 2;
              next.push(j);
            }
        }
        rim = next;
      }
      for (let i = 0; i < N; i++) if (solid[i]) solid[i] = 1;
    };
    strip(K * 6, i => {
      look(i);
      return distance(G, d) < limit;
    });
    // The last few pixels are a blend of surface and piece, where plain color decides best.
    strip(round(K * 1.5), alike);
  }

  // Returns {x, y, r, b, area, data} per piece: bounds plus RGBA pixels cut to its outline.
  function segment(im, separation, limit = 120) {
    const { width: w, height: h, data } = im;
    const N = w * h;
    const solid = stand(im, separation);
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
      if (
        end < max(220, N * 0.0008) ||
        min(W, H) < 16 ||
        max(W, H) > min(W, H) * 6 ||
        end < W * H * 0.2 ||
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
    // Pieces of one puzzle are similar in size, though some may be joined already. Much smaller blobs are
    // crumbs or marks, and what is long and thin without being several pieces is a streak or shadow.
    const sizes = found.map(p => p.area).sort((a, b) => b - a);
    const real = sizes.filter(a => a > sizes[0] * 0.04);
    const typical = real[real.length >> 1] || 0;
    const least = max(typical * 0.25, sizes[limit - 1] || 0);
    const chunky = p => max(p.width, p.height) < min(p.width, p.height) * 3.2 && p.area > p.width * p.height * 0.3;
    const joined = p => p.area > typical * 1.8 && p.x > 0 && p.y > 0 && p.r < w - 1 && p.b < h - 1;
    return readingOrder(found.filter(p => p.area >= least && (chunky(p) || joined(p))).slice(0, limit));
  }

  root.Vision = Object.assign(root.Vision || {}, { segment, surface, readingOrder });
})(globalThis);
