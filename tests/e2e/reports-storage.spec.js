// Custom report views: encrypted at rest, scoped to the unlocked profile, and
// remapped to fresh account ids when an encrypted backup is imported into B.

const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, stubExternal, createProfile, createProfileFromLogin,
  lockToLogin, unlockProfile, addAccount,
} = require('./helpers');

const A = { name: 'Reports A', passphrase: 'reports-pass-aaa' };
const B = { name: 'Reports B', passphrase: 'reports-pass-bbb' };
const OWNERSHIP_ERROR = 'Record does not belong to the current profile.';

// Font CDNs are stubbed by the shared helper; any other off-origin request is
// a test failure rather than something to silently allow.
async function watchExternal(page) {
  const external = [];
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url) ||
        /^(data|blob|about):/.test(url)) {
      return route.continue();
    }
    external.push(url);
    return route.abort();
  });
  return external;
}

async function rawReport(page, id) {
  return page.evaluate(async (reportId) => JSON.stringify(await Store.get('reports', reportId)), id);
}

test('a saved report view lists its name and normalized-style filter', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  const external = await watchExternal(page);
  await createProfile(page, A);
  await addAccount(page, { name: 'Reports Account A', balance: '25000' });

  const saved = await page.evaluate(async () => {
    const [account] = await DataProvider.listAccounts();
    const filter = { accountId: account.id, type: 'expense', from: '2026-11-01' };
    const view = await DataProvider.saveReport({ name: 'A Report', filter });
    const rows = await DataProvider.listReports();
    return {
      id: view.id,
      name: view.name,
      filter: view.filter,
      profileId: view.profileId,
      currentProfileId: Auth.currentProfileId,
      rows,
      raw: await Store.get('reports', view.id),
      accountId: account.id,
    };
  });

  expect(saved.name).toBe('A Report');
  expect(saved.profileId).toBe(saved.currentProfileId);
  expect(saved.filter.accountId).toBe(saved.accountId);
  expect(saved.rows).toHaveLength(1);
  expect(saved.rows[0]).toMatchObject({ id: saved.id, name: 'A Report', filter: saved.filter });
  // Only id/profileId are queryable: name and filter must be ciphertext.
  expect(Object.keys(saved.raw).sort()).toEqual(['ct', 'id', 'iv', 'profileId']);
  expect(JSON.stringify(saved.raw)).not.toContain('A Report');
  expect(JSON.stringify(saved.raw)).not.toContain(saved.accountId);

  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('another profile cannot overwrite or delete A\'s report; the ciphertext is byte-identical', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  const external = await watchExternal(page);
  await createProfile(page, A);
  await addAccount(page, { name: 'Reports Account A', balance: '25000' });

  const owned = await page.evaluate(async () => {
    const [account] = await DataProvider.listAccounts();
    const view = await DataProvider.saveReport({
      name: 'A Secret Report',
      filter: { accountId: account.id, category: 'food' },
    });
    return {
      id: view.id,
      name: view.name,
      filter: view.filter,
      profileId: Auth.currentProfileId,
    };
  });
  const before = await rawReport(page, owned.id);

  await lockToLogin(page);
  // The standard flow includes the mandatory recovery confirmation.
  await createProfileFromLogin(page, B);
  expect(await page.evaluate(() => Auth.currentProfileId)).not.toBe(owned.profileId);
  expect(await page.evaluate(() => DataProvider.listReports())).toEqual([]);

  const attempts = await page.evaluate(async (id) => {
    const attempt = async (fn) => {
      try { await fn(); return null; } catch (e) { return e.message; }
    };
    return {
      overwrite: await attempt(() => DataProvider.saveReport({
        id, name: 'B overwrote A', filter: { category: 'other' },
      })),
      delete: await attempt(() => DataProvider.deleteReport(id)),
    };
  }, owned.id);
  expect(attempts).toEqual({ overwrite: OWNERSHIP_ERROR, delete: OWNERSHIP_ERROR });
  expect(await rawReport(page, owned.id)).toBe(before);
  expect(await page.evaluate(() => DataProvider.listReports())).toEqual([]);

  await lockToLogin(page);
  await unlockProfile(page, A);
  const restored = await page.evaluate(async (id) => {
    const rows = await DataProvider.listReports();
    return rows.find((row) => row.id === id) || null;
  }, owned.id);
  expect(restored).toMatchObject({
    id: owned.id, profileId: owned.profileId, name: owned.name, filter: owned.filter,
  });
  expect(await rawReport(page, owned.id)).toBe(before);

  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('encrypted backup import keeps the report name but remaps filter.accountId', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  const external = await watchExternal(page);
  await createProfile(page, A);
  await addAccount(page, { name: 'Report Backup Account', balance: '33333' });

  const original = await page.evaluate(async () => {
    const [account] = await DataProvider.listAccounts();
    const view = await DataProvider.saveReport({
      name: 'Round-trip Report',
      filter: { accountId: account.id, type: 'expense' },
    });
    return {
      id: view.id,
      name: view.name,
      filter: view.filter,
      accountId: account.id,
      backup: await DataProvider.exportEncryptedBackup(),
    };
  });

  await lockToLogin(page);
  // The standard flow includes the mandatory recovery confirmation.
  await createProfileFromLogin(page, B);
  const count = await page.evaluate(async ({ backup, secret }) =>
    DataProvider.importEncryptedBackup(backup, secret),
  { backup: original.backup, secret: A.passphrase });
  expect(count).toBeGreaterThan(0);

  const imported = await page.evaluate(async () => {
    const [reports, accounts] = await Promise.all([
      DataProvider.listReports(), DataProvider.listAccounts(),
    ]);
    return {
      reports,
      accountIds: accounts.map((account) => account.id),
    };
  });
  expect(imported.reports).toHaveLength(1);
  const view = imported.reports[0];
  expect(view.name).toBe('Round-trip Report');
  expect(view.id).not.toBe(original.id);
  expect(view.filter).toMatchObject({ type: 'expense' });
  expect(view.filter.accountId).not.toBe(original.accountId);
  expect(imported.accountIds).toContain(view.filter.accountId);

  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
