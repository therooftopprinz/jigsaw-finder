// Original sample artwork and puzzle cutouts.
function demo() {
  task++;
  $('notice').textContent = '';
  let c = canvas(1200, 800),
    g = ctx(c),
    seed = 23,
    rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function poly(col, ...p) {
    g.fillStyle = col;
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.closePath();
    g.fill();
  }
  function block(col, ...p) {
    g.fillStyle = col;
    g.fillRect(...p);
  }
  function dot(col, x, y, r) {
    g.fillStyle = col;
    g.beginPath();
    g.arc(x, y, r, 0, 2 * pi);
    g.fill();
  }
  block('#a8d9df', 0, 0, 1200, 800);
  dot('#ffedb3', 852, 135, 87);
  for (let i = 0; i < 65; i++) block('#fff8db85', rand() * 1200, rand() * 235, rand() * 160, rand() * 6);
  for (let k = 0; k < 3; k++)
    for (let x = 0; x < 1200; x += 2) {
      let y = 210 + 45 * k + 43 * Math.sin(x * 0.009 + k) + 22 * Math.sin(x * 0.019 + k) + rand() * 7;
      block(['#7eb2b7', '#518f98', '#2a767c'][k], x, y, 3, 460 - y);
    }
  block('#118ba1', 0, 402, 1200, 400);
  for (let i = 0; i < 3000; i++)
    block(
      ['#044f733f', '#8ee5df88', '#f4ffdca8'][i % 3],
      rand() * 1200,
      405 + rand() * 395,
      3 + rand() * 43,
      1 + rand() * 4
    );
  poly('#205751', 0, 106, 250, 220, 450, 284, 654, 431, 770, 594, 0, 800);
  for (let i = 0; i < 460; i++) {
    let x = rand() * 650,
      y = 140 + x * 0.49 + rand() * 245;
    dot(['#1a5444', '#648239', '#99a047', '#326947'][i % 4], x, y, 5 + rand() * 32);
  }
  function house(x, y, w, h) {
    let col = ['#ffe3a5', '#f7b67c', '#f9efd1', '#ee906c', '#fcd26c'][Math.floor(rand() * 5)],
      roof = rand() * 18 + 12;
    block(col, x, y, w, h);
    block('#bd633e66', x + w * 0.73, y, w * 0.27, h);
    poly('#ae4227', x - 5, y, x + w * 0.21, y - roof, x + w * 0.85, y - roof, x + w + 5, y);
    poly('#ee6733', x - 4, y - 3, x + w * 0.21, y - roof, x + w * 0.65, y - roof, x + w * 0.78, y - 3);
    for (let i = 9; i < w - 10; i += 21)
      for (let j = 12; j < h - 12; j += 28) {
        block('#234649', x + i, y + j, 10, 16);
        block('#fff2c8', x + i - 2, y + j + 16, 14, 3);
        if (rand() < 0.6) block('#488481', x + i - 5, y + j, 4, 16);
      }
  }
  for (let k = 0; k < 5; k++)
    for (let x = -30; x < 365 + k * 66; x += 62 + rand() * 40)
      house(x, 172 + k * 73 + x * 0.24 - rand() * 43, 65 + rand() * 45, 85 + rand() * 65);
  for (let i = 0; i < 160; i++) {
    let x = rand() * 730,
      y = 725 - x * 0.14 + rand() * 103;
    dot(['#193e3b', '#287058', '#9aa834', '#f09137'][i % 4], x, y, rand() * 34);
  }
  for (let x of [65, 147, 383, 533]) {
    let y = 700 - x * 0.13;
    poly('#143d35', x - 21, y, x - 15, y - 140, x, y - 252, x + 19, y - 116, x + 23, y);
    for (let i = 0; i < 80; i++) dot('#205441', x + rand() * 28 - 14, y - rand() * 194, rand() * 9);
  }
  for (let [x, y, s] of [
    [860, 582, 1],
    [1067, 706, 0.77],
    [1120, 470, 0.36],
    [775, 460, 0.32]
  ]) {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    block('#423728', 0, -150, 4, 150);
    poly('#fff3cf', -5, -145, -5, -20, -87, -20);
    poly('#ffaf54', 10, -121, 63, -24, 10, -24);
    poly('#982f1e', -96, -13, 79, -13, 53, 8, -76, 8);
    block('#fff3cf', -91, -13, 168, 6);
    g.restore();
  }
  for (let i = 0; i < 30000; i++) block('#fff2cb25', rand() * 1200, rand() * 800, rand() * 4, rand() * 4);
  let t = canvas(820, 800),
    a = ctx(t);
  a.fillStyle = '#e6ebe7';
  a.fillRect(0, 0, 820, 800);
  [
    [218, 267, 0.48],
    [868, 511, -0.72],
    [469, 401, 1.61],
    [157, 537, -1.14],
    [1031, 646, 0.25],
    [593, 545, 2.8]
  ].forEach(([x, y, r], i) => {
    a.save();
    a.translate(i % 2 ? 605 : 210, 144 + Math.floor(i / 2) * 254);
    a.rotate(r);
    a.scale(1.03, 1.03);
    a.beginPath();
    a.moveTo(-84, -84);
    for (let j = 0; j < 4; j++) {
      let h = (i + j) % 3 ? 1 : -1;
      a.lineTo(-17, -84);
      a.bezierCurveTo(-5, -84, -44, -84 - 41 * h, 0, -84 - 41 * h);
      a.bezierCurveTo(44, -84 - 41 * h, 5, -84, 17, -84);
      a.lineTo(84, -84);
      a.rotate(pi / 2);
    }
    a.closePath();
    a.clip();
    a.drawImage(c, -x, -y);
    a.restore();
  });
  example = true;
  const art = keep(c),
    loose = keep(t);
  reference = { flat: art, raw: art, corners: frame(c) };
  sheets = [{ name: 'A', flat: loose, raw: loose, corners: frame(t), separation: 29, pieces: [] }];
  shown = 0;
  current = -1;
  overlay.checked = true;
  boardView.fit();
  segment(sheets[0]);
}
async function trySample() {
  if (!example) {
    if (!confirm('Replace your reference, photos and placements with the sample?')) return;
    example = true;
    await clearWork();
  }
  demo();
}
