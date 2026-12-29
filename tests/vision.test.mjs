import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vision as V, photo, picture } from './helpers.mjs';

const reference = picture();
const degrees = (a, b) => (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI;
const nearest = (list, p) => list.find(q => Math.hypot((q.x + q.r) / 2 - p.px, (q.y + q.b) / 2 - p.py) < 25);

test('finds every piece on grainy, unevenly lit wood and nothing else', () => {
  const { im, pieces } = photo(reference);
  const found = V.segment(im, 29);
  assert.equal(found.length, pieces.length);
  for (const p of pieces) assert.ok(nearest(found, p), `piece at ${p.px}, ${p.py}`);
});

test('an empty table has no pieces', () => {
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
