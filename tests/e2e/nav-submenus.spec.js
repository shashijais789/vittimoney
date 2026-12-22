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

test('signed-in nav still has exactly Dashboard, Accounts, Planner and the expected submenus', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const labels = await page.locator('.nav-primary a[data-vm-nav="top"]').evaluateAll((els) => els.map((el) => el.textContent.trim()));
  expect(labels).toEqual(['Dashboard', 'Accounts', 'Planner']);

  // aria-controls
  const dashToggle = page.locator('.nav-dropdown-wrap').filter({ has: page.locator('a[data-vm-nav="top"]:has-text("Dashboard")') }).locator('.nav-dropdown-toggle');
  await expect(dashToggle).toHaveAttribute('aria-controls', 'navMenuDashboard');
  await expect(page.locator('#navMenuDashboard')).toHaveCount(1);
  const accToggle = page.locator('.nav-dropdown-wrap').filter({ has: page.locator('a[data-vm-nav="top"]:has-text("Accounts")') }).locator('.nav-dropdown-toggle');
  await expect(accToggle).toHaveAttribute('aria-controls', 'navMenuAccounts');
  await expect(page.locator('#navMenuAccounts')).toHaveCount(1);
  const planToggle = page.locator('.nav-dropdown-wrap').filter({ has: page.locator('a[data-vm-nav="top"]:has-text("Planner")') }).locator('.nav-dropdown-toggle');
  await expect(planToggle).toHaveAttribute('aria-controls', 'navMenuPlanner');
  await expect(page.locator('#navMenuPlanner')).toHaveCount(1);
  const profileBtn = page.locator('.account-menu-trigger');
  await expect(profileBtn).toHaveAttribute('aria-controls', 'navMenuProfile');
  await expect(profileBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(profileBtn).not.toHaveAttribute('aria-haspopup');
  await expect(page.locator('#navMenuProfile')).toHaveCount(1);

  // Open Dashboard submenu. The 5 Dec simplification lists the five screen
  // views here; the on-page screen tab strip and dashRail are separate now.
  await openNavMenu(page, 'Dashboard');
  const dashMenu = page.locator('#navMenuDashboard');
  await expect(dashMenu).toBeVisible();
  const views = await dashMenu.locator('.nav-submenu-body a').evaluateAll((els) => els.map((el) => ({
    label: el.textContent.trim(),
    href: el.getAttribute('href'),
  })));
  expect(views.map((v) => v.label)).toEqual(['Overview', 'Money', 'Planning', 'Records', 'Vault']);
  for (const view of views) {
    expect(view.href, view.label).toMatch(/dashboard\/index\.html#screen=(overview|money|planning|records|vault)$/);
  }
  await page.keyboard.press('Escape');

  // Accounts submenu
  await openNavMenu(page, 'Accounts');
  const accMenu = page.locator('#navMenuAccounts');
  await expect(accMenu).toBeVisible();
  await expect(accMenu.locator('a[href*="accounts/index.html#transactionsSection"]')).toBeVisible();
  await expect(accMenu.locator('a[href*="accounts/index.html#dataSection"]')).toBeVisible();
  await page.keyboard.press('Escape');

  // Planner submenu
  await openNavMenu(page, 'Planner');
  const planMenu = page.locator('#navMenuPlanner');
  await expect(planMenu).toBeVisible();
  await expect(planMenu.locator('a[href*="planner/index.html#tool=ppf"]')).toBeVisible();
  await expect(planMenu.locator('a[href*="dashboard/index.html#goalsSection"]')).toBeVisible();
  await expect(planMenu.locator('a[href*="dashboard/index.html#loansSection"]')).toBeVisible();
  await expect(planMenu.locator('a[href*="dashboard/index.html#holdingsSection"]')).toBeVisible();
  await expect(planMenu.locator('a[href*="dashboard/index.html#debtPlannerSection"]')).toBeVisible();
  await expect(planMenu.locator('a[href*="dashboard/index.html#scenarioSection"]')).toBeVisible();
  await expect(planMenu.locator('a[href*="dashboard/index.html#taxPlannerSection"]')).toBeVisible();
  await expect(planMenu.locator('a[href*="dashboard/index.html#paceSection"]')).toBeVisible();
  await expect(planMenu.locator('a[href*="dashboard/index.html#allocationSection"]')).toBeVisible();
  await expect(planMenu.locator('a[href*="planner/index.html#myToolsSection"]')).toBeVisible();
  await page.keyboard.press('Escape');

  expect(errors).toEqual([]);
});

test('profile menu contains exactly Settings / Log out and opens settings', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await openNavMenu(page, 'Profile');
  const profileBtn = page.locator('.account-menu-trigger');
  await expect(profileBtn).toHaveAttribute('aria-label', new RegExp(`${PROFILE.name} account menu`, 'i'));
  const menuBtns = page.locator('#navMenuProfile .nav-submenu-body button');
  await expect(menuBtns).toHaveCount(2);
  await expect(menuBtns.nth(0)).toHaveText('Settings');
  await expect(menuBtns.nth(1)).toHaveText('Log out');
  const aria = await profileBtn.getAttribute('aria-label');
  expect(aria.toLowerCase()).not.toContain('dashboard navigation');

  // The one Settings entry focuses the name field, then returns focus to the
  // menu trigger on Escape (nothing was edited, so it closes straight away).
  await page.click('#vmAcctSettings');
  await expect(page.locator('#vmSettingsModal')).toBeVisible();
  await expect(page.locator('#vmSetName')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#vmSettingsModal')).toBeHidden();
  await expect(page.locator('.account-menu-trigger')).toBeFocused();

  // Log out
  await openNavMenu(page, 'Profile');
  await page.click('#vmAcctLogout');
  await page.waitForURL(/\/login\/index\.html/);
  await expect(page.locator('#unlockPass')).toBeVisible();

  expect(errors).toEqual([]);
});

test('Planner submenu #tool=ppf selects the PPF tab', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/planner/index.html');
  await expect(page.locator('#plannerTab-home-loan')).toHaveAttribute('aria-selected', 'true');

  await openNavMenu(page, 'Planner');
  await page.click('.nav-submenu a[href*="#tool=ppf"]');
  await expect(page.locator('#plannerTab-ppf')).toHaveAttribute('aria-selected', 'true');
  expect(errors).toEqual([]);
});

