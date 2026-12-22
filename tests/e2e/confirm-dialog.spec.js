// v103: destructive actions ask inside the shared VMModal dialog instead of a
// native confirm(), which cannot be themed, styled or audited. These tests pin
// the contract every call site depends on: the message is shown verbatim, the
// safe action owns focus for destructive prompts, Escape and a backdrop click
// mean "no", and only the accept button resolves true.

const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, createProfile, confirmMessage, answerConfirm,
} = require('./helpers');

// Open the promise without awaiting it inside the page: the test resolves it.
async function openConfirm(page, options) {
  await page.evaluate((opts) => {
    window.__confirmResult = 'pending';
    window.VMModal.confirm(opts).then((value) => { window.__confirmResult = value; });
  }, options);
}

function confirmResult(page) {
  return page.evaluate(() => window.__confirmResult);
}

test('shared confirm dialog: copy, focus, escape, backdrop and accept', async ({ page }) => {
  const errors = attachDiagnostics(page);
  // A native dialog would mean a call site still uses confirm(). Track it.
  const nativeDialogs = [];
  page.on('dialog', (dialog) => { nativeDialogs.push(dialog.message()); dialog.dismiss(); });

  await createProfile(page);
  await page.locator('#addTxBtn').focus();
  await expect(page.locator('#addTxBtn')).toBeFocused();

  // Destructive prompt: verbatim message, safe action focused.
  await openConfirm(page, {
    title: 'Delete transaction',
    message: 'Delete this transaction?',
    confirmLabel: 'Delete',
  });
  expect(await confirmMessage(page)).toBe('Delete this transaction?');
  const panel = page.locator('.vm-confirm');
  await expect(panel.locator('.vm-confirm-accept')).toHaveText('Delete');
  await expect(panel.locator('.vm-confirm-accept')).toHaveClass(/vm-confirm-danger/);
  await expect(panel.locator('.vm-confirm-cancel')).toBeFocused();
  await expect(page.locator('.vm-modal-title')).toHaveText('Delete transaction');

  // Escape is a cancel, and focus returns to the trigger.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect.poll(() => confirmResult(page)).toBe(false);
  await expect(page.locator('#addTxBtn')).toBeFocused();

  // A backdrop click is a cancel too: the question must never be answered by
  // a stray click outside the dialog.
  await openConfirm(page, { title: 'Delete goal', message: 'Delete this goal?' });
  expect(await confirmMessage(page)).toBe('Delete this goal?');
  await page.locator('.vm-modal-backdrop').click({ position: { x: 4, y: 4 } });
  await expect(panel).toHaveCount(0);
  await expect.poll(() => confirmResult(page)).toBe(false);

  // Non-destructive prompts (for example a plaintext CSV download) focus the
  // accept action and are not styled as dangerous.
  await openConfirm(page, {
    title: 'Download CSV',
    message: 'This CSV is plaintext. Continue?',
    confirmLabel: 'Download CSV',
    danger: false,
  });
  expect(await confirmMessage(page)).toBe('This CSV is plaintext. Continue?');
  await expect(panel.locator('.vm-confirm-accept')).toBeFocused();
  await expect(panel.locator('.vm-confirm-accept')).not.toHaveClass(/vm-confirm-danger/);
  await answerConfirm(page);
  await expect.poll(() => confirmResult(page)).toBe(true);

  // Cancel resolves false without writing anything.
  await openConfirm(page, { title: 'Delete loan', message: 'Delete this loan?' });
  await answerConfirm(page, { accept: false });
  await expect.poll(() => confirmResult(page)).toBe(false);

  // Typed gate: account deletion also removes that account's transactions, so
  // accept stays disabled until the account name is typed exactly.
  await openConfirm(page, {
    title: 'Delete account',
    message: 'Delete "Cash" and its transactions? This cannot be undone.',
    confirmLabel: 'Delete account',
    requireText: { label: 'Account name', value: 'Cash' },
  });
  const accept = panel.locator('.vm-confirm-accept');
  await expect(page.locator('#vmConfirmText')).toBeFocused();
  await expect(panel.locator('.vm-confirm-label')).toHaveText('Account name');
  await expect(panel.locator('.vm-confirm-hint')).toContainText('Type Cash');
  await expect(accept).toBeDisabled();
  await page.fill('#vmConfirmText', 'cash');
  await expect(accept, 'the match is exact, not case-insensitive').toBeDisabled();
  await page.fill('#vmConfirmText', 'Cash');
  await expect(accept).toBeEnabled();
  await accept.click();
  await expect(panel).toHaveCount(0);
  await expect.poll(() => confirmResult(page)).toBe(true);

  expect(nativeDialogs, 'no call site may fall back to a native confirm()').toEqual([]);
  expect(errors).toEqual([]);
});
