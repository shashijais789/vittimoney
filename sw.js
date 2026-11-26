// sw.js — Service worker for VittiMoney PWA
//
// HTML, JS and CSS are network-first so a deploy is picked up on the next load
// (a cache-first JS handler previously served stale modules after updates).
// Images/fonts are cache-first since they change rarely. Everything falls back
// to the cache when offline.

const CACHE_NAME = 'vittimoney-v73';
const PRECACHE = [
  // The version query keeps install fetches from being answered by the old
  // service worker's cache during an update.
  './?v=73',
  './index.html?v=73',
  './404.html?v=73',
  './about/index.html?v=73',
  './calculators/index.html?v=73',
  './calculators/fire-number/index.html?v=73',
  './calculators/home-loan/index.html?v=73',
  './calculators/income-tax/index.html?v=73',
  './calculators/other-loan/index.html?v=73',
  './calculators/ppf/index.html?v=73',
  './calculators/sip-goal/index.html?v=73',
  './dashboard/index.html?v=73',
  './dashboard/add/index.html?v=73',
  './dashboard/tools/index.html?v=73',
  './dashboard/tools/fire-number/index.html?v=73',
  './dashboard/tools/home-loan/index.html?v=73',
  './dashboard/tools/income-tax/index.html?v=73',
  './dashboard/tools/other-loan/index.html?v=73',
  './dashboard/tools/ppf/index.html?v=73',
  './dashboard/tools/sip-goal/index.html?v=73',
  './disclaimer.html?v=73',
  './login/index.html?v=73',
  './privacy.html?v=73',
  './tests/allocation-check.test.html?v=73',
  './tests/analytics.test.html?v=73',
  './tests/backup-check.test.html?v=73',
  './tests/alerts.test.html?v=73',
  './tests/budget.test.html?v=73',
  './tests/calendar-day.test.html?v=73',
  './tests/calendar-day.test.js?v=73',
  './tests/category-rules.test.html?v=73',
  './tests/data-check.test.html?v=73',
  './tests/debt-planner.test.html?v=73',
  './tests/cashflow.test.html?v=73',
  './tests/cashflow-health.test.html?v=73',
  './tests/finance.test.html?v=73',
  './tests/holdings.test.html?v=73',
  './tests/insights.test.html?v=73',
  './tests/net-worth-trajectory.test.html?v=73',
  './tests/overview.test.html?v=73',
  './tests/overview-next.test.html?v=73',
  './tests/plan.test.html?v=73',
  './tests/goal-pace.test.html?v=73',
  './tests/household-merge.test.html?v=73',
  './tests/report-builder.test.html?v=73',
  './tests/records.test.html?v=73',

  './tests/scenario-simulator.test.html?v=73',
  './tests/tax-planner.test.html?v=73',
  './tests/transaction-checkup.test.html?v=73',
  './tests/statement-import.test.html?v=73',
  './terms.html?v=73',
  './tools/index.html?v=73',
  './assets/css/base.css?v=73',
  './assets/css/about.css?v=73',
  './assets/css/app.css?v=73',
  './assets/css/calculator.css?v=73',
  './assets/css/home.css?v=73',
  './assets/css/legal.css?v=73',
  './assets/css/tools.css?v=73',
  './assets/fonts/inter-latin-400-normal.woff2?v=73',
  './assets/fonts/inter-latin-500-normal.woff2?v=73',
  './assets/fonts/inter-latin-600-normal.woff2?v=73',
  './assets/fonts/inter-latin-700-normal.woff2?v=73',
  './assets/fonts/jetbrains-mono-latin-400-normal.woff2?v=73',
  './assets/fonts/jetbrains-mono-latin-500-normal.woff2?v=73',
  './assets/js/theme.js?v=73',
  './assets/js/calendar-day.js?v=73',
  './assets/js/modal.js?v=73',
  './assets/js/net-worth-trajectory.js?v=73',
  './assets/js/cashflow-health.js?v=73',
  './assets/js/overview-next.js?v=73',
  './assets/js/dashboard-overview.js?v=73',
  './assets/js/dashboard-nav.js?v=73',
  './assets/js/dashboard-screens.js?v=73',
  './assets/js/allocation-check.js?v=73',
  './assets/js/dashboard-allocation.js?v=73',
  './assets/js/category-rules.js?v=73',
  './assets/js/dashboard-rules.js?v=73',
  './assets/js/currency.js?v=73',
  './assets/js/store.js?v=73',
  './assets/js/crypto.js?v=73',
  './assets/js/auth.js?v=73',
  './assets/js/analytics.js?v=73',
  './assets/js/data-provider.js?v=73',
  './assets/js/cashflow-forecast.js?v=73',
  './assets/js/dashboard-cashflow.js?v=73',
  './assets/js/dashboard-cashflow-health.js?v=73',
  './assets/js/data-check.js?v=73',
  './assets/js/dashboard-data-check.js?v=73',
  './assets/js/backup-check.js?v=73',
  './assets/js/dashboard-backup-check.js?v=73',
  './assets/js/alerts.js?v=73',
  './assets/js/dashboard-alerts.js?v=73',
  './assets/js/debt-planner.js?v=73',
  './assets/js/dashboard-debt.js?v=73',
  './assets/js/scenario-simulator.js?v=73',
  './assets/js/dashboard-scenario.js?v=73',
  './assets/js/tax-planner.js?v=73',
  './assets/js/dashboard-tax.js?v=73',
  './assets/js/goal-pace.js?v=73',
  './assets/js/dashboard-pace.js?v=73',
  './assets/js/household-merge.js?v=73',
  './assets/js/dashboard-household.js?v=73',
  './assets/js/transaction-checkup.js?v=73',
  './assets/js/dashboard-checkup.js?v=73',
  './assets/js/report-builder.js?v=73',
  './assets/js/dashboard-reports.js?v=73',
  './assets/js/finance.js?v=73',
  './assets/js/plan.js?v=73',
  './assets/js/app.js?v=73',
  './assets/js/dashboard-plan.js?v=73',
  './assets/js/dashboard-records.js?v=73',
  './assets/js/budget-baseline.js?v=73',
  './assets/js/dashboard-budget.js?v=73',
  './assets/js/dashboard-budget-baseline.js?v=73',
  './assets/js/dashboard-insights.js?v=73',
  './assets/js/dashboard-holdings.js?v=73',
  './assets/js/statement-parsers.js?v=73',
  './assets/js/statement-pdf.js?v=73',
  './assets/js/statement-import.js?v=73',
  './assets/js/session-guard.js?v=73',
  './assets/vendor/pdfjs/pdf.min.js',
  './assets/vendor/pdfjs/pdf.worker.min.js',
  './assets/js/calculator-runs.js?v=73',
  './assets/js/account-tools.js?v=73',
  './assets/js/account-add.js?v=73',
  './assets/js/dashboard.js?v=73',
  './assets/js/login.js?v=73',
  './assets/js/privacy.js?v=73',
  './assets/js/sw-register.js?v=73',
  './assets/js/tools-redirect.js?v=73',
  './calculators/fire-number/app.js?v=73',
  './calculators/home-loan/app.js?v=73',
  './calculators/income-tax/app.js?v=73',
  './calculators/other-loan/app.js?v=73',
  './calculators/ppf/app.js?v=73',
  './calculators/sip-goal/app.js?v=73',
  './tests/alerts.test.js?v=73',
  './tests/allocation-check.test.js?v=73',
  './tests/backup-check.test.js?v=73',
  './tests/analytics.test.js?v=73',
  './tests/cashflow.test.js?v=73',
  './tests/cashflow-health.test.js?v=73',
  './tests/data-check.test.js?v=73',
  './tests/budget.test.js?v=73',
  './tests/debt-planner.test.js?v=73',
  './tests/category-rules.test.js?v=73',
  './tests/finance.test.js?v=73',
  './tests/holdings.test.js?v=73',
  './tests/insights.test.js?v=73',
  './tests/net-worth-trajectory.test.js?v=73',
  './tests/overview.test.js?v=73',
  './tests/overview-next.test.js?v=73',
  './tests/plan.test.js?v=73',
  './tests/records.test.js?v=73',
  './tests/scenario-simulator.test.js?v=73',
  './tests/tax-planner.test.js?v=73',
  './tests/transaction-checkup.test.js?v=73',
  './tests/goal-pace.test.js?v=73',
  './tests/household-merge.test.js?v=73',
  './tests/report-builder.test.js?v=73',
  './tests/statement-import.test.js?v=73',
  './assets/icon.svg?v=73',
  './assets/icon-180.png?v=73',
  './assets/icon-192.png?v=73',
  './assets/icon-512.png?v=73',
  './manifest.webmanifest?v=73',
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
