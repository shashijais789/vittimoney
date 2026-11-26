// Pure contract tests for the sync API. No database, credentials or network.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  STORES, STORE_TABLES, isUuid, isBase64, isIv, isCiphertext, validateEncrypted
} = require('./validation');

const ID = '11111111-1111-4111-8111-111111111111';
const PROFILE = '22222222-2222-4222-8222-222222222222';
// Canonical AES-GCM fixtures: 12-byte IV, 24-byte ciphertext (>=16-byte tag).
const IV = Buffer.alloc(12, 1).toString('base64');
const CT = Buffer.alloc(24, 2).toString('base64');
// Passes a loose shape check but has non-zero trailing bits: Buffer
// round-trips it to 'A' * 23 + '=', so canonical validation rejects it.
const NON_CANONICAL_CT = 'A'.repeat(22) + 'B=';
const valid = () => ({ id: ID, profileId: PROFILE, iv: IV, ct: CT });

test('UUID validation rejects non-v4-shaped or malformed ids', () => {
  assert.equal(isUuid(ID), true);
  assert.equal(isUuid('not-a-uuid'), false);
  assert.equal(isUuid('11111111-1111-6111-8111-111111111111'), false);
  assert.equal(isUuid(123), false);
});

test('base64 validation rejects plaintext-looking or malformed blobs', () => {
  assert.equal(isBase64('QUJDRA=='), true);
  assert.equal(isBase64('hello, world'), false);
  assert.equal(isBase64('abc'), false);
  assert.equal(isBase64(''), false);
  assert.equal(isBase64(NON_CANONICAL_CT), false);
  assert.equal(isIv(IV), true);
  assert.equal(isIv(Buffer.alloc(16, 1).toString('base64')), false);
  assert.equal(isCiphertext(CT), true);
  assert.equal(isCiphertext('1234567890123456'), false);
});

test('encrypted record validation accepts a well-formed record', () => {
  assert.equal(validateEncrypted(valid()), 1);
  assert.equal(validateEncrypted({ ...valid(), keyVersion: 3 }), 3);
});

test('encrypted record validation rejects every unsafe variant', () => {
  const cases = [
    [null, 'Body must be an object'],
    [{ ...valid(), id: 'x' }, 'id must be a UUID'],
    [{ ...valid(), profileId: 'x' }, 'profileId must be a UUID'],
    [{ ...valid(), iv: 'plain text' }, 'iv must be base64'],
    [{ ...valid(), ct: 'plain text' }, 'ct must be base64'],
    [{ ...valid(), iv: Buffer.alloc(16, 1).toString('base64') }, 'iv must be base64'],
    [{ ...valid(), iv: Buffer.alloc(8, 1).toString('base64') }, 'iv must be base64'],
    [{ ...valid(), iv: IV + '=' }, 'iv must be base64'],
    [{ ...valid(), ct: Buffer.alloc(12, 2).toString('base64') }, 'ct must be base64'],
    [{ ...valid(), ct: '1234567890123456' }, 'ct must be base64'],
    [{ ...valid(), ct: NON_CANONICAL_CT }, 'ct must be base64'],
    [{ ...valid(), keyVersion: 0 }, 'keyVersion must be 1-255'],
    [{ ...valid(), keyVersion: 256 }, 'keyVersion must be 1-255']
  ];
  for (const [body, message] of cases) {
    assert.throws(() => validateEncrypted(body), (err) => (
      err.code === 'invalid_record' && err.status === 400 && err.message === message
    ));
  }
});

test('store allowlist covers only opaque record tables', () => {
  for (const store of [
    'accounts', 'transactions', 'loans', 'goals', 'settings',
    'calculatorRuns', 'sips', 'budgets', 'holdings', 'documents',
    'snapshots'
  ]) {
    assert.equal(STORES.has(store), true, `${store} must sync`);
    assert.equal(Object.prototype.hasOwnProperty.call(STORE_TABLES, store), true);
  }
  assert.equal(STORES.has('categoryRules'), false, 'categorisation rules stay on this device');
  assert.equal(Object.prototype.hasOwnProperty.call(STORE_TABLES, 'categoryRules'), false);
  assert.equal(Object.values(STORE_TABLES).includes('category_rules'), false,
    'no deprecated category-rules table remains');
  assert.equal(Object.values(STORE_TABLES).length, STORES.size,
    'every allowed store maps to exactly one table');
  assert.equal(STORES.has('profiles'), false, 'profiles are handled by a separate verified endpoint');
  assert.equal(STORES.has('analyticsEvents'), false, 'analytics stays on this device');
  assert.equal(STORES.has('users'), false, 'unknown tables must never be interpolated into SQL');
});
