// Keeps the work area on this device, so closing the app loses nothing.
//
// A picture is {id, canvas, blob, type}. Its pixels never change once made. The blob is the stored
// form, and big canvases are dropped once it exists: a few full photos would otherwise fill a
// phone's memory. pixels() brings them back.
let pictures = 0;
const keep = (canvas, type = canvas.padded ? 'image/png' : 'image/jpeg') => ({
  id: Date.now().toString(36) + '-' + ++pictures + '-' + Math.random().toString(36).slice(2, 8),
  canvas,
  blob: null,
  type
});
async function pixels(p) {
  if (p.canvas) return p.canvas;
  const im = await createImageBitmap(p.blob),
    c = canvas(im.width, im.height);
  ctx(c).drawImage(im, 0, 0);
  im.close();
  return (p.canvas ??= c);
}
async function encode(p) {
  if (p.blob) return;
  const blob = await new Promise(r => p.canvas.toBlob(r, p.type, 0.95));
  if (!blob) throw Error('Could not encode a picture');
  p.blob = blob;
}

let database, persisted;
function openStore() {
  return (database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('piecefinder', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('pictures');
      request.result.createObjectStore('work');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}
const answer = request =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
const finished = tx =>
  new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
  });

const allPictures = () => [
  ...(reference ? [reference.flat, reference.raw] : []),
  ...sheets.flatMap(s => [s.flat, s.raw, ...s.pieces.map(p => p.picture)])
];

function describeWork() {
  return {
    version: 1,
    shown,
    current,
    reference: reference && {
      flat: reference.flat.id,
      raw: reference.raw.id,
      corners: reference.corners,
      cut: reference.cut
    },
    sheets: sheets.map(s => ({
      flat: s.flat.id,
      raw: s.raw.id,
      name: s.name,
      corners: s.corners,
      aligned: s.aligned,
      separation: s.separation,
      detector: s.detector,
      ready: s.ready,
      matched: s.matched,
      sought: s.sought,
      pieces: s.pieces.map(({ x, y, r, b, picture, pose, auto, edited, spots }) => ({
        x,
        y,
        r,
        b,
        picture: picture.id,
        pose,
        auto,
        edited,
        spots
      }))
    }))
  };
}

async function writeWork() {
  // Encoding takes a moment, and more pictures may arrive meanwhile.
  for (let fresh; (fresh = allPictures().filter(p => !p.blob)).length;) await Promise.all(fresh.map(encode));
  const db = await openStore();
  if (example || allPictures().some(p => !p.blob)) return;
  const tx = db.transaction(['pictures', 'work'], 'readwrite'),
    store = tx.objectStore('pictures'),
    done = finished(tx),
    used = new Map(allPictures().map(p => [p.id, p.blob]));
  tx.objectStore('work').put(describeWork(), 'current');
  // Compare with what is really there: another tab may have cleaned up in between.
  store.getAllKeys().onsuccess = e => {
    const present = new Set(e.target.result);
    for (const id of present) if (!used.has(id)) store.delete(id);
    for (const [id, blob] of used) if (!present.has(id)) store.put(blob, id);
  };
  await done;
  // Ask the browser not to evict the work when the device runs low on space.
  if (!persisted) persisted = navigator.storage?.persist?.().catch(() => {}) || true;
}

// Free full-size canvases that are safely encoded and not on screen.
function trim() {
  if (reference?.raw.blob && reference.raw !== reference.flat) reference.raw.canvas = null;
  sheets.forEach((s, i) => {
    if (s.raw.blob && s.raw !== s.flat) s.raw.canvas = null;
    if (s.flat.blob && s.ready && i !== shown) s.flat.canvas = null;
  });
}

let saveTimer = 0,
  saving = null,
  saveAgain = false,
  saveFailed = false;
function save() {
  if (example) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (example) return Promise.resolve();
  saveAgain = true;
  return (saving ??= (async () => {
    while (saveAgain) {
      saveAgain = false;
      try {
        await writeWork();
        saveFailed = false;
      } catch (e) {
        console.error(e);
        if (!saveFailed) notice.textContent = 'Your work could not be saved on this device.';
        saveFailed = true;
      }
      trim();
    }
    saving = null;
  })());
}
document.addEventListener('visibilitychange', () => document.hidden && saveTimer && saveNow());

async function clearWork() {
  try {
    await saving;
    const tx = (await openStore()).transaction(['pictures', 'work'], 'readwrite'),
      done = finished(tx);
    tx.objectStore('pictures').clear();
    tx.objectStore('work').clear();
    await done;
  } catch (e) {
    console.warn('Could not clear saved work:', e);
  }
}

// Bring back the last session. False when there is none.
async function restoreWork() {
  try {
    const db = await openStore(),
      tx = db.transaction(['pictures', 'work']),
      store = tx.objectStore('pictures'),
      [work, ids, blobs] = await Promise.all([
        answer(tx.objectStore('work').get('current')),
        answer(store.getAllKeys()),
        answer(store.getAll())
      ]);
    if (work?.version !== 1 || !(work.reference || work.sheets.length)) return false;
    const found = new Map(ids.map((id, i) => [id, { id, canvas: null, blob: blobs[i], type: blobs[i].type }]));
    const get = id => {
      if (!found.has(id)) throw Error('A saved picture is missing');
      return found.get(id);
    };
    const ref = work.reference && { ...work.reference, flat: get(work.reference.flat), raw: get(work.reference.raw) };
    if (ref) await pixels(ref.flat);
    const list = await Promise.all(
      work.sheets.map(async s => {
        const next = { ...s, flat: get(s.flat), raw: get(s.raw) };
        next.pieces = await Promise.all(
          s.pieces.map(async p => {
            const picture = get(p.picture);
            return { ...p, sheet: next, picture, img: await pixels(picture) };
          })
        );
        return next;
      })
    );
    example = false;
    reference = ref;
    sheets = list;
    shown = work.shown;
    sync();
    current = clamp(work.current, -1, pieces.length - 1);
    return true;
  } catch (e) {
    console.error('Could not restore the last session:', e);
    return false;
  }
}
