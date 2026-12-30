// The whole app in Chromium: photos in, placements out, plus WebGPU, updates and offline use.
import assert from 'node:assert/strict';
import { createReadStream, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../scripts/build.mjs';
import { photo, picture } from './helpers.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const dir = mkdtempSync(join(tmpdir(), 'piecefinder-'));
const site = join(dir, 'site');
build(site);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html');
  if (!existsSync(site + path)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
  createReadStream(site + path).pipe(res);
}).listen(0);
await new Promise(r => server.once('listening', r));
const url = `http://localhost:${server.address().port}/`;

const args = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan'];
const browser = await chromium.launch({ args });
const settled = page => page.waitForFunction(() => started && !busy && !match.disabled, null, { timeout: 60000 });
const open = async (context, address = url) => {
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(address);
  await settled(page);
  return page;
};

// Encode through the page, since Node has no image encoder. The reference lies on a pale table.
const png = async (page, im, border) => {
  const base64 = await page.evaluate(
    async ([w, h, raw, b]) => {
      const bytes = Uint8ClampedArray.from(atob(raw), c => c.charCodeAt(0));
      const c = canvas(w + 2 * b, h + 2 * b),
        g = ctx(c);
      g.fillStyle = '#eceae6';
      g.fillRect(0, 0, c.width, c.height);
      g.putImageData(new ImageData(bytes, w, h), b, b);
      return c.toDataURL().split(',')[1];
    },
    [im.width, im.height, Buffer.from(im.data).toString('base64'), border]
  );
  return { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
};
const choose = async (page, button, file) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator(button).click()]);
  await chooser.setFiles(file);
  return chooser;
};

const menu = async (page, item, nth = 0) => {
  await page.locator('#more').click();
  await page.locator(`#menu button:has-text("${item}")`).nth(nth).click();
};
// Tap a piece in the photo of its set.
const tap = async (page, name) => {
  // The photo of a set that was not on show may still be loading.
  await page.waitForFunction(() => sheet().flat.canvas && tray.width === sheet().flat.canvas.width);
  const at = await page.evaluate(name => {
    const p = sheet().pieces.find(p => nameOf(p) === name),
      b = tray.getBoundingClientRect();
    const k = Math.min(b.width / tray.width, b.height / tray.height);
    return [
      b.left + b.width / 2 + ((p.x + p.r) / 2 - tray.width / 2) * k,
      b.top + b.height / 2 + ((p.y + p.b) / 2 - tray.height / 2) * k
    ];
  }, name);
  await page.mouse.click(...at);
};

