// Local fonts (v64): Inter and JetBrains Mono ship from same-origin
// assets/fonts/*.woff2, with no Google Fonts (or any other third party) left.
// These checks keep the offline-first promise honest: zero off-origin requests,
// both families actually loaded, and the fonts survive an offline SW reload.

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, createProfile, openDashboard, lockToLogin,
} = require('./helpers');

function readServiceWorkerVersion() {
  const swPath = path.resolve(__dirname, '../../sw.js');
  let source;
  try {
    source = fs.readFileSync(swPath, 'utf8');
  } catch (error) {
    throw new Error(`Unable to read ${swPath}: ${error.message}`);
  }
  const cacheMatch = source.match(/^[ \t]*const[ \t]+CACHE_NAME[ \t]*=[ \t]*'([^']+)'[ \t]*;/m);
  if (!cacheMatch) {
    throw new Error(`Could not find const CACHE_NAME = '...' in ${swPath}`);
  }
  const cacheName = cacheMatch[1];
  const versionMatch = cacheName.match(/-v(\d+)$/);
  if (!versionMatch) {
    throw new Error(`Cache name "${cacheName}" in ${swPath} has no numeric -vN suffix`);
  }
  const version = versionMatch[1];
  const queryMatch = source.match(/\?v=(\d+)/);
  if (!queryMatch) {
    throw new Error(`Could not find a ?v=N version query in ${swPath}`);
  }
  if (queryMatch[1] !== version) {
    throw new Error(
      `Version mismatch in ${swPath}: CACHE_NAME ends in v${version}, first ?v= is ${queryMatch[1]}`);
  }
  return { cacheName, version };
}

const { cacheName: SW_CACHE_NAME, version: SW_VERSION } = readServiceWorkerVersion();
const FONT_QUERY = `?v=${SW_VERSION}`;

const APP_ORIGIN = 'http://127.0.0.1:' + (process.env.VM_TEST_PORT || 3000);
const PUBLIC_PAGES = [
  '/index.html',
  '/login/index.html',
  '/privacy.html',
  '/calculators/home-loan/index.html',
];

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

function watchContextRequests(context) {
  const requests = [];
  context.on('request', (request) => requests.push(request.url()));
  return requests;
}

function offOrigin(requests) {
  return requests.filter((url) => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return false;
    return new URL(url, APP_ORIGIN).origin !== APP_ORIGIN;
  });
}

function expectLocalFontRequests(requests) {
  const fonts = requests.filter((url) =>
    url.includes('/assets/fonts/') && url.includes(FONT_QUERY));
  expect(fonts.some((url) => url.includes('/inter-')),
    'Inter woff2 requested from the app origin').toBe(true);
  expect(fonts.some((url) => url.includes('/jetbrains-mono-')),
    'JetBrains Mono woff2 requested from the app origin').toBe(true);
}

async function expectFontsReady(page) {
  // Force both 400-weight faces to be used so the checks prove a real load
  // instead of a system-font fallback matching an absent @font-face.
  await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load('16px Inter', 'VittiMoney'),
      document.fonts.load('16px "JetBrains Mono"', '0123456789'),
    ]);
    await document.fonts.ready;
  });
  const checks = await page.evaluate(() => ({
    inter: document.fonts.check('16px Inter'),
    mono: document.fonts.check('16px "JetBrains Mono"'),
    loaded: Array.from(document.fonts)
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family),
  }));
  expect(checks.inter, 'document.fonts.check(16px Inter)').toBe(true);
  expect(checks.mono, 'document.fonts.check(16px "JetBrains Mono")').toBe(true);
  expect(checks.loaded, 'Inter FontFace is loaded').toContain('Inter');
  expect(checks.loaded, 'JetBrains Mono FontFace is loaded').toContain('JetBrains Mono');
}

async function expectFontsCached(page) {
  const urls = await page.evaluate(async (cacheName) => {
    const names = await caches.keys();
    if (!names.includes(cacheName)) return [];
    const cache = await caches.open(cacheName);
    return (await cache.keys()).map((request) => request.url);
  }, SW_CACHE_NAME);
  expect(urls.some((url) => url.endsWith(`/assets/fonts/inter-latin-400-normal.woff2${FONT_QUERY}`)),
    'Inter woff2 precached').toBe(true);
  expect(urls.some((url) => url.endsWith(`/assets/fonts/jetbrains-mono-latin-400-normal.woff2${FONT_QUERY}`)),
    'JetBrains Mono woff2 precached').toBe(true);
}

test('public pages load bundled fonts with zero off-origin requests', async ({ page }) => {
  const errors = attachDiagnostics(page);
  for (const url of PUBLIC_PAGES) {
    const requests = watchRequests(page);
    await page.goto(url);
    await expectFontsReady(page);
    expect(offOrigin(requests), `${url} off-origin requests`).toEqual([]);
    expectLocalFontRequests(requests);
  }
  expect(errors, 'console errors').toEqual([]);
});

test('dashboard loads bundled fonts, stays local and fits 390px', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page, { name: PROFILE.name, passphrase: PROFILE.passphrase });
  await openDashboard(page);
  await expectFontsReady(page);
  expect(offOrigin(requests), 'dashboard off-origin requests').toEqual([]);
  expectLocalFontRequests(requests);

  await page.setViewportSize({ width: 390, height: 844 });
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(widths.scrollWidth, `dashboard scrollWidth ${widths.scrollWidth} at 390px`)
    .toBeLessThanOrEqual(widths.innerWidth + 1);

  await lockToLogin(page);
  await expectFontsReady(page);
  expect(offOrigin(requests), 'off-origin requests after lock').toEqual([]);
  expect(errors, 'console errors').toEqual([]);
});

test('service worker keeps bundled fonts available offline with zero off-origin requests', async ({ context, page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page, { name: PROFILE.name, passphrase: PROFILE.passphrase });
  await openDashboard(page);
  await expectFontsReady(page);

  // Wait for activation and a controlled page before going offline.
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 });
  expect(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL))
    .toContain('/sw.js');
  await expectFontsCached(page);

  const requests = watchContextRequests(context);
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + PROFILE.name);
    await expectFontsReady(page);
    expect(offOrigin(requests), 'offline off-origin requests').toEqual([]);
    await expectFontsCached(page);
  } finally {
    await context.setOffline(false);
  }
  expect(errors, 'console errors').toEqual([]);
});
