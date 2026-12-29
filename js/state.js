// Shared helpers and app state. photos, raw and corners hold [reference, loose pieces].
const $ = id => document.getElementById(id),
  ctx = c => c.getContext('2d', { willReadFrequently: true }),
  canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }),
  pi = Math.PI,
  dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
  clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  data = c => ctx(c).getImageData(0, 0, c.width, c.height),
  statusText = t => ($('status').textContent = t);
let photos = [],
  raw = [],
  corners = [],
  pieces = [],
  current = 0,
  epoch = 0,
  moving = false,
  boxing = false,
  Z = 1,
  cx,
  cy,
  side,
  quad,
  src,
  drag,
  rect,
  example = true,
  task = 0;

const frame = c => Vision.frame(c);
const toCanvas = im => {
  const c = canvas(im.width, im.height);
  ctx(c).putImageData(new ImageData(im.data, im.width, im.height), 0, 0);
  return c;
};
const separation = () => +threshold.value;
