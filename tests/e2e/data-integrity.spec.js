// Backup round-trip, invalid input, offline-after-load and calculator bridge.

const fs = require('fs/promises');
const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, stubExternal, showAllScreens,
  lockToLogin, unlockProfile,
} = require('./helpers');

const DATA_KEYS = [
  'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns',
  'sips', 'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules',
];

// Local wrapper: profile creation now includes the mandatory one-time
// recovery confirmation. PROFILE still comes from the shared helpers file.
async function reachRecovery(page, opts = {}) {
  const { name = PROFILE.name, passphrase = PROFILE.passphrase } = opts;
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

async function confirmRecovery(page, phrase) {
  const words = phrase.split(/\s+/);
  for (let i = 1; i <= 3; i++) {
    const label = await page.locator(`label[for="verifyWord${i}"]`).textContent();
    const position = Number(/Word\s+(\d+)/.exec(label)[1]);
    await page.fill(`#verifyWord${i}`, words[position - 1]);
  }
  await page.check('#savedAck');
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

async function addAccount(page, { name = 'HDFC Savings', type = 'bank', balance = '100000' } = {}) {
  await page.click('#addAccountBtn');
  await page.fill('#accName', name);
  await page.selectOption('#accType', type);
  await page.fill('#accBalance', balance);
  await page.click('#saveAccountBtn');
  await expect(page.locator('#accountsList')).toContainText(name);
}

async function addTransaction(page, {
  type = 'expense', amount = '1500', category = 'food', note = 'Lunch test', date,
} = {}) {
  await page.click('#addTxBtn');
  await page.selectOption('#txType', type);
  await page.fill('#txAmount', amount);
  await page.selectOption('#txCategory', category);
  await page.fill('#txNote', note);
  if (date) await page.fill('#txDate', date);
  await page.click('#saveTxBtn');
  await expect(page.locator('#txList')).toContainText(note);
}

async function encryptedBackup(page) {
  return page.evaluate(() => DataProvider.exportEncryptedBackup());
}

async function attemptEncryptedImport(page, blob, secret) {
  return page.evaluate(async ({ blob, secret }) => {
    try {
      await DataProvider.importEncryptedBackup(blob, secret);
      return 'no error thrown';
    } catch (e) {
      return e.message;
    }
  }, { blob, secret });
}

async function accountNames(page) {
  return page.evaluate(() => DataProvider.listAccounts().then((rows) => rows.map((a) => a.name)));
}

test('export then import restores every record', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Backup Account', balance: '25000' });
  await addTransaction(page, { amount: '700', note: 'Backup expense' });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#exportBtn'),
  ]);
  const json = await fs.readFile(await download.path(), 'utf8');
  const data = JSON.parse(json);
  expect(data.schemaVersion).toBe(2);
  const expected = DATA_KEYS.reduce((sum, key) => sum + data[key].length, 0);
  expect(expected).toBeGreaterThan(3);

  await page.setInputFiles('#importFile', {
    name: 'vittimoney-export.json',
    mimeType: 'application/json',
    buffer: Buffer.from(json),
  });
  await expect(page.locator('#importStatus')).toHaveText(`Imported ${expected} records.`);
  await expect(page.locator('#accountsList')).toContainText('Backup Account');
  expect(errors).toEqual([]);
});

test('malformed JSON import fails without corrupting data', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Keep Me', balance: '999' });

  await page.setInputFiles('#importFile', {
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{not json'),
  });
  await expect(page.locator('#importStatus')).toHaveText('Import failed: Invalid JSON file.');
  await expect(page.locator('#accountsList')).toContainText('Keep Me');
  expect(errors).toEqual([]);
});

test('encrypted backup contains no plaintext account names or amounts', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Secret Backup Account', balance: '987654' });
  await addTransaction(page, { amount: '4321', note: 'Secret Backup Txn' });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#exportEncryptedBtn'),
  ]);
  const text = await fs.readFile(await download.path(), 'utf8');
  expect(download.suggestedFilename()).toMatch(/^vittimoney-encrypted-backup-\d{4}-\d{2}-\d{2}\.json$/);

  const backup = JSON.parse(text);
  expect(backup.format).toBe('vittimoney-encrypted-backup');
  expect(backup.version).toBe(1);
  expect(backup.salt).toHaveLength(16);
  expect(backup.iv.length).toBeGreaterThan(0);
  expect(backup.ct.length).toBeGreaterThan(0);
  expect(backup.verify.ct.length).toBeGreaterThan(0);
  expect(backup.recoveryVerify.ct.length).toBeGreaterThan(0);
  for (const secret of ['Secret Backup Account', '987654', 'Secret Backup Txn', '4321', PROFILE.name]) {
    expect(text).not.toContain(secret);
  }
  expect(errors).toEqual([]);
});

