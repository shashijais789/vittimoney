// helpers.js — shared setup for the VittiMoney Playwright suites.
// Uses an isolated browser context per test, so the real browser profile and
// any existing local data are never touched.

const { expect } = require('@playwright/test');

const PROFILE = Object.freeze({ name: 'Shashi', passphrase: '12345678' });

function attachDiagnostics(page) {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push('Uncaught error: ' + err.message));
  // Safety net only: v103 moved every confirm() to the in-page VMModal, so a
  // native dialog here would be a regression. Accept it so a failure points at
  // the missing dialog assertion instead of hanging the run.
  page.on('dialog', (dialog) => dialog.accept());
  return errors;
}

// v103 replaced native confirm() with VMModal.confirm(). Tests drive the real
// in-page dialog: assert what the person is asked, then accept or cancel.
function confirmPanel(page) {
  return page.locator('.vm-confirm');
}

async function confirmMessage(page) {
  const panel = confirmPanel(page);
  await expect(panel).toBeVisible();
  return panel.locator('.vm-confirm-message').innerText();
}

async function answerConfirm(page, { accept = true } = {}) {
  const panel = confirmPanel(page);
  await expect(panel).toBeVisible();
  await panel.locator(accept ? '.vm-confirm-accept' : '.vm-confirm-cancel').click();
  await expect(panel).toHaveCount(0);
}

// v64 ships both fonts from same-origin assets/fonts/*.woff2, so there are no
// third-party hosts left to stub or block. Kept as an async no-op accepting
// `page` so existing suites can keep the call without churn; zero off-origin
// requests are now asserted directly in the specs instead.
async function stubExternal(page) {
  // Intentionally empty.
}

// The one-time phrase is no longer shown in the UI. Profile creation still
// generates it internally for encrypted-backup compatibility, so tests that
// exercise backup phrase decoding capture it from the facade result instead of
// depending on a removed screen.
async function captureRecoveryPhrase(page) {
  await page.evaluate(() => {
    const original = DataProvider.createProfile;
    DataProvider.createProfile = async function (...args) {
      const created = await original.apply(this, args);
      try { sessionStorage.setItem('vm_test_recovery_phrase', created.recoveryPhrase); } catch (e) { /* storage blocked */ }
      return created;
    };
  });
}

async function capturedRecoveryPhrase(page) {
  const phrase = await page.evaluate(() => {
    try { return sessionStorage.getItem('vm_test_recovery_phrase') || ''; } catch (e) { return ''; }
  });
  if (!phrase) throw new Error('No generated recovery phrase was captured.');
  return phrase;
}

// v65 splits the dashboard into focused views. Existing suites were written
// against the single long page, so opt this tab into "All sections" after any
// flow that lands on (or reopens) the dashboard. Use the session preference
// instead of a hash: a `#screen=` hash would leak into auth redirect URLs and
// make legacy deep-link assertions brittle. Clear any screen hash left by a
// previous view switch, but keep real `#sectionId` hashes intact.
async function showAllScreens(page) {
  await page.evaluate(() => {
    try { sessionStorage.setItem('vm_dashboard_view', 'all'); } catch (e) { /* file:// */ }
    if (/^#screen=/.test(location.hash)) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* file:// */ }
    }
    if (window.VMScreens && typeof window.VMScreens.activate === 'function') {
      window.VMScreens.activate('all');
    }
  });
  // v67 moves #dashScreens into the account-only overlay, which is hidden by
  // default. The current tab strip shows the five live screens; "All sections"
  // remains a legacy programmatic view, so assert the VMScreens state rather
  // than a button that is intentionally not part of the visible strip.
  await expect.poll(() => page.evaluate(() => (
    window.VMScreens && typeof window.VMScreens.current === 'function'
      ? window.VMScreens.current()
      : null
  ))).toBe('all');
}

