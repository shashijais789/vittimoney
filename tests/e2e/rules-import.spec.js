// Saved auto-categorisation rules in the statement-import review step.
// Rules are seeded through the encrypted DataProvider; the import engine only
// suggests categories in memory and must never write before an explicit Save.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, stubExternal, createProfile, addAccount,
} = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

test.use({ bypassCSP: true });

const BANK_A = [
  'Date,Description,Debit,Credit,Balance',
  '2026-11-01,Opening balance,,,100000',
  '2026-11-02,Zephyr ledger entry,250,,99750',
  '2026-11-03,Quartz inbound credit,,50000,149750',
].join('\n');

const BANK_B = [
  'Date,Description,Debit,Credit,Balance',
  '2026-11-01,Opening balance,,,100000',
  '2026-11-02,Zephyr ledger again,320,,99680',
].join('\n');

const REGEX_BANK = [
  'Date,Description,Debit,Credit,Balance',
  '2026-11-01,Opening balance,,,100000',
  '2026-11-02,A+B (Pune) [2026] ledger,250,,99750',
  '2026-11-03,AAAB Pune 2026 ledger,300,,99450',
].join('\n');

const DISABLED_BANK = [
  'Date,Description,Debit,Credit,Balance',
  '2026-11-01,Opening balance,,,100000',
  '2026-11-02,Disabled ledger item,250,,99750',
].join('\n');

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
});

