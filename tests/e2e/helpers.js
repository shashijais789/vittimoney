// helpers.js — shared setup for the VittiMoney Playwright suites.
// Uses an isolated browser context per test, so the real browser profile and
// any existing local data are never touched.

const { expect } = require('@playwright/test');

const PROFILE = Object.freeze({ name: 'Shashi', passphrase: '12345678' });

function attachDiagnostics(page) {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Font CDN requests are stubbed to keep runs deterministic offline.
    if (/fonts\.(googleapis|gstatic)\.com/.test(text)) return;
    errors.push(text);
  });
  page.on('pageerror', (err) => errors.push('Uncaught error: ' + err.message));
  // Confirmation dialogs are part of delete flows; accept them in tests.
  page.on('dialog', (dialog) => dialog.accept());
  return errors;
}

async function stubExternal(page) {
  await page.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.route('https://fonts.gstatic.com/**', (route) =>
    route.fulfill({ status: 200, body: '' }));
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
