// Regression checks for the 2026-12-22 critical screen review
// (docs/review-2026-12-22.md). Each test names the finding it guards.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, showAllScreens } = require('./helpers');

async function seed(page) {
  await page.evaluate(async () => {
    await DataProvider.saveAccount({ name: 'HDFC Savings', type: 'bank', balance: 245000 });
    await DataProvider.saveAccount({ name: 'Cash wallet', type: 'cash', balance: 4000 });
    await DataProvider.saveAccount({ name: 'ICICI Card', type: 'credit', balance: -18000 });
    await DataProvider.saveLoan({ kind: 'loan', name: 'SBI Home Loan', loanType: 'home', principal: 4200000, annualRate: 8.5, monthsRemaining: 216, monthlyEmi: 38000 });
    await DataProvider.saveHolding({ name: 'Index fund', type: 'equity', invested: 300000, currentValue: 362000 });
    await DataProvider.saveHolding({ name: 'EPF', type: 'epf', invested: 520000, currentValue: 520000 });
  });
}

test('B1/U14/B7 — headline net worth includes investments and loans, with a breakdown', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seed(page);
  await page.reload();
  await showAllScreens(page);

  // 2,49,000 cash + 8,82,000 investments − 18,000 card − 42,00,000 loan.
  await expect(page.locator('#overviewNetWorth')).toContainText('30,87,000');
  await expect(page.locator('#overviewNetWorth')).toContainText('−₹30,87,000');
  const breakdown = page.locator('#overviewNetWorthBreakdown');
  await expect(breakdown).toBeVisible();
  await expect(breakdown).toContainText('investments ₹8,82,000');
  await expect(breakdown).toContainText('loans ₹42,00,000');

  // Portfolio KPI separates current value from the amount invested.
  await expect(page.locator('#kpiReturnDelta')).toContainText('₹8,82,000 now');
  await expect(page.locator('#kpiReturnDelta')).toContainText('₹8,20,000 invested');

  // The saved month record carries the full basis.
  const record = await page.evaluate(async () => (await DataProvider.listNetWorthHistory()).pop());
  expect(record.basis).toBe('all');
  expect(record.value).toBe(-3087000);
  expect(errors).toEqual([]);
});

test('B2 — FIRE progress counts recorded investments', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seed(page);
  await page.reload();
  await showAllScreens(page);
  await expect(page.locator('#kpiFireProgress')).not.toHaveText('0%');
  await expect(page.locator('#planGapCard')).not.toContainText('Current ₹0');
  expect(errors).toEqual([]);
});

test('B3 — tax difference names the regime with the lower tax', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page, { income: '150000', expenses: '60000' });
  // A deep link opens the closed "Planning tools" group.
  await page.goto('/dashboard/index.html#taxPlannerSection');
  const diff = page.locator('.tax-diff');
  await expect(diff).toBeVisible();
  const badgeCard = page.locator('article', { has: page.locator('.tax-badge') }).first();
  const winner = (await badgeCard.innerText()).includes('New regime') ? 'New regime' : 'Old regime';
  await expect(diff).toContainText('in favour of the ' + winner);
  expect(errors).toEqual([]);
});

test('B4/U7 — Add chooser: Cash is an account; Transaction and Goal open their forms', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/add/index.html');
  await page.click('a.add-chooser-link:has-text("Cash")');
  await expect(page.locator('#addTitle')).toHaveText('Add Cash');
  await page.fill('#addName', 'Wallet');
  await page.fill('#addBalance', '3000');
  await page.click('#saveBtn');
  await page.waitForURL(/dashboard\/index\.html/);
  const saved = await page.evaluate(async () => ({
    accounts: (await DataProvider.listAccounts()).map((a) => a.type + ':' + a.name),
    holdings: (await DataProvider.listHoldings()).length
  }));
  expect(saved.accounts).toContain('cash:Wallet');
  expect(saved.holdings).toBe(0);

  await page.goto('/dashboard/add/index.html');
  await page.click('a.add-chooser-link:has-text("Transaction")');
  await expect(page.locator('.vm-modal-dialog #txForm')).toBeVisible();
  await expect(page).not.toHaveURL(/#addTransaction/);
  await page.keyboard.press('Escape');

  await page.goto('/dashboard/add/index.html');
  await page.click('a.add-chooser-link:has-text("Goal")');
  await expect(page.locator('.vm-modal-dialog #goalForm')).toBeVisible();
  expect(errors).toEqual([]);
});

