// Pure document-reminders tests. Fixed injected days only; no clock, storage,
// network, writes or DOM state beyond the result reporter. No test is skipped.
(function () {
  'use strict';

  const results = [];
  const EXPECTED_CHECKS = 19;
  const REQUIRED = 'requires options.today as a valid YYYY-MM-DD string.';

  function check(name, fn) {
    try {
      results.push({ name, ok: true, detail: fn() || '' });
    } catch (error) {
      results.push({ name, ok: false, detail: error.message });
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

  function thrownMessage(fn) {
    try {
      fn();
    } catch (error) {
      return error && error.message;
    }
    return null;
  }

  const R = window.VMDocumentReminders;

  check('module exposes isValidDay and summarize only', function () {
    ok(!!R && typeof R.isValidDay === 'function' && typeof R.summarize === 'function', 'API missing');
    eq(Object.keys(R).sort().join(','), 'isValidDay,summarize', 'unexpected API surface');
    return 'isValidDay + summarize';
  });

  check('isValidDay validates strict YYYY-MM-DD and rejects timestamps', function () {
    ok(R.isValidDay('2026-02-28'), '2026-02-28 should be valid');
    ok(R.isValidDay('2024-02-29'), 'leap day 2024-02-29 should be valid');
    ok(!R.isValidDay('2025-02-29'), '2025-02-29 should be invalid');
    ok(!R.isValidDay('2026-11-26T00:00:00Z'), 'timestamp rejected');
    ok(!R.isValidDay('2026-2-3'), 'unpadded rejected');
    ok(!R.isValidDay(''), 'empty rejected');
    return 'strict day validation';
  });

  check('summarize requires options.today or throws exact message', function () {
    eq(thrownMessage(function () { R.summarize([], {}); }), REQUIRED, 'missing today must throw');
    eq(thrownMessage(function () { R.summarize([], undefined); }), REQUIRED, 'undefined options must throw');
    eq(thrownMessage(function () { R.summarize([]); }), REQUIRED, 'no options must throw');
    eq(thrownMessage(function () { R.summarize([], { today: '2026-11-26T12:00:00Z' }); }), REQUIRED, 'timestamp today must throw');
    eq(thrownMessage(function () { R.summarize([], { today: '2025-02-29' }); }), REQUIRED, 'invalid leap today must throw');
    return 'exact required message';
  });

  check('leap day vs non-leap day differences', function () {
    const a = R.summarize([{ id: '1', kind: 'vault', title: 'D', expiryDate: '2024-03-01' }], { today: '2024-02-29' });
    eq(a.items[0].daysUntil, 1, '2024-02-29 to 2024-03-01 should be 1');
    const b = R.summarize([{ id: '2', kind: 'vault', title: 'D', expiryDate: '2025-03-01' }], { today: '2025-02-28' });
    eq(b.items[0].daysUntil, 1, '2025-02-28 to 2025-03-01 should be 1');
    return 'leap handling';
  });

  check('expired/today/soon/upcoming/none bands with remindDays boundaries', function () {
    const today = '2026-11-26';
    const records = [
      { id: 'e', kind: 'vault', title: 'Exp', expiryDate: '2026-11-24', remindDays: 30 },
      { id: 't', kind: 'vault', title: 'Tod', expiryDate: '2026-11-26', remindDays: 30 },
      { id: 's', kind: 'vault', title: 'Soon', expiryDate: '2026-11-27', remindDays: 7 },
      { id: 'u', kind: 'vault', title: 'Upc', expiryDate: '2026-12-28', remindDays: 7 },
      { id: 'n', kind: 'vault', title: 'Non', expiryDate: '', remindDays: 30 }
    ];
    const out = R.summarize(records, { today: today });
    eq(out.summary.expired, 1, 'expired count');
    eq(out.summary.today, 1, 'today count');
    eq(out.summary.soon, 1, 'soon count');
    eq(out.summary.upcoming, 1, 'upcoming count');
    eq(out.summary.noExpiry, 1, 'noExpiry count');
    return 'bands ok';
  });

  check('remindDays boundary: exactly remindDays is soon', function () {
    const today = '2026-11-26';
    const out = R.summarize([
      { id: 'a', kind: 'vault', title: 'A', expiryDate: '2026-12-03', remindDays: 7 }
    ], { today: today });
    eq(out.items[0].status, 'soon', '7 days with remindDays 7 should be soon');
    eq(out.items[0].daysUntil, 7, 'daysUntil 7');
    return 'boundary soon';
  });

  check('remindDays boundary: remindDays+1 is upcoming', function () {
    const today = '2026-11-26';
    const out = R.summarize([
      { id: 'a', kind: 'vault', title: 'A', expiryDate: '2026-12-04', remindDays: 7 }
    ], { today: today });
    eq(out.items[0].status, 'upcoming', '8 days with remindDays 7 should be upcoming');
    return 'boundary upcoming';
  });

  check('month/year rollover and leap-day difference', function () {
    const out = R.summarize([
      { id: '1', kind: 'vault', title: 'Roll', expiryDate: '2026-12-01', remindDays: 30 }
    ], { today: '2026-11-26' });
    eq(out.items[0].daysUntil, 5, 'Nov26->Dec01 is 5');
    const out2 = R.summarize([
      { id: '2', kind: 'vault', title: 'Roll2', expiryDate: '2027-01-01', remindDays: 90 }
    ], { today: '2026-12-31' });
    eq(out2.items[0].daysUntil, 1, 'Dec31->Jan01 is 1');
    return 'rollover ok';
  });

  check('invalid/foreign kind, bad titles, unknown docType, bad remindDays, bad dates skipped/defaulted', function () {
    const today = '2026-11-26';
    const out = R.summarize([
      { id: '1', kind: 'statement-import', title: 'Bad', expiryDate: '2026-12-01' },
      { id: '2', kind: 'vault', title: '', expiryDate: '2026-12-01' },
      { id: '3', kind: 'vault', title: 'NoIdItem' },
      { id: '4', kind: 'vault', title: 'Ok', docType: 'weird', remindDays: 99, expiryDate: 'bad', reference: '  REF  ' },
      { id: '5', kind: 'vault', title: 'Ok2', docType: 'insurance', remindDays: '60', expiryDate: '2026-12-01' }
    ], { today: today });
    eq(out.summary.total, 3, 'kept: item3 (no expiry), item4 (bad expiry -> none), item5');
    const it3 = out.items.find(function (x) { return x.id === '3'; });
    const it4 = out.items.find(function (x) { return x.id === '4'; });
    const it5 = out.items.find(function (x) { return x.id === '5'; });
    ok(it3, 'item 3 kept');
    ok(it4, 'item 4 kept');
    ok(it5, 'item 5 kept');
    eq(it4.docType, 'other', 'unknown docType becomes other');
    eq(it4.expiryDate, '', 'bad expiry becomes empty');
    eq(it4.status, 'none', 'bad expiry => none');
    eq(it4.reference, 'REF', 'reference trimmed');
    eq(it5.docType, 'insurance', 'docType kept');
    return 'defaults and skips';
  });

  check('deterministic frozen input, no mutation', function () {
    const recs = Object.freeze([
      Object.freeze({ id: '1', kind: 'vault', title: 'A', expiryDate: '2026-12-01', remindDays: 30 })
    ]);
    const before = JSON.stringify(recs);
    const out = R.summarize(recs, { today: '2026-11-26' });
    eq(JSON.stringify(recs), before, 'input must not be mutated');
    ok(Array.isArray(out.items), 'items array');
    return 'no mutation';
  });

  check('hostile getters/proxies never throw', function () {
    const bad = {};
    Object.defineProperty(bad, 'id', { enumerable: true, get: function () { throw new Error('boom'); } });
    Object.defineProperty(bad, 'kind', { enumerable: true, get: function () { throw new Error('boom'); } });
    const out = R.summarize([bad, null, undefined, 'x', { id: 'ok', kind: 'vault', title: 'T' }], { today: '2026-11-26' });
    eq(out.summary.total, 1, 'only safe item kept');
    return 'hostile safe';
  });

  check('no note/sensitive field leak and no advice language in output', function () {
    const out = R.summarize([
      { id: '1', kind: 'vault', title: 'T', note: 'SECRET NOTE', reference: 'REF', expiryDate: '2026-12-01' }
    ], { today: '2026-11-26' });
    const json = JSON.stringify(out);
    ok(json.indexOf('SECRET NOTE') === -1, 'note must not leak');
    ok(json.indexOf('note') === -1 || json.indexOf('"note"') === -1, 'no note key'); // be careful: "note" substring? better check properly
    // check keys
    const item = out.items[0];
    eq(Object.keys(item).sort().join(','), 'daysUntil,docType,expiryDate,id,label,reference,status,title', 'item keys only');
    const forbidden = ['should', 'must', 'recommend', 'advice', 'buy', 'sell', 'guarantee', 'return', 'benchmark'];
    forbidden.forEach(function (w) {
      ok(json.toLowerCase().indexOf(w) === -1, 'forbidden word: ' + w);
    });
    return 'no leak, no advice words';
  });

  check('sort order: expired first ascending daysUntil, then today, soon, upcoming, none last; tie-break by title', function () {
    const out = R.summarize([
      { id: 'n', kind: 'vault', title: 'None', expiryDate: '' },
      { id: 'u2', kind: 'vault', title: 'U2', expiryDate: '2026-12-10', remindDays: 7 },
      { id: 's1', kind: 'vault', title: 'S1', expiryDate: '2026-11-28', remindDays: 30 },
      { id: 't', kind: 'vault', title: 'T', expiryDate: '2026-11-26', remindDays: 30 },
      { id: 'e2', kind: 'vault', title: 'E2', expiryDate: '2026-11-25', remindDays: 30 },
      { id: 'e1', kind: 'vault', title: 'E1', expiryDate: '2026-11-24', remindDays: 30 }
    ], { today: '2026-11-26' });
    const order = out.items.map(function (x) { return x.id; });
    // expired: e1 (-2) then e2 (-1)? 2026-11-24 is 2 days ago (diff -2), 2026-11-25 is 1 day ago (-1). So ascending daysUntil means -2 then -1 => e1 then e2.
    eq(order.join(','), 'e1,e2,t,s1,u2,n', 'sort order');
    return 'sorted';
  });

  check('labels are factual', function () {
    const out = R.summarize([
      { id: '1', kind: 'vault', title: 'A', expiryDate: '2026-11-24', remindDays: 30 },
      { id: '2', kind: 'vault', title: 'B', expiryDate: '2026-11-26', remindDays: 30 },
      { id: '3', kind: 'vault', title: 'C', expiryDate: '2026-11-27', remindDays: 30 },
      { id: '4', kind: 'vault', title: 'D', expiryDate: '2026-12-10', remindDays: 7 },
      { id: '5', kind: 'vault', title: 'E', expiryDate: '', remindDays: 30 }
    ], { today: '2026-11-26' });
    eq(out.items.find(function (x) { return x.id === '1'; }).label, 'Expired 2 days ago');
    eq(out.items.find(function (x) { return x.id === '2'; }).label, 'Due today');
    eq(out.items.find(function (x) { return x.id === '3'; }).label, 'Due in 1 day');
    eq(out.items.find(function (x) { return x.id === '4'; }).label, 'Expires in 14 days');
    eq(out.items.find(function (x) { return x.id === '5'; }).label, 'No expiry date');
    return 'labels ok';
  });


  check('backward boundaries: 2027-01-01 vs 2026-12-31 => -1 expired', function () {
    const out = R.summarize([
      { id: 'b1', kind: 'vault', title: 'NY', expiryDate: '2026-12-31' }
    ], { today: '2027-01-01' });
    eq(out.items[0].daysUntil, -1, 'daysUntil -1');
    eq(out.items[0].status, 'expired', 'status expired');
    eq(out.items[0].label, 'Expired 1 day ago', 'label');
    return 'ok';
  });

  check('backward boundaries: 2026-03-01 vs 2026-02-28 => -1', function () {
    const out = R.summarize([
      { id: 'b2', kind: 'vault', title: 'Mar', expiryDate: '2026-02-28' }
    ], { today: '2026-03-01' });
    eq(out.items[0].daysUntil, -1, 'daysUntil -1');
    eq(out.items[0].status, 'expired', 'status expired');
    return 'ok';
  });

  check('backward boundaries: 2024-03-01 vs 2024-02-28 => -2 (leap year)', function () {
    const out = R.summarize([
      { id: 'b3', kind: 'vault', title: 'Leap', expiryDate: '2024-02-28' }
    ], { today: '2024-03-01' });
    eq(out.items[0].daysUntil, -2, 'daysUntil -2');
    eq(out.items[0].status, 'expired', 'status expired');
    eq(out.items[0].label, 'Expired 2 days ago', 'label');
    return 'ok';
  });

  check('forward boundaries: 2024-02-28 to 2024-03-01 => 2', function () {
    const out = R.summarize([
      { id: 'f1', kind: 'vault', title: 'LeapFwd', expiryDate: '2024-03-01' }
    ], { today: '2024-02-28' });
    eq(out.items[0].daysUntil, 2, 'daysUntil 2');
    eq(out.items[0].status, 'soon', 'status soon with default remindDays 30');
    return 'ok';
  });

  check('backward within month: 2026-11-01 vs 2026-10-31 => -1', function () {
    const out = R.summarize([
      { id: 'b4', kind: 'vault', title: 'Oct', expiryDate: '2026-10-31' }
    ], { today: '2026-11-01' });
    eq(out.items[0].daysUntil, -1, 'daysUntil -1');
    eq(out.items[0].status, 'expired', 'status expired');
    eq(out.items[0].label, 'Expired 1 day ago', 'label');
    return 'ok';
  });
  // render
  const passed = results.filter(function (r) { return r.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  const el = document.getElementById('results');
  el.innerHTML = results.map(function (r, i) {
    const cls = r.ok ? 'positive' : 'negative';
    return '<div class="plan-row"><div><strong>' + (i + 1) + '. ' + r.name + '</strong>' +
      (r.detail ? '<p class="plan-note">' + r.detail + '</p>' : '') +
      '</div><span class="' + cls + '">' + (r.ok ? 'PASS' : 'FAIL') + '</span></div>';
  }).join('');
  if (passed !== EXPECTED_CHECKS || results.length !== EXPECTED_CHECKS) {
    document.getElementById('summary').textContent += ' (expected ' + EXPECTED_CHECKS + ' checks)';
  }
})();
