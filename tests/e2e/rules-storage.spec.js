// Categorisation rules: encrypted and local-only. They are never pushed,
// pulled or tombstoned by the opt-in remote adapter, and an encrypted backup
// import remaps their references just like every other profile record.

const fs = require('fs');
const { test, expect } = require('@playwright/test');
const {
  attachDiagnostics, stubExternal, createProfile, createProfileFromLogin,
  lockToLogin, unlockProfile, addAccount,
} = require('./helpers');

const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const A = { name: 'Rules A', passphrase: 'rules-pass-aaa' };
const B = { name: 'Rules B', passphrase: 'rules-pass-bbb' };
const OWNERSHIP_ERROR = 'Record does not belong to the current profile.';

// axe-core is injected as a local script, so only this test file relaxes CSP.
test.use({ bypassCSP: true });

// Font CDNs are stubbed by the shared helper; any other off-origin request is
// a test failure rather than something to silently allow.
// dashboard/index.html currently references a rules UI module that is outside
// this storage-only task. Keep these storage tests deterministic by serving an
// empty module instead of letting a missing script produce a console error.
async function stubDashboardRulesScript(page) {
  await page.route('**/assets/js/dashboard-rules.js*', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));
}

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

async function audit(page, label) {
  await page.addScriptTag({ content: AXE_SOURCE });
  const results = await page.evaluate(async () => window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
  }));
  const summary = results.violations.map((v) => (
    v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 3).map((n) => (
      n.target.join(' ') + ' — ' + String(n.failureSummary || '').replace(/\n/g, ' ')
    )).join(' | ')
  )).join('\n');
  expect(summary, label + ' accessibility violations:\n' + summary).toBe('');
}

async function rawRule(page, id) {
  return page.evaluate(async (ruleId) => JSON.stringify(await Store.get('categoryRules', ruleId)), id);
}

