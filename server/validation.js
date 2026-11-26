// validation.js — pure request validation shared by the API and its tests.
// No database or network dependencies here.

'use strict';

// AES-GCM ciphertext admits up to 5 MiB of decoded bytes (payload + 16-byte
// tag). The corresponding canonical base64 length is 4 * ceil(bytes / 3).
const MAX_CIPHERTEXT_BYTES = 5 * 1024 * 1024;
const MAX_CIPHERTEXT_CHARS = Math.ceil(MAX_CIPHERTEXT_BYTES / 3) * 4;

// Client-side IndexedDB store names. Analytics stores are deliberately absent:
// local insights must stay on the device until a separately consented phase.
const STORES = new Set([
  'accounts', 'transactions', 'loans', 'goals', 'settings',
  'calculatorRuns', 'sips', 'budgets', 'holdings', 'documents',
  'snapshots'
]);

// Client names -> SQL table names. Never interpolate an unmapped value.
const STORE_TABLES = Object.freeze({
  accounts: 'accounts',
  transactions: 'transactions',
  loans: 'loans',
  goals: 'goals',
  settings: 'settings',
  calculatorRuns: 'calculator_runs',
  sips: 'sips',
  budgets: 'budgets',
  holdings: 'holdings',
  documents: 'documents',
  snapshots: 'snapshots'
});

// Categorisation rules (and all analytics stores) are local-only. This is the
// single allowlist used by the API for push, pull and tombstone endpoints.
function isStore(value) {
  return typeof value === 'string' && STORES.has(value) &&
    Object.prototype.hasOwnProperty.call(STORE_TABLES, value);
}

function httpError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function isUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

// Buffer accepts loose/mis-padded base64. Round-tripping rejects every
// non-canonical spelling, which is what keeps plaintext-looking digit strings
// out of the ciphertext columns.
function decodeCanonicalBase64(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const bytes = Buffer.from(value, 'base64');
  return bytes.toString('base64') === value ? bytes : null;
}

function isBase64(value) {
  return decodeCanonicalBase64(value) !== null;
}

// AES-GCM nonce: exactly 12 decoded bytes (16 unpadded base64 chars).
function isIv(value) {
  const bytes = decodeCanonicalBase64(value);
  return bytes !== null && bytes.length === 12;
}

// AES-GCM ciphertext: at least the 16-byte tag, at most the configured cap.
function isCiphertext(value) {
  if (typeof value !== 'string' || value.length > MAX_CIPHERTEXT_CHARS) return false;
  const bytes = decodeCanonicalBase64(value);
  return bytes !== null && bytes.length >= 16 && bytes.length <= MAX_CIPHERTEXT_BYTES;
}

function validateEncrypted(body) {
  if (!body || typeof body !== 'object') {
    throw httpError(400, 'invalid_record', 'Body must be an object');
  }
  if (!isUuid(body.id)) throw httpError(400, 'invalid_record', 'id must be a UUID');
  if (!isUuid(body.profileId)) throw httpError(400, 'invalid_record', 'profileId must be a UUID');
  if (!isIv(body.iv)) throw httpError(400, 'invalid_record', 'iv must be base64');
  if (!isCiphertext(body.ct)) throw httpError(400, 'invalid_record', 'ct must be base64');
  const version = body.keyVersion == null ? 1 : Number(body.keyVersion);
  if (!Number.isInteger(version) || version < 1 || version > 255) {
    throw httpError(400, 'invalid_record', 'keyVersion must be 1-255');
  }
  return version;
}

module.exports = {
  STORES, STORE_TABLES, httpError, isUuid, isBase64, isIv, isCiphertext, isStore,
  MAX_CIPHERTEXT_BYTES, validateEncrypted
};
