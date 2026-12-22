// Data check (v62) is an on-device review of encrypted records. These tests
// seed records through DataProvider, fix the UI date, and verify that the card
// stays read-only, local, extract-safe, accessible and honest when empty.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const UNAVAILABLE = 'Data check is unavailable right now.';
const UNAVAILABLE_STATUS = 'Unavailable · local only';
const LOADING = 'Checking your records on this device…';
const SAFE_HREFS = ['#transactionsSection', '#dataSection', '#overviewSection'];
const SECRET_NOTE = 'DATA-CHECK-TOPSECRET-vitti-62-note';
const SECRET_ACCOUNT = 'Hush Hush Data Account 62';
const SECRET_FILENAME = 'secret-statement-62.csv';
const WEIRD_CATEGORY = '∂-weird-data-category-62';
const RAW_ID = 'RAW-ID-datacheck-62-proof';
const SECRET_AMOUNT = '77123.45';
const SECRET_DATE = '2027-01-05';

// The clock is fixed mid-month so month-boundary logic cannot flake.
const REAL_NOW = new Date();
const FIXED_NOW = new Date(Date.UTC(
  REAL_NOW.getUTCFullYear(), REAL_NOW.getUTCMonth(), 15, 12, 0, 0));

function isoOnMonthDay(offset, day) {
  const date = new Date(Date.UTC(
    FIXED_NOW.getUTCFullYear(), FIXED_NOW.getUTCMonth() + offset, day, 12, 0, 0));
  return date.toISOString().slice(0, 10);
}

function month(offset) { return isoOnMonthDay(offset, 1).slice(0, 7); }

const VALID_DATES = [isoOnMonthDay(-3, 10), isoOnMonthDay(-2, 10), isoOnMonthDay(-1, 10)];
const SNAPSHOT_MONTHS = [month(-3), month(-2), month(-1)];

test.use({ bypassCSP: true });

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
});

async function readyPage(page) {
  await page.clock.install({ time: FIXED_NOW });
  await createProfile(page);
}

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

function expectNoExternalRequests(requests) {
  const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;
  const external = requests.filter((url) => !local.test(url));
  expect(external, 'no off-origin requests').toEqual([]);
}

async function seedRecords(page) {
  return page.evaluate(async (args) => {
    const account = await DataProvider.saveAccount({
      name: args.accountName, type: 'bank', balance: '100000'
    });
    const ids = [account.id];
    const rows = [
      {
        accountId: account.id, date: args.dates[0], type: 'income',
        amount: 50000, category: 'salary', note: 'Recorded salary'
      },
      {
        id: args.rawId, accountId: account.id, date: args.dates[1], type: 'expense',
        amount: 1200, category: args.category, note: args.note
      },
      {
        accountId: account.id, date: args.dates[2], type: 'expense',
        amount: 999, category: 'food', note: 'Recorded spending'
      },
      // Clearly invalid essentials: an unparseable date and a zero amount.
      {
        accountId: account.id, date: 'not-a-date', type: 'expense',
        amount: 250, category: 'food', note: 'Invalid date'
      },
      {
        accountId: account.id, date: '', type: 'expense',
        amount: 0, category: 'food', note: 'Invalid amount'
      },
      // Points at an account that does not exist in this profile.
      {
        accountId: 'orphan-account-62', date: args.dates[0], type: 'expense',
        amount: 350, category: 'food', note: 'Orphan row'
      },
      // Distinct secret date/amount prove neither raw value reaches the card.
      {
        id: args.rawId + '-second', accountId: account.id, date: args.secretDate,
        type: 'expense', amount: Number(args.secretAmount), category: 'food',
        note: 'Distinctive amount row'
      }
    ];
    for (const row of rows) {
      const saved = await DataProvider.saveTransaction(row);
      ids.push(saved.id);
    }
    const batch = await DataProvider.saveImportBatch({
      batchId: 'failed-batch-62', status: 'failed', fileName: args.fileName,
      sourceKind: 'bank-csv', targets: [], error: 'Local parse failed'
    });
    ids.push(batch.id);
    for (const snapshotMonth of args.snapshotMonths) {
      for (let index = 0; index < 2; index += 1) {
        const snapshot = await DataProvider.saveNetWorthSnapshot({
          month: snapshotMonth,
          assets: 100000 + index * 100,
          liabilities: 20000,
          netWorth: 80000 + index * 100,
          updatedAt: snapshotMonth + '-15T12:00:00.000Z'
        });
        ids.push(snapshot.id);
      }
    }
    return ids;
  }, {
    dates: VALID_DATES,
    snapshotMonths: SNAPSHOT_MONTHS,
    accountName: SECRET_ACCOUNT,
    note: SECRET_NOTE,
    category: WEIRD_CATEGORY,
    rawId: RAW_ID,
    fileName: SECRET_FILENAME,
    secretDate: SECRET_DATE,
    secretAmount: SECRET_AMOUNT
  });
}

