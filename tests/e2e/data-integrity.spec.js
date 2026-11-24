// Backup round-trip, invalid input, offline-after-load and calculator bridge.

const fs = require('fs/promises');
const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, createProfile, addAccount, addTransaction,
} = require('./helpers');

const DATA_KEYS = [
  'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns',
  'sips', 'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules',
];

test('export then import restores every record', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Backup Account', balance: '25000' });
  await addTransaction(page, { amount: '700', note: 'Backup expense' });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#exportBtn'),
  ]);
  const json = await fs.readFile(await download.path(), 'utf8');
  const data = JSON.parse(json);
  expect(data.schemaVersion).toBe(2);
  const expected = DATA_KEYS.reduce((sum, key) => sum + data[key].length, 0);
  expect(expected).toBeGreaterThan(3);

  await page.setInputFiles('#importFile', {
    name: 'vittimoney-export.json',
    mimeType: 'application/json',
    buffer: Buffer.from(json),
  });
  await expect(page.locator('#importStatus')).toHaveText(`Imported ${expected} records.`);
  await expect(page.locator('#accountsList')).toContainText('Backup Account');
  expect(errors).toEqual([]);
});

test('malformed JSON import fails without corrupting data', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Keep Me', balance: '999' });

  await page.setInputFiles('#importFile', {
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{not json'),
  });
  await expect(page.locator('#importStatus')).toHaveText('Import failed: Invalid JSON file.');
  await expect(page.locator('#accountsList')).toContainText('Keep Me');
  expect(errors).toEqual([]);
});

test('dashboard still works offline after one online load', async ({ context, page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Offline Savings', balance: '4242' });

  // Registration alone is not enough: a page loaded before activation is not
  // controlled until the next navigation. Wait for activation, then reload.
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, Shashi');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 });
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.locator('#welcomeTitle')).toHaveText('Hi, Shashi');
    await expect(page.locator('#accountsList')).toContainText('Offline Savings');
    await expect(page.locator('#accountsList')).toContainText('4,242.00');
  } finally {
    await context.setOffline(false);
  }
  // Font failures while offline are expected; only app errors matter here.
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('calculator run is saved to the unlocked dashboard', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.goto('/calculators/sip-goal/index.html');
  await page.click('label[for="dirSip"]');
  await expect(page.locator('#sip')).toBeVisible();
  await page.fill('#sip', '10000');
  await page.fill('#years', '10');
  await page.fill('#rate', '12');
  await page.click('#calculate');
  await expect(page.locator('#planStatus')).toContainText('Saved to your dashboard');

  await page.goto('/dashboard/index.html');
  await expect(page.locator('#planRuns')).not.toContainText('No saved runs yet');
  await expect(page.locator('#planRuns')).toContainText('sip-goal');
  expect(errors).toEqual([]);
});
