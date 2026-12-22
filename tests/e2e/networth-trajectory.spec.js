// Net-worth trajectory UI: local, honest period controls and a recorded-flow
// split. Every fixture is written through DataProvider under the unlocked
// profile, and no assertion embeds raw account names, notes or record ids.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, stubExternal, createProfile,
} = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const HISTORY_MONTHS = 8;
const CURRENT_WORTH = 1000000;

test.use({ bypassCSP: true, serviceWorkers: 'block' });

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
});

function pad(part) { return String(part).padStart(2, '0'); }

function monthKeyBack(monthsBack) {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - monthsBack);
  return date.getFullYear() + '-' + pad(date.getMonth() + 1);
}

function isoDayBack(monthsBack, day) {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() - monthsBack);
  date.setDate(day);
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function trajectoryFixture() {
  const snapshots = [];
  const transactions = [];
  for (let monthsBack = HISTORY_MONTHS - 1; monthsBack >= 0; monthsBack -= 1) {
    const month = monthKeyBack(monthsBack);
    const value = CURRENT_WORTH - monthsBack * 20000;
    snapshots.push({
      month,
      assets: value,
      liabilities: 0,
      value,
      recordedAt: month + '-01T00:00:00.000Z'
    });
    transactions.push({
      type: 'income', amount: 100000, category: 'salary',
      date: isoDayBack(monthsBack, 1), note: 'Fixture salary'
    });
    transactions.push({
      type: 'expense', amount: 40000, category: 'bills',
      date: isoDayBack(monthsBack, 5), note: 'Fixture bills'
    });
  }
  return { snapshots, transactions };
}

// All fonts are bundled same-origin in v64. Any off-origin request would mean
// the dashboard leaked data or loaded an external tracker.
function trackExternalRequests(page) {
  const external = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return;
    external.push(url.href);
  });
  return external;
}

