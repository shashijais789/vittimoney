// Pure net-worth trajectory tests. Fixed month and injected records only; no
// test reads the real clock, storage or network. Mirrors category-rules tests.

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

  const B = window.VMNetWorthTrajectory;
  const CUR = '2026-11';
  const ONE_MESSAGE = 'History starts this month; snapshots save going forward.';
  const TRACK_MESSAGE =
    'Snapshot months are saved; other months carry the last saved value, and this month is live.';
  const ZERO_CHANGE = { netWorth: 0, recordedCashFlow: 0, other: 0, hasRecordedFlow: false };

  function snap(month, value) { return { month, value }; }
  function acc(type, balance) { return { type, balance }; }
  function make(overrides) {
    return B.build(Object.assign({
      history: [], accounts: [], transactions: [], horizon: 6
    }, overrides || {}), CUR);
  }
  function pointMonths(result) {
    return result.points.map((point) => point.month).join(',');
  }
  function sortedKeys(value) {
    return JSON.stringify(Object.keys(value).sort());
  }

  check('API exposes build only and is frozen', function () {
    eq(sortedKeys(B), JSON.stringify(['build']));
    ok(Object.isFrozen(B), 'API object must be frozen');
    eq(typeof B.build, 'function');
    return '1 export · frozen';
  });

  check('6-month window ends at the fixed current month and counts 6 months', function () {
    const r = make({
      history: [snap('2026-01', 50000), snap('2026-06', 60000)],
      accounts: [acc('bank', 70000)],
      horizon: 6
    });
    eq(r.horizon, 6);
    eq(r.months.length, 6);
    eq(r.months[0], '2026-06');
    eq(r.months[5], CUR);
    eq(r.points.length, 6);
    eq(pointMonths(r), '2026-06,2026-07,2026-08,2026-09,2026-10,2026-11');
    return '2026-06 → 2026-11 · 6 points';
  });

  check('24-month window crosses the year boundary with 24 months', function () {
    const r = make({
      history: [snap('2024-01', 100), snap('2026-10', 200)],
      accounts: [acc('bank', 300)],
      horizon: 24
    });
    eq(r.horizon, 24);
    eq(r.months.length, 24);
    eq(r.months[0], '2024-12');
    eq(r.months[12], '2025-12');
    eq(r.months[23], CUR);
    eq(r.points.length, 24);
    return '2024-12 → 2026-11 · 24 points';
  });

  check('carried months are estimated while saved months are recorded', function () {
    const r = make({
      history: [
        snap('2026-01', 80000), snap('2026-06', 85000),
        snap('2026-08', 92000), snap('2026-11', 99000)
      ],
      accounts: [acc('bank', 120000), acc('credit', 20000)],
      horizon: 6
    });
    eq(r.points[0].value, 85000);
    eq(r.points[0].estimated, false);
    eq(r.points[0].recorded, true);
    eq(r.points[0].live, false);
    eq(r.points[1].value, 85000);
    eq(r.points[1].estimated, true);
    eq(r.points[1].recorded, false);
    eq(r.points[2].value, 92000);
    eq(r.points[2].estimated, false);
    eq(r.points[2].recorded, true);
    eq(r.points[5].value, 100000);
    eq(r.points[5].estimated, false);
    eq(r.points[5].live, true);
    eq(r.points[5].recorded, true);
    return 'saved · carried · live flags exact';
  });

  check('latest saved value before the window seeds the carry', function () {
    const r = make({
      history: [snap('2026-03', 111), snap('2026-05', 222), snap('2026-09', 333)],
      accounts: [acc('bank', 400)],
      horizon: 6
    });
    eq(r.points[0].value, 222);
    eq(r.points[0].estimated, true);
    eq(r.points[0].recorded, false);
    eq(r.points[2].value, 222);
    eq(r.points[3].value, 333);
    eq(r.points[3].estimated, false);
    eq(r.points[3].recorded, true);
    return '2026-05 value 222 carries into 2026-06';
  });

  check('duplicate months keep the first valid value', function () {
    const r = make({
      history: [
        { month: '2026-07', value: 'bad' },
        snap('2026-07', '100'),
        snap('2026-07', 999),
        snap('2026-09', 200)
      ],
      accounts: [acc('bank', 300)],
      horizon: 6
    });
    eq(pointMonths(r), '2026-07,2026-08,2026-09,2026-10,2026-11');
    eq(r.points[0].value, 100);
    eq(r.points[1].value, 100);
    eq(r.points[2].value, 200);
    eq(r.points[4].value, 300);
    return 'first valid 100 wins over later 999';
  });

  check('one snapshot returns only the live point and no flat line', function () {
    const r = make({
      history: [snap('2026-10', 500), { month: '2026-09', value: 'NaN' }, snap('bad', 1)],
      accounts: [acc('bank', 600)],
      horizon: 24
    });
    eq(r.state, 'one-snapshot');
    eq(r.partial, true);
    eq(r.horizon, 24);
    eq(JSON.stringify(r.months), JSON.stringify([CUR]));
    eq(r.points.length, 1);
    eq(r.points[0].month, CUR);
    eq(r.points[0].value, 600);
    eq(r.points[0].estimated, false);
    eq(r.points[0].live, true);
    eq(r.points[0].recorded, false);
    eq(r.start, r.points[0]);
    eq(r.end, r.points[0]);
    eq(JSON.stringify(r.change), JSON.stringify(ZERO_CHANGE));
    eq(r.message, ONE_MESSAGE);
    ok(pointMonths(r).indexOf('2024-12') === -1, 'flat line fabricated before the live point');
    return '1 live point · no carried months';
  });

  check('future-only snapshots stay partial with the requested horizon', function () {
    const r = make({
      history: [snap('2026-12', 500), snap('2027-01', 600)],
      accounts: [acc('bank', 700)],
      horizon: 24
    });
    eq(r.state, 'one-snapshot');
    eq(r.partial, true);
    eq(r.horizon, 24);
    eq(JSON.stringify(r.months), JSON.stringify([CUR]));
    eq(r.points.length, 1);
    eq(r.points[0].month, CUR);
    eq(r.points[0].value, 700);
    eq(r.points[0].estimated, false);
    eq(r.points[0].live, true);
    eq(r.points[0].recorded, false);
    eq(r.start, r.points[0]);
    eq(r.end, r.points[0]);
    eq(JSON.stringify(r.change), JSON.stringify(ZERO_CHANGE));
    eq(r.message, ONE_MESSAGE);
    ok(pointMonths(r).indexOf('2026-12') === -1, 'future snapshot leaked into points');
    return '2 future snapshots · 1 live point · 24M requested';
  });

  check('a saved current month is recorded but still shows the live value', function () {
    const r = make({
      history: [snap('2026-06', 100), snap('2026-11', 999)],
      accounts: [acc('bank', 250)],
      horizon: 6
    });
    const current = r.points[r.points.length - 1];
    eq(current.month, CUR);
    eq(current.value, 250);
    eq(current.live, true);
    eq(current.estimated, false);
    eq(current.recorded, true);
    return 'saved 999 overridden by live 250 · recorded stays true';
  });

  check('cash flow sums in-window income and expense with a recorded-flow flag', function () {
    const r = make({
      history: [snap('2026-06', 1000), snap('2026-09', 2000)],
      accounts: [acc('bank', 3000)],
      transactions: [
        { date: '2026-06-01', type: 'income', amount: '1000.50' },
        { date: '2026-06-30', type: 'expense', amount: 250.25 },
        { date: '2026-11-05', type: 'income', amount: 100 },
        { date: '2026-07-01', type: 'income', amount: 0 },
        { date: '2025-11-05', type: 'income', amount: 9999 },
        { date: '2026-07-02', type: 'transfer', amount: 500 },
        { date: 'bad', type: 'expense', amount: 10 },
        { date: '2026-07-03', type: 'expense', amount: Infinity }
      ],
      horizon: 6
    });
    eq(JSON.stringify(r.change), JSON.stringify({
      netWorth: 2000, recordedCashFlow: 850.25, other: 1149.75, hasRecordedFlow: true
    }));
    return '₹850.25 recorded flow · ₹1149.75 residual';
  });

  check('no valid transactions report zero recorded flow and no flag', function () {
    const r = make({
      history: [snap('2026-06', 1000), snap('2026-09', 2000)],
      accounts: [acc('bank', 3000)],
      transactions: [null, {}, { date: '2026-11-02', type: 'transfer', amount: 50 },
        { date: '2026-11-03', type: 'income', amount: 'oops' }],
      horizon: 6
    });
    eq(r.change.recordedCashFlow, 0);
    eq(r.change.hasRecordedFlow, false);
    eq(r.change.other, 2000);
    return 'no flow flag · residual equals net-worth change';
  });

  check('no saved value is invented before the first real snapshot', function () {
    const r = make({
      history: [snap('2026-08', 500), snap('2026-09', 600)],
      accounts: [acc('bank', 700)],
      horizon: 6
    });
    eq(pointMonths(r), '2026-08,2026-09,2026-10,2026-11');
    eq(r.points[0].value, 500);
    eq(r.points[0].estimated, false);
    eq(r.points[2].value, 600);
    eq(r.points[2].estimated, true);
    return 'no 2026-06 or 2026-07 point';
  });

  check('malformed history, account and transaction fields are ignored', function () {
    const r = B.build({
      history: [
        null, [], 'x', { month: '2026-1', value: 10 },
        { month: '2026-11', value: Infinity },
        { month: '2026-10', value: {} },
        { month: '2026-08', value: '900.25' },
        { month: '2026-08', value: 'bad' }
      ],
      accounts: [null, [], 'x', { type: 'bank', balance: 'oops' },
        { type: 'credit', balance: NaN }, { type: 'investment', balance: '100.50' }],
      transactions: [null, [], { date: '2026-11-01', type: 'income', amount: 'x' },
        { date: 'bad', type: 'expense', amount: 10 }],
      horizon: '24'
    }, CUR);
    eq(r.state, 'one-snapshot');
    eq(r.horizon, 24);
    eq(r.points.length, 1);
    eq(r.points[0].value, 100.5);
    const text = JSON.stringify(r);
    ok(text.indexOf('NaN') === -1 && text.indexOf('Infinity') === -1, 'non-finite leak');
    return '1 valid snapshot · 1 valid account · live 100.50';
  });

  check('null, array, string and missing inputs never throw', function () {
    const cases = [
      B.build(null, CUR), B.build([], CUR), B.build('nope', CUR), B.build({}, CUR),
      B.build({ history: null, accounts: null, transactions: null, horizon: null }, CUR)
    ];
    cases.forEach(function (r) {
      eq(r.state, 'one-snapshot');
      eq(r.points.length, 1);
      eq(r.points[0].value, 0);
    });
    eq(B.build({
      history: [snap('2026-06', 1), snap('2026-11', 2)], horizon: 'bad'
    }, CUR).horizon, 6);
    return '5 hostile inputs · invalid horizon → 6';
  });

  check('invalid explicit month returns an honest empty result', function () {
    [null, '', '2026-13', '2026-1'].forEach(function (month) {
      const r = B.build({}, month);
      eq(r.state, 'one-snapshot');
      eq(r.months.length, 0);
      eq(r.points.length, 0);
      eq(r.start, null);
      eq(r.end, null);
      eq(r.message, 'A valid YYYY-MM current month is required.');
    });
    return 'no clock fallback · no fabricated month';
  });

  check('negative and zero net worth stay finite and signed', function () {
    const negative = make({
      history: [snap('2026-06', -8000), snap('2026-11', -7000)],
      accounts: [acc('bank', 0), acc('credit', 5000), acc('loan', -1000)],
      horizon: 6
    });
    eq(negative.points[negative.points.length - 1].value, -6000);
    eq(negative.change.netWorth, 2000);
    const zero = make({
      history: [snap('2026-06', 5000), snap('2026-09', 0)],
      accounts: [acc('bank', 5000), acc('credit', 5000)],
      horizon: 6
    });
    eq(zero.points[zero.points.length - 1].value, 0);
    const text = JSON.stringify(negative) + JSON.stringify(zero);
    ok(text.indexOf('NaN') === -1 && text.indexOf('Infinity') === -1, 'non-finite leak');
    return 'live −6000 · live 0 · finite change';
  });

  check('money outputs are rounded to two decimals end to end', function () {
    const r = make({
      history: [snap('2026-06', 1.125), snap('2026-11', 2.344)],
      accounts: [acc('bank', 10.126)],
      transactions: [
        { date: '2026-11-01', type: 'income', amount: 1.234 },
        { date: '2026-11-02', type: 'expense', amount: 0.111 }
      ],
      horizon: 6
    });
    eq(r.points[0].value, 1.13);
    eq(r.points[r.points.length - 1].value, 10.13);
    eq(r.change.netWorth, 9);
    eq(r.change.recordedCashFlow, 1.12);
    eq(r.change.other, 7.88);
    return '1.13 → 10.13 · ₹1.12 flow · ₹7.88 residual';
  });

  check('build is clock-free and deterministic', function () {
    const clockKey = 'D' + 'a' + 't' + 'e';
    const original = window[clockKey];
    const input = {
      history: [snap('2026-06', 1), snap('2026-11', 2)],
      accounts: [acc('bank', 3)],
      transactions: [{ date: '2026-11-01', type: 'income', amount: 4 }],
      horizon: 6
    };
    try {
      window[clockKey] = function () { throw new Error('clock read'); };
      const first = B.build(input, CUR);
      const second = B.build(input, CUR);
      eq(JSON.stringify(first), JSON.stringify(second));
      ok(B.build.toString().indexOf(clockKey) === -1, 'clock token found in build source');
    } finally {
      window[clockKey] = original;
    }
    return 'same input → same output · clock stub never invoked';
  });

  check('inputs are never mutated', function () {
    const history = [snap('2026-09', 300), snap('2026-06', 100), snap('2026-06', 999)];
    const accounts = [acc('bank', 400), acc('credit', 50)];
    const transactions = [{ date: '2026-11-01', type: 'income', amount: 10 }];
    const input = { history, accounts, transactions, horizon: 6 };
    const before = JSON.stringify(input);
    B.build(input, CUR);
    eq(JSON.stringify(input), before);
    eq(history[1].month, '2026-06');
    return 'history · accounts · transactions unchanged';
  });

  check('output and point shapes are exact with ascending finite points', function () {
    const r = make({
      history: [snap('2026-06', 85000), snap('2026-08', 92000)],
      accounts: [acc('bank', 100000)],
      horizon: 6
    });
    eq(sortedKeys(r), JSON.stringify([
      'change', 'end', 'horizon', 'message', 'months', 'partial', 'points', 'start', 'state'
    ].sort()));
    eq(sortedKeys(r.change), JSON.stringify([
      'hasRecordedFlow', 'netWorth', 'other', 'recordedCashFlow'
    ].sort()));
    r.points.forEach(function (point) {
      eq(sortedKeys(point), JSON.stringify([
        'estimated', 'live', 'month', 'recorded', 'value'
      ].sort()));
      ok(Number.isFinite(point.value), 'non-finite point value');
    });
    for (let i = 1; i < r.points.length; i += 1) {
      ok(r.points[i].month > r.points[i - 1].month, 'points out of order');
    }
    return '9 result keys · 5 point keys · ascending finite values';
  });

  check('tracking message stays honest about the residual', function () {
    const r = make({
      history: [snap('2026-06', 1), snap('2026-11', 2)],
      accounts: [acc('bank', 3)],
      horizon: 6
    });
    eq(r.message, TRACK_MESSAGE);
    eq(r.change.other, r.change.netWorth - r.change.recordedCashFlow);
    ok(JSON.stringify(r).indexOf('market growth') === -1, 'growth claim leaked');
    return 'residual only · no growth claim';
  });

  eq(results.length, 21);
  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
