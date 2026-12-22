// W13 — Records ergonomics. Account rows filter the transaction list, the
// filter toolbar is collapsed by default, uncategorised transactions surface
// the rules card, report presets prefill the filter form, stored-money fields
// keep ₹ regardless of display currency, and a signed-out "Apply to my plan"
// explains the redirect before it happens.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

test.use({ bypassCSP: true });

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
});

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

async function seedTwoAccounts(page) {
  await page.evaluate(async () => {
    const hdfc = await DataProvider.saveAccount({ name: 'HDFC Savings', type: 'bank', balance: 100000 });
    const cash = await DataProvider.saveAccount({ name: 'Cash wallet', type: 'cash', balance: 5000 });
    const today = new Date().toISOString().slice(0, 10);
    await Promise.all([
      DataProvider.saveTransaction({
        type: 'expense', amount: 1200, category: 'food', accountId: hdfc.id,
        date: today, note: 'Groceries'
      }),
      DataProvider.saveTransaction({
        type: 'expense', amount: 300, category: 'transport', accountId: cash.id,
        date: today, note: 'Auto fare'
      }),
      DataProvider.saveTransaction({
        type: 'income', amount: 50000, category: 'salary', accountId: hdfc.id,
        date: today, note: 'Monthly salary'
      })
    ]);
  });
}

test('filters are collapsed until opened and show twenty by default', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedTwoAccounts(page);
  await page.reload();

  const filters = page.locator('#txFilters');
  await expect(filters).toBeVisible();
  await expect(filters).not.toHaveAttribute('open', '');
  await expect(page.locator('#txFilters > summary')).toHaveText('Filters');
  await expect(page.locator('#txSearch')).toBeHidden();

  // Twenty rows is the default page size; the seeded set fits on one page.
  await expect(page.locator('#txCount')).toHaveText('Showing 3 of 3 transactions');
  expect(await page.evaluate(() => [...document.querySelectorAll('.tx-row')].length)).toBe(3);

  // Opening the header reveals the controls, including the new account filter.
  await page.click('#txFilters > summary');
  await expect(filters).toHaveAttribute('open', '');
  await expect(page.locator('#txAccountFilter')).toBeVisible();
  expect(errors).toEqual([]);

  await audit(page, 'records filters');
});

test('an account row filters the transaction list to that account', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedTwoAccounts(page);
  await page.reload();

  const cashRow = page.locator('.account-row').filter({ hasText: 'Cash wallet' });
  const viewButton = cashRow.getByRole('button', { name: 'View transactions for Cash wallet' });
  await expect(viewButton).toHaveText('Transactions');
  await viewButton.click();

  // The filter panel opens so the active account filter is visible and clearable.
  await expect(page.locator('#txFilters')).toHaveAttribute('open', '');
  await expect(page.locator('#txAccountFilter')).toHaveValue(/.+/);
  await expect(page.locator('#txCount')).toHaveText('Showing 1 of 1 transactions');
  await expect(page.locator('.tx-row')).toHaveCount(1);
  await expect(page.locator('.tx-row')).toContainText('Auto fare');
  await expect(page.locator('#txList')).toHaveAttribute('aria-label', 'Transactions for Cash wallet');

  // Reset clears it and restores the full list.
  await page.click('#txReset');
  await expect(page.locator('#txCount')).toHaveText('Showing 3 of 3 transactions');
  expect(errors).toEqual([]);

  await audit(page, 'account transactions filter');
});

test('uncategorised transactions surface the rules card once', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.evaluate(async () => {
    const account = await DataProvider.saveAccount({ name: 'HDFC', type: 'bank', balance: 1000 });
    await DataProvider.saveTransaction({
      type: 'expense', amount: 200, category: 'other', accountId: account.id,
      date: new Date().toISOString().slice(0, 10), note: 'Unknown debit'
    });
  });
  await page.reload();

  const nudge = page.locator('#txRulesNudge');
  await expect(nudge).toBeVisible();
  await expect(nudge).toContainText('1 transaction is uncategorised');
  const link = nudge.locator('a[href="#rulesSection"]');
  await expect(link).toHaveText('Set up categorisation rules');

  // Adding a rule hides the prompt: the user has taken the suggested action.
  await page.evaluate(async () => {
    await DataProvider.saveCategoryRule({
      pattern: 'Unknown debit', category: 'bills', type: 'any', priority: 0, enabled: true
    });
  });
  await page.reload();
  await expect(page.locator('#txRulesNudge')).toBeHidden();
  expect(errors).toEqual([]);

  await audit(page, 'uncategorised rules nudge');
});

test('report presets prefill the filter form without saving anything', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedTwoAccounts(page);
  await page.reload();

  const before = await page.evaluate(async () => JSON.stringify({
    accounts: await DataProvider.listAccounts(),
    transactions: await DataProvider.listTransactions(),
    reports: await DataProvider.listReports()
  }));

  await expect(page.locator('#reportPresets [data-report-preset]')).toHaveCount(3);
  await page.click('[data-report-preset="month-spend"]');
  await expect(page.locator('#reportType')).toHaveValue('expense');
  await expect(page.locator('#reportGroup')).toHaveValue('category');
  await expect(page.locator('#reportStatus')).toContainText('Preset applied');

  await page.click('[data-report-preset="account-statement"]');
  await expect(page.locator('#reportGroup')).toHaveValue('month');
  await expect(page.locator('#reportStatus')).toContainText('local only');

  const after = await page.evaluate(async () => JSON.stringify({
    accounts: await DataProvider.listAccounts(),
    transactions: await DataProvider.listTransactions(),
    reports: await DataProvider.listReports()
  }));
  expect(after, 'presets must not write records').toBe(before);
  expect(errors).toEqual([]);

  await audit(page, 'report presets');
});

test('stored-money fields keep ₹ when display currency changes', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=records');

  const dashSuffix = async (selector) => page.locator(selector)
    .evaluate((el) => getComputedStyle(el, '::after').content.replace(/["']/g, ''));

  // Default is INR.
  expect(await dashSuffix('#txForm .input-suffix')).toBe('₹');

  // Switch the calculator display currency via a bound select; stored-money
  // suffixes must not move.
  await page.evaluate(() => {
    const select = document.createElement('select');
    select.id = 'testCurrency';
    select.innerHTML = '<option value="₹">₹</option><option value="$">$</option>';
    document.body.appendChild(select);
    window.VittiCurrency.bindSelect(select);
    select.value = '$';
    select.dispatchEvent(new Event('change'));
  });
  expect(await page.evaluate(() => window.VittiCurrency.symbol)).toBe('$');
  await page.reload();
  expect(await page.evaluate(() => window.VittiCurrency.symbol)).toBe('$');
  expect(await dashSuffix('#txForm .input-suffix')).toBe('₹');
  expect(errors).toEqual([]);
});

test('calculators no longer offer Apply to my plan; applying lives in saved runs', async ({ page }) => {
  // The per-calculator "Apply to my plan" button was retired: a saved run is
  // applied from the Planner's saved-runs list instead, so a signed-out page
  // never presents an action it cannot perform.
  const errors = attachDiagnostics(page);
  for (const tool of ['income-tax', 'sip-goal', 'fire-number']) {
    await page.goto('/calculators/' + tool + '/index.html');
    await expect(page.locator('#calculate')).toBeVisible();
    await expect(page.locator('#applyToPlan')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
