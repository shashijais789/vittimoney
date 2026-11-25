// Pure contract tests for the sync API. No database, credentials or network.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { STORES, isUuid, isBase64, validateEncrypted } = require('./validation');

const ID = '11111111-1111-4111-8111-111111111111';
const PROFILE = '22222222-2222-4222-8222-222222222222';
const valid = () => ({ id: ID, profileId: PROFILE, iv: 'AAAAAAAAAAAAAAAAAAAAAA==', ct: 'QUJDRA==' });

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
    'snapshots', 'categoryRules'
  ]) {
    assert.equal(STORES.has(store), true, `${store} must sync`);
  }
  assert.equal(STORES.has('profiles'), false, 'profiles are handled by a separate verified endpoint');
  assert.equal(STORES.has('analyticsEvents'), false, 'analytics stays on this device');
  assert.equal(STORES.has('users'), false, 'unknown tables must never be interpolated into SQL');
});
