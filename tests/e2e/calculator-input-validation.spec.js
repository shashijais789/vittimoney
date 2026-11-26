// v70 rate-input guard: blank or non-numeric rate fields must produce an
// explicit inline error instead of a silent ₹0.00 / NaN result. These checks
// use real clicks only — no fake clocks, no timers and no off-origin requests.
// Accessibility is covered by accessibility.spec.js, so no axe audit is run here.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const RATE_ERROR = 'Please enter a valid interest rate.';
const RETURN_ERROR = 'Please enter a valid expected return.';
const INFLATION_ERROR = 'Please enter a valid inflation rate.';

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

function expectNoExternalRequests(requests, page) {
  const origin = new URL(page.url()).origin;
  const external = requests.filter((url) => (
    !url.startsWith(origin) && !/^(about:|blob:|data:)/.test(url)
  ));
  expect(external, 'no off-origin requests').toEqual([]);
}

async function expectNoFalseResult(page) {
  // The results block is the false-result surface. Home loan restores a full
  // amortisation schedule on load, whose summary may legitimately contain
  // ₹0.00 for prepayments/top-ups, so scope the ₹0.00 check to the results
  // block while keeping the whole-page NaN check.
  const resultsText = await page.locator('#results').innerText();
  expect(resultsText, 'results must not show NaN or a ₹0.00 placeholder').not.toMatch(/NaN|₹0\.00/);
  const bodyText = await page.locator('body').innerText();
  expect(bodyText, 'page must not show NaN').not.toContain('NaN');
}

async function expectRateRejected(page) {
  const error = page.locator('#error');
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(error).toHaveText(RATE_ERROR);
  await expect(page.locator('#results')).not.toHaveClass(/show/);
  await expectNoFalseResult(page);
}

test('A — home loan rejects a blank rate but keeps valid input working', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await page.goto('/calculators/home-loan/index.html');

  // This calculator restores a result on load. Start from a clean
  // pre-calculation state so the assertion proves the invalid submit does not
  // reveal results, without changing any application data.
  await page.evaluate(() => document.getElementById('results').classList.remove('show'));

  await page.fill('#rate', '');
  await page.click('#calculate');
  await expectRateRejected(page);

  // A valid rate still calculates. Home loan also requires a start date.
  await page.fill('#rate', '8.3');
  await page.fill('#startDate', '2024-04-05');
  await page.click('#calculate');
  await expect(page.locator('#error')).toHaveText('');
  await expect(page.locator('#results')).toHaveClass(/show/);
  const emi = await page.locator('#monthly').innerText();
  expect(emi, 'monthly EMI must be a real figure').toMatch(/₹[\d,]+/);
  expect(emi, 'monthly EMI must not be NaN or a zero placeholder').not.toMatch(/NaN|₹0(\.00)?/);

  expect(errors, 'console/page errors').toEqual([]);
  expectNoExternalRequests(requests, page);
});

test('B — other loan and PPF reject a blank rate', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);

  for (const url of ['/calculators/other-loan/index.html', '/calculators/ppf/index.html']) {
    await page.goto(url);
    await page.fill('#rate', '');
    await page.click('#calculate');
    await expectRateRejected(page);
  }

  expect(errors, 'console/page errors').toEqual([]);
  expectNoExternalRequests(requests, page);
});

test('C — SIP goal rejects a blank expected return and a blank inflation rate', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await page.goto('/calculators/sip-goal/index.html');

  // Inflation starts off; the expected-return guard must fire on its own.
  await expect(page.locator('#inflOff')).toBeChecked();
  await page.fill('#rate', '');
  await page.click('#calculate');
  const error = page.locator('#error');
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(error).toHaveText(RETURN_ERROR);
  await expect(page.locator('#results')).not.toHaveClass(/show/);
  await expectNoFalseResult(page);

  // Restore the good return, enable inflation via its visible label (the radio
  // itself is visually hidden) and leave the inflation field blank.
  await page.fill('#rate', '12');
  await page.click('label[for="inflOn"]');
  await expect(page.locator('#inflOn')).toBeChecked();
  await expect(page.locator('#inflRate')).toBeVisible();
  await page.fill('#inflRate', '');
  await page.click('#calculate');
  await expect(error).toHaveText(INFLATION_ERROR);
  await expect(page.locator('#results')).not.toHaveClass(/show/);
  await expectNoFalseResult(page);

  expect(errors, 'console/page errors').toEqual([]);
  expectNoExternalRequests(requests, page);
});

test('D — signed-in calculator twin has the same guard', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);

  await page.goto('/dashboard/tools/home-loan/index.html');
  await expect(page.locator('#accountBanner')).toContainText('Signed-in workspace');
  await expect(page.locator('#rate')).toBeVisible();

  // Like the public page, the twin restores a result on load; clear the class
  // so this proves the invalid submit does not reveal results.
  await page.evaluate(() => document.getElementById('results').classList.remove('show'));
  await page.fill('#rate', '');
  await page.click('#calculate');
  await expectRateRejected(page);

  expect(errors, 'console/page errors').toEqual([]);
  expectNoExternalRequests(requests, page);
});
