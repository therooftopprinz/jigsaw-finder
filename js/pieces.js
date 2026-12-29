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
function choose(i) {
  current = i;
  moving = boxing = false;
  let v = pieces[i].pose;
  if (v && Z > 1) {
    cx = v.x;
    cy = v.y;
  }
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
    pieces.push({ x, y, img: c });
    epoch++;
    choose(pieces.length - 1);
  } else paint();
};
let pan;
function boardEvent(e) {
  let p = point(board, e),
    x = cx + (p.x - board.width / 2) / Z,
    y = cy + (p.y - board.height / 2) / Z;
  if (moving && pieces[current]) {
    let t = pieces[current];
    t.pose = {
      s: Math.min(1, (board.width * 0.2) / t.img.width),
      a: 0,
      ...t.pose,
      x: clamp(x, 0, board.width),
      y: clamp(y, 0, board.height),
      n: 0
    };
    paint();
  } else if (e.type === 'pointerdown') {
    let i = pieces.findIndex(
      t => t.pose && dist({ x, y }, t.pose) < Math.max((board.width * 0.024) / Z, t.img.width * t.pose.s * 0.4)
    );
    if (i >= 0) choose(i);
    pan = { ...p, cx, cy };
  } else if (pan && Z > 1) {
    cx = clamp(pan.cx + (pan.x - p.x) / Z, 0, board.width);
    cy = clamp(pan.cy + (pan.y - p.y) / Z, 0, board.height);
    paint();
  }
}
board.onpointerdown = e => {
  board.setPointerCapture(e.pointerId);
  boardEvent(e);
};
board.onpointermove = e => {
  if (board.hasPointerCapture(e.pointerId)) boardEvent(e);
};
board.onlostpointercapture = () => {
  pan = null;
  if (moving) refresh();
};
