// service-worker-cache.spec.js — protect the deploy/caching contract.
// Fresh HTML (network-first) can publish new ?v= URLs, but versioned CSS/JS is
// immutable and must be answered from the service worker cache on repeat loads.

const { test, expect } = require('@playwright/test');

const VERSIONED_ASSET = /\.(?:css|js)\?v=\d+(?:&|$)/;

test('active service worker does not re-fetch versioned CSS/JS on a repeat load', async ({ context, page }) => {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push('Uncaught error: ' + err.message));

  await page.goto('/index.html');

  // ready() resolves after install's precache waitUntil and activation, so no
  // install-time fetches can leak into the counters below.
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });

  // A page loaded before activation is not controlled until the next navigation.
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 });

  const versionedResponses = [];
  const networkFetches = [];
  page.on('response', (response) => {
    if (VERSIONED_ASSET.test(response.url())) {
      // If route() ever stops seeing SW-initiated fetches, the response marker
      // still proves these assets were actually served by the service worker.
      versionedResponses.push({ url: response.url(), fromServiceWorker: response.fromServiceWorker() });
    }
  });
  await context.route('**/*', async (route) => {
    if (VERSIONED_ASSET.test(route.request().url())) networkFetches.push(route.request().url());
    await route.continue();
  });

  await page.reload();
  await expect(page.locator('.brand')).toBeVisible();

  // Prove the page actually asked for versioned assets; otherwise the zero
  // network-fetch assertion would pass vacuously.
  expect(versionedResponses.length, 'versioned assets requested by the page').toBeGreaterThan(0);
  expect(versionedResponses.every((response) => response.fromServiceWorker),
    'versioned responses served by the service worker').toBe(true);
  expect(networkFetches, 'versioned assets re-fetched over the network').toEqual([]);
  expect(errors, 'console errors').toEqual([]);
});
