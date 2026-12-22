// Scenario simulator UI is derived only from the unlocked snapshot on this device.
// These tests check that results stay local, honest, rerunnable and accessible.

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

async function seedBaseline(page) {
  await page.evaluate(async () => {
    await VMPlan.saveBaseline({
      income: '150000', period: 'monthly', dob: '1985-02-03', expenses: '50000'
    });
  });
}

async function runScenarios(page) {
  // Install the listener before the click so a fast refresh cannot be missed.
  const refreshed = page.evaluate(() => new Promise((resolve) =>
    document.addEventListener('vm:scenarios-refreshed', resolve, { once: true })));
  await page.click('#simRunBtn');
  await refreshed;
}

function money(text) {
  return Number(String(text).replace(/[^0-9.-]/g, ''));
}

test('empty scenario simulator is honest and accessible', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  // Onboarding writes a baseline; remove it so the empty state is exercised.
  await page.evaluate(async () => {
    const snapshots = await DataProvider.listBaselineSnapshots();
    for (const snapshot of snapshots) await DataProvider.deleteSnapshot(snapshot.id);
  });
  await page.reload();

  await expect(page.locator('#simResults .empty-state')).toBeVisible();
  await expect(page.locator('#simResults .empty-state')).toContainText('money snapshot');
  await expect(page.locator('#simSummary')).toContainText('local only');
  await expect(page.locator('#simSummary')).toContainText('Nothing to simulate yet');
  await expect(page.locator('#dashRail a[href="#scenarioSection"]')).toHaveText('What-if');
  await audit(page, 'empty scenario simulator');
  expect(errors).toEqual([]);
});

test('scenario simulator shows a fan chart from the local snapshot', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await page.reload();

  await expect(page.locator('#simResults svg[role="img"]')).toBeVisible();
  for (const id of ['baseline', 'extra-sip', 'early-retirement', 'raise']) {
    await expect(page.locator('[data-scenario="' + id + '"]')).toHaveCount(1);
  }
  await expect(page.locator('#simSummary')).toContainText('local only');
  await expect(page.locator('#simSummary')).toContainText(/saved SIP|current surplus/);
  await expect(page.locator('#simSummary')).toContainText(/earliest target age|no target reached/);
  expect(await page.locator('.sim-band').count()).toBeGreaterThanOrEqual(4);
  expect(await page.locator('.sim-base-line').count()).toBeGreaterThanOrEqual(4);
  await expect(page.locator('#simChartDesc')).toContainText('±2 percentage point');
  await expect(page.locator('.sim-data tbody tr').first().locator('th')).toHaveText('0');
  await expect(page.locator('#simError')).toBeEmpty();
  expect(errors).toEqual([]);

  await audit(page, 'active scenario simulator');
  await page.evaluate(() => window.VMTheme.set('light'));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.waitForTimeout(250); // let theme colour transitions settle before sampling contrast
  await audit(page, 'active scenario simulator in light mode');

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'page-level horizontal overflow at 390px').toBeLessThanOrEqual(0);
  await audit(page, 'active scenario simulator at 390px');
  expect(errors).toEqual([]);
});

test('control changes rerun scenarios locally', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await page.reload();

  await expect(page.locator('[data-scenario="extra-sip"]')).toBeVisible();
  const metric = page.locator('[data-scenario="extra-sip"] [data-metric="monthlySip"] .sim-metric-value');
  const before = money(await metric.innerText());
  expect(Number.isFinite(before)).toBe(true);

  await page.fill('#simExtraSip', '15000');
  await runScenarios(page);

  const after = money(await metric.innerText());
  expect(after, 'extra investment should raise the scenario SIP').toBeGreaterThan(before);
  await expect(page.locator('#simSummary')).toContainText('local only');
  await expect(page.locator('#simError')).toBeEmpty();
  expect(errors).toEqual([]);
  await audit(page, 'scenario simulator with extra investment');
});

