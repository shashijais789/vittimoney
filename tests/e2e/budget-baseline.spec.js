// v68 spend-based budget starting point. The card is derived only from the
// user's own last three complete months, stays read-only until the existing
// Save button, and opens an unsaved prefill through a local custom event.
// These tests seed real DataProvider records and never install a fake clock.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const ZERO_MESSAGE = 'Not enough history for a starting point.';
const COMPLETE_MESSAGE =
  'Recorded average from three complete months. A starting point you choose, not a target or advice.';
const SECRET_NOTE = 'TOPSECRET-baseline-note-4711';
const SECRET_ACCOUNT = 'Hush Hush Baseline Account 8842';
const SECRET_CATEGORY = 'TOPSECRET-baseline-category-6621';
const RAW_ID = 'RAW-ID-baseline-9931';
const CATEGORY_KEYS = ['food', 'transport', 'shopping', 'bills', 'health', 'entertainment'];
const LABELS = {
  food: 'Food & dining', transport: 'Transport', shopping: 'Shopping',
  bills: 'Bills & utilities', health: 'Health', entertainment: 'Entertainment', other: 'Other'
};
const AMOUNTS = {
  food: 300.01, transport: 60, shopping: 90.03,
  bills: 120.04, health: 30, entertainment: 150.06
};

test.use({ bypassCSP: true });

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

function expectNoExternalRequests(requests, page) {
  const origin = new URL(page.url()).origin;
  const external = requests.filter((url) => (
    !url.startsWith(origin) && !/^(about:|blob:|data:)/.test(url)
  ));
  expect(external, 'no off-origin requests').toEqual([]);
}

// Generate the fixture from the device's own local calendar; no clock is
// installed and no timer is used. Day 10 stays inside the same complete month
// whenever this suite runs.
function monthDate(offset, day) {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() + offset, day, 12, 0, 0);
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') +
    '-' + String(date.getDate()).padStart(2, '0');
}

async function completeDates(page) {
  return page.evaluate(() => [3, 2, 1].map((offset) => {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 10, 12, 0, 0);
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-10';
  }));
}

async function seedTransactions(page, records, accountName) {
  return page.evaluate(async ({ specs, name }) => {
    const account = await DataProvider.saveAccount({
      name, type: 'bank', balance: '100000'
    });
    const ids = [];
    for (const spec of specs) {
      const txn = await DataProvider.saveTransaction(
        Object.assign({ accountId: account.id }, spec));
      ids.push(txn.id);
    }
    return ids;
  }, { specs: records, name: accountName });
}

async function seedCompleteHistory(page, accountName) {
  const dates = await completeDates(page);
  const specs = [];
  dates.forEach((date) => {
    CATEGORY_KEYS.forEach((key) => {
      specs.push({
        date, type: 'expense', amount: AMOUNTS[key], category: key,
        note: 'Recorded baseline history for ' + key
      });
    });
  });
  return { dates, ids: await seedTransactions(page, specs, accountName) };
}

async function refreshBaseline(page) {
  await page.evaluate(() => document.dispatchEvent(new Event('vm:transactions-changed')));
}

async function listState(page) {
  return page.locator('#budgetBaselineList').evaluate((element) => ({
    hidden: element.hidden || getComputedStyle(element).display === 'none' ||
      getComputedStyle(element).visibility === 'hidden',
    children: element.children.length,
    text: (element.textContent || '').trim()
  }));
}

async function expectListCleared(page) {
  const state = await listState(page);
  expect(state.hidden || (state.children === 0 && state.text === ''),
    'baseline list must be hidden or empty: ' + JSON.stringify(state)).toBe(true);
}

async function formattedAmounts(page) {
  return page.evaluate((amounts) => {
    const output = {};
    Object.keys(amounts).forEach((key) => {
      output[key] = window.VittiCurrency.formatINR(amounts[key]);
    });
    return output;
  }, AMOUNTS);
}