async function expectedSnapshot(page) {
  return page.evaluate(async () => {
    const [accounts, transactions, importBatches, netWorthHistory] = await Promise.all([
      DataProvider.listAccounts(), DataProvider.listTransactions(),
      DataProvider.listImportBatches(), DataProvider.listNetWorthHistory()
    ]);
    const now = new Date();
    const pad = (value) => String(value).padStart(2, '0');
    const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    return window.VMDataCheck.build({
      accounts, transactions, importBatches, netWorthHistory
    }, { today });
  });
}

async function expectedChecked(page) {
  return page.evaluate(async () => {
    const lists = await Promise.all([
      DataProvider.listAccounts(), DataProvider.listTransactions(),
      DataProvider.listImportBatches(), DataProvider.listNetWorthHistory()
    ]);
    return lists.reduce((sum, list) => sum + list.length, 0);
  });
}

async function waitRendered(page) {
  await expect(page.locator('#dataCheckStatus')).not.toHaveText(LOADING);
}

async function instrument(page) {
  await page.evaluate(() => {
    window.__dcWrites = [];
    window.__dcNetwork = [];
    Object.keys(DataProvider).filter((name) =>
      /^(save|delete|commit|rollback|approve|create|finish|unlock|import)/.test(name)
    ).forEach((name) => {
      const original = DataProvider[name];
      if (typeof original !== 'function') return;
      DataProvider[name] = function (...args) {
        window.__dcWrites.push(name);
        return original.apply(this, args);
      };
    });
    const originalFetch = window.fetch;
    window.fetch = function (...args) {
      window.__dcNetwork.push(String(args[0]));
      return originalFetch.apply(this, args);
    };
    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (...args) {
      window.__dcNetwork.push(String(args[1]));
      return originalOpen.apply(this, args);
    };
  });
}

async function assertReadOnly(page) {
  expect(await page.evaluate(() => window.__dcWrites), 'DataProvider writes').toEqual([]);
  expect(await page.evaluate(() => window.__dcNetwork), 'fetch/XHR calls').toEqual([]);
}

async function refreshVia(page, eventName, onWindow = false) {
  await page.evaluate(({ name, onWindow: useWindow }) => new Promise((resolve) => {
    document.addEventListener('vm:data-check-refreshed', resolve, { once: true });
    (useWindow ? window : document).dispatchEvent(new Event(name));
  }), { name: eventName, onWindow });
}

