// Encrypted-profile lifecycle: create, snapshot, reload, wrong passphrase,
// lock, unlock, and the "new tab must unlock again" guarantee.

const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, stubExternal,
  createProfile, createProfileFromLogin,
  lockToLogin, unlockProfile, openDashboard, addAccount,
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

test('create and unlock passphrase fields start empty and there is no recovery toggle', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/login/index.html');

  // The old hardcoded 00000000 prefill was removed; the fields start empty and
  // use placeholders. This is the honest default for an encryption passphrase.
  await expect(page.locator('#unlockPass')).toBeVisible();
  await expect(page.locator('#unlockPass')).toHaveValue('');
  await expect(page.locator('#unlockPass')).toHaveAttribute('placeholder', '••••••••');
  await expect(page.locator('#unlockPass')).not.toHaveAttribute('readonly');
  await expect(page.locator('#unlockModeToggle')).toHaveCount(0);
  await expect(page.locator('#unlockRecovery')).toHaveCount(0);
  await page.fill('#unlockPass', 'a-different-passphrase');
  await expect(page.locator('#unlockPass')).toHaveValue('a-different-passphrase');

  await page.click('#showCreate');
  await expect(page.locator('#createForm')).toBeVisible();
  await expect(page.locator('#newPass')).toHaveValue('');
  await expect(page.locator('#newPass2')).toHaveValue('');
  await expect(page.locator('#newPass')).not.toHaveAttribute('readonly');
  await expect(page.locator('#newPass2')).not.toHaveAttribute('readonly');
  await page.fill('#newPass', 'another-passphrase');
  await page.fill('#newPass2', 'another-passphrase');
  await expect(page.locator('#newPass')).toHaveValue('another-passphrase');
  await expect(page.locator('#newPass2')).toHaveValue('another-passphrase');

  const copy = await page.locator('body').textContent();
  expect(copy).not.toContain('24-word recovery phrase');
  expect(copy).not.toContain('Recovery phrase mode');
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

test('two profiles stay isolated when created and unlocked in turn', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const firstId = await page.evaluate(() => DataProvider.getSession().id);
  await addAccount(page, { name: 'First profile account', balance: '11111' });

  await lockToLogin(page);
  await createProfileFromLogin(page, {
    name: 'Second Profile', passphrase: '87654321',
    income: '200000', dob: '1985-05-05', expenses: '60000',
  });
  const secondId = await page.evaluate(() => DataProvider.getSession().id);
  expect(secondId).not.toBe(firstId);
  await addAccount(page, { name: 'Second profile account', balance: '22222' });

  await lockToLogin(page);
  await unlockProfile(page, { name: PROFILE.name, passphrase: PROFILE.passphrase });
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + PROFILE.name);
  await expect(page.locator('#accountsList')).toContainText('First profile account');
  await expect(page.locator('#accountsList')).not.toContainText('Second profile account');
  const restoredFirstId = await page.evaluate(() => DataProvider.getSession().id);
  expect(restoredFirstId).toBe(firstId);

  await lockToLogin(page);
  await unlockProfile(page, { name: 'Second Profile', passphrase: '87654321' });
  await expect(page.locator('#accountsList')).toContainText('Second profile account');
  await expect(page.locator('#accountsList')).not.toContainText('First profile account');
  expect(errors).toEqual([]);
});

test('a tampered session key is cleared and redirected to login', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Tamper proof account', balance: '7777' });

  await page.evaluate(() => {
    const session = JSON.parse(sessionStorage.getItem('vm_session'));
    session.keyBytes[0] ^= 1;
    sessionStorage.setItem('vm_session', JSON.stringify(session));
  });
  await page.goto('/dashboard/index.html');
  await page.waitForURL(/\/login\/index\.html\?redirect=/);
  await expect(page.locator('#unlockPass')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('vm_session'))).toBeNull();

  await unlockProfile(page, { name: PROFILE.name, passphrase: PROFILE.passphrase });
  await expect(page.locator('#accountsList')).toContainText('Tamper proof account');
  expect(errors).toEqual([]);
});

test('new profiles record KDF v2 and legacy profiles without kdf still unlock', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page, { name: 'Legacy Compatible' });

  const kdf = await page.evaluate(async () => {
    const id = DataProvider.getSession().id;
    return (await Store.get('profiles', id)).kdf;
  });
  expect(kdf).toEqual({ version: 2, iterations: 600000, hash: 'SHA-256' });

  // Simulate a profile written before KDF versioning existed.
  await page.evaluate(async () => {
    const id = DataProvider.getSession().id;
    const profile = await Store.get('profiles', id);
    delete profile.kdf;
    await Store.put('profiles', profile);
  });

  await page.click('#lockBtn');
  await page.waitForURL(/\/login\/index\.html/);
  await page.fill('#unlockPass', PROFILE.passphrase);
  await page.click('#unlockBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, Legacy Compatible');
  expect(errors).toEqual([]);
});

test('passphrase whitespace is part of the secret, not trimmed', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const spaced = '  spaced passphrase  ';
  await createProfile(page, { name: 'Whitespace User', passphrase: spaced });

  await page.click('#lockBtn');
  await page.waitForURL(/\/login\/index\.html/);
  await page.fill('#unlockPass', spaced.trim());
  await page.click('#unlockBtn');
  await expect(page.locator('#unlockError')).toHaveText('Incorrect passphrase.');

  await page.fill('#unlockPass', spaced);
  await page.click('#unlockBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, Whitespace User');
  expect(errors).toEqual([]);
});
