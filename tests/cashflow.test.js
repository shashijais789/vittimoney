// Pure planning math tests. cashflow-forecast.js has no DOM side effects.
(function () {
  'use strict';

  const results = [];
  const EXPECTED_CHECKS = 22;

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

  const M = window.VMCashflow;

  check('date helpers reject impossible dates and clamp month ends', function () {
    ok(M.parseDate('2024-02-29') !== null, 'leap day rejected');
    ok(M.parseDate('2026-02-30') === null, 'impossible date accepted');
    ok(M.iso(M.addDays(M.parseDate('2026-01-31'), 1)) === '2026-02-01', 'day rollover wrong');
    ok(M.iso(M.addMonths(M.parseDate('2026-01-31'), 1)) === '2026-02-28', 'month clamp wrong');
    return 'leap day ok · Jan 31 + 1 month → Feb 28';
  });

  check('stamped transaction dates parse by calendar day without a timezone shift', function () {
    const strict = M.parseDate('2026-03-01');
    const stamped = M.parseDate('2026-03-01T23:30:00+05:30');
    const spaced = M.parseDate('2026-03-01 00:30');
    ok(stamped !== null && spaced !== null, 'stamped day was treated as invalid');
    ok(M.iso(stamped) === M.iso(strict), 'T stamp shifted the parsed day: ' + M.iso(stamped));
    ok(M.iso(spaced) === M.iso(strict), 'space stamp shifted the parsed day: ' + M.iso(spaced));
    ok(M.parseDate('2026-02-30T00:00:00Z') === null, 'impossible stamped date accepted');
    return '2026-03-01 from T/space stamps · impossible stamp rejected';
  });

  check('recurring detection groups normalised notes and finds monthly series', function () {
    const txns = [
      { type: 'expense', amount: 499, date: '2026-06-05', category: 'entertainment', note: 'Netflix 123' },
      { type: 'expense', amount: 499, date: '2026-07-05', category: 'entertainment', note: 'NETFLIX' },
      { type: 'expense', amount: 499, date: '2026-08-05', category: 'entertainment', note: 'netflix' },
      { type: 'expense', amount: 499, date: '2026-09-05', category: 'entertainment', note: 'Netflix 987' },
      { type: 'expense', amount: 1200, date: '2026-06-01', category: 'bills', note: 'Rent' },
      { type: 'expense', amount: 1200, date: '2026-07-01', category: 'bills', note: 'Rent' },
      { type: 'expense', amount: 1200, date: '2026-08-01', category: 'bills', note: 'Rent' },
      { type: 'expense', amount: 300, date: '2026-08-10', category: 'food', note: 'Dinner' },
      { type: 'income', amount: 100000, date: '2026-08-01', category: 'salary', note: 'Salary' }
    ];
    const found = M.detectRecurring(txns);
    ok(found.length === 2, 'wrong series count: ' + found.length);
    const netflix = found.find((item) => item.note === 'netflix');
    ok(netflix && netflix.occurrences === 4, 'merchant suffix grouping failed');
    ok(netflix.confidence === 'high', 'confidence wrong');
    ok(netflix.nextDate.indexOf('2026-10') === 0, 'next date wrong: ' + netflix.nextDate);
    ok(found[0].category === 'bills', 'annual cost sorting wrong');
    return found.map((item) => item.category + ' ₹' + Math.round(item.annual) + '/yr').join(' · ');
  });

  check('irregular repeat is not treated as a subscription', function () {
    const txns = [
      { type: 'expense', amount: 1000, date: '2026-01-01', category: 'other', note: 'Gift' },
      { type: 'expense', amount: 1000, date: '2026-01-21', category: 'other', note: 'Gift' },
      { type: 'expense', amount: 1000, date: '2026-05-21', category: 'other', note: 'Gift' }
    ];
    ok(M.detectRecurring(txns).length === 0, 'irregular payments were classified as recurring');
    return 'irregular gaps rejected';
  });

  check('variable spend excludes recurring amounts already counted', function () {
    const txns = [
      { type: 'expense', amount: 500, date: '2026-06-05', category: 'entertainment', note: 'Netflix' },
      { type: 'expense', amount: 500, date: '2026-07-05', category: 'entertainment', note: 'Netflix' },
      { type: 'expense', amount: 500, date: '2026-08-05', category: 'entertainment', note: 'Netflix' },
      { type: 'expense', amount: 1000, date: '2026-07-10', category: 'food', note: 'Groceries' },
      { type: 'expense', amount: 2000, date: '2026-08-10', category: 'food', note: 'Groceries' }
    ];
    const recurring = M.detectRecurring(txns);
    const without = M.averageDailyVariable(txns, { today: '2026-09-01', months: 3, recurring });
    const withAll = M.averageDailyVariable(txns, { today: '2026-09-01', months: 3 });
    ok(without > 30 && without < 35, 'excluded-variable average wrong: ' + without);
    ok(withAll > without, 'recurring amounts were not excluded');
    return '₹' + without + '/day vs ₹' + withAll + '/day including recurring';
  });

  check('monthly income uses a trailing average and the first observed pay day', function () {
    const txns = ['06', '07', '08'].map((month) => ({
      type: 'income', amount: 100000, date: '2026-' + month + '-01', category: 'salary', note: 'Salary'
    }));
    const info = M.monthlyIncome(txns, { today: '2026-09-01', months: 3 });
    ok(info.monthly === 100000, 'average wrong: ' + info.monthly);
    ok(info.incomeDay === 1, 'pay day wrong: ' + info.incomeDay);
    return '₹1,00,000/month on the 1st';
  });

  check('90-day forecast applies income, EMI, recurring and variable outflow', function () {
    const result = M.forecast({
      from: '2026-11-01',
      days: 30,
      openingBalance: 50000,
      monthlyIncome: 90000,
      incomeDay: 1,
      loans: [{ monthlyEmi: 10000, emiDay: 5 }],
      recurring: [{ nextDate: '2026-11-10', periodDays: 30, amount: 2000, cadence: 'monthly' }],
      averageDailyVariable: 100
    });
    ok(result.series.length === 30, 'wrong series length');
    ok(result.endingBalance === 125000, 'ending balance wrong: ' + result.endingBalance);
    ok(result.minBalance === 50000, 'min balance wrong');
    ok(result.firstLowBalance === null, 'unexpected shortfall');
    ok(result.series[0].inflow === 90000, 'income not applied on pay day');
    ok(result.series[4].outflow === 10100, 'EMI not applied on the 5th');
    return '30 days · ends ₹1,25,000 · no shortfall';
  });

  check('forecast reports the first shortfall day and never negative safe-to-spend', function () {
    const result = M.forecast({ from: '2026-11-01', days: 10, openingBalance: 0, averageDailyVariable: 100 });
    ok(result.firstLowBalance === '2026-11-01', 'shortfall day wrong: ' + result.firstLowBalance);
    ok(result.safeToSpend === 0, 'safe-to-spend should be zero: ' + result.safeToSpend);
    return 'shortfall on day 1 · safe-to-spend ₹0';
  });

  check('briefing is factual, actionable and contains no merchant text', function () {
    const recurring = [{ annual: 60000, note: 'secret merchant name', category: 'entertainment' }];
    const result = M.forecast({ from: '2026-11-01', days: 30, openingBalance: 100000, monthlyIncome: 100000, incomeDay: 1 });
    const brief = M.briefing({
      income: 100000,
      expenses: 80000,
      recurring,
      topCategory: { label: 'Food & dining', amount: 20000, pct: 25 },
      forecast: result,
      goals: [{ name: 'Emergency fund', monthly: 1000, monthsRemaining: 10, remaining: 20000 }]
    });
    ok(brief.cards.length >= 4, 'too few observations: ' + brief.cards.length);
    ok(brief.cards.some((card) => card.id === 'goal-pace'), 'off-pace goal not surfaced');
    ok(brief.action.href.indexOf('sip-goal') > -1, 'action link wrong');
    ok(JSON.stringify(brief).indexOf('secret') === -1, 'merchant note leaked into briefing');
    return brief.cards.length + ' cards · SIP action · no merchant text';
  });

  // v75: the projection gate must fail closed until both sides of the
  // three-month trailing window are actually represented by real records.
  const TODAY = '2026-11-15';
  function gateRecord(type, amount, date) {
    return {
      type, amount, date,
      category: type === 'income' ? 'salary' : 'food',
      note: 'Gate test'
    };
  }
  function gateOptions(extra) {
    return Object.assign({ today: TODAY }, extra || {});
  }

  check('projection gate rejects empty and non-array inputs', function () {
    ok(M.hasProjectionInputs([], gateOptions()) === false, 'empty list accepted');
    for (const value of [null, undefined, {}, 'income', 42]) {
      ok(M.hasProjectionInputs(value, gateOptions()) === false, 'non-array accepted: ' + String(value));
    }
    return 'empty list and non-arrays rejected';
  });

  check('projection gate rejects income without an expense', function () {
    const values = [gateRecord('income', 100000, '2026-11-01')];
    ok(M.hasProjectionInputs(values, gateOptions()) === false, 'income-only list accepted');
    return 'income alone is insufficient';
  });

  check('projection gate rejects an expense without income', function () {
    const values = [gateRecord('expense', 5000, '2026-11-02')];
    ok(M.hasProjectionInputs(values, gateOptions()) === false, 'expense-only list accepted');
    return 'expense alone is insufficient';
  });

  check('projection gate accepts one positive income and one positive expense', function () {
    const values = [
      gateRecord('income', 100000, '2026-11-01'),
      gateRecord('expense', 5000, '2026-11-02')
    ];
    ok(M.hasProjectionInputs(values, gateOptions()) === true, 'complete positive pair rejected');
    return 'positive pair accepted';
  });

  check('projection gate rejects zero and negative amounts', function () {
    const pairs = [
      [gateRecord('income', 0, '2026-11-01'), gateRecord('expense', 5000, '2026-11-02')],
      [gateRecord('income', -100, '2026-11-01'), gateRecord('expense', 5000, '2026-11-02')],
      [gateRecord('income', 100000, '2026-11-01'), gateRecord('expense', 0, '2026-11-02')],
      [gateRecord('income', 100000, '2026-11-01'), gateRecord('expense', -50, '2026-11-02')]
    ];
    for (const values of pairs) {
      ok(M.hasProjectionInputs(values, gateOptions()) === false, 'non-positive amount accepted');
    }
    return 'zero/negative income or expense rejected';
  });

  check('projection gate rejects records outside the trailing window', function () {
    const pairs = [
      [gateRecord('income', 100000, '2026-05-01'), gateRecord('expense', 5000, '2026-05-02')],
      [gateRecord('income', 100000, '2026-08-01'), gateRecord('expense', 5000, '2026-08-02')]
    ];
    for (const values of pairs) {
      ok(M.hasProjectionInputs(values, gateOptions()) === false, 'older record accepted');
    }
    return 'older records rejected';
  });

  check('projection gate accepts calendar days from strict, T and space stamps', function () {
    const dates = ['2026-11-01', '2026-11-01T23:30:00+05:30', '2026-11-01 00:30'];
    for (const date of dates) {
      const values = [
        gateRecord('income', 100000, date),
        gateRecord('expense', 5000, '2026-11-02T12:00:00Z')
      ];
      ok(M.hasProjectionInputs(values, gateOptions()) === true, 'valid stamped day rejected: ' + date);
    }
    return 'strict and stamped dates share the same calendar day';
  });

  check('projection gate rejects impossible stamped and plain dates', function () {
    const dates = ['2026-02-30T00:00:00Z', '2026-02-30', '2026-11-31', '2026-13-01 00:00'];
    for (const date of dates) {
      const values = [
        gateRecord('income', 100000, date),
        gateRecord('expense', 5000, '2026-11-02')
      ];
      ok(M.hasProjectionInputs(values, gateOptions()) === false, 'impossible date accepted: ' + date);
    }
    return 'impossible dates fail closed';
  });

  check('projection gate fails closed for missing or invalid today', function () {
    const values = [
      gateRecord('income', 100000, '2026-11-01'),
      gateRecord('expense', 5000, '2026-11-02')
    ];
    ok(M.hasProjectionInputs(values) === false, 'missing today accepted');
    for (const today of [null, '', 'not-a-date', '2026-02-30']) {
      ok(M.hasProjectionInputs(values, { today }) === false, 'invalid today accepted: ' + String(today));
    }
    return 'missing and invalid today values rejected';
  });

  check('projection gate honours a custom trailing window', function () {
    const values = [
      gateRecord('income', 90000, '2026-07-01'),
      gateRecord('expense', 30000, '2026-07-05')
    ];
    ok(M.hasProjectionInputs(values, gateOptions()) === false, 'default window accepted old records');
    ok(M.hasProjectionInputs(values, gateOptions({ months: 5 })) === true, 'five-month window rejected in-window records');
    ok(M.hasProjectionInputs(values, gateOptions({ months: 1 })) === false, 'one-month window accepted old records');
    return '3 months rejects · 5 months accepts · 1 month rejects';
  });

  check('weekly safe-to-spend keeps card dues and goal savings aside until pay day', function () {
    const f = M.forecast({ from: '2026-12-26', days: 30, openingBalance: 190000, monthlyIncome: 120000, incomeDay: 1, averageDailyVariable: 0 });
    const r = M.weeklySafeToSpend({ forecast: f, cardDues: 20000, goalReserve: 30000 });
    ok(r.payday === '2027-01-01', 'pay day wrong: ' + r.payday);
    ok(r.daysToPayday === 6, 'days to pay day wrong: ' + r.daysToPayday);
    ok(r.amount === 140000 && r.basis === 'cash', 'cash figure wrong: ' + r.amount + ' ' + r.basis);
    const s = M.weeklySafeToSpend({ forecast: f, cardDues: 20000, goalReserve: 30000, monthlySurplus: 30440 });
    ok(s.amount === 7000 && s.basis === 'surplus', 'surplus cap wrong: ' + s.amount + ' ' + s.basis);
    return '₹1,40,000 spare before pay day · capped at ₹7,000 a week by the monthly surplus';
  });

  check('weekly safe-to-spend follows the budget when one is set, and never goes negative', function () {
    const f = M.forecast({ from: '2026-12-01', days: 40, openingBalance: 50000, monthlyIncome: 90000, incomeDay: 1 });
    const r = M.weeklySafeToSpend({ forecast: f, budgetRemaining: 28000, daysLeftInMonth: 28 });
    ok(r.amount === 7000 && r.basis === 'budget', 'budget share wrong: ' + r.amount + ' ' + r.basis);
    const over = M.weeklySafeToSpend({ forecast: f, budgetRemaining: -5000, daysLeftInMonth: 10 });
    ok(over.amount === 0, 'over-budget should be zero: ' + over.amount);
    const broke = M.weeklySafeToSpend({ forecast: M.forecast({ from: '2026-12-01', days: 10, openingBalance: 1000 }), cardDues: 5000 });
    ok(broke.amount === 0, 'card dues above cash should be zero: ' + broke.amount);
    return '₹28,000 over 4 weeks → ₹7,000 · over budget → ₹0';
  });

  check('projection gate does not mutate its inputs', function () {
    const values = Object.freeze([
      Object.freeze(gateRecord('income', 100000, '2026-11-01')),
      Object.freeze(gateRecord('expense', 5000, '2026-11-02'))
    ]);
    const options = Object.freeze(gateOptions({ months: 3 }));
    const before = JSON.stringify(values) + JSON.stringify(options);
    ok(M.hasProjectionInputs(values, options) === true, 'frozen valid inputs rejected');
    ok(JSON.stringify(values) + JSON.stringify(options) === before, 'inputs were mutated');
    return 'frozen records and options unchanged';
  });

  ok(results.length === EXPECTED_CHECKS,
    'test registry changed: expected ' + EXPECTED_CHECKS + ', got ' + results.length);

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
