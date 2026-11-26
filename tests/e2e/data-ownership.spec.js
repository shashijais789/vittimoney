// Cross-profile id ownership: DataProvider id-keyed calls made while another
// profile is unlocked must fail closed, and must never touch A's ciphertext.

const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, createProfile, createProfileFromLogin,
  lockToLogin, unlockProfile,
} = require('./helpers');

const A = { name: 'Owner A', passphrase: 'owner-pass-111' };
const B = { name: 'Owner B', passphrase: 'owner-pass-222' };

async function rawRows(page, ids) {
  return page.evaluate(async (rowIds) => {
    const read = async (store, id) => {
      const row = await Store.get(store, id);
      return row ? JSON.stringify(row) : null;
    };
    return {
      account: await read('accounts', rowIds.account),
      loan: await read('loans', rowIds.loan),
      document: await read('documents', rowIds.document),
      snapshot: await read('snapshots', rowIds.snapshot),
    };
  }, ids);
}

test('another profile cannot delete, approve or overwrite id-keyed records', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page, A);

  const owned = await page.evaluate(async () => {
    const account = await DataProvider.saveAccount({
      name: 'A Secret Account', type: 'bank', balance: 123456,
    });
    const loan = await DataProvider.saveLoan({
      name: 'A Secret Loan', principal: 500000, outstanding: 200000,
    });
    const document = await DataProvider.saveDocument({
      kind: 'manual', name: 'A Secret Document', status: 'draft',
    });
    const snapshot = await DataProvider.saveSnapshot({
      month: '2026-10', inputs: { income: 100000 },
    });
    return {
      ids: {
        account: account.id,
        loan: loan.id,
        document: document.id,
        snapshot: snapshot.id,
      },
      profileId: Auth.currentProfileId,
    };
  });
  const before = await rawRows(page, owned.ids);

  await lockToLogin(page);
  // The standard flow includes the mandatory recovery confirmation.
  await createProfileFromLogin(page, B);
  const otherProfileId = await page.evaluate(() => Auth.currentProfileId);
  expect(otherProfileId).not.toBe(owned.profileId);

  const nullAccountTxnId = await page.evaluate(async () => {
    const txn = await DataProvider.saveTransaction({
      type: 'expense', amount: 9, date: '2026-11-25',
      category: 'other', accountId: null
    });
    return txn.id;
  });

  const attempts = await page.evaluate(async (ids) => {
    const attempt = async (label, fn) => {
      try {
        await fn();
        return { label, threw: false, message: '' };
      } catch (e) {
        return { label, threw: true, message: e.message };
      }
    };
    return Promise.all([
      attempt('deleteAccount', () => DataProvider.deleteAccount(ids.account)),
      attempt('deleteLoan', () => DataProvider.deleteLoan(ids.loan)),
      attempt('approveDocument', () => DataProvider.approveDocument(ids.document)),
      attempt('deleteSnapshot', () => DataProvider.deleteSnapshot(ids.snapshot)),
      attempt('saveAccount', () => DataProvider.saveAccount({
        id: ids.account, name: 'B overwrote A', type: 'bank', balance: 1,
      })),
      // Deleting an id that is not present stays a no-op.
      attempt('deleteMissing', () => DataProvider.deleteAccount(null)),
    ]);
  }, owned.ids);

  for (const result of attempts.slice(0, 5)) {
    expect(result.threw, result.label + ' should reject another profile id').toBe(true);
    expect(result.message).toBe('Record does not belong to the current profile.');
  }
  expect(attempts[5].threw, 'missing id delete should remain a no-op').toBe(false);
  const nullTxnKept = await page.evaluate(async (id) => {
    const txns = await DataProvider.listTransactions();
    return txns.some((txn) => txn.id === id);
  }, nullAccountTxnId);
  expect(nullTxnKept, 'deleteAccount(null) must not cascade null-account transactions').toBe(true);
  expect(await rawRows(page, owned.ids)).toEqual(before);

  const bLists = await page.evaluate(async (ids) => Promise.all([
    DataProvider.listAccounts(), DataProvider.listLoans(),
    DataProvider.listDocuments(), DataProvider.listSnapshots(),
  ]).then(([accounts, loans, documents, snapshots]) => ({
    account: accounts.some((r) => r.id === ids.account),
    loan: loans.some((r) => r.id === ids.loan),
    document: documents.some((r) => r.id === ids.document),
    snapshot: snapshots.some((r) => r.id === ids.snapshot),
  })), owned.ids);
  expect(bLists).toEqual({ account: false, loan: false, document: false, snapshot: false });

  // Same-profile id reuse, approval and deletes must still work normally.
  const control = await page.evaluate(async () => {
    const first = await DataProvider.saveAccount({
      name: 'B Control', type: 'bank', balance: 500,
    });
    const updated = await DataProvider.saveAccount({
      id: first.id, name: 'B Control Updated', type: 'bank', balance: 750,
    });
    const document = await DataProvider.saveDocument({
      kind: 'manual', name: 'B Control Document', status: 'draft',
    });
    const approved = await DataProvider.approveDocument(document.id);
    const snapshot = await DataProvider.saveSnapshot({
      month: '2026-11', inputs: { income: 200000 },
    });
    await DataProvider.deleteSnapshot(snapshot.id);
    await DataProvider.deleteAccount(updated.id);
    const [accounts, snapshots] = await Promise.all([
      DataProvider.listAccounts(), DataProvider.listSnapshots(),
    ]);
    return {
      updatedName: updated.name,
      approvedStatus: approved.status,
      accountGone: !accounts.some((r) => r.name === 'B Control Updated'),
      snapshotGone: !snapshots.some((r) => r.id === snapshot.id),
    };
  });
  expect(control).toEqual({
    updatedName: 'B Control Updated',
    approvedStatus: 'approved',
    accountGone: true,
    snapshotGone: true,
  });
  expect(await rawRows(page, owned.ids)).toEqual(before);

  // Reopen A: the rows are still there, still decryptable and byte-identical.
  await lockToLogin(page);
  await unlockProfile(page, A);
  const restored = await page.evaluate(async (ids) => {
    const [accounts, loans, documents, snapshots] = await Promise.all([
      DataProvider.listAccounts(), DataProvider.listLoans(),
      DataProvider.listDocuments(), DataProvider.listSnapshots(),
    ]);
    return {
      account: (accounts.find((r) => r.id === ids.account) || {}).name,
      loan: (loans.find((r) => r.id === ids.loan) || {}).name,
      document: (documents.find((r) => r.id === ids.document) || {}).name,
      snapshot: (snapshots.find((r) => r.id === ids.snapshot) || {}).month,
    };
  }, owned.ids);
  expect(restored).toEqual({
    account: 'A Secret Account',
    loan: 'A Secret Loan',
    document: 'A Secret Document',
    snapshot: '2026-10',
  });
  expect(await rawRows(page, owned.ids)).toEqual(before);
  expect(errors).toEqual([]);
});
