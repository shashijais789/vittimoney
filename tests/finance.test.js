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
  function ok(condition, message) {
    if (!condition) throw new Error(message);
    return 'ok';
  }
  function near(actual, expected, tolerance) {
    const t = tolerance || 1;
    if (Math.abs(actual - expected) > t) throw new Error('Expected ~' + expected + ', got ' + actual);
    return actual + ' ~ ' + expected;
  }

  check('tax: low income gets rebate', function () {
    const r = VMFinance.tax({ annualIncome: 500000, salaried: true, regime: 'auto' });
    return eq(r.tax, 0);
  });

  check('tax: both regimes computed and lower recommended', function () {
    const r = VMFinance.tax({ annualIncome: 1000000, salaried: true, regime: 'auto' });
    if (!r.old || !r.new) throw new Error('Missing regime result');
    return eq(r.recommended, r.old.total < r.new.total ? 'old' : 'new');
  });

  check('emi: zero rate divides principal', function () {
    return eq(VMFinance.emi({ principal: 120000, annualRate: 0, months: 12 }).monthlyEmi, 10000);
  });

  check('sipFV: zero rate equals contributions', function () {
    const r = VMFinance.sipFV({ corpus: 10000, monthlySip: 5000, annualRate: 0, months: 12 });
    return eq(r.futureValue, 70000);
  });

  check('sipRequired: zero rate divides remaining target', function () {
    const r = VMFinance.sipRequired({ target: 70000, corpus: 10000, annualRate: 0, months: 12 });
    return eq(r.monthlySip, 5000);
  });

  check('fire: 50k/mo at 4% SWR gives 1.5Cr today', function () {
    const r = VMFinance.fire({
      currentAge: 30, targetAge: 50, monthlyExpenses: 50000,
      currentCorpus: 0, inflation: 0, expectedReturn: 0, swr: 4
    });
    return near(r.targetToday, 15000000);
  });

  check('cashflow: EMIs reduce savings capacity', function () {
    const tax = { netMonthly: 100000, tax: 0 };
    const r = VMFinance.cashflow({
      grossMonthlyIncome: 100000, taxResult: tax,
      actualMonthlyExpenses: 40000, emiOutflow: 15000
    });
    return eq(r.savingsCapacity, 45000);
  });

  check('bandMoney: exact amount becomes a range', function () {
    return eq(VMFinance.bandMoney(73421), '₹50k-₹1L');
  });

  check('bandPercent: rate becomes a range', function () {
    return eq(VMFinance.bandPercent(24), '20-30%');
  });

  check('tax: active ruleset is FY2026_27', function () {
    return eq(VMFinance.activeRuleset, 'FY2026_27');
  });

  check('tax: marginal relief smooths the ₹12L rebate cliff', function () {
    const r = VMFinance.tax({
      annualIncome: 1285000, salaried: true, regime: 'new', ruleset: 'FY2026_27'
    });
    eq(r.new.taxable, 1210000);
    eq(r.new.marginalRelief, 51500);
    return eq(r.new.total, 10400);
  });

  check('sipRequired: required SIP rounds up and projections use that amount', function () {
    const r = VMFinance.sipRequired({ target: 100000, corpus: 0, annualRate: 0, months: 9 });
    // 100000 / 9 = 11111.11; Math.round would leave the goal underfunded.
    eq(r.monthlySip, 11112);
    eq(r.invested, 100008);
    const projected = VMFinance.sipFV({
      corpus: 0, monthlySip: r.monthlySip, annualRate: 0, months: 9
    });
    ok(projected.futureValue >= 100000, 'projection fell short at ' + projected.futureValue);
    return eq(r.growth, 0);
  });

  check('sipRequired: zero horizon with a positive gap is not achievable', function () {
    const r = VMFinance.sipRequired({ target: 100000, corpus: 40000, annualRate: 8, months: 0 });
    eq(r.achievable, false);
    eq(r.monthlySip, 0);
    eq(r.reason, 'lump-sum-required');
    eq(r.lumpSumRequired, 60000);
    const funded = VMFinance.sipRequired({ target: 100000, corpus: 100000, months: 0 });
    eq(funded.achievable, true);
    return eq(funded.monthlySip, 0);
  });

  check('fire: displayed SIP funds the target; zero horizon needs a lump sum', function () {
    const funded = VMFinance.fire({
      currentAge: 30, targetAge: 40, monthlyExpenses: 50001,
      currentCorpus: 0, inflation: 0, expectedReturn: 0, swr: 4
    });
    eq(funded.months, 120);
    // Expected return is 0, so the required SIP is the target / months.
    ok(funded.requiredMonthlySip === Math.ceil(funded.targetAtRetirement / funded.months),
      'FIRE SIP was not rounded up');
    ok(funded.requiredMonthlySip > Math.round(funded.targetAtRetirement / funded.months),
      'fixture does not exercise a rounded-down SIP');
    eq(funded.achievable, true);
    ok(funded.achievedAtRetirement >= funded.targetAtRetirement,
      'FIRE projection fell short: ' + funded.achievedAtRetirement + ' < ' + funded.targetAtRetirement);

    const immediate = VMFinance.fire({
      currentAge: 50, targetAge: 50, monthlyExpenses: 50000,
      currentCorpus: 0, inflation: 0, expectedReturn: 8, swr: 4
    });
    eq(immediate.months, 0);
    eq(immediate.achievable, false);
    eq(immediate.reason, 'lump-sum-required');
    eq(immediate.requiredMonthlySip, 0);
    ok(immediate.lumpSumRequired > 0, 'FIRE lump-sum requirement missing');
    return eq(immediate.achievedAtRetirement, 0);
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
