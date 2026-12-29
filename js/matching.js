// Finding pieces in the photos and matching them to the reference.
const makePiece = (s, img, at) => ({ ...at, sheet: s, img, picture: keep(img, 'image/png') });
async function segment(s) {
  const job = (s.job = {}),
    alive = () => s.job === job && sheets.includes(s);
  s.pieces = [];
  s.ready = s.matched = false;
  moving = boxing = false;
  busy++;
  refresh();
  statusText('Finding pieces…');
  try {
    const c = await pixels(s.flat);
    const found = await Engine.run('segment', { im: data(c), separation: s.separation }, alive);
    if (!alive()) return;
    s.pieces = found.map(({ x, y, r, b, width, height, data }) =>
      makePiece(s, toCanvas({ width, height, data }), { x, y, r, b })
    );
    s.ready = true;
    s.detector = DETECTOR;
  } catch (e) {
    console.error(e);
    if (alive()) notice.textContent = 'Could not process image. Try a smaller crop.';
  } finally {
    busy--;
    refresh();
  }
  if (s.ready && alive()) matchSheet(s);
}
function changeSeparation() {
  const s = sheet();
  if (!s) return;
  s.separation = separation();
  segment(s);
}
// Reference features are kept until the reference changes.
let learned = {};
function learn() {
  const photo = picture();
  if (learned.photo !== photo) {
    // One at a time, so a replaced photo can never overwrite its successor.
    const ready = Promise.resolve(learned.ready)
      .catch(() => {})
      .then(() =>
        Engine.setReference(data(photo), f => {
          if (photo === picture()) statusText('Studying the reference… ' + Math.round(f * 100) + '%');
        })
      );
    const mine = (learned = { photo, ready });
    ready.catch(() => {
      if (learned === mine) learned = {};
    });
  }
  return learned.ready;
}
function run() {
  for (const s of sheets) if (s.ready) matchSheet(s);
}
async function matchSheet(s) {
  const job = (s.job = {});
  s.matched = false;
  const alive = () => s.job === job && sheets.includes(s);
  // Measuring the camera angle once is enough, and a view chosen by hand stays.
  const measure = !s.aligned && !example && (links => align(s, links, alive).catch(e => console.error(e)));
  if (!(await place(s.pieces.slice(), alive, measure || undefined))) return;
  s.matched = true;
  save();
}
// Parts that surely match show how the photo was tilted. If it is not level yet, start over with a
// better view.
async function align(s, links, alive) {
  if (s.pieces.some(p => p.edited)) return;
  const parts = s.pieces.map(({ x, y, r, b }, i) => ({
    box: { x, y, r, b },
    links: links[i]?.map((v, j) => v + [x, y, 0, 0][j % 4])
  }));
  const [raw, flat] = await Promise.all([pixels(s.raw), pixels(s.flat)]),
    size = c => ({ width: c.width, height: c.height }),
    view = await Engine.run('align', { view: { raw: size(raw), corners: s.corners, flat: size(flat) }, parts }, alive);
  if (!view || !alive()) return;
  const im = await Engine.run('rectify', { im: data(await pixels(s.raw)), quad: view.quad, ratio: view.ratio }, alive);
  if (!im || !alive() || s.pieces.some(p => p.edited)) return;
  Object.assign(s, { flat: keep(toCanvas(im)), corners: view.quad, aligned: true });
  notice.textContent =
    'Perspective of set ' + s.name + ' corrected from the parts that match. Use Transform to adjust.';
  segment(s);
}
// Match some pieces of one photo. Photos run side by side and share the threads.
let progress = { done: 0, total: 0 };
async function place(list, wanted, onSure) {
  const ref = reference,
    alive = () => reference === ref && wanted();
  if (!ref || !list.length) return false;
  if (!busy) progress = { done: 0, total: 0 };
  busy++;
  progress.total += list.length;
  refresh();
  statusText('Studying the reference…');
  const seen = new Set();
  let queued = false,
    ok = false;
  try {
    await learn();
    if (!alive()) return false;
    await Engine.place(
      list.map(p => data(p.img)),
      (i, pose) => {
        const p = list[i];
        p.auto = pose;
        // Never undo a placement made by hand. The undo button brings this one back.
        if (!p.edited) p.pose = pose;
        if (!seen.has(i)) progress.done++;
        seen.add(i);
        statusText('Matching ' + progress.done + ' of ' + progress.total + '…');
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          countPlaced();
          countSheets();
          paint();
        });
      },
      {
        alive,
        onSure,
        onCloser: count => statusText('Looking closer at ' + count + (count === 1 ? ' piece…' : ' pieces…'))
      }
    );
    ok = alive();
  } catch (e) {
    console.error(e);
    if (alive()) notice.textContent = 'Matching failed. Try again.';
  } finally {
    busy--;
    if (!ok) {
      progress.total -= list.length;
      progress.done -= seen.size;
    }
    if (!busy) refresh();
    engine.textContent = Engine.describe();
  }
  if (ok && !busy && !pieces.some(p => p.pose))
    statusText('No confident match. Try a sharper, closer photo in even light.');
  return ok;
}
