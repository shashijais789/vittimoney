// Optional per-section statement import: CSV layouts, text PDFs, and strict
// rejection of unknown/scanned formats. All files are generated in-memory.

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

const LOAN_CSV = [
  'Date,Principal,Interest,Outstanding,Rate',
  '2026-09-01,12000,22000,2980000,8.5',
  '2026-10-01,12500,21500,2967500,8.5',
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

test.describe('statement import', () => {
  test.beforeEach(async ({ page }) => {
    await createProfile(page);
  });

  test('bank CSV creates transactions and updates the account balance', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'Import Account', balance: '100000' });

    await page.click('#importTxBtn');
    await expect(page.locator('.vm-modal-dialog')).toBeVisible();
    await page.setInputFiles('#statementFile', {
      name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(BANK_CSV),
    });
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await expect(page.locator('#importPreview')).toContainText('Coffee shop');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');
    await page.click('#cancelImportBtn');

    await expect(page.locator('#txList')).toContainText('Coffee shop');
    await expect(page.locator('#accountsList')).toContainText('1,48,750.00');
    expect(errors).toEqual([]);
  });

  test('home loan and PPF/EPF CSV summaries land in the right section', async ({ page }) => {
    const errors = attachDiagnostics(page);

    await page.click('#importLoansBtn');
    await page.setInputFiles('#statementFile', {
      name: 'loan.csv', mimeType: 'text/csv', buffer: Buffer.from(LOAN_CSV),
    });
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed home-loan-csv');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported loan summary');
    await page.click('#cancelImportBtn');
    await expect(page.locator('#loanList')).toContainText('Imported Home Loan');

    await page.click('#importHoldingsBtn');
    await page.setInputFiles('#statementFile', {
      name: 'ppf.csv', mimeType: 'text/csv', buffer: Buffer.from(PPF_CSV),
    });
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed ppf-csv');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported holding summary');
    await page.click('#cancelImportBtn');
    await expect(page.locator('#holdingList')).toContainText('PPF (imported)');
    await expect(page.locator('#holdingCount')).toHaveText('1 holding');

    await page.click('#importHoldingsBtn');
    await page.setInputFiles('#statementFile', {
      name: 'epf.csv', mimeType: 'text/csv', buffer: Buffer.from(EPF_CSV),
    });
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed epf-csv');
    await page.click('#saveImportBtn');
    await page.click('#cancelImportBtn');
    await expect(page.locator('#holdingCount')).toHaveText('2 holdings');
    expect(errors).toEqual([]);
  });

  test('unknown layout is rejected before anything is saved', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'Reject Account', balance: '5000' });

    await page.click('#importTxBtn');
    await page.setInputFiles('#statementFile', {
      name: 'random.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('foo,bar,baz\n1,2,3\n'),
    });
    await expect(page.locator('#importStatusMsg')).toContainText('Unrecognized statement layout');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Nothing to import.');
    await page.click('#cancelImportBtn');

    await expect(page.locator('#txList')).toContainText('No transactions yet.');
    await expect(page.locator('#accountsList')).toContainText('5,000.00');
    expect(errors).toEqual([]);
  });

  test('text-based PDF statement is extracted and imported', async ({ page }) => {
    const errors = attachDiagnostics(page);
    await addAccount(page, { name: 'PDF Account', balance: '100000' });
    const pdf = await makePdf(page, BANK_CSV.split('\n'));

    await page.click('#importTxBtn');
    await page.setInputFiles('#statementFile', {
      name: 'bank-statement.pdf', mimeType: 'application/pdf', buffer: pdf,
    });
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv', { timeout: 30_000 });
    await expect(page.locator('#importPreview')).toContainText('Coffee shop');
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Imported 3 transaction(s)');
    await page.click('#cancelImportBtn');

    await expect(page.locator('#txList')).toContainText('Coffee shop');
    await expect(page.locator('#accountsList')).toContainText('1,48,750.00');
    expect(errors).toEqual([]);
  });

  test('image-only PDF is rejected with a clear message', async ({ page }) => {
    const errors = attachDiagnostics(page);
    const pdf = await makePdf(page, []);

    await page.click('#importTxBtn');
    await page.setInputFiles('#statementFile', {
      name: 'scanned.pdf', mimeType: 'application/pdf', buffer: pdf,
    });
    await expect(page.locator('#importStatusMsg')).toContainText('scanned/image-only PDF', { timeout: 30_000 });
    await page.click('#saveImportBtn');
    await expect(page.locator('#importStatusMsg')).toContainText('Nothing to import.');
    expect(errors).toEqual([]);
  });
});
