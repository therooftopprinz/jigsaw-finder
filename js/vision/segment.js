// Separate pieces from the surface they lie on.
(root => {
  const { min, max, floor, sqrt, round, abs, hypot } = Math;

  // Surface color as a smooth function of position, so light falling off across the table does not
  // make its far side look like a piece. Starts from one color and settles on everything that agrees.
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
  function sample({ width: w, height: h, data }) {
    const samples = [];
    for (let j = 0; j < 64; j++)
      for (let i = 0; i < 64; i++) {
        const x = floor(((i + 0.5) * w) / 64);
        const y = floor(((j + 0.5) * h) / 64);
        if (!data[(y * w + x) * 4 + 3]) continue;
        // Average a few pixels, so patterns and camera noise do not blur the choice of color.
        const c = [0, 0, 0];
        let n = 0;
        for (let v = max(0, y - 4); v <= min(h - 1, y + 4); v += 2)
          for (let u = max(0, x - 4); u <= min(w - 1, x + 4); u += 2, n++)
            for (let k = 0; k < 3; k++) c[k] += data[(v * w + u) * 4 + k];
        const o = (y * w + x) * 4;
        samples.push({
          t: terms((2 * x) / w - 1, (2 * y) / h - 1),
          c: c.map(v => v / n),
          pixel: [data[o], data[o + 1], data[o + 2]]
        });
      }
    return samples;
  }
  const lightness = c => (c[0] + c[1] + c[2]) / 3;
  const near = (a, b) => {
    const l = lightness(a) - lightness(b);
    // Light varies across a table much more than its hue does.
    return abs(l) < 26 && hypot(a[0] - b[0] - l, a[1] - b[1] - l, a[2] - b[2] - l) < 12;
  };
  // Could one be the other in different light?
  const sameHue = (a, b) => {
    const k = lightness(b) / max(1, lightness(a));
    return k > 0.35 && k < 2.8 && a.every((v, c) => abs(v * k - b[c]) < 6 + lightness(b) * 0.06);
  };
  // The most common colors of a photo, most common first.
  function commonColors(samples, count = 4) {
    const found = [];
    let rest = samples;
    while (found.length < count && rest.length > samples.length * 0.08) {
      let best = [];
      for (let i = 0; i < rest.length; i += 1 + (rest.length >> 8)) {
        const group = rest.filter(s => near(s.c, rest[i].c));
        if (group.length > best.length) best = group;
      }
      if (best.length < samples.length * 0.06) break;
      const middle = [0, 1, 2].map(k => best.reduce((a, s) => a + s.c[k], 0) / best.length);
      found.push(middle);
      rest = rest.filter(s => !near(s.c, middle) && !best.includes(s));
    }
    return found;
  }
  function surface(samples, color) {
    let fit = Array.from({ length: 6 }, () => [0, 0, 0]);
    fit[0] = color.slice();
    const error = (s, c = s.c) => {
      let sum = 0;
      for (let k = 0; k < 3; k++) {
        let v = -c[k];
        for (let i = 0; i < 6; i++) v += fit[i][k] * s.t[i];
        sum += v * v;
      }
      return sqrt(sum);
    };
    // The tolerance shrinks to the variation of the surface itself and cannot be widened by other things.
    let scale = 24;
    for (let pass = 0; pass < 16; pass++) {
      const A = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) => (i === j ? 1 : 0)));
      const b = Array.from({ length: 6 }, (_, i) => fit[i].slice());
      const errors = [];
      for (const s of samples) {
        const e = error(s);
        if (e < scale * 2) errors.push(e);
        const weight = 1 / (1 + (e / scale) ** 4);
        for (let i = 0; i < 6; i++) {
          for (let j = 0; j < 6; j++) A[i][j] += weight * s.t[i] * s.t[j];
          for (let c = 0; c < 3; c++) b[i][c] += weight * s.t[i] * s.c[c];
        }
      }
      fit = solve(A, b);
      errors.sort((a, b) => a - b);
      if (pass > 5) scale = min(24, max(6, 2.5 * (errors[errors.length >> 1] || 0)));
    }
    // How single pixels of the surface vary. Wood grain or fabric spreads along a few colors, so
    // allowing for that direction tolerates the pattern while other colors still stand out.
    const C = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0]
    ];
    const errors = samples.map(s => error(s, s.pixel)).filter(e => e < 45);
    errors.sort((a, b) => a - b);
    const limit = min(45, max(12, 4 * (errors[errors.length >> 1] || 0)));
    let total = 0;
    for (const s of samples) {
      if (error(s, s.pixel) > limit) continue;
      const d = [0, 1, 2].map(c => s.pixel[c] - fit.reduce((a, f, k) => a + f[c] * s.t[k], 0));
      total++;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j];
    }
    for (const row of C) for (let j = 0; j < 3; j++) row[j] /= total || 1;
    return { fit, spread: C, color };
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

  // The surface color everywhere, as an average of the surface cells around. `reach` is how far it
  // looks, in blocks; where there is no surface nearby, as under a large joined part, it looks further.
  const BLOCK = 8; // cells
  function localColor(values, table, gw, gh, reach, block) {
    const bw = Math.ceil(gw / block);
    const bh = Math.ceil(gh / block);
    const n = values.length;
    const sums = Array.from({ length: n + 1 }, () => new Float32Array(bw * bh));
    for (let y = 0, t = 0; y < gh; y++)
      for (let x = 0; x < gw; x++, t++) {
        if (!table[t]) continue;
        const b = floor(y / block) * bw + floor(x / block);
        for (let c = 0; c < n; c++) sums[c][b] += values[c][t];
        sums[n][b]++;
      }
    const total = sums.map(() => new Float32Array(bw * bh));
    for (const [scale, share] of [
      [1, 1],
      [3, 0.02],
      [9, 0.0004]
    ])
      sums.forEach((s, c) => {
        const wide = smooth(s, bw, bh, reach * scale);
        for (let b = 0; b < wide.length; b++) total[c][b] += wide[b] * share;
      });
    const field = total.slice(0, n).map(s => s.map((v, b) => v / (total[n][b] + 1e-12)));
    return { field, bw, bh };
  }
  function smooth(src, w, h, sigma) {
    const r = Math.ceil(sigma * 2.5);
    const kernel = Array.from({ length: r + 1 }, (_, d) => Math.exp((-d * d) / (2 * sigma * sigma)));
    let from = src;
    for (const [step, lines, across, count] of [
      [1, h, w, w],
      [w, w, 1, h]
    ]) {
      const out = new Float32Array(src.length);
      for (let l = 0; l < lines; l++)
        for (let i = 0; i < count; i++) {
          let sum = 0;
          for (let d = max(-r, -i); d <= r && i + d < count; d++)
            sum += kernel[d < 0 ? -d : d] * from[l * across + (i + d) * step];
          out[l * across + i * step] = sum;
        }
      from = out;
    }
    return from;
  }
  // A coarse map read at any place between its points. Returns a function of the column for one row.
  function row(map, w, h, v) {
    v = min(h - 1, max(0, v));
    const y = min(max(0, h - 2), floor(v));
    const f = v - y;
    const top = y * w;
    const below = min(h - 1, y + 1) * w;
    return u => {
      u = min(w - 1, max(0, u));
      const x = min(max(0, w - 2), floor(u));
      const x1 = min(w - 1, x + 1);
      const e = u - x;
      return (
        (map[top + x] * (1 - e) + map[top + x1] * e) * (1 - f) + (map[below + x] * (1 - e) + map[below + x1] * e) * f
      );
    };
  }

  const STANDARD = 160; // everything is compared as if the surface had this brightness
  const gain = l => min(5, STANDARD / max(1, l));

  // How the features of the known surface cells vary: their mean and a factor for distance().
  const FLOORS = [2.5, 1.2, 1.2, 0.12]; // variation to expect at least
  function learn(F, known) {
    let n = 0;
    const mean = [0, 0, 0, 0];
    const C = mean.map(() => [0, 0, 0, 0]);
    const d = [0, 0, 0, 0];
    for (let t = 0; t < known.length; t++) if (known[t]) (n++, F.forEach((f, c) => (mean[c] += f[t])));
    for (let c = 0; c < 4; c++) mean[c] /= n || 1;
    for (let t = 0; t < known.length; t++) {
      if (!known[t]) continue;
      for (let c = 0; c < 4; c++) d[c] = F[c][t] - mean[c];
      for (let i = 0; i < 4; i++) for (let j = 0; j <= i; j++) C[i][j] += d[i] * d[j];
    }
    for (let i = 0; i < 4; i++)
      for (let j = 0; j <= i; j++) C[i][j] = C[i][j] / (n || 1) + (i === j ? FLOORS[i] ** 2 : 0);
    return { mean, W: whiten(C) };
  }

  // Which cells are not the surface. Single pixels do not tell: pale fur on a gray table has plenty of
  // table-colored ones. The average color and the texture around a pixel do, measured against how much
  // both vary over the surface itself, after allowing for the light at that spot.
  function measure(im, separation, { fit, spread, color }, coarse = 1, within = () => true) {
    const { width: w, height: h, data } = im;
    // Colors the surface can have: its own variation, which for wood grain or fabric runs along a few
    // colors, plus the separation asked for.
    const q = whiten(spread.map((r, i) => r.map((v, j) => v * 20 + (i === j ? separation ** 2 : 0))));
    const [q0, q1, q2, q3, q4, q5] = [q[0][0], q[1][0], q[1][1], q[2][0], q[2][1], q[2][2]];
    const colored = (r, g, b) => {
      const d0 = r / q0;
      const d1 = (g - q1 * d0) / q2;
      const d2 = (b - q3 * d0 - q4 * d1) / q5;
      return d0 * d0 + d1 * d1 + d2 * d2 < 1;
    };
    const strict = sqrt(separation / 29);
    const K = coarse * max(1, round(max(w, h) * 0.002)); // pixels per grid cell
    const gw = Math.ceil(w / K);
    const gh = Math.ceil(h / K);
    const M = gw * gh;
    const cells = Array.from({ length: 6 }, () => new Float32Array(M)); // R, G, B, lightness^2, table-like, count
    for (let y = 0, i = 0; y < h; y++) {
      const v = (2 * y) / h - 1;
      const [[r0, r1, r2], [g0, g1, g2], [b0, b1, b2]] = [0, 1, 2].map(c => [
        fit[0][c] + fit[2][c] * v + fit[5][c] * v * v,
        fit[1][c] + fit[4][c] * v,
        fit[3][c]
      ]);
      const line = floor(y / K) * gw;
      for (let x = 0; x < w; x++, i += 4) {
        const u = (2 * x) / w - 1;
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2];
        const t = line + floor(x / K);
        cells[0][t] += r;
        cells[1][t] += g;
        cells[2][t] += b;
        cells[3][t] += ((r + g + b) / 3) ** 2;
        if (colored(r - r0 - (r1 + r2 * u) * u, g - g0 - (g1 + g2 * u) * u, b - b0 - (b1 + b2 * u) * u)) cells[4][t]++;
        cells[5][t]++;
      }
    }
    for (let t = 0; t < M; t++) for (let c = 0; c < 5; c++) cells[c][t] /= cells[5][t];
    const [R, G, B, square, like] = cells.slice(0, 5).map(c => blur(c, gw, gh));
    const rough = square.map((v, t) => sqrt(max(0, v - ((R[t] + G[t] + B[t]) / 3) ** 2)));
    // Learn the surface from everything that has its colors, then narrow down to what agrees, while
    // following the light more and more closely.
    const allowed = like.map((_, t) => (within(t % gw, floor(t / gw)) ? 1 : 0));
    let table = like.map((v, t) => (v > 0.9 && allowed[t] ? 1 : 0));
    if (table.reduce((n, v) => n + v, 0) < M * 0.03) table = like.map((v, t) => (v > 0.6 && allowed[t] ? 1 : 0));
    const F = Array.from({ length: 4 }, () => new Float32Array(M));
    const far = new Float32Array(M);
    const d = [0, 0, 0, 0];
    const compare = known => {
      const { mean, W } = learn(F, known);
      for (let t = 0; t < M; t++) {
        for (let c = 0; c < 4; c++) d[c] = F[c][t] - mean[c];
        far[t] = sqrt(distance(W, d));
        // Shadows and lamps change the brightness of a surface, but only so much. Beyond that it is
        // something else, such as a dark floor next to a light table.
        const l = (R[t] + G[t] + B[t]) / 3;
        if (l < bright * 0.35 || l > bright * 2.8) far[t] = max(far[t], LEVEL * 3);
        table[t] = far[t] < 4 && allowed[t] ? 1 : 0;
      }
    };
    let light;
    const block = BLOCK / coarse;
    const bright = max(12, lightness(color));
    for (const reach of [12, 9, 6, 4, 3, 2.2, 1.7, 1.7, 1.7]) {
      light = localColor([R, G, B], table, gw, gh, reach, block);
      const { field, bw, bh } = light;
      for (let y = 0, t = 0; y < gh; y++) {
        const [fr, fg, fb] = field.map(f => row(f, bw, bh, (y + 0.5) / block - 0.5));
        for (let x = 0; x < gw; x++, t++) {
          const u = (x + 0.5) / block - 0.5;
          const r = fr(u),
            g = fg(u),
            b = fb(u);
          const k = gain((r + g + b) / 3);
          const dr = (R[t] - r) * k,
            dg = (G[t] - g) * k,
            db = (B[t] - b) * k;
          F[0][t] = (dr + dg + db) / 3;
          F[1][t] = dr - dg;
          F[2][t] = db - (dr + dg) / 2;
          F[3][t] = Math.log(rough[t] * k + 1);
        }
      }
      compare(table);
    }
    // Long thin leftovers are no pieces. When there are many, they belong to the surface, like the dark
    // streaks of wood grain, so it varies more than it seemed.
    const apart = far.map(v => (v > LEVEL ? 1 : 0));
    const chunks = grow(grow(apart, gw, gh, THIN / coarse, 0), gw, gh, (THIN * 2) / coarse, 1);
    const streaks = apart.map((v, t) => (v && !chunks[t] && allowed[t] ? 1 : 0));
    const total = a => a.reduce((n, v) => n + v, 0);
    if (total(streaks) > total(table) * 0.02) compare(table.map((v, t) => v | streaks[t]));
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
    return {
      far,
      gw,
      gh,
      K,
      block,
      colors: [R, G, B],
      lights: [light],
      zone: new Uint8Array(M),
      level,
      strict,
      colored
    };
  }

  // The surface color in a row of cells, as a function of the column.
  function lighting({ lights, zone, gw, gh, block }, y) {
    const maps = lights.map(l => l.field.map(f => row(f, l.bw, l.bh, y / block - 0.5)));
    const at = min(gh - 1, floor(y)) * gw;
    return x => maps[zone[at + min(gw - 1, floor(x))]].map(f => f(x / block - 0.5));
  }

  // A hard shadow splits a table into a lit and a dark part, each a surface of its own. Adds the other
  // part when it is really there: large and reaching the frame, unlike a dark patch on a piece.
  function join(one, other) {
    const { gw, gh, level, block } = one;
    const M = gw * gh;
    const queue = new Int32Array(M);
    const zone = new Uint8Array(M); // 1 and 2 for now, 0 is not known yet
    const fits = other.far.map((v, t) => (v < 4 && one.far[t] > level ? 1 : 0));
    let end = regions(fits, gw, gh, queue, (start, end) => {
      let rim = 0;
      for (let k = start; k < end; k++) {
        const x = queue[k] % gw;
        if (!x || x === gw - 1 || queue[k] < gw || queue[k] >= M - gw) rim++;
      }
      return end - start > M * 0.02 && rim > min(gw, gh) * 0.1;
    });
    if (!end) return null;
    for (let k = 0; k < end; k++) zone[queue[k]] = 2;
    const shaded = zone.map(v => v >> 1);
    for (let t = 0; t < M; t++)
      if (!zone[t] && one.far[t] < 4) {
        zone[t] = 1;
        queue[end++] = t;
      }
    // Everything else, such as pieces, is lit like the nearest part of the table.
    for (let head = 0; head < end; head++)
      around(queue[head], gw, M, t => {
        if (zone[t]) return;
        zone[t] = zone[queue[head]];
        queue[end++] = t;
      });
    for (let t = 0; t < M; t++) zone[t] = zone[t] === 2 ? 1 : 0;
    const far = one.far.map((v, t) => (zone[t] ? other.far[t] : v));
    const lights = [one.lights[0], other.lights[0]];
    // The soft edge of the shadow is a blend of both parts. Drop what consists mostly of that and lies
    // along the edge.
    const lit = grow(zone, gw, gh, 6, 0);
    const dark = grow(zone, gw, gh, 6, 1);
    const blend = new Uint8Array(M);
    const parts = [new Uint8Array(M), new Uint8Array(M).fill(1)].map(zone => ({ gw, gh, block, zone, lights }));
    for (let y = 0, t = 0; y < gh; y++) {
      const [ofLit, ofDark] = parts.map(p => lighting(p, y + 0.5));
      for (let x = 0; x < gw; x++, t++) {
        if (far[t] <= level || lit[t] === dark[t]) continue;
        const [a, b] = [ofLit(x + 0.5), ofDark(x + 0.5)];
        const c = one.colors.map(v => v[t]);
        const mix = (lightness(c) - lightness(b)) / (lightness(a) - lightness(b) || 1);
        if (mix > 0 && mix < 1 && c.every((v, i) => abs(v - b[i] - (a[i] - b[i]) * mix) < 5)) blend[t] = 1;
      }
    }
    const apart = far.map(v => (v > level ? 1 : 0));
    regions(apart, gw, gh, queue, (start, end) => {
      let n = 0;
      for (let k = start; k < end; k++) n += blend[queue[k]];
      if (n > (end - start) * 0.6) for (let k = start; k < end; k++) far[queue[k]] = 0;
      return false;
    });
    return { ...one, far, zone, shaded, lights };
  }

  // How well does this explain the photo? Pieces are blobs of limited size that stand out clearly. The
  // floor or a table edge runs along the frame instead.
  function score({ far, gw, gh, level }) {
    const M = gw * gh;
    const seen = new Uint8Array(M);
    const clear = level * 1.6;
    const blobs = [];
    let surface = 0;
    for (let s = 0; s < M; s++) {
      if (far[s] <= level) surface++;
      if (seen[s] || far[s] <= clear) continue;
      seen[s] = 1;
      const todo = [s];
      const edge = [0, 0, 0, 0];
      let area = 0;
      let strength = 0;
      while (todo.length) {
        const t = todo.pop();
        area++;
        strength += min(1, far[t] / (level * 4));
        const x = t % gw;
        const y = (t - x) / gw;
        if (!x) edge[0]++;
        if (x === gw - 1) edge[1]++;
        if (!y) edge[2]++;
        if (y === gh - 1) edge[3]++;
        for (const u of [x ? t - 1 : t, x < gw - 1 ? t + 1 : t, y ? t - gw : t, y < gh - 1 ? t + gw : t])
          if (!seen[u] && far[u] > clear) {
            seen[u] = 1;
            todo.push(u);
          }
      }
      if (area > M * 0.001 && area < M * 0.3 && max(edge[0], edge[1]) < gh / 3 && max(edge[2], edge[3]) < gw / 3)
        blobs.push({ area, strength });
    }
    // One big patch is not worth more than a few pieces.
    const middle = blobs.map(b => b.area).sort((a, b) => a - b)[blobs.length >> 1];
    const pieces = blobs.reduce((sum, b) => sum + b.strength * min(1, (4 * middle) / b.area), 0);
    return (surface + 4 * pieces) / M;
  }

  // The same comparison for much smaller patches, once it is known roughly where the pieces are. Tells
  // whether a pixel can be surface: its patch agrees with the surface, or differs less than half as
  // much as what is right next to it, which means it lies just outside an edge.
  function closeUp({ data }, w, h, model, solid) {
    const { K, strict } = model;
    const k = max(1, K >> 1);
    const gw = Math.ceil(w / k);
    const gh = Math.ceil(h / k);
    const M = gw * gh;
    const sums = Array.from({ length: 5 }, () => new Float32Array(M));
    const inside = new Uint8Array(M);
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        const t = floor(y / k) * gw + floor(x / k);
        const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
        sums[0][t] += r;
        sums[1][t] += g;
        sums[2][t] += b;
        sums[3][t] += ((r + g + b) / 3) ** 2;
        sums[4][t]++;
        if (solid[i]) inside[t] = 1;
      }
    for (let t = 0; t < M; t++) for (let c = 0; c < 4; c++) sums[c][t] /= sums[4][t];
    const [R, G, B, square] = sums.slice(0, 4).map(c => blur(c, gw, gh));
    const F = Array.from({ length: 4 }, () => new Float32Array(M));
    for (let y = 0, t = 0; y < gh; y++) {
      const lit = lighting(model, ((y + 0.5) * k) / K);
      for (let x = 0; x < gw; x++, t++) {
        const [r, g, b] = lit(((x + 0.5) * k) / K);
        const by = gain((r + g + b) / 3);
        const [dr, dg, db] = [(R[t] - r) * by, (G[t] - g) * by, (B[t] - b) * by];
        F[0][t] = (dr + dg + db) / 3;
        F[1][t] = dr - dg;
        F[2][t] = db - (dr + dg) / 2;
        F[3][t] = Math.log(sqrt(max(0, square[t] - ((R[t] + G[t] + B[t]) / 3) ** 2)) * by + 1);
      }
    }
    const d = [0, 0, 0, 0];
    const { mean, W } = learn(
      F,
      inside.map(v => 1 - v)
    );
    const far = new Float32Array(M);
    for (let t = 0; t < M; t++) {
      for (let c = 0; c < 4; c++) d[c] = F[c][t] - mean[c];
      far[t] = sqrt(distance(W, d));
    }
    const peak = highest(highest(far, 1, gw, gw), gw, gw, gh);
    const alone = 3.5 * strict;
    return y => {
      const at = row(far, gw, gh, (y + 0.5) / k - 0.5);
      const around = row(peak, gw, gh, (y + 0.5) / k - 0.5);
      return x => {
        const u = (x + 0.5) / k - 0.5;
        const v = at(u);
        return v < alone || v < around(u) / 2;
      };
    };
  }
  // The highest value within three cells along one axis.
  function highest(src, step, w, count) {
    const out = new Float32Array(src.length);
    for (let t = 0; t < src.length; t++) {
      const i = step === 1 ? t % w : floor(t / w);
      let v = 0;
      for (let d = max(-3, -i); d <= 3 && i + d < count; d++) v = max(v, src[t + d * step]);
      out[t] = v;
    }
    return out;
  }

  function stand(im, separation) {
    const { width: w, height: h } = im;
    const N = w * h;
    const samples = sample(im);
    // The surface is a common color, but not always the most common one, nor what the frame edge shows:
    // there may be a floor, a dark table edge or a mat. It is the one with pieces on it.
    const options = commonColors(samples).map(color => {
      const model = surface(samples, color);
      const coarse = measure(im, separation, model, 2);
      return { color, model, coarse, value: score(coarse) };
    });
    if (!options.length) return new Uint8Array(N);
    const choice = options.reduce((a, b) => (b.value > a.value ? b : a));
    let shadow = null;
    let value = choice.value;
    for (const o of options) {
      if (o === choice || !sameHue(o.color, choice.color)) continue;
      const both = join(choice.coarse, o.coarse);
      const v = both ? score(both) : 0;
      if (v > value) [shadow, value] = [{ ...both, model: o.model }, v];
    }
    // Each part is learned from its own area only.
    const part = (model, wanted) =>
      measure(im, separation, model, 1, (x, y) => shadow.shaded[(y >> 1) * shadow.gw + (x >> 1)] === wanted);
    const best =
      (shadow && join(part(choice.model, 0), part(shadow.model, 1))) || measure(im, separation, choice.model);
    const { far, gw, gh, K, level, strict, colored } = best;
    // Back to full size: lightness, red against green and blue against yellow, relative to the surface.
    const parts = [0, 1, 2].map(() => new Float32Array(N));
    const [L, A, B] = parts;
    const solid = new Uint8Array(N);
    const { data } = im;
    for (let y = 0, i = 0; y < h; y++) {
      const distant = row(far, gw, gh, (y + 0.5) / K - 0.5);
      const lit = lighting(best, (y + 0.5) / K);
      for (let x = 0; x < w; x++, i++) {
        const [r, g, b] = lit((x + 0.5) / K);
        const k = gain((r + g + b) / 3);
        const dr = (data[i * 4] - r) * k,
          dg = (data[i * 4 + 1] - g) * k,
          db = (data[i * 4 + 2] - b) * k;
        L[i] = (dr + dg + db) / 3;
        A[i] = dr - dg;
        B[i] = db - (dr + dg) / 2;
        if (distant((x + 0.5) / K - 0.5) > level) solid[i] = 1;
      }
    }
    const possible = closeUp(im, w, h, best, solid);
    const rim = new Uint8Array(N);
    for (let y = 0, i = 0; y < h; y++) {
      const could = possible(y);
      for (let x = 0; x < w; x++, i++) if (solid[i] && could(x)) rim[i] = 1;
    }
    peel(solid, rim, parts, w, h, K, strict, i => {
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
  const THIN = 4; // cells, half the width of the widest streak

  // The blur makes regions reach past the true outline. Take off surface-colored pixels from the outside in.
  function peel(solid, rim, parts, w, h, K, strict, alike) {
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
      let front = [];
      for (let i = 0; i < N; i++) {
        if (!solid[i]) continue;
        const x = i % w;
        if (
          (x && !solid[i - 1]) ||
          (x < w - 1 && !solid[i + 1]) ||
          (i >= w && !solid[i - w]) ||
          (i < N - w && !solid[i + w])
        )
          front.push(i);
      }
      // 2 marks pixels already looked at.
      for (const i of front) solid[i] = 2;
      for (let step = 0; step < depth && front.length; step++) {
        const next = [];
        for (const i of front) {
          if (!matches(i)) continue;
          solid[i] = 0;
          const x = i % w;
          for (const j of [x ? i - 1 : i, x < w - 1 ? i + 1 : i, i >= w ? i - w : i, i < N - w ? i + w : i])
            if (solid[j] === 1) {
              solid[j] = 2;
              next.push(j);
            }
        }
        front = next;
      }
      for (let i = 0; i < N; i++) if (solid[i]) solid[i] = 1;
    };
    strip(K * 6, i => {
      if (!rim[i]) return false;
      look(i);
      return distance(G, d) < limit;
    });
    // The last few pixels are a blend of surface and piece, where plain color decides best.
    strip(round(K * 1.5), alike);
  }

  // Calls visit(start, end) for each connected region of a mask; its pixels are queue[start..end].
  // Regions follow each other in the queue, unless visit returns false to drop one.
  function regions(mask, w, h, queue, visit) {
    const N = w * h;
    const seen = new Uint8Array(N);
    let end = 0;
    const take = i => {
      if (seen[i] || !mask[i]) return;
      seen[i] = 1;
      queue[end++] = i;
    };
    for (let seed = 0; seed < N; seed++) {
      if (seen[seed] || !mask[seed]) continue;
      const start = end;
      take(seed);
      for (let head = start; head < end; head++) around(queue[head], w, N, take);
      if (visit(start, end) === false) end = start;
    }
    return end;
  }
  function around(i, w, N, visit) {
    const x = i % w;
    if (x) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < N - w) visit(i + w);
  }
  // What runs along the frame is the floor, a table edge or a shadow.
  function framing(queue, start, end, w, h) {
    let [left, right, top, bottom] = [0, 0, 0, 0];
    for (let k = start; k < end; k++) {
      const x = queue[k] % w;
      if (!x) left++;
      if (x === w - 1) right++;
      if (queue[k] < w) top++;
      if (queue[k] >= w * (h - 1)) bottom++;
    }
    return max(left, right) > h / 3 || max(top, bottom) > w / 3;
  }
  function typicalArea(mask, w, h, queue) {
    const areas = [];
    regions(mask, w, h, queue, (start, end) => {
      if (!framing(queue, start, end, w, h)) areas.push(end - start);
      return false;
    });
    areas.sort((a, b) => b - a);
    const real = areas.filter(a => a > areas[0] * 0.04);
    return real[real.length >> 1] || 0;
  }

  // Pieces that barely touch: shrink everything until thin contacts vanish, then let what is left grow
  // back without meeting. A knob that comes off is too small to count, so it returns to its piece.
  function part(solid, w, h, r, least, queue) {
    const N = w * h;
    const owner = new Int32Array(N);
    let id = 0;
    let end = regions(grow(solid, w, h, r, 0), w, h, queue, (start, end) => {
      if (end - start < least) return false;
      id++;
      for (let k = start; k < end; k++) owner[queue[k]] = id;
    });
    for (let head = 0; head < end; head++) {
      const i = queue[head];
      if (!solid[i]) continue;
      around(i, w, N, j => {
        if (!solid[j]) return;
        if (!owner[j]) {
          owner[j] = owner[i];
          queue[end++] = j;
        } else if (owner[j] !== owner[i]) solid[j] = 0;
      });
    }
  }

  // Returns {x, y, r, b, area, data} per piece: bounds plus RGBA pixels cut to its outline.
  function segment(im, separation, limit = 120) {
    const { width: w, height: h, data } = im;
    const N = w * h;
    // Transparent margins are outside the photograph. Give the color filters a
    // neutral surface there, then exclude those pixels from every component.
    let input = im;
    for (let j = 3; j < data.length; j += 4) {
      if (data[j]) continue;
      const [color] = commonColors(sample(im), 1);
      if (!color) return [];
      const pixels = new Uint8ClampedArray(data);
      for (; j < pixels.length; j += 4)
        if (!pixels[j]) pixels.set(color, j - 3);
      input = { width: w, height: h, data: pixels };
      break;
    }
    const solid = stand(input, separation);
    if (input !== im) for (let i = 0; i < N; i++) if (!data[i * 4 + 3]) solid[i] = 0;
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
    if (input !== im) for (let i = 0; i < N; i++) if (!data[i * 4 + 3]) visit(i);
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
    // Unless it is so large that it must be surface, enclosed by joined pieces or a dark table edge.
    for (let seed = 0; seed < N; seed++) {
      if (open[seed] || solid[seed]) continue;
      head = end = 0;
      visit(seed);
      while (head < end) {
        const i = queue[head++];
        const x = i % w;
        if (x) visit(i - 1);
        if (x < w - 1) visit(i + 1);
        if (i >= w) visit(i - w);
        if (i < N - w) visit(i + w);
      }
      if (end < N * 0.004) for (let k = 0; k < end; k++) solid[queue[k]] = 1;
    }
    // Shave off wood grain, scratches and hairline bridges, then restore the true outline. How much is
    // too thin depends on the size of the pieces: the necks of their knobs must survive.
    const first = max(1, round(max(w, h) * 0.006));
    const size = sqrt(typicalArea(grow(solid, w, h, first, 0), w, h, queue)) + first * 2;
    const r = max(1, round(size * 0.055));
    const core = grow(grow(solid, w, h, r, 0), w, h, r * 2, 1);
    for (let i = 0; i < N; i++) solid[i] &= core[i];
    part(solid, w, h, round(size * 0.13), size * size * 0.08, queue);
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
        end > N * 0.4 ||
        framing(queue, 0, end, w, h)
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

  root.Vision = Object.assign(root.Vision || {}, { segment, readingOrder });
})(globalThis);
