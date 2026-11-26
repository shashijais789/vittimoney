// Pure custom-report tests. Fixed ISO strings and injected records only; no
// test reads the clock, storage or network. Mirrors tests/goal-pace.test.js.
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

  const R = window.VMReportMath;
  const HEADER = '"Date","Type","Category","Account","Note","Amount"';

  function tx(overrides) {
    return Object.assign({
      id: 't1', date: '2026-01-15', type: 'expense',
      amount: 100, category: 'food', accountId: 'a1', note: 'Lunch'
    }, overrides);
  }

  const ACCOUNTS = [
    { id: 'a1', name: '  HDFC Savings  ' },
    { id: 'a2', name: 'Cash' },
    null,
    'junk',
    { id: 'a3', name: '   ' }
  ];
  const TRANSACTIONS = [
    tx({ id: 'b', date: '2026-03-10', type: 'income', amount: 5000,
      category: 'salary', accountId: 'a1', note: 'Pay' }),
    tx({ id: 'a', date: '2026-03-10', amount: 250.5,
      category: 'food', accountId: 'a2', note: 'Dinner' }),
    tx({ id: 'c', date: '2026-02-28', amount: 75,
      category: 'bad category!', accountId: 'missing', note: 'Snack' }),
    tx({ id: 'd', date: '2026-01-31', type: 'income', amount: 1000,
      category: 'other', accountId: 'a3' })
  ];

  check('API exposes exactly the six pure report helpers', function () {
    const keys = ['csvCell', 'filterTransactions', 'normalizeFilter',
      'safeFileName', 'summarize', 'toCsv'];
    eq(JSON.stringify(Object.keys(R).sort()), JSON.stringify(keys));
    return keys.length + ' helpers';
  });

  check('ISO validation accepts 2026-02-28, rejects 2026-02-30 and not-a-date', function () {
    eq(R.normalizeFilter({ from: '2026-02-28', to: '2026-02-28' }).from, '2026-02-28');
    eq(R.normalizeFilter({ from: '2026-02-30' }).from, '');
    eq(R.normalizeFilter({ from: 'not-a-date' }).from, '');
    eq(R.normalizeFilter({ from: '2024-02-29' }).from, '2024-02-29');
    eq(R.normalizeFilter({ from: '2026-02-29' }).from, '');
    eq(R.normalizeFilter({ from: '1900-02-29' }).from, '');
    eq(R.normalizeFilter({ from: '2000-02-29' }).from, '2000-02-29');
    const rows = R.filterTransactions([
      tx({ date: '2026-02-28' }), tx({ id: 'x', date: '2026-02-30' }),
      tx({ id: 'y', date: 'not-a-date' })
    ], [], {});
    eq(rows.length, 3);
    eq(rows[0].date, '2026-02-28');
    eq(rows[1].date, '');
    eq(rows[1].month, '');
    eq(rows[2].month, '');
    return 'leap day kept · impossible dates discarded';
  });

  check('stamped rows export the canonical day; impossible stamps stay empty', function () {
    const rows = R.filterTransactions([
      tx({ id: 'stamped', date: '2026-03-10T09:30:00+05:30' }),
      tx({ id: 'impossible', date: '2026-02-30T00:00:00Z' }),
      tx({ id: 'junk', date: '2026-13-10T00:00:00' })
    ], [], {});
    eq(rows.length, 3);
    eq(rows[0].date, '2026-03-10');
    eq(rows[1].date, '');
    eq(rows[2].date, '');
    const csv = R.toCsv(rows);
    ok(csv.split('\r\n')[1].indexOf('"2026-03-10"') === 0,
      'CSV must export the canonical calendar day: ' + csv.split('\r\n')[1]);
    ok(csv.indexOf('T09:30') === -1, 'raw timestamp leaked into CSV');
    return '"2026-03-10" exported · invalid stamps empty';
  });

  check('from/to retain only valid ISO strings; from > to is never swapped', function () {
    const f = R.normalizeFilter({ from: '2026-03-10', to: '2026-01-01' });
    eq(f.from, '2026-03-10');
    eq(f.to, '2026-01-01');
    const bad = R.normalizeFilter({
      from: '2026-13-01', to: '2026-04-31', accountId: 42, category: 'Bad!'
    });
    eq(bad.from, '');
    eq(bad.to, '');
    eq(bad.accountId, '');
    eq(bad.category, '');
    eq(R.filterTransactions(TRANSACTIONS, ACCOUNTS, f).length, 0);
    return 'bounds preserved in input order · reversed range is empty';
  });

  check('type wins over direction; in/out aliases map to income/expense', function () {
    eq(R.normalizeFilter({ type: 'expense', direction: 'in' }).type, 'expense');
    eq(R.normalizeFilter({ type: 'income', direction: 'out' }).type, 'income');
    eq(R.normalizeFilter({ direction: 'in' }).type, 'income');
    eq(R.normalizeFilter({ direction: 'out' }).type, 'expense');
    eq(R.normalizeFilter({ type: 'both', direction: 'sideways' }).type, '');
    eq(R.normalizeFilter({ type: 'income' }).type, 'income');
    return 'type precedence · 2 direction aliases';
  });

  check('groupBy invalid falls back to category; all four valid values retained', function () {
    eq(R.normalizeFilter({ groupBy: 'nope' }).groupBy, 'category');
    eq(R.normalizeFilter({ groupBy: null }).groupBy, 'category');
    ['category', 'account', 'month', 'type'].forEach(function (mode) {
      eq(R.normalizeFilter({ groupBy: mode }).groupBy, mode);
    });
    return '4 group modes';
  });

  check('normalizeFilter returns a fresh, fixed-shape object', function () {
    const input = { from: '2026-01-01', accountId: '  a1  ', groupBy: 'month' };
    const out = R.normalizeFilter(input);
    ok(out !== input, 'normalizeFilter must allocate a new object');
    eq(JSON.stringify(Object.keys(out).sort()),
      JSON.stringify(['accountId', 'category', 'from', 'groupBy', 'to', 'type']));
    eq(out.accountId, 'a1');
    out.from = 'changed';
    eq(input.from, '2026-01-01');
    return '6 allow-listed fields';
  });

  check('filterTransactions joins account names; missing names use Unassigned', function () {
    const rows = R.filterTransactions([
      tx({ id: 'known', accountId: 'a1' }),
      tx({ id: 'missing', accountId: 'nope' }),
      tx({ id: 'blank', accountId: 'a3' })
    ], ACCOUNTS, {});
    const byId = {};
    rows.forEach(function (row) { byId[row.id] = row; });
    eq(byId.known.accountName, 'HDFC Savings');
    eq(byId.missing.accountName, 'Unassigned');
    eq(byId.blank.accountName, 'Unassigned');
    eq(R.filterTransactions([tx()], null, {} )[0].accountName, 'Unassigned');
    return 'trimmed join · safe fallback';
  });

  check('unknown categories become other; safe categories are kept', function () {
    const rows = R.filterTransactions([
      tx({ id: 'bad', category: 'bad category!' }),
      tx({ id: 'upper', category: 'Food' }),
      tx({ id: 'safe', category: 'food_2' }),
      tx({ id: 'none' , category: null })
    ], [], {});
    const byId = {};
    rows.forEach(function (row) { byId[row.id] = row; });
    eq(byId.bad.category, 'other');
    eq(byId.upper.category, 'other');
    eq(byId.safe.category, 'food_2');
    eq(byId.none.category, 'other');
    return 'allow-list [a-z0-9_-]{1,32}';
  });

  check('from/to filters are inclusive ISO string bounds', function () {
    const rows = R.filterTransactions(TRANSACTIONS, ACCOUNTS, {
      from: '2026-02-28', to: '2026-03-10'
    });
    eq(rows.length, 3);
    eq(rows.map(function (row) { return row.id; }).join(','), 'a,b,c');
    eq(R.filterTransactions(TRANSACTIONS, ACCOUNTS, { to: '2026-01-31' }).length, 1);
    eq(R.filterTransactions(TRANSACTIONS, ACCOUNTS, { from: '2026-03-10' }).length, 2);
    return 'both endpoints included';
  });

  check('account, category and type filters narrow results', function () {
    eq(R.filterTransactions(TRANSACTIONS, ACCOUNTS, { accountId: 'a1' }).length, 1);
    eq(R.filterTransactions(TRANSACTIONS, ACCOUNTS, { category: 'food' }).length, 1);
    eq(R.filterTransactions(TRANSACTIONS, ACCOUNTS, { type: 'income' }).length, 2);
    eq(R.filterTransactions(TRANSACTIONS, ACCOUNTS, { type: 'expense' }).length, 2);
    eq(R.filterTransactions(TRANSACTIONS, ACCOUNTS,
      { type: 'expense', category: 'food' }).length, 1);
    eq(R.filterTransactions(TRANSACTIONS, ACCOUNTS,
      { accountId: 'a1', type: 'expense' }).length, 0);
    return 'combined filters are intersections';
  });

  check('signedAmount is positive for income, negative for expense', function () {
    const rows = R.filterTransactions([
      tx({ id: 'in', type: 'income', amount: 12.34 }),
      tx({ id: 'out', amount: 7.56 }),
      tx({ id: 'zero', amount: 0 })
    ], [], {});
    const byId = {};
    rows.forEach(function (row) { byId[row.id] = row; });
    eq(byId.in.signedAmount, 12.34);
    eq(byId.out.signedAmount, -7.56);
    eq(byId.zero.signedAmount, 0);
    ok(!Object.is(byId.zero.signedAmount, -0), 'zero must not be negative zero');
    return '+12.34 · -7.56 · 0';
  });

  check('rows sort by date descending, then id ascending', function () {
    const rows = R.filterTransactions([
      tx({ id: 'z', date: '2026-03-10' }),
      tx({ id: 'aa', date: '2026-03-10' }),
      tx({ id: 'b', date: '2026-03-10' }),
      tx({ id: 'old', date: '2025-12-31' })
    ], [], {});
    eq(rows.map(function (row) { return row.id; }).join(','), 'aa,b,z,old');
    eq(rows[0].date, '2026-03-10');
    eq(rows[3].date, '2025-12-31');
    return 'newest date first · ties by id';
  });

  check('non-array transactions yield [] and junk entries are skipped', function () {
    eq(R.filterTransactions(null, ACCOUNTS, {}).length, 0);
    eq(R.filterTransactions('nope', ACCOUNTS, {}).length, 0);
    const rows = R.filterTransactions([null, 'junk', 7, [], tx()], ACCOUNTS, {});
    eq(rows.length, 1);
    eq(rows[0].id, 't1');
    return 'null-safe input';
  });

  check('negative and non-finite amounts sanitise without NaN or Infinity', function () {
    const rows = R.filterTransactions([
      tx({ id: 'neg', amount: -5 }),
      tx({ id: 'inf', amount: Infinity }),
      tx({ id: 'nan', amount: NaN }),
      tx({ id: 'str', amount: '100' }),
      tx({ id: 'huge', amount: 1e308 })
    ], [], {});
    const byId = {};
    rows.forEach(function (row) { byId[row.id] = row; });
    eq(byId.neg.amount, 0);
    eq(byId.inf.amount, 0);
    eq(byId.nan.amount, 0);
    eq(byId.str.amount, 0);
    eq(byId.huge.amount, 0);
    const text = JSON.stringify(rows);
    ok(text.indexOf('NaN') === -1 && text.indexOf('Infinity') === -1,
      'non-finite value leaked: ' + text);
    return 'all amounts finite';
  });

  check('junk transaction keys never leak into output rows', function () {
    const dirty = tx({
      secret: 'private@example.com', meta: { nested: true }, email: 'x@y.z'
    });
    const row = R.filterTransactions([dirty], [], {})[0];
    eq(JSON.stringify(Object.keys(row).sort()), JSON.stringify([
      'accountId', 'accountName', 'amount', 'category', 'date', 'id',
      'month', 'note', 'signedAmount', 'type'
    ]));
    const text = JSON.stringify(row);
    ok(text.indexOf('private@example.com') === -1 && text.indexOf('"meta"') === -1 &&
      text.indexOf('"email"') === -1 && text.indexOf('"secret"') === -1,
    'junk key leaked: ' + text);
    eq(row.note.length, 5);
    eq(row.id.length, 2);
    return '10 allow-listed fields';
  });

  check('notes and ids are bounded strings', function () {
    const row = R.filterTransactions([tx({
      id: 'x'.repeat(120), note: 'n'.repeat(250)
    })], [], {})[0];
    eq(row.id.length, 80);
    eq(row.note.length, 200);
    eq(row.accountId, 'a1');
    return 'id 80 · note 200';
  });

  check('filterTransactions, summarize and toCsv never mutate inputs', function () {
    const transactions = [tx({ note: 'Original' })];
    const accounts = [{ id: 'a1', name: ' HDFC ' }];
    const filter = { from: '2026-01-01', type: 'income', groupBy: 'month' };
    const columns = [{ key: 'id', label: 'ID' }];
    const before = [transactions, accounts, filter, columns].map(JSON.stringify);
    R.filterTransactions(transactions, accounts, filter);
    R.summarize(transactions, 'category');
    R.toCsv(transactions, columns);
    eq(JSON.stringify(transactions), before[0]);
    eq(JSON.stringify(accounts), before[1]);
    eq(JSON.stringify(filter), before[2]);
    eq(JSON.stringify(columns), before[3]);
    return 'all four inputs unchanged';
  });

  check('summarize totals, net, count and keys are exact', function () {
    const rows = R.filterTransactions(TRANSACTIONS, ACCOUNTS, {});
    const s = R.summarize(rows, 'category');
    eq(s.totalIncome, 6000);
    eq(s.totalExpense, 325.5);
    eq(s.net, 5674.5);
    near(s.net, 5674.5, 0.01);
    eq(s.count, 4);
    eq(s.groupBy, 'category');
    eq(JSON.stringify(Object.keys(s).sort()),
      JSON.stringify(['count', 'groupBy', 'groups', 'net', 'totalExpense', 'totalIncome']));
    return '₹6000 in · ₹325.50 out · ₹5674.50 net';
  });

  check('group by category is reachable, sorted and correctly labelled', function () {
    const groups = R.summarize(R.filterTransactions(TRANSACTIONS, ACCOUNTS, {}),
      'category').groups;
    eq(groups.map(function (g) { return g.key; }).join(','), 'food,other,salary');
    eq(groups[0].label, 'food');
    eq(groups[0].expense, 250.5);
    eq(groups[0].net, -250.5);
    eq(groups[1].count, 2);
    eq(groups[1].income, 1000);
    eq(groups[1].expense, 75);
    eq(groups[1].net, 925);
    eq(groups[2].income, 5000);
    eq(JSON.stringify(Object.keys(groups[0]).sort()),
      JSON.stringify(['count', 'expense', 'income', 'key', 'label', 'net']));
    return 'food · other · salary';
  });

  check('group by account, month and type are all reachable and sorted', function () {
    const rows = R.filterTransactions(TRANSACTIONS, ACCOUNTS, {});
    const byAccount = R.summarize(rows, 'account');
    eq(byAccount.groupBy, 'account');
    eq(byAccount.groups.map(function (g) { return g.key; }).join(','),
      'Cash,HDFC Savings,Unassigned');
    eq(byAccount.groups[0].expense, 250.5);
    eq(byAccount.groups[0].net, -250.5);
    eq(byAccount.groups[1].income, 5000);
    eq(byAccount.groups[2].count, 2);
    eq(byAccount.groups[2].income, 1000);
    eq(byAccount.groups[2].expense, 75);
    eq(byAccount.groups[2].net, 925);

    const byMonth = R.summarize(rows, 'month');
    eq(byMonth.groupBy, 'month');
    eq(byMonth.groups.map(function (g) { return g.key; }).join(','),
      '2026-01,2026-02,2026-03');
    eq(byMonth.groups[0].income, 1000);
    eq(byMonth.groups[1].expense, 75);
    eq(byMonth.groups[2].income, 5000);
    eq(byMonth.groups[2].expense, 250.5);
    eq(byMonth.groups[2].net, 4749.5);
    eq(byMonth.groups[2].count, 2);

    const byType = R.summarize(rows, 'type');
    eq(byType.groupBy, 'type');
    eq(byType.groups.map(function (g) { return g.key; }).join(','), 'expense,income');
    eq(byType.groups[0].label, 'Expense');
    eq(byType.groups[0].expense, 325.5);
    eq(byType.groups[1].label, 'Income');
    eq(byType.groups[1].income, 6000);
    return '4 group modes covered with totals';
  });

  check('summarize uses fixed fallbacks for junk rows', function () {
    const s = R.summarize([
      { type: 'income', amount: 10 },
      { type: 'weird', amount: 5 },
      { type: 'income', amount: 7, category: '' },
      {}
    ], 'bogus');
    eq(s.groupBy, 'category');
    eq(s.totalIncome, 17);
    eq(s.totalExpense, 5);
    eq(s.net, 12);
    eq(s.groups.map(function (g) { return g.key; }).join(','), 'other');
    eq(s.groups[0].label, 'other');
    eq(s.groups[0].count, 4);
    return 'category fallback: other';
  });

  check('summarize drops junk keys and non-finite values', function () {
    const s = R.summarize([
      { type: 'income', amount: '500', category: 'food', email: 'a@b.com' },
      { type: 'income', amount: Infinity, category: 'food' },
      { type: 'expense', amount: -20, category: 'food' },
      { amount: NaN, category: 'food' },
      { type: 'other', amount: 30, category: 'food' }
    ], 'type');
    eq(s.totalIncome, 0);
    eq(s.totalExpense, 30);
    eq(s.net, -30);
    eq(s.count, 5);
    const text = JSON.stringify(s);
    ok(text.indexOf('NaN') === -1 && text.indexOf('Infinity') === -1,
      'non-finite value leaked: ' + text);
    ok(text.indexOf('a@b.com') === -1 && text.indexOf('"email"') === -1,
      'junk key leaked: ' + text);
    return 'all groups finite and allow-listed';
  });

  check('summarize accepts arbitrary arrays without throwing', function () {
    eq(R.summarize(null).count, 0);
    eq(R.summarize(null).groups.length, 0);
    eq(R.summarize('nope').count, 0);
    eq(R.summarize([null, 'junk', 7]).count, 3);
    eq(R.summarize([null, 'junk', 7]).groups[0].key, 'other');
    return 'null-safe and forgiving';
  });

  check('csvCell neutralises every spreadsheet formula prefix', function () {
    eq(R.csvCell('=SUM(A1)'), '"\'=SUM(A1)"');
    eq(R.csvCell('+cmd'), '"\'+cmd"');
    eq(R.csvCell('-cmd'), '"\'-cmd"');
    eq(R.csvCell('@cmd'), '"\'@cmd"');
    eq(R.csvCell('  =cmd'), '"\'  =cmd"');
    eq(R.csvCell('\tcmd'), '"\'\tcmd"');
    eq(R.csvCell('\rcmd'), '"\'\rcmd"');
    eq(R.csvCell('\ncmd'), '"\'\ncmd"');
    eq(R.csvCell('\n=cmd'), '"\'\n=cmd"');
    eq(R.csvCell('\u200B=cmd'), '"\'\u200B=cmd"');
    eq(R.csvCell('\u2060+cmd'), '"\'\u2060+cmd"');
    eq(R.csvCell('\uFEFF@cmd'), '"\'\uFEFF@cmd"');
    eq(R.csvCell('\x01-cmd'), '"\'\x01-cmd"');
    eq(R.csvCell('safe=1'), '"safe=1"');
    return '13 hostile forms blocked';
  });

  check('csvCell doubles quotes and handles empty/null values', function () {
    eq(R.csvCell('He said "hi"'), '"He said ""hi"""');
    eq(R.csvCell(null), '');
    eq(R.csvCell(undefined), '');
    eq(R.csvCell(''), '""');
    return 'quotes doubled · nullish empty';
  });

  check('finite numeric csvCell stays plain, with no apostrophe', function () {
    eq(R.csvCell(0), '0');
    eq(R.csvCell(-12.5), '-12.5');
    eq(R.csvCell(250.5), '250.5');
    eq(R.csvCell(1e21), '1e+21');
    eq(R.csvCell(NaN), '');
    eq(R.csvCell(Infinity), '');
    ok(R.csvCell(-12.5).indexOf("'") === -1, 'numeric cell was quoted as text');
    return 'numbers remain numeric';
  });

  check('toCsv emits header plus rows in column order with CRLF', function () {
    const csv = R.toCsv([
      { id: 'a', amount: 250.5 },
      { id: 'b', amount: 5000 }
    ], [{ key: 'id', label: 'ID' }, { key: 'amount', label: 'Amount' }]);
    eq(csv, '"ID","Amount"\r\n"a",250.5\r\n"b",5000');
    ok(csv.indexOf('\n') === csv.indexOf('\r') + 1, 'line breaks must be CRLF');
    return '2 columns · 2 rows · CRLF';
  });

  check('toCsv falls back to default columns when invalid or empty', function () {
    eq(R.toCsv([]), HEADER);
    eq(R.toCsv(null), HEADER);
    eq(R.toCsv([], []), HEADER);
    eq(R.toCsv([], 'nope'), HEADER);
    eq(R.toCsv([], [{}, { key: '' }]), HEADER);
    eq(R.toCsv([{ date: '2026-01-01', note: 'x' }]).split('\r\n').length, 2);
    return '6 default columns';
  });

  check('toCsv keeps escaping hostile row values', function () {
    const csv = R.toCsv([
      { note: '=HYPERLINK("x")', amount: 1 }
    ], [{ key: 'note' }, { key: 'amount' }]);
    eq(csv, '"note","amount"\r\n"\'=HYPERLINK(""x"")",1');
    eq(R.toCsv([], [{ key: 'note', label: '=cmd' }]), '"\'=cmd"');
    eq(R.toCsv([], [{ key: 'note', label: '\u200B+cmd' }]), '"\'\u200B+cmd"');
    return 'formula neutralised in exported row and header';
  });

  check('safeFileName uses only a calendar-valid ISO date', function () {
    eq(R.safeFileName('2026-11-26'), 'vittimoney-report-2026-11-26.csv');
    eq(R.safeFileName('../../etc/passwd Report.csv'), 'vittimoney-report-export.csv');
    eq(R.safeFileName('2026-02-30'), 'vittimoney-report-export.csv');
    eq(R.safeFileName('My Fancy Report'), 'vittimoney-report-export.csv');
    eq(R.safeFileName('2026-11-26', 'hostile /\\ name'),
      'vittimoney-report-2026-11-26.csv');
    ok(!/[\/ ]/.test(R.safeFileName('2026-11-26', 'hostile / name')),
      'file name must not contain slashes or spaces');
    return 'no typed text · no path separators';
  });

  check('composition: filter -> summarize -> toCsv works on one dataset', function () {
    const filter = {
      from: '2026-01-01', to: '2026-12-31', type: 'expense', groupBy: 'category'
    };
    const rows = R.filterTransactions(TRANSACTIONS, ACCOUNTS, filter);
    eq(rows.length, 2);
    eq(rows.map(function (row) { return row.id; }).join(','), 'a,c');
    const summary = R.summarize(rows, filter.groupBy);
    eq(summary.totalIncome, 0);
    eq(summary.totalExpense, 325.5);
    eq(summary.net, -325.5);
    eq(summary.groups.map(function (g) { return g.key; }).join(','), 'food,other');
    const csv = R.toCsv(rows);
    eq(csv.split('\r\n').length, 3);
    eq(csv.indexOf(HEADER), 0);
    ok(csv.indexOf('"expense"') > -1, 'export must contain the filtered type');
    ok(csv.indexOf('"income"') === -1, 'export must not contain filtered-out rows');
    return '2 rows · ₹325.50 expense · 3 CSV lines';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
