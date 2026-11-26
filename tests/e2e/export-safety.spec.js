// Plaintext export is gated by a native confirmation; encrypted backup is not.
// Dialog handling is owned per test: helpers.attachDiagnostics() auto-accepts
// dialogs for delete flows, so its dialog listener is replaced below.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, stubExternal, createProfile } = require('./helpers');

// Pin the clock so the filename date cannot roll over during a run.
const FIXED_NOW = new Date('2026-06-15T12:00:00.000Z');
const FILE_DATE = FIXED_NOW.toISOString().slice(0, 10);
const PLAIN_NAME = 'vittimoney-export-' + FILE_DATE + '.json';
const ENCRYPTED_NAME = 'vittimoney-encrypted-backup-' + FILE_DATE + '.json';

async function ready(page) {
  await page.clock.install({ time: FIXED_NOW });
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await createProfile(page);
  return errors;
}

function watchDialogs(page) {
  const messages = [];
  let accept = false;
  let notify = null;
  page.removeAllListeners('dialog');
  page.on('dialog', async (dialog) => {
    messages.push(dialog.message());
    if (notify) {
      const resolve = notify;
      notify = null;
      resolve();
    }
    if (accept) await dialog.accept();
    else await dialog.dismiss();
  });
  return {
    messages,
    acceptNext() { accept = true; },
    next() { return new Promise((resolve) => { notify = resolve; }); }
  };
}

function watchDownloads(page) {
  const downloads = [];
  page.on('download', (download) => downloads.push(download));
  return downloads;
}

test('plaintext export warns; cancel downloads nothing, accept downloads once', async ({ page }) => {
  const errors = await ready(page);
  const dialogs = watchDialogs(page);
  const downloads = watchDownloads(page);

  // Arm the short watch before the click: a one-click export would emit its
  // download while the dialog is still pending.
  const sawDownload = page.waitForEvent('download', { timeout: 1500 })
    .then(() => true, () => false);
  const firstDialog = dialogs.next();
  await page.click('#exportBtn');
  await firstDialog;

  expect(await sawDownload).toBe(false);
  expect(downloads).toHaveLength(0);
  expect(dialogs.messages).toHaveLength(1);
  const message = dialogs.messages[0];
  expect(message).toContain('readable by anyone');
  expect(message).toContain('profile');
  expect(message).toContain('records');
  expect(message).toContain('NOT an encrypted backup');
  expect(message).toContain('Export encrypted backup');

  // Accepting the same gate still downloads, with the unchanged legacy name.
  dialogs.acceptNext();
  const secondDialog = dialogs.next();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.click('#exportBtn'),
  ]);
  await secondDialog;
  expect(download.suggestedFilename()).toBe(PLAIN_NAME);
  expect(downloads).toHaveLength(1);
  expect(dialogs.messages).toHaveLength(2);
  expect(errors).toEqual([]);
});

test('encrypted backup downloads directly without a confirmation dialog', async ({ page }) => {
  const errors = await ready(page);
  const dialogs = watchDialogs(page);

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.click('#exportEncryptedBtn'),
  ]);
  expect(download.suggestedFilename()).toBe(ENCRYPTED_NAME);
  expect(dialogs.messages).toHaveLength(0);
  expect(errors).toEqual([]);
});
