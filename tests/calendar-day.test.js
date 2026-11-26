// Pure tests for the shared calendar-day boundary. Every case uses fixed
// strings only: the helper has no clock, time-zone, storage or network access.
(function () {
  'use strict';

  const results = [];
  const EXPECTED_CHECKS = 11;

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
  function eq(actual, expected) {
    if (actual !== expected) throw new Error('Expected ' + expected + ', got ' + actual);
    return actual + ' === ' + expected;
  }

  const D = window.VMCalendarDay;

  check('namespace is frozen with only the day function', function () {
    ok(!!D, 'window.VMCalendarDay missing');
    ok(Object.isFrozen(D), 'namespace must be frozen');
    eq(JSON.stringify(Object.keys(D).sort()), JSON.stringify(['day']));
    eq(typeof D.day, 'function');
    return '1 frozen export';
  });

  check('strict YYYY-MM-DD days are returned unchanged', function () {
    eq(D.day('2026-01-01'), '2026-01-01');
    eq(D.day('2024-02-29'), '2024-02-29');
    eq(D.day('2000-12-31'), '2000-12-31');
    eq(D.day('0001-09-08'), '0001-09-08');
    return 'four canonical days';
  });

  check('T suffixes keep the day with times, Z and offsets', function () {
    eq(D.day('2026-11-26T09:30:00'), '2026-11-26');
    eq(D.day('2026-11-26T23:59:59Z'), '2026-11-26');
    eq(D.day('2026-11-26T00:15:00+05:30'), '2026-11-26');
    eq(D.day('2026-11-26T00:15'), '2026-11-26');
    return 'T time · Z · +05:30';
  });

  check('space suffixes keep the day', function () {
    eq(D.day('2026-11-26 18:45'), '2026-11-26');
    eq(D.day('2026-11-26 00:00:00Z'), '2026-11-26');
    eq(D.day('2026-11-26\t09:30'), '2026-11-26');
    return 'space and tab suffixes';
  });

  check('an empty suffix after T or whitespace is accepted', function () {
    eq(D.day('2026-11-26T'), '2026-11-26');
    eq(D.day('2026-11-26 '), '2026-11-26');
    eq(D.day('2026-11-26\t'), '2026-11-26');
    return 'T and whitespace with nothing after them';
  });

  check('leap years use integer calendar arithmetic', function () {
    eq(D.day('2024-02-29'), '2024-02-29');
    eq(D.day('2000-02-29'), '2000-02-29');
    eq(D.day('1900-02-29'), '');
    eq(D.day('2026-02-29'), '');
    eq(D.day('2024-02-30'), '');
    return '2024 ✓ · 2000 ✓ · 1900 ✗ · 2026 ✗';
  });

  check('impossible months and days are rejected', function () {
    eq(D.day('2026-00-01'), '');
    eq(D.day('2026-13-01'), '');
    eq(D.day('2026-04-31'), '');
    eq(D.day('2026-11-00'), '');
    eq(D.day('2026-11-32'), '');
    return 'month 00/13 and day 00/32 rejected';
  });

  check('junk and suffixes that are not T or whitespace are rejected', function () {
    eq(D.day(''), '');
    eq(D.day('2026-11-26Z'), '');
    eq(D.day('2026-11-26x09:30'), '');
    eq(D.day('2026/11/26'), '');
    eq(D.day('2026-11-2'), '');
    eq(D.day('2026-11-2600'), '');
    eq(D.day('26-11-2026'), '');
    eq(D.day('not-a-date'), '');
    return 'eight malformed shapes rejected';
  });

  check('non-string inputs yield an empty string without coercion', function () {
    eq(D.day(new Date(2026, 10, 26)), '');
    eq(D.day(20261126), '');
    eq(D.day(null), '');
    eq(D.day(undefined), '');
    eq(D.day({}), '');
    eq(D.day([]), '');
    eq(D.day(true), '');
    const hostile = { toString: function () { throw new Error('input was coerced'); } };
    eq(D.day(hostile), '');
    return 'no Date, number, null, object or coercion';
  });

  check('input is never mutated and no offset shifts the calendar day', function () {
    const late = '2026-12-31T23:59:59-05:30';
    const early = '2026-01-01T00:30:00+05:30';
    eq(D.day(late), '2026-12-31');
    eq(D.day(early), '2026-01-01');
    eq(late, '2026-12-31T23:59:59-05:30');
    eq(early, '2026-01-01T00:30:00+05:30');
    return 'no UTC rollover · inputs unchanged';
  });

  check('output is only a canonical day or the empty string', function () {
    const inputs = [
      '2026-11-26', '2026-11-26T09:30:00Z', '2026-11-26 18:45',
      '2026-02-30', '2026-13-01T00:00:00', 'junk', null, 26, {}
    ];
    inputs.forEach(function (input) {
      const out = D.day(input);
      ok(out === '' || /^\d{4}-\d{2}-\d{2}$/.test(out),
        'unexpected output for ' + String(input) + ': ' + out);
    });
    return inputs.length + ' outputs are canonical days or empty';
  });

  ok(results.every(function (row) { return row.detail !== 'skip'; }), 'a check was skipped');
  eq(new Set(results.map(function (row) { return row.name; })).size, results.length,
    'duplicate check names');
  eq(results.length, EXPECTED_CHECKS, 'test registry changed');

  const passed = results.filter(function (row) { return row.ok; }).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map(function (row) {
    return '<p><strong style="color:var(--' + (row.ok ? 'positive' : 'negative') + ')">' +
      (row.ok ? 'PASS' : 'FAIL') + '</strong> · ' + row.name + '<br><span class="dash-card-sub">' +
      row.detail + '</span></p>';
  }).join('');
})();
