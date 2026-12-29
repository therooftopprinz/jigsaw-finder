// Drawing the reference board and the photo of pieces.
// Canvas pixels per screen pixel, so labels stay readable at any photo size.
const density = c => Math.max(c.width / (c.clientWidth || 600), c.height / (c.clientHeight || 450));
// A piece's name in a pill of the given height, in the color of its set.
function label(g, x, y, p, h, faint) {
  const text = nameOf(p);
  g.save();
  g.translate(x, y);
  g.font = 'bold ' + h * 0.72 + 'px system-ui';
  const w = Math.max(h, g.measureText(text).width + h * 0.5);
  g.fillStyle = p === pieces[current] ? '#e75427' : faint ? '#66736f' : colorOf(p.sheet);
  g.strokeStyle = 'white';
  g.lineWidth = h * 0.08;
  g.beginPath();
  g.roundRect(-w / 2, -h / 2, w, h, h / 2);
  g.fill();
  g.stroke();
  g.fillStyle = 'white';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 0, h * 0.04);
  g.restore();
}
// Trace mask boundaries in piece coordinates. Cache edges between repaints.
function silhouette(piece) {
  if (piece.edges) return piece.edges;
  const { img } = piece,
    w = img.width,
    h = img.height,
    d = data(img).data,
    edges = [];
  const solid = (x, y) => x >= 0 && x < w && y >= 0 && y < h && d[4 * (y * w + x) + 3] > 127;
  let area = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (solid(x, y)) {
        area++;
        if (!solid(x, y - 1)) edges.push([x, y, x + 1, y]);
        if (!solid(x + 1, y)) edges.push([x + 1, y, x + 1, y + 1]);
        if (!solid(x, y + 1)) edges.push([x + 1, y + 1, x, y + 1]);
        if (!solid(x - 1, y)) edges.push([x, y + 1, x, y]);
      }
  piece.span = Math.sqrt(area);
  return (piece.edges = edges);
}
function adjacency() {
  const signature = pieces.map(p => p.pose);
  if (
    adjacency.last?.length === pieces.length &&
    signature.every((p, i) => p === adjacency.last[i] && pieces[i] === adjacency.items[i])
  )
    return;
  adjacency.last = signature;
  adjacency.items = pieces.slice();
  const shapes = pieces.map((p, i) => {
    p.tint = p.pose ? '#00dcff' : '#c9d1dc';
    p.near = [];
    if (!p.pose) return null;
    const edges = silhouette(p),
      { x, y, a, s } = p.pose,
      co = Math.cos(a) * s,
      si = Math.sin(a) * s;
    const at = (u, v) => ({
      x: x + co * (u - p.img.width / 2) - si * (v - p.img.height / 2),
      y: y + si * (u - p.img.width / 2) + co * (v - p.img.height / 2)
    });
    let pts = [];
    for (let k = 0, n = Math.min(197, edges.length); k < n; k++) {
      const e = edges[Math.floor((k * edges.length) / n)];
      pts.push(at(e[0], e[1]));
    }
    return { i, pts, center: at(p.img.width / 2, p.img.height / 2), side: p.span * s };
  });
  for (let a of shapes)
    if (a)
      for (let b of shapes)
        if (b && a.i < b.i) {
          const side = (a.side + b.side) / 2,
            d = dist(a.center, b.center);
          if (!side || d < side * 0.66 || d > side * 1.34 || Math.min(a.side, b.side) < side * 0.68) continue;
          // Require an extended shared boundary, not just a corner contact.
          const limit = (side * 0.085) ** 2;
          function close(u, v) {
            let n = 0;
            for (const p of u.pts) if (v.pts.some(q => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < limit)) n++;
            return n >= u.pts.length * 0.105;
          }
          if (close(a, b) && close(b, a)) {
            pieces[a.i].near.push(b.i);
            pieces[b.i].near.push(a.i);
          }
        }
  const palette = ['#76ff43', '#ff58d0', '#ffda31', '#b898ff', '#ff8138', '#37ffba', '#ff5479', '#a9baff'];
  let seen = new Set(),
    k = 0;
  pieces.forEach((p, i) => {
    if (seen.has(i) || !p.near.length) return;
    const todo = [i],
      color = palette[k++ % palette.length];
    while (todo.length) {
      let j = todo.pop();
      if (seen.has(j)) continue;
      seen.add(j);
      pieces[j].tint = color;
      todo.push(...pieces[j].near);
    }
  });
}
const paths = new WeakMap();
// dashed: leave out every other stretch, for places that are only suggested.
function outline(g, p, width, dashed) {
  g.save();
  g.lineCap = 'round';
  g.translate(p.x, p.y);
  let path = !dashed && paths.get(p.img);
  if (!path) {
    path = new Path2D();
    if (!dashed) paths.set(p.img, path);
    const edges = silhouette(p),
      stretch = p.span * 0.16;
    for (const [x, y, u, v] of edges) {
      if (dashed && (Math.floor(x / stretch) + Math.floor(y / stretch)) % 2) continue;
      path.moveTo(x, y);
      path.lineTo(u, v);
    }
  }
  g.strokeStyle = '#102126cf';
  g.lineWidth = width * 1.65;
  g.stroke(path);
  g.strokeStyle = p.tint;
  g.lineWidth = width;
  g.stroke(path);
  g.restore();
}
function drawBoard(c, z, X, Y, show) {
  adjacency();
  let ref = picture();
  c.width = ref?.width || 600;
  c.height = ref?.height || 400;
  let g = ctx(c);
  if (!ref) return;
  g.scale(z, z);
  g.translate(c.width / (2 * z) - X, c.height / (2 * z) - Y);
  g.drawImage(ref, 0, 0);
  if (!show) return;
  const unit = density(c) / z,
    h = 16 * unit;
  pieces.forEach(({ img, pose: p }, i) => {
    if (!p) return;
    // With many photos most pieces are off screen when zoomed in.
    const reach = Math.hypot(img.width, img.height) * p.s;
    if (Math.abs(p.x - X) > c.width / (2 * z) + reach || Math.abs(p.y - Y) > c.height / (2 * z) + reach) return;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.a);
    g.scale(p.s, p.s);
    let x = -img.width / 2,
      y = -img.height / 2;
    g.shadowColor = '#10272199';
    g.shadowBlur = 6;
    g.drawImage(img, x, y);
    g.shadowBlur = 0;
    g.translate(x, y);
    outline(g, { ...pieces[i], x: 0, y: 0 }, ((i === current ? 2.6 : 1.6) * unit) / p.s);
    g.restore();
  });
  const chosen = pieces[current];
  const spots = c === board ? spotsOf(chosen).filter(s => !chosen.pose || dist(s, chosen.pose) > 4) : [];
  for (const s of spots) {
    g.save();
    g.translate(s.x, s.y);
    g.rotate(s.a);
    g.scale(s.s, s.s);
    g.translate(-chosen.img.width / 2, -chosen.img.height / 2);
    outline(g, { ...chosen, x: 0, y: 0, tint: '#ffe14d' }, (2 * unit) / s.s, true);
    g.restore();
  }
  // Names go on top of every piece, the chosen one last.
  const named = pieces.filter(p => p.pose && p !== pieces[current]);
  if (pieces[current]?.pose) named.push(pieces[current]);
  for (const p of named) label(g, p.pose.x, p.pose.y, p, h);
}
function paint() {
  paintBoard();
  paintTray();
}
function paintBoard() {
  const { Z, cx, cy } = boardView;
  drawBoard(board, Z, cx, cy, overlay.checked);
}
let painted = null;
function paintTray() {
  const s = sheet(),
    c = s?.flat.canvas;
  if (s && !c)
    pixels(s.flat)
      .then(paintTray)
      .catch(e => console.error(e));
  tray.width = c?.width || 400;
  tray.height = c?.height || 400;
  // Another photo starts fully in view.
  if (painted !== c) {
    painted = c;
    trayView.fit();
  }
  if (!c) return;
  const g = ctx(tray),
    { Z, cx, cy } = trayView,
    unit = density(tray) / Z,
    h = 18 * unit;
  g.scale(Z, Z);
  g.translate(c.width / (2 * Z) - cx, c.height / (2 * Z) - cy);
  g.drawImage(c, 0, 0);
  pieces.forEach((p, i) => {
    if (p.sheet !== s) return;
    const { x, y, img, pose } = p;
    outline(g, p, (i === current ? 3 : pose ? 2 : 1.4) * unit);
    label(g, clamp(x + img.width / 2, h, c.width - h), clamp(y + img.height / 2, h, c.height - h), p, h, !pose);
  });
  if (rect) {
    g.strokeStyle = '#ed6030';
    g.lineWidth = 2 * unit;
    g.strokeRect(...rect);
  }
}
function saveMap() {
  let c = canvas(1, 1),
    im = picture();
  if (!im) return;
  drawBoard(c, 1, im.width / 2, im.height / 2, true);
  let a = document.createElement('a');
  a.download = 'piece-map.png';
  a.href = c.toDataURL();
  a.click();
}
