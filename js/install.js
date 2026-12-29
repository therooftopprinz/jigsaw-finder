// Install button, icons and web app manifest.
(() => {
  const hosted =
    location.protocol === 'https:' ||
    (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && location.protocol === 'http:');
  const mode = matchMedia('(display-mode: standalone)');
  let promptEvent,
    installed = false;
  function update() {
    const btn = document.getElementById('installApp');
    if (!btn) return;
    btn.hidden = installed || mode.matches || !!navigator.standalone;
    if (promptEvent && document.getElementById('installHelp').open)
      document.getElementById('installNow').hidden = false;
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    promptEvent = e;
    update();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    promptEvent = null;
    document.getElementById('installHelp')?.close();
    update();
  });
  mode.addEventListener?.('change', update);
  function icon(n) {
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d');
    g.scale(n / 40, n / 40);
    g.fillStyle = '#10695c';
    g.fillRect(0, 0, 40, 40);
    g.fillStyle = '#fff';
    g.fill(new Path2D('M8 14H16a5 5 0 1 1 8 0H31V21a5 5 0 1 0 0 8V32H8V25a5 5 0 1 0 0-8Z'));
    return { src: c.toDataURL(), sizes: n + 'x' + n, type: 'image/png', purpose: 'any' };
  }
  function link(rel, href) {
    let l = document.createElement('link');
    l.rel = rel;
    l.href = href;
    document.head.append(l);
  }
  const icons = [icon(192), icon(512)];
  link('icon', icons[0].src);
  link('apple-touch-icon', icon(180).src);
  if (hosted) {
    const start = new URL(location.pathname, location.origin);
    const manifest = {
      name: 'Piecefinder',
      short_name: 'Piecefinder',
      description: 'Photograph loose jigsaw pieces and see where they go.',
      id: start.href,
      start_url: start.href,
      scope: new URL('.', start).href,
      display: 'standalone',
      background_color: '#f5f5ef',
      theme_color: '#10695c',
      icons
    };
    link('manifest', 'data:application/manifest+json;charset=utf-8,' + encodeURIComponent(JSON.stringify(manifest)));
  }
  window.addEventListener('DOMContentLoaded', () => {
    const help = document.getElementById('installHelp'),
      now = document.getElementById('installNow');
    document.getElementById('localInstall').hidden = hosted;
    document.getElementById('browserInstall').hidden = !hosted;
    async function install() {
      if (help.open) help.close();
      if (promptEvent) {
        const p = promptEvent;
        promptEvent = null;
        now.hidden = true;
        try {
          await p.prompt();
          const answer = await p.userChoice;
          if (answer.outcome === 'accepted') {
            installed = true;
            update();
          }
          return;
        } catch {}
      }
      help.showModal();
    }
    document.getElementById('installApp').onclick = now.onclick = install;
    update();
  });
})();
