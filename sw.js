// Serves one complete build from its own cache, so files of two versions never mix.
// BUILD is replaced with a content hash at deploy (scripts/build.mjs), which is what makes the
// browser notice a new version. js/update.js offers the reload.
const CACHE = 'piecefinder-BUILD';
const SHELL = [
  './',
  'css/app.css',
  'js/install.js',
  'js/update.js',
  'js/vision/sift.js',
  'js/vision/locate.js',
  'js/vision/closer.js',
  'js/vision/grid.js',
  'js/vision/segment.js',
  'js/vision/plane.js',
  'js/vision/ops.js',
  'js/worker.js',
  'js/pool.js',
  'js/gpu.js',
  'js/engine.js',
  'js/state.js',
  'js/store.js',
  'js/editor.js',
  'js/sheets.js',
  'js/matching.js',
  'js/viewer.js',
  'js/render.js',
  'js/pieces.js',
  'js/sample.js',
  'js/main.js'
];
const urls = new Set(SHELL.map(p => new URL(p, self.registration.scope).href));

self.addEventListener('install', e => {
  // All or nothing: a partly cached build must not replace a working one.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(p => new Request(p, { cache: 'reload' })))));
});
self.addEventListener('message', e => {
  if (e.data?.type === 'skip-waiting') e.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(keys.filter(k => k.startsWith('piecefinder-') && k !== CACHE).map(k => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  url.search = url.hash = '';
  if (url.pathname.endsWith('/index.html')) url.pathname = url.pathname.slice(0, -10);
  if (e.request.method !== 'GET' || !urls.has(url.href)) return;
  e.respondWith(
    caches
      .open(CACHE)
      .then(c => c.match(url.href))
      .then(hit => hit || fetch(e.request))
  );
});
