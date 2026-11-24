// sw.js — Service worker for VittiMoney PWA
//
// HTML, JS and CSS are network-first so a deploy is picked up on the next load
// (a cache-first JS handler previously served stale modules after updates).
// Images/fonts are cache-first since they change rarely. Everything falls back
// to the cache when offline.

const CACHE_NAME = 'vittimoney-v32';
const PRECACHE = [
  // The version query keeps install fetches from being answered by the old
  // service worker's cache during an update.
  './?v=32',
  './index.html?v=32',
  './404.html?v=32',
  './about/index.html?v=32',
  './calculators/index.html?v=32',
  './calculators/fire-number/index.html?v=32',
  './calculators/home-loan/index.html?v=32',
  './calculators/income-tax/index.html?v=32',
  './calculators/other-loan/index.html?v=32',
  './calculators/ppf/index.html?v=32',
  './calculators/sip-goal/index.html?v=32',
  './dashboard/index.html?v=32',
  './disclaimer.html?v=32',
  './login/index.html?v=32',
  './privacy.html?v=32',
  './tests/analytics.test.html?v=32',
  './tests/budget.test.html?v=32',
  './tests/finance.test.html?v=32',
  './tests/holdings.test.html?v=32',
  './tests/insights.test.html?v=32',
  './tests/overview.test.html?v=32',
  './tests/plan.test.html?v=32',
  './tests/records.test.html?v=32',
  './terms.html?v=32',
  './tools/index.html?v=32',
  './assets/css/base.css?v=32',
  './assets/css/about.css?v=32',
  './assets/css/app.css?v=32',
  './assets/css/calculator.css?v=32',
  './assets/css/home.css?v=32',
  './assets/css/legal.css?v=32',
  './assets/css/tools.css?v=32',
  './assets/js/theme.js?v=32',
  './assets/js/modal.js?v=32',
  './assets/js/dashboard-overview.js?v=32',
  './assets/js/dashboard-nav.js?v=32',
  './assets/js/currency.js?v=32',
  './assets/js/store.js?v=32',
  './assets/js/crypto.js?v=32',
  './assets/js/auth.js?v=32',
  './assets/js/analytics.js?v=32',
  './assets/js/data-provider.js?v=32',
  './assets/js/finance.js?v=32',
  './assets/js/plan.js?v=32',
  './assets/js/app.js?v=32',
  './assets/js/dashboard-plan.js?v=32',
  './assets/js/dashboard-records.js?v=32',
  './assets/js/dashboard-budget.js?v=32',
  './assets/js/dashboard-insights.js?v=32',
  './assets/js/dashboard-holdings.js?v=32',
  './assets/js/calculator-runs.js?v=32',
  './assets/js/dashboard.js?v=32',
  './assets/js/login.js?v=32',
  './assets/js/privacy.js?v=32',
  './assets/js/sw-register.js?v=32',
  './assets/js/tools-redirect.js?v=32',
  './calculators/fire-number/app.js?v=32',
  './calculators/home-loan/app.js?v=32',
  './calculators/income-tax/app.js?v=32',
  './calculators/other-loan/app.js?v=32',
  './calculators/ppf/app.js?v=32',
  './calculators/sip-goal/app.js?v=32',
  './tests/analytics.test.js?v=32',
  './tests/budget.test.js?v=32',
  './tests/finance.test.js?v=32',
  './tests/holdings.test.js?v=32',
  './tests/insights.test.js?v=32',
  './tests/overview.test.js?v=32',
  './tests/plan.test.js?v=32',
  './tests/records.test.js?v=32',
  './assets/icon.svg?v=32',
  './manifest.webmanifest?v=32',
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

// Navigations should come back as the page at that path, not the homepage at a
// calculator URL (which would break every relative CSS/JS link).
async function offlineNavigation(request, url) {
  const direct = await caches.match(request, { ignoreSearch: true });
  if (direct) return direct;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const candidates = path === '/'
    ? ['./index.html']
    : [path + '/index.html', path + '.html'];
  for (const candidate of candidates) {
    const hit = await caches.match(new URL(candidate, self.registration.scope).href, { ignoreSearch: true });
    if (hit) return hit;
  }
  return new Response('Offline — this page has not been cached yet.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  if (isFreshFirst(event.request, url)) {
    // Bypass the browser's HTTP cache too; otherwise a stale HTML document can
    // keep referencing old ?v= scripts even after a deploy.
    const freshRequest = event.request.mode === 'navigate'
      ? new Request(event.request.url, { cache: 'no-store', credentials: 'same-origin', redirect: 'follow' })
      : new Request(event.request, { cache: 'no-store' });
    event.respondWith(
      fetch(freshRequest)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => offlineNavigation(event.request, url))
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
