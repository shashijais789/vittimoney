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

  check('monthlyBaseline reads saved monthly income and derives savings', function () {
    const monthly = M.monthlyBaseline({
      inputs: { income: 80000, expenses: 50000, incomePeriod: 'monthly' }
    });
    eq(monthly.income, 80000);
    eq(monthly.expenses, 50000);
    eq(monthly.saved, 30000);
    // Annual onboarding already normalises to a monthly snapshot; the saved
    // period is prefill metadata and must not divide the figure again.
    const annual = M.monthlyBaseline({
      inputs: { income: 100000, grossIncome: 1200000, expenses: 50000, incomePeriod: 'annual' }
    });
    eq(annual.income, 100000);
    return eq(annual.saved, 50000);
  });

  check('annual onboarding snapshot is not divided twice in the overview', function () {
    const saved = {
      inputs: { income: 10000, grossIncome: 120000, expenses: 4000, incomePeriod: 'annual' }
    };
    const baseline = M.monthlyBaseline(saved);
    eq(baseline.income, 10000);
    eq(baseline.saved, 6000);
    const summary = M.summarize({ baseline: saved }, now);
    eq(summary.income, 10000);
    eq(summary.expense, 4000);
    return eq(summary.saved, 6000);
  });

  check('baseline covers an empty month without double counting real transactions', function () {
    const baseline = { inputs: { income: 100000, expenses: 60000, incomePeriod: 'monthly' } };
    const fallback = M.summarize({ baseline }, now);
    eq(fallback.usedBaseline, true);
    eq(fallback.income, 100000);
    eq(fallback.expense, 60000);
    eq(fallback.saved, 40000);

    const annual = M.summarize({
      baseline: { inputs: { income: 100000, expenses: 50000, incomePeriod: 'annual' } }
    }, now);
    eq(annual.saved, 50000);

    const tracked = M.summarize({
      baseline,
      transactions: [
        { date: '2026-11-01', type: 'income', amount: 70000 },
        { date: '2026-11-02', type: 'expense', amount: 20000 }
      ]
    }, now);
    eq(tracked.usedBaseline, false);
    eq(tracked.income, 70000);
    eq(tracked.expense, 20000);
    return eq(tracked.saved, 50000);
  });

  check('netWorthSeries carries known months forward but not the live value', function () {
    const series = M.netWorthSeries([
      { month: '2026-09', value: 100000 },
      { month: '2026-10', value: 90000 }
    ], [{ type: 'bank', balance: 120000 }], 3, now);
    eq(series.map((p) => p.month).join(','), '2026-09,2026-10,2026-11');
    eq(series.map((p) => p.value).join(','), '100000,90000,120000');
    eq(series.partial, false);

    const carried = M.netWorthSeries([
      { month: '2026-09', value: 100000 },
      { month: '2026-11', value: 95000 }
    ], [{ type: 'bank', balance: 120000 }], 3, now);
    eq(carried.map((p) => p.value).join(','), '100000,100000,120000');
    return eq(carried[1].estimated, true);
  });

  check('a single current value never becomes a six-month flat line', function () {
    const series = M.netWorthSeries(
      [{ month: '2026-11', value: 50000 }],
      [{ type: 'bank', balance: 100000 }],
      6,
      now
    );
    eq(series.length, 1);
    eq(series[0].month, '2026-11');
    eq(series[0].value, 100000);
    eq(series.partial, true);
    eq(series.estimated, true);
    eq(M.netWorthSeries([], [], 6, now).length, 1);
    const paths = M.sparkPath(series);
    if (paths.area !== '') throw new Error('Expected no filled area for a single point');
    if ((paths.line.match(/L/g) || []).length !== 1) throw new Error('Expected one point, got ' + paths.line);
    return paths.line;
  });

  check('netWorthRecord only writes changed months and keeps their id', function () {
    const worth = { assets: 120000, liabilities: 20000, value: 100000 };
    eq(M.netWorthRecord([{ month: '2026-11', assets: 120000, liabilities: 20000, value: 100000 }], worth, now), null);
    const record = M.netWorthRecord([{ month: '2026-11', id: 'abc', value: 99000 }], worth, now);
    eq(record.id, 'abc');
    eq(record.month, '2026-11');
    eq(record.value, 100000);
    return eq(record.assets, 120000);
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
    // 2026-12-22 review (B1): net worth = accounts 1,80,000 + holdings
    // 1,25,000 − loan 1,00,000. Accounts-only was the headline bug.
    eq(info.netWorth.value, 205000);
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

  check('sparkPath accepts saved net-worth values', function () {
    const paths = M.sparkPath([{ value: 100 }, { value: 300 }]);
    if (!paths.line.startsWith('M0.0,62.7 L320.0,12.0')) {
      throw new Error('Expected value-based path, got ' + paths.line);
    }
    return paths.line;
  });

  check('summarize needs two real snapshots before showing a net-worth delta', function () {
    const one = M.summarize({
      accounts: [{ type: 'bank', balance: 120000 }],
      netWorthHistory: [{ month: '2026-10', value: 100000 }]
    }, now);
    eq(one.netWorthDelta, null);
    eq(one.hasHistoryBaseline, false);
    eq(one.trend.length, 1);
    eq(one.trend.partial, true);

    const two = M.summarize({
      accounts: [{ type: 'bank', balance: 120000 }],
      netWorthHistory: [
        { month: '2026-09', value: 90000 },
        { month: '2026-10', value: 100000 }
      ]
    }, now);
    eq(two.trend[two.trend.length - 2].value, 100000);
    eq(two.hasHistoryBaseline, true);
    return eq(two.netWorthDelta, 20);
  });

  check('fullNetWorth adds investments and subtracts loans and cards', function () {
    const w = M.fullNetWorth(
      [{ type: 'bank', balance: 245000 }, { type: 'cash', balance: 4000 }, { type: 'credit', balance: -18000 }],
      [{ invested: 300000, currentValue: 362000 }, { invested: 520000, currentValue: 0 }],
      [{ principal: 4200000 }, { principal: 0 }]
    );
    eq(w.cash, 249000);
    eq(w.investments, 882000);
    eq(w.cards, 18000);
    eq(w.loans, 4200000);
    eq(w.basis, 'all');
    return eq(w.value, 249000 + 882000 - 18000 - 4200000);
  });

  check('summarize headline net worth includes holdings and loans', function () {
    const info = M.summarize({
      accounts: [{ type: 'bank', balance: 100000 }],
      holdings: [{ invested: 50000, currentValue: 60000 }],
      loans: [{ principal: 30000, monthlyEmi: 1000 }]
    }, now);
    return eq(info.netWorth.value, 130000);
  });

  check('comparableHistory drops accounts-only months once holdings or loans exist', function () {
    const history = [{ month: '2026-09', value: 1 }, { month: '2026-10', value: 2, basis: 'all' }];
    eq(M.comparableHistory(history, [], []).length, 2);
    eq(M.comparableHistory(history, [{ currentValue: 10 }], []).length, 1);
    return eq(M.comparableHistory(history, [], [{ principal: 5 }])[0].month, '2026-10');
  });

  check('fireCorpus counts recorded investments, keeping a larger typed corpus', function () {
    eq(M.fireCorpus({ corpus: 0 }, [{ currentValue: 882000 }]), 882000);
    eq(M.fireCorpus({ corpus: 1000000 }, [{ currentValue: 882000 }]), 1000000);
    return eq(M.fireCorpus(null, []), 0);
  });

  check('netWorthRecord rewrites a same-value month saved without the full basis', function () {
    const worth = { assets: 10, liabilities: 0, value: 10, basis: 'all' };
    const rec = M.netWorthRecord([{ month: '2026-11', id: 'x', assets: 10, liabilities: 0, value: 10 }], worth, now);
    eq(rec.basis, 'all');
    return eq(M.netWorthRecord([{ month: '2026-11', assets: 10, liabilities: 0, value: 10, basis: 'all' }], worth, now), null);
  });

  check('empty data produces no fabricated history', function () {
    const paths = M.sparkPath([]);
    if (paths.line !== '' || paths.area !== '') throw new Error('Expected empty paths');
    const info = M.summarize({}, now);
    eq(info.netWorth.value, 0);
    eq(info.trend.length, 1);
    return eq(info.netWorthDelta, null);
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
