// Cash-flow health (v61) is built only from the encrypted transactions already
// on this device. These tests seed records through DataProvider, fix the UI
// date, and check that the card stays read-only, local, extract-safe,
// accessible and honest about incomplete history.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const UNAVAILABLE = 'Cash-flow health is unavailable right now.';
const SAFE_HREFS = ['#budgetSection', '#transactionsSection'];
const SECRET_NOTE = 'CASHFLOW-TOPSECRET-vitti-61-napkin-note';
const SECRET_ACCOUNT = 'Hush Hush Cashflow Account 8842';
const WEIRD_CATEGORY = '∂-weird-cashflow-category-7781';
const RAW_ID = 'RAW-ID-cashflow-7f31-proof';
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Real current date helpers decide the fixture, but the clock installed in the
// page is fixed at mid-month on the 15th so month boundaries cannot flake.
const REAL_NOW = new Date();
const FIXED_NOW = new Date(Date.UTC(
  REAL_NOW.getUTCFullYear(), REAL_NOW.getUTCMonth(), 15, 12, 0, 0));
const UI_TODAY = FIXED_NOW.toISOString().slice(0, 10);
const COMPLETE_OFFSETS = [-3, -2, -1];

function pad(value) { return String(value).padStart(2, '0'); }

function isoOnMonthDay(offset, day) {
  const date = new Date(Date.UTC(
    FIXED_NOW.getUTCFullYear(), FIXED_NOW.getUTCMonth() + offset, day, 12, 0, 0));
  return date.toISOString().slice(0, 10);
}

function monthLabel(offset) {
  const date = new Date(Date.UTC(
    FIXED_NOW.getUTCFullYear(), FIXED_NOW.getUTCMonth() + offset, 15, 12, 0, 0));
  return MONTH_NAMES[date.getUTCMonth()] + ' ' + date.getUTCFullYear();
}

const COMPLETE_LABELS = COMPLETE_OFFSETS.map(monthLabel);
const COMPLETE_DATES = COMPLETE_OFFSETS.map((offset) => isoOnMonthDay(offset, 10));
const CURRENT_DATE = isoOnMonthDay(0, 10);

function inr(value) {
  const number = Number(value);
  const safe = Number.isFinite(number) ? Math.abs(number) : 0;
  // Same rule as VittiCurrency: whole rupees drop ".00".
  const digits = Math.round(safe * 100) % 100 === 0 ? 0 : 2;
  return (number < 0 ? '−' : '') + '₹' + new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  }).format(safe);
}

function percentText(value) {
  if (value === null || value === undefined || value === '') return '—';
  const number = Number(value);
  return Number.isFinite(number) ? String(number) + '%' : '—';
}

test.use({ bypassCSP: true });

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
});

