// W2 + W4: the Overview summarises four non-duplicate signals and labels each
// monthly figure as estimated or recorded. Net worth appears once in the hero.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

test.use({ serviceWorkers: 'block' });

function pad(part) { return String(part).padStart(2, '0'); }
function todayIso() {
  const date = new Date();
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

test('overview KPIs are four distinct signals, not a second net-worth chip', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const labels = await page.locator('#overviewKpis .kpi-label').evaluateAll(
    (els) => els.map((el) => el.textContent.trim())
  );
  expect(labels).toEqual(['Savings rate', 'Active EMIs', 'Portfolio return', 'FIRE progress']);
  expect(labels).not.toContain('Net worth');
  expect(labels).not.toContain('Monthly savings');

  // The hero keeps the single net-worth figure.
  await expect(page.locator('#overviewNetWorth')).toBeVisible();
  await expect(page.locator('#kpiNetWorth')).toHaveCount(0);

  // A short narrative sentence sits above the strip.
  await expect(page.locator('#overviewNarrative')).not.toBeEmpty();
  expect(errors).toEqual([]);
});

test('onboarding snapshot produces FIRE progress and an estimated saved label', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await expect(page.locator('#overviewSavedLabel')).toHaveText('Saved this month · Estimated');
  await expect(page.locator('#overviewSavedNote')).toBeVisible();
  // The onboarding snapshot (income, expenses, DOB) is enough to compute FIRE.
  await expect(page.locator('#kpiFireProgress')).not.toHaveText('—');
  await expect(page.locator('#kpiFireDelta')).toContainText('Target in ~');
  expect(errors).toEqual([]);
});

test('recorded transactions switch the label to recorded and keep savings rate honest', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.evaluate(async (date) => {
    await DataProvider.saveTransaction({
      type: 'income', amount: 80000, category: 'salary', date, note: 'Summary fixture'
    });
    await DataProvider.saveTransaction({
      type: 'expense', amount: 30000, category: 'bills', date, note: 'Summary fixture'
    });
    document.dispatchEvent(new CustomEvent('vm:records-changed'));
  }, todayIso());

  await expect(page.locator('#overviewSavedLabel')).toHaveText('Saved this month · Recorded');
  await expect(page.locator('#overviewSavedNote')).toBeHidden();
  await expect(page.locator('#kpiSavingsRate')).not.toHaveText('—');
  await expect(page.locator('#kpiSavingsRateDelta')).not.toHaveText('Add income to see your rate');
  expect(errors).toEqual([]);
});
