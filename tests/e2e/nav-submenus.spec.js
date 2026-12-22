const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, createProfile, openNavMenu,
} = require('./helpers');

const AXE_SOURCE = require('fs').readFileSync(require('path').join(__dirname, '../../node_modules/axe-core/axe.min.js'), 'utf8');
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const PUBLIC_PAGES = [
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

test.use({ bypassCSP: true });

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async (tags) => window.axe.run(document, {
    runOnly: { type: 'tag', values: tags },
  }), AXE_TAGS);
  const summary = results.violations.map((v) => (
    v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 3).map((n) => (
      n.target.join(' ') + ' — ' + String(n.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

async function expectFitsMobile(page, label) {
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(widths.scrollWidth, `${label} scrollWidth ${widths.scrollWidth} at 390px`)
    .toBeLessThanOrEqual(widths.innerWidth + 1);
}

test('anonymous pages have no signed-in submenu toggles or profile menu', async ({ page }) => {
  const errors = attachDiagnostics(page);
  for (const url of PUBLIC_PAGES) {
    await page.goto(url);
    expect(await page.locator('.nav-dropdown-toggle').count(), `${url} nav-dropdown-toggle count`).toBe(0);
    expect(await page.locator('.account-menu-trigger').count(), `${url} account-menu-trigger count`).toBe(0);
    expect(await page.locator('.nav-submenu').count(), `${url} nav-submenu count`).toBe(0);
  }
  expect(errors).toEqual([]);
});

test('signed-in nav has four destinations and one profile menu', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const labels = await page.locator('.nav-primary a[data-vm-nav="top"]').allInnerTexts();
  expect(labels.map((l) => l.trim())).toEqual(['Home', 'Money', 'Accounts', 'Plan']);
  await expect(page.locator('.nav-dropdown-toggle')).toHaveCount(0);
  await expect(page.locator('.nav-primary a', { hasText: 'Tools' })).toHaveCount(0);
  await openNavMenu(page);
  const items = await page.locator('#navMenuProfile .nav-submenu-body > a, #navMenuProfile .nav-submenu-body > button').allInnerTexts();
  expect(items.map((l) => l.trim())).toEqual(['Documents & backup', 'Calculators', 'Settings', 'Log out']);
  expect(errors).toEqual([]);
});

test('destinations switch screens, mark the current one and keep history', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');
  const link = (screen) => page.locator(`.nav-primary a[data-screen="${screen}"]`);
  await expect(link('overview')).toHaveAttribute('aria-current', 'page');
  await link('money').click();
  await expect(link('money')).toHaveAttribute('aria-current', 'page');
  await expect(link('overview')).not.toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#welcomeTitle')).toHaveText('Money');
  await link('records').click();
  await expect(page.locator('#welcomeTitle')).toHaveText('Accounts');
  await expect(page.locator('#transactionsSection')).toBeVisible();
  await link('planning').click();
  await expect(page.locator('#welcomeTitle')).toHaveText('Plan');
  await expect(page.locator('#screenActionCalculators')).toBeVisible();
  await page.goBack();
  await expect(link('records')).toHaveAttribute('aria-current', 'page');
  await page.goForward();
  await page.click('#screenActionCalculators');
  await expect(page).toHaveURL(/dashboard\/planner\/index\.html$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Calculators' })).toBeVisible();
  await expect(link('planning')).toHaveAttribute('aria-current', 'page');
  expect(errors).toEqual([]);
});

test('Calculators #tool=ppf selects the PPF tab', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/planner/index.html');
  await expect(page.locator('#plannerTab-home-loan')).toHaveAttribute('aria-selected', 'true');
  await page.goto('/dashboard/planner/index.html#tool=ppf');
  await expect(page.locator('#plannerTab-ppf')).toHaveAttribute('aria-selected', 'true');
  expect(errors).toEqual([]);
});

test('profile menu closes on Escape and outside click', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const trigger = page.locator('.account-menu-trigger');
  await openNavMenu(page);
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  await openNavMenu(page);
  await page.mouse.click(5, 400);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await openNavMenu(page);
  await page.click('#vmAcctVault');
  await expect.poll(() => page.evaluate(() => window.VMScreens.current())).toBe('vault');
  await expect(page.locator('#documentVaultSection')).toBeVisible();
  expect(errors).toEqual([]);
});

test('on a phone the destinations are a bottom tab bar that passes axe', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');
  const bar = page.locator('.nav-primary--app');
  const box = await bar.boundingBox();
  expect(box).not.toBeNull();
  expect(box.y + box.height).toBeGreaterThanOrEqual(843);
  for (const a of await page.locator('.nav-primary a[data-vm-nav="top"]').all()) {
    const b = await a.boundingBox();
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  await expectFitsMobile(page, 'dashboard');
  // The floating + sits above the bar, not on it.
  const fab = await page.locator('#vmQuickAddFab').boundingBox();
  expect(fab.y + fab.height).toBeLessThanOrEqual(box.y);
  await page.click('.nav-primary a[data-screen="money"]');
  await expect(page.locator('.nav-primary a[data-screen="money"]')).toHaveAttribute('aria-current', 'page');
  await audit(page, 'phone money screen');
  await openNavMenu(page);
  await audit(page, 'phone profile menu');
  expect(errors).toEqual([]);
});

test('the old Accounts page forwards to the Accounts screen and keeps section links', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');
  await page.goto('/dashboard/accounts/index.html#rulesSection');
  await expect(page).toHaveURL(/dashboard\/index\.html#rulesSection$/);
  await expect.poll(() => page.evaluate(() => window.VMScreens && window.VMScreens.current())).toBe('records');
  await expect(page.locator('#rulesSection')).toBeVisible();
  await page.goto('/dashboard/accounts/index.html');
  await expect(page).toHaveURL(/dashboard\/index\.html#screen=records$/);
  expect(errors).toEqual([]);
});
