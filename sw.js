// sw.js — Service worker for VittiMoney PWA
//
// HTML, JS and CSS are network-first so a deploy is picked up on the next load
// (a cache-first JS handler previously served stale modules after updates).
// Images/fonts are cache-first since they change rarely. Everything falls back
// to the cache when offline.

const CACHE_NAME = 'vittimoney-v72';
const PRECACHE = [
  // The version query keeps install fetches from being answered by the old
  // service worker's cache during an update.
  './?v=72',
  './index.html?v=72',
  './404.html?v=72',
  './about/index.html?v=72',
  './calculators/index.html?v=72',
  './calculators/fire-number/index.html?v=72',
  './calculators/home-loan/index.html?v=72',
  './calculators/income-tax/index.html?v=72',
  './calculators/other-loan/index.html?v=72',
  './calculators/ppf/index.html?v=72',
  './calculators/sip-goal/index.html?v=72',
  './dashboard/index.html?v=72',
  './dashboard/add/index.html?v=72',
  './dashboard/tools/index.html?v=72',
  './dashboard/tools/fire-number/index.html?v=72',
  './dashboard/tools/home-loan/index.html?v=72',
  './dashboard/tools/income-tax/index.html?v=72',
  './dashboard/tools/other-loan/index.html?v=72',
  './dashboard/tools/ppf/index.html?v=72',
  './dashboard/tools/sip-goal/index.html?v=72',
  './disclaimer.html?v=72',
  './login/index.html?v=72',
  './privacy.html?v=72',
  './tests/allocation-check.test.html?v=72',
  './tests/analytics.test.html?v=72',
  './tests/backup-check.test.html?v=72',
  './tests/alerts.test.html?v=72',
  './tests/budget.test.html?v=72',
  './tests/calendar-day.test.html?v=72',
  './tests/calendar-day.test.js?v=72',
  './tests/category-rules.test.html?v=72',
  './tests/data-check.test.html?v=72',
  './tests/debt-planner.test.html?v=72',
  './tests/cashflow.test.html?v=72',
  './tests/cashflow-health.test.html?v=72',
  './tests/finance.test.html?v=72',
  './tests/holdings.test.html?v=72',
  './tests/insights.test.html?v=72',
  './tests/net-worth-trajectory.test.html?v=72',
  './tests/overview.test.html?v=72',
  './tests/overview-next.test.html?v=72',
  './tests/plan.test.html?v=72',
  './tests/goal-pace.test.html?v=72',
  './tests/household-merge.test.html?v=72',
  './tests/report-builder.test.html?v=72',
  './tests/records.test.html?v=72',

  './tests/scenario-simulator.test.html?v=72',
  './tests/tax-planner.test.html?v=72',
  './tests/transaction-checkup.test.html?v=72',
  './tests/statement-import.test.html?v=72',
  './terms.html?v=72',
  './tools/index.html?v=72',
  './assets/css/base.css?v=72',
  './assets/css/about.css?v=72',
  './assets/css/app.css?v=72',
  './assets/css/calculator.css?v=72',
  './assets/css/home.css?v=72',
  './assets/css/legal.css?v=72',
  './assets/css/tools.css?v=72',
  './assets/fonts/inter-latin-400-normal.woff2?v=72',
  './assets/fonts/inter-latin-500-normal.woff2?v=72',
  './assets/fonts/inter-latin-600-normal.woff2?v=72',
  './assets/fonts/inter-latin-700-normal.woff2?v=72',
  './assets/fonts/jetbrains-mono-latin-400-normal.woff2?v=72',
  './assets/fonts/jetbrains-mono-latin-500-normal.woff2?v=72',
  './assets/js/theme.js?v=72',
  './assets/js/calendar-day.js?v=72',
  './assets/js/modal.js?v=72',
  './assets/js/net-worth-trajectory.js?v=72',
  './assets/js/cashflow-health.js?v=72',
  './assets/js/overview-next.js?v=72',
  './assets/js/dashboard-overview.js?v=72',
  './assets/js/dashboard-nav.js?v=72',
  './assets/js/dashboard-screens.js?v=72',
  './assets/js/allocation-check.js?v=72',
  './assets/js/dashboard-allocation.js?v=72',
  './assets/js/category-rules.js?v=72',
  './assets/js/dashboard-rules.js?v=72',
  './assets/js/currency.js?v=72',
  './assets/js/store.js?v=72',
  './assets/js/crypto.js?v=72',
  './assets/js/auth.js?v=72',
  './assets/js/analytics.js?v=72',
  './assets/js/data-provider.js?v=72',
  './assets/js/cashflow-forecast.js?v=72',
  './assets/js/dashboard-cashflow.js?v=72',
  './assets/js/dashboard-cashflow-health.js?v=72',
  './assets/js/data-check.js?v=72',
  './assets/js/dashboard-data-check.js?v=72',
  './assets/js/backup-check.js?v=72',
  './assets/js/dashboard-backup-check.js?v=72',
  './assets/js/alerts.js?v=72',
  './assets/js/dashboard-alerts.js?v=72',
  './assets/js/debt-planner.js?v=72',
  './assets/js/dashboard-debt.js?v=72',
  './assets/js/scenario-simulator.js?v=72',
  './assets/js/dashboard-scenario.js?v=72',
  './assets/js/tax-planner.js?v=72',
  './assets/js/dashboard-tax.js?v=72',
  './assets/js/goal-pace.js?v=72',
  './assets/js/dashboard-pace.js?v=72',
  './assets/js/household-merge.js?v=72',
  './assets/js/dashboard-household.js?v=72',
  './assets/js/transaction-checkup.js?v=72',
  './assets/js/dashboard-checkup.js?v=72',
  './assets/js/report-builder.js?v=72',
  './assets/js/dashboard-reports.js?v=72',
  './assets/js/finance.js?v=72',
  './assets/js/plan.js?v=72',
  './assets/js/app.js?v=72',
  './assets/js/dashboard-plan.js?v=72',
  './assets/js/dashboard-records.js?v=72',
  './assets/js/budget-baseline.js?v=72',
  './assets/js/dashboard-budget.js?v=72',
  './assets/js/dashboard-budget-baseline.js?v=72',
  './assets/js/dashboard-insights.js?v=72',
  './assets/js/dashboard-holdings.js?v=72',
  './assets/js/statement-parsers.js?v=72',
  './assets/js/statement-pdf.js?v=72',
  './assets/js/statement-import.js?v=72',
  './assets/js/session-guard.js?v=72',
  './assets/vendor/pdfjs/pdf.min.js',
  './assets/vendor/pdfjs/pdf.worker.min.js',
  './assets/js/calculator-runs.js?v=72',
  './assets/js/account-tools.js?v=72',
  './assets/js/account-add.js?v=72',
  './assets/js/dashboard.js?v=72',
  './assets/js/login.js?v=72',
  './assets/js/privacy.js?v=72',
  './assets/js/sw-register.js?v=72',
  './assets/js/tools-redirect.js?v=72',
  './calculators/fire-number/app.js?v=72',
  './calculators/home-loan/app.js?v=72',
  './calculators/income-tax/app.js?v=72',
  './calculators/other-loan/app.js?v=72',
  './calculators/ppf/app.js?v=72',
  './calculators/sip-goal/app.js?v=72',
  './tests/alerts.test.js?v=72',
  './tests/allocation-check.test.js?v=72',
  './tests/backup-check.test.js?v=72',
  './tests/analytics.test.js?v=72',
  './tests/cashflow.test.js?v=72',
  './tests/cashflow-health.test.js?v=72',
  './tests/data-check.test.js?v=72',
  './tests/budget.test.js?v=72',
  './tests/debt-planner.test.js?v=72',
  './tests/category-rules.test.js?v=72',
  './tests/finance.test.js?v=72',
  './tests/holdings.test.js?v=72',
  './tests/insights.test.js?v=72',
  './tests/net-worth-trajectory.test.js?v=72',
  './tests/overview.test.js?v=72',
  './tests/overview-next.test.js?v=72',
  './tests/plan.test.js?v=72',
  './tests/records.test.js?v=72',
  './tests/scenario-simulator.test.js?v=72',
  './tests/tax-planner.test.js?v=72',
  './tests/transaction-checkup.test.js?v=72',
  './tests/goal-pace.test.js?v=72',
  './tests/household-merge.test.js?v=72',
  './tests/report-builder.test.js?v=72',
  './tests/statement-import.test.js?v=72',
  './assets/icon.svg?v=72',
  './assets/icon-180.png?v=72',
  './assets/icon-192.png?v=72',
  './assets/icon-512.png?v=72',
  './manifest.webmanifest?v=72',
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
