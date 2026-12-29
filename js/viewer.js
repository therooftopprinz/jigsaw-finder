// Pan and zoom for a canvas showing a picture at its own size: pinch, double tap or scroll to zoom,
// drag to pan, tap to choose. When grab.active() says so, one finger drives grab.move instead and
// two fingers still zoom.
//   size()    the picture's width and height, or nothing while there is no picture
//   draw()    repaint the canvas
//   tap(at)   a tap, in picture coordinates
//   grab      {active(), start(at), move(at), end(), cancel()}
function viewer(canvas, { size, draw, tap, grab, button }) {
  const v = { Z: 1, cx: 0, cy: 0, show, fit: () => show(1, 0, 0), toPicture };
  let queued = false;

  // Magnify and center on a point, as far as the edges allow.
  function show(scale, x, y) {
    const { width: w, height: h } = size() || canvas;
    v.Z = clamp(scale, 1, 16);
    v.cx = clamp(x, w / (2 * v.Z), w - w / (2 * v.Z));
    v.cy = clamp(y, h / (2 * v.Z), h - h / (2 * v.Z));
    button.hidden = v.Z === 1;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      draw();
    });
  }
  function toPicture(p) {
    return { x: v.cx + (p.x - canvas.width / 2) / v.Z, y: v.cy + (p.y - canvas.height / 2) / v.Z };
  }
  // Zoom so that picture point `at` stays under canvas point `p`.
  function zoomAt(scale, at, p) {
    const z = clamp(scale, 1, 16);
    show(z, at.x - (p.x - canvas.width / 2) / z, at.y - (p.y - canvas.height / 2) / z);
  }

  const fingers = new Map();
  let gesture = null,
    press = null, // the first finger, until a second one joins
    lastTap = null;
  function startGesture() {
    const [a, b] = [...fingers.values()];
    if (!a) return (gesture = null);
    const p = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
    gesture = { at: toPicture(p), spread: b ? Math.max(1, dist(a, b)) : 0, Z: v.Z };
  }
  canvas.onpointerdown = e => {
    if (!size() || fingers.size > 1) return;
    canvas.setPointerCapture(e.pointerId);
    const p = point(canvas, e);
    fingers.set(e.pointerId, p);
    if (fingers.size === 1) {
      press = { x: e.clientX, y: e.clientY, grabbed: grab.active() };
      if (press.grabbed) grab.start(toPicture(p));
    } else {
      // The first finger was the start of a pinch.
      if (press?.grabbed) grab.cancel();
      press = null;
    }
    startGesture();
  };
  canvas.onpointermove = e => {
    if (!fingers.has(e.pointerId)) return;
    const p = point(canvas, e);
    fingers.set(e.pointerId, p);
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) press.moved = true;
    if (gesture.spread) {
      const [a, b] = [...fingers.values()];
      zoomAt((gesture.Z * dist(a, b)) / gesture.spread, gesture.at, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    } else if (press?.grabbed) {
      if (grab.active()) grab.move(toPicture(p));
    } else if (v.Z > 1 && (!press || press.moved)) zoomAt(v.Z, gesture.at, p);
  };
  canvas.onpointerup = e => {
    const p = fingers.get(e.pointerId);
    if (!p || !press || press.moved || press.grabbed) return;
    const at = toPicture(p);
    if (lastTap && e.timeStamp - lastTap.time < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
      lastTap = null;
      if (v.Z > 1) v.fit();
      else zoomAt(4, at, p);
      return;
    }
    lastTap = { time: e.timeStamp, x: e.clientX, y: e.clientY };
    tap(at);
  };
  canvas.onlostpointercapture = e => {
    fingers.delete(e.pointerId);
    if (!fingers.size) {
      if (press?.grabbed && grab.active()) grab.end();
      press = null;
    }
    startGesture();
  };
  canvas.addEventListener(
    'wheel',
    e => {
      if (!size()) return;
      e.preventDefault();
      const p = point(canvas, e);
      zoomAt(v.Z * 2 ** (-e.deltaY * (e.deltaMode ? 0.05 : 0.002)), toPicture(p), p);
    },
    { passive: false }
  );
  return v;
}
