// Decision prompts are review questions chosen on this device from the saved
// runway and tax plan. These tests prove the section stays hidden for a fresh
// profile, shows at most two questions with their exact inputs, keeps names and
// notes out, deep-links into the Planner tabs, and never leaves the origin.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, showAllScreens, stubExternal } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const APP_ORIGIN = 'http://127.0.0.1:' + (process.env.VM_TEST_PORT || 3000);
const SECRETS = Object.freeze({
  account: 'SECRET-BANK-NAME-1234',
  note: 'SECRET-NOTE-XYZ-991',
  id: 'secret-decision-account-0001'
});

test.use({ bypassCSP: true });

let offOriginRequests = [];

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
  offOriginRequests = [];
  page.on('request', (request) => {
    const url = new URL(request.url(), page.url());
    if (url.protocol === 'data:' || url.protocol === 'blob:') return;
    if (url.origin !== APP_ORIGIN) offOriginRequests.push(url.href);
  });
});

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run({
    include: [['#decisionPrompts']]
  }, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
  }));
  const summary = results.violations.map((violation) => (
    violation.id + ' (' + violation.impact + '): ' + violation.nodes.slice(0, 3).map((node) => (
      node.target.join(' ') + ' — ' + String(node.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

async function seed(page, { balance, deductions }) {
  await page.evaluate(async (options) => {
    await VMPlan.saveBaseline({
      income: '150000', period: 'monthly', dob: '1985-02-03', expenses: '20000'
    });
    if (options.deductions) {
      const snapshot = await DataProvider.getLatestSnapshot();
      snapshot.inputs.deductions = { sec80c: options.deductions };
      await DataProvider.saveSnapshot(snapshot);
    }
    await DataProvider.saveAccount({
      id: options.id, name: options.account, note: options.note,
      type: 'bank', balance: options.balance
    });
  }, {
    balance,
    deductions,
    id: SECRETS.id,
    account: SECRETS.account,
    note: SECRETS.note
  });
  await page.reload();
  await showAllScreens(page);
}

test('a fresh profile is never prompted about tax or a buffer', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.waitForTimeout(300);
  await expect(page.locator('#decisionPrompts')).toBeHidden();
  await expect(page.locator('#decisionPromptCards .decision-card')).toHaveCount(0);
  expect(offOriginRequests, 'no off-origin requests').toEqual([]);
  expect(errors).toEqual([]);
});

test('surplus cash and unused 80C room become two questions with their inputs', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seed(page, { balance: 300000, deductions: 80000 });

  await expect(page.locator('#decisionPrompts')).toBeVisible();
  await expect(page.locator('#decisionPromptsStatus'))
    .toHaveText('2 questions · local only · no advice');

  const cards = page.locator('#decisionPromptCards .decision-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toHaveAttribute('data-prompt', 'buffer-surplus');
  await expect(cards.nth(1)).toHaveAttribute('data-prompt', 'tax-80c');

  const buffer = cards.nth(0);
  await expect(buffer.locator('.decision-question')).toContainText('a 6-month default target');
  await expect(buffer.locator('.decision-question')).toContainText('₹1,80,000');
  await expect(buffer.locator('.decision-detail')).toContainText('₹3,00,000');
  await expect(buffer.locator('.decision-detail')).toContainText('₹1,20,000');
  await expect(buffer.locator('.decision-action')).toHaveAttribute(
    'href', 'planner/index.html#tool=sip-goal');
  await expect(buffer.locator('.decision-action')).toHaveAttribute(
    'aria-label', 'Plan a monthly goal for your cash buffer');
  await expect(buffer.locator('.decision-row')).toHaveCount(5);
  await expect(buffer.locator('.decision-row-label').nth(1))
    .toHaveText('Monthly essentials + loan EMIs');

  const tax = cards.nth(1);
  await expect(tax.locator('.decision-question')).toContainText('unused Section 80C room');
  await expect(tax.locator('.decision-question')).toContainText('₹70,000');
  await expect(tax.locator('.decision-detail')).toContainText('old regime only');
  await expect(tax.locator('.decision-detail')).toContainText('new regime');
  await expect(tax.locator('.decision-action')).toHaveAttribute(
    'href', 'planner/index.html#tool=income-tax');
  await expect(tax.locator('.decision-row')).toHaveCount(4);

  // The exact inputs are disclosed on demand, not hidden in the copy.
  await tax.locator('.decision-inputs summary').click();
  await expect(tax.locator('.decision-inputs')).toHaveAttribute('open', '');
  await expect(tax.locator('.decision-row-label')).toHaveText([
    'Annual income', 'Declared 80C', '80C cap', 'Unused room'
  ]);

  const text = await page.locator('#decisionPrompts').innerText();
  expect(text).not.toContain(SECRETS.account);
  expect(text).not.toContain(SECRETS.note);
  expect(text).not.toContain(SECRETS.id);
  expect(text).not.toContain('guaranteed saving');
  await expect(page.locator('.decision-disclosure p')).toContainText('These review questions use only records saved on this device');

  const hrefs = await page.locator('#decisionPromptCards .decision-action')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(hrefs).toEqual([
    'planner/index.html#tool=sip-goal',
    'planner/index.html#tool=income-tax'
  ]);

  await expect(page.locator('.decision-disclosure p')).toContainText('exact inputs');
  await expect(page.locator('.decision-disclosure p')).toContainText('Nothing is uploaded');
  await audit(page, 'decision prompts');
  expect(offOriginRequests, 'no off-origin requests').toEqual([]);
  expect(errors).toEqual([]);
});

test('a buffer gap opens the Planner on the goal tab', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seed(page, { balance: 60000 });

  const gap = page.locator('#decisionPromptCards .decision-card[data-prompt="buffer-gap"]');
  await expect(gap).toBeVisible();
  await expect(gap.locator('.decision-question')).toContainText('covers 3 months');
  await expect(gap.locator('.decision-question')).toContainText('plan the gap');
  await expect(gap.locator('.decision-detail')).toContainText('₹60,000');

  await gap.locator('.decision-action').click();
  await expect(page).toHaveURL(/\/dashboard\/planner\/index\.html#tool=sip-goal$/);
  await expect(page.locator('#plannerTab-sip-goal')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#plannerFrame')).toHaveAttribute(
    'src', /sip-goal\/index\.html\?embed=1/);

  expect(errors).toEqual([]);
});

test('the questions reflow at 390px without horizontal overflow', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seed(page, { balance: 300000, deductions: 80000 });
  await page.setViewportSize({ width: 390, height: 844 });

  await expect(page.locator('#decisionPromptCards .decision-card')).toHaveCount(2);
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'horizontal overflow at 390px').toBeLessThanOrEqual(1);

  await page.evaluate(() => window.VMTheme.set('light'));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.waitForTimeout(250);
  await audit(page, 'decision prompts in light mode at 390px');
  expect(errors).toEqual([]);
});

test('a question can be dismissed for this tab without writing records', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seed(page, { balance: 300000, deductions: 80000 });

  const snapshotState = () => page.evaluate(async () => JSON.stringify({
    accounts: await DataProvider.listAccounts(),
    goals: await DataProvider.listGoals(),
    loans: await DataProvider.listLoans(),
    transactions: await DataProvider.listTransactions()
  }));
  const before = await snapshotState();

  const cards = page.locator('#decisionPromptCards .decision-card');
  await expect(cards).toHaveCount(2);
  const dismiss = cards.nth(0).getByRole('button', { name: 'Dismiss this question' });
  await expect(dismiss).toBeVisible();
  await dismiss.click();

  // The dismissed question disappears and the count follows, without a reload.
  await expect(page.locator('.decision-card[data-prompt="buffer-surplus"]')).toHaveCount(0);
  await expect(page.locator('.decision-card[data-prompt="tax-80c"]')).toBeVisible();
  await expect(page.locator('#decisionPromptsStatus'))
    .toHaveText('1 question · local only · no advice');

  // Dismissal is per-tab state, so it survives a reload of the same tab…
  await page.reload();
  await showAllScreens(page);
  await expect(page.locator('#decisionPrompts .decision-card')).toHaveCount(1);
  await expect(page.locator('.decision-card[data-prompt="tax-80c"]')).toBeVisible();

  // …and can be reset without touching a single encrypted record.
  await page.evaluate(() => sessionStorage.removeItem('vm_decision_dismissed'));
  await page.reload();
  await showAllScreens(page);
  await expect(page.locator('#decisionPrompts .decision-card')).toHaveCount(2);

  expect(await snapshotState(), 'dismissal must not write records').toBe(before);
  expect(errors).toEqual([]);
});

test('one footer note carries the planning disclaimer globally', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const notes = page.locator('footer .foot-note');
  await expect(notes).toHaveCount(1);
  await expect(notes).toHaveText('Estimates are for planning, not financial advice.');

  // The note is the single global disclaimer; a fresh profile sees no cards,
  // and its hidden review section still owns exactly one expandable explanation.
  await expect(page.locator('#decisionPrompts .decision-disclosure')).toHaveCount(1);
  await expect(page.locator('#decisionPromptCards .decision-card')).toHaveCount(0);
  expect(errors).toEqual([]);
});
