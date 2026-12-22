// Accounts and Loans `+` controls behave like Investments: in-page dialogs.

const { test, expect } = require('@playwright/test');
const { attachDiagnostics, createProfile } = require('./helpers');

async function prepareSection(page, sectionId, view) {
  await page.setViewportSize({ width: 1280, height: 600 });
  // Default: the screen that owns the section. view === 'all' keeps the
  // "All sections" stream, where more renders above the section.
  if (view !== 'all') {
    await page.evaluate((id) => window.VMScreens.activate(window.VMScreens.screenFor(id)), sectionId);
  }
  await page.evaluate((id) => {
    const section = document.getElementById(id);
    if (section) section.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, sectionId);
  const scrollY = await page.evaluate(() => window.scrollY);
  expect(scrollY).toBeGreaterThan(0);
  const anchorTop = await page.evaluate((id) => document.getElementById(id).getBoundingClientRect().top, sectionId);
  return {
    anchorTop,
    scrollY,
    url: page.url(),
    hash: await page.evaluate(() => location.hash),
    anchor: sectionId
  };
}

// The person stays where they were: the section they were working in keeps
// its place on screen. (Absolute scrollY is not the invariant: a save can
// legitimately add content above, such as a new alert.)
async function assertStable(page, state) {
  expect(page.url()).toBe(state.url);
  expect(await page.evaluate(() => location.hash)).toBe(state.hash);
  if (state.anchorTop === undefined) {
    state.anchorTop = await page.evaluate((id) => document.getElementById(id).getBoundingClientRect().top, state.anchor);
  }
  await expect.poll(
    () => page.evaluate(({ id, top }) => Math.abs(document.getElementById(id).getBoundingClientRect().top - top),
      { id: state.anchor, top: state.anchorTop }),
    { timeout: 2000 }
  ).toBeLessThanOrEqual(1);
}

test('typed section add controls are dialog buttons', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  const account = page.locator('[data-add-account="bank"]');
  expect(await account.evaluate((el) => el.tagName)).toBe('BUTTON');
  await expect(account).toHaveAttribute('aria-label', 'Add bank account');
  await expect(account).toHaveAttribute('title', 'Add bank account');
  await expect(account).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(account).not.toHaveAttribute('href');

  const loan = page.locator('[data-add-loan="home"]');
  expect(await loan.evaluate((el) => el.tagName)).toBe('BUTTON');
  await expect(loan).toHaveAttribute('aria-label', 'Add home loan');
  await expect(loan).toHaveAttribute('title', 'Add home loan');
  await expect(loan).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(loan).not.toHaveAttribute('href');

  await page.keyboard.press('Tab');
  await account.focus();
  const outline = await account.evaluate((el) => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: style.outlineWidth };
  });
  expect(outline.style).toBe('solid');
  expect(outline.width).toBe('2px');

  await page.keyboard.press('Tab');
  await account.hover();
  const hoverOutline = await account.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(hoverOutline).toBe('none');
  expect(errors).toEqual([]);
});