async function readyPage(page, errors, requests) {
  await page.clock.install({ time: FIXED_NOW });
  await createProfile(page);
  return { errors, requests };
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

async function auditCashflowHealth(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run({
    include: [['#cashflowHealthSection'], ['#cashflowHealthSection + .dash-card']]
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

// Three complete months of identical income/expenses, plus one deliberately
// large current-month row that must never be presented as a complete month.
async function seedRecords(page) {
  return page.evaluate(async ({ dates, currentDate, accountName, note, category, rawId }) => {
    const account = await DataProvider.saveAccount({
      name: accountName, type: 'bank', balance: '100000'
    });
    const ids = [account.id];
    for (let index = 0; index < dates.length; index += 1) {
      const income = await DataProvider.saveTransaction({
        accountId: account.id, date: dates[index], type: 'income',
        amount: 100000, category: 'salary', note: 'Recorded salary'
      });
      const expense = await DataProvider.saveTransaction({
        accountId: account.id, date: dates[index], type: 'expense',
        amount: 60000, category: index === 0 ? category : 'food',
        note: index === 0 ? note : 'Recorded spending',
        ...(index === 0 ? { id: rawId } : {})
      });
      ids.push(income.id, expense.id);
    }
    const partial = await DataProvider.saveTransaction({
      accountId: account.id, date: currentDate, type: 'income',
      amount: 999999, category: 'salary', note: 'Current month is not complete'
    });
    ids.push(partial.id);
    return ids;
  }, {
    dates: COMPLETE_DATES,
    currentDate: CURRENT_DATE,
    accountName: SECRET_ACCOUNT,
    note: SECRET_NOTE,
    category: WEIRD_CATEGORY,
    rawId: RAW_ID
  });
}

async function expectedSnapshot(page) {
  return page.evaluate(async (today) => {
    const transactions = await DataProvider.listTransactions();
    return window.VMCashflowHealth.build({ transactions }, { today });
  }, UI_TODAY);
}

async function instrument(page) {
  await page.evaluate(() => {
    window.__cfWrites = [];
    window.__cfNetwork = [];
    Object.keys(DataProvider).filter((name) =>
      /^(save|delete|commit|rollback|approve|create|finish|unlock|import)/.test(name)
    ).forEach((name) => {
      const original = DataProvider[name];
      if (typeof original !== 'function') return;
      DataProvider[name] = function (...args) {
        window.__cfWrites.push(name);
        return original.apply(this, args);
      };
    });
    const originalFetch = window.fetch;
    window.fetch = function (...args) {
      window.__cfNetwork.push(String(args[0]));
      return originalFetch.apply(this, args);
    };
    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (...args) {
      window.__cfNetwork.push(String(args[1]));
      return originalOpen.apply(this, args);
    };
  });
}

async function assertReadOnly(page) {
  expect(await page.evaluate(() => window.__cfWrites), 'DataProvider writes').toEqual([]);
  expect(await page.evaluate(() => window.__cfNetwork), 'fetch/XHR calls').toEqual([]);
}

async function refreshVia(page, eventName) {
  await page.evaluate(({ name, onWindow }) => new Promise((resolve) => {
    document.addEventListener('vm:cashflow-health-refreshed', resolve, { once: true });
    const target = onWindow ? window : document;
    target.dispatchEvent(new Event(name));
  }), { name: eventName, onWindow: eventName === 'vitti-currency-change' });
}

test('renders exactly three complete months with allowlisted values and safe links', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await readyPage(page, errors, requests);
  const ids = await seedRecords(page);
  await page.reload();

  const card = page.locator('#cashflowHealthSection + .dash-card');
  const months = page.locator('#cashflowHealthMonths > li.cashflow-health-month');
  await expect(months).toHaveCount(3);
  await expect(page.locator('#dashRail a[href="#monthlyReviewSection"]'))
    .toHaveText('Cash flow & spending');

  const built = await expectedSnapshot(page);
  expect(built.months).toHaveLength(3);
  expect(built.months.map((month) => month.label)).toEqual(COMPLETE_LABELS);
  expect(built.averages).toEqual({ income: 100000, expenses: 60000, net: 40000 });
  expect(built.complete).toBe(true);
  expect(built.savingsBand).toBe('healthy');
  expect(built.volatilityBand).toBe('steady');

  const labels = await page.locator('#cashflowHealthMonths .cashflow-health-month-label')
    .allTextContents();
  expect(labels).toEqual(COMPLETE_LABELS);
  const incomeCells = await page.locator('#cashflowHealthMonths [data-cashflow-amount="income"]')
    .allTextContents();
  const expenseCells = await page.locator('#cashflowHealthMonths [data-cashflow-amount="expenses"]')
    .allTextContents();
  expect(incomeCells).toEqual(COMPLETE_LABELS.map(() => inr(100000)));
  expect(expenseCells).toEqual(COMPLETE_LABELS.map(() => inr(60000)));

  await expect(page.locator('#cashflowHealthAvgIncome')).toHaveText(inr(100000));
  await expect(page.locator('#cashflowHealthAvgExpenses')).toHaveText(inr(60000));
  await expect(page.locator('#cashflowHealthAvgNet')).toHaveText(inr(40000));
  await expect(page.locator('#cashflowHealthSavingsRate'))
    .toHaveText(percentText(built.savingsRate));
  await expect(page.locator('#cashflowHealthVolatility'))
    .toHaveText(percentText(built.volatility));
  await expect(page.locator('#cashflowHealthSavingsBand'))
    .toHaveAttribute('data-band', 'healthy');
  await expect(page.locator('#cashflowHealthSavingsBand')).toHaveText('Healthy');
  await expect(page.locator('#cashflowHealthVolatilityBand'))
    .toHaveAttribute('data-band', 'steady');
  await expect(page.locator('#cashflowHealthVolatilityBand')).toHaveText('Steady');
  await expect(page.locator('#cashflowHealthStatus')).toHaveText(built.message);
  await expect(page.locator('#cashflowHealthNote')).toHaveText(built.nudge);
  await expect(page.locator('#cashflowHealthError')).toHaveText('');

  const hrefs = await card.locator('a').evaluateAll(
    (links) => links.map((link) => link.getAttribute('href')));
  hrefs.forEach((href) => expect(SAFE_HREFS).toContain(href));

  const html = await card.evaluate((element) => element.outerHTML);
  expect(html).not.toContain(SECRET_NOTE);
  expect(html).not.toContain(SECRET_ACCOUNT);
  expect(html).not.toContain(WEIRD_CATEGORY);
  expect(html).not.toContain(RAW_ID);
  ids.forEach((id) => expect(html).not.toContain(id));
  expect(html).not.toContain('999999');

  const disclosure = page.locator('.cashflow-health-disclosure');
  await expect(disclosure).toContainText('Why am I seeing this?');
  await expect(disclosure).toContainText('recorded encrypted transactions');
  await expect(disclosure).toContainText('three complete months only');
  await expect(disclosure).toContainText('descriptive, based on your recorded encrypted transactions');
  await expect(disclosure).toContainText('Nothing is uploaded');

  await instrument(page);
  await refreshVia(page, 'vm:transactions-changed');
  await refreshVia(page, 'vitti-currency-change');
  await assertReadOnly(page);
  await auditCashflowHealth(page, 'rendered cash-flow health');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('a fresh profile shows an honest incomplete-history state', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await readyPage(page, errors, requests);

  const built = await expectedSnapshot(page);
  expect(built.complete).toBe(false);
  expect(built.coverage).toBe(0);
  await expect(page.locator('#cashflowHealthStatus')).toHaveText(built.message);
  await expect(page.locator('#cashflowHealthMonths > li')).toHaveCount(1);
  await expect(page.locator('#cashflowHealthMonths .empty-state')).toHaveText(built.message);
  await expect(page.locator('#cashflowHealthMonths > li.cashflow-health-month')).toHaveCount(0);
  await expect(page.locator('#cashflowHealthSavingsBand'))
    .toHaveAttribute('data-band', 'no-records');
  await expect(page.locator('#cashflowHealthVolatilityBand'))
    .toHaveAttribute('data-band', 'no-records');
  await expect(page.locator('#cashflowHealthSavingsRate')).toHaveText('—');
  await expect(page.locator('#cashflowHealthVolatility')).toHaveText('—');
  await expect(page.locator('#cashflowHealthNote')).toHaveText('');
  await expect(page.locator('#cashflowHealthError')).toHaveText('');

  await instrument(page);
  await refreshVia(page, 'vm:transactions-changed');
  await refreshVia(page, 'vitti-currency-change');
  await assertReadOnly(page);
  await auditCashflowHealth(page, 'incomplete cash-flow history');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('only allowlisted in-page hrefs become links and unsafe hrefs are ignored', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await readyPage(page, errors, requests);
  await seedRecords(page);
  await page.reload();
  const card = page.locator('#cashflowHealthSection + .dash-card');
  await expect(page.locator('#cashflowHealthMonths > li.cashflow-health-month')).toHaveCount(3);

  // A hostile or future nudge shape cannot turn into an off-page link. The
  // generic band strings also prove the kebab-case data-band mapping.
  await page.evaluate(() => {
    window.__cfOriginalBuild = window.VMCashflowHealth.build;
    window.VMCashflowHealth.build = function (input, options) {
      return Object.assign({}, window.__cfOriginalBuild(input, options), {
        savingsBand: 'spending above income',
        volatilityBand: 'variable',
        nudge: { text: 'Open budget', href: '#budgetSection' }
      });
    };
  });
  await instrument(page);
  await refreshVia(page, 'vm:transactions-changed');
  await expect(page.locator('#cashflowHealthSavingsBand'))
    .toHaveAttribute('data-band', 'spending-above-income');
  await expect(page.locator('#cashflowHealthSavingsBand'))
    .toHaveText('Spending above income');
  await expect(page.locator('#cashflowHealthVolatilityBand'))
    .toHaveAttribute('data-band', 'variable');
  await expect(card.locator('a')).toHaveCount(1);
  await expect(card.locator('a')).toHaveAttribute('href', '#budgetSection');

  for (const href of [
    'https://evil.example/x', 'javascript:alert(1)', '//evil.example/x',
    '#dataSection', '/dashboard/index.html'
  ]) {
    await page.evaluate((unsafe) => {
      window.VMCashflowHealth.build = function (input, options) {
        return Object.assign({}, window.__cfOriginalBuild(input, options), {
          nudge: { text: 'Unsafe action', href: unsafe }
        });
      };
    }, href);
    await refreshVia(page, 'vitti-currency-change');
    await expect(card.locator('a')).toHaveCount(0);
    await expect(page.locator('#cashflowHealthNote')).toHaveText('Unsafe action');
  }

  await page.evaluate(() => { window.VMCashflowHealth.build = window.__cfOriginalBuild; });
  await refreshVia(page, 'vm:transactions-changed');
  await expect(card.locator('a')).toHaveCount(0);
  await assertReadOnly(page);
  await auditCashflowHealth(page, 'cash-flow health with hostile hrefs');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('refreshes on both local events without writing or calling the network', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await readyPage(page, errors, requests);
  await seedRecords(page);
  await page.reload();
  await expect(page.locator('#cashflowHealthMonths > li.cashflow-health-month')).toHaveCount(3);

  await page.evaluate(() => {
    const original = window.VMCashflowHealth.build;
    window.__cfBuildCalls = 0;
    window.VMCashflowHealth.build = function (input, options) {
      window.__cfBuildCalls += 1;
      return original(input, options);
    };
  });
  await instrument(page);
  const before = await page.evaluate(() => window.__cfBuildCalls);
  await refreshVia(page, 'vm:transactions-changed');
  await refreshVia(page, 'vitti-currency-change');
  expect(await page.evaluate((start) => window.__cfBuildCalls - start, before)).toBe(2);

  await expect(page.locator('#cashflowHealthMonths > li.cashflow-health-month')).toHaveCount(3);
  await assertReadOnly(page);
  await auditCashflowHealth(page, 'refreshed cash-flow health');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('fails soft when the engine dependency is unavailable', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await readyPage(page, errors, requests);
  await seedRecords(page);
  await page.reload();
  await expect(page.locator('#cashflowHealthMonths > li.cashflow-health-month')).toHaveCount(3);
  await instrument(page);

  await page.evaluate(() => {
    window.__cfOriginalBuild = window.VMCashflowHealth.build;
    window.VMCashflowHealth.build = () => { throw new Error('engine failure'); };
  });
  await refreshVia(page, 'vm:transactions-changed');
  await expect(page.locator('#cashflowHealthError')).toHaveText(UNAVAILABLE);
  await expect(page.locator('#cashflowHealthStatus')).toHaveText('Unavailable · local only');
  await expect(page.locator('#cashflowHealthMonths > li')).toHaveCount(0);
  await expect(page.locator('#cashflowHealthSavingsBand')).toHaveAttribute('data-band', '');

  await page.evaluate(() => { window.VMCashflowHealth.build = window.__cfOriginalBuild; });
  await refreshVia(page, 'vitti-currency-change');
  await expect(page.locator('#cashflowHealthError')).toHaveText('');
  await expect(page.locator('#cashflowHealthMonths > li.cashflow-health-month')).toHaveCount(3);

  await page.evaluate(() => {
    window.__cfSavedEngine = window.VMCashflowHealth;
    window.VMCashflowHealth = undefined;
  });
  await refreshVia(page, 'vitti-currency-change');
  await expect(page.locator('#cashflowHealthError')).toHaveText(UNAVAILABLE);
  await expect(page.locator('#cashflowHealthStatus')).toHaveText('Unavailable · local only');

  await page.evaluate(() => { window.VMCashflowHealth = window.__cfSavedEngine; });
  await refreshVia(page, 'vm:transactions-changed');
  await expect(page.locator('#cashflowHealthError')).toHaveText('');
  await expect(page.locator('#cashflowHealthMonths > li.cashflow-health-month')).toHaveCount(3);

  await assertReadOnly(page);
  await auditCashflowHealth(page, 'fail-soft cash-flow health');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('fits a 390px viewport without horizontal overflow', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await readyPage(page, errors, requests);
  await seedRecords(page);
  await page.reload();
  await expect(page.locator('#cashflowHealthMonths > li.cashflow-health-month')).toHaveCount(3);

  const fit = await page.evaluate(() => {
    const card = document.querySelector('#cashflowHealthSection + .dash-card');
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

  await auditCashflowHealth(page, 'cash-flow health at 390px');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});
