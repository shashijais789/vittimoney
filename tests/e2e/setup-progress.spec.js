// W3: guided first run. The Overview shows a four-step setup checklist derived
// from real local records, and the deterministic next-action block hides once
// setup is complete. Empty states carry a direct action instead of dead copy.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

test.use({ serviceWorkers: 'block' });

function pad(part) { return String(part).padStart(2, '0'); }
function todayIso() {
  const date = new Date();
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

test('fresh profile sees the setup checklist with snapshot and goal already done', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const setup = page.locator('#overviewSetup');
  await expect(setup).toBeVisible();
  await expect(page.locator('#overviewSetupSummary')).toHaveText('2 of 4 steps done.');

  // Onboarding saves the money snapshot and creates the linked FIRE goal.
  await expect(page.locator('#overviewSetup [data-step="snapshot"]')).toHaveClass(/is-done/);
  await expect(page.locator('#overviewSetup [data-step="goal"]')).toHaveClass(/is-done/);
  // No records yet, so these steps stay actionable.
  await expect(page.locator('#overviewSetup [data-step="account"]')).not.toHaveClass(/is-done/);
  await expect(page.locator('#overviewSetup [data-step="transaction"]')).not.toHaveClass(/is-done/);
  await expect(page.locator('#overviewSetup [data-step="account"] .setup-step-action')).toBeVisible();

  // Next-action cards remain while setup is incomplete.
  await expect(page.locator('#overviewNext')).toBeVisible();
  expect(errors).toEqual([]);
});

test('checklist ticks from real records and hides when setup is complete', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.evaluate(async (date) => {
    await DataProvider.saveAccount({ name: 'Setup bank', type: 'bank', balance: 50000 });
    await DataProvider.saveTransaction({
      type: 'income', amount: 60000, category: 'salary', date, note: 'Setup fixture'
    });
  }, todayIso());

  // Records modules announce changes with this event; Overview re-reads and
  // recomputes the checklist from them.
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('vm:records-changed')));
  await expect(page.locator('#overviewSetup')).toBeHidden();
  // Next-action cards are not setup steps; they stay useful and are only
  // hidden when the user dismisses them.
  await expect(page.locator('#overviewNext')).toBeVisible();

  await page.locator('#overviewNextDismiss').click();
  await expect(page.locator('#overviewNext')).toBeHidden();
  await page.reload();
  await expect(page.locator('#overviewNext')).toBeHidden();
  expect(errors).toEqual([]);
});

test('empty states offer a direct action that opens the existing form', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  // Accounts: the inline action uses the same delegates as the + Add account button.
  await expect(page.locator('#accountsList .empty-state-action')).toBeVisible();
  await page.locator('#accountsList .empty-state-action').click();
  await expect(page.locator('#accountForm')).toBeVisible();
  await page.locator('#cancelAccountBtn').click();
  await expect(page.locator('#accountForm')).toBeHidden();

  // Recording a transaction needs an account; add one the way the app does and
  // let the records modules reload.
  await page.evaluate(async () => {
    await DataProvider.saveAccount({ name: 'Empty action bank', type: 'bank', balance: 25000 });
    document.dispatchEvent(new Event('vm:external-change'));
  });
  await expect(page.locator('#accountsList .empty-state-action')).toHaveCount(0);

  // Transactions: the inline action opens the transaction modal.
  await expect(page.locator('#txList [data-add-tx]')).toBeVisible();
  await page.locator('#txList [data-add-tx]').click();
  await expect(page.locator('#txForm')).toBeVisible();
  await page.locator('#cancelTxBtn').click();
  await expect(page.locator('#txForm')).toBeHidden();

  // Goals: onboarding created a FIRE goal, which is rendered as a plan row.
  // Remove it so the targets empty state (and its direct action) is reachable.
  await page.evaluate(async () => {
    const goals = await DataProvider.listGoals();
    for (const goal of goals) {
      if (goal.kind === 'fire') await DataProvider.deleteGoal(goal.id);
    }
    document.dispatchEvent(new Event('vm:external-change'));
  });
  await expect(page.locator('#goalList [data-add-goal]')).toBeVisible();
  await page.locator('#goalList [data-add-goal]').click();
  await expect(page.locator('#goalForm')).toBeVisible();
  await page.locator('#cancelGoalBtn').click();
  await expect(page.locator('#goalForm')).toBeHidden();

  expect(errors).toEqual([]);
});