async function audit(page, label, selector) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async (sel) => window.axe.run(
    sel ? document.querySelector(sel) : document,
    { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } }
  ), selector || null);
  const summary = results.violations.map((v) => (
    v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 3).map((n) => (
      n.target.join(' ') + ' — ' + String(n.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

// attachDiagnostics() accepts dialogs automatically; these tests own any
// confirmation so an unexpected dialog is visible in the assertions below.
function watchDialogs(page) {
  const messages = [];
  page.removeAllListeners('dialog');
  page.on('dialog', async (dialog) => {
    messages.push(dialog.message());
    await dialog.accept();
  });
  return messages;
}

async function seedRules(page, seeds) {
  return page.evaluate(async (list) => {
    const saved = [];
    for (const seed of list) saved.push(await DataProvider.saveCategoryRule(seed));
    return saved.map((rule) => ({ id: rule.id, pattern: rule.pattern, category: rule.category }));
  }, seeds);
}

async function openImport(page) {
  await page.click('#importTxBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
}

async function upload(page, name, contents) {
  await page.setInputFiles('#statementFile', {
    name, mimeType: 'text/csv', buffer: Buffer.from(contents),
  });
}

function categoryAt(page, index) {
  return page.locator('.import-row-category[data-row="' + index + '"]');
}

async function spyWrites(page) {
  await page.evaluate(() => {
    const names = ['saveTransaction', 'saveAccount', 'commitImportBatch', 'rollbackImportBatch'];
    window.__rulesWriteCalls = [];
    names.forEach((name) => {
      const original = DataProvider[name];
      if (typeof original !== 'function') return;
      DataProvider[name] = function (...args) {
        window.__rulesWriteCalls.push(name);
        return original.apply(this, args);
      };
    });
    window.__rulesAnalytics = [];
    if (window.Analytics && typeof window.Analytics.capture === 'function') {
      const capture = window.Analytics.capture;
      window.Analytics.capture = function (...args) {
        window.__rulesAnalytics.push(JSON.stringify(args));
        return capture.apply(this, args);
      };
    }
  });
}

test.describe('rules in statement import', () => {
  test('a saved rule categorises a bank CSV row in the review select', async ({ page }) => {
    const errors = attachDiagnostics(page);
    const dialogs = watchDialogs(page);
    await createProfile(page, { name: 'Rules Apply', passphrase: 'rules-apply-pass' });
    await addAccount(page, { name: 'Rules Apply Account', balance: '100000' });
    await seedRules(page, [
      { pattern: 'Zephyr ledger', category: 'shopping', type: 'expense', enabled: true, priority: 3 },
      { pattern: 'Quartz inbound', category: 'salary', type: 'income', enabled: true, priority: 3 },
    ]);

    await openImport(page);
    await upload(page, 'rules-apply.csv', BANK_A);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    // Parsing alone must never apply a rule.
    await expect(categoryAt(page, 0)).toHaveValue('other');
    await expect(categoryAt(page, 1)).toHaveValue('other');

    await page.click('#applyRulesBtn');
    await expect(page.locator('#importStatusMsg'))
      .toContainText('Applied 2 rule suggestion(s). Review before saving.');
    await expect(categoryAt(page, 0)).toHaveValue('shopping');
    await expect(categoryAt(page, 1)).toHaveValue('salary');
    await expect(page.locator('#undoRulesBtn')).toBeVisible();
    await audit(page, 'import review table with applied rules', '#importPreview');

    expect(dialogs).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('rule suggestions write nothing until Save', async ({ page }) => {
    const errors = attachDiagnostics(page);
    const dialogs = watchDialogs(page);
    await createProfile(page, { name: 'Rules No Write', passphrase: 'rules-nowrite-pass' });
    await addAccount(page, { name: 'Rules No Write Account', balance: '100000' });
    await seedRules(page, [
      { pattern: 'Zephyr ledger', category: 'shopping', type: 'expense', enabled: true, priority: 2 },
    ]);
    await spyWrites(page);

    await openImport(page);
    await upload(page, 'rules-nowrite.csv', BANK_A);
    await page.click('#applyRulesBtn');
    await expect(categoryAt(page, 0)).toHaveValue('shopping');
    expect(await page.evaluate(() => window.__rulesWriteCalls)).toEqual([]);

    const before = await page.evaluate(async () => ({
      transactions: (await DataProvider.listTransactions()).length,
      balance: (await DataProvider.listAccounts())[0].balance,
    }));
    expect(before.transactions).toBe(0);
    expect(before.balance).toBe(100000);
    const analytics = await page.evaluate(() => window.__rulesAnalytics || []);
    expect(JSON.stringify(analytics)).not.toContain('Zephyr ledger');

    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 2 transaction(s)');
    expect(await page.evaluate(() => window.__rulesWriteCalls)).toContain('commitImportBatch');
    const after = await page.evaluate(async () => ({
      transactions: (await DataProvider.listTransactions()).length,
      balance: (await DataProvider.listAccounts())[0].balance,
    }));
    expect(after.transactions).toBe(before.transactions + 2);
    expect(after.balance).toBe(before.balance);

    expect(dialogs).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('undo restores suggested categories without clobbering a manual edit', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await createProfile(page, { name: 'Rules Undo', passphrase: 'rules-undo-pass' });
    await addAccount(page, { name: 'Rules Undo Account', balance: '100000' });
    await seedRules(page, [
      { pattern: 'Zephyr ledger', category: 'shopping', type: 'expense', enabled: true, priority: 3 },
      { pattern: 'Quartz inbound', category: 'salary', type: 'income', enabled: true, priority: 3 },
    ]);

    await openImport(page);
    await upload(page, 'rules-undo.csv', BANK_A);
    await page.click('#applyRulesBtn');
    await expect(categoryAt(page, 0)).toHaveValue('shopping');
    await expect(categoryAt(page, 1)).toHaveValue('salary');

    await categoryAt(page, 1).selectOption('transport');
    await expect(categoryAt(page, 1)).toHaveValue('transport');
    await page.click('#undoRulesBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Rule suggestions undone.');
    await expect(categoryAt(page, 0)).toHaveValue('other');
    await expect(categoryAt(page, 1)).toHaveValue('transport');
    await expect(page.locator('#undoRulesBtn')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('income-only, expense-only and disabled rules are respected', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await createProfile(page, { name: 'Rules Direction', passphrase: 'rules-direction-pass' });
    await addAccount(page, { name: 'Rules Direction Account', balance: '100000' });
    await seedRules(page, [
      { pattern: 'Zephyr ledger', category: 'shopping', type: 'expense', enabled: true, priority: 4 },
      { pattern: 'Zephyr ledger', category: 'health', type: 'income', enabled: true, priority: 5 },
      { pattern: 'Quartz inbound', category: 'salary', type: 'income', enabled: true, priority: 4 },
      { pattern: 'Quartz inbound', category: 'bills', type: 'expense', enabled: true, priority: 5 },
      { pattern: 'Disabled ledger', category: 'transport', type: 'any', enabled: false, priority: 9 },
    ]);

    await openImport(page);
    await upload(page, 'rules-direction.csv', BANK_A);
    await page.click('#applyRulesBtn');
    await expect(page.locator('#importStatusMsg'))
      .toContainText('Applied 2 rule suggestion(s). Review before saving.');
    await expect(categoryAt(page, 0)).toHaveValue('shopping');
    await expect(categoryAt(page, 1)).toHaveValue('salary');

    // A disabled rule must not suggest anything, even when it matches a note.
    await upload(page, 'rules-disabled.csv', DISABLED_BANK);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('#undoRulesBtn')).toBeHidden();
    await page.click('#applyRulesBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('No rows matched your saved rules.');
    await expect(categoryAt(page, 0)).toHaveValue('other');
    await expect(page.locator('#undoRulesBtn')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('regex metacharacters in a rule pattern match literally', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await createProfile(page, { name: 'Rules Literal', passphrase: 'rules-literal-pass' });
    await addAccount(page, { name: 'Rules Literal Account', balance: '100000' });
    await seedRules(page, [
      { pattern: 'A+B (Pune) [2026]', category: 'shopping', type: 'expense', enabled: true, priority: 6 },
    ]);

    await openImport(page);
    await upload(page, 'rules-literal.csv', REGEX_BANK);
    await page.click('#applyRulesBtn');
    await expect(page.locator('#importStatusMsg'))
      .toContainText('Applied 1 rule suggestion(s). Review before saving.');
    await expect(categoryAt(page, 0)).toHaveValue('shopping');
    await expect(categoryAt(page, 1)).toHaveValue('other');
    expect(errors).toEqual([]);
  });

  test('a new file or a cancelled modal clears prior undo state', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await createProfile(page, { name: 'Rules Reset', passphrase: 'rules-reset-pass' });
    await addAccount(page, { name: 'Rules Reset Account', balance: '100000' });
    await seedRules(page, [
      { pattern: 'Zephyr ledger', category: 'shopping', type: 'expense', enabled: true, priority: 2 },
    ]);

    await openImport(page);
    await upload(page, 'rules-reset-first.csv', BANK_A);
    await page.click('#applyRulesBtn');
    await expect(categoryAt(page, 0)).toHaveValue('shopping');
    await expect(page.locator('#undoRulesBtn')).toBeVisible();

    await upload(page, 'rules-reset-second.csv', BANK_B);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('#undoRulesBtn')).toBeHidden();
    await expect(categoryAt(page, 0)).toHaveValue('other');

    await page.click('#applyRulesBtn');
    await expect(categoryAt(page, 0)).toHaveValue('shopping');
    await expect(page.locator('#undoRulesBtn')).toBeVisible();

    await page.click('#cancelImportBtn');
    await expect(page.locator('.vm-modal-dialog')).toBeHidden();
    await openImport(page);
    await expect(page.locator('#undoRulesBtn')).toBeHidden();
    await expect(page.locator('#applyRulesBtn')).toBeDisabled();
    expect(errors).toEqual([]);
  });

  test('saved import persists the reviewed rule categories', async ({ page }) => {
    const errors = attachDiagnostics(page);
    const dialogs = watchDialogs(page);
    await createProfile(page, { name: 'Rules Persist', passphrase: 'rules-persist-pass' });
    await addAccount(page, { name: 'Rules Persist Account', balance: '100000' });
    await seedRules(page, [
      { pattern: 'Zephyr ledger', category: 'shopping', type: 'expense', enabled: true, priority: 3 },
      { pattern: 'Quartz inbound', category: 'salary', type: 'income', enabled: true, priority: 3 },
    ]);

    await openImport(page);
    await upload(page, 'rules-persist.csv', BANK_A);
    await page.click('#applyRulesBtn');
    await expect(categoryAt(page, 0)).toHaveValue('shopping');
    await expect(categoryAt(page, 1)).toHaveValue('salary');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 2 transaction(s)');
    await page.click('#cancelImportBtn');

    await expect(page.locator('#txList')).toContainText('Shopping');
    await expect(page.locator('#txList')).toContainText('Salary');
    const persisted = await page.evaluate(async () => (await DataProvider.listTransactions())
      .map((txn) => ({ note: txn.note, category: txn.category, type: txn.type })));
    expect(persisted).toHaveLength(2);
    expect(persisted).toEqual(expect.arrayContaining([
      { note: 'Zephyr ledger entry', category: 'shopping', type: 'expense' },
      { note: 'Quartz inbound credit', category: 'salary', type: 'income' },
    ]));

    expect(dialogs).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('closing-balance choice survives rule apply and undo', async ({ page }) => {
    const errors = attachDiagnostics(page);
    const dialogs = watchDialogs(page);
    await createProfile(page, { name: 'Rules Balance', passphrase: 'rules-balance-pass' });
    await addAccount(page, { name: 'Rules Balance Account', balance: '100000' });
    await seedRules(page, [
      { pattern: 'Zephyr ledger', category: 'shopping', type: 'expense', enabled: true, priority: 2 },
    ]);

    await openImport(page);
    await upload(page, 'rules-balance.csv', BANK_A);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await page.check('#importUpdateBalance');
    await expect(page.locator('#importUpdateBalance')).toBeChecked();

    await page.click('#applyRulesBtn');
    await expect(categoryAt(page, 0)).toHaveValue('shopping');
    await expect(page.locator('#importUpdateBalance')).toBeChecked();

    await page.click('#undoRulesBtn');
    await expect(categoryAt(page, 0)).toHaveValue('other');
    await expect(page.locator('#importUpdateBalance')).toBeChecked();

    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 2 transaction(s)');
    const saved = await page.evaluate(async () => ({
      balance: (await DataProvider.listAccounts())[0].balance,
      transactions: (await DataProvider.listTransactions()).length,
    }));
    expect(saved).toEqual({ balance: 149750, transactions: 2 });
    await page.click('#cancelImportBtn');
    await expect(page.locator('#accountsList')).toContainText('1,49,750.00');

    expect(dialogs).toEqual([]);
    expect(errors).toEqual([]);
  });
});
