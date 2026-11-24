// Workstream C/D: public calculators stay public, account tools are gated,
// saved runs are actionable, and focused add pages write to the dashboard.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

async function saveFireRun(page, { age = '33', retire = '47', expenses = '72000' } = {}) {
  await page.goto('/calculators/fire-number/index.html');
  await page.fill('#curAge', age);
  await page.fill('#retAge', retire);
  await page.fill('#expenses', expenses);
  await page.click('#calculate');
  await expect(page.locator('#results')).toHaveClass(/show/);
  await expect(page.locator('#planStatus')).toContainText('Saved to your dashboard');
}

test('public tools stay anonymous while account pages redirect to login', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);

  await page.goto('/tools/index.html');
  await expect(page.locator('h1')).toHaveText('Tools');
  await expect(page.locator('.account-crosslink a').first()).toHaveAttribute('href', '../dashboard/tools/index.html');

  await page.goto('/calculators/fire-number/index.html');
  await expect(page.locator('#calculate')).toBeVisible();

  await page.goto('/dashboard/tools/index.html');
  await expect(page).toHaveURL(/\/login\/index\.html\?redirect=/);
  let redirect = new URL(page.url()).searchParams.get('redirect');
  expect(redirect).toContain('/dashboard/tools/index.html');

  await page.goto('/dashboard/add/index.html?type=home-loan');
  await expect(page).toHaveURL(/\/login\/index\.html\?redirect=/);
  redirect = new URL(page.url()).searchParams.get('redirect');
  expect(redirect).toContain('type=home-loan');
  expect(redirect).toContain('/dashboard/add/index.html');
  expect(errors).toEqual([]);
});

test('signed-in hub lists all six tools and the Plan menu links to My tools', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/tools/index.html');

  await expect(page.locator('h1')).toHaveText('My tools');
  await expect(page.locator('.card-link')).toHaveCount(6);
  for (const tool of ['home-loan', 'other-loan', 'income-tax', 'sip-goal', 'ppf', 'fire-number']) {
    await expect(page.locator(`.card-link[href="${tool}/index.html"]`)).toHaveCount(1);
  }

  await page.click('.plan-nav .nav-dropdown-trigger');
  await expect(page.locator('#planMenu')).toBeVisible();
  await expect(page.locator('#planMenu a', { hasText: 'My tools' })).toHaveAttribute('href', /(?:^|\/)dashboard\/tools\/index\.html$/);
  expect(errors).toEqual([]);
});

test('saved runs open again with their inputs prefilled', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await saveFireRun(page);

  await page.goto('/dashboard/index.html');
  const row = page.locator('#planRuns [data-run-id]').first();
  await expect(row).toContainText('FIRE number');
  const openHref = await row.locator('a.outline.sm').first().getAttribute('href');
  expect(openHref).toMatch(/^tools\/fire-number\/index\.html\?run=/);

  await row.locator('a.outline.sm').first().click();
  await expect(page).toHaveURL(/\/dashboard\/tools\/fire-number\/index\.html\?run=/);
  await expect(page.locator('#accountBanner')).toContainText('Signed-in workspace');
  await expect(page.locator('#curAge')).toHaveValue('33');
  await expect(page.locator('#retAge')).toHaveValue('47');
  await expect(page.locator('#expenses')).toHaveValue('72000');
  await expect(page.locator('#results')).toHaveClass(/show/);
  expect(errors).toEqual([]);
});

test('saved runs can be applied and deleted without affecting other runs', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await saveFireRun(page);

  await page.goto('/calculators/sip-goal/index.html');
  await page.click('#calculate');
  await expect(page.locator('#planStatus')).toContainText('Saved to your dashboard');

  await page.goto('/dashboard/index.html');
  await expect(page.locator('#planRuns [data-run-id]')).toHaveCount(2);

  const fireRow = page.locator('#planRuns [data-run-id]').filter({ hasText: 'FIRE number' });
  await fireRow.locator('[data-apply-run]').click();
  await expect(page.locator('#runsStatus')).toContainText('FIRE number applied to your plan');

  await page.reload();
  await expect(page.locator('#planFireAge')).toContainText('47');

  const sipRow = page.locator('#planRuns [data-run-id]').filter({ hasText: 'SIP goal planner' });
  await sipRow.locator('[data-delete-run]').click();
  const confirmBox = sipRow.locator('.run-confirm');
  await expect(confirmBox).toBeVisible();
  await confirmBox.locator('[data-confirm-delete]').click();
  await expect(page.locator('#planRuns [data-run-id]')).toHaveCount(1);
  await expect(page.locator('#planRuns')).toContainText('FIRE number');
  await expect(page.locator('#planRuns')).not.toContainText('SIP goal planner');
  expect(errors).toEqual([]);
});

test('home loan add page writes a loan and returns to the dashboard', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.locator('a[aria-label="Add home loan on a focused page"]').click();
  await expect(page).toHaveURL(/\/dashboard\/add\/index\.html\?type=home-loan/);
  await expect(page.locator('#addTitle')).toHaveText('Add Home loan');

  await page.fill('#addName', 'Test home loan');
  await page.fill('#addPrincipal', '4000000');
  await page.fill('#addRate', '8.5');
  await page.fill('#addMonths', '240');
  await page.click('#saveBtn');
  await expect(page).toHaveURL(/\/dashboard\/index\.html#loansSection/);

  await expect(page.locator('#loanList')).toContainText('Test home loan');
  await expect(page.locator('#loanTotalOutstanding')).toContainText('40,00,000');
  expect(errors).toEqual([]);
});
