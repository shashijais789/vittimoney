// Contract tests for the reference sync API. No Postgres, credentials or
// network: pool and authentication are injected into the real handler.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const {
  handler, allowedOriginsFromEnv, isCursorId, parseSince, syncQuery, mapWriteError
} = require('./api');

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROFILE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333'
];
const ZERO_ID = '00000000-0000-0000-0000-000000000000';
const EPOCH = '1970-01-01T00:00:00.000Z';
const IV = 'QUJD';
const CT = 'REVG';

function makeReq(method, url, headers, body) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  req.method = method;
  req.url = url;
  req.headers = Object.assign({}, headers);
  return req;
}

function makeRes() {
  return {
    headers: {},
    statusCode: 200,
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    writeHead(code, headers) {
      this.statusCode = code;
      if (!headers) return;
      Object.keys(headers).forEach((name) => this.setHeader(name, headers[name]));
    },
    end(body) { if (body != null) this.body += body; }
  };
}

async function call(req, deps) {
  const res = makeRes();
  await handler(req, res, deps);
  return res;
}

function apiDeps(pool) {
  return {
    pool: pool || { query: async () => { throw new Error('unexpected database query'); } },
    authenticate: async () => OWNER
  };
}

function makeSyncPool(dataset) {
  const calls = [];
  return {
    calls: calls,
    async query(sql, params) {
      calls.push({ sql: sql, params: params });
      if (sql.startsWith('SELECT 1 FROM profiles')) return { rowCount: 1, rows: [{ one: 1 }] };
      const table = /FROM ([a-z_]+)/.exec(sql);
      if (!table) throw new Error('Unexpected SQL: ' + sql);
      const [owner, profile, since, sinceId, limit] = params;
      const rows = (dataset[table[1]] || [])
        .filter((row) => (
          row.owner_uid === owner && row.profile_id === profile &&
          (row.updated_at > since || (row.updated_at === since && row.id > sinceId))
        ))
        .sort((a, b) => (
          a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id)
        ))
        .slice(0, limit);
      return { rowCount: rows.length, rows: rows };
    }
  };
}

function row(id, updatedAt) {
  return {
    id: id, profile_id: PROFILE, owner_uid: OWNER,
    iv: IV, ct: CT, key_version: 1, updated_at: updatedAt, deleted: false
  };
}

test('health works without pg, DATABASE_URL or a bearer token', async () => {
  const res = await call(makeReq('GET', '/v1/health'), {});
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), { ok: true, version: 1 });
});

test('CORS defaults to the production origin only; localhost is dev-only or explicit', async () => {
  const prod = allowedOriginsFromEnv({ NODE_ENV: 'production' });
  assert.deepEqual(Array.from(prod), ['https://vittimoney.com']);

  const dev = allowedOriginsFromEnv({ NODE_ENV: 'development' });
  assert.equal(dev.has('https://vittimoney.com'), true);
  assert.equal(dev.has('http://localhost:3000'), true);
  assert.equal(dev.has('http://127.0.0.1:3000'), true);

  const explicit = allowedOriginsFromEnv({
    NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://api.example.com, http://localhost:3000'
  });
  assert.deepEqual(Array.from(explicit), ['https://api.example.com', 'http://localhost:3000']);

  const blocked = await call(makeReq('GET', '/v1/health', {
    origin: 'http://localhost:3000'
  }), { allowedOrigins: prod });
  assert.equal(blocked.headers['access-control-allow-origin'], undefined);

  const allowed = await call(makeReq('GET', '/v1/health', {
    origin: 'https://vittimoney.com'
  }), { allowedOrigins: prod });
  assert.equal(allowed.headers['access-control-allow-origin'], 'https://vittimoney.com');
  assert.equal(allowed.headers.vary, 'Origin');
});

test('parseSince builds a full keyset and rejects malformed cursor fields', () => {
  assert.deepEqual(parseSince(new URLSearchParams()), { updatedAt: EPOCH, id: ZERO_ID });
  const stamp = '2026-06-01T00:00:00.000Z';
  assert.deepEqual(parseSince(new URLSearchParams(`since=${stamp}&sinceId=${IDS[0]}`)), {
    updatedAt: stamp, id: IDS[0]
  });
  assert.equal(isCursorId(ZERO_ID), true);
  assert.equal(isCursorId('nope'), false);
  assert.throws(() => parseSince(new URLSearchParams('since=not-a-date')), /since must be an ISO timestamp/);
  assert.throws(() => parseSince(new URLSearchParams('sinceId=nope')), /sinceId must be a UUID/);
});

