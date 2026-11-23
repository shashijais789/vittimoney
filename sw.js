// sw.js — Service worker for VittiMoney PWA
//
// HTML, JS and CSS are network-first so a deploy is picked up on the next load
// (a cache-first JS handler previously served stale modules after updates).
// Images/fonts are cache-first since they change rarely. Everything falls back
// to the cache when offline.

const CACHE_NAME = 'vittimoney-v15';
const PRECACHE = [
  './',
  './index.html',
  './dashboard/index.html',
  './login/index.html',
  './assets/css/base.css',
  './assets/css/app.css',
  './assets/css/calculator.css',
  './assets/js/theme.js',
  './assets/js/currency.js',
  './assets/js/store.js?v=15',
  './assets/js/crypto.js',
  './assets/js/auth.js?v=15',
  './assets/js/analytics.js?v=15',
  './assets/js/data-provider.js?v=15',
  './assets/js/finance.js?v=15',
  './assets/js/plan.js?v=15',
  './assets/js/app.js?v=15',
  './assets/js/dashboard-plan.js?v=15',
  './assets/js/calculator-runs.js?v=15',
  './assets/icon.svg',
  './manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => {}))))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function isFreshFirst(request, url) {
  if (request.mode === 'navigate') return true;
  return /\.(?:html|css|js|webmanifest)$/.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  if (isFreshFirst(event.request, url)) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(event.request, { ignoreSearch: true })
            .then((hit) => hit || caches.match('./index.html'))
        )
    );
    return;
  }

  // Cache-first for images, fonts and anything else static.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, clone)).catch(() => {});
        }
        return res;
      });
    })
  );
});
