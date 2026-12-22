// Pure alert-engine tests. Every case pins today so no test reads the real clock.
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

  const A = window.VMAlerts;
  const TODAY = '2026-11-26';
  const expense = (amount, date, category, note) => ({ type: 'expense', amount, date, category, note });
  const find = (result, id) => result.alerts.find((alert) => alert.id === id);
  const money = (value) => '₹' + Math.round(value).toLocaleString('en-IN');
  const history = (category, amount, note) => ['08', '09', '10'].map((month) => (
    expense(amount, '2026-' + month + '-10', category, note + ' ' + month)
  ));

  check('empty input is deterministic and raises nothing', function () {
    const result = A.collect({ today: TODAY });
    ok(result.generatedAt === TODAY, 'generatedAt wrong: ' + result.generatedAt);
    ok(result.count === 0 && result.alerts.length === 0, 'expected no alerts');
    ok(JSON.stringify(result.summary) === JSON.stringify({
      total: 0, critical: 0, warn: 0, byType: { budget: 0, cashflow: 0, spike: 0, goal: 0 }
    }), 'empty summary wrong: ' + JSON.stringify(result.summary));
    return 'no alerts · fixed generatedAt';
  });

  check('budget warns at 80%, turns critical above 100% and ignores zero limits', function () {
    const result = A.collect({
      today: TODAY,
      budget: { limits: { food: 1000, transport: 1000, bills: 0 } },
      transactions: [
        expense(800, '2026-11-01', 'food', 'Groceries'),
        expense(1010, '2026-11-02', 'transport', 'Fuel'),
        expense(500, '2026-11-03', 'bills', 'Uncapped bill')
      ]
    });
    const budgetAlerts = result.alerts.filter((alert) => alert.type === 'budget');
    ok(budgetAlerts.length === 2, 'expected two budget alerts: ' + budgetAlerts.map((a) => a.id).join(','));
    const food = find(result, 'budget:food');
    const transport = find(result, 'budget:transport');
    ok(food.severity === 'warn' && food.title === 'Food & dining nearing budget limit', '80% should warn');
    ok(food.metrics.limit === 1000 && food.metrics.actual === 800 && food.metrics.pct === 80, 'food metrics wrong');
    ok(food.detail.indexOf(money(800) + ' of ' + money(1000) + ' (80%)') > -1, 'food detail wrong: ' + food.detail);
    ok(transport.severity === 'critical' && transport.title === 'Transport over budget', '101% should be critical');
    ok(transport.metrics.pct === 101 && transport.metrics.remaining === -10, 'transport metrics wrong');
    ok(!find(result, 'budget:bills'), 'zero limit should not alert');
    ok(budgetAlerts.every((a) => a.href === '#budgetSection' && a.actionLabel === 'Review budget'), 'budget action wrong');
    return '80% warn · 101% critical · uncapped ignored';
  });

  check('projected low balance reports date and days away, and stays quiet with no shortfall', function () {
    const input = {
      today: TODAY,
      transactions: [expense(9200, '2026-11-01', 'food', 'Groceries')],
      accounts: [{ type: 'savings', balance: 100 }]
    };
    const result = A.collect(input);
    ok(result.alerts.length === 1, 'expected only a cash-flow alert: ' + result.alerts.map((a) => a.id).join(','));
    const alert = find(result, 'cashflow:low-balance');
    ok(!!alert, 'low-balance alert missing');
    ok(alert.severity === 'critical' && alert.title === 'Low balance projected', 'severity or title wrong');
    ok(alert.metrics.date === '2026-11-27' && alert.metrics.daysAway === 1, 'date/daysAway wrong: ' + JSON.stringify(alert.metrics));
    ok(alert.metrics.openingBalance === 100 && alert.metrics.endingBalance === -8900 && alert.metrics.safeToSpend === 0, 'forecast metrics wrong');
    ok(alert.detail.indexOf('2026-11-27') > -1 && alert.detail.indexOf('in 1 day') > -1, 'detail wrong: ' + alert.detail);
    ok(alert.href === '#outlookSection' && alert.actionLabel === 'Review outlook', 'cash-flow action wrong');
    const funded = A.collect(Object.assign({}, input, { accounts: [{ type: 'savings', balance: 100000 }] }));
    ok(funded.alerts.length === 0, 'a funded forecast should not alert');
    return 'shortfall on 2026-11-27 · 1 day away · no false alarm when funded';
  });

  check('category spikes need history, ratio and delta, and never leak merchant notes', function () {
    const transactions = []
      .concat(history('food', 1000, 'Food'))
      .concat([expense(5000, '2026-11-10', 'food', 'secret merchant note')])
      .concat(history('shopping', 2000, 'Shopping'))
      .concat([expense(3000, '2026-11-11', 'shopping', 'secret vendor name')])
      .concat(history('transport', 2000, 'Transport'))
      .concat([expense(2000, '2026-11-12', 'transport', 'Fuel')])
      .concat([expense(5000, '2026-11-13', 'bills', 'No history bill')])
      .concat(history('health', 1000, 'Health'))
      .concat([expense(1500, '2026-11-14', 'health', 'Small rise')])
      .concat(history('entertainment', 2000, 'Entertainment'))
      .concat([expense(2500, '2026-11-15', 'entertainment', 'Small ratio')]);
    const result = A.collect({
      today: TODAY, transactions, accounts: [{ type: 'savings', balance: 1000000 }]
    });
    const spikes = result.alerts.filter((alert) => alert.type === 'spike');
    ok(spikes.length === 1, 'expected only the food spike: ' + spikes.map((a) => a.id).join(','));
    ok(spikes[0].id === 'spike:food' && spikes[0].metrics.delta === 4000, 'food spike should rank first');
    ok(spikes[0].metrics.median === 1000 && spikes[0].metrics.ratio === 5, 'median spike metrics wrong');
    ok(spikes[0].metrics.label === 'Food & dining' && spikes[0].title === 'Food & dining spending spike', 'label wrong');
    ok(spikes[0].detail.indexOf(money(5000)) > -1 && spikes[0].detail.indexOf(money(1000)) > -1 &&
      spikes[0].detail.indexOf('400% above the median') > -1 &&
      spikes[0].detail.indexOf('so far this month') > -1 &&
      spikes[0].detail.indexOf('last 3 complete months') > -1, 'spike detail wrong: ' + spikes[0].detail);
    ok(spikes[0].detail.indexOf('average') === -1, 'spike detail must not claim an average');
    ok(JSON.stringify(result).indexOf('secret') === -1, 'merchant note leaked into alerts');
    ok(spikes.every((a) => a.severity === 'warn' && a.href === '#spendingSection' && a.actionLabel === 'Review spending'), 'spike action wrong');
    return 'food only · median 1000 · no merchant text';
  });

  check('spikes use the median of three complete months and keep zero months in the window', function () {
    const spikesFor = (transactions) => A.collect({
      today: TODAY, transactions, accounts: [{ type: 'savings', balance: 1000000 }]
    }).alerts.filter((alert) => alert.type === 'spike');

    const outlier = spikesFor([
      expense(1000, '2026-08-10', 'food', 'Aug'),
      expense(1000, '2026-09-10', 'food', 'Sep'),
      expense(9000, '2026-10-10', 'food', 'Oct'),
      expense(3000, '2026-11-10', 'food', 'Nov')
    ]);
    ok(outlier.length === 1 && outlier[0].metrics.median === 1000 &&
      outlier[0].metrics.ratio === 3, 'median must resist one outlier month: ' + JSON.stringify(outlier));

    const zeroMonth = spikesFor([
      expense(1000, '2026-09-10', 'food', 'Sep'),
      expense(2000, '2026-10-10', 'food', 'Oct'),
      expense(2500, '2026-11-10', 'food', 'Nov')
    ]);
    ok(zeroMonth.length === 1 && zeroMonth[0].metrics.median === 1000, 'a zero-spend month must stay in the window');

    const exact = spikesFor(history('food', 1000, 'Food').concat([
      expense(2000, '2026-11-10', 'food', 'Nov')
    ]));
    ok(exact.length === 0, 'exactly 2x must not alert');

    const justOver = spikesFor(history('food', 1000, 'Food').concat([
      expense(2010, '2026-11-10', 'food', 'Nov')
    ]));
    ok(justOver.length === 1 && justOver[0].metrics.ratio > 2 && justOver[0].metrics.ratio < 2.02,
      'just over 2x should alert: ' + JSON.stringify(justOver));

    const smallDelta = spikesFor(history('food', 400, 'Food').concat([
      expense(900, '2026-11-10', 'food', 'Nov')
    ]));
    ok(smallDelta.length === 0, 'a delta under ₹1,000 must not alert');

    const thin = spikesFor([
      expense(5000, '2026-10-10', 'food', 'Oct'),
      expense(9000, '2026-11-10', 'food', 'Nov')
    ]);
    ok(thin.length === 0, 'one populated prior month and two zero months give a median of zero, so no claim');

    return 'outlier-resistant · zero months counted · strict >2x · ₹1,000 delta floor';
  });

  check('off-pace and passed-target goals alert, funded and FIRE goals are skipped', function () {
    const result = A.collect({
      today: TODAY,
      goals: [
        { id: 'off', name: 'Emergency fund', kind: 'target', targetAmount: 100000, saved: 10000, targetDate: '2027-11-26', monthlyContribution: 1000 },
        { id: 'late', name: 'Laptop', kind: 'target', targetAmount: 50000, saved: 10000, targetDate: '2026-10-26', monthlyContribution: 5000 },
        { id: 'done', name: 'Fully funded', kind: 'target', targetAmount: 10000, saved: 10000, targetDate: '2027-01-01', monthlyContribution: 0 },
        { id: 'fire', name: 'FIRE', kind: 'fire', targetAmount: 100000, saved: 1000, targetDate: '2027-11-26', monthlyContribution: 100 },
        { id: 'pace', name: 'On pace', kind: 'target', targetAmount: 24000, saved: 0, targetDate: '2027-11-26', monthlyContribution: 2000 }
      ]
    });
    ok(result.alerts.length === 2, 'expected two goal alerts: ' + result.alerts.map((a) => a.id).join(','));
    const off = find(result, 'goal:off');
    const late = find(result, 'goal:late');
    ok(off.severity === 'warn' && off.title === 'Emergency fund is off pace', 'off-pace title/severity wrong');
    ok(off.metrics.months === 12 && off.metrics.remaining === 90000 && off.metrics.needed === 7500 && off.metrics.planned === 1000 && off.metrics.pct === 10, 'off-pace metrics wrong: ' + JSON.stringify(off.metrics));
    ok(off.detail.indexOf(money(7500) + '/month') > -1 && off.detail.indexOf(money(1000) + '/month') > -1, 'off-pace detail wrong: ' + off.detail);
    ok(late.severity === 'critical' && late.title === 'Laptop target date passed', 'passed-target title/severity wrong');
    ok(late.metrics.months === 0 && late.metrics.needed === null && late.metrics.remaining === 40000, 'passed-target metrics wrong');
    ok(result.alerts.every((a) => a.href === '#goalsSection' && a.actionLabel === 'Review goals'), 'goal action wrong');
    ok(!result.alerts.some((a) => /Fully funded|FIRE|On pace/.test(a.title)), 'funded/FIRE/on-pace goal should be skipped');
    return 'one off pace · one passed target';
  });

  check('a future goal inside the current month is not reported as passed', function () {
    const result = A.collect({
      today: TODAY,
      goals: [{
        id: 'near', name: 'Trip', targetAmount: 10000, saved: 0,
        targetDate: '2026-12-01', monthlyContribution: 0
      }]
    });
    ok(result.alerts.length === 1, 'expected one near-term alert: ' + result.alerts.map((a) => a.id).join(','));
    const alert = find(result, 'goal:near');
    ok(alert.severity === 'warn' && alert.title === 'Trip target date is close', 'wrong near-term alert: ' + JSON.stringify(alert));
    ok(alert.detail.indexOf('passed') === -1, 'future date must not be called passed: ' + alert.detail);
    ok(alert.metrics.daysLeft === 5, 'daysLeft wrong: ' + alert.metrics.daysLeft);
    return '5 days left · warned without a false passed-date claim';
  });

  check('a fall against three historic months is not a spending spike', function () {
    const result = A.collect({
      today: TODAY,
      transactions: history('food', 9000, 'Food').concat([
        expense(5000, '2026-11-10', 'food', 'November shop')
      ]),
      accounts: [{ type: 'savings', balance: 1000000 }]
    });
    const spikes = result.alerts.filter((alert) => alert.type === 'spike');
    ok(spikes.length === 0, 'a decrease was labelled a spike: ' + JSON.stringify(spikes));
    return '₹5,000 vs a ₹9,000 median · no false spike';
  });

  check('summary counts match a critical-first, type-then-id sort', function () {
    const result = A.collect({
      today: TODAY,
      budget: { limits: { food: 1000, transport: 4000 } },
      transactions: []
        .concat([expense(9200, '2026-11-01', 'food', 'Groceries')])
        .concat([expense(4000, '2026-11-02', 'transport', 'Fuel')])
        .concat(history('food', 1000, 'Food')),
      accounts: [{ type: 'savings', balance: 100 }],
      goals: [
        { id: 'off', name: 'Emergency fund', targetAmount: 100000, saved: 10000, targetDate: '2027-11-26', monthlyContribution: 1000 },
        { id: 'late', name: 'Laptop', targetAmount: 50000, saved: 10000, targetDate: '2026-10-26', monthlyContribution: 5000 }
      ]
    });
    ok(result.count === 6 && result.alerts.length === 6, 'expected six alerts: ' + result.alerts.map((a) => a.id).join(','));
    ok(result.summary.total === 6 && result.summary.critical === 3 && result.summary.warn === 3, 'summary counts wrong: ' + JSON.stringify(result.summary));
    ok(JSON.stringify(result.summary.byType) === JSON.stringify({ budget: 2, cashflow: 1, spike: 1, goal: 2 }), 'byType wrong: ' + JSON.stringify(result.summary.byType));
    ok(result.alerts.map((a) => a.id).join(',') === 'budget:food,cashflow:low-balance,goal:late,budget:transport,spike:food,goal:off', 'sort order wrong: ' + result.alerts.map((a) => a.id).join(','));
    const fields = ['id', 'type', 'severity', 'title', 'detail', 'href', 'actionLabel', 'metrics'];
    ok(result.alerts.every((alert) => fields.every((field) => Object.prototype.hasOwnProperty.call(alert, field))), 'alert shape incomplete');
    return '3 critical · 3 warn · stable order';
  });

  check('cashBalance ignores loan and credit accounts and falls back to net worth', function () {
    const balance = A.cashBalance([
      { type: 'savings', balance: 100 },
      { type: 'loan', balance: 50000 },
      { type: 'credit', balance: 20000 },
      { type: 'checking', balance: 50.126 },
      { type: 'savings', balance: -5 },
      { type: 'savings', balance: 'abc' }
    ]);
    ok(balance === 150.13, 'positive non-debt balances wrong: ' + balance);
    const original = window.VMOverviewMath;
    try {
      ok(A.cashBalance([{ type: 'loan', balance: 10 }]) === 0, 'fallback should be zero without the overview helper');
      window.VMOverviewMath = { netWorth: () => ({ assets: 4321.567 }) };
      ok(A.cashBalance([{ type: 'credit', balance: 999 }]) === 4321.57, 'net-worth fallback wrong');
    } finally {
      if (original === undefined) delete window.VMOverviewMath;
      else window.VMOverviewMath = original;
    }
    return '₹150.13 from cash · ₹4,321.57 fallback';
  });

  check('missing helper globals throw a descriptive error', function () {
    const saved = window.VMInsightMath;
    let message = '';
    try {
      window.VMInsightMath = undefined;
      A.collect({ today: TODAY });
    } catch (error) {
      message = error.message;
    } finally {
      window.VMInsightMath = saved;
    }
    ok(message.indexOf('VMInsightMath') > -1, 'missing helper did not throw clearly: ' + message);
    return 'window.VMInsightMath named in error';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
