// Offline use and updates. A deploy installs a new service worker with its own cache; this session
// keeps the build it started with until the person accepts the reload.
(() => {
  if (
    !('serviceWorker' in navigator) ||
    !window.isSecureContext ||
    location.protocol === 'file:' ||
    window.top !== window.self
  )
    return;
  const sw = navigator.serviceWorker;
  const watched = new WeakSet();
  let registration;
  let accepted = false;
  let checking = false;

  function offer() {
    if (!registration?.waiting || !sw.controller || accepted || document.getElementById('update')) return;
    const bar = document.createElement('div');
    bar.id = 'update';
    bar.setAttribute('role', 'status');
    const button = (text, onclick, cls = '') =>
      Object.assign(document.createElement('button'), { textContent: text, onclick, className: cls });
    bar.append(
      'A new version is available.',
      button(
        'Reload',
        async () => {
          await window.saveNow?.();
          accepted = true;
          if (registration.waiting) registration.waiting.postMessage({ type: 'skip-waiting' });
          else location.reload();
        },
        'primary'
      ),
      button('Later', () => bar.remove())
    );
    document.body.append(bar);
  }

  function observe() {
    const worker = registration.installing;
    if (worker && !watched.has(worker)) {
      watched.add(worker);
      worker.addEventListener('statechange', () => worker.state === 'installed' && offer());
    }
    offer();
  }

  async function check() {
    if (checking || accepted || document.hidden || !navigator.onLine) return;
    checking = true;
    try {
      if (!registration) {
        registration = await sw.register('sw.js', { updateViaCache: 'none' });
        registration.addEventListener('updatefound', observe);
      } else if (!registration.installing && !registration.waiting) await registration.update();
      observe();
    } catch {
      // Offline or blocked. The next focus tries again.
    } finally {
      checking = false;
    }
  }

  sw.addEventListener('controllerchange', () => accepted && location.reload());
  window.addEventListener('load', check);
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  document.addEventListener('visibilitychange', check);
  setInterval(check, 60000);
})();
