// Pure household-merge tests. Fixed now, fixed injected payloads only; no test
// reads the real clock, storage or network. Mirrors tests/category-rules.test.js.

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
  function keys(value) {
    return JSON.stringify(Object.keys(value).sort());
  }

  const M = window.VMHouseholdMerge;
  const NOW = '2026-11-01';
  const OPTS = Object.freeze({ now: NOW, months: 6 });
  const SUMMARY_KEYS = JSON.stringify([
    'accountCount', 'assets', 'bankCash', 'duplicateCount', 'goalCount',
    'holdingCount', 'liabilities', 'loanCount', 'monthlyExpense',
    'monthlyIncome', 'netCashFlow', 'netWorth', 'transactionCount'
  ]);

  function payloadA() {
    return {
      id: 'profile-secret-A',
      profileId: 'private-profile-id-A',
      name: 'Asha secret',
      arbitraryTop: 'do-not-keep',
      accounts: [
        {
          id: 'acc-a1', profileId: 'p', name: 'HDFC Salary', type: 'BANK',
          balance: '₹1,00,000', note: 'primary account secret',
          fileName: 'hdfc.pdf', extra: 1
        },
        { id: 'acc-a2', name: 'Card', type: 'credit', balance: -25000, description: 'do not keep' },
        { id: 'acc-a3', accountType: 'investment', currentBalance: 50000 }
      ],
      transactions: [
        {
          id: 'tx-a1', accountId: 'acc-a1', date: '2026-10-05', amount: '60000',
          type: 'income', category: 'salary', narration: 'ACME payroll secret',
          note: 'private', fileName: 'oct.csv'
        },
        {
          id: 'tx-a2', accountId: 'acc-a1', date: '2026-10-12', amount: 12000,
          type: 'expense', category: 'food', narration: 'Secret dinner with ACME',
          description: 'private'
        },
        {
          id: 'tx-a3', accountId: 'acc-a1', date: '2026-06-12', amount: 3000,
          type: 'expense', category: 'transport'
        },
        {
          id: 'tx-a4', accountId: 'acc-a2', date: '2026-04-12', amount: 2000,
          type: 'expense', category: 'bills'
        }
      ],
      loans: [
        {
          id: 'loan-secret', name: 'Home loan private', principal: 500000,
          outstanding: 400000, annualRate: 8.5, monthsRemaining: 120,
          monthlyEmi: 5000, note: 'secret'
        }
      ],
      goals: [
        {
          id: 'goal-secret', name: 'Goa trip private', target: 200000,
          saved: 40000, targetDate: '2027-06-30', notes: 'secret'
        }
      ],
      holdings: [
        {
          id: 'holding-secret', name: 'Index fund private', type: 'equity',
          currentValue: 75000, invested: 60000, units: 100, note: 'secret'
        }
      ]
    };
  }

  function payloadB() {
    return {
      id: 'profile-secret-B',
      profileId: 'private-profile-id-B',
      name: 'Ravi secret',
      junkTop: true,
      accounts: [
        {
          id: 'acc-b1', name: 'Other bank secret', type: 'bank',
          balance: 100000, note: 'secret'
        },
        { id: 'acc-b2', type: 'wallet', balance: 5000, fileName: 'wallet.csv' }
      ],
      transactions: [
        {
          id: 'tx-b1', accountId: 'acc-b1', date: '2026-10-12', amount: 12000,
          type: 'expense', category: 'food', narration: 'totally different secret merchant'
        },
        {
          id: 'tx-b2', date: '2026-11-01', amount: 5000,
          type: 'income', category: 'bonus', note: 'secret bonus'
        },
        {
          id: 'tx-b3', date: '2026-09-01', amount: 7000,
          type: 'expense', category: 'shopping', description: 'secret purchase'
        }
      ],
      loans: [
        {
          id: 'loan-b-secret', name: 'different secret', principal: 999999,
          outstanding: 400000, rate: 8.5, months: 120, emi: 5000
        },
        {
          id: 'loan-b2', principal: 70000, outstanding: 60000,
          annualRate: 9, monthsRemaining: 60, monthlyEmi: 1200
        }
      ],
      goals: [
        {
          id: 'goal-b-secret', name: 'different secret', targetAmount: 200000,
          corpus: 40000, targetDate: '2027-06-15'
        },
        { id: 'goal-b2', target: 100000, saved: 10000, targetDate: '2028-01' }
      ],
      holdings: [
        {
          id: 'h-b-secret', name: 'different secret', type: 'equity',
          value: 75000, quantity: 100, invested: 60000, note: 'different secret'
        },
        {
          id: 'h-b2', type: 'debt', currentValue: 20000,
          invested: 18000, units: 20
        }
      ]
    };
  }

  check('API exposes exactly three frozen exports', function () {
    eq(JSON.stringify(Object.keys(M).sort()),
      JSON.stringify(['digestSafe', 'merge', 'normalisePayload']));
    ok(Object.isFrozen(M), 'API object must be frozen');
    ['normalisePayload', 'digestSafe', 'merge'].forEach(function (name) {
      eq(typeof M[name], 'function');
    });
    return '3 exports · 3 functions';
  });

  check('normalisePayload whitelists safe fields and drops all identity and text fields', function () {
    const input = payloadA();
    const before = JSON.stringify(input);
    const out = M.normalisePayload(input);
    eq(JSON.stringify(input), before);
    eq(keys(out), JSON.stringify(['accounts', 'goals', 'holdings', 'loans', 'transactions', 'warnings']));
    eq(keys(out.accounts[0]), JSON.stringify(['balance', 'type']));
    eq(keys(out.transactions[0]), JSON.stringify(['amount', 'category', 'date', 'type']));
    eq(keys(out.loans[0]),
      JSON.stringify(['annualRate', 'monthlyEmi', 'monthsRemaining', 'outstanding', 'principal']));
    eq(keys(out.goals[0]), JSON.stringify(['current', 'target', 'targetDate']));
    eq(keys(out.holdings[0]), JSON.stringify(['invested', 'type', 'units', 'value']));
    eq(out.accounts[0].type, 'bank');
    eq(out.accounts[0].balance, 100000);
    eq(out.transactions[0].category, 'salary');
    eq(out.goals[0].current, 40000);
    const dump = JSON.stringify(out);
    [
      'profile-secret-A', 'private-profile-id-A', 'Asha secret', 'arbitraryTop',
      'HDFC Salary', 'primary account secret', 'hdfc.pdf', 'ACME payroll secret',
      'narration', 'fileName', 'notes', 'description'
    ].forEach(function (term) {
      ok(dump.indexOf(term) === -1, 'normalised output leaked ' + term);
    });
    return '5 fixed-shape collections · no forbidden fields';
  });

  check('normalisePayload coerces money, bounds labels and accepts safe aliases', function () {
    const out = M.normalisePayload(payloadB());
    eq(out.loans[0].annualRate, 8.5);
    eq(out.loans[0].monthsRemaining, 120);
    eq(out.loans[0].monthlyEmi, 5000);
    eq(out.goals[0].target, 200000);
    eq(out.goals[0].current, 40000);
    eq(out.holdings[0].value, 75000);
    eq(out.holdings[0].units, 100);
    const coerced = M.normalisePayload({
      accounts: [
        { type: 'bank', balance: 'not money' },
        { type: 'WALLET-PLUS', balance: Infinity },
        { type: 'cash', balance: '₹-1,250.50' }
      ]
    });
    eq(coerced.accounts[0].balance, 0);
    eq(coerced.accounts[1].type, 'wallet-plus');
    eq(coerced.accounts[1].balance, 0);
    eq(coerced.accounts[2].balance, -1250.5);
    eq(M.normalisePayload({ accounts: [{ type: 'x'.repeat(200) }] }).accounts[0].type.length, 40);
    return 'finite money · lowercase labels ≤ 40 chars';
  });

  check('normalisePayload keeps valid ISO dates and months, rejects impossible dates', function () {
    const out = M.normalisePayload({
      transactions: [
        { date: '2026-11', amount: 1, type: 'expense', category: 'food' },
        { date: '2026-02-30', amount: 2, type: 'expense', category: 'food' },
        { date: '2026-1-05', amount: 3, type: 'expense', category: 'food' },
        { date: '2024-02-29', amount: 4, type: 'expense', category: 'food' }
      ],
      goals: [
        { targetDate: '2027-02', target: 1 },
        { targetDate: '2027-13-01', target: 2 }
      ]
    });
    eq(out.transactions.map(function (txn) { return txn.date; }).join('|'), '2026-11|||2024-02-29');
    eq(out.goals.map(function (goal) { return goal.targetDate; }).join('|'), '2027-02|');
    ok(out.warnings.length > 0, 'invalid dates must produce generic warnings');
    out.warnings.forEach(function (warning) {
      ok(/^Ignored \d+ /.test(warning), 'non-generic warning: ' + warning);
    });
    return 'YYYY-MM-DD · YYYY-MM · invalid → empty';
  });

  check('stamped full dates canonicalise; impossible stamped dates are rejected', function () {
    const out = M.normalisePayload({
      transactions: [
        { date: '2026-11-05T10:30:00Z', amount: 1, type: 'expense', category: 'food' },
        { date: '2026-11-05', amount: 2, type: 'expense', category: 'food' },
        { date: '2026-02-30T00:00:00Z', amount: 3, type: 'expense', category: 'food' }
      ],
      goals: [
        { targetDate: '2027-06-30T09:30:00', target: 1 },
        { targetDate: '2027-06-31T09:30:00', target: 2 }
      ]
    });
    eq(out.transactions.map(function (txn) { return txn.date; }).join('|'), '2026-11-05|2026-11-05|');
    eq(out.goals.map(function (goal) { return goal.targetDate; }).join('|'), '2027-06-30|');
    ok(out.warnings.length > 0, 'invalid stamped dates must produce generic warnings');
    out.warnings.forEach(function (warning) {
      ok(/^Ignored \d+ /.test(warning), 'non-generic warning: ' + warning);
    });
    return 'stamp → 2026-11-05 · impossible stamp ignored';
  });

  check('digestSafe is prefix+hex only, stable, order-stable and hides tuple text', function () {
    const tuple = ['2026-10-12', '99999.99', 'expense', 'SUPER_SECRET_MERCHANT', 0];
    const first = M.digestSafe('tx', tuple);
    const second = M.digestSafe('tx', ['2026-10-12', '99999.99', 'expense', 'SUPER_SECRET_MERCHANT', 0]);
    eq(first, second);
    ok(/^tx:[0-9a-f]{8}$/.test(first), 'unexpected digest shape: ' + first);
    ok(first.indexOf('SUPER_SECRET_MERCHANT') === -1, 'digest leaked tuple text');
    ok(first.indexOf('99999.99') === -1, 'digest leaked tuple text');
    ok(M.digestSafe('tx', ['2026-10-12', '99999.98', 'expense', 'SUPER_SECRET_MERCHANT', 0]) !== first,
      'different tuple must produce a different digest');
    eq(M.digestSafe('tx', { b: 2, a: 1 }), M.digestSafe('tx', { a: 1, b: 2 }));
    ok(/^tx:[0-9a-f]{8}$/.test(M.digestSafe('tx', null)), 'null tuple digest must still be safe');
    return 'tx:8-hex · no raw values';
  });

  check('merge dedupes safe tuples, keeps the first record and annotates sources', function () {
    const left = payloadA();
    const right = payloadB();
    const beforeLeft = JSON.stringify(left);
    const beforeRight = JSON.stringify(right);
    const merged = M.merge(left, right, OPTS);
    eq(JSON.stringify(left), beforeLeft);
    eq(JSON.stringify(right), beforeRight);
    eq(keys(merged),
      JSON.stringify(['accounts', 'duplicates', 'goals', 'holdings', 'loans', 'summary', 'transactions', 'warnings']));
    eq(JSON.stringify(merged.duplicates), JSON.stringify({
      accounts: 1, transactions: 1, loans: 1, goals: 1, holdings: 1, total: 5
    }));
    eq(merged.accounts.length, 4);
    eq(merged.transactions.length, 6);
    eq(merged.loans.length, 2);
    eq(merged.goals.length, 2);
    eq(merged.holdings.length, 2);
    eq(merged.accounts[0].source, 'both');
    eq(merged.accounts[0].balance, 100000);
    eq(merged.accounts.find(function (row) { return row.type === 'credit'; }).source, 'A');
    eq(merged.accounts.find(function (row) { return row.type === 'wallet'; }).source, 'B');
    eq(merged.transactions.find(function (row) { return row.category === 'food'; }).source, 'both');
    eq(merged.transactions.find(function (row) { return row.category === 'salary'; }).source, 'A');
    eq(merged.transactions.find(function (row) { return row.category === 'bonus'; }).source, 'B');
    eq(merged.loans[0].source, 'both');
    eq(merged.loans[0].principal, 500000);
    eq(merged.loans[1].source, 'B');
    eq(merged.goals[0].source, 'both');
    eq(merged.goals[0].targetDate, '2027-06-30');
    eq(merged.holdings[0].source, 'both');
    eq(merged.holdings[0].value, 75000);
    return '5 collisions · first record kept · A/B/both';
  });

  check('summary net worth, assets, liabilities and bank cash use merged safe records', function () {
    const merged = M.merge(payloadA(), payloadB(), OPTS);
    eq(keys(merged.summary), SUMMARY_KEYS);
    eq(merged.summary.accountCount, 4);
    eq(merged.summary.transactionCount, 6);
    eq(merged.summary.loanCount, 2);
    eq(merged.summary.goalCount, 2);
    eq(merged.summary.holdingCount, 2);
    eq(merged.summary.duplicateCount, 5);
    eq(merged.summary.assets, 250000);
    eq(merged.summary.liabilities, 485000);
    eq(merged.summary.netWorth, -235000);
    eq(merged.summary.bankCash, 105000);
    return 'assets 250000 · liabilities 485000 · bankCash 105000';
  });

  check('summary monthly cash flow uses the fixed now window and months option', function () {
    const six = M.merge(payloadA(), payloadB(), OPTS).summary;
    eq(six.monthlyIncome, 10833);
    eq(six.monthlyExpense, 3667);
    eq(six.netCashFlow, 7166);
    const one = M.merge(payloadA(), payloadB(), { now: NOW, months: 1 }).summary;
    eq(one.monthlyIncome, 65000);
    eq(one.monthlyExpense, 12000);
    eq(one.netCashFlow, 53000);
    return '6mo: 10833−3667 · 1mo: 65000−12000';
  });

  check('warnings are generic counts with no raw values from either profile', function () {
    const merged = M.merge(payloadA(), payloadB(), OPTS);
    const warnings = merged.warnings.concat(M.normalisePayload(payloadA()).warnings);
    ok(warnings.length > 0, 'expected at least one generic warning');
    warnings.forEach(function (warning) {
      ok(/^Ignored \d+ /.test(warning), 'non-generic warning: ' + warning);
    });
    ok(warnings.some(function (warning) {
      return /non-allow-listed field/.test(warning);
    }), 'expected a generic dropped-field warning');
    const dump = JSON.stringify(warnings);
    [
      'Asha', 'Ravi', 'ACME', 'hdfc.pdf', 'private-profile-id', 'secret',
      '100000', '400000'
    ].forEach(function (term) {
      ok(dump.indexOf(term) === -1, 'warning leaked ' + term);
    });
    return warnings.length + ' warnings · counts only';
  });

  check('malformed payloads and options are handled without throwing', function () {
    [null, undefined, [], 'nope', 7].forEach(function (value) {
      const out = M.normalisePayload(value);
      eq(out.accounts.length, 0);
      eq(out.transactions.length, 0);
      eq(out.loans.length, 0);
      eq(out.goals.length, 0);
      eq(out.holdings.length, 0);
      ok(Array.isArray(out.warnings), 'warnings must be an array');
    });
    [
      M.merge(null, null, { now: NOW }),
      M.merge([], 'nope', { now: NOW }),
      M.merge(7, undefined, null),
      M.merge({ accounts: 'bad', transactions: 42 }, { loans: {} }, { now: NOW })
    ].forEach(function (out) {
      eq(out.accounts.length, 0);
      eq(out.transactions.length, 0);
      eq(out.duplicates.total, 0);
      eq(out.summary.accountCount, 0);
      eq(out.summary.netWorth, 0);
      eq(out.summary.monthlyIncome, 0);
      eq(out.summary.monthlyExpense, 0);
      ok(Array.isArray(out.warnings), 'warnings must be an array');
    });
    ok(/^tx:[0-9a-f]{8}$/.test(M.digestSafe('tx', null)), 'null tuple must not throw');
    return 'null · arrays · strings · numbers · null options';
  });

  check('merge is deterministic, non-mutating and never reads the clock', function () {
    const left = payloadA();
    const right = payloadB();
    const beforeLeft = JSON.stringify(left);
    const beforeRight = JSON.stringify(right);
    const first = M.merge(left, right, OPTS);
    const second = M.merge(left, right, OPTS);
    eq(JSON.stringify(first), JSON.stringify(second));
    eq(JSON.stringify(left), beforeLeft);
    eq(JSON.stringify(right), beforeRight);
    // With no options.now the newest injected transaction date is the anchor,
    // so the same fixed data gives the same answer without a clock read.
    const fallback = M.merge(payloadA(), payloadB(), null);
    eq(fallback.summary.monthlyIncome, 10833);
    eq(fallback.summary.monthlyExpense, 3667);
    return 'repeatable · inputs unchanged · fixed fallback';
  });

  eq(results.length, 12);
  const passed = results.filter(function (row) { return row.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map(function (row) {
    return '<p><strong style="color:var(--' + (row.ok ? 'positive' : 'negative') + ')">' +
      (row.ok ? 'PASS' : 'FAIL') + '</strong> · ' + row.name + '<br><span class="dash-card-sub">' +
      row.detail + '</span></p>';
  }).join('');
})();
