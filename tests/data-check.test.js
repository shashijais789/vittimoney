// Pure data-check tests. Fixed injected days only; no clock, storage, network,
// writes or DOM state beyond the result reporter. No test is skipped.
(function () {
  'use strict';

  const results = [];
  const EXPECTED_CHECKS = 16;
  const BASE = { today: '2026-11-26' };
  const LEAP = { today: '2024-03-01' };
  const REQUIRED = 'requires options.today as a valid YYYY-MM-DD string.';
  const EMPTY_MESSAGE = 'No record issues found. Checks run only on this device.';
  const REVIEW_SUFFIX = ' areas need a quick review. Checks run only on this device.';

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

  function acc(id) { return { id }; }
  function snap(month, netWorth) { return { month, netWorth }; }
  function txn(overrides) {
    return Object.assign({
      date: '2026-10-12', amount: 100, type: 'expense', category: 'Food', accountId: ''
    }, overrides || {});
  }

  function run(overrides, options) {
    return C.build(Object.assign({
      accounts: [], transactions: [], importBatches: [], netWorthHistory: []
    }, overrides || {}), options || BASE);
  }

  function finding(out, key) {
    const found = out.findings.filter(function (item) { return item.key === key; });
    eq(found.length, 1, 'expected exactly one ' + key + ' finding');
    return found[0];
  }

  function keys(out) { return Object.keys(out).sort().join(','); }
  function findingKeys(out) {
    return out.findings.map(function (item) { return item.key; }).join(',');
  }

  function hostile(fields) {
    const row = {};
    fields.forEach(function (field) {
      Object.defineProperty(row, field, {
        enumerable: true,
        get: function () { throw new Error('hostile ' + field); }
      });
    });
    return row;
  }

  const C = window.VMDataCheck;

  check('module exposes the locked build API and exact output shape', function () {
    ok(!!C && typeof C.build === 'function', 'window.VMDataCheck.build missing');
    eq(Object.keys(C).sort().join(','), 'build', 'unexpected API surface');
    const out = run();
    eq(keys(out), 'checked,findings,message,truncated', 'unexpected output keys');
    ok(Number.isInteger(out.checked), 'checked must be an integer');
    ok(Array.isArray(out.findings), 'findings must be an array');
    eq(Object.keys(out.findings[0]).sort().join(','), 'count,key,reason,target', 'unexpected finding keys');
    return 'build only · 4 output fields · 4 finding fields';
  });

  check('options.today is required and strictly validated', function () {
    const invalid = [
      undefined, null, '', '2026-11-26T00:00:00Z', '2026-11-31', '2026-02-30',
      '2026-2-26', ' 2026-11-26', '2026-11-26 ', 20261126, {}, '2026-11'
    ];
    eq(thrownMessage(function () { C.build({}); }), REQUIRED, 'missing options must throw');
    eq(thrownMessage(function () { C.build({}, '2026-11-26'); }), REQUIRED, 'non-object options must throw');
    invalid.forEach(function (value) {
      eq(thrownMessage(function () {
        C.build({}, value === undefined ? undefined : { today: value });
      }), REQUIRED, 'invalid today accepted: ' + JSON.stringify(value));
    });
    const leapDay = C.build({}, { today: '2024-02-29' });
    eq(leapDay.checked, 0, 'valid leap day was rejected');
    return 'missing, stamped, impossible and padded days rejected';
  });

  check('checked counts every inspected slot across all four arrays', function () {
    const out = run({
      accounts: [acc('acc-1'), null, 'not-an-account'],
      transactions: [txn({ accountId: 'acc-1' }), { date: 'bad' }],
      importBatches: [{ status: 'approved' }, null],
      netWorthHistory: [snap('2026-10', 100), 'bad']
    });
    eq(out.checked, 9, 'checked must count all four arrays');
    return '3 + 2 + 2 + 2 = 9 inspected slots';
  });

  check('invalid transaction fields are counted once per row', function () {
    const rows = [
      txn({ date: '2026-11-26' }),
      txn({ date: '2026-11-26T08:00:00Z', amount: '12.5', type: ' Income ', category: ' Salary ' }),
      txn({ date: '2024-02-29' }),
      txn({ date: '2026-11-31' }),
      txn({ date: '2026-2-01' }),
      txn({ date: '11/26/2026' }),
      txn({ amount: 0 }),
      txn({ amount: -1 }),
      txn({ amount: 'nope' }),
      txn({ amount: true }),
      txn({ type: 'transfer' }),
      txn({ type: 7 }),
      txn({ category: '   ' }),
      txn({ category: null }),
      null,
      'junk'
    ];
    const out = run({ transactions: rows });
    const found = finding(out, 'invalid-transactions');
    eq(found.count, 13, 'invalid transaction count wrong');
    eq(found.reason, 'Transactions with missing or invalid fields', 'fixed reason changed');
    eq(found.target, 'transactions', 'fixed target changed');
    eq(out.checked, 16, 'checked wrong for invalid rows');
    return '3 valid · 13 invalid · one finding';
  });

  check('valid transactions and imports are not flagged', function () {
    const out = run({
      accounts: [acc('acc-1')],
      transactions: [
        txn({ accountId: 'acc-1' }),
        txn({ date: '2024-02-29T10:00:00Z', amount: '50', type: 'income', category: 'Salary', accountId: 'acc-1' })
      ],
      importBatches: [{ status: 'approved' }],
      netWorthHistory: [snap('2026-08', 100), snap('2026-10', 200)]
    });
    eq(out.findings.length, 0, 'valid records produced a finding');
    eq(out.truncated, false, 'valid records must not be truncated');
    eq(out.message, EMPTY_MESSAGE, 'clean message wrong');
    return 'two valid rows · zero findings';
  });

  check('orphan account references are counted only for otherwise-valid rows', function () {
    const out = run({
      accounts: [acc('acc-1'), acc('   '), null],
      transactions: [
        txn({ accountId: 'acc-1' }),
        txn({ accountId: 'missing' }),
        txn({ accountId: '  ' }),
        txn({ accountId: 7 }),
        txn({ date: 'bad', accountId: 'missing' })
      ],
      netWorthHistory: [snap('2026-08', 1), snap('2026-10', 2)]
    });
    eq(finding(out, 'invalid-transactions').count, 1, 'invalid row should be counted once');
    const orphan = finding(out, 'orphan-accounts');
    eq(orphan.count, 1, 'orphan count wrong');
    eq(orphan.reason, 'Transactions pointing to a missing account', 'fixed reason changed');
    eq(orphan.target, 'transactions', 'fixed target changed');
    return 'one invalid · one orphan · no double count';
  });

  check('failed and rolled-back imports are counted with fixed copy', function () {
    const out = run({
      importBatches: [
        { status: 'failed' }, { status: ' FAILED ' }, { status: 'Rolled-Back' },
        { status: 'rolled back' }, { status: 'approved' }, { status: 'draft' },
        null, { status: 'rolled_back' }
      ],
      netWorthHistory: [snap('2026-08', 1), snap('2026-10', 2)]
    });
    const found = finding(out, 'failed-imports');
    eq(found.count, 4, 'failed import count wrong');
    eq(found.reason, 'Imports that did not complete', 'fixed reason changed');
    eq(found.target, 'data', 'fixed target changed');
    return '3 failure labels · 4 counted rows';
  });

  check('thin snapshots count distinct complete months before the fixed day', function () {
    const one = run({
      netWorthHistory: [
        snap('2026-08', 100), snap('2026-08', 999),
        { month: '2026-09', netWorth: 'NaN' },
        { month: '2026-10', netWorth: Infinity },
        { month: '2026-11', netWorth: 50 },
        { month: '2027-01', netWorth: 50 }
      ]
    });
    const found = finding(one, 'thin-snapshots');
    eq(found.count, 1, 'only August is a valid complete month');
    eq(found.reason, 'Fewer than two complete months of snapshots', 'fixed reason changed');
    eq(found.target, 'overview', 'fixed target changed');
    eq(finding(run(), 'thin-snapshots').count, 0, 'empty history must report zero months');
    return 'August only · current and future months excluded';
  });

  check('complete-month window rolls over years and honours leap day', function () {
    const two = C.build({
      netWorthHistory: [
        { month: '2023-12', netWorth: 10 },
        { date: '2024-02-29', netWorth: 20 },
        { date: '2023-02-29', netWorth: 30 },
        { month: '2024-03', netWorth: 40 },
        { month: '2024-01', netWorth: 5 }
      ]
    }, LEAP);
    ok(!two.findings.some(function (item) { return item.key === 'thin-snapshots'; }),
      'two complete months must not be thin');

    const one = C.build({
      netWorthHistory: [{ date: '2024-02-29T12:00:00Z', netWorth: 20 }]
    }, LEAP);
    eq(finding(one, 'thin-snapshots').count, 1, 'leap February should be one month');

    const invalidDay = C.build({
      netWorthHistory: [{ date: '2023-02-29', netWorth: 20 }]
    }, LEAP);
    eq(finding(invalidDay, 'thin-snapshots').count, 0, 'non-leap February must be ignored');
    return '2023-12 · 2024-01 · 2024-02 window with a real leap day';
  });

  check('two or more complete snapshot months produce no finding', function () {
    const out = run({
      netWorthHistory: [
        snap('2026-08', 1), snap('2026-09', 2), snap('2026-10', 3),
        snap('2026-11', 4), snap('2027-01', 5)
      ]
    });
    eq(out.findings.length, 0, 'two valid months should not emit thin-snapshots');
    eq(out.message, EMPTY_MESSAGE, 'clean message wrong');
    return 'three complete months · clean report';
  });

  check('message is exact for empty and non-empty findings', function () {
    const clean = run({
      accounts: [acc('acc-1')],
      transactions: [txn({ accountId: 'acc-1' })],
      netWorthHistory: [snap('2026-08', 1), snap('2026-10', 2)]
    });
    eq(clean.findings.length, 0, 'clean fixture changed');
    eq(clean.message, EMPTY_MESSAGE, 'empty message wrong');

    const thinOnly = run();
    eq(thinOnly.findings.length, 1, 'empty input should still flag thin snapshots');
    eq(thinOnly.message, '1 areas need a quick review. Checks run only on this device.',
      'single finding message wrong');

    const three = run({
      transactions: [txn({ date: 'bad' })],
      importBatches: [{ status: 'failed' }]
    });
    eq(three.findings.length, 3, 'three-area fixture changed');
    eq(three.message, '3 areas need a quick review. Checks run only on this device.',
      'three finding message wrong');
    return '0 · 1 · 3 findings with exact copy';
  });

  check('findings stay capped in fixed priority order without claiming truncation', function () {
    const out = run({
      transactions: [
        txn({ date: 'bad', accountId: 'missing' }),
        txn({ accountId: 'missing' })
      ],
      importBatches: [{ status: 'failed' }]
    });
    eq(findingKeys(out), 'invalid-transactions,orphan-accounts,failed-imports,thin-snapshots',
      'fixed finding order changed');
    ok(out.findings.length <= 5, 'more than five findings emitted');
    eq(out.truncated, false, 'four candidates must not be reported as truncated');
    return '4 findings · fixed order · truncated false';
  });

  check('no record content, source fields or links leak into output', function () {
    const out = C.build({
      accounts: [{ id: 'acc-SENSITIVE-77', name: 'Secret Bank', balance: 100, note: 'PAN-SENSITIVE' }],
      transactions: [{
        date: '2026-10-02', amount: 987654, type: 'expense', category: 'SECRET_CATEGORY',
        accountId: 'missing-account', note: 'SECRET_NOTE'
      }],
      importBatches: [{
        status: 'failed', fileName: 'SECRET_STATEMENT.CSV', fileHash: 'SECRET_HASH'
      }],
      netWorthHistory: [{ month: '2026-09', netWorth: 111111, note: 'SECRET_SNAPSHOT_NOTE' }]
    }, BASE);
    const text = JSON.stringify(out);
    [
      'acc-SENSITIVE-77', 'Secret Bank', 'PAN-SENSITIVE', 'SECRET_CATEGORY',
      'missing-account', 'SECRET_NOTE', 'SECRET_STATEMENT.CSV', 'SECRET_HASH',
      'SECRET_SNAPSHOT_NOTE', '111111', '987654', '2026-10-02'
    ].forEach(function (term) {
      ok(text.indexOf(term) === -1, 'sensitive value leaked: ' + term);
    });
    [
      'id', 'name', 'note', 'category', 'accountId', 'date', 'amount', 'status',
      'month', 'netWorth', 'value', 'fileName', 'fileHash', 'href'
    ].forEach(function (field) {
      ok(text.indexOf('"' + field + '"') === -1, 'source field leaked: ' + field);
    });
    return 'fixed reasons and counts only';
  });

  check('hostile getters and proxies never throw and are treated as absent', function () {
    const bad = hostile([
      'accounts', 'transactions', 'importBatches', 'netWorthHistory',
      'id', 'date', 'amount', 'type', 'category', 'accountId',
      'status', 'month', 'netWorth', 'value', 'note'
    ]);
    const badLength = new Proxy([], {
      get: function (target, prop) {
        if (prop === 'length') throw new Error('hostile length');
        return Reflect.get(target, prop);
      }
    });
    const nested = C.build({
      accounts: badLength,
      transactions: [bad],
      importBatches: [bad],
      netWorthHistory: [bad]
    }, BASE);
    eq(nested.checked, 3, 'hostile array should contribute no records');
    eq(finding(nested, 'invalid-transactions').count, 1, 'hostile transaction should be invalid');
    ok(!nested.findings.some(function (item) { return item.key === 'orphan-accounts'; }),
      'hostile accountId must not become an orphan');
    ok(!nested.findings.some(function (item) { return item.key === 'failed-imports'; }),
      'hostile status must not become a failed import');
    eq(finding(nested, 'thin-snapshots').count, 0, 'hostile snapshot should be absent');

    const top = C.build(bad, BASE);
    eq(top.checked, 0, 'hostile top-level arrays should be empty');
    eq(findingKeys(top), 'thin-snapshots', 'hostile top-level findings wrong');

    const badOptions = hostile(['today']);
    eq(thrownMessage(function () { C.build({}, badOptions); }), REQUIRED,
      'hostile today must be treated as missing');
    return 'nested getters, top-level getters, array proxy and options survived';
  });

  check('frozen input and options are never mutated and repeats are identical', function () {
    const input = Object.freeze({
      accounts: Object.freeze([Object.freeze(acc('acc-1'))]),
      transactions: Object.freeze([
        Object.freeze(txn({ accountId: 'acc-1' }))
      ]),
      importBatches: Object.freeze([Object.freeze({ status: 'approved' })]),
      netWorthHistory: Object.freeze([
        Object.freeze(snap('2026-08', 100)), Object.freeze(snap('2026-10', 200))
      ])
    });
    const options = Object.freeze({ today: '2026-11-26' });
    const before = JSON.stringify({ input, options });
    const first = C.build(input, options);
    const second = C.build(input, options);
    eq(JSON.stringify(first), JSON.stringify(second), 'repeated builds differ');
    eq(JSON.stringify({ input, options }), before, 'input or options were mutated');
    return 'two identical runs · frozen input unchanged';
  });

  check('output carries no advice language', function () {
    const out = run({
      transactions: [txn({ date: 'bad' })],
      importBatches: [{ status: 'failed' }]
    });
    const text = JSON.stringify(out).toLowerCase();
    [
      'buy', 'sell', 'should', 'must', 'recommend', 'fix', 'advice', 'guarantee',
      'return', 'benchmark'
    ].forEach(function (word) {
      ok(text.indexOf(word) === -1, 'banned advice word found: ' + word);
    });
    return 'fixed review copy only';
  });

  ok(results.every(function (found) { return found.detail !== 'skip'; }), 'a check was skipped');
  eq(new Set(results.map(function (found) { return found.name; })).size, results.length,
    'duplicate check names');
  eq(results.length, EXPECTED_CHECKS, 'test registry changed');

  const passed = results.filter(function (found) { return found.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map(function (found) {
    return '<p><strong style="color:var(--' + (found.ok ? 'positive' : 'negative') + ')">' +
      (found.ok ? 'PASS' : 'FAIL') + '</strong> · ' + found.name + '<br><span class="dash-card-sub">' +
      found.detail + '</span></p>';
  }).join('');
}());
