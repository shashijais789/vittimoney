// api.js — reference sync API for VittiMoney encrypted records.
// Deploy beside Postgres (Neon, Supabase or self-hosted). Never on GitHub Pages.
// The browser sends only opaque ciphertext plus a short-lived bearer token.

'use strict';

const http = require('node:http');
const { STORES, STORE_TABLES, httpError, isUuid, isBase64, validateEncrypted } = require('./validation');

const PORT = Number(process.env.PORT || 8787);
const DEFAULT_DEV_USER_ID = '00000000-0000-0000-0000-000000000001';
const ZERO_ID = '00000000-0000-0000-0000-000000000000';
const EPOCH = '1970-01-01T00:00:00.000Z';
const PRODUCTION_ORIGIN = 'https://vittimoney.com';
const DEV_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];
const CURSOR_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY = 1024 * 1024;

// The pool is created only when a real request needs it. This keeps the module
// importable by contract tests without pg or a DATABASE_URL, and keeps the
// reference API itself entirely server-side.
let pool = null;
function getPool() {
  if (!pool) {
    const { Pool } = require('pg');
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : undefined,
      max: Number(process.env.PGPOOL_MAX || 5)
    });
  }
  return pool;
}

// Production is always allowed. Localhost is a development convenience only:
// an explicit ALLOWED_ORIGINS override is the other supported way to add it.
function allowedOriginsFromEnv(env) {
  const settings = env || {};
  const explicit = settings.ALLOWED_ORIGINS;
  if (explicit) {
    return new Set(explicit.split(',').map((s) => s.trim()).filter(Boolean));
  }
  const origins = new Set([PRODUCTION_ORIGIN]);
  if (settings.NODE_ENV !== 'production') {
    for (const origin of DEV_ORIGINS) origins.add(origin);
  }
  return origins;
}

function isCursorId(value) {
  return typeof value === 'string' && CURSOR_ID_RE.test(value);
}

// Keyset cursor: (updated_at, id). A timestamp alone skips rows that share the
// boundary timestamp. Missing parts start at the beginning of the timeline.
function parseSince(params) {
  const since = params.get('since') || '';
  if (since && Number.isNaN(Date.parse(since))) {
    throw httpError(400, 'invalid_record', 'since must be an ISO timestamp');
  }
  const rawId = params.get('sinceId') || '';
  if (rawId && !isCursorId(rawId)) {
    throw httpError(400, 'invalid_record', 'sinceId must be a UUID');
  }
  return { updatedAt: since || EPOCH, id: rawId || ZERO_ID };
}

function syncQuery(store, table) {
  return `SELECT '${store}'::text AS store, id, profile_id, iv, ct, key_version, updated_at, deleted ` +
    `FROM ${table} WHERE owner_uid = $1 AND profile_id = $2 ` +
    `AND (updated_at > $3 OR (updated_at = $3 AND id > $4)) ` +
    `ORDER BY updated_at, id LIMIT $5`;
}

function cursorOf(change) {
  return { updatedAt: change.updatedAt, id: change.id };
}

