const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics,
  createProfile,
  openNavMenu,
  answerConfirm,
  showAllScreens,
  lockToLogin,
  unlockProfile
} = require('./helpers');

test('fresh profile shows empty vault and the profile menu links Documents & backup', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await expect(page.locator('#addVaultBtn')).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(page.locator('#vaultList')).toContainText('No documents yet');
  // An empty vault shows no bucket sentence at all; the CSS hides the summary.
  await expect(page.locator('#vaultSummary')).toHaveText('');
  await expect(page.locator('#vaultSummary')).toBeHidden();

  await openNavMenu(page);
  const docLink = page.locator('#navMenuProfile a[href$="#screen=vault"]');
  await expect(docLink).toBeVisible();
  await expect(docLink).toHaveText('Documents & backup');
  expect(errors).toEqual([]);
});

test('add document via modal saves and returns focus', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const btn = page.locator('#addVaultBtn');
  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await expect(page.locator('#vaultFormTitle')).toHaveText('New document');
  await expect(page.locator('#vaultTitle')).toBeFocused();
  await expect(page.locator('label[for="vaultReference"]')).toContainText('(optional)');

  await page.fill('#vaultTitle', 'Passport');
  await page.selectOption('#vaultType', 'identity');
  await page.fill('#vaultReference', 'A1234567');
  // expiry offset +10 days
  const expiry = await page.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() + 10);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  });
  await page.fill('#vaultExpiry', expiry);
  await page.fill('#vaultNote', 'Drawer note');
  await page.click('#saveVaultBtn');

  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await expect(page.locator('#vaultList')).toContainText('Passport');
  await expect(page.locator('#vaultList')).toContainText('Identity');
  await expect(page.locator('#vaultList')).toContainText('A1234567');
  await expect(page.locator('#vaultList')).toContainText('Drawer note');
  await expect(page.locator('#vaultList')).toContainText('Due in 10 days');
  // Meta shows the human date and the due-soon window, not the raw ISO value,
  // and "No expiry date" appears only as the status of a document without one.
  const meta = page.locator('#vaultList .vault-item-meta');
  await expect(meta).toContainText(/Expires \d{1,2} [A-Za-z]{3} \d{4}/);
  await expect(meta).not.toContainText(expiry);
  await expect(meta).toContainText('Due-soon window: 30 days');
  await expect(page.locator('#vaultList')).not.toContainText('No expiry date');
  await expect(btn).toBeFocused();
  expect(errors).toEqual([]);
});

test('deleting a document keeps focus on the next, previous, then add button', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  await page.evaluate(async () => {
    for (const title of ['AlphaDoc', 'BetaDoc', 'GammaDoc']) {
      await DataProvider.saveDocument({
        kind: 'vault',
        title,
        docType: 'other',
        reference: '',
        expiryDate: '',
        remindDays: 30,
        note: ''
      });
    }
    document.dispatchEvent(new CustomEvent('vm:vault-changed'));
  });
  await expect(page.locator('#vaultList .vault-item')).toHaveCount(3);
  const keys = await page.locator('[data-delete-vault]').evaluateAll((els) => (
    els.map((el) => el.getAttribute('data-delete-vault'))
  ));
  const focusedDeleteKey = () => page.evaluate(() => (
    document.activeElement && document.activeElement.getAttribute('data-delete-vault')
  ));

  // First row -> the next row's Delete button.
  await page.locator('[data-delete-vault]').first().click();
  await answerConfirm(page);
  await expect(page.locator('#vaultList .vault-item')).toHaveCount(2);
  await expect.poll(focusedDeleteKey).toBe(keys[1]);

  // Last row -> the previous row's Delete button.
  await page.locator('[data-delete-vault]').last().click();
  await answerConfirm(page);
  await expect(page.locator('#vaultList .vault-item')).toHaveCount(1);
  await expect.poll(focusedDeleteKey).toBe(keys[1]);

  // Only row left -> the add button.
  await page.locator('[data-delete-vault]').first().click();
  await answerConfirm(page);
  await expect(page.locator('#vaultList')).toContainText('No documents yet');
  await expect(page.locator('#addVaultBtn')).toBeFocused();
  expect(errors).toEqual([]);
});

