// Debt payoff planner UI is derived only from the unlocked loans on this device.
// These tests seed encrypted loans through DataProvider and check that the
// comparison stays local, honest, non-leaking and accessible in both themes.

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

async function seedLoans(page) {
  // One evaluate keeps the three records in the same unlocked profile context.
  await page.evaluate(async () => {
    const records = [
      { kind: 'loan', name: 'Car loan', principal: 200000, annualRate: 9, monthsRemaining: 36, monthlyEmi: 0 },
      { kind: 'loan', name: 'Education loan', principal: 100000, annualRate: 12, monthsRemaining: 24, monthlyEmi: 0 },
      {
        kind: 'loan', name: 'Credit card', principal: 50000, annualRate: 18, monthsRemaining: 12,
        monthlyEmi: 0, secretMerchantNote: 'do-not-leak'
      }
    ];
    for (const record of records) await DataProvider.saveLoan(record);
  });
}

function money(text) {
  return Number(String(text).replace(/[^0-9.-]/g, ''));
}

test('empty debt planner is honest and accessible', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await expect(page.locator('#debtPlanResults .empty-state')).toBeVisible();
  await expect(page.locator('#debtPlanResults .empty-state')).toContainText('Add a loan');
  await expect(page.locator('#debtPlanSummary')).toContainText('local only');
  await expect(page.locator('#debtPlanSummary')).toContainText('Nothing to compare yet');
  await expect(page.locator('#dashRail a[href="#debtPlannerSection"]')).toHaveText('Debt planner');
  await audit(page, 'empty debt planner');
  expect(errors).toEqual([]);
});

test('debt planner compares avalanche and snowball locally', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedLoans(page);

  await page.reload();
  await expect(page.locator('#debtPlanResults [data-strategy]').first()).toBeVisible();

  for (const strategy of ['baseline', 'avalanche', 'snowball']) {
    await expect(page.locator('#debtPlanResults [data-strategy="' + strategy + '"]')).toHaveCount(1);
  }
  await expect(page.locator('#debtPlanSummary')).toContainText('Compared 3 loans');
  await expect(page.locator('#debtPlanSummary')).toContainText('local only');
  await expect(page.locator('.debt-badge').first()).toBeVisible();
  await expect(page.locator('#debtPlanError')).toBeEmpty();

  const rendered = await page.locator('body').innerText();
  expect(rendered).not.toContain('do-not-leak');

  const hrefs = await page.locator('a').evaluateAll((links) =>
    links.map((link) => link.getAttribute('href')).filter(Boolean));
  expect(hrefs.length).toBeGreaterThan(0);
  hrefs.forEach((href) => {
    expect(href.startsWith('#') || (!href.includes(':') && !href.startsWith('//'))).toBe(true);
  });

  expect(errors).toEqual([]);
  await audit(page, 'active debt planner');
  await page.evaluate(() => window.VMTheme.set('light'));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.waitForTimeout(250); // let theme colour transitions settle before sampling contrast
  await audit(page, 'active debt planner in light mode');

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'page-level horizontal overflow at 390px').toBeLessThanOrEqual(0);
  await audit(page, 'active debt planner at 390px');
  expect(errors).toEqual([]);
});

test('a single loan with no extra payment does not claim a phantom best plan', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.evaluate(async () => {
    await DataProvider.saveLoan({
      kind: 'loan', name: 'Only loan', principal: 100000,
      annualRate: 8, monthsRemaining: 24, monthlyEmi: 0
    });
  });

  await page.reload();
  await expect(page.locator('#debtPlanResults [data-strategy="baseline"]')).toBeVisible();
  await expect(page.locator('#debtPlanSummary')).not.toContainText('best:');
  await expect(page.locator('#debtPlanSummary')).not.toContainText('saves');
  await expect(page.locator('.debt-badge')).toContainText('Current plan');
  expect(errors).toEqual([]);
  await audit(page, 'single loan without phantom savings');
});

test('an underpaying loan never shows a fake payoff month or invented savings', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.evaluate(async () => {
    await DataProvider.saveLoan({
      kind: 'loan', name: 'Slow loan', principal: 100000,
      annualRate: 24, monthsRemaining: 12, monthlyEmi: 1000
    });
  });

  await page.reload();
  await expect(page.locator('#debtPlanResults [data-strategy="baseline"]')).toBeVisible();
  await expect(page.locator(
    '[data-strategy="baseline"] [data-metric="payoffMonth"] .debt-metric-value')).toHaveText('—');
  await expect(page.locator('#debtPlanSummary')).toContainText('savings not comparable');
  await expect(page.locator('#debtPlanSummary')).not.toContainText('saves ');
  expect(errors).toEqual([]);
  await audit(page, 'underpaying loan without fake payoff');
});

test('extra payment lowers projected interest', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedLoans(page);

  await page.reload();
  await expect(page.locator('#debtPlanResults [data-strategy="baseline"]')).toBeVisible();
  const baselineInterest = money(await page.locator(
    '[data-strategy="baseline"] [data-metric="totalInterest"] .debt-metric-value').innerText());
  expect(Number.isFinite(baselineInterest)).toBe(true);
  expect(baselineInterest).toBeGreaterThan(0);

  await page.evaluate(() => {
    window.__debtRefreshes = 0;
    document.addEventListener('vm:debts-refreshed', () => { window.__debtRefreshes += 1; });
  });
  await page.fill('#debtExtraPayment', '5000');
  await page.click('#debtCompareBtn');
  await expect.poll(() => page.evaluate(() => window.__debtRefreshes)).toBeGreaterThan(0);

  await expect(page.locator('#debtPlanSummary')).toContainText('saves');
  await expect(page.locator('#debtPlanSummary')).toContainText('local only');
  for (const strategy of ['avalanche', 'snowball']) {
    const saved = money(await page.locator(
      '[data-strategy="' + strategy + '"] [data-metric="interestSaved"] .debt-metric-value').innerText());
    expect(saved, strategy + ' should save interest with an extra payment').toBeGreaterThan(0);
  }

  expect(errors).toEqual([]);
  await audit(page, 'debt planner with extra payment');
  expect(errors).toEqual([]);
});