test('a wrong passphrase fails encrypted import without writing anything', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Untouched Account', balance: '5000' });

  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  const message = await page.evaluate(async (blob) => {
    try {
      await DataProvider.importEncryptedBackup(blob, 'not-the-passphrase');
      return 'no error thrown';
    } catch (e) {
      return e.message;
    }
  }, backup);
  expect(message).toBe('Incorrect passphrase or recovery phrase.');

  const names = await page.evaluate(() => DataProvider.listAccounts().then((rows) => rows.map((a) => a.name)));
  expect(names).toEqual(['Untouched Account']);
  await expect(page.locator('#accountsList')).toContainText('Untouched Account');
  expect(errors).toEqual([]);
});

test('a wrong 24-word recovery phrase fails encrypted import without writing anything', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const phrase = await createProfile(page);
  await addAccount(page, { name: 'Recovery Untouched', balance: '4100' });

  // Swap two neighbouring words: still 24 valid words, but a different phrase.
  const words = phrase.split(/\s+/);
  const i = words.findIndex((word, index) => index + 1 < words.length && word !== words[index + 1]);
  const wrongWords = words.slice();
  [wrongWords[i], wrongWords[i + 1]] = [wrongWords[i + 1], wrongWords[i]];
  expect(wrongWords.join(' ')).not.toBe(phrase);

  const backup = await encryptedBackup(page);
  const message = await attemptEncryptedImport(page, backup, wrongWords.join(' '));
  expect(message).toBe('Incorrect passphrase or recovery phrase.');
  expect(await accountNames(page)).toEqual(['Recovery Untouched']);
  await expect(page.locator('#accountsList')).toContainText('Recovery Untouched');
  expect(errors).toEqual([]);
});

test('a tampered ciphertext byte fails encrypted import without writing anything', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Ciphertext Untouched', balance: '5100' });

  const backup = JSON.parse(await encryptedBackup(page));
  backup.ct[3] = (backup.ct[3] + 1) % 256;
  const message = await attemptEncryptedImport(page, JSON.stringify(backup), PROFILE.passphrase);
  expect(message).toBe('Encrypted backup could not be decrypted.');
  expect(await accountNames(page)).toEqual(['Ciphertext Untouched']);
  expect(errors).toEqual([]);
});

test('tampered envelope metadata fails via AAD without writing anything', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Metadata Untouched', balance: '6100' });

  const original = JSON.parse(await encryptedBackup(page));
  expect(original.kdf).toEqual({ version: 2, iterations: 600000, hash: 'SHA-256' });

  // The verification token still matches, so only the AAD can reject this.
  const aadBackup = JSON.parse(JSON.stringify(original));
  aadBackup.recoveryVerify.ct[2] = (aadBackup.recoveryVerify.ct[2] + 1) % 256;
  const aadMessage = await attemptEncryptedImport(page, JSON.stringify(aadBackup), PROFILE.passphrase);
  expect(aadMessage).toBe('Encrypted backup could not be decrypted.');

  const saltBackup = JSON.parse(JSON.stringify(original));
  saltBackup.salt[0] = (saltBackup.salt[0] + 1) % 256;
  const saltMessage = await attemptEncryptedImport(page, JSON.stringify(saltBackup), PROFILE.passphrase);
  expect(saltMessage).toBe('Incorrect passphrase or recovery phrase.');

  expect(await accountNames(page)).toEqual(['Metadata Untouched']);
  expect(errors).toEqual([]);
});

