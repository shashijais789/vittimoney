// Pure v68 budget-baseline tests. Every day and every row is injected; this
// suite never reads the clock, DOM state, storage or network. Fixed fixtures
// keep the complete/incomplete boundaries deterministic.
(function () {
  'use strict';

  const results = [];
  function check(name, fn) {
    try {
      const detail = fn();
      results.push({ name, ok: true, detail: detail || '' });
    } catch (e) {
      results.push({ name, ok: false, detail: e.message });
    }
  }
  function eq(actual, expected) {
    if (actual !== expected) throw new Error('Expected ' + expected + ', got ' + actual);
    return actual + ' === ' + expected;
  }
  function ok(condition, message) {
    if (!condition) throw new Error(message);
    return 'ok';
  }
  function sortedKeys(value) {
    return JSON.stringify(Object.keys(value).sort());
  }
  function noThrow(fn, label) {
    try {
      fn();
    } catch (e) {
      throw new Error(label + ' threw: ' + e.message);
    }
    return 'ok';
  }

  const B = window.VMBudgetBaseline;
  const TODAY = '2026-11-26';
  const ZERO_MESSAGE = 'Not enough history for a starting point.';
  const COMPLETE_MESSAGE =
    'Recorded average from three complete months. A starting point you choose, not a target or advice.';
  const OUTPUT_KEYS = JSON.stringify([
    'categories', 'complete', 'coverage', 'message', 'months', 'totalAverage'
  ]);
  const CATEGORY_KEYS = JSON.stringify(['average', 'key', 'label', 'monthsWithSpend']);
  const EXPECTED_CATEGORIES = [
    ['food', 'Food & dining'],
    ['transport', 'Transport'],
    ['shopping', 'Shopping'],
    ['bills', 'Bills & utilities'],
    ['health', 'Health'],
    ['entertainment', 'Entertainment'],
    ['other', 'Other']
  ];
  const KEYS = EXPECTED_CATEGORIES.map((entry) => entry[0]);
  const DATES = ['2026-08-10', '2026-09-10', '2026-10-10'];

  function row(type, amount, date, category, extras) {
    return Object.assign({ type, amount, date, category }, extras || {});
  }
  function expense(amount, date, category, extras) {
    return row('expense', amount, date, category, extras);
  }
  function build(rows, today) {
    return B.build({ transactions: rows }, { today: today || TODAY });
  }
  function findCategory(result, key) {
    const found = result.categories.filter((category) => category.key === key);
    eq(found.length, 1);
    return found[0];
  }
  function assertZero(result) {
    eq(result.coverage, 0);
    eq(result.complete, false);
    eq(result.message, ZERO_MESSAGE);
    eq(result.totalAverage, 0);
    eq(result.categories.length, 7);
    result.categories.forEach((category) => {
      eq(category.average, 0);
      eq(category.monthsWithSpend, 0);
    });
    return 'zero state';
  }

  check('module is frozen and exposes exactly build and seven safe categories', function () {
    ok(Boolean(B), 'window.VMBudgetBaseline is missing');
    eq(typeof B.build, 'function');
    eq(Object.isFrozen(B), true);
    eq(sortedKeys(B), JSON.stringify(['SAFE_CATEGORIES', 'build']));
    eq(Object.isFrozen(B.SAFE_CATEGORIES), true);
    eq(B.SAFE_CATEGORIES.length, 7);
    eq(JSON.stringify(B.SAFE_CATEGORIES.map((c) => [c.key, c.label])),
      JSON.stringify(EXPECTED_CATEGORIES));
    B.SAFE_CATEGORIES.forEach((category) => {
      eq(Object.isFrozen(category), true);
      eq(sortedKeys(category), JSON.stringify(['key', 'label']));
    });
    return 'frozen namespace · seven frozen allowlisted pairs';
  });

  check('invalid or missing today yields the exact honest zero state', function () {
    [undefined, null, '', '   ', '2026-11-26T00:00:00Z', '2026-11-26 10:00',
      '2026-2-26', '2026/11/26', '2026-02-30', '2025-02-29', 20261126, {}].forEach((today) => {
      assertZero(B.build({ transactions: [] }, { today }));
    });
    assertZero(B.build({ transactions: [] }, {}));
    assertZero(B.build(null, { today: TODAY }));
    assertZero(B.build({}, { today: TODAY }));
    return '11 invalid days plus missing options rejected without throwing';
  });

  check('only the previous three complete months count, including boundaries', function () {
    const result = build([
      expense(100, '2026-08-01', 'food'),           // first day of oldest window month
      expense(900, '2026-07-31', 'food'),           // day before the window
      expense(200, '2026-09-30T23:59:59Z', 'transport'),
      expense(300, '2026-10-31 08:00 local', 'shopping'),
      expense(900, '2026-11-01', 'bills'),          // current month
      expense(900, '2026-12-01', 'health')          // future month
    ]);
    eq(result.coverage, 3);
    eq(result.complete, true);
    eq(findCategory(result, 'food').average, 33.33);
    eq(findCategory(result, 'food').monthsWithSpend, 1);
    eq(findCategory(result, 'transport').average, 66.67);
    eq(findCategory(result, 'shopping').average, 100);
    eq(findCategory(result, 'bills').average, 0);
    eq(findCategory(result, 'health').average, 0);
    eq(result.totalAverage, 200);
    return 'Aug 1/Sep 30/Oct 31 counted · Jul 31, Nov and Dec ignored';
  });

  check('leap-year and non-leap February boundaries follow the calendar', function () {
    const leap = build([
      expense(100, '2023-12-31', 'food'),
      expense(100, '2024-01-15', 'food'),
      expense(200, '2024-02-29', 'food'),
      expense(900, '2024-02-30', 'food'),
      expense(900, '2024-03-01', 'food')
    ], '2024-03-01');
    eq(leap.coverage, 3);
    eq(findCategory(leap, 'food').average, 133.33);
    eq(findCategory(leap, 'food').monthsWithSpend, 3);

    const nonLeap = build([
      expense(90, '2026-02-28', 'transport'),
      expense(900, '2026-02-29', 'transport')
    ], '2026-03-01');
    eq(nonLeap.coverage, 1);
    eq(findCategory(nonLeap, 'transport').average, 30);
    return '2024-02-29 counted · 2024-02-30 and 2026-02-29 ignored';
  });

  check('only the exact expense type counts', function () {
    const result = build([
      expense(100, DATES[0], 'food'),
      row('Expense', 900, DATES[0], 'food'),
      row(' expense ', 900, DATES[0], 'food'),
      row('expens', 900, DATES[0], 'food'),
      row('income', 900, DATES[0], 'food'),
      row('transfer', 900, DATES[0], 'food'),
      row('', 900, DATES[0], 'food'),
      row(null, 900, DATES[0], 'food')
    ]);
    eq(result.coverage, 1);
    eq(findCategory(result, 'food').average, 33.33);
    return 'exact lowercase expense only';
  });

  check('dates are strict calendar days with optional trailing stamp or space', function () {
    const result = build([
      expense(100, '2026-08-15', 'food'),
      expense(200, '2026-08-16T10:30:00Z', 'food'),
      expense(300, '2026-08-17 12:00:00 IST', 'food'),
      expense(400, '2026-08-18T', 'food'),
      expense(900, '2026-8-19', 'food'),
      expense(900, '2026/08/20', 'food'),
      expense(900, '2026-02-30', 'food'),
      expense(900, '2026-08-21X', 'food'),
      expense(900, '2026-08-22T10:00 extra', ''),
      expense(900, 123456789, 'food'),
      expense(900, '', 'food')
    ]);
    eq(result.coverage, 1);
    eq(findCategory(result, 'food').average, 333.33);
    eq(findCategory(result, 'food').monthsWithSpend, 1);
    ok(JSON.stringify(result).indexOf('NaN') === -1, 'NaN leaked from bad dates');
    return '4 accepted forms · 7 malformed or impossible forms ignored';
  });

  check('amounts are finite positive numbers or nonempty numeric strings', function () {
    const result = build([
      expense(100, DATES[0], 'food'),
      expense('200.25', DATES[0], 'food'),
      expense(' 300.75 ', DATES[0], 'food'),
      expense(0, DATES[0], 'food'),
      expense('0', DATES[0], 'food'),
      expense(-50, DATES[0], 'food'),
      expense('-50', DATES[0], 'food'),
      expense(NaN, DATES[0], 'food'),
      expense(Infinity, DATES[0], 'food'),
      expense(-Infinity, DATES[0], 'food'),
      expense('Infinity', DATES[0], 'food'),
      expense('abc', DATES[0], 'food'),
      expense('', DATES[0], 'food'),
      expense('   ', DATES[0], 'food'),
      expense(null, DATES[0], 'food'),
      expense(undefined, DATES[0], 'food'),
      expense(true, DATES[0], 'food'),
      expense({}, DATES[0], 'food')
    ]);
    eq(findCategory(result, 'food').average, 200.33);
    eq(findCategory(result, 'food').monthsWithSpend, 1);
    return '100 + 200.25 + 300.75 only · zero, negative and non-finite rejected';
  });

  check('allowlisted categories are trimmed and lowercased', function () {
    const result = build(KEYS.map((key, index) =>
      expense(10 * (index + 1), DATES[0], '  ' + key.toUpperCase() + '  ')));
    eq(result.coverage, 1);
    const roundedAverages = [3.33, 6.67, 10, 13.33, 16.67, 20, 23.33];
    KEYS.forEach((key, index) => {
      eq(findCategory(result, key).average, roundedAverages[index]);
      eq(findCategory(result, key).monthsWithSpend, 1);
    });
    eq(result.totalAverage, 93.33);
    return 'all seven labels normalize to their allowlisted keys';
  });

  check('unknown categories are ignored and never mapped to other', function () {
    const result = build([
      expense(100, DATES[0], 'groceries'),
      expense(200, DATES[1], '∂-unknown-7781'),
      expense(300, DATES[2], ''),
      expense(400, DATES[2], null)
    ]);
    assertZero(result);
    eq(findCategory(result, 'other').average, 0);
    eq(findCategory(result, 'other').monthsWithSpend, 0);
    return '4 unknown categories ignored · Other stays empty';
  });

  check('hostile getters and proxies never throw and never corrupt the output', function () {
    const hostileRow = {};
    ['type', 'date', 'amount', 'category', 'note', 'id'].forEach((key) => {
      Object.defineProperty(hostileRow, key, {
        get: function () { throw new Error('hostile ' + key); }
      });
    });
    const proxyRow = new Proxy({}, {
      get: function () { throw new Error('hostile proxy get'); },
      has: function () { throw new Error('hostile proxy has'); },
      ownKeys: function () { throw new Error('hostile proxy ownKeys'); },
      getOwnPropertyDescriptor: function () { throw new Error('hostile proxy descriptor'); }
    });
    const hostileInput = {};
    Object.defineProperty(hostileInput, 'transactions', {
      get: function () { throw new Error('hostile transactions'); }
    });
    const hostileOptions = {};
    Object.defineProperty(hostileOptions, 'today', {
      get: function () { throw new Error('hostile today'); }
    });

    const output = B.build([hostileRow, proxyRow, null, undefined, 7, 'nope'], { today: TODAY });
    assertZero(output);
    noThrow(() => B.build(hostileInput, { today: TODAY }), 'hostile input');
    noThrow(() => B.build({ transactions: null }, { today: TODAY }), 'null transactions');
    noThrow(() => B.build({ transactions: {} }, { today: TODAY }), 'object transactions');
    noThrow(() => B.build([], hostileOptions), 'hostile options');
    noThrow(() => B.build([expense(10, DATES[0], 'food')], hostileOptions), 'hostile options with rows');
    return 'throwing row, proxy, input and options getters all contained';
  });

  check('inspection is capped at the first 100000 rows', function () {
    const rows = new Array(100001);
    rows[0] = expense(1, '2026-08-05', 'food');
    rows[99999] = expense(2, '2026-08-06', 'transport');
    rows[100000] = expense(1000, '2026-08-07', 'shopping');
    const result = build(rows);
    eq(result.coverage, 1);
    eq(findCategory(result, 'food').average, 0.33);
    eq(findCategory(result, 'food').monthsWithSpend, 1);
    eq(findCategory(result, 'transport').average, 0.67);
    eq(findCategory(result, 'transport').monthsWithSpend, 1);
    eq(findCategory(result, 'shopping').average, 0);
    eq(findCategory(result, 'shopping').monthsWithSpend, 0);
    eq(result.totalAverage, 1);
    return 'index 99999 counted · index 100000 ignored';
  });

  check('averages divide by three, round to 2, and total sums rounded averages', function () {
    const result = build([
      expense(100, '2026-08-05', 'food'),
      expense(50, '2026-09-05', 'food'),
      expense(0.01, '2026-08-06', 'transport'),
      expense(1.11, '2026-08-07', 'shopping'),
      expense(2.22, '2026-09-07', 'shopping'),
      expense(3.33, '2026-10-07', 'shopping'),
      expense(10, '2026-10-08', 'bills'),
      expense(0.03, '2026-08-09', 'health'),
      expense(2, '2026-08-10', 'entertainment')
    ]);
    eq(result.coverage, 3);
    eq(result.complete, true);
    eq(findCategory(result, 'food').average, 50);
    eq(findCategory(result, 'food').monthsWithSpend, 2);
    eq(findCategory(result, 'transport').average, 0);
    eq(findCategory(result, 'transport').monthsWithSpend, 1);
    eq(findCategory(result, 'shopping').average, 2.22);
    eq(findCategory(result, 'shopping').monthsWithSpend, 3);
    eq(findCategory(result, 'bills').average, 3.33);
    eq(findCategory(result, 'bills').monthsWithSpend, 1);
    eq(findCategory(result, 'health').average, 0.01);
    eq(findCategory(result, 'health').monthsWithSpend, 1);
    eq(findCategory(result, 'entertainment').average, 0.67);
    eq(findCategory(result, 'entertainment').monthsWithSpend, 1);
    eq(findCategory(result, 'other').average, 0);
    eq(findCategory(result, 'other').monthsWithSpend, 0);
    eq(result.totalAverage, 56.23);
    return '50 + 0 + 2.22 + 3.33 + 0.01 + 0.67 + 0 = 56.23';
  });

  check('summary, category array and every category row are frozen', function () {
    const result = build([expense(10, DATES[0], 'food')]);
    eq(Object.isFrozen(result), true);
    eq(Object.isFrozen(result.categories), true);
    result.categories.forEach((category) => eq(Object.isFrozen(category), true));
    eq(sortedKeys(result), OUTPUT_KEYS);
    result.categories.forEach((category) => eq(sortedKeys(category), CATEGORY_KEYS));
    return 'frozen summary · seven frozen category rows';
  });

  check('coverage messages are fixed strings for 0, 1, 2 and 3 months', function () {
    eq(build([]).message, ZERO_MESSAGE);
    eq(build([expense(10, DATES[0], 'food')]).message, 'Building history — 1 of 3 complete months.');
    eq(build([expense(10, DATES[0], 'food'), expense(10, DATES[1], 'food')]).message,
      'Building history — 2 of 3 complete months.');
    const complete = build(DATES.map((date) => expense(10, date, 'food')));
    eq(complete.message, COMPLETE_MESSAGE);
    eq(complete.complete, true);
    return 'four fixed messages with no invented guidance';
  });

  check('summary has fixed keys only and echoes no caller strings or dates', function () {
    const secrets = [
      'TOPSECRET-baseline-note-4711', 'Hush Hush Baseline Account 8842',
      'RAW-ID-baseline-9931', 'profile-42', 'secret@example.com',
      'TOPSECRET-baseline-category-6621'
    ];
    const result = build([expense(100, DATES[0], 'food', {
      note: secrets[0], accountName: secrets[1], id: secrets[2],
      profileId: secrets[3], email: secrets[4], hint: secrets[5]
    }), expense(900, DATES[1], secrets[5])]);
    const text = JSON.stringify(result);
    eq(sortedKeys(result), OUTPUT_KEYS);
    result.categories.forEach((category) => eq(sortedKeys(category), CATEGORY_KEYS));
    secrets.forEach((needle) => {
      ok(text.indexOf(needle) === -1, 'sensitive value leaked: ' + needle);
    });
    ok(text.indexOf('2026-') === -1, 'a caller date leaked into the summary');
    ok(text.indexOf('8842') === -1, 'account digits leaked into the summary');
    return 'fixed keys only · no notes, ids, accounts, profiles or dates';
  });

  check('build never mutates the injected rows, wrapper or options', function () {
    const rows = [expense(100, '2026-08-01', ' FOOD '), expense(25, '2026-09-01', 'transport')];
    const input = { transactions: rows, profileId: 'hidden-profile' };
    const options = { today: TODAY };
    const before = [JSON.stringify(rows), JSON.stringify(input), JSON.stringify(options)];
    const result = B.build(input, options);
    eq(JSON.stringify(rows), before[0]);
    eq(JSON.stringify(input), before[1]);
    eq(JSON.stringify(options), before[2]);
    eq(result.coverage, 2);
    return 'rows, input wrapper and options unchanged';
  });

  eq(results.length, 16);
  const passed = results.filter((result) => result.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((result) => (
    '<p><strong style="color:var(--' + (result.ok ? 'positive' : 'negative') + ')">' +
    (result.ok ? 'PASS' : 'FAIL') + '</strong> · ' + result.name + '<br><span class="dash-card-sub">' +
    result.detail + '</span></p>'
  )).join('');
})();
