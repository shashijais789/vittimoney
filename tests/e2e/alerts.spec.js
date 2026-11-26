// Dashboard alerts are derived only from the unlocked records on this device.
// These tests seed encrypted records through DataProvider and check that the
// UI stays local, honest and accessible in both themes.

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

test('empty alerts state is honest and accessible', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await expect(page.locator('#alertsList .empty-state')).toBeVisible();
  await expect(page.locator('#alertsList .empty-state')).toContainText('No alerts right now');
  await expect(page.locator('#alertsCount')).toContainText('All clear');
  await expect(page.locator('#dashRail a[href="#alertsSection"]')).toHaveText('Alerts');
  await audit(page, 'empty alerts');
  expect(errors).toEqual([]);
});

test('alerts surface budget, cash-flow, category spike and goal risks locally', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.evaluate(async () => {
    const iso = (date) => [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')
    ].join('-');
    const today = new Date();
    const month = iso(today).slice(0, 7);
    const previousMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const previousKey = iso(previousMonth).slice(0, 7);
    const targetDate = new Date(today.getFullYear(), today.getMonth() + 6, 15);
    const account = await DataProvider.saveAccount({
      name: 'Alerts bank', type: 'bank', balance: 0
    });

    await DataProvider.saveTransaction({
      accountId: account.id, date: iso(today), type: 'expense',
      amount: 2000, category: 'food', note: 'secret merchant note'
    });
    await DataProvider.saveBudget({ month, limits: { food: 2500 } });
    await DataProvider.saveTransaction({
      accountId: account.id, date: previousKey + '-05', type: 'expense',
      amount: 200, category: 'food', note: 'Earlier food'
    });
    await DataProvider.saveTransaction({
      accountId: account.id, date: previousKey + '-15', type: 'expense',
      amount: 200, category: 'food', note: 'Another earlier food'
    });
    await DataProvider.saveGoal({
      name: 'Emergency fund', kind: 'savings', targetAmount: 100000,
      saved: 10000, monthlyContribution: 100, targetDate: iso(targetDate)
    });
  });

  await page.reload();
  await expect(page.locator('#alertsList .alert-item').first()).toBeVisible();

  for (const type of ['budget', 'cashflow', 'spike', 'goal']) {
    await expect(page.locator('#alertsList .alert-item[data-type="' + type + '"]')).not.toHaveCount(0);
  }
  await expect(page.locator('#alertsList .alert-item[data-severity="critical"]')).not.toHaveCount(0);
  await expect(page.locator('#alertsCount')).toContainText('urgent');
  await expect(page.locator('#alertsCount')).toContainText('local only');
  await expect(page.locator('#alertsUpdated')).toContainText('Updated ');

  const alertText = await page.locator('#alertsList').innerText();
  expect(alertText).not.toContain('secret merchant note');
  expect(alertText).not.toContain('target date passed');

  const hrefs = await page.locator('#alertsList .alert-action')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(hrefs.length).toBeGreaterThan(0);
  hrefs.forEach((href) => expect(href).toMatch(/^#/));

  const names = await page.locator('#alertsList .alert-action')
    .evaluateAll((links) => links.map((link) => link.getAttribute('aria-label')));
  expect(new Set(names).size).toBe(names.length);

  await audit(page, 'active alerts');
  await page.click('#btn-light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.waitForTimeout(250); // let theme colour transitions settle before sampling contrast
  await audit(page, 'active alerts in light mode');
  expect(errors).toEqual([]);
});

test('alert actions navigate to the right dashboard section', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.evaluate(async () => {
    const today = new Date();
    const date = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, '0'),
      String(today.getDate()).padStart(2, '0')
    ].join('-');
    await DataProvider.saveTransaction({
      date, type: 'expense', amount: 2000, category: 'food', note: 'Budget review'
    });
    await DataProvider.saveBudget({ month: date.slice(0, 7), limits: { food: 2500 } });
  });

  await page.reload();
  const budgetAction = page.locator('#alertsList .alert-item[data-type="budget"] .alert-action').first();
  await expect(budgetAction).toBeVisible();
  await budgetAction.click();

  expect(await page.evaluate(() => window.location.hash)).toBe('#budgetSection');
  await expect(page.locator('#budgetSection')).toBeVisible();
  expect(errors).toEqual([]);
});
