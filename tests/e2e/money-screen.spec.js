// W5 + W8: Money opens with safe-to-spend, then budget vs actual, a merged
// monthly review, and one attention block. The net-worth detail card is gone
// because net worth already leads the Overview.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, addAccount, addTransaction } = require('./helpers');

test.use({ serviceWorkers: 'block' });

function monthDayOffset(monthsBack, day) {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - monthsBack);
  date.setDate(day);
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') +
    '-' + String(date.getDate()).padStart(2, '0');
}

async function showMoney(page) {
  await page.evaluate(() => {
    try { sessionStorage.setItem('vm_dashboard_view', 'money'); } catch (e) { /* file:// */ }
    if (window.VMScreens) window.VMScreens.activate('money');
  });
  await expect.poll(() => page.evaluate(() => (
    window.VMScreens && window.VMScreens.current ? window.VMScreens.current() : null
  ))).toBe('money');
}

async function seedThreeMonths(page) {
  await addAccount(page, { name: 'Week bank', type: 'bank', balance: '60000' });
  for (const monthsBack of [3, 2, 1, 0]) {
    await addTransaction(page, {
      type: 'income', amount: '100000', category: 'salary', note: 'Monthly salary',
      date: monthDayOffset(monthsBack, 1)
    });
    await addTransaction(page, {
      type: 'expense', amount: '5000', category: 'bills', note: 'Apartment rent',
      date: monthDayOffset(monthsBack, 5)
    });
  }
}

test('money follows the finance-priority order with no net-worth duplicate', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedThreeMonths(page);
  await page.reload();
  await showMoney(page);

  // The outlook sits in the closed "More on Money" group.
  await page.locator('#moneyMoreGroup > summary').click();
  // Safe-to-spend is the first Money block and reuses the outlook figure.
  await expect(page.locator('#thisWeekSection')).toBeVisible();
  await expect(page.locator('#thisWeekSafe')).not.toHaveText('—');
  expect(await page.locator('#thisWeekSafe').innerText())
    .toBe(await page.locator('#outlookSafe').innerText());
  await expect(page.locator('#thisWeekRecurring')).toContainText('/mo');

  // W8: net worth already leads Overview; Money is flow only.
  await expect(page.locator('#netWorth')).toHaveCount(0);
  await expect(page.locator('#dashRail a[href="#cashflowSection"]')).toHaveCount(0);

  const order = await page.evaluate(() => {
    const all = Array.from(document.querySelectorAll('main > *'));
    return {
      week: all.indexOf(document.getElementById('thisWeekSection')),
      budget: all.indexOf(document.getElementById('budgetSection')),
      review: all.indexOf(document.getElementById('monthlyReviewSection')),
      attention: all.indexOf(document.getElementById('attentionSection')),
      // The outlook is an occasional tool: it sits in the closed
      // "More on Money" group that follows Attention.
      outlook: all.indexOf(document.getElementById('moneyMoreGroup')),
      outlookInGroup: !!document.querySelector('#moneyMoreGroup #outlookSection')
    };
  });
  expect(order.week).toBeGreaterThanOrEqual(0);
  expect(order.week).toBeLessThan(order.budget);
  expect(order.budget).toBeLessThan(order.review);
  expect(order.review).toBeLessThan(order.attention);
  expect(order.attention).toBeLessThan(order.outlook);
  expect(order.outlookInGroup).toBe(true);

  expect(errors).toEqual([]);
});

test('monthly review merges the 3-month trend and spending, and shows freshness', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedThreeMonths(page);
  await page.reload();
  await showMoney(page);

  // One review heading, with both existing cards inside it.
  await expect(page.locator('#monthlyReviewSection')).toBeVisible();
  await expect(page.locator('#monthlyReview #cashflowHealthSection')).toBeVisible();
  await expect(page.locator('#monthlyReview #spendingSection')).toBeVisible();
  await expect(page.locator('#monthlyReview #cashflowHealthMonths > li.cashflow-health-month'))
    .toHaveCount(3);

  // Money states exactly which record date it is based on.
  const latest = await page.evaluate(async () => {
    const txns = await DataProvider.listTransactions();
    return txns.map((txn) => txn.date).filter(Boolean).sort().slice(-1)[0] || '';
  });
  const expectedDate = new Date(latest + 'T00:00:00')
    .toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  await expect(page.locator('#moneyFreshness')).toHaveText('Based on records through ' + expectedDate);
  expect(errors).toEqual([]);
});

test('alerts, check-up and review questions share one attention block', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await showMoney(page);

  await expect(page.locator('#attentionSection')).toBeVisible();
  await expect(page.locator('#attentionSection #alertsSection')).toBeVisible();
  await expect(page.locator('#attentionSection #checkupSection')).toBeVisible();
  await expect(page.locator('#attentionSection #decisionPrompts')).toHaveCount(1);
  // One heading for the area; alerts and the check-up are cards under it.
  await expect(page.locator('#attentionSection > .section-label-row')).toHaveCount(1);
  const heading = await page.locator('#attentionSection .section-label').first().textContent();
  expect(heading.trim()).toBe('Needs attention');
  expect(errors).toEqual([]);
});

test('over-budget categories echo in the monthly review', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Echo bank', type: 'bank', balance: '50000' });

  // Budget ₹1,000 for food, then spend ₹2,500 in this month.
  await page.evaluate(async () => {
    const now = new Date();
    const month = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    await DataProvider.saveBudget({ month, limits: { food: 1000 } });
    await DataProvider.saveTransaction({
      type: 'expense', amount: 2500, category: 'food', date: month + '-02', note: 'Echo lunch'
    });
  });
  await page.reload();
  await showMoney(page);
  await expect(page.locator('#budgetStatus')).toContainText('1 category over budget');
  await expect(page.locator('#reviewBudgetEcho')).toBeVisible();
  await expect(page.locator('#reviewBudgetEcho')).toContainText('Food & dining');
  await expect(page.locator('#reviewBudgetEcho')).toContainText('2,500');
  expect(errors).toEqual([]);
});

test('this-week card stays honest when there are no projection inputs', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await showMoney(page);

  await expect(page.locator('#thisWeekSection')).toBeVisible();
  await expect(page.locator('#thisWeekSafe')).toHaveText('—');
  await expect(page.locator('#thisWeekNote')).toContainText('Add income and expense records');
  await expect(page.locator('#reviewBudgetEcho')).toBeHidden();
  expect(errors).toEqual([]);
});
