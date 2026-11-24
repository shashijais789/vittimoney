// Encrypted-profile lifecycle: create, snapshot, reload, wrong passphrase,
// lock, unlock, and the "new tab must unlock again" guarantee.

const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, stubExternal, createProfile, createProfileFromLogin,
  lockToLogin, unlockProfile, openDeleteForm, deleteProfile, openDashboard, addAccount, addTransaction,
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

test('wrong passphrase cannot delete a profile or its data', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const profileId = await page.evaluate(() => DataProvider.getSession().id);
  await addAccount(page, { name: 'Keep on failed delete', balance: '12345' });

  await openDeleteForm(page);
  await page.fill('#deletePass', 'not-the-passphrase');
  await page.click('#confirmDeleteBtn');
  await expect(page.locator('#deleteError')).toHaveText('Incorrect passphrase.');
  await expect(page.locator('#deleteProfileForm')).toBeVisible();

  const state = await page.evaluate(async (id) => ({
    profile: !!(await Store.get('profiles', id)),
    accounts: (await Store.getAll('accounts', 'profileId', id)).length,
    session: !!sessionStorage.getItem('vm_session'),
  }), profileId);
  expect(state).toEqual({ profile: true, accounts: 1, session: true });
  await expect(page.locator('#accountsList')).toContainText('Keep on failed delete');
  expect(errors).toEqual([]);
});

test('deleting a profile with the right passphrase removes all of its data', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const profileId = await page.evaluate(() => DataProvider.getSession().id);
  await addAccount(page, { name: 'Delete Me', balance: '5000' });
  await addTransaction(page, { amount: '300', note: 'Delete me txn' });

  await deleteProfile(page, PROFILE.passphrase);
  await expect(page.locator('#unlockPass')).toBeVisible();

  const state = await page.evaluate(async (id) => {
    const stores = [
      'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns',
      'sips', 'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules'
    ];
    const counts = {};
    for (const name of stores) counts[name] = (await Store.getAll(name, 'profileId', id)).length;
    return {
      profile: await Store.get('profiles', id),
      settings: await Store.get('settings', id),
      session: sessionStorage.getItem('vm_session'),
      counts,
    };
  }, profileId);
  expect(state.profile).toBeNull();
  expect(state.settings).toBeNull();
  expect(state.session).toBeNull();
  expect(Object.values(state.counts).every((n) => n === 0)).toBe(true);
  expect(errors).toEqual([]);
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