test('B5/U4 — briefing and recurring rows use readable money and labels', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.evaluate(async () => {
    const acc = await DataProvider.saveAccount({ name: 'Bank', type: 'bank', balance: 200000 });
    const now = new Date();
    const day = (m, d) => {
      const x = new Date(now.getFullYear(), now.getMonth() - m, d);
      return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    };
    for (let m = 1; m <= 3; m++) {
      await DataProvider.saveTransaction({ accountId: acc.id, type: 'income', amount: 150000, category: 'salary', date: day(m, 1), note: 'Salary' });
      await DataProvider.saveTransaction({ accountId: acc.id, type: 'expense', amount: 25000, category: 'bills', date: day(m, 5), note: 'Rent' });
    }
  });
  await page.goto('/dashboard/index.html#screen=money');
  await page.reload();
  const recurring = page.locator('#briefingCards').filter({ hasText: 'Recurring commitments' });
  await expect(recurring).toContainText(/₹[\d,]+ a year/);
  await expect(page.locator('#recurringList')).toContainText('Bills & utilities');
  await expect(page.locator('#recurringList')).not.toContainText('bills ·');
  expect(errors).toEqual([]);
});

test('B8 — no budget means no red "remaining" overspend', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.evaluate(async () => {
    const acc = await DataProvider.saveAccount({ name: 'Bank', type: 'bank', balance: 1000 });
    const d = new Date();
    const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
    await DataProvider.saveTransaction({ accountId: acc.id, type: 'expense', amount: 500, category: 'food', date: iso, note: 'x' });
  });
  await page.goto('/dashboard/index.html#screen=money');
  await page.reload();
  await expect(page.locator('#budgetTotalRemaining')).toHaveText('—');
  await expect(page.locator('#budgetTotalRemaining')).not.toHaveClass(/negative/);
  expect(errors).toEqual([]);
});

test('U5/U6 — downloading an encrypted backup rests the Overview reminder', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=overview');
  await expect(page.locator('#overviewNextCards')).toContainText('Make an encrypted backup');

  await page.goto('/dashboard/index.html#screen=vault');
  const download = page.waitForEvent('download');
  await page.click('#exportBtn:has-text("Download encrypted backup")');
  await download;
  await expect.poll(() => page.evaluate(async () => (await DataProvider.listSnapshots({ kind: 'backup' })).length)).toBe(1);

  await page.goto('/dashboard/index.html#screen=overview');
  await page.reload();
  await expect(page.locator('#overviewNextCards')).not.toContainText('encrypted backup');
  expect(errors).toEqual([]);
});

test('B9 — signed-in pages never scroll sideways on a 320px phone', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await createProfile(page);
  for (const url of ['/dashboard/index.html', '/tools/index.html', '/calculators/income-tax/index.html']) {
    await page.goto(url);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, url).toBeLessThanOrEqual(320);
  }
  expect(errors).toEqual([]);
});

test('U1 — unshown calculator results take no space and are not announced', async ({ page }) => {
  const errors = attachDiagnostics(page);
  // Home loan has no result until a First EMI date is chosen.
  await page.goto('/calculators/home-loan/index.html');
  await expect(page.locator('#results')).toBeHidden();
  await page.fill('#startDate', '2026-01-05');
  await page.click('#calculate');
  await expect(page.locator('#results')).toBeVisible();
  expect(errors).toEqual([]);
});

test('U1 — date-free calculators show a result on load; a bad input hides stale figures', async ({ page }) => {
  const errors = attachDiagnostics(page);
  for (const tool of ['fire-number', 'sip-goal', 'ppf', 'income-tax']) {
    await page.goto('/calculators/' + tool + '/index.html');
    await expect(page.locator('#results'), tool).toHaveClass(/show/);
  }
  await page.goto('/calculators/ppf/index.html');
  await page.fill('#rate', '');
  await page.click('#calculate');
  await expect(page.locator('#results')).not.toHaveClass(/show/);
  await page.goto('/calculators/home-loan/index.html');
  await expect(page.locator('#startDateHint')).toBeVisible();
  expect(errors).toEqual([]);
});

test('F1 — whole rupees drop .00; paise keep two digits', async ({ page }) => {
  await page.goto('/calculators/ppf/index.html');
  const out = await page.evaluate(() => [
    window.VittiCurrency.formatINR(231000),
    window.VittiCurrency.formatINR(1736.36),
    window.VittiCurrency.formatINR(-18000),
    window.VittiCurrency.formatINR(0)
  ]);
  expect(out).toEqual(['₹2,31,000', '₹1,736.36', '−₹18,000', '₹0']);
});

test('F2 — retire-sooner target matches the baseline in today’s money', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page, { income: '150000', expenses: '60000', dob: '1990-05-01' });
  await page.goto('/dashboard/index.html#scenarioSection');
  await page.reload();
  const today = (id) => page.locator('[data-scenario="' + id + '"] [data-metric="targetToday"] .sim-metric-value');
  await expect(today('baseline')).toBeVisible();
  await expect(today('early-retirement')).toHaveText(await today('baseline').innerText());
  await expect(page.locator('.sim-notes')).toContainText('in today’s money it is the same');
  expect(errors).toEqual([]);
});
