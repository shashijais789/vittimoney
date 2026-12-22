// Progressive disclosure: occasional tools sit in one closed group per screen,
// and every deep link into a group still lands on its section.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

test.use({ serviceWorkers: 'block' });

async function activate(page, screen) {
  await page.evaluate((s) => window.VMScreens.activate(s), screen);
}

test('planning shows everyday blocks first and tools in one closed group', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.evaluate(() => sessionStorage.removeItem('vm_group_open_planningToolsGroup'));
  await page.goto('/dashboard/index.html#screen=planning');
  const group = page.locator('#planningToolsGroup');
  await expect(group).toBeVisible();
  await expect(group).not.toHaveAttribute('open', '');
  await expect(group.locator(':scope > summary')).toContainText('Planning tools (5)');
  for (const id of ['scenarioSection', 'taxPlannerSection', 'debtPlannerSection', 'allocationSection', 'householdSection']) {
    await expect(page.locator('#planningToolsGroup #' + id)).toBeHidden();
  }
  await expect(page.locator('#goalsSection')).toBeVisible();
  await expect(page.locator('#holdingsSection')).toBeVisible();

  // Opening is remembered for this tab.
  await group.locator(':scope > summary').click();
  await expect(page.locator('#taxPlannerSection')).toBeVisible();
  await page.reload();
  await activate(page, 'planning');
  await expect(page.locator('#taxPlannerSection')).toBeVisible();

  // Other screens never show the group.
  await activate(page, 'money');
  await expect(group).toBeHidden();
  await expect(page.locator('#moneyMoreGroup')).toBeVisible();
  await activate(page, 'overview');
  await expect(page.locator('#moneyMoreGroup')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a deep link into a closed group opens it and scrolls to the section', async ({ page }) => {
  await createProfile(page);
  await page.evaluate(() => sessionStorage.removeItem('vm_group_open_planningToolsGroup'));
  await page.goto('/dashboard/index.html#taxPlannerSection');
  await expect(page.locator('#planningToolsGroup')).toHaveAttribute('open', '');
  await expect(page.locator('#taxPlannerSection')).toBeInViewport();

  await page.goto('/dashboard/index.html#screen=overview');
  await page.evaluate(() => { location.hash = 'outlookSection'; });
  await expect(page.locator('#moneyMoreGroup')).toHaveAttribute('open', '');
  await expect(page.locator('#outlookSection')).toBeInViewport();
});

test('All sections opens every group', async ({ page }) => {
  await createProfile(page);
  await activate(page, 'all');
  await expect(page.locator('#planningToolsGroup')).toHaveAttribute('open', '');
  await expect(page.locator('#moneyMoreGroup')).toHaveAttribute('open', '');
  await expect(page.locator('#scenarioSection')).toBeVisible();
});
