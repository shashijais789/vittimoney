// v73 home-loan honesty gate: no fabricated start date, no invented
// paid-EMI progress before the user supplies one, and an explicit note that
// the estimate assumes on-time payments. Saved plans still restore as-is.
// Real clicks/typing only — no fake clocks, timers or off-origin requests.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const START_DATE = '2024-04-05';
const HONESTY_NOTE = 'Assumes every EMI was paid on time since the start date you entered. This is an estimate, not a record of payments.';

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

function expectNoOffOriginRequests(requests, page) {
  const origin = new URL(page.url()).origin;
  const offOrigin = requests.filter((url) => (
    !url.startsWith(origin) && !/^(about:|blob:|data:)/.test(url)
  ));
  expect(offOrigin, 'no off-origin requests').toEqual([]);
}

function honestyNote(page) {
  return page.locator('.note').filter({ hasText: 'Assumes every EMI was paid on time' });
}

test('A — a fresh public home-loan page asks for a start date instead of inventing one', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await page.goto('/calculators/home-loan/index.html');

  await expect(page.locator('#startDate')).toHaveValue('');
  await expect(page.locator('#results')).not.toHaveClass(/show/);
  await expect(page.locator('#scheduleSection')).toBeHidden();
  await expect(page.locator('.summary-new')).toBeHidden();
  await expect(page.locator('#sumEmisPaid')).toBeHidden();
  await expect(page.locator('#sumTotalEmi')).toBeHidden();
  expect(await page.locator('body').innerText()).not.toContain('EMIs Paid');

  await page.fill('#amount', '4000000');
  await page.fill('#rate', '8.5');
  await page.fill('#years', '20');
  await page.click('#calculate');
  await expect(page.locator('#error')).toHaveText('Please select a start date.');
  await expect(page.locator('#results')).not.toHaveClass(/show/);
  await expect(page.locator('#scheduleSection')).toBeHidden();
  await expect(page.locator('.summary-new')).toBeHidden();

  expect(errors, 'console/page errors').toEqual([]);
  expectNoOffOriginRequests(requests, page);
});

test('B — a fresh signed-in twin shows the honesty note only after a real date computes', async ({ page }) => {
  await stubExternal(page);
  await createProfile(page);
  const errors = attachDiagnostics(page);

  await page.goto('/dashboard/tools/home-loan/index.html');
  await expect(page.locator('#accountBanner')).toContainText('Signed-in workspace');
  await expect(page.locator('#startDate')).toHaveValue('');
  await expect(page.locator('#results')).not.toHaveClass(/show/);
  await expect(page.locator('#scheduleSection')).toBeHidden();
  await expect(page.locator('.summary-new')).toBeHidden();
  await expect(honestyNote(page)).toHaveCount(1);
  await expect(honestyNote(page)).toBeHidden();

  await page.fill('#amount', '4000000');
  await page.fill('#rate', '8.5');
  await page.fill('#years', '20');
  await page.fill('#startDate', START_DATE);
  await page.click('#calculate');

  await expect(page.locator('#error')).toHaveText('');
  await expect(page.locator('#results')).toHaveClass(/show/);
  await expect(page.locator('#scheduleSection')).toBeVisible();
  await expect(page.locator('.summary-new')).toBeVisible();
  await expect(honestyNote(page)).toBeVisible();
  await expect(honestyNote(page)).toContainText(HONESTY_NOTE);

  expect(errors, 'console/page errors').toEqual([]);
});

test('C — saved plans restore their explicit date; with no saved plan no date appears', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/calculators/home-loan/index.html');
  await expect(page.locator('#startDate')).toHaveValue('');

  await page.fill('#amount', '4000000');
  await page.fill('#rate', '8.5');
  await page.fill('#years', '20');
  await page.fill('#startDate', START_DATE);
  await page.click('#saveBtn');
  await expect(page.locator('#planStatus')).toContainText('Saved inputs on this device only.');
  await expect(page.locator('#results')).toHaveClass(/show/);

  await page.reload();
  await expect(page.locator('#startDate')).toHaveValue(START_DATE);
  await expect(page.locator('#results')).toHaveClass(/show/);
  await expect(page.locator('#scheduleSection')).toBeVisible();
  await expect(honestyNote(page)).toBeVisible();
  await expect(honestyNote(page)).toContainText(HONESTY_NOTE);

  // Removing the saved plan leaves the same clean state as a first visit.
  await page.evaluate(() => localStorage.removeItem('loanCalc'));
  await page.reload();
  await expect(page.locator('#startDate')).toHaveValue('');
  await expect(page.locator('#results')).not.toHaveClass(/show/);
  await expect(page.locator('#scheduleSection')).toBeHidden();
  await expect(honestyNote(page)).toBeHidden();

  expect(errors, 'console/page errors').toEqual([]);
});
