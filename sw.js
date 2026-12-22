// sw.js — Service worker for VittiMoney PWA
//
// Navigations, HTML and the webmanifest are network-first so a fresh document
// picks up the new ?v= URLs published by a deploy. Versioned CSS/JS (?v=...) is
// immutable and cache-first: revalidating it on every load would re-download
// the whole dashboard for no benefit. Unversioned JS (theme.js, currency.js,
// crypto.js and vendor bundles) stays network-first so it can update safely.
// Images/fonts are cache-first since they change rarely. Everything falls back
// to the cache when offline.

const CACHE_NAME = 'vittimoney-v111';
const PRECACHE = [
  // The version query keeps install fetches from being answered by the old
  // service worker's cache during an update.
  './?v=111',
  './index.html?v=111',
  './404.html?v=111',
  './about/index.html?v=111',
  './calculators/index.html?v=111',
  './calculators/fire-number/index.html?v=111',
  './calculators/home-loan/index.html?v=111',
  './calculators/income-tax/index.html?v=111',
  './calculators/other-loan/index.html?v=111',
  './calculators/ppf/index.html?v=111',
  './calculators/sip-goal/index.html?v=111',
  './dashboard/index.html?v=111',
  './dashboard/accounts/index.html?v=111',
  './assets/js/page-forward.js?v=111',
  './dashboard/planner/index.html?v=111',
  './dashboard/add/index.html?v=111',
  './dashboard/tools/index.html?v=111',
  './dashboard/tools/fire-number/index.html?v=111',
  './dashboard/tools/home-loan/index.html?v=111',
  './dashboard/tools/income-tax/index.html?v=111',
  './dashboard/tools/other-loan/index.html?v=111',
  './dashboard/tools/ppf/index.html?v=111',
  './dashboard/tools/sip-goal/index.html?v=111',
  './disclaimer.html?v=111',
  './login/index.html?v=111',
  './privacy.html?v=111',
  './tests/allocation-check.test.html?v=111',
  './tests/analytics.test.html?v=111',
  './tests/backup-check.test.html?v=111',
  './tests/alerts.test.html?v=111',
  './tests/budget.test.html?v=111',
  './tests/calendar-day.test.html?v=111',
  './tests/calendar-day.test.js?v=111',
  './tests/quick-parse.test.html?v=111',
  './tests/progress-narrative.test.html?v=111',
  './tests/category-rules.test.html?v=111',
  './tests/data-check.test.html?v=111',
  './tests/decision-prompts.test.html?v=111',
  './tests/document-reminders.test.html?v=111',
  './tests/debt-planner.test.html?v=111',
  './tests/cashflow.test.html?v=111',
  './tests/cashflow-health.test.html?v=111',
  './tests/finance.test.html?v=111',
  './tests/holdings.test.html?v=111',
  './tests/insights.test.html?v=111',
  './tests/net-worth-trajectory.test.html?v=111',
  './tests/overview.test.html?v=111',
  './tests/overview-next.test.html?v=111',
  './tests/plan.test.html?v=111',
  './tests/goal-pace.test.html?v=111',
  './tests/household-merge.test.html?v=111',
  './tests/report-builder.test.html?v=111',
  './tests/records.test.html?v=111',

  './tests/scenario-simulator.test.html?v=111',
  './tests/tax-planner.test.html?v=111',
  './tests/transaction-checkup.test.html?v=111',
  './tests/statement-import.test.html?v=111',
  './terms.html?v=111',
  './tools/index.html?v=111',
  './assets/css/base.css?v=111',
  './assets/css/about.css?v=111',
  './assets/css/app.css?v=111',
  './assets/css/calculator.css?v=111',
  './assets/css/home.css?v=111',
  './assets/css/legal.css?v=111',
  './assets/css/page-sections.css?v=111',
  './assets/css/planner.css?v=111',
  './assets/css/tools.css?v=111',
  './assets/fonts/inter-latin-400-normal.woff2?v=111',
  './assets/fonts/inter-latin-500-normal.woff2?v=111',
  './assets/fonts/inter-latin-600-normal.woff2?v=111',
  './assets/fonts/inter-latin-700-normal.woff2?v=111',
  './assets/fonts/jetbrains-mono-latin-400-normal.woff2?v=111',
  './assets/fonts/jetbrains-mono-latin-500-normal.woff2?v=111',
  './assets/js/theme.js?v=111',
  './assets/js/calendar-day.js?v=111',
  './assets/js/modal.js?v=111',
  './assets/js/net-worth-trajectory.js?v=111',
  './assets/js/cashflow-health.js?v=111',
  './assets/js/overview-next.js?v=111',
  './assets/js/dashboard-overview.js?v=111',
  './assets/js/dashboard-nav.js?v=111',
  './assets/js/dashboard-screens.js?v=111',
  './assets/js/dashboard-sections.js?v=111',
  './assets/js/dashboard-sections-init.js?v=111',
  './assets/js/embed-mode.js?v=111',
  './assets/js/planner-tabs.js?v=111',
  './assets/js/allocation-check.js?v=111',
  './assets/js/dashboard-allocation.js?v=111',
  './assets/js/category-rules.js?v=111',
  './assets/js/quick-parse.js?v=111',
  './assets/js/tx-writer.js?v=111',
  './assets/js/quick-add.js?v=111',
  './assets/js/progress-narrative.js?v=111',
  './assets/js/dashboard-review.js?v=111',
  './assets/js/dashboard-focus.js?v=111',
  './assets/js/dashboard-rules.js?v=111',
  './assets/js/currency.js?v=111',
  './assets/js/store.js?v=111',
  './assets/js/crypto.js?v=111',
  './assets/js/auth.js?v=111',
  './assets/js/analytics.js?v=111',
  './assets/js/data-provider.js?v=111',
  './assets/js/cashflow-forecast.js?v=111',
  './assets/js/dashboard-cashflow.js?v=111',
  './assets/js/dashboard-cashflow-health.js?v=111',
  './assets/js/data-check.js?v=111',
  './assets/js/dashboard-data-check.js?v=111',
  './assets/js/document-reminders.js?v=111',
  './assets/js/dashboard-document-vault.js?v=111',
  './assets/js/backup-check.js?v=111',
  './assets/js/dashboard-backup-check.js?v=111',
  './assets/js/alerts.js?v=111',
  './assets/js/dashboard-alerts.js?v=111',
  './assets/js/decision-prompts.js?v=111',
  './assets/js/dashboard-decisions.js?v=111',
  './assets/js/debt-planner.js?v=111',
  './assets/js/dashboard-debt.js?v=111',
  './assets/js/scenario-simulator.js?v=111',
  './assets/js/dashboard-scenario.js?v=111',
  './assets/js/tax-planner.js?v=111',
  './assets/js/dashboard-tax.js?v=111',
  './assets/js/goal-pace.js?v=111',
  './assets/js/dashboard-pace.js?v=111',
  './assets/js/household-merge.js?v=111',
  './assets/js/dashboard-household.js?v=111',
  './assets/js/transaction-checkup.js?v=111',
  './assets/js/dashboard-checkup.js?v=111',
  './assets/js/report-builder.js?v=111',
  './assets/js/dashboard-reports.js?v=111',
  './assets/js/finance.js?v=111',
  './assets/js/plan.js?v=111',
  './assets/js/app.js?v=111',
  './assets/js/dashboard-plan.js?v=111',
  './assets/js/dashboard-records.js?v=111',
  './assets/js/budget-baseline.js?v=111',
  './assets/js/dashboard-budget.js?v=111',
  './assets/js/dashboard-budget-baseline.js?v=111',
  './assets/js/dashboard-insights.js?v=111',
  './assets/js/dashboard-holdings.js?v=111',
  './assets/js/statement-parsers.js?v=111',
  './assets/js/statement-pdf.js?v=111',
  './assets/js/statement-import.js?v=111',
  './assets/js/session-guard.js?v=111',
  './assets/vendor/pdfjs/pdf.min.js',
  './assets/vendor/pdfjs/pdf.worker.min.js',
  './assets/js/calculator-runs.js?v=111',
  './assets/js/account-tools.js?v=111',
  './assets/js/account-add.js?v=111',
  './assets/js/dashboard.js?v=111',
  './assets/js/login.js?v=111',
  './assets/js/privacy.js?v=111',
  './assets/js/sw-register.js?v=111',
  './assets/js/tools-redirect.js?v=111',
  './calculators/fire-number/app.js?v=111',
  './calculators/home-loan/app.js?v=111',
  './calculators/income-tax/app.js?v=111',
  './calculators/other-loan/app.js?v=111',
  './calculators/ppf/app.js?v=111',
  './calculators/sip-goal/app.js?v=111',
  './tests/alerts.test.js?v=111',
  './tests/allocation-check.test.js?v=111',
  './tests/backup-check.test.js?v=111',
  './tests/analytics.test.js?v=111',
  './tests/cashflow.test.js?v=111',
  './tests/cashflow-health.test.js?v=111',
  './tests/data-check.test.js?v=111',
  './tests/decision-prompts.test.js?v=111',
  './tests/document-reminders.test.js?v=111',
  './tests/budget.test.js?v=111',
  './tests/debt-planner.test.js?v=111',
  './tests/category-rules.test.js?v=111',
  './tests/finance.test.js?v=111',
  './tests/holdings.test.js?v=111',
  './tests/insights.test.js?v=111',
  './tests/net-worth-trajectory.test.js?v=111',
  './tests/overview.test.js?v=111',
  './tests/overview-next.test.js?v=111',
  './tests/plan.test.js?v=111',
  './tests/records.test.js?v=111',
  './tests/scenario-simulator.test.js?v=111',
  './tests/tax-planner.test.js?v=111',
  './tests/transaction-checkup.test.js?v=111',
  './tests/goal-pace.test.js?v=111',
  './tests/household-merge.test.js?v=111',
  './tests/report-builder.test.js?v=111',
  './tests/statement-import.test.js?v=111',
  './assets/icon.svg?v=111',
  './assets/icon-180.png?v=111',
  './assets/icon-192.png?v=111',
  './assets/icon-512.png?v=111',
  './manifest.webmanifest?v=111',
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
  if (/\.(?:html|webmanifest)$/.test(url.pathname)) return true;
  // A ?v= query marks a versioned, immutable asset. Let it fall through to the
  // cache-first path below; unversioned scripts must stay revalidated.
  if (/\.(?:css|js)$/.test(url.pathname)) return !url.searchParams.has('v');
  return false;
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

// Share target (installed app): shared text such as bank SMS arrives as a
// POST that only this worker answers, so it never reaches the network or a
// URL. It is held in memory under a random one-time token for ten minutes;
// Quick add claims it with a message and it is deleted on read.
const SHARE_PATH = '/dashboard/share-target';
const SHARE_TTL_MS = 10 * 60 * 1000;
const sharedTexts = new Map();

function dropExpiredShares() {
  const now = Date.now();
  for (const [token, entry] of sharedTexts) {
    if (now - entry.at > SHARE_TTL_MS) sharedTexts.delete(token);
  }
}

async function receiveShare(request) {
  let text = '';
  try {
    const form = await request.formData();
    text = [form.get('text'), form.get('title')]
      .filter((v) => typeof v === 'string' && v.trim())
      .join('\n\n')
      .slice(0, 20000);
  } catch (e) {
    text = '';
  }
  dropExpiredShares();
  const bytes = new Uint8Array(16);
  self.crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  if (text) sharedTexts.set(token, { text, at: Date.now() });
  const scope = new URL(self.registration.scope);
  return Response.redirect(new URL('dashboard/index.html#quick-add-share=' + token, scope).href, 303);
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'vm-claim-share' || typeof data.token !== 'string') return;
  dropExpiredShares();
  const entry = sharedTexts.get(data.token);
  sharedTexts.delete(data.token);
  const port = event.ports && event.ports[0];
  if (port) port.postMessage({ text: entry ? entry.text : '' });
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.origin === self.location.origin
    && url.pathname.endsWith(SHARE_PATH)) {
    event.respondWith(receiveShare(event.request));
    return;
  }
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  if (isFreshFirst(event.request, url)) {
    // Revalidate through the browser HTTP cache: GitHub Pages ETags can answer
    // 304 while fresh HTML still picks up new ?v= URLs.
    const freshRequest = event.request.mode === 'navigate'
      ? new Request(event.request.url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'follow' })
      : new Request(event.request, { cache: 'no-cache' });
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
