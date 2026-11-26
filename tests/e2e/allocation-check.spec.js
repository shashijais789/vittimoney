// Allocation check UI: illustrative ranges built only from encrypted records on
// this device. These tests pin the exact five outputs the page may show, prove
// the profile selector is a local what-if with no writes or refetch, and keep
// names, notes, ids, unsafe links and off-origin requests out of the card.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const ALLOWED_HREFS = ['#holdingsSection', '#debtPlannerSection'];
const SECRETS = Object.freeze({
  account: 'SECRET-HDFC-SALARY-4815',
  credit: 'SECRET-CREDIT-CARD-9921',
  holding: 'SECRET-NIFTY-FOLIO-7719',
  note: 'SECRET-broker-note-PAN-ABCDE1234F',
  loan: 'SECRET-HOME-LOAN-90210',
  profile: 'SECRET-PROFILE-DOB-1985-02-03',
  accountId: 'secret-account-id-0001',
  holdingId: 'secret-holding-id-0002',
  loanId: 'secret-loan-id-0003'
});
const CARD = '#allocationSection + .dash-card';
const APP_ORIGIN = 'http://127.0.0.1:' + (process.env.VM_TEST_PORT || 3000);

test.use({ bypassCSP: true });

let offOriginRequests = [];

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
  offOriginRequests = [];
  page.on('request', (request) => {
    const url = new URL(request.url(), page.url());
    if (url.protocol === 'data:' || url.protocol === 'blob:') return;
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') return;
    if (url.origin !== APP_ORIGIN) offOriginRequests.push(url.href);
  });
});

function expectNoOffOrigin() {
  expect(offOriginRequests, 'no off-origin requests except font CDN stubs').toEqual([]);
}

