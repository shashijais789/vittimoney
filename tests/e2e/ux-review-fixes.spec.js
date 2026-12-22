// Fixes from docs/ux-review-2026-12-03.md that are safe to ship in v98:
// explained sign-outs, the shared login footer, Tools naming, screen titles,
// real next-action shortcuts, a usable Settings deep link, focused Accounts
// layout, direct calculator links and honest FIRE/data-check wording.

const { test, expect } = require('@playwright/test');
const { PROFILE, attachDiagnostics, createProfile, addAccount } = require('./helpers');

test.use({ bypassCSP: true });

async function freshDashboard(page, screen) {
  await createProfile(page);
  await page.evaluate(() => {
    try { sessionStorage.removeItem('vm_dashboard_view'); } catch (e) { /* file:// */ }
  });
  await page.goto('/dashboard/index.html#screen=' + screen);
  await expect(page.locator('#welcomeTitle')).toBeVisible();
}

test('login explains idle sign-out and an apply-to-plan redirect', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await page.goto('/login/index.html?redirect=%2Fdashboard%2Findex.html&reason=idle');
  await expect(page.locator('#authCard')).toContainText(
    'You were signed out after 30 minutes of inactivity. Unlock to continue.');

  await page.goto('/login/index.html?redirect=%2Fcalculators%2Fincome-tax%2Findex.html&reason=apply');
  await expect(page.locator('#authCard')).toContainText(
    'Sign in to apply this calculator result to your plan.');

  await expect(page.locator('footer .footer-inner')).toBeVisible();
  await expect(page.locator('footer a')).toHaveText(['About', 'Disclaimer', 'Privacy', 'Terms']);
  expect(errors).toEqual([]);
});

test('each dashboard view has its own heading and description', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await freshDashboard(page, 'overview');
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + PROFILE.name);

  const titles = [
    ['money', 'Money', 'What you can spend, your budget and what needs attention.'],
    ['records', 'Accounts', 'Balances, transactions, imports and rules.'],
    ['planning', 'Plan', 'Your plan, goals, loans and investments.'],
    ['vault', 'Documents & backup', 'Documents, backups and local data checks.']
  ];
  for (const [screen, title, sub] of titles) {
    await page.goto('/dashboard/index.html#screen=' + screen);
    await expect(page.locator('#welcomeTitle')).toHaveText(title);
    await expect(page.locator('#welcomeSub')).toHaveText(sub);
  }

  await page.goto('/dashboard/index.html#screen=overview');
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + PROFILE.name);
  expect(errors).toEqual([]);
});

test('Record transaction opens the transaction modal on Records', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await freshDashboard(page, 'overview');
  // The shortcut only appears once the profile has an account but no entries.
  await page.goto('/dashboard/index.html#screen=records');
  await addAccount(page);
  await page.goto('/dashboard/index.html#screen=overview');
  await page.reload();
  await expect(page.locator('#welcomeTitle')).toBeVisible();

  const shortcut = page.locator('#overviewNextCards a').filter({ hasText: 'Record transaction' });
  await expect(shortcut).toBeVisible();
  await shortcut.click();

  await expect(page.locator('.vm-modal[hidden]')).toHaveCount(0);
  await expect(page.locator('.vm-modal [role="dialog"]')).toBeVisible();
  await expect(page.locator('#txAmount')).toBeVisible();
  await expect(page.locator('.nav-primary a[data-screen="records"]'))
    .toHaveAttribute('aria-current', 'page');
  expect(errors).toEqual([]);
});

test('Settings snapshot link closes the dialog and opens the editor', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await freshDashboard(page, 'overview');
  // One Settings entry lives in the account menu.
  await page.click('.account-menu-trigger');
  await page.click('#vmAcctSettings');
  await expect(page.locator('#vmSettingsModal')).toBeVisible();
  await expect(page.locator('#vmSetDone')).toHaveText('Close');
  await expect(page.locator('#vmSettingsModal')).toContainText('Theme and currency apply immediately');

  await page.click('#vmSnapshotLink');
  await expect(page.locator('#vmSettingsModal')).toBeHidden();
  await expect(page).toHaveURL(/#planSetup$/);
  await expect(page.getByRole('dialog', { name: 'Edit money snapshot' })).toBeVisible();
  await expect(page.locator('#planSetupForm')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Accounts heading is inside the container; Calculators lives on Plan, not the Vault', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await freshDashboard(page, 'records');
  const headingX = await page.locator('#welcomeTitle')
    .evaluate((el) => el.getBoundingClientRect().left);
  expect(headingX, 'Accounts heading must be inset with the cards').toBeGreaterThanOrEqual(8);

  await page.goto('/dashboard/index.html#screen=vault');
  await expect(page.locator('.dash-actions a', { hasText: 'Calculators' })).toHaveCount(0);
  await page.goto('/dashboard/index.html#screen=planning');
  await expect(page.locator('#screenActionCalculators')).toHaveAttribute('href', 'planner/index.html');
  expect(errors).toEqual([]);
});

test('FIRE glossary labels and corpus note are visible', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await page.goto('/calculators/fire-number/index.html');
  await expect(page.getByText('Lifestyle', { exact: true })).toBeVisible();
  await expect(page.getByText('Safe withdrawal rate', { exact: true })).toBeVisible();

  await freshDashboard(page, 'planning');
  // W8 moved "Desired vs actual" out of the Overview plan summary and onto
  // Planning; the corpus note travels with that card.
  await expect(page.locator('#planGapCard')).toContainText(
    'Current corpus is your recorded investments');
  expect(errors).toEqual([]);
});

test('Data Check explains what its record count includes', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await freshDashboard(page, 'vault');
  await expect(page.locator('#dataCheckNote')).toContainText(
    'Counts accounts, transactions and snapshots.');
  expect(errors).toEqual([]);
});
