import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vision as V, fur, laminate, photo, picture, solid } from './helpers.mjs';

const reference = picture();
const degrees = (a, b) => (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI;
const nearest = (list, p) => list.find(q => Math.hypot((q.x + q.r) / 2 - p.px, (q.y + q.b) / 2 - p.py) < 25);

test('finds every piece on grainy, unevenly lit wood and nothing else', () => {
  const { im, pieces } = photo(reference);
  const found = V.segment(im, 29);
  assert.equal(found.length, pieces.length);
  for (const p of pieces) assert.ok(nearest(found, p), `piece at ${p.px}, ${p.py}`);
});

test('finds whole pieces of pale fur on a patterned gray table', () => {
  const { im, pieces } = photo(fur(), { table: laminate });
  const found = V.segment(im, 29);
  assert.equal(found.length, pieces.length);
  const areas = found.map(p => p.area).sort((a, b) => a - b);
  for (const p of pieces) assert.ok(nearest(found, p), `piece at ${p.px}, ${p.py}`);
  assert.ok(areas[0] > 9847 * 0.85 && areas.at(-1) < 9847 * 1.15, 'outlines fit: ' + areas);
});

test('finds pieces across a hard shadow, with a dark floor beyond the table edge', () => {
  // The shadow of a phone and an arm falls over the top half; the floor shows along the bottom.
  const table = (x, y, light) => (y > 330 ? [24, 19, 26] : laminate(x, y, light));
  const shade = (x, y) => (y < -90 + 60 * Math.sin(x / 90) ? 0.55 : 1);
  for (const picture of [reference, fur()]) {
    const { im, pieces } = photo(picture, { table, shade, half: 32, cols: 5, rows: 5 });
    const found = V.segment(im, 29);
    assert.equal(found.length, pieces.length);
    for (const p of pieces) assert.ok(nearest(found, p), `piece at ${p.px}, ${p.py}`);
    const areas = found.map(p => p.area).sort((a, b) => a - b);
    assert.ok(areas[0] > areas[12] * 0.7 && areas.at(-1) < areas[12] * 1.3, 'outlines fit: ' + areas);
  }
});

test('places look-alike fur by its strands once the scale is known', () => {
  // Dark fur: hardly any features, and the same colors everywhere.
  const dark = fur();
  for (let i = 0; i < dark.data.length; i++) if (i % 4 < 3) dark.data[i] = 12 + dark.data[i] * 0.25;
  const reference = { thumb: V.thumbnail(dark) };
  for (const band of ['fine', 'wide', 'coarse']) reference[band] = V.relief(dark, band);
  const scale = 34 / 50;
  const { im, pieces } = photo(dark);
  const found = V.segment(im, 29);
  let right = 0;
  for (const p of pieces) {
    const pose = V.closer(nearest(found, p), reference, scale);
    if (!pose) continue;
    assert.ok(Math.hypot(pose.x - p.x, pose.y - p.y) < 6, 'a confident placement must be correct');
    assert.ok(Math.cos(pose.a + p.a) > 0.99);
    right++;
  }
  assert.ok(right >= 7, `${right} of 9 placed`);
  const strangers = V.segment(photo(dark, { mirror: true, seed: 8, cols: 2, rows: 2 }).im, 29);
  assert.equal(strangers.filter(p => V.closer(p, reference, scale)).length, 0);
});

test('works out the common scale from uncertain guesses', () => {
  const guess = (s, fine, points = 4000) => ({ s, fine, points });
  const right = [guess(0.42, 0.7), guess(0.43, 0.6), guess(0.41, 0.66)];
  const scattered = [guess(0.17, 0.5), guess(0.28, 0.45), guess(0.9, 0.4)];
  assert.ok(Math.abs(V.commonScale([...right, null, ...scattered]) - 0.42) < 0.02);
  assert.equal(V.commonScale(scattered), 0);
  // However well it fits, a guess that leaves only a few pixels says little.
  assert.equal(V.commonScale([guess(0.05, 0.9, 200), guess(0.05, 0.9, 200)]), 0);
});

// Placed pieces of a puzzle with 60 x 62 cells that leans a little in its picture.
const cell = (i, j) => ({ x: 25 + 60 * i - 0.3 * j, y: 22 + 0.4 * i + 62 * j });
const known = (n, at) =>
  Array.from({ length: n }, (_, k) => ({
    body: { cx: 80, cy: 75, turn: 0, size: 150, width: 170, height: 160 },
    pose: { s: 0.4, a: ((k % 4) * Math.PI) / 2, ...at(k) }
  }));

test('learns the grid a puzzle is cut in from the pieces placed so far', () => {
  const near = k => {
    const c = cell((k * 7) % 13, (k * 5) % 9);
    return { x: c.x + 5 * Math.sin(k * 2.3), y: c.y + 5 * Math.sin(k * 4.1) };
  };
  const pieces = known(24, near);
  pieces.push({ ...pieces[0], body: { ...pieces[0].body, size: 420 } }); // a joined part, off the grid
  const { size, grid, count } = V.cut(pieces);
  assert.ok(Math.abs(size - 60) < 1 && count === 24);
  assert.ok(Math.abs(grid.u[0] - 60) < 0.6 && Math.abs(grid.v[1] - 62) < 0.6, JSON.stringify(grid));
  // Too few pieces, or pieces lying anywhere, still tell the size but show no grid.
  assert.equal(V.cut(known(8, near)).grid, null);
  const anywhere = V.cut(known(24, k => ({ x: (k * 137.3) % 780, y: (k * 91.7) % 560 })));
  assert.equal(anywhere.grid, null);
  assert.ok(Math.abs(anywhere.size - 60) < 1);
  assert.equal(V.cut(known(2, near)), null);
});

test('places nearly plain pieces with the help of the grid, and only suggests places when in doubt', () => {
  // Soft, dark shades without any sharp detail.
  const shades = seed => {
    const im = picture(816, 612, seed);
    for (const c of [0, 1, 2]) {
      const plane = Float32Array.from({ length: 816 * 612 }, (_, i) => im.data[i * 4 + c]);
      V.blur(plane, 816, 612, 14).forEach((v, i) => (im.data[i * 4 + c] = 10 + v * 0.4));
    }
    return im;
  };
  const soft = shades(21);
  const reference = { thumb: V.thumbnail(soft), fine: V.relief(soft, 'fine'), wide: V.relief(soft, 'wide') };
  const cut = { size: 68, grid: { o: [34, 34], u: [68, 0], v: [0, 68] } };
  const cutOut = (x, y, a, from = soft) => {
    const [n, s] = [190, 0.5];
    const data = new Uint8ClampedArray(n * n * 4);
    for (let v = 0; v < n; v++)
      for (let u = 0; u < n; u++) {
        const [p, q] = [(u - n / 2) * s, (v - n / 2) * s];
        if (!solid(p / 34, q / 34)) continue;
        const X = Math.round(x + Math.cos(a) * p - Math.sin(a) * q);
        const Y = Math.round(y + Math.sin(a) * p + Math.cos(a) * q);
        if (X < 0 || Y < 0 || X >= 816 || Y >= 612) continue;
        for (let c = 0; c < 3; c++) data[(v * n + u) * 4 + c] = from.data[(Y * 816 + X) * 4 + c] * 0.85 + ((u * v) % 5);
        data[(v * n + u) * 4 + 3] = 255;
      }
    return { width: n, height: n, data };
  };
  let right = 0;
  for (const [i, j, turn] of [
    [2, 1, 0],
    [5, 6, 1],
    [9, 3, 2],
    [7, 7, 3]
  ]) {
    const [x, y, a] = [34 + 68 * i, 34 + 68 * j, (turn * Math.PI) / 2];
    const { pose, spots } = V.slot(cutOut(x + 3, y - 2, a), reference, cut, 0.5);
    assert.ok(spots.length && spots.length <= 4);
    if (!pose) continue;
    assert.ok(Math.hypot(pose.x - x - 3, pose.y - y + 2) < 5 && Math.cos(pose.a - a) > 0.98, JSON.stringify(pose));
    right++;
    const taken = V.slot(cutOut(x, y, a), reference, cut, 0.5, [{ x, y }]);
    assert.ok(!taken.pose, 'its place is taken');
    assert.ok(taken.spots.every(s => Math.hypot(s.x - x, s.y - y) > 30));
  }
  assert.ok(right >= 3, `${right} of 4 placed`);
  const other = shades(5);
  for (const [x, y] of [
    [374, 306],
    [170, 442]
  ])
    assert.equal(V.slot(cutOut(x, y, 0, other), reference, cut, 0.5).pose, null, 'from another puzzle');
});

test('places a large joined part', () => {
  // A third of the picture, turned, on a plain table. Its outline is a rough circle.
  const [w, h, a] = [760, 700, 0.7];
  const [co, si] = [Math.cos(a), Math.sin(a)];
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (x - w / 2) * 0.8,
        dy = (y - h / 2) * 0.8;
      if (Math.hypot(dx, dy) > 235 + 14 * Math.sin(12 * Math.atan2(dy, dx))) continue;
      const [u, v] = [430 + co * dx - si * dy, 330 + si * dx + co * dy].map(Math.round);
      for (let c = 0; c < 3; c++) data[(y * w + x) * 4 + c] = reference.data[(v * reference.width + u) * 4 + c] * 0.85;
      data[(y * w + x) * 4 + 3] = 255;
    }
  const ops = V.createOps();
  const tiles = V.tiles(reference.width, reference.height);
  const features = V.join(tiles.map(tile => ops.tile({ im: V.crop(reference, tile.x, tile.y, tile.w, tile.h), tile })));
  ops.reference({ features, thumb: V.thumbnail(reference) });
  const im = { width: w, height: h, data };
  assert.ok(V.hasMore(im));
  for (const closer of [false, true]) {
    const f = ops.features({ im, closer });
    const p = V.accept(ops.pose({ ...f, pairs: ops.nearest(f) }));
    assert.ok(p && Math.hypot(p.x - 430, p.y - 330) < 5 && Math.abs(p.a - a) < 0.03, JSON.stringify(p));
  }
});