async function auditOverview(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run(
    document.getElementById('overviewSection'),
    { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } }
  ));
  const summary = results.violations.map((violation) => (
    violation.id + ' (' + violation.impact + '): ' + violation.nodes.slice(0, 3).map((node) => (
      node.target.join(' ') + ' — ' + String(node.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

async function seedTrajectory(page) {
  const fixture = trajectoryFixture();
  await page.evaluate(async ({ snapshots, transactions }) => {
    await Promise.all([
      DataProvider.saveAccount({ name: 'Trajectory bank', type: 'bank', balance: 300000 }),
      DataProvider.saveAccount({ name: 'Trajectory fund', type: 'equity', balance: 700000 }),
      ...snapshots.map((snapshot) => DataProvider.saveNetWorthSnapshot(snapshot)),
      ...transactions.map((transaction) => DataProvider.saveTransaction(transaction))
    ]);
  }, fixture);
}

async function seedSingleSnapshot(page) {
  const month = monthKeyBack(0);
  const value = 250000;
  await page.evaluate(async ({ currentMonth, amount }) => {
    const history = await DataProvider.listNetWorthHistory();
    for (const record of history) await DataProvider.deleteSnapshot(record.id);
    await DataProvider.saveAccount({ name: 'Single bank', type: 'bank', balance: amount });
    await DataProvider.saveNetWorthSnapshot({
      month: currentMonth,
      assets: amount,
      liabilities: 0,
      value: amount,
      recordedAt: new Date().toISOString()
    });
  }, { currentMonth: month, amount: value });
}

// Expected figures come from decrypting the same DataProvider records the UI
// reads, then running the locked pure builder on them. The spec never hardcodes
// the split formula or copies any raw record into the page.
async function expectedTrajectory(page, horizon) {
  return page.evaluate(({ months }) => {
    const builder = window.VMNetWorthTrajectory.build;
    return Promise.all([
      DataProvider.listAccounts(),
      DataProvider.listTransactions(),
      DataProvider.listNetWorthHistory()
    ]).then(([accounts, transactions, history]) => {
      const result = builder(
        { history, accounts, transactions, horizon: months },
        window.VMOverviewMath.monthKey(new Date())
      );
      return {
        partial: result.partial,
        message: result.message,
        points: result.points,
        change: result.change,
        text: {
          netWorth: window.VittiCurrency.formatINR(result.change.netWorth),
          cashFlow: window.VittiCurrency.formatINR(result.change.recordedCashFlow),
          other: window.VittiCurrency.formatINR(result.change.other)
        }
      };
    });
  }, { months: horizon });
}

async function spyOnDataAccess(page) {
  await page.evaluate(() => {
    const reads = ['listAccounts', 'listTransactions', 'listNetWorthHistory', 'getLatestSnapshot'];
    const writes = Object.keys(DataProvider).filter((name) =>
      /^(save|delete|commit|rollback|approve)/.test(name));
    window.__trajectoryAccess = { reads: [], writes: [] };
    for (const name of reads) {
      const original = DataProvider[name];
      DataProvider[name] = function (...args) {
        window.__trajectoryAccess.reads.push(name);
        return original.apply(this, args);
      };
    }
    for (const name of writes) {
      const original = DataProvider[name];
      DataProvider[name] = function (...args) {
        window.__trajectoryAccess.writes.push(name);
        return original.apply(this, args);
      };
    }
  });
}

test('six months are the default and 24M stays local and accessible', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const external = trackExternalRequests(page);
  await createProfile(page, { name: PROFILE.name, passphrase: PROFILE.passphrase });
  await seedTrajectory(page);
  await page.reload();
  await expect(page.locator('#overviewRange6M')).toBeEnabled();
  await expect(page.locator('#overviewChangeNetWorth')).not.toHaveText('—');

  const expected6 = await expectedTrajectory(page, 6);
  const expected24 = await expectedTrajectory(page, 24);
  expect(Number.isFinite(Number(expected6.change.netWorth))).toBe(true);
  expect(Number.isFinite(Number(expected24.change.netWorth))).toBe(true);
  expect(expected6.change.hasRecordedFlow).toBe(true);
  expect(Number(expected6.change.recordedCashFlow)).not.toBe(0);

  await expect(page.locator('#overviewRange6M')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#overviewRange24M')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#overviewSpark')).toHaveAttribute('aria-label', /^Net worth.*6M/);
  await expect(page.locator('#overviewChangeNetWorth')).toHaveText(expected6.text.netWorth);
  await expect(page.locator('#overviewChangeCashFlow')).toHaveText(expected6.text.cashFlow);
  await expect(page.locator('#overviewChangeOther')).toHaveText(expected6.text.other);
  const note = await page.locator('#overviewTrajectoryNote').innerText();
  if (expected6.message) expect(note).toContain(String(expected6.message).trim());
  expect(note).toContain('Other is not an investment return');

  const label6 = await page.locator('#overviewSpark').getAttribute('aria-label');
  await spyOnDataAccess(page);
  await page.click('#overviewRange24M');
  await expect(page.locator('#overviewRange24M')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#overviewRange6M')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#overviewSpark')).not.toHaveAttribute('aria-label', label6);
  await expect(page.locator('#overviewSpark')).toHaveAttribute('aria-label', /^Net worth.*24M/);
  await expect(page.locator('#overviewChangeNetWorth')).toHaveText(expected24.text.netWorth);
  await expect(page.locator('#overviewChangeCashFlow')).toHaveText(expected24.text.cashFlow);
  await expect(page.locator('#overviewChangeOther')).toHaveText(expected24.text.other);
  expect(await page.evaluate(() => window.__trajectoryAccess),
    'a period toggle must not refetch or write records').toEqual({ reads: [], writes: [] });

  await page.click('#overviewRange6M');
  await expect(page.locator('#overviewRange6M')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#overviewRange24M')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#overviewChangeNetWorth')).toHaveText(expected6.text.netWorth);
  expect(await page.evaluate(() => window.__trajectoryAccess),
    'returning to 6M must also stay local').toEqual({ reads: [], writes: [] });

  expect(external, 'no off-origin requests').toEqual([]);
  expect(errors, 'no console errors').toEqual([]);
  await auditOverview(page, 'seeded net-worth trajectory');
});

test('one snapshot shows an honest history-start note instead of a fake trend', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const external = trackExternalRequests(page);
  await createProfile(page, { name: PROFILE.name, passphrase: PROFILE.passphrase });
  await seedSingleSnapshot(page);
  await page.reload();

  const expected = await expectedTrajectory(page, 6);
  expect(expected.points, 'one saved snapshot must not become a trend').toHaveLength(1);

  // W4: a single month has no comparable history, so no chart, no dead period
  // toggles and no invented change figures.
  await expect(page.locator('#overviewSpark')).toBeHidden();
  await expect(page.locator('#overviewTrajectoryRange')).toBeHidden();
  await expect(page.locator('#overviewChange')).toBeHidden();
  await expect(page.locator('#overviewHistoryStart')).toBeVisible();
  await expect(page.locator('#overviewHistoryStart')).toContainText('History starts this month');

  // The history-start paragraph carries the message once; the trajectory
  // note stays empty so the same sentence is never shown twice.
  const note = await page.locator('#overviewHistoryStart').innerText();
  if (expected.message) expect(note).toContain(String(expected.message).trim());
  expect(note).toMatch(/snapshot|history|partial|one|single|two months/i);
  await expect(page.locator('#overviewTrajectoryNote')).toHaveText('');

  expect(external, 'no off-origin requests').toEqual([]);
  expect(errors, 'no console errors').toEqual([]);
  await auditOverview(page, 'one-snapshot net-worth trajectory');
});

test('period controls and change figures fit a 390px viewport', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const external = trackExternalRequests(page);
  await createProfile(page, { name: PROFILE.name, passphrase: PROFILE.passphrase });
  await seedTrajectory(page);
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });

  const ids = [
    'overviewTrajectoryRange', 'overviewRange6M', 'overviewRange24M',
    'overviewTrajectoryNote', 'overviewChange', 'overviewChangeNetWorth',
    'overviewChangeCashFlow', 'overviewChangeOther'
  ];
  for (const id of ids) {
    const locator = page.locator('#' + id);
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    expect(box, id + ' must be visible at 390px').not.toBeNull();
    expect(box.x, id + ' must not start off-screen').toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, id + ' must not overflow the viewport').toBeLessThanOrEqual(391);
  }
  for (const id of ['overviewRange6M', 'overviewRange24M']) {
    const box = await page.locator('#' + id).boundingBox();
    expect(box.height, id + ' must keep a 44px touch target').toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    'page-level horizontal overflow at 390px').toBeLessThanOrEqual(0);

  expect(external, 'no off-origin requests').toEqual([]);
  expect(errors, 'no console errors').toEqual([]);
  await auditOverview(page, 'net-worth trajectory at 390px');
});

test('without the pure module the six-month trend stays and controls are disabled', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const external = trackExternalRequests(page);
  await page.route('**/assets/js/net-worth-trajectory.js*', (route) => route.fulfill({
    status: 200, contentType: 'application/javascript', body: ''
  }));
  await createProfile(page, { name: PROFILE.name, passphrase: PROFILE.passphrase });
  await page.reload();

  await expect(page.locator('#overviewRange6M')).toBeDisabled();
  await expect(page.locator('#overviewRange24M')).toBeDisabled();
  await expect(page.locator('#overviewRange6M')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#overviewRange24M')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#overviewSpark')).toHaveAttribute('aria-label', /^Net worth/);
  await expect(page.locator('#overviewTrajectoryNote')).toContainText('Other is not an investment return');
  for (const id of ['overviewChangeNetWorth', 'overviewChangeCashFlow', 'overviewChangeOther']) {
    await expect(page.locator('#' + id)).toHaveText('—');
  }

  expect(external, 'no off-origin requests').toEqual([]);
  expect(errors, 'no console errors').toEqual([]);
  await auditOverview(page, 'fallback net-worth trajectory');
});
