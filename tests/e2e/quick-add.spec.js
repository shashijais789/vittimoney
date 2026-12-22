// Quick capture: one typed line or pasted bank SMS becomes encrypted records
// through the shared VMTxWriter path, moving the account balance exactly once.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile, addAccount, addTransaction } = require('./helpers');
const fs = require('fs');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

test.use({ serviceWorkers: 'block', bypassCSP: true });

function todayIso() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

async function storedBalance(page, name) {
  return page.evaluate(async (n) => {
    const list = await DataProvider.listAccounts();
    const a = list.find((x) => x.name === n);
    return a ? a.balance : null;
  }, name);
}

test('typing one line saves a categorised expense and moves the balance', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'HDFC Savings 1234', type: 'bank', balance: '10000' });

  await page.click('#vmQuickAddBtn');
  const dialog = page.getByRole('dialog', { name: 'Quick add' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('#qaLine')).toBeFocused();

  await page.fill('#qaLine', '250 swiggy');
  await expect(page.locator('#qaAmount')).toHaveValue('250');
  await expect(page.locator('#qaCategory')).toHaveValue('food');
  await expect(page.locator('#qaType')).toHaveValue('expense');
  await expect(page.locator('#qaDate')).toHaveValue(todayIso());
  await page.press('#qaLine', 'Enter');
  await expect(page.locator('#qaStatus')).toContainText('Saved ₹250');
  await expect(page.locator('#qaLine')).toHaveValue('');
  await expect(page.locator('#qaLine')).toBeFocused();

  // Income with a plus sign, saved from the same open dialog.
  await page.fill('#qaLine', '+85000 salary');
  await expect(page.locator('#qaType')).toHaveValue('income');
  await page.press('#qaLine', 'Enter');
  await expect(page.locator('#qaStatus')).toContainText('Saved +₹85,000');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#vmQuickAddBtn')).toBeFocused();

  expect(await storedBalance(page, 'HDFC Savings 1234')).toBe(10000 - 250 + 85000);
  await expect(page.locator('#txList')).toContainText('swiggy');
  await expect(page.locator('#txList')).toContainText(/salary/i);
  expect(errors).toEqual([]);
});

test('an edited field wins over the parsed line', async ({ page }) => {
  await createProfile(page);
  await addAccount(page, { name: 'Wallet', type: 'cash', balance: '500' });
  await page.click('#vmQuickAddBtn');
  await page.fill('#qaLine', '120 chai');
  await page.selectOption('#qaCategory', 'other');
  await page.fill('#qaLine', '120 chai stall');
  await expect(page.locator('#qaCategory')).toHaveValue('food');
  await page.selectOption('#qaCategory', 'entertainment');
  await page.click('#qaSave');
  await expect(page.locator('#qaStatus')).toContainText('Entertainment');
  const tx = await page.evaluate(async () => (await DataProvider.listTransactions())[0]);
  expect(tx.category).toBe('entertainment');
  expect(tx.note).toBe('chai stall');
});

test('pasted SMS: two new rows saved, a duplicate and an OTP left out, text never stored', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'HDFC Savings 1234', type: 'bank', balance: '20000' });
  await addAccount(page, { name: 'ICICI Card 5678', type: 'credit', balance: '0' });
  await addTransaction(page, { type: 'expense', amount: '300', category: 'entertainment', note: 'Netflix', date: '2026-12-12' });
  // The form recorded that 300 against the first account (alphabetical).
  const before = await storedBalance(page, 'HDFC Savings 1234');

  await page.click('#pasteSmsTxBtn');
  await expect(page.locator('#qaSms')).toBeFocused();
  const pasted = [
    'Rs.250.00 debited from a/c **1234 on 12-12-26 to VPA swiggy@icici (UPI Ref No 634512345678). Not you? Call 18002586161',
    'INR 2,499.00 spent on ICICI Bank Card XX5678 on 11-12-26 at FLIPKART. Avl Lmt: INR 1,00,000.00.',
    'INR 300.00 debited\nA/c no. XX1234\n12-12-26, 10:20:30\nUPI/P2M/634512345679/NETFLIX',
    '482913 is your OTP for txn of Rs 500. Do not share.'
  ].join('\n\n');
  await page.fill('#qaSms', pasted);
  await page.click('#qaSmsRead');

  const rows = page.locator('.qa-sms-row');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('.qa-sms-summary')).toContainText('Found 3 transactions');
  await expect(page.locator('.qa-sms-skipped')).toContainText('Message 4 skipped');
  await expect(rows.nth(2)).toContainText('Already recorded?');
  await expect(rows.nth(2).locator('input[type="checkbox"]')).not.toBeChecked();
  await expect(page.locator('#qaSms')).toHaveValue('');
  await expect(page.locator('#qaSmsSave')).toHaveText('Add 2 transactions');
  await page.click('#qaSmsSave');
  await expect(page.locator('.qa-sms-summary')).toHaveText('Added 2 transactions.');

  expect(await storedBalance(page, 'HDFC Savings 1234')).toBe(before - 250);
  expect(await storedBalance(page, 'ICICI Card 5678')).toBe(-2499);

  const stored = await page.evaluate(async () => {
    const all = await DataProvider.listTransactions();
    const raw = await new Promise((resolve) => {
      const req = indexedDB.open('vittimoney');
      req.onsuccess = () => {
        const tx = req.result.transaction('transactions', 'readonly');
        const r = tx.objectStore('transactions').getAll();
        r.onsuccess = () => resolve(JSON.stringify(r.result));
      };
    });
    return { notes: all.map((t) => t.note).sort(), raw, json: JSON.stringify(all) };
  });
  expect(stored.notes).toEqual(['FLIPKART', 'Netflix', 'swiggy']);
  expect(stored.json).not.toContain('634512345678');
  expect(stored.json).not.toContain('Not you');
  expect(stored.raw).not.toContain('swiggy');
  expect(errors).toEqual([]);
});

