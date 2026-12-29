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
const settled = page =>
  page.waitForFunction(
    () => pieces.length && !match.disabled && /^$|adjacent|confident/.test($('status').textContent),
    null,
    { timeout: 60000 }
  );
const open = async (context, address = url) => {
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.goto(address);
  await settled(page);
  return page;
};

const steps = {
  async 'take a photo, get placements'() {
    const context = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2 });
    const page = await open(context);
    assert.equal(await page.locator('#count').textContent(), '6 / 6 placed', 'the sample');
    assert.match(await page.locator('#engine').textContent(), /^\d+ CPU threads/);

    const reference = picture();
    const shot = photo(reference);
    // Encode through the page, since Node has no image encoder. The reference lies on a pale table.
    const png = async (im, border) => {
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
    const choose = async (button, file) => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator(button).click()]);
      await chooser.setFiles(file);
      return chooser;
    };
    const files = [await png(reference, 60), await png(shot.im, 0)];
    assert.equal(await page.locator('#camera').getAttribute('capture'), 'environment');
    // Without a camera, both ways to bring in a photo stay available.
    await page.evaluate(() => (navigator.mediaDevices.getUserMedia = () => Promise.reject(Error('blocked'))));
    await page.locator('button:has-text("Take photo")').click();
    await page.locator('#cameraApp').waitFor();
    assert.equal(await page.locator('#shutter').isVisible(), false);
    await choose('#shoot button:has-text("Choose image")', files[1]);
    await page.waitForFunction(() => pieces.length === 9 && !photos[0]);
    await choose('article:first-child button:has-text("Photo")', files[0]);
    await page.waitForFunction(() => photos[0]);
    assert.equal(await page.locator('#dialog').evaluate(d => d.open), false, 'no questions asked');
    await settled(page);
    const result = await page.evaluate(() => ({
      size: [photos[0].width, photos[0].height],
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
    await page.locator('article:first-child button:has-text("Transform")').click();
    await page.locator('button:has-text("90°")').click();
    await page.locator('text=Apply transform').click();
    await page.waitForFunction(() => photos[0].height > photos[0].width);
    await settled(page);
    assert.ok((await page.evaluate(() => pieces.filter(p => p.pose).length)) >= 7, 'still matches when rotated');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits the phone');
    assert.deepEqual(page.errors, []);
    await context.close();
  },

  async 'the in-page camera brings the photo in'() {
    const context = await browser.newContext({ viewport: { width: 412, height: 860 }, serviceWorkers: 'block' });
    for (const stills of [true, false]) {
      const page = await open(context);
      const shot = photo(picture());
      await page.evaluate(
        ([w, h, raw, stills]) => {
          const c = canvas(w, h);
          const im = new ImageData(
            Uint8ClampedArray.from(atob(raw), c => c.charCodeAt(0)),
            w,
            h
          );
          setInterval(() => ctx(c).putImageData(im, 0, 0), 50);
          window.cameraStream = c.captureStream(20);
          navigator.mediaDevices.getUserMedia = async () => window.cameraStream;
          if (!stills) window.ImageCapture = undefined;
          else
            window.ImageCapture = class {
              getPhotoCapabilities = async () => ({
                imageWidth: { min: 1, max: 9000 },
                imageHeight: { min: 1, max: 9000 }
              });
              takePhoto = () => ((window.stillTaken = true), new Promise(r => c.toBlob(r)));
            };
        },
        [shot.im.width, shot.im.height, Buffer.from(shot.im.data).toString('base64'), stills]
      );
      await page.locator('button:has-text("Take photo")').click();
      await page.locator('#shutter:enabled').waitFor();
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-camera.png') });
      await page.locator('#shutter').click();
      await page.waitForFunction(() => !example && pieces.length === 9);
      assert.equal(!!(await page.evaluate(() => window.stillTaken)), stills);
      assert.equal(await page.locator('#shoot').evaluate(d => d.open), false);
      assert.ok(
        await page.evaluate(() => window.cameraStream.getTracks().every(t => t.readyState === 'ended')),
        'camera off'
      );
      assert.deepEqual(page.errors, []);
      await page.close();
    }
    await context.close();
  },

  async 'the reference zooms by pinch, double tap and wheel'() {
    const context = await browser.newContext({
      viewport: { width: 412, height: 860 },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block'
    });
    const page = await open(context);
    const cdp = await context.newCDPSession(page);
    const box = await page.locator('#board').boundingBox();
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = (type, ...points) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const state = () =>
      page.evaluate(() => ({ Z, cx, cy, w: board.width, h: board.height, page: visualViewport.scale }));
    const pinch = async (from, to) => {
      await touch('touchStart', [mid.x - from, mid.y]);
      await touch('touchStart', [mid.x - from, mid.y], [mid.x + from, mid.y]);
      for (let i = 1; i <= 5; i++) {
        const d = from + ((to - from) * i) / 5;
        await touch('touchMove', [mid.x - d, mid.y], [mid.x + d, mid.y]);
      }
      await touch('touchEnd');
    };
    await pinch(30, 120);
    let s = await state();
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
    // A pinch while placing manually must not drop the piece under the first finger.
    const pose = () => page.evaluate(() => JSON.stringify(pieces[current].pose));
    await page.locator('#move').click();
    await page.locator('#board').scrollIntoViewIfNeeded();
    const moved = await page.locator('#board').boundingBox();
    mid.y = moved.y + moved.height / 2;
    const before = await pose();
    await pinch(30, 60);
    assert.equal(await pose(), before);
    assert.ok((await state()).Z > 1.8);
    await touch('touchStart', [mid.x + 40, mid.y]);
    await touch('touchEnd');
    assert.notEqual(await pose(), before, 'one finger still places');
    await page.evaluate(() => zoom(0));
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.wheel(0, -500);
    await page.waitForFunction(() => Z > 1.8);
    await page.evaluate(() => (zoom(0), scrollTo(0, 0)));
    await page.mouse.wheel(0, 200);
    await page.waitForFunction(() => scrollY > 50 && Z === 1);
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
      const refs = Vision.sift(data(photos[0]), { cap: 900 });
      const queries = Vision.sift(data(photos[1]), { cap: 400 });
      gpu.setReference(refs);
      const [a, b] = [await gpu.nearest(queries), Vision.nearest(queries, refs)];
      return { n: queries.n, same: a.every((v, i) => v === b[i]), used: Engine.describe(), placed: count.textContent };
    });
    if (!result) return 'skipped: no WebGPU adapter here';
    assert.ok(result.n > 256 && result.same, 'identical matches');
    assert.match(result.used, /WebGPU/);
    assert.equal(result.placed, '6 / 6 placed');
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
      readFileSync(join(site, 'index.html'), 'utf8').replace('Jigsaw matcher</h1>', 'New version</h1>')
    );
    writeFileSync(join(site, 'sw.js'), old.replace(/piecefinder-\w+/, 'piecefinder-next'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.locator('#update').waitFor();
    assert.equal(await page.locator('h1').textContent(), 'Jigsaw matcher', 'nothing changes unasked');
    await Promise.all([page.waitForEvent('load'), page.locator('#update >> text=Reload').click()]);
    assert.equal(await page.locator('h1').textContent(), 'New version');
    await context.setOffline(true);
    await page.reload();
    await settled(page);
    assert.equal(await page.locator('#count').textContent(), '6 / 6 placed', 'offline');
    assert.match(await page.locator('#engine').textContent(), /CPU threads/, 'workers load offline');
    await context.close();
  },

  async 'opens straight from disk'() {
    const context = await browser.newContext();
    const page = await open(context, pathToFileURL(join(site, 'index.html')).href);
    assert.equal(await page.locator('#count').textContent(), '6 / 6 placed');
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
