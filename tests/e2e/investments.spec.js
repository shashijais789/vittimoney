// Workstream B/C: investments are real per-type rows with focused add flows.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

test('every investment type is shown with ₹0 and a focused add button', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const rows = page.locator('#investmentTypeList .investment-type-row');
  await expect(rows).toHaveCount(9);
  for (const text of await rows.allTextContents()) expect(text).toContain('₹0');
  await expect(page.locator('#investmentTypeList')).not.toContainText('illustrative');

  const ppf = rows.filter({ hasText: 'PPF' });
  await expect(ppf).toContainText('Nothing invested yet');
  const btn = ppf.locator('button.investment-type-add');
  await expect(btn).toHaveAttribute('data-add-holding', 'ppf');
  await expect(btn).toHaveAttribute('aria-label', 'Add PPF');
  await expect(btn).toHaveAttribute('title', 'Add PPF');
  await expect(btn).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(btn).not.toHaveAttribute('href');
  expect(errors).toEqual([]);
});

test('adding PPF from its row opens modal, preserves hash/scroll and focus', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const btn = page.locator('#investmentTypeList .investment-type-row').filter({ hasText: 'PPF' }).locator('button.investment-type-add');
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.evaluate(() => {
    const section = document.getElementById('holdingsSection');
    if (section) section.scrollIntoView({ block: 'start', behavior: 'instant' });
  });
  const scrollBefore = await page.evaluate(() => window.scrollY);
  expect(scrollBefore).toBeGreaterThan(0);
  const hashBefore = await page.evaluate(() => location.hash);

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);
  await expect(page.locator('#vmModalTitle')).toHaveText('Add PPF');
  await expect(page.locator('#holdingType')).toHaveValue('ppf');
  await expect(page.locator('#holdingName')).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);
  await expect(btn).toBeFocused();
  const scrollAfterEsc = await page.evaluate(() => window.scrollY);
  expect(Math.abs(scrollAfterEsc - scrollBefore)).toBeLessThanOrEqual(1);

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);
  await page.click('#cancelHoldingBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);
  await expect(btn).toBeFocused();
  const scrollAfterCancel = await page.evaluate(() => window.scrollY);
  expect(Math.abs(scrollAfterCancel - scrollBefore)).toBeLessThanOrEqual(1);

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);
  await page.locator('.vm-modal-backdrop').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);
  await expect(btn).toBeFocused();
  const scrollAfterBackdrop = await page.evaluate(() => window.scrollY);
  expect(Math.abs(scrollAfterBackdrop - scrollBefore)).toBeLessThanOrEqual(1);

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.fill('#holdingName', 'PPF account');
  await page.fill('#holdingInvestedInput', '25000');
  await page.fill('#holdingCurrent', '26000');
  await page.click('#saveHoldingBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  expect(await page.evaluate(() => location.hash)).toBe(hashBefore);
  const scrollAfterSave = await page.evaluate(() => window.scrollY);
  expect(Math.abs(scrollAfterSave - scrollBefore)).toBeLessThanOrEqual(1);
  const ppfBtn = page.locator('#investmentTypeList .investment-type-row').filter({ hasText: 'PPF' }).locator('button[data-add-holding="ppf"]');
  await expect(ppfBtn).toBeFocused();

  const ppfRow = page.locator('#investmentTypeList .investment-type-row').filter({ hasText: 'PPF' });
  await expect(ppfRow).toContainText('₹25,000');
  await expect(ppfRow).toContainText('₹26,000');
  await expect(page.locator('#holdingValue')).toHaveText('₹26,000');
  await expect(page.locator('#holdingInvested')).toHaveText('₹25,000');
  expect(errors).toEqual([]);
});

test('typed add modal title updates when type changes', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const btn = page.locator('#investmentTypeList .investment-type-row').filter({ hasText: 'PPF' }).locator('button.investment-type-add');
  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await expect(page.locator('#vmModalTitle')).toHaveText('Add PPF');
  await page.selectOption('#holdingType', 'equity');
  await expect(page.locator('#vmModalTitle')).toHaveText('Add Equity & funds');
  await page.click('#cancelHoldingBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  expect(errors).toEqual([]);
});

test('invalid add input writes no holding', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const btn = page.locator('#investmentTypeList .investment-type-row').filter({ hasText: 'PPF' }).locator('button.investment-type-add');
  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.fill('#holdingName', 'Bad PPF');
  await page.fill('#holdingInvestedInput', '-10');
  await expect(page.locator('#holdingInvestedInput')).toHaveJSProperty('validity.valid', false);
  await page.click('#saveHoldingBtn');
  await expect(page.locator('#holdingList')).toContainText('No holdings yet');
  await expect(page.locator('#investmentTypeList')).toContainText('₹0');
  expect(errors).toEqual([]);
});

test('once something is invested, empty types fold behind one control', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.evaluate(() => DataProvider.saveHolding({ name: 'PPF account', type: 'ppf', invested: 50000, currentValue: 55000 }));
  await page.goto('/dashboard/index.html#screen=planning');
  await page.reload();
  const rows = page.locator('#investmentTypeList .investment-type-row');
  await expect(rows.filter({ hasText: 'PPF' })).toBeVisible();
  await expect(page.locator('#investmentTypeList .investment-type-row:visible')).toHaveCount(1);
  const more = page.locator('.investment-type-more');
  await expect(more).toHaveText('Add another type (8)');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(page.locator('#investmentTypeList .investment-type-row:visible')).toHaveCount(9);
  await expect(page.locator('.investment-type-more')).toHaveText('Show fewer types');
  await expect(page.locator('.investment-type-more')).toBeFocused();
  expect(errors).toEqual([]);
});
