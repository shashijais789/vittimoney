// Node-only tests for the opt-in encrypted sync adapter. No browser, no DB,
// no real network: the fake fetch records every request for inspection.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const RemoteProvider = require('../assets/js/remote-provider.js');

const PROFILE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ALLOWED = [
  'accounts', 'transactions', 'loans', 'goals', 'settings',
  'calculatorRuns', 'sips', 'budgets', 'holdings', 'documents',
  'snapshots'
];
const BASE = 'https://api.test';
const ZERO_ID = '00000000-0000-0000-0000-000000000000';
const C1 = { updatedAt: '2026-01-01T00:00:00.000Z', id: ZERO_ID };
const C2 = { updatedAt: '2026-02-01T00:00:00.000Z', id: ZERO_ID };
const FACADE_PATH = path.join(__dirname, '..', 'assets', 'js', 'data-provider.js');
// Previously missing from DELEGATED; these must stay on the remote facade.
const LOCAL_ONLY = [
  'finishProfileCreation', 'unlockWithRecovery',
  'exportEncryptedBackup', 'importEncryptedBackup'
];
// Custom report views and categorisation rules are local-only delegates:
// no fetch, no push, no pull, no tombstones.
const REPORT_METHODS = ['listReports', 'saveReport', 'deleteReport'];
const RULE_METHODS = ['listCategoryRules', 'saveCategoryRule', 'deleteCategoryRule'];

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function makeStore(seed) {
  const data = new Map();
  const calls = [];
  const key = (store, id) => store + '\u0000' + String(id);
  Object.keys(seed || {}).forEach((store) => {
    (seed[store] || []).forEach((row) => {
      data.set(key(store, store === 'settings' ? row.profileId : row.id), clone(row));
    });
  });
  return {
    calls: calls,
    async get(store, id) { return clone(data.get(key(store, id)) || null); },
    async getAll(store, index, value) {
      const rows = [];
      const prefix = store + '\u0000';
      for (const [k, row] of data) {
        if (k.indexOf(prefix) !== 0) continue;
        if (index === 'profileId' && value != null && row.profileId !== value) continue;
        rows.push(clone(row));
      }
      return rows;
    },
    async put(store, row) {
      calls.push({ op: 'put', store: store, row: clone(row) });
      data.set(key(store, store === 'settings' ? row.profileId : row.id), clone(row));
    },
    async delete(store, id) {
      calls.push({ op: 'delete', store: store, id: id });
      data.delete(key(store, id));
    },
    snapshot() { return clone(Array.from(data.entries())); }
  };
}

function makeLocal(store, session) {
  const local = {
    store: store,
    auth: { currentProfileId: session ? session.id : null },
    getSession() { return session; },
    isLoggedIn() { return !!session; },
    listAccounts() { return Promise.resolve([]); }
  };
  const deleters = {
    deleteAccount: 'accounts', deleteTransaction: 'transactions', deleteLoan: 'loans',
    deleteGoal: 'goals', deleteRun: 'calculatorRuns', deleteSip: 'sips',
    deleteBudget: 'budgets', deleteHolding: 'holdings', deleteDocument: 'documents',
    deleteImportBatch: 'documents', deleteSnapshot: 'snapshots'
  };
  Object.keys(deleters).forEach((method) => {
    const storeName = deleters[method];
    local[method] = async function (id) { await store.delete(storeName, id); return id; };
  });
  return local;
}

function jsonResponse(body, status) {
  const code = status || 200;
  return { ok: code >= 200 && code < 300, status: code, json: async () => body };
}

function defaultHandler(syncPayload) {
  return async function (url, options) {
    const method = (options && options.method) || 'GET';
    if (url.indexOf('/v1/sync') !== -1) {
      return jsonResponse(syncPayload || { cursor: C1, changes: [], hasMore: false });
    }
    if (method === 'PUT') {
      const body = JSON.parse(options.body);
      return jsonResponse(Object.assign({}, body));
    }
    if (method === 'DELETE') return jsonResponse({}, 204);
    return jsonResponse({}, 404);
  };
}

