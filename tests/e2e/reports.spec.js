// Custom reports UI is built only from decrypted records on this device. These
// tests check honest empty states, local filtering, encrypted saved views,
// gated plaintext CSV, keyboard behaviour and accessibility.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const FIXED_NOW = new Date(2026, 5, 15, 12, 0, 0);
const REPORT_CONTROLS = [
  'reportFrom', 'reportTo', 'reportAccount', 'reportCategory', 'reportType',
  'reportGroup', 'reportApplyBtn', 'reportName', 'reportSaveBtn', 'reportExportBtn'
];

test.use({ bypassCSP: true });

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
});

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

function pad(part) { return String(part).padStart(2, '0'); }

function isoDaysFrom(base, days) {
  const date = new Date(base.getTime());
  date.setDate(date.getDate() + days);
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function isoDaysFromNow(days) { return isoDaysFrom(new Date(), days); }

function money(text) {
  return Number(String(text).replace(/[^0-9.-]/g, ''));
}

async function seedRecords(page, overrides = {}) {
  const values = {
    salaryDate: overrides.salaryDate || isoDaysFromNow(-5),
    foodDate: overrides.foodDate || isoDaysFromNow(-3),
    oldDate: overrides.oldDate || isoDaysFromNow(-80),
    note: overrides.note || 'Groceries'
  };
  await page.evaluate(async (data) => {
    const bank = await DataProvider.saveAccount({
      name: 'Savings bank', type: 'bank', balance: 100000
    });
    const cash = await DataProvider.saveAccount({
      name: 'Cash wallet', type: 'cash', balance: 10000
    });
    await Promise.all([
      DataProvider.saveTransaction({
        type: 'income', amount: 50000, category: 'salary', accountId: bank.id,
        date: data.salaryDate, note: 'Monthly salary'
      }),
      DataProvider.saveTransaction({
        type: 'expense', amount: 1200, category: 'food', accountId: cash.id,
        date: data.foodDate, note: data.note
      }),
      DataProvider.saveTransaction({
        type: 'expense', amount: 900, category: 'bills', accountId: bank.id,
        date: data.oldDate, note: 'Old utility bill'
      })
    ]);
  }, values);
}

// Install the listener before the click so a fast local refresh cannot be
// missed. refresh() always announces completion with vm:reports-refreshed.
async function refreshAfter(page, action) {
  const refreshed = page.evaluate(() => new Promise((resolve) =>
    document.addEventListener('vm:reports-refreshed', resolve, { once: true })));
  await action();
  await refreshed;
}

async function recordsJson(page) {
  return page.evaluate(async () => JSON.stringify({
    accounts: await DataProvider.listAccounts(),
    transactions: await DataProvider.listTransactions()
  }));
}

async function spyOnWrites(page) {
  await page.evaluate(() => {
    const names = Object.keys(DataProvider).filter((name) =>
      /^(save|delete|commit|rollback|approve|create|finish|unlock|import)/.test(name));
    window.__reportsWriteCalls = [];
    names.forEach((name) => {
      const original = DataProvider[name];
      if (typeof original !== 'function') return;
      DataProvider[name] = function (...args) {
        window.__reportsWriteCalls.push(name);
        return original.apply(this, args);
      };
    });
  });
}

// attachDiagnostics() auto-accepts dialogs for delete flows; these tests own
// their confirmations so cancel can be exercised explicitly.
function watchDialogs(page) {
  const messages = [];
  let accept = false;
  let notify = null;
  page.removeAllListeners('dialog');
  page.on('dialog', async (dialog) => {
    messages.push(dialog.message());
    if (notify) {
      const resolve = notify;
      notify = null;
      resolve();
    }
    if (accept) await dialog.accept();
    else await dialog.dismiss();
  });
  return {
    messages,
    acceptNext() { accept = true; },
    next() { return new Promise((resolve) => { notify = resolve; }); }
  };
}

function watchDownloads(page) {
  const downloads = [];
  page.on('download', (download) => downloads.push(download));
  return downloads;
}

test('empty report is honest and local-only', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.reload();

  await expect(page.locator('#reportPreview .empty-state')).toBeVisible();
  await expect(page.locator('#reportPreview .empty-state')).toHaveText(
    'No transactions match these filters.');
  await expect(page.locator('#reportStatus')).toContainText('0 matching transactions');
  await expect(page.locator('#reportStatus')).toContainText('local only');
  await expect(page.locator('#reportError')).toBeEmpty();
  await expect(page.locator('[data-report-row]')).toHaveCount(0);
  await expect(page.locator('#reportViews')).toContainText('No saved report views');
  await expect(page.locator('#dashRail a[href="#reportsSection"]')).toHaveText('Custom reports');
  await expect(page.locator('#reportsHint')).toContainText('decrypted transactions');
  await expect(page.locator('.report-disclosure')).toContainText('How are reports handled?');
  await expect(page.locator('.report-disclosure')).toContainText(
    'Nothing is uploaded and no analytics event is sent.');
  expect(errors).toEqual([]);

  await audit(page, 'empty custom reports');
});