test('Planner submenu Goal planner link lands on dashboard goals section', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/planner/index.html');
  await page.evaluate(() => {
    try { sessionStorage.setItem('vm_dashboard_view', 'overview'); } catch (e) { /* ignore */ }
  });
  await openNavMenu(page, 'Planner');
  await page.click('#navMenuPlanner a[href*="dashboard/index.html#goalsSection"]');
  await page.waitForURL(/\/dashboard\/index\.html#goalsSection/);
  await expect(page.locator('#goalsSection')).toBeVisible();
  expect(errors).toEqual([]);
});

test('submenu Escape and outside click close behavior works', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await openNavMenu(page, 'Dashboard');
  await page.keyboard.press('Escape');
  await expect(page.locator('.nav-dropdown-toggle[aria-expanded="true"]')).toHaveCount(0);

  await openNavMenu(page, 'Accounts');
  await page.mouse.click(10, 10);
  await expect(page.locator('.nav-dropdown-toggle[aria-expanded="true"]')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('nav submenus are accessible and fit at 390px', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await createProfile(page);
  const vw = page.viewportSize().width;

  await openNavMenu(page, 'Dashboard');
  const dashMenu = page.locator('#navMenuDashboard');
  await expect(dashMenu).toBeVisible();
  let box = await dashMenu.boundingBox();
  expect(box).toBeTruthy();
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  await audit(page, 'dashboard submenu');
  await expectFitsMobile(page, 'dashboard submenu');
  await page.keyboard.press('Escape');

  await openNavMenu(page, 'Accounts');
  const accMenu = page.locator('#navMenuAccounts');
  await expect(accMenu).toBeVisible();
  box = await accMenu.boundingBox();
  expect(box).toBeTruthy();
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  await expectFitsMobile(page, 'accounts submenu');
  await page.keyboard.press('Escape');

  await openNavMenu(page, 'Planner');
  const planMenu = page.locator('#navMenuPlanner');
  await expect(planMenu).toBeVisible();
  box = await planMenu.boundingBox();
  expect(box).toBeTruthy();
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  await expectFitsMobile(page, 'planner submenu');
  await page.keyboard.press('Escape');

  await openNavMenu(page, 'Profile');
  const profMenu = page.locator('#navMenuProfile');
  await expect(profMenu).toBeVisible();
  box = await profMenu.boundingBox();
  expect(box).toBeTruthy();
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  await audit(page, 'profile menu');
  await expectFitsMobile(page, 'profile menu');

  expect(errors).toEqual([]);
});

test('primary Dashboard link navigates at 390px from Accounts page', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await createProfile(page);
  await page.goto('/dashboard/accounts/index.html');
  await expect(page.locator('.nav-primary a[data-vm-nav="top"]:has-text("Dashboard")')).toBeVisible();
  await page.click('.nav-primary a[data-vm-nav="top"]:has-text("Dashboard")');
  await page.waitForURL(/\/dashboard\/index\.html/);
  expect(errors).toEqual([]);
});

test('nav controls fit within 390px viewport', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await createProfile(page);
  const vw = page.viewportSize().width;
  const links = page.locator('.nav-primary a[data-vm-nav="top"]');
  await expect(links).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    const box = await links.nth(i).boundingBox();
    expect(box, `primary link ${i} box`).toBeTruthy();
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  }
  const toggles = page.locator('.nav-dropdown-toggle');
  await expect(toggles).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    const box = await toggles.nth(i).boundingBox();
    expect(box, `toggle ${i} box`).toBeTruthy();
    expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  }
  const profile = page.locator('.account-menu-trigger');
  await expect(profile).toBeVisible();
  const pbox = await profile.boundingBox();
  expect(pbox).toBeTruthy();
  expect(pbox.x + pbox.width).toBeLessThanOrEqual(vw + 1);
  expect(errors).toEqual([]);
});