function makeFetch(handler) {
  const calls = [];
  const fn = async function (url, options) {
    calls.push({ url: url, method: (options && options.method) || 'GET', options: options });
    return handler(url, options);
  };
  fn.calls = calls;
  return fn;
}

function makeProvider(local, fetchImpl) {
  return new RemoteProvider({
    local: local,
    baseUrl: BASE,
    tokenProvider: async () => 'token-123',
    fetchImpl: fetchImpl
  });
}

function row(id, profileId, overrides) {
  return Object.assign({
    id: id, profileId: profileId, iv: [1, 2, 3], ct: [4, 5, 6], keyVersion: 1
  }, overrides || {});
}

test('construction and delegation are inert: no fetch until sync() is called', async () => {
  const store = makeStore();
  const fetchImpl = makeFetch(defaultHandler());
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);
  assert.equal(fetchImpl.calls.length, 0);
  assert.deepEqual(await provider.listAccounts(), []);
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(provider.status().syncing, false);
});

test('sync pushes only opaque fields for allowed stores; analytics are never requested', async () => {
  const seed = {};
  ALLOWED.forEach((store) => { seed[store] = [row(store + '-id', PROFILE)]; });
  seed.analyticsConsent = [row('consent', PROFILE)];
  seed.analyticsEvents = [row('event', PROFILE)];
  const store = makeStore(seed);
  const fetchImpl = makeFetch(defaultHandler({
    cursor: C1,
    // A remote analytics row must be ignored even when its profile matches.
    changes: [{ store: 'analyticsEvents', id: 'remote-event', profileId: PROFILE,
      iv: 'QUJD', ct: 'REVG', updatedAt: '2026-03-01T00:00:00.000Z' }],
    hasMore: false
  }));
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);
  await provider.sync();

  const puts = fetchImpl.calls.filter((c) => c.method === 'PUT');
  assert.equal(puts.length, ALLOWED.length);
  puts.forEach((call) => {
    assert.ok(ALLOWED.some((name) => call.url === BASE + '/v1/records/' + name), call.url);
    assert.ok(call.url.indexOf('analytics') === -1);
    const body = JSON.parse(call.options.body);
    assert.deepEqual(Object.keys(body).sort(), ['ct', 'id', 'iv', 'keyVersion', 'profileId', 'updatedAt']);
    assert.equal(typeof body.iv, 'string');
    assert.equal(typeof body.ct, 'string');
    assert.equal(body.profileId, PROFILE);
    assert.equal(call.options.headers.Authorization, 'Bearer token-123');
  });
  const syncUrls = fetchImpl.calls.filter((c) => c.method === 'GET').map((c) => c.url);
  assert.equal(syncUrls.length, 1);
  assert.ok(syncUrls[0].indexOf('analytics') === -1);
  assert.ok(store.calls.every((c) => c.store.indexOf('analytics') === -1));
});

test('base64 is passed through on push and decoded to numeric arrays on pull', async () => {
  const store = makeStore({
    accounts: [row('already-wire', PROFILE, { iv: 'QUJD', ct: 'REVG' })]
  });
  const fetchImpl = makeFetch(defaultHandler({
    cursor: C1,
    changes: [{ store: 'transactions', id: 'remote-1', profileId: PROFILE,
      iv: 'QUJD', ct: 'REVG', keyVersion: 2, updatedAt: '2026-02-01T00:00:00.000Z' }],
    hasMore: false
  }));
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);

  await provider.sync();

  const putBody = JSON.parse(fetchImpl.calls.find((c) => c.method === 'PUT').options.body);
  assert.equal(putBody.iv, 'QUJD', 'a row already in base64 form must pass through');
  assert.equal(putBody.ct, 'REVG');
  const pulled = store.calls.find((c) => c.op === 'put' && c.store === 'transactions');
  assert.ok(pulled, 'remote row was not written');
  assert.deepEqual(pulled.row.iv, [65, 66, 67]);
  assert.deepEqual(pulled.row.ct, [68, 69, 70]);
  assert.equal(pulled.row.keyVersion, 2);
  const written = await store.get('transactions', 'remote-1');
  assert.deepEqual(written.iv, [65, 66, 67]);
});

