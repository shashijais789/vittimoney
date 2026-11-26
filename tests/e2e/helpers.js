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
  // Confirmation dialogs are part of delete flows; accept them in tests.
  page.on('dialog', (dialog) => dialog.accept());
  return errors;
}

// v64 ships both fonts from same-origin assets/fonts/*.woff2, so there are no
// third-party hosts left to stub or block. Kept as an async no-op accepting
// `page` so existing suites can keep the call without churn; zero off-origin
// requests are now asserted directly in the specs instead.
async function stubExternal(page) {
  // Intentionally empty.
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
  // default. Activation still works through VMScreens, so assert the state,
  // not the visibility of a control that may be behind a closed menu.
  await expect(page.locator('#dashScreens button[data-screen="all"]')).toHaveAttribute('aria-current', 'page');
}

// v67: #dashScreens and #dashRail now live in the account-only top-nav overlay.
// Any flow that clicks those controls must reveal the menu first. An already
// open menu is left alone.
async function openAccountNav(page) {
  const trigger = page.locator('.account-nav-trigger');
  const menu = page.locator('#accountNavMenu');
  await expect(trigger).toBeVisible();
  if (await menu.isHidden()) await trigger.click();
  await expect(menu).toBeVisible();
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
  } = opts;
  await expect(page.locator('#unlockPass')).toBeVisible();
  await page.click('#showCreate');
  await expect(page.locator('#createForm')).toBeVisible();
  await page.fill('#newName', name);
  await page.fill('#newPass', passphrase);
  await page.fill('#newPass2', passphrase);
  await page.click('#createBtn');

  // Profile creation includes a mandatory one-time recovery screen. Read the
  // generated phrase, confirm the three randomly requested positions and tick
  // the acknowledgement before onboarding is revealed.
  await expect(page.locator('#recoveryPhrase')).toBeVisible();
  const phrase = (await page.locator('#recoveryPhrase').inputValue()).trim();
  const words = phrase.split(/\s+/);
  for (let i = 1; i <= 3; i += 1) {
    const label = await page.locator(`label[for="verifyWord${i}"]`).textContent();
    const match = /Word\s+(\d+)/.exec(label || '');
    if (!match) throw new Error(`Recovery field ${i} has no labelled word position.`);
    const position = Number(match[1]);
    if (!Number.isInteger(position) || position < 1 || position > words.length) {
      throw new Error(`Recovery field ${i} has an invalid word position: ${position}`);
    }
    await page.fill(`#verifyWord${i}`, words[position - 1]);
  }
  await page.check('#savedAck');
  await page.click('#recoveryContinueBtn');

  await expect(page.locator('#onboardingForm')).toBeVisible();
  await page.fill('#onIncome', income);
  await page.fill('#onDob', dob);
  await page.fill('#onExpenses', expenses);
  await page.click('#onboardingBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + name);
  await showAllScreens(page);
}

async function createProfile(page, opts = {}) {
  await stubExternal(page);
  await page.goto('/login/index.html');
  await createProfileFromLogin(page, opts);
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

async function openDeleteForm(page) {
  await page.click('#deleteProfileBtn');
  await expect(page.locator('#deleteProfileForm')).toBeVisible();
}

async function deleteProfile(page, passphrase) {
  await openDeleteForm(page);
  await page.fill('#deletePass', passphrase);
  await page.click('#confirmDeleteBtn');
  await page.waitForURL(/\/login\/index\.html/);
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
  stubExternal,
  showAllScreens,
  openAccountNav,
  createProfile,
  createProfileFromLogin,
  lockToLogin,
  unlockProfile,
  openDeleteForm,
  deleteProfile,
  openDashboard,
  addAccount,
  addTransaction,
};
