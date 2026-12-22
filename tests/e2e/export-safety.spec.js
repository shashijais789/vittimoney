// One export action, no plaintext option: #exportBtn downloads an encrypted
// backup directly. Dialog handling is replaced so an unexpected prompt fails
// the test instead of being silently accepted by attachDiagnostics().

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, stubExternal, createProfile } = require('./helpers');

const FIXED_NOW = new Date('2026-06-15T12:00:00.000Z');
const FILE_DATE = FIXED_NOW.toISOString().slice(0, 10);
const BACKUP_NAME = 'vittimoney-backup-' + FILE_DATE + '.json';

async function ready(page) {
  await page.clock.install({ time: FIXED_NOW });
  const errors = attachDiagnostics(page);
  page.removeAllListeners('dialog');
  page.on('dialog', (dialog) => dialog.dismiss());
  await stubExternal(page);
  await createProfile(page);
  return errors;
}

test('Export data downloads one encrypted backup without a dialog', async ({ page }) => {
  const errors = await ready(page);
  const dialogs = [];
  page.on('dialog', (dialog) => { dialogs.push(dialog.message()); dialog.dismiss(); });

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.click('#exportBtn'),
  ]);
  expect(download.suggestedFilename()).toBe(BACKUP_NAME);
  expect(dialogs).toEqual([]);
  expect(await page.locator('#exportEncryptedBtn').count()).toBe(0);
  expect(errors).toEqual([]);
});