const steps = {
  async 'take a photo, get placements'() {
    const context = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2 });
    const page = await open(context);
    assert.equal(await page.locator('#count').textContent(), 'Sample · 6 / 6 placed');
    assert.match(await page.locator('#engine').textContent(), /^\d+ CPU threads/);

    const reference = picture();
    const shot = photo(reference);
    const files = [await png(page, reference, 60), await png(page, shot.im, 0)];
    assert.equal(await page.locator('#camera').getAttribute('capture'), 'environment');
    // Coming back to a page that was closed behind the camera app.
    await Promise.all([page.waitForEvent('filechooser'), page.locator('button:has-text("Take photo")').click()]);
    await page.reload();
    await settled(page);
    assert.match(await page.locator('#notice').textContent(), /closed this page/);
    await page.reload();
    await settled(page);
    assert.equal(await page.locator('#notice').textContent(), '', 'said only once');
    // Both ways to bring in pieces.
    await choose(page, 'button:has-text("Import")', files[1]);
    await page.waitForFunction(() => pieces.length === 9 && !reference);
    await menu(page, 'Sample');
    await settled(page);
    await choose(page, 'button:has-text("Take photo")', files[1]);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('photographing')), null);
    await page.waitForFunction(() => pieces.length === 9 && !reference);
    await choose(page, '#addReference', files[0]);
    await page.waitForFunction(() => reference);
    assert.equal(await page.locator('#dialog').evaluate(d => d.open), false, 'no questions asked');
    await settled(page);
    const result = await page.evaluate(() => ({
      size: [picture().width, picture().height],
      poses: pieces.map(p => p.pose && { px: (p.x + p.r) / 2, py: (p.y + p.b) / 2, x: p.pose.x, y: p.pose.y })
    }));
    assert.ok(
      Math.abs(result.size[0] - 900) < 12 && Math.abs(result.size[1] - 660) < 12,
      'cropped to the picture: ' + result.size
    );
    const placed = result.poses.filter(Boolean);
    assert.ok(placed.length >= 7, placed.length + ' placed');
    for (const p of placed) {
      const truth = shot.pieces.find(t => Math.hypot(t.px - p.px, t.py - p.py) < 25);
      assert.ok(Math.hypot(truth.x - p.x, truth.y - p.y) < 16, 'placed correctly');
    }
    // Rotating the reference through the corner editor.
    await menu(page, 'Transform');
    await page.locator('button:has-text("90°")').click();
    await page.locator('text=Apply transform').click();
    await page.waitForFunction(() => picture().height > picture().width);
    await settled(page);
    assert.ok((await page.evaluate(() => pieces.filter(p => p.pose).length)) >= 7, 'still matches when rotated');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    const fits = () =>
      page.evaluate(() => {
        const [a, b] = [board, tray].map(c => c.getBoundingClientRect());
        const root = document.documentElement;
        return (
          root.scrollWidth <= innerWidth &&
          root.scrollHeight <= innerHeight &&
          a.bottom <= b.top &&
          a.height > 150 &&
          b.height > 150
        );
      });
    assert.ok(await fits(), 'reference above, set below, no scrolling');
    await page.setViewportSize({ width: 360, height: 560 });
    assert.ok(await fits(), 'also on a small phone');
    await page.setViewportSize({ width: 320, height: 330 });
    // Nothing scrolls the page, whatever is swiped.
    const touch = await context.newCDPSession(page);
    for (const id of ['tray', 'status', 'match', 'sheetList', 'count']) {
      const at = await page.evaluate(id => {
        const b = document.getElementById(id).getBoundingClientRect();
        return [b.left + b.width / 2, b.top + b.height / 2];
      }, id);
      if (!at[0]) continue;
      for (const [type, dy] of [['touchStart', 0], ['touchMove', -40], ['touchMove', -120], ['touchEnd']])
        await touch.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x: at[0], y: Math.max(1, at[1] + dy) }]
        });
      await page.mouse.move(...at);
      await page.mouse.wheel(0, 200);
    }
    await page.evaluate(() => scrollTo(0, 200));
    assert.deepEqual(
      await page.evaluate(() => [scrollY, document.body.scrollTop, visualViewport.scale]),
      [0, 0, 1],
      'the page is locked'
    );
    const heights = await page.evaluate(() =>
      [...document.querySelectorAll('main button')].filter(b => b.offsetHeight).map(b => b.offsetHeight)
    );
    assert.ok(Math.max(...heights) <= 32, 'compact buttons: ' + heights);
    assert.deepEqual(page.errors, []);
    await context.close();
  },

  async 'several photos, kept when the app closes'() {
    const context = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2 });
    let page = await open(context);
    const art = picture();
    const shots = [
      photo(art, { seed: 5 }),
      photo(art, { seed: 77, cols: 2, rows: 2 }),
      photo(art, { seed: 31, cols: 3, rows: 1 })
    ];
    const files = [];
    for (const s of shots) files.push(await png(page, s.im, 0));
    const correct = () =>
      page.evaluate(
        truth =>
          sheets.map(s => {
            const t = truth.find(t => t.length === s.pieces.length);
            const near = s.pieces.map((p, i) => p.pose && Math.hypot(p.pose.x - t[i].x, p.pose.y - t[i].y) < 16);
            return [near.filter(Boolean).length, near.filter(n => n === false).length];
          }),
        shots.map(s => s.pieces)
      );
    const counts = () => page.evaluate(() => sheets.map(s => s.pieces.length));
    // Also while a sample piece is being placed.
    await settled(page);
    await tap(page, 'A1');
    await page.locator('#move').click();
    await choose(page, '#addReference', await png(page, art, 60));
    await page.waitForFunction(() => !example && reference);
    assert.match(await page.locator('#notice').textContent(), /cropped and straightened/);
    // One photo, then two more at once.
    await choose(page, 'button:has-text("Take photo")', files[0]);
    await page.waitForFunction(() => pieces.length === 9);
    await choose(page, 'button:has-text("Import")', files.slice(1));
    await page.waitForFunction(() => pieces.length === 16);
    await settled(page);
    assert.deepEqual(await counts(), [9, 4, 3], 'photos add up');
    const placed = await correct();
    assert.ok(
      placed.every(([right, wrong]) => right >= 2 && !wrong),
      'placed ' + JSON.stringify(placed)
    );
    assert.ok(placed.reduce((n, [right]) => n + right, 0) >= 12, 'placed ' + JSON.stringify(placed));
    const names = () => page.evaluate(() => pieces.map(nameOf).join(' '));
    assert.equal(await names(), 'A1 A2 A3 A4 A5 A6 A7 A8 A9 B1 B2 B3 B4 C1 C2 C3');
    // Tapping a placed piece on the reference brings up its set.
    await page.locator('[aria-label="Show set B"]').click();
    const chosen = await page.evaluate(() => nameOf(sheet().pieces.find(p => p.pose)));
    await tap(page, chosen);
    assert.equal(await page.locator('#selected').textContent(), chosen);
    await page.locator('[aria-label="Show set C"]').click();
    assert.equal(await page.locator('#adjust').isVisible(), false);
    const spot = await page.evaluate(name => {
      const p = pieces.find(p => nameOf(p) === name).pose,
        b = board.getBoundingClientRect();
      const k = Math.min(b.width / board.width, b.height / board.height);
      return [b.left + b.width / 2 + (p.x - board.width / 2) * k, b.top + b.height / 2 + (p.y - board.height / 2) * k];
    }, chosen);
    await page.mouse.click(...spot);
    assert.equal(await page.locator('#selected').textContent(), chosen);
    assert.equal(await page.evaluate(() => sheet().name), 'B');
    // A placement made by hand.
    await page.locator('#angle').evaluate(e => ((e.value = 42), e.dispatchEvent(new Event('input'))));
    if (process.env.SHOT)
      await page.screenshot({ path: process.env.SHOT.replace('.png', '-many.png'), fullPage: true });
    const work = () =>
      page.evaluate(
        () => JSON.stringify(pieces.map(p => [p.x, p.y, p.pose?.x, p.pose?.a, p.pose?.n])) + shown + current
      );
    const before = await work();
    await page.waitForFunction(() => !saveTimer && !saving);
    assert.ok(await page.evaluate(() => sheets.every(s => !s.raw.canvas) && !sheets[0].flat.canvas), 'memory is freed');
    await page.close();

    page = await open(context);
    assert.equal(await work(), before, 'everything is back');
    // Freed pixels come back when needed.
    await page.locator('[aria-label="Show set A"]').click();
    await page.waitForFunction(() => tray.width === sheets[0].flat.canvas?.width);
    await menu(page, 'Transform', 1);
    await page.locator('#dialog[open]').waitFor();
    await page.locator('#dialog button:has-text("Cancel")').click();
    // Remove the first photo: the others keep their names and placements.
    await page.locator('[aria-label="Remove set A"]').click();
    assert.deepEqual(await counts(), [4, 3]);
    assert.equal(await names(), 'B1 B2 B3 B4 C1 C2 C3');
    assert.ok(
      await page.evaluate(n => Math.round((pieces.find(p => nameOf(p) === n).pose.a * 180) / Math.PI) === 42, chosen)
    );
    await page.waitForFunction(() => !saveTimer && !saving);
    const stored = () =>
      page.evaluate(async () => {
        const store = (await openStore()).transaction('pictures').objectStore('pictures');
        return [(await answer(store.getAllKeys())).length, new Set(allPictures().map(p => p.id)).size];
      });
    const [kept, needed] = await stored();
    assert.equal(kept, needed, 'removed photos leave the storage');
    // Closing in the middle of matching resumes afterwards.
    await page.evaluate(() => (run(), saveNow()));
    await page.reload();
    await settled(page);
    assert.ok(await page.evaluate(() => sheets.every(s => s.matched)), 'matching was finished');
    const angle = () =>
      page.evaluate(n => Math.round((pieces.find(p => nameOf(p) === n).pose.a * 180) / Math.PI), chosen);
    assert.equal(await angle(), 42, 'matching again keeps placements made by hand');
    // They do not carry over to another picture.
    await page.locator('#more').click();
    await choose(page, '#menu button:has-text("Change picture")', await png(page, art, 40));
    await page.waitForFunction(() => !pieces.some(p => p.edited));
    await settled(page);
    assert.notEqual(await angle(), 42);
    // Sets found by an older version are looked at again, unless that would lose work done by hand.
    await page.evaluate(() => {
      for (const s of sheets) {
        s.detector = 1;
        s.pieces.pop();
      }
      sheets[1].pieces[0].edited = true;
      return saveNow();
    });
    await page.reload();
    await settled(page);
    assert.deepEqual(await counts(), [4, 2]);
    // The sample replaces the work only after asking, and is not itself kept.
    await menu(page, 'Sample');
    await page.waitForFunction(() => example && sheets.length === 1 && pieces.length === 6);
    await settled(page);
    await page.reload();
    await settled(page);
    assert.ok(await page.evaluate(() => example));
    assert.deepEqual(page.errors, []);
    await context.close();
  },

  async 'levels a photo by the pieces that match'() {
    const context = await browser.newContext({ viewport: { width: 412, height: 860 } });
    const page = await open(context);
    const reference = picture();
    // Too few pieces to tell the tilt from their sizes.
    const shot = photo(reference, { tilt: 24, cols: 2, rows: 3, half: 62, core: 60, w: 900, h: 1100 });
    await choose(page, 'button:has-text("Import")', await png(page, shot.im, 0));
    await page.waitForFunction(() => !example && !reference && sheets[0]?.ready);
    await choose(page, '#addReference', await png(page, reference, 60));
    await page.waitForFunction(() => sheets.length === 1 && sheets[0].matched, null, { timeout: 90000 });
    const result = await page.evaluate(() => {
      const s = sheet();
      const n = Vision.normalFromQuad({ width: 900, height: 1100 }, s.corners);
      return {
        tilt: (Math.acos(n[2]) * 180) / Math.PI,
        aligned: s.aligned,
        placed: s.pieces.filter(p => p.pose).length
      };
    });
    assert.ok(result.aligned && Math.abs(result.tilt - 24) < 5, JSON.stringify(result));
    assert.equal(result.placed, 6);
    assert.match(await page.locator('#notice').textContent(), /corrected from the parts that match/);
    assert.deepEqual(page.errors, []);
    await context.close();
  },
  async 'both views zoom by pinch, double tap and wheel'() {
    const context = await browser.newContext({
      viewport: { width: 412, height: 860 },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block'
    });
    const page = await open(context);
    const cdp = await context.newCDPSession(page);
    let view, mid;
    const look = async id => {
      view = id;
      const box = await page.locator('#' + id).boundingBox();
      mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const touch = (type, ...points) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const state = () =>
      page.evaluate(id => {
        const { Z, cx, cy } = id === 'board' ? boardView : trayView,
          c = document.getElementById(id);
        return { Z, cx, cy, w: c.width, h: c.height, page: visualViewport.scale };
      }, view);
    const pinch = async (from, to) => {
      await touch('touchStart', [mid.x - from, mid.y]);
      await touch('touchStart', [mid.x - from, mid.y], [mid.x + from, mid.y]);
      for (let i = 1; i <= 5; i++) {
        const d = from + ((to - from) * i) / 5;
        await touch('touchMove', [mid.x - d, mid.y], [mid.x + d, mid.y]);
      }
      await touch('touchEnd');
    };
    for (const id of ['board', 'tray']) {
      await look(id);
      await pinch(30, 120);
      const s = await state();
      assert.ok(Math.abs(s.Z - 4) < 0.2, 'pinched to ' + s.Z);
      assert.equal(s.page, 1, 'the page itself does not zoom');
      assert.ok(Math.abs(s.cx - s.w / 2) < 8 && Math.abs(s.cy - s.h / 2) < 8, 'stays under the fingers');
      // Drag to pan.
      await touch('touchStart', [mid.x, mid.y]);
      await touch('touchMove', [mid.x + 30, mid.y]);
      await touch('touchMove', [mid.x + 60, mid.y]);
      await touch('touchEnd');
      const panned = await state();
      assert.ok(panned.cx < s.cx - 20 && Math.abs(panned.cy - s.cy) < 3, 'panned');
      await pinch(120, 20);
      assert.equal((await state()).Z, 1, 'pinched back out');
      // Double tap in and out.
      for (const expected of [4, 1]) {
        await page.waitForTimeout(400);
        for (let i = 0; i < 2; i++) {
          await touch('touchStart', [mid.x + 60, mid.y - 60]);
          await touch('touchEnd');
        }
        assert.equal((await state()).Z, expected);
      }
    }
    // A pinch while placing manually must not drop the piece under the first finger.
    const pose = () => page.evaluate(() => JSON.stringify(pieces[current].pose));
    await tap(page, 'A1');
    await page.locator('#move').click();
    await look('board');
    const before = await pose();
    await pinch(30, 60);
    assert.equal(await pose(), before);
    assert.ok((await state()).Z > 1.8);
    await touch('touchStart', [mid.x + 40, mid.y]);
    await touch('touchEnd');
    assert.notEqual(await pose(), before, 'one finger still places');
    // With the reference zoomed out, zoom in on the set and pick a piece on the reference: the set goes to it.
    await page.evaluate(() => (boardView.fit(), choose(-1), trayView.show(4, 0, 0)));
    const a5 = await page.evaluate(() => {
      const p = pieces[4].pose,
        b = board.getBoundingClientRect(),
        k = Math.min(b.width / board.width, b.height / board.height);
      return [b.left + b.width / 2 + (p.x - board.width / 2) * k, b.top + b.height / 2 + (p.y - board.height / 2) * k];
    });
    await page.waitForTimeout(400);
    await page.touchscreen.tap(...a5);
    await look('tray');
    const there = await state();
    assert.equal(there.Z, 4);
    const piece = await page.evaluate(() => [current, pieces[4].x, pieces[4].r, pieces[4].y, pieces[4].b]);
    assert.equal(piece[0], 4);
    assert.ok(there.cx > piece[1] && there.cx < piece[2] && there.cy > piece[3] && there.cy < piece[4], 'at the piece');
    // Box a missed piece while zoomed in: it lands where it was drawn.
    await page.evaluate(() => {
      sheet().pieces.splice(4, 1);
      choose(-1);
      manualBox();
    });
    await look('tray');
    await touch('touchStart', [mid.x - 90, mid.y - 90]);
    await touch('touchMove', [mid.x, mid.y]);
    await touch('touchMove', [mid.x + 90, mid.y + 90]);
    await touch('touchEnd');
    const boxed = await page.evaluate(() => [pieces.length, pieces[current].x, pieces[current].r]);
    assert.equal(boxed[0], 6);
    assert.ok(boxed[1] < there.cx && boxed[2] > there.cx && boxed[2] - boxed[1] < there.w / 4, 'boxed ' + boxed);
    await page.locator('#fitSet').click();
    assert.equal((await state()).Z, 1);
    await page.evaluate(() => boardView.fit());
    await look('board');
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.wheel(0, -500);
    await page.waitForFunction(() => boardView.Z > 1.8);
    assert.deepEqual(page.errors, []);
    await context.close();
  },

  async 'WebGPU agrees with the CPU'() {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.addInitScript(() => (window.PIECEFINDER_SOFTWARE_GPU = true));
    const page = await open(context);
    const result = await page.evaluate(async () => {
      const gpu = await Matcher.create({ software: true });
      if (!gpu) return null;
      const refs = Vision.sift(data(picture()), { cap: 900 });
      const queries = Vision.sift(data(sheets[0].flat.canvas), { cap: 400 });
      gpu.setReference(refs);
      const [a, b] = [await gpu.nearest(queries), Vision.nearest(queries, refs)];
      return { n: queries.n, same: a.every((v, i) => v === b[i]), used: Engine.describe(), placed: count.textContent };
    });
    if (!result) return 'skipped: no WebGPU adapter here';
    assert.ok(result.n > 256 && result.same, 'identical matches');
    assert.match(result.used, /WebGPU/);
    assert.equal(result.placed, 'Sample · 6 / 6 placed');
    await context.close();
    return `${result.n} features`;
  },

  async 'offers a reload when a new version is deployed, and works offline'() {
    const context = await browser.newContext();
    const page = await open(context);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await settled(page);
    assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller));
    assert.equal(await page.locator('#update').count(), 0, 'nothing to offer yet');
    const old = readFileSync(join(site, 'sw.js'), 'utf8');
    writeFileSync(
      join(site, 'index.html'),
      readFileSync(join(site, 'index.html'), 'utf8').replace(/<title>.*?<\/title>/, '<title>New version</title>')
    );
    writeFileSync(join(site, 'sw.js'), old.replace(/piecefinder-\w+/, 'piecefinder-next'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.locator('#update').waitFor();
    assert.equal(await page.title(), 'Piecefinder · Jigsaw matcher', 'nothing changes unasked');
    await Promise.all([page.waitForEvent('load'), page.locator('#update >> text=Reload').click()]);
    assert.equal(await page.title(), 'New version');
    await context.setOffline(true);
    await page.reload();
    await settled(page);
    assert.equal(await page.locator('#count').textContent(), 'Sample · 6 / 6 placed', 'offline');
    assert.match(await page.locator('#engine').textContent(), /CPU threads/, 'workers load offline');
    await context.close();
  },

  async 'uses the grid for leftovers and offers likely places'() {
    const context = await browser.newContext({ viewport: { width: 412, height: 860 } });
    const page = await open(context);
    const reference = picture(884, 680);
    const shot = photo(reference, { cols: 4, rows: 4, w: 1000, h: 1000, half: 52, grid: true });
    await choose(page, 'button:has-text("Import")', await png(page, shot.im, 0));
    await page.waitForFunction(() => pieces.length === 16);
    await choose(page, '#addReference', await png(page, reference, 60));
    await page.waitForFunction(() => reference?.cut?.grid && sheets[0].sought, null, { timeout: 60000 });
    await settled(page);
    // Pretend nothing else could place this one.
    const before = await page.evaluate(() => {
      const p = pieces.find(p => p.pose),
        { x, y } = p.pose;
      p.pose = p.auto = null;
      p.sheet.sought = false;
      seek();
      return { x, y, name: nameOf(p) };
    });
    await page.waitForFunction(() => sheets[0].sought && !busy);
    const after = await page.evaluate(name => pieces.find(p => nameOf(p) === name), before.name);
    assert.ok(after.pose && !after.edited, 'placed with the grid');
    assert.ok(Math.hypot(after.pose.x - before.x, after.pose.y - before.y) < 6, 'at the right place');
    // An uncertain piece offers places. A tap takes one, undo brings the choice back.
    await page.evaluate(name => {
      const p = pieces.find(p => nameOf(p) === name);
      p.pose = p.auto = null;
      p.spots = [
        { x: 200, y: 200, s: 0.6, a: 0 },
        { x: 600, y: 400, s: 0.6, a: 1 }
      ];
      refresh();
    }, before.name);
    await tap(page, before.name);
    assert.match(await page.locator('#status').textContent(), /uncertain/);
    const at = await page.evaluate(() => {
      const b = board.getBoundingClientRect(),
        k = Math.min(b.width / board.width, b.height / board.height);
      return [b.left + b.width / 2 + (610 - board.width / 2) * k, b.top + b.height / 2 + (405 - board.height / 2) * k];
    });
    await page.mouse.click(...at);
    const taken = () => page.evaluate(() => pieces[current]);
    assert.deepEqual([(await taken()).pose.x, (await taken()).edited], [600, true]);
    await page.locator('button[aria-label="Undo edits"]').click();
    assert.equal((await taken()).pose, null);
    // Next to a placed piece, the nearer one counts.
    const nearer = await page.evaluate(() => {
      const o = pieces.find(p => p.pose),
        p = pieces[current],
        saved = p.spots,
        { x, y } = o.pose;
      p.spots = [{ x: x + 40, y, s: 0.6, a: 0 }];
      const result = [!nearestSpot({ x, y }), nearestSpot({ x: x + 38, y }) === p.spots[0]];
      p.spots = saved;
      return result;
    });
    assert.deepEqual(nearer, [true, true]);
    // A piece placed by hand before it was compared gets its turn once that is undone.
    const undone = await page.evaluate(async () => {
      const p = pieces[current];
      Object.assign(p, { spots: null, edited: true, pose: { x: 100, y: 100, s: 0.6, a: 0, n: 0 } });
      restore();
      await seeking;
      return { x: p.pose?.x, y: p.pose?.y };
    });
    assert.ok(Math.hypot(undone.x - before.x, undone.y - before.y) < 6, 'compared after undo');
    // A piece that turns up while its set is being compared is not forgotten.
    const late = await page.evaluate(async () => {
      const s = sheets[0],
        [p, q] = s.pieces.filter(p => p.pose);
      s.pieces = s.pieces.filter(p => p !== q);
      p.pose = p.auto = p.spots = q.pose = q.auto = q.spots = null;
      s.sought = false;
      const first = seek();
      while (!busy) await new Promise(r => setTimeout(r));
      await new Promise(r => setTimeout(r, 50));
      s.pieces.push(q);
      sync();
      await first;
      const open = !s.sought;
      await seek();
      return [open, s.sought, !!p.pose, !!(q.pose || q.spots)];
    });
    assert.deepEqual(late, [true, true, true, true]);
    // Two pieces that want the same place: one gets it, and it is not offered to the other.
    const rivals = await page.evaluate(async () => {
      const s = sheets[0],
        p = s.pieces.find(p => p.pose && !p.edited),
        twin = { ...p, body: null };
      p.pose = p.auto = p.spots = twin.pose = twin.auto = twin.spots = null;
      s.pieces.push(twin);
      s.sought = false;
      sync();
      await seek();
      const winner = p.pose ? p : twin,
        loser = p.pose ? twin : p;
      const result = [!!winner.pose, !!loser.pose, (loser.spots || []).some(t => dist(t, winner.pose) < 20)];
      s.pieces.pop();
      p.pose = p.auto = winner.pose;
      refresh();
      return result;
    });
    assert.deepEqual(rivals, [true, false, false]);
    // Suggestions belong to the reference they were made on.
    const stale = await page.evaluate(() => {
      const p = pieces[0];
      Object.assign(p, { pose: null, auto: null, spots: [{ x: 9, y: 9, s: 1, a: 0 }] });
      useReference(picture(), reference.raw, reference.corners);
      return p.spots;
    });
    assert.equal(stale, null);
    await page.waitForFunction(() => reference.cut?.grid && sheets[0].sought && !busy, null, { timeout: 60000 });
    await page.evaluate(() => {
      const p = pieces[0];
      p.pose = p.auto = null;
      p.spots = [
        { x: 200, y: 200, s: 0.6, a: 0 },
        { x: 600, y: 400, s: 0.6, a: 1 }
      ];
      refresh();
    });
    // What was learned about the cut survives closing the app.
    await page.evaluate(() => saveNow());
    await page.reload();
    await settled(page);
    assert.ok(await page.evaluate(() => reference.cut.grid && pieces.some(p => p.spots?.length === 2)));
    assert.deepEqual(page.errors, []);
    await context.close();
  },

  async 'opens straight from disk'() {
    const context = await browser.newContext();
    const page = await open(context, pathToFileURL(join(site, 'index.html')).href);
    assert.equal(await page.locator('#count').textContent(), 'Sample · 6 / 6 placed');
    assert.deepEqual(page.errors, []);
    await context.close();
  }
};

let failed = 0;
// Pass part of a name to run only matching steps.
for (const [name, step] of Object.entries(steps).filter(([n]) => n.includes(process.argv[2] || '')))
  try {
    const start = Date.now();
    const note = await step();
    console.log(`ok   ${name}${note ? ` (${note})` : ''} ${Date.now() - start} ms`);
  } catch (error) {
    failed++;
    console.error(`FAIL ${name}\n`, error);
  }
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