// profiles.owner_uid is unique. A second profile for one owner must read as a
// client conflict, not an opaque server error.
function mapWriteError(err) {
  if (err && err.code === '23505' && err.constraint === 'profiles_owner_uid_uidx') {
    return httpError(409, 'conflict', 'Profile already exists for this owner');
  }
  return err;
}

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
  const userinfo = process.env.AUTH_USERINFO_URL;

  if (!userinfo) {
    // Development only: production refuses to start without a real verifier.
    return process.env.DEV_USER_ID || DEFAULT_DEV_USER_ID;
  }
  let response;
  try {
    response = await fetch(userinfo, {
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

async function assertProfileOwner(db, profileId, ownerUid) {
  const { rowCount } = await db.query(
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

async function handleSync(db, req, res, ownerUid, params) {
  const since = parseSince(params);
  const profileId = params.get('profileId');
  if (!isUuid(profileId)) {
    throw httpError(400, 'invalid_record', 'profileId must be a UUID');
  }
  await assertProfileOwner(db, profileId, ownerUid);
  const rawLimit = Number(params.get('limit') || 500);
  const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 500, 1), 1000);
  const changes = [];

  for (const [store, table] of Object.entries(STORE_TABLES)) {
    const { rows } = await db.query(
      syncQuery(store, table),
      [ownerUid, profileId, since.updatedAt, since.id, limit + 1]
    );
    changes.push(...rows.map(recordView));
  }
  changes.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id));
  const page = changes.slice(0, limit);
  json(res, 200, {
    cursor: page.length ? cursorOf(page[page.length - 1]) : { updatedAt: since.updatedAt, id: since.id },
    changes: page,
    hasMore: changes.length > limit
  });
}

async function handleProfiles(db, req, res, ownerUid) {
  const body = await readBody(req);
  const keyVersion = validateEncrypted(body);
  let rows;
  try {
    ({ rows } = await db.query(
      `INSERT INTO profiles (id, owner_uid, iv, ct, key_version)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO NOTHING RETURNING id, iv, ct, key_version, created_at`,
      [body.id, ownerUid, body.iv, body.ct, keyVersion]
    ));
  } catch (err) {
    throw mapWriteError(err);
  }
  if (!rows.length) throw httpError(409, 'conflict', 'Profile already exists for this id');
  json(res, 201, recordView({ ...rows[0], store: 'profiles' }));
}

// `deps` is used by contract tests to inject a fake pool/authenticator. Real
// requests use the lazy pg pool and the bearer-token verifier below.
async function handler(req, res, deps) {
  const options = deps || {};
  const allowedOrigins = options.allowedOrigins || allowedOriginsFromEnv(process.env);
  const authenticateImpl = options.authenticate || authenticate;
  const db = () => options.pool || getPool();

  const origin = req.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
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

    const ownerUid = await authenticateImpl(req);

    if (req.method === 'GET' && url.pathname === '/v1/profile') {
      const { rows } = await db().query(
        'SELECT id, iv, ct, key_version, created_at FROM profiles WHERE owner_uid = $1', [ownerUid]
      );
      if (!rows.length) throw httpError(404, 'forbidden', 'Profile not found');
      return json(res, 200, recordView({ ...rows[0], store: 'profiles' }));
    }

    if (req.method === 'POST' && url.pathname === '/v1/profiles') {
      return await handleProfiles(db(), req, res, ownerUid);
    }

    if (req.method === 'GET' && url.pathname === '/v1/sync') {
      return await handleSync(db(), req, res, ownerUid, url.searchParams);
    }

    const recordMatch = /^\/v1\/records\/([A-Za-z_]+)(?:\/([^/]+))?$/.exec(url.pathname);
    if (recordMatch) {
      const store = recordMatch[1];
      if (!STORES.has(store)) throw httpError(400, 'invalid_record', 'Unknown store');
      const table = STORE_TABLES[store];
      if (req.method === 'PUT' && !recordMatch[2]) {
        const body = await readBody(req);
        const keyVersion = validateEncrypted(body);
        await assertProfileOwner(db(), body.profileId, ownerUid);
        const { rows } = await db().query(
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
        await assertProfileOwner(db(), profileId, ownerUid);
        const { rows } = await db().query(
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

function start() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  if (!process.env.AUTH_USERINFO_URL && process.env.NODE_ENV === 'production') {
    console.error('AUTH_USERINFO_URL is required in production');
    process.exit(1);
  }
  const origins = allowedOriginsFromEnv(process.env);
  if (process.env.NODE_ENV !== 'production') {
    console.log('Allowed CORS origins:', Array.from(origins).join(', '));
  }
  http.createServer(handler).listen(PORT, () =>
    console.log(`VittiMoney sync API listening on http://localhost:${PORT}`)
  );
}

module.exports = {
  handler,
  allowedOriginsFromEnv,
  isCursorId,
  parseSince,
  syncQuery,
  cursorOf,
  mapWriteError,
  STORES,
  validateEncrypted,
  isBase64,
  isUuid
};
// Preserved for operators that inspected the old export, but resolved lazily so
// importing this module never needs pg or a live database.
Object.defineProperty(module.exports, 'pool', { enumerable: true, get: getPool });

if (require.main === module) start();
