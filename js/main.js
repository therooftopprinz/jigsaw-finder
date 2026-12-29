// Start with the last session, or the sample when there is none.
let started = false;
(async () => {
  if (await restoreWork()) {
    boardView.fit();
    refresh();
    // Finish whatever closing the app interrupted, and look again at sets from an older version, unless
    // that would lose placements made by hand.
    for (const s of sheets)
      if (!s.ready || (s.detector !== DETECTOR && !s.pieces.some(p => p.edited))) segment(s);
      else if (!s.matched) matchSheet(s);
    seek();
  } else demo();
  started = true;
  explainLostPhoto();
  await Engine.ready;
  engine.textContent = Engine.describe();
})();

window.addEventListener('resize', paint);
