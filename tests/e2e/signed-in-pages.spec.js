// Three signed-in destinations: a health-first Dashboard, one Accounts page
// for every financial record, and one Planner page that switches calculators
// in place and saves runs for later comparison with actuals.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const AXE_SOURCE = require('fs').readFileSync(
  require('path').join(__dirname, '../../node_modules/axe-core/axe.min.js'), 'utf8');

test.use({ bypassCSP: true });

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
  }));
  const summary = results.violations.map((v) => (
    v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 3).map((n) => (
      n.target.join(' ') + ' — ' + String(n.failureSummary || '').replace(/\n/g, ' ')
    )).join('; ')
  ));
  expect(summary, label + ' accessibility').toEqual([]);
}

test('signed-in nav has exactly four destinations in the right order', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const links = page.locator('.nav-primary a[data-vm-nav="top"]');
  await expect(links).toHaveCount(4);
  expect(await links.evaluateAll((els) => els.map((el) => el.textContent.trim())))
    .toEqual(['Home', 'Money', 'Accounts', 'Plan']);
  const screens = ['overview', 'money', 'records', 'planning'];
  for (let i = 0; i < 4; i += 1) {
    await expect(links.nth(i)).toHaveAttribute('href', new RegExp('dashboard/index\\.html#screen=' + screens[i] + '$'));
  }
  expect(errors).toEqual([]);
});

test('dashboard landing leads with financial health', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  // createProfile opts into "All sections"; drop that preference and any
  // screen hash, then reload for a genuinely fresh signed-in landing.
  await page.evaluate(() => {
    try { sessionStorage.removeItem('vm_dashboard_view'); } catch (e) { /* file:// */ }
    if (location.hash) {
      history.replaceState(null, '', location.pathname + location.search);
    }
  });
  await page.reload();
  await expect(page.locator('#welcomeTitle')).toBeVisible();

  // Health is the landing view itself, not merely the first block of a long
  // single-stream page.
  await expect(page.locator('.nav-primary a[data-screen="overview"]')).toHaveAttribute('aria-current', 'page');
  for (const id of ['#overviewSection', '#overviewNetWorth', '#monthlySnapshots',
    '#overviewSaved', '#overviewEmi', '#kpiSavingsRate', '#kpiEmiCount', '#overviewNext']) {
    await expect(page.locator(id), id).toBeVisible();
  }
  for (const id of ['#cashflowSection', '#accountsSection', '#transactionsSection',
    '#planSetup', '#holdingsSection', '#loansSection', '#goalsSection',
    '#backupCheckSection', '#dataCheckSection']) {
    await expect(page.locator(id), id).toBeHidden();
  }
  const healthBeforeRecords = await page.evaluate(() => {
    const main = document.querySelector('main');
    const ids = Array.from(main.children).map((el) => el.id);
    return ids.indexOf('overviewSection') < ids.indexOf('accountsSection')
      && ids.indexOf('overviewSection') < ids.indexOf('planSetup');
  });
  expect(healthBeforeRecords).toBe(true);
  await audit(page, 'dashboard');
  expect(errors).toEqual([]);
});

test('Accounts holds money records and Plan holds the plan, without repeats', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');
  await page.click('.nav-primary a[data-screen="records"]');
  for (const id of ['#accountsSection', '#transactionsSection', '#importsSection', '#rulesSection']) {
    await expect(page.locator(id), id).toBeVisible();
  }
  for (const id of ['#overviewSection', '#planSetup', '#holdingsSection', '#loansSection', '#goalsSection', '#documentVaultSection']) {
    await expect(page.locator(id), id).toBeHidden();
  }
  await audit(page, 'accounts screen');
  await page.click('.nav-primary a[data-screen="planning"]');
  for (const id of ['#planSetup', '#editSnapshotBtn', '#holdingsSection', '#loansSection', '#goalsSection']) {
    await expect(page.locator(id), id).toBeVisible();
  }
  await expect(page.locator('#accountsSection')).toBeHidden();
  await audit(page, 'plan screen');
  expect(errors).toEqual([]);
});

test('planner switches calculators in place with save available', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=planning');
  await page.click('#screenActionCalculators');

  await expect(page).toHaveURL(/\/dashboard\/planner\/index\.html/);
  // The Planner owns the calculator workspace and its saved runs; the plan
  // detail sections stay on the Dashboard Planning screen.
  await expect(page.locator('#planSetup')).toBeHidden();
  await expect(page.locator('#myToolsSection')).toBeVisible();
  await expect(page.locator('.planner-tabs [role="tab"]')).toHaveCount(6);
  await expect(page.locator('#plannerFrame'))
    .toHaveAttribute('src', /home-loan\/index\.html\?embed=1/);

  const frame = page.frameLocator('#plannerFrame');
  await expect(frame.locator('#saveBtn')).toBeVisible();
  await expect(frame.locator('#calculate')).toBeVisible();
  // The embedded calculator drops its own chrome so the Planner stays one page.
  await expect(frame.locator('nav').first()).toBeHidden();

  await page.click('#plannerTab-sip-goal');
  await expect(page.locator('#plannerFrame'))
    .toHaveAttribute('src', /sip-goal\/index\.html\?embed=1/);
  await expect(page).toHaveURL(/\/dashboard\/planner\/index\.html/);
  await expect(frame.locator('#saveBtn')).toBeVisible();

  await audit(page, 'planner');
  expect(errors).toEqual([]);
});

