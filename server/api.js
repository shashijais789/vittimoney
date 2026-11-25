// api.js — reference sync API for VittiMoney encrypted records.
// Deploy beside Postgres (Neon, Supabase or self-hosted). Never on GitHub Pages.
// The browser sends only opaque ciphertext plus a short-lived bearer token.

'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { STORES, STORE_TABLES, httpError, isUuid, isBase64, validateEncrypted } = require('./validation');

const PORT = Number(process.env.PORT || 8787);
const DATABASE_URL = process.env.DATABASE_URL;
const AUTH_USERINFO_URL = process.env.AUTH_USERINFO_URL;
const DEV_USER_ID = process.env.DEV_USER_ID || '00000000-0000-0000-0000-000000000001';
const MAX_BODY = 1024 * 1024;
const ALLOWED_ORIGINS = new Set((process.env.ALLOWED_ORIGINS ||
  'https://vittimoney.com,http://localhost:3000,http://127.0.0.1:3000')
  .split(',').map((s) => s.trim()).filter(Boolean));

if (!DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
if (!AUTH_USERINFO_URL && process.env.NODE_ENV === 'production') {
  console.error('AUTH_USERINFO_URL is required in production');
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : undefined,
  max: Number(process.env.PGPOOL_MAX || 5)
});

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(httpError(413, 'invalid_record', 'Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(httpError(400, 'invalid_record', 'Body must be valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function authenticate(req) {
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!match) throw httpError(401, 'unauthorized', 'Missing bearer token');
  const token = match[1];

  if (!AUTH_USERINFO_URL) {
    // Development only: production refuses to start without a real verifier.
    return DEV_USER_ID;
  }
  let response;
  try {
    response = await fetch(AUTH_USERINFO_URL, {
      headers: { Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(5000)
    });
  } catch (e) {
    throw httpError(503, 'auth_unavailable', 'Auth service unavailable');
  }
  if (!response.ok) throw httpError(401, 'unauthorized', 'Invalid bearer token');
  const user = await response.json();
  const uid = user.id || user.sub;
  if (!isUuid(uid)) throw httpError(401, 'unauthorized', 'Auth service returned no valid subject');
  return uid;
}

async function assertProfileOwner(profileId, ownerUid) {
  const { rowCount } = await pool.query(
    'SELECT 1 FROM profiles WHERE id = $1 AND owner_uid = $2', [profileId, ownerUid]
  );
  if (!rowCount) throw httpError(403, 'forbidden', 'Profile does not belong to this user');
}

function recordView(row) {
  return {
    store: row.store || undefined,
    id: row.id,
    profileId: row.profile_id,
    iv: row.iv,
    ct: row.ct,
    keyVersion: row.key_version,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
    deleted: Boolean(row.deleted)
  };
}

async function handleSync(req, res, ownerUid, params) {
  const since = params.get('since');
  if (since && Number.isNaN(Date.parse(since))) {
    throw httpError(400, 'invalid_record', 'since must be an ISO timestamp');
  }
  const profileId = params.get('profileId');
  if (!isUuid(profileId)) {
    throw httpError(400, 'invalid_record', 'profileId must be a UUID');
  }
  await assertProfileOwner(profileId, ownerUid);
  const rawLimit = Number(params.get('limit') || 500);
  const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 500, 1), 1000);
  const from = since || '1970-01-01T00:00:00.000Z';
  const changes = [];

  for (const [store, table] of Object.entries(STORE_TABLES)) {
    const { rows } = await pool.query(
      `SELECT '${store}'::text AS store, id, profile_id, iv, ct, key_version, updated_at, deleted ` +
      `FROM ${table} WHERE owner_uid = $1 AND profile_id = $2 AND updated_at > $3 ` +
      `ORDER BY updated_at, id LIMIT $4`,
      [ownerUid, profileId, from, limit + 1]
    );
    changes.push(...rows.map(recordView));
  }
  changes.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id));
  const page = changes.slice(0, limit);
  json(res, 200, {
    cursor: page.length ? page[page.length - 1].updatedAt : from,
    changes: page,
    hasMore: changes.length > limit
  });
}

async function handleProfiles(req, res, ownerUid) {
  const body = await readBody(req);
  const keyVersion = validateEncrypted(body);
  const { rows } = await pool.query(
    `INSERT INTO profiles (id, owner_uid, iv, ct, key_version)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO NOTHING RETURNING id, iv, ct, key_version, created_at`,
    [body.id, ownerUid, body.iv, body.ct, keyVersion]
  );
  if (!rows.length) throw httpError(409, 'conflict', 'Profile already exists for this id');
  json(res, 201, recordView({ ...rows[0], store: 'profiles' }));
}

