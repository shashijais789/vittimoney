// Pure allocation-check tests. No clock, DOM state, storage or network calls.
(function () {
  'use strict';

  const results = [];
  const EXPECTED_CHECKS = 23;
  const OUTPUT_KEYS = 'buckets,classifiedTotal,hasClassifiedAssets,loanContext,message,nudge,profileFromSnapshot,riskProfile,unscored';
  const BUCKET_KEYS = 'amount,key,label,pct,status,targetMax,targetMin';
  const EMPTY_MESSAGE = 'No classified assets yet. Add accounts or holdings to see an illustrative mix.';
  const MIX_MESSAGE = 'Illustrative ranges only — use them as a review guide.';
  const ORDER = 'emergency,taxSavings,debtFunds,equity';
  const LABELS = 'Emergency fund | Tax-saving | Debt funds | Equity';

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

  function eq(actual, expected, message) {
    if (actual !== expected) {
      throw new Error((message || 'equality failed') + ': expected ' +
        JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
    }
    return 'ok';
  }

  function bucket(out, index) {
    ok(Array.isArray(out.buckets) && out.buckets[index], 'bucket missing at index ' + index);
    return out.buckets[index];
  }

  const account = (type, balance) => ({ type, balance });
  const holding = (type, currentValue) => ({ type, currentValue });
  const ladder = (rows) => rows.map(function (row) { return { bucket: row[0], weight: row[1] }; });
  const regularLadder = ladder([
    ['emergency', 10], ['taxSavings', 25], ['debtRepayment', 15], ['debtFunds', 15], ['equity', 35]
  ]);

  const C = window.VMAllocationCheck;

  check('module exposes a pure build API with the locked output shape', function () {
    ok(!!C && typeof C.build === 'function', 'window.VMAllocationCheck.build missing');
    eq(Object.keys(C).sort().join(','), 'build', 'unexpected API surface');
    const out = C.build({});
    eq(Object.keys(out).sort().join(','), OUTPUT_KEYS, 'unexpected output keys');
    eq(out.buckets.map(function (item) { return item.key; }).join(','), ORDER, 'bucket order wrong');
    eq(Object.keys(bucket(out, 0)).sort().join(','), BUCKET_KEYS, 'bucket keys wrong');
    eq(out.buckets.map(function (item) { return item.label; }).join(' | '), LABELS, 'labels wrong');
    return 'build · 9 output fields · 4 fixed buckets';
  });

  check('risk profile falls back safely and flags valid snapshots', function () {
    const missing = C.build({});
    eq(missing.riskProfile, 'regular', 'missing profile should fall back');
    eq(missing.profileFromSnapshot, false, 'missing profile must not be flagged as snapshot');
    const invalid = C.build({ riskProfile: 'balanced' });
    eq(invalid.riskProfile, 'regular', 'invalid profile should fall back');
    eq(invalid.profileFromSnapshot, false, 'invalid profile must not be flagged');
    ['conservative', 'regular', 'aggressive'].forEach(function (profile) {
      const out = C.build({ riskProfile: profile });
      eq(out.riskProfile, profile, 'valid profile lost');
      eq(out.profileFromSnapshot, true, 'valid profile should be flagged');
    });
    const spaced = C.build({ riskProfile: ' Conservative ' });
    eq(spaced.riskProfile, 'conservative', 'trimmed profile not accepted');
    eq(spaced.profileFromSnapshot, true, 'trimmed valid profile should be flagged');
    return 'regular fallback · three valid profiles';
  });

  check('bank and cash accounts feed the emergency bucket', function () {
    const out = C.build({
      riskProfile: 'regular',
      accounts: [
        account('savings', 100), account('', 20), account('cash', 5),
        account('credit', 500), account('loan', 700)
      ]
    });
    eq(bucket(out, 0).amount, 125, 'positive non-credit accounts should sum');
    eq(out.classifiedTotal, 125, 'classified total wrong');
    eq(bucket(out, 1).amount, 0, 'tax bucket should be empty');
    eq(bucket(out, 2).amount, 0, 'debt bucket should be empty');
    eq(bucket(out, 3).amount, 0, 'equity bucket should be empty');
    return '₹125 emergency · credit and loan accounts excluded';
  });

  check('cash holdings feed the emergency bucket', function () {
    const out = C.build({ holdings: [holding('cash', 40)] });
    eq(bucket(out, 0).amount, 40, 'cash holding not classified as emergency');
    eq(out.classifiedTotal, 40, 'classified total wrong');
    eq(out.unscored, 0, 'cash must not be unscored');
    return '₹40 cash holding in emergency';
  });

  check('EPF, PPF, NPS and ELSS holdings feed tax-saving', function () {
    const out = C.build({
      holdings: [
        holding('epf', 10), holding('ppf', 20), holding('nps', 30), holding('elss', 40)
      ]
    });
    eq(bucket(out, 1).amount, 100, 'tax-saving holdings should sum');
    eq(out.classifiedTotal, 100, 'classified total wrong');
    eq(bucket(out, 0).amount, 0, 'emergency should stay empty');
    return '₹100 across four tax-saving types';
  });

  check('debt holdings feed debt funds', function () {
    const out = C.build({ holdings: [holding('debt', 60)] });
    eq(bucket(out, 2).amount, 60, 'debt holding not classified');
    eq(bucket(out, 3).amount, 0, 'equity should stay empty');
    eq(out.classifiedTotal, 60, 'classified total wrong');
    return '₹60 debt funds';
  });

  check('equity holdings feed equity', function () {
    const out = C.build({ holdings: [holding('equity', 80)] });
    eq(bucket(out, 3).amount, 80, 'equity holding not classified');
    eq(bucket(out, 2).amount, 0, 'debt should stay empty');
    eq(out.classifiedTotal, 80, 'classified total wrong');
    return '₹80 equity';
  });

  check('loan principal is context only and never classified', function () {
    const out = C.build({
      accounts: [account('savings', 100)],
      loans: [{ principal: 5000, balances: [100, 200] }, { principal: -3 }, { principal: '0' }]
    });
    eq(out.loanContext, 5000, 'loan context should total positive principals');
    eq(out.classifiedTotal, 100, 'loan principal leaked into classified assets');
    eq(bucket(out, 0).amount, 100, 'emergency should only hold the account');
    eq(out.unscored, 0, 'loan balances must not be unscored assets');
    const loanOnly = C.build({ loans: [{ principal: 900 }] });
    eq(loanOnly.hasClassifiedAssets, false, 'a loan alone must not create classified assets');
    eq(loanOnly.classifiedTotal, 0, 'loan-only classified total should be zero');
    eq(loanOnly.loanContext, 900, 'loan-only context wrong');
    return '₹5000 context · ₹100 classified';
  });

  check('gold, other and unknown holdings are unscored only', function () {
    const out = C.build({
      holdings: [holding('gold', 12.5), holding('other', 7.25), holding('unknown', 0.25)]
    });
    eq(out.unscored, 20, 'unscored total should sum other holdings');
    eq(out.classifiedTotal, 0, 'unscored holdings must not be classified');
    out.buckets.forEach(function (item) {
      eq(item.amount, 0, item.key + ' should stay empty');
    });
    return '₹20 unscored · no bucket changed';
  });

  check('malformed and negative values are ignored', function () {
    const out = C.build({
      riskProfile: 'regular',
      accounts: [
        null, 'x', 3, account('credit', 1), account('savings', -1), account('savings', NaN),
        account('savings', Infinity), account('savings', true), account('savings', {}),
        { balance: '  ' }, account('savings', '12.5')
      ],
      holdings: [
        null, holding('equity', -5), holding('equity', NaN), holding('gold', Infinity),
        holding('debt', '8')
      ],
      loans: [null, { principal: -1 }, { principal: Infinity }, { principal: '4.5' }, { principal: false }],
      allocation: [
        null, { bucket: 'equity', weight: -1 }, { bucket: 'emergency', weight: '40' },
        { bucket: 'equity', weight: 60 }
      ]
    });
    eq(bucket(out, 0).amount, 12.5, 'valid account balance lost');
    eq(bucket(out, 2).amount, 8, 'valid debt holding lost');
    eq(bucket(out, 3).amount, 0, 'negative equity weight should not classify anything');
    eq(out.classifiedTotal, 20.5, 'classified total wrong');
    eq(out.unscored, 0, 'non-finite gold should be ignored');
    eq(out.loanContext, 4.5, 'valid numeric-string principal lost');
    return 'bad rows skipped · ₹20.5 classified';
  });

  check('supplied ladder weights are rescaled after excluding debtRepayment', function () {
    const out = C.build({
      riskProfile: 'regular',
      allocation: regularLadder
    });
    const expected = [
      [1.8, 21.8], [19.4, 39.4], [7.6, 27.6], [31.2, 51.2]
    ];
    out.buckets.forEach(function (item, index) {
      eq(item.targetMin, expected[index][0], item.key + ' targetMin wrong');
      eq(item.targetMax, expected[index][1], item.key + ' targetMax wrong');
    });
    return '85% kept weights rescaled to 100 · debtRepayment excluded';
  });

  check('invalid or empty ladders fall back to equal 25% targets', function () {
    const ladders = [
      undefined, null, [], [null], 'regular',
      [{ bucket: 'debtRepayment', weight: 100 }],
      [{ bucket: 'equity', weight: -5 }],
      [{ bucket: 'emergency', weight: NaN }]
    ];
    ladders.forEach(function (raw) {
      const out = C.build({ allocation: raw });
      out.buckets.forEach(function (item) {
        eq(item.targetMin, 15, item.key + ' fallback min wrong');
        eq(item.targetMax, 35, item.key + ' fallback max wrong');
      });
    });
    return '8 invalid ladder shapes · 15–35 fallback band';
  });

  check('negative weights are dropped and remaining weights rescaled', function () {
    const out = C.build({
      allocation: ladder([
        ['emergency', -5], ['taxSavings', '20'], ['debtFunds', 0],
        ['equity', 60], ['unknown', 999], ['debtRepayment', 500]
      ])
    });
    const expected = [
      [0, 10], [15, 35], [0, 10], [65, 85]
    ];
    out.buckets.forEach(function (item, index) {
      eq(item.targetMin, expected[index][0], item.key + ' min wrong');
      eq(item.targetMax, expected[index][1], item.key + ' max wrong');
    });
    return '20/0/60 keeps the zero · negative and unknown dropped';
  });

  check('a bucket inside the +-10 band is within, boundaries included', function () {
    const out = C.build({
      accounts: [account('savings', 15)],
      holdings: [holding('epf', 35), holding('debt', 25), holding('equity', 25)]
    });
    eq(out.classifiedTotal, 100, 'fixture total wrong');
    eq(out.buckets.map(function (item) { return item.pct; }).join(','), '15,35,25,25', 'pcts wrong');
    out.buckets.forEach(function (item) {
      eq(item.status, 'within', item.key + ' should be within at its boundary');
    });
    return '15% and 35% boundaries are within';
  });

  check('statuses mark below, within and above correctly', function () {
    const out = C.build({
      accounts: [account('savings', 10)],
      holdings: [holding('epf', 25), holding('debt', 40), holding('equity', 25)]
    });
    eq(out.buckets.map(function (item) { return item.status; }).join(','),
      'below,within,above,within', 'statuses wrong');
    eq(bucket(out, 0).targetMin, 15, 'fallback min wrong');
    eq(bucket(out, 2).targetMax, 35, 'fallback max wrong');
    return 'below · within · above · within';
  });

  check('nudge names the first out-of-range bucket in fixed order', function () {
    const later = C.build({
      accounts: [account('savings', 25)],
      holdings: [holding('epf', 40), holding('debt', 10), holding('equity', 25)]
    });
    eq(later.nudge,
      'Tax-saving is above the illustrative range — review whether this matches your profile.',
      'tax-saving nudge wrong');
    const earlier = C.build({
      accounts: [account('savings', 10)],
      holdings: [holding('epf', 40), holding('debt', 10), holding('equity', 40)]
    });
    eq(earlier.nudge,
      'Emergency fund is below the illustrative range — review whether this matches your profile.',
      'emergency should win the nudge');
    return 'Tax-saving above · Emergency fund below';
  });

  check('nudge is null when every bucket is within range', function () {
    const out = C.build({
      accounts: [account('savings', 25)],
      holdings: [holding('epf', 25), holding('debt', 25), holding('equity', 25)]
    });
    eq(out.hasClassifiedAssets, true, 'fixture should have classified assets');
    eq(out.nudge, null, 'all-within mix should not be nudged');
    eq(out.message, MIX_MESSAGE, 'mix message wrong');
    return 'balanced mix · no nudge';
  });

  check('empty state uses the honest message and no nudge', function () {
    const out = C.build({
      riskProfile: 'aggressive',
      holdings: [holding('gold', 50)],
      loans: [{ principal: 100 }]
    });
    eq(out.hasClassifiedAssets, false, 'empty state should have no classified assets');
    eq(out.classifiedTotal, 0, 'empty classified total wrong');
    eq(out.message, EMPTY_MESSAGE, 'empty message wrong');
    eq(out.nudge, null, 'empty state must not nudge');
    eq(out.unscored, 50, 'unscored should still be reported');
    eq(out.loanContext, 100, 'loan context should still be reported');
    eq(out.profileFromSnapshot, true, 'valid profile should still be flagged');
    out.buckets.forEach(function (item) {
      eq(item.amount, 0, item.key + ' amount should be zero');
      eq(item.pct, 0, item.key + ' pct should be zero');
    });
    return 'no classified assets · no nudge';
  });

  check('hostile getters and proxies are treated as absent', function () {
    function hostile(fields) {
      const obj = {};
      fields.forEach(function (field) {
        Object.defineProperty(obj, field, {
          enumerable: true,
          get: function () { throw new Error('hostile ' + field); }
        });
      });
      return obj;
    }
    const bad = hostile(['type', 'balance', 'currentValue', 'principal', 'bucket', 'weight', 'id', 'note']);
    const proxyArray = new Proxy([account('cash', 999)], {
      get: function (target, prop) {
        if (prop === 'length') throw new Error('hostile length');
        return Reflect.get(target, prop);
      }
    });
    const out = C.build({
      riskProfile: bad,
      accounts: proxyArray,
      holdings: [bad, holding('cash', 25)],
      loans: [bad, { principal: 75 }],
      allocation: [bad, { bucket: 'emergency', weight: 50 }, { bucket: 'equity', weight: 50 }]
    });
    eq(out.riskProfile, 'regular', 'hostile profile should fall back');
    eq(out.profileFromSnapshot, false, 'hostile profile must not be flagged');
    eq(out.buckets[0].amount, 25, 'valid holding should survive hostile rows');
    eq(out.loanContext, 75, 'valid loan should survive hostile rows');
    eq(out.unscored, 0, 'hostile note must not become an asset');
    eq(out.classifiedTotal, 25, 'hostile array should add nothing');

    const top = {};
    ['accounts', 'holdings', 'loans', 'allocation', 'riskProfile'].forEach(function (field) {
      Object.defineProperty(top, field, {
        enumerable: true,
        get: function () { throw new Error('hostile ' + field); }
      });
    });
    const empty = C.build(top);
    eq(empty.classifiedTotal, 0, 'hostile top-level input should be empty');
    eq(empty.riskProfile, 'regular', 'hostile top-level profile fallback wrong');
    eq(empty.nudge, null, 'hostile top-level input should not nudge');
    return 'nested getters, top-level getters and array proxy survived';
  });

  check('repeated builds are identical and the input is never mutated', function () {
    const frozen = Object.freeze({
      riskProfile: 'regular',
      accounts: Object.freeze([Object.freeze(account('savings', 100.005))]),
      holdings: Object.freeze([Object.freeze(holding('gold', 0.004))]),
      loans: Object.freeze([Object.freeze({ principal: 500, balances: Object.freeze([400]) })]),
      allocation: Object.freeze([
        Object.freeze({ bucket: 'emergency', weight: 50 }),
        Object.freeze({ bucket: 'equity', weight: 50 })
      ])
    });
    const snapshot = JSON.stringify(frozen);
    const first = C.build(frozen);
    const second = C.build(frozen);
    eq(JSON.stringify(first), JSON.stringify(second), 'same input produced different output');
    eq(JSON.stringify(frozen), snapshot, 'input was mutated');
    return 'two identical runs · frozen input unchanged';
  });

  check('money rounds to 2dp and percentages to 1dp', function () {
    const rounded = C.build({
      accounts: [account('savings', 100.005)],
      holdings: [holding('gold', 0.004)],
      loans: [{ principal: 0.005 }]
    });
    eq(bucket(rounded, 0).amount, 100.01, 'money should round to 2dp');
    eq(rounded.unscored, 0, 'tiny unscored value should round to zero');
    eq(rounded.loanContext, 0.01, 'loan context should round to 2dp');
    eq(rounded.classifiedTotal, 100.01, 'classified total should round to 2dp');
    const thirds = C.build({
      accounts: [account('savings', 1)],
      holdings: [holding('epf', 2)]
    });
    eq(bucket(thirds, 0).pct, 33.3, 'pct should round to 1dp');
    eq(bucket(thirds, 1).pct, 66.7, 'pct should round to 1dp');
    return '₹100.01 · 33.3% / 66.7%';
  });

  check('output carries no buy, sell or advice language beyond the fixed note', function () {
    const out = C.build({
      accounts: [account('savings', 10)],
      riskProfile: 'regular'
    });
    const copy = JSON.parse(JSON.stringify(out));
    delete copy.message;
    const text = JSON.stringify(copy).toLowerCase();
    ['buy', 'sell', 'should', 'advice', 'return', 'recommend', 'must'].forEach(function (word) {
      ok(text.indexOf(word) === -1, 'banned advice word found: ' + word);
    });
    eq(out.message, MIX_MESSAGE, 'message must be the exact fixed note');
    return 'nudge is review-only · fixed note preserved';
  });

  check('output carries no names, ids, notes or source fields', function () {
    const out = C.build({
      riskProfile: 'regular',
      accounts: [{ id: 'acc-77', name: 'HDFC Savings', type: 'savings', balance: 100, note: 'private note' }],
      holdings: [{ id: 'h-9', type: 'epf', currentValue: 50, note: 'PAN123' }],
      loans: [{ id: 'loan-9', principal: 200, note: 'bank branch' }],
      allocation: [
        { bucket: 'emergency', weight: 50, note: 'from calculator' },
        { bucket: 'equity', weight: 50 }
      ]
    });
    const text = JSON.stringify(out);
    ['acc-77', 'HDFC', 'private note', 'h-9', 'PAN123', 'loan-9', 'bank branch', 'from calculator']
      .forEach(function (term) {
        ok(text.indexOf(term) === -1, 'sensitive value leaked: ' + term);
      });
    ['id', 'name', 'note', 'principal', 'balance', 'currentValue', 'weight', 'bucket', 'accountName']
      .forEach(function (field) {
        ok(text.indexOf('"' + field + '"') === -1, 'source field leaked: ' + field);
      });
    eq(Object.keys(bucket(out, 0)).sort().join(','), BUCKET_KEYS, 'bucket shape changed');
    return 'allowlisted fields only';
  });

  ok(results.every(function (found) { return found.detail !== 'skip'; }), 'a check was skipped');
  eq(new Set(results.map(function (found) { return found.name; })).size, results.length, 'duplicate check names');
  eq(results.length, EXPECTED_CHECKS, 'test registry changed');

  const passed = results.filter(function (found) { return found.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map(function (found) {
    return '<p><strong style="color:var(--' + (found.ok ? 'positive' : 'negative') + ')">' +
      (found.ok ? 'PASS' : 'FAIL') + '</strong> · ' + found.name + '<br><span class="dash-card-sub">' +
      found.detail + '</span></p>';
  }).join('');
})();
