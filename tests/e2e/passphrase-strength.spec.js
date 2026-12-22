// Passphrase strength: the create screen gives a client-side strength band and
// states the consequence. The meter is advisory only — it never blocks what the
// data layer accepts, and it never stores or sends the secret.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, stubExternal } = require('./helpers');

async function openCreate(page) {
  await stubExternal(page);
  await page.goto('/login/index.html');
  await page.click('#showCreate');
  await expect(page.locator('#createForm')).toBeVisible();
}

test('strength meter tracks the typed passphrase and announces the band', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await openCreate(page);

  const meter = page.locator('#passMeter');
  const label = page.locator('#passMeterLabel');

  // Nothing shown before the user types.
  await expect(meter).toBeHidden();

  // Below the minimum length.
  await page.fill('#newPass', 'abc');
  await expect(meter).toBeVisible();
  await expect(label).toContainText(/at least 8 characters/i);
  await expect(page.locator('#passMeterFill')).toHaveAttribute('data-band', 'too-short');

  // Minimum length but one character class.
  await page.fill('#newPass', 'abcdefgh');
  await expect(label).toContainText(/weak/i);
  await expect(page.locator('#passMeterFill')).toHaveAttribute('data-band', 'weak');

  // Longer with varied classes.
  await page.fill('#newPass', 'Abcdefgh1234!');
  await expect(label).toContainText(/strong/i);
  await expect(page.locator('#passMeterFill')).toHaveAttribute('data-band', 'strong');

  // Clear the field: the meter hides again.
  await page.fill('#newPass', '');
  await expect(meter).toBeHidden();

  // The signal is text in a live region, not colour alone.
  await expect(label).toHaveAttribute('role', 'status');
  await expect(label).toHaveAttribute('aria-live', 'polite');

  expect(errors).toEqual([]);
});

test('the typed passphrase is never written to browser storage', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await openCreate(page);

  const secret = 'Un1que-Str0ng-Passphrase!';
  await page.fill('#newPass', secret);
  await page.fill('#newPass2', secret);
  await expect(page.locator('#passMeterLabel')).toContainText(/strong/i);

  const stored = await page.evaluate(() => {
    const dump = (store) => {
      const out = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        out.push(key + '=' + store.getItem(key));
      }
      return out.join('\n');
    };
    return dump(localStorage) + '\n' + dump(sessionStorage);
  });
  expect(stored).not.toContain(secret);

  expect(errors).toEqual([]);
});
