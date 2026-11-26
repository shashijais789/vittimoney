// Transaction check-up (v59) is built only from the unlocked records on this
// device. These tests seed encrypted transactions through DataProvider and
// check that the UI stays read-only, local, extract-safe and accessible.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const SECRET_NOTE = 'TOPSECRET-vitti-9f3c-napkin-note';
const SECRET_ACCOUNT = 'Hush Hush Private 4421';
const SAFE_HREFS = ['#transactionsSection', '#outlookSection'];

test.use({ bypassCSP: true });

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
});

function pad(value) { return String(value).padStart(2, '0'); }

function isoDaysFromNow(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

// Check the label row and its card together: the id sits on the label row,
// while the rendered prompts live in the adjacent dash-card.
async function auditCheckup(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run({
    include: [['#checkupSection'], ['#checkupSection + .dash-card']]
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

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

function expectNoExternalRequests(requests) {
  const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;
  const fonts = /^https:\/\/(fonts\.googleapis|fonts\.gstatic)\.com\//;
  const external = requests.filter((url) => !local.test(url) && !fonts.test(url));
  expect(external, 'unexpected non-font network requests').toEqual([]);
}

// Derive the expected display fields from the locked pure-module contract.
// The pure engine owns the decisions; this test only checks what reaches the
// DOM and that nothing outside the five allowlisted fields is rendered.
async function expectedPrompts(page) {
  return page.evaluate(async () => {
    const pad2 = (value) => String(value).padStart(2, '0');
    const now = new Date();
    const today = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const safeHrefs = ['#transactionsSection', '#outlookSection'];
    const readable = (value) => {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value == null ? '' : value));
      if (!match) return '—';
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (month < 1 || month > 12 || day < 1 || day > 31) return '—';
      return day + ' ' + months[month - 1] + ' ' + match[1];
    };
    const display = (item) => {
      const rawCategory = item.category == null ? '' : String(item.category).trim();
      const rawReason = item.reason == null ? '' : String(item.reason).trim();
      const amount = Number(item.amount);
      return {
        category: rawCategory || 'Uncategorised',
        amount: window.VittiCurrency.formatINR(Number.isFinite(amount) ? amount : 0),
        date: readable(item.date),
        reason: rawReason || 'Review this record in your saved transactions.',
        href: safeHrefs.indexOf(item.href) === -1 ? '' : item.href
      };
    };

    const transactions = await DataProvider.listTransactions();
    const recurring = window.VMCashflow.detectRecurring(transactions);
    const built = window.VMTransactionCheckup.build(
      { transactions, recurring }, { today }
    );
    return {
      duplicates: built.duplicates.map(display),
      staleRecurring: built.staleRecurring.map(display),
      meta: built.meta
    };
  });
}

function allowlistedText(expected) {
  return expected.duplicates.concat(expected.staleRecurring).map((item) => (
    item.category + item.amount + ' · ' + item.date + item.reason +
    (item.href ? 'Review' : '')
  )).join('');
}

async function seedRecords(page) {
  return page.evaluate(async ({ duplicateDate, seriesDates, secret, accountName }) => {
    const account = await DataProvider.saveAccount({
      name: accountName, type: 'bank', balance: 0
    });
    const ids = [account.id];
    // The second note carries a disposable reference: the check-up engine
    // normalises both to the same signature, while cash-flow recurring
    // detection keeps them apart. The pair is therefore a clear duplicate
    // prompt rather than being absorbed into a recurring series.
    for (const note of [secret, secret + ' ref 991']) {
      const txn = await DataProvider.saveTransaction({
        accountId: account.id,
        date: duplicateDate,
        type: 'expense',
        amount: 425.5,
        category: 'food',
        note
      });
      ids.push(txn.id);
    }

    for (const date of seriesDates) {
      const txn = await DataProvider.saveTransaction({
        accountId: account.id,
        date,
        type: 'expense',
        amount: 1299,
        category: 'bills',
        note: 'Fiber broadband monthly plan'
      });
      ids.push(txn.id);
    }
    return ids;
  }, {
    duplicateDate: isoDaysFromNow(-2),
    // detectRecurring reports the NEXT expected date, so the last entry must
    // be about two cadences old for the series to be genuinely overdue.
    seriesDates: [-150, -120, -90, -60].map(isoDaysFromNow),
    secret: SECRET_NOTE,
    accountName: SECRET_ACCOUNT
  });
}

// Four distinct duplicate pairs exercise the cap without relying on a large
// fixture: each note is unique so recurring detection cannot absorb the rows.
async function seedCappedDuplicates(page) {
  await page.evaluate(async ({ dates }) => {
    const account = await DataProvider.saveAccount({
      name: 'Checkup cap account', type: 'bank', balance: 0
    });
    for (let index = 0; index < dates.length; index += 1) {
      const note = 'cap checkup pair ' + (index + 1);
      for (let copy = 0; copy < 2; copy += 1) {
        await DataProvider.saveTransaction({
          accountId: account.id,
          date: dates[index],
          type: 'expense',
          amount: 75 + index,
          category: 'food',
          note
        });
      }
    }
  }, { dates: [-2, -4, -6, -8].map(isoDaysFromNow) });
}

// Trigger both local refresh events after rendering and verify the handler
// only reads: no DataProvider write alias, fetch or XHR may run.
async function assertReadOnlyRefresh(page) {
  await page.evaluate(() => {
    window.__checkupWrites = [];
    window.__checkupNetwork = [];
    Object.keys(DataProvider).filter((name) =>
      /^(save|delete|commit|rollback|approve|create|finish|unlock|import)/.test(name)
    ).forEach((name) => {
      const original = DataProvider[name];
      if (typeof original !== 'function') return;
      DataProvider[name] = function (...args) {
        window.__checkupWrites.push(name);
        return original.apply(this, args);
      };
    });
    const originalFetch = window.fetch;
    window.fetch = function (...args) {
      window.__checkupNetwork.push(String(args[0]));
      return originalFetch.apply(this, args);
    };
    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (...args) {
      window.__checkupNetwork.push(String(args[1]));
      return originalOpen.apply(this, args);
    };
  });

  // One event at a time: a superseded refresh intentionally skips its event,
  // so waiting for both at once could miss the second completion.
  for (const name of ['vm:transactions-changed', 'vitti-currency-change']) {
    await page.evaluate((eventName) => new Promise((resolve) => {
      document.addEventListener('vm:checkup-refreshed', resolve, { once: true });
      const target = eventName === 'vitti-currency-change' ? window : document;
      target.dispatchEvent(new Event(eventName));
    }), name);
  }

  expect(await page.evaluate(() => window.__checkupWrites), 'DataProvider writes').toEqual([]);
  expect(await page.evaluate(() => window.__checkupNetwork), 'fetch/XHR calls').toEqual([]);
}

test('check-up renders allowlisted prompts from a duplicate pair and a stale series', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);
  const ids = await seedRecords(page);
  await page.reload();

  await expect(page.locator('#checkupList .checkup-item').first()).toBeVisible();
  await expect(page.locator('#dashRail a[href="#checkupSection"]'))
    .toHaveText('Transaction check-up');

  const expected = await expectedPrompts(page);
  expect(expected.duplicates.length, 'duplicates detected by the locked engine').toBeGreaterThan(0);
  expect(expected.staleRecurring.length, 'stale recurring detected by the locked engine').toBeGreaterThan(0);

  await expect(page.locator('#checkupList')).toHaveText(allowlistedText(expected), { useInnerText: false });
  await expect(page.locator('#checkupList .checkup-item'))
    .toHaveCount(expected.duplicates.length + expected.staleRecurring.length);

  for (const item of expected.duplicates.concat(expected.staleRecurring)) {
    expect(item.reason).not.toContain(SECRET_NOTE);
    expect(item.category).not.toContain(SECRET_NOTE);
  }
  const hrefs = await page.locator('#checkupList a').evaluateAll(
    (links) => links.map((link) => link.getAttribute('href')));
  expect(hrefs.length).toBeGreaterThan(0);
  hrefs.forEach((href) => expect(SAFE_HREFS).toContain(href));
  expect(new Set(hrefs.map((href) => href))).toEqual(
    new Set(expected.duplicates.concat(expected.staleRecurring)
      .map((item) => item.href).filter(Boolean)));

  const status = await page.locator('#checkupStatus').textContent();
  expect(status).toContain(String(expected.meta.duplicateCount) + ' possible duplicate');
  expect(status).toContain(String(expected.meta.staleCount) + ' stale recurring');
  expect(status).toContain('local only');
  if (expected.meta.duplicateTruncated || expected.meta.staleTruncated) {
    expect(status).toContain('truncated');
  }

  const cardHtml = await page.locator('#checkupSection + .dash-card').evaluate(
    (card) => card.outerHTML);
  expect(cardHtml).not.toContain(SECRET_NOTE);
  expect(cardHtml).not.toContain(SECRET_ACCOUNT);
  ids.forEach((id) => expect(cardHtml).not.toContain(id));
  await expect(page.locator('#checkupStatus')).not.toContainText(SECRET_NOTE);

  const disclosure = page.locator('#checkupSection + .dash-card details');
  await expect(disclosure).toContainText('Why am I seeing this?');
  await expect(disclosure).toContainText('generated on this device');
  await expect(disclosure).toContainText('review prompt, not advice');
  await expect(disclosure).toContainText('Nothing is uploaded');

  await assertReadOnlyRefresh(page);
  await auditCheckup(page, 'rendered transaction check-up');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('a fresh profile shows an honest empty check-up state', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);

  const empty = page.locator('#checkupList .empty-state');
  await expect(empty).toBeVisible();
  await expect(empty).toHaveText(
    'No transaction check-up items right now. We only flag clear, reviewable cases.');
  await expect(page.locator('#checkupStatus'))
    .toHaveText('0 possible duplicates · 0 stale recurring items · local only');
  await expect(page.locator('#checkupList a')).toHaveCount(0);
  await expect(page.locator('#dashRail a[href="#checkupSection"]'))
    .toHaveText('Transaction check-up');

  await assertReadOnlyRefresh(page);
  await auditCheckup(page, 'empty transaction check-up');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('check-up fits a 390px viewport without horizontal overflow', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await createProfile(page);
  await seedRecords(page);
  await page.reload();

  await expect(page.locator('#checkupList .checkup-item').first()).toBeVisible();
  const fit = await page.evaluate(() => {
    const card = document.querySelector('#checkupSection + .dash-card');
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

  await auditCheckup(page, 'transaction check-up at 390px');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('the display cap never claims a false total', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);
  await seedCappedDuplicates(page);
  await page.reload();

  await expect(page.locator('#checkupList .checkup-item')).toHaveCount(3);
  const status = await page.locator('#checkupStatus').textContent();
  expect(status).toContain('truncated');
  expect(status).toContain('showing first 3 possible duplicates only');
  expect(status).not.toContain('first 3 of');
  await auditCheckup(page, 'capped transaction check-up');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});
