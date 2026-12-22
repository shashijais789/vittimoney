// W12 — Vault and import IA. Imports create records, so they live with the
// records they write; data check and backup readiness share one "Data health"
// card; Loans, Goals and Investments point at the document vault.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

test.use({ serviceWorkers: 'block' });

test('imports live on Records, while Vault keeps documents, backups and health', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.goto('/dashboard/index.html#screen=records');
  await expect(page.locator('#importsSection')).toBeVisible();
  await expect(page.locator('#importStatementBtn')).toBeVisible();
  await expect(page.locator('#importEncryptedBtn')).toBeVisible();
  await expect(page.locator('#importsSection + .dash-card')).toContainText('nothing is written until you confirm');

  // Statement import still opens the same reviewed modal from Records.
  await page.click('#importStatementBtn');
  const dialog = page.locator('.vm-modal-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Import statement');
  expect(await page.evaluate(async () => (await DataProvider.listTransactions()).length)).toBe(0);
  await page.click('#cancelImportBtn');
  await expect(dialog).toBeHidden();

  await page.goto('/dashboard/index.html#screen=vault');
  await expect(page.locator('#documentVaultSection')).toBeVisible();
  await expect(page.locator('#importsSection')).toBeHidden();
  await expect(page.locator('#importEncryptedBtn')).toBeHidden();
  // Vault still owns documents, encrypted export/restore backups and health.
  await expect(page.locator('#dataSection')).toBeVisible();
  await expect(page.locator('#dataSection')).toContainText('Download encrypted backup');
  expect(errors).toEqual([]);
});

test('data check and backup readiness share one Data health card', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=vault');

  await expect(page.locator('#dataHealthSection .section-label')).toHaveText('Data health');
  await expect(page.locator('#dataHealthSection .dash-card-sub'))
    .toContainText('Record review and backup readiness');

  const card = page.locator('.data-health-card');
  await expect(card).toHaveCount(1);
  await expect(card).toBeVisible();
  await expect(card.locator('#dataCheckTitle')).toHaveText('Data check');
  await expect(card.locator('#backupCheckHead')).toHaveText('Backup readiness check');
  // The old anchors still resolve inside the single card.
  await expect(page.locator('#dataHealthSection + .data-health-card')).toHaveCount(1);
  await expect(page.locator('.data-health-card .data-health-panel')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('loans, goals and investments link to the document vault', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=planning');

  const shortcuts = [
    ['#goalsSection', 'goals'],
    ['#loansSection', 'loans'],
    ['#holdingsSection', 'investments'],
  ];
  for (const [section, label] of shortcuts) {
    const link = page.locator(section + ' a[href="#documentVaultSection"]');
    await expect(link).toHaveText('Docs');
    await expect(link).toHaveAttribute('aria-label', 'Open the document vault for ' + label);
  }

  await page.click('#loansSection a[href="#documentVaultSection"]');
  await expect.poll(() => page.evaluate(() => window.VMScreens.current())).toBe('vault');
  await expect(page.locator('.nav-primary a[aria-current="page"]')).toHaveCount(0);
  await expect(page.locator('#documentVaultSection')).toBeVisible();
  expect(errors).toEqual([]);
});
