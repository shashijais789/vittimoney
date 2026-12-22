// Household preview is decrypt-only and in-memory. These tests merge two
// encrypted backups of the same profile (the second contains one extra account
// and transaction), then check that the overlap is reported, aggregate figures
// are shown, no sensitive text appears, and every IndexedDB store is untouched.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, stubExternal, createProfile
} = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const STORE_NAMES = [
  'profiles', 'accounts', 'transactions', 'loans', 'goals', 'settings',
  'calculatorRuns', 'sips', 'budgets', 'holdings', 'documents',
  'snapshots', 'categoryRules', 'reports', 'analyticsConsent', 'analyticsEvents'
];
const FILE_A = 'household-alpha-secret-backup.json';
const FILE_B = 'household-beta-secret-backup.json';
const NOTE_A = 'Shared grocery narration';
const NOTE_B = 'Shared salary narration';
const NAME_A = 'Household Shared Account';
const NAME_B = 'Household Extra Account';
const WRONG_SECRET = 'not-the-passphrase';
// One fixed clock for both the expected and UI merges avoids month-boundary flakes.
const FIXED_NOW = '2026-11-15T00:00:00.000Z';
const MONEY_KEYS = new Set([
  'assets', 'liabilities', 'netWorth', 'bankCash',
  'monthlyIncome', 'monthlyExpense', 'netCashFlow'
]);
const SUMMARY_KEYS = [
  'accountCount', 'transactionCount', 'loanCount', 'goalCount', 'holdingCount',
  'duplicateCount', 'assets', 'liabilities', 'netWorth', 'bankCash',
  'monthlyIncome', 'monthlyExpense', 'netCashFlow'
];

test.use({ bypassCSP: true });

async function ready(page) {
  await stubExternal(page);
  const errors = attachDiagnostics(page);
  // createProfile completes onboarding with the approved Shashi / 12345678
  // credentials; there is no recovery screen any more.
  await createProfile(page);
  return errors;
}