test('saving inside the embedded calculator refreshes planner runs in place', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=planning');
  await page.click('#screenActionCalculators');
  await expect(page).toHaveURL(/\/dashboard\/planner\/index\.html$/);

  const before = await page.locator('#planRuns [data-run-id]').count();
  const frame = page.frameLocator('#plannerFrame');
  await frame.locator('#amount').fill('4000000');
  await frame.locator('#rate').fill('8.5');
  await frame.locator('#years').fill('20');
  await frame.locator('#startDate').fill('2024-04-05');
  await frame.locator('#saveBtn').click();
  await expect(frame.locator('#planStatus')).toContainText('Saved to your dashboard');
  await expect(page.locator('#planRuns [data-run-id]')).toHaveCount(before + 1);
  await expect(page.locator('#planRuns [data-run-id]').first()).toContainText('Home loan');
  await expect(page).toHaveURL(/\/dashboard\/planner\/index\.html$/);
  expect(errors).toEqual([]);
});

test('primary destinations stay reachable at 390px', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await stubExternal(page);

  await page.goto('/index.html');
  const publicPrimary = page.locator('.nav-primary a[data-vm-nav="top"]');
  await expect(publicPrimary).toHaveCount(1);
  await expect(publicPrimary.first()).toBeVisible();

  await createProfile(page);
  const signedPrimary = page.locator('.nav-primary a[data-vm-nav="top"]');
  await expect(signedPrimary).toHaveCount(4);
  for (let i = 0; i < 4; i += 1) {
    await expect(signedPrimary.nth(i), 'nav destination ' + i).toBeVisible();
  }
  const fits = await page.evaluate(() => (
    document.documentElement.scrollWidth <= window.innerWidth + 1
  ));
  expect(fits).toBe(true);
  expect(errors).toEqual([]);
});

test('new workspace pages gate anonymous deep links', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);

  for (const [path, target] of [
    ['/dashboard/accounts/index.html', '/dashboard/index.html#screen=records'],
    ['/dashboard/planner/index.html', '/dashboard/planner/index.html']
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login\/index\.html\?redirect=/);
    expect(new URL(page.url()).searchParams.get('redirect')).toContain(target);
  }
  expect(errors).toEqual([]);
});

test('shared section links are rebased on nested workspace pages', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.goto('/dashboard/planner/index.html');
  // Shared section markup is rebased for the nested page.
  await expect(page.locator('#screenActionCalculators')).toHaveAttribute('href', '../planner/index.html');
  await expect(page.locator('#planRuns')).toHaveAttribute('data-open-base', '../tools/');
  expect(errors).toEqual([]);
});

test('signed-in pages show the same four trust footer links', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const expected = [
    ['About', 'about/index.html'],
    ['Disclaimer', 'disclaimer.html'],
    ['Privacy', 'privacy.html'],
    ['Terms', 'terms.html'],
  ];
  const paths = [
    '/dashboard/index.html',
    '/dashboard/planner/index.html',
    '/dashboard/add/index.html',
    '/dashboard/tools/fire-number/index.html',
    '/dashboard/tools/home-loan/index.html',
    '/dashboard/tools/income-tax/index.html',
    '/dashboard/tools/other-loan/index.html',
    '/dashboard/tools/ppf/index.html',
    '/dashboard/tools/sip-goal/index.html',
  ];
  for (const path of paths) {
    await page.goto(path);
    const footer = page.locator('footer');
    await expect(footer).toBeVisible();
    const links = footer.locator('a');
    await expect(links).toHaveCount(4);
    expect(await links.evaluateAll((els) => els.map((el) => el.textContent.trim())))
      .toEqual(expected.map(([label]) => label));
    // Each extra path segment needs one more "../" to reach the site root.
    const depth = new URL(page.url()).pathname.split('/').filter(Boolean).length;
    const prefix = '../'.repeat(depth - 1);
    const hrefs = expected.map(([, target]) => prefix + target);
    expect(await links.evaluateAll((els) => els.map((el) => el.getAttribute('href'))))
      .toEqual(hrefs);
    await expect(footer.locator('.footer-top span').nth(1))
      .toHaveText('vittimoney.com · © 2026 VittiMoney');
    await expect(footer.locator('.foot-note'))
      .toHaveText('Estimates are for planning, not financial advice.');
    // The shared footer is a sibling of <main>, never nested inside it.
    expect(await footer.evaluate((el) => el.parentElement.tagName)).toBe('BODY');
    const responses = await Promise.all(hrefs.map((href) =>
      page.request.get(new URL(href, page.url()).toString())));
    responses.forEach((response, i) => {
      expect(response.status(), path + ' → ' + hrefs[i]).toBe(200);
    });
  }
  expect(errors).toEqual([]);
});
