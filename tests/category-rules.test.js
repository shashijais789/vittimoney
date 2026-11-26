// Pure auto-categorisation tests. Fixed rules and rows only; no test reads the
// clock, storage or network. Mirrors tests/goal-pace.test.js and
// tests/report-builder.test.js.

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

  const R = window.VMCategoryRules;
  const API_KEYS = [
    'CATEGORIES', 'LIMITS', 'applyPlan', 'matchRule', 'normalizeRule',
    'normalizeRules', 'planCategories', 'undoPlan'
  ];
  const RULE_KEYS = [
    'id', 'pattern', 'category', 'type', 'enabled', 'priority', 'createdAt', 'updatedAt'
  ];

  function rule(overrides) {
    return Object.assign({ id: 'r1', pattern: 'swiggy', category: 'food' }, overrides || {});
  }
  function ids(rules) {
    return rules.map((entry) => entry.id).join(',');
  }
  function categories(rows) {
    return JSON.stringify(rows.map((entry) => entry.category));
  }

  check('API exposes exactly eight frozen exports', function () {
    eq(JSON.stringify(Object.keys(R).sort()), JSON.stringify(API_KEYS));
    ok(Object.isFrozen(R), 'API object must be frozen');
    ['normalizeRule', 'normalizeRules', 'matchRule', 'planCategories',
      'applyPlan', 'undoPlan'].forEach(function (name) {
      eq(typeof R[name], 'function');
    });
    return '8 exports · 6 functions';
  });

  check('CATEGORIES and LIMITS are frozen with the exact keys, labels and bounds', function () {
    eq(R.CATEGORIES.length, 8);
    eq(R.CATEGORIES.map((entry) => entry.key).join(','),
      'salary,food,transport,shopping,bills,health,entertainment,other');
    eq(R.CATEGORIES.map((entry) => entry.label).join('|'),
      'Salary|Food & dining|Transport|Shopping|Bills & utilities|Health|Entertainment|Other');
    ok(Object.isFrozen(R.CATEGORIES) && R.CATEGORIES.every(Object.isFrozen),
      'categories and their entries must be frozen');
    ok(Object.isFrozen(R.LIMITS), 'LIMITS must be frozen');
    eq(JSON.stringify(R.LIMITS), JSON.stringify({ pattern: 80, rules: 100, note: 500, priority: 100 }));
    return '8 categories · 4 limits';
  });

  check('normalizeRule returns a fresh fixed-shape object with safe defaults', function () {
    const input = { id: 'r1', pattern: '  Swiggy  ', category: 'food', junk: 'ignored' };
    const before = JSON.stringify(input);
    const out = R.normalizeRule(input);
    eq(JSON.stringify(input), before);
    ok(out !== input, 'normalizeRule must allocate a new object');
    eq(JSON.stringify(Object.keys(out)), JSON.stringify(RULE_KEYS));
    eq(out.id, 'r1');
    eq(out.pattern, 'Swiggy');
    eq(out.category, 'food');
    eq(out.type, 'any');
    eq(out.enabled, true);
    eq(out.priority, 0);
    eq(out.createdAt, '');
    eq(out.updatedAt, '');
    ok(JSON.stringify(out).indexOf('junk') === -1, 'junk key leaked');
    out.pattern = 'changed';
    eq(input.pattern, '  Swiggy  ');
    return '8 allow-listed fields · defaults applied';
  });

  check('normalizeRule trims patterns and enforces length and control-char bounds', function () {
    eq(R.normalizeRule(rule({ pattern: 'x'.repeat(80) })).pattern.length, 80);
    eq(R.normalizeRule(rule({ pattern: '' })), null);
    eq(R.normalizeRule(rule({ pattern: '   ' })), null);
    eq(R.normalizeRule(rule({ pattern: 'x'.repeat(81) })), null);
    eq(R.normalizeRule(rule({ pattern: 123 })), null);
    eq(R.normalizeRule(rule({ pattern: 'bad\u0000rule' })), null);
    eq(R.normalizeRule(rule({ pattern: 'bad\u001Frule' })), null);
    eq(R.normalizeRule(rule({ pattern: 'bad\u007Frule' })), null);
    return '1..80 chars · no control chars';
  });

  check('normalizeRule accepts only exact CATEGORIES keys', function () {
    R.CATEGORIES.forEach(function (entry) {
      eq(R.normalizeRule(rule({ category: entry.key })).category, entry.key);
    });
    eq(R.normalizeRule(rule({ category: 'Food' })), null);
    eq(R.normalizeRule(rule({ category: 'unknown' })), null);
    eq(R.normalizeRule(rule({ category: '' })), null);
    eq(R.normalizeRule(rule({ category: undefined })), null);
    return '8 valid keys · case-sensitive';
  });

  check('normalizeRule defaults invalid type and enabled values', function () {
    ['any', 'income', 'expense'].forEach(function (type) {
      eq(R.normalizeRule(rule({ type })).type, type);
    });
    eq(R.normalizeRule(rule({ type: 'INCOME' })).type, 'any');
    eq(R.normalizeRule(rule({ type: null })).type, 'any');
    eq(R.normalizeRule(rule({ enabled: false })).enabled, false);
    eq(R.normalizeRule(rule({ enabled: 0 })).enabled, true);
    eq(R.normalizeRule(rule({ enabled: 'false' })).enabled, true);
    return '3 types · boolean-only enabled';
  });

  check('normalizeRule rejects out-of-range and non-integer priorities without clamping', function () {
    eq(R.normalizeRule(rule({ priority: 0 })).priority, 0);
    eq(R.normalizeRule(rule({ priority: 100 })).priority, 100);
    [101, -1, 1.5, NaN, Infinity, '5', null].forEach(function (value) {
      eq(R.normalizeRule(rule({ priority: value })).priority, 0);
    });
    return '0 and 100 kept · bad values fall back to 0';
  });

  check('normalizeRule preserves only safe ids and bounded timestamps', function () {
    const out = R.normalizeRule(rule({
      id: 'abc-12_X', createdAt: '2026-01-01T00:00:00Z', updatedAt: 'x'.repeat(80)
    }));
    eq(out.id, 'abc-12_X');
    eq(out.createdAt, '2026-01-01T00:00:00Z');
    eq(out.updatedAt.length, 80);
    ['bad id', 'x'.repeat(81), 'a/b', '', 5, null].forEach(function (value) {
      eq(R.normalizeRule(rule({ id: value })).id, '');
    });
    eq(R.normalizeRule(rule({ createdAt: 'a'.repeat(81) })).createdAt, '');
    eq(R.normalizeRule(rule({ createdAt: 'a\u0001b' })).createdAt, '');
    eq(R.normalizeRule(rule({ updatedAt: 7 })).updatedAt, '');
    return 'id allow-list · 80-char opaque text';
  });

  check('normalizeRule returns null for non-records and null-safe inputs', function () {
    [null, undefined, 'rule', 7, [], true].forEach(function (value) {
      eq(R.normalizeRule(value), null);
    });
    eq(R.normalizeRule({ pattern: 'x', category: 'food' }).id, '');
    return 'no throw on hostile input';
  });

  check('normalizeRules returns a frozen empty array for non-arrays', function () {
    const empty = R.normalizeRules(null);
    ok(Array.isArray(empty) && Object.isFrozen(empty) && empty.length === 0,
      'expected a frozen empty array');
    eq(R.normalizeRules('nope').length, 0);
    eq(R.normalizeRules(undefined).length, 0);
    return 'frozen []';
  });

  check('normalizeRules discards invalid rules, de-duplicates by id and sorts deterministically', function () {
    const list = [
      rule({ id: 'low', pattern: 'zzz', category: 'food', priority: 1 }),
      rule({ id: 'high', pattern: 'a', category: 'salary', priority: 5 }),
      rule({ id: 'mid', pattern: 'bbbb', category: 'bills', priority: 5 }),
      { pattern: 'bad', category: 'nope' },
      rule({ id: 'high', pattern: 'duplicate', category: 'health', priority: 99 }),
      rule({ id: 'low2', pattern: 'alpha', category: 'health', priority: 1 }),
      rule({ id: 'tieA', pattern: 'same', category: 'food', priority: 2 }),
      rule({ id: 'tieB', pattern: 'same', category: 'bills', priority: 2 })
    ];
    const before = JSON.stringify(list);
    const out = R.normalizeRules(list);
    eq(JSON.stringify(list), before);
    ok(Object.isFrozen(out), 'normalizeRules result must be frozen');
    eq(out.length, 6);
    eq(ids(out), 'mid,high,tieA,tieB,low2,low');
    eq(out[0].pattern, 'bbbb');
    eq(out[4].pattern, 'alpha');
    return 'priority → length → pattern → id · first id wins';
  });

  check('normalizeRules caps output at LIMITS.rules after sorting', function () {
    const many = [];
    for (let i = 0; i < 150; i += 1) {
      many.push(rule({ id: 'r' + i, pattern: 'p' + i, category: 'other', priority: i === 149 ? 1 : 0 }));
    }
    const out = R.normalizeRules(many);
    eq(out.length, R.LIMITS.rules);
    eq(ids(out.slice(0, 2)), 'r149,r100');
    eq(many.length, 150);
    return '150 in · 100 out · highest priority first';
  });

  check('matchRule categorises a salary note and returns only the match fields', function () {
    const rules = [rule({ id: 'pay', pattern: 'Salary', category: 'salary', type: 'income', priority: 5 })];
    eq(JSON.stringify(R.matchRule('Salary credited for November', 'income', rules)),
      JSON.stringify({ id: 'pay', category: 'salary', pattern: 'Salary' }));
    eq(R.matchRule('No match here', 'income', rules), null);
    eq(R.matchRule('', 'income', rules), null);
    return 'salary · exact 3-field result';
  });

  check('matchRule treats regex metacharacters as literal text via includes', function () {
    const dot = [rule({ id: 'dot', pattern: 'a.b', category: 'food' })];
    const offer = [rule({ id: 'off', pattern: '[offer]', category: 'shopping' })];
    const caret = [rule({ id: 'carat', pattern: '^pay', category: 'bills' })];
    eq(R.matchRule('I bought axb', 'expense', dot), null);
    eq(R.matchRule('I bought a.b', 'expense', dot).id, 'dot');
    eq(R.matchRule('save [offer] today', 'expense', offer).id, 'off');
    eq(R.matchRule('save offer today', 'expense', offer), null);
    eq(R.matchRule('^pay now', 'expense', caret).id, 'carat');
    eq(R.matchRule('pay now', 'expense', caret), null);
    return 'no user expressions · literal matches only';
  });

  check('matchRule is case-insensitive and bounds notes at LIMITS.note', function () {
    const rules = [rule({ id: 'swiggy', pattern: 'Swiggy', category: 'food' })];
    eq(R.matchRule('SWIGGY order', 'expense', rules).category, 'food');
    eq(R.matchRule('swiggy', 'expense', rules).id, 'swiggy');
    const longNote = 'x'.repeat(494) + 'NEEDLE' + 'AFTER';
    eq(R.matchRule(longNote, 'expense', [rule({ id: 'in', pattern: 'NEEDLE', category: 'bills' })]).id, 'in');
    eq(R.matchRule(longNote, 'expense', [rule({ id: 'out', pattern: 'AFTER', category: 'bills' })]), null);
    eq(R.matchRule(7, 'expense', rules), null);
    return 'case-folded · 500-char note window';
  });

  check('matchRule filters by type and treats unknown types as expense', function () {
    const rules = [
      rule({ id: 'inc', pattern: 'bonus', category: 'salary', type: 'income' }),
      rule({ id: 'exp', pattern: 'cab', category: 'transport', type: 'expense' }),
      rule({ id: 'any', pattern: 'tea', category: 'food', type: 'any' })
    ];
    eq(R.matchRule('annual bonus', 'income', rules).id, 'inc');
    eq(R.matchRule('annual bonus', 'expense', rules), null);
    eq(R.matchRule('cab ride', 'expense', rules).id, 'exp');
    eq(R.matchRule('cab ride', 'income', rules), null);
    eq(R.matchRule('tea', 'income', rules).id, 'any');
    eq(R.matchRule('tea', 'expense', rules).id, 'any');
    eq(R.matchRule('tea', 'weird', rules).id, 'any');
    eq(R.matchRule('cab ride', 'weird', rules).id, 'exp');
    return 'income · expense · any · fallback';
  });

  check('matchRule ignores disabled rules', function () {
    const off = rule({ id: 'off', pattern: 'lunch', category: 'food', enabled: false });
    const on = rule({ id: 'on', pattern: 'lunch', category: 'health', enabled: true });
    eq(R.matchRule('lunch', 'expense', [off, on]).id, 'on');
    eq(R.matchRule('lunch', 'expense', [off]), null);
    eq(R.matchRule('lunch', 'expense', null), null);
    return 'disabled rule never wins';
  });

  check('matchRule honours priority, pattern-length and id tie-breaks', function () {
    const rules = [
      rule({ id: 'low', pattern: 'uber', category: 'transport', priority: 1 }),
      rule({ id: 'high', pattern: 'uber', category: 'bills', priority: 9 }),
      rule({ id: 'mid', pattern: 'uber', category: 'health', priority: 5 })
    ];
    eq(R.matchRule('uber ride', 'expense', rules).id, 'high');
    const ties = [
      rule({ id: 'z', pattern: 'uber', category: 'transport', priority: 3 }),
      rule({ id: 'a', pattern: 'uber', category: 'food', priority: 3 })
    ];
    eq(R.matchRule('uber', 'expense', ties).id, 'a');
    const lengths = [
      rule({ id: 'short', pattern: 'uber', category: 'transport', priority: 3 }),
      rule({ id: 'long', pattern: 'uber ride', category: 'food', priority: 3 })
    ];
    eq(R.matchRule('uber ride', 'expense', lengths).id, 'long');
    return 'first match by normalised order';
  });

  check('matchRule skips invalid rules without throwing', function () {
    eq(R.matchRule('salary', 'income', [{ pattern: 'salary', category: 'bogus' }]), null);
    eq(R.matchRule('salary', 'income', [{ pattern: '\u0000', category: 'food' }]), null);
    eq(R.matchRule('salary', 'income', []), null);
    return 'bad rules discarded';
  });

  check('planCategories clones rows and records only reviewable changes', function () {
    const rules = [rule({ id: 'pay', pattern: 'acme payroll', category: 'salary', type: 'income' })];
    const rows = [
      { id: 'a', type: 'income', note: 'ACME Payroll credit', category: 'other' },
      { id: 'b', type: 'income', note: 'ACME Payroll credit', category: 'salary' },
      { id: 'c', type: 'income', note: 'ACME Payroll credit', category: 'other', include: false },
      { id: 'd', type: 'income', note: 'ACME Payroll credit', category: 'other', duplicate: true }
    ];
    const before = JSON.stringify(rows);
    const plan = R.planCategories(rows, rules);
    eq(JSON.stringify(rows), before);
    eq(plan.rows.length, 4);
    ok(plan.rows.every((row, index) => row !== rows[index]), 'every row must be cloned');
    eq(categories(plan.rows), JSON.stringify(['salary', 'salary', 'other', 'other']));
    eq(plan.changes.length, 1);
    eq(JSON.stringify(plan.changes[0]),
      JSON.stringify({ index: 0, from: 'other', to: 'salary', ruleId: 'pay' }));
    ok(Object.isFrozen(plan) && Object.isFrozen(plan.rows) && Object.isFrozen(plan.changes),
      'plan and its arrays must be frozen');
    return '4 rows in · 1 change · inputs unchanged';
  });

  check('planCategories defaults a missing category to other and skips non-matches', function () {
    const rules = [rule({ id: 'cab', pattern: 'uber', category: 'transport' })];
    const rows = [
      { id: 'n1', note: 'Uber ride' },
      { id: 'n2', note: 'Uber ride', category: '' },
      { id: 'n3', note: 'tea' }
    ];
    const plan = R.planCategories(rows, rules);
    eq(plan.changes.map((change) => change.from).join(','), 'other,other');
    eq(plan.rows[0].category, 'transport');
    eq(plan.rows[1].category, 'transport');
    eq(plan.rows[2].category, undefined);
    return 'missing/blank category → other';
  });

  check('planCategories handles null inputs and junk rows without throwing', function () {
    const empty = R.planCategories(null, null);
    eq(empty.rows.length, 0);
    eq(empty.changes.length, 0);
    const rows = [null, 7, { note: 'uber' }];
    const plan = R.planCategories(rows, null);
    eq(plan.rows.length, 3);
    eq(plan.changes.length, 0);
    eq(JSON.stringify(plan.rows[0]), '{}');
    eq(JSON.stringify(plan.rows[1]), '{}');
    eq(rows.length, 3);
    return 'null-safe and forgiving';
  });

  check('applyPlan changes only rows still at the planned from category', function () {
    const rows = [
      { id: 'a', category: 'other' },
      { id: 'b', category: 'food' },
      { id: 'c', category: 'other' }
    ];
    const plan = { changes: [
      { index: 0, from: 'other', to: 'salary', ruleId: 'p1' },
      { index: 1, from: 'other', to: 'transport', ruleId: 'p2' },
      { index: 2, from: 'other', to: 'bills', ruleId: 'p3' }
    ] };
    const before = JSON.stringify(rows);
    const out = R.applyPlan(rows, plan);
    eq(JSON.stringify(rows), before);
    ok(out !== rows && out.every((row, index) => row !== rows[index]), 'clones expected');
    eq(categories(out), JSON.stringify(['salary', 'food', 'bills']));
    return '1 edited row preserved · inputs unchanged';
  });

  check('undoPlan restores only rows still at the planned to category', function () {
    const rows = [{ category: 'salary' }, { category: 'food' }, { category: 'bills' }];
    const plan = { changes: [
      { index: 0, from: 'other', to: 'salary' },
      { index: 1, from: 'other', to: 'transport' },
      { index: 2, from: 'other', to: 'bills' }
    ] };
    const before = JSON.stringify(rows);
    const out = R.undoPlan(rows, plan);
    eq(JSON.stringify(rows), before);
    eq(categories(out), JSON.stringify(['other', 'food', 'other']));
    return '1 edited row preserved · inputs unchanged';
  });

  check('plan → apply → undo round-trips categories without touching inputs', function () {
    const rows = [
      { id: 'a', note: 'ACME Payroll credit', type: 'income', category: 'other' },
      { id: 'b', note: 'ACME Payroll credit', type: 'income', category: 'salary' },
      { id: 'c', note: 'lunch', type: 'expense', category: 'other' }
    ];
    const rules = [
      rule({ id: 'pay', pattern: 'acme payroll', category: 'salary', type: 'income' }),
      rule({ id: 'lunch', pattern: 'lunch', category: 'food' })
    ];
    const before = JSON.stringify(rows);
    const plan = R.planCategories(rows, rules);
    const applied = R.applyPlan(rows, plan);
    const undone = R.undoPlan(applied, plan);
    eq(plan.changes.length, 2);
    eq(categories(applied), JSON.stringify(['salary', 'salary', 'food']));
    eq(categories(undone), JSON.stringify(['other', 'salary', 'other']));
    eq(JSON.stringify(rows), before);
    return '2 changes applied and undone';
  });

  check('applyPlan is idempotent; apply/undo tolerate empty and hostile plans', function () {
    const rows = [{ category: 'other' }];
    const plan = { changes: [{ index: 0, from: 'other', to: 'salary' }] };
    const first = R.applyPlan(rows, plan);
    eq(categories(R.applyPlan(first, plan)), categories(first));
    eq(rows[0].category, 'other');
    eq(R.applyPlan(null, null).length, 0);
    eq(R.undoPlan('nope', {}).length, 0);
    eq(categories(R.applyPlan(rows, {})), JSON.stringify(['other']));
    const hostile = { changes: [null, {}, { index: 99, from: 'other', to: 'food' }] };
    eq(categories(R.undoPlan(rows, hostile)), JSON.stringify(['other']));
    return 'stable re-apply · null-safe plan';
  });

  eq(results.length, 26);
  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
