// Regression tests for the pure budget math. dashboard-budget.js only starts
// its UI when #budgetList exists, so loading it here is safe on this test page.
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
  function ok(condition, message) {
    if (!condition) throw new Error(message);
    return 'ok';
  }

  const M = window.VMBudgetMath;

  check('month keys and year rollover', function () {
    ok(M.monthKey(new Date(2026, 10, 24)) === '2026-11', 'monthKey failed');
    ok(M.shiftMonth('2026-01', -1) === '2025-12', 'previous-year rollover failed');
    ok(M.shiftMonth('2025-12', 1) === '2026-01', 'next-year rollover failed');
    ok(M.shiftMonth('2026-11', 0) === '2026-11', 'zero shift failed');
    return '2025-12 ↔ 2026-01';
  });

  check('month bounds cover the full month', function () {
    const feb = M.monthBounds('2024-02');
    ok(feb.from === '2024-02-01' && feb.to === '2024-02-29', 'leap-year February wrong: ' + JSON.stringify(feb));
    const nov = M.monthBounds('2026-11');
    ok(nov.from === '2026-11-01' && nov.to === '2026-11-30', 'November bounds wrong');
    return 'Feb 2024 → 29 days';
  });

  check('spend aggregates expenses only within the month', function () {
    const spend = M.categorySpend([
      { type: 'expense', amount: 1000, date: '2026-11-01', category: 'food' },
      { type: 'expense', amount: 500, date: '2026-11-20', category: 'food' },
      { type: 'expense', amount: 700, date: '2026-11-21', category: 'transport' },
      { type: 'income', amount: 9000, date: '2026-11-02', category: 'salary' },
      { type: 'expense', amount: 300, date: '2026-10-31', category: 'food' },
      { type: 'expense', amount: -50, date: '2026-11-03', category: 'food' }
    ], '2026-11');
    ok(spend.food === 1500, 'food total wrong: ' + spend.food);
    ok(spend.transport === 700, 'transport total wrong: ' + spend.transport);
    ok(!spend.salary, 'income was counted as spending');
    return 'food 1500 · transport 700';
  });

  check('stamped expense dates count toward category actuals', function () {
    const spend = M.categorySpend([
      { type: 'expense', amount: 750, date: '2026-11-15T09:30:00', category: 'food' },
      { type: 'expense', amount: 250, date: '2026-11-01 23:45', category: 'food' },
      { type: 'expense', amount: 500, date: '2026-11-30T23:30:00-05:30', category: 'food' },
      { type: 'expense', amount: 999, date: '2026-02-30T00:00:00Z', category: 'bills' }
    ], '2026-11');
    ok(spend.food === 1500, 'stamped food actual wrong: ' + spend.food);
    ok(!spend.bills, 'impossible stamped date counted as spend: ' + spend.bills);
    return 'food 1500 · impossible stamp ignored';
  });

  check('summary flags over-budget and warns near the limit', function () {
    const summary = M.budgetSummary(
      { limits: { food: 1000, transport: 1000, bills: 1000 } },
      { food: 1200, transport: 850, bills: 500 }
    );
    const food = summary.rows.find((r) => r.key === 'food');
    const transport = summary.rows.find((r) => r.key === 'transport');
    const bills = summary.rows.find((r) => r.key === 'bills');
    ok(food.state === 'over' && food.pct === 120, 'food should be 120% over');
    ok(transport.state === 'warn' && transport.pct === 85, 'transport should warn at 85%');
    ok(bills.state === 'ok' && bills.remaining === 500, 'bills should have 500 left');
    ok(summary.overCount === 1, 'overCount should be 1');
    ok(summary.totalLimit === 3000 && summary.totalActual === 2550, 'totals wrong');
    ok(summary.totalRemaining === 450, 'remaining wrong: ' + summary.totalRemaining);
    return '1 over · ₹450 remaining';
  });

  check('uncapped spending is shown without a fake limit', function () {
    const summary = M.budgetSummary(null, { shopping: 750 });
    const row = summary.rows.find((r) => r.key === 'shopping');
    ok(!!row, 'shopping row missing');
    ok(row.state === 'none' && row.limit === 0 && row.actual === 750, 'uncapped row wrong');
    ok(summary.totalLimit === 0 && summary.totalActual === 750, 'totals wrong');
    ok(summary.totalRemaining === -750, 'remaining should be negative');
    return 'no limit · ₹750 uncapped';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
