// Automated accessibility gate. axe-core is injected from the local
// node_modules copy; CSP is bypassed only in this test context so the
// application itself keeps its strict production CSP.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { createProfile, addAccount } = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BANK_CSV = [
  'Date,Description,Debit,Credit,Balance',
  '2026-11-02,Coffee shop,250,,99750',
].join('\n');

test.use({ bypassCSP: true });

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  }));
  const summary = results.violations.map((v) => (
    v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 3).map((n) => (
      n.target.join(' ') + ' — ' + String(n.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

test.describe('accessibility', () => {
  test.beforeEach(async ({ page }) => {
    await createProfile(page);
  });

  test('dashboard is accessible in light and dark themes', async ({ page }) => {
    await addAccount(page, { name: 'Accessible Account', balance: '100000' });
    await page.click('#btn-light');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.waitForTimeout(250); // let nav colour transitions settle before sampling contrast
    await audit(page, 'light dashboard');

    await page.click('#btn-dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.waitForTimeout(250);
    await audit(page, 'dark dashboard');
  });

  test('import flow is accessible on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await addAccount(page, { name: 'Mobile Access Account', balance: '100000' });
    await page.click('#importTxBtn');
    await page.setInputFiles('#statementFile', {
      name: 'mobile.csv', mimeType: 'text/csv', buffer: Buffer.from(BANK_CSV),
    });
    await expect(page.locator('#importStatusMsg')).toContainText('Parsed bank-csv');
    await audit(page, 'mobile import');
  });
});