test('keeps single pieces next to large joined parts', () => {
  const w = 900,
    h = 800;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const parts = [
    [60, 60, 400, 300],
    [520, 60, 320, 330],
    [80, 480, 90, 90],
    [300, 480, 90, 90],
    [560, 520, 90, 90]
  ];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const on = parts.some(([a, b, c, d]) => x >= a && y >= b && x < a + c && y < b + d);
      const v = on ? 60 + (((x * 7) ^ (y * 5)) % 60) : 190 + (((x * 13) ^ (y * 11)) % 9);
      data.set([v, v * 0.9, v * 0.8], (y * w + x) * 4);
    }
  assert.equal(V.segment({ width: w, height: h, data }, 29).length, parts.length);
});

test('an empty table has no pieces', () => {
  assert.equal(V.segment(photo(reference, { cols: 0, rows: 0, table: laminate }).im, 29).length, 0);
  assert.equal(V.segment(photo(reference, { cols: 0, rows: 0 }).im, 29).length, 0);
});

test('places pieces where they belong and rejects pieces from elsewhere', () => {
  const ops = V.createOps();
  const features = V.join(
    V.tiles(reference.width, reference.height).map(tile =>
      ops.tile({ im: V.crop(reference, tile.x, tile.y, tile.w, tile.h), tile })
    )
  );
  ops.reference({ features, thumb: ops.thumbnail({ im: reference }) });
  const place = im => {
    const f = ops.features({ im });
    return V.accept(ops.pose({ ...f, pairs: ops.nearest(f) }));
  };
  const { im, pieces } = photo(reference);
  const found = V.segment(im, 29);
  let right = 0;
  for (const p of pieces) {
    const pose = place(nearest(found, p));
    if (!pose) continue;
    assert.ok(Math.hypot(pose.x - p.x, pose.y - p.y) < 12, 'a confident placement must be correct');
    assert.ok(Math.abs(Math.log(pose.s / (34 / 50))) < 0.08);
    assert.ok(Math.cos(pose.a + p.a) > 0.99);
    right++;
  }
  assert.ok(right >= pieces.length - 1, `${right} of ${pieces.length} placed`);
  const strangers = V.segment(photo(reference, { mirror: true, seed: 8 }).im, 29);
  assert.equal(strangers.length, 9);
  assert.equal(strangers.filter(place).length, 0);
});

