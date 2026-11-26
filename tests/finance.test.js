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
  function slabTaxFor(income, slabs) {
    let tax = 0;
    let prev = 0;
    for (const s of slabs) {
      if (income <= prev) break;
      tax += (Math.min(income, s.upTo) - prev) * s.rate;
      prev = s.upTo;
    }
    return tax;
  }
  function expectedSurcharge(income, slabs, surTable) {
    const index = surTable.findIndex((s) => income > s.threshold);
    if (index < 0) return 0;
    const threshold = surTable[index].threshold;
    const lowerRate = surTable[index + 1] ? surTable[index + 1].rate : 0;
    const base = slabTaxFor(income, slabs);
    const cap = slabTaxFor(threshold, slabs) * (1 + lowerRate) + (income - threshold) - base;
    return Math.max(0, Math.min(base * surTable[index].rate, cap));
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

  check('tax: surcharge marginal relief keeps totals non-decreasing at band edges', function () {
    const rules = VMFinance.rulesets.FY2026_27;
    const details = [];
    ['new', 'old'].forEach(function (regime) {
      [5000000, 10000000, 20000000].forEach(function (threshold) {
        function totalAt(income) {
          return VMFinance.tax({
            annualIncome: income, salaried: false, regime, ruleset: 'FY2026_27'
          })[regime].total;
        }
        const below = totalAt(threshold);
        const above = totalAt(threshold + 1);
        ok(above >= below, regime + ' total dropped at ' + threshold + ': ' + below + ' -> ' + above);
        details.push(regime + ' ' + threshold + '→' + (threshold + 1) + ': ' + below + '→' + above);
      });
    });
    return details.join(' · ');
  });

  check('tax: surcharge above a band matches the corrected relief formula', function () {
    const rules = VMFinance.rulesets.FY2026_27;
    const income = 10001000; // ₹1,000 above the ₹1Cr surcharge band
    const r = VMFinance.tax({
      annualIncome: income, salaried: false, regime: 'new', ruleset: 'FY2026_27'
    }).new;
    const expected = expectedSurcharge(income, rules.slabsNew, rules.surchargeNew);
    eq(r.surcharge, Math.round(expected));
    ok(expected < slabTaxFor(income, rules.slabsNew) * 0.15, 'marginal relief was not applied');
    return '₹1Cr+₹1,000 surcharge ' + r.surcharge + ' (expected ' + Math.round(expected) + ')';
  });

  check('emi: whole-rupee instalment plus final payment repays the principal', function () {
    const r = VMFinance.emi({ principal: 100000, annualRate: 0, months: 12 });
    eq(r.monthlyEmi, 8333);
    near(r.monthlyEmiExact, 100000 / 12, 0.000001);
    eq(r.finalPayment, 8337);
    eq(r.totalPayable, 100000);
    eq(r.totalInterest, 0);
    eq(r.monthlyEmi * 11 + r.finalPayment, r.totalPayable);
    return '11 × ₹8333 + ₹8337 = ₹100000';
  });

  check('emi: nonzero-rate totals follow the exact amortisation', function () {
    const r = VMFinance.emi({ principal: 20000, annualRate: 10, months: 10 });
    eq(r.monthlyEmi, 2093);
    eq(r.totalPayable, r.monthlyEmi * 9 + r.finalPayment);
    eq(r.totalInterest, r.totalPayable - 20000);
    near(r.totalPayable, r.monthlyEmiExact * 10, 1);
    return '₹' + r.totalPayable + ' payable · ₹' + r.totalInterest + ' interest';
  });

  check('emi: invalid and edge rates stay finite', function () {
    const inputs = [
      { principal: 100000, annualRate: -100, months: 12 },
      { principal: 100000, annualRate: -200, months: 12 },
      { principal: 100000, annualRate: -99.99, months: 12 },
      { principal: 100000, annualRate: 1e12, months: 12 },
      { principal: 100000, annualRate: NaN, months: 12 },
      { principal: -1000, annualRate: 8, months: -12 }
    ];
    inputs.forEach(function (input) {
      const r = VMFinance.emi(input);
      ['monthlyEmi', 'monthlyEmiExact', 'finalPayment', 'totalPayable', 'totalInterest'].forEach(function (key) {
        ok(Number.isFinite(r[key]), key + ' was ' + r[key] + ' for ' + JSON.stringify(input));
      });
    });
    return inputs.length + ' edge inputs finite';
  });

  check('validRate: blanks and non-numeric values are rejected', function () {
    const invalid = [undefined, null, '', '   ', NaN, Infinity, -Infinity, -1,
      'abc', '8.3abc', 'NaN', 'Infinity', {}, [], true, false];
    if (typeof Symbol === 'function') invalid.push(Symbol('rate'));
    invalid.forEach(function (value) {
      eq(VMFinance.validRate(value), false);
    });
    return invalid.length + ' invalid values rejected';
  });

  check('validRate: zero and numeric strings are accepted', function () {
    const valid = [0, '0', 8.3, '8.3', ' 8.3 ', 100, '1e2'];
    valid.forEach(function (value) {
      eq(VMFinance.validRate(value), true);
    });
    return valid.length + ' valid rates accepted';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
