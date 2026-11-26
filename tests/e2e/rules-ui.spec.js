// Categorisation rules UI is local, explicit and encrypted. These tests check
// honest empty states, local validation, priority ordering, enabled toggles,
// controlled deletion, keyboard saving and the shared import-rule controls.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, stubExternal } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const EMPTY = 'No rules yet. Add a rule to suggest categories from statement text.';
const PATTERN_ERROR = 'Enter statement text of 1 to 80 characters.';
const CATEGORY_ERROR = 'Choose a category.';
const PRIORITY_ERROR = 'Priority must be a whole number from 0 to 100.';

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

// attachDiagnostics() auto-accepts dialogs; these tests own their confirmations
// so the cancel path can be exercised explicitly.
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

async function spyOnWrites(page) {
  await page.evaluate(() => {
    const names = Object.keys(DataProvider).filter((name) =>
      /^(save|delete|commit|rollback|approve|create|finish|unlock|import)/.test(name));
    window.__ruleWriteCalls = [];
    names.forEach((name) => {
      const original = DataProvider[name];
      if (typeof original !== 'function') return;
      DataProvider[name] = function (...args) {
        window.__ruleWriteCalls.push(name);
        return original.apply(this, args);
      };
    });
  });
}

async function savedRules(page) {
  return page.evaluate(() => window.DataProvider.listCategoryRules());
}

async function saveRule(page, { pattern, category = 'salary', type = 'income', priority = '0' }) {
  await page.fill('#rulePattern', pattern);
  await page.selectOption('#ruleCategory', category);
  await page.selectOption('#ruleType', type);
  await page.fill('#rulePriority', String(priority));
  await page.click('#ruleSaveBtn');
  await expect(page.locator('#ruleStatus')).toHaveText(
    'Saved locally · encrypted on this device');
}

test('empty rules section is honest, labelled and accessible', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.reload();

  await expect(page.locator('#rulesSection .section-label')).toHaveText('Categorisation rules');
  await expect(page.locator('#rulesSection > .dash-card-sub'))
    .toHaveText('Local, literal text matches');
  await expect(page.locator('#rulesHint')).toContainText('Local, literal text matches');
  await expect(page.locator('#ruleList')).toContainText(EMPTY);
  await expect(page.locator('#ruleList .empty-state')).toHaveCount(1);
  await expect(page.locator('#ruleError')).toBeEmpty();
  await expect(page.locator('#ruleStatus')).toBeEmpty();
  await expect(page.locator('.rule-item')).toHaveCount(0);
  await expect(page.locator('#dashRail a[href="#rulesSection"]'))
    .toHaveText('Categorisation rules');
  await expect(page.locator('#ruleCategory option[value="salary"]')).toHaveText('Salary');
  await expect(page.locator('#ruleType option[value="any"]')).toHaveText('Any type');
  await expect(page.locator('#ruleType option[value="income"]')).toHaveText('Income only');
  await expect(page.locator('#ruleType option[value="expense"]')).toHaveText('Expense only');
  await expect(page.locator('#rulePriority')).toHaveValue('0');
  await expect(page.locator('.rule-disclosure')).toContainText('How rules work');
  await expect(page.locator('.rule-disclosure')).toContainText('case-insensitively');
  await expect(page.locator('.rule-disclosure')).toContainText('not a regular expression');
  await expect(page.locator('.rule-disclosure')).toContainText('never uploaded');
  expect(await savedRules(page)).toEqual([]);
  expect(errors).toEqual([]);

  await audit(page, 'empty categorisation rules');
});

test('saved rules are listed by priority and survive a reload', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.reload();

  await saveRule(page, {
    pattern: 'Salary credit', category: 'salary', type: 'income', priority: '50'
  });
  await expect(page.locator('.rule-item')).toHaveCount(1);
  await saveRule(page, {
    pattern: 'Coffee shop', category: 'food', type: 'expense', priority: '10'
  });
  await expect(page.locator('.rule-item')).toHaveCount(2);

  const rows = page.locator('.rule-item');
  await expect(rows.nth(0)).toContainText(/salary credit/i);
  await expect(rows.nth(1)).toContainText(/coffee shop/i);
  await expect(rows.nth(0)).toContainText('Priority 50');
  await expect(rows.nth(1)).toContainText('Priority 10');
  await expect(rows.nth(0)).toContainText('Income only');
  await expect(rows.nth(1)).toContainText('Expense only');
  await expect(rows.nth(0)).toHaveAttribute('data-rule-id', /.+/);

  const stored = await savedRules(page);
  expect(stored).toHaveLength(2);
  expect(stored.map((rule) => rule.priority).sort((a, b) => b - a)).toEqual([50, 10]);
  expect(stored.every((rule) => rule.pattern && rule.category && rule.id)).toBe(true);

  await page.reload();
  await expect(page.locator('.rule-item')).toHaveCount(2);
  await expect(page.locator('.rule-item').first()).toContainText(/salary credit/i);
  expect(errors).toEqual([]);

  await audit(page, 'saved categorisation rules');
});