test('works out a tilted camera from the pieces and levels the photo', () => {
  const tilt = 32;
  const { im, pieces } = photo(reference, { tilt, half: 34, cols: 4, rows: 4 });
  const spread = list => {
    const areas = list.map(p => p.area).sort((a, b) => a - b);
    return areas.at(-1) / areas[0];
  };
  const before = V.segment(im, 29);
  assert.equal(before.length, pieces.length);
  const angle = (tilt * Math.PI) / 180;
  const n = V.normalFromPieces(im, before);
  assert.ok(n, 'tilt detected');
  assert.ok(
    Math.min(degrees(n, [0, -Math.sin(angle), Math.cos(angle)]), degrees(n, [0, Math.sin(angle), Math.cos(angle)])) < 8
  );
  const view = V.straighten(im, 29);
  assert.equal(view.how, 'pieces');
  const after = V.segment(V.rectify(im, view.quad, view.ratio), 29);
  assert.equal(after.length, pieces.length);
  assert.ok(spread(before) > 2 && spread(after) < 1.6, `${spread(before)} then ${spread(after)}`);
});

// The outline of cols x rows joined pieces, around a point of a 675 x 900 photo.
function part(cols, rows, x, y, half) {
  const width = Math.ceil((cols * 2 + 1.2) * half);
  const height = Math.ceil((rows * 2 + 1.2) * half);
  const data = new Uint8ClampedArray(width * height * 4);
  let area = 0;
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++)
      for (let c = 0; c < cols * rows; c++) {
        const u = (i + 0.5 - width / 2) / half + cols - 1 - 2 * (c % cols);
        const v = (j + 0.5 - height / 2) / half + rows - 1 - 2 * Math.floor(c / cols);
        // Every other piece is turned, so knobs meet dents.
        if (((c % cols) + Math.floor(c / cols)) % 2 ? !solid(v, u) : !solid(u, v)) continue;
        data[(j * width + i) * 4 + 3] = 255;
        area++;
        break;
      }
  return { x: x - width / 2, y: y - height / 2, r: x + width / 2, b: y + height / 2, width, height, area, data };
}