async function expectOutOfRangeStyles(page, status) {
  const styles = await page.evaluate((wanted) => {
    const badge = document.querySelector(
      '#allocationList .allocation-status[data-status="' + wanted + '"]');
    const withinBadge = document.querySelector(
      '#allocationList .allocation-status[data-status="within"]');
    const bar = document.querySelector(
      '#allocationList .allocation-bar[data-status="' + wanted + '"] i');
    const withinBar = document.querySelector(
      '#allocationList .allocation-bar[data-status="within"] i');
    if (!badge || !withinBadge || !bar || !withinBar) return null;
    return {
      badge: getComputedStyle(badge).color,
      withinBadge: getComputedStyle(withinBadge).color,
      bar: getComputedStyle(bar).backgroundColor,
      withinBar: getComputedStyle(withinBar).backgroundColor
    };
  }, status);
  expect(styles, 'expected ' + status + ' and within buckets for a style comparison')
    .not.toBeNull();
  expect(styles.badge, status + ' badge must not reuse the within colour')
    .not.toBe(styles.withinBadge);
  expect(styles.bar, status + ' bar must not reuse the within colour')
    .not.toBe(styles.withinBar);
}

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run({
    include: [['#allocationSection'], ['#allocationSection + .dash-card']]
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

async function seedRecords(page, riskProfile = 'regular') {
  await page.evaluate(({ riskProfile, secrets }) => {
    return (async () => {
      const snapshot = await DataProvider.getLatestSnapshot();
      if (snapshot) {
        await DataProvider.saveSnapshot(Object.assign({}, snapshot, {
          inputs: Object.assign({}, snapshot.inputs, {
            riskProfile,
            secretProfileData: secrets.profile
          })
        }));
      }
      await Promise.all([
        DataProvider.saveAccount({
          id: secrets.accountId, name: secrets.account, type: 'bank', balance: 20000
        }),
        DataProvider.saveAccount({
          id: 'secret-credit-id-4472', name: secrets.credit, type: 'credit', balance: 99999
        }),
        DataProvider.saveHolding({
          id: secrets.holdingId, name: secrets.holding, type: 'ppf',
          invested: 25000, currentValue: 30000, note: secrets.note
        }),
        DataProvider.saveHolding({
          id: 'secret-debt-id-0004', name: 'SECRET-DEBT-FD-3310', type: 'debt',
          invested: 9000, currentValue: 10000
        }),
        DataProvider.saveHolding({
          id: 'secret-equity-id-0005', name: 'SECRET-EQUITY-IDX-5501', type: 'equity',
          invested: 35000, currentValue: 40000
        }),
        DataProvider.saveHolding({
          id: 'secret-gold-id-0006', name: 'SECRET-GOLD-7712', type: 'gold',
          invested: 6000, currentValue: 7000, note: secrets.note
        }),
        DataProvider.saveLoan({
          id: secrets.loanId, name: secrets.loan, principal: 120000,
          annualRate: 8, monthsRemaining: 120, monthlyEmi: 1200
        })
      ]);
    })();
  }, { riskProfile, secrets: SECRETS });
}

async function recordsJson(page) {
  return page.evaluate(async () => JSON.stringify({
    snapshot: await DataProvider.getLatestSnapshot(),
    accounts: await DataProvider.listAccounts(),
    holdings: await DataProvider.listHoldings(),
    loans: await DataProvider.listLoans()
  }));
}

async function spyOnReadsAndWrites(page) {
  await page.evaluate(() => {
    window.__allocationCalls = { reads: [], writes: [] };
    const reads = new Set(['listAccounts', 'listHoldings', 'listLoans', 'getLatestSnapshot']);
    const writes = /^(save|delete|commit|rollback|approve|create|finish|unlock|import)/;
    Object.keys(DataProvider).forEach((name) => {
      const original = DataProvider[name];
      if (typeof original !== 'function') return;
      if (reads.has(name)) {
        DataProvider[name] = function (...args) {
          window.__allocationCalls.reads.push(name);
          return original.apply(this, args);
        };
      } else if (writes.test(name)) {
        DataProvider[name] = function (...args) {
          window.__allocationCalls.writes.push(name);
          return original.apply(this, args);
        };
      }
    });
    if (window.VMPlan && typeof window.VMPlan.saveBaseline === 'function') {
      const original = window.VMPlan.saveBaseline;
      window.VMPlan.saveBaseline = function (...args) {
        window.__allocationCalls.writes.push('VMPlan.saveBaseline');
        return original.apply(this, args);
      };
    }
  });
}

async function expectBucket(page, key, { label, amount, mix, range, status }) {
  const row = page.locator('#allocationList .allocation-row[data-bucket="' + key + '"]');
  await expect(row).toBeVisible();
  await expect(row.locator('.allocation-row-title')).toHaveText(label);
  await expect(row.locator('.allocation-status')).toHaveText(status);
  await expect(row.locator('.allocation-status')).toHaveAttribute('data-status',
    status === 'Within range' ? 'within' : status === 'Below range' ? 'below' : 'above');
  const meta = await row.locator('.allocation-row-meta').innerText();
  expect(meta).toContain('Amount ' + amount);
  expect(meta).toContain('Mix ' + mix);
  expect(meta).toContain('Range ' + range);
}

test('seeded records show exact ranges, statuses and context-only figures', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page, 'regular');
  await page.reload();

  await expect(page.locator('#allocationProfile')).toHaveValue('regular');
  await expect(page.locator('#allocationStatus')).toHaveText('4 buckets · local only');
  await expect(page.locator('#dashRail a[href="#allocationSection"]')).toHaveText('Allocation check');
  await expect(page.locator('#allocationSection .section-label')).toHaveText('Allocation check');
  await expect(page.locator('#allocationSection .dash-card-sub').first())
    .toHaveText('Illustrative, on-device');
  await expect(page.locator(CARD)).toHaveAttribute('aria-labelledby', 'allocationTitle');

  // Tax-saving holdings lower the finance ladder's tax bucket by 10 points;
  // the four mix weights are then renormalised before applying ±10 points.
  await expectBucket(page, 'emergency', {
    label: 'Emergency fund', amount: '₹20,000', mix: '20%',
    range: '3.3%–23.3%', status: 'Within range'
  });
  await expectBucket(page, 'taxSavings', {
    label: 'Tax-saving', amount: '₹30,000', mix: '30%',
    range: '10%–30%', status: 'Within range'
  });
  await expectBucket(page, 'debtFunds', {
    label: 'Debt funds', amount: '₹10,000', mix: '10%',
    range: '10%–30%', status: 'Within range'
  });
  await expectBucket(page, 'equity', {
    label: 'Equity', amount: '₹40,000', mix: '40%',
    range: '36.7%–56.7%', status: 'Within range'
  });
  await expect(page.locator('#allocationList .allocation-row')).toHaveCount(4);

  await expect(page.locator('#allocationNote'))
    .toContainText('Illustrative ranges only — review, not advice.');
  await expect(page.locator('#allocationNote')).not.toContainText('below the illustrative range');
  await expect(page.locator('#allocationNote')).not.toContainText('above the illustrative range');
  await expect(page.locator('#allocationContext')).toContainText('Context only:');
  await expect(page.locator('#allocationContext')).toContainText('₹7,000 in holdings that could not be classified');
  await expect(page.locator('#allocationContext')).toContainText('₹1,20,000 outstanding loan principal');
  await expect(page.locator('#allocationError')).toBeEmpty();

  const disclosure = page.locator(CARD + ' details.allocation-disclosure');
  await expect(disclosure).toContainText('Why am I seeing this?');
  await expect(disclosure).toContainText('encrypted records');
  await expect(disclosure).toContainText('not advice');
  await expect(disclosure).toContainText('Nothing is uploaded');
  await expect(disclosure).toContainText('context only');

  const cardHtml = await page.locator(CARD).innerHTML();
  for (const secret of Object.values(SECRETS)) {
    expect(cardHtml, 'no personal record data in the allocation card: ' + secret)
      .not.toContain(secret);
  }
  expectNoOffOrigin();
  expect(errors).toEqual([]);
  await audit(page, 'active allocation check');
});