async function auditDataCheck(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run({
    include: [['#dataCheckSection'], ['.data-health-card']]
  }, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
  }));
  const summary = results.violations.map((violation) => (
    violation.id + ' (' + violation.impact + '): ' + violation.nodes.slice(0, 3).map((node) => (
      node.target.join(' ') + ' — ' + String(node.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

function expectNoLeakage(html, ids) {
  expect(html).not.toContain(SECRET_NOTE);
  expect(html).not.toContain(SECRET_ACCOUNT);
  expect(html).not.toContain(SECRET_FILENAME);
  expect(html).not.toContain(WEIRD_CATEGORY);
  expect(html).not.toContain(RAW_ID);
  expect(html).not.toContain('orphan-account-62');
  expect(html).not.toContain(SECRET_DATE);
  expect(html).not.toContain(SECRET_AMOUNT);
  expect(html).not.toContain('not-a-date');
  ids.forEach((id) => expect(html).not.toContain(id));
}

test('renders exact findings, safe links and no private record details', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await readyPage(page);
  const ids = await seedRecords(page);
  await page.reload();
  await waitRendered(page);

  const card = page.locator('.data-health-card');
  const built = await expectedSnapshot(page);
  expect(built.findings.map((finding) => [
    finding.key, finding.reason, finding.count, finding.target
  ])).toEqual([
    ['invalid-transactions', 'Transactions with missing or invalid fields', 2, 'transactions'],
    ['orphan-accounts', 'Transactions pointing to a missing account', 1, 'transactions'],
    ['failed-imports', 'Imports that did not complete', 1, 'data']
  ]);
  expect(built.checked).toBe(await expectedChecked(page));
  expect(built.truncated).toBe(false);
  const shown = built.findings.slice(0, 5);
  expect(await page.locator('#dataHealthSection .section-label')).toHaveText('Data health');
  expect(await page.locator('#dataHealthSection .dash-card-sub')).toContainText('Record review and backup readiness');
  expect(await page.locator('#dataCheckTitle')).toHaveText('Data check');
  await expect(page.locator('#dataCheckStatus')).toHaveText(built.message);
  await expect(page.locator('#dataCheckError')).toHaveText('');
  await expect(page.locator('#dataCheckNote')).toContainText('Checked ' + built.checked + ' records.');
  await expect(page.locator('#dataCheckFindings > li.empty-state')).toHaveCount(0);
  await expect(page.locator('#dataCheckFindings > li.data-check-finding')).toHaveCount(shown.length);

  expect(await page.locator('#dataCheckFindings .data-check-reason').allTextContents())
    .toEqual(shown.map((finding) => finding.reason));
  expect(await page.locator('#dataCheckFindings .data-check-count').allTextContents())
    .toEqual(shown.map((finding) => (
      finding.count + (Number(finding.count) === 1 ? ' record' : ' records'))));
  const labels = await page.locator('#dataCheckFindings > li.data-check-finding')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('aria-label')));
  shown.forEach((finding, index) => {
    expect(labels[index]).toContain(finding.reason);
    expect(labels[index]).toContain(String(finding.count));
  });

  const hrefs = await card.locator('a').evaluateAll(
    (links) => links.map((link) => link.getAttribute('href')));
  hrefs.forEach((href) => expect(SAFE_HREFS).toContain(href));
  const html = await card.evaluate((element) => element.outerHTML);
  expectNoLeakage(html, ids);

  const disclosure = page.locator('.data-check-disclosure');
  await expect(disclosure).toContainText('Why am I seeing this?');
  await expect(disclosure).toContainText('only on this device');
  await expect(disclosure).toContainText('encrypted records');
  await expect(disclosure).toContainText('review prompts');
  await expect(disclosure).toContainText('Nothing is uploaded');
  await expect(disclosure).toContainText('No notes, account names, raw ids, filenames or categories');

  await instrument(page);
  await refreshVia(page, 'vm:transactions-changed');
  await assertReadOnly(page);
  await auditDataCheck(page, 'rendered data check');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('a fresh profile shows the engine message and no fabricated findings', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await readyPage(page);
  await waitRendered(page);

  const built = await expectedSnapshot(page);
  expect(built.findings.map((finding) => [
    finding.key, finding.reason, finding.count, finding.target
  ])).toEqual([
    ['thin-snapshots', 'Net-worth history still building (fewer than two complete months; fills in on its own)', 0, 'overview']
  ]);
  expect(built.checked).toBe(await expectedChecked(page));
  await expect(page.locator('#dataCheckStatus')).toHaveText(built.message);
  await expect(page.locator('#dataCheckFindings > li.data-check-finding'))
    .toHaveCount(Math.min(built.findings.length, 5));
  await expect(page.locator('#dataCheckNote')).toContainText(
    'Checked ' + built.checked + (built.checked === 1 ? ' record.' : ' records.')
  );
  await expect(page.locator('#dataCheckError')).toHaveText('');

  await instrument(page);
  for (const name of ['vm:transactions-changed', 'vm:accounts-changed', 'vm:imports-changed']) {
    await refreshVia(page, name);
  }
  await refreshVia(page, 'vitti-currency-change', true);
  await assertReadOnly(page);
  await auditDataCheck(page, 'fresh-profile data check');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('ignores unsafe targets, escapes values and caps the list at five', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await readyPage(page);
  await seedRecords(page);
  await page.reload();
  await waitRendered(page);
  const built = await expectedSnapshot(page);
  const reason = built.findings[0].reason;
  const card = page.locator('.data-health-card');

  await page.evaluate((safeReason) => {
    window.__dcOriginalEngine = window.VMDataCheck;
    const hostileTargets = [
      'transactions', 'data', 'overview',
      'javascript:alert(1)', 'https://evil.example/x'
    ];
    window.VMDataCheck = {
      build: () => ({
        checked: 99,
        truncated: true,
        message: 'Local review complete',
        findings: hostileTargets.concat(['//evil.example/x', '/dashboard/index.html', ''])
          .map((target, index) => ({
            key: 'invalid-transactions', reason: safeReason, count: index + 1, target
          }))
      })
    };
  }, reason);
  await instrument(page);
  await refreshVia(page, 'vm:transactions-changed');

  await expect(page.locator('#dataCheckFindings > li.data-check-finding')).toHaveCount(5);
  await expect(page.locator('#dataCheckNote')).toContainText('Showing first 5');
  await expect(page.locator('#dataCheckNote')).toContainText('Checked 99 records.');
  expect(await card.locator('a').evaluateAll((links) => links.map((link) => link.getAttribute('href'))))
    .toEqual(['#transactionsSection', '#dataSection', '#overviewSection']);

  await page.evaluate((safeReason) => {
    window.VMDataCheck = {
      build: () => ({
        checked: 1,
        truncated: false,
        message: 'Local review complete',
        findings: [{
          key: 'invalid-transactions', reason: '<b>' + safeReason + '</b>',
          count: 1, target: 'javascript:alert(1)'
        }]
      })
    };
  }, reason);
  await refreshVia(page, 'vitti-currency-change', true);
  await expect(page.locator('#dataCheckFindings > li.data-check-finding')).toHaveCount(1);
  expect(await page.locator('#dataCheckFindings').innerText()).toContain('<b>' + reason + '</b>');
  expect(await page.locator('#dataCheckFindings b').count()).toBe(0);
  expect(await card.locator('a').count()).toBe(0);
  await expect(page.locator('#dataCheckNote')).not.toContainText('Showing first 5');

  await page.evaluate(() => { window.VMDataCheck = window.__dcOriginalEngine; });
  await refreshVia(page, 'vm:transactions-changed');
  await expect(page.locator('#dataCheckFindings > li.data-check-finding'))
    .toHaveCount(Math.min(built.findings.length, 5));
  await assertReadOnly(page);
  await auditDataCheck(page, 'data check with hostile findings');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('a newer refresh wins over a stale one without writes or network', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await readyPage(page);
  await seedRecords(page);
  await page.reload();
  await waitRendered(page);

  await page.evaluate(() => {
    const originalEngine = window.VMDataCheck;
    const originalBuild = originalEngine.build;
    const originalListAccounts = DataProvider.listAccounts;
    window.__dcBuilds = 0;
    window.__dcHold = false;
    window.__dcRelease = null;
    DataProvider.listAccounts = function (...args) {
      if (!window.__dcHold) return originalListAccounts.apply(this, args);
      window.__dcHold = false;
      return new Promise((resolve) => {
        window.__dcRelease = () => resolve(originalListAccounts.apply(this, args));
      });
    };
    window.VMDataCheck = {
      build: function (input, options) {
        window.__dcBuilds += 1;
        return Object.assign({}, originalBuild(input, options), {
          message: 'Render ' + window.__dcBuilds
        });
      }
    };
  });
  await instrument(page);

  await page.evaluate(() => new Promise((resolve) => {
    document.addEventListener('vm:data-check-refreshed', resolve, { once: true });
    window.__dcHold = true;
    document.dispatchEvent(new Event('vm:transactions-changed'));
  }));
  await page.waitForFunction(() => typeof window.__dcRelease === 'function');
  await refreshVia(page, 'vm:accounts-changed');
  await expect(page.locator('#dataCheckStatus')).toHaveText('Render 2');

  await page.evaluate(() => window.__dcRelease());
  await page.waitForTimeout(50);
  await expect(page.locator('#dataCheckStatus')).toHaveText('Render 2');
  expect(await page.evaluate(() => window.__dcBuilds)).toBe(2);

  await refreshVia(page, 'vitti-currency-change', true);
  await expect(page.locator('#dataCheckStatus')).toHaveText('Render 3');
  await assertReadOnly(page);
  await auditDataCheck(page, 'stale data-check refresh');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('fails soft on dependency errors and recovers on the next refresh', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await readyPage(page);
  await seedRecords(page);
  await page.reload();
  await waitRendered(page);
  const built = await expectedSnapshot(page);
  await instrument(page);

  await page.evaluate(() => {
    window.__dcOriginalEngine = window.VMDataCheck;
    window.VMDataCheck = { build: () => { throw new Error('engine failure'); } };
  });
  await refreshVia(page, 'vm:transactions-changed');
  await expect(page.locator('#dataCheckError')).toHaveText(UNAVAILABLE);
  await expect(page.locator('#dataCheckStatus')).toHaveText(UNAVAILABLE_STATUS);
  await expect(page.locator('#dataCheckFindings > li')).toHaveCount(0);
  await expect(page.locator('#dataCheckNote')).toHaveText('');

  await page.evaluate(() => { window.VMDataCheck = window.__dcOriginalEngine; });
  await refreshVia(page, 'vitti-currency-change', true);
  await expect(page.locator('#dataCheckError')).toHaveText('');
  await expect(page.locator('#dataCheckFindings > li.data-check-finding'))
    .toHaveCount(Math.min(built.findings.length, 5));

  await page.evaluate(() => {
    window.__dcOriginalProvider = window.DataProvider;
    window.DataProvider = Object.assign({}, window.DataProvider, {
      listTransactions: () => Promise.reject(new Error('read failure'))
    });
  });
  await refreshVia(page, 'vm:imports-changed');
  await expect(page.locator('#dataCheckError')).toHaveText(UNAVAILABLE);
  await expect(page.locator('#dataCheckStatus')).toHaveText(UNAVAILABLE_STATUS);

  await page.evaluate(() => { window.DataProvider = window.__dcOriginalProvider; });
  await refreshVia(page, 'vm:accounts-changed');
  await expect(page.locator('#dataCheckError')).toHaveText('');
  await expect(page.locator('#dataCheckFindings > li.data-check-finding'))
    .toHaveCount(Math.min(built.findings.length, 5));

  await assertReadOnly(page);
  await auditDataCheck(page, 'fail-soft data check');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('fits a 390px viewport without horizontal overflow', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await readyPage(page);
  await seedRecords(page);
  await page.reload();
  await waitRendered(page);

  const fit = await page.evaluate(() => {
    const card = document.querySelector('.data-health-card');
    const box = card.getBoundingClientRect();
    return {
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      cardRight: box.right,
      cardScrollWidth: card.scrollWidth,
      cardClientWidth: card.clientWidth
    };
  });
  expect(fit.documentWidth).toBeLessThanOrEqual(fit.viewportWidth + 1);
  expect(fit.cardRight).toBeLessThanOrEqual(fit.viewportWidth + 1);
  expect(fit.cardScrollWidth).toBeLessThanOrEqual(fit.cardClientWidth + 1);

  await auditDataCheck(page, 'data check at 390px');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});