test('does not mistake joined parts for pieces close to the camera', () => {
  const im = { width: 675, height: 900 };
  const joined = size => [
    part(3, 3, 190, 200, size(200)),
    part(2, 3, 480, 200, size(200)),
    part(2, 2, 450, 460, size(460)),
    part(1, 2, 150, 460, size(460))
  ];
  const single = (x, y, size) => part(1, 1, x, y, size(y));
  const level = () => 30;
  const few = [
    [290, 540],
    [180, 640],
    [320, 690],
    [560, 650],
    [430, 820]
  ].map(([x, y]) => single(x, y, level));
  assert.equal(V.normalFromPieces(im, [...joined(level), ...few]), null);
  // With enough loose pieces a real tilt still shows, joined parts or not.
  const tilted = y => 30 * (1 + 0.6 * (y / 900 - 0.5)) ** 1.5;
  const loose = [120, 330, 540].flatMap(x => [350, 560, 680, 800].map(y => single(x, y, tilted)));
  const alone = V.normalFromPieces(im, loose);
  const mixed = V.normalFromPieces(im, [...joined(tilted), ...loose]);
  assert.ok(alone && mixed);
  assert.ok(degrees(alone, mixed) < 2, `${degrees(alone, mixed)} degrees apart`);
});

// Parts of a tilted 1200 x 1600 photo, tied to the reference by points that are a little off, and some
// that are plain wrong.
function tied(raw, n, flat, wrong = 0.25) {
  let seed = 9;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const view = V.level(raw, n);
  return [
    [-250, -350, 170, 40],
    [200, -300, 140, 25],
    [-150, 250, 60, 6],
    [250, 300, 60, 0]
  ].map(([x, y, size, count], i) => {
    const links = [];
    const turn = i * 1.3;
    for (let k = 0; k < count; k++) {
      const [dx, dy] = [(rand() * 2 - 1) * size, (rand() * 2 - 1) * size];
      const p = view.from({ x: x + dx, y: y + dy });
      const off = rand() < wrong ? 40 : 2;
      links.push(
        (p.x * flat.width) / raw.width,
        (p.y * flat.height) / raw.height,
        500 + 200 * i + 0.4 * (Math.cos(turn) * dx - Math.sin(turn) * dy) + (rand() - 0.5) * off,
        400 + 0.4 * (Math.sin(turn) * dx + Math.cos(turn) * dy) + (rand() - 0.5) * off
      );
    }
    const c = [view.from({ x: x - size, y: y - size }), view.from({ x: x + size, y: y + size })];
    const box = { x: c[0].x * 0.75, y: c[0].y * 0.75, r: c[1].x * 0.75, b: c[1].y * 0.75 };
    return { box, links: count ? links : null };
  });
}

