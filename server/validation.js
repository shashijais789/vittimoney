// validation.js — pure request validation shared by the API and its tests.
// No database or network dependencies here.

'use strict';

// Client-side IndexedDB store names. Analytics stores are deliberately absent:
// local insights must stay on the device until a separately consented phase.
const STORES = new Set([
  'accounts', 'transactions', 'loans', 'goals', 'settings',
  'calculatorRuns', 'sips', 'budgets', 'holdings', 'documents',
  'snapshots', 'categoryRules'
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
  snapshots: 'snapshots',
  categoryRules: 'category_rules'
});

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

function isBase64(value) {
  return typeof value === 'string' && value.length > 0 && value.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value);
}

function validateEncrypted(body) {
  if (!body || typeof body !== 'object') {
    throw httpError(400, 'invalid_record', 'Body must be an object');
  }
  if (!isUuid(body.id)) throw httpError(400, 'invalid_record', 'id must be a UUID');
  if (!isUuid(body.profileId)) throw httpError(400, 'invalid_record', 'profileId must be a UUID');
  if (!isBase64(body.iv)) throw httpError(400, 'invalid_record', 'iv must be base64');
  if (!isBase64(body.ct)) throw httpError(400, 'invalid_record', 'ct must be base64');
  const version = body.keyVersion == null ? 1 : Number(body.keyVersion);
  if (!Number.isInteger(version) || version < 1 || version > 255) {
    throw httpError(400, 'invalid_record', 'keyVersion must be 1-255');
  }
  return version;
}

module.exports = { STORES, STORE_TABLES, httpError, isUuid, isBase64, validateEncrypted };