test('seeded transactions show totals, groups, preview and local wording', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page);
  await page.reload();

  await expect(page.locator('[data-report-total="income"]')).toBeVisible();
  expect(money(await page.locator('[data-report-total="income"]').innerText())).toBe(50000);
  expect(money(await page.locator('[data-report-total="expense"]').innerText())).toBe(2100);
  expect(money(await page.locator('[data-report-total="net"]').innerText())).toBe(47900);
  await expect(page.locator('[data-report-total="count"]')).toContainText('3');

  await expect(page.locator('[data-report-group]')).toHaveCount(3);
  await expect(page.locator('[data-report-group]').first()).toContainText('Income');
  await expect(page.locator('[data-report-group]').first()).toContainText('₹');
  await expect(page.locator('[data-report-row]')).toHaveCount(3);
  await expect(page.locator('[data-report-row]').filter({ hasText: 'Monthly salary' }))
    .toHaveCount(1);
  await expect(page.locator('#reportStatus')).toContainText('3 matching transactions');
  await expect(page.locator('#reportStatus')).toContainText('local only');
  await expect(page.locator('#reportError')).toBeEmpty();
  await expect(page.locator('#reportPreview')).not.toContainText(/PAN|Aadhaar/);
  expect(await page.locator('#reportPreview').innerText()).not.toMatch(/NaN|Infinity/);
  expect(errors).toEqual([]);

  await audit(page, 'seeded custom reports');
});

test('filters narrow results and call no write method', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page, {
    salaryDate: isoDaysFromNow(-3), foodDate: isoDaysFromNow(-2)
  });
  await page.reload();

  await expect(page.locator('#reportStatus')).toContainText('3 matching transactions');
  const before = await recordsJson(page);
  await spyOnWrites(page);

  await refreshAfter(page, async () => {
    await page.fill('#reportFrom', isoDaysFromNow(-4));
    await page.click('#reportApplyBtn');
  });
  await expect(page.locator('#reportStatus')).toContainText('2 matching transactions');

  await refreshAfter(page, () =>
    page.selectOption('#reportAccount', { label: 'Cash wallet' }));
  await expect(page.locator('#reportStatus')).toContainText('1 matching transactions');

  await refreshAfter(page, () => page.selectOption('#reportType', 'expense'));
  await refreshAfter(page, () => page.selectOption('#reportCategory', 'food'));
  await expect(page.locator('[data-report-row]')).toHaveCount(1);
  await expect(page.locator('[data-report-row]')).toContainText('Groceries');
  await expect(page.locator('#reportError')).toBeEmpty();
  expect(await recordsJson(page), 'filters must not change saved records').toBe(before);
  expect(await page.evaluate(() => window.__reportsWriteCalls),
    'filtering must not call any write method').toEqual([]);
  expect(errors).toEqual([]);

  await audit(page, 'filtered custom reports');
});

