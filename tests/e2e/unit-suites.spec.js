// Every existing in-browser unit suite becomes part of the release gate.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, stubExternal } = require('./helpers');

const SUITES = [
  'allocation-check', 'alerts', 'analytics', 'backup-check', 'budget', 'budget-baseline', 'calendar-day', 'cashflow', 'cashflow-health', 'category-rules', 'data-check', 'decision-prompts', 'document-reminders', 'debt-planner', 'finance',
  'goal-pace', 'holdings', 'household-merge', 'insights', 'net-worth-trajectory', 'overview', 'overview-next', 'plan', 'progress-narrative', 'quick-parse', 'records', 'report-builder', 'transaction-checkup',
  'scenario-simulator',
  'session-guard',
  'statement-import',
  'tax-planner',
];

for (const suite of SUITES) {
  test(`${suite} unit suite`, async ({ page }) => {
    const errors = attachDiagnostics(page);
    await stubExternal(page);
    await page.goto(`/tests/${suite}.test.html`);
    await expect(page.locator('#summary')).toHaveText(/^\d+\/\d+ passed$/);

    const summary = (await page.locator('#summary').textContent()).trim();
    const [passed, total] = summary.split(' passed')[0].split('/').map(Number);
    expect(total, `${suite}: ${summary}`).toBeGreaterThan(0);
    expect(passed, `${suite}: ${summary}`).toBe(total);
    expect(await page.locator('#results strong').filter({ hasText: 'FAIL' }).count()).toBe(0);
    expect(errors, `${suite} console errors`).toEqual([]);
  });
}
