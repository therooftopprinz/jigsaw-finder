// Find how a flat scene was tilted and undo it.
(root => {
  const { min, max, floor, ceil, hypot, abs, sqrt, round, cbrt } = Math;
  const V = (root.Vision = root.Vision || {});

  // Phone main cameras: focal length in units of the longer image side.
  const FOCAL = 0.74;

  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = a => {
    const n = hypot(...a);
    return a.map(v => v / n);
  };
  const frame = ({ width: w, height: h }) => [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h }
  ];

  // Screen coordinates increase downwards. Preserve the first handle for 90 degree rotations.
  function orderedCorners(points) {
    const x = points.reduce((a, p) => a + p.x, 0) / 4;
    const y = points.reduce((a, p) => a + p.y, 0) / 4;
    const angle = p => Math.atan2(p.y - y, p.x - x);
    const sorted = points.slice().sort((a, b) => angle(a) - angle(b));
    const start = sorted.indexOf(points[0]);
    const result = sorted.slice(start).concat(sorted.slice(0, start));
    return result.every((p, i) => {
      const q = result[(i + 1) % 4];
      const r = result[(i + 2) % 4];
      return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) >= 100;
    })
      ? result
      : null;
  }

  // Four long straight edges enclosing the subject. support: share of each side that must agree.
  function corners(image, support = 0.18) {
    const { im, k } = V.reduce(image, 600);
    const { width: w, height: h, data: d } = im;
    let seed = 7;
    const rand = n => floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n);
    const edges = [];
    for (let e = 0; e < 4; e++) {
      const hor = e % 2;
      const L = hor ? h : w;
      const D = hor ? w : h;
      const P = [];
      for (let a = floor(0.18 * L); a < 0.82 * L; a++) {
        let best = 32;
        let b = null;
        let outer = null;
        for (let j = 3; j < D * 0.38; j++) {
          const v = e < 2 ? j : D - 1 - j;
          const t = 4 * (hor ? a * w + v : v * w + a);
          const f = hor ? 8 : 8 * w;
          let r = 0;
          for (let l = 0; l < 3; l++) r += abs((d[t + l - f] ?? 0) - (d[t + l + f] ?? 0));
          r /= 1 + (5 * j) / D;
          // The outermost clear edge matters too: busy pictures have stronger edges inside.
          if (outer === null && r > 45) outer = v;
          if (r > best) {
            best = r;
            b = v;
          }
        }
        if (b !== null) P.push([a, b]);
        if (outer !== null && abs(outer - b) > 6) P.push([a, outer]);
      }
      let n = 0;
      let line = null;
      for (let t = 0; t < 240 && P.length; t++) {
        const [x, y] = P[rand(P.length)];
        const [u, v] = P[rand(P.length)];
        const m = (v - y) / (u - x);
        if (!(abs(m) < 0.8)) continue;
        const b = y - m * x;
        const z = P.filter(([a, j]) => abs(j - a * m - b) < 3).length;
        if (z > n) {
          n = z;
          line = { m, b };
        }
      }
      if (!line || n < L * support) return null;
      edges.push(line);
    }
    // Edges are top, left, bottom, right. Corners go clockwise from the top left.
    const at = (level, upright) => {
      const a = edges[level];
      const b = edges[upright];
      const x = (b.m * a.b + b.b) / (1 - b.m * a.m);
      return { x: min(image.width, max(0, x / k)), y: min(image.height, max(0, (a.m * x + a.b) / k)) };
    };
    return orderedCorners([at(0, 1), at(0, 3), at(2, 3), at(2, 1)]);
  }

  // Rays leave the camera through (x, y, focal) with the image center as origin.
  const ray = (im, p) => [p.x - im.width / 2, p.y - im.height / 2, FOCAL * max(im.width, im.height)];

  // Parallel sides of a rectangle meet on the horizon of its plane.
  function normalFromQuad(im, q) {
    const r = q.map(p => ray(im, p));
    const u = cross(cross(r[0], r[1]), cross(r[3], r[2]));
    const v = cross(cross(r[1], r[2]), cross(r[0], r[3]));
    const n = cross(u, v);
    if (!(hypot(...n) > 0)) return [0, 0, 1];
    const z = unit(n);
    return z[2] < 0 ? z.map(a => -a) : z;
  }

  // Size of the bumps along the outline: its length per turning. Joined parts have the same knobs as
  // loose pieces, so unlike the area this does not grow with the number of pieces.
  function knobs({ width, height, data }, sigma) {
    const pad = ceil(3 * sigma) + 1;
    const w = width + 2 * pad;
    const h = height + 2 * pad;
    const solid = new Float32Array(w * h);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) solid[(y + pad) * w + x + pad] = data[(y * width + x) * 4 + 3] ? 1 : 0;
    const m = V.blur(solid, w, h, sigma);
    let outline = 0;
    let turning = 0;
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = (m[i + 1] - m[i - 1]) / 2;
        const gy = (m[i + w] - m[i - w]) / 2;
        const g = hypot(gx, gy);
        if (g < 1e-3) continue;
        const xx = m[i + 1] + m[i - 1] - 2 * m[i];
        const yy = m[i + w] + m[i - w] - 2 * m[i];
        const xy = (m[i + w + 1] - m[i + w - 1] - m[i - w + 1] + m[i - w - 1]) / 4;
        outline += g;
        turning += g * min(1, abs(xx * gy * gy - 2 * xy * gx * gy + yy * gx * gx) / g ** 3);
      }
    return outline / max(1e-9, turning);
  }

  // Leaves out parts that are joined already, whose size says nothing about their distance.
  function loose(pieces) {
    const low = list => list.slice().sort((a, b) => a - b)[list.length >> 2];
    const sigma = max(1, 0.03 * sqrt(low(pieces.map(p => p.area))));
    const count = pieces.map(p => p.area / knobs(p, sigma) ** 2);
    const one = low(count);
    return pieces.filter((_, i) => count[i] < one * 1.6);
  }

  // Equal pieces look smaller further away: the cube root of apparent area is linear in image
  // position, with exactly the plane normal as its gradient. Null when the photo is level enough
  // or the pieces do not settle it.
  function normalFromPieces(im, all) {
    const pieces = all.length < 8 ? all : loose(all);
    if (pieces.length < 8) return null;
    const scale = max(im.width, im.height);
    const pts = pieces.map(p => ({
      x: (p.x + p.r) / 2 / scale - im.width / scale / 2,
      y: (p.y + p.b) / 2 / scale - im.height / scale / 2,
      v: cbrt(p.area)
    }));
    const mid = pts.map(p => p.v).sort((a, b) => a - b)[pts.length >> 1];
    let fit = [1, 0, 0];
    let spread = 0.3;
    let used = 0;
    let M;
    for (let pass = 0; pass < 25; pass++) {
      M = [
        [1e-9, 0, 0],
        [0, 1e-9, 0],
        [0, 0, 1e-9]
      ];
      const b = [0, 0, 0];
      const errors = pts.map(p => abs(p.v / mid - fit[0] - fit[1] * p.x - fit[2] * p.y));
      if (pass) spread = max(0.02, errors.slice().sort((a, b) => a - b)[errors.length >> 1] * 1.48);
      used = 0;
      pts.forEach((p, i) => {
        const w = 1 / (1 + (errors[i] / (2 * spread)) ** 4);
        used += w;
        const t = [1, p.x, p.y];
        for (let r = 0; r < 3; r++) {
          b[r] += (w * t[r] * p.v) / mid;
          for (let c = 0; c < 3; c++) M[r][c] += w * t[r] * t[c];
        }
      });
      const det = dot(M[0], cross(M[1], M[2]));
      if (abs(det) < 1e-7) return null;
      const inverse = [cross(M[1], M[2]), cross(M[2], M[0]), cross(M[0], M[1])].map(r => r.map(v => v / det));
      fit = [0, 1, 2].map(c => inverse[0][c] * b[0] + inverse[1][c] * b[1] + inverse[2][c] * b[2]);
      M = inverse;
    }
    const slope = hypot(fit[1], fit[2]);
    // Tabs and blanks make honest piece sizes vary, so correct only a trend far beyond that.
    let sum = 0;
    for (const p of pts) sum += min(3 * spread, abs(p.v / mid - fit[0] - fit[1] * p.x - fit[2] * p.y)) ** 2;
    const doubt = sqrt((sum / (pts.length - 3)) * max(abs(M[1][1]), abs(M[2][2])));
    if (used < 6 || slope < 0.2 || slope < doubt * 3.6 || fit[0] < 0.2) return null;
    const n = unit([fit[1], fit[2], fit[0] / FOCAL]);
    // Beyond about 55 degrees the photo is unusable and the estimate surely wrong.
    return n[2] > 0.57 ? n : null;
  }

  // Coordinates in a level view and back, turning the camera the shortest way to face the plane.
  function level(im, n) {
    const f = FOCAL * max(im.width, im.height);
    const c = 1 / (1 + n[2]);
    const [a, b, z] = n;
    const R = [
      [1 - a * a * c, -a * b * c, -a],
      [-a * b * c, 1 - b * b * c, -b],
      [a, b, z]
    ];
    return {
      to(p) {
        const r = ray(im, p);
        const q = dot(R[2], r);
        return { x: (f * dot(R[0], r)) / q, y: (f * dot(R[1], r)) / q };
      },
      from(p) {
        const r = [p.x, p.y, f];
        const q = [0, 1, 2].map(i => R[0][i] * r[0] + R[1][i] * r[1] + R[2][i] * r[2]);
        return { x: (f * q[0]) / q[2] + im.width / 2, y: (f * q[1]) / q[2] + im.height / 2 };
      }
    };
  }

  const length = (a, b) => hypot(a.x - b.x, a.y - b.y);

  // True width / height of a photographed rectangle.
  function aspect(im, q) {
    const p = q.map(level(im, normalFromQuad(im, q)).to);
    const a = (length(p[0], p[1]) + length(p[3], p[2])) / (length(p[0], p[3]) + length(p[1], p[2]));
    return a > 0.1 && a < 10 ? a : 0;
  }

  // From a square to the four corners: at(u, v) with both between 0 and 1.
  function projection([a, b, c, d]) {
    const X = b.x - c.x,
      Y = b.y - c.y,
      U = d.x - c.x,
      S = d.y - c.y;
    const A = a.x - b.x + c.x - d.x,
      B = a.y - b.y + c.y - d.y;
    const G = (A * S - B * U) / (X * S - Y * U),
      J = (X * B - Y * A) / (X * S - Y * U);
    const at = (u, v) => {
      const z = 1 + G * u + J * v;
      const f = (u * (1 + G)) / z,
        g = (v * (1 + J)) / z;
      return { x: a.x + f * (b.x - a.x) + g * (d.x - a.x), y: a.y + f * (b.y - a.y) + g * (d.y - a.y) };
    };
    return { G, J, at };
  }

  function rectify(im, q, ratio, longest = 1900) {
    const [a, b, c, d] = q;
    const W = (length(a, b) + length(c, d)) / 2;
    const H = (length(a, d) + length(b, c)) / 2;
    const R = ratio || W / H;
    const L = min(longest, max(W, H));
    const w = round(L * min(1, R));
    const h = round(L * min(1, 1 / R));
    if (!(min(w, h) >= 20)) return null;
    const { G, J } = projection(q);
    const src = im.data;
    const out = new Uint8ClampedArray(w * h * 4);
    let padded = false;
    for (let y = 0, t = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w,
          v = (y + 0.5) / h,
          z = 1 + G * u + J * v;
        const f = (u * (1 + G)) / z,
          g = (v * (1 + J)) / z;
        // Leveling a tilted photo leaves wedges outside the camera footprint.
        // Never extend a partial puzzle assembly into those wedges.
        const sx = a.x + f * (b.x - a.x) + g * (d.x - a.x);
        const sy = a.y + f * (b.y - a.y) + g * (d.y - a.y);
        if (!(sx >= 0 && sy >= 0 && sx < im.width && sy < im.height)) {
          padded = true;
          t += 4;
          continue;
        }
        let px = min(im.width - 1.001, max(0, sx - 0.5));
        let py = min(im.height - 1.001, max(0, sy - 0.5));
        let j = 4 * (floor(py) * im.width + floor(px));
        let k = j + 4 * im.width;
        px %= 1;
        py %= 1;
        for (let e = 0; e < 3; e++, j++, k++)
          out[t++] = (src[j] * (1 - px) + src[j + 4] * px) * (1 - py) + (src[k] * (1 - px) + src[k + 4] * px) * py;
        out[t++] = 255;
      }
    return { width: w, height: h, data: out, padded };
  }

  const box = p => [
    { x: p.x, y: p.y },
    { x: p.r, y: p.y },
    { x: p.r, y: p.b },
    { x: p.x, y: p.b }
  ];

  // The level view of a plane that holds all points: its corners in the photo and width / height.
  function facing(im, n, points) {
    const view = level(im, n);
    // If detections run off the photo, their boxes can omit a whole joined
    // section. Keep the camera footprint when the horizon is safely outside it.
    const edge = points.some(p => p.x <= 2 || p.y <= 2 || p.x >= im.width - 3 || p.y >= im.height - 3);
    const corners = frame(im);
    const safe = corners.every(p => dot(n, ray(im, p)) > FOCAL * max(im.width, im.height) * 0.4);
    const at = (edge && safe ? points.concat(corners) : points).map(view.to);
    let x0 = min(...at.map(p => p.x));
    let y0 = min(...at.map(p => p.y));
    let x1 = max(...at.map(p => p.x));
    let y1 = max(...at.map(p => p.y));
    const pad = 0.04 * max(x1 - x0, y1 - y0);
    ((x0 -= pad), (y0 -= pad), (x1 += pad), (y1 += pad));
    return { quad: box({ x: x0, y: y0, r: x1, b: y1 }).map(view.from), ratio: (x1 - x0) / (y1 - y0) };
  }

  // The tilt of a photo as measured by parts whose place in the reference is known. Seen level, all
  // of them have the same scale and the exact shape they have there. Joined parts say the most.
  // view: {raw: size of the photo, corners, flat: size of the view cut from it}.
  // all: {box in the view, links} per piece. links: x, y in the view and x, y in the reference, and
  // so on. Null for pieces that are not surely placed.
  // Returns a better view {how, quad, ratio}, or null when the present one will do.
  function align({ raw, corners: quad, flat }, all) {
    const { at } = projection(quad);
    const origin = p => at(p.x / flat.width, p.y / flat.height);
    const groups = all
      .filter(p => p.links?.length >= 4 * 4)
      .map(({ links }) =>
        Array.from({ length: links.length / 4 }, (_, i) => ({
          ...origin({ x: links[i * 4], y: links[i * 4 + 1] }),
          u: links[i * 4 + 2],
          v: links[i * 4 + 3],
          w: 1
        }))
      );
    const total = groups.reduce((sum, g) => sum + g.length, 0);
    if (total < 24) return null;

    // Misfit in reference pixels, squared, with the best shared scale and the best turn for each part.
    const fit = (n, each) => {
      const { to } = level(raw, n);
      let [pp, qq, pq] = [0, 0, 0];
      const list = groups.map(g => {
        const m = g.map(l => ({ ...to(l), u: l.u, v: l.v, w: l.w }));
        const all = m.reduce((sum, l) => sum + l.w, 0) || 1e-9;
        const mean = key => m.reduce((sum, l) => sum + l.w * l[key], 0) / all;
        const [x, y, u, v] = ['x', 'y', 'u', 'v'].map(mean);
        let [c, s] = [0, 0];
        for (const l of m) {
          ((l.x -= x), (l.y -= y), (l.u -= u), (l.v -= v));
          pp += l.w * (l.x * l.x + l.y * l.y);
          qq += l.w * (l.u * l.u + l.v * l.v);
          c += l.w * (l.x * l.u + l.y * l.v);
          s += l.w * (l.x * l.v - l.y * l.u);
        }
        const size = hypot(c, s) || 1e-9;
        pq += size;
        return { m, c: c / size, s: s / size };
      });
      if (each) {
        const k = pq / pp;
        list.forEach(({ m, c, s }, i) =>
          m.forEach((l, j) => each(groups[i][j], hypot(k * (c * l.x - s * l.y) - l.u, k * (s * l.x + c * l.y) - l.v)))
        );
      }
      return qq - (pq * pq) / pp;
    };

    const normal = ([a, b]) => unit([a, b, 1]);
    const now = normalFromQuad(raw, quad);
    // Search from both the present view and an untilted camera, as links that fit neither well are
    // ignored more and more.
    const search = start => {
      let tilt = start;
      for (const g of groups) for (const l of g) l.w = 1;
      for (let pass = 0; pass < 8; pass++) {
        let best = fit(normal(tilt));
        for (let step = pass ? 0.05 : 0.2; step > 0.001;) {
          let moved = false;
          for (const [a, b] of [
            [step, 0],
            [-step, 0],
            [0, step],
            [0, -step]
          ]) {
            const next = [tilt[0] + a, tilt[1] + b];
            if (hypot(...next) > 1.4) continue;
            const v = fit(normal(next));
            if (v < best) ((best = v), (tilt = next), (moved = true));
          }
          if (!moved) step /= 2;
        }
        const errors = [];
        fit(normal(tilt), (l, e) => errors.push((l.e = e)));
        const spread = max(0.7, 1.48 * errors.sort((a, b) => a - b)[errors.length >> 1]);
        for (const g of groups) for (const l of g) l.w = 1 / (1 + (l.e / (2 * spread)) ** 4);
        if (pass === 7) return { tilt, spread };
      }
    };
    const found = [search([now[0] / now[2], now[1] / now[2]]), search([0, 0])].sort((a, b) => a.spread - b.spread)[0];
    const n = normal(found.tilt);
    const degrees = v => v * (180 / Math.PI);
    const turned = degrees(Math.acos(min(1, dot(n, now))));
    // How far could the angle be off? The flatter the misfit around its lowest point, the further.
    const near = (a, b) => fit(normal([found.tilt[0] + a * 0.02, found.tilt[1] + b * 0.02])) / 0.02 ** 2;
    const middle = near(0, 0);
    const aa = (near(1, 0) + near(-1, 0)) / 2 - middle;
    const bb = (near(0, 1) + near(0, -1)) / 2 - middle;
    const ab = (near(1, 1) + near(-1, -1) - near(1, -1) - near(-1, 1)) / 8;
    const least = (aa + bb) / 2 - hypot((aa - bb) / 2, ab);
    const doubt = least > 0 ? degrees(found.spread / sqrt(least)) : Infinity;
    // Leave well alone: a small tilt does no harm.
    if (turned < 6 || doubt > 3 || turned < 3 * doubt || n[2] < 0.57) return null;
    if (degrees(Math.acos(min(1, n[2]))) < 3) return { how: 'none', quad: frame(raw), ratio: raw.width / raw.height };
    return {
      how: 'parts',
      ...facing(
        raw,
        n,
        all.flatMap(p => box(p.box).map(origin))
      )
    };
  }

  // Work out the best view of a photo of loose pieces without asking.
  // how: 'mat' when a rectangular mat frames them, 'pieces' when their sizes reveal the tilt,
  // 'none' when the photo is used as it is.
  function straighten(im, separation) {
    const { im: small, k } = V.reduce(im, 900);
    const found = V.segment(small, separation);
    const mat = corners(small, 0.4);
    if (mat) {
      const n = normalFromQuad(small, mat);
      const size = (length(mat[0], mat[1]) * length(mat[1], mat[2])) / (small.width * small.height);
      const flat = n[2] > 0.57 && size > 0.3 && rectify(small, mat, aspect(small, mat), 900);
      if (flat) {
        const inside = V.segment(flat, separation).length;
        if (inside && inside >= found.length)
          return { how: 'mat', quad: mat.map(p => ({ x: p.x / k, y: p.y / k })), ratio: aspect(small, mat) };
      }
    }
    const whole = found.filter(p => p.x > 1 && p.y > 1 && p.r < small.width - 2 && p.b < small.height - 2);
    const n = normalFromPieces(small, whole);
    if (n) {
      const { quad, ratio } = facing(
        small,
        n,
        found.flatMap(p => box(p))
      );
      return { how: 'pieces', quad: quad.map(p => ({ x: p.x / k, y: p.y / k })), ratio };
    }
    return { how: 'none', quad: frame(im), ratio: im.width / im.height };
  }

  Object.assign(V, {
    frame,
    orderedCorners,
    corners,
    normalFromQuad,
    normalFromPieces,
    level,
    aspect,
    align,
    rectify,
    straighten
  });
})(globalThis);
