// v75 projection honesty: a 90-day outlook needs at least one positive income
// and one positive expense record inside the trailing window. Until then the
// dashboard shows dashes, not a fabricated ₹0-based projection. Real clicks and
// typing only — no fake clocks, no network and no off-origin requests.

const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, createProfile, addAccount, addTransaction, stubExternal
} = require('./helpers');

const AMOUNT = '100000';
const EMPTY_NOTE = 'Add at least one income and one expense record to see a 90-day projection.';

function monthDayOffset(monthsBack, day) {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - monthsBack);
  date.setDate(day);
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') +
    '-' + String(date.getDate()).padStart(2, '0');
}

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

async function expectEmptyOutlook(page) {
  await expect(page.locator('#outlookSection')).toBeVisible();
  await expect(page.locator('#outlookSafe')).toHaveText('—');
  await expect(page.locator('#outlookEnd')).toHaveText('—');
  await expect(page.locator('#outlookLow')).toHaveText('—');
  await expect(page.locator('#forecastSpark svg')).toHaveCount(0);
  await expect(page.locator('#forecastAssumptions')).toHaveText(EMPTY_NOTE);

  const outlook = page.locator('.dash-card').filter({ has: page.locator('#outlookSafe') });
  expect(await outlook.innerText(), 'no projected ₹0 figure').not.toContain('₹0');
}

async function expectRealOutlook(page) {
  await expect(page.locator('#outlookSection')).toBeVisible();
  await expect(page.locator('#forecastRunway')).toHaveText('90-day projection');
  for (const id of ['#outlookSafe', '#outlookEnd', '#outlookLow']) {
    await expect(page.locator(id)).not.toHaveText('—');
  }
  await expect(page.locator('#forecastSpark svg')).toHaveCount(1);
}

test('A — a fresh profile with only an account shows no invented projection', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await createProfile(page);
  await addAccount(page, { name: 'Forecast bank', type: 'bank', balance: AMOUNT });
  await page.reload();

  await expectEmptyOutlook(page);
  expect(errors, 'console/page errors').toEqual([]);
  expectNoOffOriginRequests(requests, page);
});

test('B — income alone stays empty; adding an expense in the window shows the real projection', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await createProfile(page);
  await addAccount(page, { name: 'Forecast bank', type: 'bank', balance: AMOUNT });

  const today = monthDayOffset(0, 1);
  await addTransaction(page, {
    type: 'income', amount: AMOUNT, category: 'salary',
    note: 'Monthly salary', date: today
  });
  await page.reload();
  await expectEmptyOutlook(page);

  await addTransaction(page, {
    type: 'expense', amount: AMOUNT, category: 'bills',
    note: 'Apartment rent', date: today
  });
  await page.reload();
  await expectRealOutlook(page);

  const assumptions = (await page.locator('#forecastAssumptions').innerText()).trim();
  expect(assumptions, 'assumptions must not stay empty').not.toContain('Add at least one');
  // AMOUNT is the saved opening cash, the salary and the rent, so the
  // assumptions line must disclose it however the averages are presented.
  expect(assumptions.replace(/,/g, '')).toContain('₹' + AMOUNT);
  expect(assumptions).toContain('income');
  expect(assumptions).toContain('spend');

  expect(errors, 'console/page errors').toEqual([]);
  expectNoOffOriginRequests(requests, page);
});

test('C — blank or impossible dates cannot satisfy the projection gate', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await stubExternal(page);
  await createProfile(page);
  await addAccount(page, { name: 'Forecast bank', type: 'bank', balance: AMOUNT });

  // The date field is a native date input, so a blank date is rejected by the
  // real form before any record can reach the gate.
  await page.click('#addTxBtn');
  await page.selectOption('#txType', 'income');
  await page.fill('#txAmount', AMOUNT);
  await page.fill('#txNote', 'Undated salary');
  await page.fill('#txDate', '');
  await page.click('#saveTxBtn');
  await expect(page.locator('#txError')).toHaveText('Please choose a date.');
  await expect(page.locator('#txList')).not.toContainText('Undated salary');
  await page.click('#cancelTxBtn');

  // The pure gate is checked here too: an impossible stamped day and a blank
  // day must fail even when the amounts are positive and the window is valid.
  const gates = await page.evaluate(() => ({
    impossible: window.VMCashflow.hasProjectionInputs([
      { type: 'income', amount: 100000, date: '2026-11-31T00:00:00Z' },
      { type: 'expense', amount: 5000, date: '2026-11-01' }
    ], { today: '2026-11-15' }),
    blank: window.VMCashflow.hasProjectionInputs([
      { type: 'income', amount: 100000, date: '2026-11-01' },
      { type: 'expense', amount: 5000, date: '' }
    ], { today: '2026-11-15' })
  }));
  expect(gates, 'invalid dates must fail the gate').toEqual({ impossible: false, blank: false });

  await page.reload();
  await expectEmptyOutlook(page);

  const today = monthDayOffset(0, 1);
  await addTransaction(page, {
    type: 'income', amount: AMOUNT, category: 'salary',
    note: 'Recorded salary', date: today
  });
  await addTransaction(page, {
    type: 'expense', amount: AMOUNT, category: 'bills',
    note: 'Recorded rent', date: today
  });
  await page.reload();
  await expectRealOutlook(page);

  expect(errors, 'console/page errors').toEqual([]);
  expectNoOffOriginRequests(requests, page);
});
