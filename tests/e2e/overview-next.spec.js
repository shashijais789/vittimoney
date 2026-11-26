// v66 Overview next actions: two deterministic, local-only cards derived from
// counts already on the device. Section hashes open the existing Records,
// Money and Vault screens; the cards never render record content or claim a
// backup is recent.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, PROFILE, addAccount } = require('./helpers');

const AXE_SOURCE = require('fs').readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const OVERVIEW = '/dashboard/index.html#screen=overview';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SECRET_ACCOUNT = 'TopSecret Overview Account ZX-8842';
const SECRET_NOTE = 'TOPSECRET-overview-next-note-4711';
const SECRET_CATEGORY = 'TOPSECRET-overview-category-6621';
const RAW_ID = 'RAW-ID-overview-next-9931';
const SECRET_AMOUNT = 987654.321;

test.use({ bypassCSP: true });

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

async function cardText(page) {
  return (await page.locator('#overviewNextCards').textContent()) || '';
}

async function startOverview(page) {
  await createProfile(page);
  await page.goto(OVERVIEW);
  await expect(page.locator('#overviewNext')).toBeVisible();
  await expect(page.locator('#overviewNextCards .overview-next-card')).toHaveCount(2);
}

// Direct DataProvider seeding does not emit the UI's change events. Reload the
// screen hash so Overview decrypts the saved records again before assertions.
async function reloadOverview(page) {
  await page.goto(OVERVIEW);
  await page.reload();
  await expect(page.locator('#overviewNextCards .overview-next-card')).toHaveCount(2);
}

// Dates are generated in the browser so the fixture follows the device's own
// calendar; no test-side clock is installed and no data is sent anywhere.
function currentMonthDay() {
  const now = new Date();
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-01';
}

async function seedTransaction(page, date) {
  await page.evaluate(async (day) => {
    const account = await DataProvider.saveAccount({
      name: 'Overview seed account', type: 'bank', balance: '100000'
    });
    await DataProvider.saveTransaction({
      accountId: account.id, date: day, type: 'income', amount: 25000,
      category: 'salary', note: 'Overview seed income'
    });
  }, date);
}

test('a fresh profile offers the account card before the backup check', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await startOverview(page);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + PROFILE.name);
  const cards = page.locator('#overviewNextCards .overview-next-card');
  await expect(cards.nth(0)).toContainText('Add your first account');
  await expect(cards.nth(0).locator('a.card-link')).toHaveAttribute('href', '#accountsSection');
  await expect(cards.nth(1)).toContainText('Verify an encrypted backup');
  await expect(cards.nth(1).locator('a.card-link')).toHaveAttribute('href', '#backupCheckSection');
  const text = await cardText(page);
  expect(text).not.toMatch(/healthy/i);

  await cards.nth(0).locator('a.card-link').click();
  await expect(page).toHaveURL(/#accountsSection$/);
  await expect(page.locator('#accountsSection')).toBeVisible();
  await expect(page.locator('#overviewSection')).toBeHidden();
  expect(errors).toEqual([]);
});

test('an account without transactions leads to the local transaction form', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'Secret Account XYZ', balance: '100000' });
  await page.goto(OVERVIEW);
  const cards = page.locator('#overviewNextCards .overview-next-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('Record a transaction');
  await expect(cards.first().locator('a.card-link')).toHaveAttribute('href', '#transactionsSection');
  expect(await cardText(page)).not.toContain('Secret Account XYZ');
  expect(errors).toEqual([]);
});

test('a current-month transaction keeps the count-only history message', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await seedTransaction(page, await page.evaluate(currentMonthDay));
  await reloadOverview(page);

  const text = await cardText(page);
  expect(text).toContain('Keep recording cash-flow history');
  expect(text).toContain('Building history — 0 of 3 complete months.');
  expect(text).not.toMatch(/healthy/i);

  await page.locator('#overviewNextCards a.card-link').first().click();
  await expect(page.locator('#dashScreens button[data-screen="money"]'))
    .toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#cashflowHealthSection')).toBeVisible();
  await expect(page.locator('#overviewSection')).toBeHidden();
  expect(errors).toEqual([]);
});

test('three previous complete months switch the card to a local review', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const dates = await page.evaluate(() => [1, 2, 3].map((offset) => {
    const day = new Date();
    day.setDate(1);
    day.setMonth(day.getMonth() - offset);
    return day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-10';
  }));
  await page.evaluate(async (completeDates) => {
    const account = await DataProvider.saveAccount({
      name: 'Complete history account', type: 'bank', balance: '100000'
    });
    for (const day of completeDates) {
      await DataProvider.saveTransaction({
        accountId: account.id, date: day, type: 'income', amount: 100000,
        category: 'salary', note: 'Complete month income'
      });
    }
  }, dates);
  await reloadOverview(page);

  const text = await cardText(page);
  expect(text).toContain('Review cash-flow health');
  expect(text).toContain('Three complete months of recorded data are available locally.');
  expect(text).not.toMatch(/healthy/i);
  expect(errors).toEqual([]);
});

test('cards stay private, accessible, mobile-safe and strictly same-origin', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);
  const date = await page.evaluate(currentMonthDay);
  const secrets = await page.evaluate(async ({ day, name, note, category, rawId, amount }) => {
    const account = await DataProvider.saveAccount({
      name, type: 'bank', balance: String(amount)
    });
    const txn = await DataProvider.saveTransaction({
      id: rawId, accountId: account.id, date: day, type: 'expense', amount,
      category, note
    });
    return [name, note, category, rawId, String(amount), account.id, txn.id];
  }, {
    day: date, name: SECRET_ACCOUNT, note: SECRET_NOTE, category: SECRET_CATEGORY,
    rawId: RAW_ID, amount: SECRET_AMOUNT
  });
  await reloadOverview(page);

  const text = await cardText(page);
  // Prove the seeded records actually drove this render; otherwise the privacy
  // assertions could pass against the earlier empty-state cards.
  expect(text).toContain('Keep recording cash-flow history');
  for (const secret of secrets) expect(text, 'card content leaked: ' + secret).not.toContain(secret);

  await page.addScriptTag({ content: AXE_SOURCE });
  const violations = await page.evaluate(async (tags) => {
    const result = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return result.violations.map((violation) => (
      violation.id + ' (' + violation.impact + '): ' + violation.nodes.slice(0, 3).map((node) => (
        node.target.join(' ') + ' — ' + String(node.failureSummary || '').replace(/\n/g, ' ')
      )).join(' | ')
    ));
  }, AXE_TAGS);
  expect(violations.join('\n'), 'Overview accessibility violations').toBe('');

  await page.setViewportSize({ width: 390, height: 844 });
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  expect(widths.scrollWidth).toBeLessThanOrEqual(widths.innerWidth + 1);

  const origin = new URL(page.url()).origin;
  expect(requests.filter((url) => !url.startsWith(origin)), 'off-origin requests').toEqual([]);
  expect(errors).toEqual([]);
});
