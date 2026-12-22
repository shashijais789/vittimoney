// Pure tests for the month-in-review narrative. Fixed records and an injected
// day only.
(function () {
  'use strict';

  const results = [];
  const EXPECTED_CHECKS = 12;
  function check(name, fn) {
    try { results.push({ name, ok: true, detail: fn() || '' }); }
    catch (e) { results.push({ name, ok: false, detail: e.message }); }
  }
  function ok(c, m) { if (!c) throw new Error(m); return 'ok'; }
  function eq(a, b, label) {
    if (a !== b) throw new Error((label ? label + ': ' : '') + 'expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a));
    return String(a);
  }

  const N = window.VMProgressNarrative;
  const TODAY = '2026-12-22';
  function tx(type, amount, date, category) { return { type, amount, date, category: category || (type === 'income' ? 'salary' : 'food') }; }
  const NOV = [
    tx('income', 100000, '2026-11-01'),
    tx('expense', 30000, '2026-11-05', 'bills'),
    tx('expense', 12000, '2026-11-12', 'food'),
    tx('expense', 20000, '2026-11-20', 'shopping')
  ];
  const PRIOR = [
    tx('expense', 70000, '2026-10-05', 'bills'),
    tx('expense', 72000, '2026-09-05', 'bills'),
    tx('expense', 68000, '2026-08-05', 'bills')
  ];

  check('namespace is frozen', function () {
    ok(Object.isFrozen(N), 'frozen'); eq(typeof N.build, 'function'); return 'ok';
  });

  check('no records gives an honest empty state', function () {
    const r = N.build({ today: TODAY, transactions: [], history: [] });
    eq(r.state, 'empty'); eq(r.lines.length, 0); eq(r.monthLabel, 'November');
    return 'empty';
  });

  check('flow-only story from recorded transactions', function () {
    const r = N.build({ today: TODAY, transactions: NOV });
    eq(r.state, 'flow'); eq(r.income, 100000); eq(r.expense, 62000); eq(r.kept, 38000);
    eq(r.savingsRate, 38);
    eq(r.headline, 'In November you kept ₹38,000 of ₹1,00,000 income.');
    ok(r.lines[0] === 'Recorded: ₹1,00,000 in, ₹62,000 out — a 38% savings rate.', r.lines[0]);
    return r.headline;
  });

  check('top categories are the two largest', function () {
    const r = N.build({ today: TODAY, transactions: NOV });
    eq(r.top.map(function (t) { return t.key; }).join(','), 'bills,shopping');
    ok(r.lines.indexOf('Most went to Bills & utilities (₹30,000) and Shopping (₹20,000).') >= 0, 'top line');
    return 'bills, shopping';
  });

  check('net worth change splits into recorded flow and other change', function () {
    const r = N.build({ today: TODAY, transactions: NOV, history: [
      { month: '2026-10', value: 500000 }, { month: '2026-11', value: 542300 }
    ] });
    eq(r.state, 'full'); eq(r.netWorthChange, 42300); eq(r.other, 4300);
    eq(r.headline, 'Net worth rose ₹42,300 in November.');
    ok(r.lines.some(function (l) { return l.indexOf('other change +₹4,300') >= 0; }), 'other line');
    ok(!r.lines.join(' ').match(/return|growth|gain/i), 'never called returns');
    return '42,300 = 38,000 + 4,300';
  });

  check('a fall in net worth is stated plainly', function () {
    const r = N.build({ today: TODAY, transactions: [], history: [
      { month: '2026-10', value: 500000 }, { month: '2026-11', value: 490000 }
    ] });
    eq(r.headline, 'Net worth fell ₹10,000 in November.');
    eq(r.lines[0], 'No income or spending was recorded in November.');
    return 'fell';
  });

  check('a missing snapshot month falls back to the flow story', function () {
    const r = N.build({ today: TODAY, transactions: NOV, history: [{ month: '2026-11', value: 1 }] });
    eq(r.state, 'flow'); eq(r.netWorthChange, null);
    return 'flow';
  });

  check('spending versus the previous three-month average', function () {
    const r = N.build({ today: TODAY, transactions: NOV.concat(PRIOR) });
    eq(r.priorAverage, 70000); eq(r.vsAverage, -11);
    ok(r.lines.indexOf('Spending was 11% lower than your previous 3-month average (₹70,000).') >= 0, r.lines.join(' | '));
    return '-11%';
  });

  check('over-budget categories are listed and drive the next step', function () {
    const r = N.build({ today: TODAY, transactions: NOV, budgetLimits: { food: 10000, bills: 40000, shopping: 15000 } });
    eq(r.overBudget.map(function (o) { return o.key + ':' + o.over; }).join(','), 'shopping:5000,food:2000');
    eq(r.next.href, '#budgetSection');
    ok(r.lines.indexOf('Over budget: Shopping by ₹5,000, Food & dining by ₹2,000.') >= 0, 'line');
    return 'two over';
  });

  check('overspending points to where it went', function () {
    const r = N.build({ today: TODAY, transactions: [tx('income', 1000, '2026-11-01'), tx('expense', 5000, '2026-11-02')] });
    eq(r.headline, 'In November you spent ₹4,000 more than you recorded as income.');
    eq(r.next.href, '#spendingSection');
    return 'overspent';
  });

  check('January reviews December of the previous year', function () {
    const r = N.build({ today: '2027-01-03', transactions: [tx('expense', 100, '2026-12-31')] });
    eq(r.month, '2026-12'); eq(r.monthLabel, 'December'); eq(r.expense, 100);
    return 'year boundary';
  });

  check('hostile input never throws and inputs are not mutated', function () {
    const copy = JSON.stringify(NOV);
    N.build({ today: TODAY, transactions: NOV });
    eq(JSON.stringify(NOV), copy);
    [null, 1, {}, { today: 'bad' }, { today: TODAY, transactions: [null, 1, { type: 'expense', amount: 'x', date: '2026-11-01' }] }]
      .forEach(function (v) { N.build(v); });
    eq(N.build({ today: 'bad' }).state, 'invalid');
    return 'safe';
  });

  eq(new Set(results.map(function (r) { return r.name; })).size, results.length, 'duplicate names');
  eq(results.length, EXPECTED_CHECKS, 'registry changed');
  const passed = results.filter(function (r) { return r.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map(function (row) {
    return '<p><strong style="color:var(--' + (row.ok ? 'positive' : 'negative') + ')">' +
      (row.ok ? 'PASS' : 'FAIL') + '</strong> · ' + row.name + '<br><span class="dash-card-sub">' +
      String(row.detail).replace(/[<>&]/g, '') + '</span></p>';
  }).join('');
})();
