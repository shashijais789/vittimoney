// Backup readiness check (v63) is decrypt-only and local. These tests export an
// encrypted backup of the approved Shashi / 12345678 profile, decode it with
// the passphrase or recovery phrase, and check that only fixed aggregate
// fields reach the card. Every IndexedDB store stays byte-for-byte identical.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const {
  PROFILE, attachDiagnostics, stubExternal, createProfile, lockToLogin,
} = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const UNAVAILABLE = 'Backup check could not complete. Nothing was changed.';
const READY_STATUS = 'Checked locally · no records imported.';
const IDLE_STATUS = 'Choose an encrypted backup to check.';
const SECRET_FILENAME = 'backup-secret-v63-proof.json';
const WRONG_SECRET = 'not-the-passphrase';
const RAW_ID = 'RAW-ID-backupcheck-v63-proof';
const ACCOUNT = { name: 'Backup Secret Account V63', type: 'bank', balance: '76543.21' };
const TXN = {
  id: RAW_ID, type: 'expense', amount: 4567.89, category: 'food',
  date: '2027-03-04', note: 'Backup secret note V63',
};

const DATA_KEYS = [
  'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns',
  'sips', 'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules',
  'reports',
];
// Settings are encrypted too but are not part of the backup payload; snapshot
// their row keys safely without ever reading stored values.
const STORE_KEYS = DATA_KEYS.concat('settings');
const STORE_LABELS = {
  accounts: 'Accounts',
  transactions: 'Transactions',
  loans: 'Loans',
  goals: 'Goals',
  calculatorRuns: 'Calculator runs',
  sips: 'SIPs',
  budgets: 'Budgets',
  holdings: 'Holdings',
  documents: 'Documents',
  snapshots: 'Snapshots',
  categoryRules: 'Category rules',
  reports: 'Reports',
};

test.use({ bypassCSP: true });

// Mirrors helpers.createProfile but keeps the one-time phrase for the recovery
// decode test. The shared helper cannot return it, and helpers.js is untouched.
async function createProfileWithPhrase(page) {
  await stubExternal(page);
  await page.goto('/login/index.html');
  await expect(page.locator('#unlockPass')).toBeVisible();
  await page.click('#showCreate');
  await expect(page.locator('#createForm')).toBeVisible();
  await page.fill('#newName', PROFILE.name);
  await page.fill('#newPass', PROFILE.passphrase);
  await page.fill('#newPass2', PROFILE.passphrase);
  await page.click('#createBtn');

  await expect(page.locator('#recoveryPhrase')).toBeVisible();
  const phrase = (await page.locator('#recoveryPhrase').inputValue()).trim();
  const words = phrase.split(/\s+/);
  for (let i = 1; i <= 3; i += 1) {
    const label = await page.locator(`label[for="verifyWord${i}"]`).textContent();
    const match = /Word\s+(\d+)/.exec(label || '');
    if (!match) throw new Error(`Recovery field ${i} has no labelled word position.`);
    await page.fill(`#verifyWord${i}`, words[Number(match[1]) - 1]);
  }
  await page.check('#savedAck');
  await page.click('#recoveryContinueBtn');

  await expect(page.locator('#onboardingForm')).toBeVisible();
  await page.fill('#onIncome', '100000');
  await page.fill('#onDob', '1990-01-01');
  await page.fill('#onExpenses', '40000');
  await page.click('#onboardingBtn');
  await page.waitForURL(/\/dashboard\/index\.html/);
  await expect(page.locator('#welcomeTitle')).toHaveText('Hi, ' + PROFILE.name);
  return phrase;
}

async function seedData(page) {
  return page.evaluate(async ({ accountData, txnData }) => {
    const account = await DataProvider.saveAccount(Object.assign({}, accountData));
    const txn = await DataProvider.saveTransaction(Object.assign({}, txnData, {
      accountId: account.id,
    }));
    return { accountId: account.id, txnId: txn.id };
  }, { accountData: ACCOUNT, txnData: TXN });
}

