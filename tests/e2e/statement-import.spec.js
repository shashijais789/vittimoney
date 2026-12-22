// Optional per-section statement import: strict layouts, editable review,
// duplicates, batch audit/undo, redaction and text PDFs. Files are generated
// in memory; no real account or browser profile data is used.

const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, createProfile, addAccount,
} = require('./helpers');

const BANK_CSV = [
  'Date,Description,Debit,Credit,Balance',
  '2026-11-01,Opening balance,,,100000',
  '2026-11-02,Coffee shop,250,,99750',
  '2026-11-03,Salary credit,,50000,149750',
  '2026-11-04,ATM withdrawal,1000,,148750',
].join('\n');

const ACCOUNT_CSV = [
  'ACCOUNT STATEMENT · HDFC Bank · Account XXXX1234 · Period 2026-11',
  'Date,Description,Debit,Credit,Balance',
  '2026-11-02,Coffee shop,250,,99750',
].join('\n');

const DMY_CSV = [
  'Date,Description,Debit,Credit,Balance',
  '03/04/2026,Coffee shop,250,,4750',
].join('\n');

const LOAN_CSV = [
  'Date,Principal,Interest,Outstanding,Rate,Months Remaining,EMI',
  '2026-09-01,12000,22000,2980000,8.5,240,34000',
  '2026-10-01,12500,21500,2967500,8.5,239,34000',
].join('\n');

const PPF_CSV = [
  'Financial Year,Opening Balance,Contribution,Interest,Closing Balance',
  '2024-25,90000,50000,7000,147000',
  '2025-26,147000,50000,8000,205000',
].join('\n');

const EPF_CSV = [
  'Financial Year,Employee Share,Employer Share,Interest,Closing Balance',
  '2025-26,120000,90000,15000,225000',
].join('\n');

const SENSITIVE_CSV = [
  'Date,Description,Debit,Credit,Balance',
  '2026-11-02,Payment to account 987654321012,250,,99750',
].join('\n');

const SUFFIX_CSV = [
  'Date,Description,Amount,Balance',
  '2026-11-01,Opening balance,,100000',
  '2026-11-02,Refund credit,"1,234.56 CR",101234.56',
  '2026-11-03,Coffee shop,250 DR,100984.56',
].join('\n');

const OVERLAP_CSV = BANK_CSV + '\n2026-11-05,Extra purchase,300,,145450';

const MIXED_CSV = [
  'Date,Description,Debit,Credit,Balance',
  '2026-11-01,Opening balance,,,100000',
  '2026-11-02,Coffee shop,250,,99750',
  '2026-11-03,Bad amount,abc,,99750',
  '2026-11-04,Salary credit,,50000,149750',
].join('\n');

const NO_ID_CSV_A = [
  'ACCOUNT STATEMENT · HDFC Bank · Period 2026-11',
  'Date,Description,Debit,Credit,Balance',
  '2026-11-02,Coffee shop,250,,99750',
].join('\n');

const NO_ID_CSV_B = [
  'ACCOUNT STATEMENT · HDFC Bank · Period 2026-12',
  'Date,Description,Debit,Credit,Balance',
  '2026-12-02,Tea shop,100,,99850',
].join('\n');

