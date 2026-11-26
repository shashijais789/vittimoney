// Pure scenario-simulator tests. Fixed inputs only; no test reads the clock.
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
  function eq(actual, expected) {
    if (actual !== expected) throw new Error('Expected ' + expected + ', got ' + actual);
    return actual + ' === ' + expected;
  }
  function round2(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }
  function scenario(result, id) {
    const found = result.scenarios.find(function (item) { return item.id === id; });
    ok(found, 'missing scenario ' + id);
    return found;
  }
  function directTax(F, monthlyIncome) {
    return F.tax({
      annualIncome: monthlyIncome * 12,
      salaried: true,
      deductions: { sec80c: 15000 },
      regime: 'auto',
      ruleset: 'FY2026_27'
    });
  }
  function directCashflow(F, monthlyIncome, tax) {
    return F.cashflow({
      grossMonthlyIncome: monthlyIncome,
      taxResult: tax,
      actualMonthlyExpenses: 50000,
      emiOutflow: 5000,
      desiredMonthlySavings: 0
    });
  }
  function directFire(F, targetAge, monthlyExpenses, inflation, currentCorpus, monthlySip) {
    return F.fire({
      currentAge: 30,
      targetAge,
      monthlyExpenses,
      currentCorpus,
      inflation,
      expectedReturn: 8,
      swr: 4,
      lifestyle: 'standard',
      partTimeIncome: 0
    });
  }
  function directProjection(F, fire, monthlySip, annualRate) {
    return F.sipFV({
      corpus: fire.currentCorpus,
      monthlySip,
      months: fire.months,
      annualRate
    });
  }

  const P = window.VMScenarioSimulator;
  const F = window.VMFinance;
  const BASE = {
    currentAge: 30, targetAge: 60, monthlyIncome: 120000, monthlyExpenses: 50000,
    currentCorpus: 1000000, monthlySip: 15000, expectedReturn: 8, inflation: 5,
    swr: 4, lifestyle: 'standard', partTimeIncome: 0, salaried: true,
    deductions: { sec80c: 15000 }, ruleset: 'FY2026_27', emiOutflow: 5000,
    extraMonthlySip: 5000, retireAtAge: 55, raisePercent: 10, returnSpread: 2
  };

  check('missing VMFinance helpers throw descriptive errors', function () {
    const saved = window.VMFinance;
    let all = '';
    let partial = '';
    try {
      window.VMFinance = undefined;
      try { P.simulate(BASE); } catch (e) { all = e.message; }
      window.VMFinance = { tax: F.tax, fire: F.fire, sipFV: F.sipFV };
      try { P.simulate(BASE); } catch (e) { partial = e.message; }
    } finally {
      window.VMFinance = saved;
    }
    ok(all.indexOf('window.VMFinance') > -1, 'missing finance object not named: ' + all);
    ok(all.indexOf('tax') > -1 && all.indexOf('fire') > -1 &&
      all.indexOf('sipFV') > -1 && all.indexOf('cashflow') > -1, 'missing helpers not named: ' + all);
    ok(partial.indexOf('window.VMFinance.cashflow') > -1, 'missing cashflow not named: ' + partial);
    return 'all four helpers required';
  });

  check('baseline tax, cashflow, FIRE and projection match direct calls', function () {
    const result = P.simulate(BASE);
    const baseline = scenario(result, 'baseline');
    const tax = directTax(F, BASE.monthlyIncome);
    const cash = directCashflow(F, BASE.monthlyIncome, tax);
    const fire = directFire(F, 60, 50000, 5, 1000000, 15000);
    const projection = directProjection(F, fire, BASE.monthlySip, 8);

    eq(baseline.id, 'baseline');
    eq(baseline.label, 'Today');
    eq(baseline.description, 'Your current snapshot.');
    eq(baseline.monthlySip, BASE.monthlySip);
    eq(baseline.tax.tax, tax.tax);
    eq(baseline.tax.netMonthly, tax.netMonthly);
    eq(baseline.tax.regime, tax.regime);
    eq(baseline.tax.effectiveRate, tax.effectiveRate);
    eq(baseline.cashflow.actualSavings, cash.actualSavings);
    eq(baseline.cashflow.savingsRate, cash.savingsRate);
    eq(baseline.target, fire.targetAtRetirement);
    eq(baseline.requiredSip, fire.requiredMonthlySip);
    eq(baseline.projectedValue.base, projection.futureValue);
    eq(result.summary.baselineTarget, fire.targetAtRetirement);
    eq(result.summary.baselineProjectedValue, projection.futureValue);
    // The required SIP is feasible but far above the injected SIP, so the
    // scenario must not inherit fire.achievable.
    eq(fire.achievable, true);
    eq(baseline.achievable, false);
    return 'target ₹' + baseline.target + ' · base ₹' + baseline.projectedValue.base;
  });

  check('extra SIP raises the SIP and base value without changing tax or target', function () {
    const result = P.simulate(BASE);
    const baseline = scenario(result, 'baseline');
    const extra = scenario(result, 'extra-sip');

    eq(extra.label, 'Invest more');
    eq(extra.description, 'Adds the extra monthly amount to your current assumed SIP.');
    eq(extra.monthlySip, 20000);
    eq(extra.assumptions.extraMonthlySip, 5000);
    eq(extra.tax.tax, baseline.tax.tax);
    eq(extra.tax.netMonthly, baseline.tax.netMonthly);
    eq(extra.target, baseline.target);
    eq(extra.targetAge, baseline.targetAge);
    ok(extra.projectedValue.base > baseline.projectedValue.base, 'extra SIP did not lift the projection');
    return '₹15,000 → ₹20,000/month · higher base value';
  });

  check('raise recomputes tax and invests the full net-income increase', function () {
    const result = P.simulate(BASE);
    const baseline = scenario(result, 'baseline');
    const raise = scenario(result, 'raise');
    const income = 120000 * 1.1;
    const tax = directTax(F, income);
    const cash = directCashflow(F, income, tax);
    const baselineCash = directCashflow(F, BASE.monthlyIncome, directTax(F, BASE.monthlyIncome));
    const extraNet = cash.netMonthly - baselineCash.netMonthly;

    eq(raise.label, 'Get a raise');
    eq(raise.description, 'Recalculates tax and assumes the full extra net income is invested.');
    eq(raise.monthlyIncome, 132000);
    eq(raise.assumptions.raisePercent, 10);
    eq(raise.tax.tax, tax.tax);
    eq(raise.tax.netMonthly, tax.netMonthly);
    eq(raise.cashflow.actualSavings, cash.actualSavings);
    ok(extraNet > 0, 'fixture must produce extra net income');
    eq(raise.monthlySip, 15000 + extraNet);
    eq(raise.target, baseline.target);
    return '₹' + extraNet + '/month of extra net income invested';
  });

  check('early retirement uses age 55 and a shorter FIRE horizon', function () {
    const result = P.simulate(BASE);
    const early = scenario(result, 'early-retirement');
    const fire60 = directFire(F, 60, 50000, 5, 1000000, 15000);
    const fire55 = directFire(F, 55, 50000, 5, 1000000, 15000);
    const projection = directProjection(F, fire55, BASE.monthlySip, 8);

    ok(fire55.months < fire60.months, 'fixture must shorten the horizon');
    eq(early.label, 'Retire sooner');
    eq(early.description, 'Uses the earlier retirement age and assumes the same monthly SIP.');
    eq(early.targetAge, 55);
    eq(early.assumptions.targetAge, 55);
    eq(early.monthlySip, BASE.monthlySip);
    eq(early.target, fire55.targetAtRetirement);
    eq(early.requiredSip, fire55.requiredMonthlySip);
    eq(early.projectedValue.base, projection.futureValue);

    const skipped = P.simulate(Object.assign({}, BASE, { retireAtAge: 60 }));
    ok(!skipped.scenarios.some(function (item) { return item.id === 'early-retirement'; }),
      'early retirement should be skipped at the target age');
    ok(skipped.warnings.some(function (warning) {
      return warning.indexOf('Retire sooner') > -1 && warning.indexOf('60') > -1;
    }), 'skip warning must name the scenario and age');
    return '55 vs 60 · ' + fire55.months + ' vs ' + fire60.months + ' months';
  });

  check('zero extra and zero raise skip scenarios with static warnings', function () {
    const result = P.simulate(Object.assign({}, BASE, {
      extraMonthlySip: 0, raisePercent: 0
    }));
    ok(!result.scenarios.some(function (item) { return item.id === 'extra-sip' || item.id === 'raise'; }),
      'zero scenarios should be omitted');
    ok(result.warnings.some(function (warning) {
      return warning.indexOf('Invest more') > -1 && warning.indexOf('0') > -1;
    }), 'zero extra-investment warning missing');
    ok(result.warnings.some(function (warning) {
      return warning.indexOf('Get a raise') > -1 && warning.indexOf('0') > -1;
    }), 'zero raise warning missing');
    return 'both omitted with warnings';
  });

  check('fan starts at year 0, includes the horizon and keeps bands ordered', function () {
    const result = P.simulate(BASE);
    const fire60 = directFire(F, 60, 50000, 5, 1000000, 15000);
    const horizon = Math.ceil(fire60.months / 12);

    eq(result.fan.years[0], 0);
    eq(result.fan.years[result.fan.years.length - 1], horizon);
    eq(result.fan.years.length, horizon + 1);
    eq(result.fan.series.map(function (item) { return item.scenarioId; }).join(','),
      result.scenarios.map(function (item) { return item.id; }).join(','));
    result.fan.series.forEach(function (item) {
      eq(item.points.length, result.fan.years.length);
      item.points.forEach(function (point, index) {
        eq(point.year, result.fan.years[index]);
        eq(point.age, round2(30 + point.year));
        ok(point.low <= point.base && point.base <= point.high,
          'unordered fan bands at year ' + point.year);
      });
    });
    return 'years 0–' + horizon + ' · ' + result.fan.series.length + ' series';
  });

  check('projectedAge is the first crossing month, or null when never reached', function () {
    const fastInput = Object.assign({}, BASE, {
      monthlyExpenses: 20000, inflation: 0, currentCorpus: 0, monthlySip: 30000,
      extraMonthlySip: 0, raisePercent: 0, retireAtAge: 55, returnSpread: 2
    });
    const fast = P.simulate(fastInput);
    const fastBaseline = scenario(fast, 'baseline');
    const fire = directFire(F, 60, 20000, 0, 0, 30000);
    const projection = directProjection(F, fire, 30000, 8);
    const crossing = projection.schedule.find(function (row) {
      return row.closing >= fire.targetAtRetirement;
    });
    ok(crossing, 'fixture must cross the target');
    eq(fastBaseline.projectedAge, round2(30 + crossing.month / 12));
    eq(fastBaseline.achievable, true);

    const never = P.simulate(Object.assign({}, BASE, {
      monthlySip: 0, currentCorpus: 0, extraMonthlySip: 0, raisePercent: 0
    }));
    const neverBaseline = scenario(never, 'baseline');
    eq(neverBaseline.projectedAge, null);
    eq(neverBaseline.achievable, false);
    ok(neverBaseline.shortfall > 0, 'unfunded target must show a shortfall');
    eq(never.summary.earliestTargetScenarioId, null);
    eq(never.summary.earliestTargetAge, null);

    const funded = P.simulate(Object.assign({}, BASE, {
      monthlyExpenses: 1000, currentCorpus: 10000000, monthlySip: 0,
      extraMonthlySip: 0, raisePercent: 0, inflation: 0
    }));
    const fundedBaseline = scenario(funded, 'baseline');
    eq(fundedBaseline.projectedAge, 30);
    eq(fundedBaseline.achievable, true);
    eq(funded.summary.earliestTargetScenarioId, 'baseline');
    eq(funded.summary.earliestTargetAge, 30);
    return 'first crossing age ' + fastBaseline.projectedAge + ' · unfunded null';
  });

  check('output has the exact shape, is deterministic and carries no notes', function () {
    const input = Object.assign({}, BASE, {
      note: 'TOP_SECRET_MERCHANT_NOTE',
      profileName: 'Ramesh Secret',
      deductions: { sec80c: 15000, secretNote: 'TOP_SECRET_MERCHANT_NOTE' }
    });
    const first = P.simulate(input);
    const second = P.simulate(input);
    const text = JSON.stringify(first);

    eq(text, JSON.stringify(second));
    ok(text.indexOf('TOP_SECRET_MERCHANT_NOTE') === -1, 'secret note leaked');
    ok(text.indexOf('Ramesh Secret') === -1, 'profile name leaked');
    ok(text.indexOf('secretNote') === -1 && text.indexOf('profileName') === -1,
      'input keys leaked into inputs');
    eq(Object.keys(first).sort().join(','), 'fan,inputs,scenarios,summary,warnings');
    eq(Object.keys(first.summary).join(','),
      'baselineTarget,baselineProjectedValue,earliestTargetScenarioId,earliestTargetAge');
    eq(Object.keys(first.fan).join(','), 'years,series');
    eq(Object.keys(first.fan.series[0]).join(','), 'scenarioId,points');
    eq(Object.keys(first.fan.series[0].points[0]).join(','), 'year,age,low,base,high');

    const baseline = scenario(first, 'baseline');
    eq(Object.keys(baseline).join(','),
      'id,label,description,assumptions,tax,cashflow,target,requiredSip,monthlySip,' +
      'monthlyIncome,targetAge,projectedValue,projectedAge,achievable,shortfall,notes');
    eq(Object.keys(baseline.assumptions).join(','),
      'monthlyIncome,monthlySip,targetAge,expectedReturn,returnSpread,annualReturnLow,' +
      'annualReturnBase,annualReturnHigh,raisePercent,extraMonthlySip');
    eq(Object.keys(baseline.tax).join(','), 'tax,netMonthly,regime,effectiveRate');
    eq(Object.keys(baseline.cashflow).join(','), 'actualSavings,savingsRate');
    eq(Object.keys(baseline.projectedValue).join(','), 'low,base,high');
    ok(Array.isArray(baseline.notes) && baseline.notes.every(function (note) {
      return typeof note === 'string';
    }), 'notes must be static strings');
    return 'exact shape · deep-equal runs · no PII';
  });

  check('invalid inputs are clamped, defaulted and never read the clock', function () {
    const messy = {
      currentAge: 'oops', targetAge: null, monthlyIncome: -5, monthlyExpenses: 'NaN',
      currentCorpus: undefined, monthlySip: -100, expectedReturn: 'oops', inflation: null,
      swr: 99, lifestyle: 'unknown', partTimeIncome: -2, salaried: undefined,
      deductions: null, ruleset: undefined, emiOutflow: -1, extraMonthlySip: -3,
      retireAtAge: 'bad', raisePercent: -4, returnSpread: 99
    };
    const normalized = P.simulate(messy).inputs;
    eq(normalized.currentAge, 30);
    eq(normalized.targetAge, 60);
    eq(normalized.monthlyIncome, 0);
    eq(normalized.monthlyExpenses, 0);
    eq(normalized.currentCorpus, 0);
    eq(normalized.monthlySip, 0);
    eq(normalized.emiOutflow, 0);
    eq(normalized.partTimeIncome, 0);
    eq(normalized.expectedReturn, 8);
    eq(normalized.inflation, 6);
    eq(normalized.swr, 20);
    eq(normalized.lifestyle, 'standard');
    eq(normalized.salaried, true);
    eq(normalized.extraMonthlySip, 0);
    eq(normalized.retireAtAge, 55);
    eq(normalized.raisePercent, 0);
    eq(normalized.returnSpread, 10);
    eq(P.simulate(Object.assign({}, BASE, { extraMonthlySip: undefined })).inputs.extraMonthlySip, 5000);
    eq(P.simulate(Object.assign({}, BASE, { extraMonthlySip: null })).inputs.extraMonthlySip, 5000);

    const expected = JSON.stringify(P.simulate(BASE));
    const realDate = window.Date;
    let clocked = '';
    try {
      const blocked = function () { throw new Error('clock read'); };
      const FakeDate = function () { throw new Error('clock read'); };
      FakeDate.now = blocked;
      window.Date = FakeDate;
      clocked = JSON.stringify(P.simulate(BASE));
    } finally {
      window.Date = realDate;
    }
    eq(clocked, expected);
    return 'clamped inputs · no Date access';
  });

  const passed = results.filter(function (result) { return result.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map(function (result) {
    return '<p><strong style="color:var(--' + (result.ok ? 'positive' : 'negative') + ')">' +
      (result.ok ? 'PASS' : 'FAIL') + '</strong> · ' + result.name + '<br><span class="dash-card-sub">' +
      result.detail + '</span></p>';
  }).join('');
})();
