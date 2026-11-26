// Pure backup-check tests. Fixed payloads only; no clock, storage, network,
// writes or DOM state beyond the result reporter. No test is skipped.
(function () {
  'use strict';

  const results = [];
  const EXPECTED_CHECKS = 18;
  const KEYS = [
    'accounts', 'transactions', 'loans', 'goals', 'calculatorRuns', 'sips',
    'budgets', 'holdings', 'documents', 'snapshots', 'categoryRules', 'reports'
  ];
  const INVALID = 'Invalid backup payload.';
  const UNSUPPORTED = 'Unsupported backup schemaVersion.';
  const EMPTY_MESSAGE = 'Backup structure checked locally. No records were imported.';
  const SINGLE_MESSAGE = 'Backup structure checked locally with 1 review prompt. No records were imported.';
  const MULTI_MESSAGE = 'Backup structure checked locally with 2 review prompts. No records were imported.';
  const TRIPLE_MESSAGE = 'Backup structure checked locally with 3 review prompts. No records were imported.';

  function check(name, fn) {
    try {
      results.push({ name, ok: true, detail: fn() || '' });
    } catch (error) {
      results.push({ name, ok: false, detail: error.message });
    }
  }

  function ok(condition, message) {
    if (!condition) throw new Error(message);
    return 'ok';
  }

  function eq(actual, expected, message) {
    if (actual !== expected) {
      throw new Error((message || 'equality failed') + ': expected ' +
        JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
    }
    return 'ok';
  }

  function thrownMessage(fn) {
    try {
      fn();
    } catch (error) {
      return error && error.message;
    }
    return null;
  }

  function fixture(overrides) {
    const payload = { schemaVersion: 2 };
    KEYS.forEach(function (key) { payload[key] = [null]; });
    if (overrides) {
      Object.keys(overrides).forEach(function (key) { payload[key] = overrides[key]; });
    }
    return payload;
  }

  function finding(out, key) {
    const found = out.findings.filter(function (item) { return item.key === key; });
    eq(found.length, 1, 'expected exactly one ' + key + ' finding');
    return found[0];
  }

  function findingKeys(out) {
    return out.findings.map(function (item) { return item.key; }).join(',');
  }

  function proxyLength(value) {
    return new Proxy(new Array(2), {
      get: function (target, prop) {
        if (prop === 'length') return value;
        return Reflect.get(target, prop);
      }
    });
  }

  function throwingLength() {
    return new Proxy(new Array(2), {
      get: function (target, prop) {
        if (prop === 'length') throw new Error('hostile length');
        return Reflect.get(target, prop);
      }
    });
  }

  function hostileRows(length) {
    return new Proxy(new Array(length), {
      get: function (target, prop) {
        if (prop === '0' || prop === '1') throw new Error('hostile row ' + String(prop));
        return Reflect.get(target, prop);
      }
    });
  }

  const C = window.VMBackupCheck;

  check('module exposes the locked summarize API and exact output shape', function () {
    ok(!!C && typeof C.summarize === 'function', 'window.VMBackupCheck.summarize missing');
    eq(Object.keys(C).sort().join(','), 'summarize', 'unexpected API surface');
    eq(C.summarize.length, 1, 'summarize must take exactly one argument');
    const out = C.summarize(fixture());
    eq(Object.keys(out).join(','),
      'schemaVersion,stores,checked,findings,truncated,message', 'unexpected output keys');
    eq(out.schemaVersion, 2, 'schemaVersion must be normalised to 2');
    ok(Number.isInteger(out.checked), 'checked must be an integer');
    ok(Array.isArray(out.findings), 'findings must be an array');
    const withFinding = C.summarize(fixture({ accounts: [] }));
    eq(Object.keys(withFinding.findings[0]).join(','), 'key,reason,count',
      'unexpected finding keys');
    return 'frozen bridge · one-argument API · six output fields';
  });

  check('valid backup returns exact per-store counts and total', function () {
    const counts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const payload = { schemaVersion: 2 };
    counts.forEach(function (count, index) { payload[KEYS[index]] = new Array(count); });
    const out = C.summarize(payload);
    eq(Object.keys(out.stores).join(','), KEYS.join(','), 'store key order changed');
    counts.forEach(function (count, index) {
      eq(out.stores[KEYS[index]], count, 'wrong count for ' + KEYS[index]);
      ok(Number.isInteger(out.stores[KEYS[index]]), 'counts must be integers');
    });
    eq(out.checked, 78, 'checked must be the sum of all store counts');
    eq(out.findings.length, 0, 'valid payload produced a finding');
    eq(out.truncated, false, 'clean payload must not be truncated');
    return '1+2+…+12 = 78 · fixed store order';
  });

  check('all twelve store keys are normalised for a partial backup', function () {
    const out = C.summarize({ schemaVersion: 2, accounts: [1, 2, 3], goals: [] });
    eq(Object.keys(out.stores).join(','), KEYS.join(','), 'all 12 keys must always be present');
    eq(out.stores.accounts, 3, 'accounts count wrong');
    eq(out.stores.goals, 0, 'goals count wrong');
    KEYS.forEach(function (key) {
      if (key !== 'accounts' && key !== 'goals') {
        eq(out.stores[key], 0, 'absent store must normalise to zero: ' + key);
      }
    });
    eq(out.checked, 3, 'checked wrong for a partial backup');
    eq(finding(out, 'missing-stores').count, 10, 'ten stores are absent');
    eq(finding(out, 'empty-stores').count, 11, 'eleven stores have no records');
    eq(findingKeys(out), 'missing-stores,empty-stores', 'unexpected findings');
    return '12 keys · 10 absent · 11 empty · zero leakage';
  });

  check('absent, null and explicit undefined stores are all missing', function () {
    const payload = { schemaVersion: 2, accounts: null, transactions: [] };
    Object.defineProperty(payload, 'sips', { value: undefined, enumerable: true });
    const out = C.summarize(payload);
    eq(out.checked, 0, 'missing stores must contribute zero records');
    eq(finding(out, 'missing-stores').count, 11, 'eleven stores should be missing');
    eq(finding(out, 'empty-stores').count, 12, 'missing stores are also empty');
    ok(!out.findings.some(function (item) { return item.key === 'dense-stores'; }),
      'no dense finding expected');
    return 'null and undefined own fields count as missing · one present empty store';
  });

  check('empty stores are counted once each, including missing stores', function () {
    const overrides = {};
    KEYS.forEach(function (key) { overrides[key] = []; });
    const out = C.summarize(fixture(overrides));
    eq(out.checked, 0, 'empty stores must contribute zero records');
    eq(findingKeys(out), 'empty-stores', 'only the empty finding is expected');
    eq(finding(out, 'empty-stores').count, 12, 'all twelve stores are empty');
    eq(finding(out, 'empty-stores').reason, 'Stores with no records', 'fixed reason changed');
    eq(out.message, SINGLE_MESSAGE, 'single finding message changed');
    return '12 empty · no missing · no dense';
  });

  check('dense stores start at exactly 1,000 records', function () {
    const overrides = {};
    KEYS.forEach(function (key) { overrides[key] = []; });
    overrides.transactions = new Array(1000);
    overrides.loans = new Array(1001);
    overrides.goals = new Array(999);
    const out = C.summarize(fixture(overrides));
    eq(out.stores.transactions, 1000, '1,000 must count as dense');
    eq(out.stores.loans, 1001, '1,001 must count as dense');
    eq(out.stores.goals, 999, '999 must not count as dense');
    eq(out.checked, 3000, 'checked wrong for dense fixture');
    eq(finding(out, 'dense-stores').count, 2, 'two dense stores expected');
    eq(finding(out, 'empty-stores').count, 9, 'nine empty stores expected');
    eq(findingKeys(out), 'empty-stores,dense-stores', 'unexpected finding order');
    return '999 below · 1000 and 1001 at or above the boundary';
  });

  check('all three findings are emitted in fixed order with exact reasons', function () {
    const payload = fixture();
    delete payload.accounts;
    payload.transactions = [];
    payload.loans = new Array(1000);
    const out = C.summarize(payload);
    eq(findingKeys(out), 'missing-stores,empty-stores,dense-stores', 'fixed order changed');
    eq(finding(out, 'missing-stores').reason, 'Stores missing from this backup',
      'missing reason changed');
    eq(finding(out, 'empty-stores').reason, 'Stores with no records', 'empty reason changed');
    eq(finding(out, 'dense-stores').reason, 'Stores with 1,000 or more records',
      'dense reason changed');
    eq(finding(out, 'missing-stores').count, 1, 'missing count wrong');
    eq(finding(out, 'empty-stores').count, 2, 'empty count must include missing stores');
    eq(finding(out, 'dense-stores').count, 1, 'dense count wrong');
    eq(out.checked, 1009, 'checked wrong for mixed fixture');
    return 'missing 1 · empty 2 · dense 1';
  });

  check('schemaVersion must be an own strict number 2', function () {
    const invalid = [undefined, null, 3, 1, '2', 2n, new Number(2), {}, [], true, NaN];
    invalid.forEach(function (value) {
      const payload = { schemaVersion: value };
      KEYS.forEach(function (key) { payload[key] = [null]; });
      eq(thrownMessage(function () { C.summarize(payload); }), UNSUPPORTED,
        'invalid schema accepted: ' + String(value));
    });
    eq(thrownMessage(function () { C.summarize({}); }), UNSUPPORTED,
      'absent schemaVersion must be rejected');
    const inherited = Object.create({ schemaVersion: 2 });
    KEYS.forEach(function (key) { inherited[key] = [null]; });
    eq(thrownMessage(function () { C.summarize(inherited); }), UNSUPPORTED,
      'inherited schemaVersion must not count');
    const hostile = {};
    Object.defineProperty(hostile, 'schemaVersion', {
      enumerable: true,
      get: function () { throw new Error('hostile schema'); }
    });
    KEYS.forEach(function (key) { hostile[key] = [null]; });
    eq(thrownMessage(function () { C.summarize(hostile); }), UNSUPPORTED,
      'hostile schema getter must fail closed');
    eq(C.summarize(fixture()).schemaVersion, 2, 'valid schemaVersion was rejected');
    return 'own strict 2 only · hostile and inherited values rejected';
  });

  check('non-object and array payloads are rejected with the fixed error', function () {
    const invalid = [
      undefined, null, 2, 'backup', true, [], [{ schemaVersion: 2 }],
      function () {}, Symbol('backup'), 2n
    ];
    invalid.forEach(function (value) {
      eq(thrownMessage(function () { C.summarize(value); }), INVALID,
        'invalid payload accepted: ' + String(value));
    });
    const arrayLike = new Proxy([], {
      get: function (target, prop) {
        if (prop === 'schemaVersion') return 2;
        return Reflect.get(target, prop);
      }
    });
    eq(thrownMessage(function () { C.summarize(arrayLike); }), INVALID,
      'array-like proxy must be rejected');
    return 'null, primitives, arrays and functions all rejected';
  });

  check('every non-array store value is rejected with the fixed error', function () {
    const values = [{}, 'rows', 7, true, Symbol('rows'), function () {}];
    values.forEach(function (value) {
      eq(thrownMessage(function () { C.summarize(fixture({ accounts: value })); }), INVALID,
        'non-array store accepted: ' + String(value));
    });
    KEYS.forEach(function (key) {
      const payload = fixture();
      payload[key] = { length: 0 };
      eq(thrownMessage(function () { C.summarize(payload); }), INVALID,
        key + ' must be an array');
    });
    const child = Object.create({ accounts: { length: 0 } });
    child.schemaVersion = 2;
    KEYS.forEach(function (key) { if (key !== 'accounts') child[key] = [null]; });
    const out = C.summarize(child);
    eq(out.stores.accounts, 0, 'inherited store must not be read');
    eq(findingKeys(out), 'missing-stores,empty-stores', 'inherited store changed findings');
    return 'all 12 positions fail closed · prototype stores ignored';
  });

  check('hostile getters, proxies and own-property traps never leak errors', function () {
    const badLength = fixture();
    badLength.accounts = throwingLength();
    eq(thrownMessage(function () { C.summarize(badLength); }), INVALID,
      'hostile length getter must produce the fixed error');

    const badStore = fixture();
    Object.defineProperty(badStore, 'accounts', {
      enumerable: true,
      get: function () { throw new Error('hostile store'); }
    });
    const storeOut = C.summarize(badStore);
    eq(finding(storeOut, 'missing-stores').count, 1,
      'hostile store getter must be treated as absent');
    eq(finding(storeOut, 'empty-stores').count, 1,
      'absent hostile store must also be empty');
    eq(storeOut.checked, 11, 'hostile store must contribute no records');

    const badSchema = new Proxy(fixture(), {
      getOwnPropertyDescriptor: function () { throw new Error('hostile own'); }
    });
    eq(thrownMessage(function () { C.summarize(badSchema); }), UNSUPPORTED,
      'hostile own-property trap must produce the fixed error');

    const unknown = fixture();
    Object.defineProperty(unknown, 'surprise', {
      enumerable: true,
      get: function () { throw new Error('hostile unknown'); }
    });
    const clean = C.summarize(unknown);
    eq(clean.checked, 12, 'hostile unknown field changed counts');
    eq(clean.findings.length, 0, 'hostile unknown field changed findings');

    const rows = fixture();
    rows.transactions = hostileRows(2);
    const rowOut = C.summarize(rows);
    eq(rowOut.stores.transactions, 2, 'hostile rows must not be read');
    eq(rowOut.checked, 13, 'hostile row fixture counted wrongly');
    eq(rowOut.findings.length, 0, 'hostile row fixture changed findings');
    return 'length, store, schema, unknown and row traps survived';
  });

  check('huge, negative and non-integer lengths are rejected', function () {
    const invalid = [100001, -1, 1.5, NaN, Infinity, -Infinity, '2', null, undefined];
    invalid.forEach(function (value) {
      eq(thrownMessage(function () {
        C.summarize(fixture({ accounts: proxyLength(value) }));
      }), INVALID, 'invalid length accepted: ' + String(value));
    });
    const max = C.summarize(fixture({ accounts: new Array(100000) }));
    eq(max.stores.accounts, 100000, 'the allowed maximum must be accepted');
    eq(max.checked, 100011, 'maximum fixture total wrong');
    eq(finding(max, 'dense-stores').count, 1, 'maximum fixture should be dense');
    return '100000 accepted · 100001 and malformed lengths rejected';
  });

  check('profile, exportedAt and every unknown key are ignored', function () {
    const base = fixture();
    const extra = fixture();
    extra.profile = { name: 'SECRET_PROFILE', id: 'SECRET_ID' };
    extra.exportedAt = 'SECRET_EXPORT_DATE';
    extra.notes = 'SECRET_NOTE';
    Object.defineProperty(extra, 'hostileUnknown', {
      enumerable: true,
      get: function () { throw new Error('hostile unknown'); }
    });
    eq(JSON.stringify(C.summarize(extra)), JSON.stringify(C.summarize(base)),
      'unknown keys changed the summary');
    return 'identical output with and without ignored keys';
  });

  check('frozen payloads and repeated calls never mutate input', function () {
    const payload = Object.freeze(fixture());
    KEYS.forEach(function (key) { Object.freeze(payload[key]); });
    const before = JSON.stringify(payload);
    const first = C.summarize(payload);
    const second = C.summarize(payload);
    eq(JSON.stringify(first), JSON.stringify(second), 'repeated summaries differ');
    eq(JSON.stringify(payload), before, 'frozen payload was mutated');
    return 'two identical runs · frozen input unchanged';
  });

  check('no sensitive values or row fields appear in the output', function () {
    const payload = fixture();
    payload.accounts = [{
      id: 'SECRET_ID', name: 'SECRET_NAME', balance: 999999, note: 'SECRET_NOTE',
      fileName: 'SECRET.CSV', date: '2026-11-26', amount: 12345
    }];
    payload.profile = { secret: 'SECRET_PROFILE' };
    payload.exportedAt = 'SECRET_EXPORT_DATE';
    const text = JSON.stringify(C.summarize(payload));
    [
      'SECRET_ID', 'SECRET_NAME', 'SECRET_NOTE', 'SECRET.CSV', 'SECRET_PROFILE',
      'SECRET_EXPORT_DATE', '2026-11-26', '999999', '12345'
    ].forEach(function (term) {
      ok(text.indexOf(term) === -1, 'sensitive value leaked: ' + term);
    });
    [
      'id', 'name', 'note', 'balance', 'fileName', 'date', 'amount', 'secret',
      'profile', 'exportedAt'
    ].forEach(function (field) {
      ok(text.indexOf('"' + field + '"') === -1, 'source field leaked: ' + field);
    });
    return 'fixed reasons and counts only';
  });

  check('result messages are exact for zero, one, two and three findings', function () {
    const clean = C.summarize(fixture());
    eq(clean.findings.length, 0, 'clean fixture changed');
    eq(clean.message, EMPTY_MESSAGE, 'no-finding message wrong');

    const one = C.summarize(fixture({ accounts: [] }));
    eq(one.findings.length, 1, 'one-finding fixture changed');
    eq(one.message, SINGLE_MESSAGE, 'one-finding message wrong');

    const two = fixture();
    delete two.accounts;
    const twoOut = C.summarize(two);
    eq(twoOut.findings.length, 2, 'two-finding fixture changed');
    eq(twoOut.message, MULTI_MESSAGE, 'two-finding message wrong');

    const three = fixture();
    delete three.accounts;
    three.transactions = [];
    three.loans = new Array(1000);
    const threeOut = C.summarize(three);
    eq(threeOut.findings.length, 3, 'three-finding fixture changed');
    eq(threeOut.message, TRIPLE_MESSAGE, 'three-finding message wrong');
    return '0 · 1 · 2 · 3 prompts with exact copy';
  });

  check('findings stay capped at five and truncation stays false', function () {
    const payload = fixture();
    delete payload.accounts;
    payload.transactions = [];
    payload.loans = new Array(1000);
    const out = C.summarize(payload);
    ok(out.findings.length <= 5, 'more than five findings emitted');
    eq(out.findings.length, 3, 'only three fixed finding types exist');
    eq(new Set(findingKeys(out).split(',')).size, out.findings.length,
      'duplicate finding types emitted');
    eq(out.truncated, false, 'three candidates must not be reported as truncated');

    const huge = fixture();
    delete huge.loans;
    huge.accounts = new Array(100000);
    huge.goals = [];
    const hugeOut = C.summarize(huge);
    eq(hugeOut.findings.length, 3, 'huge fixture should still have three findings');
    eq(hugeOut.truncated, false, 'huge fixture must not be reported as truncated');
    return '3 fixed types · cap never reached · truncated false';
  });

  check('output carries no advice language', function () {
    const payload = fixture();
    delete payload.accounts;
    payload.transactions = [];
    payload.loans = new Array(1000);
    const text = JSON.stringify(C.summarize(payload)).toLowerCase();
    [
      'buy', 'sell', 'should', 'must', 'recommend', 'fix', 'advice', 'guarantee',
      'return', 'benchmark'
    ].forEach(function (word) {
      ok(text.indexOf(word) === -1, 'banned advice word found: ' + word);
    });
    return 'fixed review copy only';
  });

  check('test registry is complete with no skips or duplicates', function () {
    ok(results.every(function (found) { return found.detail !== 'skip'; }),
      'a check was skipped');
    eq(new Set(results.map(function (found) { return found.name; })).size, results.length,
      'duplicate check names');
    eq(results.length, EXPECTED_CHECKS, 'test registry changed');
    return EXPECTED_CHECKS + ' registered checks · no skips';
  });

  const passed = results.filter(function (found) { return found.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map(function (found) {
    return '<p><strong style="color:var(--' + (found.ok ? 'positive' : 'negative') + ')">' +
      (found.ok ? 'PASS' : 'FAIL') + '</strong> · ' + found.name + '<br><span class="dash-card-sub">' +
      found.detail + '</span></p>';
  }).join('');
}());
