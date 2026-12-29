// Test scenes drawn from scratch: a detailed picture, and pieces of it lying on a wooden table.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const require = createRequire(import.meta.url);
for (const f of ['sift', 'locate', 'segment', 'plane', 'ops']) require(`../js/vision/${f}.js`);
require('../js/pool.js');
export const { Vision, Pool } = globalThis;

export function random(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

export function picture(w = 900, h = 660, seed = 11) {
  const rand = random(seed);
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const fill = (x0, y0, x1, y1, color, inside = () => true) => {
    for (let y = Math.max(0, y0 | 0); y < Math.min(h, y1); y++)
      for (let x = Math.max(0, x0 | 0); x < Math.min(w, x1); x++) if (inside(x, y)) data.set(color, (y * w + x) * 4);
  };
  const color = () => [rand() * 255, rand() * 255, rand() * 255];
  fill(0, 0, w, h, [40, 60, 70]);
  for (let i = 0; i < 1500; i++) {
    const x = rand() * w,
      y = rand() * h,
      r = 4 + rand() * rand() * 60,
      k = rand() * 2 - 1,
      c = color();
    if (i % 3) fill(x - r, y - r, x + r, y + r, c, (a, b) => (a - x) ** 2 + (b - y) ** 2 < r * r);
    else fill(x - r, y - r, x + r, y + r, c, (a, b) => Math.abs(b - y - k * (a - x)) < r * 0.25);
  }
  return { width: w, height: h, data };
}

const sample = (im, x, y, c) => {
  x = Math.min(im.width - 1.001, Math.max(0, x));
  y = Math.min(im.height - 1.001, Math.max(0, y));
  const i = (Math.floor(y) * im.width + Math.floor(x)) * 4 + c,
    r = im.width * 4;
  x %= 1;
  y %= 1;
  return (
    (im.data[i] * (1 - x) + im.data[i + 4] * x) * (1 - y) + (im.data[i + r] * (1 - x) + im.data[i + r + 4] * x) * y
  );
};

// Jigsaw outline around the origin with half width 1: two tabs and two blanks, like most pieces.
const solid = (u, v) => {
  if (Math.hypot(u, v + 1.22) < 0.32 || Math.hypot(u, v - 1.22) < 0.32) return true;
  if (Math.hypot(u - 0.78, v) < 0.32 || Math.hypot(u + 0.78, v) < 0.32) return false;
  return Math.abs(u) < 1 && Math.abs(v) < 1;
};

// A photo of cols x rows pieces. core: half a piece in reference pixels. half: on the table.
// tilt: degrees the camera leans back. Returns the image and where every piece belongs.
export function photo(
  reference,
  { cols = 3, rows = 3, w = 800, h = 800, half = 50, core = 34, tilt = 0, seed = 5, mirror = false } = {}
) {
  const rand = random(seed);
  const gap = half * 3.7;
  const pieces = Array.from({ length: cols * rows }, (_, i) => ({
    gx: ((i % cols) - (cols - 1) / 2) * gap,
    gy: (Math.floor(i / cols) - (rows - 1) / 2) * gap,
    x: core * 1.7 + rand() * (reference.width - core * 3.4),
    y: core * 1.7 + rand() * (reference.height - core * 3.4),
    a: (rand() * 2 - 1) * Math.PI
  }));
  const f = 0.74 * Math.max(w, h);
  const t = (tilt * Math.PI) / 180;
  const co = Math.cos(t),
    si = Math.sin(t);
  // The table point seen by each pixel: the ray (u, v, f) meets a plane through (0, 0, f).
  const ground = (px, py) => {
    const u = px - w / 2,
      v = py - h / 2,
      k = (f * co) / (f * co - v * si);
    return [u * k, (v * k) / co];
  };
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sum = [0, 0, 0];
      for (const [ox, oy] of [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75]
      ]) {
        const [gx, gy] = ground(x + ox, y + oy);
        const col = Math.round(gx / gap + (cols - 1) / 2),
          row = Math.round(gy / gap + (rows - 1) / 2);
        const p = col >= 0 && row >= 0 && col < cols && row < rows ? pieces[row * cols + col] : null;
        let hit = null;
        if (p) {
          let dx = (gx - p.gx) / half;
          const dy = (gy - p.gy) / half;
          if (mirror) dx = -dx;
          const c = Math.cos(p.a),
            s = Math.sin(p.a);
          const u = c * dx + s * dy,
            v = c * dy - s * dx;
          if (solid(u, v)) hit = [p.x + u * core, p.y + v * core];
        }
        const grain = Math.max(
          0,
          Math.sin((gy + 0.18 * gx + 14 * Math.sin(gx / 170)) / 7.5) + 0.6 * Math.sin((gy + 0.2 * gx) / 23) - 1
        );
        const light = 46 * (y / h) ** 1.5;
        const wood = [176 - light - 35 * grain, 168 - light - 3 * grain, 158 - light + 25 * grain];
        // Warm light, so colors differ from the reference as they do in real photos.
        for (let c = 0; c < 3; c++)
          sum[c] += hit ? sample(reference, hit[0], hit[1], c) * [0.92, 0.88, 0.76][c] + 5 : wood[c];
      }
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = sum[c] / 4 + (rand() - 0.5) * 8;
      data[i + 3] = 255;
    }
  for (const p of pieces) {
    // Where the piece center appears: inverse of ground().
    const v = (p.gy * co * f * co) / (f * co + p.gy * co * si);
    p.px = p.gx * ((f * co - v * si) / (f * co)) + w / 2;
    p.py = v + h / 2;
  }
  return { im: { width: w, height: h, data }, pieces };
}

// The real js/worker.js on a real thread, with the few browser globals it uses filled in.
export function spawn() {
  const url = new URL('../js/worker.js', import.meta.url);
  const thread = new Worker(
    `const { parentPort, workerData } = require('node:worker_threads');
     const { readFileSync } = require('node:fs');
     const { runInThisContext } = require('node:vm');
     const load = f => runInThisContext(readFileSync(f, 'utf8'), { filename: f });
     globalThis.self = globalThis;
     self.postMessage = (m, t) => parentPort.postMessage(m, t);
     globalThis.importScripts = (...names) => names.forEach(n => load(workerData.replace(/[^/\\\\]+$/, n)));
     load(workerData);
     parentPort.on('message', data => self.onmessage({ data }));`,
    { eval: true, workerData: fileURLToPath(url) }
  );
  const worker = { postMessage: m => thread.postMessage(m), terminate: () => thread.terminate(), thread };
  thread.on('message', data => worker.onmessage({ data }));
  thread.on('error', error => worker.onerror(error));
  return worker;
}
