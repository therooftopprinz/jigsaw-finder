// The working set: finding pieces, matching them and editing placements.
async function segment() {
  const id = ++epoch,
    c = photos[1];
  pieces = [];
  current = 0;
  moving = boxing = false;
  refresh();
  if (!c) return;
  statusText('Finding pieces…');
  try {
    const found = await Engine.run('segment', { im: data(c), separation: separation() }, () => id === epoch);
    if (id !== epoch) return;
    pieces = found.map(({ x, y, r, b, width, height, data }) => ({
      x,
      y,
      r,
      b,
      img: toCanvas({ width, height, data })
    }));
  } catch (e) {
    console.error(e);
    if (id === epoch) statusText('Could not process image. Try a smaller crop.');
    return;
  }
  refresh();
  if (photos[0] && pieces.length) run();
}
// Reference features are kept until the reference changes.
let learned = {};
function learn() {
  const photo = photos[0];
  if (learned.photo !== photo) {
    // One at a time, so a replaced photo can never overwrite its successor.
    const ready = Promise.resolve(learned.ready)
      .catch(() => {})
      .then(() =>
        Engine.setReference(data(photo), f => {
          if (photo === photos[0]) statusText('Studying the reference… ' + Math.round(f * 100) + '%');
        })
      );
    const mine = (learned = { photo, ready });
    ready.catch(() => {
      if (learned === mine) learned = {};
    });
  }
  return learned.ready;
}
async function run() {
  if (!photos[0] || !pieces.length) return;
  const id = ++epoch,
    alive = () => id === epoch,
    list = pieces.slice();
  match.disabled = true;
  moving = boxing = false;
  statusText('Studying the reference…');
  try {
    await learn();
    if (!alive()) return;
    let done = 0,
      queued = false;
    statusText('Matching ' + list.length + ' pieces…');
    await Engine.place(
      list.map(p => data(p.img)),
      (i, pose) => {
        list[i].auto = list[i].pose = pose;
        done = Math.min(list.length, done + 1);
        statusText('Matching ' + done + ' of ' + list.length + '…');
        if (!queued) {
          queued = true;
          requestAnimationFrame(() => {
            queued = false;
            if (alive()) paint();
          });
        }
      },
      alive
    );
    if (!alive()) return;
    refresh();
    engine.textContent = Engine.describe();
    if (!pieces.some(p => p.pose)) statusText('No confident match. Try a sharper, closer photo in even light.');
  } catch (e) {
    console.error(e);
    if (alive()) statusText('Could not process image. Try a smaller crop.');
  } finally {
    if (alive()) match.disabled = false;
  }
}
function refresh() {
  adjacency();
  let p = pieces[current],
    v = p?.pose;
  match.disabled = !photos[0] || !pieces.length;
  count.textContent = pieces.filter(a => a.pose).length + ' / ' + pieces.length + ' placed';
  statusText(
    !photos[0]
      ? 'Add a reference photo'
      : !photos[1]
        ? 'Add a loose pieces photo'
        : !pieces.length
          ? 'No pieces found. Adjust separation or select an area'
          : boxing
            ? 'Drag around a piece'
            : moving
              ? 'Tap or drag on the reference'
              : v
                ? ''
                : 'Choose Match pieces or place manually'
  );
  strip.replaceChildren();
  pieces.forEach(({ img, pose }, i) => {
    let b = document.createElement('button');
    b.className = i === current ? 'active' : '';
    b.innerHTML =
      '<span>Piece ' +
      (i + 1) +
      '<small>' +
      (pose ? (pose.n ? Math.round(pose.score * 100) + '% match' : 'Manual') : 'Unplaced') +
      '</small></span>';
    let c = canvas(img.width, img.height);
    ctx(c).drawImage(img, 0, 0);
    b.prepend(c);
    b.onclick = () => choose(i);
    strip.append(b);
  });
  if (v && !moving)
    statusText(
      p.near.length ? 'Likely adjacent to ' + p.near.map(j => '#' + (j + 1)).join(', ') : 'No adjacent match found'
    );
  adjust.hidden = !p || !photos[0];
  selected.textContent = 'Piece ' + (current + 1);
  move.className = moving ? 'active' : '';
  move.textContent = moving ? 'Finish placing' : 'Place manually';
  box.className = boxing ? 'active' : '';
  angle.disabled = size.disabled = !v;
  angle.value = v ? (v.a * 180) / pi : 0;
  size.value = v ? Math.log2(v.s) : 0;
  outputs();
  paint();
}
function choose(i, center = true) {
  current = i;
  moving = boxing = false;
  let v = pieces[i].pose;
  if (center && v && Z > 1) view(Z, v.x, v.y);
  refresh();
  strip.children[i]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function outputs() {
  degrees.value = angle.value + '°';
  scaleOut.value = (2 ** size.value).toFixed(2) + '×';
}
function adjustPiece() {
  let p = pieces[current];
  p.pose = { ...p.pose, n: 0, a: (angle.value * pi) / 180, s: 2 ** size.value };
  overlay.checked = true;
  outputs();
  paint();
  strip.children[current].querySelector('small').textContent = 'Manual';
}
function toggleMove() {
  moving = !moving;
  boxing = false;
  overlay.checked = true;
  refresh();
}
function manualBox() {
  if (!photos[1]) return pick(1);
  boxing = !boxing;
  moving = false;
  refresh();
}
function restore() {
  let p = pieces[current];
  p.pose = p.auto;
  moving = false;
  refresh();
}
function removePiece() {
  epoch++;
  pieces.splice(current, 1);
  current = 0;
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
    ({ x, y, img }) => p.x >= x - 8 && p.y >= y - 8 && p.x <= x + img.width && p.y <= y + img.height
  );
  if (i >= 0) choose(i);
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
  if (w > 15 && h > 15) {
    let c = canvas(w, h);
    ctx(c).drawImage(photos[1], -x, -y);
    const piece = { x, y, r: x + w, b: y + h, img: c };
    pieces = Vision.readingOrder([...pieces, piece]);
    epoch++;
    choose(pieces.indexOf(piece));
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
  if (!photos[0] || fingers.size > 1) return;
  board.setPointerCapture(e.pointerId);
  const p = point(board, e);
  fingers.set(e.pointerId, p);
  const placing = moving && pieces[current];
  if (fingers.size === 1) {
    tap = { x: e.clientX, y: e.clientY, before: placing && placing.pose };
    if (placing) dragPiece(p);
  } else {
    // The first finger was the start of a pinch, not a placement.
    if (tap && placing) {
      placing.pose = tap.before;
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
  if (i >= 0) choose(i, false);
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
    if (!photos[0] || (Z === 1 && e.deltaY > 0)) return;
    e.preventDefault();
    const p = point(board, e);
    zoomAt(Z * 2 ** (-e.deltaY * (e.deltaMode ? 0.05 : 0.002)), onBoard(p), p);
  },
  { passive: false }
);
