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
  if (!(await place(s.pieces.slice(), () => s.job === job && sheets.includes(s)))) return;
  s.matched = true;
  save();
}
// Match some pieces of one photo. Photos run side by side and share the threads.
let progress = { done: 0, total: 0 };
async function place(list, wanted) {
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
      alive,
      count => statusText('Looking closer at ' + count + (count === 1 ? ' piece…' : ' pieces…'))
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
