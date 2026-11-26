// Encrypted-profile lifecycle: create, snapshot, reload, wrong passphrase,
// lock, unlock, and the "new tab must unlock again" guarantee.

const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, stubExternal, showAllScreens,
  lockToLogin, unlockProfile, openDeleteForm, deleteProfile, openDashboard, addAccount, addTransaction,
} = require('./helpers');

// Profile creation now includes a mandatory one-time recovery step. helpers.js
// predates it and is owned by the parent integration, so these specs use a
// local wrapper while keeping the approved PROFILE from helpers.js.
async function reachRecovery(page, opts = {}) {
  const {
    name = PROFILE.name,
    passphrase = PROFILE.passphrase,
  } = opts;
  await expect(page.locator('#unlockPass')).toBeVisible();
  await page.click('#showCreate');
  await expect(page.locator('#createForm')).toBeVisible();
  await page.fill('#newName', name);
  await page.fill('#newPass', passphrase);
  await page.fill('#newPass2', passphrase);
  await page.click('#createBtn');
  await expect(page.locator('#recoveryPhrase')).toBeVisible();
  return (await page.locator('#recoveryPhrase').inputValue()).trim();
}

async function confirmRecovery(page, phrase, options = {}) {
  const words = phrase.split(/\s+/);
  for (let i = 1; i <= 3; i++) {
    const label = await page.locator(`label[for="verifyWord${i}"]`).textContent();
    const match = /Word\s+(\d+)/.exec(label);
    expect(match, `word field ${i} must name a position`).not.toBeNull();
    const position = Number(match[1]);
    expect(position).toBeGreaterThanOrEqual(1);
    expect(position).toBeLessThanOrEqual(24);
    let value = words[position - 1];
    if (options.wrongWord && i === 1) value = 'not-the-right-word';
    await page.fill(`#verifyWord${i}`, value);
  }
  if (!options.skipAck) await page.check('#savedAck');
  await page.click('#recoveryContinueBtn');
}

async function finishOnboarding(page, opts = {}) {
  const {
    name = PROFILE.name,
    income = '100000',
    dob = '1990-01-01',
    expenses = '40000',
  } = opts;
  await expect(page.locator('#onboardingForm')).toBeVisible();
  await page.fill('#onIncome', income);
  await page.fill('#onDob', dob);
  await page.fill('#onExpenses', expenses);
  await page.click('#onboardingBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + name);
}

async function createFromLogin(page, opts = {}) {
  const phrase = await reachRecovery(page, opts);
  await confirmRecovery(page, phrase);
  await finishOnboarding(page, opts);
  // v65 defaults to Overview; local suites expect the legacy all-sections view.
  await showAllScreens(page);
  return phrase;
}

async function createProfile(page, opts = {}) {
  await stubExternal(page);
  await page.goto('/login/index.html');
  return createFromLogin(page, opts);
}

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

test('recovery phrase is shown once with 24 words, a copy control and no plaintext storage', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/login/index.html');
  const phrase = await reachRecovery(page);

  await expect(page.locator('#recoveryPhrase')).toHaveAttribute('readonly', '');
  await expect(page.locator('#copyRecoveryBtn')).toHaveAttribute('aria-label', 'Copy recovery phrase to clipboard');
  expect(phrase.split(/\s+/)).toHaveLength(24);
  const positions = await Promise.all([1, 2, 3].map((i) =>
    page.locator(`label[for="verifyWord${i}"]`).textContent().then((text) => Number(/Word\s+(\d+)/.exec(text)[1]))
  ));
  expect(new Set(positions).size).toBe(3);

  await confirmRecovery(page, phrase);
  await expect(page.locator('#onboardingForm')).toBeVisible();
  expect(await page.locator('body').textContent()).not.toContain(phrase);

  const stored = await page.evaluate(async (secret) => {
    const id = DataProvider.getSession().id;
    const profile = await Store.get('profiles', id);
    const names = [
      'profiles', 'accounts', 'transactions', 'loans', 'goals', 'settings',
      'calculatorRuns', 'sips', 'budgets', 'holdings', 'documents',
      'snapshots', 'categoryRules'
    ];
    const all = [];
    for (const name of names) all.push(...(await Store.getAll(name)));
    return { hasToken: !!profile.recoveryVerify, serialised: JSON.stringify(all) };
  }, phrase);
  expect(stored.hasToken).toBe(true);
  expect(stored.serialised).not.toContain(phrase);
  expect(errors).toEqual([]);
});

