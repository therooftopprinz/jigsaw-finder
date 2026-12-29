// The photos of loose pieces: adding, showing and removing them.
async function addPhotos(files) {
  let bad = 0,
    how = '';
  notice.textContent = '';
  for (const [i, blob] of files.entries()) {
    statusText(files.length > 1 ? 'Reading photo ' + (i + 1) + ' of ' + files.length + '…' : 'Finding pieces…');
    try {
      const c = await readPhoto(blob),
        view = await Engine.run('prepare', { im: data(c), separation: separation() });
      addSheet(toCanvas(view.image), keep(c), view.quad);
      if (view.how !== 'none') how = view.how;
    } catch (e) {
      console.error(e);
      bad++;
    }
  }
  if (bad) {
    refresh();
    notice.textContent =
      'Could not read ' + (files.length > 1 ? bad + ' of the photos' : 'photo') + '. Try JPEG or PNG.';
  } else if (how)
    notice.textContent =
      (how === 'mat' ? 'Straightened to the mat.' : 'Perspective corrected from the size of the pieces.') +
      ' Use Transform to adjust.';
}
function addSheet(flat, raw, q) {
  clearSample();
  const s = { name: freeName(), flat: keep(flat), raw, corners: q, separation: separation(), pieces: [] };
  sheets.push(s);
  shown = sheets.length - 1;
  segment(s);
}
function removeSheet(s) {
  const n = s.pieces.length;
  if (!confirm('Remove set ' + s.name + (n ? ' and its ' + n + (n > 1 ? ' pieces' : ' piece') : '') + '?')) return;
  const i = sheets.indexOf(s);
  if (i < 0) return;
  sheets.splice(i, 1);
  if (i < shown) shown--;
  moving = boxing = false;
  notice.textContent = '';
  refresh();
}
function showSheet(i) {
  shown = i;
  moving = boxing = false;
  if (pieces[current]?.sheet !== sheets[i]) current = -1;
  refresh();
}
const tally = s => (s.ready ? s.pieces.filter(p => p.pose).length + '/' + s.pieces.length : '…');
// Only the numbers: replacing the buttons while matching could swallow a tap.
function countSheets() {
  [...sheetList.children].forEach((item, i) => {
    if (sheets[i]) item.firstChild.lastChild.data = tally(sheets[i]);
  });
}
function listSheets() {
  sheetList.replaceChildren(
    ...sheets.map((s, i) => {
      const item = document.createElement('div'),
        open = document.createElement('button'),
        name = document.createElement('b');
      item.className = 'sheet' + (i === shown ? ' active' : '');
      item.style.setProperty('--set', colorOf(s));
      name.textContent = s.name;
      open.append(name, tally(s));
      open.setAttribute('aria-label', 'Show set ' + s.name);
      open.onclick = () => showSheet(i);
      item.append(open);
      if (i === shown) {
        const remove = document.createElement('button');
        remove.className = 'remove';
        remove.textContent = '×';
        remove.setAttribute('aria-label', 'Remove set ' + s.name);
        remove.onclick = () => removeSheet(s);
        item.append(remove);
      }
      return item;
    })
  );
  if (listSheets.shown !== sheet()) sheetList.children[shown]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  listSheets.shown = sheet();
}