test('sync SQL is a keyset query on (updated_at, id), not a timestamp-only cursor', () => {
  const sql = syncQuery('accounts', 'accounts');
  assert.match(sql, new RegExp(
    'WHERE owner_uid = \\$1 AND profile_id = \\$2 ' +
    'AND \\(updated_at > \\$3 OR \\(updated_at = \\$3 AND id > \\$4\\)\\) ' +
    'ORDER BY updated_at, id LIMIT \\$5'
  ));
});

test('sync pages never skip rows that share the boundary timestamp', async () => {
  const stamp = '2026-06-01T00:00:00.000Z';
  const pool = makeSyncPool({ accounts: IDS.map((id) => row(id, stamp)) });
  const seen = [];
  let since = '';
  let sinceId = '';

  for (let page = 0; page < IDS.length; page++) {
    const path = '/v1/sync?limit=1&profileId=' + PROFILE +
      (since ? '&since=' + encodeURIComponent(since) + '&sinceId=' + encodeURIComponent(sinceId) : '');
    const res = await call(makeReq('GET', path, { authorization: 'Bearer t' }), apiDeps(pool));
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.changes.length, 1);
    seen.push(body.changes[0].id);
    assert.deepEqual(Object.keys(body.cursor).sort(), ['id', 'updatedAt']);
    assert.equal(body.cursor.updatedAt, stamp);
    assert.equal(body.hasMore, page < IDS.length - 1);
    since = body.cursor.updatedAt;
    sinceId = body.cursor.id;
  }

  assert.deepEqual(seen, IDS);
  const syncCalls = pool.calls.filter((entry) => entry.sql.includes('AS store'));
  assert.equal(syncCalls.length, IDS.length * 12, 'every page queries each record table');
  assert.deepEqual(syncCalls[0].params, [OWNER, PROFILE, EPOCH, ZERO_ID, 2]);
  assert.deepEqual(syncCalls[12].params, [OWNER, PROFILE, stamp, IDS[0], 2]);
  assert.deepEqual(syncCalls[24].params, [OWNER, PROFILE, stamp, IDS[1], 2]);
});

test('sync rejects malformed cursor parameters with 400', async () => {
  const pool = makeSyncPool({});
  for (const [query, message] of [
    ['since=not-a-date', 'since must be an ISO timestamp'],
    ['sinceId=nope', 'sinceId must be a UUID']
  ]) {
    const res = await call(makeReq('GET', '/v1/sync?' + query + '&profileId=' + PROFILE, {
      authorization: 'Bearer t'
    }), apiDeps(pool));
    assert.equal(res.statusCode, 400);
    assert.equal(JSON.parse(res.body).error.message, message);
  }
  assert.equal(pool.calls.length, 0, 'invalid cursors must fail before any query');
});

test('a second profile for one owner returns 409 instead of a raw 23505 error', async () => {
  const duplicate = Object.assign(new Error('duplicate key value violates unique constraint'), {
    code: '23505', constraint: 'profiles_owner_uid_uidx'
  });
  const pool = { query: async () => { throw duplicate; } };
  const res = await call(makeReq('POST', '/v1/profiles', { authorization: 'Bearer t' }, {
    id: IDS[0], profileId: PROFILE, iv: IV, ct: CT
  }), apiDeps(pool));
  assert.equal(res.statusCode, 409);
  assert.deepEqual(JSON.parse(res.body), {
    error: { code: 'conflict', message: 'Profile already exists for this owner' }
  });

  const unrelated = Object.assign(new Error('other unique violation'), {
    code: '23505', constraint: 'profiles_pkey'
  });
  assert.equal(mapWriteError(unrelated), unrelated, 'only the owner constraint is a clean conflict');
});

test('schema has no client-role grants, no dead verifier and explicit API grants', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  assert.doesNotMatch(sql, /grant[^;]*\bto\s+authenticated\b/i);
  assert.doesNotMatch(sql, /on all tables in schema public/i);
  assert.doesNotMatch(sql, /verify_token_hash/i);
  assert.match(sql, /grant select, insert on public\.profiles to vittimoney_api/i);
  assert.match(sql, /grant select, insert, update on public\.accounts to vittimoney_api/i);
  assert.doesNotMatch(sql, /grant[^;]*analytics/i, 'analytics rollups stay out of client roles');
});

test('the dead verification endpoint is gone and never touches the database', async () => {
  const pool = makeSyncPool({});
  const res = await call(makeReq('POST', '/v1/profiles/' + PROFILE + '/verify', {
    authorization: 'Bearer t'
  }, { token: 'unused' }), apiDeps(pool));
  assert.equal(res.statusCode, 404);
  assert.equal(JSON.parse(res.body).error.code, 'not_found');
  assert.equal(pool.calls.length, 0);
});