test('bank + opens the account modal and preserves URL, hash, scroll and focus', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const btn = page.locator('[data-add-account="bank"]');
  const state = await prepareSection(page, 'accountsSection');

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await assertStable(page, state);
  await expect(page.locator('#vmModalTitle')).toHaveText('Add bank account');
  await expect(page.locator('#accType')).toHaveValue('bank');
  await expect(page.locator('#accName')).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.click('#cancelAccountBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.locator('.vm-modal-backdrop').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.fill('#accName', 'Focused bank account');
  await page.fill('#accBalance', '50000');
  await page.click('#saveAccountBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(page.locator('#accountsList')).toContainText('Focused bank account');
  await expect(btn).toBeFocused();
  expect(errors).toEqual([]);
});

test('account modal title follows the selected type', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const btn = page.locator('[data-add-account="bank"]');

  await btn.click();
  await expect(page.locator('#vmModalTitle')).toHaveText('Add bank account');
  await page.selectOption('#accType', 'cash');
  await expect(page.locator('#vmModalTitle')).toHaveText('Add cash account');
  await expect(page.locator('#accountFormTitle')).toHaveText('Add cash account');
  await page.click('#cancelAccountBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  expect(errors).toEqual([]);
});

test('home loan + opens the loan modal and preserves URL, hash, scroll and focus', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const btn = page.locator('[data-add-loan="home"]');
  const state = await prepareSection(page, 'loansSection');

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await assertStable(page, state);
  await expect(page.locator('#vmModalTitle')).toHaveText('Add home loan');
  await expect(page.locator('#loanType')).toHaveValue('home');
  await expect(page.locator('#loanName')).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.click('#cancelLoanBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.locator('.vm-modal-backdrop').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.fill('#loanName', 'Focused home loan');
  await page.fill('#loanPrincipal', '100000');
  await page.fill('#loanRate', '8');
  await page.fill('#loanMonths', '120');
  await page.click('#saveLoanBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(page.locator('#loanList')).toContainText('Focused home loan');
  await expect(btn).toBeFocused();
  expect(errors).toEqual([]);
});

test('home loan + keeps its place in the All sections view too', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const btn = page.locator('[data-add-loan="home"]');
  const state = await prepareSection(page, 'loansSection', 'all');

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await assertStable(page, state);
  await expect(page.locator('#vmModalTitle')).toHaveText('Add home loan');
  await expect(page.locator('#loanType')).toHaveValue('home');
  await expect(page.locator('#loanName')).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.click('#cancelLoanBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.locator('.vm-modal-backdrop').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(btn).toBeFocused();

  await btn.click();
  await expect(page.locator('.vm-modal-dialog')).toBeVisible();
  await page.fill('#loanName', 'Focused home loan');
  await page.fill('#loanPrincipal', '100000');
  await page.fill('#loanRate', '8');
  await page.fill('#loanMonths', '120');
  await page.click('#saveLoanBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  await assertStable(page, state);
  await expect(page.locator('#loanList')).toContainText('Focused home loan');
  await expect(btn).toBeFocused();
  expect(errors).toEqual([]);
});

test('loan modal title follows the selected type', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const btn = page.locator('[data-add-loan="home"]');

  await btn.click();
  await expect(page.locator('#vmModalTitle')).toHaveText('Add home loan');
  await page.selectOption('#loanType', 'personal');
  await expect(page.locator('#vmModalTitle')).toHaveText('Add personal loan');
  await expect(page.locator('#loanFormTitle')).toHaveText('Add personal loan');
  await page.click('#cancelLoanBtn');
  await expect(page.locator('.vm-modal-dialog')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the add page offers a type chooser instead of an "Unknown item" dead end', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);

  // A missing type is a normal entry point: choose what to add.
  await page.goto('/dashboard/add/index.html');
  await expect(page.locator('#addTitle')).toHaveText('What do you want to add?');
  await expect(page.locator('#addForm')).toBeHidden();
  const chooser = page.locator('#addChooser');
  await expect(chooser).toBeVisible();
  // Everyday (transaction, goal) + accounts & loans (5) + investments (8).
  await expect(chooser.locator('a.add-chooser-link')).toHaveCount(15);
  await expect(chooser.locator('a.add-chooser-link').first()).toBeFocused();

  // An unknown type lands on the same chooser, not an error screen.
  await page.goto('/dashboard/add/index.html?type=spaceship');
  await expect(chooser).toBeVisible();
  await expect(page.locator('#addError')).toBeEmpty();

  // Choosing one opens the real form for that type.
  await chooser.locator('a[href="index.html?type=ppf"]').click();
  await expect(page).toHaveURL(/type=ppf/);
  await expect(page.locator('#addForm')).toBeVisible();
  await expect(page.locator('#addTitle')).toHaveText('Add PPF');
  await expect(page.locator('#addChooser')).toBeHidden();
  expect(errors).toEqual([]);
});
