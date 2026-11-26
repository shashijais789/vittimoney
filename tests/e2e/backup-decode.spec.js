// Decrypt-only backup preview API. decodeEncryptedBackup() must reveal the
// plaintext payload (passphrase or recovery phrase) without importing, writing
// to IndexedDB, or needing an unlocked profile.

const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, stubExternal, createProfile, lockToLogin,
} = require('./helpers');

const ACCOUNT = { name: 'Decode Household Account', type: 'bank', balance: '12345' };
const TXN = {
  type: 'expense', amount: 555, category: 'food',
  date: '2026-06-15', note: 'Decode household expense',
};

const DATA_KEYS = [
  'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns',
  'sips', 'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules',
  'reports',
];
// Settings are encrypted too but are not part of the backup payload; snapshot
// their row keys safely without ever reading stored values.
const STORE_KEYS = DATA_KEYS.concat('settings');

// Mirrors helpers.createProfile but keeps the one-time phrase for the recovery
// decode test. The shared helper cannot return it, and helpers.js is untouched.
async function createProfileWithPhrase(page) {
  await stubExternal(page);
  await page.goto('/login/index.html');
  await expect(page.locator('#unlockPass')).toBeVisible();
  await page.click('#showCreate');
  await expect(page.locator('#createForm')).toBeVisible();
  await page.fill('#newName', PROFILE.name);
  await page.fill('#newPass', PROFILE.passphrase);
  await page.fill('#newPass2', PROFILE.passphrase);
  await page.click('#createBtn');

  await expect(page.locator('#recoveryPhrase')).toBeVisible();
  const phrase = (await page.locator('#recoveryPhrase').inputValue()).trim();
  const words = phrase.split(/\s+/);
  for (let i = 1; i <= 3; i += 1) {
    const label = await page.locator(`label[for="verifyWord${i}"]`).textContent();
    const match = /Word\s+(\d+)/.exec(label || '');
    if (!match) throw new Error(`Recovery field ${i} has no labelled word position.`);
    await page.fill(`#verifyWord${i}`, words[Number(match[1]) - 1]);
  }
  await page.check('#savedAck');
  await page.click('#recoveryContinueBtn');

  await expect(page.locator('#onboardingForm')).toBeVisible();
  await page.fill('#onIncome', '100000');
  await page.fill('#onDob', '1990-01-01');
  await page.fill('#onExpenses', '40000');
  await page.click('#onboardingBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + PROFILE.name);
  return phrase;
}

async function seedData(page) {
  return page.evaluate(async ({ accountData, txnData }) => {
    const account = await DataProvider.saveAccount(Object.assign({}, accountData));
    const txn = await DataProvider.saveTransaction(Object.assign({}, txnData, {
      accountId: account.id,
    }));
    return { accountId: account.id, txnId: txn.id };
  }, { accountData: ACCOUNT, txnData: TXN });
}

async function decode(page, backup, secret) {
  return page.evaluate(async ({ blob, candidate }) => {
    try {
      return { ok: true, payload: await DataProvider.decodeEncryptedBackup(blob, candidate) };
    } catch (e) {
      return { ok: false, message: e.message };
    }
  }, { blob: backup, candidate: secret });
}

// Direct encrypted-store reads: counts and keys must be byte-for-byte stable
// across a decode. Session/profile state is summarised, never captured raw.
async function state(page) {
  return page.evaluate(async (stores) => {
    const records = {};
    for (const name of stores) {
      const rows = await Store.getAll(name);
      records[name] = {
        count: rows.length,
        ids: rows.map((r) => r.id || r.profileId || '').sort()
      };
    }
    const profile = DataProvider.getSession();
    return {
      records,
      profileCount: (await Store.getAll('profiles')).length,
      profileId: profile ? profile.id : null,
      sessionPresent: sessionStorage.getItem('vm_session') !== null,
      sessionKeys: Object.keys(sessionStorage).sort(),
      loggedIn: Auth.isLoggedIn(),
    };
  }, STORE_KEYS);
}

function expectPlaintext(payload, seeded) {
  expect(payload && typeof payload === 'object').toBe(true);
  expect(Array.isArray(payload)).toBe(false);
  expect(payload.schemaVersion).toBe(2);
  for (const key of DATA_KEYS) expect(Array.isArray(payload[key])).toBe(true);
  const account = payload.accounts.find((a) => a.id === seeded.accountId);
  expect(account).toMatchObject(ACCOUNT);
  const txn = payload.transactions.find((t) => t.id === seeded.txnId);
  expect(txn).toMatchObject(Object.assign({}, TXN, { accountId: seeded.accountId }));
}

test('decode returns the plaintext payload and writes nothing', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await createProfile(page);
  const seeded = await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());

  const before = await state(page);
  const result = await decode(page, backup, PROFILE.passphrase);
  const after = await state(page);

  expect(result.ok).toBe(true);
  expectPlaintext(result.payload, seeded);
  expect(after).toEqual(before);
  expect(errors).toEqual([]);
});

test('decode works with no unlocked profile and keeps the session empty', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await createProfile(page);
  const seeded = await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  await lockToLogin(page);

  const locked = await state(page);
  expect(locked.profileId).toBeNull();
  expect(locked.sessionPresent).toBe(false);
  expect(locked.loggedIn).toBe(false);

  const result = await decode(page, backup, PROFILE.passphrase);
  expect(result.ok).toBe(true);
  expectPlaintext(result.payload, seeded);
  expect(await state(page)).toEqual(locked);
  expect(errors).toEqual([]);
});

test('a wrong secret rejects with the existing error and writes nothing', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await createProfile(page);
  await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());

  const before = await state(page);
  const result = await decode(page, backup, 'not-the-passphrase');
  const after = await state(page);

  expect(result.ok).toBe(false);
  expect(result.message).toBe('Incorrect passphrase or recovery phrase.');
  expect(after).toEqual(before);
  expect(errors).toEqual([]);
});

test('a tampered envelope rejects and writes nothing', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  await createProfile(page);
  await seedData(page);
  const original = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  const parsed = JSON.parse(original);
  expect(parsed.kdf && typeof parsed.kdf.iterations === 'number').toBe(true);

  const badIv = JSON.parse(original);
  badIv.iv[0] = (badIv.iv[0] + 1) % 256;
  const badKdf = JSON.parse(original);
  badKdf.kdf.iterations += 1;

  const before = await state(page);
  const ivResult = await decode(page, JSON.stringify(badIv), PROFILE.passphrase);
  const kdfResult = await decode(page, JSON.stringify(badKdf), PROFILE.passphrase);
  const after = await state(page);

  expect(ivResult.ok).toBe(false);
  expect(ivResult.message).toBe('Encrypted backup could not be decrypted.');
  expect(kdfResult.ok).toBe(false);
  expect(kdfResult.message).toBe('Incorrect passphrase or recovery phrase.');
  expect(after).toEqual(before);
  expect(errors).toEqual([]);
});

test('the recovery phrase decodes the same backup and writes nothing', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const phrase = await createProfileWithPhrase(page);
  const seeded = await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());

  const before = await state(page);
  const result = await decode(page, backup, phrase);
  const normalised = await decode(page, backup, phrase.toUpperCase().replace(/\s+/g, '   '));
  const after = await state(page);

  expect(result.ok).toBe(true);
  expectPlaintext(result.payload, seeded);
  expect(normalised.ok).toBe(true);
  expect(normalised.payload).toEqual(result.payload);
  expect(after).toEqual(before);
  expect(errors).toEqual([]);
});
