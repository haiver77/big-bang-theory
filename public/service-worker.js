const SHELL_CACHE = 'scene-reader-shell-v15';
const CONTENT_CACHE = 'scene-reader-content-v2';
const APP_BASE = self.registration.scope;
const CONTENT_BASE = new URL('content/', APP_BASE);
const SHELL_FILES = [
  APP_BASE,
  new URL('index.html', APP_BASE).href,
  new URL('manifest.webmanifest', APP_BASE).href,
  new URL('icon.svg', APP_BASE).href,
  new URL('content/manifest.json', APP_BASE).href
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => ![SHELL_CACHE, CONTENT_CACHE].includes(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const message = event.data || {};
  const messageUrl = typeof message.url === 'string' ? new URL(message.url, APP_BASE) : null;
  const isSeasonPackage = messageUrl?.origin === self.location.origin &&
    messageUrl.pathname.startsWith(CONTENT_BASE.pathname) &&
    /^season-\d{2}\.json$/.test(messageUrl.pathname.slice(CONTENT_BASE.pathname.length));
  if (message.type === 'CACHE_SEASON' && isSeasonPackage) {
    event.waitUntil(
      caches.open(CONTENT_CACHE).then((cache) => cache.add(messageUrl.href))
        .then(() => event.source?.postMessage({ type: 'SEASON_CACHED', url: messageUrl.href }))
        .catch(() => event.source?.postMessage({ type: 'SEASON_CACHE_FAILED', url: messageUrl.href }))
    );
  }
  if (message.type === 'REMOVE_SEASON' && typeof message.url === 'string') {
    event.waitUntil(caches.open(CONTENT_CACHE).then((cache) => cache.delete(new URL(message.url, APP_BASE).href)));
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.origin === CONTENT_BASE.origin &&
      url.pathname.startsWith(CONTENT_BASE.pathname) &&
      /^season-\d{2}\.json$/.test(url.pathname.slice(CONTENT_BASE.pathname.length))) {
    event.respondWith(caches.open(CONTENT_CACHE).then(async (cache) => {
      const cached = await cache.match(event.request);
      try {
        return await fetch(event.request);
      } catch (error) {
        if (cached) return cached;
        throw error;
      }
    }));
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request)
      .catch(() => caches.match(new URL('index.html', APP_BASE).href)))
  );
});