test('a pre-KDF-marker encrypted backup without AAD still restores', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Legacy Format Account', balance: '8100' });

  // Rebuild the envelope exactly as the pre-versioning exporter did: 100k
  // derivation, no kdf marker and no additional data.
  const legacy = await page.evaluate(async (passphrase) => {
    const profile = Auth.currentProfile;
    const payload = await DataProvider.exportAll();
    const kdf = VMCrypto.legacyKdfParams();
    const key = await VMCrypto.deriveKey(passphrase, new Uint8Array(profile.salt), kdf);
    const verify = await VMCrypto.encrypt(key, 'vittimoney-verify');
    const { iv, ct } = await VMCrypto.encrypt(key, payload);
    return JSON.stringify({
      format: 'vittimoney-encrypted-backup',
      version: 1,
      salt: profile.salt,
      verify,
      iv,
      ct,
    }, null, 2);
  }, PROFILE.passphrase);

  await lockToLogin(page);
  await createFromLogin(page, { name: 'Legacy Restore Target', passphrase: '87654321' });
  const count = await page.evaluate(({ blob, secret }) =>
    DataProvider.importEncryptedBackup(blob, secret), { blob: legacy, secret: PROFILE.passphrase });
  expect(count).toBeGreaterThan(0);
  expect(await accountNames(page)).toContain('Legacy Format Account');
  expect(errors).toEqual([]);
});

test('a passphrase with leading and trailing spaces restores with the raw secret', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const spaced = '  spaced pass  ';
  await createProfile(page, { passphrase: spaced });
  await addAccount(page, { name: 'Whitespace Account', balance: '7100' });
  const backup = await encryptedBackup(page);

  const trimmedMessage = await attemptEncryptedImport(page, backup, spaced.trim());
  expect(trimmedMessage).toBe('Incorrect passphrase or recovery phrase.');
  expect(await accountNames(page)).toEqual(['Whitespace Account']);

  await lockToLogin(page);
  await createFromLogin(page, { name: 'Whitespace Target', passphrase: '87654321' });
  const count = await page.evaluate(({ blob, secret }) =>
    DataProvider.importEncryptedBackup(blob, secret), { blob: backup, secret: spaced });
  expect(count).toBeGreaterThan(0);
  expect(await accountNames(page)).toContain('Whitespace Account');
  await page.reload();
  await expect(page.locator('#accountsList')).toContainText('Whitespace Account');
  expect(errors).toEqual([]);
});

test('the correct passphrase restores records through the encrypted import UI', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Encrypted Restore Account', balance: '333333' });
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  const expected = await page.evaluate(async () => {
    const data = JSON.parse(await DataProvider.exportAll());
    return ['accounts', 'transactions', 'loans', 'goals', 'calculatorRuns', 'sips',
      'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules']
      .reduce((sum, key) => sum + data[key].length, 0);
  });

  await lockToLogin(page);
  await createFromLogin(page, { name: 'Restore Target', passphrase: '87654321' });
  await addAccount(page, { name: 'Target Account', balance: '1000' });

  await page.setInputFiles('#importEncryptedFile', {
    name: 'encrypted.json', mimeType: 'application/json', buffer: Buffer.from(backup),
  });
  await expect(page.locator('#encryptedImportForm')).toBeVisible();
  await page.fill('#encryptedImportSecret', PROFILE.passphrase);
  await page.click('#confirmEncryptedImportBtn');
  await expect(page.locator('#encryptedImportStatus')).toHaveText(`Imported ${expected} records.`);
  await expect(page.locator('#accountsList')).toContainText('Encrypted Restore Account');
  await expect(page.locator('#accountsList')).toContainText('Target Account');
  expect(errors).toEqual([]);
});

test('the 24-word recovery phrase restores records from an encrypted backup', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const phrase = await createProfile(page);
  expect(phrase.split(/\s+/)).toHaveLength(24);
  await addAccount(page, { name: 'Recovery Restore Account', balance: '777777' });
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());

  await lockToLogin(page);
  await createFromLogin(page, { name: 'Recovery Target', passphrase: '87654321' });
  const count = await page.evaluate(async ({ blob, words }) => {
    return DataProvider.importEncryptedBackup(blob, words);
  }, { blob: backup, words: phrase });
  expect(count).toBeGreaterThan(0);

  const accounts = await page.evaluate(() => DataProvider.listAccounts().then((rows) => rows.map((a) => a.name)));
  expect(accounts).toContain('Recovery Restore Account');
  // This test imports through the facade, so refresh the view explicitly.
  await page.reload();
  await expect(page.locator('#accountsList')).toContainText('Recovery Restore Account');
  expect(errors).toEqual([]);
});

