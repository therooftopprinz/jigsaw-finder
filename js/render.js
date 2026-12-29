// Drawing the reference board and the photo of pieces.
function label(g, x, y, n, r) {
  g.save();
  g.translate(x, y);
  g.fillStyle = n === current ? '#e75427' : '#105e55';
  g.strokeStyle = 'white';
  g.lineWidth = r * 0.12;
  g.beginPath();
  g.arc(0, 0, r, 0, pi * 2);
  g.fill();
  g.stroke();
  g.fillStyle = 'white';
  g.font = 'bold ' + r + 'px system-ui';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(n + 1, 0, 0);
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
function outline(g, p, width) {
  g.save();
  g.beginPath();
  g.lineCap = 'round';
  g.translate(p.x, p.y);
  for (const [x, y, u, v] of silhouette(p)) {
    g.moveTo(x, y);
    g.lineTo(u, v);
  }
  g.strokeStyle = '#102126cf';
  g.lineWidth = width * 1.65;
  g.stroke();
  g.strokeStyle = p.tint;
  g.lineWidth = width;
  g.stroke();
  g.restore();
}
function drawBoard(c, z, X, Y, show) {
  adjacency();
  let ref = photos[0];
  c.width = ref?.width || 600;
  c.height = ref?.height || 400;
  let g = ctx(c);
  if (!ref) return;
  g.scale(z, z);
  g.translate(c.width / (2 * z) - X, c.height / (2 * z) - Y);
  g.drawImage(ref, 0, 0);
  if (!show) return;
  let r = (Math.max(c.width, c.height) * 0.021) / z;
  pieces.forEach(({ img, pose: p }, i) => {
    if (!p) return;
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
    outline(g, { ...pieces[i], x: 0, y: 0 }, (r * 0.18) / p.s);
    g.restore();
    label(g, p.x, p.y, i, r);
  });
}
function paint() {
  drawBoard(board, Z, cx, cy, overlay.checked);
  let c = photos[1];
  tray.width = c?.width || 400;
  tray.height = c?.height || 400;
  if (!c) return;
  let g = ctx(tray);
  g.drawImage(c, 0, 0);
  let r = Math.max(c.width, c.height) * 0.031;
  pieces.forEach(({ x, y, img }, i) => {
    outline(g, pieces[i], r * (pieces[i].pose ? 0.17 : 0.1));
    if (i === current) {
      g.strokeStyle = '#ec612d';
      g.lineWidth = r * 0.11;
      g.strokeRect(x - 4, y - 4, img.width + 8, img.height + 8);
    }
    label(g, clamp(x, r, c.width - r), clamp(y, r, c.height - r), i, r);
  });
  if (rect) {
    g.strokeStyle = '#ed6030';
    g.lineWidth = 3;
    g.strokeRect(...rect);
  }
}
// Show the reference at a magnification, centered on a point as far as its edges allow.
function view(scale, x, y) {
  const { width: w, height: h } = photos[0] || board;
  Z = clamp(scale, 1, 16);
  cx = clamp(x, w / (2 * Z), w - w / (2 * Z));
  cy = clamp(y, h / (2 * Z), h - h / (2 * Z));
  percent.textContent = Math.round(Z * 100) + '%';
  if (view.queued) return;
  view.queued = true;
  requestAnimationFrame(() => {
    view.queued = false;
    drawBoard(board, Z, cx, cy, overlay.checked);
  });
}
function zoom(dir) {
  view(dir ? Z * 2 ** dir : 1, cx || 0, cy || 0);
}
function saveMap() {
  let c = canvas(1, 1),
    im = photos[0];
  if (!im) return;
  drawBoard(c, 1, im.width / 2, im.height / 2, true);
  let a = document.createElement('a');
  a.download = 'piece-map.png';
  a.href = c.toDataURL();
  a.click();
}
