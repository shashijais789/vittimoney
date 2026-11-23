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

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
