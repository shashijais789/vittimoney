// Tax planner UI is derived only from the unlocked snapshot on this device.
// These tests check that the comparison stays local, honest, rerunnable and
// accessible, and that what-if inputs never mutate the saved snapshot.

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

async function seedBaseline(page, opts = {}) {
  const {
    deductions = false,
    sec80c = 80000,
    sec80d = 20000,
    nps80ccd1b = 30000,
    salaried = true,
  } = opts;
  await page.evaluate(async (options) => {
    await VMPlan.saveBaseline({
      income: '150000', period: 'monthly', dob: '1985-02-03', expenses: '50000'
    });
    if (options.deductions || options.salaried === false) {
      const snap = await DataProvider.getLatestSnapshot();
      if (options.deductions) {
        snap.inputs.deductions = {
          sec80c: options.sec80c,
          sec80d: options.sec80d,
          nps80ccd1b: options.nps80ccd1b
        };
      }
      if (options.salaried === false) snap.inputs.salaried = false;
      await DataProvider.saveSnapshot(snap);
    }
  }, { deductions, sec80c, sec80d, nps80ccd1b, salaried });
}

async function runTax(page) {
  // Install the listener before the click so a fast refresh cannot be missed.
  const refreshed = page.evaluate(() => new Promise((resolve) =>
    document.addEventListener('vm:tax-plan-refreshed', resolve, { once: true })));
  await page.click('#taxRunBtn');
  await refreshed;
}

function money(text) {
  return Number(String(text).replace(/[^0-9.-]/g, ''));
}

function taxValue(page, regime) {
  return page.locator('[data-regime="' + regime + '"] [data-metric="tax"] .tax-metric-value');
}

async function snapshotJson(page) {
  return page.evaluate(async () => JSON.stringify(await DataProvider.getLatestSnapshot()));
}

async function spyOnWrites(page) {
  await page.evaluate(() => {
    const names = Object.keys(DataProvider).filter((name) =>
      /^(save|delete|commit|rollback|approve|create|finish|unlock|import)/.test(name));
    window.__taxWriteCalls = [];
    names.forEach((name) => {
      const original = DataProvider[name];
      if (typeof original !== 'function') return;
      DataProvider[name] = function (...args) {
        window.__taxWriteCalls.push(name);
        return original.apply(this, args);
      };
    });
  });
}

test('empty tax planner is honest and accessible', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  // Onboarding writes a baseline; remove it so the empty state is exercised.
  await page.evaluate(async () => {
    const snapshots = await DataProvider.listBaselineSnapshots();
    for (const snapshot of snapshots) await DataProvider.deleteSnapshot(snapshot.id);
  });
  await page.reload();

  await expect(page.locator('#taxPlanResults .empty-state')).toBeVisible();
  await expect(page.locator('#taxPlanResults .empty-state')).toContainText('money snapshot');
  await expect(page.locator('#taxPlanSummary')).toContainText('local only');
  await expect(page.locator('#taxPlanSummary')).toContainText('Nothing to compare yet');
  await expect(page.locator('#dashRail a[href="#taxPlannerSection"]')).toHaveText('Tax planner');
  await expect(page.locator('#taxPlanError')).toBeEmpty();
  expect(errors).toEqual([]);

  await audit(page, 'empty tax planner');
});

test('seeded snapshot shows both regimes, utilisation and local disclosures', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page, { deductions: true });
  await page.reload();

  await expect(page.locator('[data-regime="old"]')).toBeVisible();
  await expect(page.locator('[data-regime="new"]')).toBeVisible();
  await expect(page.locator('[data-regime="old"]')).toContainText('Annual tax');
  await expect(page.locator('[data-regime="new"]')).toContainText('Annual tax');
  await expect(page.locator('#taxPlanRuleset')).toContainText('·');
  for (const key of ['sec80c', 'nps80ccd1b', 'sec80d']) {
    await expect(page.locator('[data-tax-row="' + key + '"]')).toHaveCount(1);
  }
  await expect(page.locator('#taxPlanSummary')).toContainText('local only');
  await expect(page.locator('#taxPlanError')).toBeEmpty();

  const disclosure = page.locator('#taxPlanResults + details');
  await expect(disclosure).toContainText('How are these estimates calculated?');
  await expect(disclosure).toContainText('device');
  await expect(disclosure).toContainText('Nothing is uploaded');
  await expect(disclosure).toContainText('Capital gains');
  await expect(disclosure).not.toContainText('not tax advice');
  await expect(page.locator('#taxPlanResults')).not.toContainText(/PAN|Aadhaar/);
  expect(errors).toEqual([]);

  await audit(page, 'active tax planner');
});

