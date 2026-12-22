// The 90-day outlook is derived only from the unlocked local records and must
// never introduce a network request or a console error.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, addAccount, addTransaction } = require('./helpers');

function monthDayOffset(monthsBack, day) {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - monthsBack);
  date.setDate(day);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const dayText = String(date.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + dayText;
}

test('dashboard shows a local 90-day outlook, briefing and recurring series', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Forecast bank', type: 'bank', balance: '50000' });

  for (const monthsBack of [2, 1, 0]) {
    await addTransaction(page, {
      type: 'income', amount: '100000', category: 'salary',
      note: 'Monthly salary', date: monthDayOffset(monthsBack, 1)
    });
    await addTransaction(page, {
      type: 'expense', amount: '5000', category: 'bills',
      note: 'Apartment rent', date: monthDayOffset(monthsBack, 5)
    });
  }

  await page.reload();
  await expect(page.locator('#outlookSection')).toBeVisible();
  await expect(page.locator('#forecastRunway')).toContainText('90-day projection');
  await expect(page.locator('#outlookSafe')).not.toHaveText('—');
  await expect(page.locator('#forecastSpark svg')).toHaveCount(1);
  await expect(page.locator('#briefingCards .brief-item')).not.toHaveCount(0);
  await expect(page.locator('#recurringList')).toContainText('Bills & utilities');
  await expect(page.locator('#recurringList')).toContainText('₹5,000');
  expect(errors).toEqual([]);
});