test('encrypted import into a second profile never destroys the first', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Original Encrypted Account', balance: '25000' });
  const originalId = await page.evaluate(async () => {
    const data = JSON.parse(await DataProvider.exportAll());
    return data.accounts.find((a) => a.name === 'Original Encrypted Account').id;
  });
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());

  await lockToLogin(page);
  await createFromLogin(page, { name: 'Second Encrypted Profile', passphrase: '87654321' });
  await addAccount(page, { name: 'Second Encrypted Account', balance: '40000' });
  await page.setInputFiles('#importEncryptedFile', {
    name: 'profile-a-encrypted.json', mimeType: 'application/json', buffer: Buffer.from(backup),
  });
  await page.fill('#encryptedImportSecret', PROFILE.passphrase);
  await page.click('#confirmEncryptedImportBtn');
  await expect(page.locator('#encryptedImportStatus')).toContainText('Imported');
  await expect(page.locator('#accountsList')).toContainText('Original Encrypted Account');

  const importedIds = await page.evaluate(() => DataProvider.listAccounts().then((rows) => rows.map((a) => a.id)));
  expect(importedIds).not.toContain(originalId);

  await lockToLogin(page);
  await unlockProfile(page, { name: PROFILE.name, passphrase: PROFILE.passphrase });
  const original = await page.evaluate(() => DataProvider.listAccounts().then((rows) =>
    rows.map((a) => ({ id: a.id, name: a.name }))));
  expect(original).toContainEqual({ id: originalId, name: 'Original Encrypted Account' });
  expect(original.map((a) => a.name)).not.toContain('Second Encrypted Account');
  await expect(page.locator('#accountsList')).toContainText('Original Encrypted Account');
  expect(errors).toEqual([]);
});

test('dashboard still works offline after one online load', async ({ context, page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Offline Savings', balance: '4242' });

  // Registration alone is not enough: a page loaded before activation is not
  // controlled until the next navigation. Wait for activation, then reload.
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, Shashi');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 });
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.locator('#welcomeTitle')).toHaveText('Hi, Shashi');
    await expect(page.locator('#accountsList')).toContainText('Offline Savings');
    await expect(page.locator('#accountsList')).toContainText('4,242.00');
  } finally {
    await context.setOffline(false);
  }
  // Fonts are bundled and precached in v64, so the offline reload is clean too.
  expect(errors, 'no console errors while offline').toEqual([]);
});

test('calculator run is saved to the unlocked dashboard', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.goto('/calculators/sip-goal/index.html');
  await page.click('label[for="dirSip"]');
  await expect(page.locator('#sip')).toBeVisible();
  await page.fill('#sip', '10000');
  await page.fill('#years', '10');
  await page.fill('#rate', '12');
  await page.click('#saveBtn');
  await expect(page.locator('#planStatus')).toContainText('Saved to your dashboard');

  await page.goto('/dashboard/index.html');
  await expect(page.locator('#planRuns')).not.toContainText('No saved runs yet');
  const run = page.locator('#planRuns [data-run-id]');
  await expect(run).toContainText('SIP goal planner');
  await expect(run.locator('a.outline.sm').first()).toHaveAttribute(
    'href', /tools\/sip-goal\/index\.html\?run=/
  );
  expect(errors).toEqual([]);
});

test('Calculate does not persist until Save is clicked', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.goto('/calculators/sip-goal/index.html');
  await page.click('label[for="dirSip"]');
  await expect(page.locator('#sip')).toBeVisible();
  await page.fill('#sip', '10000');
  await page.fill('#years', '10');
  await page.fill('#rate', '12');
  await page.click('#calculate');
  await expect(page.locator('#results')).toHaveClass(/show/);
  await expect(page.locator('#planStatus')).toBeEmpty();
  await expect(page.locator('#planStatus')).not.toBeVisible();

  await page.goto('/dashboard/index.html');
  await expect(page.locator('#planRuns')).toContainText('No saved runs yet. Open any calculator and click Save;');

  await page.goto('/calculators/sip-goal/index.html');
  await page.click('label[for="dirSip"]');
  await expect(page.locator('#sip')).toBeVisible();
  await page.fill('#sip', '10000');
  await page.fill('#years', '10');
  await page.fill('#rate', '12');
  await page.click('#saveBtn');
  await expect(page.locator('#planStatus')).toContainText('Saved to your dashboard');

  await page.goto('/dashboard/index.html');
  const run = page.locator('#planRuns [data-run-id]').filter({ hasText: 'SIP goal planner' });
  await expect(run).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('importing another profile backup never destroys the original records', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Profile A Account', balance: '25000' });
  await addTransaction(page, { amount: '700', note: 'Profile A expense' });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#exportBtn'),
  ]);
  const json = await fs.readFile(await download.path(), 'utf8');
  const data = JSON.parse(json);
  const originalAccountId = data.accounts.find((a) => a.name === 'Profile A Account').id;
  const originalTxnId = data.transactions.find((t) => t.note === 'Profile A expense').id;
  const expected = DATA_KEYS.reduce((sum, key) => sum + data[key].length, 0);

  await lockToLogin(page);
  await createFromLogin(page, { name: 'Profile B', passphrase: '87654321' });
  await addAccount(page, { name: 'Profile B Account', balance: '40000' });

  await page.setInputFiles('#importFile', {
    name: 'profile-a-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(json),
  });
  await expect(page.locator('#importStatus')).toHaveText(`Imported ${expected} records.`);
  await expect(page.locator('#accountsList')).toContainText('Profile A Account');

  const importedIds = await page.evaluate(() => DataProvider.listAccounts().then((rows) => rows.map((a) => a.id)));
  expect(importedIds).not.toContain(originalAccountId);

  await lockToLogin(page);
  await unlockProfile(page, { name: PROFILE.name, passphrase: PROFILE.passphrase });
  const original = await page.evaluate(() => Promise.all([
    DataProvider.listAccounts(), DataProvider.listTransactions(),
  ]).then(([accounts, transactions]) => ({
    accountIds: accounts.map((a) => a.id),
    notes: transactions.map((t) => t.note),
    txnIds: transactions.map((t) => t.id),
  })));
  expect(original.accountIds).toContain(originalAccountId);
  expect(original.txnIds).toContain(originalTxnId);
  expect(original.notes).toContain('Profile A expense');
  await expect(page.locator('#accountsList')).toContainText('Profile A Account');
  expect(errors).toEqual([]);
});