test('skipped scenarios are disclosed without phantom cards', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await page.reload();

  await expect(page.locator('[data-scenario="baseline"]')).toBeVisible();
  await page.fill('#simRetireAge', '60'); // the snapshot's target age
  await runScenarios(page);

  await expect(page.locator('[data-scenario="early-retirement"]')).toHaveCount(0);
  await expect(page.locator('.sim-warnings')).toContainText(/early-retirement|Retire sooner/);
  await expect(page.locator('#simSummary')).toContainText('local only');
  expect(errors).toEqual([]);
  await audit(page, 'scenario simulator with skipped scenario');
});

test('saved loan with monthsRemaining lowers the baseline SIP', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await page.evaluate(async () => {
    await DataProvider.saveLoan({
      name: 'Home loan',
      principal: 3000000,
      annualRate: 8.5,
      monthsRemaining: 240,
      monthlyEmi: 0
    });
  });
  await page.reload();

  const baselineSip = page.locator('[data-scenario="baseline"] [data-metric="monthlySip"] .sim-metric-value');
  await expect(baselineSip).toBeVisible();

  // Derive the expectation from the saved snapshot and saved loan with the
  // same shared finance helpers the dashboard uses, plus a zero-EMI control.
  const expected = await page.evaluate(async () => {
    const snapshot = await DataProvider.getLatestSnapshot();
    const loans = await DataProvider.listLoans();
    const inputs = snapshot.inputs;
    const income = VMPlan.savedMonthlyIncome(inputs);
    const loan = loans.find((item) => Number(item.monthlyEmi) === 0 && Number(item.monthsRemaining) > 0);
    if (!loan) throw new Error('Seeded loan was not found.');
    const emi = VMFinance.emi({
      principal: loan.principal,
      annualRate: loan.annualRate,
      months: loan.monthsRemaining
    }).monthlyEmi;
    const common = {
      grossMonthlyIncome: income,
      taxResult: VMFinance.tax({
        annualIncome: income * 12,
        salaried: inputs.salaried !== false,
        deductions: inputs.deductions || {},
        regime: 'auto'
      }),
      actualMonthlyExpenses: inputs.expenses,
      desiredMonthlySavings: 0
    };
    const withLoan = VMFinance.cashflow(Object.assign({}, common, { emiOutflow: emi }));
    const noLoan = VMFinance.cashflow(Object.assign({}, common, { emiOutflow: 0 }));
    return {
      emi,
      expectedSip: Math.max(0, withLoan.actualSavings),
      zeroEmiSip: Math.max(0, noLoan.actualSavings)
    };
  });

  expect(expected.emi, 'EMI must be derived from monthsRemaining').toBeGreaterThan(0);
  const displayed = money(await baselineSip.innerText());
  expect(Math.abs(displayed - expected.expectedSip), 'baseline SIP must reflect the derived EMI')
    .toBeLessThanOrEqual(1);
  expect(expected.zeroEmiSip - displayed, 'baseline SIP must be materially below the zero-EMI control')
    .toBeGreaterThan(expected.emi * 0.9);
  await expect(page.locator('#simError')).toBeEmpty();
  await expect(page.locator('#simSummary')).toContainText('current surplus');
  expect(errors).toEqual([]);
});

test('two saved SIP records are not summed into the baseline', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  // The first positive record is the dashboard's Planned SIP; both the dashboard
  // and simulator use list order, so compare against the same live list.
  await page.evaluate(async () => {
    await DataProvider.saveSip({ name: 'Plan A', amount: 10000, frequency: 'monthly' });
  });
  await page.evaluate(async () => {
    await DataProvider.saveSip({ name: 'Plan B', amount: 15000, frequency: 'monthly' });
  });
  await page.reload();

  const baselineSip = page.locator('[data-scenario="baseline"] [data-metric="monthlySip"] .sim-metric-value');
  await expect(baselineSip).toBeVisible();
  const firstPositive = await page.evaluate(async () => {
    const sips = await DataProvider.listSips();
    const match = sips.find((sip) => Number(sip.amount) > 0);
    return match ? Number(match.amount) : null;
  });
  expect([10000, 15000], 'a saved SIP must exist').toContain(firstPositive);

  const displayed = money(await baselineSip.innerText());
  expect(displayed, 'only one saved SIP is the baseline assumption').toBe(firstPositive);
  expect(displayed, 'the two SIPs must not be added together').not.toBe(25000);
  await expect(page.locator('#simSummary')).toContainText('saved SIP');
  expect(errors).toEqual([]);
});

