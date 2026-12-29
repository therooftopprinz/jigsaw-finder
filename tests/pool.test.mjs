import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pool, Vision as V, picture, spawn } from './helpers.mjs';

const image = picture(420, 320);
const tiles = V.tiles(420, 320)
  .concat(V.tiles(420, 320))
  .map(tile => ({ im: V.crop(image, tile.x, tile.y, tile.w, tile.h), tile }));

test('worker threads share the work and agree with single-threaded results', async () => {
  let peak = 0;
  let running = 0;
  const pool = new Pool({
    size: 4,
    inline: V.createOps(),
    spawn: () => {
      const worker = spawn();
      const post = worker.postMessage;
      worker.postMessage = m => {
        peak = Math.max(peak, ++running);
        post(m);
      };
      worker.thread.prependListener('message', () => running--);
      return worker;
    }
  });
  try {
    assert.equal(pool.size, 4);
    const jobs = [...tiles, ...tiles, ...tiles, ...tiles];
    const results = await Promise.all(jobs.map(j => pool.run('tile', j)));
    assert.ok(peak >= 4, `at most ${peak} at once`);
    const single = V.createOps();
    results.forEach((r, i) => {
      if (i >= tiles.length) return;
      const expected = single.tile(jobs[i]);
      assert.ok(r.n > 50);
      assert.deepEqual(r.desc, expected.desc);
      assert.deepEqual(r.geo, expected.geo);
    });
    // Every thread must hold the reference before any search runs.
    const features = V.join(results.slice(0, tiles.length / 2));
    await pool.broadcast('reference', { features, thumb: V.thumbnail(image) });
    const answers = await Promise.all(Array.from({ length: 12 }, () => pool.run('nearest', { features: results[0] })));
    const expected = V.nearest(results[0], features);
    for (const a of answers) assert.deepEqual(a, expected);
  } finally {
    pool.stop();
  }
});

test('a failing job reports its error and the thread carries on', async () => {
  const pool = new Pool({ size: 1, spawn, inline: V.createOps() });
  try {
    await assert.rejects(pool.run('nearest', { features: null }));
    assert.equal(await pool.run('ping'), true);
  } finally {
    pool.stop();
  }
});

test('jobs for a replaced photo are skipped', async () => {
  const pool = new Pool({ size: 1, spawn, inline: V.createOps() });
  try {
    let current = true;
    const first = pool.run('ping');
    const stale = pool.run('tile', tiles[0], () => current);
    current = false;
    assert.equal(await first, true);
    assert.equal(await stale, null);
  } finally {
    pool.stop();
  }
});

test('work survives crashed threads, down to none at all', async () => {
  const workers = [];
  const pool = new Pool({ size: 2, inline: V.createOps(), spawn: () => (workers.push(spawn()), workers.at(-1)) });
  const jobs = tiles.map(t => pool.run('tile', t));
  workers[0].onerror(Error('crash'));
  assert.ok((await jobs[0]).n > 50);
  workers[1].onerror(Error('crash'));
  assert.equal(pool.threaded, false);
  for (const j of jobs) assert.ok((await j).n > 50);
});

test('runs without workers when the browser forbids them', async () => {
  const pool = new Pool({
    size: 4,
    inline: V.createOps(),
    spawn: () => {
      throw Error('SecurityError');
    }
  });
  assert.equal(pool.threaded, false);
  assert.equal(await pool.run('ping'), true);
});

test('falls back to the page when no worker script loads', async () => {
  const pool = new Pool({
    size: 4,
    inline: V.createOps(),
    spawn: () => {
      const worker = { postMessage: () => setTimeout(() => worker.onerror(Error('404'))), terminate() {} };
      return worker;
    }
  });
  const results = await Promise.all(tiles.map(t => pool.run('tile', t)));
  assert.equal(pool.threaded, false);
  for (const r of results) assert.ok(r.n > 50);
});