test('a late save failure during importAll rolls back every earlier record', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Existing Account', balance: '8100' });

  // None of these records has an id: importAll must allocate one up front so
  // rollback can delete exactly the rows this import created.
  const payload = JSON.stringify({
    accounts: [
      { name: 'Rollback One', type: 'bank', balance: 10 },
      { name: 'Rollback Two', type: 'bank', balance: 20 },
      { name: 'Late Failure', type: 'bank', balance: 30 },
    ],
  });
  const message = await page.evaluate(async (json) => {
    const provider = DataProvider._impl;
    const original = provider.saveAccount;
    provider.saveAccount = function (record) {
      if (record.name === 'Late Failure') return Promise.reject(new Error('Simulated late save failure'));
      return original.call(this, record);
    };
    try {
      await DataProvider.importAll(json);
      return 'no error thrown';
    } catch (e) {
      return e.message;
    } finally {
      provider.saveAccount = original;
    }
  }, payload);
  expect(message).toBe('Simulated late save failure');
  expect(await accountNames(page)).toEqual(['Existing Account']);
  await expect(page.locator('#accountsList')).toContainText('Existing Account');
  expect(errors).toEqual([]);
});

test('importAll reports a rollback failure instead of claiming a clean undo', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Still Here', balance: '9100' });

  const payload = JSON.stringify({
    accounts: [
      { name: 'Rollback Stuck', type: 'bank', balance: 1 },
      { name: 'Late Failure Two', type: 'bank', balance: 2 },
    ],
  });
  const message = await page.evaluate(async (json) => {
    const provider = DataProvider._impl;
    const originalSave = provider.saveAccount;
    const originalDelete = provider.store.delete;
    provider.saveAccount = function (record) {
      if (record.name === 'Late Failure Two') return Promise.reject(new Error('Simulated late save failure'));
      return originalSave.call(this, record);
    };
    provider.store.delete = function (store, id) {
      if (store === 'accounts') return Promise.reject(new Error('Simulated rollback failure'));
      return originalDelete.call(this, store, id);
    };
    try {
      await DataProvider.importAll(json);
      return 'no error thrown';
    } catch (e) {
      return e.message;
    } finally {
      provider.saveAccount = originalSave;
      provider.store.delete = originalDelete;
    }
  }, payload);
  expect(message).toContain('could not be fully rolled back');
  expect(message).toContain('Simulated rollback failure');
  expect(await accountNames(page)).toEqual(expect.arrayContaining(['Still Here', 'Rollback Stuck']));
  expect(errors).toEqual([]);
});

