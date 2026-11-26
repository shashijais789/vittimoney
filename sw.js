// sw.js — Service worker for VittiMoney PWA
//
// HTML, JS and CSS are network-first so a deploy is picked up on the next load
// (a cache-first JS handler previously served stale modules after updates).
// Images/fonts are cache-first since they change rarely. Everything falls back
// to the cache when offline.

const CACHE_NAME = 'vittimoney-v46';
const PRECACHE = [
  // The version query keeps install fetches from being answered by the old
  // service worker's cache during an update.
  './?v=46',
  './index.html?v=46',
  './404.html?v=46',
  './about/index.html?v=46',
  './calculators/index.html?v=46',
  './calculators/fire-number/index.html?v=46',
  './calculators/home-loan/index.html?v=46',
  './calculators/income-tax/index.html?v=46',
  './calculators/other-loan/index.html?v=46',
  './calculators/ppf/index.html?v=46',
  './calculators/sip-goal/index.html?v=46',
  './dashboard/index.html?v=46',
  './dashboard/add/index.html?v=46',
  './dashboard/tools/index.html?v=46',
  './dashboard/tools/fire-number/index.html?v=46',
  './dashboard/tools/home-loan/index.html?v=46',
  './dashboard/tools/income-tax/index.html?v=46',
  './dashboard/tools/other-loan/index.html?v=46',
  './dashboard/tools/ppf/index.html?v=46',
  './dashboard/tools/sip-goal/index.html?v=46',
  './disclaimer.html?v=46',
  './login/index.html?v=46',
  './privacy.html?v=46',
  './tests/analytics.test.html?v=46',
  './tests/budget.test.html?v=46',
  './tests/cashflow.test.html?v=46',
  './tests/finance.test.html?v=46',
  './tests/holdings.test.html?v=46',
  './tests/insights.test.html?v=46',
  './tests/overview.test.html?v=46',
  './tests/plan.test.html?v=46',
  './tests/records.test.html?v=46',
  './tests/statement-import.test.html?v=46',
  './terms.html?v=46',
  './tools/index.html?v=46',
  './assets/css/base.css?v=46',
  './assets/css/about.css?v=46',
  './assets/css/app.css?v=46',
  './assets/css/calculator.css?v=46',
  './assets/css/home.css?v=46',
  './assets/css/legal.css?v=46',
  './assets/css/tools.css?v=46',
  './assets/js/theme.js?v=46',
  './assets/js/modal.js?v=46',
  './assets/js/dashboard-overview.js?v=46',
  './assets/js/dashboard-nav.js?v=46',
  './assets/js/currency.js?v=46',
  './assets/js/store.js?v=46',
  './assets/js/crypto.js?v=46',
  './assets/js/auth.js?v=46',
  './assets/js/analytics.js?v=46',
  './assets/js/data-provider.js?v=46',
  './assets/js/cashflow-forecast.js?v=46',
  './assets/js/finance.js?v=46',
  './assets/js/plan.js?v=46',
  './assets/js/app.js?v=46',
  './assets/js/dashboard-plan.js?v=46',
  './assets/js/dashboard-records.js?v=46',
  './assets/js/dashboard-budget.js?v=46',
  './assets/js/dashboard-insights.js?v=46',
  './assets/js/dashboard-holdings.js?v=46',
  './assets/js/statement-parsers.js?v=46',
  './assets/js/statement-pdf.js?v=46',
  './assets/js/statement-import.js?v=46',
  './assets/vendor/pdfjs/pdf.min.js',
  './assets/vendor/pdfjs/pdf.worker.min.js',
  './assets/js/calculator-runs.js?v=46',
  './assets/js/account-tools.js?v=46',
  './assets/js/account-add.js?v=46',
  './assets/js/dashboard.js?v=46',
  './assets/js/login.js?v=46',
  './assets/js/privacy.js?v=46',
  './assets/js/sw-register.js?v=46',
  './assets/js/tools-redirect.js?v=46',
  './calculators/fire-number/app.js?v=46',
  './calculators/home-loan/app.js?v=46',
  './calculators/income-tax/app.js?v=46',
  './calculators/other-loan/app.js?v=46',
  './calculators/ppf/app.js?v=46',
  './calculators/sip-goal/app.js?v=46',
  './tests/analytics.test.js?v=46',
  './tests/budget.test.js?v=46',
  './tests/finance.test.js?v=46',
  './tests/holdings.test.js?v=46',
  './tests/insights.test.js?v=46',
  './tests/overview.test.js?v=46',
  './tests/plan.test.js?v=46',
  './tests/records.test.js?v=46',
  './tests/statement-import.test.js?v=46',
  './assets/icon.svg?v=46',
  './manifest.webmanifest?v=46',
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
