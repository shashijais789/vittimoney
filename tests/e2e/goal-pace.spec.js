// Goal pace UI is derived only from the encrypted goals, accounts and snapshot
// on this device. These tests check that estimates stay local, honest,
// rerunnable and accessible, and that what-if edits never mutate records.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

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

// Target dates are computed here, on the test side: the pure engine may never
// read the clock, but the fixture must still be future-proof on any run date.
function isoDaysFromNow(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

async function seedBaseline(page) {
  await page.evaluate(async () => {
    await VMPlan.saveBaseline({
      income: '150000', period: 'monthly', dob: '1985-02-03', expenses: '50000'
    });
  });
}

async function seedRecords(page) {
  await page.evaluate(({ targetDate, overdueDate }) => {
    return Promise.all([
      DataProvider.saveGoal({
        kind: 'target',
        name: 'Emergency fund',
        targetAmount: 240000,
        saved: 60000,
        targetDate,
        monthlyContribution: 2000
      }),
      DataProvider.saveGoal({
        kind: 'fire',
        name: 'FIRE corpus',
        targetAmount: 10000000,
        saved: 100000,
        targetDate,
        monthlyContribution: 5000
      }),
      DataProvider.saveGoal({
        kind: 'target',
        name: 'Old trip',
        targetAmount: 100000,
        saved: 10000,
        targetDate: overdueDate,
        monthlyContribution: 1000
      }),
      DataProvider.saveAccount({ name: 'Savings bank', type: 'bank', balance: 120000 }),
      DataProvider.saveAccount({ name: 'Cash wallet', type: 'cash', balance: 10000 }),
      DataProvider.saveAccount({ name: 'Index fund', type: 'equity', balance: 500000 })
    ]);
  }, { targetDate: isoDaysFromNow(365), overdueDate: isoDaysFromNow(-10) });
}

async function runPace(page) {
  // Install the listener before the click so a fast refresh cannot be missed.
  const refreshed = page.evaluate(() => new Promise((resolve) =>
    document.addEventListener('vm:pace-refreshed', resolve, { once: true })));
  await page.click('#paceRunBtn');
  await refreshed;
}

function money(text) {
  return Number(String(text).replace(/[^0-9.-]/g, ''));
}

async function recordsJson(page) {
  return page.evaluate(async () => ({
    snapshot: JSON.stringify(await DataProvider.getLatestSnapshot()),
    accounts: JSON.stringify(await DataProvider.listAccounts()),
    goals: JSON.stringify(await DataProvider.listGoals()),
    loans: JSON.stringify(await DataProvider.listLoans())
  }));
}

async function spyOnWrites(page) {
  await page.evaluate(() => {
    const names = Object.keys(DataProvider).filter((name) =>
      /^(save|delete|commit|rollback|approve|create|finish|unlock|import)/.test(name));
    window.__paceWriteCalls = [];
    names.forEach((name) => {
      const original = DataProvider[name];
      if (typeof original !== 'function') return;
      DataProvider[name] = function (...args) {
        window.__paceWriteCalls.push(name);
        return original.apply(this, args);
      };
    });
  });
}

test('empty pace section is honest and local-only', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  // Onboarding writes a baseline; remove it so the empty state is exercised.
  await page.evaluate(async () => {
    const snapshots = await DataProvider.listBaselineSnapshots();
    for (const snapshot of snapshots) await DataProvider.deleteSnapshot(snapshot.id);
  });
  await page.reload();

  await expect(page.locator('#paceResults .empty-state')).toBeVisible();
  await expect(page.locator('#paceResults .empty-state')).toContainText('money snapshot');
  await expect(page.locator('#paceSummary')).toContainText('Nothing to pace yet');
  await expect(page.locator('#paceSummary')).toContainText('local only');
  await expect(page.locator('#paceError')).toBeEmpty();
  await expect(page.locator('[data-pace-goal]')).toHaveCount(0);
  await expect(page.locator('[data-pace-runway]')).toHaveCount(0);
  await expect(page.locator('#dashRail a[href="#paceSection"]')).toHaveText('Goal pace');
  await expect(page.locator('#paceRuleset')).toHaveText('Local only · no writes');
  expect(errors).toEqual([]);

  await audit(page, 'empty goal pace');
});

