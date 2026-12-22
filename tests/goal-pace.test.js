// Pure goal-pace tests. Fixed ISO dates and injected records only; no test
// reads the real clock, storage or network. Mirrors tests/tax-planner.test.js.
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

  const P = window.VMPace;
  const F = window.VMFinance;
  const TODAY = '2026-11-26';
  const GOAL_KEYS = [
    'annualRate', 'delta', 'kind', 'lumpSumRequired', 'monthly', 'months',
    'name', 'projectedValue', 'requiredMonthlySip', 'saved', 'status',
    'target', 'targetDate'
  ];
  const RUNWAY_KEYS = [
    'cashAccountCount', 'gap', 'liquidBalance', 'monthlyOutflow',
    'monthsCovered', 'status', 'targetBalance', 'targetMonths'
  ];

  function goal(overrides) {
    return Object.assign({
      kind: 'target', name: 'Goal', targetAmount: 100000, saved: 0,
      targetDate: '2027-11-26', monthlyContribution: 5000
    }, overrides);
  }
  function paced(list, options) {
    return P.goals(list, Object.assign({ today: TODAY }, options || {}));
  }

  check('monthsUntil(): exact ISO anniversary is 12 whole months', function () {
    const r = paced([goal()])[0];
    eq(r.months, 12);
    eq(r.targetDate, '2027-11-26');
    return TODAY + ' → 2027-11-26 = 12';
  });

  check('monthsUntil(): earlier target day loses a month at month end', function () {
    const r = P.goals([goal({ targetDate: '2027-01-30' })], { today: '2026-01-31' })[0];
    eq(r.months, 11);
    return '2026-01-31 → 2027-01-30 = 11';
  });

  check('savings goal uses months and monthlySip, with exact fixed-key output', function () {
    const savings = {
      kind: 'savings', name: 'SIP goal', targetAmount: 120000,
      monthlySip: 5000, months: 24, annualRate: 12
    };
    const r = P.goals([savings], { today: 'not-a-date' })[0];
    eq(r.kind, 'savings');
    eq(r.months, 24);
    eq(r.monthly, 5000);
    eq(r.annualRate, 12);
    eq(r.targetDate, null);
    eq(JSON.stringify(Object.keys(r).sort()), JSON.stringify(GOAL_KEYS));
    eq(r.projectedValue, F.sipFV({
      corpus: 0, monthlySip: 5000, months: 24, annualRate: 12
    }).futureValue);
    return '24 months · ₹5000/mo · ₹' + r.projectedValue;
  });

  check('target goal uses monthlyContribution and the ISO targetDate', function () {
    const r = paced([goal({
      targetAmount: 200000, saved: 50000,
      monthlyContribution: 7500, targetDate: '2027-05-15'
    })])[0];
    eq(r.months, 5);
    eq(r.monthly, 7500);
    eq(r.target, 200000);
    eq(r.saved, 50000);
    return '5 months · ₹7500/mo';
  });

  check('requiredMonthlySip exactly matches VMFinance.sipRequired', function () {
    const r = paced([goal({
      targetAmount: 500000, saved: 50000,
      monthlyContribution: 100, targetDate: '2028-11-26'
    })])[0];
    const expected = F.sipRequired({
      target: 500000, corpus: 50000, months: 24, annualRate: 8
    }).monthlySip;
    ok(expected > 0, 'expected a positive required SIP');
    eq(r.requiredMonthlySip, expected);
    return '₹' + expected + '/mo required';
  });

  check('projectedValue and delta use VMFinance.sipFV exactly', function () {
    const r = paced([goal({
      targetAmount: 100000, saved: 25000,
      monthlyContribution: 4321, annualRate: 9
    })])[0];
    const fv = F.sipFV({
      corpus: 25000, monthlySip: 4321, months: 12, annualRate: 9
    });
    eq(r.projectedValue, fv.futureValue);
    eq(r.delta, Math.round((100000 - fv.futureValue) * 100) / 100);
    return '₹' + r.projectedValue + ' projected';
  });

  check('delta is positive for a shortfall and negative for a surplus', function () {
    const short = paced([goal({
      targetAmount: 100000, saved: 0, monthlyContribution: 1000, annualRate: 0
    })])[0];
    const surplus = paced([goal({
      targetAmount: 10000, saved: 0, monthlyContribution: 10000, annualRate: 0
    })])[0];
    eq(short.status, 'behind');
    eq(surplus.status, 'on-track');
    ok(short.delta > 0, 'shortfall delta must be positive: ' + short.delta);
    ok(surplus.delta < 0, 'surplus delta must be negative: ' + surplus.delta);
    near(short.delta, 88000, 1);
    return 'short ₹' + short.delta + ' · surplus ₹' + surplus.delta;
  });

  check('fire goals are excluded; null and non-array input yields []', function () {
    const list = [
      { kind: 'fire', name: 'Retirement', targetAmount: 10000000 },
      goal({ name: 'House' })
    ];
    const r = paced(list);
    eq(r.length, 1);
    eq(r[0].kind, 'target');
    eq(r[0].name, 'House');
    eq(paced([{ kind: 'fire', name: 'Retirement' }]).length, 0);
    eq(P.goals(null).length, 0);
    eq(P.goals('nope', { today: TODAY }).length, 0);
    return '1 non-fire goal of 2 · null-safe';
  });

  check('calendar-invalid ISO dates are not echoed as target dates', function () {
    const r = paced([goal({
      targetDate: '2026-02-30', months: 7, monthlyContribution: 1000
    })])[0];
    eq(r.targetDate, null);
    eq(r.months, 7);
    return 'invalid date discarded · month fallback kept';
  });

  check('stamped target dates pace exactly like their strict calendar days', function () {
    const strict = paced([goal({ targetDate: '2027-05-15' })])[0];
    const stamped = paced([goal({ targetDate: '2027-05-15T23:30:00+05:30' })])[0];
    eq(stamped.months, strict.months);
    eq(stamped.targetDate, '2027-05-15');
    const invalid = paced([goal({
      targetDate: '2027-02-30T00:00:00Z', months: 7, monthlyContribution: 1000
    })])[0];
    eq(invalid.targetDate, null);
    eq(invalid.months, 7);
    return stamped.months + ' months · canonical target · impossible stamp discarded';
  });

  check('all six statuses are reachable with deterministic inputs', function () {
    const cases = [
      [goal({ saved: 120000, monthlyContribution: 0 }), 'met'],
      [goal({ targetAmount: 0, saved: 5000 }), 'no-target'],
      [goal({ saved: 1000, targetDate: '2025-01-01' }), 'overdue'],
      [goal({ monthlyContribution: 0, annualRate: 0 }), 'no-plan'],
      [goal({ targetAmount: 100000, monthlyContribution: 10000, annualRate: 0 }), 'on-track'],
      [goal({ targetAmount: 200000, monthlyContribution: 5000, annualRate: 0 }), 'behind']
    ];
    cases.forEach(function (pair) {
      eq(paced([pair[0]])[0].status, pair[1]);
    });
    return cases.map(function (pair) { return pair[1]; }).join(', ');
  });

  check('negative and non-finite values sanitise to zero; numeric strings parse', function () {
    const r = paced([goal({
      targetAmount: -5, saved: -10, monthlyContribution: Infinity,
      annualRate: -2, months: -3, targetDate: 'bad-date'
    })])[0];
    eq(r.target, 0);
    eq(r.saved, 0);
    eq(r.monthly, 0);
    eq(r.annualRate, 8);
    eq(r.months, 0);
    eq(r.lumpSumRequired, 0);
    eq(r.status, 'no-target');
    const strings = paced([goal({
      targetAmount: '50000', saved: '1000', monthlyContribution: '2000', annualRate: '0'
    })], { annualRate: '12' })[0];
    eq(strings.target, 50000);
    eq(strings.saved, 1000);
    eq(strings.monthly, 2000);
    eq(strings.annualRate, 0);
    return 'bad values → 0 · numeric strings accepted';
  });

  check('explicit zero saved or monthly values do not fall back to corpus/SIP', function () {
    const r = paced([{
      kind: 'savings', name: 'Zero preferred', targetAmount: 100000,
      saved: 0, corpus: 50000, monthlyContribution: 0, monthlySip: 9000,
      months: 12, annualRate: 0
    }])[0];
    eq(r.saved, 0);
    eq(r.monthly, 0);
    eq(r.projectedValue, 0);
    eq(r.status, 'no-plan');
    return 'saved:0 and monthlyContribution:0 win over fallbacks';
  });

  check('junk goal keys never leak; name and kind are truncated strings', function () {
    const junk = {
      kind: { nested: true },
      name: { toString: function () { return 'x'.repeat(120); } },
      targetAmount: 100000, saved: 0, monthlyContribution: 0, months: 12,
      id: 'secret-id', email: 'private@example.com', meta: { secret: 123 }
    };
    const r = paced([junk])[0];
    eq(typeof r.name, 'string');
    eq(r.name.length, 80);
    eq(r.kind, 'other');
    const text = JSON.stringify(r);
    ['secret-id', 'private@example.com', '"meta"', '"id"', '"email"'].forEach(function (needle) {
      ok(text.indexOf(needle) === -1, 'junk key leaked: ' + needle);
    });
    eq(JSON.stringify(Object.keys(r).sort()), JSON.stringify(GOAL_KEYS));
    return '13 allow-listed fields · 80-char strings';
  });

  check('goals(), runway() and plan() never mutate their inputs', function () {
    const goalsInput = [goal({ name: 'Home' })];
    const accountsInput = [
      { name: 'Bank', type: 'bank', balance: 100000 },
      { name: 'Fund', type: 'investment', balance: 500000 }
    ];
    const planInput = {
      goals: goalsInput, accounts: accountsInput, monthlyOutflow: 20000,
      targetMonths: 6, today: TODAY
    };
    const before = [goalsInput, accountsInput, planInput].map(JSON.stringify);
    P.goals(goalsInput, { today: TODAY });
    P.runway({ accounts: accountsInput, monthlyOutflow: 20000 });
    P.plan(planInput);
    eq(JSON.stringify(goalsInput), before[0]);
    eq(JSON.stringify(accountsInput), before[1]);
    eq(JSON.stringify(planInput), before[2]);
    return 'all three inputs unchanged';
  });

  check('runway counts positive bank and cash balances only', function () {
    const r = P.runway({
      accounts: [
        { type: 'bank', balance: 100000 },
        { type: 'cash', balance: 5000 },
        { type: 'BANK', balance: 25000 }
      ],
      monthlyOutflow: 20000, targetMonths: 6
    });
    eq(r.liquidBalance, 130000);
    eq(r.cashAccountCount, 3);
    eq(r.monthlyOutflow, 20000);
    eq(r.targetBalance, 120000);
    eq(r.gap, 0);
    eq(r.monthsCovered, 6.5);
    eq(r.status, 'covered');
    eq(JSON.stringify(Object.keys(r).sort()), JSON.stringify(RUNWAY_KEYS));
    return '₹130000 liquid · 6.5 months covered';
  });

  check('runway excludes investment, credit, loan, negative, zero and unknown', function () {
    const r = P.runway({
      accounts: [
        { type: 'investment', balance: 900000 },
        { type: 'credit', balance: 50000 },
        { type: 'loan', balance: 200000 },
        { type: 'bank', balance: -100 },
        { type: 'cash', balance: 0 },
        { type: 'unknown', balance: 10000 },
        { type: 'constructor', balance: 7777 },
        { type: 'bank', balance: '1250.50' }
      ],
      monthlyOutflow: 10000, targetMonths: 6
    });
    eq(r.liquidBalance, 1250.5);
    eq(r.cashAccountCount, 1);
    eq(r.targetBalance, 60000);
    eq(r.gap, 58749.5);
    eq(r.monthsCovered, 0.1);
    eq(r.status, 'partial');
    const noCash = P.runway({
      accounts: [{ type: 'investment', balance: 900000 }],
      monthlyOutflow: 10000
    });
    eq(noCash.liquidBalance, 0);
    eq(noCash.cashAccountCount, 0);
    eq(noCash.status, 'none');
    return '₹1250.50 liquid · no net-worth fallback';
  });

  check('zero outflow gives null monthsCovered, needs-outflow and no NaN', function () {
    const r = P.runway({
      accounts: [{ type: 'bank', balance: 50000 }], monthlyOutflow: 0, targetMonths: 6
    });
    eq(r.monthsCovered, null);
    eq(r.status, 'needs-outflow');
    eq(r.targetBalance, 0);
    eq(r.gap, 0);
    const text = JSON.stringify(r);
    ok(text.indexOf('NaN') === -1 && text.indexOf('Infinity') === -1,
      'non-finite value leaked: ' + text);
    return 'null coverage · finite totals';
  });

  check('rounded month coverage never hides a real cash gap', function () {
    const r = P.runway({
      accounts: [{ type: 'bank', balance: 119999 }],
      monthlyOutflow: 20000, targetMonths: 6
    });
    eq(r.monthsCovered, 6);
    eq(r.gap, 1);
    eq(r.status, 'partial');
    return 'displays 6 months but still reports ₹1 gap';
  });

  check('targetMonths clamps to 1..60; invalid or missing defaults to 6', function () {
    eq(P.runway({ monthlyOutflow: 1000, targetMonths: 0 }).targetMonths, 1);
    eq(P.runway({ monthlyOutflow: 1000, targetMonths: -4 }).targetMonths, 1);
    eq(P.runway({ monthlyOutflow: 1000, targetMonths: 999 }).targetMonths, 60);
    eq(P.runway({ monthlyOutflow: 1000, targetMonths: 2.9 }).targetMonths, 2);
    eq(P.runway({ monthlyOutflow: 1000, targetMonths: 'abc' }).targetMonths, 6);
    eq(P.runway({ monthlyOutflow: 1000 }).targetMonths, 6);
    return '0 → 1 · 999 → 60 · invalid → 6';
  });

  check('annualRate override flows into goals and the first note', function () {
    const base = P.plan({ goals: [goal()], today: TODAY });
    eq(base.goals[0].annualRate, 8);
    ok(base.notes[0].indexOf('constant 8% annual return') > -1, 'default rate note missing');
    const custom = P.plan({
      goals: [{ kind: 'savings', name: 'SIP goal', targetAmount: 100000,
        monthlySip: 1000, months: 12 }],
      annualRate: 12, today: TODAY
    });
    eq(custom.goals[0].annualRate, 12);
    eq(custom.notes[0],
      'Assumes a constant 12% annual return for goals without a saved rate. Returns are not guaranteed.');
    eq(paced([goal({ annualRate: 5 })], { annualRate: 12 })[0].annualRate, 5);
    return '8% default · 12% override · goal rate wins';
  });

  check('plan() combines goals, runway and four static notes', function () {
    const p = P.plan({
      today: TODAY,
      goals: [goal({
        name: 'Trip', targetAmount: 50000, saved: 10000,
        monthlyContribution: 2000, targetDate: '2027-11-26'
      })],
      accounts: [{ name: 'Savings', type: 'bank', balance: 120000 }],
      monthlyOutflow: 20000, targetMonths: 6
    });
    eq(JSON.stringify(Object.keys(p).sort()), JSON.stringify(['goals', 'notes', 'runway']));
    eq(p.goals.length, 1);
    eq(p.goals[0].name, 'Trip');
    eq(p.goals[0].months, 12);
    eq(p.runway.liquidBalance, 120000);
    eq(p.runway.status, 'covered');
    eq(p.notes.length, 4);
    eq(p.notes[1],
      'Runway counts bank and cash account balances only. Investments, loans and credit cards are excluded.');
    eq(p.notes[2],
      'Monthly outflow starts from saved expenses plus saved loan EMIs; editing it here is a local what-if and is not saved.');
    eq(p.notes[3], 'Planning estimate based on your saved data.');
    eq(P.plan(null).goals.length, 0);
    eq(P.plan(null).runway.targetMonths, 6);
    return '1 goal · ₹120000 runway · 4 notes';
  });

  check('overdue goals report lump sum, met goals do not', function () {
    const overdue = paced([goal({
      targetAmount: 100000, saved: 10000, targetDate: '2025-01-01'
    })])[0];
    eq(overdue.status, 'overdue');
    eq(overdue.requiredMonthlySip, 0);
    eq(overdue.lumpSumRequired, 90000);
    const met = paced([goal({
      targetAmount: 100000, saved: 100000, targetDate: '2025-01-01'
    })])[0];
    eq(met.status, 'met');
    eq(met.requiredMonthlySip, 0);
    eq(met.lumpSumRequired, 0);
    return '₹90000 lump sum · funded goal stays met';
  });

  check('hostile numeric inputs never leak NaN or Infinity into plan()', function () {
    const p = P.plan({
      goals: [{
        name: 'x', targetAmount: NaN, saved: Infinity, corpus: -Infinity,
        monthlyContribution: -1, months: NaN, annualRate: -1
      }],
      accounts: [{ type: 'bank', balance: NaN }],
      monthlyOutflow: Infinity
    });
    const text = JSON.stringify(p);
    ok(text.indexOf('NaN') === -1 && text.indexOf('Infinity') === -1,
      'non-finite value leaked: ' + text);
    eq(p.goals[0].status, 'no-target');
    eq(p.runway.status, 'needs-outflow');
    return 'all outputs finite';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