async function decode(page, backup, secret) {
  return page.evaluate(async ({ blob, candidate }) => {
    try {
      return { ok: true, payload: await DataProvider.decodeEncryptedBackup(blob, candidate) };
    } catch (e) {
      return { ok: false, message: e.message };
    }
  }, { blob: backup, candidate: secret });
}

async function summarize(page, backup, secret) {
  return page.evaluate(async ({ blob, candidate }) => {
    const payload = await DataProvider.decodeEncryptedBackup(blob, candidate);
    return window.VMBackupCheck.summarize(payload);
  }, { blob: backup, candidate: secret });
}

// Direct encrypted-store reads: counts and keys must be byte-for-byte stable
// across a decode. Session/profile state is summarised, never captured raw.
async function state(page) {
  return page.evaluate(async (stores) => {
    const records = {};
    for (const name of stores) {
      const rows = await Store.getAll(name);
      records[name] = {
        count: rows.length,
        ids: rows.map((r) => r.id || r.profileId || '').sort()
      };
    }
    const profile = DataProvider.getSession();
    return {
      records,
      profileCount: (await Store.getAll('profiles')).length,
      profileId: profile ? profile.id : null,
      sessionPresent: sessionStorage.getItem('vm_session') !== null,
      sessionKeys: Object.keys(sessionStorage).sort(),
      loggedIn: Auth.isLoggedIn(),
    };
  }, STORE_KEYS);
}

function expectPlaintext(payload, seeded) {
  expect(payload && typeof payload === 'object').toBe(true);
  expect(Array.isArray(payload)).toBe(false);
  expect(payload.schemaVersion).toBe(2);
  for (const key of DATA_KEYS) expect(Array.isArray(payload[key])).toBe(true);
  const account = payload.accounts.find((a) => a.id === seeded.accountId);
  expect(account).toMatchObject(ACCOUNT);
  const txn = payload.transactions.find((t) => t.id === seeded.txnId);
  expect(txn).toMatchObject(Object.assign({}, TXN, { accountId: seeded.accountId }));
}

async function upload(page, backup, secret) {
  await page.setInputFiles('#backupCheckFile', {
    name: SECRET_FILENAME, mimeType: 'application/json', buffer: Buffer.from(backup, 'utf8')
  });
  await page.fill('#backupCheckSecret', secret);
}

async function cardHtml(page) {
  return page.evaluate(() => {
    const section = document.getElementById('backupCheckSection');
    const card = document.querySelector('.backup-check-card');
    return (section ? section.outerHTML : '') + (card ? card.outerHTML : '');
  });
}

async function assertNoSensitiveText(page, ids, extra = []) {
  const html = await cardHtml(page);
  for (const value of [PROFILE.passphrase, ACCOUNT.name, String(ACCOUNT.balance),
    TXN.note, TXN.date, String(TXN.amount), SECRET_FILENAME].concat(ids, extra)) {
    expect(html, 'sensitive value leaked into the card: ' + value).not.toContain(value);
  }
}

function watchRequests(page) {
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  return requests;
}

function expectNoExternalRequests(requests) {
  const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//;
  const fonts = /^https:\/\/(fonts\.googleapis|fonts\.gstatic)\.com\//;
  const external = requests.filter((url) => !local.test(url) && !fonts.test(url));
  expect(external, 'unexpected non-font network requests').toEqual([]);
}

