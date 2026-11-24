// Workstream B/C: investments are real per-type rows with focused add flows.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

test('every investment type is shown with ₹0 and a focused add link', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const rows = page.locator('#investmentTypeList .investment-type-row');
  await expect(rows).toHaveCount(9);
  for (const text of await rows.allTextContents()) expect(text).toContain('₹0.00');
  await expect(page.locator('#investmentTypeList')).not.toContainText('illustrative');

  const ppf = rows.filter({ hasText: 'PPF' });
  await expect(ppf).toContainText('Nothing invested yet');
  await expect(ppf.locator('a.investment-type-add')).toHaveAttribute('aria-label', 'Add PPF');
  await expect(ppf.locator('a.investment-type-add')).toHaveAttribute('href', 'add/index.html?type=ppf');
  expect(errors).toEqual([]);
});

test('adding PPF from its row updates the investment type and portfolio totals', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.locator('#investmentTypeList a[aria-label="Add PPF"]').click();
  await expect(page).toHaveURL(/\/dashboard\/add\/index\.html\?type=ppf/);
  await expect(page.locator('#addTitle')).toHaveText('Add PPF');

  await page.fill('#addName', 'PPF account');
  await page.fill('#addInvested', '25000');
  await page.fill('#addCurrent', '26000');
  await page.click('#saveBtn');
  await expect(page).toHaveURL(/\/dashboard\/index\.html#holdingsSection/);

  const ppfRow = page.locator('#investmentTypeList .investment-type-row').filter({ hasText: 'PPF' });
  await expect(ppfRow).toContainText('₹25,000.00');
  await expect(ppfRow).toContainText('₹26,000.00');
  await expect(page.locator('#holdingValue')).toHaveText('₹26,000.00');
  await expect(page.locator('#holdingInvested')).toHaveText('₹25,000.00');
  expect(errors).toEqual([]);
});

test('invalid add input writes no holding', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.goto('/dashboard/add/index.html?type=ppf');
  await page.fill('#addName', 'Bad PPF');
  await page.fill('#addInvested', '-10');
  await expect(page.locator('#addInvested')).toHaveJSProperty('validity.valid', false);
  await page.click('#saveBtn');
  await expect(page).toHaveURL(/\/dashboard\/add\/index\.html\?type=ppf/);

  await page.goto('/dashboard/index.html#holdingsSection');
  await expect(page.locator('#holdingList')).toContainText('No holdings yet');
  await expect(page.locator('#investmentTypeList')).toContainText('₹0.00');
  expect(errors).toEqual([]);
});
