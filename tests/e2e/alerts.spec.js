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
  // Nothing needs attention, so the nav carries no badge and no count is
  // announced beyond the plain destination name.
  await expect(page.locator('#navAlertBadge')).toBeHidden();
  await expect(page.locator('.nav-primary a[data-vm-nav="top"]:has-text("Dashboard")'))
    .toHaveAttribute('aria-label', 'Dashboard');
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
    const secondPreviousMonth = new Date(today.getFullYear(), today.getMonth() - 2, 1);
    const secondPreviousKey = iso(secondPreviousMonth).slice(0, 7);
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
    await DataProvider.saveTransaction({
      accountId: account.id, date: secondPreviousKey + '-12', type: 'expense',
      amount: 300, category: 'food', note: 'Older food'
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

  // The nav badge repeats the same count as text, and the link's accessible
  // name spells it out instead of relying on colour.
  const totalAlerts = Number(((await page.locator('#alertsCount').innerText()).match(/^\d+/) || [0])[0]);
  expect(totalAlerts).toBeGreaterThan(0);
  const badge = page.locator('#navAlertBadge');
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText(String(totalAlerts));
  await expect(page.locator('.nav-primary a[data-vm-nav="top"]:has-text("Dashboard")'))
    .toHaveAttribute('aria-label', new RegExp('^Dashboard, ' + totalAlerts + ' alerts? needs? attention$'));

  const alertText = await page.locator('#alertsList').innerText();
  expect(alertText).not.toContain('secret merchant note');
  expect(alertText).not.toContain('target date passed');
  await expect(page.locator('.alert-disclosure p')).toContainText('more than twice the median');
  await expect(page.locator('.alert-disclosure p')).toContainText('last three complete months');
  await expect(page.locator('.alert-disclosure p')).toContainText('Nothing is uploaded');
  await expect(page.locator('.alert-disclosure p')).not.toContainText('not financial advice');
  await expect(page.locator('.alert-disclosure p')).toContainText('planning signals');
  await expect(page.locator('#checkupList')).toBeVisible();
  await expect(page.locator('.checkup-disclosure p')).toContainText('within 7 days');
  await expect(page.locator('.checkup-disclosure p')).toContainText('14 days after its expected date');

  const hrefs = await page.locator('#alertsList .alert-action')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(hrefs.length).toBeGreaterThan(0);
  hrefs.forEach((href) => expect(href).toMatch(/^#/));

  const names = await page.locator('#alertsList .alert-action')
    .evaluateAll((links) => links.map((link) => link.getAttribute('aria-label')));
  expect(new Set(names).size).toBe(names.length);

  await audit(page, 'active alerts');
  await page.evaluate(() => window.VMTheme.set('light'));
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

test('the nav badge shows the count on pages that do not render the alerts list', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  // Start clear: no badge on the Dashboard.
  await expect(page.locator('#navAlertBadge')).toBeHidden();

  await page.evaluate(async () => {
    const today = new Date();
    const date = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, '0'),
      String(today.getDate()).padStart(2, '0')
    ].join('-');
    await DataProvider.saveTransaction({
      date, type: 'expense', amount: 2000, category: 'food', note: 'Over budget'
    });
    await DataProvider.saveBudget({ month: date.slice(0, 7), limits: { food: 2500 } });
  });

  // Accounts renders no visible alert list, but still publishes the badge from
  // the same engine, so the count does not disappear when the user navigates.
  await page.goto('/dashboard/accounts/index.html');
  await expect(page.locator('#alertsList')).toBeHidden();

  const badge = page.locator('#navAlertBadge');
  await expect(badge).toBeVisible();
  const total = Number(await badge.innerText());
  expect(total).toBeGreaterThan(0);
  await expect(page.locator('.nav-primary a[data-vm-nav="top"]:has-text("Dashboard")'))
    .toHaveAttribute('aria-label', new RegExp('^Dashboard, ' + total + ' alerts? needs? attention$'));

  // The count must not push the phone nav past the viewport.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(badge).toBeVisible();
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'horizontal overflow at 390px').toBeLessThanOrEqual(0);
  const box = await badge.boundingBox();
  expect(box).not.toBeNull();
  if (box) expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});