// Open a named top-nav submenu (Dashboard | Accounts | Planner) or the profile menu (Profile).
async function openNavMenu(page, name) {
  if (name === 'Profile') {
    const trigger = page.locator('.account-menu-trigger');
    await expect(trigger).toBeVisible();
    if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    return;
  }
  const wrap = page.locator('.nav-dropdown-wrap').filter({ has: page.locator(`a[data-vm-nav="top"]:has-text("${name}")`) }).first();
  const trigger = wrap.locator('.nav-dropdown-toggle');
  await expect(trigger).toBeVisible();
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
  await page.waitForTimeout(100);
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
}

// Create a profile from the login page that is already open. Used for the
// second profile in isolation tests; the first profile keeps the approved
// Shashi / 12345678 credentials from PROFILE.
async function createProfileFromLogin(page, opts = {}) {
  const {
    name = PROFILE.name,
    passphrase = PROFILE.passphrase,
    income = '100000',
    dob = '1990-01-01',
    expenses = '40000',
    capturePhrase = false,
  } = opts;
  await expect(page.locator('#unlockPass')).toBeVisible();
  await page.click('#showCreate');
  await expect(page.locator('#createForm')).toBeVisible();
  if (capturePhrase) await captureRecoveryPhrase(page);
  await page.fill('#newName', name);
  await page.fill('#newPass', passphrase);
  await page.fill('#newPass2', passphrase);
  await page.click('#createBtn');

  // Creation goes straight to onboarding; there is no recovery screen.
  await expect(page.locator('#onboardingForm')).toBeVisible();
  await page.fill('#onIncome', income);
  await page.fill('#onDob', dob);
  await page.fill('#onExpenses', expenses);
  await page.click('#onboardingBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + name);
  await showAllScreens(page);
  return capturePhrase ? capturedRecoveryPhrase(page) : undefined;
}

async function createProfile(page, opts = {}) {
  await stubExternal(page);
  await page.goto('/login/index.html');
  return createProfileFromLogin(page, opts);
}

async function lockToLogin(page) {
  await page.click('#lockBtn');
  await page.waitForURL(/\/login\/index\.html/);
  await expect(page.locator('#unlockPass')).toBeVisible();
}

async function unlockProfile(page, { name, passphrase = PROFILE.passphrase }) {
  await expect(page.locator('#unlockPass')).toBeVisible();
  const select = page.locator('select#profileSelect');
  if (await select.count()) await select.selectOption({ label: name });
  await page.fill('#unlockPass', passphrase);
  await page.click('#unlockBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + name);
  await showAllScreens(page);
}

async function openDashboard(page) {
  await page.goto('/dashboard/index.html');
  await expect(page.locator('#welcomeTitle')).toBeVisible();
  await showAllScreens(page);
}

async function addAccount(page, { name = 'HDFC Savings', type = 'bank', balance = '100000' } = {}) {
  await page.click('#addAccountBtn');
  await page.fill('#accName', name);
  await page.selectOption('#accType', type);
  await page.fill('#accBalance', balance);
  await page.click('#saveAccountBtn');
  await expect(page.locator('#accountsList')).toContainText(name);
}

async function addTransaction(page, {
  type = 'expense', amount = '1500', category = 'food', note = 'Lunch test', date,
} = {}) {
  await page.click('#addTxBtn');
  await page.selectOption('#txType', type);
  await page.fill('#txAmount', amount);
  await page.selectOption('#txCategory', category);
  await page.fill('#txNote', note);
  if (date) await page.fill('#txDate', date);
  await page.click('#saveTxBtn');
  await expect(page.locator('#txList')).toContainText(note);
}

module.exports = {
  PROFILE,
  attachDiagnostics,
  confirmPanel,
  confirmMessage,
  answerConfirm,
  stubExternal,
  captureRecoveryPhrase,
  capturedRecoveryPhrase,
  showAllScreens,
  openNavMenu,
  openAccountNav: openNavMenu, // backward compat alias
  createProfile,
  createProfileFromLogin,
  lockToLogin,
  unlockProfile,
  openDashboard,
  addAccount,
  addTransaction,
};
