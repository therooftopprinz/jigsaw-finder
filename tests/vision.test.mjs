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