async function auditHousehold(page) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run(
    document.getElementById('householdSection'),
    { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } }
  ));
  const summary = results.violations.map((v) => (
    v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 3).map((n) => (
      n.target.join(' ') + ' — ' + String(n.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, 'household accessibility violations:\n' + summary).toBe('');
}

async function storeCounts(page) {
  return page.evaluate(async (names) => {
    await Store.open();
    const counts = {};
    for (const name of names) counts[name] = (await Store.getAll(name)).length;
    return counts;
  }, STORE_NAMES);
}

// Backup A holds one account and one expense. Backup B is exported after one
// more account and income are saved. Both also contain the seeded onboarding
// records, which are counted as overlap by the in-memory merge.
async function seedBackups(page) {
  const first = await page.evaluate(async () => {
    const account = await DataProvider.saveAccount({
      name: 'Household Shared Account', type: 'bank', balance: '100000'
    });
    await DataProvider.saveTransaction({
      type: 'expense', amount: '1500', category: 'food',
      note: 'Shared grocery narration', date: '2026-11-01', accountId: account.id
    });
    return account.id;
  });
  const backupA = await page.evaluate(() => DataProvider.exportEncryptedBackup());

  const second = await page.evaluate(async () => {
    const account = await DataProvider.saveAccount({
      name: 'Household Extra Account', type: 'bank', balance: '25000'
    });
    await DataProvider.saveTransaction({
      type: 'income', amount: '90000', category: 'salary',
      note: 'Shared salary narration', date: '2026-11-02', accountId: account.id
    });
    return account.id;
  });
  const backupB = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  return { backupA, backupB, ids: [first, second] };
}

async function uploadPair(page, { backupA, backupB, secretA = PROFILE.passphrase, secretB = PROFILE.passphrase }) {
  await page.setInputFiles('#householdFileA', {
    name: FILE_A, mimeType: 'application/json', buffer: Buffer.from(backupA, 'utf8')
  });
  await page.setInputFiles('#householdFileB', {
    name: FILE_B, mimeType: 'application/json', buffer: Buffer.from(backupB, 'utf8')
  });
  await page.fill('#householdSecretA', secretA);
  await page.fill('#householdSecretB', secretB);
}

async function metricNumber(page, key) {
  const text = await page.locator(`[data-household-metric="${key}"]`).textContent();
  return String(text).replace(/[^0-9.-]/g, '');
}

// Derive the displayed figures from the locked decrypt and merge contracts.
// This keeps the UI test independent of incidental seeded-profile counts and
// of merge implementation changes that have their own unit suite.
async function expectedSummary(page, backupA, backupB) {
  return page.evaluate(async ({ first, second, secret, now }) => {
    const payloadA = await DataProvider.decodeEncryptedBackup(first, secret);
    const payloadB = await DataProvider.decodeEncryptedBackup(second, secret);
    return window.VMHouseholdMerge.merge(payloadA, payloadB, {
      now, months: 6
    }).summary;
  }, { first: backupA, second: backupB, secret: PROFILE.passphrase, now: FIXED_NOW });
}

// The UI creates its own Date; pin it to the same instant used for the expected
// aggregate so both sides of the assertion are deterministic.
async function pinUiClock(page) {
  await page.evaluate((now) => {
    const merge = window.VMHouseholdMerge.merge;
    window.VMHouseholdMerge.merge = (a, b, options) => merge(a, b, Object.assign({}, options, { now }));
  }, FIXED_NOW);
}

function expectedMetric(summary, key) {
  return MONEY_KEYS.has(key)
    // Whole rupees display without ".00" (VittiCurrency rule).
    ? (Number.isInteger(Math.round(Number(summary[key]) * 100) / 100)
      ? String(Math.round(Number(summary[key])))
      : Number(summary[key]).toFixed(2))
    : String(summary[key]);
}

async function assertNoSensitiveText(page, ids) {
  const text = await page.evaluate(() => document.body.textContent || '');
  expect(text).not.toContain(FILE_A);
  expect(text).not.toContain(FILE_B);
  expect(text).not.toContain(PROFILE.passphrase);
  expect(text).not.toContain(NOTE_A);
  expect(text).not.toContain(NOTE_B);
  expect(text).not.toContain(NAME_A);
  expect(text).not.toContain(NAME_B);
  for (const id of ids) expect(text).not.toContain(id);
}

test('household preview merges two backups in memory and writes nothing', async ({ page }) => {
  const errors = await ready(page);
  const { backupA, backupB, ids } = await seedBackups(page);
  const before = await storeCounts(page);
  const expected = await expectedSummary(page, backupA, backupB);
  expect(expected.duplicateCount).toBeGreaterThan(0);
  await pinUiClock(page);

  await expect(page.locator('#householdResults')).toBeHidden();
  await expect(page.locator('#dashRail a[href="#householdSection"]'))
    .toHaveText('Household preview');
  await uploadPair(page, { backupA, backupB });
  await page.click('#householdPreviewBtn');
  await expect(page.locator('#householdPreviewBtn')).toBeDisabled();
  await expect(page.locator('#householdResults')).toBeVisible();
  await expect(page.locator('#householdPreviewBtn')).toBeEnabled();

  for (const key of SUMMARY_KEYS) {
    expect(await metricNumber(page, key), key).toBe(expectedMetric(expected, key));
  }
  await expect(page.locator('#householdError')).toBeEmpty();
  await expect(page.locator('#householdStatus')).toContainText('Nothing was saved');

  await assertNoSensitiveText(page, ids);
  expect(await storeCounts(page)).toEqual(before);
  expect(errors).toEqual([]);
  await auditHousehold(page);
});

test('wrong secret shows a generic error and writes nothing', async ({ page }) => {
  const errors = await ready(page);
  const { backupA, backupB, ids } = await seedBackups(page);
  const before = await storeCounts(page);

  await uploadPair(page, { backupA, backupB, secretB: WRONG_SECRET });
  await page.click('#householdPreviewBtn');
  await expect(page.locator('#householdError')).toContainText('Household preview could not be created');
  await expect(page.locator('#householdResults')).toBeHidden();
  await expect(page.locator('#householdStatus')).toBeEmpty();
  await expect(page.locator('#householdPreviewBtn')).toBeEnabled();

  await assertNoSensitiveText(page, ids);
  const text = await page.evaluate(() => document.body.textContent || '');
  expect(text).not.toContain(WRONG_SECRET);
  expect(await storeCounts(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('clear removes the preview, inputs and all in-memory state', async ({ page }) => {
  const errors = await ready(page);
  const { backupA, backupB, ids } = await seedBackups(page);
  const before = await storeCounts(page);

  await uploadPair(page, { backupA, backupB });
  await page.click('#householdPreviewBtn');
  await expect(page.locator('#householdResults')).toBeVisible();
  await page.click('#householdClearBtn');

  await expect(page.locator('#householdResults')).toBeHidden();
  await expect(page.locator('#householdMetrics')).toBeEmpty();
  await expect(page.locator('#householdBreakdown')).toBeEmpty();
  await expect(page.locator('#householdError')).toBeEmpty();
  await expect(page.locator('#householdStatus')).toBeEmpty();
  await expect(page.locator('#householdPreviewBtn')).toBeEnabled();
  expect(await page.evaluate(() => document.getElementById('householdFileA').value)).toBe('');
  expect(await page.evaluate(() => document.getElementById('householdFileB').value)).toBe('');
  expect(await page.locator('#householdSecretA').inputValue()).toBe('');
  expect(await page.locator('#householdSecretB').inputValue()).toBe('');

  await assertNoSensitiveText(page, ids);
  expect(await storeCounts(page)).toEqual(before);
  expect(errors).toEqual([]);
});