test('measures the tilt from parts that are already placed', () => {
  const raw = { width: 1200, height: 1600 };
  const flat = { width: 900, height: 1200 };
  const corners = V.frame(raw);
  const lean = angle => [0, Math.sin((angle * Math.PI) / 180), Math.cos((angle * Math.PI) / 180)];
  const parts = tied(raw, lean(22), flat);
  const view = V.align({ raw, corners, flat }, parts);
  assert.equal(view?.how, 'parts');
  const off = degrees(V.normalFromQuad(raw, view.quad), lean(22));
  assert.ok(off < 3, `${off} degrees off`);
  // Pieces that are not placed stay in the picture.
  const { quad } = view;
  const last = parts[3].box;
  assert.ok(Math.max(...quad.map(p => p.x)) * 0.75 > last.r && Math.max(...quad.map(p => p.y)) * 0.75 > last.b);
  // Nothing to gain, or too little to go by.
  assert.equal(V.align({ raw, corners, flat }, tied(raw, lean(2), flat)), null);
  assert.equal(V.align({ raw, corners, flat }, parts.slice(2)), null);
});

test('places a joined part when only a section of it matches', () => {
  const pictured = { features: V.features(reference), thumb: V.thumbnail(reference) };
  // The left half is from the reference. The right half is something else that touches it.
  const width = 300;
  const height = 200;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = ((y + 60) * reference.width + x + 90) * 4;
      const color = reference.data.subarray(from, from + 3);
      data.set([...(x < 150 ? color : color.map(c => 255 - c)), 255], (y * width + x) * 4);
    }
  const im = { width, height, data };
  const features = V.features(im);
  const found = V.pose(im, features, pictured.features, V.nearest(features, pictured.features), pictured.thumb);
  const pose = V.accept(found);
  assert.ok(pose, `refused: ${found?.n} features, ${found?.score} overall, ${found?.part} in the section`);
  assert.ok(Math.hypot(pose.x - 240, pose.y - 160) < 8);
  assert.equal(V.accept({ ...found, part: undefined }), null, 'the whole does not match');
});

test('leaves a level photo alone', () => {
  assert.equal(V.straighten(photo(reference).im, 29).how, 'none');
});

test('recovers the corners and true proportions of a photographed picture', () => {
  // A 4:3 picture on a pale table, tilted 25 degrees.
  const w = 800,
    h = 700,
    f = 0.74 * w,
    t = (25 * Math.PI) / 180;
  const corner = (x, y) => {
    const z = f * 1.3 + y * Math.sin(t);
    return { x: (x * f) / z + w / 2, y: (y * Math.cos(t) * f) / z + h / 2 };
  };
  const q = [corner(-320, -240), corner(320, -240), corner(320, 240), corner(-320, 240)];
  const data = new Uint8ClampedArray(w * h * 4).fill(225);
  const inside = (x, y) =>
    q.every((a, i) => {
      const b = q[(i + 1) % 4];
      return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) > 0;
    });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (inside(x, y)) for (let c = 0; c < 3; c++) data[(y * w + x) * 4 + c] = 50 + 20 * c;
  const im = { width: w, height: h, data };
  const found = V.corners(im, 0.4);
  assert.ok(found);
  found.forEach((p, i) => assert.ok(Math.hypot(p.x - q[i].x, p.y - q[i].y) < 6));
  assert.ok(Math.abs(V.aspect(im, q) - 4 / 3) < 0.02);
  const flat = V.rectify(im, q, V.aspect(im, q));
  assert.ok(Math.abs(flat.width / flat.height - 4 / 3) < 0.02);
});

