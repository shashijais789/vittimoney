// Public pages: no auth required. Verifies branding, CSP, relative links,
// absence of inline scripts and a clean console on every release.

const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, stubExternal, createProfileFromLogin, confirmMessage, answerConfirm,
} = require('./helpers');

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

    // Public nav is deliberately small: Tools only, no account links and
    // no duplicate Plan dropdown. About lives in the footer.
    await expect(page.locator('.plan-nav')).toHaveCount(0);
    const tools = page.locator('.nav-primary a[data-vm-nav="top"]').filter({ hasText: 'Tools' });
    await expect(tools).toHaveCount(1);
    await expect(tools).toBeVisible();
    await expect(tools).toHaveAttribute('href', /tools\/index\.html$/);
    await expect(page.locator('.nav-links a').filter({ hasText: 'About' })).toHaveCount(0);
    await expect(page.locator('footer a').filter({ hasText: 'About' })).toHaveCount(1);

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

// 12-03 #35: search and category chips are a large-catalogue affordance. The
// markup ships hidden, so a short list (and a JS-off browser) shows the plain
// grid; tools-filter.js only reveals the controls past eight tools.
test('tools filters appear only when the catalogue exceeds eight tools', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/tools/index.html');

  const panel = page.locator('[data-tools-filter]');
  const catalogued = await page.locator('[data-tool-card]').count();
  expect(catalogued, 'tools catalogue size').toBeGreaterThan(0);

  if (catalogued <= 8) {
    await expect(panel, 'small catalogue keeps controls hidden').toBeHidden();
    await expect(page.locator('#toolsSearch')).toBeHidden();
    await expect(page.locator('.tools-chips')).toBeHidden();
    await expect(page.locator('[data-tool-card]:visible')).toHaveCount(catalogued);
  } else {
    await expect(panel).toBeVisible();
    await expect(page.locator('#toolsSearch')).toBeVisible();
  }

  // Grow the catalogue past the threshold and re-run the same script: the
  // visibility rule is the count, not the page.
  await page.evaluate(() => {
    const grid = document.querySelector('.grid');
    const sample = grid.querySelector('[data-tool-card]');
    for (let i = 0; i < 9; i += 1) {
      grid.appendChild(sample.cloneNode(true));
    }
    const script = document.createElement('script');
    script.src = '../assets/js/tools-filter.js';
    document.head.appendChild(script);
  });

  await expect(panel).toBeVisible();
  await expect(page.locator('#toolsSearch')).toBeVisible();
  await expect(page.locator('#toolsSearch')).toHaveAccessibleName('Search tools');
  await expect(page.locator('.filter-chip[data-filter="all"]')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('.filter-chip[data-filter="planner"]').click();
  await expect(page.locator('.filter-chip[data-filter="planner"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.filter-chip[data-filter="all"]')).toHaveAttribute('aria-pressed', 'false');
  const filtered = await page.locator('[data-tool-card]:visible').evaluateAll(
    (cards) => cards.map((card) => card.getAttribute('data-cat')));
  expect(filtered.length).toBeGreaterThan(0);
  expect(filtered.every((category) => category === 'planner')).toBe(true);

  await page.fill('#toolsSearch', 'fire');
  await expect(page.locator('[data-tool-card]:visible')).toHaveCount(1);
  await expect(page.locator('[data-tool-card]:visible h3')).toContainText('FIRE');
  await expect(page.locator('.tools-filter-status')).toContainText('Showing 1 of');

  await page.fill('#toolsSearch', 'no-tool-matches-this');
  await expect(page.locator('[data-tool-card]:visible')).toHaveCount(0);
  await expect(page.locator('.tools-filter-status')).toContainText('Showing 0 of');
  await expect(page.locator('.group-head:visible')).toHaveCount(0);

  expect(errors).toEqual([]);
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
    'href', 'assets/icon-180.png?v=105');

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
  await expect(cta.nth(0)).toContainText('See your money picture');
  await expect(cta.nth(0)).toHaveAttribute('href', 'login/index.html?mode=create');
  await expect(cta.nth(1)).toContainText('Try a calculator');
  await expect(cta.nth(1)).toHaveAttribute('href', 'tools/index.html');

  // The hero mock's ₹ figure is labelled as a sample, not live data.
  const caption = page.locator('.dash-caption');
  await expect(caption).toHaveCount(1);
  await expect(caption).toBeVisible();
  await expect(caption).toContainText('not live data');
  await expect(page.locator('.dash-value')).toContainText('₹1,24,500');

  await expect(page.locator('.hero-sub')).toContainText('Estimates are for planning.');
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

test('homepage primary CTA opens the create form, while direct login shows unlock', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/index.html');

  const cta = page.locator('.hero-cta a').filter({ hasText: 'See your money picture' });
  await expect(cta).toHaveAttribute('href', 'login/index.html?mode=create');
  await cta.click();
  await page.waitForURL(/\/login\/index\.html\?mode=create$/);
  await expect(page.locator('#authCard h1')).toHaveText('Create your profile');
  await expect(page.locator('#createForm')).toBeVisible();
  await expect(page.locator('#unlockPass')).toHaveCount(0);

  await page.goto('/login/index.html');
  await expect(page.locator('#authCard h1')).toHaveText('Welcome back');
  await expect(page.locator('#unlockPass')).toBeVisible();
  await expect(page.locator('#createForm')).toHaveCount(0);

  // `mode` is read independently of other query params such as `redirect`.
  await page.goto('/login/index.html?redirect=%2Ftools%2Findex.html&mode=create');
  await expect(page.locator('#authCard h1')).toHaveText('Create your profile');
  await expect(page.locator('#createForm')).toBeVisible();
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

test('privacy copy never claims a prefilled credential and states the encryption consequence', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);

  // The hardcoded 00000000 prefill and the mobile-OTP/recovery promises are
  // gone from the product, so no trust page may still advertise them.
  const FORBIDDEN = ['00000000', 'prefilled', 'default passphrase', 'mobile otp', 'recovery phrase option', 'recovery phrase mode'];
  for (const url of ['/privacy.html', '/disclaimer.html']) {
    await page.goto(url);
    const copy = (await page.locator('body').textContent()).toLowerCase();
    for (const phrase of FORBIDDEN) {
      expect(copy, `${url} must not claim "${phrase}"`).not.toContain(phrase);
    }
    expect(copy, `${url} states the encryption consequence`).toContain('cannot reset');
  }

  // Create and unlock both warn that the passphrase cannot be reset.
  await page.goto('/login/index.html');
  await expect(page.locator('#authCard')).toContainText(/cannot reset/i);
  await page.click('#showCreate');
  await expect(page.locator('#createForm')).toBeVisible();
  await expect(page.locator('#authCard')).toContainText(/cannot reset/i);
  await expect(page.locator('#authCard')).not.toContainText(/default passphrase/i);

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

test('deleting local insights asks inside the shared dialog', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/privacy.html');
  const status = page.locator('#insightsStatus');
  await expect(status).toContainText('Off.');

  await page.click('#insightsToggleBtn');
  await expect(status).toContainText('On.');

  // Cancel keeps the local insights and their consent untouched.
  await page.click('#clearInsightsBtn');
  expect(await confirmMessage(page))
    .toBe('Delete all anonymous insights stored on this device?');
  await answerConfirm(page, { accept: false });
  await expect(status).toContainText('On.');

  // Accept deletes them and turns the local insight store back off.
  await page.click('#clearInsightsBtn');
  await answerConfirm(page);
  await expect(status).toContainText('Off.');
  expect(errors).toEqual([]);
});
