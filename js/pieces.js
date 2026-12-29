// The pieces of all photos: choosing them and editing their placements.
function refresh() {
  sync();
  adjacency();
  listSheets();
  if (sheet()) threshold.value = sheet().separation;
  const p = pieces[current],
    v = p?.pose,
    placed = pieces.filter(a => a.pose).length;
  match.disabled = busy > 0 || !reference || !pieces.length;
  addReference.hidden = !!reference && !example;
  addReference.className = 'primary ' + (reference ? 'corner' : 'empty');
  noSets.hidden = sheets.length > 0;
  count.hidden = !pieces.length;
  count.textContent = (example ? 'Sample · ' : '') + placed + ' / ' + pieces.length + ' placed';
  statusText(
    !reference
      ? 'Add the finished picture'
      : !sheets.length
        ? 'Take a photo of some loose pieces'
        : boxing
          ? 'Drag around a missed piece below'
          : moving
            ? 'Tap or drag on the reference to place ' + nameOf(p)
            : p
              ? describePiece(p)
              : !sheet().pieces.length
                ? sheet().ready
                  ? 'No pieces found in set ' + sheet().name + '. Change Separation in the ⋯ menu'
                  : 'Finding pieces…'
                : placed < pieces.length
                  ? 'Gray pieces are not placed. Tap one for options'
                  : 'Tap a piece for details'
  );
  adjust.hidden = !p || !reference;
  selected.textContent = p ? nameOf(p) : '';
  move.className = moving ? 'active' : '';
  move.textContent = moving ? 'Done' : 'Place';
  angle.disabled = size.disabled = !v;
  angle.value = v ? (v.a * 180) / pi : 0;
  size.value = v ? Math.log2(v.s) : 0;
  paint();
  save();
}
function describePiece(p) {
  if (!p.pose) return nameOf(p) + ' is not placed. Tap Place to do it by hand';
  return (
    nameOf(p) +
    (p.pose.n ? ' · ' + Math.round(p.pose.score * 100) + '% match' : ' · placed by hand') +
    (p.near.length ? ' · likely next to ' + p.near.map(j => nameOf(pieces[j])).join(', ') : '')
  );
}
function choose(i, center = true) {
  current = i;
  if (i >= 0) shown = sheets.indexOf(pieces[i].sheet);
  moving = boxing = false;
  const v = pieces[i]?.pose;
  if (center && v && Z > 1) view(Z, v.x, v.y);
  refresh();
}
function adjustPiece() {
  let p = pieces[current];
  p.edited = true;
  p.pose = { ...p.pose, n: 0, a: (angle.value * pi) / 180, s: 2 ** size.value };
  overlay.checked = true;
  paint();
  statusText(describePiece(p));
  save();
}
function toggleMove() {
  moving = !moving;
  boxing = false;
  overlay.checked = true;
  refresh();
}
function manualBox() {
  if (!sheet()) return pick(1);
  boxing = !boxing;
  moving = false;
  refresh();
}
function restore() {
  let p = pieces[current];
  p.pose = p.auto;
  p.edited = false;
  moving = false;
  refresh();
}
function removePiece() {
  const gone = pieces[current];
  gone.sheet.pieces = gone.sheet.pieces.filter(p => p !== gone);
  current = -1;
  moving = false;
  refresh();
}
tray.onpointerdown = e => {
  let p = point(tray, e);
  if (boxing) {
    tray.setPointerCapture(e.pointerId);
    rect = [p.x, p.y, 0, 0];
    return;
  }
  let i = pieces.findIndex(
    ({ x, y, img, sheet: s }) =>
      s === sheet() && p.x >= x - 8 && p.y >= y - 8 && p.x <= x + img.width && p.y <= y + img.height
  );
  choose(i);
};
tray.onpointermove = e => {
  if (!rect) return;
  let p = point(tray, e);
  rect[2] = p.x - rect[0];
  rect[3] = p.y - rect[1];
  paint();
};
tray.onpointerup = () => {
  if (!rect) return;
  let [x, y, w, h] = rect;
  rect = null;
  x = clamp(Math.min(x, x + w), 0, tray.width);
  y = clamp(Math.min(y, y + h), 0, tray.height);
  w = Math.min(Math.abs(w), tray.width - x);
  h = Math.min(Math.abs(h), tray.height - y);
  const s = sheet();
  if (w > 15 && h > 15 && s?.flat.canvas) {
    let c = canvas(w, h);
    ctx(c).drawImage(s.flat.canvas, -x, -y);
    const piece = makePiece(s, c, { x, y, r: x + w, b: y + h });
    s.pieces = Vision.readingOrder([...s.pieces, piece]);
    sync();
    choose(pieces.indexOf(piece));
    place([piece], () => s.pieces.includes(piece));
  } else paint();
};
// The reference: tap a piece to choose it, drag to pan, pinch, double-tap or scroll to zoom.
// While placing manually, one finger moves the piece and two still zoom.
const fingers = new Map();
let gesture = null,
  lastTap = null;
