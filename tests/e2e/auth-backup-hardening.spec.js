// Security regressions for marker-less profiles: a lost KDF marker must not
// make encrypted backups or the API-level recovery unlock unusable, and a
// failed secret must never write a marker. The recovery UI is gone; these
// tests call DataProvider directly. New profiles use VMCrypto.currentKdfParams()
// (v2 / 600000), while genuinely old profiles still use legacy (v1 / 100000).

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, createProfile, lockToLogin,
} = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const CURRENT_KDF = { version: 2, iterations: 600000, hash: 'SHA-256' };

// axe is injected from the local node_modules copy; bypass CSP in this test
// context only, as the accessibility suite does.
test.use({ bypassCSP: true });

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
  }));
  const summary = results.violations.map((v) => (
    v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 3).map((n) => (
      n.target.join(' ') + ' — ' + String(n.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

async function stripKdfMarker(page) {
  return page.evaluate(async () => {
    const id = DataProvider.getSession().id;
    const profile = await Store.get('profiles', id);
    delete profile.kdf;
    await Store.put('profiles', profile);
    return id;
  });
}

async function profileState(page, id) {
  return page.evaluate(async (profileId) => {
    const profile = await Store.get('profiles', profileId);
    return {
      kdf: profile ? profile.kdf : undefined,
      storedProfile: !!profile,
      session: sessionStorage.getItem('vm_session'),
      loggedIn: Auth.isLoggedIn(),
    };
  }, id);
}

test('marker-less passphrase unlock repairs KDF and keeps encrypted backups restorable', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const profileId = await page.evaluate(async () => {
    await DataProvider.saveAccount({ name: 'Marker Repair Account', balance: '12345' });
    return DataProvider.getSession().id;
  });
  expect((await profileState(page, profileId)).kdf).toEqual(CURRENT_KDF);
  await stripKdfMarker(page);
  expect((await profileState(page, profileId)).kdf).toBeUndefined();

  await lockToLogin(page);
  await page.fill('#unlockPass', PROFILE.passphrase);
  await page.click('#unlockBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);

  const repaired = await page.evaluate(async () => ({
    memoryKdf: Auth.currentProfile.kdf,
    backup: await DataProvider.exportEncryptedBackup(),
  }));
  const state = await profileState(page, profileId);
  expect(state.kdf).toEqual(CURRENT_KDF);
  expect(repaired.memoryKdf).toEqual(CURRENT_KDF);
  const backup = JSON.parse(repaired.backup);
  expect(backup.kdf).toEqual(CURRENT_KDF);
  expect(backup.ct.length).toBeGreaterThan(0);

  await lockToLogin(page);
  await createProfile(page, { name: 'Marker Restore Target', passphrase: '87654321' });
  const count = await page.evaluate(async ({ blob, secret }) =>
    DataProvider.importEncryptedBackup(blob, secret),
  { blob: repaired.backup, secret: PROFILE.passphrase });
  expect(count).toBeGreaterThan(0);
  const names = await page.evaluate(() =>
    DataProvider.listAccounts().then((rows) => rows.map((r) => r.name)));
  expect(names).toContain('Marker Repair Account');
  await page.reload();
  await expect(page.locator('#accountsList')).toContainText('Marker Repair Account');
  expect(errors).toEqual([]);
});

test('API recovery unlock on a marker-less profile repairs KDF with the winning params', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const phrase = await createProfile(page, { name: 'Recovery Repair', capturePhrase: true });
  const profileId = await page.evaluate(async () => {
    await DataProvider.saveAccount({ name: 'Recovery Repair Account', balance: '2222' });
    return DataProvider.getSession().id;
  });
  await stripKdfMarker(page);

  await lockToLogin(page);
  await expect(page.locator('#unlockPass')).toBeVisible();
  await expect(page.locator('#unlockModeToggle')).toHaveCount(0);
  await audit(page, 'login unlock');
  const result = await page.evaluate(async (secret) => {
    const profiles = await DataProvider.listProfiles();
    try {
      await DataProvider.unlockWithRecovery(profiles[0], secret);
      return 'ok';
    } catch (e) {
      return e.message;
    }
  }, phrase.toUpperCase().replace(/\s+/g, '   '));
  expect(result).toBe('ok');
  await page.goto('/dashboard/index.html');
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, Recovery Repair');

  const state = await page.evaluate(async (id) => ({
    kdf: (await Store.get('profiles', id)).kdf,
    memoryKdf: Auth.currentProfile.kdf,
    accounts: await DataProvider.listAccounts().then((rows) => rows.map((r) => r.name)),
  }), profileId);
  expect(state.kdf).toEqual(CURRENT_KDF);
  expect(state.memoryKdf).toEqual(CURRENT_KDF);
  expect(state.accounts).toContain('Recovery Repair Account');
  expect(errors).toEqual([]);
});

test('a wrong passphrase on a marker-less profile writes no KDF marker', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const profileId = await stripKdfMarker(page);

  await lockToLogin(page);
  await page.fill('#unlockPass', 'not-the-passphrase');
  await page.click('#unlockBtn');
  await expect(page.locator('#unlockError')).toHaveText('Incorrect passphrase.');

  const state = await profileState(page, profileId);
  expect(state.kdf).toBeUndefined();
  expect(state.storedProfile).toBe(true);
  expect(state.session).toBeNull();
  expect(state.loggedIn).toBe(false);
  expect(errors).toEqual([]);
});

test('a wrong API recovery phrase on a marker-less profile writes no KDF marker', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const phrase = await createProfile(page, { name: 'Wrong Recovery Repair', capturePhrase: true });
  const profileId = await stripKdfMarker(page);

  await lockToLogin(page);
  const words = phrase.split(/\s+/);
  words[0] = words[0] === 'able' ? 'acid' : 'able';
  const message = await page.evaluate(async (secret) => {
    const profiles = await DataProvider.listProfiles();
    try {
      await DataProvider.unlockWithRecovery(profiles[0], secret);
      return 'no error thrown';
    } catch (e) {
      return e.message;
    }
  }, words.join(' '));
  expect(message).toBe('Incorrect recovery phrase.');

  const state = await profileState(page, profileId);
  expect(state.kdf).toBeUndefined();
  expect(state.storedProfile).toBe(true);
  expect(state.session).toBeNull();
  expect(state.loggedIn).toBe(false);
  expect(errors).toEqual([]);
});