async function instrument(page) {
  await page.evaluate(() => {
    window.__bcWrites = [];
    window.__bcNetwork = [];
    Object.keys(DataProvider).filter((name) =>
      /^(save|delete|commit|rollback|approve|create|finish|unlock|import)/.test(name)
    ).forEach((name) => {
      const original = DataProvider[name];
      if (typeof original !== 'function') return;
      DataProvider[name] = function (...args) {
        window.__bcWrites.push(name);
        return original.apply(this, args);
      };
    });
    ['put', 'delete', 'clear'].forEach((name) => {
      const original = Store[name];
      if (typeof original !== 'function') return;
      Store[name] = function (...args) {
        window.__bcWrites.push('Store.' + name);
        return original.apply(this, args);
      };
    });
    const font = /fonts\.(googleapis|gstatic)\.com/;
    const originalFetch = window.fetch;
    window.fetch = function (...args) {
      if (!font.test(String(args[0]))) window.__bcNetwork.push(String(args[0]));
      return originalFetch.apply(this, args);
    };
    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (...args) {
      if (!font.test(String(args[1]))) window.__bcNetwork.push(String(args[1]));
      return originalOpen.apply(this, args);
    };
  });
}

async function assertReadOnly(page) {
  expect(await page.evaluate(() => window.__bcWrites), 'DataProvider/Store writes').toEqual([]);
  expect(await page.evaluate(() => window.__bcNetwork), 'fetch/XHR calls').toEqual([]);
}

