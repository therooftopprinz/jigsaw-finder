// Shared helpers and app state.
const $ = id => document.getElementById(id),
  ctx = c => c.getContext('2d', { willReadFrequently: true }),
  canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }),
  pi = Math.PI,
  dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
  clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  data = c => ctx(c).getImageData(0, 0, c.width, c.height),
  statusText = t => ($('status').textContent = t);
const frame = c => Vision.frame(c);
const toCanvas = im => {
  const c = canvas(im.width, im.height);
  if (im.padded) c.padded = true;
  ctx(c).putImageData(new ImageData(im.data, im.width, im.height), 0, 0);
  return c;
};
const separation = () => +threshold.value;
// Raise this when detection improves, so that saved sets are looked at again.
const DETECTOR = 5;

// The work area. reference is {flat, raw, corners, cut}. Every photo of loose pieces is a sheet:
// {name, flat, raw, corners, aligned, separation, pieces, ready, matched, sought}, a set with its own letter.
// cut: size and grid of the pieces as far as known, see vision/grid.js. sought: its leftovers were
// compared with that grid.
// aligned: the view was measured or chosen by hand. Pictures are described in store.js.
// pieces lists the pieces of all sets. current is the chosen one, or -1.
let reference = null,
  sheets = [],
  shown = 0,
  pieces = [],
  current = -1,
  moving = false,
  boxing = false,
  busy = 0,
  example = true,
  task = 0;
// The corner editor and the area being selected.
let side, target, source, quad, src, drag, rect;

const sheet = () => sheets[shown];
const picture = () => reference?.flat.canvas;
function sync() {
  const chosen = pieces[current];
  shown = clamp(shown, 0, Math.max(0, sheets.length - 1));
  pieces = sheets.flatMap(s => s.pieces);
  current = pieces.indexOf(chosen);
}

// A, B … Z, AA, AB … A letter stays with its set, so labels noted on the table remain valid.
const letters = n => (n < 26 ? '' : letters(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
function freeName() {
  for (let i = 0; ; i++) if (!sheets.some(s => s.name === letters(i))) return letters(i);
}
const nameOf = p => p.sheet.name + (p.sheet.pieces.indexOf(p) + 1);
const setColors = ['#0f6b5c', '#1f55a5', '#7d3394', '#94500a', '#8f2340', '#44631a', '#3f4a8f', '#5b4a3c'];
const colorOf = s => {
  let n = 0;
  for (const c of s.name) n = n * 26 + c.charCodeAt(0) - 64;
  return setColors[(n - 1) % setColors.length];
};