test('default profile comes from the snapshot and the selector writes nothing', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page, 'aggressive');
  await page.reload();

  await expect(page.locator('#allocationProfile')).toHaveValue('aggressive');
  await expect(page.locator('#allocationNote')).not.toContainText('fallback');
  // The aggressive ladder puts 20% above its illustrative band.
  await expectBucket(page, 'emergency', {
    label: 'Emergency fund', amount: '₹20,000', mix: '20%',
    range: '0%–16.3%', status: 'Above range'
  });
  await expectOutOfRangeStyles(page, 'above');
  await expectOutOfRangeStyles(page, 'below');

  const before = await recordsJson(page);
  await spyOnReadsAndWrites(page);
  await page.selectOption('#allocationProfile', 'regular');

  await expect(page.locator('#allocationProfile')).toHaveValue('regular');
  await expectBucket(page, 'taxSavings', {
    label: 'Tax-saving', amount: '₹30,000', mix: '30%',
    range: '10%–30%', status: 'Within range'
  });
  await expectBucket(page, 'equity', {
    label: 'Equity', amount: '₹40,000', mix: '40%',
    range: '36.7%–56.7%', status: 'Within range'
  });
  await expect(page.locator('#allocationNote')).not.toContainText('above the illustrative range');
  await expect(page.locator('#allocationNote')).not.toContainText('below the illustrative range');

  const calls = await page.evaluate(() => window.__allocationCalls);
  expect(calls.reads, 'selector must reuse cached records without refetching').toEqual([]);
  expect(calls.writes, 'selector must never save any record').toEqual([]);
  expect(await recordsJson(page), 'selector must leave encrypted records untouched').toBe(before);
  expectNoOffOrigin();
  expect(errors).toEqual([]);
  await audit(page, 'allocation selector what-if');
});