test('saved view survives reload, loads and deletes with a controlled confirm', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page);
  await page.reload();

  const dialogs = watchDialogs(page);
  const before = await recordsJson(page);
  await page.selectOption('#reportCategory', 'food');
  await page.fill('#reportName', 'Food report');
  await page.click('#reportSaveBtn');
  await expect(page.locator('#reportStatus')).toHaveText(
    'Saved locally · encrypted on this device');
  await expect(page.locator('#reportViews')).toContainText('Food report');

  await page.reload();
  const view = page.locator('.report-view').filter({ hasText: 'Food report' });
  await expect(view).toHaveCount(1);
  await view.locator('.report-load').click();
  await expect(page.locator('#reportCategory')).toHaveValue('food');
  await expect(page.locator('[data-report-row]')).toHaveCount(1);
  await expect(page.locator('#reportStatus')).toContainText('local only');

  const cancelDialog = dialogs.next();
  await page.locator('.report-view').filter({ hasText: 'Food report' })
    .locator('.report-delete').click();
  await cancelDialog;
  expect(dialogs.messages[0]).toBe('Delete this saved report view?');
  await expect(page.locator('.report-view').filter({ hasText: 'Food report' })).toHaveCount(1);

  dialogs.acceptNext();
  const acceptDialog = dialogs.next();
  await page.locator('.report-view').filter({ hasText: 'Food report' })
    .locator('.report-delete').click();
  await acceptDialog;
  await expect(page.locator('.report-view').filter({ hasText: 'Food report' })).toHaveCount(0);
  await expect(page.locator('#reportError')).toBeEmpty();
  expect(dialogs.messages).toHaveLength(2);
  expect(await recordsJson(page), 'view writes must not change accounts or transactions')
    .toBe(before);
  expect(errors).toEqual([]);

  await audit(page, 'saved report views');
});

test('a stale refresh cannot overwrite a just-saved view', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page);
  await page.reload();

  await expect(page.locator('#reportStatus')).toContainText('3 matching transactions');
  await page.evaluate(() => {
    const original = window.DataProvider.listReports.bind(window.DataProvider);
    let held = false;
    window.__reportEvents = 0;
    document.addEventListener('vm:reports-refreshed', () => {
      window.__reportEvents += 1;
    });
    window.DataProvider.listReports = function () {
      if (held) return original();
      held = true;
      return new Promise((resolve) => {
        window.__releaseReportRead = async function () {
          const rows = await original();
          resolve(rows);
          window.__reportReadReleased = true;
        };
      });
    };
  });

  await page.click('#reportApplyBtn');
  await page.waitForFunction(() => typeof window.__releaseReportRead === 'function');

  await page.fill('#reportName', 'Race proof');
  await page.click('#reportSaveBtn');
  await expect(page.locator('#reportStatus')).toHaveText(
    'Saved locally · encrypted on this device');
  await expect(page.locator('#reportViews')).toContainText('Race proof');

  await page.evaluate(() => window.__releaseReportRead());
  await page.waitForFunction(() => window.__reportReadReleased === true);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));

  await expect(page.locator('#reportStatus')).toHaveText(
    'Saved locally · encrypted on this device');
  await expect(page.locator('#reportViews')).toContainText('Race proof');
  expect(await page.evaluate(() => window.__reportEvents),
    'a superseded refresh must not announce completion').toBe(0);
  expect(errors).toEqual([]);

  await audit(page, 'stale report refresh');
});

