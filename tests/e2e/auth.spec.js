// Encrypted-profile lifecycle: create, snapshot, reload, wrong passphrase,
// lock, unlock, and the "new tab must unlock again" guarantee.

const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, stubExternal, createProfile, openDashboard,
} = require('./helpers');

test('create profile, save snapshot and keep session across reload', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await expect(page.locator('#planSummary')).toBeVisible();
  await expect(page.locator('#planSetupSummary')).toContainText('Income / month');
  await page.reload();
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + PROFILE.name);
  await expect(page.locator('#planSetupSummary')).toContainText('1,00,000');
  expect(errors).toEqual([]);
});

test('wrong passphrase is rejected, lock and unlock work', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page, { name: 'Lock Tester' });

  await page.click('#lockBtn');
  await page.waitForURL(/\/login\/index\.html/);
  await expect(page.locator('#unlockPass')).toBeVisible();

  await page.fill('#unlockPass', 'wrong-passphrase');
  await page.click('#unlockBtn');
  await expect(page.locator('#unlockError')).toHaveText('Incorrect passphrase.');

  await page.fill('#unlockPass', PROFILE.passphrase);
  await page.click('#unlockBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, Lock Tester');
  expect(errors).toEqual([]);
});

test('login opens the passphrase form directly when a profile exists', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page, { name: 'Direct Login' });
  await page.click('#lockBtn');
  await page.waitForURL(/\/login\/index\.html/);

  await expect(page.locator('#unlockPass')).toBeVisible();
  await expect(page.locator('#createForm')).toHaveCount(0);
  await expect(page.locator('#showCreate')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a new tab does not inherit the session key', async ({ context, page }) => {
  await stubExternal(page);
  await createProfile(page, { name: 'Tab Tester' });

  const second = await context.newPage();
  await stubExternal(second);
  await second.goto('/dashboard/index.html');
  await second.waitForURL(/\/login\/index\.html\?redirect=/);
  await expect(second.locator('#unlockPass')).toBeVisible();
  await second.close();
});

test('validation blocks a short passphrase', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/login/index.html');
  await expect(page.locator('#unlockPass')).toBeVisible();
  await page.click('#showCreate');
  await expect(page.locator('#createForm')).toBeVisible();
  await page.fill('#newName', 'Short Pass');
  await page.fill('#newPass', 'short');
  await page.fill('#newPass2', 'short');
  await page.click('#createBtn');
  await expect(page.locator('#createError')).toHaveText('Passphrase must be at least 8 characters.');
  expect(errors).toEqual([]);
});

test('dashboard is reachable again after unlock from a protected deep link', async ({ page }) => {
  await stubExternal(page);
  await createProfile(page);
  await page.click('#lockBtn');
  await page.waitForURL(/\/login\/index\.html/);
  await page.fill('#unlockPass', PROFILE.passphrase);
  await page.click('#unlockBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await openDashboard(page);
  await expect(page.locator('#lockBtn')).toBeVisible();
});