async function auditBackupCheck(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run({
    include: [['#backupCheckSection'], ['.backup-check-card']]
  }, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
  }));
  const summary = results.violations.map((violation) => (
    violation.id + ' (' + violation.impact + '): ' + violation.nodes.slice(0, 3).map((node) => (
      node.target.join(' ') + ' — ' + String(node.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

test('a passphrase check summarizes locally and exposes no sensitive text', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);
  const seeded = await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  const expected = await summarize(page, backup, PROFILE.passphrase);
  const decoded = await decode(page, backup, PROFILE.passphrase);
  expect(decoded.ok).toBe(true);
  expectPlaintext(decoded.payload, seeded);
  const before = await state(page);
  await instrument(page);

  await expect(page.locator('#backupCheckStatus')).toHaveText(IDLE_STATUS);
  await expect(page.locator('#backupCheckResults')).toBeHidden();
  await upload(page, backup, PROFILE.passphrase);
  await page.click('#backupCheckBtn');
  await expect(page.locator('#backupCheckBtn')).toBeDisabled();
  await expect(page.locator('#backupCheckStatus')).toHaveText(READY_STATUS);
  await expect(page.locator('#backupCheckStatus')).toBeFocused();
  await expect(page.locator('#backupCheckBtn')).toBeEnabled();
  await expect(page.locator('#backupCheckError')).toBeEmpty();
  await expect(page.locator('#backupCheckResults')).toBeVisible();

  const html = await cardHtml(page);
  expect(html).toContain('Schema 2');
  expect(html).toContain('Checked ' + expected.checked + ' records');
  for (const key of DATA_KEYS) {
    expect(html).toContain(STORE_LABELS[key] + ': ' + expected.stores[key]);
  }
  const items = page.locator('#backupCheckFindings > li.backup-check-finding');
  for (const [index, finding] of expected.findings.entries()) {
    await expect(items.nth(index)).toContainText(finding.reason);
    await expect(items.nth(index)).toContainText(
      finding.count + ' ' + (finding.count === 1 ? 'store' : 'stores')
    );
  }
  expect(await items.count()).toBe(expected.findings.length);
  expect(await page.evaluate(() => document.getElementById('backupCheckFile').value)).toBe('');
  expect(await page.locator('#backupCheckSecret').inputValue()).toBe('');

  await assertNoSensitiveText(page, [seeded.accountId, seeded.txnId]);
  expect(await state(page)).toEqual(before);
  await assertReadOnly(page);
  await auditBackupCheck(page, 'passphrase backup check');
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('a recovery phrase checks the same backup without importing', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  const phrase = await createProfileWithPhrase(page);
  const seeded = await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  const expected = await summarize(page, backup, phrase);
  const decoded = await decode(page, backup, phrase);
  expect(decoded.ok).toBe(true);
  expectPlaintext(decoded.payload, seeded);
  const before = await state(page);
  await instrument(page);

  await upload(page, backup, phrase.toUpperCase().replace(/\s+/g, '   '));
  await page.click('#backupCheckBtn');
  await expect(page.locator('#backupCheckStatus')).toHaveText(READY_STATUS);
  await expect(page.locator('#backupCheckStatus')).toBeFocused();
  await expect(page.locator('#backupCheckError')).toBeEmpty();
  await expect(page.locator('#backupCheckNote')).toContainText('Checked ' + expected.checked + ' records');
  expect(await page.locator('#backupCheckFindings > li.backup-check-finding').count())
    .toBe(expected.findings.length);

  await assertNoSensitiveText(page, [seeded.accountId, seeded.txnId], [phrase]);
  expect(await state(page)).toEqual(before);
  await assertReadOnly(page);
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('wrong secret and tampered envelope show only the generic error', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);
  await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  const before = await state(page);
  await instrument(page);

  await upload(page, backup, WRONG_SECRET);
  await page.click('#backupCheckBtn');
  await expect(page.locator('#backupCheckError')).toHaveText(UNAVAILABLE);
  await expect(page.locator('#backupCheckStatus')).toBeEmpty();
  await expect(page.locator('#backupCheckResults')).toBeHidden();
  await expect(page.locator('#backupCheckSecret')).toBeFocused();
  expect(await page.evaluate(() => document.getElementById('backupCheckFile').value)).toBe('');
  expect(await page.locator('#backupCheckSecret').inputValue()).toBe('');
  let html = await cardHtml(page);
  expect(html).not.toContain(WRONG_SECRET);
  expect(html).not.toContain('Incorrect passphrase or recovery phrase.');

  const badIv = JSON.parse(backup);
  badIv.iv[0] = (badIv.iv[0] + 1) % 256;
  await upload(page, JSON.stringify(badIv), PROFILE.passphrase);
  await page.click('#backupCheckBtn');
  await expect(page.locator('#backupCheckError')).toHaveText(UNAVAILABLE);
  await expect(page.locator('#backupCheckStatus')).toBeEmpty();
  await expect(page.locator('#backupCheckResults')).toBeHidden();
  await expect(page.locator('#backupCheckSecret')).toBeFocused();
  expect(await page.evaluate(() => document.getElementById('backupCheckFile').value)).toBe('');
  expect(await page.locator('#backupCheckSecret').inputValue()).toBe('');
  html = await cardHtml(page);
  expect(html).not.toContain('Encrypted backup could not be decrypted.');

  expect(await state(page)).toEqual(before);
  await assertReadOnly(page);
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('decode and summarize work while locked without changing state', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await createProfile(page);
  const seeded = await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  await lockToLogin(page);
  await page.addScriptTag({ url: '/assets/js/backup-check.js?v=63' });

  const locked = await state(page);
  expect(locked.profileId).toBeNull();
  expect(locked.sessionPresent).toBe(false);
  expect(locked.loggedIn).toBe(false);
  await instrument(page);

  const decoded = await page.evaluate(async ({ blob, candidate }) => {
    const payload = await DataProvider.decodeEncryptedBackup(blob, candidate);
    return { payload, summary: window.VMBackupCheck.summarize(payload) };
  }, { blob: backup, candidate: PROFILE.passphrase });

  expectPlaintext(decoded.payload, seeded);
  expect(decoded.summary.schemaVersion).toBe(2);
  expect(decoded.summary.checked).toBeGreaterThan(0);
  for (const key of DATA_KEYS) {
    expect(Number.isSafeInteger(decoded.summary.stores[key])).toBe(true);
  }
  expect(await state(page)).toEqual(locked);
  await assertReadOnly(page);
  expect(errors).toEqual([]);
});

test('hostile payloads, throwing and malformed summarizers stay generic', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);
  const seeded = await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  const before = await state(page);
  await instrument(page);

  await page.evaluate(() => {
    window.__bcOriginalDecode = DataProvider.decodeEncryptedBackup;
    DataProvider.decodeEncryptedBackup = async function () {
      return {
        schemaVersion: 2,
        accounts: [{ id: 'HOSTILE-ID-V63', name: 'HOSTILE NAME V63',
          note: 'HOSTILE NOTE V63', amount: 88888 }],
        transactions: 'not-an-array',
        message: 'HOSTILE MESSAGE V63'
      };
    };
  });
  await upload(page, backup, PROFILE.passphrase);
  await page.click('#backupCheckBtn');
  await expect(page.locator('#backupCheckError')).toHaveText(UNAVAILABLE);
  await expect(page.locator('#backupCheckResults')).toBeHidden();
  await expect(page.locator('#backupCheckSecret')).toBeFocused();
  await assertNoSensitiveText(page, [], ['HOSTILE-ID-V63', 'HOSTILE NAME V63',
    'HOSTILE NOTE V63', '88888', 'HOSTILE MESSAGE V63']);

  await page.evaluate(() => {
    DataProvider.decodeEncryptedBackup = window.__bcOriginalDecode;
    window.VMBackupCheck = {
      summarize: function () { throw new Error('RAW-ERROR-DETAIL-V63'); }
    };
  });
  await upload(page, backup, PROFILE.passphrase);
  await page.click('#backupCheckBtn');
  await expect(page.locator('#backupCheckError')).toHaveText(UNAVAILABLE);
  expect(await cardHtml(page)).not.toContain('RAW-ERROR-DETAIL-V63');

  await page.evaluate(() => {
    window.VMBackupCheck = { summarize: function () { return { schemaVersion: 2 }; } };
  });
  await upload(page, backup, PROFILE.passphrase);
  await page.click('#backupCheckBtn');
  await expect(page.locator('#backupCheckError')).toHaveText(UNAVAILABLE);
  await expect(page.locator('#backupCheckSecret')).toBeFocused();
  expect(await page.evaluate(() => document.getElementById('backupCheckFile').value)).toBe('');
  expect(await page.locator('#backupCheckSecret').inputValue()).toBe('');

  expect(await state(page)).toEqual(before);
  await assertReadOnly(page);
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('a newer check wins over a slow one; Clear and reset are local', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await createProfile(page);
  const seeded = await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  const before = await state(page);
  await instrument(page);

  await page.evaluate(() => {
    const originalDecode = DataProvider.decodeEncryptedBackup;
    const originalSummarize = window.VMBackupCheck.summarize;
    window.__bc = { decodeCalls: 0, summarizeCalls: 0, refreshed: 0, release: null };
    DataProvider.decodeEncryptedBackup = function (...args) {
      window.__bc.decodeCalls += 1;
      if (window.__bc.decodeCalls === 1) {
        return new Promise((resolve) => {
          window.__bc.release = () => originalDecode.apply(this, args).then(resolve);
        });
      }
      return originalDecode.apply(this, args);
    };
    window.VMBackupCheck = {
      summarize: function (payload) {
        window.__bc.summarizeCalls += 1;
        return Object.assign({}, originalSummarize(payload), {
          message: 'Render ' + window.__bc.summarizeCalls
        });
      }
    };
    document.addEventListener('vm:backup-check-refreshed', () => {
      window.__bc.refreshed += 1;
    });
  });

  await upload(page, backup, PROFILE.passphrase);
  await page.click('#backupCheckBtn');
  await expect(page.locator('#backupCheckBtn')).toBeDisabled();
  await page.waitForFunction(() => typeof window.__bc.release === 'function');

  await page.click('#backupCheckClearBtn');
  await expect(page.locator('#backupCheckStatus')).toHaveText(IDLE_STATUS);
  await expect(page.locator('#backupCheckFile')).toBeFocused();
  expect(await page.evaluate(() => window.__bc.refreshed)).toBe(1);

  await upload(page, backup, PROFILE.passphrase);
  await page.click('#backupCheckBtn');
  await expect(page.locator('#backupCheckNote')).toContainText('Render 1');
  await expect(page.locator('#backupCheckStatus')).toBeFocused();
  expect(await page.evaluate(() => window.__bc.refreshed)).toBe(2);

  await page.evaluate(() => window.__bc.release());
  await page.waitForTimeout(100);
  await expect(page.locator('#backupCheckNote')).toContainText('Render 1');
  await expect(page.locator('#backupCheckStatus')).toBeFocused();
  expect(await page.evaluate(() => window.__bc.summarizeCalls)).toBe(1);
  expect(await page.evaluate(() => window.__bc.refreshed)).toBe(2);

  await page.evaluate(() => document.dispatchEvent(new Event('vm:backup-check-reset')));
  await expect(page.locator('#backupCheckStatus')).toHaveText(IDLE_STATUS);
  await expect(page.locator('#backupCheckError')).toBeEmpty();
  await expect(page.locator('#backupCheckResults')).toBeHidden();
  await expect(page.locator('#backupCheckFile')).toBeFocused();
  expect(await page.evaluate(() => document.getElementById('backupCheckFile').value)).toBe('');
  expect(await page.locator('#backupCheckSecret').inputValue()).toBe('');
  expect(await page.evaluate(() => window.__bc.refreshed)).toBe(3);

  await assertNoSensitiveText(page, [seeded.accountId, seeded.txnId]);
  expect(await state(page)).toEqual(before);
  await assertReadOnly(page);
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});

test('oversize files, a 390px viewport and axe stay local', async ({ page }) => {
  const errors = attachDiagnostics(page);
  const requests = watchRequests(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await createProfile(page);
  await seedData(page);
  const backup = await page.evaluate(() => DataProvider.exportEncryptedBackup());
  const before = await state(page);
  await instrument(page);
  await page.evaluate(() => {
    window.__bcTextCalls = 0;
    const original = File.prototype.text;
    File.prototype.text = function (...args) {
      window.__bcTextCalls += 1;
      return original.apply(this, args);
    };
  });

  const oversized = Buffer.alloc(2 * 1024 * 1024 + 1, 0x7b);
  await page.setInputFiles('#backupCheckFile', {
    name: 'oversized-secret-v63.json', mimeType: 'application/json', buffer: oversized
  });
  await page.fill('#backupCheckSecret', PROFILE.passphrase);
  await page.click('#backupCheckBtn');
  await expect(page.locator('#backupCheckError')).toHaveText(UNAVAILABLE);
  await expect(page.locator('#backupCheckStatus')).toBeEmpty();
  await expect(page.locator('#backupCheckSecret')).toBeFocused();
  expect(await page.evaluate(() => window.__bcTextCalls)).toBe(0);
  expect(await page.evaluate(() => document.getElementById('backupCheckFile').value)).toBe('');
  expect(await page.locator('#backupCheckSecret').inputValue()).toBe('');
  expect(await cardHtml(page)).not.toContain('oversized-secret-v63.json');

  const fit = await page.evaluate(() => {
    const card = document.querySelector('.backup-check-card');
    const controls = document.querySelector('.backup-check-controls');
    const box = card.getBoundingClientRect();
    return {
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      cardRight: box.right,
      cardScrollWidth: card.scrollWidth,
      cardClientWidth: card.clientWidth,
      controlsOverflow: controls.scrollWidth - controls.clientWidth
    };
  });
  expect(fit.documentWidth).toBeLessThanOrEqual(fit.viewportWidth + 1);
  expect(fit.cardRight).toBeLessThanOrEqual(fit.viewportWidth + 1);
  expect(fit.cardScrollWidth).toBeLessThanOrEqual(fit.cardClientWidth + 1);
  expect(fit.controlsOverflow).toBeLessThanOrEqual(1);

  await auditBackupCheck(page, 'oversized backup check at 390px');
  expect(await state(page)).toEqual(before);
  await assertReadOnly(page);
  expect(errors).toEqual([]);
  expectNoExternalRequests(requests);
});
