// Pure transaction check-up tests. Every case pins today so no test reads the clock.
(function () {
  'use strict';

  const results = [];
  const EXPECTED_CHECKS = 19;
  const DUPLICATE_REASON = 'Two similar expenses within 7 days.';
  const STALE_REASON = 'No recent entry — review if still active.';
  const FINDING_KEYS = 'amount,category,date,href,kind,reason';

  function check(name, fn) {
    try {
      results.push({ name, ok: true, detail: fn() || '' });
    } catch (e) {
      results.push({ name, ok: false, detail: e.message });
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

  const C = window.VMTransactionCheckup;
  const TODAY = '2026-11-26';
  const options = { today: TODAY };
  const expense = (date, amount, category, note, accountId, id) => ({
    id, type: 'expense', date, amount, category, note, accountId
  });
  // All fixture dates stay inside November, so a three-day step cannot cross a month.
  const pair = (laterDate, amount, category, note, accountId) => {
    const earlier = '2026-11-' + String(Number(laterDate.slice(8, 10)) - 3).padStart(2, '0');
    return [expense(earlier, amount, category, note, accountId), expense(laterDate, amount, category, note, accountId)];
  };
  const recurring = (nextDate, category, amount, note) => ({
    key: category + '|' + (note || 'periodic') + '|' + amount,
    category, note: note || 'periodic', amount, nextDate
  });

  check('module is exposed with a pure build API', function () {
    ok(!!C && typeof C.build === 'function', 'window.VMTransactionCheckup.build missing');
    eq(Object.keys(C).sort().join(','), 'build', 'unexpected API surface');
    const out = C.build({}, options);
    eq(Object.keys(out).sort().join(','), 'duplicates,meta,staleRecurring', 'unexpected output shape');
    return 'window.VMTransactionCheckup.build available';
  });

  check('a matching expense pair is found with an exact, safe finding shape', function () {
    const out = C.build({
      transactions: [
        expense('2026-11-20', 149.995, 'food', 'Coffee Shop', 'acc-1'),
        expense('2026-11-23', 150, 'food', '  coffee   SHOP ', 'acc-1')
      ]
    }, options);
    eq(out.duplicates.length, 1, 'expected one duplicate');
    const found = out.duplicates[0];
    eq(Object.keys(found).sort().join(','), FINDING_KEYS, 'finding keys wrong');
    eq(found.kind, 'duplicate', 'kind wrong');
    eq(found.category, 'food', 'category wrong');
    eq(found.amount, 150, 'amount should be rounded to 2dp');
    eq(found.date, '2026-11-23', 'finding date should be the later row');
    eq(found.reason, DUPLICATE_REASON, 'reason wrong');
    eq(found.href, '#transactionsSection', 'href wrong');
    eq(out.staleRecurring.length, 0, 'unexpected stale finding');
    eq(out.meta.duplicateCount, 1, 'meta count wrong');
    return 'one pair · ₹150 · 2026-11-23';
  });

  check('stamped expense dates are found by the same duplicate check', function () {
    const out = C.build({
      transactions: [
        expense('2026-11-20T09:30:00', 150, 'food', 'Coffee Shop', 'acc-1'),
        expense('2026-11-23 18:45', 150, 'food', '  coffee SHOP ', 'acc-1')
      ]
    }, options);
    eq(out.duplicates.length, 1, 'stamped pair was not recognised');
    eq(out.duplicates[0].reason, DUPLICATE_REASON, 'not the same duplicate check as strict dates');
    eq(out.duplicates[0].amount, 150, 'amount wrong for stamped pair');
    eq(out.meta.duplicateCount, 1, 'meta count wrong for stamped pair');
    return 'one stamped pair · same duplicate check';
  });

  check('7 days is included and 8 days is ignored', function () {
    const seven = C.build({
      transactions: [
        expense('2026-11-10', 100, 'food', 'Morning tea', 'acc'),
        expense('2026-11-17', 100, 'food', 'morning TEA', 'acc')
      ]
    }, options);
    eq(seven.duplicates.length, 1, '7-day boundary should match');
    const eight = C.build({
      transactions: [
        expense('2026-11-10', 100, 'food', 'Morning tea', 'acc'),
        expense('2026-11-18', 100, 'food', 'morning TEA', 'acc')
      ]
    }, options);
    eq(eight.duplicates.length, 0, '8-day gap should not match');
    return '7 days in · 8 days out';
  });

  check('different account, category or rounded amount is ignored', function () {
    const account = C.build({
      transactions: [
        expense('2026-11-20', 100, 'food', 'Lunch place', 'acc-1'),
        expense('2026-11-23', 100, 'food', 'lunch place', 'acc-2')
      ]
    }, options);
    eq(account.duplicates.length, 0, 'different account produced a finding');
    const category = C.build({
      transactions: [
        expense('2026-11-20', 100, 'food', 'Dinner place', 'acc-3'),
        expense('2026-11-23', 100, 'bills', 'dinner place', 'acc-3')
      ]
    }, options);
    eq(category.duplicates.length, 0, 'different category produced a finding');
    const amount = C.build({
      transactions: [
        expense('2026-11-20', 100, 'food', 'Snack place', 'acc-4'),
        expense('2026-11-23', 100.01, 'food', 'snack place', 'acc-4')
      ]
    }, options);
    eq(amount.duplicates.length, 0, 'different amount produced a finding');
    return 'account, category and amount all must agree';
  });

  check('normalised notes shorter than three characters are ignored', function () {
    const short = C.build({
      transactions: [
        expense('2026-11-20', 60, 'food', 'at', 'acc'),
        expense('2026-11-23', 60, 'food', ' AT ', 'acc')
      ]
    }, options);
    eq(short.duplicates.length, 0, 'two-character note should not match');
    const valid = C.build({
      transactions: [
        expense('2026-11-20', 60, 'food', 'tea', 'acc'),
        expense('2026-11-23', 60, 'food', 'TEA', 'acc')
      ]
    }, options);
    eq(valid.duplicates.length, 1, 'three-character note should match');
    return '2 chars out · 3 chars in';
  });

  check('recurring keys and recurring fields exclude their transactions', function () {
    const txns = [].concat(
      [
        expense('2026-11-20', 649, 'entertainment', 'Netflix Ref 8842', 'acc-x'),
        expense('2026-11-23', 649, 'entertainment', 'netflix', 'acc-x')
      ],
      pair('2026-11-24', 999, 'bills', 'internet', 'acc-y')
    );
    const bare = C.build({ transactions: txns }, options);
    eq(bare.duplicates.length, 2, 'fixture should contain two duplicates without exclusions');
    const excluded = C.build({
      transactions: txns,
      recurring: [
        recurring('2026-12-01', 'entertainment', 649, 'Netflix'),
        { key: 'bills|internet|999', nextDate: '2026-12-02' }
      ]
    }, options);
    eq(excluded.duplicates.length, 0, 'recurring transactions were still flagged');
    eq(excluded.staleRecurring.length, 0, 'future recurring dates should not be stale');
    return 'key-only and field-based recurring series excluded';
  });

  check('a recurring item with a different amount does not suppress a duplicate', function () {
    const out = C.build({
      transactions: pair('2026-11-23', 100, 'bills', 'internet', 'acc-1'),
      recurring: [{ key: 'bills|internet|999', nextDate: '2026-12-02' }]
    }, options);
    eq(out.duplicates.length, 1, 'an unrelated recurring amount suppressed the duplicate');
    eq(out.duplicates[0].amount, 100, 'wrong duplicate amount');
    eq(out.staleRecurring.length, 0, 'future recurring date should not be stale');
    return '₹999 recurring leaves ₹100 duplicate visible';
  });

  check('duplicates are capped at three and sorted by date, amount then category', function () {
    const out = C.build({
      transactions: [].concat(
        pair('2026-11-25', 100, 'alpha', 'alpha shop', 'acc-a'),
        pair('2026-11-25', 500, 'bravo', 'bravo shop', 'acc-b'),
        pair('2026-11-25', 500, 'aardvark', 'aardvark shop', 'acc-c'),
        pair('2026-11-24', 400, 'charlie', 'charlie shop', 'acc-d'),
        pair('2026-11-23', 300, 'delta', 'delta shop', 'acc-e'),
        pair('2026-11-22', 200, 'echo', 'echo shop', 'acc-f')
      )
    }, options);
    eq(out.duplicates.length, 3, 'cap should be three');
    eq(out.duplicates.map((f) => f.category).join(','), 'aardvark,bravo,alpha', 'sort order wrong');
    eq(out.duplicates.map((f) => f.date).join(','), '2026-11-25,2026-11-25,2026-11-25', 'date sort wrong');
    eq(out.duplicates.map((f) => f.amount).join(','), '500,500,100', 'amount tie-break wrong');
    eq(out.meta.duplicateCount, 3, 'meta count wrong');
    eq(out.meta.duplicateTruncated, true, 'truncation not reported');
    return '6 pairs → 3, with stable tie-breaks';
  });

  check('three similar rows yield one pair and never double-count', function () {
    const out = C.build({
      transactions: [
        expense('2026-11-20', 250, 'food', 'Coffee', 'acc-1'),
        expense('2026-11-23', 250, 'food', 'coffee', 'acc-1'),
        expense('2026-11-26', 250, 'food', 'COFFEE', 'acc-1')
      ]
    }, options);
    eq(out.duplicates.length, 1, 'overlapping pairs were double-counted');
    eq(out.duplicates[0].date, '2026-11-23', 'wrong pair selected');
    eq(out.meta.duplicateCount, 1, 'meta count wrong');
    eq(out.meta.duplicateTruncated, false, 'truncation flag wrong');
    return 'first pair only · no overlap reuse';
  });

  check('stale recurring items are reported with the exact neutral wording', function () {
    const out = C.build({
      recurring: [recurring('2026-11-10', 'bills', 1234.567, 'Electric bill')]
    }, options);
    eq(out.staleRecurring.length, 1, 'expected one stale item');
    const found = out.staleRecurring[0];
    eq(Object.keys(found).sort().join(','), FINDING_KEYS, 'finding keys wrong');
    eq(found.kind, 'recurring', 'kind wrong');
    eq(found.category, 'bills', 'category wrong');
    eq(found.amount, 1234.57, 'amount should be rounded to 2dp');
    eq(found.date, '2026-11-10', 'date wrong');
    eq(found.reason, STALE_REASON, 'reason wording must be exact');
    eq(found.href, '#outlookSection', 'href wrong');
    eq(out.meta.staleCount, 1, 'meta count wrong');
    return '16 days past due · neutral wording';
  });

  check('exactly 14 days is ignored and 15 days is stale', function () {
    const boundary = C.build({ recurring: [recurring('2026-11-12', 'bills', 500, 'water bill')] }, options);
    eq(boundary.staleRecurring.length, 0, '14 days should be ignored');
    const older = C.build({ recurring: [recurring('2026-11-11', 'bills', 500, 'water bill')] }, options);
    eq(older.staleRecurring.length, 1, '15 days should be stale');
    return '14 days out · 15 days in';
  });

  check('reasons never contain notes or alarming wording', function () {
    const secret = 'secret merchant fraud refund cancelled forgotten';
    const out = C.build({
      transactions: [
        expense('2026-11-20', 75, 'food', secret, 'acc-1'),
        expense('2026-11-23', 75, 'food', secret, 'acc-1')
      ],
      recurring: [recurring('2026-11-01', 'food', 75, 'private ' + secret)]
    }, options);
    eq(out.duplicates.length, 1, 'duplicate fixture missing');
    eq(out.staleRecurring.length, 1, 'stale fixture missing');
    const json = JSON.stringify(out).toLowerCase();
    for (const word of ['secret', 'merchant', 'fraud', 'refund', 'cancelled', 'forgotten', 'private']) {
      ok(json.indexOf(word) === -1, 'forbidden wording leaked: ' + word);
    }
    eq(out.duplicates[0].reason, DUPLICATE_REASON, 'duplicate reason changed');
    eq(out.staleRecurring[0].reason, STALE_REASON, 'stale reason changed');
    return 'only neutral reasons in output';
  });

  check('malformed and hostile inputs are ignored without throwing', function () {
    const badRows = [
      null, 'row', 7, [],
      { type: 'expense' },
      { type: 'expense', date: '2026-02-30', amount: 10, category: 'food', note: 'Coffee', accountId: 'a' },
      { type: 'expense', date: '2026-11-20', amount: -10, category: 'food', note: 'Coffee', accountId: 'a' },
      { type: 'expense', date: '2026-11-20', amount: 0, category: 'food', note: 'Coffee', accountId: 'a' },
      { type: 'expense', date: '2026-11-20', amount: Infinity, category: 'food', note: 'Coffee', accountId: 'a' },
      { type: 'expense', date: '2026-11-20', amount: NaN, category: 'food', note: 'Coffee', accountId: 'a' },
      { type: 'expense', date: '2026-11-20', amount: 'abc', category: 'food', note: 'Coffee', accountId: 'a' },
      { type: 'expense', date: '2026-11-20', amount: 10, category: 42, note: 'Coffee', accountId: 'a' },
      { type: 'expense', date: '2026-11-20', amount: 10, category: 'food', note: {}, accountId: 'a' },
      { type: 'expense', date: '2026-11-20', amount: 10, category: 'food', note: 'Coffee', accountId: 9 },
      { type: 'income', date: '2026-11-20', amount: 10, category: 'food', note: 'Coffee', accountId: 'a' }
    ];
    const badRecurring = [
      null, 'item', 42, [],
      { nextDate: 'nope', amount: 10, category: 'food', note: 'coffee' },
      { nextDate: '2026-11-01', amount: -5, category: 'food', note: 'coffee' },
      { nextDate: '2026-11-01', amount: 5, category: 42, note: 'coffee' }
    ];
    const inputs = [
      null, undefined, 'not an object', 7, [], {},
      { transactions: 'nope', recurring: 'nope' },
      { transactions: badRows, recurring: badRecurring }
    ];
    for (const input of inputs) {
      const out = C.build(input, options);
      ok(Array.isArray(out.duplicates) && Array.isArray(out.staleRecurring), 'malformed input returned a bad shape');
      eq(out.duplicates.length, 0, 'malformed input produced a duplicate');
      eq(out.staleRecurring.length, 0, 'malformed input produced a stale finding');
    }
    return inputs.length + ' hostile shapes tolerated';
  });

  check('throwing property getters are ignored without throwing', function () {
    function poison(obj, keys) {
      for (const key of keys) {
        Object.defineProperty(obj, key, {
          configurable: true,
          enumerable: true,
          get: function () { throw new Error('hostile getter: ' + key); }
        });
      }
      return obj;
    }

    const row = poison({}, ['type', 'date', 'amount', 'category', 'note', 'accountId', 'id', 'profileId']);
    const partialRow = poison(expense('2026-11-20', 10, 'food', 'Coffee', 'acc'), ['amount']);
    const recurringItem = poison({}, ['key', 'category', 'note', 'amount', 'nextDate']);
    const rowsWithThrowingIndex = [row, partialRow];
    Object.defineProperty(rowsWithThrowingIndex, 0, {
      configurable: true,
      enumerable: true,
      get: function () { throw new Error('hostile index getter'); }
    });
    const source = {};
    Object.defineProperty(source, 'transactions', {
      get: function () { throw new Error('hostile transactions getter'); }
    });
    Object.defineProperty(source, 'recurring', {
      get: function () { throw new Error('hostile recurring getter'); }
    });
    const inputs = [
      { transactions: [row, partialRow], recurring: [recurringItem] },
      { transactions: rowsWithThrowingIndex, recurring: [] },
      source
    ];
    for (const input of inputs) {
      let out;
      try {
        out = C.build(input, options);
      } catch (error) {
        throw new Error('throwing getter escaped: ' + error.message);
      }
      ok(Array.isArray(out.duplicates) && Array.isArray(out.staleRecurring), 'hostile getter returned a bad shape');
      eq(out.duplicates.length, 0, 'hostile getter produced a duplicate');
      eq(out.staleRecurring.length, 0, 'hostile getter produced a stale finding');
    }
    return inputs.length + ' getter-poisoned inputs tolerated';
  });

  check('findings expose no note, account, id or profile data', function () {
    const out = C.build({
      transactions: [
        {
          id: 'txn-secret-id', profileId: 'profile-secret-77', type: 'expense',
          date: '2026-11-20', amount: 321.456, category: 'food',
          note: 'vendor-secret-42', accountId: 'account_secret_9'
        },
        {
          id: 'txn-other-id', type: 'expense', date: '2026-11-23', amount: 321.46,
          category: 'food', note: 'VENDOR-SECRET-42', accountId: 'account_secret_9'
        }
      ],
      recurring: [recurring('2026-11-01', 'bills', 999, 'private recurring note')]
    }, options);
    eq(out.duplicates.length, 1, 'duplicate fixture missing');
    eq(out.staleRecurring.length, 1, 'stale fixture missing');
    for (const found of out.duplicates.concat(out.staleRecurring)) {
      eq(Object.keys(found).sort().join(','), FINDING_KEYS, 'extra field in a finding');
    }
    const json = JSON.stringify(out).toLowerCase();
    for (const secret of ['txn-secret-id', 'profile-secret-77', 'vendor-secret-42', 'account_secret_9', 'private recurring note']) {
      ok(json.indexOf(secret) === -1, 'sensitive value leaked: ' + secret);
    }
    for (const key of ['"id":', '"note":', '"accountid":', '"profileid":', '"key":']) {
      ok(json.indexOf(key) === -1, 'sensitive field leaked: ' + key);
    }
    return 'findings limited to the six allowed fields';
  });

  check('meta counts report emitted findings and truncation honestly', function () {
    const mixed = C.build({
      transactions: pair('2026-11-25', 200, 'food', 'coffee run', 'acc'),
      recurring: [recurring('2026-11-10', 'bills', 900, 'internet')]
    }, options);
    eq(JSON.stringify(mixed.meta), JSON.stringify({
      duplicateCount: 1, staleCount: 1, duplicateTruncated: false, staleTruncated: false
    }), 'mixed meta wrong');
    const empty = C.build({}, options);
    eq(JSON.stringify(empty.meta), JSON.stringify({
      duplicateCount: 0, staleCount: 0, duplicateTruncated: false, staleTruncated: false
    }), 'empty meta wrong');
    return 'counts match arrays · no false truncation';
  });

  check('repeated calls are deterministic and never mutate the input', function () {
    const input = {
      transactions: pair('2026-11-25', 440, 'food', 'weekly shop', 'acc'),
      recurring: [recurring('2026-11-10', 'bills', 900, 'internet')]
    };
    const snapshot = JSON.stringify(input);
    const first = C.build(input, options);
    const second = C.build(input, { today: TODAY });
    eq(JSON.stringify(first), JSON.stringify(second), 'same input produced different findings');
    eq(JSON.stringify(input), snapshot, 'input was mutated');
    return 'two identical runs · input unchanged';
  });

  check('options.today is required and must be a valid date string', function () {
    let missing = '';
    let invalid = '';
    try {
      C.build({}, undefined);
    } catch (error) {
      missing = error.message;
    }
    try {
      C.build({}, { today: '2026-02-30' });
    } catch (error) {
      invalid = error.message;
    }
    ok(missing.indexOf('options.today') > -1, 'missing today did not fail clearly: ' + missing);
    ok(invalid.indexOf('YYYY-MM-DD') > -1, 'invalid today did not fail clearly: ' + invalid);
    return 'injected date required · no clock fallback';
  });

  ok(results.every((found) => found.detail !== 'skip'), 'a check was skipped');
  eq(new Set(results.map((found) => found.name)).size, results.length, 'duplicate check names');
  eq(results.length, EXPECTED_CHECKS, 'test registry changed');

  const passed = results.filter((found) => found.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((found) => (
    '<p><strong style="color:var(--' + (found.ok ? 'positive' : 'negative') + ')">' +
    (found.ok ? 'PASS' : 'FAIL') + '</strong> · ' + found.name + '<br><span class="dash-card-sub">' +
    found.detail + '</span></p>'
  )).join('');
})();