const onBoard = p => ({ x: cx + (p.x - board.width / 2) / Z, y: cy + (p.y - board.height / 2) / Z });
// Zoom so that image point `at` stays under canvas point `p`.
const zoomAt = (scale, at, p) => {
  const z = clamp(scale, 1, 16);
  view(z, at.x - (p.x - board.width / 2) / z, at.y - (p.y - board.height / 2) / z);
};
function startGesture() {
  const [a, b] = [...fingers.values()];
  if (!a) return (gesture = null);
  const p = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
  gesture = { at: onBoard(p), spread: b ? Math.max(1, dist(a, b)) : 0, Z };
}
function dragPiece(p) {
  const t = pieces[current],
    { x, y } = onBoard(p);
  t.edited = true;
  t.pose = {
    s: Math.min(1, (board.width * 0.2) / t.img.width),
    a: 0,
    ...t.pose,
    x: clamp(x, 0, board.width),
    y: clamp(y, 0, board.height),
    n: 0
  };
  paint();
}
let tap = null;
board.onpointerdown = e => {
  if (!reference || fingers.size > 1) return;
  board.setPointerCapture(e.pointerId);
  const p = point(board, e);
  fingers.set(e.pointerId, p);
  const placing = moving ? pieces[current] : null;
  if (fingers.size === 1) {
    tap = { x: e.clientX, y: e.clientY, before: placing?.pose, edited: placing?.edited };
    if (placing) dragPiece(p);
  } else {
    // The first finger was the start of a pinch, not a placement.
    if (tap && placing) {
      placing.pose = tap.before;
      placing.edited = tap.edited;
      paint();
    }
    tap = null;
  }
  startGesture();
};
board.onpointermove = e => {
  if (!fingers.has(e.pointerId)) return;
  const p = point(board, e);
  fingers.set(e.pointerId, p);
  if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8) tap.moved = true;
  if (gesture.spread) {
    const [a, b] = [...fingers.values()];
    zoomAt((gesture.Z * dist(a, b)) / gesture.spread, gesture.at, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  } else if (moving && pieces[current]) {
    if (tap) dragPiece(p);
  } else if (Z > 1 && (!tap || tap.moved)) zoomAt(Z, gesture.at, p);
};
board.onpointerup = e => {
  const p = fingers.get(e.pointerId);
  if (!p || !tap || tap.moved || moving) return;
  const at = onBoard(p);
  if (lastTap && e.timeStamp - lastTap.time < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
    lastTap = null;
    if (Z > 1) zoom(0);
    else zoomAt(4, at, p);
    return;
  }
  lastTap = { time: e.timeStamp, x: e.clientX, y: e.clientY };
  const i = pieces.findIndex(
    t => t.pose && dist(at, t.pose) < Math.max((board.width * 0.024) / Z, t.img.width * t.pose.s * 0.4)
  );
  choose(i, false);
};
board.onlostpointercapture = e => {
  fingers.delete(e.pointerId);
  if (!fingers.size) {
    if (moving && tap) refresh();
    tap = null;
  }
  startGesture();
};
board.addEventListener(
  'wheel',
  e => {
    // Fully zoomed out, scrolling down belongs to the page.
    if (!reference || (Z === 1 && e.deltaY > 0)) return;
    e.preventDefault();
    const p = point(board, e);
    zoomAt(Z * 2 ** (-e.deltaY * (e.deltaMode ? 0.05 : 0.002)), onBoard(p), p);
  },
  { passive: false }
);
