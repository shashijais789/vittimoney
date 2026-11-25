// Backup round-trip, invalid input, offline-after-load and calculator bridge.

const fs = require('fs/promises');
const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, createProfile, createProfileFromLogin,
  lockToLogin, unlockProfile, addAccount, addTransaction,
} = require('./helpers');

const DATA_KEYS = [
  'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns',
  'sips', 'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules',
];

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
  // Font failures while offline are expected; only app errors matter here.
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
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
  await createProfileFromLogin(page, { name: 'Profile B', passphrase: '87654321' });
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
