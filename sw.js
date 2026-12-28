// Keeps a copy of the app so it opens without a network connection.
// Network first (so changes show up), falling back to the saved copy.
const CACHE = 'turtle-v14';
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png',
  'src/app.js', 'src/logo.js', 'src/geometry.js', 'src/export.js',
  'src/blocks.js', 'src/cards.js', 'src/icons.js', 'src/instruments.js', 'src/turtle.js', 'src/engine.js', 'src/editor.js', 'src/projects.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Always ask the server whether a file has changed (rather than trusting the
  // browser's own cache), so a new version never mixes old and new files.
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