test('invalid inputs show local errors and call no write method', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.reload();
  await spyOnWrites(page);

  await page.fill('#rulePattern', '   ');
  await page.selectOption('#ruleCategory', 'salary');
  await page.click('#ruleSaveBtn');
  await expect(page.locator('#ruleError')).toHaveText(PATTERN_ERROR);

  await page.evaluate(() => {
    document.getElementById('rulePattern').value = 'x'.repeat(81);
  });
  await page.click('#ruleSaveBtn');
  await expect(page.locator('#ruleError')).toHaveText(PATTERN_ERROR);

  await page.fill('#rulePattern', 'Salary credit');
  await page.selectOption('#ruleCategory', '');
  await page.click('#ruleSaveBtn');
  await expect(page.locator('#ruleError')).toHaveText(CATEGORY_ERROR);

  await page.selectOption('#ruleCategory', 'salary');
  await page.fill('#rulePriority', '7.5');
  await page.click('#ruleSaveBtn');
  await expect(page.locator('#ruleError')).toHaveText(PRIORITY_ERROR);
  await page.fill('#rulePriority', '101');
  await page.click('#ruleSaveBtn');
  await expect(page.locator('#ruleError')).toHaveText(PRIORITY_ERROR);

  await expect(page.locator('#ruleStatus')).toBeEmpty();
  await expect(page.locator('#ruleList .empty-state')).toHaveText(EMPTY);
  expect(await page.evaluate(() => window.__ruleWriteCalls)).toEqual([]);
  expect(await savedRules(page)).toEqual([]);
  expect(errors).toEqual([]);

  await audit(page, 'invalid categorisation rule inputs');
});

test('enabled toggle writes an explicit update and survives reload', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.reload();
  await saveRule(page, { pattern: 'Salary credit' });
  await expect(page.locator('.rule-item')).toHaveCount(1);

  const toggle = page.locator('.rule-item .rule-enabled-toggle');
  await expect(toggle).toBeChecked();
  await expect(toggle).toHaveAttribute('aria-label', /Disable rule for/i);
  await toggle.uncheck();
  await expect(page.locator('#ruleStatus')).toHaveText('Rule updated · local only');
  await expect(page.locator('.rule-item .rule-enabled-toggle')).not.toBeChecked();
  expect((await savedRules(page))[0].enabled).toBe(false);

  await page.reload();
  await expect(page.locator('.rule-item .rule-enabled-toggle')).not.toBeChecked();
  await expect(page.locator('.rule-item .rule-enabled-toggle'))
    .toHaveAttribute('aria-label', /Enable rule for/i);
  await page.locator('.rule-item .rule-enabled-toggle').check();
  await expect(page.locator('#ruleStatus')).toHaveText('Rule updated · local only');
  expect((await savedRules(page))[0].enabled).toBe(true);
  expect(errors).toEqual([]);

  await audit(page, 'enabled categorisation rule toggle');
});

test('delete confirms first and cancelling writes nothing', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.reload();
  await saveRule(page, { pattern: 'Salary credit' });
  await expect(page.locator('.rule-item')).toHaveCount(1);

  const dialogs = watchDialogs(page);
  await spyOnWrites(page);

  const cancelled = dialogs.next();
  await page.locator('[data-rule-delete]').click();
  await cancelled;
  expect(dialogs.messages[0]).toContain('Delete this');
  await expect(page.locator('.rule-item')).toHaveCount(1);
  expect(await page.evaluate(() => window.__ruleWriteCalls),
    'a cancelled delete must not write').toEqual([]);

  dialogs.acceptNext();
  const accepted = dialogs.next();
  await page.locator('[data-rule-delete]').click();
  await accepted;
  await expect(page.locator('.rule-item')).toHaveCount(0);
  await expect(page.locator('#ruleList .empty-state')).toHaveText(EMPTY);
  await expect(page.locator('#ruleStatus')).toHaveText('Rule deleted · local only');
  await expect(page.locator('#ruleError')).toBeEmpty();
  expect(dialogs.messages).toHaveLength(2);
  expect(await page.evaluate(() => window.__ruleWriteCalls))
    .toEqual(['deleteCategoryRule']);
  expect(await savedRules(page)).toEqual([]);
  expect(errors).toEqual([]);

  await audit(page, 'deleted categorisation rule');
});

test('Enter in statement text saves without navigating', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.reload();
  const url = page.url();

  await page.fill('#rulePattern', 'Salary credit');
  await page.selectOption('#ruleCategory', 'salary');
  await page.fill('#rulePriority', '25');
  await page.press('#rulePattern', 'Enter');

  await expect(page.locator('.rule-item')).toHaveCount(1);
  await expect(page.locator('#ruleStatus')).toHaveText(
    'Saved locally · encrypted on this device');
  expect(page.url()).toBe(url);
  expect((await savedRules(page)).map((rule) => rule.priority)).toEqual([25]);
  expect(errors).toEqual([]);

  await audit(page, 'keyboard rule save');
});

test('import actions expose shared rule controls before any rows are parsed', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.click('#importTxBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();

  await expect(page.locator('#applyRulesBtn')).toHaveText('Apply saved rules');
  await expect(page.locator('#applyRulesBtn')).toBeDisabled();
  await expect(page.locator('#undoRulesBtn')).toHaveText('Undo rule changes');
  await expect(page.locator('#undoRulesBtn')).toBeHidden();
  await expect(page.locator('#importRulesHint')).toContainText('suggestions');
  await expect(page.locator('#importRulesHint')).toContainText(
    'Nothing is saved until you choose Save');

  await spyOnWrites(page);
  await page.evaluate(() => document.getElementById('applyRulesBtn').click());
  await page.evaluate(() => document.getElementById('undoRulesBtn').click());
  expect(await page.evaluate(() => window.__ruleWriteCalls),
    'rule buttons must not write before rows are parsed').toEqual([]);
  expect(errors).toEqual([]);

  await audit(page, 'shared import rule controls');
});
