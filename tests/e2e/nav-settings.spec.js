// Lean global nav and the single Settings dialog: public Planner link,
// Dashboard first once signed in, and no duplicate currency/theme/Plan
// controls in the bar.

const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, stubExternal, createProfile, openNavMenu, PROFILE,
} = require('./helpers');

test('public nav is small and About lives in the footer', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/index.html');

  const primary = page.locator('.nav-primary a[data-vm-nav="top"]');
  await expect(primary).toHaveCount(1);
  await expect(primary.first()).toHaveText('Tools');
  await expect(page.locator('.nav-links a').filter({ hasText: 'About' })).toHaveCount(0);
  await expect(page.locator('footer a').filter({ hasText: 'About' })).toHaveCount(1);
  await expect(page.locator('#globalCurrency')).toHaveCount(0);
  await expect(page.locator('.nav-links #btn-light')).toHaveCount(0);
  await expect(page.locator('.plan-nav')).toHaveCount(0);

  await page.click('.nav-settings-btn');
  const modal = page.locator('#vmSettingsModal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('.vm-modal-dialog')).toBeVisible();
  await expect(modal.locator('#vmSetCurrency')).toBeVisible();
  await expect(modal.locator('#vmSetLight')).toBeVisible();
  const box = await modal.locator('.vm-modal-dialog').boundingBox();
  expect(box && box.width).toBeGreaterThan(300);
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  expect(errors).toEqual([]);
});

test('signed-in nav starts with Dashboard, then Accounts, then Planner', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const labels = await page.locator('.nav-primary a[data-vm-nav="top"]')
    .evaluateAll((links) => links.map((link) => link.textContent.trim()));
  expect(labels).toEqual(['Dashboard', 'Accounts', 'Planner']);
  await expect(page.locator('.plan-nav')).toHaveCount(0);
  await expect(page.locator('.nav-links a').filter({ hasText: 'About' })).toHaveCount(0);
  await expect(page.locator('footer a').filter({ hasText: 'About' })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Settings saves the profile name and updates the nav label', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await openNavMenu(page, 'Profile');
  await page.click('#vmAcctSettings');
  await expect(page.locator('#vmSettingsModal')).toBeVisible();
  // One primary Save, disabled until the name actually changes.
  await expect(page.locator('#vmSetSave')).toBeDisabled();
  await page.fill('#vmSetName', 'New Name');
  await expect(page.locator('#vmSetSave')).toBeEnabled();
  await page.click('#vmSetSave');
  await expect(page.locator('#vmSettingsMsg')).toHaveText('Saved.');
  await expect(page.locator('#vmSetSave')).toBeDisabled();
  await expect(page.locator('.auth-nav-label').first()).toHaveText('New Name');
  await expect(page.locator('.account-menu-trigger')).toHaveAttribute('aria-label', 'New Name account menu');
  await page.click('#vmSetDone');
  await expect(page.locator('#vmSettingsModal')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Settings warns before discarding an unsaved name change', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await openNavMenu(page, 'Profile');
  await page.click('#vmAcctSettings');
  const modal = page.locator('#vmSettingsModal');
  await expect(modal).toBeVisible();
  await page.fill('#vmSetName', 'Unsaved Name');

  // Escape asks instead of silently dropping the edit.
  await page.keyboard.press('Escape');
  await expect(modal).toBeVisible();
  await expect(page.locator('#vmSettingsDiscard')).toBeVisible();
  await expect(page.locator('#vmDiscardKeep')).toBeFocused();

  // Keep editing returns to the field with the draft intact.
  await page.locator('#vmDiscardKeep').click();
  await expect(page.locator('#vmSettingsDiscard')).toBeHidden();
  await expect(page.locator('#vmSetName')).toBeFocused();
  await expect(page.locator('#vmSetName')).toHaveValue('Unsaved Name');

  // Close also asks; discarding closes without saving.
  await page.click('#vmSetDone');
  await expect(page.locator('#vmSettingsDiscard')).toBeVisible();
  await page.click('#vmDiscardConfirm');
  await expect(modal).toBeHidden();
  await expect(page.locator('.auth-nav-label').first()).toHaveText(PROFILE.name);

  // Reopening starts clean: saved name, no warning, Save disabled again.
  await openNavMenu(page, 'Profile');
  await page.click('#vmAcctSettings');
  await expect(page.locator('#vmSetName')).toHaveValue(PROFILE.name);
  await expect(page.locator('#vmSetSave')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  expect(errors).toEqual([]);
});

test('dashboard data actions keep a single Export data control', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await expect(page.locator('#exportBtn')).toHaveText('Download encrypted backup');
  await expect(page.locator('#exportEncryptedBtn')).toHaveCount(0);
  await expect(page.locator('#deleteProfileBtn')).toHaveCount(0);
  await expect(page.locator('#deleteProfileForm')).toHaveCount(0);
  expect(errors).toEqual([]);
});