test('malformed base64 is rejected clearly and leaves local data untouched', async () => {
  const store = makeStore({ accounts: [row('a-1', PROFILE)] });
  const fetchImpl = makeFetch(defaultHandler({
    cursor: C1,
    changes: [{ store: 'accounts', id: 'bad', profileId: PROFILE,
      iv: 'not base64!', ct: 'REVG', updatedAt: '2026-03-01T00:00:00.000Z' }],
    hasMore: false
  }));
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);
  const before = store.snapshot();
  await assert.rejects(provider.sync(), /base64/);
  assert.deepEqual(store.snapshot(), before);
  assert.match(provider.status().lastError, /base64/);
});

test('remote rows for a different profile are ignored', async () => {
  const store = makeStore();
  const fetchImpl = makeFetch(defaultHandler({
    cursor: C1,
    changes: [{ store: 'accounts', id: 'foreign', profileId: OTHER,
      iv: 'QUJD', ct: 'REVG', updatedAt: '2026-03-01T00:00:00.000Z' }],
    hasMore: false
  }));
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);
  await provider.sync();
  assert.equal(fetchImpl.calls.filter((c) => c.method === 'PUT').length, 0);
  assert.equal(store.calls.filter((c) => c.op === 'put').length, 0);
  assert.equal(await store.get('accounts', 'foreign'), null);
});

test('newer remote rows are written; older remote rows never clobber local data', async () => {
  const stamp = '2026-01-02T00:00:00.000Z';
  const store = makeStore({
    accounts: [
      row('a-newer', PROFILE, { updatedAt: stamp }),
      row('a-older', PROFILE, { updatedAt: stamp })
    ]
  });
  const fetchImpl = makeFetch(defaultHandler({
    cursor: C1,
    changes: [
      { store: 'accounts', id: 'a-newer', profileId: PROFILE,
        iv: 'RVdH', ct: 'SElK', updatedAt: '2026-01-03T00:00:00.000Z' },
      { store: 'accounts', id: 'a-older', profileId: PROFILE,
        iv: 'QUJD', ct: 'REVG', updatedAt: '2026-01-01T00:00:00.000Z' }
    ],
    hasMore: false
  }));
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);
  await provider.sync();

  const newer = await store.get('accounts', 'a-newer');
  const older = await store.get('accounts', 'a-older');
  assert.deepEqual(newer.iv, [69, 87, 71]);
  assert.deepEqual(older.iv, [1, 2, 3], 'an older remote row must be skipped');
  assert.equal(older.updatedAt, stamp);
});

test('a local delete is flushed as a DELETE tombstone', async () => {
  const store = makeStore({ accounts: [row('a-1', PROFILE)] });
  const fetchImpl = makeFetch(defaultHandler());
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);
  await provider.deleteAccount('a-1');
  assert.equal(provider.status().pendingDeletes, 1);
  await provider.sync();

  const deletes = fetchImpl.calls.filter((c) => c.method === 'DELETE');
  assert.equal(deletes.length, 1);
  assert.equal(
    deletes[0].url,
    BASE + '/v1/records/accounts/a-1?profileId=' + encodeURIComponent(PROFILE)
  );
  assert.equal(deletes[0].options.headers.Authorization, 'Bearer token-123');
  assert.equal(provider.status().pendingDeletes, 0);
  assert.equal(await store.get('accounts', 'a-1'), null);
});

test('remote failure leaves local data untouched and records a clear status', async () => {
  const store = makeStore({ accounts: [row('a-1', PROFILE)] });
  const fetchImpl = makeFetch(async function (url, options) {
    if ((options.method || 'GET') === 'GET') return jsonResponse({}, 503);
    return defaultHandler()(url, options);
  });
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);
  const before = store.snapshot();
  await assert.rejects(provider.sync(), /HTTP 503/);
  assert.deepEqual(store.snapshot(), before);
  assert.match(provider.status().lastError, /HTTP 503/);
  assert.equal(provider.status().syncing, false);
});