test('keyboard shortcut, hash entry and no-account state', async ({ page }) => {
  await createProfile(page);
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'Quick add' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('#qaNoAccounts')).toBeVisible();
  await expect(page.locator('#qaAddAccount')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Typing "n" in a field never opens the dialog.
  await page.click('#addAccountBtn');
  await page.fill('#accName', 'new bank');
  await expect(dialog).toBeHidden();
  await page.fill('#accBalance', '100');
  await page.click('#saveAccountBtn');
  await expect(page.locator('#accountsList')).toContainText('new bank');

  await page.goto('/dashboard/index.html#quick-add');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#qaLine')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(new URL(page.url()).hash).toBe('');

  await page.keyboard.press('Control+k');
  await expect(dialog).toBeVisible();
});

test('quick add fits a 360px phone and passes axe', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await createProfile(page);
  await addAccount(page, { name: 'HDFC Savings 1234', type: 'bank', balance: '1000' });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await expect(page.locator('#vmQuickAddBtn')).toBeHidden();
  await expect(page.locator('#vmQuickAddFab')).toBeVisible();
  await page.click('#vmQuickAddFab');
  await page.fill('#qaLine', '1.2k petrol yesterday');
  await page.click('#qaTabSms');
  await page.fill('#qaSms', 'Rs.250.00 debited from a/c **1234 on 12-12-26 to VPA swiggy@icici.');
  await page.click('#qaSmsRead');
  await expect(page.locator('.qa-sms-row')).toHaveCount(1);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.addScriptTag({ content: AXE_SOURCE });
  const violations = await page.evaluate(async () => {
    const r = await window.axe.run(document.querySelector('.vm-modal-dialog'), {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return r.violations.map((v) => v.id + ': ' + v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | '));
  });
  expect(violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#vmQuickAddFab')).toBeFocused();
});

test('the Add page offers quick add first', async ({ page }) => {
  await createProfile(page);
  await addAccount(page, { name: 'Bank', type: 'bank', balance: '1000' });
  await page.goto('/dashboard/add/index.html');
  await expect(page.locator('.add-quick')).toBeVisible();
  await page.getByRole('button', { name: 'Paste bank SMS' }).click();
  await expect(page.getByRole('dialog', { name: 'Quick add' })).toBeVisible();
  await expect(page.locator('#qaSms')).toBeFocused();
});

test.describe('share target', () => {
  test.use({ serviceWorkers: 'allow' });

  test('text shared into the app is handed to Quick add by the service worker, never the network', async ({ context, page }) => {
    const errors = attachDiagnostics(page);
    await createProfile(page);
    await addAccount(page, { name: 'HDFC Savings 1234', type: 'bank', balance: '10000' });
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15_000 });

    // Nothing about the share may reach the server: watch every network request.
    const leaked = [];
    await context.route('**/*', async (route) => {
      const req = route.request();
      if (req.method() === 'POST' || /share/.test(req.url())) leaked.push(req.method() + ' ' + req.url());
      await route.continue();
    });

    // What Android does for a share: a multipart POST navigation.
    await page.evaluate(() => {
      const form = document.createElement('form');
      form.method = 'POST';
      form.enctype = 'multipart/form-data';
      form.action = '/dashboard/share-target';
      const field = document.createElement('textarea');
      field.name = 'text';
      field.value = 'Rs.250.00 debited from a/c **1234 on 12-12-26 to VPA swiggy@icici (UPI Ref No 634512345678).';
      form.appendChild(field);
      document.body.appendChild(form);
      form.submit();
    });
    await expect(page.getByRole('dialog', { name: 'Quick add' })).toBeVisible();
    await expect(page.locator('#qaPanelSms')).toBeVisible();
    await expect(page.locator('.qa-sms-row')).toHaveCount(1);
    await expect(page.locator('.qa-sms-row')).toContainText('swiggy');
    // The token never stays in the address bar.
    expect(new URL(page.url()).hash).toBe('');
    expect(leaked).toEqual([]);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  });
});

test('Quick add undo removes the record and restores the balance', async ({ page }) => {
  await createProfile(page);
  await addAccount(page, { name: 'Wallet', type: 'cash', balance: '1000' });
  await page.click('#vmQuickAddBtn');
  await page.fill('#qaLine', '250 swiggy');
  await page.press('#qaLine', 'Enter');
  await expect(page.locator('#qaUndo')).toBeVisible();
  expect(await storedBalance(page, 'Wallet')).toBe(750);
  await page.click('#qaUndo');
  await expect(page.locator('#qaStatus')).toHaveText('Removed that transaction and restored the balance.');
  await expect(page.locator('#qaUndo')).toBeHidden();
  expect(await storedBalance(page, 'Wallet')).toBe(1000);
  expect(await page.evaluate(async () => (await DataProvider.listTransactions()).length)).toBe(0);

  await page.click('#qaTabSms');
  await page.fill('#qaSms', 'Rs 100 debited from a/c XX9999 on 01-12-26 to VPA chai@ybl.\n\nRs 200 debited from a/c XX9999 on 02-12-26 to VPA dominos@ybl.');
  await page.click('#qaSmsRead');
  await page.click('#qaSmsSave');
  await expect(page.locator('.qa-sms-summary')).toHaveText('Added 2 transactions.');
  expect(await storedBalance(page, 'Wallet')).toBe(700);
  await page.click('#qaSmsUndo');
  await expect(page.locator('.qa-sms-summary')).toHaveText('Removed 2 transactions and restored balances.');
  expect(await storedBalance(page, 'Wallet')).toBe(1000);
});

test('an SMS backup file is read on the device and its received days are kept', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await addAccount(page, { name: 'HDFC Savings 1234', type: 'bank', balance: '10000' });
  const nov3 = new Date(2026, 10, 3, 10, 0).getTime();
  const dec1 = new Date(2026, 11, 1, 9, 0).getTime();
  const xml = `<?xml version="1.0" encoding="UTF-8"?><smses count="4">
    <sms address="AD-HDFCBK" date="${nov3}" type="1" body="Rs.300.00 debited from a/c **1234 to VPA zomato@hdfc (UPI Ref No 1)." />
    <sms address="AD-HDFCBK" date="${dec1}" type="1" body="Your OTP is 448812. Do not share." />
    <sms address="Mom" date="${dec1}" type="1" body="Call me" />
    <sms address="Me" date="${dec1}" type="2" body="Rs 999 debited from a/c 1234 sent by me" />
  </smses>`;
  await page.click('#vmQuickAddBtn');
  await page.click('#qaTabSms');
  let uploaded = false;
  page.on('request', (req) => { if (req.method() !== 'GET') uploaded = true; });
  await page.setInputFiles('#qaSmsFile', { name: 'sms.xml', mimeType: 'text/xml', buffer: Buffer.from(xml) });
  await expect(page.locator('.qa-sms-row')).toHaveCount(1);
  await expect(page.locator('.qa-sms-row')).toContainText('zomato');
  await expect(page.locator('.qa-sms-row')).toContainText('3 Nov');
  await expect(page.locator('.qa-sms-skipped')).toHaveText('1 OTP or security, 1 non-transaction skipped.');
  await page.click('#qaSmsSave');
  await expect(page.locator('.qa-sms-summary')).toHaveText('Added 1 transaction.');
  const tx = await page.evaluate(async () => (await DataProvider.listTransactions())[0]);
  expect(tx.date).toBe('2026-11-03');
  expect(JSON.stringify(tx)).not.toContain('UPI Ref');
  expect(uploaded).toBe(false);

  await page.setInputFiles('#qaSmsFile', { name: 'bad.xml', mimeType: 'text/xml', buffer: Buffer.from('<not xml') });
  await expect(page.locator('#qaSmsError')).toContainText('could not be read as an SMS backup');
  expect(errors).toEqual([]);
});