test('seeded goals and cash accounts show pacing, runway and notes', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await seedRecords(page);
  await page.reload();

  const goal = page.locator('[data-pace-goal]').filter({ hasText: 'Emergency fund' });
  await expect(goal).toBeVisible();
  await expect(goal).toHaveAttribute('data-status', /met|no-target|overdue|on-track|no-plan|behind/);
  await expect(goal.locator('[data-pace-metric="required"]')).toContainText('₹');
  await expect(goal.locator('[data-pace-metric="projected"]')).toContainText('₹');
  await expect(goal.locator('[data-pace-metric="delta"]')).toContainText('₹');
  await expect(page.locator('[data-pace-goal]').filter({ hasText: 'FIRE corpus' })).toHaveCount(0);

  const runway = page.locator('[data-pace-runway]');
  await expect(runway).toBeVisible();
  await expect(runway.locator('[data-runway-metric="liquid"]')).toContainText('₹');
  expect(money(await runway.locator('[data-runway-metric="liquid"]').innerText()),
    'investments must not count as cash cover').toBe(130000);
  await expect(runway).toContainText('Target months');
  await expect(runway).toContainText('Cash accounts');
  await expect(runway.locator('[data-runway-metric="gap"]')).toBeVisible();
  await expect(page.locator('.pace-notes')).toBeVisible();
  await expect(page.locator('.pace-notes')).not.toBeEmpty();
  await expect(page.locator('#paceSummary')).toContainText('local only');

  const disclosure = page.locator('#paceResults + .pace-disclosure');
  await expect(disclosure).toContainText('How are these estimates calculated?');
  await expect(disclosure).toContainText('Nothing is uploaded');
  await expect(disclosure).toContainText('not guarantees');
  await expect(disclosure).toContainText('not investment');
  await expect(disclosure).not.toContainText('not financial advice');
  await expect(page.locator('#paceResults')).not.toContainText(/PAN|Aadhaar/);
  await expect(page.locator('#paceError')).toBeEmpty();
  expect(errors).toEqual([]);

  await audit(page, 'active goal pace');
});

test('monthly-outflow what-if changes the gap and writes no records', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await page.evaluate(async () => {
    await Promise.all([
      DataProvider.saveGoal({
        kind: 'target', name: 'Emergency fund', targetAmount: 240000, saved: 60000,
        targetDate: '2028-06-30', monthlyContribution: 2000
      }),
      DataProvider.saveAccount({ name: 'Savings bank', type: 'bank', balance: 120000 }),
      DataProvider.saveAccount({ name: 'Cash wallet', type: 'cash', balance: 10000 }),
      DataProvider.saveLoan({
        name: 'Car loan', principal: 100000, annualRate: 8, monthsRemaining: 24, monthlyEmi: 10000
      })
    ]);
  });
  await page.reload();

  const runwayGap = page.locator('[data-runway-metric="gap"]');
  await expect(runwayGap).toBeVisible();
  await expect(page.locator('#paceOutflow')).toHaveValue('60000');
  const beforeGap = money(await runwayGap.innerText());
  const before = await recordsJson(page);
  await spyOnWrites(page);

  await page.fill('#paceOutflow', '80000');
  await runPace(page);

  expect(money(await runwayGap.innerText()), 'higher essentials widen the runway gap')
    .toBeGreaterThan(beforeGap);
  await expect(page.locator('#paceError')).toBeEmpty();
  expect(await recordsJson(page), 'what-if must be device-only and unsaved').toEqual(before);
  expect(await page.evaluate(() => window.__paceWriteCalls),
    'pace planner must not call any write method').toEqual([]);
  expect(errors).toEqual([]);

  await audit(page, 'goal pace what-if');
});

