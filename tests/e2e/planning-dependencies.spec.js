// W9 — Planning dependencies and value. The dependent tools point back to the
// one snapshot editor, allocation names rupee gaps, and Planning owns the
// planning concepts (household preview + saved runs).

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

test.use({ serviceWorkers: 'block' });

async function goScreen(page, screen) {
  await page.goto('/dashboard/index.html#screen=' + screen);
  await expect(page.locator('#welcomeTitle')).toBeVisible();
}

async function clearSnapshots(page) {
  await page.evaluate(async () => {
    const snapshots = await DataProvider.listSnapshots();
    for (const snapshot of snapshots) await DataProvider.deleteSnapshot(snapshot.id);
  });
}

test('dependent planning tools point back to one snapshot editor', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await clearSnapshots(page);
  // A same-document hash change does not reload; force the plan modules to
  // re-read the now-empty snapshot store.
  await page.reload();
  await goScreen(page, 'planning');
  // The card is static markup shown by the screen filter; wait for the plan
  // module to attach its editor action before clicking.
  await page.waitForFunction(() => window.VMPlanSetup && typeof window.VMPlanSetup.open === 'function');

  // With no snapshot the dependency card explains what unlocks the tools.
  // It belongs to Planning, so Overview never shows it.
  await page.goto('/dashboard/index.html#screen=overview');
  await expect(page.locator('#planDependency')).toBeHidden();
  await goScreen(page, 'planning');
  await expect(page.locator('#planDependency')).toBeVisible();
  await expect(page.locator('#planDependency')).toContainText('Start with your money snapshot');
  await page.click('#planDependency [data-open-plan-setup]');
  const dialog = page.locator('.vm-modal-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#vmModalTitle')).toHaveText('Set up money snapshot');
  await expect(page.locator('#setupIncome')).toBeVisible();
  await page.click('#cancelSnapshotBtn');

  // The tool empty states carry the same action instead of a dead end.
  // The simulator and tax planner live in the closed "Planning tools" group.
  await page.locator('#planningToolsGroup > summary').click();
  await expect(page.locator('#simResults [data-open-plan-setup]')).toHaveCount(1);
  await expect(page.locator('#taxPlanResults [data-open-plan-setup]')).toHaveCount(1);
  await expect(page.locator('#paceResults [data-open-plan-setup]')).toHaveCount(1);
  await page.click('#simResults [data-open-plan-setup]');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#setupIncome')).toBeVisible();
  await page.click('#cancelSnapshotBtn');
  await expect(dialog).toBeHidden();

  expect(errors).toEqual([]);
});

test('the dependency card disappears once a snapshot exists', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await goScreen(page, 'planning');

  await expect(page.locator('#planDependency')).toBeHidden();
  // The tools render from the snapshot instead of their setup prompt.
  await expect(page.locator('#simResults')).not.toContainText('Set up your money snapshot');
  expect(errors).toEqual([]);
});

test('allocation names the rupee gap, not only the percentage gap', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.evaluate(async () => {
    // All ₹1,00,000 sits in the emergency bucket, so Regular (max 23.3%)
    // reads as over-weight and equity (min 36.7%) as under-weight.
    await DataProvider.saveAccount({ name: 'Gap bank', type: 'bank', balance: 100000 });
  });
  await page.reload();
  await goScreen(page, 'planning');

  const emergency = page.locator('#allocationList .allocation-row[data-bucket="emergency"]');
  const equity = page.locator('#allocationList .allocation-row[data-bucket="equity"]');
  // The ladder's exact bands come from the locked finance module; assert the
  // rupee gap is named in the right direction with a formatted amount, then
  // check the number against the rendered range.
  await expect(emergency.locator('.allocation-gap')).toHaveText(/^Trim by ₹[\d,]+$/);
  await expect(equity.locator('.allocation-gap')).toHaveText(/^Top up by ₹[\d,]+$/);

  const rendered = await page.evaluate(() => {
    const read = (key) => {
      const row = document.querySelector('.allocation-row[data-bucket="' + key + '"]');
      return {
        meta: row.querySelector('.allocation-row-meta').textContent,
        gap: row.querySelector('.allocation-gap').textContent
      };
    };
    return { emergency: read('emergency'), equity: read('equity') };
  });
  const rangeOf = (meta) => meta.split('Range')[1]
    .match(/\d+(?:\.\d+)?/g).slice(0, 2).map(Number);
  const [, emergencyMax] = rangeOf(rendered.emergency.meta);
  const [equityMin] = rangeOf(rendered.equity.meta);
  expect(rendered.emergency.gap).toBe('Trim by ₹' + (100000 - emergencyMax * 1000).toLocaleString('en-IN'));
  expect(rendered.equity.gap).toBe('Top up by ₹' + (equityMin * 1000).toLocaleString('en-IN'));
  // Within-range buckets do not invent a gap.
  await expect(page.locator('#allocationList .allocation-row[data-status="within"] .allocation-gap'))
    .toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Planning owns plan detail and household preview; the Planner owns saved runs', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await goScreen(page, 'planning');
  await expect(page.locator('#planSetup')).toBeVisible();
  // Household preview is an occasional tool inside "Planning tools".
  await expect(page.locator('#planningToolsGroup #householdSection')).toHaveCount(1);
  await page.locator('#planningToolsGroup > summary').click();
  await expect(page.locator('#householdSection')).toBeVisible();
  await expect(page.locator('#myToolsSection')).toBeHidden();
  await expect(page.locator('#documentVaultSection')).toBeHidden();

  await goScreen(page, 'records');
  await expect(page.locator('#accountsSection')).toBeVisible();
  await expect(page.locator('#householdSection')).toBeHidden();

  await goScreen(page, 'vault');
  await expect(page.locator('#documentVaultSection')).toBeVisible();
  await expect(page.locator('#myToolsSection')).toBeHidden();

  // The Planner workspace repeats no planning section: one home per concern.
  await page.goto('/dashboard/planner/index.html');
  await expect(page.locator('#plannerFrame')).toBeVisible();
  await expect(page.locator('#myToolsSection')).toBeVisible();
  for (const id of ['#planSummary', '#planSetup', '#scenarioSection',
    '#taxPlannerSection', '#paceSection', '#allocationSection',
    '#debtPlannerSection', '#householdSection']) {
    await expect(page.locator(id), id).toBeHidden();
  }

  expect(errors).toEqual([]);
});