test('extra 80C lowers old-regime tax only and never writes to the snapshot', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page, { deductions: true });
  await page.reload();

  await expect(page.locator('[data-regime="old"]')).toBeVisible();
  const oldTax = taxValue(page, 'old');
  const newTax = taxValue(page, 'new');
  const oldBefore = money(await oldTax.innerText());
  const newBefore = money(await newTax.innerText());
  const before = await snapshotJson(page);
  await spyOnWrites(page);

  await page.fill('#taxExtra80c', '50000');
  await runTax(page);

  const oldAfter = money(await oldTax.innerText());
  const newAfter = money(await newTax.innerText());
  expect(oldAfter, 'extra 80C is only available in the old regime').toBeLessThan(oldBefore);
  expect(newAfter, 'the new regime must be unchanged').toBe(newBefore);
  await expect(page.locator('[data-tax-whatif]')).toBeVisible();
  await expect(page.locator('[data-tax-whatif]')).toContainText('→');
  await expect(page.locator('[data-tax-whatif]')).toContainText('New regime unchanged');
  await expect(page.locator('#taxPlanError')).toBeEmpty();
  expect(await snapshotJson(page), 'what-if must be device-only and unsaved').toBe(before);
  expect(await page.evaluate(() => window.__taxWriteCalls),
    'tax planner must not call any write method').toEqual([]);
  expect(errors).toEqual([]);

  await audit(page, 'extra-80C what-if');
});

test('80C beyond the statutory cap gives no further old-regime reduction', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page, { deductions: true, sec80c: 150000 });
  await page.reload();

  await expect(page.locator('[data-regime="old"]')).toBeVisible();
  const oldTax = taxValue(page, 'old');
  const before = money(await oldTax.innerText());

  await page.fill('#taxExtra80c', '100000');
  await runTax(page);

  expect(money(await oldTax.innerText()), 'the 80C cap must bind').toBe(before);
  const headroom = page.locator('[data-tax-row="sec80c"] [data-cell="headroom"]');
  expect(money(await headroom.innerText()), '80C headroom must be zero').toBe(0);
  await expect(page.locator('[data-tax-whatif]')).toContainText('New regime unchanged');
  expect(errors).toEqual([]);

  await audit(page, 'capped 80C what-if');
});

test('self-employed snapshot keeps the old card and explains the difference', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page, { salaried: false, deductions: true });
  await page.reload();

  await expect(page.locator('[data-regime="old"]')).toBeVisible();
  await expect(page.locator('[data-regime="new"]')).toBeVisible();
  await expect(page.locator('.tax-notes')).toContainText(/self-employed/i);
  await expect(page.locator('#taxPlanSummary')).toContainText('local only');
  expect(errors).toEqual([]);

  await audit(page, 'self-employed tax planner');
});

test('out-of-range extra 80C is visibly clamped and later cleared', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page, { deductions: true });
  await page.reload();

  await expect(page.locator('[data-regime="old"]')).toBeVisible();
  await page.fill('#taxExtra80c', '-1000');
  await runTax(page);

  await expect(page.locator('#taxExtra80c')).toHaveValue('0');
  await expect(page.locator('#taxPlanError')).toContainText('was set to');
  await expect(page.locator('#taxPlanError')).toContainText(
    'Extra annual 80C investment was set to 0.');

  await page.fill('#taxExtra80c', '5000');
  await runTax(page);
  await expect(page.locator('#taxExtra80c')).toHaveValue('5000');
  await expect(page.locator('#taxPlanError')).toBeEmpty();
  expect(errors).toEqual([]);

  await audit(page, 'clamped tax planner control');
});

test('Enter refreshes the comparison and re-enables the run button', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page, { deductions: true });
  await page.reload();

  await expect(page.locator('[data-regime="old"]')).toBeVisible();
  const url = page.url();
  await spyOnWrites(page);
  await page.evaluate(() => {
    const original = DataProvider.getLatestSnapshot.bind(DataProvider);
    window.__taxResolveRead = null;
    DataProvider.getLatestSnapshot = () => new Promise((resolve) => {
      window.__taxResolveRead = () => {
        DataProvider.getLatestSnapshot = original;
        resolve(original());
      };
    });
  });

  const refreshed = page.evaluate(() => new Promise((resolve) =>
    document.addEventListener('vm:tax-plan-refreshed', resolve, { once: true })));
  await page.fill('#taxExtra80c', '5000');
  await page.press('#taxExtra80c', 'Enter');
  await expect(page.locator('#taxRunBtn')).toBeDisabled();

  await page.evaluate(() => window.__taxResolveRead());
  await refreshed;
  await expect(page.locator('#taxRunBtn')).toBeEnabled();
  await expect(page.locator('[data-tax-whatif]')).toBeVisible();
  expect(page.url(), 'Enter must not submit or navigate').toBe(url);
  expect(await page.evaluate(() => window.__taxWriteCalls),
    'keyboard refresh must not call any write method').toEqual([]);
  expect(errors).toEqual([]);

  await audit(page, 'keyboard tax planner control');
});

test('tax planner stays within the viewport at 390px', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page, { deductions: true });
  await page.reload();

  await expect(page.locator('[data-regime="old"]')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.tax-table-wrap')).toHaveAttribute('tabindex', '0');
  await expect(page.locator('.tax-table-wrap')).toHaveAttribute('role', 'region');
  await expect(page.locator('.tax-table-wrap')).toHaveAttribute('aria-label', 'Deduction utilisation');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'page-level horizontal overflow at 390px').toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);

  await audit(page, 'tax planner at 390px');
});
