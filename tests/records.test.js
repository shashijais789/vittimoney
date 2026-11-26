(async function () {
  const results = [];
  async function check(name, fn) {
    try {
      const detail = await fn();
      results.push({ name, ok: true, detail: detail || '' });
    } catch (e) {
      results.push({ name, ok: false, detail: e.message });
    }
  }
  function ok(condition, message) {
    if (!condition) throw new Error(message);
    return 'ok';
  }

  const now = new Date(2026, 0, 15);

  await check('goal progress and required monthly contribution', function () {
    const m = window.VMRecordsMath.goalMetrics({
      targetAmount: 120000, saved: 30000, targetDate: '2026-07-15', monthlyContribution: 10000
    }, now);
    ok(m.pct === 25, 'progress should be 25%, got ' + m.pct);
    ok(m.months === 6, 'six months should remain, got ' + m.months);
    ok(m.needed === 15000, 'needed monthly should be 15000, got ' + m.needed);
    ok(m.planned === 10000, 'planned contribution was lost');
    return '25% · ₹15,000/mo needed';
  });

  await check('stamped target dates keep the same months and a real formatted month', function () {
    const R = window.VMRecordsMath;
    const stamped = '2026-07-15T09:30:00';
    const strict = '2026-07-15';
    const goal = (date) => ({
      targetAmount: 120000, saved: 30000, targetDate: date, monthlyContribution: 10000
    });
    const stampedMetrics = R.goalMetrics(goal(stamped), now);
    const strictMetrics = R.goalMetrics(goal(strict), now);
    ok(stampedMetrics.months > 0 && stampedMetrics.months === strictMetrics.months,
      'stamped months wrong: ' + stampedMetrics.months + ' vs ' + strictMetrics.months);
    ok(R.monthsUntil(stamped, now) === R.monthsUntil(strict, now), 'monthsUntil did not use the calendar day');
    const day = window.VMCalendarDay.day(stamped);
    ok(day === strict, 'stamped date was not canonicalised: ' + day);
    const formatted = day
      ? new Date(day + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
      : 'No date';
    ok(/^[A-Za-z]{3} \d{4}$/.test(formatted), 'no real formatted month: ' + formatted);
    ok(R.monthsUntil('2026-02-30T00:00:00Z', now) === 0, 'impossible stamped date gave months');
    ok(R.monthsUntil('', now) === 0, 'missing date should give zero months');
    ok((window.VMCalendarDay.day('') || 'No date') === 'No date', 'missing date should format as No date');
    return stampedMetrics.months + ' months · ' + formatted + ' · invalid → 0 / No date';
  });

  await check('past-due and completed goals do not suggest a contribution', function () {
    const overdue = window.VMRecordsMath.goalMetrics({
      targetAmount: 100000, saved: 20000, targetDate: '2025-01-01'
    }, now);
    const done = window.VMRecordsMath.goalMetrics({
      targetAmount: 100000, saved: 100000, targetDate: '2026-07-15'
    }, now);
    ok(overdue.needed === null, 'past-due goal should have no monthly figure');
    ok(done.needed === 0, 'completed goal should need nothing');
    ok(done.pct === 100, 'completed goal should be 100%');
    return 'overdue and complete handled';
  });

  await check('loan EMI uses the shared finance math', function () {
    const expected = window.VMFinance.emi({ principal: 100000, annualRate: 12, months: 12 });
    const m = window.VMRecordsMath.loanMetrics({ principal: 100000, annualRate: 12, monthsRemaining: 12 });
    ok(m.emi === expected.monthlyEmi, 'EMI mismatch: ' + m.emi + ' vs ' + expected.monthlyEmi);
    ok(m.interest >= 0, 'interest should not be negative');
    return 'EMI ' + m.emi + ' · interest ' + m.interest;
  });

  await check('manual EMI override and zero-month loan', function () {
    const manual = window.VMRecordsMath.loanMetrics({
      principal: 100000, annualRate: 12, monthsRemaining: 12, monthlyEmi: 9000
    });
    const zero = window.VMRecordsMath.loanMetrics({ principal: 50000, monthsRemaining: 0 });
    ok(manual.emi === 9000, 'manual EMI was ignored');
    ok(manual.interest === 8000, 'manual interest estimate mismatch: ' + manual.interest);
    ok(zero.emi === 0 && zero.interest === 0, 'paid-off loan should have no EMI or interest');
    return 'manual EMI respected';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