test('out-of-range controls are visibly clamped and disclosed', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await page.reload();

  await expect(page.locator('[data-scenario="baseline"]')).toBeVisible();
  await page.fill('#simExtraSip', '-5000');
  await page.fill('#simRetireAge', '101');
  await page.fill('#simRaise', '120');
  await runScenarios(page);

  await expect(page.locator('#simExtraSip')).toHaveValue('0');
  await expect(page.locator('#simRetireAge')).toHaveValue('100');
  await expect(page.locator('#simRaise')).toHaveValue('100');
  await expect(page.locator('#simError')).toContainText('was set to');
  await expect(page.locator('#simError')).toContainText('Retirement age was set to 100.');
  await expect(page.locator('[data-scenario="extra-sip"]')).toHaveCount(0);
  await expect(page.locator('#simSummary')).toContainText('skipped: Invest more');

  // A later valid Enter-run must clear the correction alert, not replay it.
  const refreshed = page.evaluate(() => new Promise((resolve) => {
    document.addEventListener('vm:scenarios-refreshed', resolve, { once: true });
  }));
  await page.fill('#simRetireAge', '45');
  await page.locator('#simRetireAge').press('Enter');
  await refreshed;
  await expect(page.locator('#simRetireAge')).toHaveValue('45');
  await expect(page.locator('#simError')).toBeEmpty();
  expect(errors).toEqual([]);
  await audit(page, 'clamped scenario controls');
});

test('skipped early retirement is announced once with a human label', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await page.reload();

  await expect(page.locator('[data-scenario="baseline"]')).toBeVisible();
  await page.fill('#simRetireAge', '60'); // equal to the snapshot's target age
  await runScenarios(page);

  await expect(page.locator('[data-scenario="early-retirement"]')).toHaveCount(0);
  await expect(page.locator('#simSummary')).toContainText('skipped: Retire sooner');
  const warning = page.locator('.sim-warnings li').filter({ hasText: 'Retire sooner scenario skipped' });
  await expect(warning).toHaveCount(1);
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('retire-at age 60');
  expect(await page.locator('body').innerText()).not.toContain('early-retirement was skipped');
  expect(errors).toEqual([]);
  await audit(page, 'skipped early retirement warning');
});

test('target differences, assumptions and plateaus are visible', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await page.reload();

  await expect(page.locator('[data-scenario="baseline"]')).toBeVisible();
  await expect(page.locator('.sim-notes')).toContainText(
    'Targets are in future rupees');
  await expect(page.locator('[data-scenario="baseline"] [data-metric="targetToday"]')).toBeVisible();

  const baselineTarget = page.locator('[data-scenario="baseline"] [data-metric="target"] .sim-metric-value');
  const earlyTarget = page.locator('[data-scenario="early-retirement"] [data-metric="target"] .sim-metric-value');
  await expect(earlyTarget).toBeVisible();
  expect(money(await earlyTarget.innerText()), 'retiring sooner has its own target corpus')
    .not.toBe(money(await baselineTarget.innerText()));

  await expect(page.locator('.sim-chart')).toContainText('Baseline target @60');
  await expect(page.locator('.sim-chart-note')).toContainText('Baseline target @60');
  await expect(page.locator('.sim-chart-note')).toContainText(
    'lines flatten after each scenario reaches its own target age');
  await expect(page.locator('#simChartDesc')).toContainText('Scenario targets can differ');
  await expect(page.locator('#simChartDesc')).toContainText('flattens');
  await page.locator('.sim-data summary').click();
  await expect(page.locator('.sim-data')).toContainText('Flat values after a scenario target age');
  await expect(page.locator('.sim-chart-wrap')).toHaveCount(1);
  await expect(page.locator('.sim-chart-wrap')).toHaveAttribute('tabindex', '0');
  expect(errors).toEqual([]);
});
