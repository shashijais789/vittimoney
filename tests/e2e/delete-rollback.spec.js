// v72 delete-rollback path: a failed transaction delete must keep the record,
// restore the account balance and say so honestly. If the rollback itself fails,
// the message must not pretend the balance was restored. Failures are injected
// in-page at the provider boundary and reset in `finally`; all data stays local.

const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, createProfile, addAccount, addTransaction, stubExternal,
  answerConfirm,
} = require('./helpers');

const NOTE = 'Rollback probe';
const DATE = '2026-11-26';
const OPENING_BALANCE = '10000';
const EXPENSE = '1500';
const AFTER_EXPENSE = '8,500';
const OPENING_DISPLAY = '10,000';

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
});

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

function expectNoExternalRequests(requests, page) {
  const origin = new URL(page.url()).origin;
  const external = requests.filter((url) => (
    !url.startsWith(origin) && !/^(about:|blob:|data:)/.test(url)
  ));
  expect(external, 'no off-origin requests').toEqual([]);
}

async function deleteTransactionInUi(page, note) {
  const row = page.locator('.tx-row').filter({ hasText: note });
  await expect(row).toBeVisible();
  // v103: the destructive step asks inside the shared dialog, not a native one.
  await row.locator('[data-del-tx]').click();
  await answerConfirm(page);
}

// Stub exactly the provider calls the delete handler uses. Originals are kept
// on the isolated test page and put back by restoreProvider() in `finally`.
// The delete path saves the account twice: first for the balance reversal,
// then for the compensating restore. Only the second save may fail here so the
// test actually reaches the rollback-failure branch.
async function stubDeleteFailure(page, { failSave = false } = {}) {
  await page.evaluate((shouldFailSave) => {
    const provider = DataProvider._impl;
    const originalSave = provider.saveAccount;
    window.__vmDeleteRollbackOriginals = {
      deleteTransaction: provider.deleteTransaction,
      saveAccount: originalSave,
    };
    provider.deleteTransaction = function () {
      return Promise.reject(new Error('Simulated delete failure'));
    };
    if (shouldFailSave) {
      let saveCalls = 0;
      provider.saveAccount = function (...args) {
        saveCalls += 1;
        if (saveCalls === 2) return Promise.reject(new Error('Simulated rollback failure'));
        return originalSave.apply(this, args);
      };
    }
  }, failSave);
}

async function restoreProvider(page) {
  await page.evaluate(() => {
    const originals = window.__vmDeleteRollbackOriginals;
    if (!originals) return;
    DataProvider._impl.deleteTransaction = originals.deleteTransaction;
    DataProvider._impl.saveAccount = originals.saveAccount;
    delete window.__vmDeleteRollbackOriginals;
  });
}

test('a failed delete keeps the transaction and restores the balance', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'HDFC Savings', balance: OPENING_BALANCE });
  await addTransaction(page, { amount: EXPENSE, category: 'food', note: NOTE, date: DATE });
  await expect(page.locator('#accountsList')).toContainText(AFTER_EXPENSE);

  await stubDeleteFailure(page);
  try {
    await deleteTransactionInUi(page, NOTE);
    const errorSurface = page.locator('#txDeleteError');
    await expect(errorSurface).toContainText(/restor/i);
    await expect(errorSurface).toBeVisible();

    await expect(page.locator('#txList')).toContainText(NOTE);
    // The expense is still present, so the balance must stay at the
    // post-expense figure; the reversal was rolled back, not committed.
    await expect(page.locator('#accountsList')).toContainText(AFTER_EXPENSE);
    const text = (await errorSurface.innerText()).toLowerCase();
    expect(text).toMatch(/balance/);
    expect(text).toMatch(/restor/);
  } finally {
    await restoreProvider(page);
  }
  expect(errors).toEqual([]);
});

test('a rollback failure is explicit and never claims a clean undo', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'HDFC Savings', balance: OPENING_BALANCE });
  await addTransaction(page, { amount: EXPENSE, category: 'food', note: NOTE, date: DATE });

  await stubDeleteFailure(page, { failSave: true });
  try {
    await deleteTransactionInUi(page, NOTE);
    const errorSurface = page.locator('#txDeleteError');
    await expect(errorSurface).toContainText(/automatic/i);
    await expect(errorSurface).toBeVisible();

    const text = (await errorSurface.innerText()).toLowerCase();
    expect(text).toContain('balance');
    expect(text).toMatch(/could(?: not|n't)/);
    expect(text).toMatch(/restor/);
    expect(text).toMatch(/automatic/);
    // No false reassurance: neither a clean undo nor a restored balance.
    expect(text).not.toMatch(/balance\s+(?:has been|was)\s+restored/);
    expect(text).not.toMatch(/\bbalance\s+restored\b/);
    expect(text).not.toMatch(/\b(?:undone|undo complete|clean undo|successfully restored)\b/);
    await expect(page.locator('#txList')).toContainText(NOTE);
  } finally {
    await restoreProvider(page);
  }
  expect(errors).toEqual([]);
});

test('retry after a transient delete failure succeeds and clears the error', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'HDFC Savings', balance: OPENING_BALANCE });
  await addTransaction(page, { amount: EXPENSE, category: 'food', note: NOTE, date: DATE });

  await stubDeleteFailure(page);
  try {
    await deleteTransactionInUi(page, NOTE);
    await expect(page.locator('#txDeleteError')).toContainText(/restor/i);
    await expect(page.locator('#accountsList')).toContainText(AFTER_EXPENSE);
  } finally {
    await restoreProvider(page);
  }

  await deleteTransactionInUi(page, NOTE);
  await expect(page.locator('#txList')).not.toContainText(NOTE);
  await expect(page.locator('#accountsList')).toContainText(OPENING_DISPLAY);
  await expect(page.locator('#txDeleteError')).toBeEmpty();
  expect(errors).toEqual([]);
});

test('the delete error surface starts clear and stays clear on a normal delete', async ({ page }) => {
  const requests = watchRequests(page);
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const errorSurface = page.locator('#txDeleteError');
  await expect(errorSurface).toBeEmpty();
  await expect(errorSurface).toHaveAttribute('role', 'alert');

  await addAccount(page, { name: 'HDFC Savings', balance: OPENING_BALANCE });
  await addTransaction(page, { amount: EXPENSE, category: 'food', note: NOTE, date: DATE });
  await deleteTransactionInUi(page, NOTE);

  await expect(page.locator('#txList')).not.toContainText(NOTE);
  await expect(page.locator('#accountsList')).toContainText(OPENING_DISPLAY);
  await expect(errorSurface).toBeEmpty();
  expectNoExternalRequests(requests, page);
  expect(errors).toEqual([]);
});