test('pagination follows both cursor fields until hasMore is false', async () => {
  const fetchImpl = makeFetch(async function (url, options) {
    if (url.indexOf('since=' + encodeURIComponent(C1.updatedAt)) !== -1) {
      return jsonResponse({ cursor: C2, changes: [], hasMore: false });
    }
    return jsonResponse({ cursor: C1, changes: [], hasMore: true });
  });
  const provider = makeProvider(makeLocal(makeStore(), { id: PROFILE }), fetchImpl);
  const result = await provider.sync();
  const gets = fetchImpl.calls.filter((c) => c.method === 'GET').map((c) => c.url);
  assert.equal(gets.length, 2);
  assert.ok(gets[0].startsWith(BASE + '/v1/sync?limit=500&profileId='));
  const second = new URL(gets[1]).searchParams;
  assert.equal(second.get('since'), C1.updatedAt);
  assert.equal(second.get('sinceId'), C1.id, 'next page must carry both cursor fields');
  assert.equal(second.get('profileId'), PROFILE);
  assert.deepEqual(result.cursor, C2);
  assert.deepEqual(provider.status().cursor, C2);
});

test('keyset pagination applies every row sharing a boundary timestamp', async () => {
  const stamp = '2026-04-01T00:00:00.000Z';
  const idA = '11111111-1111-4111-8111-111111111111';
  const idB = '22222222-2222-4222-8222-222222222222';
  const rows = [
    { store: 'accounts', id: idA, profileId: PROFILE,
      iv: 'QUJD', ct: 'REVG', updatedAt: stamp },
    { store: 'accounts', id: idB, profileId: PROFILE,
      iv: 'R0hJ', ct: 'SkxN', updatedAt: stamp }
  ];
  const store = makeStore();
  const fetchImpl = makeFetch(async function (url, options) {
    const query = new URL(url).searchParams;
    const since = query.get('since') || '';
    const sinceId = query.get('sinceId') || '';
    const remaining = rows.filter((row) => (
      !since || row.updatedAt > since || (row.updatedAt === stamp && row.id > sinceId)
    ));
    if (!remaining.length) {
      return jsonResponse({
        cursor: { updatedAt: stamp, id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' },
        changes: [], hasMore: false
      });
    }
    const change = remaining[0];
    return jsonResponse({
      cursor: { updatedAt: change.updatedAt, id: change.id },
      changes: [change], hasMore: remaining.length > 1
    });
  });
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);
  const result = await provider.sync();

  const gets = fetchImpl.calls.filter((c) => c.method === 'GET');
  assert.equal(gets.length, 2, 'both rows share a timestamp and need two pages');
  const second = new URL(gets[1].url).searchParams;
  assert.equal(second.get('since'), stamp);
  assert.equal(second.get('sinceId'), idA, 'resume after the last id, not past the whole timestamp');
  assert.deepEqual(await store.get('accounts', idA), {
    id: idA, profileId: PROFILE, iv: [65, 66, 67], ct: [68, 69, 70], updatedAt: stamp
  });
  assert.deepEqual((await store.get('accounts', idB)).iv, [71, 72, 73]);
  assert.equal(result.pulled, 2, 'the row on the boundary timestamp must not be skipped');
  assert.deepEqual(result.cursor, { updatedAt: stamp, id: idB });
});

test('a malformed keyset cursor is rejected before any local write', async () => {
  const store = makeStore();
  const fetchImpl = makeFetch(defaultHandler({
    cursor: { updatedAt: 'not-a-date', id: ZERO_ID }, changes: [], hasMore: false
  }));
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);
  const before = store.snapshot();
  await assert.rejects(provider.sync(), /invalid sync cursor/);
  assert.deepEqual(store.snapshot(), before);
});

test('a hasMore page that does not advance the keyset is rejected', async () => {
  const stamp = '2026-05-01T00:00:00.000Z';
  const id = '33333333-3333-4333-8333-333333333333';
  const fetchImpl = makeFetch(async function () {
    return jsonResponse({ cursor: { updatedAt: stamp, id }, changes: [], hasMore: true });
  });
  const provider = makeProvider(makeLocal(makeStore(), { id: PROFILE }), fetchImpl);
  await assert.rejects(provider.sync(), /did not advance/);
  const gets = fetchImpl.calls.filter((c) => c.method === 'GET');
  assert.equal(gets.length, 2, 'must stop instead of looping on the same keyset');
  assert.equal(new URL(gets[1].url).searchParams.get('sinceId'), id);
});

