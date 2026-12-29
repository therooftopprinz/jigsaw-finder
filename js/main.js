// Start with the last session, or the sample when there is none.
let started = false;
(async () => {
  if (await restoreWork()) {
    boardView.fit();
    refresh();
    // Finish whatever closing the app interrupted.
    for (const s of sheets)
      if (!s.ready) segment(s);
      else if (!s.matched) matchSheet(s);
  } else demo();
  started = true;
  explainLostPhoto();
  await Engine.ready;
  engine.textContent = Engine.describe();
})();

window.addEventListener('resize', paint);