async function savedBudget(page) {
  return page.evaluate(async () => {
    const month = window.VMBudgetMath
      ? window.VMBudgetMath.monthKey()
      : (() => {
        const now = new Date();
        return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
      })();
    return DataProvider.getBudget(month);
  });
}

async function instrumentBudgetWrites(page) {
  await page.evaluate(() => {
    window.__bbSaveBudgetCalls = 0;
    window.__bbBudgetChangedEvents = 0;
    const original = DataProvider.saveBudget;
    DataProvider.saveBudget = function (...args) {
      window.__bbSaveBudgetCalls += 1;
      return original.apply(this, args);
    };
    document.addEventListener('vm:budget-changed', () => {
      window.__bbBudgetChangedEvents += 1;
    });
  });
}

async function audit(page, label) {
  const violations = await page.evaluate(async (tags) => {
    const result = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return result.violations.map((violation) => (
      violation.id + ' (' + violation.impact + '): ' + violation.nodes.slice(0, 3).map((node) => (
        node.target.join(' ') + ' — ' + String(node.failureSummary || '').replace(/\n/g, ' ')
      )).join(' | ')
    ));
  }, AXE_TAGS);
  expect(violations.join('\n'), label + ' accessibility violations').toBe('');
}

async function expectFitsViewport(page, label) {
  const sizes = await page.evaluate(() => {
    const baseline = document.getElementById('budgetBaseline');
    return {
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      baselineScrollWidth: baseline.scrollWidth,
      baselineClientWidth: baseline.clientWidth
    };
  });
  expect(sizes.documentWidth, label + ' document overflow').toBeLessThanOrEqual(sizes.viewportWidth + 1);
  expect(sizes.baselineScrollWidth, label + ' baseline overflow')
    .toBeLessThanOrEqual(sizes.baselineClientWidth + 1);
}

test('A — honest with too little history and no apply affordance', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);

  await expect(page.locator('#budgetBaseline')).toBeVisible();
  await expect(page.locator('#budgetBaselineMessage')).toHaveText(ZERO_MESSAGE);
  await expectListCleared(page);
  await expect(page.locator('#budgetBaselineApply')).toBeHidden();

  const dates = await completeDates(page);
  await seedTransactions(page, [{
    date: dates[0], type: 'expense', amount: 250.25, category: 'food',
    note: 'One recorded month'
  }], 'Baseline history account');
  await refreshBaseline(page);

  await expect(page.locator('#budgetBaseline')).toBeVisible();
  await expect(page.locator('#budgetBaselineMessage'))
    .toHaveText('Building history — 1 of 3 complete months.');
  await expectListCleared(page);
  await expect(page.locator('#budgetBaselineApply')).toBeHidden();

  expect(errors).toEqual([]);
  expectNoExternalRequests(requests, page);
});

