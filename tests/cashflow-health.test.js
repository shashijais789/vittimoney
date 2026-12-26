// Pure cash-flow health tests. Every day is injected; no test reads the real
// clock, storage or network. Fixed expectations keep the suite deterministic.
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
  const assert = {
    throws: function (fn, pattern) {
      let thrown = null;
      try {
        fn();
      } catch (e) {
        thrown = e;
      }
      ok(Boolean(thrown), 'expected a throw matching ' + pattern);
      const text = thrown && thrown.message ? thrown.message : String(thrown);
      ok(pattern.test(text), 'unexpected throw message: ' + text);
      return text;
    }
  };
  function sortedKeys(value) {
    return JSON.stringify(Object.keys(value).sort());
  }

  const H = window.VMCashflowHealth;
  const TODAY = '2026-11-26';
  const OUTPUT_KEYS = JSON.stringify([
    'averages', 'complete', 'coverage', 'message', 'months', 'nudge',
    'savingsBand', 'savingsRate', 'volatility', 'volatilityBand'
  ]);
  const MONTH_KEYS = JSON.stringify(['expenses', 'income', 'key', 'label', 'net']);
  const DATES = ['2026-08-15', '2026-09-15', '2026-10-15'];

  function row(type, amount, date, extras) {
    return Object.assign({ type: type, amount: amount, date: date }, extras || {});
  }
  function build(rows, today) {
    return H.build(rows, { today: today || TODAY });
  }
  function across(type, amount) {
    return DATES.map(function (date) { return row(type, amount, date); });
  }
  function withExpenses(amounts) {
    const rows = [];
    amounts.forEach(function (amount, index) {
      rows.push(row('income', 100000, DATES[index]));
      rows.push(row('expense', amount, DATES[index]));
    });
    return build(rows);
  }

  check('module exposes build under the locked namespace', function () {
    ok(Boolean(H), 'window.VMCashflowHealth is missing');
    eq(typeof H.build, 'function');
    eq(JSON.stringify(Object.keys(H)), JSON.stringify(['build']));
    return 'VMCashflowHealth.build() is callable';
  });

  check('options.today is required as a strict calendar day', function () {
    const expected = 'requires options.today as a valid YYYY-MM-DD string.';
    eq(assert.throws(function () { H.build([], {}); }, /requires options.today/), expected);
    assert.throws(function () { H.build([], { today: '2026-11-26T00:00:00Z' }); }, /requires options.today/);
    assert.throws(function () { H.build([], { today: '2026-02-30' }); }, /requires options.today/);
    eq(build([]).months.length, 3);
    return 'missing, stamped and impossible days rejected';
  });

  check('exactly three complete months precede today, oldest first', function () {
    const r = build([]);
    eq(r.months.length, 3);
    eq(JSON.stringify(r.months.map(function (month) { return month.key; })),
      JSON.stringify(['2026-08', '2026-09', '2026-10']));
    eq(JSON.stringify(r.months.map(function (month) { return month.label; })),
      JSON.stringify(['Aug 2026', 'Sep 2026', 'Oct 2026']));
    eq(sortedKeys(r), OUTPUT_KEYS);
    eq(sortedKeys(r.months[0]), MONTH_KEYS);
    eq(sortedKeys(r.averages), JSON.stringify(['expenses', 'income', 'net']));
    return 'Aug 2026 · Sep 2026 · Oct 2026';
  });

  check('classification and rounding use only valid income and expense rows', function () {
    const r = build([
      row('income', 100000, '2026-08-01'),
      row('expense', 20000.126, '2026-08-20'),
      row('income', 100000, '2026-09-01'),
      row('expense', 30000.25, '2026-09-20'),
      row('income', 100000, '2026-10-01'),
      row('expense', 40000.5, '2026-10-20')
    ]);
    eq(r.months[0].income, 100000);
    eq(r.months[0].expenses, 20000.13);
    eq(r.months[0].net, 79999.87);
    eq(r.months[1].expenses, 30000.25);
    eq(r.months[1].net, 69999.75);
    eq(r.months[2].expenses, 40000.5);
    eq(r.months[2].net, 59999.5);
    eq(r.averages.income, 100000);
    eq(r.averages.expenses, 30000.29);
    eq(r.averages.net, 69999.71);
    eq(r.savingsRate, 70);
    eq(r.savingsBand, 'healthy');
    eq(r.volatility, 20);
    eq(r.volatilityBand, 'mixed');
    eq(r.coverage, 3);
    eq(r.complete, true);
    return '₹20000.126 → ₹20000.13 · 70% · 20%';
  });

  check('months without records are zero-filled but still present', function () {
    const r = build([row('income', 9000, '2026-08-05')]);
    eq(r.months.length, 3);
    eq(r.coverage, 1);
    eq(r.complete, false);
    eq(r.months[1].income, 0);
    eq(r.months[1].expenses, 0);
    eq(r.months[1].net, 0);
    eq(r.months[2].income, 0);
    eq(r.months[2].expenses, 0);
    eq(r.months[2].net, 0);
    eq(r.averages.income, 9000);
    eq(r.savingsRate, 100);
    eq(r.volatility, null);
    return '1 recorded month · averaged over recorded months only';
  });

  check('income-only history reports a 100% rate and steady cash flow', function () {
    const r = build(across('income', 10000));
    eq(r.coverage, 3);
    eq(r.complete, true);
    eq(r.averages.expenses, 0);
    eq(r.averages.net, 10000);
    eq(r.savingsRate, 100);
    eq(r.savingsBand, 'healthy');
    eq(r.volatility, 0);
    eq(r.volatilityBand, 'steady');
    eq(r.nudge, 'Recorded savings rate is 100% across the three complete months.');
    return '100% · steady · ₹0 expenses';
  });

  check('expense-only history reports spending above income with null metrics', function () {
    const r = build([row('expense', 5000, '2026-09-10')]);
    eq(r.coverage, 1);
    eq(r.months[1].expenses, 5000);
    eq(r.months[1].net, -5000);
    eq(r.averages.income, 0);
    eq(r.averages.expenses, 5000);
    eq(r.savingsRate, null);
    eq(r.savingsBand, 'spending above income');
    eq(r.volatility, null);
    eq(r.volatilityBand, 'no records');
    eq(r.nudge, null);
    return 'no income · null rate · null volatility';
  });

  check('every reachable savings band is produced by its stated rule', function () {
    eq(withExpenses([20000, 20000, 20000]).savingsBand, 'healthy');
    eq(withExpenses([85000, 85000, 85000]).savingsBand, 'thin');
    eq(withExpenses([100000, 100000, 100000]).savingsBand, 'thin');
    eq(withExpenses([120000, 120000, 120000]).savingsBand, 'spending above income');
    return 'healthy · thin (15% and 0%) · spending above income';
  });

  check('no valid rows yield the no records bands and no nudge', function () {
    const r = build([]);
    eq(r.coverage, 0);
    eq(r.complete, false);
    eq(r.savingsRate, null);
    eq(r.savingsBand, 'no records');
    eq(r.volatility, null);
    eq(r.volatilityBand, 'no records');
    eq(r.averages.income, 0);
    eq(r.averages.expenses, 0);
    eq(r.averages.net, 0);
    eq(r.nudge, null);
    return 'no records · all metrics null or zero';
  });

  check('steady, mixed and variable volatility bands are reachable', function () {
    const steady = withExpenses([25000, 25000, 25000]);
    const mixed = withExpenses([20000, 30000, 40000]);
    const variable = withExpenses([10000, 50000, 90000]);
    eq(steady.volatility, 0);
    eq(steady.volatilityBand, 'steady');
    eq(mixed.volatility, 20);
    eq(mixed.volatilityBand, 'mixed');
    eq(variable.volatility, 80);
    eq(variable.volatilityBand, 'variable');
    return '0% steady · 20% mixed · 80% variable';
  });

  check('complete expense-only coverage still has no volatility', function () {
    const r = build(across('expense', 1000));
    eq(r.coverage, 3);
    eq(r.complete, true);
    eq(r.savingsRate, null);
    eq(r.savingsBand, 'spending above income');
    eq(r.volatility, null);
    eq(r.volatilityBand, 'no records');
    eq(r.nudge, null);
    return 'no income means no rate and no volatility';
  });

  check('partial coverage reports the exact building-history message', function () {
    eq(build([row('income', 10, '2026-10-01')]).message,
      'Building history — 1 of 3 complete months.');
    eq(build([row('income', 10, '2026-08-01'), row('expense', 5, '2026-10-01')]).message,
      'Building history — 2 of 3 complete months.');
    return '1 and 2 of 3 complete months';
  });

  check('empty history is honest and full history gets the fixed message', function () {
    const empty = build([]);
    eq(empty.savingsBand, 'no records');
    eq(empty.message, 'No recorded income or expenses in the last three complete months.');
    eq(build([]).message, 'No recorded income or expenses in the last three complete months.');
    eq(build(across('income', 1000)).message,
      'Based on recorded transactions in three complete months — descriptive only.');
    return 'no records disclosed · full history described';
  });

  check('leap-year rollover uses December, January and February 2024', function () {
    const r = H.build([
      row('income', 1000, '2024-02-29'),
      row('income', 500, '2024-02-30'),
      row('income', 200, '2024-01-15'),
      row('income', 100, '2023-12-31')
    ], { today: '2024-03-01' });
    eq(JSON.stringify(r.months.map(function (month) { return month.key; })),
      JSON.stringify(['2023-12', '2024-01', '2024-02']));
    eq(JSON.stringify(r.months.map(function (month) { return month.label; })),
      JSON.stringify(['Dec 2023', 'Jan 2024', 'Feb 2024']));
    eq(r.months[2].income, 1000);
    eq(r.coverage, 3);
    eq(r.averages.income, 433.33);
    return '2024-02-29 counted · 2024-02-30 ignored';
  });

  check('invalid, out-of-window and malformed rows never count', function () {
    const r = build([
      row('expense', 100, '2026-11-01'),
      row('expense', 100, '2026-12-01'),
      row('expense', 100, '2026-02-30'),
      row('expense', 100, '2026/08/01'),
      row('expense', 100, '2026-8-1'),
      row('expense', 100, 'not-a-date'),
      row('expense', 100, 123456789),
      row('expense', 100, ''),
      row('expense', 100, '2026-07-31'),
      row('transfer', 100, '2026-08-01'),
      row(' income ', 0, '2026-08-01'),
      row('expense', -5, '2026-08-01'),
      row('expense', Infinity, '2026-08-01'),
      row('expense', NaN, '2026-08-01'),
      row('expense', 'abc', '2026-08-01'),
      row('expense', null, '2026-08-01'),
      null, undefined, 'nope'
    ]);
    eq(r.coverage, 0);
    eq(r.averages.income, 0);
    eq(r.averages.expenses, 0);
    eq(r.savingsRate, null);
    eq(r.volatility, null);
    r.months.forEach(function (month) {
      eq(month.income, 0);
      eq(month.expenses, 0);
      eq(month.net, 0);
    });
    eq(build([row('income', 50, '2026-08-15T10:30:00Z')]).months[0].income, 50);
    ok(JSON.stringify(r).indexOf('NaN') === -1, 'NaN leaked into output');
    return '19 bad rows ignored · ISO stamp accepted';
  });

  check('hostile getters and proxies never throw or corrupt the output', function () {
    const hostileRow = {};
    ['type', 'date', 'amount'].forEach(function (key) {
      Object.defineProperty(hostileRow, key, {
        get: function () { throw new Error('hostile ' + key); }
      });
    });
    const proxyRow = new Proxy({}, {
      get: function () { throw new Error('hostile proxy'); }
    });
    const hostileInput = {};
    Object.defineProperty(hostileInput, 'transactions', {
      get: function () { throw new Error('hostile transactions'); }
    });
    const hostileOptions = {};
    Object.defineProperty(hostileOptions, 'today', {
      get: function () { throw new Error('hostile today'); }
    });
    let output;
    try {
      output = H.build([hostileRow, proxyRow], { today: TODAY });
      H.build(hostileInput, { today: TODAY });
      H.build(null, { today: TODAY });
    } catch (e) {
      throw new Error('hostile input threw: ' + e.message);
    }
    assert.throws(function () { H.build([], hostileOptions); }, /requires options.today/);
    assert.throws(function () {
      H.build([row('income', 100, '2026-08-01')], hostileOptions);
    }, /requires options.today/);
    eq(output.months.length, 3);
    eq(output.coverage, 0);
    eq(output.savingsBand, 'no records');
    return 'throwing row getters absent · hostile today throws in controlled way';
  });

  check('build never mutates the injected rows or options', function () {
    const rows = [row('Income ', 100, '2026-08-01'), row('expense', 25, '2026-09-01')];
    const input = { transactions: rows, profileId: 'hidden-profile' };
    const options = { today: TODAY };
    const before = [JSON.stringify(rows), JSON.stringify(input), JSON.stringify(options)];
    const r = H.build(input, options);
    eq(JSON.stringify(rows), before[0]);
    eq(JSON.stringify(input), before[1]);
    eq(JSON.stringify(options), before[2]);
    eq(r.coverage, 2);
    return 'rows, input wrapper and options unchanged';
  });

  check('no category, note, account, id or profile data is echoed', function () {
    const rows = [row('income', 1000, '2026-08-01', {
      category: 'salary',
      note: 'private salary note',
      accountId: 'acc-123',
      accountName: 'HDFC Secret',
      id: 'row-77',
      profileId: 'profile-42',
      email: 'secret@example.com'
    })];
    const text = JSON.stringify(build(rows));
    [
      'salary', 'private salary note', 'acc-123', 'HDFC Secret',
      'row-77', 'profile-42', 'secret@example.com'
    ].forEach(function (needle) {
      ok(text.indexOf(needle) === -1, 'sensitive value leaked: ' + needle);
    });
    eq(JSON.stringify(Object.keys(build(rows)).sort()), OUTPUT_KEYS);
    eq(sortedKeys(build(rows).months[0]), MONTH_KEYS);
    return 'fixed keys only · no caller strings echoed';
  });

  check('nudges are descriptive and contain no advice language', function () {
    const r = build(across('income', 10000));
    eq(r.nudge, 'Recorded savings rate is 100% across the three complete months.');
    const lower = r.nudge.toLowerCase();
    ['buy', 'sell', 'should', 'advice', 'guarantee', 'return', 'benchmark'].forEach(function (word) {
      ok(lower.indexOf(word) === -1, 'banned word in nudge: ' + word);
    });
    eq(build([row('income', 100, '2026-08-01')]).nudge, null);
    eq(build([]).nudge, null);
    return 'fixed descriptive nudge · null when incomplete';
  });

  eq(results.length, 19);
  const passed = results.filter(function (result) { return result.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map(function (result) {
    return '<p><strong style="color:var(--' + (result.ok ? 'positive' : 'negative') + ')">' +
      (result.ok ? 'PASS' : 'FAIL') + '</strong> · ' + result.name + '<br><span class="dash-card-sub">' +
      result.detail + '</span></p>';
  }).join('');
})();
