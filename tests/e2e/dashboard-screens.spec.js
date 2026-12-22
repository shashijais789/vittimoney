// Dashboard views: Overview is the default signed-in landing, with Money /
// Records / Planning / Vault tabs, an explicit "All sections" single-stream
// mode, legacy #sectionId deep links and the per-tab view preference intact.

const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, createProfile,
} = require('./helpers');

const AXE_SOURCE = require('fs').readFileSync(require('path').join(__dirname, '../../node_modules/axe-core/axe.min.js'), 'utf8');

const DETAIL_SECTIONS = [
  '#accountsSection',
  '#planSetup',
  '#backupCheckSection',
  '#dataSection',
  '#allocationSection',
];
const ALL_SECTIONS = [
  '#overviewSection', '#monthlySnapshots', '#alertsSection', ...DETAIL_SECTIONS,
];

test.use({ bypassCSP: true });

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
  }));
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

test('dashboard opens on overview with detail sections hidden', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  // createProfile opts into "All sections"; clear that preference and any
  // screen hash so this is a genuinely fresh dashboard landing.
  await page.evaluate(() => {
    try { sessionStorage.removeItem('vm_dashboard_view'); } catch (e) { /* file:// */ }
    if (location.hash) {
      history.replaceState(null, '', location.pathname + location.search);
    }
  });
  await page.reload();
  await expect(page.locator('#welcomeTitle')).toBeVisible();

  await expect(page.locator('.nav-primary a[data-screen="overview"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#overviewSection')).toBeVisible();
  for (const id of [...DETAIL_SECTIONS, '#dataCheckSection']) {
    await expect(page.locator(id), id).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('explicit overview screen is calm, complete and local-only', async ({ page }) => {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');

  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + PROFILE.name);
  await expect(page.locator('.nav-primary a[data-screen="overview"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#overviewSection')).toBeVisible();
  await expect(page.locator('#monthlySnapshots')).toBeVisible();
  // The 5 Dec screen model moved alerts to Money; Overview stays a summary.
  await expect(page.locator('#alertsSection')).toBeHidden();
  for (const id of DETAIL_SECTIONS) await expect(page.locator(id)).toBeHidden();
  await expect(page.locator('#dashRail a[href="#rulesSection"]')).toHaveCount(1);
  await expect(page.locator('main svg.spark').first()).toHaveAttribute('id', 'overviewSpark');
  // W4: a fresh profile has a single month of history, so the chart is
  // replaced by an honest "history starts this month" note.
  await expect(page.locator('#overviewHistoryStart')).toBeVisible();

  await page.goto('/dashboard/index.html#screen=money');
  await expect(page.locator('.nav-primary a[data-screen="money"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#alertsSection')).toBeVisible();

  const origin = new URL(page.url()).origin;
  const offOrigin = requests.filter((url) => !url.startsWith(origin));
  expect(offOrigin, 'every request must start with ' + origin).toEqual([]);
  expect(errors).toEqual([]);
});

test('screen tabs switch views and browser history restores them', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');

  await page.click('.nav-primary a[data-screen="money"]');
  await expect(page).toHaveURL(/#screen=money$/);
  await expect(page.locator('#cashflowSection')).toBeVisible();
  await expect(page.locator('#cashflowHealthSection')).toBeVisible();
  await expect(page.locator('#accountsSection')).toBeHidden();
  await expect(page.locator('#overviewSection')).toBeHidden();
  await expect(page.locator('.nav-primary a[data-screen="money"]')).toHaveAttribute('aria-current', 'page');

  await page.click('.nav-primary a[data-screen="planning"]');
  await expect(page).toHaveURL(/#screen=planning$/);
  await expect(page.locator('#planSetup')).toBeVisible();
  await expect(page.locator('#holdingsSection')).toBeVisible();
  await expect(page.locator('#cashflowSection')).toBeHidden();
  await expect(page.locator('#cashflowHealthSection')).toBeHidden();
  await expect(page.locator('.nav-primary a[data-screen="planning"]')).toHaveAttribute('aria-current', 'page');

  // Hash navigation is same-document; the expectations retry until the
  // hashchange listener has applied the restored view (smooth scroll included).
  await page.goBack();
  await expect(page).toHaveURL(/#screen=money$/);
  await expect(page.locator('#cashflowSection')).toBeVisible();
  await expect(page.locator('#planSetup')).toBeHidden();
  await expect(page.locator('.nav-primary a[data-screen="money"]')).toHaveAttribute('aria-current', 'page');
  expect(errors).toEqual([]);
});

test('legacy section deep link selects its screen without rewriting the hash', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');
  await expect(page.locator('.nav-primary a[data-screen="overview"]')).toHaveAttribute('aria-current', 'page');

  await page.goto('/dashboard/index.html#holdingsSection');
  await expect(page).toHaveURL(/#holdingsSection$/);
  await expect(page.locator('.nav-primary a[data-screen="planning"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#holdingsSection')).toBeVisible();
  await expect(page.locator('#overviewSection')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a generated section hash keeps its exact value while switching screen', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');
  await expect(page.locator('.nav-primary a[data-screen="overview"]')).toHaveAttribute('aria-current', 'page');

  await page.evaluate(() => { location.hash = 'budgetSection'; });
  await expect(page).toHaveURL(/#budgetSection$/);
  await expect(page.locator('.nav-primary a[data-screen="money"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#budgetSection')).toBeVisible();
  await expect(page.locator('#overviewSection')).toBeHidden();
  expect(await page.evaluate(() => location.hash)).toBe('#budgetSection');
  expect(errors).toEqual([]);
});

test('all sections restores the legacy single-stream dashboard', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');
  await expect(page.locator('.nav-primary a[data-screen="overview"]')).toHaveAttribute('aria-current', 'page');

  // The visible strip now lists the five live screens; "All sections" remains a
  // supported legacy view reachable through its hash and the VMScreens API.
  await page.evaluate(() => { location.hash = 'screen=all'; });
  await expect(page).toHaveURL(/#screen=all$/);
  await expect.poll(() => page.evaluate(() => window.VMScreens.current())).toBe('all');
  for (const id of ALL_SECTIONS) await expect(page.locator(id)).toBeVisible();

  // Legacy deep links keep the all-sections view; the Dashboard rail is no
  // longer a visible affordance after the five-screen menu simplification.
  await page.evaluate(() => { location.hash = 'rulesSection'; });
  await expect(page).toHaveURL(/#rulesSection$/);
  await expect(page.locator('#rulesSection')).toBeVisible();
  expect(await page.evaluate(() => window.VMScreens.current())).toBe('all');
  expect(errors).toEqual([]);
});

test('overview, money and vault views pass axe', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');
  await expect(page.locator('.nav-primary a[data-screen="overview"]')).toHaveAttribute('aria-current', 'page');
  await audit(page, 'overview screen');

  await page.click('.nav-primary a[data-screen="money"]');
  await expect(page.locator('#cashflowSection')).toBeVisible();
  await audit(page, 'money screen');

  // Documents & backup lives in the profile menu, not the four destinations.
  await page.click('.account-menu-trigger');
  await page.click('#vmAcctVault');
  await expect(page.locator('#dataSection')).toBeVisible();
  await audit(page, 'vault screen');
  expect(errors).toEqual([]);
});

test('overview and detail views fit a 390px screen', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');
  await expect(page.locator('.nav-primary a[data-screen="overview"]')).toHaveAttribute('aria-current', 'page');
  await expectFitsMobile(page, 'overview');

  await page.click('.nav-primary a[data-screen="money"]');
  await expect(page.locator('#cashflowSection')).toBeVisible();
  await expectFitsMobile(page, 'money');
  expect(errors).toEqual([]);
});
