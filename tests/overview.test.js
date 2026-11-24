(function () {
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
  function near(actual, expected, tolerance) {
    const t = tolerance == null ? 1 : tolerance;
    if (Math.abs(actual - expected) > t) throw new Error('Expected ~' + expected + ', got ' + actual);
    return actual + ' ~ ' + expected;
  }

  const M = window.VMOverviewMath;
  const now = new Date(2026, 10, 15);

  check('module is exposed', function () {
    if (!M) throw new Error('VMOverviewMath missing');
    return 'loaded';
  });

  check('monthKey pads single digits', function () {
    return eq(M.monthKey(new Date(2026, 0, 5)), '2026-01');
  });

  check('shiftMonth crosses year boundary', function () {
    return eq(M.shiftMonth('2026-01', -1), '2025-12');
  });

  check('lastMonths returns ascending months', function () {
    eq(M.lastMonths(3, '2026-03').join(','), '2026-01,2026-02,2026-03');
    return eq(M.lastMonths(0, '2026-03').length, 0);
  });

  check('netWorth separates credit and loan liabilities', function () {
    const r = M.netWorth([
      { type: 'bank', balance: 100000 },
      { type: 'investment', balance: 50000 },
      { type: 'credit', balance: -12000 },
      { type: 'loan', balance: 8000 },
      { type: 'cash', balance: 2000 }
    ]);
    eq(r.assets, 152000);
    eq(r.liabilities, 20000);
    return eq(r.value, 132000);
  });

  check('flowByMonth ignores unrelated months and combines types', function () {
    const flows = M.flowByMonth([
      { date: '2026-10-01', type: 'income', amount: 100000 },
      { date: '2026-10-05', type: 'expense', amount: 30000 },
      { date: '2026-11-01', type: 'income', amount: 120000 },
      { date: '2026-11-09', type: 'expense', amount: 45000 },
      { date: '2025-01-01', type: 'income', amount: 999999 }
    ], 2, now);
    eq(flows.length, 2);
    eq(flows[0].month, '2026-10');
    eq(flows[0].net, 70000);
    eq(flows[1].month, '2026-11');
    return eq(flows[1].net, 75000);
  });

  check('pctChange handles zero baseline', function () {
    eq(M.pctChange(100, 0), null);
    return eq(M.pctChange(110, 100), 10);
  });

  check('loanEmi prefers stored value and computes zero-rate fallback', function () {
    eq(M.loanEmi({ monthlyEmi: 12345, principal: 999, annualRate: 8, monthsRemaining: 12 }), 12345);
    return near(M.loanEmi({ principal: 120000, annualRate: 0, monthsRemaining: 12 }), 10000, 0.01);
  });

  check('summarize combines accounts, flows, holdings and loans', function () {
    const info = M.summarize({
      accounts: [{ type: 'bank', balance: 200000 }, { type: 'credit', balance: -20000 }],
      transactions: [
        { date: '2026-11-01', type: 'income', amount: 150000 },
        { date: '2026-11-03', type: 'expense', amount: 40000 },
        { date: '2026-10-01', type: 'income', amount: 150000 },
        { date: '2026-10-03', type: 'expense', amount: 50000 }
      ],
      holdings: [{ invested: 100000, currentValue: 125000 }],
      loans: [{ principal: 100000, annualRate: 0, monthsRemaining: 10 }]
    }, now);
    eq(info.netWorth.value, 180000);
    eq(info.saved, 110000);
    eq(info.emiCount, 1);
    near(info.emi, 10000, 0.01);
    eq(info.invested, 125000);
    eq(info.cost, 100000);
    eq(info.portfolioReturn, 25);
    return eq(info.savingsDelta, 10);
  });

  check('sparkPath returns closed area for six months', function () {
    const flows = M.flowByMonth([
      { date: '2026-11-01', type: 'income', amount: 100 },
      { date: '2026-11-02', type: 'expense', amount: 40 }
    ], 6, now);
    const paths = M.sparkPath(flows);
    if (!/^M[\d., ]+ L/.test(paths.line)) throw new Error('Invalid line path: ' + paths.line);
    return near(paths.area.length, paths.line.length + ' L320,96 L0,96 Z'.length, 0);
  });

  check('empty data still produces a flat line', function () {
    const paths = M.sparkPath([]);
    if (paths.line !== '' || paths.area !== '') throw new Error('Expected empty paths');
    return eq(M.summarize({}, now).netWorth.value, 0);
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
