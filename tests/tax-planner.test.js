// Pure tax-planner tests. Fixed snapshots and rulesets only; no browser
// storage, network or clock reads. Mirrors tests/finance.test.js.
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

  const P = window.VMTaxPlanner;
  const F = window.VMFinance;
  const RULES = F.getRuleset(F.activeRuleset);
  const SNAPSHOT = {
    ruleset: F.activeRuleset,
    inputs: {
      income: 150000, // monthly by canonical snapshot contract
      salaried: true,
      name: 'Aarav',
      email: 'aarav@example.com',
      pan: 'ABCDE1234F',
      deductions: {
        sec80c: 200000,
        nps80ccd1b: 60000,
        sec80d: 120000,
        homeLoanInterest: 250000,
        educationLoan: 50000,
        donation: 10000,
        savingsInterest: 15000,
        otherDeductions: 5000,
        hraExemption: 60000,
        secretNote: 'private'
      }
    }
  };

  check('compare(): one VMFinance.tax call, exact totals, no input mutation', function () {
    const input = P.buildInput(SNAPSHOT);
    const before = JSON.stringify(input);
    const expected = F.tax(input);
    const original = F.tax;
    let calls = 0;
    let actual;
    try {
      F.tax = function (arg) { calls += 1; return original(arg); };
      actual = P.compare(input);
    } finally {
      F.tax = original;
    }
    eq(calls, 1);
    eq(actual.old.total, expected.old.total);
    eq(actual.new.total, expected.new.total);
    eq(actual.tax, expected.tax);
    eq(JSON.stringify(input), before);
    return '1 call · old ₹' + actual.old.total + ' · new ₹' + actual.new.total;
  });

  check('compare(): both regimes exist with numeric totals and derived fields', function () {
    const r = P.compare(P.buildInput(SNAPSHOT));
    ok(r.old && r.new, 'missing regime result');
    ok(Number.isFinite(r.old.total) && Number.isFinite(r.new.total), 'non-numeric regime total');
    eq(Number.isFinite(r.saving), true);
    eq(r.saving, Math.abs(r.old.total - r.new.total));
    near(r.netMonthlyOld, Math.round((r.annualIncome - r.old.total) / 12), 0);
    near(r.netMonthlyNew, Math.round((r.annualIncome - r.new.total) / 12), 0);
    return 'saving ₹' + r.saving + ' · net ₹' + r.netMonthlyOld + '/₹' + r.netMonthlyNew;
  });

  check('compare(): recommended regime is the lower total', function () {
    const r = P.compare(P.buildInput(SNAPSHOT));
    eq(r.recommended, r.old.total < r.new.total ? 'old' : 'new');
    return r.recommended + ' recommended';
  });

  check('compare(): rebate, marginal relief, surcharge and cess match VMFinance', function () {
    const cases = [
      P.buildInput(SNAPSHOT),
      P.buildInput(null, { annualIncome: 600000 }),   // rebate in both regimes
      P.buildInput(null, { annualIncome: 1300000 }),  // new-regime marginal relief
      P.buildInput(null, { annualIncome: 6000000 })   // surcharge above ₹50 lakh
    ];
    const fields = ['rebate', 'marginalRelief', 'surcharge', 'cess'];
    cases.forEach(function (input) {
      const expected = F.tax(input);
      const actual = P.compare(input);
      ['old', 'new'].forEach(function (regime) {
        fields.forEach(function (key) {
          eq(actual[regime][key], expected[regime][key]);
        });
      });
      ['rebate', 'surcharge', 'cess'].forEach(function (key) {
        eq(actual[key], expected[key]);
      });
      eq(actual.saving, Math.abs(actual.old.total - actual.new.total));
    });
    // Guard against a vacuous pass: each field must be exercised with a nonzero value.
    ok(cases.some((input) => F.tax(input).new.rebate > 0), 'no rebate case exercised');
    ok(cases.some((input) => F.tax(input).new.marginalRelief > 0), 'no marginal-relief case exercised');
    ok(cases.some((input) => F.tax(input).new.surcharge > 0), 'no surcharge case exercised');
    ok(cases.some((input) => F.tax(input).new.cess > 0), 'no cess case exercised');
    return cases.length + ' inputs · all four components verified';
  });

  check('ruleset overrides accept known ids and reject unknown ids', function () {
    const known = Object.keys(F.rulesets);
    ok(known.length > 0, 'VMFinance.rulesets is empty');
    eq(P.buildInput(null, { ruleset: known[0] }).ruleset, known[0]);
    let message = '';
    try {
      P.buildInput(null, { ruleset: 'FY2099_00' });
    } catch (e) {
      message = e.message;
    }
    ok(message.indexOf('unknown ruleset') > -1, 'missing clear unknown-ruleset error: ' + message);
    ok(message.indexOf('FY2099_00') > -1, 'error does not name the rejected id: ' + message);
    ok(known.every((id) => message.indexOf(id) > -1), 'error does not list known ids: ' + message);
    let planMessage = '';
    try {
      P.plan(null, { ruleset: 'FY2099_00' });
    } catch (e) {
      planMessage = e.message;
    }
    eq(planMessage, message);
    return 'known: ' + known.join(', ');
  });

  check('self-employed: utilisation keeps declared/cap but zeroes unused/ratio', function () {
    const rows = P.utilisation(P.buildInput(SNAPSHOT, { salaried: false }));
    eq(rows.length, 5);
    rows.forEach(function (row) {
      eq(row.declared, SNAPSHOT.inputs.deductions[row.key]);
      eq(row.cap, RULES.caps[row.key]);
      eq(row.unused, 0);
      eq(row.ratio, 0);
    });
    const notes = P.plan(SNAPSHOT, { salaried: false }).notes;
    ok(notes.some((n) => n.indexOf('unused headroom and ratios are zero') > -1),
      'self-employed note must match zeroed utilisation rows');
    return '5 rows · declared/cap kept, no implied headroom';
  });

  check('utilisation(): 80C over cap uses 150000 with zero unused', function () {
    const row = P.utilisation(P.buildInput(SNAPSHOT))[0];
    eq(row.key, 'sec80c');
    eq(row.label, 'Section 80C');
    eq(row.cap, 150000);
    eq(row.declared, 200000);
    eq(row.used, 150000);
    eq(row.unused, 0);
    eq(row.ratio, 1);
    eq(row.oldRegimeOnly, true);
    return 'declared ₹200000 → used ₹150000';
  });

  check('utilisation(): NPS row uses caps.nps80ccd1b (50000)', function () {
    const row = P.utilisation(P.buildInput(SNAPSHOT))[1];
    eq(row.key, 'nps80ccd1b');
    eq(row.label, 'NPS · 80CCD(1B)');
    eq(row.cap, RULES.caps.nps80ccd1b);
    eq(row.cap, 50000);
    eq(row.used, 50000);
    eq(row.unused, 0);
    return 'cap ₹' + row.cap;
  });

  check('utilisation(): 80D row uses caps.sec80d (100000)', function () {
    const row = P.utilisation(P.buildInput(SNAPSHOT))[2];
    eq(row.key, 'sec80d');
    eq(row.label, 'Section 80D');
    eq(row.cap, RULES.caps.sec80d);
    eq(row.cap, 100000);
    eq(row.used, 100000);
    eq(row.unused, 0);
    return 'cap ₹' + row.cap;
  });

  check('utilisation(): home-loan row uses caps.homeLoanInterest (200000)', function () {
    const row = P.utilisation(P.buildInput(SNAPSHOT))[3];
    eq(row.key, 'homeLoanInterest');
    eq(row.label, 'Home loan interest');
    eq(row.cap, RULES.caps.homeLoanInterest);
    eq(row.cap, 200000);
    eq(row.used, 200000);
    eq(row.unused, 0);
    return 'cap ₹' + row.cap;
  });

  check('utilisation(): savings-interest row uses caps.savingsInterest (10000)', function () {
    const row = P.utilisation(P.buildInput(SNAPSHOT))[4];
    eq(row.key, 'savingsInterest');
    eq(row.label, 'Savings interest');
    eq(row.cap, RULES.caps.savingsInterest);
    eq(row.cap, 10000);
    eq(row.used, 10000);
    eq(row.unused, 0);
    return 'cap ₹' + row.cap;
  });

  check('self-employed: VMFinance ignores all old-regime deductions', function () {
    const deductions = SNAPSHOT.inputs.deductions;
    const base = { annualIncome: 1800000, salaried: false, regime: 'auto', ruleset: F.activeRuleset };
    const withDeductions = F.tax(Object.assign({}, base, { deductions }));
    const without = F.tax(Object.assign({}, base, { deductions: {} }));
    eq(withDeductions.old.total, without.old.total);
    const built = P.buildInput({ inputs: { income: 150000, salaried: false, deductions } });
    eq(built.salaried, false);
    eq(P.compare(built).old.total, without.old.total);
    ok(P.plan({ inputs: { income: 150000, salaried: false } }).notes.some((n) =>
      n.indexOf('Self-employed mode') === 0), 'self-employed note missing');
    return 'old total ₹' + without.old.total + ' with and without deductions';
  });

  check('ruleset, asOf, status and statusLabel pass through from the active ruleset', function () {
    const built = P.buildInput({ inputs: { income: 50000 } });
    eq(built.ruleset, F.activeRuleset);
    const r = P.compare(built);
    eq(r.ruleset, RULES.id);
    eq(r.asOf, RULES.asOf);
    eq(r.status, RULES.status);
    eq(r.statusLabel, RULES.statusLabel);
    const older = P.plan({ ruleset: 'FY2025_26', inputs: { income: 50000 } });
    eq(older.input.ruleset, 'FY2025_26');
    eq(older.comparison.asOf, F.getRuleset('FY2025_26').asOf);
    eq(P.buildInput({ ruleset: 'FY2025_26', inputs: { income: 50000 } },
      { ruleset: 'FY2026_27' }).ruleset, 'FY2026_27');
    return RULES.id + ' · ' + RULES.asOf + ' · ' + RULES.statusLabel;
  });

  check('null snapshot yields zero income, finite numbers and no throw', function () {
    const plan = P.plan(null);
    eq(plan.input.annualIncome, 0);
    eq(plan.comparison.saving, 0);
    eq(plan.comparison.netMonthlyOld, 0);
    eq(plan.comparison.netMonthlyNew, 0);
    ok(Object.keys(plan.comparison).every((key) => {
      const value = plan.comparison[key];
      return typeof value !== 'number' || Number.isFinite(value);
    }), 'non-finite comparison field');
    ok(plan.rows.every((row) => Number.isFinite(row.used) && Number.isFinite(row.ratio)),
      'non-finite utilisation row');
    ok(JSON.stringify(plan).indexOf('NaN') === -1, 'NaN leaked into output');
    return 'zero income · all finite';
  });

  check('extraSec80c raises declared 80C, never exceeds cap, leaves new tax alone', function () {
    const baseSnapshot = { ruleset: F.activeRuleset, inputs: { income: 100000, deductions: { sec80c: 100000 } } };
    const base = P.plan(baseSnapshot);
    const extra = P.plan(baseSnapshot, { extraSec80c: 100000 });
    eq(extra.extraSec80c, 100000);
    eq(base.rows[0].declared, 100000);
    eq(extra.rows[0].declared, 200000);
    eq(extra.rows[0].used, 150000);
    ok(extra.rows[0].used <= extra.rows[0].cap, 'used 80C exceeded cap');
    eq(extra.comparison.new.total, base.comparison.new.total);
    ok(extra.notes.some((n) => n.indexOf('what-if only') > -1), 'what-if note missing');
    return 'declared ₹200000 → used ₹150000 · new tax ₹' + extra.comparison.new.total;
  });

  check('unknown snapshot and override keys are dropped (PII boundary)', function () {
    const built = P.buildInput(SNAPSHOT, {
      name: 'x', email: 'x', pan: 'x', monthlyIncome: 999, regime: 'old',
      deductions: { secret: 12345, sec80c: 5000 }
    });
    eq(JSON.stringify(Object.keys(built).sort()),
      JSON.stringify(['annualIncome', 'deductions', 'regime', 'ruleset', 'salaried']));
    eq(built.regime, 'auto');
    eq(built.annualIncome, 1800000);
    eq(built.deductions.sec80c, 5000);
    const text = JSON.stringify(built) + JSON.stringify(P.plan(SNAPSHOT, { name: 'x', pan: 'x' }));
    ['Aarav', 'aarav@example.com', 'ABCDE1234F', 'secretNote', '"secret"', '"name"', '"email"', '"pan"']
      .forEach(function (needle) {
        ok(text.indexOf(needle) === -1, 'PII or unknown key leaked: ' + needle);
      });
    eq(Object.keys(built.deductions).length, 9);
    return 'only allow-listed keys survive';
  });

  check('plan() does not mutate the snapshot or overrides', function () {
    const snapshot = {
      ruleset: F.activeRuleset,
      inputs: { income: 80000, deductions: { sec80c: 100000, nps80ccd1b: 20000 } }
    };
    const overrides = { extraSec80c: 50000, deductions: { sec80c: 70000 } };
    const beforeSnapshot = JSON.stringify(snapshot);
    const beforeOverrides = JSON.stringify(overrides);
    const result = P.plan(snapshot, overrides);
    eq(JSON.stringify(snapshot), beforeSnapshot);
    eq(JSON.stringify(overrides), beforeOverrides);
    eq(result.input.deductions.sec80c, 120000);
    eq(result.input.deductions.nps80ccd1b, 20000);
    return 'snapshot and overrides unchanged';
  });

  check('monthly income converts to annual; overrides win and bad values clamp', function () {
    eq(P.buildInput({ inputs: { income: 50000 } }).annualIncome, 600000);
    eq(P.buildInput({ inputs: { income: 50000 } }, { annualIncome: 900000 }).annualIncome, 900000);
    eq(P.buildInput({ inputs: { income: -100 } }).annualIncome, 0);
    eq(P.buildInput(null, { salaried: false }).salaried, false);
    eq(Object.prototype.hasOwnProperty.call(
      P.buildInput(null, { extraSec80c: -25 }), 'extraSec80c'), false);
    eq(P.plan(null, { extraSec80c: -25 }).extraSec80c, 0);
    return '₹50000/mo → ₹600000/yr';
  });

  check('non-finite, negative and unknown deductions sanitise to allow-listed numbers', function () {
    const built = P.buildInput({
      inputs: {
        income: 10000,
        deductions: {
          sec80c: -5, nps80ccd1b: Infinity, sec80d: 'abc',
          homeLoanInterest: '25000', savingsInterest: NaN, arbitrary: 999999
        }
      }
    });
    eq(built.deductions.sec80c, 0);
    eq(built.deductions.nps80ccd1b, 0);
    eq(built.deductions.sec80d, 0);
    eq(built.deductions.homeLoanInterest, 25000);
    eq(built.deductions.savingsInterest, 0);
    eq(Object.prototype.hasOwnProperty.call(built.deductions, 'arbitrary'), false);
    return '9 fixed slots · no arbitrary keys';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
