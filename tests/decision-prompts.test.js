(function () {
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
  function ok(value, message) {
    if (!value) throw new Error(message);
    return 'true';
  }
  function money(value) {
    return '₹' + Math.round(Number(value) || 0).toLocaleString('en-IN');
  }

  const D = window.VMDecisionPrompts;
  const opts = { formatMoney: money };
  const runway = (overrides) => Object.assign({
    liquidBalance: 300000,
    monthlyOutflow: 20000,
    targetMonths: 6,
    targetBalance: 120000,
    monthsCovered: 15,
    gap: 0,
    status: 'covered',
    cashAccountCount: 1
  }, overrides || {});
  const tax = (overrides) => Object.assign({
    input: { annualIncome: 1500000, salaried: true },
    comparison: {
      old: { total: 150000 },
      new: { total: 165000 }
    },
    rows: [
      { key: 'sec80c', label: 'Section 80C', declared: 80000, cap: 150000, used: 80000, unused: 70000 },
      { key: 'nps80ccd1b', label: 'NPS · 80CCD(1B)', declared: 0, cap: 50000, used: 0, unused: 50000 }
    ]
  }, overrides || {});

  check('module is exposed with fixed limits and testable hrefs', function () {
    ok(D && typeof D.build === 'function', 'VMDecisionPrompts.build missing');
    eq(D.MAX_PROMPTS, 2);
    eq(D.MIN_80C_HEADROOM, 1000);
    ok(D.SAFE_HREFS instanceof Set, 'SAFE_HREFS must be a Set');
    eq(D.SAFE_HREFS.size, 2);
    ok(D.SAFE_HREFS.has('planner/index.html#tool=sip-goal'), 'buffer href missing');
    ok(D.SAFE_HREFS.has('planner/index.html#tool=income-tax'), 'tax href missing');
    return 'build · 2 prompts · 2 allowlisted hrefs';
  });

  check('a fresh profile gets no questions', function () {
    eq(D.build({}, opts).length, 0);
    eq(D.build({ runway: {}, tax: {} }, opts).length, 0);
    eq(D.build({ runway: null, tax: null }, opts).length, 0);
    return 'no records · no prompts';
  });

  check('surplus cash asks where the money could work next', function () {
    const prompts = D.build({ runway: runway() }, opts);
    eq(prompts.length, 1);
    const prompt = prompts[0];
    eq(prompt.id, 'buffer-surplus');
    eq(prompt.href, 'planner/index.html#tool=sip-goal');
    eq(prompt.cta, 'Plan a monthly goal');
    eq(prompt.linkLabel, 'Plan a monthly goal for your cash buffer');
    ok(prompt.question.indexOf(money(180000)) > -1, 'surplus missing from question');
    ok(prompt.question.indexOf('a 6-month default target') > -1,
      'default target must be named honestly: ' + prompt.question);
    ok(prompt.question.indexOf('?') > -1, 'question must be question-shaped');
    ok(prompt.detail.indexOf(money(300000)) > -1, 'liquid missing from detail');
    ok(prompt.detail.indexOf(money(120000)) > -1, 'target missing from detail');
    eq(prompt.rows.length, 5);
    const keys = prompt.rows.map((row) => row.key).join(',');
    eq(keys, 'bankCash,monthlyEssentials,targetMonths,targetBuffer,aboveTarget');
    eq(prompt.rows[1].label, 'Monthly essentials + loan EMIs');
    eq(prompt.rows[2].unit, 'months');
    eq(prompt.rows[2].value, 6);
    eq(prompt.rows[4].value, 180000);
    return 'surplus ₹1,80,000 · default target named · sip-goal deep link';
  });

  check('a saved target is described as the user’s own choice', function () {
    const prompts = D.build({ runway: runway() }, {
      formatMoney: money,
      targetMonthsDefault: false
    });
    eq(prompts.length, 1);
    const prompt = prompts[0];
    ok(prompt.question.indexOf('above your 6-month cash buffer') > -1,
      'saved target should read as the user choice: ' + prompt.question);
    ok(prompt.question.indexOf('default') === -1, 'saved target must not be called a default');
    ok(prompt.why.indexOf('the target months you saved') > -1, 'why should point at the saved target');
    return 'saved 6-month target · no default wording';
  });

  check('a short buffer asks to plan the gap and states cover in months', function () {
    const prompts = D.build({
      runway: runway({ liquidBalance: 60000, monthsCovered: 3, gap: 60000, status: 'partial' })
    }, opts);
    eq(prompts.length, 1);
    const prompt = prompts[0];
    eq(prompt.id, 'buffer-gap');
    ok(prompt.question.indexOf('covers 3 months') > -1, 'cover missing: ' + prompt.question);
    ok(prompt.question.indexOf('plan the gap') > -1, 'gap question missing');
    ok(prompt.detail.indexOf('The gap is ' + money(60000)) > -1, 'gap missing from detail');
    ok(prompt.detail.indexOf('6-month default target') > -1, 'target cover missing from detail');
    const gap = prompt.rows.filter((row) => row.key === 'gap');
    eq(gap.length, 1);
    eq(gap[0].value, 60000);
    return '3 of 6 months · gap ₹60,000';
  });

  check('buffer questions need cash, outflow and a real target', function () {
    eq(D.build({ runway: runway({ liquidBalance: 0 }) }, opts).length, 0);
    eq(D.build({ runway: runway({ monthlyOutflow: 0 }) }, opts).length, 0);
    eq(D.build({ runway: runway({ targetMonths: 0 }) }, opts).length, 0);
    eq(D.build({ runway: runway({ targetBalance: 0 }) }, opts).length, 0);
    eq(D.build({ runway: runway({ liquidBalance: 120000 }) }, opts).length, 0);
    const months = D.build({ runway: runway({ targetMonths: 1 }) }, opts);
    eq(months.length, 1);
    ok(months[0].question.indexOf('1-month default target') > -1,
      'singular default target wrong: ' + months[0].question);
    return 'zero cash/outflow/target skipped · singular month';
  });

  check('unused 80C room becomes a regime-aware question', function () {
    const prompts = D.build({ tax: tax() }, opts);
    eq(prompts.length, 1);
    const prompt = prompts[0];
    eq(prompt.id, 'tax-80c');
    eq(prompt.href, 'planner/index.html#tool=income-tax');
    eq(prompt.cta, 'Review income tax');
    ok(prompt.question.indexOf(money(70000)) > -1, 'unused room missing from question');
    ok(prompt.question.indexOf('unused Section 80C room') > -1, 'unused room missing');
    ok(prompt.question.indexOf('?') > -1, 'question must be question-shaped');
    ok(prompt.detail.indexOf(money(80000)) > -1, 'declared missing');
    ok(prompt.detail.indexOf(money(150000)) > -1, 'cap missing');
    ok(prompt.detail.indexOf('old regime only') > -1, 'regime caveat missing');
    ok(prompt.detail.indexOf('new regime') > -1, 'regime comparison missing');
    ok(prompt.detail.indexOf('Compare both before acting') > -1, 'comparison prompt missing');
    ok(prompt.detail.indexOf('guaranteed') === -1, 'must not promise a saving');
    eq(prompt.linkLabel, 'Review income tax and Section 80C deductions');
    eq(prompt.rows.length, 4);
    eq(prompt.rows.map((row) => row.key).join(','), 'annualIncome,declared80c,cap80c,unused80c');
    return '₹70,000 room · old-regime-only caveat';
  });

  check('tax question is skipped when it cannot apply', function () {
    eq(D.build({ tax: tax({ input: { annualIncome: 0, salaried: true } }) }, opts).length, 0);
    eq(D.build({ tax: tax({ input: { annualIncome: 1500000, salaried: false } }) }, opts).length, 0);
    eq(D.build({ tax: tax({ comparison: { old: { total: 0 }, new: { total: 0 } } }) }, opts).length, 0);
    eq(D.build({ tax: tax({ rows: [
      { key: 'sec80c', declared: 149500, cap: 150000, unused: 500 }
    ] }) }, opts).length, 0);
    eq(D.build({ tax: tax({ rows: [] }) }, opts).length, 0);
    return 'zero income, self-employed, no tax, sub-₹1,000 room, missing row';
  });

  check('the tax question says when the new regime already wins', function () {
    const prompts = D.build({ tax: tax({
      comparison: { old: { total: 165000 }, new: { total: 150000 } }
    }) }, opts);
    eq(prompts.length, 1);
    const detail = prompts[0].detail;
    ok(detail.indexOf('new regime currently estimates lower tax') > -1,
      'new-regime caveat missing: ' + detail);
    ok(detail.indexOf('may not change what you pay') > -1, 'impact caveat missing');
    return 'old-regime room flagged when the new regime is cheaper';
  });

  check('at most two questions, buffer first', function () {
    const prompts = D.build({ runway: runway(), tax: tax() }, opts);
    eq(prompts.length, 2);
    eq(prompts[0].id, 'buffer-surplus');
    eq(prompts[1].id, 'tax-80c');
    ok(Object.isFrozen(prompts), 'prompt list must be frozen');
    for (const prompt of prompts) {
      ok(Object.isFrozen(prompt), 'prompt must be frozen');
      ok(typeof prompt.linkLabel === 'string' && prompt.linkLabel.length > 0,
        'prompt must carry a concise link label');
      ok(Object.isFrozen(prompt.rows), 'rows must be frozen');
      for (const row of prompt.rows) ok(Object.isFrozen(row), 'row must be frozen');
    }
    return '2 frozen prompts · buffer then tax';
  });

  check('hostile inputs never throw and record content never leaks', function () {
    const hostile = {
      get runway() { throw new Error('boom'); },
      get tax() { throw new Error('boom'); }
    };
    eq(D.build(hostile, opts).length, 0);

    const secret = 'Secret Account XYZ';
    const note = 'secret merchant note';
    const prompts = D.build({
      runway: runway({ name: secret, note, id: 'rec-9' }),
      tax: tax({
        notes: [secret, note],
        input: { annualIncome: 1500000, salaried: true, name: secret, pan: 'ABCDE1234F' }
      })
    }, opts);
    const text = JSON.stringify(prompts);
    ok(text.indexOf('Secret') === -1, 'account name leaked');
    ok(text.indexOf('secret merchant') === -1, 'note leaked');
    ok(text.indexOf('ABCDE') === -1, 'PAN leaked');
    ok(text.indexOf('rec-9') === -1, 'record id leaked');
    ok(text.indexOf('ABCDE') === -1, 'identifier leaked');
    return 'throwing getters ignored · no names, notes, PAN or ids';
  });

  check('the injected money formatter is used everywhere', function () {
    const calls = [];
    const prompts = D.build({ runway: runway(), tax: tax() }, {
      formatMoney: (value) => {
        calls.push(value);
        return 'X' + Math.round(Number(value));
      }
    });
    eq(prompts.length, 2);
    ok(calls.length >= 4, 'formatter was not used');
    ok(prompts[0].question.indexOf('X180000') > -1, 'formatter missing from question');
    ok(calls.indexOf(180000) > -1, 'surplus not formatted');
    return calls.length + ' formatted values';
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('summary').textContent = passed + '/' + results.length + ' passed';
  document.getElementById('results').innerHTML = results.map((r) => (
    '<p><strong style="color:var(--' + (r.ok ? 'positive' : 'negative') + ')">' +
    (r.ok ? 'PASS' : 'FAIL') + '</strong> · ' + r.name + '<br><span class="dash-card-sub">' +
    r.detail + '</span></p>'
  )).join('');
})();