test('import commit surfaces a rollback failure instead of a clean error', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const message = await page.evaluate(async () => {
    const provider = DataProvider._impl;
    const originalSaveIn = provider._saveIn;
    const originalDelete = provider.deleteTransaction;
    provider._saveIn = function (store, record) {
      if (store === 'documents') return Promise.reject(new Error('Simulated audit write failure'));
      return originalSaveIn.call(this, store, record);
    };
    provider.deleteTransaction = async () => { throw new Error('Simulated rollback failure'); };
    try {
      await DataProvider.commitImportBatch({
        batchId: window.VMCrypto.generateId(),
        sourceKind: 'bank-csv',
        targets: [{
          store: 'transactions', mode: 'create',
          record: {
            accountId: window.VMCrypto.generateId(),
            date: '2026-11-02', type: 'expense', amount: 250,
            category: 'food', note: 'Rollback failure probe'
          }
        }]
      });
      return 'no error thrown';
    } catch (e) {
      return e.message;
    } finally {
      provider._saveIn = originalSaveIn;
      provider.deleteTransaction = originalDelete;
    }
  });
  expect(message).toContain('could not be fully undone');
  expect(message).toContain('Simulated rollback failure');
  const notes = await page.evaluate(() => DataProvider.listTransactions().then((rows) => rows.map((r) => r.note)));
  expect(notes).toContain('Rollback failure probe');
  expect(errors).toEqual([]);
});

test('undoing an imported account keeps transactions added after the import', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const result = await page.evaluate(async () => {
    const accountId = window.VMCrypto.generateId();
    const committed = await DataProvider.commitImportBatch({
      batchId: window.VMCrypto.generateId(),
      sourceKind: 'bank-csv',
      targets: [
        { store: 'accounts', mode: 'create', record: { id: accountId, name: 'Imported Undo Account', type: 'bank', balance: 1000 } },
        { store: 'transactions', mode: 'create', record: { accountId, date: '2026-11-02', type: 'expense', amount: 100, category: 'food', note: 'Imported txn' } },
      ]
    });
    const newAccountId = committed.writtenIds.accounts[0].id;
    await DataProvider.saveTransaction({
      accountId: newAccountId, date: '2026-11-03', type: 'expense',
      amount: 200, category: 'food', note: 'Manual after import'
    });
    const undone = await DataProvider.rollbackImportBatch(committed.batch.batchId);
    const [accounts, transactions, batches] = await Promise.all([
      DataProvider.listAccounts(), DataProvider.listTransactions(), DataProvider.listImportBatches(),
    ]);
    return {
      accountGone: !accounts.some((a) => a.name === 'Imported Undo Account'),
      notes: transactions.map((t) => t.note),
      status: batches[0] && batches[0].status,
      restored: Object.values(undone.writtenIds || {}).reduce((sum, list) => sum + list.length, 0),
    };
  });
  expect(result.accountGone).toBe(true);
  expect(result.notes).toContain('Manual after import');
  expect(result.notes).not.toContain('Imported txn');
  expect(result.status).toBe('rolled-back');
  expect(result.restored).toBe(2);
  expect(errors).toEqual([]);
});

test('a failed snapshot replacement keeps the previous baseline', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const before = await page.evaluate(() => DataProvider.getLatestSnapshot()
    .then((s) => ({ id: s.id, income: s.inputs.income })));

  const failure = await page.evaluate(async () => {
    const original = DataProvider.saveSnapshot;
    let failedOnce = false;
    DataProvider.saveSnapshot = function (...args) {
      if (!failedOnce) {
        failedOnce = true;
        return Promise.reject(new Error('Simulated snapshot save failure'));
      }
      return original.apply(this, args);
    };
    try {
      await VMPlan.saveBaseline({ income: '200000', period: 'monthly', dob: '1985-02-03', expenses: '50000' });
      return 'no error thrown';
    } catch (e) {
      return e.message;
    } finally {
      DataProvider.saveSnapshot = original;
    }
  });
  expect(failure).toBe('Simulated snapshot save failure');

  const after = await page.evaluate(async () => {
    const all = await DataProvider.listBaselineSnapshots();
    const latest = await DataProvider.getLatestSnapshot();
    return { count: all.length, id: latest.id, income: latest.inputs.income };
  });
  expect(after).toEqual({ count: 1, id: before.id, income: before.income });

  const retried = await page.evaluate(async () => {
    const result = await VMPlan.saveBaseline({ income: '200000', period: 'monthly', dob: '1985-02-03', expenses: '50000' });
    const all = await DataProvider.listBaselineSnapshots();
    return { income: result.snapshot.inputs.income, count: all.length };
  });
  expect(retried).toEqual({ income: 200000, count: 1 });
  expect(errors).toEqual([]);
});
