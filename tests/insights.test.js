// Regression tests for the pure spending-insights math. dashboard-insights.js
// only starts its UI when #insightChart exists, so it is safe on this page.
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

  const M = window.VMInsightMath;

  check('month helpers cover leap years and rollover', function () {
    ok(M.monthKey(new Date(2026, 10, 24)) === '2026-11', 'monthKey failed');
    ok(M.daysInMonth('2024-02') === 29, 'leap February wrong');
    ok(M.daysInMonth('2026-11') === 30, 'November wrong');
    ok(M.shiftMonth('2026-01', -1) === '2025-12', 'rollover wrong');
    return 'Feb 2024 → 29 days';
  });

  check('lastMonths returns six ascending months ending at the selected one', function () {
    const months = M.lastMonths(6, '2026-11');
    ok(months.length === 6, 'wrong length: ' + months.length);
    ok(months[0] === '2026-06' && months[5] === '2026-11', 'wrong range: ' + months.join(','));
    return months.join(' → ');
  });

  check('spendByCategory filters expenses and maps unknown categories', function () {
    const totals = M.spendByCategory([
      { type: 'expense', amount: 1000, date: '2026-11-01', category: 'food' },
      { type: 'expense', amount: 500, date: '2026-11-20', category: 'food' },
      { type: 'expense', amount: 700, date: '2026-11-21', category: 'transport' },
      { type: 'expense', amount: 250, date: '2026-11-22', category: 'custom' },
      { type: 'income', amount: 9000, date: '2026-11-02', category: 'salary' },
      { type: 'expense', amount: 300, date: '2026-10-31', category: 'food' },
      { type: 'expense', amount: -50, date: '2026-11-03', category: 'food' }
    ], '2026-11');
    ok(totals.food === 1500, 'food wrong: ' + totals.food);
    ok(totals.transport === 700, 'transport wrong: ' + totals.transport);
    ok(totals.other === 250, 'unknown category not mapped to other: ' + totals.other);
    ok(!totals.salary, 'income counted as spending');
    return 'food 1500 · transport 700 · other 250';
  });

  check('stamped expense dates count in their own calendar month', function () {
    const totals = M.spendByCategory([
      { type: 'expense', amount: 400, date: '2026-11-30T23:59:59+05:30', category: 'food' },
      { type: 'expense', amount: 600, date: '2026-11-01 00:30', category: 'food' },
      { type: 'expense', amount: 900, date: '2026-12-01T00:00:00Z', category: 'transport' }
    ], '2026-11');
    ok(totals.food === 1000, 'current-month stamped spend was lost: ' + totals.food);
    ok(!totals.transport, 'next-month stamped spend leaked into November: ' + totals.transport);
    return 'food 1000 · December stamp excluded';
  });

  check('categoriesFrom sorts by amount and computes percentages', function () {
    const rows = M.categoriesFrom({ food: 1200, transport: 600, shopping: 200 });
    ok(rows.length === 3, 'wrong row count');
    ok(rows[0].key === 'food' && rows[0].pct === 60, 'top row/percentage wrong');
    ok(rows[1].pct === 30 && rows[2].pct === 10, 'percentages wrong');
    ok(rows[0].label === 'Food & dining' && rows[0].color.indexOf('var(') === 0, 'label/colour wrong');
    return '60% / 30% / 10%';
  });

  check('dailyAverage uses elapsed days for the current month only', function () {
    const current = M.dailyAverage(2400, '2026-11', new Date(2026, 10, 24));
    const past = M.dailyAverage(3100, '2026-10', new Date(2026, 10, 24));
    ok(Math.abs(current - 100) < 0.001, 'current-month average wrong: ' + current);
    ok(Math.abs(past - 100) < 0.001, 'past-month average wrong: ' + past);
    return '₹100/day in both cases';
  });

  check('changePct handles growth, decline and no baseline', function () {
    ok(M.changePct(2000, 1000) === 100, 'growth wrong');
    ok(M.changePct(500, 1000) === -50, 'decline wrong');
    ok(M.changePct(500, 0) === null, 'zero baseline should be null');
    return '+100% / −50% / null';
  });

  check('describe combines total, top category, change and six-month trend', function () {
    const txns = [
      { type: 'expense', amount: 500, date: '2026-10-02', category: 'food' },
      { type: 'expense', amount: 500, date: '2026-10-04', category: 'transport' },
      { type: 'expense', amount: 1200, date: '2026-11-02', category: 'food' },
      { type: 'expense', amount: 600, date: '2026-11-05', category: 'transport' },
      { type: 'expense', amount: 200, date: '2026-11-08', category: 'shopping' },
      { type: 'income', amount: 50000, date: '2026-11-01', category: 'salary' }
    ];
    const info = M.describe(txns, '2026-11', 6, new Date(2026, 10, 24));
    ok(info.total === 2000, 'total wrong: ' + info.total);
    ok(info.topCategory.key === 'food', 'top category wrong');
    ok(info.changePct === 100, 'change wrong: ' + info.changePct);
    ok(info.trend.length === 6, 'trend length wrong');
    ok(info.trend[5].month === '2026-11' && info.trend[5].amount === 2000, 'last trend point wrong');
    ok(info.trend[4].month === '2026-10' && info.trend[4].amount === 1000, 'prior trend point wrong');
    return '₹2,000 · food 60% · +100% · 6 points';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