test('out-of-range controls clamp visibly and later clear', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await page.reload();
  await expect(page.locator('[data-pace-runway]')).toBeVisible();

  await page.fill('#paceTargetMonths', '-5');
  await runPace(page);
  await expect(page.locator('#paceTargetMonths')).toHaveValue('1');
  await expect(page.locator('#paceError')).toContainText('was set to');
  await expect(page.locator('#paceError')).toContainText('Target months was set to 1.');

  await page.fill('#paceAnnualRate', '99');
  await runPace(page);
  await expect(page.locator('#paceAnnualRate')).toHaveValue('30');
  await expect(page.locator('#paceError')).toContainText('Assumed annual return was set to 30.');

  await page.fill('#paceTargetMonths', '12');
  await page.fill('#paceAnnualRate', '7');
  await runPace(page);
  await expect(page.locator('#paceError')).toBeEmpty();
  expect(errors).toEqual([]);

  await audit(page, 'clamped goal pace controls');
});

test('Enter refreshes locally with a disabled button during the read', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await page.reload();
  await expect(page.locator('[data-pace-runway]')).toBeVisible();

  const url = page.url();
  const before = await recordsJson(page);
  await spyOnWrites(page);
  await page.evaluate(() => {
    const original = DataProvider.getLatestSnapshot.bind(DataProvider);
    window.__paceResolveRead = null;
    DataProvider.getLatestSnapshot = () => new Promise((resolve) => {
      window.__paceResolveRead = () => {
        DataProvider.getLatestSnapshot = original;
        resolve(original());
      };
    });
  });

  const refreshed = page.evaluate(() => new Promise((resolve) =>
    document.addEventListener('vm:pace-refreshed', resolve, { once: true })));
  await page.fill('#paceOutflow', '60000');
  await page.press('#paceOutflow', 'Enter');
  await expect(page.locator('#paceRunBtn')).toBeDisabled();

  await page.evaluate(() => window.__paceResolveRead());
  await refreshed;
  await expect(page.locator('#paceRunBtn')).toBeEnabled();
  await expect(page.locator('[data-pace-runway]')).toBeVisible();
  expect(page.url(), 'Enter must not submit or navigate').toBe(url);
  expect(await recordsJson(page), 'keyboard refresh must not change records').toEqual(before);
  expect(await page.evaluate(() => window.__paceWriteCalls),
    'keyboard refresh must not call any write method').toEqual([]);
  expect(errors).toEqual([]);

  await audit(page, 'keyboard goal pace');
});

test('overdue goals and zero outflow disclose gaps without fake numbers', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await seedRecords(page);
  await page.reload();

  await page.fill('#paceOutflow', '0');
  await runPace(page);

  const overdue = page.locator('[data-pace-goal]').filter({ hasText: 'Old trip' });
  await expect(overdue).toBeVisible();
  await expect(overdue.locator('.pace-badge')).toHaveText('No date');
  await expect(page.locator('[data-pace-runway] .pace-badge')).toHaveText('Add monthly outflow');
  const resultsText = await page.locator('#paceResults').innerText();
  expect(resultsText, 'numbers must never be NaN or Infinity').not.toMatch(/NaN|Infinity/);
  await expect(page.locator('[data-pace-metric="projected"]').first()).toContainText('₹');
  await expect(page.locator('#paceSummary')).toContainText('local only');
  expect(errors).toEqual([]);

  await audit(page, 'overdue goal and zero outflow');
});

