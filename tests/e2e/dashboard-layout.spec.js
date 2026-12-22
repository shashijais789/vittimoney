// Workstream A: net worth is the topmost chart, monthly snapshots follow,
// and the rarely-changed money snapshot stays collapsed until edited.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

test('net worth is the topmost chart and monthly snapshots sit below it', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const layout = await page.evaluate(() => {
    const main = document.querySelector('main');
    const all = Array.from(main.querySelectorAll('svg[role="img"], canvas'));
    const first = all[0];
    const id = (el) => el && el.id;
    const index = (el) => Array.from(main.querySelectorAll('*')).indexOf(el);
    return {
      firstChartId: id(first),
      firstChartLabel: first && first.getAttribute('aria-label'),
      chartCount: all.length,
      sparkInOverview: Boolean(document.querySelector('#overviewSection #overviewSpark')),
      monthlyAfterHero: index(document.getElementById('monthlySnapshots')) >
        index(document.getElementById('overviewHero')),
      monthlyHeading: document.querySelector('#monthlySnapshots .section-label').textContent.trim(),
      setupAfterMonthly: index(document.getElementById('planSetup')) >
        index(document.getElementById('monthlySnapshots'))
    };
  });

  expect(layout.firstChartId, 'first chart on the dashboard').toBe('overviewSpark');
  expect(layout.firstChartLabel).toContain('Net worth');
  expect(layout.sparkInOverview).toBe(true);
  expect(layout.monthlyAfterHero).toBe(true);
  expect(layout.monthlyHeading).toBe('Monthly snapshots');
  expect(layout.setupAfterMonthly).toBe(true);
  expect(errors).toEqual([]);
});

test('money snapshot is collapsed and editable from a modal', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await expect(page.locator('#planSetupBody')).toBeHidden();
  await expect(page.locator('#editSnapshotBtn')).toBeVisible();
  await expect(page.locator('#planSetupTitle')).toHaveText('Money snapshot');

  await page.click('#editSnapshotBtn');
  const dialog = page.locator('.vm-modal-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#vmModalTitle')).toHaveText('Edit money snapshot');
  await expect(page.locator('#setupIncome')).toBeVisible();

  await page.fill('#setupIncome', '145000');
  await page.click('#planSetupForm button[type="submit"]');
  await expect(page.locator('#planSetupBody')).toBeHidden();
  await expect(page.locator('#planSetupSummary')).toContainText('1,45,000');
  expect(errors).toEqual([]);
});

test('dashboard rail labels follow the new section order', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const links = await page.locator('#dashRail a').allTextContents();
  expect(links.slice(0, 3)).toEqual(['Net worth', 'Monthly snapshots', 'Money snapshot']);
  expect(links).toContain('Cash flow & spending');
  expect(links).not.toContain('Net worth detail');
  expect(errors).toEqual([]);
});
