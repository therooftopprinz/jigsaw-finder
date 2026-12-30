// Loading photos, automatic straightening and the manual corner editor.
function pick(i) {
  file.multiple = !!i;
  choosePhoto(file, i);
}
// Opens the phone's own camera app.
function takePhoto() {
  choosePhoto(camera, 1);
  sessionStorage.setItem('photographing', '1');
  saveNow();
}
camera.addEventListener('cancel', () => sessionStorage.removeItem('photographing'));
// Android may close this page to free memory while the camera app is open. The photo cannot be
// recovered then, but at least say what happened.
function explainLostPhoto() {
  if (!sessionStorage.getItem('photographing')) return;
  sessionStorage.removeItem('photographing');
  notice.textContent =
    'Android closed this page while the camera was open, so the new photo did not arrive. Take it with your camera app first, then use Import.';
}
function choosePhoto(input, i) {
  input.value = '';
  input.onchange = () => {
    const files = [...input.files];
    if (files.length) (i ? addPhotos : loadReference)(files);
    sessionStorage.removeItem('photographing');
  };
  input.click();
}
async function decode(blob) {
  try {
    return await createImageBitmap(blob);
  } catch {
    // Some phones refuse very large photos here but still decode them as an image element.
    const im = new Image();
    im.src = URL.createObjectURL(blob);
    try {
      await im.decode();
      return im;
    } finally {
      URL.revokeObjectURL(im.src);
    }
  }
}
async function readPhoto(blob) {
  const im = await decode(blob),
    s = Math.min(1, 2400 / Math.max(im.width, im.height)),
    c = canvas(Math.round(im.width * s), Math.round(im.height * s));
  ctx(c).drawImage(im, 0, 0, c.width, c.height);
  im.close?.();
  return c;
}
async function loadReference([blob]) {
  const id = ++task;
  notice.textContent = '';
  statusText('Finding the picture…');
  try {
    const c = await readPhoto(blob);
    if (id !== task) return;
    const q = await Engine.run('corners', { im: data(c), support: 0.4 });
    if (id !== task) return;
    // Most puzzles are landscape and get photographed sideways to fill a phone held upright.
    if (q && Vision.aspect(c, q) < 1) q.push(q.shift());
    const flat = q && (await Engine.run('rectify', { im: data(c), quad: q }));
    if (id !== task) return;
    if (!flat) {
      refresh();
      edit(0, keep(c));
      return;
    }
    useReference(toCanvas(flat), keep(c), q);
    notice.textContent = 'Picture cropped and straightened. Use Transform to rotate or adjust.';
  } catch (e) {
    console.error(e);
    refresh();
    notice.textContent = 'Could not read photo. Try JPEG or PNG.';
  }
}
function clearSample() {
  if (!example) return;
  example = false;
  reference = null;
  sheets = [];
  pieces = [];
  current = -1;
  moving = boxing = false;
  boardView.fit();
}
// Whenever there is a reference and a photo of pieces, matching starts by itself.
function useReference(flat, raw, q) {
  clearSample();
  reference = { flat: keep(flat), raw, corners: q };
  // Placements belong to the picture they were made on.
  for (const p of pieces) Object.assign(p, { pose: null, auto: null, spots: null, edited: false });
  moving = false;
  boardView.fit();
  refresh();
  run();
}
// i: 0 for the reference, 1 for the photo on show. raw: a new reference that needs corners.
async function edit(i, raw) {
  target = i ? sheet() : reference;
  if (!raw && !target) return pick(i);
  side = i;
  source = raw || target.raw;
  try {
    src = await pixels(source);
  } catch (e) {
    console.error(e);
    notice.textContent = 'Could not open this photo.';
    return;
  }
  heading.textContent = i ? 'Straighten loose pieces' : 'Straighten reference';
  ratio.value = '';
  hint.textContent = '';
  dialog.showModal();
  if (raw) autoCorners();
  else {
    quad = structuredClone(target.corners);
    showQuad();
  }
}
function full() {
  quad = frame(src);
  hint.textContent = 'Full camera frame';
  showQuad();
}
function turn() {
  quad = Vision.orderedCorners(quad) || quad;
  quad.unshift(quad.pop());
  if (+ratio.value) ratio.value = 1 / ratio.value;
  showQuad();
}
function showQuad() {
  let w = src.width,
    h = src.height,
    m = Math.ceil(Math.max(w, h) * 0.055);
  warp.width = w + 2 * m;
  warp.height = h + 2 * m;
  warp.pad = m;
  let g = ctx(warp);
  g.translate(m, m);
  g.drawImage(src, 0, 0);
  g.beginPath();
  quad.forEach(p => g.lineTo(p.x, p.y));
  g.closePath();
  g.strokeStyle = '#03efc0';
  g.lineWidth = m * 0.1;
  g.stroke();
  g.rect(0, 0, w, h);
  g.fillStyle = '#12283588';
  g.fill('evenodd');
  quad.forEach((p, i) => {
    g.beginPath();
    g.arc(p.x, p.y, m * 0.43, 0, 2 * pi);
    g.fillStyle = 'white';
    g.fill();
    g.stroke();
    g.fillStyle = '#103832';
    g.font = 'bold ' + m * 0.5 + 'px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(i + 1, p.x, p.y);
  });
}
function point(c, e) {
  let r = c.getBoundingClientRect(),
    s = Math.min(r.width / c.width, r.height / c.height);
  return {
    x: (e.clientX - r.left - r.width / 2) / s + c.width / 2 - (c.pad || 0),
    y: (e.clientY - r.top - r.height / 2) / s + c.height / 2 - (c.pad || 0)
  };
}
warp.onpointerdown = e => {
  warp.setPointerCapture(e.pointerId);
  let p = point(warp, e);
  drag = quad.slice().sort((a, b) => dist(a, p) - dist(b, p))[0];
};
warp.onpointermove = e => {
  if (!drag) return;
  let p = point(warp, e);
  drag.x = clamp(p.x, 0, src.width);
  drag.y = clamp(p.y, 0, src.height);
  showQuad();
};
warp.onlostpointercapture = () => (drag = null);
function autoCorners() {
  const found = Vision.corners(data(src));
  if (!found) {
    full();
    hint.textContent = 'No clear rectangle found. Set corners manually.';
    return;
  }
  quad = found;
  hint.textContent = 'Check the automatic corners before applying.';
  showQuad();
}
async function apply() {
  const sorted = Vision.orderedCorners(quad);
  if (!sorted) {
    hint.textContent = 'Move the handles apart to form four distinct corners.';
    return;
  }
  quad = sorted;
  showQuad();
  if (!ratio.checkValidity()) {
    hint.textContent = 'Leave Width / height blank for Auto or enter a number from 0.1 to 10.';
    return;
  }
  const id = ++task,
    i = side,
    s = target,
    raw = source,
    q = structuredClone(quad);
  try {
    const flat = await Engine.run('rectify', { im: data(src), quad: q, ratio: +ratio.value });
    if (id !== task) return;
    if (!flat) {
      hint.textContent = 'Selection too small';
      return;
    }
    dialog.close();
    notice.textContent = '';
    const c = toCanvas(flat);
    if (!i) useReference(c, raw, q);
    else if (sheets.includes(s)) {
      Object.assign(s, { flat: keep(c), corners: q, aligned: true });
      segment(s);
    }
  } catch (e) {
    console.error(e);
    hint.textContent = 'Could not process image. Try a smaller crop.';
  }
}
