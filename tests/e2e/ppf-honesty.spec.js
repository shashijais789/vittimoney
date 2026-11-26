// PPF rate honesty: both twins present the prefilled rate as an editable
// assumption, never as a current or official PPF rate. Copy-only change — the
// rate, validation, math and local save/restore stay intact. Real clicks and
// typing only; no fake clocks, no network and no off-origin requests.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const ASSUMED_NOTE = 'Assumed example — edit to your own rate. VittiMoney does not supply a current or official rate.';
const RESULTS_NOTE = 'Based only on the rate you entered above; not a current-rate quote, not advice.';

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

function noteWith(page, text) {
  return page.locator('.note').filter({ hasText: text }).first();
}

function moneyValue(text) {
  const value = Number(String(text).replace(/[^0-9.]/g, ''));
  return Number.isFinite(value) ? value : NaN;
}

async function expectAssumptionCopy(page) {
  const subtitle = (await page.locator('.page-sub').innerText()).toLowerCase();
  expect(subtitle, 'subtitle describes an assumed annual rate').toContain('assumed annual rate');
  expect(subtitle, 'no current-rate claim in the subtitle').not.toContain('current ppf rate');

  await expect(page.locator('label[for="rate"]')).toHaveText('Assumed Annual Rate');

  const assumedNote = noteWith(page, 'Assumed example');
  await expect(assumedNote).toBeVisible();
  await expect(assumedNote).toContainText(ASSUMED_NOTE);

  const resultsNote = noteWith(page, 'Based only on the rate you entered above');
  await expect(resultsNote).toBeVisible();
  await expect(resultsNote).toContainText(RESULTS_NOTE);
}

test('A — the public PPF page labels the rate as an editable assumption', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await page.goto('/calculators/ppf/index.html');

  await expectAssumptionCopy(page);
  await expect(page.locator('#rate')).toHaveValue('7.1');

  expect(errors, 'console/page errors').toEqual([]);
  expectNoOffOriginRequests(requests, page);
});

test('B — the signed-in PPF twin keeps the copy, Disclaimer link and working math', async ({ page }) => {
  await stubExternal(page);
  await createProfile(page);
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);

  await page.goto('/dashboard/tools/ppf/index.html');
  await expect(page.locator('#accountBanner')).toContainText('Signed-in workspace');
  await expectAssumptionCopy(page);
  await expect(page.locator('#rate')).toHaveValue('7.1');

  const disclaimerLinks = page.locator('a').filter({ hasText: /^Disclaimer$/ });
  await expect(disclaimerLinks.first()).toBeVisible();
  const disclaimerPaths = await disclaimerLinks.evaluateAll((els) => els.map((el) => {
    try {
      return new URL(el.getAttribute('href'), window.location.href).pathname;
    } catch (e) {
      return null;
    }
  }));
  expect(disclaimerPaths, 'a visible Disclaimer link resolves to the root page')
    .toContain('/disclaimer.html');

  await page.click('#calculate');
  await expect(page.locator('#error')).toHaveText('');
  await expect(page.locator('#results')).toHaveClass(/show/);
  const invested = moneyValue(await page.locator('#invested').innerText());
  const maturity = moneyValue(await page.locator('#maturity').innerText());
  expect(invested, 'an invested amount is computed').toBeGreaterThan(0);
  expect(maturity, 'a real maturity figure is computed').toBeGreaterThan(invested);

  expect(errors, 'console/page errors').toEqual([]);
  expectNoOffOriginRequests(requests, page);
});

test('C — saved PPF inputs restore while the assumption copy persists', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await page.goto('/calculators/ppf/index.html');

  const editedRate = '6.5';
  await page.fill('#rate', editedRate);
  await page.click('#saveBtn');
  await expect(page.locator('#planStatus')).toContainText('Saved inputs on this device');

  await page.reload();
  await expectAssumptionCopy(page);
  await expect(page.locator('#rate')).toHaveValue(editedRate);

  expect(errors, 'console/page errors').toEqual([]);
  expectNoOffOriginRequests(requests, page);
});