test('a saved rule is ciphertext in IndexedDB: only id and profileId are queryable', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  const external = await watchExternal(page);
  // Register last so the catch-all above does not shadow this stub.
  await stubDashboardRulesScript(page);
  await createProfile(page, A);

  const saved = await page.evaluate(async () => {
    const rule = await DataProvider.saveCategoryRule({
      pattern: 'Coffee Shop', category: 'food', note: 'A local-only rule note',
    });
    const [row] = await Store.getAll('categoryRules', 'profileId', Auth.currentProfileId);
    return {
      id: rule.id,
      profileId: rule.profileId,
      currentProfileId: Auth.currentProfileId,
      fields: { pattern: rule.pattern, category: rule.category, note: rule.note },
      rows: await DataProvider.listCategoryRules(),
      row,
      dump: JSON.stringify(await Store.getAll('categoryRules')),
    };
  });

  expect(saved.profileId).toBe(saved.currentProfileId);
  expect(saved.fields).toEqual({
    pattern: 'Coffee Shop', category: 'food', note: 'A local-only rule note',
  });
  expect(saved.rows).toHaveLength(1);
  expect(saved.rows[0]).toMatchObject({ id: saved.id, profileId: saved.currentProfileId, ...saved.fields });
  // Only id/profileId are stored in the clear; the whole rule lives in ct.
  expect(Object.keys(saved.row).sort()).toEqual(['ct', 'id', 'iv', 'profileId']);
  expect(saved.row.id).toBe(saved.id);
  expect(saved.row.profileId).toBe(saved.currentProfileId);
  for (const secret of ['Coffee Shop', 'food', 'A local-only rule note']) {
    expect(saved.dump, 'plaintext leaked into the IndexedDB dump: ' + secret).not.toContain(secret);
  }

  await audit(page, 'dashboard with a saved categorisation rule');
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('list, save and delete round-trip rules scoped to the unlocked profile', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  const external = await watchExternal(page);
  // Register last so the catch-all above does not shadow this stub.
  await stubDashboardRulesScript(page);
  await createProfile(page, A);

  const result = await page.evaluate(async () => {
    const first = await DataProvider.saveCategoryRule({
      pattern: 'Coffee Shop', category: 'food', note: 'First',
    });
    const updated = await DataProvider.saveCategoryRule({
      id: first.id, pattern: 'Coffee House', category: 'food', note: 'Updated',
    });
    const second = await DataProvider.saveCategoryRule({
      pattern: ' metro ', category: 'transport', note: 'Second',
    });
    const beforeDelete = await DataProvider.listCategoryRules();
    await DataProvider.deleteCategoryRule(first.id);
    const afterDelete = await DataProvider.listCategoryRules();
    return {
      firstId: first.id,
      updated,
      secondId: second.id,
      profileId: Auth.currentProfileId,
      beforeDelete,
      afterDelete,
      firstRaw: await Store.get('categoryRules', first.id),
    };
  });

  expect(result.updated).toMatchObject({
    id: result.firstId, profileId: result.profileId,
    pattern: 'Coffee House', category: 'food', note: 'Updated',
  });
  expect(result.beforeDelete).toHaveLength(2);
  expect(result.beforeDelete.map((rule) => rule.id).sort()).toEqual([result.firstId, result.secondId].sort());
  expect(result.afterDelete).toHaveLength(1);
  expect(result.afterDelete[0]).toMatchObject({
    id: result.secondId, profileId: result.profileId,
    pattern: ' metro ', category: 'transport', note: 'Second',
  });
  expect(result.firstRaw).toBeNull();

  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('another profile cannot list, overwrite or delete A\'s rule', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  const external = await watchExternal(page);
  // Register last so the catch-all above does not shadow this stub.
  await stubDashboardRulesScript(page);
  await createProfile(page, A);

  const owned = await page.evaluate(async () => {
    const rule = await DataProvider.saveCategoryRule({
      pattern: 'A Secret Shop', category: 'shopping', note: 'A only',
    });
    return { id: rule.id, profileId: rule.profileId };
  });
  const before = await rawRule(page, owned.id);

  await lockToLogin(page);
  // The standard flow includes the mandatory recovery confirmation.
  await createProfileFromLogin(page, B);
  expect(await page.evaluate(() => Auth.currentProfileId)).not.toBe(owned.profileId);
  expect(await page.evaluate(() => DataProvider.listCategoryRules())).toEqual([]);

  const attempts = await page.evaluate(async (id) => {
    const attempt = async (fn) => {
      try { await fn(); return null; } catch (e) { return e.message; }
    };
    return {
      overwrite: await attempt(() => DataProvider.saveCategoryRule({
        id, pattern: 'B overwrote A', category: 'other', note: 'B only',
      })),
      delete: await attempt(() => DataProvider.deleteCategoryRule(id)),
    };
  }, owned.id);
  expect(attempts).toEqual({ overwrite: OWNERSHIP_ERROR, delete: OWNERSHIP_ERROR });
  expect(await rawRule(page, owned.id)).toBe(before);
  expect(await page.evaluate(() => DataProvider.listCategoryRules())).toEqual([]);

  // Reopen A: the rule is still decryptable and its ciphertext is unchanged.
  await lockToLogin(page);
  await unlockProfile(page, A);
  const restored = await page.evaluate(async (id) => {
    const rows = await DataProvider.listCategoryRules();
    return rows.find((row) => row.id === id) || null;
  }, owned.id);
  expect(restored).toMatchObject({
    id: owned.id, profileId: owned.profileId,
    pattern: 'A Secret Shop', category: 'shopping', note: 'A only',
  });
  expect(await rawRule(page, owned.id)).toBe(before);

  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('encrypted backup import preserves rules and remaps their accountId', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  const external = await watchExternal(page);
  // Register last so the catch-all above does not shadow this stub.
  await stubDashboardRulesScript(page);
  await createProfile(page, A);
  await addAccount(page, { name: 'Rule Backup Account', balance: '33333' });

  const original = await page.evaluate(async () => {
    const [account] = await DataProvider.listAccounts();
    const rule = await DataProvider.saveCategoryRule({
      pattern: 'Backup Shop', category: 'shopping', note: 'Round-trip rule',
      accountId: account.id,
    });
    return {
      id: rule.id,
      fields: { pattern: rule.pattern, category: rule.category, note: rule.note },
      accountId: account.id,
      raw: JSON.stringify(await Store.get('categoryRules', rule.id)),
      dump: await DataProvider.exportAll(),
      backup: await DataProvider.exportEncryptedBackup(),
    };
  });
  expect(JSON.parse(original.dump).categoryRules).toHaveLength(1);
  expect(JSON.parse(original.backup).format).toBe('vittimoney-encrypted-backup');

  await lockToLogin(page);
  // The standard flow includes the mandatory recovery confirmation.
  await createProfileFromLogin(page, B);
  const count = await page.evaluate(async ({ backup, secret }) =>
    DataProvider.importEncryptedBackup(backup, secret),
  { backup: original.backup, secret: A.passphrase });
  expect(count).toBeGreaterThan(0);

  const imported = await page.evaluate(async () => {
    const [rules, accounts] = await Promise.all([
      DataProvider.listCategoryRules(), DataProvider.listAccounts(),
    ]);
    return {
      rules,
      accountIds: accounts.map((account) => account.id),
      dump: JSON.stringify(await Store.getAll('categoryRules')),
    };
  });
  expect(imported.rules).toHaveLength(1);
  const rule = imported.rules[0];
  expect(rule.id).not.toBe(original.id);
  expect(rule.profileId).toBe(await page.evaluate(() => Auth.currentProfileId));
  expect(rule).toMatchObject({ ...original.fields, note: 'Round-trip rule' });
  expect(rule.accountId).not.toBe(original.accountId);
  expect(imported.accountIds).toContain(rule.accountId);
  for (const secret of ['Backup Shop', 'Round-trip rule']) {
    expect(imported.dump).not.toContain(secret);
  }
  // Importing into B must not touch A's ciphertext.
  expect(await rawRule(page, original.id)).toBe(original.raw);

  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('the remote facade delegates rules without fetch, push, pull or tombstones', async ({ page }) => {
  const errors = attachDiagnostics(page);
  await stubExternal(page);
  const external = await watchExternal(page);
  // Register last so the catch-all above does not shadow this stub.
  await stubDashboardRulesScript(page);
  await createProfile(page, A);

  // The adapter is opt-in and is not loaded by the app itself; load it here to
  // exercise the same facade the cloud phase would swap in.
  await page.addScriptTag({ url: '/assets/js/remote-provider.js' });

  const result = await page.evaluate(async () => {
    const calls = [];
    const cursor = { updatedAt: '2026-01-01T00:00:00.000Z', id: '00000000-0000-0000-0000-000000000000' };
    const remote = new RemoteProvider({
      local: DataProvider._impl,
      baseUrl: 'https://sync.example.invalid',
      tokenProvider: () => 'test-token',
      fetchImpl: async (url, options) => {
        calls.push({ url, method: options.method, body: options.body || null });
        if (options.method === 'GET') {
          return { ok: true, status: 200, json: async () => ({ cursor, changes: [], hasMore: false }) };
        }
        return { ok: true, status: 200 };
      },
    });
    const kept = await remote.saveCategoryRule({ pattern: 'Kept rule', category: 'food', note: 'local' });
    const dropped = await remote.saveCategoryRule({ pattern: 'Dropped rule', category: 'other', note: 'local' });
    const before = await remote.listCategoryRules();
    await remote.deleteCategoryRule(dropped.id);
    const after = await remote.listCategoryRules();
    const callsBeforeSync = calls.length;
    const pendingBeforeSync = remote.status().pendingDeletes;
    await remote.sync();
    return {
      keptId: kept.id,
      droppedId: dropped.id,
      before,
      after,
      callsBeforeSync,
      pendingBeforeSync,
      pendingAfterSync: remote.status().pendingDeletes,
      calls,
    };
  });

  expect(result.before).toHaveLength(2);
  expect(result.after).toHaveLength(1);
  expect(result.after[0]).toMatchObject({ id: result.keptId, pattern: 'Kept rule' });
  expect(result.callsBeforeSync).toBe(0);
  expect(result.pendingBeforeSync).toBe(0);
  expect(result.pendingAfterSync).toBe(0);
  expect(result.calls.some((call) => call.url.indexOf('categoryRules') !== -1)).toBe(false);
  expect(result.calls.some((call) => call.method === 'DELETE')).toBe(false);
  expect(result.calls.some((call) => (call.body || '').indexOf(result.keptId) !== -1)).toBe(false);
  expect(await page.evaluate(async () => (await DataProvider.listCategoryRules()).map((rule) => rule.id)))
    .toEqual([result.keptId]);
  expect(await rawRule(page, result.droppedId)).toBe('null');

  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