function escapeHtml(value) {
  return String(value).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

async function makePdf(page, lines) {
  const pdfPage = await page.context().newPage();
  const body = lines.length
    ? lines.map((line) => `<div>${escapeHtml(line)}</div>`).join('')
    : '<div></div>';
  await pdfPage.setContent(`<html><body style="font:12px Arial">${body}</body></html>`);
  const buffer = await pdfPage.pdf({ format: 'A4' });
  await pdfPage.close();
  return buffer;
}

async function upload(page, name, contents, type = 'text/csv') {
  await page.setInputFiles('#statementFile', {
    name, mimeType: type, buffer: Buffer.from(contents),
  });
}

async function openImport(page) {
  await page.click('#importTxBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
}

test.describe('statement import', () => {
  test.beforeEach(async ({ page }) => {
    await createProfile(page);
  });

  test('bank CSV creates transactions and updates the account balance', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'Import Account', balance: '100000' });

    await openImport(page);
    await upload(page, 'bank.csv', BANK_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('#importPreview')).toContainText('Coffee shop');
    await expect(page.locator('#importUpdateBalance')).toBeVisible();
    await page.check('#importUpdateBalance');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');
    await page.click('#cancelImportBtn');

    await expect(page.locator('#txList')).toContainText('Coffee shop');
    await expect(page.locator('#txCount')).toHaveText('Showing 3 of 3 transactions');
    await expect(page.locator('#accountsList')).toContainText('1,48,750');
    expect(errors).toEqual([]);
  });

  test('an HDFC-style export with dd/mm/yy dates imports without choosing a date format', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'HDFC Savings', balance: '100000' });
    const csv = [
      'HDFC BANK Ltd.,,,,,,',
      'Statement of account,,,,,,',
      'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
      '********,********,********,********,********,********,********',
      '02/11/26,UPI-SWIGGY-SWIGGY@ICICI-6345,0000634512345678,02/11/26,250.00,,"99,750.00"',
      '15/11/26,NEFT CR-ACME CORP SALARY NOV,N319262345678,15/11/26,,"50,000.00","1,49,750.00"'
    ].join('\n');
    await openImport(page);
    await upload(page, 'Acct_Statement_XX1234.csv', csv);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('.import-row-type[data-row="1"]')).toHaveValue('income');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 2 transaction(s)');
    const dates = await page.evaluate(async () => (await DataProvider.listTransactions()).map((t) => t.date).sort());
    expect(dates).toEqual(['2026-11-02', '2026-11-15']);
    expect(errors).toEqual([]);
  });

  test('bank CSV applies CR/DR suffixes after amount separators', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'Suffix Account', balance: '100000' });

    await openImport(page);
    await upload(page, 'suffix.csv', SUFFIX_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('.import-row-type[data-row="0"]')).toHaveValue('income');
    await expect(page.locator('.import-row-amount[data-row="0"]')).toHaveValue('1234.56');
    await expect(page.locator('.import-row-type[data-row="1"]')).toHaveValue('expense');
    await expect(page.locator('.import-row-amount[data-row="1"]')).toHaveValue('250');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 2 transaction(s)');
    await page.click('#cancelImportBtn');

    const rows = await page.evaluate(() => DataProvider.listTransactions()
      .then((all) => all.map((t) => ({ note: t.note, type: t.type, amount: t.amount }))));
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(expect.arrayContaining([
      { note: 'Refund credit', type: 'income', amount: 1234.56 },
      { note: 'Coffee shop', type: 'expense', amount: 250 },
    ]));
    expect(errors).toEqual([]);
  });

  test('home loan and PPF/EPF CSV summaries land in the right section', async ({ page }) => {
    const errors = attachDiagnostics(page);

    await page.click('#importLoansBtn');
    await upload(page, 'loan.csv', LOAN_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed home-loan-csv');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported loan summary');
    await page.click('#cancelImportBtn');
    await expect(page.locator('#loanList')).toContainText('Imported Home Loan');
    await expect(page.locator('#loanTotalOutstanding')).toContainText('29,67,500');

    await page.click('#importHoldingsBtn');
    await upload(page, 'ppf.csv', PPF_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed ppf-csv');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported holding summary');
    await page.click('#cancelImportBtn');
    await expect(page.locator('#holdingList')).toContainText('PPF (imported)');
    await expect(page.locator('#holdingCount')).toHaveText('1 holding');

    await page.click('#importHoldingsBtn');
    await upload(page, 'epf.csv', EPF_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed epf-csv');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported holding summary');
    await page.click('#cancelImportBtn');
    await expect(page.locator('#holdingCount')).toHaveText('2 holdings');
    expect(errors).toEqual([]);
  });

  test('an unknown layout can be read by matching its columns', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'Mapped Account', balance: '5000' });
    await openImport(page);
    await upload(page, 'export.csv', 'My export,,,\nWhen,What,Money out,Money in\n13/11/2026,Swiggy order,349,\n14/11/2026,Refund Myntra,,999\n');
    await expect(page.locator('#importMapping')).toBeVisible();
    await expect(page.locator('#mapHeaderRow')).toHaveValue('1');
    await page.click('#mapApplyBtn');
    await expect(page.locator('#importMappingError')).toContainText('Choose the Date and Description columns.');
    await page.selectOption('#mapDate', '0');
    await page.selectOption('#mapDesc', '1');
    await page.selectOption('#mapDebit', '2');
    await page.selectOption('#mapCredit', '3');
    await page.click('#mapApplyBtn');
    await expect(page.locator('#importMapping')).toBeHidden();
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('#importWarnings')).toContainText('Review required');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 2 transaction(s)');
    expect(errors).toEqual([]);
  });

  test('unknown layout is rejected before anything is saved', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'Reject Account', balance: '5000' });

    await openImport(page);
    await upload(page, 'random.csv', 'foo,bar,baz\n1,2,3\n');
    await expect(page.locator('#importStatusMsg')).toContainText('This layout was not recognised');
    await expect(page.locator('#importMapping')).toBeVisible();
    await expect(page.locator('#importPreview')).toContainText('No parsed data yet');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Nothing to import.');
    await page.click('#cancelImportBtn');

    await expect(page.locator('#txList')).toContainText('No transactions yet.');
    await expect(page.locator('#accountsList')).toContainText('5,000');
    expect(errors).toEqual([]);
  });

  test('ambiguous dates are rejected with zero writes', async ({ page }) => {
    await addAccount(page, { name: 'Date Account', balance: '5000' });
    const ambiguous = 'Date,Description,Debit,Credit,Balance\n03/04/2026,Coffee,250,,4750\n';
    await openImport(page);
    await upload(page, 'ambiguous.csv', ambiguous);
    await expect(page.locator('#importStatusMsg')).toContainText('Ambiguous date 03/04/2026');
    await page.click('#cancelImportBtn');
    await expect(page.locator('#txList')).toContainText('No transactions yet.');
  });

  test('text-based PDF statement is extracted and imported', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'PDF Account', balance: '100000' });
    const pdf = await makePdf(page, BANK_CSV.split('\n'));

    await openImport(page);
    await upload(page, 'bank-statement.pdf', pdf, 'application/pdf');
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv', { timeout: 30_000 });
    await expect(page.locator('#importPreview')).toContainText('Coffee shop');
    await page.check('#importUpdateBalance');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');
    await page.click('#cancelImportBtn');

    await expect(page.locator('#txList')).toContainText('Coffee shop');
    await expect(page.locator('#accountsList')).toContainText('1,48,750');
    expect(errors).toEqual([]);
  });

  test('image-only PDF is rejected with a clear message', async ({ page }) => {
    const errors = attachDiagnostics(page);
    const pdf = await makePdf(page, []);

    await openImport(page);
    await upload(page, 'scanned.pdf', pdf, 'application/pdf');
    await expect(page.locator('#importStatusMsg')).toContainText('scanned/image-only PDF', { timeout: 30_000 });
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Nothing to import.');
    expect(errors).toEqual([]);
  });

  test('re-uploading the same file is flagged and duplicates default off', async ({ page }) => {
    await addAccount(page, { name: 'Duplicate Account', balance: '100000' });
    await openImport(page);
    await upload(page, 'bank.csv', BANK_CSV);
    await page.check('#importUpdateBalance');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');
    await page.click('#cancelImportBtn');

    await openImport(page);
    await upload(page, 'renamed-copy.csv', BANK_CSV);
    await expect(page.locator('#importDuplicateWarning')).toBeVisible();
    await expect(page.locator('#importDuplicateWarning')).toContainText('already imported');
    await expect(page.locator('#saveImportBtn')).toHaveText('Save 0 reviewed rows');
    await expect(page.locator('.import-row-include:checked')).toHaveCount(0);
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Nothing to import.');
    await page.click('#cancelImportBtn');
    await expect(page.locator('#txCount')).toHaveText('Showing 3 of 3 transactions');
  });

  test('overlapping rows in another file are flagged duplicate and unchecked', async ({ page }) => {
    await addAccount(page, { name: 'Overlap Account', balance: '100000' });
    await openImport(page);
    await upload(page, 'first.csv', BANK_CSV);
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');
    await page.click('#cancelImportBtn');

    await openImport(page);
    await upload(page, 'second.csv', OVERLAP_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('#importDuplicateWarning')).toBeVisible();
    await expect(page.locator('#importDuplicateWarning')).toContainText('Some rows match records already');
    const atm = page.locator('.import-row[data-row="2"]'); // ₹1,000 ATM row
    await expect(atm.locator('.row-status')).toHaveText('Duplicate');
    await expect(atm.locator('.import-row-include')).not.toBeChecked();
    await expect(page.locator('#saveImportBtn')).toHaveText('Save 1 reviewed row');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 1 transaction(s)');
    await page.click('#cancelImportBtn');
    await expect(page.locator('#txCount')).toHaveText('Showing 4 of 4 transactions');
  });

  test('editable rows apply type, amount, account and category changes', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'Primary Account', balance: '100000' });
    await addAccount(page, { name: 'Second Account', type: 'cash', balance: '20000' });

    await openImport(page);
    await upload(page, 'edit.csv', BANK_CSV);
    await page.selectOption('.import-row-type[data-row="0"]', 'income');
    await page.fill('.import-row-amount[data-row="0"]', '400');
    await page.selectOption('.import-row-account[data-row="0"]', { label: 'Second Account' });
    await page.selectOption('.import-row-category[data-row="0"]', 'bills');
    await expect(page.locator('.import-row-account[data-row="0"]')).toHaveValue(/.+/);
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');
    await page.click('#cancelImportBtn');

    const edited = await page.evaluate(async () => {
      const [accounts, transactions] = await Promise.all([
        DataProvider.listAccounts(), DataProvider.listTransactions(),
      ]);
      const second = accounts.find((a) => a.name === 'Second Account');
      const coffee = transactions.find((t) => t.note === 'Coffee shop');
      return { second, coffee };
    });
    expect(edited.coffee).toMatchObject({
      type: 'income', amount: 400, accountId: edited.second.id, category: 'bills',
    });
    // Statement rows never call adjustBalance; only the opt-in closing-balance
    // update (covered separately) may change an account balance.
    await expect(page.locator('.account-row').filter({ hasText: 'Second Account' }))
      .toContainText('20,000');
    const coffee = page.locator('.tx-row').filter({ hasText: 'Coffee shop' });
    await expect(coffee).toContainText('Bills & utilities');
    expect(errors).toEqual([]);
  });

  test('undo restores records and balances, and marks the batch rolled back', async ({ page }) => {
    await addAccount(page, { name: 'Undo Account', balance: '100000' });
    await openImport(page);
    await upload(page, 'undo.csv', BANK_CSV);
    await page.check('#importUpdateBalance');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');
    await expect(page.locator('#undoImportBtn')).toBeVisible();
    await page.click('#undoImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Undo Bank account · 3 reviewed rows · 2026-11');
    await expect(page.locator('#undoImportBtn')).toHaveText('Confirm undo');
    await page.click('#undoImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Undid last import. Restored 4 records.');
    await page.click('#cancelImportBtn');

    await expect(page.locator('#txList')).toContainText('No transactions yet.');
    await expect(page.locator('#accountsList')).toContainText('1,00,000');
    const statuses = await page.evaluate(() => window.DataProvider.listImportBatches().then((b) => b.map((x) => x.status)));
    expect(statuses).toEqual(['rolled-back']);
  });

  test('rollback is blocked if an imported record was edited', async ({ page }) => {
    await addAccount(page, { name: 'Edited Account', balance: '100000' });
    await openImport(page);
    await upload(page, 'edited.csv', BANK_CSV);
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');
    await page.click('#cancelImportBtn');

    const coffee = page.locator('.tx-row').filter({ hasText: 'Coffee shop' });
    await coffee.getByRole('button', { name: /Edit transaction/ }).click();
    await page.fill('#txAmount', '999');
    await page.click('#saveTxBtn');

    await openImport(page);
    await expect(page.locator('#undoImportBtn')).toBeVisible();
    await page.click('#undoImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Click Confirm undo again');
    await page.click('#undoImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('edited since it was saved');
  });

  test('redacted rows and hashes are stored, never the file name or raw identifiers', async ({ page }) => {
    await addAccount(page, { name: 'Privacy Account', balance: '100000' });
    await openImport(page);
    await upload(page, 'sensitive.csv', SENSITIVE_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('#importPreview')).not.toContainText('987654321012');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 1 transaction(s)');
    await page.click('#cancelImportBtn');

    // Plaintext export is no longer a UI option; check the data layer directly.
    const json = await page.evaluate(() => DataProvider.exportAll());
    expect(json).not.toContain('sensitive.csv');
    expect(json).not.toContain('987654321012');
    expect(json).toContain('"kind": "statement-import"');
    expect(json).toMatch(/"fileHash": "[a-f0-9]{64}"/);
  });

  test('skipped rows are reported prominently and never written', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'Mixed Account', balance: '100000' });
    await openImport(page);
    await upload(page, 'mixed.csv', MIXED_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('#importWarnings')).toBeVisible();
    await expect(page.locator('#importWarnings')).toContainText('1 row could not be parsed and was skipped');
    await expect(page.locator('#importPreview')).toContainText('Coffee shop');
    await expect(page.locator('#importPreview')).not.toContainText('Bad amount');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 2 transaction(s)');
    await page.click('#cancelImportBtn');
    await expect(page.locator('#txCount')).toHaveText('Showing 2 of 2 transactions');
    await expect(page.locator('#txList')).not.toContainText('Bad amount');
    const audit = await page.evaluate(() => DataProvider.listImportBatches()
      .then((all) => all.find((batch) => batch.status === 'approved')));
    expect(audit.parseErrors).toBe(1);
    expect(errors).toEqual([]);
  });

  test('import analytics stay metadata-only when local insights are enabled', async ({ page }) => {
    await page.evaluate(() => window.Analytics.setLocalConsent(true));
    await addAccount(page, { name: 'Analytics Account', balance: '100000' });
    await openImport(page);
    await upload(page, 'analytics.csv', BANK_CSV);
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');

    await page.click('#cancelImportBtn');
    await page.click('#importHoldingsBtn');
    await upload(page, 'ppf.csv', PPF_CSV);
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported holding summary');
    await page.click('#cancelImportBtn');

    await expect.poll(async () => page.evaluate(() => (
      window.Analytics.listEvents().then((events) => events.filter((e) => e.type === 'import_event').length)
    ))).toBeGreaterThan(3);
    const events = await page.evaluate(() => window.Analytics.listEvents()
      .then((all) => all.filter((e) => e.type === 'import_event').map((e) => e.payload)));
    for (const payload of events) {
      expect(Object.keys(payload).sort()).toEqual(['parseStatus', 'periodMonth', 'rowCountBand', 'sourceKind']);
      expect(payload.periodMonth).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
      expect(JSON.stringify(payload)).not.toMatch(/Coffee|bank\.csv|98765|250/);
    }
    expect(events.map((e) => e.periodMonth)).toContain('2026-03');
  });

  test('accounts section imports only the account, not statement transactions', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await page.click('#importAccountsBtn');
    await expect(page.locator('.vm-modal-dialog')).toBeVisible();
    await upload(page, 'account.csv', ACCOUNT_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('#importAccountName')).toHaveValue('HDFC Bank ••1234');
    await expect(page.locator('#importPreview')).not.toContainText('Coffee shop');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 1 account from the statement.');
    await page.click('#cancelImportBtn');

    await expect(page.locator('#accountsList')).toContainText('HDFC Bank ••1234');
    await expect(page.locator('#accountsList')).toContainText('99,750');
    await expect(page.locator('#txCount')).toHaveText('No transactions yet.');
    expect(errors).toEqual([]);
  });

  test('two same-bank statements without a masked ID create two accounts', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await page.click('#importAccountsBtn');
    await upload(page, 'account-a.csv', NO_ID_CSV_A);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 1 account from the statement.');
    await page.click('#cancelImportBtn');

    await page.click('#importAccountsBtn');
    await upload(page, 'account-b.csv', NO_ID_CSV_B);
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 1 account from the statement.');
    await page.click('#cancelImportBtn');

    const accounts = await page.evaluate(() => DataProvider.listAccounts()
      .then((all) => all.map((a) => ({ name: a.name, statementKey: a.statementKey }))));
    expect(accounts.filter((a) => a.name === 'HDFC Bank (imported)')).toHaveLength(2);
    expect(new Set(accounts.map((a) => a.statementKey)).size).toBe(2);
    expect(errors).toEqual([]);
  });

  test('declared date format resolves ambiguous dates', async ({ page }) => {
    await addAccount(page, { name: 'Locale Account', balance: '5000' });
    await openImport(page);
    await page.selectOption('#statementLocale', 'DMY');
    await upload(page, 'dmy.csv', DMY_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('.import-row-date[data-row="0"]')).toHaveValue('2026-04-03');
    await page.click('#saveImportBtn');
    await page.click('#cancelImportBtn');

    const dates = await page.evaluate(() => DataProvider.listTransactions().then((rows) => rows.map((r) => r.date)));
    expect(dates).toEqual(['2026-04-03']);
  });

  test('balance opt-in uses the selected account and editable closing balance', async ({ page }) => {
    await addAccount(page, { name: 'Primary Account', balance: '100000' });
    await addAccount(page, { name: 'Second Account', type: 'cash', balance: '20000' });
    await openImport(page);
    await upload(page, 'balance.csv', BANK_CSV);
    await page.selectOption('#importBalanceAccount', { label: 'Second Account' });
    await page.fill('#importClosingBalance', '123456.78');
    await page.check('#importUpdateBalance');
    await page.click('#saveImportBtn');
    await page.click('#cancelImportBtn');

    await expect(page.locator('.account-row').filter({ hasText: 'Second Account' }))
      .toContainText('1,23,456.78');
    await expect(page.locator('.account-row').filter({ hasText: 'Primary Account' }))
      .toContainText('1,00,000');
  });

  test('detected type is authoritative and mismatched sections are rejected', async ({ page }) => {
    await addAccount(page, { name: 'Type Account', balance: '100000' });
    await openImport(page);
    await upload(page, 'bank.csv', BANK_CSV);
    await expect(page.locator('#statementType')).toBeDisabled();
    await expect(page.locator('#statementType')).toHaveValue('bank-csv');
    await page.click('#cancelImportBtn');

    await page.click('#importLoansBtn');
    await upload(page, 'bank-in-loans.csv', BANK_CSV);
    await expect(page.locator('#importStatusMsg')).toContainText('Use the Loans Import button');
    await expect(page.locator('#statementType')).not.toBeDisabled();
    await expect(page.locator('#importPreview')).toContainText('No parsed data yet');
  });

  test('rejected files leave no state that can be re-parsed', async ({ page }) => {
    await openImport(page);
    await upload(page, 'random.csv', 'foo,bar,baz\n1,2,3\n');
    await expect(page.locator('#importStatusMsg')).toHaveAttribute('role', 'alert');
    await expect(page.locator('#statementFile')).toHaveValue('');
    await expect(page.locator('#statementType')).not.toBeDisabled();
    await page.selectOption('#statementType', 'credit-card-csv');
    await expect(page.locator('#importPreview')).toContainText('No parsed data yet');
    await expect(page.locator('#importStatusMsg')).toContainText('This layout was not recognised');
  });

  test('undo is not offered for imports from a previous page session', async ({ page }) => {
    await addAccount(page, { name: 'Session Account', balance: '100000' });
    await openImport(page);
    await upload(page, 'session.csv', BANK_CSV);
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');
    await page.click('#cancelImportBtn');

    await page.reload();
    await expect(page.locator('#welcomeTitle')).toBeVisible();
    await openImport(page);
    await expect(page.locator('#undoImportBtn')).toBeHidden();
  });

  test('mobile preview stacks into cards without horizontal scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await addAccount(page, { name: 'Mobile Account', balance: '100000' });
    await openImport(page);
    await upload(page, 'mobile.csv', BANK_CSV);
    await expect(page.locator('.import-row').first()).toBeVisible();

    const metrics = await page.evaluate(() => {
      const wrap = document.querySelector('#importPreview .import-preview-wrap');
      return {
        doc: document.documentElement.scrollWidth,
        inner: window.innerWidth,
        wrapScroll: wrap.scrollWidth,
        wrapClient: wrap.clientWidth,
      };
    });
    expect(metrics.doc).toBeLessThanOrEqual(metrics.inner + 1);
    expect(metrics.wrapScroll).toBeLessThanOrEqual(metrics.wrapClient + 1);
  });
});
