// Public pages: no auth required. Verifies branding, CSP, relative links,
// absence of inline scripts and a clean console on every release.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, stubExternal, createProfileFromLogin } = require('./helpers');

const PAGES = [
  '/index.html',
  '/404.html',
  '/disclaimer.html',
  '/privacy.html',
  '/terms.html',
  '/about/index.html',
  '/tools/index.html',
  '/calculators/fire-number/index.html',
  '/calculators/home-loan/index.html',
  '/calculators/income-tax/index.html',
  '/calculators/other-loan/index.html',
  '/calculators/ppf/index.html',
  '/calculators/sip-goal/index.html',
];

for (const url of PAGES) {
  test(`${url} renders cleanly`, async ({ page }) => {
    const errors = attachDiagnostics(page);
    await stubExternal(page);
    const response = await page.goto(url);
    expect(response.status(), `${url} HTTP status`).toBe(200);

    await expect(page).toHaveTitle(/VittiMoney/);
    await expect(page.locator('a.brand')).toContainText('VittiMoney');
    await expect(page.locator('a.brand')).toHaveAttribute('href', /^(?!\/)/);

    expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').count(), `${url} CSP`).toBe(1);
    expect(await page.locator('script:not([src])').count(), `${url} inline scripts`).toBe(0);
    expect(await page.locator('a[href^="/"], script[src^="/"], link[href^="/"]').count(), `${url} root-absolute links`).toBe(0);
    expect(await page.locator('meta[content^="/"]').count(), `${url} root-absolute meta content`).toBe(0);

    await expect(page.locator('.plan-nav')).toHaveCount(1);
    await expect(page.locator('.plan-nav .nav-dropdown-trigger')).toBeVisible();
    const planAfterTools = await page.evaluate(() => {
      const children = Array.from(document.querySelector('.nav-links').children);
      const tools = children.find((el) => el.tagName === 'A' && el.textContent.trim() === 'Tools');
      const plan = children.find((el) => el.classList.contains('plan-nav'));
      return Boolean(tools && plan && children.indexOf(plan) === children.indexOf(tools) + 1);
    });
    expect(planAfterTools, `${url} Plan nav placement`).toBe(true);

    expect(errors, `${url} console errors`).toEqual([]);
  });
}

// Heading levels must never skip on a rendered page. The 1px clipped headings
// count (they are in the accessibility tree); display:none blocks, such as the
// home-loan Events Summary, do not and must not create a false h1 -> h3 jump.
test('public pages keep headings in sequential order', async ({ page }) => {
  await stubExternal(page);
  for (const url of PAGES) {
    await page.goto(url);
    const jumps = await page.evaluate(() => {
      const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'))
        .filter((el) => el.offsetParent !== null || el.getClientRects().length > 0)
        .map((el) => ({
          level: Number(el.tagName.slice(1)),
          text: el.textContent.trim().slice(0, 60),
        }));
      const bad = [];
      let previous = 0;
      for (const heading of headings) {
        if (heading.level > previous + 1) {
          bad.push(`${previous || 'none'} -> h${heading.level} (${heading.text})`);
        }
        previous = heading.level;
      }
      return bad;
    });
    expect(jumps, `${url} heading order`).toEqual([]);
  }
});

// This legacy URL is a client-side redirect, so it must not be treated as a
// normal rendered page (the generic assertions above would run on Tools).
test('calculators/index.html redirects to /tools/index.html', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/calculators/index.html', { waitUntil: 'domcontentloaded' }).catch((err) => {
    // location.replace while the document is still loading can abort the
    // original navigation in Chromium; the destination is what matters.
    if (!/ERR_ABORTED|interrupted/i.test(String(err.message))) throw err;
  });
  await page.waitForURL(/\/tools\/index\.html$/);
  expect(new URL(page.url()).pathname).toBe('/tools/index.html');
  await expect(page).toHaveTitle(/Tools/);
  expect(errors).toEqual([]);
});