test('levels and crops to a rectangular mat', () => {
  const flat = photo(reference, { half: 40 }).im;
  const w = 900,
    h = 900;
  // The wooden scene acts as the mat, seen in perspective on a white table.
  const q = [
    { x: 190, y: 130 },
    { x: 710, y: 130 },
    { x: 820, y: 780 },
    { x: 80, y: 780 }
  ];
  const n = V.normalFromQuad({ width: w, height: h }, q);
  assert.ok(n[2] > 0.6 && n[2] < 0.99, 'a real tilt');
  const data = new Uint8ClampedArray(w * h * 4).fill(250);
  // Solve the homography for the position on the mat seen by each pixel.
  const [a, b, c, d] = q;
  const X = b.x - c.x,
    Y = b.y - c.y,
    U = d.x - c.x,
    S = d.y - c.y,
    A = a.x - b.x + c.x - d.x,
    B = a.y - b.y + c.y - d.y;
  const G = (A * S - B * U) / (X * S - Y * U),
    J = (X * B - Y * A) / (X * S - Y * U);
  const m = [b.x * (1 + G) - a.x, d.x * (1 + J) - a.x, a.x, b.y * (1 + G) - a.y, d.y * (1 + J) - a.y, a.y, G, J, 1];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = m[0] - x * m[6],
        r = m[1] - x * m[7],
        s = m[3] - y * m[6],
        t = m[4] - y * m[7],
        e = x - m[2],
        f = y - m[5];
      const det = p * t - r * s,
        u = (e * t - r * f) / det,
        v = (p * f - e * s) / det;
      if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
      const i = (Math.floor(v * flat.height) * flat.width + Math.floor(u * flat.width)) * 4;
      data.set(flat.data.subarray(i, i + 4), (y * w + x) * 4);
    }
  const im = { width: w, height: h, data };
  const view = V.straighten(im, 29);
  assert.equal(view.how, 'mat');
  view.quad.forEach((p, i) => assert.ok(Math.hypot(p.x - q[i].x, p.y - q[i].y) < 8));
  assert.equal(V.segment(V.rectify(im, view.quad, view.ratio), 29).length, 9);
});

test('numbers pieces left to right, then down, even in crooked rows', () => {
  const found = V.segment(photo(reference).im, 29);
  const { pieces } = photo(reference);
  found.forEach((p, i) => assert.ok(Math.hypot((p.x + p.r) / 2 - pieces[i].px, (p.y + p.b) / 2 - pieces[i].py) < 25));
  const at = (name, x, y) => ({ name, x, y, r: x + 100, b: y + 100 });
  const crooked = [
    at('c', 400, 5),
    at('e', 210, 160),
    at('a', 0, 30),
    at('d', 10, 190),
    at('b', 200, 0),
    at('f', 420, 175)
  ];
  assert.equal(
    V.readingOrder(crooked)
      .map(p => p.name)
      .join(''),
    'abcdef'
  );
  assert.deepEqual(V.readingOrder([]), []);
});

test('rectification leaves missing camera pixels empty and retains a clipped assembly', () => {
  const w = 320, h = 240;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      data.set(x >= 202 && y >= 55 && y < 184 ? [205, 45, 25, 255] : [175, 175, 175, 255], (y * w + x) * 4);
  const im = { width: w, height: h, data };
  const quad = V.frame(im).map(p => ({ x: p.x * 1.25 - 40, y: p.y }));
  const flat = V.rectify(im, quad, 400 / 240);
  assert.equal(flat.data[4 * (120 * 400 + 359) + 3], 255);
  assert.equal(flat.data[4 * (120 * 400 + 360) + 3], 0);
  const pieces = V.segment(flat, 29);
  assert.equal(pieces.length, 1);
  assert.ok(pieces[0].r >= 355 && pieces[0].r < 360);
});
