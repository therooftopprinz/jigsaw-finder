// The pieces of all photos: choosing them and editing their placements.
function countPlaced() {
  const placed = pieces.filter(p => p.pose).length;
  count.hidden = !pieces.length;
  count.textContent = (example ? 'Sample · ' : '') + placed + ' / ' + pieces.length + ' placed';
  return placed;
}
function refresh() {
  sync();
  adjacency();
  listSheets();
  if (sheet()) threshold.value = sheet().separation;
  const p = pieces[current],
    v = p?.pose,
    placed = countPlaced();
  match.disabled = busy > 0 || !reference || !pieces.length;
  addReference.hidden = !!reference && !example;
  addReference.className = 'primary ' + (reference ? 'corner' : 'empty');
  // The picture's shape decides how much height the reference gets.
  document.body.style.setProperty('--ratio', reference ? picture().width / picture().height : 1.5);
  noSets.hidden = sheets.length > 0;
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
  if (!p.pose && p.spots?.length)
    return (
      nameOf(p) +
      ' is uncertain. Zoom in and tap ' +
      (p.spots.length > 1 ? 'the dashed spot that fits' : 'the dashed spot if it fits')
    );
  if (!p.pose) return nameOf(p) + ' is not placed. Tap Place to do it by hand';
  return (
    nameOf(p) +
    (!p.edited ? ' · ' + Math.round((p.pose.score ?? p.pose.fine) * 100) + '% match' : ' · placed by hand') +
    (p.near.length ? ' · likely next to ' + p.near.map(j => nameOf(pieces[j])).join(', ') : '')
  );
}
// tapped: the view the piece was chosen in, which stays put. A zoomed-in other view goes to the piece.
function choose(i, tapped) {
  current = i;
  const p = pieces[i],
    v = p?.pose;
  if (p) shown = sheets.indexOf(p.sheet);
  moving = boxing = false;
  if (p && !v && p.spots?.length) boardView.fit();
  if (v && tapped !== boardView && boardView.Z > 1) boardView.show(boardView.Z, v.x, v.y);
  if (p && tapped !== trayView && trayView.Z > 1)
    trayView.show(trayView.Z, p.x + p.img.width / 2, p.y + p.img.height / 2);
  refresh();
}
// Likely places of the chosen piece while the app is not sure about it, to pick one by hand.
const spotsOf = p => (p?.spots && (!p.pose || p.edited) ? p.spots : []);
function nearestSpot(at) {
  const p = pieces[current],
    size = reference?.cut?.size || 0,
    reach = Math.max((board.width * 0.03) / boardView.Z, size * 0.5),
    spot = spotsOf(p)
      .filter(s => dist(at, s) < reach && (!p.pose || dist(s, p.pose) > 4))
      .sort((a, b) => dist(at, a) - dist(at, b))[0];
  // A tap on a placed piece next to it means that piece.
  if (spot && !pieces.some(o => o.pose && dist(at, o.pose) + size * 0.3 < dist(at, spot))) return spot;
}
function takeSpot(spot) {
  const p = pieces[current];
  p.edited = true;
  p.pose = { ...spot, n: 0 };
  moving = false;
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
  // It was not compared with the grid while it had a place.
  if (!p.pose && !p.spots && p.sheet.matched) {
    p.sheet.sought = false;
    seek();
  }
  refresh();
}
function removePiece() {
  const gone = pieces[current];
  gone.sheet.pieces = gone.sheet.pieces.filter(p => p !== gone);
  current = -1;
  moving = false;
  refresh();
}
// The photo of the set on show. While selecting a missed piece, one finger draws a box around it.
const trayView = viewer(tray, {
  size: () => sheet()?.flat.canvas,
  draw: paintTray,
  button: fitSet,
  tap: at =>
    choose(
      pieces.findIndex(
        ({ x, y, img, sheet: s }) =>
          s === sheet() && at.x >= x - 8 && at.y >= y - 8 && at.x <= x + img.width && at.y <= y + img.height
      ),
      trayView
    ),
  grab: {
    active: () => boxing,
    start: at => (rect = [at.x, at.y, 0, 0]),
    move(at) {
      if (!rect) return;
      rect[2] = at.x - rect[0];
      rect[3] = at.y - rect[1];
      paintTray();
    },
    end: selectBox,
    cancel() {
      rect = null;
      paintTray();
    }
  }
});
function selectBox() {
  if (!rect) return;
  let [x, y, w, h] = rect;
  rect = null;
  const s = sheet(),
    photo = s?.flat.canvas;
  if (!photo) return;
  const right = clamp(Math.max(x, x + w), 0, photo.width),
    bottom = clamp(Math.max(y, y + h), 0, photo.height);
  x = clamp(Math.min(x, x + w), 0, photo.width);
  y = clamp(Math.min(y, y + h), 0, photo.height);
  w = Math.round(right - x);
  h = Math.round(bottom - y);
  if (w <= 15 || h <= 15) return paintTray();
  const c = canvas(w, h);
  ctx(c).drawImage(photo, -x, -y);
  const piece = makePiece(s, c, { x, y, r: x + w, b: y + h });
  s.pieces = Vision.readingOrder([...s.pieces, piece]);
  sync();
  choose(pieces.indexOf(piece), trayView);
  place([piece], () => s.pieces.includes(piece)).then(ok => {
    if (!ok) return;
    s.sought = false;
    seek();
  });
}

// The reference. While placing by hand, one finger moves the piece.
let before = null;
const boardView = viewer(board, {
  size: picture,
  draw: paintBoard,
  button: fit,
  tap: at => {
    const spot = nearestSpot(at);
    if (spot) return takeSpot(spot);
    choose(
      pieces.findIndex(
        t => t.pose && dist(at, t.pose) < Math.max((board.width * 0.024) / boardView.Z, t.img.width * t.pose.s * 0.4)
      ),
      boardView
    );
  },
  grab: {
    active: () => moving && !!pieces[current],
    start(at) {
      const piece = pieces[current];
      before = { piece, pose: piece.pose, edited: piece.edited };
      dragPiece(at);
    },
    move: dragPiece,
    end: refresh,
    cancel() {
      const { piece, pose, edited } = before;
      Object.assign(piece, { pose, edited });
      paint();
    }
  }
});
function dragPiece({ x, y }) {
  const t = pieces[current];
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