test('public tools page has no horizontal overflow at 390px', async ({ page }) => {
  await stubExternal(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tools/index.html');
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(widths.scrollWidth, `document scrollWidth ${widths.scrollWidth} at 390px`).toBeLessThanOrEqual(widths.innerWidth + 1);
});

test('shareable pages include complete social-preview metadata', async ({ page }) => {
  await stubExternal(page);
  for (const url of [
    '/index.html', '/about/index.html', '/tools/index.html',
    '/calculators/home-loan/index.html', '/privacy.html', '/terms.html', '/disclaimer.html',
    '/login/index.html'
  ]) {
    await page.goto(url);
    await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content', 'https://vittimoney.com/assets/og/og-image.png');
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute('content', '1200');
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute('content', '630');
    await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute(
      'content', 'VittiMoney — your private money workspace');
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
  }
});

test('login page carries safe social metadata with no tracking tokens', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/login/index.html');

  for (const property of ['og:title', 'og:description', 'og:type', 'og:url',
    'og:image', 'og:image:width', 'og:image:height', 'og:image:alt']) {
    await expect(page.locator(`meta[property="${property}"]`)).toHaveCount(1);
  }
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content', 'https://vittimoney.com/assets/og/og-image.png');
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
  expect(await page.locator('meta[content^="/"]').count()).toBe(0);
  expect(errors).toEqual([]);
});

test('PWA manifest and home-screen icon are complete', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/index.html');

  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', 'manifest.webmanifest');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href', 'assets/icon-180.png?v=78');

  const response = await page.request.get('/manifest.webmanifest');
  expect(response.ok(), 'manifest HTTP status').toBe(true);
  const manifest = await response.json();
  expect(manifest.name).toBe('VittiMoney');
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.some((icon) => icon.sizes === '192x192' &&
    icon.src.indexOf('icon-192.png') > -1)).toBe(true);
  expect(manifest.icons.some((icon) => icon.sizes === '512x512' &&
    icon.src.indexOf('icon-512.png') > -1)).toBe(true);
  expect(errors).toEqual([]);
});

test('landing page explains the private workspace and links into it', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/index.html');

  await expect(page).toHaveTitle(/private money workspace/);
  await expect(page.locator('h1')).toContainText('on your device');
  await expect(page.locator('.hero-sub')).toContainText('encrypted workspace');
  await expect(page.locator('.strip-item').nth(1)).toContainText('Real planning');

  const cta = page.locator('.hero-cta a');
  await expect(cta).toHaveCount(2);
  await expect(cta.nth(0)).toContainText('Try a calculator');
  await expect(cta.nth(0)).toHaveAttribute('href', 'tools/index.html');
  await expect(cta.nth(1)).toContainText('Create a profile');
  await expect(cta.nth(1)).toHaveAttribute('href', 'login/index.html');

  await expect(page.locator('.hero-sub')).toContainText('Estimates are for planning, not advice.');
  await expect(page.locator('body')).toContainText('Sample data · Monthly snapshot');
  await expect(page.locator('body')).toContainText('Sample portfolio return');
  await expect(page.locator('body')).toContainText('Illustrative example');
  await expect(page.locator('body')).toContainText('Your calculator entries stay on this device');
  await expect(page.locator('body')).not.toContainText('Nothing you type is sent anywhere');

  await page.setViewportSize({ width: 390, height: 844 });
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(widths.scrollWidth, `landing scrollWidth ${widths.scrollWidth} at 390px`).toBeLessThanOrEqual(widths.innerWidth + 1);
  expect(errors).toEqual([]);
});

test('public Tools and About pages describe calculator entries honestly', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  for (const url of ['/tools/index.html', '/about/index.html']) {
    await page.goto(url);
    await expect(page.locator('body'), `${url} privacy sentence`)
      .toContainText('Your calculator entries stay on this device');
    await expect(page.locator('body'), `${url} no zero-metadata claim`)
      .not.toContainText('Nothing you type is sent anywhere');
  }
  expect(errors).toEqual([]);
});

test('protected dashboard redirects to login with a safe return path', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/dashboard/index.html');
  await page.waitForURL(/\/login\/index\.html\?redirect=/);
  expect(page.url()).toContain(encodeURIComponent('/dashboard/index.html'));
  await expect(page.locator('#unlockPass')).toBeVisible();
  expect(errors).toEqual([]);
});

test('external redirect parameter cannot leave the site', async ({ page }) => {
  await stubExternal(page);
  await page.goto('/login/index.html?redirect=https%3A%2F%2Fexample.com%2Fsteal');
  // Use the shared lifecycle helper so the mandatory recovery confirmation is
  // completed before onboarding, exactly as a real new user experiences it.
  await createProfileFromLogin(page, { name: 'Redirect Test', passphrase: '12345678' });
  await page.waitForURL(/\/dashboard\/index\.html/);
  expect(new URL(page.url()).origin).toBe(new URL('/', page.url()).origin);
});