test('B — three complete months prefill only after explicit apply and Save', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);
  await seedCompleteHistory(page, 'Baseline complete account');
  await refreshBaseline(page);

  await expect(page.locator('#budgetBaselineMessage')).toHaveText(COMPLETE_MESSAGE);
  expect(await page.locator('#budgetBaselineList').evaluate((element) => element.children.length)).toBe(6);
  const formatted = await formattedAmounts(page);
  const listText = await page.locator('#budgetBaselineList').textContent();
  for (const key of CATEGORY_KEYS) {
    expect(listText).toContain(LABELS[key]);
    expect(listText).toContain(formatted[key]);
  }
  expect(listText).not.toContain(LABELS.other);
  const apply = page.locator('#budgetBaselineApply');
  await expect(apply).toBeVisible();
  await expect(apply).toHaveText('Use these amounts');

  await instrumentBudgetWrites(page);
  expect(await savedBudget(page)).toBeNull();
  await apply.click();

  await expect(page.locator('#budgetForm')).toBeVisible();
  const values = await page.evaluate((keys) => keys.map((key) => ({
    key, value: document.getElementById('budget_' + key).value
  })), CATEGORY_KEYS.concat(['other']));
  values.forEach(({ key, value }) => {
    if (key === 'other') {
      expect(value, 'Other must stay blank').toBe('');
    } else {
      expect(Number(value), key + ' prefill').toBe(AMOUNTS[key]);
    }
  });
  expect(await page.evaluate(() => window.__bbSaveBudgetCalls), 'no save on prefill').toBe(0);
  expect(await savedBudget(page), 'no record before Save').toBeNull();
  expect(await page.evaluate(() => window.__bbBudgetChangedEvents), 'no budget-changed on prefill').toBe(0);

  await page.locator('#saveBudgetBtn').click();
  await expect(page.locator('#budgetForm')).toBeHidden();
  expect(await page.evaluate(() => window.__bbSaveBudgetCalls), 'one explicit save').toBe(1);
  expect(await page.evaluate(() => window.__bbBudgetChangedEvents), 'one explicit budget-changed').toBe(1);
  const saved = await savedBudget(page);
  expect(saved).not.toBeNull();
  expect(Object.keys(saved.limits).sort()).toEqual(CATEGORY_KEYS.slice().sort());
  CATEGORY_KEYS.forEach((key) => expect(saved.limits[key]).toBe(AMOUNTS[key]));
  expect(saved.limits.other).toBeUndefined();

  expect(errors).toEqual([]);
  expectNoExternalRequests(requests, page);
});

test('C — ignores current, future, income and unknown rows', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);
  await seedCompleteHistory(page, 'Baseline complete account');

  const dates = await completeDates(page);
  const current = monthDate(0, 10);
  const future = monthDate(1, 10);
  await seedTransactions(page, [
    { date: current, type: 'expense', amount: 999999, category: 'food', note: SECRET_NOTE, id: RAW_ID },
    { date: dates[1], type: 'income', amount: 999999, category: 'food', note: SECRET_NOTE },
    { date: dates[2], type: 'expense', amount: 999999, category: SECRET_CATEGORY, note: SECRET_NOTE },
    { date: future, type: 'expense', amount: 999999, category: 'food', note: SECRET_NOTE }
  ], SECRET_ACCOUNT);

  await refreshBaseline(page);

  await expect(page.locator('#budgetBaselineMessage')).toHaveText(COMPLETE_MESSAGE);
  expect(await page.locator('#budgetBaselineList').evaluate((element) => element.children.length)).toBe(6);
  const formatted = await formattedAmounts(page);
  const listText = await page.locator('#budgetBaselineList').textContent();
  for (const key of CATEGORY_KEYS) {
    expect(listText).toContain(LABELS[key]);
    expect(listText).toContain(formatted[key]);
  }
  expect(listText).not.toContain(LABELS.other);

  const html = await page.locator('#budgetBaseline').evaluate((element) => element.outerHTML);
  [SECRET_NOTE, SECRET_ACCOUNT, SECRET_CATEGORY, RAW_ID, '999999', LABELS.other].forEach((needle) => {
    expect(html, 'baseline leaked: ' + needle).not.toContain(needle);
  });

  expect(errors).toEqual([]);
  expectNoExternalRequests(requests, page);
});

test('D — accessible and local-only at 390px in both states', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await createProfile(page);
  await seedCompleteHistory(page, 'Mobile baseline account');
  await refreshBaseline(page);

  await expect(page.locator('#budgetBaselineMessage')).toHaveText(COMPLETE_MESSAGE);
  await expect(page.locator('#budgetBaselineApply')).toBeVisible();
  await page.addScriptTag({ content: AXE_SOURCE });
  await audit(page, 'complete baseline at 390px');
  await expectFitsViewport(page, 'complete baseline at 390px');

  await page.locator('#budgetBaselineApply').click();
  await expect(page.locator('#budgetForm')).toBeVisible();
  await audit(page, 'prefilled budget form at 390px');
  await expectFitsViewport(page, 'prefilled budget form at 390px');

  expect(errors).toEqual([]);
  expectNoExternalRequests(requests, page);
});