test('goal pace stays within the viewport at 390px', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedBaseline(page);
  await seedRecords(page);
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });

  await expect(page.locator('[data-pace-goal]').first()).toBeVisible();
  await expect(page.locator('[data-pace-runway]')).toBeVisible();
  for (const id of ['paceOutflow', 'paceTargetMonths', 'paceAnnualRate', 'paceRunBtn']) {
    await page.locator('#' + id).scrollIntoViewIfNeeded();
    const box = await page.locator('#' + id).boundingBox();
    expect(box, id + ' must be on screen').not.toBeNull();
    expect(box.x, id + ' must not start off-screen').toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, id + ' must not overflow the viewport')
      .toBeLessThanOrEqual(391);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'page-level horizontal overflow at 390px').toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);

  await audit(page, 'goal pace at 390px');
});

test('a transaction can be marked towards a goal, stored encrypted only', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const goalId = await page.evaluate(async () => {
    await DataProvider.saveAccount({ name: 'Salary account', type: 'bank', balance: 100000 });
    const goal = await DataProvider.saveGoal({
      kind: 'target',
      name: 'New laptop',
      targetAmount: 120000,
      saved: 0,
      targetDate: '2027-12-31',
      monthlyContribution: 5000
    });
    return goal.id;
  });
  await page.reload();

  // The goals list feeds the optional "Towards goal" select on the form.
  await page.click('#addTxBtn');
  const option = page.locator('#txGoal option').filter({ hasText: 'New laptop' });
  await expect(option).toHaveCount(1);
  await expect(option).toHaveAttribute('value', goalId);
  await page.fill('#txAmount', '5000');
  await page.fill('#txNote', 'Laptop top-up');
  await page.selectOption('#txGoal', goalId);
  await page.click('#saveTxBtn');

  const row = page.locator('.tx-row').filter({ hasText: 'Laptop top-up' });
  await expect(row.locator('.tx-goal')).toHaveText('→ New laptop');

  // The link is inside the encrypted blob: only envelope metadata is visible.
  const raw = await page.evaluate(async () => {
    const records = await Store.getAll('transactions');
    return records.map((record) => ({
      keys: Object.keys(record).sort(),
      cipherBytes: Array.from(record.ct || []).length
    }));
  });
  expect(raw).toHaveLength(1);
  expect(raw[0].keys).toEqual(['ct', 'id', 'iv', 'profileId']);
  expect(raw[0].cipherBytes).toBeGreaterThan(0);

  // Reload and edit keep the link; the stored record carries it.
  await page.reload();
  await expect(page.locator('.tx-row').filter({ hasText: 'Laptop top-up' })
    .locator('.tx-goal')).toHaveText('→ New laptop');
  await page.locator('.tx-row').filter({ hasText: 'Laptop top-up' })
    .getByRole('button', { name: /Edit transaction/ }).click();
  await expect(page.locator('#txGoal')).toHaveValue(goalId);
  await page.fill('#txAmount', '6000');
  await page.click('#saveTxBtn');
  // The save adjusts the account balance first, then writes the record; wait
  // for the re-rendered row before reading storage.
  await expect(page.locator('.tx-row').filter({ hasText: 'Laptop top-up' }))
    .toContainText('6,000');
  const linked = await page.evaluate(async () => {
    const list = await DataProvider.listTransactions();
    return list.map((txn) => ({ amount: txn.amount, linked: Boolean(txn.goalId) }));
  });
  expect(linked).toEqual([{ amount: 6000, linked: true }]);

  // Editing to "None" removes the link instead of leaving a dangling id.
  await page.locator('.tx-row').filter({ hasText: 'Laptop top-up' })
    .getByRole('button', { name: /Edit transaction/ }).click();
  await page.selectOption('#txGoal', '');
  await page.click('#saveTxBtn');
  await expect(page.locator('.tx-row').filter({ hasText: 'Laptop top-up' })
    .locator('.tx-goal')).toHaveCount(0);
  expect(await page.evaluate(async () => {
    const list = await DataProvider.listTransactions();
    return list.map((txn) => Boolean(txn.goalId));
  })).toEqual([false]);

  await audit(page, 'transaction goal link');
  expect(errors).toEqual([]);
});