async function handleVerify(req, res, ownerUid, profileId) {
  if (!isUuid(profileId)) throw httpError(400, 'invalid_record', 'profileId must be a UUID');
  const body = await readBody(req);
  if (typeof body.token !== 'string' || !body.token) {
    throw httpError(400, 'invalid_record', 'verification token is required');
  }
  const { rows } = await pool.query(
    'SELECT verify_token_hash FROM profiles WHERE id = $1 AND owner_uid = $2', [profileId, ownerUid]
  );
  if (!rows.length) throw httpError(404, 'forbidden', 'Profile not found');
  const expected = Buffer.from(rows[0].verify_token_hash || '', 'hex');
  const actual = crypto.createHash('sha256').update(body.token).digest();
  const ok = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  if (!ok) throw httpError(401, 'unauthorized', 'Verification failed');
  json(res, 200, { ok: true });
}

async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/v1/health') {
      return json(res, 200, { ok: true, version: 1 });
    }

    const ownerUid = await authenticate(req);

    if (req.method === 'GET' && url.pathname === '/v1/profile') {
      const { rows } = await pool.query(
        'SELECT id, iv, ct, key_version, created_at FROM profiles WHERE owner_uid = $1', [ownerUid]
      );
      if (!rows.length) throw httpError(404, 'forbidden', 'Profile not found');
      return json(res, 200, recordView({ ...rows[0], store: 'profiles' }));
    }

    if (req.method === 'POST' && url.pathname === '/v1/profiles') {
      return await handleProfiles(req, res, ownerUid);
    }

    const verify = /^\/v1\/profiles\/([^/]+)\/verify$/.exec(url.pathname);
    if (req.method === 'POST' && verify) {
      return await handleVerify(req, res, ownerUid, verify[1]);
    }

    if (req.method === 'GET' && url.pathname === '/v1/sync') {
      return await handleSync(req, res, ownerUid, url.searchParams);
    }

    const recordMatch = /^\/v1\/records\/([A-Za-z_]+)(?:\/([^/]+))?$/.exec(url.pathname);
    if (recordMatch) {
      const store = recordMatch[1];
      if (!STORES.has(store)) throw httpError(400, 'invalid_record', 'Unknown store');
      const table = STORE_TABLES[store];
      if (req.method === 'PUT' && !recordMatch[2]) {
        const body = await readBody(req);
        const keyVersion = validateEncrypted(body);
        await assertProfileOwner(body.profileId, ownerUid);
        const { rows } = await pool.query(
          `INSERT INTO ${table} (id, profile_id, owner_uid, iv, ct, key_version)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO UPDATE SET
             iv = EXCLUDED.iv, ct = EXCLUDED.ct, key_version = EXCLUDED.key_version,
             updated_at = now(), deleted = false
           WHERE ${table}.profile_id = EXCLUDED.profile_id AND ${table}.owner_uid = EXCLUDED.owner_uid
           RETURNING *`,
          [body.id, body.profileId, ownerUid, body.iv, body.ct, keyVersion]
        );
        if (!rows.length) throw httpError(403, 'forbidden', 'Record is owned by another profile');
        return json(res, 200, recordView({ ...rows[0], store }));
      }
      if (req.method === 'DELETE' && isUuid(recordMatch[2] || '')) {
        const profileId = url.searchParams.get('profileId');
        if (!isUuid(profileId)) {
          throw httpError(400, 'invalid_record', 'profileId must be a UUID');
        }
        await assertProfileOwner(profileId, ownerUid);
        const { rows } = await pool.query(
          `UPDATE ${table} SET deleted = true, updated_at = now()
           WHERE id = $1 AND profile_id = $2 AND owner_uid = $3 RETURNING id`,
          [recordMatch[2], profileId, ownerUid]
        );
        if (!rows.length) throw httpError(404, 'forbidden', 'Record not found');
        res.writeHead(204);
        return res.end();
      }
    }

    throw httpError(404, 'not_found', 'Unknown endpoint');
  } catch (err) {
    const status = err.status || 500;
    const code = err.code || 'server_error';
    if (status === 500) console.error('API error:', err);
    json(res, status, {
      error: {
        code,
        message: status === 500 ? 'Internal server error' : err.message
      }
    });
  }
}

module.exports = { handler, STORES, validateEncrypted, isBase64, isUuid };
module.exports.pool = pool;

if (require.main === module) {
  http.createServer(handler).listen(PORT, () =>
    console.log(`VittiMoney sync API listening on http://localhost:${PORT}`)
  );
}