test('fresh profile falls back to Regular and shows the pure empty message', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.evaluate(async () => {
    const snapshots = await DataProvider.listBaselineSnapshots();
    for (const snapshot of snapshots) await DataProvider.deleteSnapshot(snapshot.id);
  });
  await page.reload();

  await expect(page.locator('#allocationProfile')).toHaveValue('regular');
  await expect(page.locator('#allocationNote')).toContainText('fallback');
  await expect(page.locator('#allocationNote')).toContainText('Regular');
  await expect(page.locator('#allocationList .empty-state'))
    .toHaveText('No classified assets yet. Add accounts or holdings to see an illustrative mix.');
  await expect(page.locator('#allocationStatus')).toContainText('No classified assets');
  await expect(page.locator('#allocationList .allocation-row')).toHaveCount(0);
  // With no classified assets the pure engine still reports raw 'below'
  // statuses; the honest empty state must never surface those badges or nudges.
  await expect(page.locator('#allocationList .allocation-status')).toHaveCount(0);
  await expect(page.locator(CARD)).not.toContainText('Below range');
  await expect(page.locator(CARD)).not.toContainText('Above range');
  await expect(page.locator(CARD)).not.toContainText('below the illustrative range');
  await expect(page.locator(CARD)).not.toContainText('above the illustrative range');
  await expect(page.locator('#allocationContext')).toBeEmpty();
  await expect(page.locator('#allocationError')).toBeEmpty();

  await page.selectOption('#allocationProfile', 'aggressive');
  await expect(page.locator('#allocationList .empty-state')).toBeVisible();
  await expect(page.locator('#allocationNote')).toContainText('fallback');
  await expect(page.locator('#allocationList .allocation-status')).toHaveCount(0);
  await expect(page.locator(CARD)).not.toContainText('Below range');
  await expect(page.locator(CARD)).not.toContainText('Above range');

  expectNoOffOrigin();
  expect(errors).toEqual([]);
  await audit(page, 'empty allocation check');
});

test('unsafe links are ignored and dependency errors fail soft', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page, 'regular');
  await page.reload();
  await expect(page.locator('#allocationList .allocation-row')).toHaveCount(4);

  await page.evaluate(async () => {
    const original = window.VMAllocationCheck.build;
    window.VMAllocationCheck.build = (input) => {
      const hostile = JSON.parse(JSON.stringify(original(input)));
      hostile.href = 'https://evil.example/steal';
      hostile.actionHref = 'javascript:alert(1)';
      hostile.buckets = hostile.buckets.map((bucket) => Object.assign({}, bucket, {
        href: 'https://evil.example/bucket',
        actionHref: 'javascript:alert(document.cookie)'
      }));
      return hostile;
    };
    await new Promise((resolve) => {
      document.addEventListener('vm:allocation-refreshed', resolve, { once: true });
      document.dispatchEvent(new Event('vm:records-changed'));
    });
  });

  const hrefs = await page.locator(CARD + ' a').evaluateAll(
    (nodes) => nodes.map((node) => node.getAttribute('href')));
  expect(hrefs.length, 'context links are still rendered').toBeGreaterThan(0);
  for (const href of hrefs) expect(ALLOWED_HREFS).toContain(href);
  await expect(page.locator('#allocationList a')).toHaveCount(0);
  await expect(page.locator(CARD + ' a[href^="https:"]')).toHaveCount(0);
  await expect(page.locator(CARD + ' a[href^="javascript:"]')).toHaveCount(0);

  await page.evaluate(async () => {
    window.VMAllocationCheck.build = () => { throw new Error('dependency unavailable'); };
    await new Promise((resolve) => {
      document.addEventListener('vm:allocation-refreshed', resolve, { once: true });
      document.dispatchEvent(new Event('vm:records-changed'));
    });
  });
  await expect(page.locator('#allocationError')).toHaveAttribute('role', 'alert');
  await expect(page.locator('#allocationError')).toContainText('unavailable');
  await expect(page.locator('#allocationList [role="alert"]')).toBeVisible();
  await expect(page.locator('#allocationStatus')).toContainText('Unavailable');

  expectNoOffOrigin();
  expect(errors).toEqual([]);
  await audit(page, 'allocation fail-soft state');
});

test('allocation card fits a 390px viewport without horizontal overflow', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedRecords(page, 'regular');
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });

  const targets = [
    '#allocationProfile',
    '#allocationList .allocation-row[data-bucket="emergency"]',
    '#allocationList .allocation-row[data-bucket="equity"] .allocation-status',
    '#allocationContext',
    CARD + ' details summary'
  ];
  for (const selector of targets) {
    const element = page.locator(selector);
    await element.scrollIntoViewIfNeeded();
    const box = await element.boundingBox();
    expect(box, selector + ' must be visible at 390px').not.toBeNull();
    expect(box.x, selector + ' must not start off-screen').toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, selector + ' must not overflow the viewport')
      .toBeLessThanOrEqual(391);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'page-level horizontal overflow at 390px').toBeLessThanOrEqual(0);

  expectNoOffOrigin();
  expect(errors).toEqual([]);
  await audit(page, 'allocation check at 390px');
});
