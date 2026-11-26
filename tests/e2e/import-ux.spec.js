// Encrypted backup import UX: the button is a plain file picker, the selected
// filename is announced through a live region, and secrets are never left in
// the field after a failed or cancelled attempt.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, PROFILE } = require('./helpers');

const BACKUP_NAME = 'import-ux-encrypted.json';

async function chooseBackup(page, backup) {
  await page.setInputFiles('#importEncryptedFile', {
    name: BACKUP_NAME,
    mimeType: 'application/json',
    buffer: Buffer.from(backup),
  });
  await expect(page.locator('#encryptedImportForm')).toBeVisible();
  await expect(page.locator('#encryptedImportFileHelp')).toContainText(BACKUP_NAME);
}

test.describe('encrypted import UX', () => {
  test('selected file is announced, wrong secret is cleared, retry works', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await createProfile(page);
    const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
    const btn = page.locator('#importEncryptedBtn');

    // The control opens a native picker, so it must not claim disclosure state.
    await expect(btn).toHaveAttribute('type', 'button');
    await expect(btn).not.toHaveAttribute('aria-expanded');
    await expect(btn).not.toHaveAttribute('aria-controls');
    await expect(page.locator('#encryptedImportForm')).toBeHidden();
    const help = page.locator('#encryptedImportFileHelp');
    await expect(help).toHaveAttribute('role', 'status');
    await expect(help).toHaveAttribute('aria-live', 'polite');

    await chooseBackup(page, backup);

    await page.fill('#encryptedImportSecret', 'not-the-passphrase');
    await page.click('#confirmEncryptedImportBtn');
    await expect(page.locator('#encryptedImportStatus')).toHaveText('Incorrect passphrase or recovery phrase.');
    await expect(page.locator('#encryptedImportSecret')).toHaveValue('');
    // The chosen file is still pending, so the same file can be retried.
    await expect(page.locator('#encryptedImportForm')).toBeVisible();

    await page.fill('#encryptedImportSecret', PROFILE.passphrase);
    await page.click('#confirmEncryptedImportBtn');
    await expect(page.locator('#encryptedImportStatus')).toHaveText(/Imported \d+ records?\./);
    await expect(page.locator('#encryptedImportForm')).toBeHidden();
    await expect(page.locator('#encryptedImportSecret')).toHaveValue('');
    expect(errors).toEqual([]);
  });

  test('cancel closes the form and clears the secret', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await createProfile(page);
    const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());

    await chooseBackup(page, backup);
    await page.fill('#encryptedImportSecret', PROFILE.passphrase);
    await page.click('#cancelEncryptedImportBtn');
    await expect(page.locator('#encryptedImportForm')).toBeHidden();
    await expect(page.locator('#encryptedImportSecret')).toHaveValue('');
    expect(errors).toEqual([]);
  });
});