test('CSV escapes formula notes, uses a safe filename and confirms first', async ({ page }) => {
  await page.clock.install({ time: FIXED_NOW });
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page, {
    note: '=SUM(1+1)',
    salaryDate: isoDaysFrom(FIXED_NOW, -5),
    foodDate: isoDaysFrom(FIXED_NOW, -3),
    oldDate: isoDaysFrom(FIXED_NOW, -80)
  });
  await page.reload();

  const dialogs = watchDialogs(page);
  dialogs.acceptNext();
  const downloads = watchDownloads(page);
  await page.fill('#reportName', 'Secret View Name');
  const sawDialog = dialogs.next();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.click('#reportExportBtn'),
  ]);
  await sawDialog;

  expect(dialogs.messages[0]).toContain('plaintext');
  expect(dialogs.messages[0]).toContain('notes');
  expect(dialogs.messages[0]).toContain('never uploaded');
  expect(dialogs.messages[0]).toContain('Continue?');
  const filename = download.suggestedFilename();
  expect(filename, 'filename cannot contain the typed view name').not.toContain('Secret');
  expect(filename).toMatch(/^vittimoney-report-\d{4}-\d{2}-\d{2}\.csv$/);

  const csv = fs.readFileSync(await download.path(), 'utf8');
  expect(csv.charCodeAt(0), 'UTF-8 BOM keeps spreadsheet apps from mangling ₹').toBe(0xFEFF);
  const plain = csv.replace(/^\uFEFF/, '');
  const header = plain.split(/\r?\n/)[0];
  expect(header).toContain('"date","type","category","accountName","note","amount"');
  const dataLine = plain.split(/\r?\n/).find((line) => line.includes('SUM(1+1)'));
  expect(dataLine, 'formula note must be present').toBeTruthy();
  const fields = dataLine.split(',').map((field) => field.replace(/^"|"$/g, ''));
  expect(fields[4], 'formula notes must be neutralised before opening').toBe("'=SUM(1+1)");
  expect(downloads).toHaveLength(1);
  expect(errors).toEqual([]);

  await audit(page, 'escaped report CSV');
});

test('Enter applies filters without navigation and cancelling CSV downloads nothing', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page, {
    foodDate: isoDaysFromNow(-1), oldDate: isoDaysFromNow(-95)
  });
  await page.reload();

  const dialogs = watchDialogs(page);
  const downloads = watchDownloads(page);
  const url = page.url();
  const before = await recordsJson(page);

  await refreshAfter(page, async () => {
    await page.fill('#reportTo', isoDaysFromNow(-2));
    await page.press('#reportTo', 'Enter');
  });
  await expect(page.locator('#reportStatus')).toContainText('1 matching transactions');
  await refreshAfter(page, () => page.press('#reportName', 'Enter'));
  expect(page.url(), 'Enter must not submit or navigate').toBe(url);
  expect(await recordsJson(page), 'keyboard filtering must not change records').toBe(before);

  const sawDownload = page.waitForEvent('download', { timeout: 1500 })
    .then(() => true, () => false);
  const sawDialog = dialogs.next();
  await page.click('#reportExportBtn');
  await sawDialog;

  expect(await sawDownload, 'a cancelled CSV must never download').toBe(false);
  expect(downloads).toHaveLength(0);
  expect(dialogs.messages).toHaveLength(1);
  expect(dialogs.messages[0]).toContain('plaintext');
  await expect(page.locator('#reportError')).toBeEmpty();
  expect(errors).toEqual([]);

  await audit(page, 'keyboard report controls and cancelled export');
});

test('report controls stay within a 390px viewport', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page);
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });

  await expect(page.locator('[data-report-row]').first()).toBeVisible();
  await expect(page.locator('.report-table-wrap')).toHaveAttribute('role', 'region');
  await expect(page.locator('.report-table-wrap')).toHaveAttribute('tabindex', '0');
  for (const id of REPORT_CONTROLS) {
    const control = page.locator('#' + id);
    await control.scrollIntoViewIfNeeded();
    const box = await control.boundingBox();
    expect(box, id + ' must be on screen').not.toBeNull();
    expect(box.x, id + ' must not start off-screen').toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, id + ' must not overflow the viewport')
      .toBeLessThanOrEqual(391);
  }
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'page-level horizontal overflow at 390px').toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);

  await audit(page, 'custom reports at 390px');
});
