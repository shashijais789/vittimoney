// sw.js — Service worker for VittiMoney PWA
//
// HTML, JS and CSS are network-first so a deploy is picked up on the next load
// (a cache-first JS handler previously served stale modules after updates).
// Images/fonts are cache-first since they change rarely. Everything falls back
// to the cache when offline.

const CACHE_NAME = 'vittimoney-v34';
const PRECACHE = [
  // The version query keeps install fetches from being answered by the old
  // service worker's cache during an update.
  './?v=34',
  './index.html?v=34',
  './404.html?v=34',
  './about/index.html?v=34',
  './calculators/index.html?v=34',
  './calculators/fire-number/index.html?v=34',
  './calculators/home-loan/index.html?v=34',
  './calculators/income-tax/index.html?v=34',
  './calculators/other-loan/index.html?v=34',
  './calculators/ppf/index.html?v=34',
  './calculators/sip-goal/index.html?v=34',
  './dashboard/index.html?v=34',
  './disclaimer.html?v=34',
  './login/index.html?v=34',
  './privacy.html?v=34',
  './tests/analytics.test.html?v=34',
  './tests/budget.test.html?v=34',
  './tests/finance.test.html?v=34',
  './tests/holdings.test.html?v=34',
  './tests/insights.test.html?v=34',
  './tests/overview.test.html?v=34',
  './tests/plan.test.html?v=34',
  './tests/records.test.html?v=34',
  './terms.html?v=34',
  './tools/index.html?v=34',
  './assets/css/base.css?v=34',
  './assets/css/about.css?v=34',
  './assets/css/app.css?v=34',
  './assets/css/calculator.css?v=34',
  './assets/css/home.css?v=34',
  './assets/css/legal.css?v=34',
  './assets/css/tools.css?v=34',
  './assets/js/theme.js?v=34',
  './assets/js/modal.js?v=34',
  './assets/js/dashboard-overview.js?v=34',
  './assets/js/dashboard-nav.js?v=34',
  './assets/js/currency.js?v=34',
  './assets/js/store.js?v=34',
  './assets/js/crypto.js?v=34',
  './assets/js/auth.js?v=34',
  './assets/js/analytics.js?v=34',
  './assets/js/data-provider.js?v=34',
  './assets/js/finance.js?v=34',
  './assets/js/plan.js?v=34',
  './assets/js/app.js?v=34',
  './assets/js/dashboard-plan.js?v=34',
  './assets/js/dashboard-records.js?v=34',
  './assets/js/dashboard-budget.js?v=34',
  './assets/js/dashboard-insights.js?v=34',
  './assets/js/dashboard-holdings.js?v=34',
  './assets/js/statement-parsers.js?v=34',
  './assets/js/statement-import.js?v=34',
  './assets/js/calculator-runs.js?v=34',
  './assets/js/dashboard.js?v=34',
  './assets/js/login.js?v=34',
  './assets/js/privacy.js?v=34',
  './assets/js/sw-register.js?v=34',
  './assets/js/tools-redirect.js?v=34',
  './calculators/fire-number/app.js?v=34',
  './calculators/home-loan/app.js?v=34',
  './calculators/income-tax/app.js?v=34',
  './calculators/other-loan/app.js?v=34',
  './calculators/ppf/app.js?v=34',
  './calculators/sip-goal/app.js?v=34',
  './tests/analytics.test.js?v=34',
  './tests/budget.test.js?v=34',
  './tests/finance.test.js?v=34',
  './tests/holdings.test.js?v=34',
  './tests/insights.test.js?v=34',
  './tests/overview.test.js?v=34',
  './tests/plan.test.js?v=34',
  './tests/records.test.js?v=34',
  './assets/icon.svg?v=34',
  './manifest.webmanifest?v=34',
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
