// Pure debt-planner tests. Fixed inputs only; no test reads the real clock.
(function () {
  'use strict';

  const results = [];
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

  const P = window.VMDebtPlanner;
  const F = window.VMFinance;
  const STANDARD = [
    { id: 'card', name: 'Card', principal: 20000, annualRate: 10, monthsRemaining: 10 },
    { id: 'bike', name: 'Bike', principal: 40000, annualRate: 10, monthsRemaining: 10 },
    { id: 'personal', name: 'Personal', principal: 150000, annualRate: 10, monthsRemaining: 13 }
  ];

  check('aliases, derived EMI and skipped invalid loans', function () {
    const normalized = P.normalizeLoans([
      { amount: 50000, rate: 12, months: 10, emi: 0 },
      { outstanding: 8000, interestRate: 9, tenureMonths: 6, monthlyEmi: 1400, name: 'Bike', id: 'b' },
      { name: 'Bad principal', principal: 0, monthsRemaining: 6 },
      { name: 'Bad months', principal: 1000, monthsRemaining: 0 }
    ]);
    ok(normalized.length === 2, 'expected two valid loans: ' + normalized.length);
    ok(normalized[0].id === 'loan-0' && normalized[0].name === 'Loan', 'id/name defaults wrong');
    ok(normalized[0].emi === F.emi({ principal: 50000, annualRate: 12, months: 10 }).monthlyEmi, 'derived EMI wrong');
    ok(normalized[0].monthlyRate === 12 / 100 / 12, 'monthly rate wrong');
    ok(normalized[1].emi === 1400 && normalized[1].monthsRemaining === 6, 'aliases not applied');
    ok(normalized.warnings.length === 2 && normalized.warnings.some((w) => w.indexOf('Bad months') > -1), 'skip warnings missing');
    const compared = P.compare([{ name: 'Bad', principal: -1, monthsRemaining: 6 }], {});
    ok(compared.loans.length === 0 && compared.warnings.length === 1, 'compare did not surface the skip');
    return '2 aliases · derived EMI · 2 skips';
  });

  check('single loan baseline matches the shared EMI math', function () {
    const expected = F.emi({ principal: 20000, annualRate: 10, months: 10 });
    const result = P.compare([{ id: 'x', name: 'X', principal: 20000, annualRate: 10, monthsRemaining: 10 }], {
      startMonth: '2026-01'
    });
    ok(result.loans[0].emi === expected.monthlyEmi, 'EMI mismatch: ' + result.loans[0].emi);
    ok(result.baseline.months === 10, 'months mismatch: ' + result.baseline.months);
    ok(result.baseline.totalInterest === expected.totalInterest, 'interest mismatch: ' + result.baseline.totalInterest);
    ok(result.baseline.totalPaid === 20000 + expected.totalInterest, 'total paid mismatch: ' + result.baseline.totalPaid);
    ok(result.baseline.interestSaved === 0 && result.baseline.monthsSaved === 0, 'baseline savings must be zero');
    return '10 months · ₹' + expected.totalInterest + ' interest';
  });

  check('avalanche order is highest rate first, snowball smallest balance first', function () {
    const loans = [
      { id: 'card', name: 'Card', principal: 150000, annualRate: 14, monthsRemaining: 24 },
      { id: 'bike', name: 'Bike', principal: 20000, annualRate: 9, monthsRemaining: 18 },
      { id: 'personal', name: 'Personal', principal: 60000, annualRate: 6, monthsRemaining: 36 }
    ];
    const result = P.compare(loans, { extraMonthly: 1000 });
    ok(result.baseline.order.join(',') === 'card,bike,personal', 'baseline order wrong');
    ok(result.avalanche.order.join(',') === 'card,bike,personal', 'avalanche order wrong: ' + result.avalanche.order);
    ok(result.snowball.order.join(',') === 'bike,personal,card', 'snowball order wrong: ' + result.snowball.order);
    const tied = P.compare([
      { id: 'b', name: 'B', principal: 10000, annualRate: 8, monthsRemaining: 12 },
      { id: 'a', name: 'A', principal: 10000, annualRate: 8, monthsRemaining: 12 }
    ], {});
    ok(tied.avalanche.order.join(',') === 'a,b' && tied.snowball.order.join(',') === 'a,b', 'tie-break must use id');
    return 'rate desc · balance asc · id tie-break';
  });

  check('extra payment cuts months and interest under both strategies', function () {
    const plain = P.compare(STANDARD, { startMonth: '2026-01' });
    const boosted = P.compare(STANDARD, { extraMonthly: 5000, startMonth: '2026-01' });
    ['avalanche', 'snowball'].forEach(function (strategy) {
      ok(boosted[strategy].months < plain.baseline.months, strategy + ' did not shorten the plan');
      ok(boosted[strategy].totalInterest < plain.baseline.totalInterest, strategy + ' did not cut interest');
      ok(boosted[strategy].interestSaved > 0 && boosted[strategy].monthsSaved > 0, strategy + ' savings not positive');
    });
    ok(boosted.best.strategy === 'avalanche' || boosted.best.strategy === 'snowball', 'best strategy missing');
    ok(boosted.best.interestSaved > 0 && boosted.best.monthsSaved > 0, 'best savings wrong');
    return '₹5,000/month: ' + plain.baseline.months + '→' + boosted.avalanche.months + ' months';
  });

  check('zero-interest loan clears and labels cross the year boundary', function () {
    const result = P.compare([{ id: 'z', name: 'Zero', principal: 12000, annualRate: 0, monthsRemaining: 3 }], {
      startMonth: '2026-11'
    });
    ok(result.baseline.months === 3 && result.baseline.totalInterest === 0, 'zero-interest plan wrong');
    ok(result.baseline.payoffMonth === '2027-01', 'payoffMonth wrong: ' + result.baseline.payoffMonth);
    ok(result.baseline.schedule.map((row) => row.monthLabel).join(',') === '2026-11,2026-12,2027-01', 'month labels wrong');
    ok(result.avalanche.payoffMonth === '2027-01' && result.snowball.payoffMonth === '2027-01', 'strategy payoffMonth wrong');
    const closing = result.baseline.schedule[result.baseline.schedule.length - 1].balances;
    ok(Object.keys(closing).every((id) => closing[id] === 0), 'final balance not zero');
    return 'Nov 2026 → Jan 2027 · ₹0 interest';
  });

  check('payoffMonth is null without a start month and no loans have no best plan', function () {
    const single = P.compare([{ id: 'z', name: 'Zero', principal: 12000, annualRate: 0, monthsRemaining: 3 }], {});
    ok(single.baseline.payoffMonth === null, 'payoffMonth must be null without startMonth');
    ok(single.baseline.schedule[0].monthLabel === '1', 'schedule month label should stay an index');
    const empty = P.compare([], { startMonth: '2026-01' });
    ok(empty.best.strategy === null && empty.best.interestSaved === 0, 'empty plan must not recommend a strategy');
    ok(empty.avalanche.months === 0 && empty.warnings.length === 0, 'empty plan shape wrong');
    return 'no invented dates · no phantom recommendation';
  });

  check('underpaying EMI is infeasible, warned and stops at maxMonths', function () {
    const result = P.compare([{
      id: 'u', name: 'Under', principal: 100000, annualRate: 24, monthsRemaining: 12, monthlyEmi: 1000
    }], { maxMonths: 12, startMonth: '2026-01' });
    ok(result.baseline.feasible === false, 'underpaying loan marked feasible');
    ok(result.baseline.months === 12 && result.baseline.schedule.length === 12, 'did not stop at maxMonths');
    ok(result.baseline.payoffMonth === null, 'infeasible plan must not invent a payoff month');
    ok(result.avalanche.feasible === false && result.snowball.feasible === false, 'strategies marked feasible');
    ok(result.warnings.some((w) => w.indexOf('Under') > -1), 'warning does not name the loan');
    ok(result.best.strategy === null && result.best.interestSaved === 0 && result.best.monthsSaved === 0, 'best must be empty');
    return '12 rows · infeasible · warning names the loan';
  });

  check('no savings means no recommendation, and an unfinished baseline is never compared', function () {
    const single = P.compare([{
      id: 'home', name: 'Home', principal: 200000, annualRate: 8, monthsRemaining: 120
    }], { startMonth: '2026-01' });
    ok(single.best.strategy === null, 'identical plans must not be called recommended');
    ok(single.avalanche.interestSaved === 0 && single.avalanche.monthsSaved === 0, 'invented savings on a single loan');

    const rescued = P.compare([{
      id: 'u', name: 'Under', principal: 100000, annualRate: 24, monthsRemaining: 12, monthlyEmi: 1000
    }], { extraMonthly: 5000, maxMonths: 24, startMonth: '2026-01' });
    ok(rescued.baseline.feasible === false && rescued.avalanche.feasible === true, 'feasibility flags wrong');
    ok(rescued.avalanche.payoffMonth === '2027-09', 'feasible payoff month wrong: ' + rescued.avalanche.payoffMonth);
    ok(rescued.avalanche.interestSaved === 0 && rescued.avalanche.monthsSaved === 0,
      'compared savings against a baseline that never clears');
    ok(rescued.best.strategy === null, 'best must stay empty when savings are not comparable');
    return 'no phantom recommendation · no cross-cutoff savings';
  });

  check('output is deterministic, exactly shaped and fully paid when feasible', function () {
    const first = P.compare(STANDARD, { extraMonthly: 3000, startMonth: '2026-01' });
    const second = P.compare(STANDARD, { extraMonthly: 3000, startMonth: '2026-01' });
    ok(JSON.stringify(first) === JSON.stringify(second), 'identical inputs differed');
    ok(JSON.stringify(Object.keys(first).sort()) === JSON.stringify([
      'avalanche', 'baseline', 'best', 'loans', 'snowball', 'warnings'
    ]), 'unexpected top-level keys');
    ok(JSON.stringify(Object.keys(first.baseline)) === JSON.stringify([
      'strategy', 'extraMonthly', 'order', 'months', 'payoffMonth', 'totalInterest', 'totalPaid',
      'interestSaved', 'monthsSaved', 'feasible', 'schedule'
    ]), 'unexpected scenario keys');
    ['baseline', 'avalanche', 'snowball'].forEach(function (strategy) {
      const rows = first[strategy].schedule;
      const closing = rows[rows.length - 1].balances;
      ok(Object.keys(closing).length === first.loans.length, strategy + ' balances missing loans');
      ok(Object.keys(closing).every((id) => closing[id] === 0), strategy + ' final balances not zero');
    });
    return 'deep-equal runs · exact shape · zero closing balances';
  });

  check('no merchant, account or profile text leaks into the result', function () {
    const result = P.compare([
      {
        id: 'card', name: 'Card', principal: 20000, annualRate: 10, monthsRemaining: 10,
        note: 'secret merchant note', merchantRef: 'XYZ-123', accountName: 'Ramesh savings'
      },
      { id: 'bad', name: 'Bad', principal: 0, monthsRemaining: 6, note: 'secret vendor note' }
    ], { extraMonthly: 1000, startMonth: '2026-01' });
    const text = JSON.stringify(result);
    ok(text.indexOf('secret') === -1, 'merchant note leaked');
    ok(text.indexOf('merchant') === -1 && text.indexOf('XYZ-123') === -1, 'merchant reference leaked');
    ok(text.indexOf('Ramesh') === -1 && text.indexOf('accountName') === -1, 'account data leaked');
    return 'only supplied loan names survive';
  });

  check('missing EMI helper throws a descriptive error', function () {
    const saved = window.VMFinance;
    let message = '';
    try {
      window.VMFinance = undefined;
      P.compare([], {});
    } catch (error) {
      message = error.message;
    } finally {
      window.VMFinance = saved;
    }
    ok(message.indexOf('window.VMFinance') > -1, 'missing helper not named: ' + message);
    let partial = '';
    try {
      window.VMFinance = {};
      P.normalizeLoans([{ principal: 1000, monthsRemaining: 12 }]);
    } catch (error) {
      partial = error.message;
    } finally {
      window.VMFinance = saved;
    }
    ok(partial.indexOf('emi') > -1, 'missing emi not named: ' + partial);
    return 'window.VMFinance.emi required';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
