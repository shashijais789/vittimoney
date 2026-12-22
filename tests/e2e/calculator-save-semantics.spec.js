// v100 save semantics gate: the Save button says what it does ("Save inputs"
// for anonymous visitors, "Save run" once signed in), a real Reset control
// clears the saved inputs, and a reload tells the user their inputs were
// restored instead of silently replacing the defaults.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

const TOOLS = ['home-loan', 'other-loan', 'ppf', 'income-tax', 'fire-number', 'sip-goal'];
const START_DATE = '2026-01-01';

test('anonymous Save is labelled "Save inputs" and Reset appears only after saving', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await page.goto('/calculators/home-loan/index.html');

  await expect(page.locator('#saveBtn')).toHaveText('Save inputs');
  await expect(page.locator('#resetBtn')).toBeHidden();
  await expect(page.locator('#planStatus')).toBeEmpty();

  await page.fill('#amount', '2500000');
  await page.fill('#startDate', START_DATE);
  await page.click('#saveBtn');

  await expect(page.locator('#planStatus')).toContainText('Saved inputs on this device');
  await expect(page.locator('#resetBtn')).toBeVisible();
  await expect(page.locator('#resetBtn')).toHaveAttribute('aria-label', 'Reset inputs to defaults');

  // Reload restores the inputs; say so instead of silently swapping values.
  await page.reload();
  await expect(page.locator('#amount')).toHaveValue('2500000');
  await expect(page.locator('#planStatus')).toContainText('Restored your last inputs from this device');
  await expect(page.locator('#resetBtn')).toBeVisible();

  // Reset clears the stored inputs and returns to the page defaults.
  await page.click('#resetBtn');
  await page.waitForLoadState('load');
  await expect(page.locator('#amount')).toHaveValue('10000000');
  await expect(page.locator('#planStatus')).toContainText('Started fresh with the default inputs');
  await expect(page.locator('#resetBtn')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('loanCalc'))).toBeNull();

  expect(errors).toEqual([]);
});

test('signed-in Save is labelled "Save run" and still stores the run', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.goto('/calculators/home-loan/index.html');
  await expect(page.locator('#saveBtn')).toHaveText('Save run');

  await page.fill('#amount', '3500000');
  await page.fill('#startDate', START_DATE);
  await page.click('#saveBtn');

  await expect(page.locator('#planStatus')).toContainText('Saved to your dashboard');
  await expect(page.locator('#resetBtn')).toBeVisible();

  await page.goto('/dashboard/index.html');
  await expect(page.locator('#planRuns')).toContainText('Home loan');
  expect(errors).toEqual([]);
});

test('every calculator uses the same Save label and starts without a Reset', async ({ page }) => {
  const errors = attachDiagnostics(page);
  for (const tool of TOOLS) {
    await page.goto(`/calculators/${tool}/index.html`);
    await expect(page.locator('#saveBtn'), tool).toHaveText('Save inputs');
    await expect(page.locator('#resetBtn'), tool).toBeHidden();
    await expect(page.locator('#planStatus'), tool).toBeEmpty();
  }
  expect(errors).toEqual([]);
});