test('a settings row without an id gets a persisted UUID before being pushed', async () => {
  const store = makeStore({ settings: [{ profileId: PROFILE, iv: [7], ct: [8] }] });
  const fetchImpl = makeFetch(defaultHandler());
  const provider = makeProvider(makeLocal(store, { id: PROFILE }), fetchImpl);
  await provider.sync();

  const localRow = await store.get('settings', PROFILE);
  assert.match(localRow.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  const putBody = JSON.parse(fetchImpl.calls.find((c) => c.method === 'PUT').options.body);
  assert.equal(putBody.id, localRow.id);
  assert.equal(putBody.profileId, PROFILE);
});

test('sync requires a base URL, a token provider and an unlocked profile', async () => {
  const store = makeStore();
  const local = makeLocal(store, { id: PROFILE });
  const fetchImpl = makeFetch(defaultHandler());

  await assert.rejects(new RemoteProvider({ local: local, fetchImpl: fetchImpl }).sync(), /baseUrl/);
  await assert.rejects(new RemoteProvider({
    local: local, baseUrl: BASE, fetchImpl: fetchImpl
  }).sync(), /tokenProvider/);
  await assert.rejects(new RemoteProvider({
    local: makeLocal(store, null), baseUrl: BASE, fetchImpl: fetchImpl,
    tokenProvider: async () => 't'
  }).sync(), /locked/);
  assert.equal(fetchImpl.calls.length, 0);
});

test('RemoteProvider implements the full DataProvider facade', async () => {
  // Derive the contract from the facade source so a future facade method
  // cannot be added without also being present on the remote provider.
  const src = fs.readFileSync(FACADE_PATH, 'utf8');
  const start = src.indexOf('const DataProvider = {');
  assert.notEqual(start, -1, 'DataProvider facade not found');
  const end = src.indexOf('\n};', start);
  assert.notEqual(end, -1, 'DataProvider facade terminator not found');
  const body = src.slice(start, end);
  const methods = Array.from(
    body.matchAll(/^  ([A-Za-z_$][\w$]*)\([^)]*\) \{/gm),
    (match) => match[1]
  ).filter((name) => name !== 'setProvider' && !name.startsWith('_'));

  assert.ok(methods.length > 30, 'facade parsing produced too few methods');
  LOCAL_ONLY.concat(REPORT_METHODS, RULE_METHODS).forEach((name) => {
    assert.ok(methods.includes(name), 'facade no longer declares ' + name);
  });
  methods.forEach((name) => {
    assert.equal(typeof RemoteProvider.prototype[name], 'function',
      'RemoteProvider.prototype.' + name + ' must be a function');
  });
  REPORT_METHODS.concat(RULE_METHODS).forEach((name) => {
    assert.equal(typeof RemoteProvider.prototype[name], 'function',
      'RemoteProvider.prototype.' + name + ' must stay a local-only delegate');
  });

  // Auth/backup, report and rule members remain local-only: delegation must
  // not touch the wire or enqueue a remote tombstone.
  const fetchImpl = makeFetch(defaultHandler());
  const local = makeLocal(makeStore(), { id: PROFILE });
  LOCAL_ONLY.concat(REPORT_METHODS, RULE_METHODS).forEach((name) => {
    local[name] = () => 'local:' + name;
  });
  const provider = makeProvider(local, fetchImpl);
  LOCAL_ONLY.concat(REPORT_METHODS, RULE_METHODS).forEach((name) => {
    assert.equal(provider[name](), 'local:' + name);
  });
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(provider.status().pendingDeletes, 0);
});

test('report delegates forward arguments to the local provider without fetch', async () => {
  const fetchImpl = makeFetch(defaultHandler());
  const local = makeLocal(makeStore(), { id: PROFILE });
  const seen = [];
  const view = { id: 'report-1', name: 'My report', filter: { accountId: 'acct-1' } };
  local.listReports = (...args) => { seen.push(['listReports', args]); return ['report-1']; };
  local.saveReport = (...args) => { seen.push(['saveReport', args]); return view; };
  local.deleteReport = (...args) => { seen.push(['deleteReport', args]); return undefined; };
  const provider = makeProvider(local, fetchImpl);

  assert.deepEqual(await provider.listReports(), ['report-1']);
  assert.equal(await provider.saveReport(view), view);
  await provider.deleteReport('report-1');
  assert.deepEqual(seen, [
    ['listReports', []],
    ['saveReport', [view]],
    ['deleteReport', ['report-1']],
  ]);
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(provider.status().pendingDeletes, 0);
});

test('category rule delegates forward arguments to the local provider without fetch', async () => {
  const fetchImpl = makeFetch(defaultHandler());
  const local = makeLocal(makeStore(), { id: PROFILE });
  const seen = [];
  const rule = {
    id: 'rule-1', profileId: PROFILE, pattern: 'Coffee Shop',
    category: 'food', note: 'local only',
  };
  local.listCategoryRules = (...args) => { seen.push(['listCategoryRules', args]); return [rule]; };
  local.saveCategoryRule = (...args) => { seen.push(['saveCategoryRule', args]); return rule; };
  local.deleteCategoryRule = (...args) => { seen.push(['deleteCategoryRule', args]); return undefined; };
  const provider = makeProvider(local, fetchImpl);

  assert.deepEqual(await provider.listCategoryRules(), [rule]);
  assert.equal(await provider.saveCategoryRule(rule), rule);
  await provider.deleteCategoryRule('rule-1');
  assert.deepEqual(seen, [
    ['listCategoryRules', []],
    ['saveCategoryRule', [rule]],
    ['deleteCategoryRule', ['rule-1']],
  ]);
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(provider.status().pendingDeletes, 0);
  assert.deepEqual(provider._tombstones, []);
});

test('category rules never sync: seeded rows are ignored and deletes enqueue no tombstone', async () => {
  const seeded = row('rule-1', PROFILE, {
    pattern: 'Coffee Shop', category: 'food', note: 'never leaves this device',
  });
  const store = makeStore({ categoryRules: [seeded] });
  const fetchImpl = makeFetch(defaultHandler({
    cursor: C1,
    changes: [{ store: 'categoryRules', id: 'remote-rule', profileId: PROFILE,
      iv: 'QUJD', ct: 'REVG', updatedAt: '2026-03-01T00:00:00.000Z' }],
    hasMore: false
  }));
  const local = makeLocal(store, { id: PROFILE });
  local.listCategoryRules = () => store.getAll('categoryRules', 'profileId', PROFILE);
  local.saveCategoryRule = async (rule) => { await store.put('categoryRules', rule); return rule; };
  local.deleteCategoryRule = async (id) => { await store.delete('categoryRules', id); };
  const provider = makeProvider(local, fetchImpl);

  await provider.sync();

  // No push, no pull and no request of any kind mentions categoryRules.
  assert.equal(fetchImpl.calls.filter((c) => c.url.indexOf('categoryRules') !== -1).length, 0);
  assert.equal(fetchImpl.calls.filter((c) => c.method === 'PUT').length, 0);
  assert.equal(fetchImpl.calls.filter((c) => c.method === 'DELETE').length, 0);
  assert.equal(fetchImpl.calls.filter((c) => c.method === 'GET').length, 1);
  assert.ok(store.calls.every((c) => c.store !== 'categoryRules'));
  assert.deepEqual(await store.get('categoryRules', 'rule-1'), seeded);
  assert.equal(await store.get('categoryRules', 'remote-rule'), null);

  // A local rule delete must not leave a tombstone for a later sync to flush.
  await provider.deleteCategoryRule('rule-1');
  assert.equal(provider.status().pendingDeletes, 0);
  assert.deepEqual(provider._tombstones, []);
  assert.equal(await store.get('categoryRules', 'rule-1'), null);
  await provider.sync();
  assert.equal(fetchImpl.calls.filter((c) => c.method === 'DELETE').length, 0);
  assert.equal(fetchImpl.calls.filter((c) => c.url.indexOf('categoryRules') !== -1).length, 0);
});
