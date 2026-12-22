// Month in review: an Overview story for the last complete month, built on
// this device from recorded transactions and saved net-worth months.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, addAccount, addTransaction } = require('./helpers');

test.use({ serviceWorkers: 'block' });

function monthOffset(back) {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - back);
  return { y: d.getFullYear(), m: d.getMonth() + 1, text: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'),
    name: d.toLocaleString('en-US', { month: 'long' }) };
}
function day(back, dd) {
  const m = monthOffset(back);
  return m.text + '-' + String(dd).padStart(2, '0');
}

async function showOverview(page) {
  await page.evaluate(() => { if (window.VMScreens) window.VMScreens.activate('overview'); });
}

test('a new profile shows no story until a month has records', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Bank', type: 'bank', balance: '10000' });
  await addTransaction(page, { type: 'expense', amount: '500', category: 'food', note: 'This month only' });
  await showOverview(page);
  await expect(page.locator('#monthReview')).toBeHidden();
  expect(errors).toEqual([]);
});

test('last month is told as a story with a next step, and can be marked reviewed', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Bank', type: 'bank', balance: '500000' });
  const last = monthOffset(1);
  await addTransaction(page, { type: 'income', amount: '100000', category: 'salary', note: 'Pay', date: day(1, 1) });
  await addTransaction(page, { type: 'expense', amount: '30000', category: 'bills', note: 'Rent', date: day(1, 5) });
  await addTransaction(page, { type: 'expense', amount: '12000', category: 'food', note: 'Groceries', date: day(1, 12) });
  await addTransaction(page, { type: 'expense', amount: '70000', category: 'bills', note: 'Rent before', date: day(2, 5) });
  await page.evaluate(async ({ prev, last }) => {
    await DataProvider.saveNetWorthSnapshot({ month: prev, value: 500000, assets: 500000, liabilities: 0, basis: 'all' });
    await DataProvider.saveNetWorthSnapshot({ month: last, value: 562300, assets: 562300, liabilities: 0, basis: 'all' });
  }, { prev: monthOffset(2).text, last: last.text });
  await page.reload();
  await showOverview(page);

  const card = page.locator('#monthReview');
  await expect(card).toBeVisible();
  await expect(page.locator('#monthReviewMonth')).toContainText(last.name);
  await expect(page.locator('#monthReviewHeadline')).toHaveText('Net worth rose ₹62,300 in ' + last.name + '.');
  const lines = page.locator('#monthReviewLines');
  await expect(lines).toContainText('Recorded: ₹1,00,000 in, ₹42,000 out — a 58% savings rate.');
  await expect(lines).toContainText('other change +₹4,300');
  await expect(lines).toContainText('Spending was 40% lower than your previous month (₹70,000).');
  await expect(lines).toContainText('Most went to Bills & utilities (₹30,000) and Food & dining (₹12,000).');
  await expect(lines).not.toContainText(/return|gain|growth/i);
  await expect(page.locator('#monthReviewNext')).toHaveText('Check your goal pace');

  await page.click('#monthReviewDone');
  await expect(page.locator('#monthReviewBody')).toBeHidden();
  await expect(page.locator('#monthReviewDoneNote')).toBeVisible();
  await expect(page.locator('#monthReviewShow')).toBeFocused();

  // The reviewed month is remembered across reloads, encrypted.
  await page.reload();
  await showOverview(page);
  await expect(page.locator('#monthReviewDoneNote')).toBeVisible();
  const stored = await page.evaluate(async () => (await DataProvider.listSnapshots({ kind: 'review' })).map((r) => r.month));
  expect(stored).toEqual([last.text]);

  await page.click('#monthReviewShow');
  await expect(page.locator('#monthReviewBody')).toBeVisible();
  expect(errors).toEqual([]);
});

test('an over-budget month points at the budget', async ({ page }) => {
  await createProfile(page);
  await addAccount(page, { name: 'Bank', type: 'bank', balance: '50000' });
  await addTransaction(page, { type: 'expense', amount: '9000', category: 'food', note: 'Dining', date: day(1, 3) });
  await page.evaluate(async (month) => {
    await DataProvider.saveBudget({ month, limits: { food: 6000 } });
  }, monthOffset(1).text);
  await page.reload();
  await showOverview(page);
  await expect(page.locator('#monthReviewLines')).toContainText('Over budget: Food & dining by ₹3,000.');
  await expect(page.locator('#monthReviewNext')).toHaveText('Review your budget');
  await expect(page.locator('#monthReviewNext')).toHaveAttribute('href', '#budgetSection');
});