test('a wrong verification word blocks progress until the saved phrase is correct', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/login/index.html');
  const phrase = await reachRecovery(page);

  await confirmRecovery(page, phrase, { wrongWord: true });
  await expect(page.locator('#recoveryError')).toContainText('does not match');
  await expect(page.locator('#onboardingForm')).toHaveCount(0);

  await confirmRecovery(page, phrase);
  await expect(page.locator('#onboardingForm')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the saved-it acknowledgement is required before onboarding', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/login/index.html');
  const phrase = await reachRecovery(page);

  await confirmRecovery(page, phrase, { skipAck: true });
  await expect(page.locator('#recoveryError')).toContainText('acknowledgement');
  await expect(page.locator('#onboardingForm')).toHaveCount(0);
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

test('deleting a profile removes its encrypted report views too', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const profileId = await page.evaluate(() => DataProvider.getSession().id);
  const before = await page.evaluate(async () => {
    const view = await DataProvider.saveReport({ name: 'Temp', filter: {} });
    return {
      id: view.id,
      rawCount: (await Store.getAll('reports')).length,
      names: (await DataProvider.listReports()).map((r) => r.name),
    };
  });
  expect(before.rawCount).toBe(1);
  expect(before.names).toEqual(['Temp']);

  await deleteProfile(page, PROFILE.passphrase);
  await expect(page.locator('#unlockPass')).toBeVisible();

  const after = await page.evaluate(async (id) => ({
    raw: await Store.getAll('reports'),
    scoped: await Store.getAll('reports', 'profileId', id),
  }), profileId);
  expect(after.raw).toEqual([]);
  expect(after.scoped).toEqual([]);
  expect(errors).toEqual([]);
});

test('two profiles stay isolated when created and unlocked in turn', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const firstId = await page.evaluate(() => DataProvider.getSession().id);
  await addAccount(page, { name: 'First profile account', balance: '11111' });

  await lockToLogin(page);
  await createFromLogin(page, {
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

test('reloading at the recovery screen leaves no profile and returns to creation', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await page.goto('/login/index.html');
  await reachRecovery(page);

  const pendingState = await page.evaluate(async () => ({
    profiles: (await Store.getAll('profiles')).length,
    session: sessionStorage.getItem('vm_session'),
  }));
  expect(pendingState.profiles).toBe(0);
  expect(pendingState.session).toBeNull();

  await page.reload();
  await expect(page.locator('#createForm')).toBeVisible();
  const afterReload = await page.evaluate(async () => ({
    profiles: (await Store.getAll('profiles')).length,
    session: sessionStorage.getItem('vm_session'),
  }));
  expect(afterReload.profiles).toBe(0);
  expect(afterReload.session).toBeNull();
  expect(errors).toEqual([]);
});

test('a wrong recovery phrase is rejected and writes no session', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const phrase = await createProfile(page, { name: 'Wrong Recovery' });

  await page.click('#lockBtn');
  await page.waitForURL(/\/login\/index\.html/);
  await expect(page.locator('#unlockPass')).toBeVisible();
  await page.click('#unlockModeToggle');
  await expect(page.locator('#unlockRecovery')).toBeVisible();
  await expect(page.locator('#unlockPassGroup')).toBeHidden();

  const words = phrase.split(/\s+/);
  words[0] = words[0] === 'able' ? 'acid' : 'able';
  await page.fill('#unlockRecovery', words.join(' '));
  await page.click('#unlockBtn');
  await expect(page.locator('#unlockError')).toHaveText('Incorrect recovery phrase.');

  const state = await page.evaluate(() => ({
    session: sessionStorage.getItem('vm_session'),
    loggedIn: Auth.isLoggedIn(),
  }));
  expect(state).toEqual({ session: null, loggedIn: false });
  expect(errors).toEqual([]);
});

test('the recovery phrase unlocks when the passphrase is forgotten', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const phrase = await createProfile(page, { name: 'Recovery Unlock' });

  await page.click('#lockBtn');
  await page.waitForURL(/\/login\/index\.html/);
  await expect(page.locator('#unlockPass')).toBeVisible();

  await page.fill('#unlockPass', 'not-the-passphrase');
  await page.click('#unlockBtn');
  await expect(page.locator('#unlockError')).toHaveText('Incorrect passphrase.');

  await page.click('#unlockModeToggle');
  await expect(page.locator('#unlockRecovery')).toBeVisible();
  // Casing and repeated spaces should not change the derived phrase key.
  await page.fill('#unlockRecovery', phrase.toUpperCase().replace(/\s+/g, '   '));
  await page.click('#unlockBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, Recovery Unlock');
  expect(errors).toEqual([]);
});