test('edit and delete document flow', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  // add first
  await page.click('#addVaultBtn');
  await page.fill('#vaultTitle', 'Old Doc');
  await page.selectOption('#vaultType', 'legal');
  await page.click('#saveVaultBtn');
  await expect(page.locator('#vaultList')).toContainText('Old Doc');

  // edit
  await page.locator('[data-edit-vault]').first().click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await expect(page.locator('#vaultFormTitle')).toHaveText('Edit document');
  await page.fill('#vaultTitle', 'New Doc');
  await page.selectOption('#vaultType', 'health');
  await page.fill('#vaultReference', 'REF-9');
  await page.click('#saveVaultBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await expect(page.locator('#vaultList')).toContainText('New Doc');
  await expect(page.locator('#vaultList')).toContainText('Health');
  await expect(page.locator('#vaultList')).toContainText('REF-9');
  // Saving an edit must return focus to that row's Edit button and keep it
  // there; a second refresh after the modal closes would drop focus to body.
  await expect(page.locator('[data-edit-vault]').first()).toBeFocused();

  // delete
  await page.locator('[data-delete-vault]').first().click();
  await answerConfirm(page);
  await expect(page.locator('#vaultList')).toContainText('No documents yet');
  expect(errors).toEqual([]);
});

test('expiry bands show expected labels and summary counts', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  // seed via DataProvider in page context
  await page.evaluate(async () => {
    const today = new Date();
    function fmt(d) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    const offsets = [-2, 0, 7, 90];
    const titles = ['ExpiredDoc', 'TodayDoc', 'SoonDoc', 'UpcomingDoc'];
    for (let i = 0; i < offsets.length; i++) {
      const d = new Date(today);
      d.setDate(d.getDate() + offsets[i]);
      await DataProvider.saveDocument({
        kind: 'vault',
        title: titles[i],
        docType: 'other',
        reference: '',
        expiryDate: fmt(d),
        remindDays: 30,
        note: ''
      });
    }
    await DataProvider.saveDocument({
      kind: 'vault',
      title: 'NoExpiryDoc',
      docType: 'other',
      reference: '',
      expiryDate: '',
      remindDays: 30,
      note: ''
    });
    document.dispatchEvent(new CustomEvent('vm:vault-changed'));
  });

  // wait a bit for refresh
  await page.waitForTimeout(500);
  await expect(page.locator('#vaultSummary')).toContainText('5 documents');
  await expect(page.locator('#vaultSummary')).toContainText('1 expired');
  await expect(page.locator('#vaultSummary')).toContainText('1 due today');
  await expect(page.locator('#vaultSummary')).toContainText('1 due soon');
  await expect(page.locator('#vaultSummary')).toContainText('1 upcoming');
  await expect(page.locator('#vaultSummary')).toContainText('1 without expiry');

  await expect(page.locator('#vaultList')).toContainText('Expired 2 days ago');
  await expect(page.locator('#vaultList')).toContainText('Due today');
  await expect(page.locator('#vaultList')).toContainText('Due in 7 days');
  await expect(page.locator('#vaultList')).toContainText('Expires in 90 days');
  await expect(page.locator('#vaultList')).toContainText('No expiry date');
  expect(errors).toEqual([]);
});

test('vault is encrypted at rest and not visible to another profile', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page, { name: 'VaultA', passphrase: '12345678' });

  await page.click('#addVaultBtn');
  await page.fill('#vaultTitle', 'SecretPassport');
  await page.fill('#vaultReference', 'TOPSECRET');
  await page.fill('#vaultNote', 'Hidden note');
  await page.click('#saveVaultBtn');
  await expect(page.locator('#vaultList')).toContainText('SecretPassport');

  const stored = await page.evaluate(async () => {
    const id = Auth.currentProfileId;
    const docs = await Store.getAll('documents', 'profileId', id);
    return docs.map(function (d) {
      const keys = Object.keys(d || {}).sort();
      return {
        keys,
        hasTitle: JSON.stringify(d).includes('SecretPassport'),
        hasRef: JSON.stringify(d).includes('TOPSECRET'),
        hasNote: JSON.stringify(d).includes('Hidden note')
      };
    });
  });
  expect(stored.length).toBeGreaterThan(0);
  for (const s of stored) {
    expect(s.keys).toEqual(['ct', 'id', 'iv', 'profileId']);
    expect(s.hasTitle).toBe(false);
    expect(s.hasRef).toBe(false);
    expect(s.hasNote).toBe(false);
  }

  await lockToLogin(page);
  await createProfile(page, { name: 'VaultB', passphrase: '12345678' });
  await expect(page.locator('#vaultList')).not.toContainText('SecretPassport');
  expect(errors).toEqual([]);
});

test('#screen=vault shows documentVaultSection; old accounts links to it still land there', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.goto('/dashboard/index.html#screen=vault');
  await expect(page.locator('#documentVaultSection')).toBeVisible();
  await page.goto('/dashboard/index.html#screen=overview');
  await page.goto('/dashboard/accounts/index.html#documentVaultSection');
  await expect(page.locator('#documentVaultSection')).toBeVisible();
  expect(errors).toEqual([]);
});

test('vault UI is accessible-ish at 390px with no horizontal overflow', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(scroll).toBeLessThanOrEqual(1);
  await expect(page.locator('#addVaultBtn')).toHaveAttribute('aria-haspopup', 'dialog');
  expect(errors).toEqual([]);
});
